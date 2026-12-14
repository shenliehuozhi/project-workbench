/* 待办列表列合并与排序：确认「项目 · 待办」一列不挤，且最新那条不再沉底
   用法：node tools/shot-todolist-cols.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8914, CDP = 9414;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-todocols-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    /* 演示数据：l4 最新、没填截止日——改之前会沉到最底，改之后应在无日期组最上面 */
    const seeded = await ev(`(async () => {
      const now = Date.now();
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p-demo1', name: '演示项目甲（华南区网络改造）', code: 'DEMO-001', status: 'active' },
          { id: 'p-demo2', name: '演示项目乙（数据中心扩容）', code: 'DEMO-002', status: 'active' },
          /* 超长项目名：用来确认胶囊自己省略，不会把标题挤换行 */
          { id: 'p-demo3', name: '2026 演示项目丙（跨省多点位安全设备替换与策略迁移）', code: 'DEMO-003', status: 'active' }
        ],
        /* 已排期块：一条待办挂到今天上午的安排上，用来确认项目名可点、行不被撑高 */
        plans: [{ id: 'pl1', projectId: 'p-demo1', date: todayKey(), title: '现场策略下发与回滚验证',
          status: 'todo', period: 'morning', staff: '', staffIds: [] }],
        logs: [
          { id: 'l1', kind: 'todo', title: '按模板批量下发防护策略并核对生效情况', projectId: 'p-demo1',
            date: '2026-12-18', dueDate: '2026-12-18', status: 'open', createdAt: now - 86400000 * 6, updates: [] },
          { id: 'l2', kind: 'todo', title: '整理季度巡检报告并外发', projectId: 'p-demo2',
            date: '2026-12-10', dueDate: '', status: 'open', createdAt: now - 86400000 * 3, updates: [] },
          { id: 'l3', kind: 'todo', title: '确认设备许可到期时间', projectId: '',
            date: '2026-12-11', dueDate: '', status: 'open', createdAt: now - 86400000 * 2, updates: [] },
          { id: 'l4', kind: 'todo', title: '跟进部署进度并同步现场负责人', projectId: 'p-demo1',
            date: '', dueDate: '', status: 'open', createdAt: now - 3600000, updates: [] },
          { id: 'l5', kind: 'todo', title: '整理策略迁移清单与回退方案', projectId: 'p-demo3',
            date: '2026-12-22', dueDate: '2026-12-22', status: 'open', createdAt: now - 7200000, updates: [] },
          { id: 'l6', kind: 'todo', title: '等现场确认后提交验收单', projectId: 'p-demo1',
            date: '', dueDate: '', status: 'open', planIds: ['pl1'], createdAt: now - 1800000, updates: [] }
        ]
      }));
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      render();
      await new Promise(r => setTimeout(r, 300));
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      return rows.map(tr => {
        const proj = tr.querySelector('.td-proj');
        const name = proj && proj.querySelector('.td-proj-name');
        const link = tr.querySelector('.issue-link');
        return {
          proj: proj ? proj.textContent : '',
          title: link ? link.textContent : '',
          /* 胶囊是 button，省略发生在里层 .td-proj-name */
          clipped: name ? name.scrollWidth > name.clientWidth + 1 : false
        };
      });
    })()`);
    console.log('渲染顺序：');
    seeded.forEach((r, i) => console.log('  ' + (i + 1) + '. [' + r.proj + '] · ' + r.title + (r.clipped ? '  (项目名省略)' : '')));

    const box = await ev(`(() => {
      const t = document.querySelector('.issue-table');
      const c = t && t.closest('.card');
      const r = (c || t || document.body).getBoundingClientRect();
      return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height, cols: document.querySelectorAll('.issue-table thead th').length };
    })()`);
    console.log('表格尺寸：' + JSON.stringify(box));

    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'todo-list-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：todo-list-' + THEME + '.png');

    const scrollY = await ev('window.scrollY');
    const clip = {
      x: Math.max(0, box.x - 6), y: Math.max(0, box.y - scrollY - 6),
      width: Math.min(box.width + 12, 1572), height: Math.min(box.height + 12, 900), scale: 1
    };
    r = await send('Page.captureScreenshot', { format: 'png', clip: clip });
    fs.writeFileSync(path.join(SHOTS, 'todo-list-table-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：todo-list-table-' + THEME + '.png');

    /* 已排期块：项目名现在是可点文字，确认没被撑成胶囊、行不换高 */
    const sbox = await ev(`(() => {
      const el = document.querySelector('.sched-box');
      return el ? { n: document.querySelectorAll('.sched-row').length,
        btn: Array.from(document.querySelectorAll('.sched-proj')).map(b => b.tagName + ':' + b.textContent.trim()),
        w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) } : null;
    })()`);
    if (sbox) {
      const r2 = await send('Page.captureScreenshot', { format: 'png', clip: {
        x: Math.max(0, box.x - 6), y: Math.max(0, (await ev('document.querySelector(\'.sched-box\').getBoundingClientRect().top + window.scrollY')) - 6),
        width: Math.min(sbox.w + 12, 1572), height: sbox.h + 12, scale: 1 } });
      fs.writeFileSync(path.join(SHOTS, 'todo-sched-' + THEME + '.png'), Buffer.from(r2.result.data, 'base64'));
      console.log('已存图：todo-sched-' + THEME + '.png（行 ' + sbox.n + '，项目名 ' + JSON.stringify(sbox.btn) + '）');
    }

    /* 看板：待办卡片的项目胶囊（应带项目色） */
    await ev(`(async () => { state.todoView = 'board'; render(); await new Promise(r => setTimeout(r, 300)); })()`);
    const bbox = await ev(`(() => {
      const el = document.querySelector('.todo-board');
      const r = el.getBoundingClientRect();
      const pill = el.querySelector('.ik-proj');
      return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height,
        tag: pill ? pill.tagName : '', pc: pill ? pill.style.getPropertyValue('--pc').trim() : '',
        text: pill ? pill.textContent.trim() : '' };
    })()`);
    const r3 = await send('Page.captureScreenshot', { format: 'png', clip: {
      x: Math.max(0, bbox.x - 6), y: Math.max(0, bbox.y - scrollY - 6),
      width: Math.min(bbox.width + 12, 1572), height: Math.min(bbox.height + 12, 900), scale: 1 } });
    fs.writeFileSync(path.join(SHOTS, 'todo-board-' + THEME + '.png'), Buffer.from(r3.result.data, 'base64'));
    console.log('已存图：todo-board-' + THEME + '.png（胶囊 ' + bbox.tag + ' ' + bbox.text + ' ' + bbox.pc + '）');
    await ev(`(() => { state.todoView = 'list'; render(); })()`);
    await sleep(250);

    /* 胶囊悬停：确认「可点」看得出来（底色加深 + 图标提亮），不是死标签 */
    const pill = await ev(`(() => {
      const el = document.querySelector('.issue-table tbody tr .td-proj.is-proj');
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2),
        bx: r.x, by: r.y + window.scrollY, bw: r.width, bh: r.height, cursor: getComputedStyle(el).cursor };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pill.x, y: pill.y, button: 'none' });
    await sleep(320);
    r = await send('Page.captureScreenshot', { format: 'png', clip: {
      x: Math.max(0, pill.bx - 40), y: Math.max(0, pill.by - scrollY - 10), width: Math.min(pill.bw + 90, 900), height: pill.bh + 20, scale: 2 } });
    fs.writeFileSync(path.join(SHOTS, 'todo-proj-hover-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：todo-proj-hover-' + THEME + '.png（cursor=' + pill.cursor + '）');

    /* 点胶囊：只读档案弹窗叠在列表上 */
    await ev(`(() => { const el = document.querySelector('.issue-table tbody tr .td-proj.is-proj'); el.click(); })()`);
    await sleep(450);
    const mbox = await ev(`(() => {
      const m = document.getElementById('modal');
      const r = m.getBoundingClientRect();
      return { title: (m.querySelector('.modal-title') || {}).textContent || '',
        x: r.x, y: r.y, width: r.width, height: r.height, sub: (m.querySelector('.modal-sub') || {}).textContent || '' };
    })()`);
    r = await send('Page.captureScreenshot', { format: 'png', clip: {
      x: Math.max(0, mbox.x - 8), y: Math.max(0, mbox.y - 8),
      width: Math.min(mbox.width + 16, 1572), height: Math.min(mbox.height + 16, 940), scale: 1 } });
    fs.writeFileSync(path.join(SHOTS, 'todo-proj-peek-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：todo-proj-peek-' + THEME + '.png（' + mbox.title + '）');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
