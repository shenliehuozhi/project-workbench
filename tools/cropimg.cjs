/* 把一张图按区域放大截出来（开发自用），用来核对界面里的像素级问题。
   用法：node tools/cropimg.cjs <src.png> <x> <y> <w> <h> [scale=3] [out.png] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SRC = path.resolve(process.argv[2]);
const X = Number(process.argv[3] || 0), Y = Number(process.argv[4] || 0);
const W = Number(process.argv[5] || 400), H = Number(process.argv[6] || 200);
const SCALE = Number(process.argv[7] || 3);
const OUT = path.resolve(process.argv[8] || path.join(ROOT, '.shots', 'crop.png'));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-crop-'));
const CDP = 8997;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('timeout ' + label);
}
let chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
(async () => {
  try {
    const b64 = fs.readFileSync(SRC).toString('base64');
    const html = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}img{display:block}</style>' +
      '<img id="im" src="data:image/png;base64,' + b64 + '">';
    const page = path.join(TMP, 'p.html');
    fs.writeFileSync(page, html);
    const url = 'file:///' + page.replace(/\\/g, '/');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1200,900', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--allow-file-access-from-files', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url });
    await sleep(500);
    const r = await send('Runtime.evaluate', { expression: 'document.getElementById("im").naturalWidth + "x" + document.getElementById("im").naturalHeight', returnByValue: true });
    console.log('source size ' + r.result.value);
    const shot = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: X, y: Y, width: W, height: H, scale: SCALE }
    });
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
    console.log('saved ' + OUT);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
