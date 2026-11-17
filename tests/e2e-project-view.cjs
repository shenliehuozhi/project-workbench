/* 项目档案 · 两级视图回归：表格总览 → 点击展开完整档案 → 返回表格。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8803, CDP = 9337;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projview-'));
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
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成');

    await ev(`(() => {
      const mk = (id, name, status) => ({
        id, name, code: 'CODE-' + id, status, color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company: '广州农商银行', contact: '陈工', phone: '020-12345678', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      state.view = 'projects'; state.projectView = 'table'; state.projectKeyword = ''; state.projectStatus = 'all';
      DATA.projects = [mk('p1','莲湾中心医院安全设备采购','active'), mk('p2','松山湖材料实验室网络建设','done'), mk('p3','广州农商银行迁移项目','paused')];
      /* 最近活动：p1 一小时前跟进过问题；p2 五天前做过安排；p3 只有三十天后的排期 */
      DATA.plans = [
        { id: 'pl2', projectId: 'p2', date: day(-5), title: '策略调优', status: 'done', createdAt: Date.now() - 5 * 86400000 },
        { id: 'pl3', projectId: 'p3', date: day(30), title: '上线割接', status: 'todo', createdAt: Date.now() - 40 * 86400000 }
      ];
      DATA.logs = [
        { id: 'lg1', projectId: 'p1', date: day(-3), kind: 'issue', title: '会话不同步', status: 'open',
          createdAt: Date.now() - 3 * 86400000, updatedAt: Date.now() - 3600000, updates: [] }
      ];
      DATA.events = [];
      render();
    })()`);

    const t0 = await ev(`({ order: Array.from(document.querySelectorAll('.project-table tbody tr'))
        .map(tr => ((tr.querySelector('.proj-open') || {}).dataset || {}).id),
      head: Array.from(document.querySelectorAll('.project-table thead th')).map(th => th.textContent),
      actCell: (document.querySelector('.project-table tbody tr td:nth-child(9)') || {}).textContent || '' })`);
    check(t0.order.join(',') === 'p1,p3,p2',
      '表格按最近活动倒序：刚跟进过的 p1 → 只有未来排期的 p3 → 五天前的 p2（实际 ' + t0.order.join(',') + '）');
    check(t0.head.indexOf('最近活动') >= 0, '表头新增「最近活动」列');
    check(/小时前|刚刚/.test(t0.actCell.trim()), '最近活动列显示相对时间：' + t0.actCell.trim());

    const t1 = await ev(`({ rows: document.querySelectorAll('.project-table tbody tr').length,
      detail: !!document.querySelector('.detail-head'),
      title: document.getElementById('pageSub').textContent,
      backTop: document.querySelectorAll('#topActions [data-action="project-back-table"]').length })`);
    check(t1.rows === 3 && !t1.detail, '默认进入表格总览：3 行项目、不显示完整档案');
    check(/点击一行查看完整档案/.test(t1.title), '副标题提示点击行展开档案');
    check(t1.backTop === 0, '表格视图顶部没有「返回表格」按钮');

    await ev(`document.querySelector('.proj-open[data-id="p2"]').click()`);
    const t2 = await ev(`({ view: state.projectView, id: state.selectedProjectId,
      detail: !!document.querySelector('.detail-head'),
      name: (document.querySelector('.detail-name') || {}).textContent || '',
      backTop: document.querySelectorAll('#topActions [data-action="project-back-table"]').length,
      backInline: document.querySelectorAll('.detail-actions [data-action="project-back-table"]').length })`);
    check(t2.view === 'detail' && t2.id === 'p2' && t2.detail && /松山湖材料实验室/.test(t2.name),
      '点击项目名展开完整档案并选中对应项目');
    check(t2.backTop === 1 && t2.backInline === 1, '档案页顶部与标题区各有一个「返回表格」入口');

    /* 进了档案就不再摆左侧项目列表：改单列铺满，靠标题区「切换项目」搜索切换 */
    const t2b = await ev(`(() => {
      const btn = document.querySelector('.detail-actions [data-action="switch-project"]');
      const layout = document.querySelector('.project-layout');
      return {
        items: document.querySelectorAll('.proj-item').length,
        single: !!document.querySelector('.project-layout-single'),
        cols: layout ? getComputedStyle(layout).gridTemplateColumns : '',
        btn: !!btn, btnText: btn ? btn.textContent.trim() : ''
      };
    })()`);
    check(t2b.items === 0, '进入档案后不再显示左侧项目列表');
    check(t2b.single && t2b.cols.split(' ').length === 1, '档案页改为单列铺满（' + t2b.cols + '）');
    check(t2b.btn && /切换项目/.test(t2b.btnText), '标题区保留「切换项目」入口：' + t2b.btnText);

    await ev(`document.querySelector('.detail-actions [data-action="switch-project"]').click()`);
    const sw = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('[data-proj-switch-row]'));
      return {
        open: !document.getElementById('modalLayer').hidden,
        head: (document.querySelector('.modal-title') || {}).textContent || '',
        order: rows.map(r => r.dataset.id),
        cur: rows.filter(r => r.classList.contains('is-cur')).map(r => r.dataset.id),
        acts: rows.map(r => (r.querySelector('.proj-switch-act') || {}).textContent || ''),
        focused: document.activeElement === document.querySelector('[data-proj-switch-search]')
      };
    })()`);
    check(sw.open && /切换项目/.test(sw.head), '点「切换项目」打开搜索弹窗：' + sw.head);
    check(sw.order.join(',') === 'p1,p3,p2', '弹窗里按最近活动排序：' + sw.order.join(','));
    check(sw.cur.join(',') === 'p2', '当前项目 p2 标为「当前」并高亮');
    check(sw.focused, '打开弹窗即聚焦搜索框，可直接打字');
    check(/小时前|刚刚/.test(sw.acts[0] || ''), '每行标出最近活动时间：' + sw.acts[0]);

    const swFilter = await ev(`(() => {
      const inp = document.querySelector('[data-proj-switch-search]');
      const vis = () => Array.from(document.querySelectorAll('[data-proj-switch-row]'))
        .filter(r => !r.hidden).map(r => r.dataset.id);
      const type = v => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
      type('莲湾'); const a = vis();
      type('zzz'); const b = vis(); const empty = !document.querySelector('[data-proj-switch-empty]').hidden;
      type(''); const all = vis();
      return { a: a, b: b, empty: empty, all: all.length };
    })()`);
    check(swFilter.a.join(',') === 'p1', '输入关键词即时过滤（莲湾 → p1）：' + swFilter.a.join(','));
    check(swFilter.b.length === 0 && swFilter.empty, '没有匹配时给出空提示');
    check(swFilter.all === 3, '清空关键词恢复全部项目');

    const swPick = await ev(`(() => {
      const inp = document.querySelector('[data-proj-switch-search]');
      inp.value = '莲湾'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-proj-switch-row]:not([hidden])').click();
      return { id: state.selectedProjectId, view: state.projectView,
        modal: !document.getElementById('modalLayer').hidden,
        name: (document.querySelector('.detail-name') || {}).textContent || '',
        items: document.querySelectorAll('.proj-item').length };
    })()`);
    check(swPick.id === 'p1' && swPick.view === 'detail', '搜索后点一行直接切到该项目（不用回表格）');
    check(!swPick.modal && /莲湾/.test(swPick.name), '切换后弹窗关闭并渲染新档案：' + swPick.name.trim());
    check(swPick.items === 0, '切换后依旧不显示左侧列表');

    /* 回车进第一条：回到 p2 继续后续用例 */
    await ev(`(() => {
      document.querySelector('.detail-actions [data-action="switch-project"]').click();
      const inp = document.querySelector('[data-proj-switch-search]');
      inp.value = '松山湖'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`);
    const swEnter = await ev(`({ id: state.selectedProjectId,
      modal: !document.getElementById('modalLayer').hidden })`);
    check(swEnter.id === 'p2' && !swEnter.modal, '搜索后回车直接进第一条（p2）');

    /* 两张卡片右上角都要有快捷新增：「+ 记安排」「+ 记待办」，和下方资产卡的「+ 登记设备」一致 */
    const quick = await ev(`(() => {
      const heads = Array.from(document.querySelectorAll('.detail-panels .card .mini-head'));
      const find = txt => heads.find(h => ((h.querySelector('.mini-title') || {}).textContent || '').indexOf(txt) >= 0);
      const planHead = find('任务 / 工作安排'), logHead = find('问题 / 待办 / 备忘');
      const planBtn = planHead && planHead.querySelector('[data-action="new-plan"]');
      const logBtn = logHead && logHead.querySelector('[data-action="new-log"]');
      const acts = planHead && planHead.querySelector('.mini-acts');
      return {
        plan: !!planBtn, log: !!logBtn,
        planText: planBtn ? planBtn.textContent.trim() : '',
        logText: logBtn ? logBtn.textContent.trim() : '',
        planProject: planBtn ? planBtn.dataset.project : '',
        logKind: logBtn ? logBtn.dataset.kind : '',
        logProject: logBtn ? logBtn.dataset.project : '',
        pillInside: !!acts && !!acts.querySelector('.count-pill')
      };
    })()`);
    check(quick.plan && quick.log, '「任务 / 工作安排」「问题 / 待办 / 备忘」都有快捷新增入口');
    check(/记安排/.test(quick.planText) && /记待办/.test(quick.logText),
      '按钮文案：' + quick.planText + ' / ' + quick.logText);
    check(quick.pillInside, '数量与新增按钮在同一行右侧');
    check(quick.planProject === 'p2' && quick.logProject === 'p2', '两个入口都带上了当前项目 p2');
    check(quick.logKind === 'todo', '待办入口预置 kind=todo（可在弹窗里改成问题 / 备忘）');

    await ev(`document.querySelector('.detail-panels [data-action="new-plan"]').click()`);
    const qp = await ev(`({ open: !!document.getElementById('formPlan'),
      project: (document.querySelector('#formPlan input[name="projectId"]') || {}).value || '' })`);
    check(qp.open && qp.project === 'p2', '点「+ 记安排」直接打开新增安排并带出项目 p2（' + qp.project + '）');
    await ev(`closeModal()`);

    await ev(`document.querySelector('.detail-panels [data-action="new-log"]').click()`);
    const ql = await ev(`({ open: !!document.getElementById('formLogEdit'),
      kind: (document.querySelector('#formLogEdit select[name="kind"]') || {}).value || '',
      project: (document.querySelector('#formLogEdit select[name="projectId"]') || {}).value || '' })`);
    check(ql.open && ql.kind === 'todo' && ql.project === 'p2',
      '点「+ 记待办」打开新增待办，类型 todo 与项目 p2 都已带出');
    await ev(`closeModal()`);

    await ev(`document.querySelector('.detail-actions [data-action="project-back-table"]').click()`);
    const t3 = await ev(`({ view: state.projectView, rows: document.querySelectorAll('.project-table tbody tr').length,
      detail: !!document.querySelector('.detail-head') })`);
    check(t3.view === 'table' && t3.rows === 3 && !t3.detail, '点击返回后回到表格总览');

    await ev(`document.querySelector('[data-action="project-status"][data-value="done"]').click()`);
    const t4 = await ev(`({ rows: document.querySelectorAll('.project-table tbody tr').length,
      status: state.projectStatus })`);
    check(t4.status === 'done' && t4.rows === 1, '按状态筛选：已结项只剩 1 行');
    await ev(`document.querySelector('[data-action="project-status"][data-value="all"]').click()`);

    await ev(`openEntity('project', 'p1')`);
    const t5 = await ev(`({ view: state.projectView, id: state.selectedProjectId,
      name: (document.querySelector('.detail-name') || {}).textContent || '' })`);
    check(t5.view === 'detail' && t5.id === 'p1' && /莲湾中心医院/.test(t5.name),
      '从其它页面跳转项目时直接进入完整档案');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n项目两级视图回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
