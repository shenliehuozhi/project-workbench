/* 数据页 · 服务端备份卡：确认「恢复演练」按钮与列表行没把布局挤变形
   用法：node tools/shot-backupverify.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8913, CDP = 9413;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-backupverify-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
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
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const seeded = await ev(`(async () => {
      if (!Array.isArray(DATA.projects) || !DATA.projects.length) {
        DATA = finalizeData(normalize({ projects: [{ id: 'p-demo', name: '演示项目', status: 'active' }] }));
        if (typeof save === 'function') await save();
      }
      const r = await fetch('/api/backup/run', { method: 'POST' });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    })()`);
    console.log('备份生成：' + JSON.stringify(seeded));

    await ev(`(() => { state.view = 'data'; render(); return true; })()`);
    await waitFor(async () => {
      try { return await ev(`(() => { const b = document.getElementById('serverBackupBox'); return !!(b && /演练/.test(b.textContent) && !/正在读取/.test(b.textContent)); })()`); }
      catch (e) { return false; }
    }, '备份卡渲染');
    await ev(`(() => { const b = document.getElementById('serverBackupBox'); if (b) b.scrollIntoView({ block: 'center' }); return true; })()`);
    await sleep(400);

    const box = await ev(`(() => {
      const b = document.getElementById('serverBackupBox');
      const card = b && b.closest('.data-card');
      const r = (card || b || document.body).getBoundingClientRect();
      return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height, actionRows: (document.querySelectorAll('.sched-bar .data-actions .btn') || []).length };
    })()`);
    console.log('备份卡尺寸：' + JSON.stringify(box));

    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'backup-verify-page-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：backup-verify-page-' + THEME + '.png');

    /* 把备份卡单独裁出来，方便看按钮有没有挤成两行 */
    const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - (await ev('window.scrollY')) - 8), width: Math.min(box.width + 16, 1560), height: Math.min(box.height + 16, 900), scale: 1 };
    r = await send('Page.captureScreenshot', { format: 'png', clip: clip });
    fs.writeFileSync(path.join(SHOTS, 'backup-verify-card-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：backup-verify-card-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
