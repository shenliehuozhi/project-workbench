/* 派单按人拆分 + 审批不卡对方填表
 * 场景：项目经理=我，实施人员 = [我+别人] / [别人] / [只有我]。
 * 覆盖：申请单只列要派出去的活；派单栏按实施人员一人一行；审批只看我这边、
 *      不看对方打卡 / 工时；改某个人的派单不动我自己的复核确认，也不动别人的单。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8856, CDP = 9390;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-apply-self-'));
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
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = async () => ev(`new Promise(r => setTimeout(r, 450))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__selfErr = []; window.addEventListener('error', e => window.__selfErr.push(String(e.message||e)));`);

    const made = await ev(`(() => {
      const ppl = DATA.people.filter(p => p.type === 'internal').slice(0, 3);
      const me = ppl[0].id, other = ppl[1].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      DATA.projects.push({ id: 'ap_p1', name: '派单申请自测项目', code: 'AP-001', managerId: me,
        color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      const mk = (id, title, staffIds, period, hours) => ({
        id: id, projectId: 'ap_p1', title: title, date: todayKey(), period: period, status: 'todo',
        staffIds: staffIds, staff: staffIds.map(personName).join('、'), hours: hours,
        dispatchRv: 'yes', checkin: 'yes', hoursRv: 'yes', createdAt: Date.now()
      });
      DATA.plans.push(mk('ap_mixed', '我加别人混合的活', [me, other], 'morning', 4));
      DATA.plans.push(mk('ap_other', '派给别人干的活', [other], 'afternoon', 4));
      DATA.plans.push(mk('ap_self', '只有我自己干的活', [me], 'evening', 4));
      state.view = 'review'; state.reviewDim = 'dispatch'; state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7); state.settleIncludeFuture = true;
      render();
      window.__askReal = askConfirm;
      askConfirm = async () => true;
      return { me: personName(me), other: personName(other), otherId: other };
    })()`);
    check(!!made.me && !!made.other, '种子就位：我=' + made.me + '，别人=' + made.other);
    await settle();

    /* 1. 入选口径：只有自己的活不进派单申请 */
    const need = await ev(`(() => ['ap_mixed','ap_other','ap_self'].map(id => ({
      id, need: dispatchNeedOthers(DATA.plans.find(p => p.id === id))
    })))()`);
    const nd = Object.fromEntries(need.map(x => [x.id, x.need]));
    check(nd.ap_mixed && nd.ap_other && !nd.ap_self,
      '派单申请入选：混合/纯别人要派，纯自己的不进：' + JSON.stringify(need));

    /* 2. 分组取数：forDispatch 过滤，默认全量不动 */
    const grp = await ev(`(() => {
      const key = managerKeyOfPlan(DATA.plans.find(p => p.id === 'ap_mixed'));
      const all = settleGroupByKey(key, state.settleMonth);
      const dis = settleGroupByKey(key, state.settleMonth, true);
      return { key, all: all.plans.map(p=>p.id), dispatch: dis.plans.map(p=>p.id) };
    })()`);
    check(grp.all.includes('ap_self'), '默认分组仍含纯自己的活（复核/补工时口径不变）：' + JSON.stringify(grp.all));
    check(grp.dispatch.includes('ap_mixed') && grp.dispatch.includes('ap_other') && !grp.dispatch.includes('ap_self'),
      '派单分组排除纯自己的活：' + JSON.stringify(grp.dispatch));

    /* 3. 弹窗 / 复制文本 / 下载口径一致 */
    const doc = await ev(`(() => {
      const key = managerKeyOfPlan(DATA.plans.find(p => p.id === 'ap_mixed'));
      openDispatchModal(key, state.settleMonth);
      const table = document.querySelector('.dispatch-doc .doc-table');
      const html = table ? table.textContent : '';
      const txt = dispatchText(settleGroupByKey(key, state.settleMonth, true), state.settleMonth);
      return { rows: table ? table.querySelectorAll('tbody tr').length : -1,
        hasSelf: html.indexOf('只有我自己干的活') >= 0,
        hasMixed: html.indexOf('我加别人混合的活') >= 0,
        txtHasSelf: txt.indexOf('只有我自己干的活') >= 0,
        txtHasMixed: txt.indexOf('我加别人混合的活') >= 0 };
    })()`);
    check(doc.rows === 2 && !doc.hasSelf && doc.hasMixed,
      '派单申请单弹窗只有 2 行、不含纯自己的活：' + JSON.stringify(doc));
    check(!doc.txtHasSelf && doc.txtHasMixed, '复制的申请文本同样排除纯自己的活：' + JSON.stringify(doc));

    const exportsOk = await ev(`(() => {
      const key = managerKeyOfPlan(DATA.plans.find(p => p.id === 'ap_mixed'));
      let txt = ''; const old = downloadBlob;
      downloadBlob = (s) => { txt = String(s); };
      try { downloadDispatchTxt(key, state.settleMonth); } finally { downloadBlob = old; }
      return { hasSelf: txt.indexOf('只有我自己干的活') >= 0, hasMixed: txt.indexOf('我加别人混合的活') >= 0 };
    })()`);
    check(!exportsOk.hasSelf && exportsOk.hasMixed, '下载 TXT 同一口径：' + JSON.stringify(exportsOk));

    /* 4. 按人员拆行：一条多人安排拆成一行，只显示被派的那个人 */
    await ev(`closeModal({hard:true}); state.reviewDim='dispatch'; state.reviewFilter='all'; render();`);
    await settle();
    const split = await ev(`(() => {
      const list = dispatchQueuePlans(state.settleMonth);
      const t = list.find(x => x.pid === 'ap_mixed');
      const row = t && Array.from(document.querySelectorAll('.dispatch-table tbody tr'))
        .find(r => !!r.querySelector('[data-review="' + CSS.escape(t.id) + '"]'));
      return { total: list.length, ids: list.map(x=>x.id), virtual: !!(t && t.__personTask),
        staff: t ? staffIdsOf(t) : [], sid: t && t.sid,
        cell: row ? row.querySelector('.wk-staff').textContent.replace(/\\s+/g,' ').trim() : '' };
    })()`);
    check(split.total === 2 && split.virtual && split.staff.length === 1 &&
      split.ids.some(x => x.indexOf('ap_mixed~') === 0) && split.ids.some(x => x.indexOf('ap_other~') === 0),
      '一条多人安排按人拆成独立行：' + JSON.stringify(split));
    check(split.cell.indexOf(made.other) >= 0 && split.cell.indexOf('单独维护') >= 0,
      '拆分行只列被派的人、标明单独维护：' + split.cell);

    /* 5. 派单下拉三档，且复核表的派单下拉不被污染 */
    const sel = await ev(`(() => {
      const t = dispatchQueuePlans(state.settleMonth).find(x => x.pid === 'ap_mixed');
      const s = document.querySelector('[data-review="' + CSS.escape(t.id) + '"][data-dispatch-flow]');
      const opts = s ? Array.from(s.options).map(o => o.value + ':' + o.textContent) : [];
      const rv = reviewSelectHtml(DATA.plans.find(p=>p.id==='ap_mixed'), reviewItem('dispatch'));
      return { opts, rvHasApproved: rv.indexOf('已审批') >= 0, flow: s ? s.dataset.dispatchFlow : '' };
    })()`);
    check(sel.opts.length === 3 && sel.opts.some(x => /approved:已审批/.test(x)),
      '派单下拉含未派单/已派单/已审批三档：' + JSON.stringify(sel.opts));
    check(!sel.rvHasApproved, '工作复核表的派单下拉仍只有复核结论，不含已审批');

    /* 6. 已审批留痕 + 退回作废：只写这个人的状态，不动原安排 */
    const flow = await ev(`(async () => {
      const t = dispatchQueuePlans(state.settleMonth).find(x => x.pid === 'ap_mixed');
      const base = DATA.plans.find(x => x.id === 'ap_mixed');
      const s = document.querySelector('[data-review="' + CSS.escape(t.id) + '"][data-dispatch-flow]');
      s.value = 'approved';
      await handleDispatchSelectChange(s, t);
      const afterApprove = { rv: dstateOf(t).approveRv, at: !!dstateOf(t).approvedAt,
        stage: dispatchStageOf(t), baseRv: base.approveRv, baseDispatch: base.dispatch };
      const s2 = document.querySelector('[data-review="' + CSS.escape(t.id) + '"][data-dispatch-flow]');
      s2.value = 'yes';
      await handleDispatchSelectChange(s2, t);
      const afterBack = { rv: dstateOf(t).approveRv, at: !!dstateOf(t).approvedAt, stage: dispatchStageOf(t) };
      return { afterApprove, afterBack };
    })()`);
    check(flow.afterApprove.rv === 'yes' && flow.afterApprove.at && flow.afterApprove.stage === 'approved' &&
      flow.afterApprove.baseRv !== 'yes',
      '选「已审批」只写这个人的留痕：' + JSON.stringify(flow.afterApprove));
    check(flow.afterBack.rv === 'no' && !flow.afterBack.at && flow.afterBack.stage !== 'approved',
      '退回「已派单」作废这条审批：' + JSON.stringify(flow.afterBack));

    /* 7. 对方没打卡 / 没工时也能直接批 —— 派给别人的活只看我这边 */
    const guard = await ev(`(async () => {
      const base = DATA.plans.find(x => x.id === 'ap_other');
      base.checkin = 'no'; base.hoursRv = 'no'; base.hours = 0; save();
      state.reviewDim='dispatch'; state.reviewFilter='all'; render();
      await new Promise(r => setTimeout(r, 80));
      const t = dispatchQueuePlans(state.settleMonth).find(x => x.pid === 'ap_other');
      const s = document.querySelector('[data-review="' + CSS.escape(t.id) + '"][data-dispatch-flow]');
      const ready = approveReady(t);
      s.value = 'approved';
      await handleDispatchSelectChange(s, t);
      return { ready, after: s.value, rv: dstateOf(t).approveRv, stage: dispatchStageOf(t),
        checkin: base.checkin, hoursRv: base.hoursRv };
    })()`);
    check(guard.ready && guard.after === 'approved' && guard.rv === 'yes' && guard.stage === 'approved',
      '对方打卡/工时没填也能直接批：' + JSON.stringify(guard));

    /* 8. 改派单不碰我自己的复核确认，也不碰另一个人的单 */
    const iso = await ev(`(async () => {
      const base = DATA.plans.find(x => x.id === 'ap_mixed');
      const other = DATA.plans.find(x => x.id === 'ap_other');
      base.confirmedAt = Date.now(); base.confirmMode = 'auto'; base.dispatch = 'yes';
      const before = { confirmed: base.confirmedAt, dispatch: base.dispatch,
        otherRv: dstateOf(dispatchQueuePlans(state.settleMonth).find(x=>x.pid==='ap_other')).approveRv };
      const t = dispatchQueuePlans(state.settleMonth).find(x => x.pid === 'ap_mixed');
      const s = document.querySelector('[data-review="' + CSS.escape(t.id) + '"][data-dispatch-flow]');
      s.value = 'no';
      await handleDispatchSelectChange(s, t);
      const after = { confirmed: base.confirmedAt, dispatch: base.dispatch,
        locked: reviewLocked(base), personDispatch: dstateOf(t).dispatch,
        otherRv: dstateOf(dispatchQueuePlans(state.settleMonth).find(x=>x.pid==='ap_other')).approveRv };
      return { before, after };
    })()`);
    check(iso.after.confirmed === iso.before.confirmed && iso.after.dispatch === iso.before.dispatch &&
      iso.after.personDispatch === 'no',
      '改这个人的派单不动原安排（我的复核确认 / 派单结论）：' + JSON.stringify(iso));
    check(iso.after.otherRv === iso.before.otherRv, '改一个人的单不影响另一个人：' + JSON.stringify(iso));

    /* 9. 审批按钮在拆分行上可点 */
    const btn = await ev(`(async () => {
      const base = DATA.plans.find(x => x.id === 'ap_mixed');
      const t = dispatchQueuePlans(state.settleMonth).find(x => x.pid === 'ap_mixed');
      dstateOf(t).dispatch = 'yes'; dstateOf(t).approveRv = 'no';
      base.confirmedAt = null; save();
      state.reviewDim='dispatch'; state.reviewFilter='all'; render();
      await new Promise(r => setTimeout(r, 80));
      const b = document.querySelector('[data-action="dispatch-approve"][data-id="' + CSS.escape(t.id) + '"][data-value="yes"]');
      if (!b) return { found: false };
      b.click();
      await new Promise(r => setTimeout(r, 200));
      return { found: true, rv: dstateOf(t).approveRv, stage: dispatchStageOf(t) };
    })()`);
    check(btn.found && btn.rv === 'yes' && btn.stage === 'approved',
      '混合安排拆出来的行审批按钮可点并留痕：' + JSON.stringify(btn));

    /* 10. 刷新后分人审批状态还在 */
    const persist = await ev(`(() => {
      const clean = normalize(JSON.parse(JSON.stringify(DATA)));
      const base = clean.plans.find(p => p.id === 'ap_mixed');
      return { keys: Object.keys(base.dispatchPeople || {}), rv: base.dispatchPeople && Object.values(base.dispatchPeople)[0].approveRv };
    })()`);
    check(persist.keys.length === 1 && persist.rv === 'yes',
      '分人审批状态经过 normalize 不丢：' + JSON.stringify(persist));

    const errs = await ev(`window.__selfErr`);
    check(!errs.length, '全程没有未捕获异常：' + JSON.stringify(errs));

    console.log('\n派单按人拆分 + 审批解耦：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
