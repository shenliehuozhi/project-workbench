/* 问题→外部支持单移交截图（开发自用）：问题看板 / 问题列表 / 问题详情。
   用法：node tools/shot-handoff.cjs [outDir] [theme=dark] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'midnight';
const PORT = 8995, CDP = 8996;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-handoff-'));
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

    const id = await ev(`(() => {
      const pid = DATA.projects[0].id;
      const lid = 'shot-handoff-log';
      const now = Date.now();
      DATA.logs = DATA.logs.filter(l => l.id !== lid);
      DATA.logs.push({ id: lid, kind: 'issue', status: 'open', projectId: pid, planIds: [], assetId: '',
        title: 'GD202611270450 ADBOS 告警top无数据', detail: '客户反馈告警 top 无数据，需原厂排查',
        nextAction: '等原厂确认采集任务状态', nextDue: '', owner: '张工', ownerId: '', priority: '', subtasks: [],
        date: '2026-11-27', createdAt: now, updatedAt: now,
        updates: [{ id: 'shot-u1', at: now, date: '2026-11-27', status: 'open', text: '已报原厂，等待回复', next: '', nextDue: '', author: '' }],
        solution: '', resolvedAt: null });
      DATA.tickets = DATA.tickets.filter(t => t.logId !== lid);
      DATA.tickets.push({ id: 'shot-handoff-ticket', logId: lid, source: 'issue', projectId: pid, assetId: '',
        no: 'GD202611270450', title: 'GD202611270450 ADBOS 告警top无数据', detail: '客户反馈告警 top 无数据',
        resolution: '', vendor: '绿盟', contact: '李工 13800000000', contacts: [], chatName: 'ADS 原厂支持群',
        type: 'fault', status: 'doing', openedAt: now, createdAt: now, updatedAt: now, closedAt: 0,
        updates: [{ id: 'shot-tu1', at: now, status: 'doing', text: '原厂已接单，正在核对采集任务', by: '' }] });
      save();
      state.view = 'ops'; state.opsTab = 'board'; state.issueFilter = 'all';
      state.issueKeyword = ''; state.issueProject = 'all'; state.issueStaleOnly = false;
      render();
      window.scrollTo(0, 0);
      return lid;
    })()`);
    await sleep(500);
    await shot('handoff-1-board');

    await ev(`(() => { state.opsTab = 'list'; state.issueFilter = 'handoff'; render(); window.scrollTo(0, 0); return 1; })()`);
    await sleep(400);
    await shot('handoff-2-list');

    await ev(`(() => { openIssueModal(${JSON.stringify(id)}); window.scrollTo(0, 0); return 1; })()`);
    await sleep(400);
    await shot('handoff-3-detail');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
