/* 人员档案 · 客户关联截图（开发自用）：人员表新列、按客户筛选、人员表单客户下拉、
   项目表单选客户后联系人收窄、客户卡上的「客户人员 N」。
   用法：node tools/shot-person-client.cjs [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-person-client');
const PORT = 8960, CDP = 8961;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-personclient-shot-'));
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
        id, name, code, status: 'active', color: '#3b63e8', manager: '梁景辉', managerPhone: '138 0000 1122',
        client: { company, contact: '', phone: '', email: '', address: '' },
        startDate: '2026-06-01', dueDate: '2026-12-31', note: ''
      });
      DATA.projects = [
        mk('p1', '核心区防火墙替换', 'GZNS-2601', '广州农商银行'),
        mk('p2', '数据迁移二期', 'GZNS-2604', '广州农商银行'),
        mk('p3', 'PACS 区加固', 'LWYY-2605', '莲湾中心医院')
      ];
      const mkP = (id, name, code, type, co, dep, role, phone, mail) => ({
        id, name, code, type, company: co, department: dep, role, phone, email: mail,
        status: 'active', note: ''
      });
      DATA.people = [
        mkP('u1', '梁景辉', 'EMP-011', 'internal', '', '项目管理部', '项目经理', '138 0000 1122', 'liangjh@ourteam.cn'),
        mkP('u2', '刘洋', 'EMP-012', 'internal', '', '实施交付部', '实施工程师（网络安全）', '138 0000 2233', 'liuyang@ourteam.cn'),
        mkP('c1', '张伟', 'CUS-001', 'customer', '广州农商银行', '信息中心', '客户联系人', '138 0012 8891', 'zhangwei@gzns.com'),
        mkP('c2', '陈静', 'CUS-002', 'customer', '广州农商银行', '运维部', '客户运维主管', '139 2200 1188', 'chenjing@gzns.com'),
        mkP('c3', '李娜', 'CUS-003', 'customer', '莲湾中心医院', '信息中心', '客户方 IT', '139 2200 4476', 'lina@lwyy.cn'),
        mkP('c4', '王强', 'CUS-004', 'customer', '', '采购部', '客户联系人', '136 5580 1123', '')
      ];
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personCompany = 'all'; state.personKeyword = '';
      render();
      return 1;
    })()`);
    await sleep(500);
    await shot('people-' + THEME, { x: 0, y: 0, width: 1440, height: 1000 });

    /* 按客户筛选后的样子 */
    await ev(`(() => { state.personCompany = '广州农商银行'; render(); return 1; })()`);
    await sleep(450);
    await shot('people-' + THEME + '-filtered', { x: 0, y: 0, width: 1440, height: 760 });

    /* 人员表单：默认我方人员不显示所属客户；切成客户方后才出现，展开客户下拉再截一张 */
    await ev(`(() => { state.personCompany = 'all'; state.view = 'people'; render(); openPersonModal(); return 1; })()`);
    await sleep(600);
    await shot('personmodal-' + THEME, { x: 0, y: 0, width: 1440, height: 1000 });
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.type.value = 'customer'; f.elements.type.dispatchEvent(new Event('change', { bubbles: true }));
      return 1; })()`);
    await sleep(400);
    await ev(`(() => { const i = document.querySelector('#formPerson [data-client-input]');
      if (i) i.scrollIntoView({ block: 'center' }); return 1; })()`);
    await sleep(300);
    await ev(`document.querySelector('#formPerson [data-client-toggle]').click()`);
    await sleep(400);
    await shot('personmodal-' + THEME + '-customer', { x: 0, y: 0, width: 1440, height: 1000 });
    await ev(`(() => { closeModal(); return 1; })()`);
    await sleep(300);

    /* 项目表单：选了客户后联系人只剩该客户的人 */
    await ev(`(() => { openProjectModal('p1'); return 1; })()`);
    await sleep(700);
    await ev(`(() => {
      const f = document.getElementById('formProject');
      const sel = f.querySelector('[data-contact-select]');
      if (sel) sel.scrollIntoView({ block: 'center' });
      return 1;
    })()`);
    await sleep(400);
    console.log('CONTACT', JSON.stringify(await ev(`(() => {
      const f = document.getElementById('formProject');
      const sel = f.querySelector('[data-contact-select]');
      return { opts: Array.from(sel.options).map(o => o.textContent.trim()),
        hint: (f.querySelector('[data-contact-hint]') || {}).textContent };
    })()`)));
    await shot('projcontact-' + THEME, { x: 0, y: 0, width: 1440, height: 1000 });
    await ev(`(() => { closeModal(); return 1; })()`);
    await sleep(300);

    /* 客户卡：客户人员 N + 新增 */
    await ev(`(() => { state.view = 'projects'; state.projectDim = 'client'; state.projectClient = null;
      state.projectKeyword = ''; render(); return 1; })()`);
    await sleep(500);
    await shot('clients-' + THEME, { x: 0, y: 0, width: 1440, height: 900 });

    /* 项目详情：客户信息里的「该客户人员」一行 */
    await ev(`(() => { state.view = 'projects'; state.projectDim = 'project'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      render(); return 1; })()`);
    await sleep(600);
    await shot('projdetail-' + THEME, { x: 0, y: 0, width: 1440, height: 760 });

    for (const w of [430]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: true });
      await sleep(500);
      await ev(`(() => { state.view = 'people'; state.personCompany = 'all'; state.personKeyword = '';
        state.personType = 'all'; state.personStatus = 'all'; render(); return 1; })()`);
      await sleep(400);
      await shot('people-width-' + w, { x: 0, y: 0, width: w, height: 900 });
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
