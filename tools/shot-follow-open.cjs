/* 点「跟进」打开问题详情后的填写栏位置（开发自用）。
   对照两张：从「跟进」入口进来（应滚到填写栏并聚焦）vs 点标题看记录（停在顶部）。
   用法：node tools/shot-follow-open.cjs [outDir] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const PORT = 8995, CDP = 8996;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-followshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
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
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('saved ' + file);
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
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
      '--window-size=1440,900', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);

    /* 造一条跟进过 8 次的问题：时间线够长，才能看出「滚到填写栏」有没有生效 */
    await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id || '';
      const now = Date.now();
      const ups = [];
      for (let i = 8; i >= 1; i--) ups.push({ at: now - i * 6 * 3600000, status: i > 5 ? 'open' : 'doing',
        text: '第 ' + (9 - i) + ' 轮：核对告警抑制策略下发状态，节点 ' + (9 - i) + ' 仍未生效，怀疑版本不一致',
        next: '等厂商确认规则版本', author: '我' });
      DATA.logs = [{ id: 'shot-issue', projectId: pid, date: todayKey(), kind: 'issue', status: 'doing',
        title: '广州期货交易所节点告警抑制规则不生效', detail: '策略下发后仍然告警', owner: '', ownerId: '',
        planIds: [], nextAction: '等厂商确认规则版本', createdAt: now - 9 * 86400000, updatedAt: now - 3600000,
        resolvedAt: null, updates: ups }];
      await save();
      state.view = 'issues'; state.issueTab = 'todo'; render();
    })()`);
    await sleep(400);

    /* ① 从「跟进」入口进来 */
    await ev(`openIssueModal('shot-issue', { follow: true })`);
    await sleep(450);
    console.log('follow  ' + await ev(`(() => {
      const one = el => el ? [el.className.split(' ')[0] || el.id, Math.round(el.scrollTop), Math.round(el.scrollHeight), Math.round(el.clientHeight)].join(':') : '-';
      const m = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      return JSON.stringify({ chain: [one(document.getElementById('modalLayer')), one(m), one(m.querySelector('.modal-body')), one(document.scrollingElement)],
        formTop: f ? Math.round(f.getBoundingClientRect().top) : null,
        focused: (document.activeElement || {}).name || (document.activeElement || {}).tagName });
    })()`));
    await shot('follow-open-follow');
    await ev(`closeModal()`);
    await sleep(200);

    /* ② 点标题看记录（不滚、不抢焦点） */
    await ev(`openIssueModal('shot-issue')`);
    await sleep(450);

    console.log('read    ' + await ev(`(() => {
      const one = el => el ? [el.className.split(' ')[0] || el.id, Math.round(el.scrollTop), Math.round(el.scrollHeight), Math.round(el.clientHeight)].join(':') : '-';
      const m = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      return JSON.stringify({ chain: [one(document.getElementById('modalLayer')), one(m), one(m.querySelector('.modal-body')), one(document.scrollingElement)],
        formTop: f ? Math.round(f.getBoundingClientRect().top) : null,
        focused: (document.activeElement || {}).name || (document.activeElement || {}).tagName });
    })()`));
    await shot('follow-open-read');
    await ev(`closeModal()`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
