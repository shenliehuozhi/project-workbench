/* 资产导入模板入口 + 合并口径：截图核对（浅色 / 深色）
   用法：node tools/shot-assettpl.cjs [light|midnight]
   数据：复制真实 data 到临时目录，只做界面截图，不写真实库。
   两张图：① 导入弹窗里的模板入口 + 不删记录口径 ② 工作安排「更多」里的模板 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8859, CDP = 9394;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-attpl-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const outDir = path.join(ROOT, '.shots');
    fs.mkdirSync(outDir, { recursive: true });
    const shoot = async name => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(outDir, name + '-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
      console.log('shot → ' + out);
    };

    /* ① 导入弹窗：模板入口（入口本身在工具栏「导入 Excel」里，见 shot-abulk） */
    /* ① 导入弹窗：模板入口 + 「不会删除已有记录」 */
    const modalInfo = await ev(`(async () => {
      const sp = assetTemplateSpec('asset');
      const rows = [sp.heads,
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-DEMO-01' : (h === '设备型号' ? 'USG6500' : '')),
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-DEMO-02' : (h === '设备型号' ? 'AF-2000' : ''))];
      aimpState = { kind: 'asset', fileName: '设备台账_2026-12.xlsx', sheets: [{ name: '设备', rows: rows }],
        sheetIndex: 0, headerRow: 0, activeSheet: 0,
        mapping: AssetImport.guessMapping(sp.heads, AssetImport.ASSET_FIELDS), dupBy: 'sn' };
      openAssetImportModal();
      await new Promise(r => setTimeout(r, 500));
      const modal = document.getElementById('modal');
      if (modal) modal.scrollTop = 0;
      return { hasLink: !!document.querySelector('#modal [data-action="aimp-template"]'),
        note: (document.querySelector('#modal .aimp-merge-note') || {}).textContent };
    })()`);
    console.log(JSON.stringify(modalInfo, null, 2));
    await shoot('assettpl-modal');

    /* ② 工作安排的「更多」：导出 + 下载导入模板 + 列显示 */
    const planMenu = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = fromKey('2026-11-23'); render();
      await new Promise(r => setTimeout(r, 450));
      const more = document.getElementById('topMore');
      if (more) more.open = true;
      await new Promise(r => setTimeout(r, 260));
      return { found: !!more, items: more ? Array.from(more.querySelectorAll('[data-action]')).map(x => x.dataset.action) : [] };
    })()`);
    console.log(JSON.stringify(planMenu, null, 2));
    await shoot('plantpl-menu');
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
