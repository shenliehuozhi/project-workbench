/* 项目档案 · 项目经理维度回归：
 * 同一经理的项目归一张卡（人员档案姓名优先、回落手填文本）、未指定经理垫底、
 * 点项目进档案、卡上复制清单 / 「只看这个经理」能收窄再取消，筛选在三维度同一口径。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8932, CDP = 9432;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projmgr-'));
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
      const mk = (id, name, code, status, company, manager, managerId, phone) => ({
        id, name, code, status, color: '#3b63e8', manager, managerId, managerPhone: phone,
        client: { company, contact: company ? '陈工' : '', phone: company ? '020-12345678' : '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'manager';
      state.projectKeyword = ''; state.projectStatus = 'all';
      state.projectClient = null; state.projectManager = null;
      DATA.projects = [
        mk('p1', '莲湾中心医院安全设备采购', 'LW-001', 'active', '莲湾中心医院', '陈磊', 'pe1', '13800000000'),
        mk('p2', '广州农商银行迁移项目', 'NS-002', 'active', '广州农商银行', '陈磊', 'pe1', '13800000000'),
        mk('p3', '手填经理同名项目', 'SF-003', 'done', '松山湖材料实验室', '陈磊', '', ''),
        mk('p4', '周敏负责的暂停项目', 'ZM-004', 'paused', '南方电网', '周敏', 'pe2', '13900000000'),
        mk('p5', '临时排查（经理待补）', '', 'active', '', '', '', '')
      ];
      DATA.people = [
        { id: 'pe1', name: '陈磊', phone: '13800000000', role: '项目经理' },
        { id: 'pe2', name: '周敏', phone: '13900000000', role: '项目经理' }
      ];
      DATA.plans = [
        { id: 'pl1', projectId: 'p1', date: day(-1), title: '设备上架', status: 'done', createdAt: Date.now() - 86400000 }
      ];
      DATA.logs = [
        { id: 'lg1', projectId: 'p1', date: day(-2), kind: 'issue', title: '会话不同步', status: 'open',
          createdAt: Date.now() - 2 * 86400000, updatedAt: Date.now(), updates: [] },
        { id: 'lg2', projectId: 'p4', date: day(-2), kind: 'todo', title: '补一份巡检表', status: 'open',
          createdAt: Date.now() - 2 * 86400000, updates: [] }
      ];
      DATA.assets = [{ id: 'as1', projectId: 'p1', sn: 'SN-001', model: 'ADS-X3', stage: 'warranty', licenses: [] }];
      DATA.accounts = [{ id: 'ac1', projectId: 'p1', assetId: 'as1', platform: 'ADS', username: 'admin',
        accountType: '系统管理员', status: 'active', expireDate: '' }];
      DATA.events = [];
      render();
    })()`);
    await settle();

    /* ---------- 1. 三维度切换与副标题 ---------- */
    const seg = await ev(`(() => ({
      dim: state.projectDim,
      labels: Array.from(document.querySelectorAll('[data-action="project-dim"]')).map(b => b.textContent.trim()),
      active: (document.querySelector('[data-action="project-dim"].active') || {}).textContent || '',
      sub: document.querySelector('.page-head .sub, .page-sub, header .sub') ? '' : ''
    }))()`);
    check(seg.labels.join('/') === '按项目/按客户/按项目经理', '维度切换有按项目 / 按客户 / 按项目经理三档：' + seg.labels.join('/'));
    check(seg.active === '按项目经理' && seg.dim === 'manager', '默认进入按项目经理视图');

    /* ---------- 2. 分组：人员档案姓名优先、手填同名并组、未指定经理垫底 ---------- */
    const c0 = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.mgr-card'));
      return {
        count: cards.length,
        names: cards.map(c => c.querySelector('.client-text b').textContent),
        nums: cards.map(c => Array.from(c.querySelectorAll('.client-nums .tag')).map(t => t.textContent.trim()).join('/')),
        projs: cards.map(c => Array.from(c.querySelectorAll('.client-proj .cp-name')).map(n => n.textContent)),
        metas: cards.map(c => c.querySelector('.client-sub').textContent.trim()),
        facts: cards.map(c => c.querySelector('.client-facts').textContent.replace(/\\s+/g, ' ').trim()),
        counts: (document.querySelector('.filter-bar .muted') || {}).textContent || ''
      };
    })()`);
    check(c0.count === 3, '三个分组：陈磊 / 周敏 / 未指定经理，不是五个项目各一张卡：' + c0.count);
    check(c0.names.join('/') === '陈磊/周敏/未指定经理', '未指定经理垫底，其余按最近活动倒序：' + c0.names.join('/'));
    check(c0.projs[0].length === 3, '人员档案关联 + 手填同名的三条都归到陈磊：' + JSON.stringify(c0.projs[0]));
    check(c0.nums[0] === '3 个项目/进行中 2', '经理卡头显示项目数与进行中数：' + c0.nums[0]);
    check(/13800000000/.test(c0.metas[0]) && /3 个客户/.test(c0.metas[0]),
      '卡头副行显示电话与覆盖客户数：' + c0.metas[0]);
    check(/未结问题 1/.test(c0.facts[0]) && /设备 1/.test(c0.facts[0]) && /账号 1/.test(c0.facts[0]),
      '卡底汇总未结问题 / 设备 / 账号：' + c0.facts[0]);
    check(/3 位项目经理 · 5 个项目/.test(c0.counts), '统计文案写清经理数与项目数：' + c0.counts);

    /* ---------- 3. 项目行：客户名小字 + 进度 + 状态，点进完整档案 ---------- */
    const row = await ev(`(() => {
      const el = document.querySelector('.mgr-card .client-proj');
      return {
        cust: el.querySelector('.cp-sub-cust').textContent.trim(),
        code: el.querySelector('.cp-code').textContent.trim(),
        status: el.querySelector('.tag').textContent.trim(),
        prog: el.querySelector('.cp-prog em').textContent.trim(),
        id: el.dataset.id
      };
    })()`);
    check(row.cust === '莲湾中心医院' && /LW-001/.test(row.code) && row.prog.indexOf('%') > 0,
      '项目行同时给出编号 / 客户 / 进度 / 状态：' + JSON.stringify(row));
    await ev(`document.querySelector('.mgr-card .client-proj').click()`); await settle();
    check(await ev(`state.projectView === 'detail' && state.selectedProjectId === 'p1'`),
      '点项目名打开完整档案');
    await ev(`(() => { state.projectView = 'table'; state.projectDim = 'manager'; render(); })()`); await settle();

    /* ---------- 4. 复制这位经理的项目清单 ---------- */
    await ev(`(() => { window.__copied = ''; window.copyText = t => { window.__copied = t; }; })()`);
    await ev(`document.querySelector('.mgr-card [data-action="copy-manager-projects"]').click()`);
    const copied = await ev(`window.__copied`);
    check(typeof copied === 'string' && copied.indexOf('项目名称') >= 0 &&
      copied.indexOf('LW-001') >= 0 && copied.indexOf('NS-002') >= 0 && copied.indexOf('SF-003') >= 0 &&
      copied.indexOf('ZM-004') < 0, '复制清单只含陈磊的三条项目，不含别的经理：' + String(copied).slice(0, 90));

    /* ---------- 5. 经理卡「只看这个经理」→ 按项目筛选 → 取消 ---------- */
    await ev(`document.querySelector('.mgr-card [data-action="project-manager-only"]').click()`); await settle();
    const f1 = await ev(`(() => ({
      dim: state.projectDim, mgr: state.projectManager, kw: state.projectKeyword,
      rows: document.querySelectorAll('.project-table tbody tr').length,
      chip: (document.querySelector('[data-action="project-manager-clear"]') || {}).textContent || ''
    }))()`);
    check(f1.dim === 'project' && f1.mgr === '陈磊' && f1.rows === 3,
      '点放大镜切回按项目表格，只留下这位经理的三条：' + JSON.stringify(f1));
    check(/陈磊/.test(f1.chip), '筛选条摆出「经理：陈磊 ×」，随时可取消：' + f1.chip);
    await ev(`document.querySelector('[data-action="project-manager-clear"]').click()`); await settle();
    const f2 = await ev(`({ mgr: state.projectManager, rows: document.querySelectorAll('.project-table tbody tr').length })`);
    check(f2.mgr == null && f2.rows === 5, '取消筛选后恢复全部五个项目：' + JSON.stringify(f2));

    /* ---------- 6. 关键词 / 状态在三维度同一口径，切换不清筛选 ---------- */
    await ev(`(() => { state.projectDim = 'manager'; state.projectKeyword = '周敏'; render(); })()`); await settle();
    const kw = await ev(`({ cards: document.querySelectorAll('.mgr-card').length,
      names: Array.from(document.querySelectorAll('.mgr-card .client-text b')).map(x => x.textContent) })`);
    check(kw.cards === 1 && kw.names[0] === '周敏', '关键词搜索在经理卡里同样生效：' + JSON.stringify(kw));
    await ev(`(() => { state.projectDim = 'client'; render(); })()`); await settle();
    check(await ev(`state.projectKeyword === '周敏'`), '切换到客户维度不清掉关键词');
    await ev(`(() => { state.projectKeyword = ''; state.projectStatus = 'paused'; state.projectDim = 'manager'; render(); })()`); await settle();
    const st = await ev(`({ cards: document.querySelectorAll('.mgr-card').length,
      names: Array.from(document.querySelectorAll('.mgr-card .client-text b')).map(x => x.textContent) })`);
    check(st.cards === 1 && st.names[0] === '周敏', '状态筛选在经理卡里同样生效：' + JSON.stringify(st));
    await ev(`(() => { state.projectStatus = 'all'; state.projectKeyword = '不存在的关键词'; render(); })()`); await settle();
    check(await ev(`document.querySelectorAll('.mgr-card').length === 0 && /没有匹配的项目经理/.test(document.body.textContent)`),
      '无匹配时给出「没有匹配的项目经理」空状态');

    /* ---------- 7. 未指定经理卡不提供「只看」入口 ---------- */
    await ev(`(() => { state.projectKeyword = ''; render(); })()`); await settle();
    const none = await ev(`(() => {
      const c = Array.from(document.querySelectorAll('.mgr-card')).find(x => x.querySelector('.client-text b').textContent === '未指定经理');
      return c ? { only: c.querySelectorAll('[data-action="project-manager-only"]').length,
        copy: c.querySelectorAll('[data-action="copy-manager-projects"]').length } : null;
    })()`);
    check(none && none.only === 0 && none.copy === 1,
      '未指定经理卡只给复制入口，不给按空经理筛选的入口：' + JSON.stringify(none));

    console.log(`\n通过 ${pass} / ${pass + fail}，失败 ${fail}`);
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
