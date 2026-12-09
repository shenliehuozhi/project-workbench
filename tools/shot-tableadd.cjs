/* 快捷添加表格截图（开发自用）：新建面板空白模式 / 粘贴模式 / 插入后的预览。
   用法：node tools/shot-tableadd.cjs [outDir] [theme=light|midnight] */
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
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-tableadd-'));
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
      fs.writeFileSync(path.join(OUT, name + '-' + THEME + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', name + '-' + THEME);
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    await ev(`(() => {
      localStorage.clear();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '沿江高速 · 收费站网络改造', code: 'YJ-2026-NET', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '沿江高速管理处' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'morning', projectId: 'p1', staff: ['pe1'],
          title: '现场记录：', caseNote: '', status: 'todo', hours: 4, feedback: { at: null, status: '', note: '' },
          issueIds: [], ticketIds: [] }],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      openPlanModal('pl1');
      return 1;
    })()`);
    await sleep(500);
    await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const wrap = ta.closest('.md-edit');
      wrap.querySelector('[data-md-tab="edit"]').click();
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      return 1;
    })()`);
    await sleep(400);

    /* ① 空白表格：表头 + 行数，实时预览 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-new');
      const head = l.querySelector('[data-new-head]');
      head.value = '项目, 负责人, 状态, 截止日期';
      head.dispatchEvent(new Event('input', { bubbles: true }));
      const rows = l.querySelector('[data-new-rows]');
      rows.value = '3';
      rows.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await sleep(300);
    await shot('ta-1-blank');

    /* ② 粘贴数据：Excel 区实时预览 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-new');
      l.querySelector('[data-new-tab="paste"]').click();
      const box = l.querySelector('[data-new-paste]');
      box.value = '区域\\t设备型号\\t管理地址\\t状态\\nJD1\\tK49+850左幅\\t10.88.39.65\\t已配置\\n收费\\tK52+650右幅\\t10.88.39.12\\t待配置\\n收费\\tK52+700左幅\\t10.88.39.19\\t待配置';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await sleep(350);
    await shot('ta-2-paste');

    /* ③ 插入后切预览：正文里看到成品表 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-new');
      l.querySelector('[data-new-act="insert"]').click();
      const ta = document.querySelector('#formPlan [name="title"]');
      MD.setMode(ta, true);
      const box = document.querySelector('#formPlan [data-md-tbl]');
      if (box) box.scrollIntoView({ block: 'center' });
      return 1;
    })()`);
    await sleep(500);
    await shot('ta-3-inserted');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
