/* 遗留问题里登记的待办 / 问题：显示在本区块 + 保留在待办列表，不占用顶部「安排关联」 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8923, CDP = 8930;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-leftreg-e2e-'));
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
      DATA.logs.push({
        id: 'lr_linked', projectId: proj, planId: 'lr_plan', planIds: ['lr_plan'], assetId: null,
        date: todayKey(), kind: 'todo', title: '编辑安排关联的待办', detail: '', status: 'open',
        solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now, resolvedAt: null
      });
      DATA.plans.push({
        id: 'lr_plan', projectId: proj, date: todayKey(), period: 'morning',
        title: '本次任务', status: 'done', staffIds: [], staff: '', issueIds: ['lr_linked'],
        hours: 0, caseNote: '', leftover: '', note: '', feedback: {}, createdAt: now
      });
      save(); render();
      return { proj, logs: DATA.logs.length, plans: DATA.plans.length };
    })()`);
    check(setup.logs === 1 && setup.plans === 1, '测试数据就绪：1 条安排关联待办 / 1 条安排');

    await ev(`openPlanFeedbackModal('lr_plan', { forceEdit: true }); true`);
    await settle();
    const before = await ev(`(() => ({
      top: (document.querySelector('#pfLinkedTop') || {}).textContent || '',
      body: (document.querySelector('#modal') || {}).textContent || ''
    }))()`);
    check(/编辑安排关联的待办/.test(before.top), '顶部关联区显示原先在编辑安排里挂上的待办');
    check(!/本条遗留登记/.test(before.body), '还没有登记事项时不显示「本条遗留登记」分组');

    /* ---------------- 登记一条待办 ---------------- */
    await ev(`(() => {
      document.getElementById('pfLeftNew').value = '遗留登记的新待办';
      document.querySelector('[data-action="pf-left-add"]').click();
      return true;
    })()`);
    await settle();

    const reg = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '遗留登记的新待办');
      const top = document.querySelector('#pfLinkedTop');
      const list = document.querySelector('.pf-left-list[data-pf-list]');
      const body = document.querySelector('#modal');
      return {
        found: !!l, kind: l && l.kind, status: l && l.status, date: l && l.date,
        leftoverPlanId: l && l.leftoverPlanId,
        planIds: l ? (l.planIds || []) : null,
        topHas: !!(top && /遗留登记的新待办/.test(top.textContent || '')),
        leftHas: !!(list && /遗留登记的新待办/.test(list.textContent || '')),
        groupHas: !!(list && /本条遗留登记/.test(list.textContent || '')),
        footText: (document.querySelector('.pf-left-foot') || {}).textContent || '',
        bodyHas: !!(body && /登记到本条遗留问题|显示在本区块/.test(body.textContent || '')),
        inOpenTodos: openTodos().some(x => x.title === '遗留登记的新待办'),
        cell: leftoverCellHtml(DATA.plans.find(p => p.id === 'lr_plan')),
        exportTxt: leftoverOf(DATA.plans.find(p => p.id === 'lr_plan'))
      };
    })()`);
    check(reg.found && reg.kind === 'todo' && reg.status === 'open', '登记生成一条未解决的正式待办');
    check(reg.date === '', '工作反馈遗留里登记的待办默认无日期（以后再说），不带安排日期：' + JSON.stringify(reg.date));
    check(reg.planIds && reg.planIds.length === 0 && reg.leftoverPlanId === 'lr_plan',
      '登记不写 planIds，只留 leftoverPlanId：' + JSON.stringify({ planIds: reg.planIds, from: reg.leftoverPlanId }));
    check(reg.leftHas && reg.groupHas, '登记事项显示在「遗留问题 / 关联事项」的「本条遗留登记」分组里');
    check(!reg.topHas, '登记事项不再出现在弹窗顶部的「安排关联」区块');
    check(reg.inOpenTodos, '登记事项仍保留在「待办未完成」列表里');
    check(/本条遗留登记/.test(reg.cell) && /遗留登记的新待办/.test(reg.cell),
      '周表格遗留列显示「本条遗留登记」的这条待办');
    check(/\[待办\]遗留登记的新待办/.test(reg.exportTxt), '导出文字里带类型登记该待办：' + reg.exportTxt);

    /* 手填遗留说明后，登记事项依然要留在表格列里 */
    await ev(`(() => { DATA.plans.find(p => p.id === 'lr_plan').leftover = '手填的遗留说明'; return true; })()`);
    const cellWithManual = await ev(`leftoverCellHtml(DATA.plans.find(p => p.id === 'lr_plan'))`);
    check(/遗留登记的新待办/.test(cellWithManual), '手填遗留说明时登记事项仍显示在表格列中');
    await ev(`(() => { DATA.plans.find(p => p.id === 'lr_plan').leftover = ''; return true; })()`);

    /* ---------------- 重复登记：只认领，不新建、不挂到安排 ---------------- */
    await ev(`(() => {
      document.getElementById('pfLeftNew').value = '遗留登记的新待办';
      document.querySelector('[data-action="pf-left-add"]').click();
      return true;
    })()`);
    await settle();
    const dup = await ev(`(() => {
      const all = (DATA.logs || []).filter(x => x.title === '遗留登记的新待办');
      return { n: all.length, planIds: all[0] ? (all[0].planIds || []) : null };
    })()`);
    check(dup.n === 1 && dup.planIds && dup.planIds.length === 0,
      '重复登记不新建、也不会偷偷挂到安排上：' + JSON.stringify(dup));

    /* ---------------- 登记一条问题 ---------------- */
    await ev(`(() => {
      document.querySelector('[data-action="pf-add-kind"][data-value="issue"]').click();
      document.getElementById('pfLeftNew').value = '遗留登记的新问题';
      document.querySelector('[data-action="pf-left-add"]').click();
      return true;
    })()`);
    await settle();
    const issue = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '遗留登记的新问题');
      const list = document.querySelector('.pf-left-list[data-pf-list]');
      const top = document.querySelector('#pfLinkedTop');
      return {
        found: !!l, kind: l && l.kind, date: l && l.date, planDate: DATA.plans.find(p => p.id === 'lr_plan').date,
        planIds: l ? (l.planIds || []) : null,
        leftHas: !!(list && /遗留登记的新问题/.test(list.textContent || '')),
        topHas: !!(top && /遗留登记的新问题/.test(top.textContent || '')),
        inIssues: openIssueOnly().some(x => x.title === '遗留登记的新问题')
      };
    })()`);
    check(issue.found && issue.kind === 'issue' && issue.planIds.length === 0,
      '登记的问题也不写 planIds');
    check(issue.date === issue.planDate, '登记的问题仍继承安排日期（只有待办默认无日期）：' + JSON.stringify(issue.date));
    check(issue.leftHas && !issue.topHas, '登记的问题显示在遗留区、不在顶部关联区');
    check(issue.inIssues, '登记的问题出现在「问题跟进」未完成列表');

    /* ---------------- 点「挂上」后才真正关联并置顶 ---------------- */
    const linkRes = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '遗留登记的新待办');
      const btn = document.querySelector('.pf-left-list[data-pf-list] [data-action="leftover-link"][data-id="' + l.id + '"]');
      if (!btn) return { btn: false };
      btn.click();
      return { btn: true };
    })()`);
    await settle();
    const linked = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '遗留登记的新待办');
      const top = document.querySelector('#pfLinkedTop');
      const list = document.querySelector('.pf-left-list[data-pf-list]');
      return {
        planIds: l ? (l.planIds || []) : null,
        topHas: !!(top && /遗留登记的新待办/.test(top.textContent || '')),
        leftHas: !!(list && /遗留登记的新待办/.test(list.textContent || '')),
        cellHas: /遗留登记的新待办/.test(leftoverCellHtml(DATA.plans.find(p => p.id === 'lr_plan'))),
        inOpenTodos: openTodos().some(x => x.title === '遗留登记的新待办')
      };
    })()`);
    check(linkRes.btn && linked.planIds.indexOf('lr_plan') >= 0, '点「挂上」后写入 planIds，真正关联到安排');
    check(linked.topHas && !linked.leftHas, '挂上后从遗留区移到顶部关联区');
    check(!linked.cellHas, '挂上后（只剩 planIds、非遗留登记）不再出现在周表格遗留列');
    check(!linked.inOpenTodos, '挂上后视为已排期，从待办未完成列表移出（与排期口径一致）');

    console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
