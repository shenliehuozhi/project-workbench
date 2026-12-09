/* 全天安排拆成「上午 / 下午」两枚小签的截图（开发自用）。
   做法：拿现有的一条安排克隆一条 period=allday 的，渲染后截「时段列」附近。
   用法：node tools/shot-wkslot.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8933, CDP = 9433;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-wkslot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async (name, clip) => {
      const params = Object.assign({ format: 'png' }, clip ? { clip: clip } : {});
      const r = await send('Page.captureScreenshot', params);
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    /* 造两条全天安排：一条项目工作、一条请假，放在本周前几天 */
    const made = await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      const src = DATA.plans.find(p => !p.kind && p.projectId) || DATA.plans[0];
      const days = weekKeys().filter(k => k >= src.date).slice(0, 2);
      const mk = (date, id, extra) => Object.assign(JSON.parse(JSON.stringify(src)), {
        id: id, date: date, period: 'allday', kind: undefined, leaveType: undefined,
        title: extra || src.title, feedback: null, review: undefined
      }, extra === '__leave' ? { kind: 'leave', leaveType: 'comp', projectId: null, title: '请假 · 调休' } : {});
      DATA.plans = DATA.plans.filter(p => days.indexOf(p.date) < 0);
      DATA.plans.push(mk(days[0], 'demo_all_1'));
      DATA.plans.push(mk(days[1] || days[0], 'demo_all_2', '__leave'));
      render();
      const tr = document.querySelector('.week-table tbody tr');
      const b = tr.getBoundingClientRect();
      const split = Array.from(document.querySelectorAll('.week-table tbody tr.wk-allday')).slice(0, 3).map(r => {
        const td = r.querySelector('td.wk-period.is-split');
        const merged = Array.from(r.querySelectorAll('td[rowspan="2"]:not(.wk-date)'));
        return { slot: td ? td.textContent.trim() : '', tds: r.children.length,
          merged: merged.length,
          valign: merged.length ? getComputedStyle(merged[0]).verticalAlign : '' };
      });
      return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 30), width: 760, height: 470, split: split };
    })()`);
    await sleep(500);
    console.log('拆行结构 →', JSON.stringify(made.split));
    await shot('wkslot-full-' + THEME);
    await shot('wkslot-zoom-' + THEME, Object.assign({ scale: 2 }, made));

    /* 点时段的上午/下午格应当进编辑弹窗 */
    const opened = await ev(`(async () => {
      const el = document.querySelector('.week-table td.wk-period.is-split');
      if (!el) return 'no-split-cell';
      el.click();
      await new Promise(r => setTimeout(r, 400));
      const f = document.querySelector('#modal #formPlan');
      const checked = f ? (f.querySelector('input[name="period"]:checked') || {}).value : '';
      return { form: !!f, period: checked, title: (document.querySelector('#modal h3, #modal .modal-title') || {}).textContent || '' };
    })()`);
    console.log('点时段格 →', JSON.stringify(opened));
    await shot('wkslot-edit-' + THEME);
    console.log('已存图：wkslot-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
