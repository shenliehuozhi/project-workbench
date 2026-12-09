/* 工作复核：项目编号 / 工作内容的复制入口
   在真实服务上打开复核表，验证两处都能复制，再 hover 到第一行截一张图。
   用法：node tools/shot-reviewcopy.cjs [outName] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CDP = 9567;
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const NAME = process.argv[2] || 'reviewcopy';
const THEME = process.argv[3] || 'light';
const OUT = path.join(ROOT, '.shots', NAME + '.png');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-rcopy-'));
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
      '--window-size=1500,900', 'about:blank'], { stdio: 'ignore' });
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); } catch (e) { return false; }
    }, 60000);

    const info = await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      /* 按时间 + 按月：一屏能看到多行，行里既有编号也有工作内容 */
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = todayKey(); state.reviewFilter = 'all';
      render();
      await new Promise(r => setTimeout(r, 300));
      window.__copied = '';
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const row = rows.find(tr => tr.querySelector('.wk-proj .cp-hover') && tr.querySelector('.wk-work .cp-btn'));
      if (!row) return { err: '没找到带复制入口的行', rows: rows.length };
      const codeEl = row.querySelector('.wk-proj .cp-hover');
      const titleBtn = row.querySelector('.wk-work .cp-btn');
      const codeBefore = codeEl.textContent.trim();
      codeEl.click();
      await new Promise(r => setTimeout(r, 120));
      const codeGot = window.__copied;
      window.__copied = '';
      titleBtn.click();
      await new Promise(r => setTimeout(r, 120));
      const titleGot = window.__copied;
      const codeTd = row.querySelector('.wk-proj');
      const workTd = row.querySelector('.wk-work');
      const svg = codeEl.querySelector('svg');
      return {
        rows: rows.length,
        codeText: codeBefore, codeCopied: codeGot,
        titleCopied: titleGot,
        codeIconOpacity: svg ? getComputedStyle(svg).opacity : '',
        codeHeight: Math.round(codeEl.getBoundingClientRect().height),
        workHeight: Math.round(workTd.getBoundingClientRect().height),
        projHeight: Math.round(codeTd.getBoundingClientRect().height)
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    /* 把鼠标移到第一行的「工作内容」格里：hover 才浮出的图标要能看见 */
    const box = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const row = rows.find(tr => tr.querySelector('.wk-proj .cp-hover')) || rows[0];
      const r = row.querySelector('.wk-work').getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 16) };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' });
    await sleep(350);
    const hover = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const row = rows.find(tr => tr.querySelector('.wk-proj .cp-hover')) || rows[0];
      const c = row.querySelector('.wk-work .cp-btn');
      const k = row.querySelector('.wk-proj .cp-hover svg');
      return { titleBtn: c ? getComputedStyle(c).opacity : '', codeIcon: k ? getComputedStyle(k).opacity : '' };
    })()`);
    console.log('hover 后：' + JSON.stringify(hover));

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
