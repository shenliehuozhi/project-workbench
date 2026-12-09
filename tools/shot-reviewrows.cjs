/* 工作复核（按项目经理）：一眼分出「已签 / 没签」的底色
   截浅色 + 深色两张，看对比够不够。
   用法：node tools/shot-reviewrows.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CDP = 9569;
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MONTH = process.argv[2] || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-rrows-'));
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
      '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); } catch (e) { return false; }
    }, 60000);

    const info = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'manager';
      state.settleMonth = ${JSON.stringify(MONTH)} || todayKey().slice(0, 7); state.settleIncludeFuture = true;
      state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 700));
      const rows = Array.from(document.querySelectorAll('.settle-table tbody tr'));
      const ok = rows.filter(r => r.classList.contains('row-ok'));
      const open = rows.filter(r => !r.classList.contains('row-ok'));
      const pick = (r, sel) => r ? getComputedStyle(r.querySelector(sel) || r).backgroundColor : '';
      const firstOk = ok[0], firstOpen = open.find(r => !r.classList.contains('row-late'));
      return {
        rows: rows.length, ok: ok.length, open: open.length,
        okBg: firstOk ? getComputedStyle(firstOk.querySelector('td')).backgroundColor : '',
        openBg: firstOpen ? getComputedStyle(firstOpen.querySelector('td')).backgroundColor : '',
        okConfirmBg: firstOk ? getComputedStyle(firstOk.querySelector('td.wk-confirm')).backgroundColor : '',
        okTitleColor: firstOk ? getComputedStyle(firstOk.querySelector('.wk-link')).color : '',
        openTitleColor: firstOpen ? getComputedStyle(firstOpen.querySelector('.wk-link')).color : '',
        okTagOpacity: firstOk ? getComputedStyle(firstOk.querySelector('.fb-mini') || firstOk).opacity : ''
      };
    })()`);
    console.log('浅色：' + JSON.stringify(info, null, 2));
    /* 滚到有混合状态的那一段 */
    await ev(`(() => { const y = document.querySelector('.settle-table tbody tr:not(.row-ok):not(.row-late)') ||
      document.querySelector('.settle-table tbody tr.row-ok'); if (y) y.scrollIntoView({ block: 'center' }); })()`);
    await sleep(400);
    let shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ROOT, '.shots', 'reviewrows-light.png'), Buffer.from(shot.result.data, 'base64'));

    await ev(`(() => { if (typeof applyTheme === 'function') applyTheme('midnight', true); })()`);
    await sleep(500);
    shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ROOT, '.shots', 'reviewrows-dark.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('saved .shots/reviewrows-light.png / reviewrows-dark.png');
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
