/* 已排期待办在清单里可见 回归
 * 覆盖：未完成页签底部出现「已排期」一块（日期 + 时段 + 标题 + 项目）；
 *       主表不再重复这一条、未完成计数不含它、KPI 脚注点明「N 条已排期」；
 *       点「查看安排」直接开那条安排的只读详情；
 *       删掉安排 → 立刻回到主表、块消失；
 *       四象限筛选同时作用于这块；看板卡片上有「已排期」标记；已完成页签不出现这块。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8908, CDP = 8925;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ts-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = evm => {
      const m = JSON.parse(evm.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 900) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__tsErr = [];
      window.addEventListener('error', e => window.__tsErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__tsErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------------- 0. 造一条已排期待办 + 一条普通待办 ---------------- */
    const seeded = await ev(`(() => {
      const pid = (DATA.projects[0] || {}).id || '';
      DATA.logs = DATA.logs.filter(l => !/^ts_/.test(l.id));
      DATA.plans = (DATA.plans || []).filter(p => p.id !== 'ts_plan');
      /* 演示数据里本来就有排过期的事项：先摘掉，保证这块里只有下面这一条 */
      DATA.logs.forEach(l => { if (l.kind === 'todo' && l.id !== 'ts_todo') { l.planIds = []; l.planId = null; } });
      DATA.plans.push({ id: 'ts_plan', date: todayKey(), period: 'morning', status: 'todo',
        projectId: pid, title: '已排期测试用安排', kind: 'work', staffId: '', hours: 0,
        createdAt: Date.now(), updatedAt: Date.now() });
      DATA.logs.push({ id: 'ts_todo', kind: 'todo', status: 'open', title: '已排期的待办', date: todayKey(),
        dueDate: '', projectId: pid, priority: 'q1', detail: '', updates: [],
        planId: 'ts_plan', planIds: ['ts_plan'], createdAt: Date.now(), updatedAt: Date.now() });
      DATA.logs.push({ id: 'ts_free', kind: 'todo', status: 'open', title: '普通待办', date: todayKey(),
        dueDate: '', projectId: pid, priority: '', detail: '', updates: [],
        planId: null, planIds: [], createdAt: Date.now(), updatedAt: Date.now() });
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      state.todoView = 'list'; state.todoPriority = 'all'; state.itemProject = 'all';
      save(); render();
      return { pid, today: todayKey(), cn: fmtCN(todayKey()), period: PLAN_PERIOD.morning.label };
    })()`);
    await settle();

    const read = () => ev(`(() => {
      const box = document.querySelector('.sched-box');
      const rows = box ? Array.from(box.querySelectorAll('.sched-row')) : [];
      const tableTitles = Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(b => b.textContent);
      const seg = Array.from(document.querySelectorAll('.seg button')).map(b => b.textContent);
      const foot = Array.from(document.querySelectorAll('.stat-card')).map(c => c.textContent).join(' | ');
      return {
        hasBox: !!box,
        head: box ? box.querySelector('.sched-head').textContent : '',
        n: rows.length,
        when: rows.length ? rows[0].querySelector('.sched-when').textContent : '',
        title: rows.length ? rows[0].querySelector('.sched-title').textContent : '',
        proj: rows.length ? rows[0].querySelector('.sched-proj').textContent : '',
        hasBtn: rows.length ? !!rows[0].querySelector('[data-action="open-sched-plan"]') : false,
        tableTitles, seg, foot,
        openN: DATA.logs.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l)).length
      };
    })()`);

    /* ---------------- 1. 未完成页签里能看见它 ---------------- */
    const v1 = await read();
    check(v1.hasBox && v1.n === 1, '未完成页签底部出现「已排期」一块：' + JSON.stringify([v1.hasBox, v1.n]));
    check(/已排期 1 条/.test(v1.head), '块头写清条数：' + v1.head.slice(0, 30));
    check(v1.when.indexOf(seeded.cn) >= 0 && v1.when.indexOf(seeded.period) >= 0,
      '行上写明排在哪天哪个时段：' + v1.when);
    check(v1.title === '已排期的待办' && v1.hasBtn, '行上带标题与「查看安排」按钮');
    check(v1.proj.trim().length > 0, '行上带关联项目：' + v1.proj);

    /* ---------------- 2. 主表不重复、计数不含它 ---------------- */
    check(v1.tableTitles.indexOf('已排期的待办') < 0, '主表里不再重复这一条（不占未完成的坑）');
    check(v1.tableTitles.indexOf('普通待办') >= 0, '普通待办仍在主表');
    check(v1.seg.some(s => s === '未完成 ' + v1.openN), '未完成计数只算没排期的：' + JSON.stringify([v1.seg[0], v1.openN]));
    check(/1 条已排期/.test(v1.foot), 'KPI 脚注点明还有几条已排期：' + v1.foot.replace(/\s+/g, ' ').slice(0, 120));

    /* ---------------- 3. 点「查看安排」直接跳过去 ---------------- */
    const open1 = await ev(`(async () => {
      document.querySelector('[data-action="open-sched-plan"]').click();
      await new Promise(r => setTimeout(r, 400));
      const ro = document.querySelector('.plan-ro[data-ro-plan]');
      return { open: !!ro, plan: ro ? ro.dataset.roPlan : '', from: ro ? ro.dataset.roFrom : '',
        title: (document.querySelector('#modal .modal-title') || {}).textContent || '' };
    })()`);
    check(open1.open && open1.plan === 'ts_plan', '点「查看安排」打开对应的那条安排：' + JSON.stringify(open1));
    check(open1.from === 'todo-sched' && /工作安排详情/.test(open1.title),
      '入口标明来自待办清单，标题是工作安排详情：' + open1.title);

    /* ---------------- 4. 删掉安排 → 立刻回到主表 ---------------- */
    const back = await ev(`(async () => {
      closeModal();
      const p = DATA.plans.find(x => x.id === 'ts_plan');
      const l = DATA.logs.find(x => x.id === 'ts_todo');
      DATA.plans = DATA.plans.filter(x => x.id !== 'ts_plan');
      l.planIds = []; l.planId = null;   // 与删安排时同步清引用
      if (p) p.__gone = true;
      save(); render();
      await new Promise(r => setTimeout(r, 200));
      const box = !!document.querySelector('.sched-box');
      const tableTitles = Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(b => b.textContent);
      const seg = Array.from(document.querySelectorAll('.seg button')).map(b => b.textContent);
      const openN = DATA.logs.filter(x => x.kind === 'todo' && logOpen(x) && !isScheduled(x)).length;
      return { box, tableTitles, seg, openN };
    })()`);
    check(!back.box, '安排没了，「已排期」块随之收起');
    check(back.tableTitles.indexOf('已排期的待办') >= 0, '这条待办自动回到主表（未完成）');
    check(back.seg.some(s => s === '未完成 ' + back.openN) && back.openN === v1.openN + 1,
      '未完成计数把它算回来（+1）：' + JSON.stringify([back.seg[0], back.openN]));

    /* ---------------- 5. 四象限筛选同时作用于这块 ---------------- */
    const prFiltered = await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id || '';
      DATA.plans.push({ id: 'ts_plan2', date: todayKey(), period: 'afternoon', status: 'todo',
        projectId: pid, title: '再排一次', kind: 'work', staffId: '', hours: 0,
        createdAt: Date.now(), updatedAt: Date.now() });
      const l = DATA.logs.find(x => x.id === 'ts_todo');
      l.planIds = ['ts_plan2']; l.planId = 'ts_plan2';
      state.todoPriority = 'none'; save(); render();
      await new Promise(r => setTimeout(r, 150));
      const none = { box: !!document.querySelector('.sched-box') };
      state.todoPriority = 'q1'; render();
      await new Promise(r => setTimeout(r, 150));
      const q1 = { box: !!document.querySelector('.sched-box'),
        when: (document.querySelector('.sched-when') || {}).textContent || '' };
      state.todoPriority = 'all'; render();
      return { none, q1 };
    })()`);
    check(!prFiltered.none.box, '筛「未分类」时不显示已排期的那条（它标了重要紧急）');
    check(prFiltered.q1.box && prFiltered.q1.when.indexOf('下午') >= 0,
      '筛「重要紧急」时出现，时段跟着新的安排走：' + prFiltered.q1.when);

    /* ---------------- 6. 看板卡片上有「已排期」标记 ---------------- */
    const board = await ev(`(async () => {
      state.todoView = 'board'; render();
      await new Promise(r => setTimeout(r, 200));
      const card = Array.prototype.find.call(document.querySelectorAll('.ik-card'),
        c => /已排期的待办/.test(c.textContent || ''));
      const tag = card ? Array.prototype.find.call(card.querySelectorAll('.tag'), t => t.textContent === '已排期') : null;
      return { has: !!card, tag: tag ? tag.title : '', box: !!document.querySelector('.sched-box') };
    })()`);
    check(board.has && /安排/.test(board.tag), '看板卡片上标了「已排期」并解释去哪交代：' + board.tag);
    check(!board.box, '看板视图不重复出「已排期」块');

    /* ---------------- 7. 已完成页签不出这块 ---------------- */
    const doneTab = await ev(`(async () => {
      state.todoView = 'list'; state.todoFilter = 'done'; render();
      await new Promise(r => setTimeout(r, 150));
      const box = !!document.querySelector('.sched-box');
      const titles = Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(b => b.textContent);
      state.todoFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 150));
      const allTitles = Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(b => b.textContent);
      return { box, titles, allTitles };
    })()`);
    check(!doneTab.box, '「已完成」页签不出现「已排期」块');
    check(doneTab.allTitles.indexOf('已排期的待办') >= 0, '「全部」页签里这条照旧在（带安排徽章）');

    const errs = await ev(`window.__tsErr || []`);
    check(!errs.length, '全程没有未捕获异常：' + JSON.stringify(errs));

    console.log('\n已排期待办在清单里可见：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
