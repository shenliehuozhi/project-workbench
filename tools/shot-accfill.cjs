/* 批量录入账号「批量填写账号 / 用户名」：截图核对（浅色 / midnight）
   用法：node tools/shot-accmulti.cjs [light|midnight]
   图：① 预铺行（每台设备一格）② 给第一台设备加两个账号后的表
       ③ 每台设备各加一个账号后的表 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8897, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-accfill-'));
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
    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '广东交投路段监控改造项目', code: 'JT-2026-01', status: 'active',
          client: Object.assign({ company: '广东省交通投资集团有限公司' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [
          { id: 'ac-old', projectId: 'pa', assetId: 'as-1', platform: 'NGWF', accountType: '系统管理员',
            username: 'superadmin', credential: '', credEnc: 0, url: 'https://10.20.6.11', role: '超级管理员',
            status: 'active', expireDate: '', ownerId: '', owner: '', note: '原厂巡检' }
        ],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'as-1', projectId: 'pa', sn: '26-20-LY-0085', model: 'NFNX3-HF200', category: 'NGWF',
            ip: '10.20.6.11', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-2', projectId: 'pa', sn: '26-20-LY-0087', model: 'NFNX3-HF200', category: 'NGWF',
            ip: '10.20.6.12', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-3', projectId: 'pa', sn: '26-20-LY-0092', model: 'NFNX3-HF200', category: 'NGWF',
            ip: '10.20.6.13', stage: 'warranty', stageLog: [], licenses: [] }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      openAccountBatchModal('pa');
      return true;
    })()`);
    await sleep(400);
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('已存图：' + name + '.png');
    };
    /* 批量填写：选「账号 / 用户名」，刷 admin 到全部行 */
    await ev(`(() => {
      const f = document.getElementById('accBatchFillField');
      f.value = 'username'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const v = document.getElementById('accBatchFillValue');
      v.value = 'admin';
      document.querySelector('[data-action="accbatch-apply-fill"]').click();
      return true;
    })()`);
    await sleep(400);
    await shot('accfill-' + THEME);
    const info = await ev(`(() => ({
      opts: Array.from(document.querySelectorAll('#accBatchFillField option')).map(o => o.textContent),
      names: Array.from(document.querySelectorAll('[data-accbatch-field="username"]')).map(i => i.value),
      msg: (document.getElementById('accBatchMsg') || {}).textContent || ''
    }))()`);
    console.log(JSON.stringify(info, null, 2));
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
