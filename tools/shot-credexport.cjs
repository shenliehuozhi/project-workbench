/* 凭据卡片：导出凭据明文清单的入口（未加密 / 已解锁 / 锁定三种样子）+ 确认框
   用法：node tools/shot-credexport.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8913, CDP = 9413;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-credexport-'));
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

    /* 基线：两条账号都有口令，先不开加密 */
    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const mk = (id, sn, ip, user, cred) => ({ id: id, projectId: 'pa', assetId: id, platform: 'ADS',
        accountType: '系统管理员', username: user, credential: cred, credEnc: 0, url: 'https://' + ip,
        role: '系统管理员', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '2026广州农商行ads采购项目', code: 'NS-2026', status: 'active',
          client: Object.assign({ company: '2026广州农商行ads采购项目' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'a1', projectId: 'pa', sn: '26-35-GF-0006', model: 'ADS-NXS-HFC6000', category: 'ADS', ip: '172.168.194.3', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'a2', projectId: 'pa', sn: '26-35-GF-0056', model: 'ADS-NXS-HFC6000', category: 'ADS', ip: '172.168.194.4', stage: 'warranty', stageLog: [], licenses: [] }
        ],
        accounts: [mk('a1', '26-35-GF-0006', '172.168.194.3', 'admin', 'Nsfocus@2026'),
                   mk('a2', '26-35-GF-0056', '172.168.194.4', 'audit', 'Audit#2026')]
      }));
      state.view = 'data'; render();
      return credVaultOn();
    })()`);
    await sleep(600);
    const scrollToCred = `(() => {
      const b = document.querySelector('[data-action="cred-export"]');
      if (!b) return false;
      b.closest('.data-card').scrollIntoView({ block: 'center' });
      return true;
    })()`;
    await ev(scrollToCred);
    await sleep(300);
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'credexport-plain-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：credexport-plain-' + THEME + '.png');

    /* 点导出 → 确认框 */
    const confirmOpen = await ev(`(async () => {
      exportCredentialList();
      await new Promise(r => setTimeout(r, 300));
      return {
        open: !document.getElementById('confirmLayer').hidden,
        title: document.getElementById('confirmTitle').textContent,
        body: document.getElementById('confirmBody').textContent.trim().slice(0, 160)
      };
    })()`);
    console.log(JSON.stringify(confirmOpen));
    await sleep(250);
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'credexport-confirm-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：credexport-confirm-' + THEME + '.png');

    /* 取消掉确认框，改成启用加密：先看锁定态卡片，再看解锁态 */
    await ev(`(async () => {
      document.getElementById('confirmCancel').click();
      const vault = await CredVault.newVault('Passw0rd!23');
      const key = await CredVault.unlock('Passw0rd!23', vault);
      DATA.credVault = vault;
      for (const a of DATA.accounts) {
        if (!a.credential) continue;
        a.credential = await CredVault.encrypt(key, a.credential);
        a.credEnc = 1;
      }
      cred.unlocked = false; cred.key = null; cred.plain = {};
      state.view = 'data'; render();
      return true;
    })()`);
    await sleep(500);
    await ev(scrollToCred);
    await sleep(300);
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'credexport-locked-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：credexport-locked-' + THEME + '.png');

    const unlockedState = await ev(`(async () => {
      const key = await CredVault.unlock('Passw0rd!23', DATA.credVault);
      cred.unlocked = true; cred.key = key; cred.plain = {};
      await credFillPlain();
      state.view = 'data'; render();
      return Object.keys(cred.plain).length;
    })()`);
    console.log('已解密 ' + unlockedState + ' 条');
    await sleep(500);
    await ev(scrollToCred);
    await sleep(300);
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'credexport-unlocked-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：credexport-unlocked-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
