/* 项目档案「客户人员」直显 + 表单客户人员块截图（开发自用）。
   用法：node tools/shot-projpeople.cjs [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-projpeople');
const PORT = 8959, CDP = 8963;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projpeople-shot-'));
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
      '--window-size=1440,1100', 'about:blank'], { stdio: 'ignore' });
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
      DATA.people = [
        makePerson({ name: '陈志强', type: 'customer', company: '广州期货交易所股份有限公司', role: '信息中心主管',
          phone: '138 0013 8891', email: 'chenzq@gzfe.com.cn' }),
        makePerson({ name: '黄敏', type: 'customer', company: '广州期货交易所股份有限公司', role: '客户方 IT',
          phone: '138 0021 5566', email: 'huangmin@gzfe.com.cn' }),
        makePerson({ name: '李工', type: 'customer', company: '广州期货交易所股份有限公司', role: '运维主管',
          phone: '139 8899 0011', email: '' })
      ];
      DATA.projects = [{
        id: 'p1', name: '2024广期所抗DDoS项目', code: 'ED2024031325334', status: 'done',
        color: '#3b63e8', manager: '梁景辉', managerPhone: '13556150211',
        client: { company: '广州期货交易所股份有限公司', contact: '', phone: '', email: '', address: '' },
        startDate: '', dueDate: '', serviceStart: '2024-12-17', serviceEnd: '2030-03-19', note: ''
      }];
      DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = [];
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      render();
      return 1;
    })()`);
    await sleep(600);
    console.log('PEOPLE', JSON.stringify(await ev(`Array.from(document.querySelectorAll('.info-people .info-person')).map(n => n.textContent.replace(/\\s+/g,' ').trim())`)));
    const box = await ev(`(() => { const el = document.querySelector('.info-grid') || document.querySelector('.info-people'); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - 20), y: Math.max(0, r.y - 20), width: Math.min(1440, r.width + 40), height: Math.min(1000, r.height + 40) }; })()`);
    await shot('detail-' + THEME, box);
    await shot('detail-full-' + THEME, { x: 0, y: 0, width: 1440, height: 1100 });

    await ev(`openProjectModal('p1')`);
    await sleep(700);
    console.log('FORM', JSON.stringify(await ev(`({
      hasContactSelect: !!document.querySelector('#formProject [data-contact-select]'),
      hasPhone: !!document.querySelector('#formProject [name="phone"]'),
      hasEmail: !!document.querySelector('#formProject [name="email"]'),
      people: Array.from(document.querySelectorAll('#formProject .form-client-people .info-person')).map(n => n.textContent.replace(/\\s+/g,' ').trim())
    })`)));
    const fb = await ev(`(() => { const el = document.querySelector('#formProject [data-client-people]'); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - 260), y: Math.max(0, r.y - 26), width: Math.min(1100, r.width + 300), height: Math.min(700, r.height + 80) }; })()`);
    await shot('form-' + THEME, fb);
  } catch (e) {
    console.error('ERR', e && e.message);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
  }
})();
