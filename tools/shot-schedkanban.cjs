/* 已排期待办 + 看板拖拽写结论 截图（开发自用）
   用法：node tools/shot-schedkanban.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8990, CDP = 9390;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-sk-'));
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

    /* ① 待办列表：滚到主表末尾 + 已排期那一块 */
    await ev(`(async () => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      state.todoView = 'list'; state.todoPriority = 'all'; state.itemProject = 'all';
      render();
      await new Promise(r => setTimeout(r, 300));
      const box = document.querySelector('.sched-box');
      if (box) window.scrollTo({ top: Math.max(0, box.getBoundingClientRect().top + window.scrollY - 330) });
      await new Promise(r => setTimeout(r, 240));
      return 1;
    })()`);
    await shot('ts-1-list');

    /* ② 悬停一行，看「查看安排」的按钮位置是否顺手 */
    await ev(`(async () => {
      const row = document.querySelector('.sched-row');
      if (row) row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      return 1;
    })()`);
    await shot('ts-2-row');

    /* ③ 待办看板：卡片上的「已排期」标记 */
    await ev(`(async () => {
      state.todoView = 'board'; render();
      await new Promise(r => setTimeout(r, 300));
      window.scrollTo({ top: 0 });
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);
    await shot('ts-3-board');

    /* ④ 问题看板：拖到「已解决」弹出的结案窗 */
    await ev(`(async () => {
      DATA.logs.push({ id: 'shot_issue', kind: 'issue', status: 'open', title: '外网访问内网 OA 偶发超时',
        date: todayKey(), projectId: (DATA.projects[0] || {}).id || '', detail: '',
        solution: '', updates: [], planIds: [], createdAt: Date.now(), updatedAt: Date.now() });
      save();
      state.view = 'ops'; state.opsTab = 'board'; state.todoView = 'list'; render();
      await new Promise(r => setTimeout(r, 320));
      return 1;
    })()`);
    const gate = await ev(`(async () => {
      const col = document.querySelector('.ik-col[data-drop-status="resolved"]');
      const card = document.querySelector('.ik-col[data-drop-status="open"] .ik-card[data-issue-card]');
      if (!col || !card) return { ok: false };
      const dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.classList.add('drop-on');
      await new Promise(r => setTimeout(r, 120));
      return { ok: true, col: !!document.querySelector('.ik-col.drop-on') };
    })()`);
    console.log('drop-on', JSON.stringify(gate));
    await shot('kr-0-dragover');

    await ev(`(async () => {
      const col = document.querySelector('.ik-col[data-drop-status="resolved"]');
      const card = document.querySelector('.ik-col[data-drop-status="open"] .ik-card[data-issue-card]');
      const dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await new Promise(r => setTimeout(r, 380));
      return 1;
    })()`);
    await shot('kr-1-gate');

    /* ⑤ 结案后回到看板：卡片落到「已解决」列 */
    await ev(`(async () => {
      const ta = document.querySelector('#formResolve textarea[name="solution"]');
      if (!ta) return 0;
      ta.value = '主备心跳抖动是两端 MTU 不一致，统一 9000 后恢复，观察 3 天不再复发';
      document.querySelector('#formResolve').requestSubmit();
      await new Promise(r => setTimeout(r, 520));
      return 1;
    })()`);
    await shot('kr-2-resolved');

    console.log('done');
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
