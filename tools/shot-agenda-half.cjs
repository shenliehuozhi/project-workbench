/* 每周回顾 + 已完成反馈收窄 截图（开发自用）
   用法：node tools/shot-weeklyreview.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8991, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-wr-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--window-size=1920,1200', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1200, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', name);
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    /* 今日议程 + 待跟进问题 等宽两栏 */
    await ev(`(async () => {
      state.view = 'dashboard'; render();
      await new Promise(r => setTimeout(r, 300));
      const two = document.querySelector('.two-col.half');
      if (two) window.scrollTo({ top: Math.max(0, two.getBoundingClientRect().top + window.scrollY - 20) });
      await new Promise(r => setTimeout(r, 250));
      return 1;
    })()`);
    await shot('agenda-half-light');

    /* 量一下两栏宽度是否相等 */
    const dims = await ev(`(() => {
      const two = document.querySelector('.two-col.half');
      const kids = two ? [...two.children].map(c => Math.round(c.getBoundingClientRect().width)) : [];
      const rows = two ? [...two.querySelectorAll('.list-row')].length : 0;
      const chipW = two ? Math.max(0, ...[...two.querySelectorAll('.list-row-side')].map(e => Math.round(e.getBoundingClientRect().width))) : 0;
      const mainW = two ? Math.min(0, ...[...two.querySelectorAll('.list-row-main')].map(e => Math.round(e.getBoundingClientRect().width))) : 0;
      return { kids, rows, chipW, mainW };
    })()`);
    console.log('DIMS ' + JSON.stringify(dims));
    const chip = await ev(`(() => {
      const b = document.querySelector('.two-col.half .list-row-side .ent-chip');
      if (!b) return null;
      return { tag: b.tagName, action: b.dataset.action, type: b.dataset.type,
        title: b.getAttribute('title'), text: b.textContent.trim(),
        hasSpanEllipsis: !!b.querySelector('span') };
    })()`);
    console.log('CHIP ' + JSON.stringify(chip));

    /* follow-tab：面板内切换四个视图，核验按钮高亮、列表条数、是否留在概览页 */
    for (const v of ['all','stale','todo','memo']) {
      const r = await ev(`(async () => {
        const b = document.querySelector('.panel .btn[data-action="follow-tab"][data-value="${v}"]');
        if (!b) return { err: 'no button' };
        b.click();
        await new Promise(r => setTimeout(r, 120));
        const fresh = document.querySelector('.panel .btn[data-action="follow-tab"][data-value="${v}"]');
        const head = fresh.closest('.panel-head');
        const on = [...head.querySelectorAll('[data-action=follow-tab]')].filter(x => x.classList.contains('is-on')).map(x => x.dataset.value);
        const panel = fresh.closest('.card.panel');
        const rows = panel.querySelectorAll('.list-row').length;
        return { view: state.view, on, rows, tab: state.followTab };
      })()`);
      console.log('FOLLOW ' + v + ' ' + JSON.stringify(r));
    }
    await shot('agenda-follow-memo');


  } catch(e){console.error(e)} finally { cleanup(); }
})();
