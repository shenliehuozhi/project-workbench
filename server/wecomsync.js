/* ============================================================================
 * server/wecomsync.js —— 每周日自动同步「刚结束的本周」安排到企业微信
 *
 * 与前端手动推送共用同一份 Webhook 配置（data/wecom.json）和已推送标记
 * （data/wecom-sync.json）。服务端直接读 SQLite 快照、重建推送上下文、
 * 生成 add_records 并调用 wecom.push()，不依赖浏览器是否打开。
 *
 * 规则：
 *   · 取数周 = 运行时「刚结束的本周」（周一~周日）。周日 23:59 触发时，
 *     这一周马上结束，正好是这周的安排。
 *   · 只要本周有一条安排状态仍是「未开始」(todo)，整批不推送，标记失败，
 *     记下具体哪几条，等用户下次打开工作台看到提示后手动推送。
 *   · 取消 / 顺延的原记录已经退场，不参与、也不算"未更新"。
 *   · 每条已推送的安排都记下企微返回的 record_id（数据库行 wecomRecordId + 状态文件兜底）。
 *     再次推送同一条时走 update_records 更新原行，不再新增，彻底避免重复行。
 *   · 同时记下这次写入内容的指纹（wecomHash）：下次推送先比对，没变的不写。
 *     于是手动推送、周日定时、保存后自动推送都只会真正写"新建 + 改过"的几条。
 *   · 新增与更新按 planId 分流；清除标记会连 record_id 与指纹一起清，可强制重建行。
 *   · 实时推送（settings.auto）：数据保存后节流 15 秒跑一次增量，只推状态已更新的；
 *     它只写状态文件、不改数据库，避免把版本号推高导致用户下一次保存冲突。
 *   · 全程只用 Node 内置模块 + 项目内纯逻辑模块，保持零依赖。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeAtomic } = require('./store.js');
const { createDbPatch } = require('./dbpatch.js');

let engine;
function sqlEngine() { return engine || (engine = require('../vendor/sql-asm.js')()); }
function extract(db) {
  const rows = (sql) => { const r = db.exec(sql); return r.length ? r[0].values : []; };
  const data = Object.create(null);
  for (const [name] of rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")) {
    const cols = rows('PRAGMA table_info("' + name.replace(/"/g, '""') + '")').map(r => r[1]);
    if (name === 'meta') {
      data.meta = Object.create(null);
      for (const [k, v] of rows('SELECT key,value FROM meta')) {
        try { data.meta[k] = JSON.parse(v); } catch (_) { data.meta[k] = v; }
      }
    } else if (cols.includes('data') && cols.includes('id')) {
      data[name] = rows('SELECT data FROM "' + name.replace(/"/g, '""') + '"').map(([raw]) => {
        try { return JSON.parse(raw); } catch (_) { return null; }
      }).filter(Boolean);
    }
  }
  return data;
}

const pad = n => String(n).padStart(2, '0');
const toKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
function mondayOf(d) { return addDays(d, -((d.getDay() + 6) % 7)); }
/* 刚结束的本周：周日运行取当周（马上结束），其余日子取上一个完整周。
   * 这样周日自动跑拿到的是"这周"，周一补跑拿到的还是"上周"，不会错位成新周。 */
function justEndedWeek(now) {
  const d = now || new Date();
  const ref = d.getDay() === 0 ? d : addDays(mondayOf(d), -1);
  const mon = mondayOf(ref);
  return Array.from({ length: 7 }, (_, i) => toKey(addDays(mon, i)));
}
const isRetired = p => p && (p.status === 'cancel' || p.status === 'carry');
const isTodo = p => !p.status || p.status === 'todo';

/* 业务行里的企微关联：id → record_id。项目表/安排表共用，字段名可指定。 */
function linkIdsOf(rows, field) {
  const key = field || 'wecomRecordId';
  const m = Object.create(null);
  (rows || []).forEach(r => { if (r && r.id && r[key]) m[r.id] = r[key]; });
  return m;
}

/* 内容指纹：一条记录最终要写进企微的 values（字段 id + 值）序列化后的短哈希。
 * 推送成功后记在业务行上（plans/projects 的 wecomHash），下次推送先比对：
 * 没变就不写，变了才 update —— 于是"随时推一次"只会真正写有改动的那几条。
 * 数组/对象先按 key 排序再序列化，保证同一内容无论字段顺序都得到同一个指纹。 */
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).sort().forEach(k => { out[k] = canon(v[k]); });
    return out;
  }
  return v == null ? '' : String(v);
}

function hashOf(values) {
  const norm = {};
  Object.keys(values || {}).sort().forEach(k => { norm[k] = canon(values[k]); });
  return crypto.createHash('sha1').update(JSON.stringify(norm)).digest('hex').slice(0, 16);
}

/* 同一时段内的先后：全天 → 上午 → 下午 → 夜晚（工作台写「晚上」，企微写「夜晚」） */
const PERIOD_RANK = { allday: 0, morning: 1, afternoon: 2, evening: 3 };

/* 推送顺序 = 新行在企微表里的顺序。
 * 企微 add_records 只能把新行追加到表尾，Webhook 也没有「插入到第 N 行 / 调整顺序」的接口，
 * 所以唯一能控制的就是「提交顺序」：按 日期 → 时段 → 实施人员 → 工作内容 排好再提交，
 * 这样每次新建的行都是按日期排的。
 * 注意：已存在的行（update_records）位置由企微保留，改了内容也不会挪位置——
 * 想让整表重排，只能在企微里删掉旧行、清除标记后重推一次。
 * opts: { periodOf(p), labelOf(p), titleOf(p) }，都可不传。 */
function pushOrder(list, opts) {
  const o = opts || {};
  const periodOf = o.periodOf || (p => (p && p.period) || 'allday');
  const labelOf = o.labelOf || (p => String((p && (p.staff || p.name)) || ''));
  const titleOf = o.titleOf || (p => String((p && p.title) || ''));
  const rank = p => {
    const r = PERIOD_RANK[periodOf(p)];
    return r === undefined ? 9 : r;
  };
  const cmpText = (a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN', { numeric: true });
  return (list || []).map((p, i) => ({ p: p, i: i })).sort(function (a, b) {
    const da = String((a.p && a.p.date) || ''), db = String((b.p && b.p.date) || '');
    if (da !== db) return da < db ? -1 : 1;
    const ra = rank(a.p), rb = rank(b.p);
    if (ra !== rb) return ra - rb;
    const la = labelOf(a.p), lb = labelOf(b.p);
    if (la !== lb) return cmpText(la, lb);
    const ta = titleOf(a.p), tb = titleOf(b.p);
    if (ta !== tb) return cmpText(ta, tb);
    return a.i - b.i;              /* 全部相同就保持原顺序，保证稳定 */
  }).map(x => x.p);
}

function createWecomSync({ dataDir, store, wecom, log }) {
  const stateFile = path.join(dataDir, 'wecom-sync.json');
  const patcher = createDbPatch({ store, log });
  let state = { pushed: {}, recordIds: {}, hashes: {}, lastRun: null, lastAuto: null,
    settings: { enabled: false, time: '23:30', weekday: 0, auto: false } };
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* 首次 */ }
  if (!state.pushed || typeof state.pushed !== 'object') state.pushed = {};
  /* planId → 企微 record_id：再次推送同一条时用它更新原行，避免重复行 */
  if (!state.recordIds || typeof state.recordIds !== 'object') state.recordIds = {};
  /* planId → 上次推送时的内容指纹（行上的 wecomHash 为主，这里兜底） */
  if (!state.hashes || typeof state.hashes !== 'object') state.hashes = {};
  if (!state.settings || typeof state.settings !== 'object') state.settings = { enabled: false, time: '23:30', weekday: 0, auto: false };
  if (typeof state.settings.auto !== 'boolean') state.settings.auto = false;

  function save() {
    try { writeAtomic(stateFile, JSON.stringify(state, null, 2)); }
    catch (e) { if (log) log('企微同步状态写入失败：' + e.message); }
  }
  function getSettings() { return Object.assign({}, state.settings); }
  function setSettings(patch) {
    const p = patch || {};
    if (typeof p.enabled === 'boolean') state.settings.enabled = p.enabled;
    if (typeof p.time === 'string' && /^\d{1,2}:\d{2}$/.test(p.time)) state.settings.time = p.time;
    if (p.weekday === 0 || p.weekday === 6) state.settings.weekday = p.weekday;
    if (typeof p.auto === 'boolean') {
      state.settings.auto = p.auto;
      /* 刚打开就先把当前的变更补推一次，不用等下一次保存 */
      if (p.auto) onDataSaved();
    }
    save();
    return getSettings();
  }
  /* 只暴露掩码后的 Webhook 状态，密钥不下发。
   * 关联数取「数据库行上的记录」与「状态文件」的并集，换机/恢复后也能看准。 */
  async function status() {
    const cfg = wecom.get();
    let dbLinked = 0;
    try { dbLinked = Object.keys(linkIdsOf((await snapshotData()).plans)).length; }
    catch (e) { /* 数据库还没就绪就只看状态文件 */ }
    return {
      configured: cfg.configured,
      hasSchema: cfg.hasSchema,
      settings: getSettings(),
      lastRun: state.lastRun || null,
      lastAuto: state.lastAuto || null,
      pushedCount: Object.keys(state.pushed).length,
      linkedCount: Math.max(dbLinked, Object.keys(state.recordIds).length),
      nextRun: nextRunAt().getTime() || 0
    };
  }

  function nextRunAt() {
    const s = state.settings;
    if (!s.enabled) return new Date(0);
    const [h, m] = s.time.split(':').map(Number);
    const n = new Date();
    const due = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m, 0, 0);
    if (n < due && n.getDay() === s.weekday) return due;
    let d = new Date(n); d.setDate(d.getDate() + 1);
    while (d.getDay() !== s.weekday) { d.setDate(d.getDate() + 1); }
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0);
  }

  /* 从 SQLite 快照重建数据 + 推送上下文（与前端 wecomRecordsFor 口径一致）。
   * initSqlJs() 返回 Promise，必须 await；漏掉会得到 "SQLDatabase is not a constructor"。 */
  async function snapshotData() {
    const SQL = await sqlEngine();
    const cur = store.read();
    const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
    try { return extract(db); } finally { db.close(); }
  }

  function buildContext(data) {
    const WecomPush = require('../wecompush.js');
    const Settle = require('../settlelogic.js');
    const MD = require('../md.js');
    const plain = v => (MD && MD.plain ? MD.plain(v) : String(v == null ? '' : v).replace(/[#*_`~]/g, '').trim());
    const projects = data.projects || [], people = data.people || [], logs = data.logs || [];
    const projectById = id => projects.find(p => p.id === id) || null;
    const personById = id => people.find(p => p.id === id) || null;
    const personName = p => (p && (p.name || p.nickname || p.title)) || '';
    const staffLabel = p => {
      const names = (Array.isArray(p.staffIds) ? p.staffIds : []).map(id => personName(personById(id))).filter(Boolean);
      return names.length ? names.join('、') : (p.staff || '');
    };
    const feedbackOf = p => (p && p.feedback && typeof p.feedback === 'object') ? p.feedback : null;
    const logTitlesOfPlan = p => (p && Array.isArray(p.issueIds) ? p.issueIds : []).map(id => {
      const l = logs.find(x => x.id === id);
      return l ? l.title : '';
    }).filter(Boolean).join('；');
    const reviewStateOf = (p, key) => Settle.reviewStateOf(data, p, key);
    const todoTextOf = p => logs.filter(l => l.kind === 'todo' && (l.planIds || []).indexOf(p.id) >= 0)
      .map(l => l.title + (l.nextAction && l.status !== 'resolved' ? '（下一步：' + l.nextAction + '）' : ''))
      .filter(Boolean).join('；');
    const PL_PERIOD = { morning: { label: '上午' }, afternoon: { label: '下午' },
      evening: { label: '晚上' }, allday: { label: '全天' } };
    /* 这张表配置里手动指定的列映射也要带进上下文：自动识别认错的列，用户在页面上下拉改过 */
    const tcfg = wecom.get() || {};
    return {
      schema: tcfg.schema || null,
      map: tcfg.map || {},
      periodOf: p => Settle.periodOf(p),
      planPeriod: PL_PERIOD,
      projectById, staffLabel, feedbackOf, logTitlesOfPlan,
      managerLabel: x => personName(personById(x && x.managerId)) || String((x && x.manager) || ''),
      reviewStateOf, todoTextOf, plain,
      logs,
      WecomPush
    };
  }

  /* 组装某段日期的推送计划。返回的记录只有「新建 / 内容变了」的那些：
   *   · 没有 record_id            → add_records 新建
   *   · 有 record_id 且指纹不同    → update_records 更新原行
   *   · 有 record_id 且指纹一致    → 跳过（unchanged），不再整批重写
   * opts.data 必须注入（调用方先 await snapshotData）；
   * opts.includePushed 含已推过的（手动预览/定时都要，用于更新），opts.force 忽略指纹。 */
  function planWeek(weekKeys, opts) {
    const o = opts || {};
    const data = o.data;
    if (!data) throw new Error('缺少数据快照');
    const ctx = buildContext(data);
    /* 关联与指纹优先读数据库行（跟着备份走），旧版本状态文件继续兜底 */
    const rowIds = linkIdsOf(data.plans);
    const rowHashes = linkIdsOf(data.plans, 'wecomHash');
    const rid = pid => (pid && rowIds[pid]) || (pid && state.recordIds[pid]) || '';
    const hashInDb = pid => (pid && rowHashes[pid]) || (pid && state.hashes[pid]) || '';
    /* 先按「日期 → 时段 → 人员 → 内容」排好，再组装记录：
       新建的行会按这个顺序追加到企微表尾，不会被数据里的录入顺序打乱。 */
    const all = pushOrder(
      (data.plans || []).filter(p => weekKeys.indexOf(p.date) >= 0 && !isRetired(p)),
      { periodOf: ctx.periodOf, labelOf: p => ctx.staffLabel(p) || '', titleOf: p => ctx.plain(p.title) }
    );
    const pendingTodo = all.filter(p => isTodo(p)).map(p => ({
      id: p.id, date: p.date, title: ctx.plain(p.title)
    }));
    const ready = all.filter(p => !isTodo(p));
    const pool = (o.includePushed || o.force) ? ready : ready.filter(p => !state.pushed[p.id]);
    const built = ctx.WecomPush.buildRecords(pool, ctx);
    const builtIds = built.planIds || [];
    const byId = Object.create(null);
    pool.forEach(p => { if (p && p.id) byId[p.id] = p; });

    const records = [], planIds = [], kinds = [], hashes = [], changed = [], same = [];
    built.records.forEach(function (rec, i) {
      const pid = builtIds[i];
      const p = byId[pid];
      const h = hashOf(rec.values);
      const linked = !!rid(pid);
      /* 有关联 + 指纹没变 → 这次不写；没有指纹（老数据/库写失败）按更新处理，宁可多写一次也不漏 */
      if (linked && !o.force && hashInDb(pid) === h) {
        same.push({ id: pid, date: (p && p.date) || '', title: ctx.plain(p && p.title) });
        return;
      }
      records.push(rec); planIds.push(pid);
      kinds.push(linked ? 'update' : 'add'); hashes.push(h);
      changed.push({ id: pid, date: (p && p.date) || '', title: ctx.plain(p && p.title), kind: linked ? 'update' : 'add' });
    });
    const added = kinds.filter(k => k === 'add').length;
    const updated = kinds.filter(k => k === 'update').length;
    return {
      week: weekKeys,
      total: all.length,
      pendingTodo: pendingTodo,
      ready: ready.length,
      fresh: added,
      records: records,
      planIds: planIds,
      kinds: kinds,
      hashes: hashes,
      rowIds: rowIds,
      changed: changed,
      unchanged: same.length,
      unchangedNames: same.map(x => x.date + ' ' + x.title).filter(Boolean),
      added: added,
      updated: updated,
      skipped: built.skipped,
      ctx: ctx
    };
  }

  /* 分流写入：按 planId 的关联 id，把记录拆成「更新已有行」和「新增行」两批。
   * 新增返回的 record_id 先写回数据库行（wecomRecordId），再记进状态文件兜底。
   * 无论新增还是更新，成功后都把这次内容的指纹记下来（wecomHash），下次据此跳过没变的。
   * opts.persistDb === false：只写状态文件、不动数据库 —— 自动推送走这条，
   * 因为它发生在"用户刚保存完"之后，再写库会把版本号推高、让用户下一次保存撞 409。
   * 返回 { count, added, updated, ids }，其中 ids 只含本次新建的 record_id。 */
  async function dispatchPush(records, planIds, rowIds, opts) {
    if (!Array.isArray(records) || !records.length) throw new Error('没有要写入的记录');
    const o = opts || {};
    const persistDb = o.persistDb !== false;
    const ids = Array.isArray(planIds) ? planIds : [];
    const linked = rowIds || Object.create(null);
    const ridOf = pid => (pid && linked[pid]) || (pid && state.recordIds[pid]) || '';
    const addRecords = [], addPlanIds = [], updates = [], updatePlanIds = [];
    records.forEach(function (rec, i) {
      const pid = ids[i];
      const rid = ridOf(pid);
      if (rid) { updates.push({ record_id: rid, values: rec.values }); updatePlanIds.push(pid); }
      else { addRecords.push(rec); addPlanIds.push(pid); }
    });
    let added = 0, updated = 0, newIds = [];
    /* 先做新增，拿到 record_id 回填；再做更新。任一失败都抛错，避免只推一半还标记成功 */
    if (addRecords.length) {
      const out = await wecom.push(addRecords);
      added = out.count || addRecords.length;
      newIds = out.ids || [];
      /* 写进数据库：跟着项目/安排一起备份、换机也在；失败就退回状态文件，不阻塞推送 */
      const pairs = addPlanIds.map(function (pid, i) { return { id: pid, field: 'wecomRecordId', value: newIds[i] || '' }; })
        .filter(function (x) { return x.id && x.value; });
      if (persistDb && pairs.length) {
        try { await patcher.patchRows('plans', pairs); }
        catch (e) { if (log) log('企微关联写入数据库失败，暂存状态文件：' + e.message); }
      }
      pairs.forEach(function (x) { state.recordIds[x.id] = x.value; });
      /* 返回条数/ID 缺失只影响关联，已写入的行仍在企微里；记日志便于排查重复行 */
      if (log && addPlanIds.some(function (pid, i) { return pid && !newIds[i]; })) {
        log('企微返回的 record_id 有缺失：提交 ' + addRecords.length + ' 条，拿到 ' +
          newIds.filter(Boolean).length + ' 个 ID，未关联的安排下次会再新增一行');
      }
      addPlanIds.forEach(function (pid) { if (pid) state.pushed[pid] = Date.now(); });
    }
    if (updates.length) {
      const out = wecom.update ? await wecom.update(updates) : { count: updates.length };
      updated = out.count || updates.length;
      updatePlanIds.forEach(function (pid) { if (pid) state.pushed[pid] = Date.now(); });
    }
    /* 指纹：新增拿到 record_id 的行 + 所有更新成功的行 */
    const hashPairs = [];
    addPlanIds.forEach(function (pid, i) {
      if (pid && newIds[i]) hashPairs.push({ id: pid, field: 'wecomHash', value: hashOf(addRecords[i].values) });
    });
    updatePlanIds.forEach(function (pid, i) {
      if (pid) hashPairs.push({ id: pid, field: 'wecomHash', value: hashOf(updates[i].values) });
    });
    hashPairs.forEach(function (x) { state.hashes[x.id] = x.value; });
    if (persistDb && hashPairs.length) {
      try { await patcher.patchRows('plans', hashPairs); }
      catch (e) { if (log) log('推送指纹写入数据库失败，暂存状态文件（下次不会重复新建行）：' + e.message); }
    }
    save();
    return { ok: true, count: added + updated, added: added, updated: updated, ids: newIds };
  }

  /* 定时跑：取刚结束的本周；有未更新则失败不推；否则推送可推的安排 */
  async function runWeekly() {
    const cfg = wecom.get();
    const result = { at: Date.now(), week: [], status: '', count: 0, pendingTodo: [], error: '' };
    try {
      if (!cfg.configured || !cfg.hasSchema) throw new Error('企微未配置完整（缺 Webhook 或示例 JSON）');
      const week = justEndedWeek();
      result.week = week;
      /* 含已推过的：内容改过的安排也要在周日更新到原行，没改的由指纹自动跳过 */
      const plan = planWeek(week, { data: await snapshotData(), includePushed: true });
      if (plan.pendingTodo.length) {
        result.status = 'failed';
        result.pendingTodo = plan.pendingTodo;
        result.detail = '有 ' + plan.pendingTodo.length + ' 条安排状态还是「未开始」，未推送';
      } else if (!plan.records.length) {
        result.status = 'skipped';
        result.detail = '本周安排没有变化，无需推送';
      } else {
        const out = await dispatchPush(plan.records, plan.planIds, plan.rowIds);
        result.status = 'ok';
        result.count = out.count;
        result.detail = '已推送 ' + out.count + ' 条（新建 ' + out.added + ' / 更新 ' + out.updated + '）';
      }
    } catch (e) {
      result.status = 'error';
      result.error = e.message;
      result.detail = e.message;
    }
    state.lastRun = result;
    save();
    if (log) log('企微每周同步：' + result.status + ' — ' + (result.detail || ''));
    return { ok: result.status === 'ok', status: result.status, detail: result.detail,
      count: result.count, pendingTodo: result.pendingTodo, week: result.week, error: result.error };
  }

  /* 供前端调用：预览/手动推送指定周（默认本周），返回状态和记录，不执行推送。
   * 只返回「新建 / 有改动」的安排，没变的计入 unchanged，让用户看清这次到底会写几条。 */
  async function preview(weekKeys, opts) {
    const cfg = wecom.get();
    if (!cfg.configured || !cfg.hasSchema) throw new Error('还没配置完整：请先填 Webhook 地址和示例 JSON');
    if (!Array.isArray(weekKeys) || !weekKeys.length) throw new Error('没有指定周');
    const o = Object.assign({}, opts, { includePushed: true });
    /* 单测可注入 data；真实请求先异步读 SQLite 快照 */
    if (!o.data) o.data = await snapshotData();
    const plan = planWeek(weekKeys, o);
    return { week: plan.week, total: plan.total, ready: plan.ready, fresh: plan.fresh,
      added: plan.added, updated: plan.updated,
      unchanged: plan.unchanged, changed: plan.changed,
      kinds: plan.kinds, hashes: plan.hashes,
      pendingTodo: plan.pendingTodo, records: plan.records, planIds: plan.planIds,
      skipped: plan.skipped };
  }

  /* 手动确认推送：按 planId 分流成新增/更新，写入后回填 record_id 与指纹。
   * 关联优先从数据库行读（由服务端在推送后写回），读不到再用状态文件。 */
  async function pushRecords(records, planIds) {
    let rowIds = null;
    try { rowIds = linkIdsOf((await snapshotData()).plans); }
    catch (e) { if (log) log('读取安排的企微关联失败，改用状态文件：' + e.message); }
    const out = await dispatchPush(records, planIds, rowIds);
    /* 手动推送是低频操作，顺手把自动推送攒在状态文件里的关联补写进数据库行，
       这样备份/换机时 record_id 和指纹都跟着走（自动推送本身不写库，避免版本冲突）。 */
    try { const n = await persistLinks(); if (n && log) log('已把 ' + n + ' 条企微关联补写进数据库'); }
    catch (e) { if (log) log('补写企微关联到数据库失败：' + e.message); }
    return out;
  }

  /* 把状态文件里攒下的关联写进业务行（只补有差异的） */
  async function persistLinks() {
    const data = await snapshotData();
    const rows = [];
    (data.plans || []).forEach(function (p) {
      if (!p || !p.id) return;
      const rid = state.recordIds[p.id], h = state.hashes[p.id];
      if (rid && p.wecomRecordId !== rid) rows.push({ id: p.id, field: 'wecomRecordId', value: rid });
      if (h && p.wecomHash !== h) rows.push({ id: p.id, field: 'wecomHash', value: h });
    });
    if (!rows.length) return 0;
    await patcher.patchRows('plans', rows);
    return rows.length;
  }

  /* 清除标记：清 record_id 与指纹（状态文件 + 数据库行），清除后再次推送会重新建行
     （用于企微表里删过行、想重建的场景）。 */
  async function clearPushed() {
    state.pushed = {}; state.recordIds = {}; state.hashes = {}; save();
    try {
      const data = await snapshotData();
      const rows = [];
      (data.plans || []).forEach(function (p) {
        if (!p || !p.id) return;
        if (p.wecomRecordId) rows.push({ id: p.id, field: 'wecomRecordId', value: '' });
        if (p.wecomHash) rows.push({ id: p.id, field: 'wecomHash', value: '' });
      });
      if (rows.length) await patcher.patchRows('plans', rows);
    } catch (e) { if (log) log('清除数据库里的企微关联失败：' + e.message); }
    return { ok: true, pushedCount: 0, linkedCount: 0 };
  }
  function markPushed(ids) {
    (ids || []).forEach(id => { state.pushed[id] = Date.now(); });
    save();
    return { ok: true, pushedCount: Object.keys(state.pushed).length };
  }

  /* ---- 实时推送：数据保存后自动把「有改动且已更新状态」的安排写上去 ---- */
  /* 两次自动推送至少隔 15 秒：编辑一条安排会连存几次，没必要每次都打企微接口 */
  const AUTO_GAP = 15000;
  let autoTimer = 0, autoRunning = false, autoPending = false, lastAutoAt = 0;

  /* 自动推送的范围：本周 + 上周（周一到周日，14 天）。
     不扫全部历史，免得把多年前没推过的安排一次性灌进企微表。 */
  function autoWeekKeys() {
    const mon = mondayOf(new Date());
    const keys = [];
    for (let i = -7; i < 7; i++) keys.push(toKey(addDays(mon, i)));
    return keys;
  }

  /* 跑一次增量推送：只写「新建 / 内容变了」的，状态还是「未开始」的一律跳过（不算失败）。
   * 不写数据库行（persistDb:false）：这一步紧跟在用户保存之后，写库会把版本号推高，
   * 让用户下一次保存撞上「数据已被别人改过」。关联先攒在状态文件里，手动推送时补写进库。 */
  async function runAuto() {
    const cfg = wecom.get();
    if (!cfg.configured || !cfg.hasSchema) return { ok: false, status: 'error', error: '企微未配置' };
    if (autoRunning) { autoPending = true; return { ok: true, status: 'busy' }; }
    autoRunning = true;
    const result = { at: Date.now(), status: '', count: 0, detail: '' };
    try {
      const plan = planWeek(autoWeekKeys(), { data: await snapshotData(), includePushed: true });
      if (!plan.records.length) {
        result.status = 'skipped';
        result.detail = '没有改动，未写入';
      } else {
        const out = await dispatchPush(plan.records, plan.planIds, plan.rowIds, { persistDb: false });
        result.status = 'ok';
        result.count = out.count;
        result.detail = '自动推送 ' + out.count + ' 条（新建 ' + out.added + ' / 更新 ' + out.updated + '）';
      }
    } catch (e) {
      result.status = 'error';
      result.detail = e.message;
    } finally {
      autoRunning = false;
      lastAutoAt = Date.now();
    }
    state.lastAuto = result;
    save();
    if (log && result.status !== 'skipped') log('企微实时推送：' + result.detail);
    if (autoPending) { autoPending = false; onDataSaved(); }
    return { ok: result.status !== 'error', status: result.status, count: result.count,
      detail: result.detail, error: result.status === 'error' ? result.detail : '' };
  }

  /* 保存完调用：节流后跑一次；正在跑就记一笔，结束后再补跑（合并连续保存） */
  function onDataSaved() {
    if (!state.settings.auto) return;
    if (autoRunning) { autoPending = true; return; }
    if (autoTimer) return;
    const wait = Math.max(0, AUTO_GAP - (Date.now() - lastAutoAt));
    autoTimer = setTimeout(function () {
      autoTimer = 0;
      runAuto().catch(function (e) { if (log) log('企微实时推送异常：' + e.message); });
    }, wait);
  }

  /* 定时调度：到点执行一次，按 settings.weekday/time；每 60 秒检查 */
  let timer = 0, lastFireDay = '';
  function tick() {
    if (!state.settings.enabled) return;
    const n = new Date();
    const [h, m] = state.settings.time.split(':').map(Number);
    const dayKey = toKey(n);
    if (n.getDay() !== state.settings.weekday) return;
    if (n.getHours() !== h || n.getMinutes() < m) return;
    if (lastFireDay === dayKey) return;
    lastFireDay = dayKey;
    runWeekly().catch(e => { if (log) log('企微每周同步异常：' + e.message); });
  }
  function start() { if (!timer) timer = setInterval(tick, 60 * 1000); }
  function stop() {
    if (timer) { clearInterval(timer); timer = 0; }
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = 0; }
  }

  return { start, stop, tick, status, getSettings, setSettings, runWeekly,
    preview, pushRecords, clearPushed, markPushed, nextRunAt,
    onDataSaved, runAuto, autoWeekKeys, persistLinks, state: () => state };
}

module.exports = { createWecomSync, justEndedWeek, isTodo, isRetired, extract, sqlEngine, linkIdsOf, hashOf, pushOrder };
