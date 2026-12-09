/* 待办四象限优先级 + 状态看板 + 统计概览 回归
 * 覆盖：normalize 兼容 / 表单录入 / 列表标签与排序 / 看板分组 / 统计卡 / 象限筛选 / 详情 / 导出 / 旧数据空值。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8907, CDP = 8924;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-priority-e2e-'));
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

    /* ---------------- 1. normalize 兼容 ---------------- */
    const norm = await ev(`(() => {
      const o = normalize({ logs: [
        { id: 'old', kind: 'todo', title: '旧数据无优先级', status: 'open' },
        { id: 'q1', kind: 'todo', title: '紧急', status: 'open', priority: 'q1' },
        { id: 'bad', kind: 'todo', title: '非法值', status: 'open', priority: 'x9' }
      ], projects: [], plans: [], assets: [] });
      return o.logs.map(l => l.priority);
    })()`);
    check(norm[0] === '' && norm[1] === 'q1' && norm[2] === '',
      'normalize：旧数据 / 非法值补空，合法象限值保留：' + JSON.stringify(norm));

    /* ---------------- 2. 构造数据 ---------------- */
    const mk = await ev(`(() => {
      const today = todayKey();
      const past = toKey(new Date(Date.now() - 2 * 864e5));
      const L = (id, title, priority, status, date, extra) => Object.assign({
        id, kind: 'todo', title, priority: priority || '', status: status || 'open',
        date: date || today, projectId: '', planIds: [], updates: [], nextAction: '',
        someday: false, createdAt: Date.now(), resolvedAt: status === 'resolved' ? Date.now() : null,
        /* 完成 ≠ 归档：归档过（archivedAt 非 0）的待办从看板移除，这里造的是「完成但没归档」 */
        archivedAt: 0
      }, extra || {});
      DATA.logs = [
        L('p_q1', '重要紧急-服务器宕机', 'q1', 'open', past),
        L('p_q2', '重要不紧急-架构优化', 'q2', 'open', today),
        L('p_q3', '不重要紧急-临时问卷', 'q3', 'doing', today),
        L('p_q4', '不重要不紧急-整理书签', 'q4', 'open', ''),
        L('p_doing', '无优先级-处理中', '', 'doing', today),
        L('p_wait', '重要紧急-等确认', 'q1', 'waiting', today),
        L('p_done', '已完成的紧急事', 'q1', 'resolved', past)
      ];
      DATA.plans = []; DATA.projects = [];
      state.view = 'issues'; state.issueTab = 'todo'; state.itemProject = 'all';
      state.todoFilter = 'open'; state.todoPriority = 'all'; state.todoView = 'list';
      render();
      return { n: DATA.logs.length };
    })()`);
    check(mk.n === 7, '构造 7 条不同象限 / 状态的待办：' + mk.n);

    /* ---------------- 3. 列表视图标签与统计 ---------------- */
    const listView = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      const text = document.body.innerText;
      const q1 = rows.find(r => /服务器宕机/.test(r.textContent));
      const q2 = rows.find(r => /架构优化/.test(r.textContent));
      return {
        hasTag: !!(q1 && /重要紧急/.test(q1.textContent)),
        q2Tag: !!(q2 && /重要不紧急/.test(q2.textContent)),
        order: rows.map(r => (r.querySelector('.issue-link') || {}).textContent || '').filter(Boolean),
        kpi: /未完成待办/.test(text) && /重要紧急/.test(text) && /已逾期/.test(text),
        cols: rows.length ? rows[0].children.length : 0
      };
    })()`);
    check(listView.hasTag && listView.q2Tag, '列表标题内联四象限标签');
    check(listView.kpi, '统计概览卡显示未完成 / 重要紧急 / 已逾期');

    /* 未分类也显示占位标签，并且能单独筛出来 */
    const ghost = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      const row = rows.find(r => /无优先级-处理中/.test(r.textContent));
      const tag = row && row.querySelector('.tag-none');
      const r = { hasGhost: !!tag, ghostText: tag ? tag.textContent : '' };
      state.todoPriority = 'none'; render();
      r.after = Array.from(document.querySelectorAll('.issue-table tbody tr'))
        .map(x => (x.querySelector('.issue-link') || {}).textContent || '');
      state.todoPriority = 'all'; render();
      return r;
    })()`);
    check(ghost.hasGhost && ghost.ghostText === '未分类', '未分类的待办也显示虚线占位标签');
    check(ghost.after.length === 1 && /无优先级-处理中/.test(ghost.after[0]),
      '筛选「未分类」只剩未分象限的待办：' + JSON.stringify(ghost.after));
    check(listView.cols === 6, '列表 6 列，优先级独立成列：' + listView.cols);
    const oi = listView.order.indexOf('重要紧急-服务器宕机');
    const oii = listView.order.indexOf('不重要不紧急-整理书签');
    check(oi >= 0 && oii >= 0 && oi < oii, '重要紧急排在不重要不紧急前面');

    /* ---------------- 4. 象限筛选 ---------------- */
    const filtered = await ev(`(() => {
      state.todoPriority = 'q1'; render();
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      const titles = rows.map(r => (r.querySelector('.issue-link') || {}).textContent || '').filter(Boolean);
      const sel = document.querySelector('[data-item-filter="todoPriority"]');
      const result = { titles, selValue: sel && sel.value, allQ1: titles.every(t => /服务器宕机|等确认/.test(t)) };
      state.todoPriority = 'all'; render();
      return result;
    })()`);
    check(filtered.selValue === 'q1' && filtered.titles.length === 2 && filtered.allQ1,
      '按重要紧急筛选只剩 q1 待办：' + JSON.stringify(filtered));

    /* ---------------- 5. 看板视图分组 ---------------- */
    const board = await ev(`(() => {
      state.todoView = 'board'; render();
      const cols = Array.from(document.querySelectorAll('.ik-board .ik-col'));
      const info = cols.map(c => ({
        label: (c.querySelector('.ik-col-head .tag') || {}).textContent || '',
        n: c.querySelectorAll('.ik-card').length
      }));
      const dots = !!document.querySelector('.ik-dots');
      state.todoView = 'list'; render();
      return { info, hasBoard: cols.length === 3, dots };
    })()`);
    check(board.hasBoard && board.info.map(c => c.label).join(',') === '待处理,处理中,已完成',
      '看板按三状态分列（待确认并入处理中）：' + JSON.stringify(board.info));
    check(board.info[0].n >= 2 && board.info[1].n >= 1 && board.info[2].n >= 1,
      '各状态列都有对应待办卡片：' + JSON.stringify(board.info));
    check(board.dots, '看板卡片带状态切换圆点');

    const btnStyle = await ev(`(() => {
      state.todoView = 'board'; render();
      const card = document.querySelector('.ik-card');
      const foot = card && card.querySelector('.ik-foot');
      const result = {
        primary: !!(foot && foot.querySelector('.btn-primary')),
        completeIcon: !!(foot && foot.querySelector('[data-action="resolve-log"].icon-btn'))
      };
      state.todoView = 'list'; render();
      return result;
    })()`);
    check(!btnStyle.primary && btnStyle.completeIcon,
      '看板完成按钮改为低调图标（无 btn-primary 实心按钮），避免误点：' + JSON.stringify(btnStyle));

    /* ---------------- 6. 看板圆点改状态 ---------------- */
    const move = await ev(`(() => {
      state.todoView = 'board'; render();
      const card = Array.from(document.querySelectorAll('.ik-card')).find(c => /整理书签/.test(c.textContent));
      const dot = card && card.querySelector('.ik-dot-doing');
      if (dot) dot.click();
      const st = DATA.logs.find(l => l.id === 'p_q4').status;
      state.todoView = 'list'; render();
      return st;
    })()`);
    check(move === 'doing', '点看板圆点直接改待办状态：' + move);

    /* ---------------- 7. 表单录入优先级 ---------------- */
    const form = await ev(`(() => {
      openLogModal('p_q2');
      const sel = document.querySelector('#formLogEdit select[name="priority"]');
      const opts = sel ? Array.from(sel.options).map(o => o.value) : [];
      const val = sel && sel.value;
      closeModal();
      return { opts, val };
    })()`);
    check(form.val === 'q2' && form.opts.join(',') === ',q1,q2,q3,q4',
      '编辑表单带出优先级、四象限齐全：' + JSON.stringify(form));

    /* ---------------- 8. 详情显示优先级 ---------------- */
    const detail = await ev(`(() => {
      closeModal(); openIssueModal('p_q1');
      const t = (document.querySelector('.modal-body') || {}).innerText || '';
      const has = /重要紧急/.test(t) && /优先级/.test(t);
      closeModal();
      return has;
    })()`);
    check(detail, '详情弹窗显示优先级');

    /* ---------------- 9. 导出含优先级列 ---------------- */
    const exported = await ev(`(() => {
      let heads = null;
      const orig = window.exportTableXlsx;
      window.exportTableXlsx = function(name, sheet, h) { heads = h; };
      exportLogCsv('todo');
      window.exportTableXlsx = orig;
      return heads ? heads.indexOf('优先级四象限') : -1;
    })()`);
    check(exported >= 0, '导出明细含「优先级四象限」列：index=' + exported);

    console.log('\n待办四象限 / 看板 / 统计：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR  ' + (e && e.stack ? e.stack : e));
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
