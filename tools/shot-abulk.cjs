/* 批量编辑（表格式）+ 导入入口：截图核对（浅色 / 深色）
   用法：node tools/shot-abulk.cjs [light|midnight]
   图：① 台账工具栏只剩四个按钮 ② 导入 Excel 弹窗（设备 / 账号两张卡）
       ③ 批量编辑：挑字段刷全部行后的表格 ④ 账号批量编辑 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8861, CDP = 9396;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-abulk-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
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

    /* ① 工具栏 */
    const bar = await ev(`(async () => {
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = 'assets'; state.assetTab = 'assets'; state.assetStatus = 'all'; state.assetKeyword = '';
      state.assetProject = 'all'; state.assetBulkMode = false; render();
      await new Promise(r => setTimeout(r, 500));
      return { btns: Array.from(document.querySelectorAll('.asset-actions .btn')).map(x => x.textContent.trim()) };
    })()`);
    console.log(JSON.stringify(bar));
    await shoot('abulk-toolbar');

    /* ①b 批量录入弹窗：跟导入 Excel 同一个套路 */
    const entryHub = await ev(`(async () => {
      document.querySelector('[data-action="asset-batch-hub"]').click();
      await new Promise(r => setTimeout(r, 400));
      return { cards: Array.from(document.querySelectorAll('#modal .imp-card')).map(c => ({
        title: (c.querySelector('b') || {}).textContent || '',
        btn: (c.querySelector('[data-action="asset-batch-open"]') || {}).textContent || '' })) };
    })()`);
    console.log(JSON.stringify(entryHub));
    await shoot('abulk-entryhub');
    await ev(`closeModal({ hard: true })`);

    /* ② 导入 Excel 弹窗 */
    const hub = await ev(`(async () => {
      document.querySelector('[data-action="asset-import-open"]').click();
      await new Promise(r => setTimeout(r, 500));
      return { cards: Array.from(document.querySelectorAll('#modal .imp-card')).map(c => c.textContent.replace(/\\s+/g, ' ').trim()),
        tpl: document.querySelectorAll('#modal [data-action="aimp-template"]').length };
    })()`);
    console.log(JSON.stringify(hub, null, 2));
    await shoot('abulk-importhub');

    /* ③ 批量编辑：勾 6 台，设「品牌 / 厂商」+「实施阶段」 */
    const bulk = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'assets'; state.assetTab = 'assets'; state.assetBulkMode = true;
      state.assetProject = 'all'; state.assetKeyword = ''; state.assetStatus = 'all'; render();
      await new Promise(r => setTimeout(r, 300));
      const ids = filteredAssets().slice(0, 6).map(x => x.id);
      state.assetPick = {}; ids.forEach(id => { state.assetPick[id] = 1; });
      render();
      await new Promise(r => setTimeout(r, 300));
      document.querySelector('[data-action="asset-bulk-edit"]').click();
      await new Promise(r => setTimeout(r, 400));
      const fsel = document.getElementById('abulkField');
      fsel.value = 'brand'; fsel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      const vin = document.getElementById('abulkValue');
      vin.value = '华为'; vin.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-action="abulk-apply-fill"]').click();
      await new Promise(r => setTimeout(r, 200));
      const ssel = document.getElementById('abulkField');
      ssel.value = 'stage'; ssel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 220));
      const st = document.getElementById('abulkValue');
      st.value = 'warranty'; st.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="abulk-apply-fill"]').click();
      await new Promise(r => setTimeout(r, 400));
      /* 资产编号逐格改（不参与整列套用，避免把同一个编号刷给所有设备） */
      const nos = Array.from(document.querySelectorAll('.abulk-table [data-key="assetNo"]')).slice(0, 2);
      nos.forEach((el, i) => { el.value = 'XH-HW-10' + (i + 1); el.dispatchEvent(new Event('input', { bubbles: true })); });
      await new Promise(r => setTimeout(r, 200));
      return { rows: document.querySelectorAll('.abulk-table tbody tr').length,
        assetNoInputs: document.querySelectorAll('.abulk-table [data-key="assetNo"]').length,
        heads: Array.from(document.querySelectorAll('.abulk-table thead th')).map(x => x.textContent.trim()),
        chips: Array.from(document.querySelectorAll('.abulk-chip')).map(x => x.textContent.trim()),
        apply: (document.getElementById('abulkApply') || {}).textContent };
    })()`);
    console.log(JSON.stringify(bulk, null, 2));
    await shoot('abulk-modal');

    /* ③b 从设备页直接开「批量录入账号」 */
    const accFromDev = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'assets'; state.assetTab = 'assets'; render();
      await new Promise(r => setTimeout(r, 250));
      document.querySelector('[data-action="asset-batch-hub"]').click();
      await new Promise(r => setTimeout(r, 300));
      document.querySelector('#modal [data-kind="account"]').click();
      await new Promise(r => setTimeout(r, 400));
      return { title: (document.querySelector('#modal .modal-title, #modal h3') || {}).textContent || '',
        hasAcc: !!document.getElementById('accBatchProject'),
        menuOpen: !!document.querySelector('.asset-entry-menu[open]') };
    })()`);
    console.log(JSON.stringify(accFromDev));
    await shoot('abulk-accfromdev');

    /* ④ 账号批量编辑 */
    const acc = await ev(`(async () => {
      closeModal({ hard: true });
      state.assetTab = 'accounts'; state.assetBulkMode = true; state.assetProject = 'all'; state.assetStatus = 'all';
      state.assetKeyword = ''; render();
      await new Promise(r => setTimeout(r, 300));
      const ids = filteredAssets().slice(0, 5).map(x => x.id);
      state.assetPick = {}; ids.forEach(id => { state.assetPick[id] = 1; });
      render();
      await new Promise(r => setTimeout(r, 250));
      document.querySelector('[data-action="asset-bulk-edit"]').click();
      await new Promise(r => setTimeout(r, 400));
      const fsel = document.getElementById('abulkField');
      fsel.value = 'status'; fsel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 220));
      const st = document.getElementById('abulkValue');
      st.value = 'disabled'; st.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="abulk-apply-fill"]').click();
      await new Promise(r => setTimeout(r, 400));
      /* 资产编号逐格改（不参与整列套用，避免把同一个编号刷给所有设备） */
      const nos = Array.from(document.querySelectorAll('.abulk-table [data-key="assetNo"]')).slice(0, 2);
      nos.forEach((el, i) => { el.value = 'XH-HW-10' + (i + 1); el.dispatchEvent(new Event('input', { bubbles: true })); });
      await new Promise(r => setTimeout(r, 200));
      return { rows: document.querySelectorAll('.abulk-table tbody tr').length,
        assetNoInputs: document.querySelectorAll('.abulk-table [data-key="assetNo"]').length,
        heads: Array.from(document.querySelectorAll('.abulk-table thead th')).map(x => x.textContent.trim()) };
    })()`);
    console.log(JSON.stringify(acc, null, 2));
    await shoot('abulk-account');

    /* ⑤ 一次勾 40 台：表格分帧铺开，改几格看标色 */
    const many = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'assets'; state.assetTab = 'assets'; state.assetBulkMode = true;
      state.assetProject = 'all'; state.assetStatus = 'all'; state.assetKeyword = ''; render();
      await new Promise(r => setTimeout(r, 250));
      state.assetPick = {};
      filteredAssets().slice(0, 40).forEach(a => { state.assetPick[a.id] = 1; });
      render();
      await new Promise(r => setTimeout(r, 250));
      document.querySelector('[data-action="asset-bulk-edit"]').click();
      await new Promise(r => setTimeout(r, 400));
      const cell = (key, idx) => document.querySelectorAll('[data-abulk-cell][data-key="' + key + '"]')[idx];
      const a = cell('location', 0); a.value = 'A 区 3 号机柜'; a.dispatchEvent(new Event('input', { bubbles: true }));
      const b = cell('note', 1); b.value = '到货后先验 SN'; b.dispatchEvent(new Event('input', { bubbles: true }));
      const c = cell('ownerId', 2); c.value = c.options[1] ? c.options[1].value : c.value;
      c.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      return { rows: document.querySelectorAll('.abulk-table tbody tr').length,
        dirty: document.querySelectorAll('.abulk-table td.is-dirty').length,
        apply: (document.getElementById('abulkApply') || {}).textContent };
    })()`);
    console.log(JSON.stringify(many));
    await shoot('abulk-many');
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
