/* 全局搜索结果详情截图：资产 SN / HASH、账号用户名 / 密码（掩码与显示） */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const THEME = process.argv[3] || 'light';
const PORT = 8832, CDP = 9367;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-searchdetailshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 760, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot', 60000);
    await ev(`applyTheme && applyTheme(${JSON.stringify(THEME)})`);
    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      DATA.projects = [{ id:'p1', name:'星海供应链', code:'XH-001', status:'active', manager:'刘洋', client:{company:'星海集团'}, note:'' }];
      DATA.assets = [{ id:'a1', projectId:'p1', sn:'SN-1', category:'安全设备', brand:'绿盟', model:'PowerEdge R750',
        cpu:'Intel Xeon Silver 4314', quantity:1, stage:'toMount', location:'机房A', ip:'10.0.0.9', note:'' }];
      openAssetModal(null, 'p1');
      const f = document.getElementById('formAsset');
      if (f) { f.elements.category.value='NIPS'; f.elements.brand.value='绿盟';
        f.elements.model.value='NIPSNX3-HH320D'; f.elements.cpu.value='Intel Xeon Gold 6330'; }
      return !!f;
    })()`);
    await sleep(320);
    console.log('colors', JSON.stringify(await ev(`(() => {
      const td = document.querySelector('.week-table tbody td');
      const cs = td ? getComputedStyle(td) : null;
      return { td: cs ? cs.color : '', text: getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),
        text2: getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim(),
        muted: getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() };
    })()`)));
    let n = 0;
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(ROOT, OUT, name + '-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name); n++;
    };
    await shot('asset-form-cpu');
    await ev(`(() => { closeModal({ hard: true }); state.view='assets'; state.assetTab='assets'; render(); openAssetDetail('a1'); })()`);
    await sleep(320);
    await shot('asset-detail-cpu');
    console.log('shots', n);
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
