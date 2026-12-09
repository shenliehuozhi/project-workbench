/* 详情里的子任务清单截图：node tools/shot-subtasks.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8919, CDP = 9419;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-subtasks-'));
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
        projects: [{ id: 'pa', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) }],
        people: [], plans: [], logs: [
          { id: 'l1', projectId: 'pa', date: todayKey(), kind: 'todo', title: '12月4日DDOS变更',
            detail: '准备账户和所有GEOP规则', status: 'open', solution: '', owner: '', ownerId: '',
            subtasks: [ { id: 's1', title: '准备账户和所有GEOP规则', done: false },
                        { id: 's2', title: 'Sync防护算法从1.SafeConnect换成2.DynamicCheck', done: false } ],
            updates: [], createdAt: Date.now(), resolvedAt: null }
        ], tickets: [], attachments: [], knowledge: [], events: [], batches: [], slots: [], copies: [],
        templates: [], templatesSeeded: true, assets: [], accounts: []
      }));
      state.view = 'issues'; render();
      closeModal(); openIssueModal('l1');
      const box = document.querySelector('#modal .subtask-box');
      if (box) box.scrollIntoView({ block: 'center' });
      return { items: box ? box.querySelectorAll('.subtask-item').length : 0,
        text: box ? box.textContent.slice(0, 90) : '' };
    })()`);
    console.log('详情子任务：' + JSON.stringify(info));
    await sleep(350);
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'subtasks-detail-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    const after = await ev(`(async () => {
      document.querySelector('#modal .subtask-item .st-check').click();
      await new Promise(r => setTimeout(r, 350));
      const box = document.querySelector('#modal .subtask-box');
      return { stillDetail: !!document.querySelector('#modal .issue-summary'),
        done: box ? box.querySelectorAll('.subtask-item.is-done').length : -1 };
    })()`);
    console.log('勾一条后：' + JSON.stringify(after));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'subtasks-checked-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：subtasks-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
