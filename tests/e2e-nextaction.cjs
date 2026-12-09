/* GTD「下一步动作」(nextAction) 全链路回归
 * 覆盖：旧数据兼容 / 表单字段 / 卡片展示 / 部分完成转问题带出 / 追加跟进同步 / 关闭清空。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8903, CDP = 8920;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-nextact-e2e-'));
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

    /* ---------------- 1. 旧数据兼容：normalize 补 nextAction ---------------- */
    const norm = await ev(`(() => {
      const x = normalize({ logs: [{ id: 'old1', kind: 'issue', title: '旧问题', status: 'open' }], projects: [], plans: [], assets: [] });
      return { has: 'nextAction' in x.logs[0], val: x.logs[0].nextAction,
        dueHas: 'nextDue' in x.logs[0], dueVal: x.logs[0].nextDue };
    })()`);
    check(norm.has && norm.val === '', 'normalize 给旧数据补上空的 nextAction');
    check(norm.dueHas && norm.dueVal === '', 'normalize 给旧数据补上空的 nextDue');

    /* ---------------- 2. 造数据 ---------------- */
    const setup = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      DATA.logs.length = 0; DATA.plans.length = 0;
      const proj = DATA.projects[0] ? DATA.projects[0].id : '';
      const now = Date.now();
      DATA.logs.push(
        { id: 'na_todo', projectId: proj, planId: null, planIds: [], assetId: null, date: todayKey(),
          kind: 'todo', title: '部署拓扑图', detail: '', nextAction: '联系王工要现网拓扑', status: 'open',
          solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null },
        { id: 'na_issue', projectId: proj, planId: null, planIds: [], assetId: null, date: todayKey(),
          kind: 'issue', title: 'VPN 掉线', detail: '', nextAction: '登录防火墙抓 IKE 日志', status: 'doing',
          solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null }
      );
      save(); render();
      return { proj: proj, n: DATA.logs.length };
    })()`);
    check(setup.n === 2, '测试数据就绪');

    /* ---------------- 3. 卡片展示 nextAction ---------------- */
    await ev(`state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; render(); true`);
    await settle();
    const todoCell = await ev(`(() => {
      const btn = document.querySelector('.issue-table .issue-link[data-id="na_todo"]');
      return btn ? btn.closest('td').textContent : '';
    })()`);
    check(/联系王工要现网拓扑/.test(todoCell), '待办列表行显示下一步动作：' + todoCell.slice(0, 60));

    await ev(`state.view = 'ops'; state.opsTab = 'board'; state.issueProject = 'all'; render(); true`);
    await settle();
    const kanban = await ev(`(() => {
      const c = document.querySelector('[data-issue-card="na_issue"]');
      return c ? c.textContent : '(no card)';
    })()`);
    check(/登录防火墙抓 IKE 日志/.test(kanban), '问题看板卡片显示下一步动作：' + kanban.slice(0, 60));

    /* ---------------- 4. 表单字段存在 ---------------- */
    await ev(`openLogModal('na_todo'); true`);
    await settle();
    const editField = await ev(`(() => {
      const f = document.querySelector('#formLogEdit input[name="nextAction"]');
      return { exists: !!f, val: f && f.value };
    })()`);
    check(editField.exists && editField.val === '联系王工要现网拓扑', '编辑表单带出已有 nextAction');
    await ev(`closeModal(); true`);

    await ev(`openCaptureModal(); true`);
    await settle();
    const captureField = await ev(`!!document.querySelector('#formCapture input[name="nextAction"]')`);
    check(captureField, '快记弹窗有下一步动作字段');
    await ev(`closeModal(); true`);

    /* ---------------- 5. 部分完成转问题自动带出 ---------------- */
    const real = await ev(`(() => {
      const p = { id: 'pl_na', projectId: '${setup.proj}', date: todayKey(), period: 'morning',
        title: '配置备份', status: 'part', staffIds: [], staff: '', issueIds: [], hours: 0,
        caseNote: '', leftover: '重新跑一遍回归验证', note: '', feedback: {}, createdAt: Date.now() };
      DATA.plans.push(p);
      openPlanFeedbackModal('pl_na');
      const btn = document.querySelector('[data-action="pf-to-issue"][data-id="pl_na"]');
      if (!btn) return { error: 'no button' };
      btn.click();
      const issue = DATA.logs.find(l => l.fromPlanId === 'pl_na');
      return { nextAction: issue && issue.nextAction, kind: issue && issue.kind };
    })()`);
    check(real.nextAction === '重新跑一遍回归验证' && real.kind === 'issue',
      'pf-to-issue 真实流程把 leftover 写入新问题的 nextAction：' + real.nextAction);

    /* ---------------- 5.5 解决结论按状态显隐 ---------------- */
    const solVis = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      l.status = 'doing'; l.solution = '';
      openIssueModal(l.id);
      openLogFollowModal(l.id, { above: true });   // 跟进窗是叠上来的一层，不再内嵌在详情里
      const f = document.getElementById('formLogUpdate');
      const box = f.querySelector('[data-log-solution]');
      const sel = f.querySelector('select[name="status"]');
      const initHidden = box.hidden;
      sel.value = 'resolved'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const afterResolved = box.hidden;
      sel.value = 'waiting'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const afterWaiting = box.hidden;
      closeModal();
      return { initHidden, afterResolved, afterWaiting };
    })()`);
    check(solVis.initHidden === true, '未解决时「解决结论」栏默认收起');
    check(solVis.afterResolved === false, '状态切成「已解决」时「解决结论」栏展开');
    check(solVis.afterWaiting === true, '状态切回非已解决时「解决结论」栏再收起');

    const solKeep = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      l.status = 'doing'; l.solution = ''; l.updates = [];
      openIssueModal(l.id);
      openLogFollowModal(l.id, { above: true });   // 跟进窗是叠上来的一层，不再内嵌在详情里
      const f = document.getElementById('formLogUpdate');
      const ta = f.querySelector('textarea[name="solution"]');
      ta.value = '这条不该被写进去';
      f.querySelector('textarea[name="text"]').value = '继续排查中';
      f.querySelector('select[name="status"]').value = 'waiting';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      closeModal();
      return { solution: l.solution, status: l.status };
    })()`);
    check(solKeep.solution === '' && solKeep.status === 'waiting', '非已解决提交不把收起时的残留结论写进数据');

    const solReq = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      l.status = 'doing'; l.solution = '';
      openIssueModal(l.id);
      openLogFollowModal(l.id, { above: true });   // 跟进窗是叠上来的一层，不再内嵌在详情里
      const f = document.getElementById('formLogUpdate');
      const sel = f.querySelector('select[name="status"]');
      sel.value = 'resolved'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      f.querySelector('textarea[name="text"]').value = '准备结案';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const blocked = l.status === 'doing';
      closeModal();
      return { blocked };
    })()`);
    check(solReq.blocked, '状态为已解决但结论为空时仍被拦截');

    /* ---------------- 6. 追加跟进同步 nextAction、关闭清空 ---------------- */
    const synced = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      openIssueModal(l.id);
      openLogFollowModal(l.id, { above: true });   // 跟进窗是叠上来的一层，不再内嵌在详情里
      const f = document.getElementById('formLogUpdate');
      const next = f.querySelector('input[name="next"]');
      const before = next.value;
      next.value = '等客户确认窗口';
      f.querySelector('textarea[name="text"]').value = '已定位到 IKE 协商失败';
      f.querySelector('select[name="status"]').value = 'waiting';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const after = l.nextAction;
      const lastNext = (l.updates || []).slice(-1)[0].next;
      return { before: before, after: after, lastNext: lastNext };
    })()`);
    check(synced.before === '登录防火墙抓 IKE 日志', '跟进表单预填当前 nextAction');
    check(synced.after === '等客户确认窗口', '追加跟进把下一步同步到事项级');
    check(synced.lastNext === '等客户确认窗口', '同一轮跟进流水也记下下一步');

    /* ---------------- 6. 下一步截止日：表单 / 写入 / 逾期催办 ---------------- */
    const dueFlow = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      openIssueModal(l.id);
      openLogFollowModal(l.id, { above: true });   // 跟进窗是叠上来的一层，不再内嵌在详情里
      const f = document.getElementById('formLogUpdate');
      const el = f && f.querySelector('input[name="nextDue"]');
      const exists = !!el;
      const d = new Date(); d.setDate(d.getDate() - 1);
      const overdue = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (el) el.value = overdue;
      f.querySelector('textarea[name="text"]').value = '昨天答应给方案，还没给';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return { exists: exists, after: l.nextDue, last: (l.updates || []).slice(-1)[0].nextDue,
        overdue: isNextDueOverdue(l), stale: isStale(l), html: nextActionHtml(l, { compact: true }) };
    })()`);
    check(dueFlow.exists, '跟进表单有「下一步截止日」字段');
    check(dueFlow.after && dueFlow.after === dueFlow.last, '截止日同时写入事项与这轮跟进流水');
    check(/逾期 1 天/.test(dueFlow.html), '卡片条把逾期天数标出来：' + dueFlow.html.slice(0, 90));
    check(dueFlow.overdue && dueFlow.stale, '下一步逾期即触发催办，不必等「久未跟进」');

    /* 约定了未来某个时间点再跟进（如「1 月中旬再问 SP 进度」），中间没写字不该被催 */
    const futureDue = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      const d = new Date(); d.setDate(d.getDate() + 30);
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      l.nextDue = k;
      l.updatedAt = Date.now() - 6 * 86400000;
      const waiting = { stale: isStale(l), overdue: isNextDueOverdue(l) };
      l.nextDue = '';
      const noDue = { stale: isStale(l) };
      return { waiting, noDue };
    })()`);
    check(!futureDue.waiting.stale && !futureDue.waiting.overdue,
      '下一步截止日还没到：即使 6 天没更新也不算久未跟进：' + JSON.stringify(futureDue.waiting));
    check(futureDue.noDue.stale, '没定下一步截止日：仍按超过 3 天没更新提醒');

    const closed = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      resolveBack = null;
      openResolveModal(l.id);
      const f = document.querySelector('#formResolve textarea[name="solution"]');
      if (f) { f.value = '统一 9000 MTU 后恢复，已观察三天'; f.dispatchEvent(new Event('input', { bubbles: true })); }
      const btn = document.querySelector('#formResolve button[type="submit"]');
      if (btn) btn.click();
      return { status: l.status, nextAction: l.nextAction, nextDue: l.nextDue };
    })()`);
    check(closed.status === 'resolved' && closed.nextAction === '' && closed.nextDue === '', '关闭问题后清空 nextAction 与 nextDue');

    const cardHidden = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'na_issue');
      return nextActionHtml(l) === '';
    })()`);
    check(cardHidden, '已完成事项不渲染下一步动作条');

    console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
