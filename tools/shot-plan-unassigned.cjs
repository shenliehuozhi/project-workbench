/* 工作安排「未分类项目」截图（开发自用）。
   用法：node tools/shot-plan-unassigned.cjs [theme=light|dark] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
/* 主题 id 是具体的（daylight / midnight …），light / dark 只当别名 */
const THEME_ALIAS = { light: 'daylight', dark: 'midnight' };
const THEME = THEME_ALIAS[process.argv[2]] || process.argv[2] || 'daylight';
const OUT = path.join(ROOT, '.shots');
const PORT = 8966, CDP = 8970;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-unassigned-shot-'));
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
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--window-size=1440,1180', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    const shot = async (name, clip) => {
      const opts = { format: 'png', captureBeyondViewport: true };
      if (clip) opts.clip = Object.assign({ scale: 1 }, clip);
      const r = await send('Page.captureScreenshot', opts);
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1180, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    await waitFor(async () => await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot', 60000);
    await sleep(600);

    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const today = todayKey();
      const k = n => toKey(addDays(new Date(), n));
      const proj = (id, name, company) => ({ id, name, code: id.toUpperCase(), manager: '', managerId: '', managerPhone: '',
        status: 'active', color: '#3b63e8', startDate: k(0), dueDate: k(5), note: '',
        client: { company, contact: '', contactId: '', phone: '', email: '', address: '' } });
      const plan = (id, projectId, date, title, status, extra) => Object.assign({ id, projectId, date, period: 'allday', slot: 'allday',
        title, kinds: [], kind: 'work', status, staffIds: ['pe1'], staff: '王德宏', caseNote: '', leftover: '', note: '',
        hours: 0, issueIds: [], feedback: {}, dispatch: '', dispatchRv: '', ticket: '', reviewNote: '',
        reviewedAt: null, confirmedAt: null, batchId: '', ticketNo: '', submittedAt: null, createdAt: Date.now() }, extra || {});
      DATA.people = [{ id: 'pe1', name: '王德宏', status: 'active', type: 'internal', role: '项目经理',
        department: '交付部', phone: '', email: '', company: '', createdAt: Date.now() }];
      DATA.projects = [proj('pa', '核心网改造', '广发银行'), proj('pb', '机房巡检', '南方电网')];
      DATA.plans = [
        plan('x1', 'pa', k(0), '完成核心网接口联调', 'done'),
        plan('x2', '', k(0), '客户还没立项，先到现场支持', 'todo', { kind: '', projectId: '', period: 'afternoon', slot: 'afternoon' }),
        plan('x3', 'pb', k(1), '整理验收材料', 'todo')
      ];
      DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = []; DATA.workreports = [];
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week'; state.weekStart = mondayOf(new Date());
      render();
      return 1;
    })()`);
    await sleep(500);
    console.log('WEEKTABLE', JSON.stringify(await ev(`Array.from(document.querySelectorAll('td[data-col="proj"]')).map(td => td.textContent.trim())`)));
    const wb = await ev(`(() => { const el = document.querySelector('.plan-table, table'); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: Math.min(1430, r.width + 20), height: Math.min(700, r.height + 20) }; })()`);
    await shot('plan-unassigned-week-' + THEME, wb);

    /* 菜单打开：看「未分类项目」出口的位置与说明 */
    await ev(`openPlanModal(null, todayKey())`);
    await sleep(600);
    await ev(`(() => { const box = document.querySelector('#formPlan [data-proj-picker]');
      box.querySelector('[data-proj-search]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      openProjMenu(box, true); return 1; })()`);
    await sleep(400);
    const mb = await ev(`(() => { const el = document.querySelector('#formPlan .pf-main'); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - 18), y: Math.max(0, r.y - 60), width: Math.min(900, r.width + 36), height: Math.min(620, r.height + 90) }; })()`);
    await shot('plan-unassigned-menu-' + THEME, mb);

    /* 编辑一条已经未分类的安排：看已选文案与虚线框 */
    await ev(`closeModal()`); await sleep(200);
    await ev(`openPlanModal('x2', null, null, null, null, { forceEdit: true })`);
    await sleep(700);
    const fb = await ev(`(() => { const el = document.querySelector('#formPlan .pf-main'); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - 18), y: Math.max(0, r.y - 60), width: Math.min(900, r.width + 36), height: Math.min(560, r.height + 90) }; })()`);
    await shot('plan-unassigned-form-' + THEME, fb);
  } catch (e) {
    console.error('ERR', e && e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
