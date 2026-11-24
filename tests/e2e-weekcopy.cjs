/* 一键复制本周安排：周一到周五横向一行 20 格（项目编号 / 客户+内容 / 项目经理 / 现场）
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8857, CDP = 8891;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-weekcopy-'));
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

    /* 2026-11-16 是周一；本周 11-16(一) ~ 11-20(五) */
    const seed = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '广发银行WAF项目', code: 'GF-001', manager: '唐绍庆', status: 'active', color: COLORS[0],
            client: { company: '广发银行股份有限公司' } },
          { id: 'p2', name: '星海巡检项目', code: 'XH-002', manager: '陈磊', status: 'active', color: COLORS[1],
            client: { company: '星海集团' } }
        ],
        people: [{ id: 'pe1', name: '唐绍庆' }, { id: 'pe2', name: '陈磊' }],
        plans: [
          { id: 'mon', projectId: 'p1', date: '2026-11-16', period: 'morning', title: '## 盘点接口联调\\n- 核对 WAF 策略', status: 'todo', createdAt: 100 },
          { id: 'tue', projectId: 'p2', date: '2026-11-17', period: 'allday', title: '现场巡检', status: 'done', createdAt: 200 },
          { id: 'wed1', projectId: 'p1', date: '2026-11-18', period: 'morning', title: '策略备份', status: 'todo', createdAt: 300 },
          { id: 'wed2', projectId: 'p1', date: '2026-11-18', period: 'afternoon', title: '出方案', status: 'todo', createdAt: 400 },
          { id: 'thu-leave', date: '2026-11-19', kind: 'leave', leaveType: 'annual', staff: '陈磊', period: 'allday', title: '年假回老家', status: 'todo', createdAt: 500 },
          { id: 'thu-cancel', projectId: 'p1', date: '2026-11-19', period: 'morning', title: '取消的活', status: 'cancel', createdAt: 600 },
          { id: 'sat', projectId: 'p1', date: '2026-11-21', period: 'morning', title: '周六加班', status: 'todo', createdAt: 700 }
        ],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      state.weekStart = fromKey('2026-11-16');
      render();
      return DATA.plans.length;
    })()`);
    check(seed === 7, '隔离数据注入（含请假 / 取消 / 周六安排用于验证过滤）');

    const txt = await ev(`weekPlanCopyText()`);
    const cells = txt.split('\t');
    check(cells.length === 20, '一共 20 格（周一到周五 × 4 列），实际 ' + cells.length);

    /* 周一：项目编号 | 客户+内容 | 项目经理 | 现场 */
    check(cells[0] === 'GF-001', '周一项目编号：' + cells[0]);
    check(/^广发银行股份有限公司/.test(cells[1]) && /盘点接口联调/.test(cells[1]) && cells[1].indexOf('#') < 0 && cells[1].indexOf('\n') < 0,
      '周一客户+内容含客户名与去 Markdown 记号的工作内容，且压成单行：' + cells[1]);
    check(cells[2] === '唐绍庆', '周一项经理：' + cells[2]);
    check(cells[3] === '现场', '周一现场列默认「现场」：' + cells[3]);

    /* 周二：不同项目 */
    check(cells[4] === 'XH-002' && /星海集团/.test(cells[5]) && /现场巡检/.test(cells[5]) && cells[6] === '陈磊' && cells[7] === '现场',
      '周二取第二个项目的编号 / 客户+内容 / 经理 / 现场');

    /* 周三：同一天两条，每个字段用 / 合并 */
    check(cells[8] === 'GF-001/GF-001' && /策略备份/.test(cells[9]) && /出方案/.test(cells[9]) && cells[9].indexOf('/') >= 0 && cells[10] === '唐绍庆/唐绍庆',
      '周三多条安排按字段用 / 合并：编号=' + cells[8] + ' 内容=' + cells[9]);

    /* 周四：请假照常占位（编号=请假 / 内容=假别·事由 / 人员=请假人 / 现场列=请假），取消仍过滤 */
    check(cells[12] === '请假' && cells[13] === '年假 · 年假回老家' && cells[14] === '陈磊' && cells[15] === '请假',
      '周四请假占位、取消过滤：' + cells.slice(12, 16).join(' | '));

    /* 周五无安排 + 周六不算本周 */
    check(cells.slice(16, 20).every(c => c === ''), '周五无安排留空，周六加班不进本周（只到周五）');

    /* 按钮存在且点击真的复制了这段文本 */
    const clickCopy = await ev(`(async () => {
      state.view = 'calendar'; render();
      const btn = document.querySelector('[data-action="copy-week-plan"]');
      window.__copied = null;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 150));
      if (navigator.clipboard && orig) navigator.clipboard.writeText = orig;
      return { hasBtn: !!btn, label: btn ? btn.textContent.trim() : '', copied: window.__copied };
    })()`);
    check(clickCopy.hasBtn && /复制本周安排/.test(clickCopy.label), '工作安排页有「复制本周安排」按钮');
    check(clickCopy.copied === txt, '点按钮复制的就是 20 格文本');

    /* 合并单元格专用：每条安排一行，Tab 分 5 列，换行分行 */
    const lines = await ev(`weekPlanCopyTextLines()`);
    const lineRows = lines.split('\n').map(x => x.split('\t'));
    check(lineRows.length === 5 && lineRows.every(r => r.length === 5),
      '逐条复制：4 条工作安排 + 1 条请假各占一行、每行 5 列（实际 ' + lineRows.length + ' 行）');
    check(lineRows[0][0] === '11月16日' && lineRows[0][1] === 'GF-001' && /广发银行股份有限公司/.test(lineRows[0][2]) && lineRows[0][3] === '唐绍庆' && lineRows[0][4] === '现场',
      '逐条第一行：日期 / 编号 / 客户+内容 / 项目经理 / 现场：' + lineRows[0].join(' | '));
    check(lineRows[2][0] === '11月18日' && lineRows[3][1] === 'GF-001',
      '逐条复制同一天两条工作安排各占一行');
    check(lineRows[4][0] === '11月19日' && lineRows[4][1] === '请假' && lineRows[4][2] === '年假 · 年假回老家' &&
      lineRows[4][3] === '陈磊' && lineRows[4][4] === '请假' && !/取消的活|周六加班/.test(lines),
      '逐条复制请假占一行（日期/请假/假别·事由/请假人/请假），取消与周六仍过滤：' + lineRows[4].join(' | '));

    const clickLines = await ev(`(async () => {
      const btn = document.querySelector('[data-action="copy-week-plan-lines"]');
      window.__copied2 = null;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied2 = t; return Promise.resolve(); };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 150));
      if (navigator.clipboard && orig) navigator.clipboard.writeText = orig;
      return { hasBtn: !!btn, label: btn ? btn.textContent.trim() : '', copied: window.__copied2 };
    })()`);
    check(clickLines.hasBtn && /逐条复制/.test(clickLines.label), '工作安排页有「逐条复制」按钮');
    check(clickLines.copied === lines, '点逐条复制按钮复制的是逐行文本');

    /* 没有安排时不复制乱码 */
    const empty = await ev(`(async () => {
      DATA.plans = []; render();
      const btn = document.querySelector('[data-action="copy-week-plan"]');
      window.__copied = null;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 150));
      if (navigator.clipboard && orig) navigator.clipboard.writeText = orig;
      return { txt: weekPlanCopyText(), copied: window.__copied };
    })()`);
    check(empty.txt.split('\t').length === 20 && empty.txt.replace(/\t/g, '') === '' && empty.copied === null, '本周无安排时不复制（输出 20 个制表位但不写入剪贴板）');

    console.log('\n复制本周安排回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
