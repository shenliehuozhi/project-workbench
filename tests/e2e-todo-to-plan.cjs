/* 待办排期后从待办剔除 + 部分完成的工作转持续跟进问题 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 8914;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-todoplan-e2e-'));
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

    /* ---------------- 造数据 ---------------- */
    const setup = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      DATA.logs.length = 0; DATA.plans.length = 0;
      const proj = DATA.projects[0] ? DATA.projects[0].id : '';
      const now = Date.now();
      const mkLog = (id, title, planIds, status) => ({
        id, projectId: proj, planId: (planIds || [])[0] || null, assetId: null,
        date: todayKey(), kind: 'todo', title, detail: '', status: status || 'open',
        solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now, resolvedAt: null, planIds: planIds || []
      });
      DATA.logs.push(
        mkLog('t_open1', '未排期甲', []),
        mkLog('t_open2', '未排期乙', []),
        mkLog('t_plan', '已排期丙', ['pl_old']),
        mkLog('t_done', '已完成丁', [], 'resolved')
      );
      DATA.plans.push({
        id: 'pl_old', projectId: proj, date: todayKey(), period: 'morning',
        title: '已排期的工作', status: 'todo', staffIds: [], staff: '',
        issueIds: ['t_plan'], hours: 0, caseNote: '', leftover: '', note: '',
        createdAt: now
      });
      save(); render();
      return { proj: proj, projects: DATA.projects.length, logs: DATA.logs.length, plans: DATA.plans.length };
    })()`);
    check(setup.logs === 4 && setup.plans === 1, '测试数据就绪：4 条待办 / 1 条安排');

    /* ---------------- 第一点：排期后从待办剔除 ---------------- */
    const openIds = await ev(`openTodos().map(l => l.id).sort().join(',')`);
    check(openIds === 't_open1,t_open2', 'openTodos 已剔除已排期与已完成：' + openIds);
    const rowTitles = await ev(`Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(x => x.textContent).join('|')`);
    check(/未排期甲/.test(rowTitles) && /未排期乙/.test(rowTitles) && !/已排期丙/.test(rowTitles),
      '待办默认视图不再显示已排期项：' + rowTitles);

    const sidebar = await ev(`todoSidebarHtml()`);
    check(!/已排期/.test(sidebar) && /待排期/.test(sidebar), '侧栏待办分组去掉「已排期」，保留「待排期」');

    const noSchedTab = await ev(`!document.querySelector('[data-action="todo-filter"][data-value="scheduled"]')`);
    check(noSchedTab, '待办页已移除独立的「已排期」筛选 tab');

    await ev(`(() => { const b = document.querySelector('[data-action="todo-filter"][data-value="all"]'); if (b) b.click(); })()`);
    await settle();
    const allTitles = await ev(`Array.from(document.querySelectorAll('.issue-table tbody tr .issue-link')).map(x => x.textContent).join('|')`);
    check(/已排期丙/.test(allTitles) && /未排期甲/.test(allTitles), '已排期项在「全部」里仍可追溯：' + allTitles);
    const schedBadge = await ev(`(() => {
      const row = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /已排期丙/.test(r.textContent));
      return row ? row.textContent : '';
    })()`);
    check(/安排\s*1/.test(schedBadge), '「全部」里已排期项带「安排 N」标记：' + schedBadge);

    await ev(`state.todoFilter = 'open'; render(); true`);
    const made = await ev(`(() => {
      const p = scheduleLogToPlan('t_open1', { date: todayKey(), projectId: '${setup.proj}', title: '未排期甲转成的工作', period: 'morning' });
      const l = DATA.logs.find(x => x.id === 't_open1');
      return { id: p && p.id, open: openTodos().map(l => l.id).sort().join(','),
        status: l.status, schedResolved: l.schedResolved, solution: l.solution,
        lastText: (l.updates || []).slice(-1)[0].text };
    })()`);
    check(!!made.id && made.open === 't_open2', '排到工作安排后该待办从待办列表移除：' + made.open);
    check(made.status === 'resolved' && made.schedResolved === made.id,
      '转排即结案：状态 resolved 且标记来源安排：' + JSON.stringify([made.status, made.schedResolved]));
    check(/已转为工作安排/.test(made.solution || '') && made.lastText === made.solution,
      '结案结论与流水一致，来源可追溯：' + made.solution);
    const linked = await ev(`(DATA.logs.find(l => l.id === 't_open1').planIds || []).indexOf('${made.id}') >= 0`);
    check(linked, '移除的是视图，关联仍双向保留');

    /* 删掉安排后待办自动重新打开回到待办列表（可逆） */
    const back = await ev(`(() => {
      removePlanCleanup('${made.id}');
      render();
      const l = DATA.logs.find(x => x.id === 't_open1');
      return { open: openTodos().map(l => l.id).sort().join(','),
        status: l.status, schedResolved: l.schedResolved || '',
        lastText: (l.updates || []).slice(-1)[0].text };
    })()`);
    check(back.open === 't_open1,t_open2', '删掉安排后待办自动回到待办列表：' + back.open);
    check(back.status === 'open' && !back.schedResolved && /重新打开/.test(back.lastText),
      '回退时重新打开、清标记并留流水：' + JSON.stringify([back.status, back.schedResolved, back.lastText]));

    /* 问题排期不等于解决：多轮跟进的载体不能被自动结案 */
    const issuePlan = await ev(`(() => {
      DATA.logs.push({ id: 'ti_issue', projectId: '${setup.proj}', date: todayKey(), kind: 'issue',
        status: 'open', title: '待跟进的问题', detail: '', solution: '', updates: [],
        owner: '', ownerId: '', planIds: [], reopenCount: 0, createdAt: Date.now() });
      const p = scheduleLogToPlan('ti_issue', { date: todayKey(), projectId: '${setup.proj}',
        title: '问题排期', period: 'morning' });
      const l = DATA.logs.find(x => x.id === 'ti_issue');
      return { id: p && p.id, status: l.status, schedResolved: l.schedResolved || '',
        openIssue: openIssueOnly().some(x => x.id === 'ti_issue') };
    })()`);
    check(issuePlan.status === 'open' && !issuePlan.schedResolved && issuePlan.openIssue,
      '问题排期后仍是未解决问题，不自动结案：' + JSON.stringify(issuePlan));

    /* ---------------- 第二点：部分完成 → 持续跟进问题 ---------------- */
    const partPlan = await ev(`(() => {
      const p = DATA.plans[0];
      p.status = 'part'; p.leftover = '还剩配置备份没做';
      save(); render();
      return p.id;
    })()`);
    await ev(`openPlanFeedbackModal('${partPlan}'); true`);
    await settle();
    const hasBtn = await ev(`!!document.querySelector('[data-action="pf-to-issue"][data-id="${partPlan}"]')`);
    check(hasBtn, '状态为「部分」时反馈窗出现「转为跟进问题」按钮');

    const converted = await ev(`(() => {
      const btn = document.querySelector('[data-action="pf-to-issue"][data-id="${partPlan}"]');
      if (btn) btn.click();
      const p = DATA.plans.find(x => x.id === '${partPlan}');
      const issue = (DATA.logs || []).find(l => l.fromPlanId === p.id);
      return {
        issueId: issue && issue.id, kind: issue && issue.kind, status: issue && issue.status,
        linked: !!(issue && (issue.planIds || []).indexOf(p.id) >= 0),
        planLinked: (p.issueIds || []).indexOf(issue && issue.id) >= 0,
        planStatus: p.status, detail: issue && issue.detail,
        inIssues: (typeof openIssueOnly === 'function' ? openIssueOnly().some(l => l.id === (issue && issue.id)) : null)
      };
    })()`);
    check(converted.issueId && converted.kind === 'issue' && converted.status === 'open', '生成一条未解决的问题');
    check(converted.linked && converted.planLinked, '问题与原安排双向关联');
    check(converted.planStatus === 'part', '原安排状态 / 工时 / 复核都不动：' + converted.planStatus);
    check(/配置备份没做/.test(converted.detail || ''), '遗留说明带进问题的详情');
    check(converted.inIssues === true, '新问题进入「问题跟进」列表');

    await ev(`openPlanFeedbackModal('${partPlan}'); true`);
    await settle();
    const again = await ev(`({
      doneBar: !!document.querySelector('.pf-to-issue-bar.is-done'),
      btn: !!document.querySelector('[data-action="pf-to-issue"][data-id="${partPlan}"]'),
      n: DATA.logs.filter(l => l.fromPlanId === '${partPlan}').length
    })`);
    check(again.doneBar && !again.btn && again.n === 1, '再次打开显示「已转为持续跟进的问题」，不会重复生成');

    console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
