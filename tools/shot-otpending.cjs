/* 考勤记录 · 加班「往月待申请」：截图核对（浅色 / 深色）
   用法：node tools/shot-otpending.cjs [light|midnight]
   数据：复制真实 data 到临时目录，只在副本里把 10 / 11 月几条安排标成未申请加班，
   页面停在当月（12 月），验证「翻月也能看到往月没申请的加班」。不写真实库。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8853, CDP = 9388;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-otp-'));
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
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1100', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1100, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const info = await ev(`(async () => {
      const me = (DATA.people.find(p => /徐子君/.test(p.name)) || DATA.people[0] || {}).id;
      if (me) localStorage.setItem('pwb_me_v1', me);
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const proj = DATA.projects[0];
      const sid = me ? [me] : [];
      /* 11 月：拿几条真实安排冒充「加班没申请 / 待确认」 */
      const nov = DATA.plans.filter(p => /^2026-11/.test(p.date) && p.kind !== 'leave').slice(0, 4);
      nov.forEach((p, i) => { p.ot = true; p.otKind = 'workday'; p.otRv = i % 2 ? 'pending' : 'no'; });
      /* 10 月：单独补两条，模拟「上上个月也漏了」 */
      const oct = DATA.plans.filter(p => /^2026-10/.test(p.date)).slice(0, 2);
      oct.forEach((p, i) => { p.ot = true; p.otKind = 'restday'; p.otRv = i ? 'pending' : 'no'; });
      if (!oct.length) {
        ['2026-10-21', '2026-10-23'].forEach((d, i) => DATA.plans.push({
          id: 'shot_otp' + i, title: i ? '机房设备上架（夜间窗口）' : '客户网络割接（夜间窗口）',
          date: d, period: 'evening', status: 'done', projectId: proj ? proj.id : '',
          ot: true, otKind: 'restday', otRv: i ? 'pending' : 'no', staffIds: sid, createdAt: Date.now()
        }));
      }
      state.view = 'leave'; state.leaveTab = 'ot';
      state.leaveMonth = todayKey().slice(0, 7);   // 停在当月，验证往月的还看得见
      state.otApplyFilter = 'all'; state.leaveKeyword = ''; state.otPendingMore = false;
      render();
      await new Promise(r => setTimeout(r, 700));
      const card = document.querySelector('.ot-pending-card');
      return { month: state.leaveMonth, tab: (document.querySelector('.att-tab.active') || {}).textContent,
        card: card ? card.textContent.replace(/\\s+/g, ' ').trim().slice(0, 160) : '',
        rows: card ? card.querySelectorAll('.ot-pending-body tbody tr').length : 0,
        badge: (leaveCountBadgeHtml() || '').replace(/<[^>]+>/g, '') };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(ROOT, '.shots', 'otpending-' + THEME + '.png');
    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
