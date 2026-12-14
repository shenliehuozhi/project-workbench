/* 待办子任务回归：拆解、打勾、增删、进度徽章、优先级独立成列
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8909, CDP = 8926;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-subtask-e2e-'));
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

    /* 1. normalize：保留子任务、丢弃空标题、done 归一为布尔 */
    const norm = await ev(`(() => {
      const x = normalize({ logs: [{ id: 'n1', kind: 'todo', title: '带子任务的待办', status: 'open', date: '',
        subtasks: [{ title: '第一步', done: true }, { title: '   ' }, { title: '第二步' }, { id: 'x2', title: '第三步', done: 1 }] }],
        projects: [], plans: [], assets: [] });
      const s = x.logs[0].subtasks;
      return { n: s.length, first: s[0], third: s[2] };
    })()`);
    check(norm.n === 3, 'normalize 保留 3 条有效子任务、丢掉空标题：' + norm.n);
    check(norm.first.done === true && norm.third.done === false, 'done 归一为布尔：' + JSON.stringify(norm));

    /* 2. 造数据：一条待办带 2 个子任务（1 条已完成） */
    const setup = await ev(`(() => {
      const now = Date.now(), t = todayKey();
      DATA.logs = [{
        id: 'st_todo', projectId: '', planId: null, planIds: [], assetId: null, date: t,
        kind: 'todo', title: '割接前准备', detail: '', nextAction: '', priority: 'q1', status: 'open',
        solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null,
        subtasks: [{ id: 's1', title: '导出旧配置', done: true }, { id: 's2', title: '通知客户窗口', done: false }]
      }];
      DATA.plans = []; DATA.projects = [];
      state.view = 'issues'; state.issueTab = 'todo'; state.itemProject = 'all';
      state.todoFilter = 'open'; state.todoPriority = 'all'; state.todoView = 'list';
      render();
      return { n: subtasksOf(DATA.logs[0]).length, done: subtaskDoneN(DATA.logs[0]) };
    })()`);
    check(setup.n === 2 && setup.done === 1, '测试数据：2 条子任务、完成 1 条：' + JSON.stringify(setup));

    /* 3. 列表：优先级独立成列 + 子任务进度徽章 */
    const list = await ev(`(() => {
      const heads = Array.from(document.querySelectorAll('.issue-table thead th')).map(t => t.textContent.trim());
      const row = document.querySelector('.issue-table tbody tr');
      const cells = Array.from(row.children).map(c => c.textContent.trim());
      const badge = row.querySelector('.st-badge');
      return { heads, cells, badge: badge ? badge.textContent.trim() : '', prioCell: row.children[2].innerHTML };
    })()`);
    check(list.heads.join(',') === '截止日期,项目 · 待办,优先级,状态,操作', '表头 5 列、优先级独立成列（关联项目已并入标题）：' + list.heads.join(','));
    check(/重要紧急/.test(list.prioCell), '优先级标签落在自己的列里');
    check(!/重要紧急/.test(list.cells[1]), '待办标题列不再混排优先级标签');
    check(/1\/2/.test(list.badge), '列表显示子任务进度 1/2：' + list.badge);

    /* 4. 详情里直接能看到子任务清单（可勾选 / 新增），另有「完整编辑」入口去改原始记录 */
    const noDetail = await ev(`(() => {
      openIssueModal('st_todo');
      const m = document.querySelector('.modal');
      const out = { hasBox: !!m.querySelector('.subtask-box'), hasForm: !!m.querySelector('[data-subtask-add]'),
        items: m.querySelectorAll('.subtask-item').length,
        toEdit: !!m.querySelector('[data-action="edit-log-from-issue"]'),
        badge: !!m.querySelector('.st-badge') };
      closeModal();
      return out;
    })()`);
    check(noDetail.hasBox && noDetail.hasForm && noDetail.items === 2,
      '详情弹窗直接列出子任务，可就地勾选 / 新增：' + JSON.stringify(noDetail));
    check(noDetail.toEdit, '详情里有「完整编辑」入口跳到原始记录：' + noDetail.toEdit);

    await ev(`openLogModal('st_todo'); true`);
    await settle();
    const detail = await ev(`(() => {
      const m = document.querySelector('.modal');
      const items = Array.from(document.querySelectorAll('.subtask-item'));
      return {
        head: /子任务（1\\/2）/.test((m || {}).textContent || ''),
        n: items.length,
        done: items.filter(x => x.classList.contains('is-done')).length,
        titles: items.map(x => (x.querySelector('.st-title') || {}).textContent || ''),
        hasForm: !!document.querySelector('[data-subtask-add]')
      };
    })()`);
    check(detail.head && detail.n === 2 && detail.done === 1, '编辑原始记录显示「子任务（1/2）」与两条清单：' + JSON.stringify(detail));
    check(detail.hasForm, '编辑原始记录里有新增子任务的输入框');

    /* 5. 打勾：1/2 → 2/2，列表徽章同步 */
    await ev(`document.querySelectorAll('.subtask-item [data-action="subtask-toggle"]')[1].click()`);
    await settle();
    const toggled = await ev(`(() => {
      const l = DATA.logs[0];
      const m = document.querySelector('.modal');
      return { done: subtaskDoneN(l), head: /子任务（2\\/2）/.test((m || {}).textContent || ''),
        stillEdit: !!document.getElementById('formLogEdit') };
    })()`);
    check(toggled.done === 2 && toggled.head && toggled.stillEdit, '打勾后进度变 2/2 且留在编辑弹窗：' + JSON.stringify(toggled));

    /* 6. 新增：输入标题回车后多一条 */
    await ev(`(() => {
      const input = document.querySelector('[data-subtask-add] [data-subtask-title]');
      input.value = '备份完成后再核对';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`);
    await settle();
    const added = await ev(`(() => {
      const l = DATA.logs[0];
      const items = Array.from(document.querySelectorAll('.subtask-item'));
      return { n: subtasksOf(l).length, titles: items.map(x => (x.querySelector('.st-title') || {}).textContent || ''),
        head: /子任务（2\\/3）/.test((document.querySelector('.modal') || {}).textContent || '') };
    })()`);
    check(added.n === 3 && added.titles.indexOf('备份完成后再核对') >= 0, '新增子任务后清单多一条：' + JSON.stringify(added.titles));
    check(added.head, '新增后计数变 2/3');

    /* 7. 删除：删掉刚加的那条 */
    await ev(`(() => {
      const items = Array.from(document.querySelectorAll('.subtask-item'));
      const target = items.find(x => /备份完成后再核对/.test(x.textContent));
      target.querySelector('[data-action="subtask-del"]').click();
      return true;
    })()`);
    await settle();
    const removed = await ev(`(() => {
      const l = DATA.logs[0];
      return { n: subtasksOf(l).length, titles: subtasksOf(l).map(s => s.title) };
    })()`);
    check(removed.n === 2 && removed.titles.indexOf('备份完成后再核对') < 0, '删除子任务生效：' + JSON.stringify(removed.titles));

    /* 8. 关掉编辑弹窗后列表徽章仍是 2/2 */
    await ev(`closeModal()`);
    await settle();
    const listAfter = await ev(`(() => {
      const b = document.querySelector('.st-badge');
      return { text: b ? b.textContent.trim() : '', allDone: !!(b && b.classList.contains('st-all-done')) };
    })()`);
    check(/2\/2/.test(listAfter.text) && listAfter.allDone, '列表徽章更新为 2/2 并标记全部完成：' + JSON.stringify(listAfter));

    /* 9. 子任务不改变主事项状态，也不影响主事项完成 */
    const stateOk = await ev(`(() => { const l = DATA.logs[0]; return { status: l.status, open: logOpen(l) }; })()`);
    check(stateOk.status === 'open' && stateOk.open === true, '子任务全勾完也不会自动完成主待办：' + JSON.stringify(stateOk));

    /* 10. 列表标题旁就有「+」：点开就地输入，回车即存并继续待在原地 */
    const plus = await ev(`(() => {
      const row = document.querySelector('.issue-table tbody tr');
      const btn = row.querySelector('.td-title [data-action="subtask-quick"]');
      if (!btn) return { found: false };
      const inTitle = !!btn.closest('.td-title');
      btn.click();
      const f = document.querySelector('#formSubtaskQuick');
      return { found: true, inTitle, col: Array.from(row.children).indexOf(btn.closest('td')),
        opened: !!f, focused: document.activeElement === (f && f.querySelector('input[name="title"]')) };
    })()`);
    check(plus.found && plus.inTitle && plus.col === 1, '列表待办标题旁有「+」快捷按钮：' + JSON.stringify(plus));
    check(plus.opened && plus.focused, '点「+」就地展开输入框并自动聚焦');

    await ev(`(() => {
      const f = document.querySelector('#formSubtaskQuick');
      f.querySelector('input[name="title"]').value = '和客户确认窗口';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    await settle();
    const quickAdded = await ev(`(() => {
      const l = DATA.logs[0];
      const chip = document.querySelector('.st-badge');
      return { n: subtasksOf(l).length, titles: subtasksOf(l).map(s => s.title),
        chip: chip ? chip.textContent.trim() : '', again: !!document.querySelector('#formSubtaskQuick') };
    })()`);
    check(quickAdded.n === 3 && quickAdded.titles.indexOf('和客户确认窗口') >= 0, '列表里回车即添上子任务：' + JSON.stringify(quickAdded.titles));
    check(/2\/3/.test(quickAdded.chip), '列表进度徽章同步为 2/3：' + quickAdded.chip);
    check(quickAdded.again, '存完输入框留着，可以接着加下一条');

    await ev(`document.querySelector('[data-action="subtask-quick-cancel"]').click()`);
    const cancelled = await ev(`!document.querySelector('.st-quick-form')`);
    check(cancelled === true, '点「取消」收起快速输入框');

    /* 11. 编辑弹窗里的子任务输入框：默认无黑框、有圆角，聚焦样式规则在 stylesheet 里存在 */
    const focusStyle = await ev(`(() => {
      openLogModal('st_todo');
      const box = document.querySelector('[data-subtask-add] [data-subtask-title]');
      if (!box) return { found: false };
      const cs = getComputedStyle(box);
      /* 看 stylesheet 里有没有这条聚焦光圈规则，避免被编辑弹窗的异步挂载抢焦点干扰 */
      let hasFocusRule = false;
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText === '.subtask-add input:focus' && /box-shadow/.test(rule.style.cssText)) { hasFocusRule = true; break; }
          }
        } catch (e) {}
        if (hasFocusRule) break;
      }
      box.focus();
      return { found: true, focused: document.activeElement === box, outline: cs.outlineStyle,
        radius: cs.borderRadius, hasFocusRule };
    })()`);
    check(focusStyle.found && focusStyle.outline === 'none' && focusStyle.radius !== '0px',
      '编辑弹窗子任务输入框无默认黑框、有圆角：' + JSON.stringify(focusStyle));
    check(focusStyle.hasFocusRule, '聚焦光圈样式规则存在（柔和蓝色 + 圆角，与全站一致）');
    await ev(`closeModal()`);

    console.log('待办子任务：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR  ' + (e && e.stack ? e.stack : e));
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
