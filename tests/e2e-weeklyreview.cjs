/* 「每周回顾」 + 待办 7 天自动归档 回归
 * 覆盖：概览五类计数（备忘 / 项目没下一步 / 等待超期 / 顺延≥2 / 排了没交代）/
 *       点计数项跳到对应清单 / 全清时给一句结论 /
 *       完成满 7 天自动归档（标记 archivedAuto）/ 未满 7 天不动 / 归档页显示「自动归档」。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8906, CDP = 8923;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wr-e2e-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__wrErr = [];
      window.addEventListener('error', e => window.__wrErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__wrErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------------- 1. 概览卡片结构 ---------------- */
    const base = await ev(`(() => {
      state.view = 'dashboard'; render();
      const card = document.querySelector('.wr-card');
      const items = card ? Array.from(card.querySelectorAll('.wr-item')) : [];
      return {
        has: !!card, n: items.length,
        titles: items.map(b => b.querySelector('span').textContent),
        nums: items.map(b => Number(b.querySelector('b').textContent)),
        width: card ? Math.round(card.getBoundingClientRect().width) : 0
      };
    })()`);
    check(base.has, '工作概览出现「每周回顾」卡');
    check(base.n === 5, '五类回顾项都在：' + base.n);
    check(base.titles.join('|') === '待整理备忘|项目没下一步|等待超期|顺延 ≥2 次|排了没交代',
      '五项顺序按 GTD 回顾顺序排：' + base.titles.join(' / '));
    check(base.width > 600, '卡片占满内容区，不是被挤成窄条：' + base.width + 'px');

    /* ---------------- 2. 五类各自能被捞出来 ---------------- */
    const counted = await ev(`(() => {
      const day = 86400000;
      const read = () => {
        const items = Array.from(document.querySelectorAll('.wr-item'));
        return items.map(b => Number(b.querySelector('b').textContent));
      };
      const before = read();
      /* 一条没收拾的备忘 */
      DATA.logs.push({ id: 'wr_memo', kind: 'note', status: 'open', title: '回顾用备忘',
        date: todayKey(), createdAt: Date.now(), updatedAt: Date.now(), updates: [], planIds: [] });
      /* 一个进行中但既没有待办 / 问题、也没有未来安排的项目 */
      DATA.projects.push({ id: 'wr_proj', name: '回顾用空项目', code: 'WR-1', status: 'active',
        color: '#3b63e8', startDate: todayKey(), dueDate: '', manager: '', managerId: '',
        client: { company: '自测客户' }, note: '' });
      /* 一条等确认超过 3 天的问题 */
      DATA.logs.push({ id: 'wr_wait', kind: 'issue', status: 'waiting', title: '回顾用等待问题',
        date: todayKey(), createdAt: Date.now() - 5 * day, updatedAt: Date.now() - 4 * day,
        updates: [], planIds: [] });
      /* 一条连续顺延两次、现在仍在做的安排（末端 status=todo 才不会被退场过滤） */
      DATA.plans.push({ id: 'wr_c0', title: '回顾用顺延根', date: '2026-01-05', period: 'allday', status: 'carry', createdAt: 1 });
      DATA.plans.push({ id: 'wr_c1', title: '回顾用顺延一', date: '2026-01-08', period: 'allday', status: 'carry', carryFrom: 'wr_c0', createdAt: 2 });
      DATA.plans.push({ id: 'wr_c2', title: '回顾用顺延二', date: '2026-12-30', period: 'allday', status: 'todo', carryFrom: 'wr_c1', createdAt: 3 });
      /* 一条 8 天前排了、到现在还没交代的安排 */
      DATA.plans.push({ id: 'wr_late', title: '回顾用没交代', date: toKey(new Date(Date.now() - 8 * day)),
        period: 'morning', status: 'todo', createdAt: 4 });
      render();
      const after = read();
      return { before, after,
        delta: after.map((v, i) => v - before[i]),
        total: (document.querySelector('.wr-card .section-desc') || {}).textContent || '' };
    })()`);
    check(counted.delta.join(',') === '1,1,1,1,1',
      '五类各 +1：备忘 / 项目没下一步 / 等待超期 / 顺延 / 没交代：' + JSON.stringify(counted.delta));
    check(/共 \d+ 项待清/.test(counted.total), '卡头写清一共几项待清：' + counted.total);

    /* waiting 项单独确认：种子数据里可能已有等待中的问题，只验增量 */
    const waitDelta = await ev(`(() => {
      const before = Number(document.querySelectorAll('.wr-item')[2].querySelector('b').textContent);
      DATA.logs.push({ id: 'wr_wait2', kind: 'issue', status: 'waiting', title: '回顾用等待问题二',
        date: todayKey(), createdAt: Date.now() - 6 * 86400000, updatedAt: Date.now() - 5 * 86400000,
        updates: [], planIds: [] });
      render();
      const after = Number(document.querySelectorAll('.wr-item')[2].querySelector('b').textContent);
      return { before, after };
    })()`);
    check(waitDelta.after === waitDelta.before + 1,
      '「等待超期」把等确认超过 3 天的问题算进来：' + JSON.stringify(waitDelta));

    /* ---------------- 2.5 顺延过但已完成的不再算「卡住了」 ---------------- */
    const doneCarry = await ev(`(() => {
      const read = () => Number(document.querySelectorAll('.wr-item')[3].querySelector('b').textContent);
      const titles = () => Array.from(document.querySelectorAll('.wr-card .fu-row')).map(r => r.textContent);
      const before = read();
      const p = DATA.plans.find(x => x.id === 'wr_c2');
      p.status = 'done';
      render();
      const after = read();
      const hit = titles().some(t => /回顾用顺延二/.test(t));
      const html = dayPlanRowHtml(p);
      p.status = 'todo';
      render();
      return { before, after, hit, back: read(),
        tagGray: /class="tag tag-gray" title="这条前后顺延过 2 次，已经完成">顺延 2 次/.test(html),
        tagRed: /class="tag tag-red"[^>]*>顺延 2 次/.test(html) };
    })()`);
    check(doneCarry.after === doneCarry.before - 1 && !doneCarry.hit,
      '顺延过两次、已经做完的安排不再挂进「连续顺延，卡住了」：' + JSON.stringify(doneCarry));
    check(doneCarry.back === doneCarry.before,
      '改回未开始后又回到「卡住了」，口径跟工作是否完成走：' + doneCarry.back + ' / ' + doneCarry.before);
    check(doneCarry.tagGray && !doneCarry.tagRed,
      '已完成的行里「顺延 N 次」退成灰标签，不再用红标催处理：' + JSON.stringify(doneCarry));


    /* ---------------- 3. 点计数项能到对应清单 ---------------- */
    const jump = await ev(`(async () => {
      state.view = 'dashboard'; state.issueTab = 'todo'; state.itemProject = 'p1'; render();
      document.querySelectorAll('.wr-item')[0].click();
      await new Promise(r => setTimeout(r, 200));
      const card = document.querySelector('.memo-card');
      const arch = card ? card.querySelector('.memo-foot .memo-arch') : null;
      return { view: state.view, tab: state.issueTab, itemProject: state.itemProject,
        active: !!document.querySelector('.tabs-bar .tab.active') &&
          /备忘/.test(document.querySelector('.tabs-bar .tab.active').textContent),
        archText: arch ? arch.textContent.trim() : '',
        archAction: arch ? arch.dataset.action : '',
        topCheck: !!(card && card.querySelector('.memo-acts [data-action="resolve-log"]')),
        hint: /备忘是收件箱/.test(document.body.textContent) };
    })()`);
    check(jump.view === 'issues' && jump.tab === 'memo' && jump.active,
      '点「待整理备忘」直接落到备忘页签：' + JSON.stringify(jump));
    check(jump.itemProject === 'all',
      '从周回顾进来会清掉上次的项目筛选，待整理的几条都看得见：' + jump.itemProject);
    check(jump.archText === '不用处理' && jump.archAction === 'resolve-log' && !jump.topCheck,
      '备忘卡片底部有文字「不用处理」归档入口，不再只靠右上角无字勾：' + JSON.stringify(jump));
    check(jump.hint, '备忘页说明写清四条出口怎么选');

    const jump2 = await ev(`(async () => {
      state.view = 'dashboard'; render();
      document.querySelectorAll('.wr-item')[2].click();
      await new Promise(r => setTimeout(r, 200));
      return { view: state.view, filter: state.issueFilter, opsTab: state.opsTab };
    })()`);
    check(jump2.view === 'ops' && jump2.filter === 'waiting' && jump2.opsTab === 'list',
      '点「等待超期」落到问题列表的 waiting 筛选：' + JSON.stringify(jump2));

    /* 「项目没下一步」不能只跳项目列表：要把这几条直接筛出来，并给出可取消的说明 */
    const jump3 = await ev(`(async () => {
      state.view = 'dashboard'; state.projectNext = false; render();
      const btn = document.querySelectorAll('.wr-item')[1];
      const n = Number(btn.querySelector('b').textContent);
      btn.click();
      await new Promise(r => setTimeout(r, 250));
      const rows = document.querySelectorAll('.project-table tbody tr').length;
      return { view: state.view, next: state.projectNext, n, rows,
        chip: !!document.querySelector('[data-action="project-next-clear"]'),
        chipText: (document.querySelector('[data-action="project-next-clear"]') || {}).textContent || '' };
    })()`);
    check(jump3.view === 'projects' && jump3.next && jump3.n > 0 && jump3.rows === jump3.n && jump3.chip,
      '点「项目没下一步」直接筛出这 N 个项目并给出可取消标签：' + JSON.stringify(jump3));

    const unnext = await ev(`(async () => {
      document.querySelector('[data-action="project-next-clear"]').click();
      await new Promise(r => setTimeout(r, 200));
      return { next: state.projectNext,
        rows: document.querySelectorAll('.project-table tbody tr').length,
        chip: !!document.querySelector('[data-action="project-next-clear"]') };
    })()`);
    check(!unnext.next && !unnext.chip && unnext.rows > jump3.rows,
      '取消筛选后回到全部项目：' + JSON.stringify(unnext));

    /* ---------------- 4. 全清时给一句结论，不再占版面 ---------------- */
    const cleared = await ev(`(() => {
      const backup = { logs: DATA.logs, plans: DATA.plans, projs: DATA.projects.map(p => ({ p: p, st: p.status })) };
      DATA.logs = []; DATA.plans = []; DATA.projects.forEach(p => { p.status = 'done'; });
      state.view = 'dashboard'; render();
      const out = { card: !!document.querySelector('.wr-card'), clear: !!document.querySelector('.wr-clear'),
        html: weeklyReviewHtml(), text: (document.querySelector('.wr-clear') || {}).textContent || '' };
      DATA.logs = backup.logs; DATA.plans = backup.plans;
      backup.projs.forEach(x => { x.p.status = x.st; });
      render();
      return out;
    })()`);
    check(!cleared.card && !cleared.clear && !cleared.html,
      '五项都清空时整块不出现（连「已清完」那行也不要）：' + JSON.stringify(cleared));

    /* ---------------- 5. 完成 7 天自动归档 ---------------- */
    const auto = await ev(`(() => {
      const day = 86400000;
      DATA.logs.push({ id: 'au_old', kind: 'todo', status: 'resolved', title: '八天前完成的待办',
        date: todayKey(), dueDate: '', createdAt: Date.now() - 12 * day, updatedAt: Date.now() - 8 * day,
        resolvedAt: Date.now() - 8 * day, archivedAt: 0, updates: [], planIds: [] });
      DATA.logs.push({ id: 'au_new', kind: 'todo', status: 'resolved', title: '三天前完成的待办',
        date: todayKey(), dueDate: '', createdAt: Date.now() - 5 * day, updatedAt: Date.now() - 3 * day,
        resolvedAt: Date.now() - 3 * day, archivedAt: 0, updates: [], planIds: [] });
      const n = autoArchiveDoneTodos();
      const a = DATA.logs.find(l => l.id === 'au_old');
      const b = DATA.logs.find(l => l.id === 'au_new');
      return { n, aAuto: !!a.archivedAuto, aArchived: isArchivedTodo(a), aAt: Number(a.archivedAt) > 0,
        bUntouched: b.archivedAt === 0 && !b.archivedAuto, bInDone: !isArchivedTodo(b) };
    })()`);
    check(auto.aAuto && auto.aArchived && auto.aAt,
      '完成满 7 天的待办自动归档，并标上 archivedAuto：' + JSON.stringify(auto));
    check(auto.bUntouched && auto.bInDone,
      '只完成 3 天的还留在「已完成」，不提前收走');

    /* 归档页把来源标出来，且仍能移回 */
    const archPage = await ev(`(async () => {
      save(); state.view = 'issues'; state.issueTab = 'archive'; render();
      await new Promise(r => setTimeout(r, 200));
      const card = Array.from(document.querySelectorAll('.archive-card'))
        .find(c => /八天前完成的待办/.test(c.textContent));
      return { found: !!card,
        autoTag: card ? /自动归档/.test(card.textContent) : false,
        backBtn: card ? Array.from(card.querySelectorAll('button')).some(b => /移回已完成/.test(b.textContent)) : false };
    })()`);
    check(archPage.found && archPage.autoTag, '归档页给自动收走的那条标「自动归档」');
    check(archPage.backBtn, '自动归档的条目仍然可以「移回已完成」撤销');

    const undo = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'au_old');
      l.archivedAt = 0; delete l.archivedAuto;
      return { is: isArchivedTodo(l), auto: !!l.archivedAuto };
    })()`);
    check(!undo.is && !undo.auto, '移回后不再算归档、自动标记清掉');

    /* ---------------- 6. 无未捕获异常 ---------------- */
    const errs = await ev(`(window.__wrErr || []).length`);
    check(!errs, '全程没有未捕获异常');

    console.log('\n每周回顾 + 自动归档：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
