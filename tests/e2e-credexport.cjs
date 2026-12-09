/* 凭据明文清单导出
 * 1) 未启用加密：点导出 → 二次确认 → 表里就是明文口令
 * 2) 启用加密且锁定：点导出先弹解锁，不会空白导出；解锁后自动接着导出
 * 3) 口令错误：停在解锁框，不产生文件
 * 4) 已解锁：直接导出，不再弹解锁
 * 5) 未存凭据的行在表里写「（未存凭据）」，不是空字符串
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8857, CDP = 9389;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-credexport-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1584,1000', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1200));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 基线：3 条账号，其中 1 条没凭据；把导出函数换成捕获器，避免真的落盘 */
    await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      document.getElementById('confirmLayer').hidden = true;
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '视源ADS项目', code: 'SY-ADS', status: 'active',
          client: { company: '视源', contact: '', phone: '', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'd1', projectId: 'pa', sn: '26-WS-GB-88013', model: 'ADS-M', category: 'ADS', ip: '100.95.184.3', stage: 'warranty', stageLog: [], licenses: [] }
        ],
        accounts: [
          { id: 'a1', projectId: 'pa', assetId: 'd1', platform: 'ADS', accountType: '系统管理员', username: 'admin',
            credential: 'Nsfocus@2026', credEnc: 0, url: 'https://100.95.184.3', role: '系统管理员', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' },
          { id: 'a2', projectId: 'pa', assetId: 'd1', platform: 'ADS', accountType: '审计员', username: 'audit',
            credential: 'Audit#2026', credEnc: 0, url: '', role: '审计员', status: 'active', expireDate: '2027-01-01', owner: '', ownerId: '', note: '只读' },
          { id: 'a3', projectId: 'pa', assetId: null, platform: 'WS', accountType: '系统管理员', username: 'nobody',
            credential: '', credEnc: 0, url: '', role: '', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' }
        ]
      }));
      window.__cap = null;
      window.exportTableXlsx = function (fileBase, sheetName, heads, rows) {
        window.__cap = { fileBase, sheetName, heads, rows };
      };
      state.view = 'data'; render();
      return { vault: credVaultOn(), accounts: DATA.accounts.length };
    })()`);

    /* ---------- 1. 未开加密：确认后导出明文 ---------- */
    const plain = await ev(`(async () => {
      exportCredentialList();
      await new Promise(r => setTimeout(r, 300));
      const open = !document.getElementById('confirmLayer').hidden;
      const title = document.getElementById('confirmTitle').textContent;
      const body = document.getElementById('confirmBody').textContent;
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 500));
      return { open, title, body, cap: window.__cap };
    })()`);
    check(plain.open, '点导出先弹二次确认，不会直接落一份明文文件');
    check(/明文/.test(plain.title) && /明文/.test(plain.body), '确认框写明这是明文清单：' + plain.title);
    check(!!plain.cap, '确认后调用了导出（捕获到表数据）');
    const heads = plain.cap ? plain.cap.heads : [];
    check(heads.indexOf('凭据（明文）') >= 0, '表头有「凭据（明文）」列');
    const byUser = {};
    (plain.cap ? plain.cap.rows : []).forEach(r => { byUser[r[2]] = r; });
    check(byUser.admin && byUser.admin[3] === 'Nsfocus@2026', 'admin 的口令按明文进表：' + (byUser.admin || [])[3]);
    check(byUser.audit && byUser.audit[3] === 'Audit#2026', 'audit 的口令按明文进表');
    check(byUser.nobody && byUser.nobody[3] === '（未存凭据）', '没存凭据的行写「（未存凭据）」，不是空白');
    check(byUser.admin && byUser.admin[9] === '26-WS-GB-88013' && byUser.admin[10] === '100.95.184.3',
      '表里带上关联设备 SN 与 IP，换机核对时不用再翻资产台账');

    /* ---------- 2. 开加密 + 锁定：先解锁，解锁后自动接着导出 ---------- */
    const locked = await ev(`(async () => {
      const vault = await CredVault.newVault('Passw0rd!23');
      const key = await CredVault.unlock('Passw0rd!23', vault);
      DATA.credVault = vault;
      for (const a of DATA.accounts) {
        if (!a.credential) continue;
        a.credential = await CredVault.encrypt(key, a.credential);
        a.credEnc = 1;
      }
      cred.unlocked = false; cred.key = null; cred.plain = {};
      window.__cap = null;
      state.view = 'data'; render();
      await exportCredentialList();
      return {
        encs: DATA.accounts.map(a => a.credEnc),
        unlockOpen: !!document.getElementById('formCredUnlock'),
        confirmOpen: !document.getElementById('confirmLayer').hidden,
        cap: window.__cap
      };
    })()`);
    check(locked.encs.filter(x => x === 1).length === 2, '两条凭据已加密（a3 本来就没凭据）');
    check(locked.unlockOpen, '锁定状态下点导出，先弹解锁框');
    check(!locked.confirmOpen && !locked.cap, '解锁前不会导出空白清单');

    /* 口令错了：停在解锁框、给提示、不导出 */
    const wrong = await ev(`(async () => {
      const f = document.getElementById('formCredUnlock');
      f.querySelector('[name="pass"]').value = 'wrong-pass';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      return {
        unlockOpen: !!document.getElementById('formCredUnlock'),
        hint: (document.getElementById('credUnlockHint') || {}).textContent || '',
        cap: window.__cap,
        locked: credLocked()
      };
    })()`);
    check(wrong.unlockOpen && wrong.locked, '口令错误时保持锁定，解锁框不关');
    check(/不对|不正确/.test(wrong.hint), '口令错误有明确提示：' + wrong.hint.trim());
    check(!wrong.cap, '口令错误不会产出文件');

    /* 口令对了：解锁 → 自动弹确认 → 确认后导出明文 */
    const unlocked = await ev(`(async () => {
      const f = document.getElementById('formCredUnlock');
      f.querySelector('[name="pass"]').value = 'Passw0rd!23';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 800));
      const confirmOpen = !document.getElementById('confirmLayer').hidden;
      if (confirmOpen) {
        document.getElementById('confirmOk').click();
        await new Promise(r => setTimeout(r, 500));
      }
      const cap = window.__cap;
      const byUser = {};
      (cap ? cap.rows : []).forEach(r => { byUser[r[2]] = r; });
      return { confirmOpen, unlocked: cred.unlocked, cap, adminCred: (byUser.admin || [])[3], stored: DATA.accounts[0].credential };
    })()`);
    check(unlocked.confirmOpen, '解锁成功后自动接着弹导出确认，不用再点一次按钮');
    check(!!unlocked.cap && unlocked.adminCred === 'Nsfocus@2026', '加密数据导出的仍是原始明文：' + unlocked.adminCred);
    check(/^enc:v1:/.test(String(unlocked.stored)), '库里存的依然是密文（导出没有写回明文）');

    /* ---------- 3. 已解锁：点导出不再弹解锁，直接确认 ---------- */
    const again = await ev(`(async () => {
      window.__cap = null;
      exportCredentialList();
      await new Promise(r => setTimeout(r, 300));
      const unlockOpen = !!document.getElementById('formCredUnlock');
      const confirmOpen = !document.getElementById('confirmLayer').hidden;
      document.getElementById('confirmCancel').click();
      await new Promise(r => setTimeout(r, 300));
      return { unlockOpen, confirmOpen, cap: window.__cap };
    })()`);
    check(!again.unlockOpen && again.confirmOpen, '已解锁时不再弹解锁，直接进入确认');
    check(!again.cap, '取消确认后不导出任何文件');

    console.log('\n凭据明文清单导出：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
