/* 登录页外观核对：整屏背景图 + 深色玻璃卡片
   用法：node tools/shot-login.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8891, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-login-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: true }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) {} await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA, NODE_OPTIONS: '' }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/login'); return r.ok; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/login?next=/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => ev(`document.readyState === 'complete' && !!document.querySelector('.card')`), '登录页就绪');
    /* 背景图加载完成再截（webp / jpg 都可能，看浏览器选了哪个） */
    await waitFor(async () => ev(`performance.getEntriesByType('resource')
      .some(e => /login-bg\\.(webp|jpe?g)/.test(e.name) && e.responseEnd > 0)`), '背景图加载', 30000);
    await sleep(500);

    const shot = async (name, w, h, dpr) => {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr || 1, mobile: false });
      await sleep(400);
      const res = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(res.result.data, 'base64'));
      console.log('已存图：' + name + '.png  (' + w + '×' + h + ')');
    };

    await shot('entry-page', 1584, 960, 1);          /* 入场态 */
    await shot('entry-page-wide', 1920, 965, 1);     /* 用户实际屏幕比例，核对光点是否贴在指尖 */
    await shot('entry-page-mobile', 412, 860, 2);
    await send('Emulation.clearDeviceMetricsOverride');
    /* 点一下展开登录表单，截第二张 */
    await ev(`document.getElementById('entry').click(); true`);
    await sleep(600);
    await shot('login-page', 1584, 960, 1);
    await shot('login-page-wide', 1920, 965, 1);   /* 核对表单仍在右侧原位 */
    await shot('login-page-2x', 1584, 960, 2);   /* 高分屏实际看到的样子 */
    await shot('login-page-mobile', 412, 860, 2);
    await send('Emulation.clearDeviceMetricsOverride');
  } catch (e) {
    console.error('FAIL: ' + e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
