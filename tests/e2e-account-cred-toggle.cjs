/* 账号详情「凭据 · 显示 / 隐藏」 · 回归
   ① 详情弹窗里的凭据默认掩码，按钮写「显示」
   ② 点「显示」→ 弹窗里就地变成明文、按钮写「隐藏」（不用关掉重开）
   ③ 再点回掩码；背后的账号列表同步跟着变
   ④ 加密且锁定时不给「显示」，只给「解锁查看」
   临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-acctcred-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广东顺德农商行 · ADS 采购', code: 'ADS-2026',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广东顺德农村商业银行股份有限公司' } }],
        people: [], plans: [], logs: [], assets: [], tickets: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true,
        accounts: [
          { id: 'c1', projectId: 'p1', assetId: null, platform: 'NIPS', accountType: '系统管理员',
            username: 'admin', credential: 'P@ss-2026', credEnc: 0, status: 'active', expireDate: '' },
          { id: 'c2', projectId: 'p1', assetId: null, platform: 'NIPS-加密', accountType: '系统管理员',
            username: 'root', credential: 'enc:v1:fake', credEnc: 1, status: 'active', expireDate: '' }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.selectedProjectId = 'p1';
      state.credentialShown = {};
      render();
      return true;
    })()`);
    await settle();

    /* ① 打开账号详情：凭据掩码 + 「显示」 */
    const t1 = await ev(`(() => {
      openAccountDetail('c1');
      const cell = document.getElementById('acctCredCell');
      const btn = cell && cell.querySelector('[data-action="toggle-credential"]');
      return {
        cell: !!cell,
        text: cell ? cell.querySelector('.cred-val').textContent : '',
        btn: btn ? btn.textContent.trim() : '',
        modalOpen: !document.getElementById('modalLayer').hidden
      };
    })()`);
    await settle();
    check(t1.cell && t1.modalOpen, '账号详情弹窗打开，凭据格有稳定容器');
    check(/^•+$/.test(t1.text || ''), '默认掩码：' + t1.text);
    check(t1.btn === '显示', '按钮文案为「显示」：' + t1.btn);

    /* ② 点「显示」：弹窗里就地变明文，不关窗 */
    const t2 = await ev(`(() => {
      document.querySelector('#acctCredCell [data-action="toggle-credential"]').click();
      const cell = document.getElementById('acctCredCell');
      const btn = cell.querySelector('[data-action="toggle-credential"]');
      return {
        text: cell.querySelector('.cred-val').textContent,
        btn: btn.textContent.trim(),
        shown: !!state.credentialShown['c1'],
        modalOpen: !document.getElementById('modalLayer').hidden,
        stillDetail: !!document.querySelector('#modal .ref-panel')
      };
    })()`);
    await settle();
    check(t2.text === 'P@ss-2026', '点一次就显示明文：' + t2.text);
    check(t2.btn === '隐藏', '按钮切成「隐藏」：' + t2.btn);
    check(t2.shown && t2.modalOpen && t2.stillDetail, '弹窗没被关掉、详情仍在原位');

    /* ③ 再点回掩码；背后列表同步 */
    const t3 = await ev(`(() => {
      document.querySelector('#acctCredCell [data-action="toggle-credential"]').click();
      const cell = document.getElementById('acctCredCell');
      const rowCell = document.querySelector('#assetTableWrap .cred-val');
      return {
        text: cell.querySelector('.cred-val').textContent,
        btn: cell.querySelector('[data-action="toggle-credential"]').textContent.trim(),
        rowText: rowCell ? rowCell.textContent : '(无行)',
        shown: !!state.credentialShown['c1']
      };
    })()`);
    await settle();
    check(/^•+$/.test(t3.text || ''), '再点一次回到掩码：' + t3.text);
    check(t3.btn === '显示' && !t3.shown, '按钮与状态都回到初始：' + t3.btn);
    check(/^•+$/.test(t3.rowText || ''), '背后的账号列表同步为掩码：' + t3.rowText);

    /* ④ 加密且锁定：不给「显示」，只给解锁 */
    const t4 = await ev(`(() => {
      closeModal({ hard: true });
      /* 加密保险库打开后才会有「锁定」态；这里只造状态，不做真解密 */
      DATA.credVault = { enabled: true, salt: 'x', iter: 1 };
      cred.unlocked = false; cred.key = null; cred.plain = {};
      openAccountDetail('c2');
      const cell = document.getElementById('acctCredCell');
      return {
        text: cell.textContent.trim(),
        toggle: !!cell.querySelector('[data-action="toggle-credential"]'),
        unlock: !!cell.querySelector('[data-action="cred-unlock-from"]')
      };
    })()`);
    await settle();
    check(/已加密/.test(t4.text), '加密锁定显示「已加密」标签：' + t4.text);
    check(!t4.toggle && t4.unlock, '锁定时不出现「显示」，改为解锁入口');

    console.log('\n' + (fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR ' + (e && e.message || e));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
