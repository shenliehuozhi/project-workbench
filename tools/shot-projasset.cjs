/* 新建项目 → 接着登记资产：截图核对
   用法：node tools/shot-projasset.cjs [light|midnight]
   数据：把真实 data 复制到临时目录跑，不写真实库。
   产出：.shots/projasset-project-<theme>.png（项目表单底部勾选框）
         .shots/projasset-asset-<theme>.png（资产表单底部「保存并再登记一台」）*/
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8851, CDP = 9386;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-dq-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    /* 1. 新建项目表单：看底部左侧的「保存后接着登记资产」 */
    const box = await ev(`(async () => {
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = 'projects'; render();
      openProjectModal();
      await new Promise(r => setTimeout(r, 600));
      const cb = document.querySelector('#formProject [name="afterAsset"]');
      return { has: !!cb, checked: cb ? cb.checked : null,
        label: cb ? cb.closest('label').textContent.trim() : '' };
    })()`);
    console.log('项目表单勾选框：' + JSON.stringify(box));

    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    let shot = await send('Page.captureScreenshot', { format: 'png' });
    let out = path.join(ROOT, '.shots', 'projasset-project-' + THEME + '.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);

    /* 2. 资产表单：看底部「保存并再登记一台」 */
    const ast = await ev(`(async () => {
      closeModal({ hard: true });
      const pid = (DATA.projects[0] || {}).id || '';
      openAssetModal(null, pid);
      await new Promise(r => setTimeout(r, 600));
      const btn = document.getElementById('assetSaveNext');
      const sel = document.querySelector('#formAsset [name="projectId"]');
      return { hasNext: !!btn, nextText: btn ? btn.textContent.trim() : '',
        projectId: sel ? sel.value : '', projectText: sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : '' };
    })()`);
    console.log('资产表单：' + JSON.stringify(ast));
    shot = await send('Page.captureScreenshot', { format: 'png' });
    out = path.join(ROOT, '.shots', 'projasset-asset-' + THEME + '.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
