/* ============================================================================
 * server/jobs.js —— 节假日定时同步（服务端常驻，页面关着也跑）
 *
 * 直接复用前端那份 holidays.js 里的 auto 模块：窗口判定、检索、抓正文、
 * 解析、合理性校验全都是同一套代码，服务端和浏览器不会算出两种结果。
 *
 * 规则和页面内自动获取完全一致：
 *   11/1 起进入窗口 → 每天试一次 → 拿到就永久停手 → 次年 1–2 月补漏 → 3–10 月不联网
 *
 * 抓到的数据存 data/holidays.json，由 /api/holidays 下发给页面；
 * 页面拿到后走同一套 merge()，所以内置数据、服务端数据、页面数据三处不冲突。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const TICK_MS = 60 * 60 * 1000;      // 每小时看一眼，真正的节流按「天」算

function createHolidayJob(dir, HolidayCN, log) {
  const dataFile = path.join(dir, 'holidays.json');
  const stateFile = path.join(dir, 'holidays-state.json');
  let store = { years: {} };
  let state = {};
  let timer = 0;
  let running = false;
  let lastRun = null;

  function readJson(file, dflt) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) || dflt; }
    catch (e) { return dflt; }
  }
  function writeJson(file, obj) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
    } catch (e) { if (log) log('写 ' + path.basename(file) + ' 失败：' + e.message); }
  }
  const pad2 = n => String(n).padStart(2, '0');
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };

  /* 启动时把磁盘上的数据灌进 HolidayCN，这样 covers() 立刻是准的 */
  function prime() {
    store = readJson(dataFile, { years: {} });
    state = readJson(stateFile, {});
    const docs = Object.keys(store.years).map(y => ({
      year: Number(y),
      days: (store.years[y] && store.years[y].days) || []
    })).filter(d => d.days.length);
    if (docs.length) {
      const r = HolidayCN.merge(docs);
      if (log) log('已载入服务端节假日数据：' + docs.map(d => d.year).join('、') + '（' + r.days + ' 天）');
    }
  }

  function targetYear(now) {
    const w = HolidayCN.auto.window(now);
    return w ? w.year : null;
  }

  function shouldTry(now) {
    const y = targetYear(now);
    if (!y) return { go: false, why: 'outside' };
    if (HolidayCN.covers(y)) return { go: false, why: 'done', year: y };
    const t = todayStr();
    if (state[y] && state[y].last === t) return { go: false, why: 'throttled', year: y };
    return { go: true, year: y };
  }

  async function sync(force) {
    if (running) return { status: 'busy' };
    running = true;
    const now = new Date();
    try {
      const plan = shouldTry(now);
      if (!force && !plan.go) {
        lastRun = { at: Date.now(), status: plan.why, year: plan.year || 0 };
        return { status: plan.why, year: plan.year || 0 };
      }
      const year = plan.year || (now.getFullYear() + 1);
      const r = await HolidayCN.auto.run({ year: year, force: true });
      state[year] = Object.assign({}, state[year], {
        last: todayStr(), note: r.status, at: Date.now()
      });
      state[year].tries = (state[year].tries || 0) + 1;
      writeJson(stateFile, state);

      if (r.status === 'ok') {
        /* r.list 就是 parsePaper 解析出来的原始日期，直接存，不反查 */
        const days = (r.list || []).map(d => ({ name: d.name || '', date: d.date, isOffDay: !!d.isOffDay }));
        store.years[year] = {
          days: days, url: r.url, at: Date.now(),
          sections: r.sections, count: days.length
        };
        writeJson(dataFile, store);
        if (log) log('节假日同步成功：' + year + ' 年 ' + days.length + ' 个日期（' + r.url + '）');
      } else if (log) {
        log('节假日同步：' + year + ' 年 → ' + r.status + (r.why ? '（' + r.why + '）' : ''));
      }

      lastRun = { at: Date.now(), status: r.status, year: year, days: r.days || 0 };
      return r;
    } catch (e) {
      if (log) log('节假日同步失败：' + ((e && e.message) || e));
      lastRun = { at: Date.now(), status: 'error', message: String((e && e.message) || e) };
      return { status: 'error', message: String((e && e.message) || e) };
    } finally {
      running = false;
    }
  }

  function start() {
    prime();
    /* 启动 5 秒后先试一次（不拖慢启动），之后每小时一次 */
    setTimeout(() => { sync(false).catch(() => {}); }, 5000);
    if (!timer) timer = setInterval(() => { sync(false).catch(() => {}); }, TICK_MS);
    if (timer.unref) timer.unref();
  }

  function stop() { if (timer) { clearInterval(timer); timer = 0; } }

  /* 给前端的快照：每个年份的天数 + 抓取时间 */
  function snapshot() {
    const years = {};
    Object.keys(store.years).forEach(y => {
      const it = store.years[y] || {};
      years[y] = {
        days: (it.days || []).length,
        at: it.at || 0,
        url: it.url || '',
        sections: it.sections || 0
      };
    });
    return {
      years: years,
      source: dataFile,
      nextWindow: HolidayCN.auto.nextOpen(new Date()),
      window: HolidayCN.auto.window(new Date()),
      lastRun: lastRun
    };
  }

  /* 前端要的原始日期（和 holiday-cn JSON 同构，直接丢给 merge） */
  function payload() {
    return Object.keys(store.years).map(y => ({
      year: Number(y),
      days: (store.years[y] && store.years[y].days) || []
    })).filter(d => d.days.length);
  }

  return { start: start, stop: stop, sync: sync, snapshot: snapshot, payload: payload, prime: prime };
}

module.exports = { createHolidayJob: createHolidayJob };
