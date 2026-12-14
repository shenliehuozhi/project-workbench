/* 工作内容旁的关联角标：挂上来的可能是问题，也可能是待办 / 备忘。
 * 曾经硬编码成「问题 N」，于是一条待办挂到安排上也会显示成「问题」。
 * 这里按实际类型验：问题 1 / 待办 1 / 问题 1 · 待办 2。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8817, CDP = 9352;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planbadge-'));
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

    /* 造 4 条安排：只挂问题 / 只挂待办 / 混合 / 什么都不挂。
       关系权威在 log.planIds，normalize 会回填 plan.issueIds。 */
    const built = await ev(`(() => {
      const t = todayKey();
      const proj = { id: 'p1', name: '角标测试项目', code: 'BD-1', manager: '', managerId: '', managerPhone: '',
        status: 'active', color: '#3b63e8', startDate: t, dueDate: t, note: '',
        client: { company: '测试客户', contact: '', contactId: '', phone: '', email: '', address: '' } };
      const log = (id, kind, title, planIds) => ({ id, projectId: 'p1', planId: null, assetId: null, date: t,
        kind, title, detail: '', status: 'open', solution: '', ownerId: '', owner: '',
        updates: [], reopenCount: 0, createdAt: Date.now(), updatedAt: Date.now(), resolvedAt: null,
        planIds: planIds || [] });
      const logs = [
        log('lq1', 'issue', '接口不通', ['pw1', 'pw4']),
        log('lq2', 'todo', '整理验收材料', ['pw2', 'pw4']),
        log('lq3', 'todo', '补充拓扑图', ['pw3', 'pw4'])
      ];
      const plan = (id, title) => ({ id, projectId: 'p1', date: t, period: 'allday', slot: 'allday',
        title, kinds: [], kind: 'work', status: 'todo', staffIds: [], caseNote: '', leftover: '', note: '',
        hours: 0, issueIds: [], feedback: {}, dispatch: '', dispatchRv: '', ticket: '', reviewNote: '',
        reviewedAt: null, confirmedAt: null, batchId: '', ticketNo: '', submittedAt: null, createdAt: Date.now() });
      const plans = [plan('pw1', '只挂问题'), plan('pw2', '只挂待办'), plan('pw3', '挂待办二'), plan('pw4', '问题加待办')];
      DATA = normalize({ projects: [proj], plans: plans, logs: logs, people: [], assets: [], accounts: [],
        batches: [], slots: [], events: [], attachments: [], knowledge: [], templates: [], tickets: [], copies: [] });
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      const byId = {};
      DATA.plans.forEach(p => { byId[p.id] = p.issueIds.slice(); });
      return byId;
    })()`);

    check(built && built.pw1 && built.pw1.length === 1, '只挂问题时安排关联 1 条');
    check(built && built.pw2 && built.pw2[0] === 'lq2', '只挂待办时关联的是待办那条');
    check(built && built.pw4 && built.pw4.length === 3, '混合的安排了关联 3 条');

    /* 直接看函数输出（快、能覆盖全部组合） */
    const texts = await ev(`(() => {
      const out = {};
      DATA.plans.forEach(p => {
        const el = document.createElement('div');
        el.innerHTML = issueBadgeHtml(p);
        const b = el.querySelector('.link-badge');
        out[p.id] = b ? b.textContent.trim() : '';
      });
      return out;
    })()`);
    check(texts && texts.pw1 === '问题 1', '只挂问题：角标「问题 1」（实际 ' + (texts && texts.pw1) + '）');
    check(texts && texts.pw2 === '待办 1', '只挂待办：角标「待办 1」，不再写成问题（实际 ' + (texts && texts.pw2) + '）');
    check(texts && texts.pw3 === '待办 1', '另一条待办同样显示「待办 1」');
    check(texts && texts.pw4 === '问题 1 · 待办 2', '混合时按类型分别计数（实际 ' + (texts && texts.pw4) + '）');

    /* 没有关联事项的安排不该出角标 */
    const noBadge = await ev(`(() => {
      const p = DATA.plans[0];
      const bak = p.issueIds;
      p.issueIds = [];
      const el = document.createElement('div');
      el.innerHTML = issueBadgeHtml(p);
      p.issueIds = bak;
      return el.querySelector('.link-badge') === null;
    })()`);
    check(noBadge, '没有关联事项时不显示角标');

    /* 悬停提示里也要带类型，而不是一串没有归属的标题 */
    const tip = await ev(`(() => {
      const el = document.createElement('div');
      el.innerHTML = issueBadgeHtml(DATA.plans.find(p => p.id === 'pw4'));
      return (el.querySelector('.link-badge') || {}).getAttribute
        ? el.querySelector('.link-badge').getAttribute('title') : '';
    })()`);
    check(tip && /问题：接口不通/.test(tip) && /待办：整理验收材料/.test(tip),
      '悬停提示按类型列出事项：' + String(tip || '').replace(/\n/g, ' | '));

    /* 周视图用的行内明细：标题直接列出来，而不是只给「问题 1 · 待办 2」 */
    const lines = await ev(`(() => {
      const el = document.createElement('div');
      el.innerHTML = issueLinkLinesHtml(DATA.plans.find(p => p.id === 'pw4'));
      const btns = Array.from(el.querySelectorAll('.wk-issue-link'));
      return { count: btns.length, labels: btns.map(b => b.querySelector('.pf-left-kind').textContent.trim()),
        titles: btns.map(b => b.querySelector('.wk-issue-title').textContent.trim()),
        ids: btns.map(b => b.getAttribute('data-id')),
        actions: btns.map(b => b.getAttribute('data-action')) };
    })()`);
    check(lines && lines.count === 3, '行内明细列出全部 3 条关联事项（实际 ' + (lines && lines.count) + '）');
    check(lines && lines.labels.filter(x => x === '待办').length === 2 && lines.labels.includes('问题'),
      '行内明细按实际类型标注：' + JSON.stringify(lines && lines.labels));
    check(lines && lines.titles.includes('接口不通') && lines.titles.includes('整理验收材料') && lines.titles.includes('补充拓扑图'),
      '行内明细直接显示事项标题：' + JSON.stringify(lines && lines.titles));
    check(lines && lines.actions.every(x => x === 'open-issue') && lines.ids.every(Boolean),
      '每条行内明细都能点开对应事项');

    /* 周视图表格里那一格真的渲染出来了（函数对不等于页面对） */
    const cell = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr'));
      const hit = rows.find(r => /问题加待办/.test(r.textContent || ''));
      const work = hit ? hit.querySelector('td.wk-work') : null;
      const title = work ? work.querySelector('.wk-link') : null;
      const links = work ? Array.from(work.querySelectorAll('.wk-issue-link')) : [];
      return { found: !!hit, badge: !!(work && work.querySelector('.link-badge')),
        title: title ? title.textContent.trim() : '',
        linkTexts: links.map(b => b.textContent.trim()),
        afterTitle: !!(title && links[0] && (title.compareDocumentPosition(links[0]) & Node.DOCUMENT_POSITION_FOLLOWING)) };
    })()`);
    check(cell && cell.found, '周视图表格里能找到这条安排');
    check(cell && !cell.badge, '周视图工作内容格不再显示「问题 1 · 待办 2」数量角标');
    check(cell && cell.title === '问题加待办', '工作内容标题照旧显示');
    check(cell && cell.linkTexts.length === 3 && cell.linkTexts.some(t => /接口不通/.test(t)) &&
      cell.linkTexts.some(t => /整理验收材料/.test(t)) && cell.linkTexts.some(t => /补充拓扑图/.test(t)),
      '关联事项标题直接列在工作内容下方：' + JSON.stringify(cell && cell.linkTexts));
    check(cell && cell.afterTitle, '关联事项排在工作内容标题之后');

    /* 长标题要完整换行显示，不能被单行省略号截掉 */
    const wrap = await ev(`(() => {
      const el = document.querySelector('.week-table .wk-issue-title');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { whiteSpace: cs.whiteSpace, overflowWrap: cs.overflowWrap, textOverflow: cs.textOverflow };
    })()`);
    check(wrap && wrap.whiteSpace === 'normal' && /break-word|anywhere/.test(wrap.overflowWrap),
      '关联事项标题允许换行完整显示（实际 ' + JSON.stringify(wrap) + '）');

    /* 关联到安排的事项不再混进「遗留问题」列：pw2 那条待办只挂在安排上、没在遗留里登记 */
    const linkedLeft = await ev(`(() => {
      const el = document.createElement('div');
      el.innerHTML = leftoverCellHtml(DATA.plans.find(x => x.id === 'pw2'));
      return { text: el.textContent || '', kinds: Array.from(el.querySelectorAll('.wk-left-kind')).length };
    })()`);
    check(linkedLeft && !/整理验收材料/.test(linkedLeft.text) && linkedLeft.kinds === 0,
      '仅关联到安排的待办不显示在遗留问题列（工作内容列行内明细照常显示）');

    /* 真正「登记在遗留里」的事项仍按 kind 显示：给它补一条带 leftoverPlanId 的待办 */
    const left = await ev(`(() => {
      DATA.logs.push({ id: 'lq_reg', projectId: 'p1', planId: null, assetId: null, date: todayKey(),
        kind: 'todo', title: '遗留登记的待办', detail: '', status: 'open', solution: '', ownerId: '', owner: '',
        updates: [], reopenCount: 0, createdAt: Date.now(), updatedAt: Date.now(), resolvedAt: null,
        planIds: [], leftoverPlanId: 'pw2' });
      const el = document.createElement('div');
      el.innerHTML = leftoverCellHtml(DATA.plans.find(x => x.id === 'pw2'));
      return {
        kinds: Array.from(el.querySelectorAll('.wk-left-kind')).map(x => x.textContent.trim()),
        title: (el.querySelector('.wk-left-link') || {}).textContent || ''
      };
    })()`);
    check(left && left.kinds.length === 1 && left.kinds[0] === '待办',
      '遗留列对本条遗留登记的待办显示「待办」（' + (left && left.kinds.join(',')) + '）');
    check(left && /遗留登记的待办/.test(left.title), '遗留列显示的是这条遗留登记事项的标题');

  } catch (e) {
    fail++;
    console.log('FAIL  异常：' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n关联事项角标类型回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exit(fail ? 1 : 0);
  }
})();
