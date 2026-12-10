/* 工作总结（周报）截图（开发自用）
   用法：node tools/shot-workreport.cjs [outDir] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const PORT = 8833, CDP = 9363;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-workreport-'));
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
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--window-size=1440,1100', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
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
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    await waitFor(async () => await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot', 60000);
    await ev(`(() => {
      const ws = mondayOf(new Date());
      const k = n => toKey(addDays(ws, n));
      const proj = (id, name, company) => ({ id, name, code: id.toUpperCase(), manager: '', managerId: '', managerPhone: '',
        status: 'active', color: '#3b63e8', startDate: k(0), dueDate: k(5), note: '',
        client: { company, contact: '', contactId: '', phone: '', email: '', address: '' } });
      const people = ['王德宏', '张青青', '龚志鹏'].map((name, i) => ({ id: 'pe' + (i + 1), name, status: 'active',
        type: 'internal', role: '项目经理', department: '交付部', phone: '', email: '', company: '', createdAt: Date.now() }));
      const plan = (id, projectId, date, title, status) => ({ id, projectId, date, period: 'allday', slot: 'allday',
        title, kinds: [], kind: 'work', status, staffIds: [], caseNote: '', leftover: '', note: '',
        hours: 0, issueIds: [], feedback: {}, dispatch: '', dispatchRv: '', ticket: '', reviewNote: '',
        reviewedAt: null, confirmedAt: null, batchId: '', ticketNo: '', submittedAt: null, createdAt: Date.now() });
      const plans = [
        plan('p1', 'pa', k(0), '完成核心网接口联调与策略验证', 'done'),
        plan('p2', 'pa', k(1), '整理验收材料', 'todo'),
        plan('p3', 'pb', k(2), '完成机房巡检与整改', 'done'),
        plan('p4', 'pc', k(7), '下周防火墙割接', 'todo'),
        plan('p5', 'pb', k(8), '下周机房复检', 'todo')
      ];
      /* 小事 / 已处理备忘：不排安排，但要出现在周报的「本周进展」里 */
      const tt = n => new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + n, 10, 20, 0).getTime();
      const log = (id, projectId, kind, title, ts) => ({ id, projectId, kind, title, status: 'resolved',
        date: toKey(new Date(ts)), createdAt: ts, resolvedAt: ts, updates: [] });
      const logs = [
        log('l1', 'pa', 'work', '回复客户关于授权续期的问题', tt(1)),
        log('l2', 'pb', 'note', '核对 ADS 抓包命令与端口映射', tt(2))
      ];
      DATA = normalize({ projects: [proj('pa', '核心网改造', '广发银行'), proj('pb', '机房巡检', '南方电网'), proj('pc', '安全加固', '广东电网')],
        people: people, plans: plans, logs: logs, assets: [], accounts: [], batches: [], slots: [], events: [],
        attachments: [], knowledge: [], templates: [], tickets: [], expenses: [], copies: [], workreports: [] });
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week'; state.weekStart = ws; render();
      return true;
    })()`);
    await ev(`document.querySelector('[data-action="workreport-open"]').click(); true`);
    await sleep(200);
    await ev(`document.querySelector('[data-action="workreport-generate"]').click(); true`);
    await sleep(250);
    /* 「重新生成」要二次确认（会覆盖已填的三段），截图前先点确定 */
    await ev(`(() => { const b = document.getElementById('confirmOk'); if (b) b.click(); return 1; })()`);
    await sleep(350);
    await ev(`(() => {
      const f = document.getElementById('formWorkReport');
      ['pe1', 'pe2', 'pe3'].forEach(id => mpickToggle(f.querySelector('[data-person-picker]'), id, true));
      const ta = f.querySelector('textarea[name="other"]');
      if (ta) ta.value = '本月还有一次安全培训待安排。';
      return true;
    })()`);
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, 'workreport-modal.png'), Buffer.from(shot.data, 'base64'));
    console.log('saved ' + path.join(OUT, 'workreport-modal.png'));
  } finally { cleanup(); }
})().catch(e => { console.error(e); process.exit(1); });
