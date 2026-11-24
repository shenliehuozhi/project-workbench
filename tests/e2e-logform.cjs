/* 事项表单字段显隐回归：只有「问题」才需要最终结论，待办 / 备忘不该出现这一栏。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8814, CDP = 9348;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-logform-'));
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
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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

    /* 弹窗里结论字段的状态：存在 / 隐藏 / 实际计算样式 */
    const solState = () => ev(`(() => {
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { exist: !!f, hidden: !!(f && f.hidden),
        display: f ? getComputedStyle(f).display : '', label: f ? ((f.querySelector('label') || {}).textContent || '') : '' };
    })()`);

    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t1 = await solState();
    check(t1.exist && t1.hidden && t1.display === 'none', '新增待办不显示「最终结论」：' + t1.display);

    await ev(`closeModal(); openLogModal(null, todayKey(), 'issue', '')`);
    const t2 = await solState();
    check(t2.exist && !t2.hidden && t2.display !== 'none' && /最终解决结论/.test(t2.label),
      '新增问题显示「最终解决结论」');

    await ev(`closeModal(); openLogModal(null, todayKey(), 'note', '')`);
    const t3 = await solState();
    check(t3.exist && t3.hidden && t3.display === 'none', '新增备忘不显示「最终结论」');

    /* 弹窗里能直接换类型：切到问题要出现，切回待办（没填内容）要收起 */
    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t4 = await ev(`(() => {
      const s = document.querySelector('#formLogEdit select[name="kind"]');
      s.value = 'issue'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { hidden: f.hidden, display: getComputedStyle(f).display };
    })()`);
    check(!t4.hidden && t4.display !== 'none', '类型切到「问题」时结论字段立刻出现');

    const t5 = await ev(`(() => {
      const s = document.querySelector('#formLogEdit select[name="kind"]');
      s.value = 'todo'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { hidden: f.hidden, display: getComputedStyle(f).display };
    })()`);
    check(t5.hidden && t5.display === 'none', '再切回「待办」且没写内容时结论字段收起');

    /* 老数据兼容：待办已经写过结论的，字段仍然露出来，不能藏掉让人看不见也删不掉 */
    await ev(`(() => {
      state.view = 'issues';
      DATA.projects = [{ id: 'p1', name: '回导测试项目', code: 'P1', status: 'active', color: '#3b63e8',
        manager: '梁景辉', managerPhone: '', client: {}, startDate: '2026-01-01', dueDate: '', note: '' }];
      DATA.logs = [
        { id: 'l1', projectId: 'p1', date: todayKey(), kind: 'todo', title: '整理割接资料', detail: '', status: 'open',
          solution: '历史遗留下来的结论', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
        { id: 'l2', projectId: 'p1', date: todayKey(), kind: 'issue', title: '会话不同步', detail: '', status: 'open',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
        { id: 'l3', projectId: 'p1', date: todayKey(), kind: 'todo', title: '巡检机房温湿度', detail: '', status: 'open',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null }
      ];
      render();
      openLogModal('l1');
    })()`);
    const t6 = await solState();
    check(t6.exist && !t6.hidden && t6.display !== 'none', '编辑带历史结论的待办：字段仍可见，内容不丢');

    /* 详情页：跟进填写栏默认收起，点标题右侧按钮才展开；解决结论跟着状态走 */
    await ev(`closeModal(); openIssueModal('l3')`);
    const t7 = await ev(`(() => {
      const f = document.getElementById('formLogUpdate');
      const btn = document.querySelector('#modal [data-action="toggle-log-form"]');
      const box = f && f.querySelector('[data-log-solution]');
      const out = { formHidden: !!(f && f.hidden), label: btn ? btn.textContent.trim() : '',
        sol: !!box, hidden: !!(box && box.hidden),
        text: !!document.querySelector('#formLogUpdate textarea[name="text"]') };
      if (btn) btn.click();
      out.afterOpen = !f.hidden && /收起填写栏/.test(btn.textContent);
      if (btn) btn.click();
      out.afterClose = f.hidden && /展开填写栏/.test(btn.textContent);
      return out;
    })()`);
    check(t7.text && t7.sol && t7.hidden, '待办详情：能追加跟进，「解决结论」栏默认收起');
    check(t7.formHidden && t7.label.indexOf('展开填写栏') >= 0, '跟进填写栏默认收起，标题显示「展开填写栏」');
    check(t7.afterOpen && t7.afterClose, '点按钮展开填写栏、再点收起，按钮文案同步切换');

    await ev(`closeModal(); openIssueModal('l2')`);
    const t8 = await ev(`(() => {
      const box = document.querySelector('#formLogUpdate [data-log-solution]');
      const sel = document.querySelector('#formLogUpdate select[name="status"]');
      const initHidden = !!(box && box.hidden);
      sel.value = 'resolved'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      return { sol: !!box, initHidden: initHidden, afterResolved: !!(box && box.hidden) };
    })()`);
    check(t8.sol && t8.initHidden && !t8.afterResolved, '问题详情：默认收起，状态改「已解决」才展开');

    /* 隐藏的字段不会把内容误写进去：新增待办保存后 solution 为空 */
    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t9 = await ev(`(() => {
      const f = document.getElementById('formLogEdit');
      f.querySelector('input[name="title"]').value = '待办保存后不该带结论';
      const before = DATA.logs.length;
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const l = DATA.logs[DATA.logs.length - 1];
      return { added: DATA.logs.length - before, kind: l && l.kind, sol: l && l.solution, title: l && l.title };
    })()`);
    check(t9.added === 1 && t9.kind === 'todo' && (t9.sol === '' || t9.sol == null),
      '保存新增待办：kind=todo 且 solution 为空（' + JSON.stringify(t9) + '）');

    /* 关联项目默认落到「最近活动过的项目」：结项项目不参与，用户的默认项目设置优先 */
    const t10 = await ev(`(() => {
      setDefaultProject('');
      const mk = (id, name, status) => ({ id, name, code: id.toUpperCase(), status, color: '#3b63e8',
        manager: '', managerPhone: '', client: {}, startDate: '', dueDate: '', note: '' });
      DATA.projects = [mk('pa', '甲项目', 'active'), mk('pb', '乙项目', 'active'), mk('pc', '丙项目', 'done')];
      DATA.plans = [];
      DATA.logs = [
        { id: 'lb', projectId: 'pb', date: todayKey(), kind: 'issue', title: '乙最近跟进', status: 'open',
          createdAt: Date.now(), updatedAt: Date.now() - 3600000, updates: [] },
        { id: 'la', projectId: 'pa', date: todayKey(), kind: 'issue', title: '甲三天前', status: 'open',
          createdAt: Date.now() - 3 * 86400000, updatedAt: Date.now() - 3 * 86400000, updates: [] },
        { id: 'lc', projectId: 'pc', date: todayKey(), kind: 'issue', title: '丙刚动过但已结项', status: 'open',
          createdAt: Date.now(), updatedAt: Date.now() - 60000, updates: [] }
      ];
      DATA.events = [];
      state.selectedProjectId = 'pa';
      render();
      openLogModal(null, todayKey(), 'todo', '');
      const todoPick = document.querySelector('#formLogEdit select[name="projectId"]').value;
      closeModal();
      openPlanModal(null, todayKey(), '', 'allday');
      const planPick = document.querySelector('#formPlan input[name="projectId"]').value;
      closeModal();
      setDefaultProject('pa');
      openLogModal(null, todayKey(), 'todo', '');
      const withDefault = document.querySelector('#formLogEdit select[name="projectId"]').value;
      closeModal();
      setDefaultProject('');
      return { todoPick, planPick, withDefault };
    })()`);
    check(t10.todoPick === '', '新增待办不预选项目，候选按活动情况展示：' + t10.todoPick);
    check(t10.planPick === '', '新增工作安排不预选项目（留空，由人自己选）：' + t10.planPick);
    check(t10.withDefault === '', '即使设了「默认项目」也不自动选中，项目一律自己挑：' + t10.withDefault);
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n事项表单字段显隐回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
