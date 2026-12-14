/* 用真实库副本验证「已完成但顺延过两次」的安排不再挂在每周回顾的「卡住了」里 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const PORT = 8846, CDP = 9379;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-weeklycarry-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'c'), '--window-size=1440,1000', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot', 90000);
    const probe = await ev(`(() => {
      state.view = 'dashboard'; render();
      const card = document.querySelector('.wr-card');
      const rows = card ? Array.from(card.querySelectorAll('.fu-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim()) : [];
      const item = card ? Number(card.querySelectorAll('.wr-item')[3].querySelector('b').textContent) : -1;
      const target = DATA.plans.find(x => /名美同城机房ADS/.test(x.title) && x.status === 'done');
      const beforeStatus = target ? target.status : '';
      /* 对照：临时改回「未开始」，看它会不会又回到清单里 */
      if (target) target.status = 'todo';
      render();
      const card2 = document.querySelector('.wr-card');
      const backRows = card2 ? Array.from(card2.querySelectorAll('.fu-row')).map(r => r.textContent.replace(/\\s+/g, ' ').trim()) : [];
      const backItem = card2 ? Number(card2.querySelectorAll('.wr-item')[3].querySelector('b').textContent) : -1;
      if (target) target.status = beforeStatus;
      render();
      return { item, rows, target: target ? { id: target.id, date: target.date, status: beforeStatus,
        depth: SettleCore.carryDepthOf(DATA, target) } : null,
        backItem, backHit: backRows.filter(t => /名美同城机房ADS/.test(t)) };
    })()`);
    console.log('PROBE', JSON.stringify(probe, null, 1));
    await sleep(250);
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'weekly-carry-done.png'), Buffer.from(r.result.data, 'base64'));
    console.log('shot weekly-carry-done.png');
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
