/* 弹窗底部按钮栏换行 + 关联设备统一支持按客户/项目搜索 回归
 * 覆盖：.modal-foot 允许换行、问题详情按钮不被裁；
 *       知识/账号/问题日志/外部支持单四处关联设备下拉都带搜索属性与富 option。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8912, CDP = 8929;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-footsearch-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = evm => {
      const m = JSON.parse(evm.data);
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

    /* ---------------- 1. 造一个客户 + 项目 + 设备 ---------------- */
    const setup = await ev(`(() => {
      const now = Date.now();
      const proj = { id: 'sp_proj', name: '测试项目', code: 'TST-001', client: { company: '测试客户甲方' },
        status: 'active', manager: '', managerId: '', createdAt: now, updatedAt: now };
      DATA.projects.length = 0; DATA.projects.push(proj);
      DATA.assets.length = 0;
      DATA.assets.push({ id: 'sp_asset', projectId: proj.id, sn: 'SN-SP-001', model: 'NF-防火墙',
        brand: '绿盟', platform: 'NF', ip: '10.0.0.1', customer: '', status: 'active',
        createdAt: now, updatedAt: now });
      DATA.logs.length = 0;
      DATA.logs.push({ id: 'sp_issue', kind: 'issue', title: '测试问题', status: 'open', date: todayKey(),
        projectId: proj.id, planIds: [], assetId: 'sp_asset', detail: '', nextAction: '', someday: false,
        solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now, resolvedAt: null });
      DATA.tickets.length = 0; DATA.accounts.length = 0; DATA.knowledge.length = 0;
      return { proj: proj.id, asset: 'sp_asset' };
    })()`);

    /* ---------------- 2. 关联设备搜索属性：四处下拉 ---------------- */
    const attrs = await ev(`(() => {
      const need = 'data-ui-search="1"';
      const out = {};
      // 问题/日志编辑表单
      openLogModal('sp_issue');
      let sel = document.querySelector('#formLogEdit select[name^="assetId"]');
      out.logForm = !!sel && sel.getAttribute('data-ui-search') === '1' &&
        sel.getAttribute('data-ui-cols') === '1' && /客户/.test(sel.getAttribute('data-ui-cols-label') || '');
      closeModal && closeModal();
      // 知识表单
      openKnowledgeForm && openKnowledgeForm(null);
      sel = document.querySelector('#formKnowledge select[name^="assetId"]');
      out.knowledge = !!sel && sel.getAttribute('data-ui-search') === '1';
      closeModal && closeModal();
      // 账号表单
      openAccountModal && openAccountModal(null);
      sel = document.querySelector('#formAccount select[name^="assetId"]');
      out.account = !!sel && sel.getAttribute('data-ui-search') === '1';
      closeModal && closeModal();
      // 外部支持单
      openTicketModal && openTicketModal(null);
      sel = document.querySelector('#formTicket select[name^="assetId"]');
      out.ticket = !!sel && sel.getAttribute('data-ui-search') === '1';
      closeModal && closeModal();
      return out;
    })()`);
    check(attrs.logForm === true, '问题/日志表单关联设备带搜索属性');
    check(attrs.knowledge === true, '知识表单涉及设备带搜索属性');
    check(attrs.account === true, '账号表单关联设备带搜索属性');
    check(attrs.ticket === true, '外部支持单关联设备带搜索属性');

    /* ---------------- 3. 富 option 含客户/项目检索文本 ---------------- */
    const rich = await ev(`(() => {
      openLogModal('sp_issue');
      const sel = document.querySelector('#formLogEdit select[name^="assetId"]');
      const opt = sel && Array.from(sel.options).find(o => o.value === 'sp_asset');
      const out = opt ? {
        cust: opt.getAttribute('data-cust'), name: opt.getAttribute('data-name'),
        search: opt.getAttribute('data-search'), code: opt.getAttribute('data-code'),
        sn: opt.getAttribute('data-sn')
      } : {};
      closeModal && closeModal();
      return out;
    })()`);
    check(/测试客户甲方/.test(rich.cust || ''), '设备 option 带客户名：' + rich.cust);
    check(/测试项目/.test(rich.name || ''), '设备 option 带项目名：' + rich.name);
    check(/测试客户甲方/.test(rich.search || '') && /sn-sp-001/i.test(rich.search || ''),
      '搜索文本含客户名与 SN：' + rich.search);
    check(/SN-SP-001/.test(rich.sn || '') && /NF-防火墙/.test(rich.sn || ''),
      '设备 SN / 型号存进独立的 data-sn：' + rich.sn);
    check((rich.code || '').indexOf('SN-SP-001') < 0, 'SN 不再塞进 data-code 导致第二行被截断：' + rich.code);

    /* ---------------- 4. 搜索面板能按客户名过滤 ---------------- */
    const filtered = await ev(`(() => {
      openLogModal('sp_issue');
      const sel = document.querySelector('#formLogEdit select[name^="assetId"]');
      enhanceUiSelects && enhanceUiSelects();
      uiOpenSelect(sel);
      uiRenderOpts && uiRenderOpts('测试客户甲方');
      const opts = Array.from(document.querySelectorAll('#uiSelectList .ui-select-opt'));
      const hits = opts.map(x => x.getAttribute('data-val'));
      const snLine = document.querySelector('#uiSelectList .ui-opt-sn');
      const snText = snLine ? snLine.textContent : '';
      uiCloseSelect && uiCloseSelect(true);
      closeModal && closeModal();
      return { hits, snText };
    })()`);
    check(filtered.hits.indexOf('sp_asset') >= 0, '按客户名「测试客户甲方」能搜到设备：' + JSON.stringify(filtered.hits));
    check(/SN-SP-001/.test(filtered.snText || '') && /NF-防火墙/.test(filtered.snText || ''),
      '下拉里 SN / 型号独占一行且完整：' + filtered.snText);

    /* ---------------- 5. 按钮栏换行 CSS ---------------- */
    const foot = await ev(`(() => {
      const probe = document.createElement('div');
      probe.className = 'modal-foot';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const out = { wrap: cs.flexWrap, display: cs.display };
      probe.remove();
      return out;
    })()`);
    check(foot.display === 'flex' && /wrap/.test(foot.wrap), '按钮栏允许换行避免裁切：' + JSON.stringify(foot));

    /* ---------------- 6. 问题详情按钮齐全且都在栏内 ---------------- */
    const detail = await ev(`(() => {
      openIssueModal('sp_issue');
      const bar = document.querySelector('#modal .modal-foot');
      const btns = bar ? Array.from(bar.querySelectorAll('button')).map(b => (b.textContent || '').trim()) : [];
      const labels = ['关闭','关闭并写结论','编辑原始记录','排到工作安排','删除'];
      const missing = labels.filter(x => !btns.some(t => t.indexOf(x) >= 0));
      const gone = ['生成工单报告','登记外部支持单','沉淀为知识'].filter(x => btns.some(t => t.indexOf(x) >= 0));
      closeModal && closeModal();
      return { count: btns.length, missing, gone };
    })()`);
    check(detail.missing.length === 0, '问题详情五个操作按钮都在按钮栏：缺 ' + JSON.stringify(detail.missing));
    check(detail.gone.length === 0, '产出型三按钮已移除：' + JSON.stringify(detail.gone));

    console.log('\n关联设备搜索 + 按钮栏：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('测试异常：', e && e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
