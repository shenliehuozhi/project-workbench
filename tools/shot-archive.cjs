/* 待办「完成 / 归档」分离截图（开发自用）。
   用法：node tools/shot-archive.cjs [outDir] [theme=midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'midnight';
const PORT = 8967, CDP = 8968;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-archive-'));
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
      '--hide-scrollbars', '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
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

    await ev(`(() => {
      const p = DATA.projects[0].id;
      const now = Date.now();
      DATA.logs.push(
        { id: 'sa_done', kind: 'todo', title: '季度授权盘点（刚完成，待归档）', projectId: p,
          date: '2026-11-24', dueDate: '2026-11-24', status: 'resolved', createdAt: now - 86400000,
          resolvedAt: now - 3600000, updatedAt: now - 3600000, archivedAt: 0, priority: 'q1', updates: [] },
        { id: 'sa_arch1', kind: 'todo', title: '割接前配置备份（已归档）', projectId: p,
          date: '2026-11-18', dueDate: '2026-11-18', status: 'resolved', createdAt: now - 907200000,
          resolvedAt: now - 864000000, updatedAt: now - 864000000, archivedAt: now - 864000000, updates: [] },
        { id: 'sa_arch2', kind: 'todo', title: '验收单扫描上传（已归档）', projectId: p,
          date: '2026-11-19', dueDate: '2026-11-19', status: 'resolved', createdAt: now - 864000000,
          resolvedAt: now - 820800000, updatedAt: now - 820800000, archivedAt: now - 820800000, updates: [] }
      );
      save(); state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'done'; render();
      return 1;
    })()`);
    await sleep(500);
    await shot('archive-1-done');

    await ev(`(() => { document.querySelector('.tabs-bar .tab[data-value="archive"]').click(); return 1; })()`);
    await sleep(500);
    await shot('archive-2-archive');

    await ev(`(() => { openIssueModal('sa_done'); return 1; })()`);
    await sleep(400);
    const foot = await ev(`(() => {
      const f = document.querySelector('#modal .modal-foot');
      return f ? Array.from(f.querySelectorAll('button')).map(b => b.textContent.trim()) : [];
    })()`);
    console.log('foot', JSON.stringify(foot));
    await shot('archive-3-detail');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
