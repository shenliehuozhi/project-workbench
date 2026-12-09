/* ============================================================================
 * server/expiryremind.js —— 到期主动提醒（企业微信群机器人）
 *
 * 三类提醒，都从 SQLite 快照取数（数据就是前端导出的 JSON 行，口径一致）：
 *   1) License 授权到期：每台设备当前有效的那份授权（与前端 licNewestOf 同口径）的 expireAt。
 *   2) 待确认事项超时：status === 'waiting' 且 updatedAt/createdAt 距今超过阈值天数。
 *   3) 问题下一步截止：开放事项的 nextDue，提前 30/7/3 天，以及逾期 3/7/30 天各一档。
 *
 * 去重口径（关键，避免天天轰炸）：
 *   每条提醒算一个「档位」——到期按剩余天数落在 [7天, 30天, 60天, 已过期] 的哪一档，
 *   超时按超了几天落在 [阈值, 阈值*2, 阈值*3...] 哪一档，下一步截止按 30/7/3/逾期分档。
 *   同一 (实体, 档位) 只推一次；
 *   升级到更紧急的档位会再推一次，降级/恢复后重新进入又会推（指纹里带档位）。
 *   状态存 data/expiry-remind.json，含 sent 指纹表 + lastRun/lastAuto/settings。
 *
 * 与前端零耦合：前端只调 /api/expiry-remind/* 拿配置、看预览、触发立即推送。
 * 纯 Node 内置模块 + 项目内 wecomsync.extract，零依赖。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./store.js');
const { extract, sqlEngine } = require('./wecomsync.js');

const pad = n => String(n).padStart(2, '0');
const toKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(k || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
/* 距今天数：正数=还有几天到期，负数=已过期几天。无效日期返回 null（不提醒）。 */
function daysUntil(key, now) {
  const d = fromKey(key);
  if (!d) return null;
  const base = now ? new Date(now) : new Date();
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.round((a - b) / 86400000);
}

/* 到期提醒档位：越靠前越紧急。60/30/7/0(当天)/过期。
 * 剩余天数 d 落到第一个满足 d <= 门槛 的档；d<0 一律 'overdue'。 */
const EXPIRY_TIERS = [
  { key: 'overdue', label: '已过期', test: d => d < 0 },
  { key: 'd0', label: '今天到期', test: d => d === 0 },
  { key: 'd7', label: '7 天内到期', test: d => d <= 7 },
  { key: 'd30', label: '30 天内到期', test: d => d <= 30 },
  { key: 'd60', label: '60 天内到期', test: d => d <= 60 }
];
function expiryTierOf(days) {
  if (days == null) return null;
  for (let i = 0; i < EXPIRY_TIERS.length; i++) {
    if (EXPIRY_TIERS[i].test(days)) return EXPIRY_TIERS[i];
  }
  return null;
}

/* 问题下一步截止档：提前 1 个月 / 7 天 / 3 天，逾期后再按 3 / 7 / 30 天升档。
 * 只看剩余天数，跟前端「久未跟进」无关 —— 答应了时间却没做到，比很久没写字更该提醒。
 * 超过 30 天以后不再每多一天升一档，避免长期挂起的事项天天刷屏。 */
function nextDueTierOf(days) {
  if (days == null) return null;
  if (days >= 0) {
    if (days <= 3) return { key: 'nd3', label: '3 天内到期', days };
    if (days <= 7) return { key: 'nd7', label: '7 天内到期', days };
    if (days <= 30) return { key: 'nd30', label: '1 个月内到期', days };
    return null;
  }
  const late = -days;
  if (late <= 3) return { key: 'od3', label: '逾期 3 天内', days };
  if (late <= 7) return { key: 'od7', label: '逾期 7 天内', days };
  if (late <= 30) return { key: 'od30', label: '逾期 1 个月内', days };
  return { key: 'od30p', label: '逾期超过 1 个月', days };
}
/* 待确认超时档：超过阈值 N 天后，每多 N 天升一档（N / 2N / 3N ...），最多 5 档封顶。 */
function waitingTierOf(days, base) {
  const n = Math.max(1, Number(base) || 3);
  if (days == null || days < n) return null;
  const step = Math.min(5, Math.floor(days / n));
  return { key: 'w' + step, label: '待确认已 ' + days + ' 天（超时 ' + step + ' 档）', days: days, step: step };
}

/* ---- 纯扫描：从 data 里算两类待提醒项，不推送、不读状态 ---- */
function scan(data, opts) {
  const o = opts || {};
  const now = o.now ? new Date(o.now) : new Date();
  const settings = o.settings || {};
  const waitBase = Math.max(1, Number(settings.waitDays) || 3);
  const out = [];
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const logs = Array.isArray(data.logs) ? data.logs : [];
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const people = Array.isArray(data.people) ? data.people : [];
  const projectName = pid => { const p = projects.find(x => x && x.id === pid); return p ? (p.name || p.code || '') : ''; };
  const personName = pid => { const p = people.find(x => x && x.id === pid); return p ? (p.name || '') : ''; };

  /* 启用的提醒类型：默认两类都开；settings.scope 形如 { license:true, waiting:true } */
  const scope = settings.scope || {};
  const wantLicense = scope.license !== false;
  const wantWaiting = scope.waiting !== false;
  const wantNextDue = scope.nextDue !== false;

  if (wantLicense) {
    assets.forEach(a => {
      if (!a || a.stoppedAt || (a.stage === 'stopped')) return; // 报废设备不提醒续期
      const lics = Array.isArray(a.licenses) ? a.licenses.filter(Boolean) : [];
      if (!lics.length) return;
      /* 与前端 licNewestOf 同口径：按证书生效日/startAt 倒序，再按上传时间倒序 */
      const sorted = lics.slice().sort((x, y) => {
        const bx = (x.parsed && x.parsed.beginAt) || x.startAt || '';
        const by = (y.parsed && y.parsed.beginAt) || y.startAt || '';
        if (bx !== by) return String(by).localeCompare(String(bx));
        return (Number(y.uploadedAt) || 0) - (Number(x.uploadedAt) || 0);
      });
      const top = sorted[0];
      if (!top || !top.expireAt) return;
      const days = daysUntil(top.expireAt, now);
      const tier = expiryTierOf(days);
      if (!tier) return;
      const certId = (top.parsed && top.parsed.certId) || '';
      const licType = (top.parsed && top.parsed.licType) || top.licType || '';
      const bits = [certId ? '证书 ' + certId : '', licType, top.customer || (top.parsed && top.parsed.customer) || ''].filter(Boolean);
      out.push({
        key: 'lic:' + a.id + ':' + (top.id || 'top'),
        kind: 'license',
        tier: tier.key, tierLabel: tier.label, days: days,
        date: String(top.expireAt),
        title: top.name || (a.sn || a.model || '设备授权'),
        subject: a.sn || a.model || '未命名设备',
        projectName: projectName(a.projectId),
        detail: bits.join(' · '),
        reason: '授权到期',
        fingerprint: 'lic|' + (top.id || a.id) + '|' + String(top.expireAt) + '|' + tier.key
      });
    });
  }

  if (wantWaiting) {
    logs.forEach(l => {
      if (!l || l.status !== 'waiting') return; // 只有「待确认」状态，问题/待办/备忘都算
      const last = Number(l.updatedAt || l.createdAt || 0);
      if (!last) return;
      const days = Math.max(0, Math.floor((now.getTime() - last) / 86400000));
      const tier = waitingTierOf(days, waitBase);
      if (!tier) return;
      out.push({
        key: 'wait:' + l.id,
        kind: 'waiting',
        tier: tier.key, tierLabel: tier.label, days: days,
        date: toKey(now),
        title: l.title || '未命名事项',
        subject: l.owner || personName(l.ownerId) || '未指派',
        projectName: projectName(l.projectId),
        detail: l.nextAction || '',
        reason: '待确认超时',
        fingerprint: 'wait|' + l.id + '|' + tier.key
      });
    });
  }

  if (wantNextDue) {
    logs.forEach(l => {
      if (!l || !l.nextDue || l.status === 'resolved') return; // 关闭的事项不再催
      const days = daysUntil(l.nextDue, now);
      const tier = nextDueTierOf(days);
      if (!tier) return;
      out.push({
        key: 'nd:' + l.id,
        kind: 'nextDue',
        tier: tier.key, tierLabel: tier.label, days: days,
        date: String(l.nextDue),
        title: l.title || '未命名事项',
        subject: l.owner || personName(l.ownerId) || '未指派',
        projectName: projectName(l.projectId),
        detail: l.nextAction || '',
        reason: '下一步截止',
        fingerprint: 'nd|' + l.id + '|' + String(l.nextDue) + '|' + tier.key
      });
    });
  }

  /* 紧急优先：逾期 > 当天 > 3天 > 7天/超时高档 > 30天 > 60天。
   * 下一步截止内部按偏离天数降序：逾期越久越靠前，提前 30 天则排最后。 */
  const urgency = {
    od30p: 0, od30: 0, overdue: 0, od7: 1, od3: 1, d0: 1,
    nd3: 2, d7: 2, w5: 2, w4: 2, w3: 2,
    nd7: 3, d30: 3, w2: 3,
    nd30: 4, d60: 4, w1: 4
  };
  out.sort((a, b) => {
    const ua = urgency[a.tier] == null ? 9 : urgency[a.tier];
    const ub = urgency[b.tier] == null ? 9 : urgency[b.tier];
    if (ua !== ub) return ua - ub;
    if (a.kind !== b.kind) return a.kind === 'license' ? -1 : 1;
    if (a.kind === 'nextDue' && b.kind === 'nextDue') return Math.abs(b.days) - Math.abs(a.days);
    return (a.days || 0) - (b.days || 0);
  });
  return out;
}

function createExpiryRemind({ dataDir, store, wecom, log }) {
  const stateFile = path.join(dataDir, 'expiry-remind.json');
  const defaultSettings = {
    enabled: false,
    time: '09:00',
    waitDays: 3,
    atMobiles: [],
    scope: { license: true, waiting: true, nextDue: true }
  };
  let state = { settings: JSON.parse(JSON.stringify(defaultSettings)), sent: {}, lastRun: null, lastAuto: null };
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (raw && typeof raw === 'object') Object.assign(state, raw);
  } catch (e) { /* 首次 */ }
  /* 逐字段兜底，老配置缺字段也能跑 */
  state.settings = Object.assign(JSON.parse(JSON.stringify(defaultSettings)), state.settings || {});
  if (typeof state.settings.enabled !== 'boolean') state.settings.enabled = false;
  if (typeof state.settings.time !== 'string' || !/^\d{1,2}:\d{2}$/.test(state.settings.time)) state.settings.time = '09:00';
  state.settings.waitDays = Math.max(1, Number(state.settings.waitDays) || 3);
  if (!state.settings.scope || typeof state.settings.scope !== 'object') state.settings.scope = { license: true, waiting: true, nextDue: true };
  if (typeof state.settings.scope.nextDue !== 'boolean') state.settings.scope.nextDue = true;
  if (!state.sent || typeof state.sent !== 'object' || Array.isArray(state.sent)) state.sent = {};

  function save() {
    try { writeAtomic(stateFile, JSON.stringify(state, null, 2)); }
    catch (e) { if (log) log('到期提醒状态写入失败：' + e.message); }
  }
  function getSettings() { return JSON.parse(JSON.stringify(state.settings)); }
  function setSettings(patch) {
    const p = patch || {};
    const s = state.settings;
    if (typeof p.enabled === 'boolean') s.enabled = p.enabled;
    if (typeof p.time === 'string' && /^\d{1,2}:\d{2}$/.test(p.time)) s.time = p.time;
    if (p.waitDays != null) s.waitDays = Math.max(1, Math.min(365, Number(p.waitDays) || 3));
    if (p.scope && typeof p.scope === 'object') {
      if (typeof p.scope.license === 'boolean') s.scope.license = p.scope.license;
      if (typeof p.scope.waiting === 'boolean') s.scope.waiting = p.scope.waiting;
      if (typeof p.scope.nextDue === 'boolean') s.scope.nextDue = p.scope.nextDue;
    }
    if (Array.isArray(p.atMobiles)) s.atMobiles = p.atMobiles.slice(0, 20);
    save();
    return getSettings();
  }

  async function snapshotData() {
    const SQL = await sqlEngine();
    const cur = store.read();
    const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
    try { return extract(db); } finally { db.close(); }
  }

  /* 预览：算出当前所有待提醒项，并标注哪些是「新档位」（还没推过）。
   * data 可注入供单测。 */
  async function preview(opts) {
    const o = opts || {};
    const data = o.data || await snapshotData();
    const settings = o.settings || getSettings();
    const items = scan(data, { now: o.now, settings });
    items.forEach(x => { x.newTier = !state.sent[x.fingerprint]; });
    return {
      items: items,
      total: items.length,
      pending: items.filter(x => x.newTier).length,
      licenseCount: items.filter(x => x.kind === 'license').length,
      waitingCount: items.filter(x => x.kind === 'waiting').length,
      nextDueCount: items.filter(x => x.kind === 'nextDue').length,
      settings: getSettings()
    };
  }

  /* 组装企微消息。markdown 用于群里有需求的富文本；text 用于能 @手机号。
   * 群机器人 markdown 里 @ 不生效，所以 @人走 text 消息的 mentioned_mobile_list。 */
  function buildMessage(items, atMobiles) {
    const now = new Date();
    const stamp = toKey(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    const lic = items.filter(x => x.kind === 'license');
    const wait = items.filter(x => x.kind === 'waiting');
    const nd = items.filter(x => x.kind === 'nextDue');
    const lines = ['**工作台 · 到期提醒**（' + stamp + '）', ''];
    if (lic.length) {
      lines.push('> **License 授权到期 ' + lic.length + ' 项**');
      lic.slice(0, 12).forEach(x => {
        const detail = [x.subject, x.detail, x.projectName, x.date + '（' + (x.days < 0 ? '已过期 ' + (-x.days) + ' 天' : '还剩 ' + x.days + ' 天') + '）']
          .filter(Boolean).join(' / ');
        lines.push('- ' + x.title + '：' + detail);
      });
      if (lic.length > 12) lines.push('- …另有 ' + (lic.length - 12) + ' 项');
      lines.push('');
    }
    if (wait.length) {
      lines.push('> **待确认超时 ' + wait.length + ' 项**');
      wait.slice(0, 12).forEach(x => {
        const detail = [x.projectName, '责任人 ' + x.subject, x.detail, '已 ' + x.days + ' 天'].filter(Boolean).join(' / ');
        lines.push('- ' + x.title + '：' + detail);
      });
      if (wait.length > 12) lines.push('- …另有 ' + (wait.length - 12) + ' 项');
    }
    if (nd.length) {
      lines.push('> **下一步截止 ' + nd.length + ' 项**');
      nd.slice(0, 12).forEach(x => {
        const when = x.days < 0 ? '已逾期 ' + (-x.days) + ' 天' : (x.days === 0 ? '今天截止' : '还剩 ' + x.days + ' 天');
        const detail = [x.projectName, '责任人 ' + x.subject, x.detail, x.date + '（' + when + '）']
          .filter(Boolean).join(' / ');
        lines.push('- ' + x.title + '：' + detail);
      });
      if (nd.length > 12) lines.push('- …另有 ' + (nd.length - 12) + ' 项');
      lines.push('');
    }
    if (!lic.length && !wait.length && !nd.length) lines.push('当前没有到期或超时事项，一切正常。');
    const content = lines.join('\n').slice(0, 4096);
    const mobiles = Array.isArray(atMobiles) ? atMobiles.filter(x => /^1\d{10}$/.test(String(x))).slice(0, 20) : [];
    if (mobiles.length) {
      /* 有 @ 手机号时用 text：markdown 不支持 @，text 的 mentioned_mobile_list 才会真提醒到人 */
      return { msgtype: 'text', text: { content: content.replace(/[*`>#]/g, ''), mentioned_mobile_list: mobiles } };
    }
    return { msgtype: 'markdown', markdown: { content } };
  }

  /* 真正推送：默认只推「新档位」，opt.force=true 忽略去重（手动立即推送用）。
   * 成功后把指纹记进 sent；失败不记，下次还能重试。 */
  async function runAuto(opts) {
    const o = opts || {};
    const bot = wecom.getBot();
    if (!bot.configured) return { ok: false, status: 'error', error: '还没配置企业微信群机器人' };
    const result = { at: Date.now(), status: '', count: 0, detail: '', pushed: [] };
    try {
      const data = o.data || await snapshotData();
      const settings = o.settings || getSettings();
      const all = scan(data, { now: o.now, settings });
      const items = o.force ? all : all.filter(x => !state.sent[x.fingerprint]);
      if (!items.length) {
        result.status = 'skipped';
        result.detail = all.length ? '没有新档位到期项，跳过' : '当前没有到期或超时事项';
      } else {
        const msg = buildMessage(items, (o.atMobiles || settings.atMobiles || []));
        await wecom.sendBot(msg);
        items.forEach(x => { state.sent[x.fingerprint] = { at: Date.now(), kind: x.kind, tier: x.tier }; });
        result.status = 'ok';
        result.count = items.length;
        result.pushed = items.map(x => ({ key: x.key, kind: x.kind, tier: x.tier, title: x.title }));
        result.detail = '已推送 ' + items.length + ' 项（License ' + items.filter(x => x.kind === 'license').length +
          ' / 待确认 ' + items.filter(x => x.kind === 'waiting').length +
          ' / 下一步截止 ' + items.filter(x => x.kind === 'nextDue').length + '）';
      }
    } catch (e) {
      result.status = 'error';
      result.detail = e.message || String(e);
    }
    if (result.status !== 'error') { state.lastAuto = result; save(); }
    if (log && result.status !== 'skipped') log('到期提醒：' + result.detail);
    return { ok: result.status !== 'error', status: result.status, count: result.count,
      detail: result.detail, error: result.status === 'error' ? result.detail : '', pushed: result.pushed };
  }

  /* 推送一条测试消息：不依赖真实到期数据，也不写去重指纹 / lastAuto，
   * 专门用来验证 Webhook 配置是否正确、机器人能否送达群里。
   * @手机号沿用机器人配置：填了就走 text 并 @ 到人（顺便验证 @ 是否生效）。 */
  async function sendTest() {
    const bot = wecom.getBot();
    if (!bot.configured) return { ok: false, status: 'error', error: '还没配置企业微信群机器人：请先保存 Webhook 地址' };
    const now = new Date();
    const stamp = toKey(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    const content = ['**工作台 · 群机器人测试消息**（' + stamp + '）',
      '这是一条测试消息，用于确认「到期主动提醒」的群机器人配置正确、消息能送达本群。',
      '收到即表示推送通道正常；真实的 License 到期 / 待确认超时 / 问题下一步截止（提前 1 个月、7 天、3 天及逾期）提醒只在出现新档位时发送，不会每天刷屏。'].join('\n');
    const mobiles = (bot.atMobiles || []).filter(x => /^1\d{10}$/.test(String(x))).slice(0, 20);
    const msg = mobiles.length
      ? { msgtype: 'text', text: { content: content.replace(/[*`>#]/g, ''), mentioned_mobile_list: mobiles } }
      : { msgtype: 'markdown', markdown: { content } };
    try {
      await wecom.sendBot(msg);
      if (log) log('到期提醒测试消息推送成功：' + (mobiles.length ? 'text @' + mobiles.length + ' 人' : 'markdown'));
      return { ok: true, status: 'ok', count: 1, atMobiles: mobiles.length,
        detail: '测试消息已推送到企业微信群（' + (mobiles.length ? 'text @' + mobiles.length + ' 人' : 'markdown') + '）' };
    } catch (e) {
      return { ok: false, status: 'error', error: e.message || String(e), detail: e.message || String(e) };
    }
  }

  /* 下次检查时间：启用时每天固定时刻；没启用返回 0 */
  function nextRunAt() {
    if (!state.settings.enabled) return 0;
    const [h, m] = state.settings.time.split(':').map(Number);
    const n = new Date();
    const due = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m, 0, 0);
    return n < due ? due.getTime() : due.getTime() + 86400000;
  }
  function status() {
    const bot = wecom.getBot();
    return {
      configured: bot.configured, botUrl: bot.url, atMobiles: bot.atMobiles,
      settings: getSettings(),
      nextRun: nextRunAt(),
      lastRun: state.lastRun || null,
      lastAuto: state.lastAuto || null,
      sentCount: Object.keys(state.sent).length
    };
  }
  function clearSent() {
    state.sent = {}; state.lastRun = null; state.lastAuto = null; save();
    return { ok: true, sentCount: 0 };
  }

  /* 定时：每分钟看一眼，到点且当天没跑过就执行一次；强制模式忽略「当天已跑」。 */
  const TICK_MS = 60 * 1000;
  let timer = 0, running = false, lastFireKey = '';
  function tick() {
    const s = state.settings;
    if (!s.enabled || running) return;
    const n = new Date();
    const [h, m] = s.time.split(':').map(Number);
    if (n.getHours() !== h || n.getMinutes() < m) return;
    const key = toKey(n);
    if (lastFireKey === key) return;
    lastFireKey = key;
    running = true;
    state.lastRun = { at: Date.now(), status: 'firing' };
    Promise.resolve(runAuto())
      .catch(e => { if (log) log('到期提醒定时异常：' + e.message); })
      .then(() => { running = false; });
  }
  function start() { if (!timer) timer = setInterval(tick, TICK_MS); }
  function stop() { if (timer) { clearInterval(timer); timer = 0; } }

  return { status, getSettings, setSettings, preview, runAuto, sendTest, buildMessage,
    nextRunAt, clearSent, start, stop, tick, scan,
    state: () => state };
}

module.exports = { createExpiryRemind, scan, daysUntil, expiryTierOf, waitingTierOf, nextDueTierOf };
