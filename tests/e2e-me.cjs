/* 「我」身份标记 + 首页项目只看我当项目经理 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8805, CDP = 9339;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-me-'));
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    // 造数据：梁景辉(pe1) 当 p1/p2 经理；陈磊(pe2) 当 p3 经理
    await ev(`(() => {
      localStorage.removeItem('pwb_me_v1');
      const person = (id,name) => ({ id, name, code:'EMP-'+id, type:'internal', status:'active', department:'交付部', role:'经理', phone:'', email:'', note:'' });
      const proj = (id,name,mid) => ({
        id, name, code:'CODE-'+id, status:'active', color:'#3b63e8', manager:'', managerId:mid,
        client:{company:'客户', contact:'', phone:'', email:'', address:''},
        startDate:'2026-01-01', dueDate:'2026-12-31', note:''
      });
      DATA.people = [person('pe1','梁景辉'), person('pe2','陈磊')];
      DATA.projects = [proj('p1','项目甲','pe1'), proj('p2','项目乙','pe1'), proj('p3','项目丙','pe2')];
      state.view = 'dashboard'; render();
    })()`);

    const homeStats = () => ev(`(() => {
      const panels = Array.from(document.querySelectorAll('.panel'));
      const find = t => panels.find(p => (p.querySelector('.panel-title')||{}).textContent === t);
      const task = find('各项目任务完成进度'), proj = find('项目状态'), asset = find('各项目资产分布');
      return {
        bars: task ? task.querySelectorAll('.bar-row').length : -1,
        rows: proj ? proj.querySelectorAll('.list-row').length : -1,
        assetBars: asset ? asset.querySelectorAll('.bar-row').length : -1,
        desc: task ? (task.querySelector('.section-desc')||{}).textContent : '',
        assetDesc: asset ? (asset.querySelector('.section-desc')||{}).textContent : ''
      };
    })()`);

    const s0 = await homeStats();
    check(s0.bars === 3 && s0.rows === 3 && s0.assetBars === 3, '未设「我」时首页三个项目区块都显示全部 3 个项目');
    check(!/只看我/.test(s0.desc || '') && !/只看我/.test(s0.assetDesc || ''), '未设「我」时没有筛选提示');

    // 人员档案：确认每人都有「我」按钮，点击梁景辉
    await ev(`(() => { state.view='people'; render(); return true; })()`);
    const people = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.people-table tbody tr'));
      return {
        rows: rows.length,
        meBtns: document.querySelectorAll('[data-action="set-me"]').length,
        meTags: Array.from(document.querySelectorAll('.people-table .tag-green')).filter(x=>x.textContent.trim()==='我').length
      };
    })()`);
    check(people.rows === 2 && people.meBtns === 2, '人员档案每行都有「我」按钮');
    check(people.meTags === 0, '未设「我」时没有身份标签');

    await ev(`document.querySelector('[data-action="set-me"][data-id="pe1"]').click()`);
    const afterSet = await ev(`(() => ({
      me: meId(),
      meBtnOn: document.querySelectorAll('[data-action="set-me"].is-on').length,
      meTags: Array.from(document.querySelectorAll('.people-table .tag-green')).filter(x=>x.textContent.trim()==='我').length
    }))()`);
    check(afterSet.me === 'pe1', '点击后 meId() 为梁景辉');
    check(afterSet.meBtnOn === 1 && afterSet.meTags === 1, '已设「我」的人员高亮并显示身份标签');

    // 回首页验证只显示梁景辉当经理的 2 个项目
    await ev(`(() => { state.view='dashboard'; render(); return true; })()`);
    const s1 = await homeStats();
    check(s1.bars === 2 && s1.rows === 2 && s1.assetBars === 2, '设「我」后首页三个区块都只显示我当经理的 2 个项目');
    check(/只看我/.test(s1.desc || '') && /只看我/.test(s1.assetDesc || ''), '三个区块描述都提示「只看我」');

    // 取消「我」后恢复全部
    await ev(`(() => { state.view='people'; render(); document.querySelector('[data-action="set-me"][data-id="pe1"]').click(); state.view='dashboard'; render(); return true; })()`);
    const s2 = await homeStats();
    check(s2.bars === 3 && s2.rows === 3 && s2.assetBars === 3, '取消「我」后首页三个区块都恢复显示全部 3 个项目');

    console.log('\n「我」身份与首页筛选回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
