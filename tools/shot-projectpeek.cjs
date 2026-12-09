/* 真实服务上打开「工作复核」，截取顶部结算口径条（改版前后各看一次）
   用法：node tools/shot-settlenote.cjs [outName] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CDP = 9558;
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const NAME = process.argv[2] || 'projectpeek';
const THEME = process.argv[3] || 'light';
const OUT = path.join(ROOT, '.shots', NAME + '.png');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-peek-'));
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
      '--hide-scrollbars', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); } catch (e) { return false; }
    }, 60000);

    const info = await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = todayKey(); state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 400));
      const chip = document.querySelector('.wk-proj .ent-chip');
      if (!chip) return { err: 'no chip' };
      chip.click();
      await new Promise(r => setTimeout(r, 400));
      const m = document.getElementById('modal');
      return {
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        sub: (m.querySelector('.modal-sub') || {}).textContent || '',
        view: state.view,
        body: m.textContent.replace(/\\s+/g, ' ').trim().slice(0, 220)
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
    console.log('saved ' + OUT);
    try { ws.close(); } catch (e) { /* ignore */ }
    chrome.kill();
    fs.rmSync(TMP, { recursive: true, force: true });
    process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    try { if (ws) ws.close(); } catch (x) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (x) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (x) { /* ignore */ }
    process.exit(1);
  }
})();
