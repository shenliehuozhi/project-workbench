/* 小事记录截图（开发自用）：独立端口 + 临时数据目录，生成项目时间线与录入弹窗两张图。
   用法：node tools/shot-worklog.cjs [outDir=.shots] [theme=daylight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const THEME = process.argv[3] || 'daylight';
const PORT = 8983, CDP = 8984;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wlshot-'));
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
      const pid = DATA.projects[0].id, now = Date.now();
      DATA.logs.push(
        { id: 'shot-w1', projectId: pid, date: todayKey(), kind: 'work', status: 'resolved',
          title: '给星海供应链补发 IPS 特征库升级包', detail: '已确认收件，顺便核对了证书有效期',
          nextAction: '', priority: '', updates: [], createdAt: now, updatedAt: now, resolvedAt: now },
        { id: 'shot-w2', projectId: pid, date: todayKey(), kind: 'work', status: 'resolved',
          title: '帮客户重置堡垒机临时账号', detail: '账号已交回责任人',
          nextAction: '', priority: '', updates: [], createdAt: now - 1000, updatedAt: now - 1000, resolvedAt: now - 1000 });
      await save();
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = pid;
      if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
      render();
    })()`);
    await sleep(600);
    await shot('worklog-timeline');
    await ev(`(async () => {
      document.querySelector('[data-action="project-timeline"]').click();
      await new Promise(r => setTimeout(r, 150));
      const chip = document.querySelector('#tlFilter [data-action="timeline-filter"][data-value="work"]');
      if (chip) chip.click();
      await new Promise(r => setTimeout(r, 150));
    })()`);
    await shot('worklog-filtered');
    await ev(`document.querySelector('#modal [data-action="close-modal"]').click()`);
    await sleep(100);
    await ev(`document.querySelector('#topActions [data-action="worklog-new"]').click()`);
    await sleep(300);
    await shot('worklog-modal');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
