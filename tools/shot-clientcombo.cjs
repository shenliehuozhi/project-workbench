/* 项目表单 · 客户名称下拉截图（开发自用）：确认下拉排版、项目数、当前项标记与深浅色。
   用法：node tools/shot-clientcombo.cjs [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-clientcombo');
const PORT = 8956, CDP = 8957;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-clientcombo-shot-'));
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
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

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
    await waitFor(async () => {
      try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; }
    }, 'boot');
    await sleep(700);

    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const mk = (id, name, code, company) => ({
        id, name, code, status: 'active', color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company, contact: '陈志强', phone: '020-3888 1234', email: '', address: '' },
        startDate: '2026-06-01', dueDate: '2026-12-31', note: ''
      });
      DATA.projects = [
        mk('p1', '核心区防火墙替换', 'GZNS-2601', '广州农商银行'),
        mk('p2', '数据迁移二期', 'GZNS-2604', '广州农商银行'),
        mk('p3', '远程接入改造', 'GZNS-2588', '广州农商银行'),
        mk('p4', '安全设备采购', 'LWYY-2602', '莲湾中心医院'),
        mk('p5', 'PACS 区加固', 'LWYY-2605', '莲湾中心医院'),
        mk('p6', '网络建设', 'SH-0032', '松山湖材料实验室'),
        mk('p7', '南沙港机房割接', 'NS-0011', '南沙港务集团'),
        mk('p8', '临时排查', '', '')
      ];
      state.view = 'projects'; state.projectView = 'table'; render();
      openProjectModal();
      return 1;
    })()`);
    await sleep(700);
    /* 把客户名称滚到视野中间，再点开下拉 */
    await ev(`(() => {
      const i = document.querySelector('[data-client-input]');
      i.scrollIntoView({ block: 'center' });
      return 1;
    })()`);
    await sleep(350);
    await ev(`document.querySelector('[data-client-toggle]').click()`);
    await sleep(400);
    console.log('PANEL', JSON.stringify(await ev(`(() => {
      const p = document.querySelector('[data-client-panel]');
      const r = p.getBoundingClientRect(), i = document.querySelector('[data-client-input]').getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left),
        width: Math.round(r.width), inputTop: Math.round(i.top), inputBottom: Math.round(i.bottom),
        opts: Array.from(p.querySelectorAll('.client-opt')).map(o => (o.querySelector('.co-name') || {}).textContent) };
    })()`)));
    await shot('combo-' + THEME, { x: 0, y: 0, width: 1440, height: 1000 });

    /* 上方的状态：编辑已有项目，标出「当前」 */
    await ev(`(() => { closeModal(); openProjectModal('p1'); return 1; })()`);
    await sleep(600);
    await ev(`(() => { const i = document.querySelector('[data-client-input]');
      i.scrollIntoView({ block: 'center' }); return 1; })()`);
    await sleep(300);
    await ev(`document.querySelector('[data-client-toggle]').click()`);
    await sleep(400);
    await shot('combo-' + THEME + '-edit', { x: 0, y: 0, width: 1440, height: 1000 });

    for (const w of [430]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: true });
      await sleep(450);
      await ev(`(() => { const i = document.querySelector('[data-client-input]');
        if (i) i.scrollIntoView({ block: 'center' }); return 1; })()`);
      await sleep(250);
      await ev(`(() => { const b = document.querySelector('[data-client-toggle]'); if (b) b.click(); return 1; })()`);
      await sleep(400);
      await shot('combo-width-' + w, { x: 0, y: 0, width: w, height: 900 });
    }
    await send('Emulation.clearDeviceMetricsOverride');
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    process.exit(0);
  }
})();
