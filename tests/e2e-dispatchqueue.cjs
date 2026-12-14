/* 工作复核 · 我要派单
 * 口径：项目经理是我、实施人员不是我 → 不进复核，进「我要派单」；
 *      实施人员是我 / 还没填实施人员 → 仍留在复核。
 * 覆盖：按时间 & 按项目经理都摘掉、我要派单里出现、KPI 与筛选、批量复核按钮不出现、
 *      派单结论可改并可筛「待派 / 已派」、审批门槛 / 通过 / 数据改动作废、
 *      复核完成率脚注写明、未设置「我」时的空态。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8849, CDP = 9383;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-dispatchq-'));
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
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
    const settle = (fallback = 500) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__dqErr = [];
      window.addEventListener('error', e => window.__dqErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__dqErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------- 造三条：我干的 / 别人干的 / 没填实施人员的 ---------- */
    const made = await ev(`(() => {
      /* 未派单红条只在月底窗口出现：把用例里的「今天」固定在当月 28 日。
         有参数的 Date 构造仍走真实实现，只改无参的 new Date()。 */
      const RealDate = Date;
      const endMs = RealDate.parse(todayKey().slice(0, 8) + '28T12:00:00');
      window.Date = class extends RealDate {
        constructor(...args) { if (!args.length) super(endMs); else super(...args); }
      };
      const ppl = DATA.people.filter(p => p.type === 'internal').slice(0, 2);
      const me = ppl[0].id, other = ppl[1].id;
      localStorage.setItem('pwb_me_v1', me);
      /* 演示数据里本身就有别人的活，清干净再断言绝对值 */
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      DATA.projects.push({ id: 'dq_p1', name: '派单口径测试项目', code: 'DQ-001', managerId: me,
        color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      const mk = (id, title, staffIds) => ({
        id: id, projectId: 'dq_p1', title: title, date: todayKey(), period: 'morning', status: 'todo',
        staffIds: staffIds, staff: staffIds.map(personName).join('、'), createdAt: Date.now(),
        dispatchRv: '', checkin: 'yes', hoursRv: 'yes'
      });
      DATA.plans.push(mk('dq_self', '我自己干的活', [me]));
      DATA.plans.push(mk('dq_other', '派给别人干的活', [other]));
      DATA.plans.push(mk('dq_none', '还没指定实施人员的活', []));
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'day';
      state.reviewDate = todayKey(); state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7); state.settleIncludeFuture = true;
      render();
      return { me: personName(me), other: personName(other), month: todayKey().slice(0, 7) };
    })()`);
    check(!!made.me && !!made.other, '测试数据就位：我=' + made.me + '，别人=' + made.other);
    await settle(600);

    const idsIn = sel => ev(`Array.from(document.querySelectorAll('${sel}')).map(a => a.dataset.id).filter(Boolean)`);

    /* ---------- 1. 按时间：别人的活不在，自己 / 未指定的还在 ---------- */
    const timeIds = await idsIn('.review-table .wk-link');
    check(timeIds.indexOf('dq_other') < 0, '按时间复核里没有「派给别人干的活」');
    check(timeIds.indexOf('dq_self') >= 0, '我自己干的活仍在复核里');
    check(timeIds.indexOf('dq_none') >= 0, '还没填实施人员的活仍在复核里（不算别人的活）');
    /* 提醒不该藏在「我要派单」页签里：默认「按时间」就得先喊一嗓子 */
    const timeAlert = await ev(`(() => {
      const bar = document.querySelector('[data-dispatch-alert]');
      return { n: bar ? bar.dataset.dispatchAlert : '', dim: state.reviewDim,
        text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '' };
    })()`);
    check(timeAlert.dim === 'time' && timeAlert.n === '1' && /还有 1 条未派单/.test(timeAlert.text),
      '默认「按时间」页签也显示未派单提醒，不用先点进派单页：' + JSON.stringify(timeAlert));
    /* 未派单：月底窗口内喊，月中不喊；待我审批则不受这个窗口限制（后面单独断言） */
    const undoneWindow = await ev(`(() => {
      const k = todayKey().slice(0, 8);
      return { today: todayKey(), mid: dispatchUndoneAlertHtml(k + '12'),
        end: dispatchUndoneAlertHtml(k + '28') };
    })()`);
    check(undoneWindow.mid === '' && /data-dispatch-alert="1"/.test(undoneWindow.end),
      '未派单红条只在月底最后 7 天出现，月中不打扰：' +
      JSON.stringify({ today: undoneWindow.today, midEmpty: undoneWindow.mid === '', endOn: !!undoneWindow.end }));

    /* ---------- 2. 按项目经理：同样摘掉 ---------- */
    await ev(`(() => { state.reviewDim = 'manager'; state.reviewFilter = 'all'; render(); })()`);
    await settle(600);
    const mgrIds = await idsIn('.settle-table .wk-link');
    check(mgrIds.indexOf('dq_other') < 0 && mgrIds.indexOf('dq_self') >= 0,
      '按项目经理归集里也没有它（自己那条在）：' + JSON.stringify(mgrIds));

    /* ---------- 3. 我要派单：只有它 ---------- */
    await ev(`(() => { state.reviewDim = 'dispatch'; state.reviewFilter = 'all'; render(); })()`);
    await settle(600);
    const dq = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.dispatch-table tbody tr'));
      const ids = rows.map(tr => (tr.querySelector('.wk-link') || {}).dataset).map(d => d && d.id).filter(Boolean);
      const kpis = Array.from(document.querySelectorAll('.stat-card')).map(c => c.textContent.replace(/\\s+/g, ' ').trim());
      const chips = Array.from(document.querySelectorAll('.filter-bar .seg button')).map(b => b.textContent.trim());
      const acts = Array.from(document.querySelectorAll('.week-toolbar-right button')).map(b => b.textContent.trim());
      const markBtn = document.querySelector('.sg-acts [data-action="dispatch-queue-all"]');
      const docBtn = document.querySelector('.sg-acts [data-action="dispatch-modal"]');
      const heads = Array.from(document.querySelectorAll('.dispatch-table thead th')).map(th => th.textContent.trim());
      const approve = document.querySelector('.dispatch-table [data-action="dispatch-approve"]');
      const stage = document.querySelector('.dispatch-table .approve-cell');
      const sel0 = document.querySelector('.dispatch-table [data-review^="dq_other~"]');
      const title = document.getElementById('pageSub').textContent;
      return { ids: ids, kpis: kpis, chips: chips, acts: acts, heads: heads,
        dispatchSel: sel0 ? { value: sel0.value, text: sel0.options[sel0.selectedIndex].text, opts: Array.from(sel0.options).map(o => o.text) } : null,
        selectCls: sel0 ? sel0.className : '',
        stageKey: dispatchStageOf(resolvePlanRef(sel0.dataset.review)),
        stageText: stage ? stage.textContent.replace(/\s+/g, ' ').trim() : '',
        approve: approve ? { text: approve.textContent.trim(), disabled: approve.disabled, title: approve.title } : null,
        markBtn: markBtn ? markBtn.textContent.replace(/\\s+/g, ' ').trim() : '',
        docBtn: docBtn ? docBtn.textContent.replace(/\\s+/g, ' ').trim() : '',
        title: title, tab: document.querySelector('.seg button.active').textContent.trim() };
    })()`);
    check(dq.ids.length === 1 && dq.ids[0] === 'dq_other', '我要派单里只有「派给别人干的活」：' + JSON.stringify(dq.ids));
    check(/未派单1条/.test((dq.kpis[0] || '').replace(/\s+/g, '')), 'KPI 未派单 1 条：' + dq.kpis[0]);
    check(/未派单1/.test((dq.chips[1] || '').replace(/\s+/g, '')) && /待我审批0/.test((dq.chips[2] || '').replace(/\s+/g, '')),
      '筛选条三段互斥：' + JSON.stringify(dq.chips));
    check(dq.chips.some(c => /全部1$/.test(c.replace(/\s+/g, ''))), '筛选条「全部 1」：' + JSON.stringify(dq.chips));
    check(!dq.acts.some(t => /一键确认|一键补齐|确认/.test(t)), '我要派单里没有一键确认 / 批量确认：' + JSON.stringify(dq.acts));
    check(dq.heads.length === 7 && dq.heads[5] === '派单' && dq.heads[6] === '状态' &&
      dq.heads.indexOf('打卡') < 0 && dq.heads.indexOf('工时') < 0,
      '表头是派单下拉 + 一条线的状态格：' + JSON.stringify(dq.heads));
    check(dq.stageKey === 'undone' && !dq.approve && /未派单/.test(dq.stageText) && /还没归集/.test(dq.stageText),
      '没派单时只显示「未派单」并写明差什么，不再摆一个点不动的审批：' + dq.stageText);
    check(/rv-no/.test(dq.selectCls || '') && /1\/3/.test(dq.stageText),
      '未派单是第 1/3 步，下拉用红色：' + JSON.stringify([dq.selectCls, dq.stageText]));
    check(dq.dispatchSel && dq.dispatchSel.value === 'no' && dq.dispatchSel.text === '未派单' &&
      dq.dispatchSel.opts.join('/') === '未派单/已派单/已审批',
      '派单下拉给「未派单 / 已派单 / 已审批」三档，不冒出「未申请」：' + JSON.stringify(dq.dispatchSel));
    check(/待我审批0条/.test((dq.kpis[1] || '').replace(/\s+/g, '')) && /已审批0条/.test((dq.kpis[2] || '').replace(/\s+/g, '')),
      '没派单不提前计「待我审批」：' + JSON.stringify(dq.kpis));
    check(/待我审批0/.test((dq.chips[2] || '').replace(/\s+/g, '')) && /已审批0/.test((dq.chips[3] || '').replace(/\s+/g, '')),
      '筛选条也不重复计数：' + JSON.stringify(dq.chips));
    check(/标记已派单（1 条）/.test(dq.markBtn), '组头有「标记已派单（1 条）」：' + dq.markBtn);
    check(/派单申请单/.test(dq.docBtn), '组头另有整组的「派单申请单」入口：' + dq.docBtn);
    check(/我要派单/.test(dq.tab) && /我要派单/.test(dq.title), '视角与副标题都是「我要派单」：' + dq.tab + ' / ' + dq.title);

    /* ---------- 3b. 未派单提醒：不只是 KPI 里一个红数字 ---------- */
    const alert = await ev(`(() => {
      const bar = document.querySelector('[data-dispatch-alert]');
      return { n: bar ? bar.dataset.dispatchAlert : '', text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
        chips: Array.from(document.querySelectorAll('[data-dispatch-alert] .gap-chip')).map(x => x.textContent.trim()),
        filterBtn: !!(bar && bar.querySelector('[data-action="goto"][data-review-dim="dispatch"][data-review-filter="undone"]')),
        markBtn: !!(bar && bar.querySelector('[data-action="dispatch-queue-all"]')) };
    })()`);
    check(alert.n === '1' && /还有 1 条未派单，别漏了/.test(alert.text), '顶部红条点名还有 1 条未派单：' + alert.text);
    check(alert.chips.length === 1 && /派给别人干的活/.test(alert.chips[0]), '提醒条列出具体是哪一条，点开能直接改：' + JSON.stringify(alert.chips));
    check(alert.filterBtn && alert.markBtn, '提醒条自带「只看未派单」和「标记已派单」两个出口');

    const alertFilter = await ev(`(async () => {
      document.querySelector('[data-dispatch-alert] [data-action="goto"]').click();
      await new Promise(r => setTimeout(r, 350));
      const out = { filter: state.reviewFilter,
        rows: document.querySelectorAll('.dispatch-table tbody tr').length,
        active: (document.querySelector('.filter-bar .seg button.active') || {}).textContent || '' };
      state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      return out;
    })()`);
    check(alertFilter.filter === 'undone' && alertFilter.rows === 1 && /未派单 1/.test(alertFilter.active),
      '点「只看未派单」直接落到那一格：' + JSON.stringify(alertFilter));

    /* ---------- 4. 组头「标记已派单」→ 二次确认后待派 0 / 已派 1 ---------- */
    await ev(`document.querySelector('.sg-acts [data-action="dispatch-queue-all"]').click()`);
    await settle(400);
    const asked = await ev(`!!document.querySelector('#confirmLayer [data-action="confirm-ok"]')`);
    check(asked, '点「标记已派单」先弹二次确认');
    await ev(`document.querySelector('#confirmLayer [data-action="confirm-ok"]').click()`);
    await settle(500);

    const flip = await ev(`(async () => {
      await new Promise(r => setTimeout(r, 300));
      const chips = Array.from(document.querySelectorAll('.filter-bar .seg button')).map(b => b.textContent.trim());
      const sel = document.querySelector('.dispatch-table [data-review^="dq_other~"]');
      const approve = document.querySelector('.dispatch-table [data-action="dispatch-approve"]');
      const stage = document.querySelector('.dispatch-table .approve-cell');
      const bar = stage ? stage.querySelector('.dbar') : null;
      const p = resolvePlanRef(sel.dataset.review);
      return { chips: chips, val: sel ? sel.value : '', selCls: sel ? sel.className : '',
        barText: bar ? bar.textContent.trim() : '',
        segCls: bar ? Array.from(bar.querySelectorAll('.dseg')).map(x => x.className) : [],
        stageKey: dispatchStageOf(p), stageText: stage ? stage.textContent.replace(/\s+/g, ' ').trim() : '',
        approve: approve ? { disabled: approve.disabled, title: approve.title } : null,
        confirmed: isConfirmed(p) };
    })()`);
    check(/未派单 0/.test(flip.chips.join(' ')) && /待我审批 1/.test(flip.chips.join(' ')),
      '标成已派单后口径翻转：' + JSON.stringify(flip.chips));
    check(flip.val === 'yes', '派单下拉跟着变成「已派单」：' + flip.val);
    check(!flip.confirmed, '派单栏三项齐了也不自动复核确认，审批要人点');
    check(flip.stageKey === 'done' && !!flip.approve && /待我审批/.test(flip.stageText) && /不用等对方填/.test(flip.stageText),
      '派出去就是「待我审批」，不等对方填打卡 / 工时：' + flip.stageText);
    check(/rv-mid/.test(flip.selCls) && !/rv-yes/.test(flip.selCls),
      '待我审批是「进行中」蓝，不用成功绿冒充收尾：' + flip.selCls);
    check(flip.barText === '2/3' && flip.segCls.join(',') === 'dseg past,dseg now,dseg todo',
      '状态格画出第 2/3 步，后面还有审批：' + JSON.stringify([flip.barText, flip.segCls]));
    check(/待我审批/.test(flip.stageText) && /不用等对方填打卡/.test(flip.stageText),
      '「待我审批」下面写明不用等对方填表：' + flip.stageText);
    const cleared = await ev(`({ bar: !!document.querySelector('[data-dispatch-alert]'), n: dispatchUndoneCount(state.settleMonth) })`);
    check(!cleared.bar && cleared.n === 0, '派完单后未派单红条自动消失，不再喊一嗓子：' + JSON.stringify(cleared));

    /* 派完单就轮到审批：橙色「待我审批」提醒条必须顶上来，且不受月底门槛限制 */
    const approveAlert = await ev(`(() => {
      const bar = document.querySelector('[data-approve-alert]');
      return { n: bar ? bar.dataset.approveAlert : '',
        text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
        chips: Array.from(document.querySelectorAll('[data-approve-alert] .gap-chip')).map(x => x.dataset.id),
        gotoBtn: !!(bar && bar.querySelector('[data-action="goto"][data-review-filter="done"]')),
        monthWindow: isMonthEndSettleWindow(todayKey().slice(0, 8) + '12'),
        homeHtml: dispatchApproveAlertHtml() };
    })()`);
    check(approveAlert.n === '1' && /还有 1 条待我审批/.test(approveAlert.text),
      '派完单后橙色提醒条点名「还有 1 条待我审批」：' + approveAlert.text);
    check(approveAlert.chips.length === 1 && String(approveAlert.chips[0]).indexOf('dq_other~') === 0,
      '审批提醒条列出是哪一条（按人拆行的 id）：' + JSON.stringify(approveAlert.chips));
    check(approveAlert.gotoBtn && !approveAlert.monthWindow && /approve-alert/.test(approveAlert.homeHtml),
      '月中（非月底窗口）也常驻显示，并带「去看待我审批」出口：' + JSON.stringify({ goto: approveAlert.gotoBtn, inMonthEnd: approveAlert.monthWindow }));

    /* 点审批提醒里的条目：切到那条所在月份 + 落到「待我审批」一格并标出这一行 */
    const approveGoto = await ev(`(async () => {
      const chip = document.querySelector('[data-approve-alert] .gap-chip');
      chip.click();
      await new Promise(r => setTimeout(r, 350));
      const out = { dim: state.reviewDim, filter: state.reviewFilter, month: state.settleMonth,
        focus: document.querySelectorAll('.dispatch-table tbody tr.approve-focus').length,
        rows: document.querySelectorAll('.dispatch-table tbody tr').length };
      state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 200));
      return out;
    })()`);
    check(approveGoto.dim === 'dispatch' && approveGoto.filter === 'done' && approveGoto.rows === 1,
      '点审批条目切到派单栏的「待我审批」一格：' + JSON.stringify(approveGoto));
    check(approveGoto.focus === 1, '并把要批的那一行标出来：' + JSON.stringify(approveGoto.focus));

    const filtered = await ev(`(async () => {
      state.reviewFilter = 'undone'; render();
      await new Promise(r => setTimeout(r, 350));
      const empty = !!document.querySelector('.dispatch-table td .empty');
      const rows = document.querySelectorAll('.dispatch-table tbody tr').length;
      state.reviewFilter = 'done'; render();
      await new Promise(r => setTimeout(r, 350));
      const doneRows = Array.from(document.querySelectorAll('.dispatch-table tbody tr'))
        .map(tr => (tr.querySelector('.wk-link') || {}).dataset).map(d => d && d.id).filter(Boolean);
      state.reviewFilter = 'all'; render();
      return { empty: empty, rows: rows, done: doneRows };
    })()`);
    check(filtered.empty || filtered.rows === 0, '筛「未派单」时列表是空的');
    check(filtered.done.length === 1 && filtered.done[0] === 'dq_other', '筛「已派单」时能看到它（点标题回原安排编辑）：' + JSON.stringify(filtered.done));

    /* ---------- 4b. 对方填完工时 → 我审批 → 数据改动作废 ---------- */
    const ready = await ev(`(async () => {
      setSlotHours(DATA.plans.find(p => p.id === 'dq_other'), 8);
      save(); render();
      await new Promise(r => setTimeout(r, 350));
      const btn = document.querySelector('.dispatch-table [data-action="dispatch-approve"]');
      const before = { disabled: btn.disabled, text: btn.textContent.trim(), title: btn.title };
      btn.click();
      await new Promise(r => setTimeout(r, 250));
      return { before: before, asked: !!document.querySelector('#confirmLayer [data-action="confirm-ok"]') };
    })()`);
    check(!ready.before.disabled && ready.before.text === '待我审批' && /不用等对方填/.test(ready.before.title),
      '派出去就可以点「待我审批」，不卡对方填表：' + JSON.stringify(ready.before));
    check(ready.asked, '点审批先弹二次确认');
    await ev(`document.querySelector('#confirmLayer [data-action="confirm-ok"]').click()`);
    await settle(500);
    const approved = await ev(`(() => {
      const sel = document.querySelector('.dispatch-table [data-review^="dq_other~"]');
      const t = resolvePlanRef(sel.dataset.review);
      const d = dstateOf(t);
      const btn = document.querySelector('.dispatch-table [data-action="dispatch-approve"]');
      const chips = Array.from(document.querySelectorAll('.filter-bar .seg button')).map(b => b.textContent.trim());
      const bar = document.querySelector('.dispatch-table .approve-cell .dbar');
      return { rv: d.approveRv, at: !!d.approvedAt, text: btn ? btn.textContent.trim() : '',
        action: btn ? btn.dataset.value : '', chips: chips,
        selCls: sel ? sel.className : '', barText: bar ? bar.textContent.trim() : '' };
    })()`);
    check(approved.rv === 'yes' && approved.at && approved.text === '已审批' && approved.action === 'off',
      '审批通过留痕并变成「已审批」：' + JSON.stringify(approved));
    check(/待我审批 0/.test(approved.chips.join(' ')) && /已审批 1/.test(approved.chips.join(' ')),
      '审批后筛选口径同步：' + JSON.stringify(approved.chips));
    check(/rv-yes/.test(approved.selCls) && approved.barText === '3/3',
      '走完第 3 步才转绿：派单下拉变成功色、进度写 3/3：' + JSON.stringify([approved.selCls, approved.barText]));
    const approveCleared = await ev(`({ bar: !!document.querySelector('[data-approve-alert]'), n: dispatchApprovePlans().length })`);
    check(!approveCleared.bar && approveCleared.n === 0,
      '审批通过后橙色提醒条自动消失，不再催：' + JSON.stringify(approveCleared));

    /* 用户问「更新了上方提醒会不会及时更新」：撤销 → 下拉重批，顶部条必须即时跟着变 */
    await ev(`document.querySelector('.dispatch-table [data-action="dispatch-approve"][data-value="off"]').click()`);
    await settle(300);
    await ev(`document.querySelector('#confirmLayer [data-action="confirm-ok"]').click()`);
    await settle(450);
    const backOn = await ev(`({ n: document.querySelector('[data-approve-alert]') ? document.querySelector('[data-approve-alert]').dataset.approveAlert : '',
      total: dispatchApprovePlans().length })`);
    check(backOn.n === '1' && backOn.total === 1,
      '撤销审批后顶部提醒条立刻回来：' + JSON.stringify(backOn));
    await ev(`(() => { const s=document.querySelector('.dispatch-table select[data-dispatch-flow]'); s.value='approved'; void handleDispatchSelectChange(s, resolvePlanRef(s.dataset.review)); return true; })()`);
    await settle(350);
    await ev(`document.querySelector('#confirmLayer [data-action="confirm-ok"]').click()`);
    await settle(450);
    const goneAgain = await ev(`({ bar: !!document.querySelector('[data-approve-alert]'), total: dispatchApprovePlans().length })`);
    check(!goneAgain.bar && goneAgain.total === 0,
      '走派单下拉改成「已审批」后顶部提醒条也立刻消失（下拉路径同样即时刷新）：' + JSON.stringify(goneAgain));

    /* 审批只认我这边：对方后来改工时，也不该把我的审批撤销 */
    const revoked = await ev(`(() => {
      setSlotHours(DATA.plans.find(p => p.id === 'dq_other'), 6);
      save(); render();
      const t = dispatchQueuePlans(state.settleMonth)[0];
      const d = dstateOf(t);
      const btn = document.querySelector('.dispatch-table [data-action="dispatch-approve"]');
      return { rv: d.approveRv || '', at: !!d.approvedAt, text: btn.textContent.trim(), disabled: btn.disabled };
    })()`);
    /* 同段工时是共用的：数值一改，原安排与分人栏的审批都要作废重新审。
       旧断言把「分人审批漏清」当成「不影响我已经批过的单」，那是 bug 不是口径。 */
    check(revoked.rv === 'no' && !revoked.at && revoked.text === '待我审批',
      '同段工时改动后分人审批同样作废、回到待我审批：' + JSON.stringify(revoked));

    /* ---------- 5. 复核侧的口径说明 + 待复核角标 ---------- */
    const aside = await ev(`(async () => {
      state.reviewDim = 'time'; state.reviewScope = 'day'; state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 400));
      const foot = document.querySelector('.stat-card .stat-foot').textContent.replace(/\\s+/g, ' ');
      const badge = pendingReviewBadgeHtml();
      const scopeIds = reviewScopeList().map(p => p.id);
      return { foot: foot, badge: badge, scope: scopeIds };
    })()`);
    check(/我要派单 1/.test(aside.foot), '复核完成率脚注写明「我要派单 1」：' + aside.foot);
    check(aside.scope.indexOf('dq_other') < 0, '复核数据源里确实没有它');
    check(!/dq_other/.test(aside.badge) && /待复核/.test(aside.badge), '右上角待复核角标照常统计自己那条：' + aside.badge);

    /* 月底才提醒：月中概览不再顶着这条横幅；月底（28 日，任何月份都存在）照常出现。 */
    const windowCheck = await ev(`(() => {
      const k = todayKey(), endKey = k.slice(0, 8) + '28';
      return { midEmpty: settleReminderHtml(k.slice(0, 8) + '12') === '',
        endOn: isMonthEndSettleWindow(endKey),
        endHtml: settleReminderHtml(endKey) };
    })()`);
    check(windowCheck.midEmpty && windowCheck.endOn && /settle-reminder/.test(windowCheck.endHtml),
      '结算横幅只在月底最后 7 天出现，月中不打扰：' + JSON.stringify({ midEmpty: windowCheck.midEmpty, endOn: windowCheck.endOn }));

    /* ---------- 5b. 概览 / 侧栏也提醒，且「去派单」直接落到未派单一格 ---------- */
    const homeAlert = await ev(`(async () => {
      const p = DATA.plans.find(x => x.id === 'dq_other');
      p.dispatch = ''; p.dispatchRv = ''; p.approveRv = 'no'; p.approvedAt = null;
      p.dispatchPeople = {}; save();   /* 按人拆行后未派单状态也在人头上，一并清掉 */
      /* 测试数据清过项目 / 客户，完整概览页会碰到无关字段；这里只挂横幅本身 */
      const wrap = document.createElement('div');
      wrap.id = '__dqHomeProbe';
      wrap.innerHTML = settleReminderHtml(todayKey().slice(0, 8) + '28');
      document.body.appendChild(wrap);
      renderSideWeek();
      const bar = wrap.querySelector('.settle-reminder');
      const btn = bar && bar.querySelector('[data-review-filter="undone"]');
      const out = { text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
        btn: btn ? btn.textContent.trim() : '', dim: btn ? btn.dataset.reviewDim : '',
        filter: btn ? btn.dataset.reviewFilter : '',
        side: (document.getElementById('sideWeekSummary') || {}).textContent || '' };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 350));
      out.after = { view: state.view, dim: state.reviewDim, filter: state.reviewFilter,
        rows: document.querySelectorAll('.dispatch-table tbody tr').length };
      wrap.remove();
      return out;
    })()`);
    check(/还有 1 条未派单/.test(homeAlert.text) && /未派单 1 条/.test(homeAlert.text),
      '概览横幅点名未派单：' + homeAlert.text);
    check(/去派单（1 条）/.test(homeAlert.btn) && homeAlert.dim === 'dispatch' && homeAlert.filter === 'undone',
      '概览有「去派单」直达按钮：' + JSON.stringify(homeAlert.btn));
    check(/未派单1/.test(homeAlert.side.replace(/\\s+/g, '')), '左侧栏也能看到未派单数：' + homeAlert.side.slice(0, 160));
    check(homeAlert.after.view === 'review' && homeAlert.after.dim === 'dispatch' &&
      homeAlert.after.filter === 'undone' && homeAlert.after.rows === 1,
      '点概览按钮直接落到派单页未派单一格：' + JSON.stringify(homeAlert.after));

    /* ---------- 6. 没设「我」时：不摘行，派单栏给空态提示 ---------- */
    const noMe = await ev(`(async () => {
      localStorage.removeItem('pwb_me_v1');
      state.reviewDim = 'dispatch'; render();
      await new Promise(r => setTimeout(r, 350));
      const empty = (document.querySelector('.card.panel .empty') || {}).textContent || '';
      state.reviewDim = 'time'; render();
      await new Promise(r => setTimeout(r, 350));
      const ids = Array.from(document.querySelectorAll('.review-table .wk-link')).map(a => a.dataset.id);
      localStorage.setItem('pwb_me_v1', DATA.people.filter(p => p.type === 'internal')[0].id);
      return { empty: empty.replace(/\\s+/g, ' ').trim(), hasOther: ids.indexOf('dq_other') >= 0 };
    })()`);
    check(/还没指定「我」/.test(noMe.empty), '没设「我」时派单栏给出提示：' + noMe.empty);
    check(noMe.hasOther, '没设「我」时不乱摘行，别人的活仍在复核里');

    /* ---------- 7. 视角只在页内页签切换；顶栏不再有会改名的循环按钮 ---------- */
    const cycle = await ev(`(async () => {
      state.reviewDim = 'time'; render();
      document.querySelector('[data-action="review-dim"][data-value="manager"]').click();
      await new Promise(r => setTimeout(r, 250));
      const a = state.reviewDim;
      document.querySelector('[data-action="review-dim"][data-value="dispatch"]').click();
      await new Promise(r => setTimeout(r, 250));
      const b = state.reviewDim;
      const topDims = Array.from(document.querySelectorAll('#topActions [data-action="review-dim"]')).map(el => el.dataset.value);
      return { a: a, b: b, topDims: topDims };
    })()`);
    check(cycle.a === 'manager' && cycle.b === 'dispatch', '视角可按时间 → 按项目经理 → 我要派单切换');
    check(cycle.topDims.length === 0, '顶栏不再重复放「下一个视角」按钮：' + JSON.stringify(cycle.topDims));

    /* ---------- 8. 到了下个月，上个月没派的单照样提醒 ---------- */
    const cross = await ev(`(async () => {
      const me = localStorage.getItem('pwb_me_v1');
      const other = DATA.people.find(p => p.type === 'internal' && p.id !== me).id;
      const prev = shiftMonth(todayKey().slice(0, 7), -1);
      DATA.plans.push({ id: 'dq_prev', projectId: 'dq_p1', title: '上个月漏派的活',
        date: prev + '-05', period: 'morning', status: 'todo', staffIds: [other],
        staff: personName(other), dispatch: '', checkin: 'yes', hoursRv: 'yes', createdAt: Date.now() });
      save();
      state.view = 'review'; state.reviewDim = 'dispatch'; state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7); render();
      await new Promise(r => setTimeout(r, 400));
      const bar = document.querySelector('[data-dispatch-alert]');
      const out = { prev: prev, cur: todayKey().slice(0, 7),
        n: bar ? bar.dataset.dispatchAlert : '', cross: bar ? bar.dataset.dispatchCross : '',
        text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
        chips: Array.from(document.querySelectorAll('[data-dispatch-alert] .gap-chip')).map(x => x.dataset.id),
        rows: document.querySelectorAll('.dispatch-table tbody tr').length };
      const chip = Array.from(document.querySelectorAll('[data-dispatch-alert] .gap-chip'))
        .find(x => String(x.dataset.id).indexOf('dq_prev~') === 0);
      if (chip) chip.click();
      await new Promise(r => setTimeout(r, 400));
      out.after = { month: state.settleMonth, filter: state.reviewFilter,
        rows: document.querySelectorAll('.dispatch-table tbody tr').length,
        modal: !!document.querySelector('#modal .modal-title') };
      if (typeof closeModal === 'function') closeModal();
      const wrap = document.createElement('div'); wrap.innerHTML = settleReminderHtml(todayKey().slice(0, 8) + '28');
      const hb = wrap.querySelector('.settle-reminder');
      const hbtn = hb && hb.querySelector('[data-review-filter="undone"]');
      out.home = { text: hb ? hb.textContent.replace(/\\s+/g, ' ').trim() : '',
        btn: hbtn ? hbtn.textContent.trim() : '', month: hbtn ? hbtn.dataset.settleMonth : '' };
      /* 提醒条四个页签都在，故意停在「按时间」点批量派单，验证不再被页签守卫拦掉 */
      state.settleMonth = out.cur; state.reviewDim = 'time'; state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 300));
      const markAll = document.querySelector('[data-dispatch-alert] [data-action="dispatch-queue-all"]');
      if (markAll) markAll.click();
      await new Promise(r => setTimeout(r, 250));
      const okBtn = document.querySelector('#confirmLayer [data-action="confirm-ok"]');
      if (okBtn) okBtn.click();
      await new Promise(r => setTimeout(r, 350));
      out.allMarked = { n: dispatchUndoneCount(), bar: !!document.querySelector('[data-dispatch-alert]'),
        prev: dstateOf(personTaskOf(DATA.plans.find(x => x.id === 'dq_prev'),
          staffIdsOf(DATA.plans.find(x => x.id === 'dq_prev'))[0])).dispatch,
        cur: dstateOf(personTaskOf(DATA.plans.find(x => x.id === 'dq_other'),
          staffIdsOf(DATA.plans.find(x => x.id === 'dq_other'))[0])).dispatch };
      DATA.plans = DATA.plans.filter(x => x.id !== 'dq_prev'); save();
      state.settleMonth = todayKey().slice(0, 7); state.reviewDim = 'time'; render();
      return out;
    })()`);
    check(cross.n === '2' && cross.cross === '1' && /之前月份落下的/.test(cross.text),
      '12 月打开时提醒条仍点名 11 月落下的单：' + cross.text);
    check(cross.rows === 1 && cross.chips.some(x => String(x).indexOf('dq_prev~') === 0),
      '下面清单仍按 12 月看，但提醒条列出 11 月那条：' + JSON.stringify(cross.chips));
    check(cross.after.month === cross.prev && cross.after.filter === 'undone' &&
      cross.after.rows === 1 && cross.after.modal,
      '点上个月那条会切到 11 月、筛未派单并打开安排：' + JSON.stringify(cross.after));
    check(/含11月1条/.test(cross.home.text.replace(/\s+/g, '')) && cross.home.month === cross.prev,
      '概览横幅也带上个月的未派单，按钮落到那个月：' + JSON.stringify(cross.home));
    check(cross.allMarked.n === 0 && !cross.allMarked.bar &&
      cross.allMarked.prev === 'yes' && cross.allMarked.cur === 'yes',
      '提醒条上的「标记已派单」跨月份一起派，派完红条消失：' + JSON.stringify(cross.allMarked));
    /* 跨月审批提醒：再塞一条「上个月已派单、还没批」的活，12 月打开也要点名 */
    const approveCross = await ev(`(() => {
      const me = localStorage.getItem('pwb_me_v1');
      const other = DATA.people.find(p => p.type === 'internal' && p.id !== me).id;
      const prev = shiftMonth(todayKey().slice(0, 7), -1);
      DATA.plans.push({ id: 'dq_prev_ap', projectId: 'dq_p1', title: '上个月派出去没批的活',
        date: prev + '-06', period: 'morning', status: 'todo', staffIds: [other],
        staff: personName(other), dispatch: 'yes', dispatchRv: 'yes',
        checkin: 'yes', hoursRv: 'yes', createdAt: Date.now() });
      save(); render();
      const bar = document.querySelector('[data-approve-alert]');
      const out = { n: bar ? bar.dataset.approveAlert : '', cross: bar ? bar.dataset.approveCross : '',
        text: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
        chips: Array.from(document.querySelectorAll('[data-approve-alert] .gap-chip')).map(x => x.dataset.month),
        prev: prev };
      DATA.plans = DATA.plans.filter(x => x.id !== 'dq_prev_ap'); save(); render();
      return out;
    })()`);
    check(approveCross.n === '2' && approveCross.cross === '1' &&
      /所有月份合计/.test(approveCross.text) && approveCross.chips.indexOf(approveCross.prev) >= 0,
      '审批提醒也跨月：12 月打开照样点名 11 月派出去还没批的单：' + JSON.stringify(approveCross));
    check(/当前月[^\\)]*其它月|12月 1 条 · 其它月 1 条/.test(approveCross.text),
      '跨月标题直接拆开当前月 / 其它月，不再和当前月 KPI 对不上而被当成没刷新：' + approveCross.text);

    const errors = await ev(`window.__dqErr || []`);
    check(!errors.length, '全程没有未捕获异常：' + JSON.stringify(errors));

    console.log('\n工作复核 · 我要派单：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
