/* 批量录入账号：去重改成「设备 + 平台 + 账号」后的两个画面
 *   1) 同项目别的设备录过 admin，不再挡住新设备（5 台照样进）
 *   2) 真的都录过时：一条不进、弹窗不关、重复行标橙、提示点名设备
 * 用法：node tools/shot-accdup.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8903, CDP = 9403;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-accdup-'));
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

const DEVS = [
  ['as-1', '26-WS-GB-88013', '100.95.184.3'],
  ['as-2', '26-GP-GF-0007', '100.95.184.4'],
  ['as-3', '26-WS-GB-0005', '100.95.184.5'],
  ['as-4', '26-GP-GB-0904', '100.95.184.6'],
  ['as-5', '26-GP-GB-0868', '100.95.184.7'],
  ['as-6', '26-GP-GB-0806', '100.95.184.8']
];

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

    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('已存图：' + name + '.png');
    };

    /* ---------- 1. 只有第 1 台设备录过 admin：其余 5 台照样进 ---------- */
    const assetsJs = JSON.stringify(DEVS.map(d => ({ id: d[0], projectId: 'pa', sn: d[1], model: 'ADS-M',
      category: 'ADS', ip: d[2], stage: 'warranty', stageLog: [], licenses: [] })));
    const acctsJs = n => JSON.stringify(DEVS.slice(0, n).map((d, i) => ({ id: 'ac' + i, projectId: 'pa',
      assetId: d[0], platform: 'ADS', accountType: '系统管理员', username: 'admin', credential: '', credEnc: 0,
      url: 'https://' + d[2], role: '系统管理员', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' })));
    const setUp = dupCount => `(() => {
      localStorage.removeItem('wbTableDraft:accbatch');
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '广州视源电子科技股份有限公司ADS项目', code: 'SY-2026', status: 'active',
          client: Object.assign({ company: '广州视源电子科技股份有限公司' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: ${assetsJs},
        accounts: ${acctsJs(dupCount)}
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      openAccountBatchModal('pa');
      document.querySelectorAll('[data-accbatch-field="username"]').forEach(el => {
        el.value = 'admin'; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      accBatchSyncRowsFromDom();
      return DATA.accounts.length;
    })()`;

    await ev(setUp(1));
    await sleep(300);
    const mixed = await ev(`(async () => {
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').requestSubmit();
      await new Promise(r => setTimeout(r, 900));
      return { before, after: DATA.accounts.length, open: !document.getElementById('modalLayer').hidden,
        toast: ((document.getElementById('toast') || {}).textContent || '').replace(/\\s+/g, ' ').trim() };
    })()`);
    console.log('混合场景：' + JSON.stringify(mixed));
    await shot('accdup-partial-' + THEME);

    /* ---------- 2. 6 台都录过：一条不进 + 标橙 + 点名设备 ---------- */
    const allDup = await ev(`(async () => {
      ${setUp(6)};
      accBatchState.rows.forEach(r => { r.credential = 'Nsfocus@2026'; });
      accBatchRefresh();
      document.getElementById('formAccountBatch').requestSubmit();
      await new Promise(r => setTimeout(r, 600));
      const wrap = document.getElementById('accBatchTableWrap');
      if (wrap) wrap.scrollLeft = 0;
      return { msg: (document.getElementById('accBatchMsg') || {}).textContent,
        cells: document.querySelectorAll('#accBatchTableWrap td.accb-dup').length,
        open: !document.getElementById('modalLayer').hidden };
    })()`);
    console.log('全重复：' + JSON.stringify(allDup, null, 1));
    await shot('accdup-all-' + THEME);
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
