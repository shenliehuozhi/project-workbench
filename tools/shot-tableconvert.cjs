/* 选中内容转表格截图（开发自用）：列表 / CSV / JSON 的确认面板 + 替换后的正文。
   用法：node tools/shot-tableconvert.cjs [outDir] [theme=light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8991, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-tableconvert-'));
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
      ta.value = '现场记录：\\n- 防火墙：10.0.0.1\\n- 交换机：10.0.0.2\\n- VPN：已配置';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      const s = ta.value.indexOf('- 防火墙'), e = ta.value.length;
      ta.setSelectionRange(s, e);
      return 1;
    })()`);
    await sleep(300);

    /* ① 列表选中 → 确认面板 */
    await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      return 1;
    })()`);
    await sleep(400);
    await shot('tc-1-list-panel');

    /* ② CSV 选中 → 面板（首行作表头，字段可改） */
    await ev(`(() => {
      MD.cancelTableEditor();
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.value = '资产清单：\\n设备,位置,状态\\n防火墙,机房 A,在用\\n交换机,机房 B,在用\\nVPN,机房 A,停用';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      const s = ta.value.indexOf('设备,位置'), e = ta.value.length;
      ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      const l = document.querySelector('.md-tbl-convert');
      const h = l.querySelector('[data-conv-head]');
      h.value = '设备,位置,状态'; h.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await sleep(400);
    await shot('tc-2-csv-panel');

    /* ③ JSON 选中 → 面板 → 替换后看正文成品 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-convert');
      l.querySelector('[data-conv-act="cancel"]').click();
      const ta = document.querySelector('#formPlan [name="title"]');
      const j = '[{"name":"防火墙","ip":"10.0.0.1"},{"name":"VPN","user":"ops"}]';
      ta.value = 'JSON：\\n' + j;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      const s = ta.value.indexOf('[{'), e = ta.value.length;
      ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      return 1;
    })()`);
    await sleep(400);
    await shot('tc-3-json-panel');
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-convert');
      l.querySelector('[data-conv-act="insert"]').click();
      const ta = document.querySelector('#formPlan [name="title"]');
      MD.setMode(ta, true);
      const box = document.querySelector('#formPlan [data-md-tbl]');
      if (box) box.scrollIntoView({ block: 'center' });
      return 1;
    })()`);
    await sleep(500);
    await shot('tc-4-inserted');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
