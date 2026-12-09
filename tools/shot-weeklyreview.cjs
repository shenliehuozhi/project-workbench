/* 每周回顾 + 已完成反馈收窄 截图（开发自用）
   用法：node tools/shot-weeklyreview.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8989, CDP = 9389;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-wr-'));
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
      '--hide-scrollbars', '--window-size=1440,1100', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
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

    /* ① 概览：把回顾卡滚到视野中，同时看到上面的项目 / 统计，判断它抢不抢版面 */
    await ev(`(async () => {
      state.view = 'dashboard'; render();
      await new Promise(r => setTimeout(r, 260));
      const c = document.querySelector('.wr-card');
      if (c) window.scrollTo({ top: Math.max(0, c.getBoundingClientRect().top + window.scrollY - 80) });
      await new Promise(r => setTimeout(r, 220));
      return 1;
    })()`);
    await shot('wr-1-dashboard');

    /* ② 五项全清：只留一句结论 */
    await ev(`(async () => {
      window.__wrBak = { logs: DATA.logs, plans: DATA.plans, st: DATA.projects.map(p => ({ p: p, s: p.status })) };
      DATA.logs = []; DATA.plans = []; DATA.projects.forEach(p => { p.status = 'done'; });
      render();
      await new Promise(r => setTimeout(r, 220));
      window.scrollTo({ top: 0 });
      return 1;
    })()`);
    await shot('wr-2-clear');
    await ev(`(() => {
      DATA.logs = window.__wrBak.logs; DATA.plans = window.__wrBak.plans;
      window.__wrBak.st.forEach(x => { x.p.status = x.s; });
      delete window.__wrBak; render(); return 1;
    })()`);

    /* ③ 已完成反馈：收窄后的表单（CASE / 遗留 / 一句话 + 折叠的配合人） */
    await ev(`(async () => {
      const p = DATA.plans.find(x => x.status === 'done' && !x.kind) || DATA.plans.find(x => x.status === 'done');
      if (!p) return 0;
      p.status = 'done';
      if (!p.feedback) p.feedback = { note: '按客户要求先完成主线割接，旁路设备等下周窗口', cause: '', causeNote: '', supportIds: [], at: Date.now() - 3600000, by: '我' };
      p.caseNote = p.caseNote || '完成双机替换与策略迁移，NAT 梳理到第 3 批；现场配合张工，回滚脚本已留档。';
      p.note = p.note || '交付割接报告与回滚脚本，客户已签收。';
      openPlanFeedbackModal(p.id, { forceEdit: true });
      await new Promise(r => setTimeout(r, 320));
      document.querySelector('#modal').scrollTop = 0;
      return 1;
    })()`);
    await shot('wr-3-feedback-done');

    /* ④ 展开折叠的「需要谁配合」，确认展开后也不难看 */
    await ev(`(async () => {
      const d = document.querySelector('#modal .fb-fold');
      if (d) d.open = true;
      const m = document.querySelector('#modal');
      if (m) m.scrollTop = m.scrollHeight;
      await new Promise(r => setTimeout(r, 260));
      return 1;
    })()`);
    await shot('wr-4-feedback-fold');

    /* ⑤ 待办页：新建待办的截止日期留空 + 提示文案 */
    await ev(`(async () => {
      closeModal();
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; render();
      await new Promise(r => setTimeout(r, 200));
      openLogModal(null, null, 'todo', '');
      await new Promise(r => setTimeout(r, 320));
      document.querySelector('#modal').scrollTop = 0;
      return 1;
    })()`);
    await shot('wr-5-todo-new');

    cleanup();
    process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
