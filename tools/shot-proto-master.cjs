/* 项目档案 · 常驻主从原型：截图核对
   用法：node tools/shot-proto-master.cjs
   图：① 默认（左栏 300 / 内容 1180）② 折叠成图标条 ③ 内容 900 窄档 ④ 午夜主题 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8971, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-proto-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.close(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(ROOT, url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise(r => srv.listen(PORT, '127.0.0.1', r));

    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    for (let i = 0; i < 200; i++) {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); if (r.ok) break; } catch (e) {}
      await sleep(150);
    }
    const url = 'http://127.0.0.1:' + PORT + '/prototype/project-master.html';
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    for (let i = 0; i < 100; i++) { if (await ev(`document.readyState === 'complete'`)) break; await sleep(120); }
    await sleep(400);

    const outDir = path.join(ROOT, '.shots');
    fs.mkdirSync(outDir, { recursive: true });
    const shoot = async name => {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(outDir, name + '.png');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      console.log('shot → ' + out);
    };

    const stat = await ev(`({
      pw: getComputedStyle(document.querySelector('#pl')).gridTemplateColumns,
      detailW: Math.round(document.querySelector('#plDetail').getBoundingClientRect().width),
      innerW: Math.round(document.querySelector('#inner').getBoundingClientRect().width),
      items: document.querySelectorAll('.proj-item').length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth
    })`);
    console.log('默认：' + JSON.stringify(stat));
    await shoot('proto-master-default');

    await ev(`document.querySelector('#btnC').click()`);
    await sleep(300);
    console.log('折叠：' + JSON.stringify(await ev(`({
      cols: getComputedStyle(document.querySelector('#pl')).gridTemplateColumns,
      detailW: Math.round(document.querySelector('#plDetail').getBoundingClientRect().width) })`)));
    await shoot('proto-master-collapsed');
    await ev(`document.querySelector('#btnC').click()`);
    await sleep(250);

    await ev(`document.querySelector('#segW button[data-w="900"]').click()`);
    await sleep(350);
    console.log('窄档：' + JSON.stringify(await ev(`({
      innerW: Math.round(document.querySelector('#inner').getBoundingClientRect().width),
      detailW: Math.round(document.querySelector('#plDetail').getBoundingClientRect().width),
      pdCols: getComputedStyle(document.querySelector('.pd-grid')).gridTemplateColumns,
      infoCols: getComputedStyle(document.querySelector('.info-grid')).gridTemplateColumns })`)));
    await shoot('proto-master-narrow');
    await ev(`document.querySelector('#segW button[data-w="0"]').click()`);
    await sleep(300);

    await ev(`document.querySelector('#segT button[data-t="midnight"]').click()`);
    await sleep(300);
    await shoot('proto-master-dark');

    await ev(`document.querySelector('#segT button[data-t="daylight"]').click()`);
    await ev(`document.querySelector('#segW button[data-w="1180"]').click()`);
    await ev(`document.querySelector('#segL button[data-l="legacy"]').click()`);
    await sleep(350);
    await shoot('proto-legacy-list');
    console.log('两段式列表：' + JSON.stringify(await ev(`({
      listW: Math.round(document.querySelector('.project-list').getBoundingClientRect().width),
      detailShown: getComputedStyle(document.querySelector('#plDetail')).display })`)));

    await ev(`document.querySelector('.proj-item').click()`);
    await sleep(350);
    await shoot('proto-legacy-detail');
    console.log('两段式详情：' + JSON.stringify(await ev(`({
      listShown: getComputedStyle(document.querySelector('.project-list')).display,
      backBtn: !!document.querySelector('#btnBack2') })`)));
  } catch (e) {
    console.error('FAILED: ' + (e && e.message || e));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
