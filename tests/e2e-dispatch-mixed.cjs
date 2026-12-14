/* 我要派单 · 「我 + 别人」混合安排两栏都显示
 * 场景：项目经理是我，实施人员里既有我也有别人（如徐子君 + 齐荣典）——
 *   旧的 dispatchOnlyOf 因为「实施里有我」整条判成自己的活，齐荣典那份没人派单。
 * 现在拆成两个判定：
 *   dispatchQueueOf（派单栏入选）：经理是我 + 实施里有别人 → 混合的要派单
 *   dispatchOnlyOf（复核栏排除）：经理是我 + 实施里没我   → 混合的仍要我复核签字
 * 覆盖：混合条同时出现在两栏、纯别人只在派单、纯自己只在复核、未指定只在复核、
 *      计数口径一致、两栏各自可操作、未派单提醒包含混合条。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8854, CDP = 9388;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-dispatch-mixed-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = async () => ev(`new Promise(r => setTimeout(r, 420))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__mixErr = []; window.addEventListener('error', e => window.__mixErr.push(String(e.message||e)));`);

    const made = await ev(`(() => {
      /* 未派单红条只在月底窗口出现：把用例里的「今天」固定在当月 28 日 */
      const RealDate = Date;
      const endMs = RealDate.parse(todayKey().slice(0, 8) + '28T12:00:00');
      window.Date = class extends RealDate {
        constructor(...args) { if (!args.length) super(endMs); else super(...args); }
      };
      const ppl = DATA.people.filter(p => p.type === 'internal').slice(0, 3);
      const me = ppl[0].id, other = ppl[1].id, third = ppl[2].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      DATA.projects.push({ id: 'mx_p1', name: '混合派单测试项目', code: 'MX-001', managerId: me,
        color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      const mk = (id, title, staffIds) => ({
        id: id, projectId: 'mx_p1', title: title, date: todayKey(), period: 'morning', status: 'todo',
        staffIds: staffIds, staff: staffIds.map(personName).join('、'), createdAt: Date.now(),
        dispatchRv: '', checkin: 'yes', hoursRv: 'yes'
      });
      DATA.plans.push(mk('mx_mixed', '我+齐荣典两个人干的活', [me, other]));
      DATA.plans.push(mk('mx_other', '派给别人干的活', [third]));
      DATA.plans.push(mk('mx_self', '我自己干的活', [me]));
      DATA.plans.push(mk('mx_none', '还没指定实施人员的活', []));
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'day';
      state.reviewDate = todayKey(); state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7); state.settleIncludeFuture = true;
      render();
      return { me: personName(me), other: personName(other), third: personName(third) };
    })()`);
    check(!!made.me && !!made.other && !!made.third, '种子就位：我=' + made.me + '，别人=' + made.other + ' / ' + made.third);
    await settle();

    /* 1. 两个判定拆开 */
    const pred = await ev(`(() => {
      const get = id => DATA.plans.find(p => p.id === id);
      return ['mx_mixed','mx_other','mx_self','mx_none'].map(id => ({
        id, queue: dispatchQueueOf(get(id)), only: dispatchOnlyOf(get(id))
      }));
    })()`);
    const q = Object.fromEntries(pred.map(x => [x.id, x]));
    check(q.mx_mixed.queue && !q.mx_mixed.only, '混合条：进派单栏、不从复核摘掉：' + JSON.stringify(q.mx_mixed));
    check(q.mx_other.queue && q.mx_other.only, '纯别人的活：进派单栏、从复核摘掉：' + JSON.stringify(q.mx_other));
    check(!q.mx_self.queue && !q.mx_self.only, '我自己干的活：两判定都 false：' + JSON.stringify(q.mx_self));
    check(!q.mx_none.queue && !q.mx_none.only, '未指定实施人员：两判定都 false：' + JSON.stringify(q.mx_none));

    /* 2. 按时间复核：混合条仍在（我那份要签字），纯别人的不在 */
    const timeIds = await ev(`Array.from(document.querySelectorAll('.review-table .wk-link')).map(a => a.dataset.id)`);
    check(timeIds.includes('mx_mixed') && timeIds.includes('mx_self') && timeIds.includes('mx_none') &&
      !timeIds.includes('mx_other'), '按时间复核里：混合条在、纯别人的不在：' + JSON.stringify(timeIds));

    /* 3. 我要派单：混合条 + 纯别人的都在 */
    await ev(`(() => { state.reviewDim = 'dispatch'; state.reviewFilter = 'all'; render(); })()`);
    await settle();
    const dq = await ev(`(() => ({
      ids: Array.from(document.querySelectorAll('.dispatch-table .wk-link, .review-table .wk-link')).map(a => a.dataset.id),
      kpis: Array.from(document.querySelectorAll('.stat-card')).map(c => c.textContent.replace(/\\s+/g,' ').trim()),
      chips: Array.from(document.querySelectorAll('.filter-bar .seg button')).map(c => c.textContent.replace(/\\s+/g,' ').trim()),
      title: (document.querySelector('.modal-title')||{}).textContent || ''
    }))()`);
    check(dq.ids.includes('mx_mixed') && dq.ids.includes('mx_other') &&
      !dq.ids.includes('mx_self') && !dq.ids.includes('mx_none'),
      '我要派单里：混合条与纯别人的都在，我自己 / 未指定的不在：' + JSON.stringify(dq.ids));
    check(dq.kpis.some(t => /未派单\s*2/.test(t)), '派单栏 KPI 未派单 2 条（含混合条）：' + JSON.stringify(dq.kpis));
    check(dq.chips.some(t => /未派单\s*2/.test(t)), '筛选条未派单 2 条：' + JSON.stringify(dq.chips));

    /* 4. 顶部未派单提醒把混合条算进去 */
    const alert = await ev(`(() => { const b = document.querySelector('[data-dispatch-alert]');
      return { n: b ? b.dataset.dispatchAlert : '', text: b ? b.textContent.replace(/\\s+/g,' ').trim() : '' }; })()`);
    check(alert.n === '2' && /未派单/.test(alert.text), '未派单提醒数是 2（含混合条）：' + JSON.stringify(alert));

    /* 5. 复核完成率脚注 / 日历角标同口径 */
    const aside = await ev(`(() => {
      state.reviewDim = 'time'; render();
      const foot = Array.from(document.querySelectorAll('.stat-foot')).map(x=>x.textContent).join(' ');
      const day = reviewDayState(todayKey());
      return { foot: foot.replace(/\\s+/g,' ').trim(), meta: day.meta,
        mineIds: day.mine.map(p=>p.id) };
    })()`);
    check(/我要派单 2/.test(aside.foot), '复核完成率脚注写「我要派单 2」：' + aside.foot);
    /* 当天既有自己的活又有派单时，日历 meta 优先显示「我的活 3 条」（含混合条），
       不显示派单数——这是原有设计，这里只确认混合条被算进自己的活里 */
    check(/3 条/.test(aside.meta), '日历当天算进自己的活 3 条（含混合条）：' + aside.meta);
    check(aside.mineIds.includes('mx_mixed') && !aside.mineIds.includes('mx_other'),
      '日历「我的活」含混合条、不含纯别人的：' + JSON.stringify(aside.mineIds));

    /* 6. 两栏各自可操作：派单栏派单、复核栏签字，互不串 */
    const flow = await ev(`(async () => {
      const p = DATA.plans.find(x => x.id === 'mx_mixed');
      const before = { dispatch: !!dispatchOk(p), confirmed: !!isConfirmed(p) };
      p.dispatchRv = 'yes'; p.dispatchPeople = {};   /* 分人状态重新从原安排继承 */
      state.reviewDim = 'dispatch'; render();
      const task = dispatchQueuePlans().find(x => x.pid === 'mx_mixed');
      const inQueue = !!task;
      const stage = dispatchStageOf(task);
      return { before: before, inQueue: inQueue, stage: stage, confirmed: !!isConfirmed(p) };
    })()`);
    check(flow.inQueue && flow.stage === 'done' && !flow.confirmed,
      '混合条在派单栏能单独派单，不会顺手替我那份复核签字：' + JSON.stringify(flow));

    const errs = await ev(`window.__mixErr`);
    check(!errs.length, '全程没有未捕获异常：' + JSON.stringify(errs));

    console.log('\n混合派单两栏显示：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
