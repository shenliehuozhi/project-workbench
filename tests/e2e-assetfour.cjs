/* 资产台账四项改动回归
 * 1) 账号/知识/支持单/待办表单：项目 → 关联设备联动（只列该项目设备）
 * 2) 批量录入账号：带出筛选项目、平台默认产品类别、加行/改值、去重与落库
 * 3) 硬件资产每行「登记账号」按钮：带出设备与项目、平台默认设备类别
 * 4) 工具栏「更多操作」下拉：主/次按钮分组、菜单项可点、蓝/灰配色规则
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8826, CDP = 9361;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetfour-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1000));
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

    const rm = `(() => {
      modalFrames = [];
      document.getElementById('modalLayer').hidden = true;
      document.getElementById('modal').innerHTML = '';
      return true;
    })()`;
    await ev(rm);

    /* ---------- 隔离数据 ---------- */
    const seeded = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pa', name: '客户A的WAF项目', code: 'A-WAF', status: 'active',
            client: { company: '客户A', contact: '', phone: '', email: '', address: '' } },
          { id: 'pb', name: '客户B的NDR项目', code: 'B-NDR', status: 'active',
            client: { company: '客户B', contact: '', phone: '', email: '', address: '' } }
        ],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'as-a1', projectId: 'pa', sn: 'SN-A1', model: 'WAF-5000', category: 'ADS',
            ip: '10.20.1.21', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-a2', projectId: 'pa', sn: 'SN-A2', model: 'WAF-3000', category: 'ADS',
            stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-b1', projectId: 'pb', sn: 'SN-B1', model: 'NDR-8000', category: 'NIDPS',
            stage: 'warranty', stageLog: [], licenses: [] }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'assets'; state.assetProject = 'pa'; state.assetCustomer = 'all';
      render();
      return { projects: DATA.projects.length, assets: DATA.assets.length };
    })()`);
    check(seeded.projects === 2 && seeded.assets === 3, '隔离数据注入：2 项目 3 设备');

    /* ========== 1. 项目 → 关联设备联动（账号表单） ========== */
    const acctOpen = await ev(`(() => {
      modalFrames = []; openAccountModal(null, 'pa');
      const f = document.getElementById('formAccount');
      const p = f.querySelector('select[name="projectId"]');
      const a = f.querySelector('select[name="assetId"]');
      const opts = s => Array.from(s.options).filter(o => o.value).map(o => o.value);
      return { project: p.value, initial: opts(a) };
    })()`);
    check(acctOpen.project === 'pa', '账号弹窗带出预置项目 pa');
    check(acctOpen.initial.indexOf('as-a1') >= 0 && acctOpen.initial.indexOf('as-a2') >= 0 &&
      acctOpen.initial.indexOf('as-b1') < 0,
      '打开时关联设备已收敛到 pa 的设备（打开即过滤，不只等 change）');

    const cascade = await ev(`(() => {
      const f = document.getElementById('formAccount');
      const p = f.querySelector('select[name="projectId"]');
      const a = f.querySelector('select[name="assetId"]');
      a.value = 'as-a1';
      p.value = 'pb'; p.dispatchEvent(new Event('change', { bubbles: true }));
      const after = Array.from(a.options).filter(o => o.value).map(o => o.value);
      return { val: a.value, after };
    })()`);
    check(cascade.after.indexOf('as-b1') >= 0 && cascade.after.indexOf('as-a1') < 0,
      '切到项目 pb 后设备下拉只列 pb 的设备');
    check(cascade.val === '', '原选设备不属新项目 → 自动清空，避免跨项目脏关联');

    /* 其它有「项目 + 设备」的表单也生效：知识 / 工单 / 待办 */
    const otherForms = await ev(`(() => {
      const reset = () => { modalFrames = []; document.getElementById('modal').innerHTML = ''; };
      const probe = fn => {
        reset(); fn();
        const f = document.querySelector('.modal form');
        const p = f && f.querySelector('select[name="projectId"]');
        const a = f && f.querySelector('select[name="assetId"]');
        if (!p || !a) return { ok: false };
        p.value = 'pb'; p.dispatchEvent(new Event('change', { bubbles: true }));
        const vals = Array.from(a.options).filter(o => o.value).map(o => o.value);
        return { ok: true, onlyB: vals.indexOf('as-b1') >= 0 && vals.indexOf('as-a1') < 0 };
      };
      return {
        knowledge: probe(() => openKnowledgeForm()),
        ticket: probe(() => openTicketModal(null, {})),
        log: probe(() => openLogModal(null, '', 'todo'))
      };
    })()`);
    check(otherForms.knowledge.ok && otherForms.knowledge.onlyB, '知识表单：项目→涉及设备联动');
    check(otherForms.ticket.ok && otherForms.ticket.onlyB, '外部支持单表单：项目→关联设备联动');
    check(otherForms.log.ok && otherForms.log.onlyB, '问题/待办表单：项目→关联设备联动');

    /* ========== 2. 批量录入账号 ========== */
    const batchOpen = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = ''; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      openAccountBatchModal();
      const p = document.getElementById('accBatchProject');
      const plat = document.getElementById('accBatchPlatform');
      const rows = document.querySelectorAll('[data-accbatch-field="platform"]');
      return { project: p.value, platform: plat.value, rowCount: rows.length,
        rowPlatform: rows[0] ? rows[0].value : '',
        devVals: Array.from(document.querySelectorAll('[data-accbatch-field="assetId"]')).map(s => s.value),
        hasUrl: !!document.querySelector('[data-accbatch-field="url"]'),
        hasCred: !!document.querySelector('[data-accbatch-field="credential"]'),
        hasFillField: !!document.getElementById('accBatchFillField'),
        devOpts: Array.from(document.querySelector('[data-accbatch-field="assetId"]').options).map(o => o.value) };
    })()`);
    check(batchOpen.project === 'pa', '批量录入账号带出当前筛选项目 pa');
    check(batchOpen.platform === 'ADS', '平台默认值取项目设备产品类别 ADS（与产品类型一致）');
    check(batchOpen.rowCount === 2 && batchOpen.rowPlatform === 'ADS',
      '选项目后按设备预铺行（pa 2 台设备 → 2 行），平台已自动填充');
    check(batchOpen.devVals.join(',') === 'as-a1,as-a2', '每行预置自己对应的设备');
    check(batchOpen.hasUrl && batchOpen.hasCred, '属性齐全：登录地址、凭据 / 口令列都在');
    check(batchOpen.hasFillField, '有「批量填写」字段选择器（可应用到全部行）');
    check(batchOpen.devOpts.indexOf('as-a1') >= 0 && batchOpen.devOpts.indexOf('as-b1') < 0,
      '批量录入行内设备下拉也只列 pa 的设备');

    /* 同一序列号多个账号：设备旁的「＋」在其下方插入同设备新行 */
    const sameDev = await ev(`(() => {
      document.querySelector('[data-action="accbatch-add-same"]').click();
      const devs = Array.from(document.querySelectorAll('[data-accbatch-field="assetId"]')).map(s => s.value);
      const out = { n: devs.length, devs: devs.slice() };
      document.querySelectorAll('[data-action="accbatch-del-row"]')[1].click();   // 删掉刚插的那行，还原
      out.restored = document.querySelectorAll('[data-accbatch-field="assetId"]').length;
      return out;
    })()`);
    check(sameDev.n === 3 && sameDev.devs[0] === sameDev.devs[1] && sameDev.devs[0] === 'as-a1',
      '同序列号旁「＋」下方插入一行且设备相同');
    check(sameDev.restored === 2, '删掉插入行后回到 2 行');

    /* 批量填写：应用到全部行（文本字段 + 下拉字段各验一次） */
    const fill = await ev(`(() => {
      const f = document.getElementById('accBatchFillField');
      f.value = 'url'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const v = document.getElementById('accBatchFillValue');
      v.value = 'https://waf.example.com';
      document.querySelector('[data-action="accbatch-apply-fill"]').click();
      const urls = Array.from(document.querySelectorAll('[data-accbatch-field="url"]')).map(i => i.value);
      const f2 = document.getElementById('accBatchFillField');
      f2.value = 'status'; f2.dispatchEvent(new Event('change', { bubbles: true }));
      const v2 = document.getElementById('accBatchFillValue');
      const isSelect = v2.tagName === 'SELECT';
      v2.value = 'active';
      document.querySelector('[data-action="accbatch-apply-fill"]').click();
      const stats = Array.from(document.querySelectorAll('[data-accbatch-field="status"]')).map(s => s.value);
      return { urls, isSelect, stats };
    })()`);
    check(fill.urls.length === 2 && fill.urls.every(u => u === 'https://waf.example.com'),
      '「登录地址」批量应用到全部行');
    check(fill.isSelect && fill.stats.every(s => s === 'active'), '下拉字段（状态）也能批量应用到全部行');

    const batchEdit = await ev(`(() => {
      document.querySelector('[data-action="accbatch-add-row"]').click();
      const set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
      const setIn = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      setIn('[data-accbatch-field="username"]', 'admin1');
      const rows = document.querySelectorAll('[data-accbatch-field="username"]');
      setIn('[data-accbatch-field="username"][data-eid="' + rows[1].dataset.eid + '"]', 'admin2');
      set('[data-accbatch-field="assetId"]', 'as-a2');
      return { rows: document.querySelectorAll('[data-accbatch-field="username"]').length };
    })()`);
    check(batchEdit.rows === 3, '「添加一行」后表格变成 3 行（原 2 行设备 + 新增 1 行）');

    const batchSave = await ev(`(async () => {
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 500));
      const added = DATA.accounts.slice(before);
      return { added: added.length, sample: added[0] || null, tab: state.assetTab };
    })()`);
    check(batchSave.added === 2, '确认录入后落库 2 条账号');
    check(batchSave.sample && batchSave.sample.projectId === 'pa' && batchSave.sample.platform === 'ADS' &&
      batchSave.sample.username === 'admin1' && batchSave.sample.assetId === 'as-a2',
      '落库字段正确：项目/平台/账号/关联设备');
    check(batchSave.tab === 'accounts', '录入完成停在账号资产 tab');

    /* 去重：同项目 + 同平台 + 同账号不重复插入 */
    const dedup = await ev(`(async () => {
      state.assetProject = 'pa'; render(); openAccountBatchModal();
      const setIn = (v) => { const el = document.querySelector('[data-accbatch-field="username"]'); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      setIn('admin1');
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 400));
      return { before, after: DATA.accounts.length };
    })()`);
    check(dedup.after === dedup.before, '同项目+平台+账号重复录入被跳过，不产生重复数据');

    /* ========== 3. 硬件资产行「登记账号」按钮 ========== */
    const rowBtn = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = ''; state.view = 'assets'; state.assetTab = 'assets'; state.assetProject = 'pa'; render();
      const rows = document.querySelectorAll('.asset-table tbody tr');
      const row = Array.from(rows).find(r => (r.querySelector('.sn-cell') || {}).textContent && r.textContent.includes('SN-A1'));
      const btn = row && row.querySelector('[data-action="new-account"][data-asset]');
      return { hasRow: !!row, hasBtn: !!btn, asset: btn ? btn.dataset.asset : '', project: btn ? btn.dataset.project : '' };
    })()`);
    check(rowBtn.hasRow && rowBtn.hasBtn, '硬件资产每行都有「登记账号」按钮');
    check(rowBtn.asset === 'as-a1' && rowBtn.project === 'pa', '按钮带出该行设备 id 与所属项目');

    const fromAsset = await ev(`(() => {
      document.querySelector('.asset-table [data-action="new-account"][data-asset="as-a1"]').click();
      const f = document.getElementById('formAccount');
      return { project: f.querySelector('select[name="projectId"]').value,
        asset: f.querySelector('select[name="assetId"]').value,
        platform: f.querySelector('input[name="platform"]').value };
    })()`);
    check(fromAsset.project === 'pa' && fromAsset.asset === 'as-a1', '点行内按钮带出设备与项目');
    check(fromAsset.platform === 'ADS', '平台默认取设备产品类别 ADS，与产品类型一致');

    /* ========== 4. 更多操作下拉 + 配色 ========== */
    const toolbar = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = ''; state.view = 'assets'; state.assetTab = 'assets'; render();
      const bar = document.querySelector('.filter-bar');
      const batchBtn = bar.querySelector('[data-action="asset-batch-open"]');
      const more = bar.querySelector('.asset-more-menu');
      return {
        batchExists: !!batchBtn,
        batchBlue: !!(batchBtn && batchBtn.classList.contains('btn-primary')),
        headerBlue: !!document.querySelector('#topActions .btn-primary[data-action="new-asset"]'),
        importDirect: !!(bar.querySelector(':scope > button[data-action="asset-xlsx-pick"]')),
        importInMenu: !!(more && more.querySelector('button[data-action="asset-xlsx-pick"]')),
        more: !!more,
        items: more ? Array.from(more.querySelectorAll('[data-action]')).map(x => x.dataset.action) : []
      };
    })()`);
    check(toolbar.batchExists && toolbar.more, '工具栏保留「批量录入」+「更多操作」下拉');
    check(!toolbar.batchBlue && toolbar.headerBlue,
      '一屏只有一个蓝色主操作：页头「登记设备」蓝，工具栏「批量录入」退成次操作');
    check(!toolbar.importDirect && toolbar.importInMenu, '导入/导出按钮不再平铺，已收进「更多操作」下拉');
    check(toolbar.items.indexOf('account-batch-open') >= 0 && toolbar.items.indexOf('asset-xlsx-pick') >= 0 &&
      toolbar.items.indexOf('account-xlsx-pick') >= 0 && toolbar.items.indexOf('export-csv') >= 0,
      '更多操作含：批量录入账号 / 导入设备 / 导入账号 / 导出 Excel');

    const menuClick = await ev(`(() => {
      const dd = document.querySelector('.asset-more-menu');
      const it = dd.querySelector('[data-action="account-batch-open"]');
      it.click();
      return { closed: !dd.hasAttribute('open'),
        modal: !!(document.getElementById('accBatchProject')) };
    })()`);
    check(menuClick.closed, '点菜单项后下拉自动收起');
    check(menuClick.modal, '菜单项「批量录入账号」正常打开批量录入弹窗');

    const colors = await ev(`(() => {
      const css = Array.from(document.styleSheets).map(s => { try { return Array.from(s.cssRules).map(r => r.cssText).join(''); } catch (e) { return ''; } }).join('');
      return { hasPrimary: /\\.btn-primary\\s*\\{[^}]*var\\(--primary\\)/.test(css),
        hasBase: /\\.btn\\s*\\{[^}]*var\\(--surface\\)/.test(css) };
    })()`);
    check(colors.hasPrimary && colors.hasBase, '配色规则：蓝色=btn-primary 主操作，灰色=默认 btn 次操作');

    /* ========== 5. 登录地址默认 https://+设备 IP ========== */
    const urlDefault = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      openAccountModal(null, 'pa', 'as-a1');
      const f = document.getElementById('formAccount');
      const a = f.querySelector('select[name="assetId"]');
      const url = f.querySelector('input[name="url"]');
      const picked = { asset: a.value, url: url.value, auto: url.dataset.urlAuto };
      a.value = 'as-a2'; a.dispatchEvent(new Event('change', { bubbles: true }));
      const noIp = url.value;
      a.value = 'as-a1'; a.dispatchEvent(new Event('change', { bubbles: true }));
      const back = url.value;
      url.value = 'https://waf.local/login'; url.dispatchEvent(new Event('input', { bubbles: true }));
      a.value = 'as-a2'; a.dispatchEvent(new Event('change', { bubbles: true }));
      const manual = url.value;
      return { picked, noIp, back, manual };
    })()`);
    check(urlDefault.picked.asset === 'as-a1' && urlDefault.picked.url === 'https://10.20.1.21' &&
      urlDefault.picked.auto === '1', '从带 IP 的设备登记账号：登录地址默认 https://+IP');
    check(urlDefault.noIp === '', '换成没有 IP 的设备 → 自动带出的登录地址撤掉');
    check(urlDefault.back === 'https://10.20.1.21', '再换回有 IP 的设备 → 登录地址重新带出');
    check(urlDefault.manual === 'https://waf.local/login', '手写过的登录地址不会被换设备覆盖');

    const batchUrl = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      state.view = 'assets'; state.assetTab = 'assets'; state.assetProject = 'pa'; render();
      openAccountBatchModal('pa');
      const rows = accBatchState.rows.map(r => ({ asset: r.assetId, url: r.url }));
      const eid = accBatchState.rows[0].eid;
      const dev = document.querySelector('[data-accbatch-field="assetId"][data-eid="' + eid + '"]');
      dev.value = ''; dev.dispatchEvent(new Event('change', { bubbles: true }));
      const cleared = document.querySelector('[data-accbatch-field="url"][data-eid="' + eid + '"]').value;
      dev.value = 'as-a1'; dev.dispatchEvent(new Event('change', { bubbles: true }));
      const again = document.querySelector('[data-accbatch-field="url"][data-eid="' + eid + '"]').value;
      return { rows, cleared, again };
    })()`);
    check(batchUrl.rows.some(r => r.asset === 'as-a1' && r.url === 'https://10.20.1.21'),
      '批量录入：设备预铺行的登录地址按设备 IP 带出');
    check(batchUrl.rows.some(r => r.asset === 'as-a2' && r.url === ''), '没有 IP 的设备行登录地址留空');
    check(batchUrl.cleared === '', '批量录入：清掉设备后自动带出的地址一起清掉');
    check(batchUrl.again === 'https://10.20.1.21', '批量录入：重新选设备又会带出 https://IP');

    /* ========== 6. 页面主按钮跟着当前列表走 ========== */
    const topPrimary = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      state.view = 'assets'; state.assetTab = 'assets'; render();
      const read = () => ({
        dev: !!document.querySelector('#topActions .btn-primary[data-action="new-asset"]'),
        acc: !!document.querySelector('#topActions .btn-primary[data-action="new-account"]')
      });
      const onDev = read();
      state.assetTab = 'accounts'; render();
      const onAcc = read();
      state.assetTab = 'assets'; render();
      return { onDev, onAcc };
    })()`);
    check(topPrimary.onDev.dev && !topPrimary.onDev.acc, '硬件资产列表：页头主按钮是「登记设备」（蓝色）');
    check(topPrimary.onAcc.acc && !topPrimary.onAcc.dev, '账号资产列表：页头主按钮切回「登记账号」');

    console.log('\n资产台账四项改动回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
