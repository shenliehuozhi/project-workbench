/* Markdown 表格编辑截图（开发自用）：预览里的入口 / 网格编辑 / 粘贴一片 Excel。
   用法：node tools/shot-table-edit.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8988, CDP = 9388;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-mdtable-'));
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

/* 照用户那张截图的样子来：11 列、5 行，正是「窄框里没法手改」的宽度 */
const TBL = [
  '| 区域 | 设备型号 | 端口 | 网关 | 掩码 | 管理地址 | 设备用途 | 是否配置 | 光模块 | 上行 | 备注 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  '| JD1 | K49+850左幅 | GE0/0/1 | 10.88.39.67 | 255.255.255.92 | 10.88.39.65 | 24千兆口+2千兆光口三层工业交换机1# | 未配置 | SF-36 | S7-SF-34/S7-SF-36 | 门架综合网关 |',
  '| 收费 | K52+650右幅 | GE0/0/2 | 10.88.39.13 | 255.255.255.92 | 10.88.39.12 | 24千兆口+2千兆光口三层工业交换机1# | 未配置 | SF-36 | S7-SF-34/S7-SF-36 | 门架综合网关 |',
  '| 收费 | K52+700左幅 | GE0/0/3 | 10.88.39.14 | 255.255.255.92 | 10.88.39.19 | 24千兆口+2千兆光口三层工业交换机1# | 未配置 | SF-36 | S7-SF-34/S7-SF-36 | 门架综合网关 |'
].join('\n');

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

    await ev(`(() => {
      localStorage.clear();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '沿江高速 · 收费站网络改造', code: 'YJ-2026-NET', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '沿江高速管理处' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'morning', projectId: 'p1', staff: ['pe1'],
          title: ${JSON.stringify('现场核对端口，按表逐条销项：\n\n' + TBL + '\n\n销完在表里把「是否配置」改成已配置。')},
          caseNote: '', status: 'part', hours: 4, feedback: { at: null, status: 'part', note: '' },
          issueIds: [], ticketIds: [] }],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      openPlanModal('pl1');
      return 1;
    })()`);
    await sleep(500);

    /* ① 预览里的表格 + 右上角入口（悬停才显形，先把鼠标移过去） */
    const box = await ev(`(() => {
      const b = document.querySelector('#formPlan [data-md-tbl]');
      if (b) b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.right - 60), y: Math.round(r.top + 14) };
    })()`);
    await sleep(250);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' });
    await sleep(300);
    await shot('tbl-1-preview');

    /* ② 网格编辑：11 列摊平，能横向滚 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return 1; })()`);
    await sleep(400);
    await shot('tbl-2-grid');

    /* ③ 从 Excel 粘一片：自动补行 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const inp = l.querySelector('input[data-tbl-r="3"][data-tbl-c="0"]');
      inp.focus();
      const dt = new DataTransfer();
      dt.setData('text/plain', 'JD2\\tK50+120右幅\\tGE0/0/4\\t10.88.39.15\\t255.255.255.92\\t10.88.39.14');
      inp.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return 1;
    })()`);
    await sleep(350);
    await shot('tbl-3-paste');

    /* ④ 保存后回到正文看结果 */
    await ev(`(() => { document.querySelector('.md-tbl-layer [data-tbl-act="save"]').click(); return 1; })()`);
    await sleep(450);
    await shot('tbl-4-saved');

    /* ⑤ 窄窗：工具栏换行、面板不撑破 */
    await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return 1; })()`);
    await sleep(400);
    await shot('tbl-5-narrow');
    await ev(`(() => { MD.cancelZoom(); return 1; })()`);
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
