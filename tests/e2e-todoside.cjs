/* 工作安排右侧待办栏 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8821, CDP = 9356;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-todoside-'));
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
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* ---------------- 造数据：3 条未排期（1 条无项目）+ 2 条已排期 + 1 条已完成 ---------------- */
    const setup = await ev(`(() => {
      localStorage.removeItem('pwb_todo_side_v1');
      DATA.logs.length = 0;
      const day = n => toKey(addDays(fromKey(todayKey()), n));
      const proj = (DATA.projects[0] || { id: '' }).id;
      const mk = (id, title, extra) => DATA.logs.push(Object.assign({
        id: id, kind: 'todo', title: title, status: 'open', projectId: proj, date: day(0),
        createdAt: Date.now() - 86400000 * 3, updatedAt: Date.now() - 86400000 * 9, updates: []
      }, extra || {}));
      mk('t1', '广州期货交易所产品培训');
      mk('t2', '华兴银行互联网出口防火墙策略梳理与收敛');
      mk('t3', '没有挂项目的待办', { projectId: '' });
      const mkPlan = (id, n) => { DATA.plans.push({ id: id, date: day(n), projectId: proj, title: '配套安排' + id,
        status: 'todo', period: 'allday', kind: '', staffIds: [], createdAt: 1 }); return id; };
      const pa = mkPlan('pl-a', 0), pb = mkPlan('pl-b', -1);
      mk('t4', '整理本周割接验收材料', { planIds: [pa] });
      mk('t5', 'ADBOS 无 NTA 盲区排查', { planIds: [pb], date: day(-1) });
      mk('t6', '这条已经做完了', { status: 'resolved' });
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'calendar'; state.selectedProjectId = '';
      render();
      return { logs: DATA.logs.length };
    })()`);
    check(setup.logs === 6, '构造 6 条待办（5 条未完成 + 1 条已完成）');

    /* 侧栏「待办备忘」红数字：和待办页签同口径，只数未完成且未排期的 */
    const badge0 = await ev(`(() => {
      const dot = document.getElementById('navIssuesDot');
      return { hidden: dot.hidden, text: dot.textContent.trim(), expect: openTodos().length, title: dot.title };
    })()`);
    check(!badge0.hidden && badge0.text === String(badge0.expect) && badge0.expect === 3,
      '侧栏待办徽章显示未完成数：' + badge0.text + '（' + badge0.title + '）');

    /* ---------------- 结构：侧栏在、分组对、信息齐 ---------------- */
    const s0 = await ev(`(() => {
      const side = document.querySelector('.todo-side');
      const shell = document.querySelector('.cal-shell');
      const rows = Array.from(side.querySelectorAll('.ts-row'));
      const byTitle = t => rows.find(r => r.textContent.indexOf(t) >= 0);
      const m1 = byTitle('广州期货交易所产品培训');
      const m4 = byTitle('整理本周割接验收材料');
      const m5 = byTitle('ADBOS 无 NTA 盲区排查');
      return {
        has: !!side, shell: !!shell,
        width: side ? Math.round(side.getBoundingClientRect().width) : 0,
        head: (side.querySelector('.ts-head-title') || {}).textContent.trim(),
        secs: Array.from(side.querySelectorAll('.ts-sec')).map(x => x.textContent.replace(/\\s+/g, ' ').trim()),
        order: side.textContent.indexOf('未排期') < side.textContent.indexOf('已排期'),
        rows: rows.length,
        doneShown: /这条已经做完了/.test(side.textContent),
        meta1: m1 ? (m1.querySelector('.ts-meta') || {}).textContent : '',
        meta3: (byTitle('没有挂项目的待办') || { querySelector: () => ({ textContent: '' }) })
          .querySelector('.ts-meta').textContent,
        check: rows.length ? rows[0].querySelectorAll('.ts-check').length : 0,
        sched: rows.length ? rows[0].querySelectorAll('.ts-sched').length : 0,
        foot: (side.querySelector('.ts-all') || {}).textContent.trim(),
        sideText: side.textContent
      };
    })()`);
    check(s0.has && s0.shell, '工作安排页出现待办侧栏，日历被包进 .cal-shell');
    check(s0.width >= 240 && s0.width <= 280, '侧栏宽度固定在 ~258px：' + s0.width);
    check(/待办 3/.test(s0.head), '标题只数未排期的待办：' + s0.head);
    check(s0.secs.length === 1 && /待排期\s*3/.test(s0.secs[0]),
      '只列还没排期的待办，不再分组显示「已排期」：' + JSON.stringify(s0.secs));
    check(s0.rows === 3 && !s0.doneShown, '只列未排期的待办，已完成的不出现：' + s0.rows);
    check(/星海|集团|项目/.test(s0.meta1) || s0.meta1.length > 0, '行内有项目名兜底：' + s0.meta1);
    check(/未关联项目/.test(s0.meta3), '没挂项目的待办明确标出来：' + s0.meta3);
    check(!/整理本周割接验收材料/.test(s0.sideText), '已排到今天的待办不再挤在待办侧栏');
    check(!/ADBOS 无 NTA 盲区排查/.test(s0.sideText), '排期已过的待办也不再出现在待办侧栏');
    check(s0.check === 1 && s0.sched === 1, '每行都有勾选圈和「排期」按钮');
    check(/查看全部待办（3）/.test(s0.foot), '底部「查看全部待办」计数同步剔除已排期：' + s0.foot);

    /* 已排期的事项到待办页「全部」筛选里追溯，日期与逾期标记都还在（独立「已排期」tab 已去掉） */
    const noSchedTab = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; render();
      const gone = !document.querySelector('[data-action="todo-filter"][data-value="scheduled"]');
      return gone;
    })()`);
    check(noSchedTab, '待办页已无独立的「已排期」筛选 tab');
    const scheduledView = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'all'; render();
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      state.todoFilter = 'open'; state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'calendar'; render();
      return rows.map(r => r.textContent.replace(/\\s+/g, ' ').trim());
    })()`);
    check(/整理本周割接验收材料/.test(scheduledView.join('|')) &&
      /ADBOS 无 NTA 盲区排查/.test(scheduledView.join('|')), '已排期待办在「全部」筛选里仍可追溯');
    check(/已逾期/.test(scheduledView.join('|')), '「全部」里已排期项仍标出逾期日期');

    /* ---------------- 点标题看详情 ---------------- */
    const detail = await ev(`(async () => {
      const row = Array.from(document.querySelectorAll('.todo-side .ts-row'))
        .find(r => /广州期货交易所产品培训/.test(r.textContent));
      row.querySelector('.ts-title').click();
      await new Promise(r => setTimeout(r, 120));
      const layer = document.getElementById('modalLayer');
      const m = document.getElementById('modal');
      const out = { open: !layer.hidden, title: m.textContent.indexOf('广州期货交易所产品培训') >= 0,
        follow: !!m.querySelector('[data-action="log-follow-open"]') };
      closeModal();
      return out;
    })()`);
    check(detail.open && detail.title && detail.follow, '点标题弹出跟进详情（含跟进流水入口）');

    /* ---------------- 勾选完成 ---------------- */
    const done = await ev(`(() => {
      const row = Array.from(document.querySelectorAll('.todo-side .ts-row'))
        .find(r => /广州期货交易所产品培训/.test(r.textContent));
      row.querySelector('.ts-check').click();
      const l = DATA.logs.find(x => x.id === 't1');
      const side = document.querySelector('.todo-side');
      return {
        status: l.status, updates: (l.updates || []).length,
        hasResolvedAt: !!l.resolvedAt,
        head: (side.querySelector('.ts-head-title') || {}).textContent.trim(),
        still: /广州期货交易所产品培训/.test(side.textContent),
        nextTitle: (side.querySelector('.ts-row .ts-title') || {}).textContent || ''
      };
    })()`);
    check(done.status === 'resolved' && done.updates === 1 && done.hasResolvedAt,
      '点勾选把待办标成已完成，并留一条跟进流水');
    check(/待办 2/.test(done.head) && !done.still, '勾完立刻从侧栏消失，计数减到 2：' + done.head);

    /* ---------------- 新增待办 ---------------- */
    const addNew = await ev(`(async () => {
      document.querySelector('.todo-side [data-action="new-log"][data-kind="todo"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formLogEdit');
      const out = { open: !!f, kind: f ? f.elements.kind.value : '' };
      closeModal();
      return out;
    })()`);
    check(addNew.open && addNew.kind === 'todo', '右上角「+」直接开新增待办，类型已预选：' + addNew.kind);

    /* ---------------- 收起 / 展开 + 记住状态 ---------------- */
    const collapse = await ev(`(() => {
      const wideBefore = document.querySelector('.cal-main').getBoundingClientRect().width;
      document.querySelector('.todo-side [data-action="todo-side-toggle"]').click();
      const shell = document.querySelector('.cal-shell');
      const main = document.querySelector('.cal-main');
      const btn = document.querySelector('.week-toolbar .todo-open-btn');
      const sr = shell.getBoundingClientRect(), mr = main.getBoundingClientRect();
      const out = {
        sideGone: !document.querySelector('.todo-side'),
        noTab: !document.querySelector('.todo-side-tab'),
        collapsedClass: shell.classList.contains('is-collapsed'),
        btnText: btn ? btn.textContent.trim() : '',
        inToolbar: !!document.querySelector('.week-toolbar-right .todo-open-btn'),
        fullWidth: Math.abs(mr.width - sr.width) < 1,
        mainWidth: Math.round(mr.width),
        wideBefore: Math.round(wideBefore),
        stored: localStorage.getItem('pwb_todo_side_v1')
      };
      render();                                  // 重新渲染：收起状态要能记住
      out.afterRender = !document.querySelector('.todo-side') &&
        !!document.querySelector('.week-toolbar .todo-open-btn');
      document.querySelector('.todo-open-btn').click();
      out.reopened = !!document.querySelector('.todo-side');
      out.btnGone = !document.querySelector('.todo-open-btn');
      out.storedBack = localStorage.getItem('pwb_todo_side_v1');
      return out;
    })()`);
    check(collapse.sideGone && collapse.collapsedClass && collapse.noTab,
      '点「收起」后侧栏整条移出，不再留竖标签');
    check(collapse.inToolbar && /待办/.test(collapse.btnText),
      '展开入口挪到工具栏右上角的「待办 N」按钮：' + collapse.btnText);
    check(collapse.fullWidth && collapse.mainWidth > collapse.wideBefore,
      '收起后日历吃满整行，不再白占一列：' + collapse.wideBefore + ' → ' + collapse.mainWidth);
    check(collapse.stored === '0' && collapse.afterRender,
      '收起状态写进本地偏好，刷新 / 重绘后仍是收起的');
    check(collapse.reopened && collapse.btnGone && collapse.storedBack === '1',
      '点工具栏按钮能展开，并记住展开状态');

    /* ---------------- 表格 / 月 / 年视图都带着侧栏；别的页面没有 ---------------- */
    const views = await ev(`(() => {
      const out = {};
      const hasSide = () => !!document.querySelector('.todo-side');
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table'; render(); out.table = hasSide();
      state.planRange = 'month'; state.weekView = 'calendar'; render(); out.month = hasSide();
      state.planRange = 'year'; render(); out.year = hasSide();
      state.planRange = 'week'; state.weekView = 'calendar'; render(); out.week = hasSide();
      state.view = 'projects'; state.projectView = 'table'; render(); out.projects = hasSide();
      return out;
    })()`);
    check(views.week && views.table && views.month && views.year,
      '周日历 / 表格 / 月 / 年四种看法都带待办栏：' + JSON.stringify(views));
    check(!views.projects, '待办栏只在工作安排出现，项目档案等页面不受影响');

    /* ---------------- 空态 ---------------- */
    const empty = await ev(`(() => {
      DATA.logs.forEach(l => { if (l.kind === 'todo') l.status = 'resolved'; });
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'calendar'; render();
      const side = document.querySelector('.todo-side');
      return { text: side.textContent, rows: side.querySelectorAll('.ts-row').length,
        head: (side.querySelector('.ts-head-title') || {}).textContent.trim() };
    })()`);
    check(empty.rows === 0 && /没有未完成的待办/.test(empty.text), '没有待办时给空态文案，不显示空分组');
    check(/待办 0/.test(empty.head), '空态时标题计数是 0：' + empty.head);
    check(await ev(`document.getElementById('navIssuesDot').hidden`), '待办清零后侧栏红数字消失');

    /* ---------------- 长列表：勾一条不把滚动弹回顶部 ---------------- */
    const scroll = await ev(`(() => {
      DATA.logs.length = 0;
      const proj = (DATA.projects[0] || { id: '' }).id;
      for (let i = 0; i < 24; i++) DATA.logs.push({ id: 'n' + i, kind: 'todo', title: '批量待办 ' + i,
        status: 'open', projectId: proj, date: todayKey(), createdAt: 1, updatedAt: Date.now(), updates: [] });
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'calendar'; render();
      const dot = document.getElementById('navIssuesDot');
      const badge = { hidden: dot.hidden, text: dot.textContent.trim() };
      const body = document.querySelector('.ts-body');
      body.scrollTop = 120;
      const before = body.scrollTop;
      const row = Array.from(document.querySelectorAll('.todo-side .ts-row'))
        .find(r => /批量待办 3$/.test(r.textContent.trim()));
      // 找到列表里靠后的那条，勾掉后再看滚动位置
      const target = document.querySelectorAll('.todo-side .ts-row')[5];
      target.querySelector('.ts-check').click();
      const after = document.querySelector('.ts-body').scrollTop;
      return { before: before, after: after, rows: document.querySelectorAll('.todo-side .ts-row').length, badge: badge };
    })()`);
    check(scroll.before > 0 && Math.abs(scroll.after - scroll.before) <= 2,
      '长列表里勾掉一条，滚动位置留在原处：' + scroll.before + ' → ' + scroll.after);
    check(!scroll.badge.hidden && scroll.badge.text === '24', '待办增加后侧栏红数字同步刷新为 24');

    /* ---------------- 底部「查看全部」跳待办页 ---------------- */
    const foot = await ev(`(() => {
      document.querySelector('.todo-side .ts-all').click();
      return { view: state.view, tab: state.issueTab };
    })()`);
    check(foot.view === 'issues' && foot.tab === 'todo', '底部入口跳到「待办」清单页：' + JSON.stringify(foot));

    /* ---------------- 三档页签：待办 / 问题 / 安排（未来的） ---------------- */
    const tabSetup = await ev(`(() => {
      localStorage.removeItem('pwb_todo_side_tab_v1');
      const day = n => toKey(addDays(fromKey(todayKey()), n));
      const proj = (DATA.projects[0] || {}).id || '';
      DATA.logs.length = 0; DATA.plans.length = 0;
      DATA.logs.push(
        { id: 'i1', kind: 'issue', title: '核心交换机光模块告警', status: 'open', projectId: proj, date: day(-6),
          createdAt: Date.now() - 864e5 * 8, updatedAt: Date.now() - 864e5 * 8, updates: [] },
        { id: 'i2', kind: 'issue', title: 'VPN 账号权限异常', status: 'doing', projectId: '', date: day(-1),
          createdAt: Date.now() - 864e5, updatedAt: Date.now() - 864e5, updates: [] },
        { id: 'i3', kind: 'issue', title: '已经处理完的问题', status: 'resolved', projectId: proj, date: day(-9),
          createdAt: 1, updatedAt: 1, updates: [] },
        { id: 't1', kind: 'todo', title: '整理验收材料', status: 'open', projectId: proj, date: day(0),
          planIds: [], createdAt: 1, updatedAt: Date.now(), updates: [] });
      DATA.plans.push(
        { id: 'a0', date: day(0), projectId: proj, title: '今天的割接', status: 'todo', period: 'morning', kind: '', staffIds: [] },
        { id: 'a1', date: day(1), projectId: proj, title: '明天的培训', status: 'todo', period: 'afternoon', kind: '', staffIds: [] },
        { id: 'a2', date: day(4), projectId: proj, title: '后面的巡检', status: 'todo', period: 'allday', kind: '', staffIds: [] },
        { id: 'ap', date: day(-2), projectId: proj, title: '昨天已经过去的活', status: 'todo', period: 'allday', kind: '', staffIds: [] },
        { id: 'ad', date: day(2), projectId: proj, title: '已经完成的活', status: 'done', period: 'allday', kind: '', staffIds: [] },
        { id: 'al', date: day(3), projectId: proj, title: '请假', status: 'todo', period: 'allday', kind: 'leave', staffIds: [] });
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'calendar'; render();
      const tabs = Array.from(document.querySelectorAll('.todo-side .ts-tab'));
      return { n: tabs.length, labels: tabs.map(t => t.textContent.trim()),
        active: (document.querySelector('.todo-side .ts-tab.active') || {}).dataset.tab,
        label: (document.querySelector('.todo-side .ts-tab.active') || {}).textContent.trim() };
    })()`);
    check(tabSetup.n === 3 && /^待办/.test(tabSetup.labels[0]) && /^问题/.test(tabSetup.labels[1]) &&
      /^安排/.test(tabSetup.labels[2]), '侧栏顶部有三档页签：待办 / 问题 / 安排 —— ' + tabSetup.labels.join(' | '));
    check(tabSetup.active === 'todo', '默认停在「待办」这一档');

    /* ---------------- 问题档 ---------------- */
    const issueTab = await ev(`(() => {
      document.querySelector('.todo-side .ts-tab[data-tab="issue"]').click();
      const side = document.querySelector('.todo-side');
      const rows = Array.from(side.querySelectorAll('.ts-row')).map(r => ({
        t: r.querySelector('.ts-title').textContent.trim(),
        m: r.querySelector('.ts-meta').textContent.trim(),
        dot: !!r.querySelector('.ts-dot.is-stale') }));
      return {
        head: side.querySelector('.ts-head-title').textContent.trim(),
        secs: Array.from(side.querySelectorAll('.ts-sec')).map(s => s.textContent.trim()),
        rows: rows,
        foot: side.querySelector('.ts-all').textContent.trim(),
        add: (side.querySelector('.ts-head-acts [data-action="new-log"]') || {}).dataset
          ? side.querySelector('.ts-head-acts [data-action="new-log"]').dataset.kind : '',
        stored: localStorage.getItem('pwb_todo_side_tab_v1'),
        active: (document.querySelector('.todo-side .ts-tab.active') || {}).dataset.tab
      };
    })()`);
    check(issueTab.active === 'issue' && /问题 2$/.test(issueTab.head), '切到「问题」档，标题变成问题条数：' + issueTab.head);
    check(JSON.stringify(issueTab.rows.map(r => r.t)) === JSON.stringify(['核心交换机光模块告警', 'VPN 账号权限异常']),
      '只列未解决的问题，久未跟进的排前面：' + issueTab.rows.map(r => r.t).join(' / '));
    check(!issueTab.rows.some(r => /已经处理完/.test(r.t)), '已解决的问题不进侧栏');
    check(issueTab.secs.length === 2 && /待催办\s*1/.test(issueTab.secs[0]) && /跟进中\s*1/.test(issueTab.secs[1]),
      '问题按「待催办 / 跟进中」分组：' + issueTab.secs.join(' | '));
    check(/待处理/.test(issueTab.rows[0].m) && /天未跟进/.test(issueTab.rows[0].m) && issueTab.rows[0].dot,
      '问题行显示状态、项目与「N 天未跟进」，久未动的点标红：' + issueTab.rows[0].m);
    check(issueTab.rows[1].dot === false, '刚跟进过的问题不标红');
    check(/查看全部问题/.test(issueTab.foot), '问题档底部是「查看全部问题」：' + issueTab.foot);
    check(issueTab.add === 'issue', '问题档右上角「+」新建的是问题：' + issueTab.add);
    check(issueTab.stored === 'issue', '切档写进本地偏好');

    const issueOpen = await ev(`(async () => {
      const row = document.querySelector('.todo-side .ts-row');
      row.querySelector('.ts-title').click();
      await new Promise(r => setTimeout(r, 120));
      const m = document.getElementById('modal');
      const out = { title: m.textContent.indexOf('核心交换机光模块告警') >= 0, follow: !!m.querySelector('[data-action="log-follow-open"]') };
      closeModal();
      const row2 = document.querySelector('.todo-side .ts-row');
      row2.querySelector('.ts-sched').click();
      await new Promise(r => setTimeout(r, 120));
      out.again = document.getElementById('modal').textContent.indexOf('核心交换机光模块告警') >= 0;
      closeModal();
      return out;
    })()`);
    check(issueOpen.title && issueOpen.follow && issueOpen.again, '点问题标题或右侧跟进入口都能打开跟进详情');

    /* ---------------- 安排档 ---------------- */
    const planTab = await ev(`(() => {
      document.querySelector('.todo-side .ts-tab[data-tab="plan"]').click();
      const side = document.querySelector('.todo-side');
      const rows = Array.from(side.querySelectorAll('.ts-row')).map(r => ({
        t: r.querySelector('.ts-title').textContent.trim(),
        m: r.querySelector('.ts-meta').textContent.trim(),
        bar: !!(r.querySelector('.ts-bar') || {}).style }));
      return {
        head: side.querySelector('.ts-head-title').textContent.trim(),
        secs: Array.from(side.querySelectorAll('.ts-sec')).map(s => s.textContent.trim()),
        rows: rows, foot: side.querySelector('.ts-all').textContent.trim(),
        plus: !!side.querySelector('.ts-head-acts [data-action="new-plan"]'),
        stored: localStorage.getItem('pwb_todo_side_tab_v1')
      };
    })()`);
    check(/安排 3$/.test(planTab.head), '切到「安排」档，只算今天及以后还没做的安排：' + planTab.head);
    check(JSON.stringify(planTab.rows.map(r => r.t)) ===
      JSON.stringify(['今天的割接', '明天的培训', '后面的巡检']),
      '未来安排按日期升序排列：' + planTab.rows.map(r => r.t).join(' / '));
    check(planTab.secs.length === 3 && /今天\s*1/.test(planTab.secs[0]) &&
      /明天\s*1/.test(planTab.secs[1]) && /之后\s*1/.test(planTab.secs[2]),
      '安排按「今天 / 明天 / 之后」分三档：' + planTab.secs.join(' | '));
    check(/今天/.test(planTab.rows[0].m) && /上午/.test(planTab.rows[0].m), '安排行写明今天/明天与时段：' + planTab.rows[0].m);
    check(planTab.rows.every(r => r.bar), '每条安排带项目色条');
    check(!planTab.rows.some(r => /昨天|已经完成|请假/.test(r.t)), '已过期 / 已完成 / 请假都不进未来安排');
    check(/打开工作安排/.test(planTab.foot) && planTab.plus, '安排档底部跳工作安排，右上角「+」新增安排');
    check(planTab.stored === 'plan', '安排档也记住选择');

    const planOpen = await ev(`(async () => {
      const row = document.querySelector('.todo-side .ts-row');
      row.querySelector('.ts-title').click();
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formPlan');
      const out = { open: !!f, title: f ? f.querySelector('[name="title"]').value : '' };
      closeModal();
      return out;
    })()`);
    check(planOpen.open && planOpen.title === '今天的割接', '点安排直接打开编辑这条安排：' + planOpen.title);

    /* ---------------- 切档后重绘仍停在原档 ---------------- */
    const keepTab = await ev(`(() => {
      render();
      const active = document.querySelector('.todo-side .ts-tab.active').dataset.tab;
      document.querySelector('.todo-side .ts-tab[data-tab="todo"]').click();
      const back = document.querySelector('.todo-side .ts-tab.active').dataset.tab;
      const todoAdd = document.querySelector('.todo-side .ts-head-acts [data-action="new-log"]').dataset.kind;
      return { active: active, back: back, todoAdd: todoAdd };
    })()`);
    check(keepTab.active === 'plan' && keepTab.back === 'todo',
      '重绘后仍停在原档，切回「待办」正常：' + keepTab.active + ' → ' + keepTab.back);
    check(keepTab.todoAdd === 'todo', '待办档「+」新建的是待办：' + keepTab.todoAdd);

    /* ---------------- 三档的空态 ---------------- */
    const emptyTabs = await ev(`(() => {
      DATA.logs.forEach(l => { l.status = 'resolved'; });
      DATA.plans.forEach(p => { p.status = 'done'; });
      const out = {};
      ['todo', 'issue', 'plan'].forEach(k => {
        document.querySelector('.todo-side .ts-tab[data-tab="' + k + '"]').click();
        const side = document.querySelector('.todo-side');
        out[k] = { text: side.querySelector('.ts-empty') ? side.querySelector('.ts-empty').textContent : '',
          rows: side.querySelectorAll('.ts-row').length,
          head: side.querySelector('.ts-head-title').textContent.trim() };
      });
      return out;
    })()`);
    check(emptyTabs.todo.rows === 0 && /没有未完成的待办/.test(emptyTabs.todo.text) && /待办 0/.test(emptyTabs.todo.head),
      '待办档空态：' + emptyTabs.todo.head);
    check(emptyTabs.issue.rows === 0 && /没有未解决的问题/.test(emptyTabs.issue.text) && /问题 0/.test(emptyTabs.issue.head),
      '问题档空态：' + emptyTabs.issue.head);
    check(emptyTabs.plan.rows === 0 && /接下来没有安排/.test(emptyTabs.plan.text) && /安排 0/.test(emptyTabs.plan.head),
      '安排档空态：' + emptyTabs.plan.head);

    console.log('\n工作安排待办侧栏：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
