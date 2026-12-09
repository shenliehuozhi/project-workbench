/* 文件中心「上一级」按钮截图（开发自用）
   用法：node tools/shot-fcup.cjs [theme] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '.shots');
const THEME = process.argv[2] || 'daylight';
const PORT = 8911, CDP = 8912;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fcupshot-'));
const DATA = path.join(TMP, 'data');
const PROBE = path.join(TMP, 'probe');
const SUB = path.join(PROBE, '图纸');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(SUB, { recursive: true });
fs.writeFileSync(path.join(PROBE, '拓扑.vsdx'), Buffer.alloc(2048, 1));
fs.writeFileSync(path.join(SUB, '平面图.dwg'), Buffer.alloc(1024, 2));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
}
let srv, chrome, ws, seq = 0; const pending = new Map();
function send(m, p) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); }); }
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA, WB_DOCPATH_DRYRUN: '1' }), stdio: 'ignore'
    });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/api/health')).ok; } catch (e) { return false; } }, 'srv');
    chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=1440,1200', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
    const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length && document.body.dataset.boot`), 'boot', 60000);
    await ev(`(async () => {
      const p = DATA.projects[0];
      p.docPath = ${JSON.stringify(PROBE)};
      await save();
      state.view = 'files'; state.filesFilter = 'all';
      if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
      render();
      await new Promise(r => setTimeout(r, 250));
      const row = document.querySelector('[data-fc-project="' + p.id + '"]');
      const open = row && row.querySelector('[data-action="files-toggle"][data-part="local"][data-open="0"]');
      if (open) open.click();
      await new Promise(r => setTimeout(r, 150));
      const sub = row && row.querySelector('[data-action="files-browse"]');
      if (sub) sub.click();
      await new Promise(r => setTimeout(r, 250));
    })()`);
    await waitFor(async () => await ev(`!!fcScan.byPath[${JSON.stringify(SUB.toLowerCase())}] && !fcScan.pending`), 'sub scan', 20000);
    const box = await ev(`(() => {
      const p = DATA.projects[0];
      const row = document.querySelector('[data-fc-project="' + p.id + '"]');
      const col = row.querySelectorAll('.fc-col')[0] || row;
      const acts = col.querySelector('.fc-acts') || col;
      const b = acts.getBoundingClientRect();
      return { x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 60), width: Math.min(1400, b.width + 30), height: Math.min(220, b.height + 90) };
    })()`);
    fs.mkdirSync(OUT, { recursive: true });
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: Object.assign({ scale: 2 }, box) });
    const file = path.join(OUT, 'fcup-acts-' + THEME + '.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log('saved ' + file);
  } catch (e) {
    console.error('截图失败：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
