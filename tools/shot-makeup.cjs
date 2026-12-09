/* 工作复核 · 打卡「已补卡」：截图核对（浅色 / 深色）
   用法：node tools/shot-makeup.cjs [YYYY-MM] [light|midnight]
   数据：把真实 data 复制到临时目录跑，只在副本里把几条打卡改成「已补卡」，不写真实库。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const MONTH = process.argv[2] || '2026-11';
const THEME = process.argv[3] || 'light';
const PORT = 8857, CDP = 9392;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-mk-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const info = await ev(`(async () => {
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const month = ${JSON.stringify(MONTH)};
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = month + '-01'; state.reviewFilter = 'all';
      /* 只改内存副本：把 3 条打卡改成「已补卡」，一条留着已确认、一条解除确认好展示可编辑下拉 */
      const list = DATA.plans.filter(p => String(p.date).slice(0, 7) === month && p.kind !== 'leave')
        .sort((a, b) => (a.date < b.date ? 1 : -1));
      const pick = list.slice(0, 3);
      pick.forEach((p, i) => {
        p.checkin = 'makeup';
        if (i === 2) { p.confirmedAt = null; p.confirmMode = ''; p.confirmMiss = []; }
      });
      render();
      await new Promise(r => setTimeout(r, 700));
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const mk = rows.filter(r => r.querySelector('select[data-review-key="checkin"].rv-makeup'));
      return { month: month, rows: rows.length, makeupRows: mk.length,
        sample: mk.slice(0, 3).map(r => {
          const s = r.querySelector('select[data-review-key="checkin"]');
          return s.options[s.selectedIndex].textContent.trim() + ' / ' + s.className;
        }) };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    await ev(`(() => { const r = document.querySelector('.review-table tbody tr select[data-review-key="checkin"].rv-makeup');
      if (r) r.closest('tr').scrollIntoView({ block: 'center' }); })()`);
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    const out = path.join(ROOT, '.shots', 'makeup-' + THEME + '-' + MONTH + '.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
