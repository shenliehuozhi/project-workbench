/* 项目档案「关联知识」：新建 / 编辑入口 + 默认代入项目 —— 截图核对（浅色 / midnight）
   用法：node tools/shot-projkn.cjs [light|midnight]
   图：① 面板：行右侧铅笔（悬停显形）+ 右上「新建知识」
       ② 点「新建知识」：关联项目已默认选中当前项目
       ③ 编辑已有条目：表单带出原内容 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8896, CDP = 9402;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-projkn-'));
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
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);
    await ev(`(() => {
      const dk = n => { const d = new Date(); d.setDate(d.getDate() - n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const now = Date.now();
      DATA = finalizeData(normalize({
        projects: [{ id: 'pkn', name: '广东交投路段监控改造项目', code: 'JT-2026-01', status: 'active',
          startDate: dk(40), dueDate: dk(-30), color: '#2D7FF9',
          client: { company: '广东省交通投资集团有限公司', contact: '陈工', phone: '13800000000', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], events: [],
        assets: [], accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        knowledge: [
          { id: 'kn1', title: '项目设备清单', category: 'scheme', tags: ['清单', 'ETC'],
            summary: '按门架点位整理的设备与 IP 规划，割接前对照核一遍',
            body: '## 用途\\n设备到货与上架时对照核型号、数量。', projectId: 'pkn',
            assetId: '', planIds: [], logId: '', source: 'manual', createdAt: now - 86400000 * 3, updatedAt: now - 86400000 * 3 },
          { id: 'kn2', title: '核心交换机割接前先看会话同步', category: 'ops', tags: ['割接', 'HA'],
            summary: '双机热备切换前确认会话表已同步，避免业务闪断',
            body: '## 现象\\n切换后部分长连接掉线。', projectId: 'pkn',
            assetId: '', planIds: [], logId: '', source: 'manual', createdAt: now - 86400000 * 9, updatedAt: now - 86400000 * 9 },
          { id: 'kn3', title: '现场取电与机柜位置确认话术', category: 'lesson', tags: ['进场'],
            summary: '和客户机房管理员沟通时按这几点问，少跑一趟',
            body: '', projectId: 'pkn',
            assetId: '', planIds: [], logId: '', source: 'manual', createdAt: now - 86400000 * 14, updatedAt: now - 86400000 * 14 }
        ]
      }));
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'pkn'; render();
      return DATA.knowledge.length;
    })()`);
    await sleep(500);

    await ev(`(() => {
      const el = document.getElementById('pdKnowledge');
      if (el) el.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(250);

    /* ⓪ 不悬停：确认右上两个按钮与行的原始样子 */
    const p0 = await ev(`(() => {
      const el = document.getElementById('pdKnowledge');
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.left + window.scrollX), y: Math.round(b.top + window.scrollY),
        w: Math.round(b.width), h: Math.round(b.height) };
    })()`);
    const r0 = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: p0.x - 8, y: p0.y - 8, width: p0.w + 16, height: p0.h + 16, scale: 1 }
    });
    fs.writeFileSync(path.join(SHOTS, 'projkn-0-' + THEME + '.png'), Buffer.from(r0.result.data, 'base64'));
    console.log('已存图：projkn-0-' + THEME + '.png  (' + p0.w + '×' + p0.h + ')');

    /* ① 悬停第一行 → 铅笔显形；面板带「新建知识」 */
    const pb = await ev(`(() => {
      const b = document.querySelector('#pdKnowledge .kn-mini [data-action="knowledge-edit"]');
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, buttons: 0 });
    await sleep(80);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pb.x, y: pb.y, buttons: 0 });
    await sleep(350);

    const panel = await ev(`(() => {
      const el = document.getElementById('pdKnowledge');
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.left + window.scrollX), y: Math.round(b.top + window.scrollY),
        w: Math.round(b.width), h: Math.round(b.height) };
    })()`);
    const r1 = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: panel.x - 8, y: panel.y - 8, width: panel.w + 16, height: panel.h + 16, scale: 1 }
    });
    fs.writeFileSync(path.join(SHOTS, 'projkn-1-' + THEME + '.png'), Buffer.from(r1.result.data, 'base64'));
    console.log('已存图：projkn-1-' + THEME + '.png  (' + panel.w + '×' + panel.h + ')');

    /* ② 新建：默认代入项目 */
    await ev(`document.querySelector('#pdKnowledge [data-action="knowledge-new"]').click()`);
    await sleep(450);
    const r2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'projkn-2-' + THEME + '.png'), Buffer.from(r2.result.data, 'base64'));
    console.log('已存图：projkn-2-' + THEME + '.png（新建表单）');

    /* ③ 编辑已有条目 */
    await ev(`(() => {
      closeModal({ hard: true });
      const rows = Array.from(document.querySelectorAll('#pdKnowledge .kn-mini'));
      const t = rows.find(r => /割接前先看会话同步/.test(r.textContent)) || rows[0];
      t.querySelector('[data-action="knowledge-edit"]').click();
      return true;
    })()`);
    await sleep(450);
    const r3 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'projkn-3-' + THEME + '.png'), Buffer.from(r3.result.data, 'base64'));
    console.log('已存图：projkn-3-' + THEME + '.png（编辑表单）');
  } catch (e) {
    console.error('截图失败：' + (e && e.stack ? e.stack : e));
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
