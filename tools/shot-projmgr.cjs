/* 项目档案 · 按项目经理视图截图：node tools/shot-projmgr.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8931, CDP = 9431;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-projmgr-'));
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
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const info = await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const mk = (id, name, code, company, manager, managerId, phone, status) => ({
        id, name, code, status, color: '#3b63e8', manager, managerId, managerPhone: phone,
        client: Object.assign({ company }, base),
        serviceStart: '2026-01-01', serviceEnd: '2027-01-01',
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      DATA = finalizeData(normalize({
        projects: [
          mk('p1', '广州农商行 ADS 采购项目', 'ED20260301433973', '广州农村商业银行股份有限公司', '陈磊', 'pe1', '138 0000 1122', 'active'),
          mk('p2', '广州农商行维保续签', 'ED20260301312119', '广州农村商业银行股份有限公司', '陈磊', 'pe1', '138 0000 1122', 'active'),
          mk('p3', '南方电网数字 NF 采购', 'ED20250301388489', '南方电网数字电网集团有限公司', '周敏', 'pe2', '139 0000 3344', 'active'),
          mk('p4', '恒安物流等保整改', 'HA-2026-DJBH', '恒安物流有限公司', '赵鹏', 'pe3', '136 0000 5566', 'paused'),
          mk('p5', '临时排查（经理待补）', 'LS-2026-LS', '莲湾中心医院', '', '', '', 'active')
        ],
        people: [
          { id: 'pe1', name: '陈磊', phone: '138 0000 1122', role: '项目经理' },
          { id: 'pe2', name: '周敏', phone: '139 0000 3344', role: '项目经理' },
          { id: 'pe3', name: '赵鹏', phone: '136 0000 5566', role: '项目经理' }
        ],
        plans: [
          { id: 'pl1', projectId: 'p1', date: '2026-12-04', title: '设备上架', status: 'done', createdAt: Date.now() - 86400000 },
          { id: 'pl3', projectId: 'p3', date: '2026-11-28', title: '策略调优', status: 'todo', createdAt: Date.now() - 8 * 86400000 }
        ],
        logs: [
          { id: 'lg1', projectId: 'p1', date: '2026-12-03', kind: 'issue', title: '会话不同步', status: 'open', createdAt: Date.now() - 2 * 86400000, updates: [] },
          { id: 'lg2', projectId: 'p3', date: '2026-12-03', kind: 'todo', title: '补巡检表', status: 'open', createdAt: Date.now() - 2 * 86400000, updates: [] }
        ],
        assets: [
          { id: 'as1', projectId: 'p1', sn: 'SN-001', model: 'ADS-X3', brand: '绿盟', category: 'ADS', stage: 'warranty', licenses: [] }
        ],
        accounts: [],
        tickets: [], attachments: [], knowledge: [], events: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true
      }));
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'manager';
      state.projectKeyword = ''; state.projectStatus = 'all'; state.projectClient = null; state.projectManager = null;
      render();
      const cards = Array.from(document.querySelectorAll('.mgr-card'));
      return { cards: cards.length,
        names: cards.map(c => c.querySelector('.client-text b').textContent),
        counts: cards.map(c => c.querySelectorAll('.client-proj').length),
        box: (() => { const r = cards[0].getBoundingClientRect();
          return { x: Math.max(0, r.left - 4), y: Math.max(0, r.top - 4), width: Math.min(700, r.width + 8), height: r.height + 8 }; })() };
    })()`);
    console.log('经理卡：' + JSON.stringify(info));
    await sleep(400);
    const shot = async (name, clip) => {
      const r = await send('Page.captureScreenshot', Object.assign({ format: 'png' },
        clip ? { clip: Object.assign({ scale: 2 }, clip) } : { captureBeyondViewport: false }));
      fs.writeFileSync(path.join(SHOTS, name + '-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    };
    await shot('projmgr-full');
    await shot('projmgr-card', info.box);
    console.log('已存图：projmgr-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
