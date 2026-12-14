/* 「以后再说」= 待办没填截止日期 回归
 * 覆盖：normalize 把老数据的 date 迁到 dueDate / 登记日期由 createdAt 还原 / 无截止日期排最后 /
 *       不催办不算逾期 / 截止列显示「以后再说」不 NaN / 表单只有待办有截止日期 /
 *       补截止日期即唤醒 / 三态看板 / 列表完成按钮低调 / 关联项目列宽 / 截止日期表头。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8905, CDP = 8922;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-someday-e2e-'));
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

    /* ---------------- 1. normalize：date 归位成登记日期，截止日期搬到 dueDate ---------------- */
    const norm = await ev(`(() => {
      const x = normalize({ logs: [
        { id: 'a', kind: 'todo', title: '空日期待办', status: 'open' },
        { id: 'b', kind: 'todo', title: '有日期待办', status: 'open', date: '2026-11-20' },
        { id: 'c', kind: 'issue', title: '问题', status: 'open', date: '2026-11-18' }
      ], projects: [], plans: [], assets: [] });
      return {
        todoEmpty: { date: x.logs[0].date, due: x.logs[0].dueDate },
        todoDate: { date: x.logs[1].date, due: x.logs[1].dueDate },
        issueDate: { date: x.logs[2].date, due: x.logs[2].dueDate }
      };
    })()`);
    check(norm.todoEmpty.due === '' && /^\d{4}-\d{2}-\d{2}$/.test(norm.todoEmpty.date),
      '老待办的空日期：截止日期仍为空（以后再说），登记日期由 createdAt 还原：' + JSON.stringify(norm.todoEmpty));
    check(norm.todoDate.due === '2026-11-20' && norm.todoDate.date !== '2026-11-20',
      '老待办原有的日期迁到 dueDate，登记日期不再被当成截止日期：' + JSON.stringify(norm.todoDate));
    check(norm.issueDate.date === '2026-11-18' && norm.issueDate.due === '',
      '问题的 date 就是登记日期，且没有截止日期：' + JSON.stringify(norm.issueDate));

    /* 已迁移过的记录再 normalize 一次，字段不会被搬乱 */
    const again = await ev(`(() => {
      const once = normalize({ logs: [{ id: 'r', kind: 'todo', title: 'r', status: 'open',
        date: '2026-11-10', dueDate: '2026-12-01' }], projects: [], plans: [], assets: [] }).logs[0];
      const twice = normalize({ logs: [once], projects: [], plans: [], assets: [] }).logs[0];
      return { date: twice.date, due: twice.dueDate };
    })()`);
    check(again.date === '2026-11-10' && again.due === '2026-12-01',
      'normalize 幂等：登记日期与截止日期各就各位：' + JSON.stringify(again));

    /* ---------------- 2. isSomeday 新语义 ---------------- */
    const sem = await ev(`({
      empty: isSomeday({ kind: 'todo', dueDate: '' }),
      filled: isSomeday({ kind: 'todo', dueDate: todayKey() }),
      legacy: isSomeday({ kind: 'todo', date: todayKey() }),
      memo: isSomeday({ kind: 'note', date: todayKey() })
    })`);
    check(sem.empty === true && sem.filled === false && sem.memo === false && sem.legacy === false,
      'isSomeday = 待办没截止日期（备忘没有截止概念）：' + JSON.stringify(sem));

    /* ---------------- 3. 造数据 ---------------- */
    const setup = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.itemProject = 'all';
      state.todoFilter = 'open'; state.todoPriority = 'all'; state.todoView = 'list';
      DATA.logs.length = 0; DATA.plans.length = 0;
      const now = Date.now();
      const past = toKey(new Date(now - 2 * 864e5));
      const mk = (id, kind, title, date, status) => ({
        id, projectId: '', planId: null, planIds: [], assetId: null, date: date,
        kind, title, detail: '', nextAction: '', priority: '', status: status || 'open',
        solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now, resolvedAt: null
      });
      DATA.logs.push(
        mk('sd_later_todo', 'todo', '以后再做的待办', ''),
        mk('sd_today', 'todo', '今天要做的待办', todayKey()),
        mk('sd_overdue', 'todo', '过期的待办', past),
        mk('sd_memo', 'note', '备忘一条', todayKey())
      );
      save(); render();
      return { n: DATA.logs.length };
    })()`);
    check(setup.n === 4, '测试数据就绪：' + setup.n);

    /* ---------------- 4. 待办表：无日期排最后、显示「以后再说」、不催办 ---------------- */
    const todoView = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      const titles = rows.map(r => (r.querySelector('.issue-link') || {}).textContent || '');
      const later = rows.find(r => /以后再做的待办/.test(r.textContent));
      const over = rows.find(r => /过期的待办/.test(r.textContent));
      const stats = (document.querySelector('.filter-bar') || {}).textContent || '';
      return {
        order: titles.join('|'),
        laterDate: later ? later.children[0].textContent : '',
        laterLate: !!(later && /已逾期/.test(later.textContent)),
        overLate: !!(over && /已逾期/.test(over.textContent)),
        wake: !!(later && later.querySelector('[data-action="someday-toggle"]')),
        stats,
        head: (document.querySelector('.issue-table thead') || {}).textContent || ''
      };
    })()`);
    check(/今天要做的待办/.test(todoView.order) && todoView.order.indexOf('过期的待办') < todoView.order.indexOf('以后再做的待办'),
      '无日期待办排在最后：' + todoView.order);
    check(/以后再说/.test(todoView.laterDate), '无日期显示「以后再说」：' + todoView.laterDate);
    check(!todoView.laterLate && todoView.overLate, '无日期不算逾期，过期有日期的照常标逾期');
    check(!todoView.wake, '列表不再有「唤醒」按钮');
    check(/截止日期/.test(todoView.head) && !/>日期</.test(todoView.head), '表头是「截止日期」：' + todoView.head.trim());
    check(/今天 1 条 · 逾期 1 条/.test(todoView.stats), '统计不含无日期待办：' + todoView.stats.slice(-30));

    /* ---------------- 5. 表单：截止日期只对待办出现 ---------------- */
    const form = await ev(`(() => {
      openLogModal('sd_later_todo');
      const f = document.querySelector('#formLogEdit');
      const due = f.querySelector('[data-log-due]');
      const r = {
        hasCheckbox: !!f.querySelector('input[name="someday"]'),
        dueShown: !!due && !due.hidden,
        dueVal: due ? f.querySelector('input[name="dueDate"]').value : '(无)',
        dateVal: f.querySelector('input[name="date"]').value,
        dateLabel: (f.querySelector('[data-log-date-label]') || {}).textContent || '',
        today: todayKey(),
        hint: /留空/.test(f.textContent)
      };
      /* 换成「备忘」：截止日期整块收起，日期标签跟着变成记录日期 */
      const k = f.querySelector('select[name="kind"]');
      k.value = 'note'; k.dispatchEvent(new Event('change'));
      r.memoDueHidden = due.hidden;
      r.memoLabel = (f.querySelector('[data-log-date-label]') || {}).textContent || '';
      closeModal();
      return r;
    })()`);
    check(!form.hasCheckbox && form.hint, '编辑表单没有 someday 勾选框，改为「留空」提示');
    check(form.dueShown && form.dueVal === '', '待办有独立的「截止日期」，空日期就留空：' + JSON.stringify(form));
    check(form.dateVal === form.today && form.dateLabel === '登记日期',
      '登记日期单独一栏、默认今天，不再被当成截止日期：' + form.dateVal + ' / ' + form.dateLabel);
    check(form.memoDueHidden && form.memoLabel === '记录日期',
      '换成备忘后截止日期收起、标签变「记录日期」：' + form.memoLabel);

    /* 新建待办：登记日期落在今天（当天议程里能看到），截止日期留空 = 以后再说。
       这是 GTD 的「日历只放硬承诺」—— 连着记五条，不该第二天全部变逾期。 */
    const blank = await ev(`(() => {
      closeModal();
      openLogModal(null, null, 'todo', '');
      const f = document.querySelector('#formLogEdit');
      const r = {
        dateVal: f.querySelector('input[name="date"]').value,
        dueVal: f.querySelector('input[name="dueDate"]').value,
        today: todayKey(),
        hint: /留空/.test(f.textContent) && !/默认今天/.test(f.textContent),
        projFull: f.querySelector('select[name="projectId"]').closest('.field').classList.contains('full'),
        projLabel: (f.querySelector('label') || {}).textContent || ''
      };
      closeModal();
      return r;
    })()`);
    check(blank.dateVal === blank.today && blank.dueVal === '',
      '新增待办：登记日期默认今天、截止日期留空（以后再说）：' + JSON.stringify(blank));
    check(blank.hint, '表单说明写清「留空 = 以后再说」，不再默认今天');
    check(blank.projFull, '关联项目独占整行，项目名不再挤在半栏');

    /* 待办页已经移除内联录入框，新增统一走页头按钮（弹窗里的默认值上面已验） */
    const quick = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; render();
      return { inline: !!document.querySelector('#formItemInline'),
        addBtn: !!document.querySelector('#topActions [data-action="new-log"][data-kind="todo"]') };
    })()`);
    check(!quick.inline && quick.addBtn,
      '待办页不再铺内联录入区，新增走页头按钮：' + JSON.stringify(quick));

    /* ---------------- 6. 详情无提示条与开关 ---------------- */
    const detail = await ev(`(() => {
      openIssueModal('sd_later_todo');
      const r = {
        tip: !!document.querySelector('.someday-tip'),
        wake: !!document.querySelector('.modal-foot [data-action="someday-toggle"]')
      };
      closeModal();
      return r;
    })()`);
    check(!detail.tip && !detail.wake, '详情弹窗不再有暂缓提示条与唤醒按钮');

    /* ---------------- 7. 补截止日期 = 唤醒 ---------------- */
    const woke = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'sd_later_todo');
      l.dueDate = todayKey();
      const r = { due: l.dueDate, someday: isSomeday(l) };
      render();
      const row = Array.from(document.querySelectorAll('.issue-table tbody tr'))
        .find(r => /以后再做的待办/.test(r.textContent));
      r.dateText = row ? row.children[0].textContent : '';
      return r;
    })()`);
    check(!!woke.due && woke.someday === false && !/以后再说/.test(woke.dateText),
      '补上截止日期即唤醒、恢复排序：' + JSON.stringify(woke));

    /* ---------------- 8. 列表完成按钮低调 + 项目并进标题列 ---------------- */
    const ui = await ev(`(() => {
      const row = document.querySelector('.issue-table tbody tr');
      const foot = row.children[4];
      const proj = row.querySelector('.td-proj');
      const heads = Array.from(document.querySelectorAll('.issue-table thead th')).map(t => t.textContent.trim());
      return {
        primary: !!foot.querySelector('.btn-primary'),
        completeIcon: !!foot.querySelector('[data-action="resolve-log"].icon-btn'),
        heads: heads.join(','), hasProj: !!proj,
        projMax: proj ? getComputedStyle(proj).maxWidth : ''
      };
    })()`);
    check(!ui.primary && ui.completeIcon, '列表完成按钮改为低调图标');
    check(ui.heads === '截止日期,项目 · 待办,优先级,状态,操作' && ui.hasProj,
      '关联项目并进标题列（5 列、项目是胶囊标签）：' + JSON.stringify([ui.heads, ui.projMax]));

    /* ---------------- 9. 看板三列（无「待确认」） ---------------- */
    const board = await ev(`(() => {
      state.todoView = 'board'; render();
      const cols = Array.from(document.querySelectorAll('.todo-board .ik-col'));
      const labels = cols.map(c => (c.querySelector('.ik-col-head .tag') || {}).textContent || '');
      const dots = document.querySelectorAll('.ik-card .ik-dots .ik-dot').length;
      state.todoView = 'list'; render();
      return { n: cols.length, labels, dotsPerCard: dots / Math.max(1, cols.reduce((n,c)=>n+c.querySelectorAll('.ik-card').length,0)) };
    })()`);
    check(board.n === 3 && board.labels.join(',') === '待处理,处理中,已完成',
      '看板只有三列、无「待确认」：' + board.labels.join(','));
    check(board.dotsPerCard === 3, '看板卡片只有三个状态圆点：' + board.dotsPerCard);

    console.log('「以后再说」=无截止日期：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR  ' + (e && e.stack ? e.stack : e));
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
