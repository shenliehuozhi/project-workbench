/* 批量录入账号：口令有没有落库 + 空凭据的一键补录
 * 1) 没开凭据加密时，批量录入填的口令按明文存本机（以前被静默丢掉，列表全是「—」）
 * 2) 列表里凭据为空时不是死「—」，而是「补凭据」按钮
 * 3) 点「补凭据」直接开编辑表单，光标落在凭据框
 * 4) 有凭据的账号仍然掩码显示，不泄露
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8847, CDP = 9379;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-acccred-'));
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

    await ev(`(() => {
      localStorage.removeItem('wbTableDraft:accbatch');
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '视源ADS项目', code: 'SY-ADS', status: 'active',
          client: { company: '视源', contact: '', phone: '', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'd1', projectId: 'pa', sn: '26-WS-GB-88013', model: 'ADS-M', category: 'ADS', ip: '100.95.184.3', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'd2', projectId: 'pa', sn: '26-GP-GF-0007', model: 'ADS-M', category: 'ADS', ip: '100.95.184.4', stage: 'warranty', stageLog: [], licenses: [] }
        ],
        accounts: []
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      return { vault: credVaultOn(), accounts: DATA.accounts.length };
    })()`);

    /* ---------- 1. 未开加密：批量录入的口令要明文落库 ---------- */
    const save = await ev(`(async () => {
      openAccountBatchModal('pa');
      const put = (field, v) => document.querySelectorAll('[data-accbatch-field="' + field + '"]').forEach(el => {
        el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      put('username', 'admin');
      put('credential', 'Nsfocus@2026');
      accBatchSyncRowsFromDom();
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 900));
      return {
        before, after: DATA.accounts.length,
        creds: DATA.accounts.map(a => a.credential),
        encs: DATA.accounts.map(a => a.credEnc),
        tab: state.assetTab,
        toast: ((document.getElementById('toast') || {}).textContent || '').replace(/\\s+/g, ' ').trim()
      };
    })()`);
    check(save.after === save.before + 2, '两条账号录进去了（' + save.after + '）');
    check(save.creds.every(x => x === 'Nsfocus@2026'), '未开加密：批量录入填的口令按明文保存，不再被丢掉：' + JSON.stringify(save.creds));
    check(save.encs.every(x => x === 0), '明文状态下 credEnc 保持 0（没冒充加密）');
    check(!/口令/.test(save.toast) || /已批量录入/.test(save.toast), '提示里没有误报「口令没保存」：' + save.toast);

    /* ---------- 2. 列表：有凭据的掩码显示，空的给「补凭据」 ---------- */
    const list = await ev(`(() => {
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      /* 再塞一条没有凭据的账号，模拟历史数据 / 导入的行 */
      DATA.accounts.push({ id: 'nocred', projectId: 'pa', assetId: 'd1', platform: 'ADS', accountType: '系统管理员',
        username: 'audit', credential: '', credEnc: 0, url: '', role: '', status: 'active', expireDate: '',
        owner: '', ownerId: '', note: '' });
      render();
      const cells = Array.from(document.querySelectorAll('.asset-table tbody tr')).map(tr => {
        const tds = tr.querySelectorAll('td');
        return tds.length > 3 ? tds[3].textContent.trim().slice(0, 12) : '';
      });
      return {
        masked: document.querySelectorAll('.cred-val').length,
        addBtns: document.querySelectorAll('[data-action="add-credential"]').length,
        cells
      };
    })()`);
    check(list.masked === 2, '有凭据的两行仍然掩码显示（不露明文）：' + list.masked);
    check(list.addBtns === 1, '没凭据的那一行给「补凭据」按钮，不是死「—」');

    /* ---------- 3. 点「补凭据」：开表单、光标落在凭据框 ---------- */
    const fill = await ev(`(async () => {
      document.querySelector('[data-action="add-credential"]').click();
      await new Promise(r => setTimeout(r, 260));
      const inp = document.querySelector('#formAccount [name="credential"]');
      return {
        open: !document.getElementById('modalLayer').hidden,
        focused: document.activeElement === inp,
        disabled: inp ? inp.disabled : null,
        locked: credVaultOn() && credLocked()
      };
    })()`);
    check(fill.open, '点「补凭据」直接打开这条账号的编辑表单');
    check(fill.disabled === false && fill.focused, '光标落在凭据框上，直接就能敲口令');

    /* ---------- 4. 保存后凭据进库 ---------- */
    const typed = await ev(`(async () => {
      const inp = document.querySelector('#formAccount [name="credential"]');
      inp.value = 'Abc@12345';
      document.getElementById('formAccount').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      const a = DATA.accounts.find(x => x.id === 'nocred');
      return { cred: a ? a.credential : null, enc: a ? a.credEnc : null,
        masked: document.querySelectorAll('.cred-val').length,
        add: document.querySelectorAll('[data-action="add-credential"]').length };
    })()`);
    check(typed.cred === 'Abc@12345' && typed.enc === 0, '补的口令存进了这条账号（明文，未开加密）');
    check(typed.masked === 3 && typed.add === 0, '补完以后列表变成掩码显示，「补凭据」按钮消失');

    console.log('\n账号凭据落库 + 一键补录：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
