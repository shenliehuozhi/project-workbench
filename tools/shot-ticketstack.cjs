/* 复现用户截图：问题跟进 → 问题详情 → 叠一层支持单详情，看编辑区是否透出下层内容、是否有黑框
 * node tools/shot-ticketstack.cjs [light|midnight]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8843, CDP = 9378;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-tk-'));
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
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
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
    }, '页面 boot', 60000);

    if (THEME !== 'light') {
      await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);
      await sleep(400);
    }

    const info = await ev(`(async () => {
      state.view = 'ops'; render();
      await new Promise(r => setTimeout(r, 500));
      const t = (DATA.tickets || []).find(x => x.no === 'GD202611270450') || (DATA.tickets || [])[0];
      if (!t) return { err: '没有支持单' };
      closeModal({ hard: true });
      if (t.logId) openIssueModal(t.logId); else openIssueModal((DATA.logs || [])[0].id);
      await new Promise(r => setTimeout(r, 400));
      openTicketDetail(t.id, { above: true });
      await new Promise(r => setTimeout(r, 500));
      const ta = document.querySelector('#formTicketUpdate textarea') || document.querySelector('.modal textarea');
      if (ta) { ta.focus(); }
      await new Promise(r => setTimeout(r, 300));
      const wrap = ta && ta.closest('.md-edit');
      const cs = ta ? getComputedStyle(ta) : null;
      const ws2 = wrap ? getComputedStyle(wrap) : null;
      const r = ta ? ta.getBoundingClientRect() : null;
      return {
        ticket: t.no,
        modals: document.querySelectorAll('.modal').length,
        ta: !!ta,
        outline: cs && (cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor),
        taBg: cs && cs.backgroundColor,
        wrapBg: ws2 && ws2.backgroundColor,
        wrapBorder: ws2 && (ws2.borderStyle + ' ' + ws2.borderWidth + ' ' + ws2.borderColor),
        rect: r && { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    const out = path.join(ROOT, '.shots', 'ticketstack-' + THEME + '.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);
  } catch (e) {
    console.error('ERROR', e);
  } finally {
    cleanup();
  }
})();
