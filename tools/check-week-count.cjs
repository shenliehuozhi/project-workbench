/* 真实库副本：核对「本周 N 条安排」这个数字和表格里真正显示的行数是否对得上。
 * 只读副本，不改真实数据。用法：node tools/check-week-count.cjs [周内某天=2026-12-09]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8848, CDP = 9384;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DAY = process.argv[2] || '2026-12-09';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-week-count-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
if (fs.existsSync(path.join(ROOT, 'data', 'files')))
  fs.cpSync(path.join(ROOT, 'data', 'files'), path.join(DATA, 'files'), { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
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
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成');

    const out = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = mondayOf(new Date(${JSON.stringify(DAY)}));
      render();
      await new Promise(r => setTimeout(r, 500));
      const chip = document.querySelector('#planStatPick > summary');
      const panel = document.querySelector('#planStatPick .wk-col-panel');
      const title = panel ? panel.querySelector('.wk-col-title').textContent.trim() : '';
      const stats = panel ? Array.from(panel.querySelectorAll('.wk-legend-stats span')).map(s => s.textContent.trim()) : [];
      const keys = weekKeys();
      const rp = plansInRange();
      const rows = Array.from(document.querySelectorAll('#weekTableWrap tbody tr'));
      const planRows = rows.filter(tr => tr.querySelector('.wk-work'));
      return {
        keys: keys.slice(0, 7), chip: chip ? chip.textContent.replace(/\\s+/g, ' ').trim() : '',
        title, stats,
        inRange: rp.length,
        inRangeShown: rp.filter(p => !isRetired(p)).length,
        retired: rp.filter(p => isRetired(p)).map(p => ({ date: p.date, status: p.status, title: String(p.title || '').slice(0, 18), period: p.period || '' })),
        tableRows: rows.length, planRows: planRows.length,
        plans: rp.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(p => ({
          date: p.date, period: p.period || '', status: p.status || '', retired: isRetired(p),
          title: String(p.title || '').replace(/\\s+/g, ' ').slice(0, 24)
        })),
        headerCounts: Array.from(document.querySelectorAll('.wk-group-count')).map(e => e.textContent.trim())
      };
    })()`);
    console.log(JSON.stringify(out, null, 1));
    /* 展开统计面板截一张：核对「另有 N 条退场」这句和时段分布 */
    await ev(`(async () => {
      const d = document.getElementById('planStatPick'); if (d) d.open = true;
      await new Promise(r => setTimeout(r, 300)); return true;
    })()`);
    const panelText = await ev(`(() => {
      const p = document.querySelector('#planStatPick .wk-legend-panel');
      return p ? p.textContent.replace(/\\s+/g, ' ').trim() : '';
    })()`);
    console.log('PANEL', panelText);
    await send('Page.captureScreenshot', { format: 'png' }).then(s => {
      fs.writeFileSync(path.join(ROOT, '.shots', 'week-count.png'), Buffer.from(s.result.data, 'base64'));
      console.log('saved .shots/week-count.png');
    });
    cleanup();
    process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
