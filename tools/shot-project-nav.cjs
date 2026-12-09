/* 项目档案详情页版块导航截图（开发自用）。
   用法：node tools/shot-project-nav.cjs [light|dark] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-pdnav');
const PORT = 8985, CDP = 8990;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pdnav-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/api/health')).status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
      '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot');
    await sleep(600);
    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const plans = [];
      for (let i = 0; i < 16; i++) {
        const d = new Date(2026, 9, 1 + i);
        plans.push({ id: 'a' + i, projectId: 'p1', date: d.toISOString().slice(0, 10),
          period: ['morning','afternoon','evening','allday'][i % 4],
          title: '第 ' + (i + 1) + ' 天现场工作内容', status: i % 2 ? 'done' : 'todo',
          staffIds: ['pe1'], caseNote: i % 3 ? '现场情况：客户配合完成变更' : '', leftover: '', createdAt: i });
      }
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'2026广州农商行ads采购项目433973', code:'ED20260301433973', manager:'徐子君', managerId:'pe1',
          status:'active', color:COLORS[0], startDate:'2026-09-01', dueDate:'2026-12-31',
          client:{ company:'广州农村商业银行股份有限公司', contact:'徐子君', phone:'138 0000 0000' },
          note:'实施人员：徐子君(Mangmang)、唐绍庆、彭泽覃',
          guides:[{ id:'g1', kind:'must', text:'进场前先确认客户网络组值班人', createdAt:1 }] }],
        people: [{ id:'pe1', name:'徐子君', role:'项目经理' }, { id:'pe2', name:'唐绍庆' }, { id:'pe3', name:'彭泽覃' }],
        plans,
        logs: [{ id:'l1', projectId:'p1', kind:'issue', title:'策略下发失败', status:'open', date:'2026-11-20', createdAt:1 },
               { id:'l2', projectId:'p1', kind:'todo', title:'补一份割接方案', status:'open', date:'2026-11-21', createdAt:2 }],
        tickets: [], knowledge: [{ id:'k1', projectId:'p1', title:'ADS/NTA/ADBOS通信策略', category:'case', updatedAt:100 }],
        assets: [{ id:'s1', projectId:'p1', model:'ADS3-X3', sn:'SN1', brand:'绿盟', warrantyEnd:'2027-01-01' }],
        accounts: [{ id:'c1', projectId:'p1', assetId:'s1', platform:'ADS 平台', username:'admin', status:'active' }],
        batches: [], attachments: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view='projects'; state.selectedProjectId='p1'; state.projectView='detail'; render();
    })()`);
    await sleep(700);
    await shot('nav-1-top-' + THEME);
    await ev(`document.querySelector('.pd-nav-item[data-target="projectProgressCard"]').click()`);
    await sleep(1000);
    await shot('nav-2-jump-plan-' + THEME);
    await ev(`document.querySelector('.pd-nav-item[data-target="pdMembers"]').click()`);
    await sleep(1000);
    await shot('nav-3-jump-members-' + THEME);
    /* 事项/设备两张卡底部那行小链接（归档 · 支持单 · 全部事项 / 到期 · 资产台账） */
    await ev(`document.querySelector('.pd-nav-item[data-target="pdIssues"]').click()`);
    await sleep(900);
    await ev(`(() => { const c = document.getElementById('content'); c.scrollTo({ top: c.scrollTop + 230, behavior: 'auto' }); })()`);
    await sleep(400);
    await shot('nav-4-issues-' + THEME);
  } catch (e) {
    console.error('截图失败：', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
