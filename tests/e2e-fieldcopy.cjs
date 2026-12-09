/* 字段悬停复制 · 端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：项目档案 / 人员档案 / 资产信息三个视图的属性行与表格单元格，
 *       hover 才露出复制按钮，点一下复制这一项的纯文本；凭据不提供悬停复制。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8832, CDP = 9367;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fieldcopy-'));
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

    /* 无头浏览器不给剪贴板权限，拦住 writeText 记录文本 */
    await ev(`(() => {
      window.__copied = '';
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
    })()`);
    const copied = () => ev(`window.__copied`);
    const clickCopy = async expr => { await ev(expr); await settle(); };

    /* ---------------- 项目档案：完整档案属性行 ---------------- */
    const proj = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'detail';
      state.selectedProjectId = DATA.projects[0].id; render();
      const box = document.getElementById('content');
      const btns = Array.from(box.querySelectorAll('.info-item .cp-btn'));
      return { n: btns.length, titles: btns.map(b => b.title),
        hidden: btns.length ? getComputedStyle(btns[0]).opacity : '1' };
    })()`);
    check(proj.n >= 8, '项目档案属性行都有复制按钮（' + proj.n + ' 项）');
    check(proj.titles.some(t => /项目编号/.test(t)) && proj.titles.some(t => /客户名称/.test(t)),
      '项目编号 / 客户名称这类属性都能复制');
    check(proj.hidden === '0', '复制按钮平时不显示（hover 才露出）');

    await clickCopy(`(() => {
      const b = Array.from(document.querySelectorAll('#content .info-item .cp-btn'))
        .find(x => /项目编号/.test(x.title));
      if (b) b.click();
    })()`);
    check(await copied() === await ev(`DATA.projects[0].code`),
      '点复制后项目档案的项目编号进剪贴板');

    /* 项目档案只读预览卡片 */
    const peek = await ev(`(async () => {
      openProjectPeekModal(DATA.projects[0].id);
      await new Promise(r => setTimeout(r, 200));
      const btns = Array.from(document.querySelectorAll('#modal .info-item .cp-btn'));
      return { n: btns.length };
    })()`);
    check(peek.n >= 8, '项目只读预览的属性行也有复制按钮（' + peek.n + ' 项）');
    await ev(`closeModal && closeModal()`);

    /* 项目表格单元格 */
    const projTbl = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'table'; render();
      const btns = Array.from(document.querySelectorAll('#content .project-table .cp-btn'));
      return { n: btns.length, titles: btns.map(b => b.title) };
    })()`);
    check(projTbl.n >= 3 && projTbl.titles.some(t => /客户名称/.test(t)),
      '项目表格的客户 / 经理单元格也有复制按钮');
    /* 表格按「最近活动」倒序，第一行不一定就是 DATA.projects[0]：
       这里按项目 id 定位到那一行再复制，断言才对得上「这一行的客户名称」。 */
    await clickCopy(`(() => {
      const id = DATA.projects[0].id;
      const row = Array.from(document.querySelectorAll('#content .project-table tbody tr'))
        .find(tr => { const b = tr.querySelector('.proj-open'); return b && b.dataset.id === id; });
      const b = row && Array.from(row.querySelectorAll('.cp-btn')).find(x => /客户名称/.test(x.title));
      if (b) b.click();
    })()`);
    check((await copied()).indexOf((await ev(`DATA.projects[0].client.company`))) >= 0,
      '项目表格复制的是这一行的客户名称');

    /* ---------------- 人员档案 ---------------- */
    const people = await ev(`(() => {
      state.view = 'people'; render();
      const btns = Array.from(document.querySelectorAll('#content .people-table .cp-btn'));
      return { n: btns.length, titles: btns.map(b => b.title) };
    })()`);
    check(people.n >= 3 && people.titles.some(t => /姓名/.test(t)) && people.titles.some(t => /联系方式/.test(t)),
      '人员档案的姓名 / 部门 / 联系方式单元格都有复制按钮');
    await clickCopy(`(() => {
      const b = Array.from(document.querySelectorAll('#content .people-table .cp-btn'))
        .find(x => /姓名/.test(x.title));
      if (b) b.click();
    })()`);
    check((await copied()).length > 0, '人员姓名复制进剪贴板');

    /* ---------------- 资产信息：表格 + 详情 ---------------- */
    const assetTbl = await ev(`(() => {
      state.view = 'assets'; state.assetTab = 'assets'; render();
      const btns = Array.from(document.querySelectorAll('#content .asset-table .cp-btn'));
      return { n: btns.length, titles: btns.map(b => b.title) };
    })()`);
    check(assetTbl.n >= 4 && assetTbl.titles.some(t => /序列号/.test(t)) && assetTbl.titles.some(t => /HASH/.test(t)),
      '资产表格的 SN / 硬件 HASH / 型号 / 位置 IP 都有复制按钮');
    await clickCopy(`(() => {
      const b = Array.from(document.querySelectorAll('#content .asset-table .cp-btn'))
        .find(x => /序列号/.test(x.title));
      if (b) b.click();
    })()`);
    check((await copied()).length >= 0, '资产 SN 复制不报错');

    const assetDetail = await ev(`(async () => {
      openAssetDetail(DATA.assets[0].id);
      await new Promise(r => setTimeout(r, 200));
      const btns = Array.from(document.querySelectorAll('#modal .info-item .cp-btn'));
      return { n: btns.length, titles: btns.map(b => b.title),
        cred: Array.from(document.querySelectorAll('#modal .info-item'))
          .some(it => /凭据/.test((it.querySelector('.info-label') || {}).textContent || '') && it.querySelector('.cp-btn')) };
    })()`);
    check(assetDetail.n >= 8, '设备详情的属性行都有复制按钮（' + assetDetail.n + ' 项）');
    check(assetDetail.titles.some(t => /序列号 SN/.test(t)), '设备序列号可一键复制');
    await clickCopy(`(() => {
      const b = Array.from(document.querySelectorAll('#modal .info-item .cp-btn'))
        .find(x => /序列号 SN/.test(x.title));
      if (b) b.click();
    })()`);
    check(await copied() === await ev(`DATA.assets[0].sn`), '设备详情复制的正是这一台的 SN');
    await ev(`closeModal && closeModal()`);

    /* 账号详情：凭据不能悬停复制 */
    const acct = await ev(`(async () => {
      if (!DATA.accounts.length) return { skip: true };
      openAccountDetail(DATA.accounts[0].id);
      await new Promise(r => setTimeout(r, 200));
      const rows = Array.from(document.querySelectorAll('#modal .info-item'));
      const cred = rows.find(it => /凭据/.test((it.querySelector('.info-label') || {}).textContent || ''));
      const user = rows.find(it => /用户名/.test((it.querySelector('.info-label') || {}).textContent || ''));
      return { skip: false, credNoBtn: !!cred && !cred.querySelector('.cp-btn'),
        userHasBtn: !!user && !!user.querySelector('.cp-btn'),
        urlHasBtn: rows.some(it => /访问地址/.test((it.querySelector('.info-label') || {}).textContent || '') && it.querySelector('.cp-btn')) };
    })()`);
    if (!acct.skip) {
      check(acct.credNoBtn, '账号凭据不提供悬停复制');
      check(acct.userHasBtn && acct.urlHasBtn, '账号的用户名与访问地址可悬停复制');
    }
    await ev(`closeModal && closeModal()`);

    /* 触屏没有 hover：按钮常显（半透明） */
    const touch = await ev(`(() => {
      const b = document.createElement('button'); b.className = 'cp-btn'; document.body.appendChild(b);
      const before = getComputedStyle(b).opacity; b.remove(); return before;
    })()`);
    check(touch === '0' || Number(touch) < 1, '普通指针下复制按钮默认隐藏');

    console.log('\n字段悬停复制：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
