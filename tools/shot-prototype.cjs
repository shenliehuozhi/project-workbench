/* 原型截图：改前 / 改后 × 浅色 / 深色。用法：node tools/shot-prototype.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CDP = 9455;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-proto-'));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FILE = 'file:///' + path.join(ROOT, 'prototype', 'week-table.html').replace(/\\/g, '/');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1440,900', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + FILE, { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async (name, clip) => {
      const r = await send('Page.captureScreenshot', Object.assign({ format: 'png' }, clip ? { clip } : {}));
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => ev(`document.readyState === 'complete' && !!document.getElementById('tblAfter')`), '页面加载');
    await ev(`document.fonts && document.fonts.ready`);
    await sleep(400);

    for (const theme of ['light', 'midnight']) {
      await ev(`document.documentElement.dataset.tone = ${JSON.stringify(theme === 'midnight' ? 'dark' : 'light')}; 1`);
      await ev(`document.body.dataset.mode = 'after'; document.body.classList.add('after'); document.body.classList.remove('before');
        document.getElementById('tblBefore').style.display = 'none';
        document.getElementById('tblAfter').style.display = '';
        document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === 'after'));
        document.getElementById('readout').innerHTML = '<span>列数 <b>9</b>（原 11）</span><span>表格宽度 <b>1274px</b>（原 1620px）</span><span class="save">省下 346px，横向滚动从 606px 降到 260px</span>';
        1`);
      await sleep(350);
      await shot('proto-after-' + theme);
      await ev(`document.body.dataset.mode = 'before'; document.body.classList.add('before'); document.body.classList.remove('after');
        document.getElementById('tblAfter').style.display = 'none';
        document.getElementById('tblBefore').style.display = '';
        document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === 'before'));
        document.getElementById('readout').innerHTML = '<span>列数 <b>11</b></span><span>表格宽度 <b>1620px</b></span><span>可视区 1014px，横向要滚动 606px</span>';
        1`);
      await sleep(350);
      await shot('proto-before-' + theme);
    }
    const errs = await ev(`window.__errs ? window.__errs.length : 0`);
    console.log('done, page errors:', errs);
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
