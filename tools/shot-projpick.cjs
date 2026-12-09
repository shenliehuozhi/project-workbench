/* 项目下拉浮层截图（主行项目名+编号，次行客户）：node tools/shot-projpick.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8921, CDP = 9421;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-projpick-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const info = await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pa', name: '2025南方电网数字NF采购', code: 'ED20250301388489', status: 'active', client: Object.assign({ company: '南方电网数字电网集团有限公司' }, base) },
          { id: 'pb', name: '广东天然气管道网络安全产品需求', code: 'ED20210301219442', status: 'active', client: Object.assign({ company: '广东天然气管道有限公司' }, base) },
          { id: 'pc', name: '2026广州农商行ads采购', code: 'ED20260301433973', status: 'active', client: Object.assign({ company: '广州农村商业银行股份有限公司' }, base) },
          { id: 'pd', name: '2026广州期交所ads采购', code: 'ED20260301422031', status: 'active', client: Object.assign({ company: '广州期货交易所股份有限公司' }, base) }
        ],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true, assets: [], accounts: []
      }));
      /* 造一个和表单里一样的「关联项目」下拉，放到页面左上角再展开 */
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:24px;top:24px;width:360px;z-index:9999';
      host.innerHTML = '<select name="projectId" data-ui-search="1">' + projectOptions('', true, '未关联项目') + '</select>';
      document.body.appendChild(host);
      const sel = host.querySelector('select');
      enhanceUiSelect(sel);
      uiOpenSelect(sel);
      const p = document.getElementById('uiSelectPanel');
      const r = p.getBoundingClientRect();
      return { opts: p.querySelectorAll('.ui-select-opt').length,
        first: p.querySelector('.ui-select-opt .ui-opt-line').textContent,
        sub: p.querySelector('.ui-select-opt .ui-opt-sub').textContent,
        box: { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: Math.min(560, r.width + 16), height: r.height + 16 } };
    })()`);
    console.log('下拉：' + JSON.stringify(info));
    await sleep(350);
    const r = await send('Page.captureScreenshot', { format: 'png', clip: Object.assign({ scale: 2 }, info.box) });
    fs.writeFileSync(path.join(SHOTS, 'projpick-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：projpick-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
