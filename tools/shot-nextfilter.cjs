/* 真实服务上点一次「项目没下一步」，截图看筛选结果与取消标签 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CDP = 9555;
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(ROOT, '.shots', 'nextfilter-daylight.png');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-next-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时');
}

let chrome, ws;
(async () => {
  try {
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'], { stdio: 'ignore' });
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); } catch (e) { return false; }
    }, 60000);
    const info = await ev(`(async () => {
      state.view = 'dashboard'; render();
      const btn = document.querySelectorAll('.wr-item')[1];
      const n = Number(btn.querySelector('b').textContent);
      btn.click();
      await new Promise(r => setTimeout(r, 400));
      return {
        n, view: state.view, next: state.projectNext,
        rows: Array.from(document.querySelectorAll('.project-table tbody tr')).map(tr => (tr.querySelector('.proj-open') || {}).textContent || ''),
        chip: (document.querySelector('[data-action="project-next-clear"]') || {}).textContent || ''
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
    console.log('saved ' + OUT);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(e => { console.error('ERROR ' + e.message); process.exit(1); });
