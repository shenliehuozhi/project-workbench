/* 资产筛选导出 + 批量编辑截图 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const THEME = process.argv[3] || 'light';
const PORT = 8830, CDP = 9365;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetbulkshot-'));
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
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot', 60000);
    await ev(`applyTheme && applyTheme(${JSON.stringify(THEME)})`);
    await ev(`(() => {
      DATA.people = [{ id:'me1', name:'刘洋', type:'staff', status:'active' }, { id:'me2', name:'陈工', type:'staff', status:'active' }];
      DATA.projects = [
        { id:'pj1', name:'星海供应链', code:'XH-001', status:'active', managerId:'me1', client:{company:'星海集团'}, note:'' },
        { id:'pj2', name:'云岭数据中心', code:'YL-002', status:'active', managerId:'me1', client:{company:'云岭科技'}, note:'' }];
      DATA.assets = [
        { id:'sa1', projectId:'pj1', sn:'SN-001', hash:'BB7B-4063-CABC-7EA3', model:'F5000', brand:'绿盟', category:'安全设备', stage:'toArrive', location:'机房A', ip:'10.0.0.9', swVersion:'V6.0', warrantyEnd:'2027-01-01', licenses:[], stageLog:[], ownerId:'me1', owner:'刘洋', note:'' },
        { id:'sa2', projectId:'pj1', sn:'SN-002', hash:'CC8C-5074-DBBD-8FB4', model:'WAF', brand:'绿盟', category:'安全设备', stage:'online', location:'机房B', ip:'10.0.0.10', swVersion:'V6.1', warrantyEnd:'2027-02-01', licenses:[], stageLog:[], ownerId:'me1', owner:'刘洋', note:'' },
        { id:'sa3', projectId:'pj2', sn:'SN-003', hash:'DD9D-6185-ECCE-90C5', model:'ADS', brand:'绿盟', category:'安全设备', stage:'toMount', location:'机房C', ip:'10.0.0.11', swVersion:'V6.2', warrantyEnd:'2027-03-01', licenses:[], stageLog:[], ownerId:'me2', owner:'陈工', note:'' }];
      DATA.accounts = [];
      state.view='assets'; state.assetTab='assets'; state.assetProject='all'; state.assetKeyword='';
      state.assetPick={}; state.assetBulkMode=false;
      render();
    })()`);
    await sleep(350);
    let n = 0;
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(ROOT, OUT, name + '-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name); n++;
    };
    await shot('ab-1-list');
    await ev(`document.querySelector('[data-action="asset-project-menu"]').click()`);
    await sleep(180);
    await shot('ab-6-project-menu');
    await ev(`closeAssetProjectMenu(); document.querySelector('[data-action="asset-bulk-toggle"]').click()`);
    await sleep(150);
    await ev(`(() => { const b = document.querySelector('[data-asset-pick="sa1"]'); b.checked = true;
      b.dispatchEvent(new Event('change', { bubbles: true })); const b2 = document.querySelector('[data-asset-pick="sa3"]');
      b2.checked = true; b2.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(200);
    await shot('ab-2-picked');
    await ev(`document.querySelector('[data-action="asset-bulk-edit"]').click()`);
    await sleep(300);
    await shot('ab-3-modal');
    await ev(`(() => { const f = document.getElementById('formAssetBulk');
      f.querySelector('[data-bulk-on="location"]').checked = true;
      f.querySelector('[name="bulk_location"]').value = '新机房';
      f.querySelector('[data-bulk-on="stage"]').checked = true;
      f.querySelector('[name="bulk_stage"]').value = 'toMount'; })()`);
    await sleep(120);
    await shot('ab-4-filled');
    await ev(`(() => { document.getElementById('modalLayer').hidden = true;
      document.querySelector('.asset-more-menu').setAttribute('open',''); })()`);
    await sleep(150);
    await shot('ab-5-menu');
    console.log('shots', n);
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
