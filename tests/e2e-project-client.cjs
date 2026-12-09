/* 项目档案 · 客户维度回归：
 * 同一客户的项目归一张卡、未填写客户垫底、点项目进档案、卡上「只看这个客户」能收窄再取消。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8947, CDP = 8952;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projclient-'));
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
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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

    await ev(`(() => {
      const mk = (id, name, code, status, company) => ({
        id, name, code, status, color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company, contact: company ? '陈工' : '', phone: company ? '020-12345678' : '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'client';
      state.projectKeyword = ''; state.projectStatus = 'all'; state.projectClient = null;
      /* 同一客户两个项目（一个有进行中安排，一个已结项）、另一个客户一个项目、一个没填客户 */
      DATA.projects = [
        mk('p1', '莲湾中心医院安全设备采购', 'LW-001', 'active', '广州农商银行'),
        mk('p2', '广州农商银行迁移项目', 'NS-002', 'done', '广州农商银行'),
        mk('p3', '松山湖材料实验室网络建设', 'SH-003', 'active', '莲湾中心医院'),
        mk('p4', '临时排查（客户待补）', '', 'paused', '')
      ];
      DATA.plans = [
        { id: 'pl1', projectId: 'p1', date: day(-1), title: '设备上架', status: 'done', createdAt: Date.now() - 86400000 },
        { id: 'pl3', projectId: 'p3', date: day(-8), title: '策略调优', status: 'todo', createdAt: Date.now() - 8 * 86400000 }
      ];
      DATA.logs = [
        { id: 'lg1', projectId: 'p1', date: day(-2), kind: 'issue', title: '会话不同步', status: 'open',
          createdAt: Date.now() - 2 * 86400000, updatedAt: Date.now(), updates: [] },
        { id: 'lg2', projectId: 'p3', date: day(-2), kind: 'todo', title: '补一份巡检表', status: 'open',
          createdAt: Date.now() - 2 * 86400000, updates: [] }
      ];
      DATA.assets = [{ id: 'as1', projectId: 'p1', sn: 'SN-001', model: 'ADS-X3', brand: '绿盟', category: 'ADS', stage: 'warranty', licenses: [] }];
      DATA.accounts = [{ id: 'ac1', projectId: 'p1', assetId: 'as1', platform: 'ADS', username: 'admin',
        accountType: '系统管理员', role: '', status: 'active', expireDate: '', url: '', credential: '', credEnc: 0 }];
      DATA.events = [];
      render();
    })()`);
    await settle();

    const c0 = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.client-card'));
      return {
        dim: state.projectDim,
        dimActive: (document.querySelector('[data-action="project-dim"].active') || {}).textContent || '',
        count: cards.length,
        names: cards.map(c => (c.querySelector('.client-text b') || {}).textContent || ''),
        nums: cards.map(c => Array.from(c.querySelectorAll('.client-nums .tag')).map(t => t.textContent.trim()).join('/')),
        projs: cards.map(c => Array.from(c.querySelectorAll('.client-proj .cp-name')).map(n => n.textContent)),
        warn: (cards[0] ? cards[0].querySelector('.client-facts .is-warn') : {}).textContent || '',
        foot: (cards[0] ? cards[0].querySelector('.client-facts') : {}).textContent || '',
        sum: (document.querySelector('.filter-bar .muted') || {}).textContent || '',
        copyBtn: !!document.querySelector('[data-action="copy-client-list"]'),
        table: !!document.querySelector('.project-table')
      };
    })()`);
    check(c0.dim === 'client' && /按客户/.test(c0.dimActive), '维度切到「按客户」并高亮：' + c0.dimActive);
    check(c0.count === 3, '4 个项目归成 3 个客户（同客户两个项目并一张卡，实际 ' + c0.count + '）');
    check(c0.names.join(',') === '广州农商银行,莲湾中心医院,未填写客户',
      '按最近活动倒序，未填写客户垫底：' + c0.names.join(','));
    check(c0.projs[0].join(',') === '莲湾中心医院安全设备采购,广州农商银行迁移项目',
      '卡内项目按最近活动排序：' + c0.projs[0].join(','));
    check(c0.nums[0] === '2 个项目/进行中 1', '卡头标出项目数与进行中数：' + c0.nums[0]);
    check(/未结问题 1/.test(c0.warn), '卡底标出未结问题数：' + c0.warn);
    check(/设备 1/.test(c0.foot) && /账号 1/.test(c0.foot), '卡底标出设备与账号数：' + c0.foot);
    check(/3 个客户 · 4 个项目/.test(c0.sum), '统计写清客户数与项目数：' + c0.sum.trim());
    check(!c0.copyBtn, '客户维度也去掉了「复制客户清单」按钮（按用户要求）');
    check(!c0.table, '客户维度不再渲染项目表格（避免两套列表重复）');

    /* 卡上的项目名直接进完整档案 */
    await ev(`document.querySelector('.client-proj[data-id="p2"]').click()`);
    await settle();
    const d1 = await ev(`({ view: state.projectView, id: state.selectedProjectId,
      name: (document.querySelector('.detail-name') || {}).textContent || '' })`);
    check(d1.view === 'detail' && d1.id === 'p2' && /迁移项目/.test(d1.name), '点卡内项目打开对应档案：' + d1.name);

    await ev(`document.querySelector('#topActions [data-action="project-back-table"]').click()`);
    await settle();
    const b1 = await ev(`({ dim: state.projectDim, client: state.projectClient, cards: document.querySelectorAll('.client-card').length })`);
    check(b1.dim === 'client' && b1.cards === 3 && b1.client === null, '返回表格仍停在「按客户」维度');

    /* 卡上「只看这个客户」：切回按项目并按客户名收窄，筛选条可取消 */
    await ev(`document.querySelector('.client-card [data-action="project-client-only"]').click()`);
    await settle();
    const f1 = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.project-table tbody tr'))
        .map(tr => ((tr.querySelector('.proj-open') || {}).dataset || {}).id);
      const chip = document.querySelector('[data-action="project-client-clear"]');
      return { dim: state.projectDim, client: state.projectClient, rows,
        chip: chip ? chip.textContent.trim() : '', total: (document.querySelector('.filter-bar .muted') || {}).textContent || '' };
    })()`);
    check(f1.dim === 'project' && f1.client === '广州农商银行', '「只看这个客户」切回按项目并带上客户筛选');
    check(f1.rows.sort().join(',') === 'p1,p2', '表格只剩该客户的两个项目：' + f1.rows.join(','));
    check(/客户：广州农商银行/.test(f1.chip), '筛选条显示当前客户，可点掉：' + f1.chip);

    await ev(`document.querySelector('[data-action="project-client-clear"]').click()`);
    await settle();
    const f2 = await ev(`({ client: state.projectClient, rows: document.querySelectorAll('.project-table tbody tr').length,
      chip: !!document.querySelector('[data-action="project-client-clear"]') })`);
    check(f2.client === null && f2.rows === 4 && !f2.chip, '取消客户筛选后回到全部 4 个项目');

    /* 复制客户清单按钮已撤掉，底层函数仍可用：拦下 copyText 看 TSV 内容 */
    await ev(`(() => { state.projectDim = 'client'; window.__copied = ''; window.copyText = t => { window.__copied = t; }; render(); })()`);
    await settle();
    await ev(`copyClientList()`);
    await settle();
    const cp = await ev(`(() => { const t = window.__copied || ''; const rows = t.split('\\r\\n');
      return { head: rows[0] || '', n: rows.length, first: rows[1] || '', none: rows[3] || '' }; })()`);
    check(/客户名称/.test(cp.head) && /项目（名称/.test(cp.head), '复制的表头含客户名称与项目列：' + cp.head.slice(0, 40));
    check(cp.n === 4, '一行一个客户（表头 + 3 行，实际 ' + cp.n + '）');
    check(/广州农商银行/.test(cp.first) && /莲湾中心医院安全设备采购/.test(cp.first), '客户行里带出它的项目：' + cp.first.slice(0, 50));
    check(/未填写客户/.test(cp.none), '未填写客户单独一行：' + cp.none.slice(0, 30));

    /* 单个客户的项目清单仍按项目档案列导出 */
    await ev(`(() => { window.__copied = ''; document.querySelector('[data-action="copy-client-projects"]').click(); })()`);
    await settle();
    const cp2 = await ev(`(() => { const rows = (window.__copied || '').split('\\r\\n');
      return { n: rows.length, head: rows[0] || '', names: rows.slice(1).map(r => r.split('\\t')[0]) }; })()`);
    check(/项目名称/.test(cp2.head) && cp2.n === 3, '单个客户复制 2 个项目（表头 + 2 行，实际 ' + cp2.n + '）');
    check(cp2.names.join(',') === '莲湾中心医院安全设备采购,广州农商银行迁移项目', '只含该客户的项目：' + cp2.names.join(','));

    /* 状态筛选在客户维度同样生效：只看已结项 → 只剩该客户一张卡 */
    await ev(`(() => { state.projectStatus = 'done'; state.projectClient = null; render(); })()`);
    await settle();
    const s1 = await ev(`({ cards: document.querySelectorAll('.client-card').length,
      name: (document.querySelector('.client-card .client-text b') || {}).textContent || '' })`);
    check(s1.cards === 1 && s1.name === '广州农商银行', '状态筛选在客户维度同样生效：' + s1.name);

    /* 从导航重新进入项目档案：客户筛选不带过来 */
    await ev(`(() => { state.projectStatus = 'all'; state.projectClient = '莲湾中心医院'; state.view = 'dashboard'; render(); })()`);
    await settle();
    await ev(`document.querySelector('.nav-item[data-view="projects"]').click()`);
    await settle();
    const g1 = await ev(`({ client: state.projectClient, dim: state.projectDim, rows: document.querySelectorAll('.client-card').length })`);
    check(g1.client === null && g1.rows === 3, '从导航进来清掉客户筛选，回到完整的 3 个客户');

    console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (err) {
    console.error('ERROR', err && err.message || err);
    cleanup();
    process.exit(1);
  }
})();
