/* 新增安排：时段按当天空档默认 + 具体时间默认收起（真实库副本截图） */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const PORT = 8848, CDP = 9381;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-slot-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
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
    const probe = await ev(`(async () => {
      state.view = 'dashboard'; render();
      /* 找一天已经有安排的日子（12-15 上午已有内部事务），新建时应该默认下午 */
      const day = '2026-12-15';
      const used = DATA.plans.filter(p => p.date === day && !isLeave(p) && !isRetired(p))
        .map(p => p.period + ':' + String(p.title || '').slice(0, 12));
      openPlanModal(null, day, '', '', 'work');
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formPlan');
      const picked = f.querySelector('input[name="period"]:checked');
      return { day, used, period: picked ? picked.value : '',
        span: f.querySelector('[data-plan-span-text]').textContent,
        editHidden: f.querySelector('[data-plan-span-edit]').hidden };
    })()`);
    console.log('PROBE', JSON.stringify(probe, null, 1));
    await sleep(300);
    let r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'plan-timeslot-default.png'), Buffer.from(r.result.data, 'base64'));
    await ev(`(async () => { document.querySelector('[data-action="plan-span-toggle"]').click();
      await new Promise(r => setTimeout(r, 200)); return true; })()`);
    console.log('CSS', JSON.stringify(await ev(`(() => {
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-plan-span-edit]');
      const sel = f.querySelector('select[name="timeFrom"]');
      const bs = getComputedStyle(box), ss = getComputedStyle(sel);
      return { boxDisplay: bs.display, boxW: Math.round(box.getBoundingClientRect().width),
        selW: Math.round(sel.getBoundingClientRect().width), selCssW: ss.width,
        selMinW: ss.minWidth, selFlex: ss.flex,
        selClass: sel.className, boxClass: box.className, inSide: !!box.closest('.pf-side') };
    })()`)));
    await sleep(200);
    r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(ROOT, OUT, 'plan-timeslot-edit.png'), Buffer.from(r.result.data, 'base64'));
    console.log('shots plan-timeslot-default.png / plan-timeslot-edit.png');
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
