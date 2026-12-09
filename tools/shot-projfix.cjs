/* 截图：① 项目表格里「未命名项目」的样子 ② 新建项目里项目经理「+ 新增」弹出的人员档案
   用法：node tools/shot-projfix.cjs [outDir] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const PORT = 9001, CDP = 9002;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projfixshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
  console.log('saved ' + path.join(OUT, name + '.png'));
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, 'server');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,900', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);

    await ev(`(() => {
      const mk = (id, name, code) => ({ id, name, code, status: 'active', color: '#3b63e8',
        managerId: '', manager: '', managerPhone: '',
        client: { company: '广东星海通信有限公司', contact: '刘世尧', phone: '18977752434', email: '', address: '' },
        startDate: '2026-11-28', dueDate: '', note: '' });
      DATA.projects = [mk('p1', '星海集团 · 互联网出口防火墙割接', 'ED20250301373733'), mk('p2', '', 'ED20250301370001')];
      DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.people = [];
      state.view = 'projects'; state.projectView = 'table'; state.projectKeyword = ''; state.projectStatus = 'all';
      render();
    })()`);
    await sleep(500);
    await shot('projfix-1-unnamed');

    await ev(`openProjectModal('p2')`);
    await sleep(400);
    await shot('projfix-2-form');

    await ev(`document.querySelector('#formProject [data-action="person-add-full"]').click()`);
    await sleep(450);
    await shot('projfix-3-personmodal');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
