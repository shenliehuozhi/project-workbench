/* 新增安排：本周日历条 + 选到上周的「可能选错时间」警示（真实库副本截图） */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const PORT = 8853, CDP = 9387;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-week-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
if (fs.existsSync(path.join(ROOT, 'data', 'workbench.sqlite'))) fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
if (fs.existsSync(path.join(ROOT, 'data', 'meta.json'))) fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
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
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'c'), 'about:blank'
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
    const box = await ev(`(async () => {
      state.view = 'calendar'; render();
      openPlanModal(null, todayKey());
      await new Promise(r => setTimeout(r, 300));
      const s = document.querySelector('#formPlan [data-plan-weekstrip]');
      const r = s.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    })()`);
    console.log('WEEKSTRIP BOX', JSON.stringify(box));
    await sleep(250);
    let r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'plan-weekstrip-normal.png'), Buffer.from(r.result.data, 'base64'));
    const detail = await ev(`(() => {
      const s = document.querySelector('#formPlan [data-plan-weekstrip]');
      const x = Math.max(0, s.getBoundingClientRect().x - 25), y = Math.max(0, s.getBoundingClientRect().y - 35);
      return { x, y, w: s.getBoundingClientRect().width + 50, h: s.getBoundingClientRect().height + 90 };
    })()`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
    await sleep(150);
    r = await send('Page.captureScreenshot', { format: 'png', clip: { x: detail.x, y: detail.y, width: detail.w, height: detail.h, scale: 2 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'plan-weekstrip-zoom.png'), Buffer.from(r.result.data, 'base64'));

    /* 切到上周五，看警示态 */
    await ev(`(() => {
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      const mon = mondayOf(fromKey(todayKey()));
      inp.value = toKey(addDays(mon, -3));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return 1;
    })()`);
    await sleep(200);
    r = await send('Page.captureScreenshot', { format: 'png', clip: { x: detail.x, y: detail.y, width: detail.w, height: detail.h, scale: 2 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'plan-weekstrip-warn.png'), Buffer.from(r.result.data, 'base64'));
    console.log('shots plan-weekstrip-normal.png / plan-weekstrip-zoom.png / plan-weekstrip-warn.png');
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
