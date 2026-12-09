/* 资产台账客户 ↔ 项目筛选双向联动：选客户只看该客户项目，选项目只看该项目客户。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8879, CDP = 9379;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-custproj-'));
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

    /* 两个客户、各两个项目，外加一个没填客户的项目 */
    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pa1', name: '客户A-项目一', code: 'A-001', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户A' } },
          { id: 'pa2', name: '客户A-项目二', code: 'A-002', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户A' } },
          { id: 'pb1', name: '客户B-项目一', code: 'B-001', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户B' } },
          { id: 'pb2', name: '客户B-项目二', code: 'B-002', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户B' } },
          { id: 'p0',  name: '无客户项目',   code: 'X-000', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '' } }
        ],
        people: [], plans: [], logs: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'assets'; state.assetTab = 'assets';
      state.assetProject = 'all'; state.assetCustomer = 'all'; state.assetStatus = 'all'; state.assetKeyword = '';
      render();
      return true;
    })()`);

    const opts = sel => `Array.from(document.querySelector('${sel}').options).map(o => o.value)`;
    const setFilter = (kind, val) => ev(`(() => {
      const s = document.querySelector('[data-asset-filter="${kind}"]');
      s.value = ${JSON.stringify(val)};
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);

    /* 1. 初始：两个下拉都是全部 + 各自全量候选 */
    let r = await ev(`(() => ({
      proj: ${opts('[data-asset-filter="project"]')},
      cust: ${opts('[data-asset-filter="customer"]')}
    }))()`);
    check(r.cust.length === 3 && r.cust.indexOf('客户A') >= 0 && r.cust.indexOf('客户B') >= 0,
      '初始客户下拉：全部 + 客户A / 客户B（无客户项目不产生客户项）');
    check(r.proj.length === 6 && r.proj.indexOf('pa1') >= 0 && r.proj.indexOf('pb1') >= 0,
      '初始项目下拉：全部 + 5 个项目');

    /* 2. 选客户A → 项目下拉只剩客户A的两个项目 */
    await setFilter('customer', '客户A');
    r = await ev(`(() => ({ proj: ${opts('[data-asset-filter="project"]')}, state: state.assetCustomer }))()`);
    check(r.state === '客户A', '选中客户A写入 state');
    check(r.proj.length === 3 && r.proj.indexOf('pa1') >= 0 && r.proj.indexOf('pa2') >= 0 &&
      r.proj.indexOf('pb1') < 0 && r.proj.indexOf('p0') < 0,
      '选客户A后项目下拉智能过滤：全部 + 客户A的2个项目，客户B/无客户项目不出现');

    /* 3. 在客户A下选项目 pa1 → 客户下拉只剩客户A */
    await setFilter('project', 'pa1');
    r = await ev(`(() => ({ cust: ${opts('[data-asset-filter="customer"]')}, p: state.assetProject, c: state.assetCustomer }))()`);
    check(r.p === 'pa1' && r.c === '客户A', '客户A下选 pa1，两个 state 都合法');
    check(r.cust.length === 2 && r.cust.indexOf('客户A') >= 0 && r.cust.indexOf('客户B') < 0,
      '选项目 pa1 后客户下拉只剩全部 + 客户A');

    /* 4. 切到客户B：客户下拉恢复全量后选客户B，原项目 pa1 必须自愈退回全部 */
    await setFilter('project', 'all');   // 先清项目，客户下拉恢复全部客户
    await ev(`(() => { state.assetProject = 'pa1'; return true; })()`);  // 制造「项目与客户不匹配」的脏 state
    await setFilter('customer', '客户B');
    r = await ev(`(() => ({
      proj: ${opts('[data-asset-filter="project"]')},
      p: state.assetProject, c: state.assetCustomer
    }))()`);
    check(r.c === '客户B', '切换到客户B');
    check(r.p === 'all', '原项目 pa1 不属于客户B，自动退回「全部项目」避免筛出空结果');
    check(r.proj.length === 3 && r.proj.indexOf('pb1') >= 0 && r.proj.indexOf('pb2') >= 0 &&
      r.proj.indexOf('pa1') < 0,
      '客户B下项目下拉只剩客户B的2个项目');

    /* 5. 选一个没填客户的项目 → 客户下拉只剩全部，原客户退全部 */
    await setFilter('customer', 'all');
    await setFilter('project', 'p0');
    r = await ev(`(() => ({ cust: ${opts('[data-asset-filter="customer"]')}, c: state.assetCustomer }))()`);
    check(r.c === 'all', '选无客户项目后客户筛选退回全部');
    check(r.cust.length === 1 && r.cust[0] === 'all', '无客户项目下客户下拉只剩「全部客户」');

    /* 6. 硬件设备 / 到期视图都带联动下拉，且切换能重建 */
    await ev(`(() => { state.view = 'assets'; state.assetTab = 'expiry';
      state.assetCustomer = 'all'; state.assetProject = 'all'; render(); return true; })()`);
    await setFilter('customer', '客户A');
    r = await ev(`(() => ({ proj: ${opts('[data-asset-filter="project"]')}, tabs: state.assetTab }))()`);
    check(r.tabs === 'expiry' && r.proj.length === 3 && r.proj.indexOf('pa1') >= 0 && r.proj.indexOf('pb1') < 0,
      '到期视图里项目下拉同样按客户A过滤');

    /* 实施进度已挪到项目档案：旧的 board 状态兜底回硬件设备，联动下拉仍齐全 */
    await ev(`(() => { state.assetTab = 'board'; state.assetCustomer = 'all'; state.assetProject = 'all'; render(); return true; })()`);
    r = await ev(`(() => ({ tab: state.assetTab,
      hasProj: !!document.querySelector('[data-asset-filter="project"]'),
      hasCust: !!document.querySelector('[data-asset-filter="customer"]') }))()`);
    check(r.tab === 'assets' && r.hasProj && r.hasCust, '旧 board 状态兜底回硬件设备，仍保留客户 + 项目两个联动下拉');

    /* 7. 本地函数直测：交换客户后选项池随 state 变化 */
    r = await ev(`(() => {
      state.assetCustomer = '客户B'; state.assetProject = 'all';
      const a = Array.from(new DOMParser().parseFromString(assetProjectOptionsHtml(), 'text/html').querySelectorAll('option')).map(o => o.value);
      state.assetCustomer = '客户A';
      const b = Array.from(new DOMParser().parseFromString(assetProjectOptionsHtml(), 'text/html').querySelectorAll('option')).map(o => o.value);
      state.assetCustomer = 'all'; state.assetProject = 'pb2';
      const c = Array.from(new DOMParser().parseFromString(assetCustomerOptionsHtml(), 'text/html').querySelectorAll('option')).map(o => o.value);
      return { a, b, c };
    })()`);
    check(r.a.indexOf('pb1') >= 0 && r.a.indexOf('pa1') < 0 && r.b.indexOf('pa1') >= 0 && r.b.indexOf('pb1') < 0,
      '项目选项池：客户B→B项目，客户A→A项目');
    check(r.c.length === 2 && r.c.indexOf('客户B') >= 0 && r.c.indexOf('客户A') < 0,
      '客户选项池：选中 pb2 只剩全部 + 客户B');

    console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
