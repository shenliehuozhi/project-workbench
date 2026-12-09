/* 续做安排截图（开发自用）：部分完成反馈窗 / 周表格角标 / 续做段历次进展。
   用法：node tools/shot-continuation.cjs [outDir] [theme=midnight|daylight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'midnight';
const PORT = 8997, CDP = 8998;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-continue-'));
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
      const file = name + '-' + THEME + '.png';
      fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
      console.log('shot', file);
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '星海集团 · 互联网出口防火墙割接', code: 'XH-2026-FW', status: 'active', color: COLORS[0] }],
        people: [{ id: 'pe1', name: '徐莉' }],
        plans: [
          { id: 'a', projectId: 'p1', date: '2026-11-20', period: 'morning', title: '防火墙策略迁移',
            status: 'part', staff: '徐莉', staffIds: ['pe1'], caseNote: '已完成 20 条策略迁移，NAT 例外规则还没补。',
            leftover: '剩余 NAT 例外规则待补，需要客户确认端口范围',
            feedback: { note: '已完成 20 条策略迁移', cause: 'depend', causeNote: '客户环境未就绪', supportIds: [], at: 1700000000000, by: 'pe1' },
            createdAt: 100 },
          { id: 'b', projectId: 'p1', date: '2026-11-20', period: 'afternoon', title: '等保差距项梳理', status: 'todo', createdAt: 101 }
        ],
        logs: [{ id: 'l1', projectId: 'p1', date: '2026-11-20', kind: 'issue', title: 'NAT 顺序问题',
          status: 'open', planIds: ['a'], createdAt: 1, updatedAt: 1 }],
        assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'calendar'; state.planRange = 'week';
      state.weekStart = fromKey('2026-11-16');
      render();
      openPlanFeedbackModal('a', { forceEdit: true });
      const m = document.getElementById('modal');
      if (m) m.scrollTop = 0;
      window.scrollTo(0, 0);
      return 1;
    })()`);
    await sleep(500);
    await shot('cont-1-part-feedback');

    await ev(`(() => {
      document.getElementById('pfContinueDate').value = '2026-11-22';
      savePlanFeedback('a');
      closeModal();
      render();
      window.scrollTo(0, 0);
      return 1;
    })()`);
    await sleep(500);
    await shot('cont-2-table-badges');

    await ev(`(() => {
      const c = DATA.plans.find(x => x.continueFrom === 'a');
      openPlanFeedbackModal(c.id, { forceEdit: true });
      const d = document.querySelector('.pf-chain');
      if (d) d.open = true;
      const m = document.getElementById('modal');
      if (m) m.scrollTop = 0;
      window.scrollTo(0, 0);
      return 1;
    })()`);
    await sleep(500);
    await shot('cont-3-chain-history');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
