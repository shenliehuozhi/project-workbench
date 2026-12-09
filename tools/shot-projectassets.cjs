/* 项目详情里的资产台账：上方按钮、逐条详情、弹窗内搜索与凭据显示 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const THEME = process.argv[3] || 'daylight';
const PORT = 8846, CDP = 9382;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projectassets-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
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
      '--window-size=1440,1000',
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
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot', 60000);
    await ev(`applyTheme && applyTheme(${JSON.stringify(THEME)})`);
    await ev(`(() => {
      DATA.projects = [{ id:'pj1', name:'星海供应链', code:'XH-001', status:'active', manager:'刘洋',
        client:{company:'星海集团'}, note:'' }];
      DATA.assets = [
        { id:'sa1', projectId:'pj1', sn:'26-20-LY-0109', hash:'6794-4E17-11D3-C483', model:'F5000',
          brand:'绿盟', category:'安全设备', stage:'toMount', location:'机房A', ip:'10.0.0.9',
          warrantyEnd:'2027-01-01', licenses:[], stageLog:[], owner:'刘洋', note:'' },
        { id:'sa2', projectId:'pj1', sn:'26-20-LY-0110', hash:'AA11-BB22-CC33-DD44', model:'WAF-300',
          brand:'绿盟', category:'安全设备', stage:'done', location:'机房B', ip:'10.0.0.10',
          warrantyEnd:'2026-12-01', licenses:[], stageLog:[], owner:'陈磊', note:'' }
      ];
      DATA.accounts = [{ id:'ac1', projectId:'pj1', assetId:'sa1', platform:'WAF 控制台',
        accountType:'管理员', username:'admin', credential:'Pwd@2026', url:'https://waf.test',
        role:'管理员', status:'active', expireDate:'2027-05-01', note:'' }];
      DATA.events = [];
      state.view='projects'; state.projectView='detail'; state.selectedProjectId='pj1'; render();
    })()`);
    await sleep(500);
    let n = 0;
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(ROOT, OUT, name + '-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name); n++;
    };
    await ev(`(() => { const c = document.getElementById('content'), el = document.getElementById('pdAssets');
      c.scrollTop = el.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop - 80; })()`);
    await sleep(250);
    await shot('pa-1-top-button');
    await ev(`document.querySelector('#pdAssets .mini-acts [data-kind="assets"]').click()`);
    await sleep(350);
    await shot('pa-2-ledger-details');
    await ev(`(() => { const i = document.getElementById('projectAssetSearch');
      i.value = '6794-4E17-11D3-C483'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(280);
    await shot('pa-3-search-hash');
    await ev(`(() => { const i = document.getElementById('projectAssetSearch');
      i.value = 'WAF 控制台'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(280);
    await ev(`(() => { const b = document.querySelector('#projectAssetResults [data-action="toggle-credential"]');
      if (b) b.click(); })()`);
    await sleep(250);
    await shot('pa-4-credential');
    console.log('shots', n);
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
