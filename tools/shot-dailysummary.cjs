/* 当日小结截图（开发自用）：独立端口 + 临时数据目录。
   用法：node tools/shot-dailysummary.cjs [outDir=.shots] [theme=daylight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const THEME = process.argv[3] || 'daylight';
const PORT = 8989, CDP = 8990;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-dayshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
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
    }, 'server');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1100', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);
    await ev(`(async () => {
      const t = todayKey(), p = DATA.projects[0], p2 = DATA.projects[1] || p, base = fromKey(t).getTime();
      DATA.plans = DATA.plans.filter(x => x.date !== t);
      DATA.logs = DATA.logs.filter(x => x.date !== t);
      DATA.plans.push(
        { id: 'shot-d1', date: t, projectId: p.id, title: '广州农商行 ADS 采购现场联调',
          status: 'done', period: 'morning', kind: '', staffIds: [], hours: 2, createdAt: 1,
          feedback: { note: '割接脚本已联调通过，客户确认下周窗口', cause: '', causeNote: '', supportIds: [], at: base + 12 * 3600000, by: '' } },
        { id: 'shot-d2', date: t, projectId: p2.id, title: '恒安物业巡检与设备核对',
          status: 'part', period: 'afternoon', kind: '', staffIds: [], hours: 1.5, createdAt: 2,
          feedback: { note: '3 台设备核对完，剩下 1 台等客户开门', cause: '', causeNote: '', supportIds: [], at: base + 16 * 3600000, by: '' } });
      const mk = (id, pid, hour, kind, title, detail, status) => ({
        id, projectId: pid.id, planId: null, planIds: [], date: t, kind, title, detail,
        status, solution: '', owner: '', ownerId: '', updates: [], reopenCount: 0,
        createdAt: base + hour * 3600000, updatedAt: base + hour * 3600000
      });
      DATA.logs.push(
        mk('shot-dw1', p, 11, 'work', '补发 IPS 特征库升级包', '已发到客户邮箱并确认收件', 'resolved'),
        mk('shot-dw2', p2, 15, 'work', '重置堡垒机临时账号', '账号已交回责任人', 'resolved'),
        mk('shot-dt1', p, 17, 'todo', '整理下周割接验收清单', '周五前发给客户确认', 'open'));
      await save();
      if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
      state.view = 'dashboard'; render();
      openDailyModal(t);
    })()`);
    await waitFor(async () => await ev(`!!document.querySelector('#modalLayer .day-ev-list')`), '小结打开', 10000);
    await sleep(400);
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, 'daily-summary' + (THEME === 'daylight' ? '' : '-' + THEME) + '.png');
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log('saved ' + file);
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
