/* 续做文案转正截图（开发自用）：把老版「上次做到：上次做到：…」塞进临时数据，
   走 finalizeData 打开后打开反馈窗，拍下 CASE 输入框实际显示。
   用法：node tools/shot-carryfix.cjs [theme=daylight|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '.shots');
const THEME = process.argv[2] || 'daylight';
const PORT = 8993, CDP = 8994;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-carryfix-'));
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    const out = await ev(`(() => {
      const raw = '上次做到：上次做到：已完成石角东4个门架防火墙实施，门架防火墙可ping通网关及收费站站内北斗服务器，但是无法通部里\\n' +
        '山塘已完成K10+850右幅 K10+900左幅 2个门架，但是仅能通网关，无法通站内北斗及部中心\\n' +
        '完成美林湖、连珠、新太 8个门架，但是网络时通时不通，可能是聚合口没配置好，改成LACP模式后应该正常了\\n' +
        '剩余：接着把这条做完';
      DATA = finalizeData(normalize({
        projects: [{ id: 'pj1', name: '2026广东省交通集团路段信息创新建设项目', code: 'GDJT-373733', status: 'active', color: COLORS[0] }],
        people: [{ id: 'pe1', name: '陈磊' }],
        plans: [
          { id: 'src', projectId: 'pj1', date: '2026-11-30', period: 'allday', title: '清花高速门架防火墙实施',
            status: 'part', staff: '陈磊', staffIds: ['pe1'], caseNote: raw,
            feedback: { note: raw, cause: '', causeNote: '', supportIds: [], at: Date.parse('2026-11-30T20:53:00'), by: 'pe1' }, createdAt: 100 },
          { id: 'cur', projectId: 'pj1', date: '2026-12-01', period: 'allday', title: '清花高速门架防火墙实施',
            status: 'done', staff: '陈磊', staffIds: ['pe1'], caseNote: raw, continueFrom: 'src',
            feedback: { note: raw, cause: '', causeNote: '', supportIds: [], at: null, by: '' }, createdAt: 101 }
        ],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'calendar'; state.planRange = 'week'; state.weekStart = fromKey('2026-49-1');
      render();
      openPlanFeedbackModal('cur', { forceEdit: true });
      const m = document.getElementById('modal');
      if (m) m.scrollTop = 0;
      window.scrollTo(0, 0);
      const cur = DATA.plans.find(x => x.id === 'cur');
      const rm = document.getElementById('pfRemark');
      return { caseNote: cur.caseNote, value: document.getElementById('pfCase') ? document.getElementById('pfCase').value : '',
        remark: rm ? rm.value : '(无)', remarkPh: rm ? rm.getAttribute('placeholder') : '' };
    })()`);
    await sleep(500);
    const file = 'carryfix-' + THEME + '.png';
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    console.log('shot', file);
    /* 第二张：滚到「一句话交代」，确认自动续做说明已清空、只剩占位提示 */
    await ev(`(() => { const rm = document.getElementById('pfRemark'); if (rm) rm.scrollIntoView({ block: 'center' }); return 1; })()`);
    await sleep(400);
    const r2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, 'carryfix-remark-' + THEME + '.png'), Buffer.from(r2.data, 'base64'));
    console.log('shot carryfix-remark-' + THEME + '.png');
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
