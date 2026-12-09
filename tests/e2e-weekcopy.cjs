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
          { id: 'mon-eve', projectId: 'p2', date: '2026-11-16', period: 'evening', title: '夜间值守', status: 'todo', createdAt: 150 },
          { id: 'tue', projectId: 'p2', date: '2026-11-17', period: 'allday', title: '现场巡检', status: 'done', createdAt: 200 },
          { id: 'wed1', projectId: 'p1', date: '2026-11-18', period: 'morning', title: '策略备份', status: 'todo', createdAt: 300 },
          { id: 'wed3', projectId: 'p1', date: '2026-11-18', period: 'morning', title: '策略回滚', status: 'todo', createdAt: 350 },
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
    check(seed === 9, '隔离数据注入（含全天 / 晚上 / 同段多条 / 请假 / 取消 / 周六安排用于验证拆分与过滤）');

    const txt = await ev(`weekPlanCopyText()`);
    const rows = txt.split('\n');
    check(rows.length === 3, '复制本周安排拆成三行（上午 / 下午 / 晚上），实际 ' + rows.length + ' 行');
    check(rows.every(r => r.split('\t').length === 20), '每行 20 格（周一到周五 × 4 列）');
    const am = rows[0].split('\t'), pm = rows[1].split('\t'), eve = rows[2].split('\t');

    /* 上午行 周一：项目编号 | 客户+内容 | 项目经理 | 现场 */
    check(am[0] === 'GF-001', '上午行周一项目编号：' + am[0]);
    check(/^广发银行股份有限公司/.test(am[1]) && /盘点接口联调/.test(am[1]) && am[1].indexOf('#') < 0 && am[1].indexOf('\n') < 0,
      '上午行周一客户+内容含客户名与去 Markdown 记号的工作内容，且压成单行：' + am[1]);
    check(am[2] === '唐绍庆' && am[3] === '现场', '上午行周一项经理 / 现场：' + am.slice(2, 4).join(' | '));

    /* 全天工作（周二 tue）同时出现在上午行和下午行 */
    check(am[4] === 'XH-002' && /星海集团/.test(am[5]) && /现场巡检/.test(am[5]) && am[6] === '陈磊' && am[7] === '现场',
      '全天工作拆进上午行（周二）：' + am.slice(4, 8).join(' | '));
    check(pm[4] === 'XH-002' && /现场巡检/.test(pm[5]) && pm[6] === '陈磊' && pm[7] === '现场',
      '全天工作同时拆进下午行（周二）：' + pm.slice(4, 8).join(' | '));

    /* 周三上午有两条（策略备份 / 策略回滚），只写第一条，不再用 / 合并；下午单独一条 */
    check(am[8] === 'GF-001' && /策略备份/.test(am[9]) && !/出方案/.test(am[9]) && am[9].indexOf('/') < 0 && !/策略回滚/.test(am[9]),
      '周三上午有两条也只写第一条、不合并：' + am.slice(8, 12).join(' | '));
    check(pm[8] === 'GF-001' && /出方案/.test(pm[9]) && !/策略备份/.test(pm[9]) && !/策略回滚/.test(pm[9]),
      '周三下午行只有下午那条：' + pm.slice(8, 12).join(' | '));

    /* 周四全天请假：上午 / 下午两行都占位；取消仍过滤 */
    check(am[12] === '请假' && am[13] === '年假 · 年假回老家' && am[14] === '陈磊' && am[15] === '请假',
      '上午行周四请假占位、取消过滤：' + am.slice(12, 16).join(' | '));
    check(pm[12] === '请假' && pm[13] === '年假 · 年假回老家' && pm[15] === '请假',
      '下午行周四也占位（全天请假拆上午+下午）：' + pm.slice(12, 16).join(' | '));

    /* 晚上行：只有周一夜间值守；其余为空（全天才不占晚上） */
    check(eve[0] === 'XH-002' && /星海集团/.test(eve[1]) && /夜间值守/.test(eve[1]) && eve[2] === '陈磊' && eve[3] === '现场',
      '晚上行周一取晚上安排：' + eve.slice(0, 4).join(' | '));
    check(eve.slice(4).every(c => c === ''), '晚上行其余为空（全天工作不占晚上）');

    /* 周五无安排 + 周六不算本周 */
    check(am.slice(16, 20).every(c => c === '') && pm.slice(16, 20).every(c => c === ''),
      '周五上午 / 下午无安排留空，周六加班不进本周（只到周五）');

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
    check(clickCopy.copied === txt, '点按钮复制的就是上午/下午/晚上三行文本');

    /* 按天复制格式：每条安排一行，Tab 分 4 列（不带日期/时间），换行分行 */
    const lines = await ev(`weekPlanCopyTextLines()`);
    const lineRows = lines.split('\n').map(x => x.split('\t'));
    check(lineRows.length === 7 && lineRows.every(r => r.length === 4),
      '逐行格式：周一 2 条 + 周二 1 条 + 周三 3 条 + 周四请假 1 条，每行 4 列（实际 ' + lineRows.length + ' 行）');
    check(lineRows[0][0] === 'GF-001' && /广发银行股份有限公司/.test(lineRows[0][1]) && lineRows[0][2] === '唐绍庆' && lineRows[0][3] === '现场',
      '逐条第一行：编号 / 客户+内容 / 项目经理 / 现场（无日期列）：' + lineRows[0].join(' | '));
    check(/夜间值守/.test(lineRows[1][1]), '逐行格式晚上安排单独占一行（按天复制不区分时段）');
    check(lineRows[3][0] === 'GF-001' && lineRows[4][0] === 'GF-001' && /策略备份/.test(lineRows[3][1]) && /策略回滚/.test(lineRows[4][1]) && /出方案/.test(lineRows[5][1]),
      '逐行格式同一天三条工作安排各占一行（按天复制仍逐条，不受按周复制只取一条影响）');
    check(lineRows[6][0] === '请假' && lineRows[6][1] === '年假 · 年假回老家' &&
      lineRows[6][2] === '陈磊' && lineRows[6][3] === '请假' && !/取消的活|周六加班/.test(lines),
      '逐行格式请假占一行（请假/假别·事由/请假人/请假），取消与周六仍过滤：' + lineRows[6].join(' | '));
    check(!/11月\d+日|\d{4}-\d{2}-\d{2}/.test(lines), '逐行格式不带日期/时间');

    /* 「逐条复制」改成按天复制：每天安排右侧操作列一个按钮，只复制这一天 */
    const clickDay = await ev(`(async () => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week'; render();
      const btn = document.querySelector('[data-action="copy-day-plan"][data-date="2026-11-18"]');
      window.__copiedDay = null;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copiedDay = t; return Promise.resolve(); };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 150));
      if (navigator.clipboard && orig) navigator.clipboard.writeText = orig;
      return { hasBtn: !!btn, copied: window.__copiedDay,
        oldBtn: !!document.querySelector('[data-action="copy-week-plan-lines"]') };
    })()`);
    check(clickDay.hasBtn, '每天安排右侧有「复制当天安排」按钮');
    check(clickDay.oldBtn === false, '旧的「逐条复制」按钮已移除');
    check(clickDay.copied === [lineRows[3].join('\t'), lineRows[4].join('\t'), lineRows[5].join('\t')].join('\n'),
      '点按钮只复制当天的三条安排，不是整周：' + String(clickDay.copied).slice(0, 80));
    check(!/11月\d+日|\d{4}-\d{2}-\d{2}/.test(String(clickDay.copied)), '点按钮复制的当天安排不带日期/时间');

    /* 上午 / 下午整行全空、只有晚上有安排：必须保留三行且空行照样占位，粘到表格才对得上 */
    const blankSlots = await ev(`(() => {
      DATA.plans = finalizeData(normalize({
        projects: [{ id: 'p2', name: '星海巡检项目', code: 'XH-002', manager: '陈磊', status: 'active', color: COLORS[1], client: { company: '星海集团' } }],
        plans: [{ id: 'only-eve', projectId: 'p2', date: '2026-11-18', period: 'evening', title: '夜间值守', status: 'todo' }]
      })).plans;
      const t = weekPlanCopyText();
      const rows = t.split('\\n').map(r => r.split('\\t'));
      return { lines: rows.length, widths: rows.map(r => r.length),
        amBlank: rows[0].every(c => c === ''), pmBlank: rows[1].every(c => c === ''),
        eveCell: rows[2].slice(8, 12) };
    })()`);
    check(blankSlots.lines === 3 && blankSlots.widths.every(w => w === 20),
      '上午/下午全空时仍输出三行、每行 20 格：' + JSON.stringify(blankSlots.widths));
    check(blankSlots.amBlank && blankSlots.pmBlank,
      '上午行 / 下午行是 20 个空格子占位（不是跳过、不是 0 格）');
    check(blankSlots.eveCell[0] === 'XH-002' && /夜间值守/.test(blankSlots.eveCell[1]),
      '晚上行第 4 列位置有内容，与空行对齐不错位：' + blankSlots.eveCell.join(' | '));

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
    check(empty.txt.split('\n').length === 3 && empty.txt.split('\t').length === 58 && empty.txt.replace(/[\t\n]/g, '') === '' && empty.copied === null,
      '本周无安排时不复制（输出三行×20 格空位但不写入剪贴板）');

    console.log('\n复制本周安排回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
