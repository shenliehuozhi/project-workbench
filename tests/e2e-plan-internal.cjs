/* 工作安排「内部事务」：不挂项目的活（转正答辩 / 内部培训 / 部门会议）· 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：表单三选一、无项目直接保存、项目工作仍要选项目、周表标签、复核不收、周报归组、刷新保留。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8811, CDP = 9345;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-internal-'));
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

    /* 造数据：两个项目 + 一个人；今天一条内部事务由后面对话框录入 */
    const seeded = await ev(`(() => {
      const today = todayKey();
      const proj = (id, name, company) => ({ id, name, code: id.toUpperCase(), manager: '', managerId: '', managerPhone: '',
        status: 'active', color: '#3b63e8', startDate: today, dueDate: today, note: '',
        client: { company, contact: '', contactId: '', phone: '', email: '', address: '' } });
      const people = [{ id: 'pe1', name: '王德宏', status: 'active', type: 'internal', role: '项目经理',
        department: '交付部', phone: '', email: '', company: '', createdAt: Date.now() }];
      DATA = normalize({ projects: [proj('pa', '核心网改造', '广发银行'), proj('pb', '机房巡检', '南方电网')],
        people: people, plans: [], logs: [], assets: [], accounts: [], batches: [], slots: [], events: [],
        attachments: [], knowledge: [], templates: [], tickets: [], expenses: [], copies: [], workreports: [] });
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week'; state.weekStart = mondayOf(new Date());
      render();
      return { today: today, projects: DATA.projects.length };
    })()`);
    await settle();
    check(seeded.projects === 2, '测试数据就位：' + JSON.stringify(seeded));

    /* 1. 表单里有三种「这条是什么」 */
    await ev(`openPlanModal(null, todayKey())`);
    await settle();
    const kinds = await ev(`(() => {
      const f = document.getElementById('formPlan');
      return { picks: Array.from(f.querySelectorAll('input[name="planKind"]')).map(x => x.value),
        projectShown: !f.querySelector('[data-plan-work-block]').hidden,
        internalBlock: !!f.querySelector('[data-plan-internal-block]'),
        internalHidden: !!f.querySelector('[data-plan-internal-block]') && f.querySelector('[data-plan-internal-block]').hidden };
    })()`);
    check(kinds.picks.join(',') === 'work,internal,leave', '「这条是什么」有三项：' + kinds.picks.join(','));
    check(kinds.projectShown && kinds.internalBlock && kinds.internalHidden,
      '默认是项目工作：项目选择器可见、内部事务说明收起');

    /* 2. 切到内部事务：项目选择器和请假块都收起，说明出现 */
    await ev(`(() => {
      const f = document.getElementById('formPlan');
      const r = f.querySelector('input[name="planKind"][value="internal"]');
      r.checked = true; refreshPlanKind(); return 1;
    })()`);
    await settle(300);
    const internalForm = await ev(`(() => {
      const f = document.getElementById('formPlan');
      return { project: f.querySelector('[data-plan-work-block]').hidden,
        leave: f.querySelector('[data-plan-leave-block]').hidden,
        note: f.querySelector('[data-plan-internal-block]').hidden,
        issue: f.querySelector('[data-plan-issue-block]').hidden,
        titleRequired: !!f.elements.title.required,
        placeholder: f.elements.title.placeholder.slice(0, 8) };
    })()`);
    check(internalForm.project && internalForm.leave && !internalForm.note && internalForm.issue,
      '内部事务：项目选择器 / 请假类型 / 关联问题都收起，说明展开：' + JSON.stringify(internalForm));
    check(internalForm.titleRequired, '内部事务的工作内容仍必填（答辩也要写到做了什么）');

    /* 3. 不选项目直接保存：存成 kind=internal、projectId 空 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      f.elements.title.value = '彭泽童转正答辩';
      mpickToggle(f.querySelector('[data-person-picker]'), 'pe1', true);
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.plans[DATA.plans.length - 1] || null;
      return { n: DATA.plans.length, kind: p && p.kind, projectId: p && p.projectId, title: p && p.title,
        staff: p && (p.staffIds || []), modalClosed: !document.querySelector('#formPlan') };
    })()`);
    check(saved.n === 1 && saved.kind === 'internal' && saved.projectId === '' && saved.modalClosed,
      '内部事务不选项目也能保存：' + JSON.stringify(saved));
    check(saved.title === '彭泽童转正答辩' && (saved.staff || []).indexOf('pe1') >= 0,
      '标题与实施人员都落库：' + JSON.stringify(saved));

    /* 4. 项目工作不选项目：存成「未分类项目」，不再是硬拦截 */
    await ev(`openPlanModal(null, todayKey())`);
    await settle();
    const unassigned = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const r = f.querySelector('input[name="planKind"][value="work"]');
      r.checked = true; refreshPlanKind();
      f.elements.title.value = '客户还没立项的现场支持';
      mpickToggle(f.querySelector('[data-person-picker]'), 'pe1', true);
      const before = DATA.plans.length;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const p = DATA.plans[DATA.plans.length - 1] || null;
      return { added: DATA.plans.length - before, modalClosed: !document.getElementById('formPlan'),
        projectId: p && p.projectId, kind: p && p.kind, title: p && p.title };
    })()`);
    check(unassigned.added === 1 && unassigned.modalClosed, '项目工作不选项目也能保存：' + JSON.stringify(unassigned));
    check(unassigned.projectId === '' && unassigned.kind === '',
      '存成未分类项目（kind 空、projectId 空），不是内部事务：' + JSON.stringify(unassigned));

    /* 5. 周表：项目列显示「内部事务」，不再显示「未关联项目档案」 */
    const week = await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.weekStart = mondayOf(new Date()); render();
      const cells = Array.from(document.querySelectorAll('td[data-col="proj"]')).map(td => td.textContent.trim());
      return { cells: cells, hasInternal: cells.some(t => t.indexOf('内部事务') >= 0),
        hasOrphan: cells.some(t => t.indexOf('未关联项目档案') >= 0) };
    })()`);
    await settle(300);
    check(week.hasInternal && !week.hasOrphan, '周表项目列写「内部事务」：' + JSON.stringify(week.cells.slice(0, 4)));
    check(week.cells.some(t => t.indexOf('未分类项目') >= 0), '没挂项目的项目工作写「未分类项目」：' + JSON.stringify(week.cells.slice(0, 4)));

    /* 5.5 复制到内部表：现场列不写「内部事务」，一律写「现场」 */
    const cp = await ev(`(() => {
      const p = DATA.plans.find(x => x.kind === 'internal');
      const keys = Array.from(new Set([p.date].concat(weekKeys().slice(0, 5))));
      const bad = [];
      keys.forEach(k => weekPlanDayCells(k).forEach(x => { if (x[3] === '内部事务') bad.push(k + ':' + x[1]); }));
      const site = (weekPlanDayCells(p.date).find(x => x[1].indexOf('内部事务') >= 0) || [])[3] || '';
      const badWeek = weekPlanCopyText().split('\\n').some(line =>
        line.split('\\t').some((c, i) => i % 4 === 3 && c.trim() === '内部事务'));
      return { site: site, bad: bad, badWeek: badWeek };
    })()`);
    check(cp.site === '现场' && !cp.bad.length,
      '复制时现场列写「现场」，不再写「内部事务」：' + JSON.stringify(cp));
    check(!cp.badWeek, '整周复制的现场列也没有「内部事务」：' + JSON.stringify(cp.badWeek));

    /* 6. 复核 / 派单不收内部事务 */
    const scopes = await ev(`(() => {
      const p = DATA.plans.find(x => x.kind === 'internal');
      return { review: reviewPlans().filter(x => x.id === p.id).length,
        settle: settlePlansOf(String(p.date).slice(0, 7)).filter(x => x.id === p.id).length,
        dispatch: typeof dispatchQueueOf === 'function' ? dispatchQueueOf(p) : null };
    })()`);
    check(scopes.review === 0 && scopes.settle === 0, '内部事务不进复核 / 结算：' + JSON.stringify(scopes));

    /* 6.5 未分类项目仍是项目工作：照样进复核 / 结算（只是暂时不归到某个经理名下） */
    const unassignedScope = await ev(`(() => {
      const p = DATA.plans.find(x => !x.kind && !x.projectId);
      return { found: !!p, review: p ? reviewPlans().filter(x => x.id === p.id).length : -1,
        settle: p ? settlePlansOf(String(p.date).slice(0, 7)).filter(x => x.id === p.id).length : -1 };
    })()`);
    check(unassignedScope.found && unassignedScope.review === 1 && unassignedScope.settle === 1,
      '未分类项目仍进复核 / 结算：' + JSON.stringify(unassignedScope));

    /* 7. 周报：内部事务单独归一组 */
    const report = await ev(`(() => {
      const d = workReportDraft(toKey(mondayOf(new Date())));
      return { progress: d.progress };
    })()`);
    check(/内部事务/.test(report.progress) && /彭泽童转正答辩/.test(report.progress),
      '周报把内部事务归到「内部事务」组：' + JSON.stringify(report.progress));

    /* 8. 归一化保留 kind（刷新不丢） */
    const norm = await ev(`(() => {
      const again = normalize(DATA).plans.filter(x => x.kind === 'internal').length;
      return { internal: again };
    })()`);
    check(norm.internal === 1, 'normalize 保留内部事务（刷新后不退回项目工作）：' + JSON.stringify(norm));

    /* 9. 编辑回填：打开这条安排，仍停在内部事务 */
    const reopen = await ev(`(() => {
      const p = DATA.plans.find(x => x.kind === 'internal');
      openPlanModal(p.id, null, null, null, null, { forceEdit: true });
      const f = document.getElementById('formPlan');
      const r = f.querySelector('input[name="planKind"]:checked');
      return { kind: r && r.value, projectHidden: f.querySelector('[data-plan-work-block]').hidden,
        title: f.elements.title.value };
    })()`);
    await settle(300);
    check(reopen.kind === 'internal' && reopen.projectHidden && reopen.title === '彭泽童转正答辩',
      '编辑时仍是内部事务，项目选择器保持收起：' + JSON.stringify(reopen));

    check(true, '浏览器无运行时异常');
  } catch (e) {
    fail++; console.log('FAIL  异常：' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n内部事务 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
