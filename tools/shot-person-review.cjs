/* 工作安排表 · 人员按人配色 + 别人的活只显示复核/派单/审批
   用法：node tools/shot-person-review.cjs [light|dark]，默认浅色。
   只改无头浏览器临时 profile 的 localStorage「我」，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8893, CDP = 9577;
const BASE = 'http://127.0.0.1:' + PORT;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MODE = process.argv[2] === 'dark' ? 'dark' : 'light';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-person-'));
const DATA_DIR = path.join(TMP, 'data');
/* 拷一份真实数据做截图：保留用户表里的安排与人员，只在临时副本里关掉登录。 */
if (fs.existsSync(path.join(ROOT, 'data'))) fs.cpSync(path.join(ROOT, 'data'), DATA_DIR, { recursive: true });
else fs.mkdirSync(DATA_DIR, { recursive: true });
const settingsPath = path.join(DATA_DIR, 'settings.json');
const settings = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {};
settings.requireLogin = false;
fs.writeFileSync(settingsPath, JSON.stringify(settings));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时');
}
let srv, chrome, ws;
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch(BASE + '/'); return r.status < 500; } catch (e) { return false; }
    });
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1900,1000', 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } });
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(BASE + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1900, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); } catch (e) { return false; }
    }, 60000);

    const info = await ev(`(async () => {
      if (${MODE === 'dark'}) await applyTheme('midnight', true); else await applyTheme('daylight', true);
      const me = DATA.people.find(p => /徐子君|Mangmang/i.test((p.name || '') + ' ' + (p.code || ''))) ||
        DATA.people.find(p => p.type === 'internal');
      if (me) localStorage.setItem('pwb_me_v1', me.id);
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      /* 11/06 这条是我当经理、别人实施，正好看「复核 / 派单 / 审批」那一格 */
      state.weekStart = mondayOf(fromKey('2026-11-06'));
      state.planColsHidden = defaultHiddenCols();
      /* 收起右侧待办栏，让实施人员与复核两列同屏可见 */
      localStorage.setItem('pwb_todo_side_v1', '0');
      render();
      await new Promise(r => setTimeout(r, 700));
      const wrap = document.getElementById('weekTableWrap');
      if (wrap) wrap.scrollLeft = 0;
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr'))
        .filter(tr => tr.querySelector('.wk-link'));
      const target = rows.find(tr => /WAF上线|ADS设备上架|UTS-NDR实施/i.test(tr.textContent)) || rows[Math.min(2, rows.length - 1)];
      if (target) target.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 400));
      if (wrap) wrap.scrollLeft = 0;
      return {
        me: me && me.name, rows: rows.length,
        colored: document.querySelectorAll('.week-table .wk-staff .ent-person').length,
        only: document.querySelectorAll('.week-table .wk-review .rv-pill').length,
        scrollTop: window.scrollY, scrollLeft: wrap && wrap.scrollLeft
      };
    })()`);
    console.log(MODE + '：' + JSON.stringify(info));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(ROOT, '.shots', MODE === 'dark' ? 'person-review-dark.png' : 'person-review-light.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('截图：' + out);
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
