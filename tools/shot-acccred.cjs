/* 凭据列：有口令 → 掩码 + 显示；没口令 → 「补凭据」按钮（点开直接填）
   用法：node tools/shot-acccred.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8911, CDP = 9411;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-acccred-'));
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

    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const mk = (id, sn, ip, user, cred, role) => ({ id: id, projectId: 'pa', assetId: id, platform: 'ADS',
        accountType: '系统管理员', username: user, credential: cred, credEnc: 0, url: 'https://' + ip,
        role: role || '', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '2026广州农商行ads采购项目', code: 'NS-2026', status: 'active',
          client: Object.assign({ company: '2026广州农商行ads采购项目' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'a1', projectId: 'pa', sn: '26-35-GF-0006', model: 'ADS-NXS-HFC6000', category: 'ADS', ip: '172.168.194.3', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'a2', projectId: 'pa', sn: '26-35-GF-0056', model: 'ADS-NXS-HFC6000', category: 'ADS', ip: '172.168.194.4', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'a3', projectId: 'pa', sn: '26-38-00-1640', model: 'UTSNXI-VM100C', category: 'UTS-NDR', ip: '172.19.2.19', stage: 'warranty', stageLog: [], licenses: [] }
        ],
        accounts: [
          mk('a1', '26-35-GF-0006', '172.168.194.3', 'admin', 'Nsfocus@2026', '系统管理员'),
          mk('a2', '26-35-GF-0056', '172.168.194.4', 'admin', '', '系统管理员'),
          mk('a3', '26-38-00-1640', '172.19.2.19', 'admin', '', '')
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      return true;
    })()`);
    await sleep(300);
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'acccred-list-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：acccred-list-' + THEME + '.png');

    const clicked = await ev(`(async () => {
      document.querySelector('[data-action="add-credential"]').click();
      await new Promise(r => setTimeout(r, 320));
      return { open: !document.getElementById('modalLayer').hidden,
        focus: (document.activeElement && document.activeElement.name) || '' };
    })()`);
    console.log(JSON.stringify(clicked));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'acccred-open-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：acccred-open-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
