/* 复制单条记录（发给同事）· 端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：人员 / 项目 / 设备 / 账号的「复制这一条」按钮，
 *       生成可读文本块、空字段跳过、账号凭据脱敏、详情里也有按钮。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8842, CDP = 9376;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shareinfo-'));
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
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 600) => ev(`new Promise(r => {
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
      window.__copied = ''; window.__toast = '';
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      const oldToast = window.toast;
      window.toast = m => { window.__toast = String(m); if (oldToast) try { oldToast(m); } catch (e) {} };
    })()`);
    const copied = () => ev(`window.__copied`);
    const toastMsg = () => ev(`window.__toast`);

    /* 造一条字段齐全的测试人员，用 id 精确点击（列表会按类型/姓名排序） */
    const person = await ev(`(() => {
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personKeyword = '';
      var p = DATA.people[0];
      p.name = '测试联系人'; p.code = 'EMP-9527'; p.department = '交付一部';
      p.role = '客户经理'; p.phone = '13800138000'; p.email = 'a@b.com';
      render();
      var b = document.querySelector('#content .people-table [data-action="copy-info"][data-kind="person"][data-id="' + p.id + '"]');
      return { has: !!b, id: p.id };
    })()`);
    check(person.has, '人员每行有「复制这一条」按钮');
    await ev(`window.__copied = ''`);
    await ev(`(function(){
      var b = document.querySelector('#content .people-table [data-action="copy-info"][data-kind="person"][data-id="' + ${JSON.stringify(person.id)} + '"]');
      b.click();
    })()`); await settle();
    let txt = await copied();
    check(/【/.test(txt) && /测试联系人/.test(txt), '人员复制是可读文本，含姓名');
    check(/交付一部/.test(txt) && /客户经理/.test(txt), '人员文本含部门 / 岗位');
    check(/13800138000/.test(txt) && /a@b.com/.test(txt), '人员文本含电话 / 邮箱');
    check(/EMP-9527/.test(txt), '人员文本含工号');
    check(!/：\s*\n/.test(txt), '空字段不出现在文本里（无空行）');
    check(/复制这一条|发给同事/.test(await toastMsg()), '复制成功有提示');

    /* 人员详情弹窗里也有按钮 */
    await ev(`(function(){ openPersonProjectsModal(${JSON.stringify(person.id)}); })()`); await settle();
    const personModalBtn = await ev(`!!document.querySelector('#modal [data-action="copy-info"][data-kind="person"]')`);
    check(personModalBtn, '人员详情弹窗里也有「复制这一条」');
    await ev(`window.__copied = ''`);
    await ev(`(function(){ document.querySelector('#modal [data-action="copy-info"][data-kind="person"]').click(); })()`); await settle();
    check(/测试联系人/.test(await copied()), '详情里复制的也是这一条人员');
    await ev(`closeModal && closeModal()`);

    /* ---------------- 项目 ---------------- */
    const proj = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'table';
      state.projectStatus = 'all'; state.projectKeyword = ''; render();
      var p = DATA.projects[0];
      var b = document.querySelector('#content .project-table [data-action="copy-info"][data-kind="project"]');
      return { has: !!b };
    })()`);
    check(proj.has, '项目每行有「复制这一条」按钮');
    await ev(`window.__copied = ''`);
    await ev(`(function(){
      document.querySelector('#content .project-table [data-action="copy-info"][data-kind="project"]').click();
    })()`); await settle();
    txt = await copied();
    const pj = await ev(`(function(){
      var p = DATA.projects[0];
      return { name: p.name, company: p.client.company, contact: p.client.contact };
    })()`);
    check(/【项目/.test(txt) && txt.indexOf(pj.name) >= 0, '项目复制是可读文本，含项目名');
    check(!pj.company || txt.indexOf(pj.company) >= 0, '项目文本含客户名称');
    check(/项目经理/.test(txt) && /客户/.test(txt), '项目文本含项目经理 / 客户栏');
    check(!/项目状态：/.test(txt) && !/整体进度：/.test(txt), '项目文本不含状态 / 整体进度');
    check(!/安排：/.test(txt) && !/参与人员：/.test(txt) && !/备注：/.test(txt),
      '项目文本不含安排 / 参与人员 / 备注（这几项是内部口径，已去掉）');
    check(!/开始日期：/.test(txt) && !/预计完成：/.test(txt) && !/资料文件夹：/.test(txt),
      '项目文本不含开始日期 / 预计完成 / 资料文件夹');
    check(/项目经理/.test(txt) && /经理电话/.test(txt) && /项目地址/.test(txt),
      '项目文本保留项目经理 / 电话 / 地址');

    /* 项目详情标题区也有按钮 */
    await ev(`(function(){ state.projectView = 'detail'; state.selectedProjectId = DATA.projects[0].id; render(); })()`); await settle();
    const projDetailBtn = await ev(`!!document.querySelector('#content [data-action="copy-info"][data-kind="project"]')`);
    check(projDetailBtn, '项目详情标题区有「复制这一条」');
    await ev(`window.__copied = ''`);
    await ev(`(function(){ document.querySelector('#content [data-action="copy-info"][data-kind="project"]').click(); })()`); await settle();
    check((await copied()).indexOf(pj.name) >= 0, '详情里复制的也是这一条项目');

    /* ---------------- 设备 ---------------- */
    /* 给目标设备挂一个明文账号，验证设备复制会把账号密码一起带上 */
    const asset = await ev(`(() => {
      state.view = 'assets'; state.assetTab = 'assets'; render();
      var a = filteredAssets()[0];
      a.warrantyStart = '2026-09-26'; a.warrantyEnd = '2032-12-28'; a.location = '广州'; a.ip = '10.0.0.9';
      DATA.accounts = DATA.accounts.filter(x => x.assetId !== a.id);
      DATA.accounts.push({ id: 'shareinfo-acct', projectId: a.projectId, assetId: a.id,
        platform: '管理后台', accountType: 'Web', username: 'admin01',
        credential: 'DEVICE_PLAIN_PW', url: 'https://10.0.0.9', role: '管理员',
        status: 'active', expireDate: '', owner: '', note: '' });
      render();
      var b = document.querySelector('#content .asset-table [data-action="copy-info"][data-kind="asset"][data-id="' + a.id + '"]');
      return { has: !!b, id: a.id, sn: a.sn };
    })()`);
    check(asset.has, '设备每行有「复制这一条」按钮');
    await ev(`window.__copied = ''`);
    await ev(`(function(){
      document.querySelector('#content .asset-table [data-action="copy-info"][data-kind="asset"][data-id="' + ${JSON.stringify(asset.id)} + '"]').click();
    })()`); await settle();
    txt = await copied();
    check(/【设备/.test(txt) && (!asset.sn || txt.indexOf(asset.sn) >= 0), '设备文本含 SN');
    check(/维保开始：2026-09-26/.test(txt) && /维保到期：2032-12-28/.test(txt) && /IP：10.0.0.9/.test(txt),
      '设备文本含维保起止 / IP（用户要保留的字段）');
    check(!/产品类别：/.test(txt) && !/品牌：/.test(txt), '设备文本不含产品类别 / 品牌');
    check(!/实施阶段：/.test(txt) && !/维保状态：/.test(txt), '设备文本不含实施阶段 / 维保状态');
    check(/【账号/.test(txt) && /admin01/.test(txt) && /DEVICE_PLAIN_PW/.test(txt),
      '设备文本附上已有账号 + 明文密码');
    await ev(`(function(){ openAssetDetail(${JSON.stringify(asset.id)}); })()`); await settle();
    check(await ev(`!!document.querySelector('#modal [data-action="copy-info"][data-kind="asset"]')`),
      '设备详情里也有「复制这一条」');
    await ev(`closeModal && closeModal()`);

    /* ---------------- 账号：凭据脱敏 ---------------- */
    const acct = await ev(`(() => {
      state.assetTab = 'accounts'; render();
      var c = DATA.accounts[0];
      if (c.credential) c.credential = 'SUPER_SECRET_PW';
      var b = document.querySelector('#content .asset-table [data-action="copy-info"][data-kind="account"]');
      return { has: !!b };
    })()`);
    check(acct.has, '账号每行有「复制这一条」按钮');
    await ev(`window.__copied = ''`);
    await ev(`(function(){
      document.querySelector('#content .asset-table [data-action="copy-info"][data-kind="account"]').click();
    })()`); await settle();
    txt = await copied();
    check(/【账号/.test(txt), '账号复制是可读文本');
    check(txt.indexOf('SUPER_SECRET_PW') < 0, '账号文本不含明文凭据');
    check(!/凭据/.test(txt), '账号文本连凭据栏都不出现（不诱导分享密码）');
    await ev(`(function(){ openAccountDetail(DATA.accounts[0].id); })()`); await settle();
    check(await ev(`!!document.querySelector('#modal [data-action="copy-info"][data-kind="account"]')`),
      '账号详情里也有「复制这一条」');
    await ev(`closeModal && closeModal()`);

    console.log('\n复制单条记录：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
