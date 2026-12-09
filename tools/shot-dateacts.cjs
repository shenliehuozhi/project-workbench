/* 日期列操作分层截图（开发自用）：常态 / 展开时段浮层。
   用法：node tools/shot-dateacts.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8931, CDP = 9431;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-dateacts-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async (name, clip) => {
      const params = Object.assign({ format: 'png' }, clip ? { clip: clip } : {});
      const r = await send('Page.captureScreenshot', params);
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const box = await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      document.querySelector('#weekTableWrap').scrollTop = 0;
      const td = document.querySelector('.week-table tbody td.wk-date');
      const b = td.getBoundingClientRect();
      return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: 232, height: 248 };
    })()`);
    await sleep(450);
    await shot('dateacts-full-' + THEME);
    await shot('dateacts-rest-' + THEME, Object.assign({ scale: 2 }, box));

    await ev(`(() => { document.querySelector('.week-table tbody td.wk-date .wk-add-trigger').click(); return 1; })()`);
    await sleep(400);
    await shot('dateacts-open-full-' + THEME);

    /* 今天那一行：整行主色底 + 日期列粗竖条 + 实心「今天」签 */
    await ev(`(() => { const b = document.querySelector('#modal [data-action="close-modal"]'); if (b) b.click(); return 1; })()`);
    await sleep(350);
    const todayBox = await ev(`(() => {
      const tr = document.querySelector('.week-table tbody tr.wk-today');
      if (!tr) return null;
      tr.scrollIntoView({ block: 'center' });
      const b = tr.getBoundingClientRect();
      return { x: Math.max(0, b.x - 2), y: Math.max(0, b.y - 8), width: Math.min(1180, b.width + 4), height: Math.max(170, b.height + 30) };
    })()`);
    await sleep(250);
    if (todayBox) await shot('dateacts-today-' + THEME, Object.assign({ scale: 2 }, todayBox));
    console.log('已存图：dateacts-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
