/* 「提示已存在，其实这台设备没有」回归
 * 去重键从「项目 + 平台 + 账号」改成「设备 + 平台 + 账号」：
 * 1) 同项目里别的设备有 ADS/admin，不影响新设备录入
 * 2) 同一台设备下同平台同账号才跳过
 * 3) 真的重复时：一条都不进、弹窗不关、行标橙、提示点名是哪台设备
 * 4) 平台 / 账号大小写、首尾空格不影响判定
 * 5) 别的项目同名账号不算重复
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8841, CDP = 9373;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-accdup-'));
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

    /* 3 台 ADS 设备 + 1 个别的项目；d1 上已经有一条 ADS/admin */
    await ev(`(() => {
      localStorage.removeItem('wbTableDraft:accbatch');
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pa', name: '视源ADS项目', code: 'SY-ADS', status: 'active',
            client: { company: '视源', contact: '', phone: '', email: '', address: '' } },
          { id: 'pb', name: '别家ADS项目', code: 'BJ-ADS', status: 'active',
            client: { company: '别家', contact: '', phone: '', email: '', address: '' } }
        ],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'd1', projectId: 'pa', sn: '26-WS-GB-88013', model: 'ADS-M', category: 'ADS', ip: '100.95.184.3', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'd2', projectId: 'pa', sn: '26-GP-GF-0007', model: 'ADS-M', category: 'ADS', ip: '100.95.184.4', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'd3', projectId: 'pa', sn: '26-WS-GB-0005', model: 'ADS-M', category: 'ADS', ip: '100.95.184.5', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'p1', projectId: 'pb', sn: 'SN-PB-1', model: 'ADS-M', category: 'ADS', ip: '10.9.9.9', stage: 'warranty', stageLog: [], licenses: [] }
        ],
        accounts: [
          { id: 'x1', projectId: 'pa', assetId: 'd1', platform: 'ADS', accountType: '系统管理员',
            username: 'admin', credential: '', credEnc: 0, url: '', role: '', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' },
          { id: 'x2', projectId: 'pb', assetId: 'p1', platform: 'ADS', accountType: '系统管理员',
            username: 'admin', credential: '', credEnc: 0, url: '', role: '', status: 'active', expireDate: '', owner: '', ownerId: '', note: '' }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      return DATA.accounts.length;
    })()`);

    /* 把账号名刷到全部行，再提交 */
    const fillAll = name => `(() => {
      document.querySelectorAll('[data-accbatch-field="username"]').forEach(el => {
        el.value = ${JSON.stringify(name)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      accBatchSyncRowsFromDom();
      const btn = document.getElementById('accBatchConfirm');
      return btn ? btn.textContent.trim() : '';
    })()`;
    const submit = `(async () => {
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      const added = DATA.accounts.slice(before);
      return {
        added: added.length,
        onDev: added.map(a => a.assetId),
        msg: (document.getElementById('accBatchMsg') || {}).textContent || '',
        modalOpen: !document.getElementById('modalLayer').hidden,
        dupCells: document.querySelectorAll('#accBatchTableWrap td.accb-dup').length,
        dupRows: document.querySelectorAll('#accBatchTableWrap tr.accb-dup-row').length,
        toast: (document.getElementById('toastBox') || {}).textContent || '',
        total: DATA.accounts.length
      };
    })()`;

    /* ---------- 1. 同项目别的设备有 admin：不能把新设备一起判成重复 ---------- */
    const first = await ev(`(async () => {
      openAccountBatchModal('pa');
      const devs = accBatchState.rows.map(r => r.assetId);
      const hint = document.getElementById('accBatchConfirm').textContent.trim();
      const btnText = ${fillAll('admin')};
      const out = { devs, hint, btnText };
      return out;
    })()`);
    check(first.devs.join(',') === 'd1,d2,d3', '按项目铺出 3 台设备：' + first.devs.join(','));
    check(first.btnText === '确认录入 2 条，1 条已有', '按钮直接写「2 条会进、1 条已有」，不用点下去才发现：' + first.btnText);

    const run1 = await ev(submit);
    check(run1.added === 2, 'd1 已有 ADS/admin，d2/d3 照样录进去（新增 ' + run1.added + ' 条）');
    check(run1.onDev.sort().join(',') === 'd2,d3', '新增的账号挂在 d2 / d3 上，不再被别的设备的同名账号挡住');
    check(run1.total === 4, '落库后共 4 条账号（原有 2 条 + 新增 2 条）');

    /* ---------- 2. 真重复：一条都不进、弹窗不关、标橙、点名设备 ---------- */
    await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      openAccountBatchModal('pa');
      ${fillAll('admin')};
      return true;
    })()`);
    const run2 = await ev(submit);
    check(run2.added === 0, '三条都重复时一条都不新增（不再静默丢数据）');
    check(run2.modalOpen, '没有新增时弹窗不关，表格和刚填的内容都还在');
    check(run2.dupCells === 3 && run2.dupRows === 3, '重复的三行都标出来（' + run2.dupCells + ' 格 / ' + run2.dupRows + ' 行）');
    check(/26-WS-GB-88013 的 ADS \/ admin/.test(run2.msg), '提示点名是哪台设备的哪个账号重复了：' + run2.msg.slice(0, 48));
    check(run2.total === 4, '确认被拦下，库里还是 4 条');

    /* ---------- 3. 平台 / 账号大小写、空格不影响判定 ---------- */
    const run3 = await ev(`(async () => {
      document.querySelectorAll('[data-accbatch-field="username"]').forEach(el => {
        el.value = '  ADMIN '; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      document.querySelectorAll('[data-accbatch-field="platform"]').forEach(el => {
        el.value = 'ads'; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return true;
    })()`);
    void run3;
    const run3out = await ev(submit);
    check(run3out.added === 0, '「ads / ADMIN 」和库里的「ADS / admin」算同一个账号，仍然判重复');

    /* ---------- 4. 换平台就不是重复 ---------- */
    const run4 = await ev(`(async () => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      openAccountBatchModal('pa');
      document.querySelectorAll('[data-accbatch-field="platform"]').forEach(el => {
        el.value = 'ADBOS'; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      document.querySelectorAll('[data-accbatch-field="username"]').forEach(el => {
        el.value = 'admin'; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return true;
    })()`);
    void run4;
    const run4out = await ev(submit);
    check(run4out.added === 3, '平台换成 ADBOS 后 3 台都是新的（' + run4out.added + ' 条）');

    /* ---------- 5. 别的项目的同名账号不算重复 ---------- */
    const other = await ev(`(async () => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      openAccountBatchModal('pb');
      document.querySelectorAll('[data-accbatch-field="username"]').forEach(el => {
        el.value = 'admin'; el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      accBatchSyncRowsFromDom();
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      return { before, after: DATA.accounts.length, msg: (document.getElementById('accBatchMsg') || {}).textContent || '',
        modalOpen: !document.getElementById('modalLayer').hidden };
    })()`);
    check(other.after === other.before, 'pb 那台设备上本来就有 ADS/admin → 判重复，不会跨项目重复');
    check(/SN-PB-1 的 ADS \/ admin/.test(other.msg), '同样点名 pb 的设备与账号：' + other.msg.slice(0, 40));

    await ev(`(() => { try { closeModal({ hard: true }); } catch (e) {} accBatchDraftDrop(); return true; })()`);

    console.log('\n批量录入账号去重：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
