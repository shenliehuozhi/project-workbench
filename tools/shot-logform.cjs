/* 问题跟进 / 待办登记表单的截图，开发自用。
   用法：node tools/shot-logform.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8943, CDP = 9443;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-logform-'));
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
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    /* 1. 编辑一条问题：主列写内容、右栏定归属 */
    const issue = await ev(`(async () => {
      const l = (DATA.logs || []).find(x => x.kind === 'issue' && x.title) || (DATA.logs || [])[0];
      if (!l) return { err: 'no log' };
      openLogModal(l.id);
      await new Promise(r => setTimeout(r, 600));
      const m = document.getElementById('modal');
      const main = m && m.querySelector('.pf-main');
      const side = m && m.querySelector('.pf-side');
      return {
        kind: l.kind, id: l.id,
        form: !!document.getElementById('formLogEdit'),
        max: m ? m.classList.contains('modal-max') : null,
        mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
        sideW: side ? Math.round(side.getBoundingClientRect().width) : 0,
        detailH: (() => { const t = m && m.querySelector('textarea[name="detail"]'); return t ? Math.round(t.getBoundingClientRect().height) : 0; })()
      };
    })()`);
    console.log('问题编辑 →', JSON.stringify(issue));
    await sleep(300);
    await shot('logform-issue-' + THEME);

    /* 2. 新增待办：截止日期出现在右栏 */
    const todo = await ev(`(async () => {
      closeModal();
      await new Promise(r => setTimeout(r, 200));
      openLogModal(null, null, 'todo', '');
      await new Promise(r => setTimeout(r, 600));
      const m = document.getElementById('modal');
      const due = m && m.querySelector('[data-log-due]');
      const side = m && m.querySelector('.pf-side');
      return {
        max: m ? m.classList.contains('modal-max') : null,
        dueShown: !!due && !due.hidden,
        dueInSide: !!(due && side && side.contains(due)),
        titleFirst: (() => {
          const main = m && m.querySelector('.pf-main');
          const first = main && main.querySelector('.field label');
          return first ? first.textContent.trim() : '';
        })()
      };
    })()`);
    console.log('新增待办 →', JSON.stringify(todo));
    await sleep(300);
    await shot('logform-todo-' + THEME);

    console.log('已存图：logform-issue-' + THEME + '.png / logform-todo-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
