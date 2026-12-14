/* 账号详情「凭据 · 显示 / 隐藏」：掩码态与明文态各一张
   用法：node tools/shot-account-cred.cjs [daylight|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'midnight';
const PORT = 8898, CDP = 9398;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-acctcredshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '2026顺德农商行IPS及ADS采购项目376845', code: '376845',
          status: 'active', startDate: '2026-03-13', dueDate: '2029-06-12',
          client: { company: '广东顺德农村商业银行股份有限公司' } }],
        people: [], plans: [], logs: [], assets: [], tickets: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true,
        accounts: [{ id: 'c1', projectId: 'p1', assetId: null, platform: 'NIPS', accountType: '系统管理员',
          username: 'admin', credential: 'Adm1n#2026', credEnc: 0, role: '超级管理员',
          status: 'active', expireDate: '', url: 'https://10.20.3.11' }]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.selectedProjectId = 'p1'; render();
      if (typeof applyTheme === 'function') applyTheme('${THEME}', true);
      openAccountDetail('c1');
      return true;
    })()`);
    await sleep(600);

    const outDir = path.join(ROOT, '.shots');
    fs.mkdirSync(outDir, { recursive: true });
    const shoot = async name => {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(outDir, name + '-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      console.log('shot → ' + out);
    };
    await shoot('acct-cred-masked');

    /* 点到「显示」：同一格就地变明文，用来确认弹窗里也有反馈 */
    await ev(`document.querySelector('#acctCredCell [data-action="toggle-credential"]').click()`);
    await sleep(350);
    await shoot('acct-cred-shown');
    console.log('cell: ' + JSON.stringify(await ev(`document.getElementById('acctCredCell').textContent.trim()`)));
  } catch (e) {
    console.error('FAILED: ' + (e && e.message || e));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
