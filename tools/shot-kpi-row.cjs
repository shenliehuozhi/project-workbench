/* 统计块（KPI 卡）外观核对：临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 依次截 待办 / 问题跟进 / 复核-我要派单 三页，并打印 .stat-card 的计算样式。
 * 用法：node tools/shot-kpi-row.cjs [前缀=kpi] [主题=light]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8846, CDP = 9376;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PREFIX = process.argv[2] || 'kpi';
const THEME = process.argv[3] || 'light';
const OUT = path.join(ROOT, '.shots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kpi-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 760, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造几条待办：4 条未完成（1 条逾期、1 条重要紧急）、3 条已完成 */
    await ev(`(() => {
      const p = DATA.projects[0] ? DATA.projects[0].id : '';
      const today = new Date();
      const key = d => d.toISOString().slice(0, 10);
      const back = n => { const d = new Date(today); d.setDate(d.getDate() - n); return key(d); };
      DATA.logs = DATA.logs.filter(l => false);
      DATA.logs.push(
        { id: 'k1', kind: 'todo', title: '机房交换机固件升级验收', projectId: p, date: back(-1), status: 'open', priority: 'q1', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'k2', kind: 'todo', title: '备份策略整改回执', projectId: p, date: back(3), status: 'open', priority: 'q2', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'k3', kind: 'todo', title: '季度巡检报告归档', projectId: p, date: '', status: 'open', priority: 'q3', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'k4', kind: 'todo', title: '客户侧账号清理', projectId: p, date: back(-2), status: 'open', createdAt: Date.now(), updatedAt: Date.now(), updates: [] },
        { id: 'k5', kind: 'todo', title: '证书续期材料', projectId: p, date: back(2), status: 'resolved', priority: 'q1', createdAt: Date.now(), resolvedAt: Date.now(), updatedAt: Date.now(), archivedAt: 0, updates: [] },
        { id: 'k6', kind: 'todo', title: '弱电间标签补齐', projectId: p, date: back(1), status: 'resolved', createdAt: Date.now(), resolvedAt: Date.now(), updatedAt: Date.now(), archivedAt: 0, updates: [] },
        { id: 'k7', kind: 'todo', title: '巡检表格模板更新', projectId: p, date: back(4), status: 'resolved', createdAt: Date.now(), resolvedAt: Date.now(), updatedAt: Date.now(), archivedAt: 0, updates: [] }
      );
      save();
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; state.itemProject = 'all'; render();
      return true;
    })()`);
    await sleep(700);

    const style = await ev(`(() => {
      const c = document.querySelector('.stat-grid .stat-card');
      if (!c) return null;
      const s = getComputedStyle(c), r = c.getBoundingClientRect();
      return { cls: c.className, tag: c.tagName, border: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
        radius: s.borderTopLeftRadius, bg: s.backgroundColor, shadow: s.boxShadow,
        w: Math.round(r.width), h: Math.round(r.height) };
    })()`);
    console.log('CARD', JSON.stringify(style));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, PREFIX + '-todo.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('saved ' + path.join(OUT, PREFIX + '-todo.png'));

    /* 问题跟进页 */
    await ev(`(async () => { state.view = 'ops'; render(); await new Promise(r => setTimeout(r, 400)); window.scrollTo(0, 0); return true; })()`);
    await sleep(400);
    const s2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, PREFIX + '-ops.png'), Buffer.from(s2.result.data, 'base64'));
    console.log('saved ' + path.join(OUT, PREFIX + '-ops.png'));

    /* 复核页（按月）：卡片是 button.stat-card.is-click，核对外壳是否与普通卡一致 */
    const rev = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewFilter = 'all'; state.settleMonth = todayKey().slice(0, 7); render();
      await new Promise(r => setTimeout(r, 500)); window.scrollTo(0, 0);
      const c = document.querySelector('.stat-grid .stat-card');
      if (!c) return null;
      const s = getComputedStyle(c);
      return { tag: c.tagName, cls: c.className, border: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
        radius: s.borderTopLeftRadius, bg: s.backgroundColor, shadow: s.boxShadow };
    })()`);
    console.log('REVIEW CARD', JSON.stringify(rev));
    const s3 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, PREFIX + '-review.png'), Buffer.from(s3.result.data, 'base64'));
    console.log('saved ' + path.join(OUT, PREFIX + '-review.png'));

    /* 归档页：统计卡同样铺开在筛选条上方 */
    await ev(`(async () => { state.view = 'issues'; state.issueTab = 'archive'; render(); await new Promise(r => setTimeout(r, 400)); window.scrollTo(0, 0); return true; })()`);
    await sleep(400);
    const s4 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, PREFIX + '-archive.png'), Buffer.from(s4.result.data, 'base64'));
    console.log('saved ' + path.join(OUT, PREFIX + '-archive.png'));

    cleanup();
    process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
