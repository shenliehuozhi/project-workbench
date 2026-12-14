/* 真实库副本：验证「内部事务」在复制文本里的现场列已写成「现场」 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8852, CDP = 9385;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-copy-internal-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'c'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot', 90000);
    const out = await ev(`(() => {
      const internals = DATA.plans.filter(p => p.kind === 'internal').map(p => ({ date: p.date, title: p.title }));
      const rows = [];
      internals.forEach(p => weekPlanDayCells(p.date).forEach(x => {
        if (x[1].indexOf(mdText(p.title)) >= 0) rows.push({ date: p.date, cells: x });
      }));
      const badWeek = [];
      weekKeys().slice(0, 5).forEach(k => {
        const line = weekPlanDayCells(k);
        /* 和复制文本同口径：当天只要有一条现场就写现场 */
        const site = line.some(x => x[3] === '现场') ? '现场' : (line.length ? '请假' : '');
        if (site === '内部事务') badWeek.push(k);
      });
      /* 逐日复制文本里，第 4 列（下标 3）不该再出现内部事务 */
      const badDay = [];
      internals.forEach(p => dayPlanCopyText(p.date).split('\\n').forEach(l => {
        const c = l.split('\\t'); if (c[3] === '内部事务') badDay.push(p.date + ':' + c[1]);
      }));
      return { internals: internals, rows: rows, badWeek: badWeek, badDay: badDay,
        day: internals.length ? dayPlanCopyText(internals[0].date) : '' };
    })()`);
    console.log(JSON.stringify(out, null, 1));
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
