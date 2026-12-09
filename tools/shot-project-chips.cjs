/* 项目列表去掉统计/筛选/复制按钮 + 详情页 chips 弹窗截图（开发自用）。
   用法：node tools/shot-project-chips.cjs [light|dark] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-project-chips');
const PORT = 8971, CDP = 8976;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projchips-shot-'));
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
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot');
    await sleep(600);
    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      DATA = finalizeData(normalize({
        projects: [
          { id:'p1', name:'广发银行WAF替换采购项目', code:'GF-001', manager:'唐绍庆', status:'active', color:COLORS[0], client:{company:'广发银行股份有限公司'} },
          { id:'p2', name:'星海巡检项目', code:'XH-002', manager:'陈磊', status:'done', color:COLORS[1], client:{company:'星海集团'} }
        ],
        people:[{id:'pe1',name:'唐绍庆'},{id:'pe2',name:'陈磊'}],
        plans:[{id:'pl1',projectId:'p1',date:'2026-11-18',period:'morning',title:'联调',status:'todo'}],
        logs:[
          {id:'i1',projectId:'p1',kind:'issue',title:'接口报错排查',status:'open',date:'2026-11-18'},
          {id:'i2',projectId:'p1',kind:'issue',title:'已修复的旧问题',status:'resolved',date:'2026-11-10'},
          {id:'t1',projectId:'p1',kind:'todo',title:'备份配置',status:'open',date:'2026-11-18'},
          {id:'m1',projectId:'p1',kind:'note',title:'备忘一条',status:'open',date:'2026-11-18'}
        ],
        tickets:[{id:'tk1',projectId:'p1',no:'T-1',title:'厂商支持单',status:'open',vendor:'某厂商'}],
        knowledge:[{id:'k1',projectId:'p1',title:'排障手册',category:'case',updatedAt:100}],
        assets:[{id:'a1',projectId:'p1',model:'WAF-100',sn:'SN1',warrantyEnd:'2026-11-20'}],
        accounts:[], batches:[], attachments:[], events:[], templates:[], templatesSeeded:true
      }));
      state.view='projects'; state.projectView='table'; render();
    })()`);
    await sleep(500);
    await shot('chips-1-list-' + THEME);
    await ev(`state.selectedProjectId='p1'; state.projectView='detail'; render()`);
    await sleep(500);
    await shot('chips-2-detail-' + THEME);
    await ev(`document.querySelector('.detail-chips [data-kind="issue"]').click()`);
    await sleep(400);
    await shot('chips-3-issue-modal-' + THEME);
    await ev(`closeModal(); document.querySelector('.detail-chips [data-kind="people"]').click()`);
    await sleep(400);
    await shot('chips-4-people-modal-' + THEME);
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
