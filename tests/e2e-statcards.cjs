/* 统计块（KPI）统一卡片化：待办 / 问题跟进 / 复核 / 概览四处都用同一套外壳。
 * 重点防「退回裸文字」：以前只有复核页那四张可点的卡有描边，其余页面是没底没框的文字块。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8843, CDP = 9434;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-statcards-'));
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
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造数据：两条未完成待办（一条逾期）+ 一条已完成 + 一个项目，保证四处统计都有内容 */
    await ev(`(() => {
      const p = DATA.projects[0] ? DATA.projects[0].id : '';
      const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
      DATA.logs = [
        { id: 'sc1', kind: 'todo', title: '统计卡测试-未完成甲', projectId: p, date: back(-1), status: 'open', priority: 'q1', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'sc2', kind: 'todo', title: '统计卡测试-逾期乙', projectId: p, date: back(3), status: 'open', priority: 'q2', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'sc3', kind: 'todo', title: '统计卡测试-已完成丙', projectId: p, date: back(1), status: 'resolved', priority: 'q1', createdAt: Date.now(), resolvedAt: Date.now(), updatedAt: Date.now(), archivedAt: 0, updates: [] },
        { id: 'sc4', kind: 'issue', title: '统计卡测试-问题丁', projectId: p, date: back(2), status: 'doing', priority: 'q1', createdAt: Date.now(), updatedAt: Date.now(), updates: [] }
      ];
      save(); return true;
    })()`);

    const readCards = () => ev(`(() => {
      const list = Array.from(document.querySelectorAll('.stat-grid .stat-card'));
      return list.map(c => {
        const s = getComputedStyle(c), r = c.getBoundingClientRect();
        return { tag: c.tagName, borderW: s.borderTopWidth, borderStyle: s.borderTopStyle,
          radius: parseFloat(s.borderTopLeftRadius) || 0,
          bg: s.backgroundColor, bgImg: s.backgroundImage,
          h: Math.round(r.height), w: Math.round(r.width) };
      });
    })()`);
    const shellOk = c => c.borderW === '1px' && c.borderStyle === 'solid' && c.radius >= 8 &&
      (c.bgImg && c.bgImg !== 'none' ? true : c.bg !== 'rgba(0, 0, 0, 0)');
    const sameHeight = list => {
      const hs = list.map(c => c.h);
      return Math.max.apply(null, hs) - Math.min.apply(null, hs) <= 1;
    };

    const view = async (code, label) => {
      await ev(`(async () => { ${code}; await new Promise(r => setTimeout(r, 450)); return true; })()`);
      return readCards();
    };

    /* 1. 待办页 */
    const todo = await view(`state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; state.itemProject = 'all'; render()`, '待办');
    check(todo.length === 4, '待办页有四张统计卡：' + todo.length);
    check(todo.every(shellOk), '待办页四张都是白底 + 1px 描边 + 圆角的卡：' +
      JSON.stringify(todo.map(c => [c.borderW, c.bg, c.radius])));
    check(todo.every(c => c.tag === 'DIV'), '待办页的统计卡仍是普通块（不可点，不假装筛选按钮）');
    check(sameHeight(todo), '待办页四张卡等高，不因文案长短参差：' + JSON.stringify(todo.map(c => c.h)));

    /* 2. 问题跟进页 */
    const ops = await view(`state.view = 'ops'; render()`, '问题跟进');
    check(ops.length === 4 && ops.every(shellOk), '问题跟进页同样是四张卡片壳：' +
      JSON.stringify(ops.map(c => [c.borderW, c.bg, c.radius])));

    /* 3. 复核页（可点的按钮卡）：选中态走蓝框，未选中也是白底描边 */
    const rev = await view(`state.view = 'review'; state.reviewDim = 'time'; state.reviewFilter = 'all'; state.settleMonth = todayKey().slice(0, 7); render()`, '复核');
    check(rev.length === 4 && rev.every(c => c.tag === 'BUTTON'), '复核页四张仍是可点的 button：' + rev.length);
    check(rev.every(c => c.radius >= 8 && c.borderW === '1px'), '复核页四张都是圆角描边卡：' + JSON.stringify(rev.map(c => [c.borderW, c.radius])));
    check(rev.filter(c => c.bg !== 'rgba(0, 0, 0, 0)' || (c.bgImg && c.bgImg !== 'none')).length === 4,
      '复核页四张都有底色（选中态是渐变，未选中是白底），没有退回透明：' + JSON.stringify(rev.map(c => [c.bg, c.bgImg])));

    /* 4. 概览页：七张卡（原本就带 .card，确认没被新规则改坏） */
    const dash = await view(`state.view = 'dashboard'; render()`, '概览');
    check(dash.length === 7 && dash.every(c => c.radius >= 8 && c.borderW === '1px'),
      '概览页七张统计卡外观不变：' + JSON.stringify([dash.length, dash[0] && dash[0].radius, dash[0] && dash[0].borderW]));

    /* 5. 深色主题下不掉成透明 / 不留浅底 */
    const dark = await ev(`(async () => {
      applyTheme('midnight', false);
      state.view = 'issues'; state.issueTab = 'todo'; render();
      await new Promise(r => setTimeout(r, 400));
      const list = Array.from(document.querySelectorAll('.stat-grid .stat-card'));
      const page = getComputedStyle(document.body).backgroundColor;
      const cards = list.map(c => { const s = getComputedStyle(c); return { bg: s.backgroundColor, border: s.borderTopColor }; });
      applyTheme('light', false);
      return { cards, page };
    })()`);
    check(dark.cards.length === 4 && dark.cards.every(c => c.bg !== 'rgba(0, 0, 0, 0)' && !/255, 255, 255/.test(c.bg)),
      '深色主题下统计卡用的是深底，不是白底或透明：' + JSON.stringify(dark.cards.map(c => c.bg)));

    /* 6. 窄屏退回两列，卡片仍完整 */
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
    const narrow = await view(`state.view = 'issues'; state.issueTab = 'todo'; render()`, '窄屏');
    check(narrow.length === 4 && narrow.every(c => c.w > 240 && c.radius >= 8),
      '900px 宽下四张卡按两列排、宽度正常：' + JSON.stringify(narrow.map(c => c.w)));

    const errs = await ev(`(window.__errs || []).length`);
    check(!errs, '全程没有未捕获异常：' + JSON.stringify(errs));

    console.log('\n统计块卡片化：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
