/* 项目档案 · 工作安排进展表：表格列 / 内容并排 / 时间线跳转 / 导出。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8817, CDP = 9351;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pprog-'));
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

    await ev(`(() => {
      const mk = (id, name) => ({
        id, name, code: 'CODE-' + id, status: 'active', color: '#3b63e8', manager: '梁景辉', managerPhone: '',
        client: { company: '广州期货交易所', contact: '', phone: '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      state.projectKeyword = ''; state.timelineFilter = 'all';
      DATA.projects = [mk('p1', '广期所ADS+UTS采购项目')];
      DATA.people = [
        { id: 'u1', name: '梁景辉', type: 'internal', role: '实施' },
        { id: 'u2', name: '张伟', type: 'internal', role: '实施' }
      ];
      DATA.logs = [];
      DATA.plans = [
        { id: 'a1', projectId: 'p1', date: '2026-11-20', period: 'morning', title: 'UTS-NDR策略优化',
          status: 'done', staffIds: ['u1'], caseNote: '现场完成策略库导入，客户确认三组策略生效。',
          leftover: '备用机策略尚未同步', createdAt: 1,
          feedback: { at: 1000, status: 'done', note: '' } },
        { id: 'a2', projectId: 'p1', date: '2026-11-18', period: 'afternoon', title: 'ADS培训',
          status: 'part', staffIds: ['u2'], caseNote: '完成第一阶段培训', leftover: '', createdAt: 2 },
        { id: 'a3', projectId: 'p1', date: '2026-11-24', period: 'allday', title: '光纤交换机实施',
          status: 'todo', staffIds: [], caseNote: '', leftover: '', createdAt: 3 }
      ];
      render();
    })()`);

    // 1. 进展表存在、全宽、列头齐全
    const g = await ev(`(() => {
      const card = document.getElementById('projectProgressCard');
      const table = card && card.querySelector('.pp-table');
      return {
        hasCard: !!card,
        hasTable: !!table,
        isSingleCols: !!document.querySelector('.project-layout-single'),
        heads: table ? Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim()) : [],
        rows: table ? table.querySelectorAll('tbody tr').length : 0,
        fullWidth: card ? card.getBoundingClientRect().width : 0,
        wrapW: card ? (card.querySelector('.pp-table-wrap') || {}).clientWidth || 0 : 0,
        hasExport: !!(card && card.querySelector('[data-action="project-plan-export"]')),
        hasNew: !!(card && card.querySelector('[data-action="new-plan"]')),
        oldList: document.querySelectorAll('.detail-panels .mini-title').length
          ? Array.from(document.querySelectorAll('.detail-panels .mini-title')).map(e => e.textContent.trim()) : []
      };
    })()`);
    check(g.hasCard && g.hasTable && g.isSingleCols, '项目档案渲染工作安排进展表（全宽单列布局）');
    check(['工作内容', '工作总结 / 现场情况', '遗留问题'].every(h => g.heads.indexOf(h) >= 0),
      '表头含工作内容 / 工作总结 / 遗留问题：' + g.heads.join(' | '));
    check(g.rows === 3, '三条安排全部进表，不是只取最近 30 条列表');
    check(g.hasExport && g.hasNew, '进展表带导出与新增安排入口');
    check(g.oldList.indexOf('任务 / 工作安排') < 0, '旧的「任务 / 工作安排」简略列表已移除，不重复');

    // 2. 按日期倒序，正文与遗留问题并列可对照
    const r = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.pp-table tbody tr'));
      return rows.map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim()));
    })()`);
    check(r[0][0].indexOf('11-24') >= 0 && r[1][0].indexOf('11-20') >= 0 && r[2][0].indexOf('11-18') >= 0,
      '按日期倒序：11-24 → 11-20 → 11-18');
    check(r[1][2].indexOf('UTS-NDR策略优化') >= 0 && r[1][3].indexOf('策略库导入') >= 0 && r[1][4].indexOf('备用机策略尚未同步') >= 0,
      '同一行里工作内容 / 工作总结 / 遗留问题并列展示');
    check(r[1][7].indexOf('已交代') >= 0 && r[2][7].indexOf('未交代') >= 0, '反馈状态按条目标注');
    check(r[0][3] === '—', '没有工作总结的条目（11-24）显示占位符');
    /* 日期与星期并排一行：两点在同一基线上、星期紧跟日期右侧，不再上下两行 */
    const dline = await ev(`(() => {
      const cell = document.querySelector('.pp-table .pp-date');
      const s = cell.querySelector('span'), e = cell.querySelector('em');
      const rs = s.getBoundingClientRect(), re = e.getBoundingClientRect();
      return { sameLine: Math.abs(rs.top - re.top) < 8, afterDate: re.left >= rs.right - 1,
        gap: Math.round(re.left - rs.right), text: cell.textContent.trim() };
    })()`);
    check(dline.sameLine && dline.afterDate && dline.gap <= 12,
      '日期与星期并排一行（不再上下两行）：' + dline.text);
    const clickable = await ev(`(() => {
      const tr = document.querySelectorAll('.pp-table tbody tr')[1];
      const cells = tr.querySelectorAll('td.pp-fb-cell');
      return { n: cells.length, ids: Array.from(cells).map(c => c.dataset.id),
        acts: Array.from(cells).map(c => c.dataset.action) };
    })()`);
    check(clickable.n === 2 && clickable.ids.every(x => x === 'a1') &&
      clickable.acts.every(x => x === 'plan-feedback'), '工作总结 / 遗留问题两列可点击进入反馈编辑');

    // 3. 时间线「安排」筛选下有跳转入口，点它进入进展表并滚动定位
    await ev(`openProjectTimeline('p1')`);
    await ev(`document.querySelector('[data-action="timeline-filter"][data-value="plan"]').click()`);
    const hint = await ev(`(() => {
      const b = document.querySelector('.tl-plan-hint [data-action="goto-plan-progress"]');
      return { has: !!b, text: b ? b.textContent.trim() : '' };
    })()`);
    check(hint.has && /进展表/.test(hint.text), '时间线筛「安排」时显示进展表入口：' + hint.text);
    const noHint = await ev(`(() => { document.querySelector('[data-action="timeline-filter"][data-value="all"]').click();
      return !document.querySelector('.tl-plan-hint'); })()`);
    check(noHint, '切回「全部」后入口消失，不干扰其它筛选');

    const jump = await ev(`(() => {
      document.querySelector('[data-action="timeline-filter"][data-value="plan"]').click();
      document.querySelector('.tl-plan-hint [data-action="goto-plan-progress"]').click();
      return { modal: !document.getElementById('modalLayer').hidden, view: state.view, pv: state.projectView,
        card: !!document.getElementById('projectProgressCard') };
    })()`);
    check(!jump.modal && jump.view === 'projects' && jump.pv === 'detail' && jump.card,
      '点「打开工作安排进展表」关弹窗、进入项目档案并定位到进展表');

    // 4. 导出按钮存在且带项目 id
    const exp = await ev(`(() => {
      const b = document.querySelector('[data-action="project-plan-export"]');
      return { id: b ? b.dataset.id : '', fn: typeof exportProjectPlanProgress };
    })()`);
    check(exp.id === 'p1' && exp.fn === 'function', '导出按钮带项目 id，导出函数可用');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n项目安排进展表回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
