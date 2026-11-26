/* 小事流水截图（开发自用）：待办备忘 · 小事页签 + 专用详情。
   用法：node tools/shot-worklist.cjs [outDir=.shots] [theme=daylight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const THEME = process.argv[3] || 'daylight';
const PORT = 8991, CDP = 8992;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wlshot2-'));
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
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name + (THEME === 'daylight' ? '' : '-' + THEME) + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('saved ' + file);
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
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);
    await ev(`(async () => {
      const p1 = DATA.projects[0].id, p2 = (DATA.projects[1] || {}).id || p1;
      const now = Date.now(), d0 = todayKey(), d1 = toKey(addDays(fromKey(d0), -1));
      const add = (id, pid, date, title, detail, mins) => DATA.logs.push({
        id, projectId: pid, date, kind: 'work', status: 'resolved', title, detail,
        nextAction: '', priority: '', updates: [], createdAt: now - mins * 60000,
        updatedAt: now - mins * 60000, resolvedAt: now - mins * 60000
      });
      add('shot-l1', p1, d0, '给星海供应链补发 IPS 特征库升级包', '已确认收件，顺便核对了证书有效期', 12);
      add('shot-l2', '', d0, '整理会议室设备台账，补齐 3 台借出记录', '借出人已确认', 95);
      add('shot-l3', p2, d0, '帮客户重置堡垒机临时账号', '账号已交回责任人', 200);
      add('shot-l4', p1, d1, '导出上周割接的配置备份并归档', '', 1500);
      add('shot-l5', p2, d1, '核对新到货防火墙的 SN 与授权函', '两台一致', 1600);
      add('shot-l6', '', d1, '把常用命令整理进常用资源', '', 1700);
      await save();
      if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
      state.view = 'issues'; state.issueTab = 'work'; state.workMonth = 'all'; render();
    })()`);
    await sleep(600);
    await shot('worklist');
    await ev(`document.querySelector('.wf-row .wf-title').click()`);
    await sleep(300);
    await shot('worklist-detail');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
