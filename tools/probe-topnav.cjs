/* 复现：年度工作安排 → 工作复核 / 考勤记录 → 能否返回。开发自用。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8948, CDP = 9448;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-topnav3-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: 'light' }));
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

    const info = await ev(`(async () => {
      const snap = () => ({
        view: state.view,
        range: state.planRange,
        title: (document.querySelector('.page-title') || document.querySelector('h1') || {}).textContent || '',
        acts: Array.prototype.map.call(document.querySelectorAll('.page-actions button, .top-actions button, header button'), b => (b.textContent||'').trim().replace(/\\s+/g,' ').slice(0,26)).filter(Boolean),
        back: Array.prototype.filter.call(document.querySelectorAll('button'), b => /返回工作安排/.test(b.textContent||'')).length,
        modal: !document.getElementById('modalLayer').hidden
      });
      const out = { start: null, review: null, back1: null, leave: null, back2: null };
      state.view = 'calendar'; state.planRange = 'year'; render();
      history.replaceState({ wbNav: navSnapshot() }, '', location.href);
      await new Promise(r => setTimeout(r, 250));
      out.start = snap();
      const click = async sel => {
        const b = document.querySelector(sel);
        if (!b) return null;
        b.click(); await new Promise(r => setTimeout(r, 300)); return true;
      };
      await click('[data-action="goto"][data-view="review"]'); out.review = snap();
      out.histLen = history.length;
      history.back(); await new Promise(r => setTimeout(r, 450)); out.back1 = snap();
      await click('[data-action="goto"][data-view="leave"]'); out.leave = snap();
      history.back(); await new Promise(r => setTimeout(r, 450)); out.back2 = snap();
      return out;
    })()`);
    console.log(JSON.stringify(info, null, 2));
  } finally { cleanup(); }
})().catch(e => { console.error(e); process.exit(1); });
