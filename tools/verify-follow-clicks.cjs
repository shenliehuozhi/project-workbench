/* 逐个入口真点一遍「跟进」，确认都能弹出详情，并把页面里的运行时异常抓出来。
   用法：node tools/verify-follow-clicks.cjs [outDir] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const PORT = 8997, CDP = 8998;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-followclick-'));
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
const errors = [];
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

/* 每个入口：怎么切到那个视图 → 点哪个按钮 */
const ENTRIES = [
  { name: '问题跟进列表', setup: `state.view = 'ops'; state.opsTab = 'list'; render()` },
  { name: '待办 / 待跟进', setup: `state.view = 'ops'; state.opsTab = 'todo'; state.todoFilter = 'open'; render()` },
  { name: '项目详情', setup: `state.view = 'projects'; state.selectedProjectId = DATA.projects[0].id; state.projectView = 'detail'; render()` },
  { name: '工作概览 · 今日议程', setup: `state.view = 'dashboard'; render()` },
];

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
    ws.addEventListener('message', evt => {
      const m = JSON.parse(evt.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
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

    /* 种子：一个项目 + 一条未闭环问题，挂上今天的安排，让各视图都能出现「跟进」 */
    await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id;
      DATA.logs = [{ id: 'chk-issue', projectId: pid, date: todayKey(), kind: 'issue', status: 'doing',
        title: '验证用问题：节点告警抑制规则不生效', detail: '策略下发后仍告警', owner: '', ownerId: '',
        planIds: [], nextAction: '等厂商确认规则版本', createdAt: Date.now() - 86400000,
        resolvedAt: null, updates: [{ at: Date.now() - 3600000, status: 'doing', text: '已提交厂商排查', next: '等回复' }] }];
      await save(); render();
    })()`);
    await sleep(400);

    let bad = 0;
    for (const e of ENTRIES) {
      const r = await ev(`(async () => {
        closeModal();
        ${e.setup};
        await new Promise(x => setTimeout(x, 300));
        const btns = Array.from(document.querySelectorAll('[data-action="open-issue"]'))
          .filter(b => b.offsetParent !== null);
        const b = btns.find(x => /跟进/.test(x.textContent)) || btns[0];
        if (!b) return { found: 0 };
        const label = b.textContent.trim();
        b.click();
        await new Promise(x => setTimeout(x, 320));
        const layer = document.getElementById('modalLayer');
        const m = document.getElementById('modal');
        const f = document.getElementById('formLogUpdate');
        const out = { found: btns.length, label,
          opened: !layer.hidden && /验证用问题/.test(m.textContent),
          formOpen: !!f && !f.hidden };
        closeModal();
        return out;
      })()`);
      const ok = r && r.found > 0 && r.opened;
      if (!ok) bad++;
      console.log((ok ? 'PASS  ' : 'FAIL  ') + e.name + '  ' + JSON.stringify(r));
      if (ok && e.name === '问题跟进列表') {
        /* 留一张点开后的样子 */
        await ev(`(async () => {
          ${e.setup};
          await new Promise(x => setTimeout(x, 250));
          const b = Array.from(document.querySelectorAll('[data-action="open-issue"]')).find(x => /跟进/.test(x.textContent));
          if (b) b.click();
          await new Promise(x => setTimeout(x, 400));
        })()`);
        await shot('follow-click-check');
        await ev(`closeModal()`);
      }
    }
    console.log('\n运行时异常 ' + errors.length + ' 条');
    errors.slice(0, 10).forEach(t => console.log('  ! ' + String(t).split('\n')[0]));
    if (bad || errors.length) process.exitCode = 1;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
