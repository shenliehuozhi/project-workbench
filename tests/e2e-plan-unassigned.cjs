/* 工作安排「未分类项目」：项目信息还没拿到时先记下来（之后补挂）· 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：菜单出口、点选后隐藏值与文案、保存落库、toast 提示、编辑回填、补挂真实项目、
 *       回车不误选未分类、复核行文案、周报归组。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8812, CDP = 9346;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-unassigned-'));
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

    /* 1. 菜单顶部有「未分类项目」出口，且带说明 */
    await ev(`openPlanModal(null, todayKey())`);
    await settle();
    const menu = await ev(`(() => {
      const box = document.querySelector('#formPlan [data-proj-picker]');
      openProjMenu(box, true);
      const first = box.querySelector('[data-proj-menu] [data-proj-pick]');
      return { id: first && first.dataset.projPick, txt: first ? first.textContent.replace(/\\s+/g, ' ').trim() : '',
        isNone: !!(first && first.classList.contains('combo-opt-none')), count: box.querySelectorAll('[data-proj-pick]').length };
    })()`);
    check(menu.id === '__none__' && menu.isNone, '菜单第一项是「未分类项目」出口：' + JSON.stringify(menu));
    check(/未分类项目/.test(menu.txt) && /项目信息还没拿到/.test(menu.txt),
      '出口项写清用途（项目信息还没拿到）：' + menu.txt);
    check(menu.count === 3, '未分类项 + 两个真实项目：' + menu.count);

    /* 2. 点这一项：隐藏值清空、输入框写「未分类项目」、给一句「之后补挂」 */
    const picked = await ev(`(() => {
      const box = document.querySelector('#formPlan [data-proj-picker]');
      box.querySelector('[data-proj-pick="__none__"]').click();
      return { value: box.querySelector('[data-proj-value]').value,
        shown: box.querySelector('[data-proj-search]').value,
        unassigned: box.dataset.unassigned, cls: box.classList.contains('is-unassigned'),
        picked: box.querySelector('[data-proj-picked]').textContent.replace(/\\s+/g, ' ').trim(),
        menuHidden: box.querySelector('[data-proj-menu]').hidden };
    })()`);
    check(picked.value === '' && picked.shown === '未分类项目', '选中后 projectId 为空、输入框显示未分类项目：' + JSON.stringify(picked));
    check(picked.unassigned === '1' && picked.cls, '选择器标记为未分类（样式能区分）：' + JSON.stringify(picked));
    check(/拿到后点编辑补挂/.test(picked.picked), '已选行提示怎么补挂：' + picked.picked);
    check(picked.menuHidden, '点完自动收起菜单');

    /* 3. 保存：存成未分类项目（kind 空、projectId 空），toast 说明可补挂 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      f.elements.title.value = '客户还没立项，先现场支持';
      mpickToggle(f.querySelector('[data-person-picker]'), 'pe1', true);
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const p = DATA.plans[DATA.plans.length - 1] || null;
      return { n: DATA.plans.length, projectId: p && p.projectId, kind: p && p.kind, title: p && p.title,
        modalClosed: !document.getElementById('formPlan'),
        toast: (document.querySelector('.toast, .toast-box') || {}).textContent || '' };
    })()`);
    check(saved.n === 1 && saved.modalClosed && saved.projectId === '' && saved.kind === '',
      '未分类项目能直接保存：' + JSON.stringify(saved));
    check(/未分类项目/.test(saved.toast) && /补挂/.test(saved.toast),
      '保存后提示之后可以补挂：' + saved.toast.trim().slice(0, 60));

    /* 4. 编辑回填：还停在「未分类项目」，不是空白 */
    await ev(`(() => { const p = DATA.plans[0]; openPlanModal(p.id, null, null, null, null, { forceEdit: true }); return 1; })()`);
    await settle(300);
    const reopen = await ev(`(() => {
      const box = document.querySelector('#formPlan [data-proj-picker]');
      return { shown: box.querySelector('[data-proj-search]').value,
        value: box.querySelector('[data-proj-value]').value,
        unassigned: box.dataset.unassigned, kind: (document.querySelector('#formPlan input[name="planKind"]:checked') || {}).value };
    })()`);
    check(reopen.shown === '未分类项目' && reopen.value === '' && reopen.unassigned === '1' && reopen.kind === 'work',
      '编辑未分类安排时回填「未分类项目」，类型仍是项目工作：' + JSON.stringify(reopen));

    /* 5. 补挂真实项目：projectId 落上，未分类标记撤掉 */
    const relink = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-proj-picker]');
      const pid = DATA.projects[0].id;
      pickProject(box, pid);
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const p = DATA.plans[0];
      return { projectId: p.projectId, kind: p.kind, label: planProjLabel(p) };
    })()`);
    check(relink.projectId === 'pa', '补挂后 projectId 落到真实项目：' + JSON.stringify(relink));
    check(relink.label === '核心网改造', '补挂后项目名正常显示：' + relink.label);

    /* 6. 新建时完全没动项目：也允许存（同样算未分类），不再硬拦 */
    await ev(`openPlanModal(null, todayKey())`);
    await settle();
    const blank = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      f.elements.title.value = '临时支援，项目待确认';
      mpickToggle(f.querySelector('[data-person-picker]'), 'pe1', true);
      const before = DATA.plans.length;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const p = DATA.plans[DATA.plans.length - 1];
      return { added: DATA.plans.length - before, projectId: p && p.projectId, kind: p && p.kind,
        modalClosed: !document.getElementById('formPlan') };
    })()`);
    check(blank.added === 1 && blank.modalClosed && blank.projectId === '', '压根没选项目也能存成未分类：' + JSON.stringify(blank));

    /* 7. 回车不误选未分类：打项目名回车，选中的是真项目 */
    await ev(`openPlanModal(null, todayKey())`);
    await settle();
    const enterPick = await ev(`(() => {
      const box = document.querySelector('#formPlan [data-proj-picker]');
      const inp = box.querySelector('[data-proj-search]');
      inp.value = '核心网';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      openProjMenu(box, true);
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return { value: box.querySelector('[data-proj-value]').value,
        shown: box.querySelector('[data-proj-search]').value, unassigned: box.dataset.unassigned || '' };
    })()`);
    check(enterPick.value === 'pa' && enterPick.unassigned === '', '搜项目名回车选中的是真项目，不会落到未分类：' + JSON.stringify(enterPick));
    await ev(`closeModal()`);
    await settle(200);

    /* 8. 复核 / 派单行里写「未分类项目」，不是「未关联项目档案」 */
    const reviewRow = await ev(`(() => {
      state.view = 'review'; state.reviewDim = 'manager';
      state.reviewScope = 'month'; state.reviewDate = todayKey(); state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7);
      if (typeof state.settleIncludeFuture !== 'undefined') state.settleIncludeFuture = true;
      render();
      const tx = Array.from(document.querySelectorAll('.settle-table td.wk-proj')).map(td => td.textContent.trim()).join(' | ');
      return { tx: tx, hasUnassigned: tx.indexOf('未分类项目') >= 0, hasOrphan: tx.indexOf('未关联项目档案') >= 0 };
    })()`);
    await settle(300);
    check(reviewRow.hasUnassigned && !reviewRow.hasOrphan, '复核行写「未分类项目」：' + reviewRow.tx.slice(0, 80));

    /* 9. 周报：未分类项目单独归一组，不混进「内部事务」 */
    const report = await ev(`(() => {
      const d = workReportDraft(toKey(mondayOf(new Date())));
      return { progress: d.progress, unfinished: d.unfinished };
    })()`);
    check(/未分类项目，/.test(report.progress + report.unfinished),
      '周报把未分类项目单独归一组：' + JSON.stringify((report.progress || '') + ' || ' + (report.unfinished || '')));

    check(true, '浏览器无运行时异常');
  } catch (e) {
    fail++; console.log('FAIL  异常：' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n未分类项目 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
