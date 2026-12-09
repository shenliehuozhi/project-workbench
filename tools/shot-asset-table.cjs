/* 资产台账表格截图（开发自用）：看每行是否压成一行。
   用法：node tools/shot-asset-table.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-asset');
const PORT = 8986, CDP = 8991;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-asset-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/api/health')).status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
      '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');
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
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot');
    await sleep(600);
    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const assets = [], accounts = [];
      for (let i = 0; i < 8; i++) {
        const id = 'a' + i;
        assets.push({ id, projectId: 'p1', sn: '21-25-CF-000' + i,
          hash: 'MODEL-4510-25-000' + i + '-ABCDEF0123456789',
          model: i % 2 ? 'ADS3-X3' : 'ADBOS-VM', category: i % 2 ? 'ADS' : '管理平台', brand: '绿盟',
          assetNo: 'ZC-2026-00' + i,
          swVersion: '4.5.1.' + i, sigVersion: '2026.11.0' + i, licType: '永久授权',
          location: '广州机房 A 区', ip: '10.20.30.' + (10 + i),
          warrantyEnd: i % 3 ? '2027-12-28' : '2026-12-05', subEnd: '2027-12-28',
          svcLevel: i % 2 ? '标准服务' : '',
          startDate: '2025-12-28', stage: 'warranty', stopReason: '', stoppedAt: '', createdAt: i });
        accounts.push({ id: 'c' + i, projectId: 'p1', assetId: id, platform: 'ADS 平台 ' + i,
          accountType: '超级管理员', username: 'admin', role: '系统管理员', status: 'active',
          url: 'https://10.20.30.' + (10 + i) + ':8443', expireDate: '2027-12-01', createdAt: i });
      }
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'2026广州农商行ads采购项目433973', code:'ED20260301433973', manager:'徐子君', managerId:'pe1',
          status:'active', color:COLORS[0], client:{ company:'广州农村商业银行股份有限公司' } }],
        people: [{ id:'pe1', name:'徐子君', role:'项目经理' }],
        plans: [], logs: [], tickets: [], knowledge: [{ id:'k1', projectId:'p1', title:'ADS 通信策略', category:'case', updatedAt:100 }],
        assets, accounts, batches: [], attachments: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'assets'; state.assetTab = 'assets'; render();
    })()`);
    await sleep(700);
    await shot('asset-1-table-' + THEME);

    /* 每行是否真的一行高：量各行 td 的高度分布 */
    const h = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('#assetTableWrap tbody tr'));
      const hs = rows.map(r => Math.round(r.getBoundingClientRect().height));
      const multi = Array.from(document.querySelectorAll('#assetTableWrap td')).filter(td => {
        const kids = Array.from(td.children);
        return kids.some(k => { const cs = getComputedStyle(k); return cs.display === 'block' || cs.display === 'flex'; });
      }).length;
      const sc = document.getElementById('assetTableWrap');
      return { rows: hs, unique: Array.from(new Set(hs)), multi, overflowX: sc ? sc.scrollWidth - sc.clientWidth : 0 };
    })()`);
    console.log('行高', JSON.stringify(h));
    const cols = await ev(`(() => {
      const ths = Array.from(document.querySelectorAll('#assetTableWrap thead th'));
      return ths.map(t => t.textContent.trim().slice(0, 10) + ':' + Math.round(t.getBoundingClientRect().width));
    })()`);
    console.log('列宽', JSON.stringify(cols));

    /* 账号表 */
    await ev(`state.assetTab = 'accounts'; render()`);
    await sleep(500);
    await shot('asset-2-accounts-' + THEME);

    /* 到期与续期 */
    await ev(`state.assetTab = 'expiry'; render()`);
    await sleep(500);
    await shot('asset-3-expiry-' + THEME);
  } catch (e) {
    console.error('截图失败：', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
