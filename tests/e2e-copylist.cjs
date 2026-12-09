/* 复制当前列表 · 端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：人员 / 项目 / 资产三个视图的「复制当前列表」按钮，
 *       TSV 分列、跟随筛选、凭据脱敏、特殊字符转义、空列表提示。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8840, CDP = 9374;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-copylist-'));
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

    /* 拦住剪贴板写入，记录文本；记住 toast 文案 */
    await ev(`(() => {
      window.__copied = ''; window.__toast = '';
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      const oldToast = window.toast;
      window.toast = m => { window.__toast = String(m); if (oldToast) try { oldToast(m); } catch (e) {} };
    })()`);
    const copied = () => ev(`window.__copied`);
    const toastMsg = () => ev(`window.__toast`);
    const rowsOf = t => (t || '').split(/\r?\n/).filter(r => r !== '');
    const clickAction = async action => {
      await ev(`(function(){
        var b = document.querySelector('#content [data-action="${action}"]');
        if (!b) return false; b.click(); return true;
      })()`);
      await settle();
    };

    /* ---------------- 人员档案 ---------------- */
    const pplBtn = await ev(`(() => {
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personKeyword = ''; render();
      var b = document.querySelector('#content [data-action="copy-people-list"]');
      return { has: !!b, text: b ? b.textContent.trim() : '', title: b ? b.title : '' };
    })()`);
    check(pplBtn.has, '人员列表有「复制当前列表」按钮');
    check(/复制当前列表/.test(pplBtn.text), '按钮文案为「复制当前列表」');
    check(/自动分列/.test(pplBtn.title), '按钮说明写明粘贴到表格自动分列');

    await ev(`window.__copied = ''`); await clickAction('copy-people-list');
    const pplTsv = rowsOf(await copied());
    const pplN = await ev(`filteredPeople().length`);
    check(pplTsv.length === pplN + 1, '人员复制的行数 = 人数 + 表头（' + (pplTsv.length - 1) + '/' + pplN + '）');
    check(/姓名/.test(pplTsv[0]) && /部门/.test(pplTsv[0]) && /联系电话/.test(pplTsv[0]),
      '人员表头含姓名 / 部门 / 联系电话（客户名称、部门、号码一次拿到）');
    check(pplTsv[0].split('\t').length === pplTsv[1].split('\t').length,
      '人员每行分列数与表头一致（TSV 不会串列）');
    check(/位人员/.test(await toastMsg()), '复制成功提示带条数');

    /* 跟随筛选：只复制客户方 */
    await ev(`window.__copied = ''`);
    const custN = await ev(`(function(){
      state.personType = 'customer'; render(); return filteredPeople().length;
    })()`);
    await clickAction('copy-people-list');
    check(rowsOf(await copied()).length === custN + 1, '人员复制跟随当前筛选（客户方 ' + custN + ' 人）');
    await ev(`state.personType = 'all'; render()`);

    /* 特殊字符：制表符 / 换行被清理，不破坏分列 */
    await ev(`(function(){
      var p = DATA.people[0];
      window.__origName = p.name;
      p.name = p.name + '\\t测试\\n换行'; render();
    })()`);
    await ev(`window.__copied = ''`); await clickAction('copy-people-list');
    const spTsv = await copied();
    check(/测试 换行/.test(spTsv) && spTsv.indexOf('\t测试') < 0 && spTsv.indexOf('\n测试') < 0,
      '姓名里的制表符 / 换行被清理成空格，不撑破表格列');
    await ev(`(function(){ DATA.people[0].name = window.__origName; render(); })()`);

    /* ---------------- 项目档案 ----------------
       用户要求撤掉项目列表右上角「复制当前列表」按钮，底层复制函数保留给其它入口；
       这里改测：按钮确实不在了，但复制能力仍可用。 */
    const projBtn = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'table';
      state.projectStatus = 'all'; state.projectKeyword = ''; render();
      var b = document.querySelector('#content [data-action="copy-project-list"]');
      var stats = document.querySelector('#content .person-stats');
      var segs = document.querySelectorAll('#content [data-action="project-status"]');
      return { has: !!b, stats: !!stats, segs: segs.length };
    })()`);
    check(!projBtn.has && !projBtn.stats && projBtn.segs === 0,
      '项目列表已去掉「复制当前列表」按钮、顶部统计栏和状态筛选按钮');
    await ev(`window.__copied = ''; copyProjectList()`); await settle();
    const projTsv = rowsOf(await copied());
    const projN = await ev(`currentProjectList().length`);
    check(projTsv.length === projN + 1, '项目复制的行数 = 当前项目数 + 表头（' + (projTsv.length - 1) + '/' + projN + '）');
    check(/客户名称/.test(projTsv[0]) && /项目名称/.test(projTsv[0]), '项目表头含项目名称 / 客户名称');
    check(projTsv[0].split('\t').length === projTsv[1].split('\t').length,
      '项目每行分列数与表头一致');

    /* 项目按状态筛选：只复制进行中 */
    await ev(`window.__copied = ''`);
    const actN = await ev(`(function(){
      state.projectStatus = 'active'; render(); return currentProjectList().length;
    })()`);
    await ev(`copyProjectList()`); await settle();
    check(rowsOf(await copied()).length === actN + 1, '项目复制跟随状态筛选（进行中 ' + actN + ' 个）');
    await ev(`state.projectStatus = 'all'; render()`);

    /* ---------------- 资产信息 ---------------- */
    const assetBtn = await ev(`(() => {
      state.view = 'assets'; state.assetTab = 'assets'; render();
      var b = document.querySelector('#content [data-action="copy-asset-list"]');
      return { has: !!b, text: b ? (b.textContent || '').trim() : '' };
    })()`);
    check(assetBtn.has, '资产「更多操作」里有「复制当前列表」');
    await ev(`window.__copied = ''`); await clickAction('copy-asset-list');
    const assetTsv = rowsOf(await copied());
    const assetN = await ev(`filteredAssets().length`);
    check(assetTsv.length === assetN + 1, '设备复制的行数 = 当前设备数 + 表头（' + (assetTsv.length - 1) + '/' + assetN + '）');
    check(/序列号SN/.test(assetTsv[0]) && /IP/.test(assetTsv[0]), '设备表头含 SN / IP');

    /* 账号列表：凭据必须脱敏 */
    const acct = await ev(`(function(){
      state.assetTab = 'accounts'; render();
      var b = document.querySelector('#content [data-action="copy-asset-list"]');
      return { has: !!b, n: filteredAssets().length };
    })()`);
    check(acct.has, '账号列表也有「复制当前列表」');
    await ev(`window.__copied = ''`); await clickAction('copy-asset-list');
    const acctTsv = await copied();
    const acctRows = rowsOf(acctTsv);
    check(acctRows.length === acct.n + 1, '账号复制的行数 = 当前账号数 + 表头（' + (acctRows.length - 1) + '/' + acct.n + '）');
    check(/\*\*\*\*\*\*/.test(acctTsv) && acctTsv.indexOf((await ev(`(DATA.accounts[0].credential||'')`)) || '\u0000') < 0,
      '账号复制的凭据列脱敏，不含明文');

    /* ---------------- 空列表提示 ---------------- */
    await ev(`(function(){
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personKeyword = '绝对不存在的关键词XYZQ'; render();
      window.__copied = ''; window.__toast = '';
    })()`);
    await clickAction('copy-people-list');
    check(/没有可复制/.test(await toastMsg()), '空列表复制给出提示而不是复制一张空表');

    console.log('\n复制当前列表：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
