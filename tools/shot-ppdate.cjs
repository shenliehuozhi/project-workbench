/* 项目档案「工作安排进展」表：日期与星期并排展示的截图（开发自用）。
   用法：node tools/shot-ppdate.cjs [light|dark] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-ppdate');
const PORT = 8981, CDP = 8986;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ppdate-shot-'));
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
      '--window-size=1440,1000', 'about:blank'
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
    const shot = async (name, clip) => {
      const opts = { format: 'png', captureBeyondViewport: false };
      if (clip) opts.clip = Object.assign({ scale: 1 }, clip);
      const r = await send('Page.captureScreenshot', opts);
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot');
    await sleep(600);
    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'广发银行WAF替换采购项目', code:'GF-001', manager:'唐绍庆', status:'active', color:COLORS[0], client:{company:'广发银行股份有限公司'} }],
        people: [{ id:'pe1', name:'唐绍庆' }, { id:'pe2', name:'陈磊' }],
        plans: [
          { id:'pl1', projectId:'p1', date:'2026-11-26', period:'allday', title:'1.整理WAF运行报告 2.配合研发排查CPU高问题', status:'doing', staff:['pe1'], caseText:'现场梳理了策略命中情况' },
          { id:'pl2', projectId:'p1', date:'2026-11-25', period:'allday', title:'项目支持', status:'todo', staff:['pe1'] },
          { id:'pl3', projectId:'p1', date:'2026-11-25', period:'evening', title:'1.waf后台替换so文件 2.waf后台部署监控脚本', status:'done', staff:['pe2'], caseText:'业务高峰期 CPU 过高，观察到大致的 0 点到 4 点' },
          { id:'pl4', projectId:'p1', date:'2026-11-22', period:'morning', title:'支持变更 日志易检索', status:'done', staff:['pe2'] },
          { id:'pl5', projectId:'p1', date:'2026-11-21', period:'evening', title:'支持变更 查询相关数据', status:'done', staff:['pe1'] }
        ],
        logs: [], tickets: [], knowledge: [], assets: [], accounts: [],
        batches: [], attachments: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view='projects'; state.selectedProjectId='p1'; state.projectView='detail'; render();
    })()`);
    await sleep(600);
    /* 滚到进展表 */
    const box = await ev(`(() => {
      const w = document.querySelector('.pp-table-wrap');
      if (!w) return null;
      w.scrollIntoView({ block: 'center' });
      const r = w.getBoundingClientRect();
      return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(r.width, 900), height: Math.min(r.height, 420) };
    })()`);
    await sleep(300);
    if (box) await shot('ppdate-1-' + THEME, box);
    else await shot('ppdate-1-' + THEME);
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
