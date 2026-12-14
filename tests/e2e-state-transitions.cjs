/* 状态机 8 处断点的回归：重开计数 / 顺延续做继承 / 排期待办回退 /
 * 分人审批清理 / 批量派单锁定 / 分人状态裁剪 / 删除引用清理 / kind 转换归一。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8905, CDP = 8922;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-statetrans-e2e-'));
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
      DATA.people = [
        { id:'pe1', name:'我', company:'', department:'', role:'', phone:'' },
        { id:'pe2', name:'李四', company:'', department:'', role:'', phone:'' },
        { id:'pe3', name:'王五', company:'', department:'', role:'', phone:'' }
      ];
      setMe('pe1');
      DATA.projects = [{ id:'pj', name:'测试项目', code:'T', status:'active', managerId:'pe1', manager:'我' }];
    })()`);

    /* ---------- 1. 编辑弹窗改状态仍记重开次数 ---------- */
    const reopen = await ev(`(() => {
      DATA.logs = [{
        id:'sm_reopen', kind:'issue', title:'重开计数', status:'resolved',
        solution:'根因已定位，配置错误已修正', reopenCount:0, updates:[], createdAt:Date.now()
      }];
      const l = DATA.logs[0];
      const prev = l.status;
      Object.assign(l, { status:'open' });               // 模拟编辑弹窗先写回
      addLogUpdate(l, { prevStatus:prev, status:'open', text:'编辑弹窗改回待处理' });
      return { status:l.status, count:l.reopenCount, updates:l.updates.length,
        flow:l.updates[0] && l.updates[0].text, resolvedAt:l.resolvedAt };
    })()`);
    check(reopen.status === 'open' && reopen.count === 1 && reopen.updates === 1 && !reopen.resolvedAt,
      '编辑改状态带 prevStatus：resolved→open 计一次重开并留流水：' + JSON.stringify(reopen));
    const formWired = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8')
      .indexOf('prevStatus, status: obj.status') >= 0;
    check(formWired, '编辑弹窗提交处确实把 prevStatus 传给 addLogUpdate');

    /* ---------- 2. 顺延 / 续做继承业务类型与加班请假口径 ---------- */
    const inherit = await ev(`(() => {
      DATA.plans = [];
      const src = { id:'sm_src', projectId:'', date:todayKey(), title:'加班内部活', status:'carry',
        period:'morning', staffIds:['pe2'], staff:'李四', kind:'internal', leaveType:'', leaveRv:'',
        ot:true, otKind:'restday', otNo:'OT-88', otNote:'口头批准', otRv:'yes' };
      DATA.plans.push(src);
      const next = toKey(addDays(fromKey(todayKey()), 1));
      const carry = createCarryPlan(src, next, '客户改期');
      const cont = createContinuePlan(src, next, 'afternoon');
      const pick = p => ({ kind:p.kind, ot:p.ot, otKind:p.otKind, otNo:p.otNo, otRv:p.otRv,
        leaveType:p.leaveType, leaveRv:p.leaveRv, status:p.status });
      return { carry:pick(carry), cont:pick(cont) };
    })()`);
    check(inherit.carry.kind === 'internal' && inherit.carry.ot === true &&
      inherit.carry.otKind === 'restday' && inherit.carry.otNo === 'OT-88' && inherit.carry.otRv === 'yes',
      '顺延继承 kind / 加班档位 / 申请单号与结论：' + JSON.stringify(inherit.carry));
    check(inherit.cont.kind === 'internal' && inherit.cont.ot === true &&
      inherit.cont.otKind === 'restday' && inherit.cont.otNo === 'OT-88' && inherit.cont.status === 'todo',
      '续做继承同样字段且不继承原状态：' + JSON.stringify(inherit.cont));
    const leave = await ev(`(() => {
      const src = DATA.plans[0];
      Object.assign(src, { id:'sm_leave', kind:'leave', leaveType:'annual', leaveRv:'yes', ot:false, otKind:'', otNo:'' });
      const p = createCarryPlan(src, toKey(addDays(fromKey(todayKey()), 3)), '继续请假');
      return { kind:p.kind, leaveType:p.leaveType, leaveRv:p.leaveRv };
    })()`);
    check(leave.kind === 'leave' && leave.leaveType === 'annual' && leave.leaveRv === 'yes',
      '请假顺延保留请假类型与请假条结论：' + JSON.stringify(leave));

    /* ---------- 3. 安排取消 / 顺延时回退「排期即结案」的待办 ---------- */
    const rollback = await ev(`(() => {
      DATA.logs = []; DATA.plans = [];
      const mk = id => ({ id, kind:'todo', title:id, status:'open', planIds:[], updates:[],
        solution:'', createdAt:Date.now() });
      DATA.logs.push(mk('sm_todo_cancel'), mk('sm_todo_carry'), mk('sm_todo_delete'));
      const p1 = scheduleLogToPlan('sm_todo_cancel', { date:todayKey(), period:'morning' });
      const p2 = scheduleLogToPlan('sm_todo_carry', { date:todayKey(), period:'afternoon' });
      const p3 = scheduleLogToPlan('sm_todo_delete', { date:todayKey(), period:'evening' });
      const scheduled = DATA.logs.map(l => ({ id:l.id, status:l.status, sched:l.schedResolved || '' }));
      setPlanStatus(p1, 'cancel');
      setPlanStatus(p2, 'carry');
      removePlanCleanup(p3.id);
      const after = DATA.logs.map(l => ({ id:l.id, status:l.status, sched:l.schedResolved || '',
        last:(l.updates || []).slice(-1)[0].text, count:l.reopenCount }));
      return { scheduled, after };
    })()`);
    check(rollback.scheduled.every(x => x.status === 'resolved' && x.sched),
      '三条待办排期后都结案并记下来源安排：' + JSON.stringify(rollback.scheduled));
    const byId = Object.fromEntries(rollback.after.map(x => [x.id, x]));
    check(byId.sm_todo_cancel.status === 'open' && !byId.sm_todo_cancel.sched && /取消/.test(byId.sm_todo_cancel.last),
      '安排取消 → 待办重新打开并留原因：' + JSON.stringify(byId.sm_todo_cancel));
    check(byId.sm_todo_carry.status === 'open' && !byId.sm_todo_carry.sched && /顺延/.test(byId.sm_todo_carry.last),
      '安排顺延 → 待办重新打开并留原因：' + JSON.stringify(byId.sm_todo_carry));
    check(byId.sm_todo_delete.status === 'open' && !byId.sm_todo_delete.sched && /删除/.test(byId.sm_todo_delete.last),
      '安排删除仍按原口径回退：' + JSON.stringify(byId.sm_todo_delete));

    /* ---------- 4. 改复核结论清掉原安排与分人栏里的审批 ---------- */
    const approve = await ev(`(() => {
      DATA.plans = [{ id:'sm_appr', projectId:'', date:todayKey(), title:'审批清理', status:'todo',
        period:'morning', staffIds:['pe1','pe2'], staff:'我、李四',
        checkin:'yes', hoursRv:'yes', dispatchRv:'yes', approveRv:'yes', approvedAt:123,
        dispatchPeople:{ pe2:{ dispatch:'yes', approveRv:'yes', approvedAt:456 } } }];
      const p = DATA.plans[0];
      const before = { own:p.approveRv, other:p.dispatchPeople.pe2.approveRv };
      applyReview(p.id, 'checkin', 'no');
      return { before, own:p.approveRv, ownAt:p.approvedAt,
        other:p.dispatchPeople.pe2.approveRv, otherAt:p.dispatchPeople.pe2.approvedAt };
    })()`);
    check(approve.before.own === 'yes' && approve.before.other === 'yes' &&
      approve.own === 'no' && approve.other === 'no' && !approve.ownAt && !approve.otherAt,
      '复核结论变化同时清原安排与每个人的审批：' + JSON.stringify(approve));

    /* ---------- 5. 批量派单跳过「已复核确认」原安排的分人行 ---------- */
    const batch = await ev(`(async () => {
      setMe('pe1');
      DATA.plans = ['sm_locked','sm_free'].map((id, i) => ({
        id, projectId:'', date:todayKey(), title:id, status:'todo', period:'morning',
        staffIds:['pe1','pe2'], staff:'我、李四', managerId:'pe1',
        checkin:'', hoursRv:'', dispatchRv:'', dispatch:'',
        confirmedAt:i === 0 ? Date.now() : null, dispatchPeople:{}
      }));
      state.view = 'review'; state.reviewDim = 'dispatch'; state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7);
      render();
      await new Promise(r => setTimeout(r, 350));
      const btn = document.querySelector('[data-action="dispatch-queue-all"]');
      if (!btn) return { err:'没有批量派单按钮' };
      const oldConfirm = askConfirm; askConfirm = async () => true;
      btn.click();
      await new Promise(r => setTimeout(r, 450));
      askConfirm = oldConfirm;
      const locked = DATA.plans.find(p => p.id === 'sm_locked');
      const free = DATA.plans.find(p => p.id === 'sm_free');
      return { lockedReview:SettleCore.reviewLocked(locked), lockedDispatch:(locked.dispatchPeople.pe2 || {}).dispatch || '',
        freeReview:SettleCore.reviewLocked(free), freeDispatch:(free.dispatchPeople.pe2 || {}).dispatch || '' };
    })()`);
    check(!batch.err && batch.lockedReview === true && batch.freeReview === false &&
      batch.lockedDispatch !== 'yes' && batch.freeDispatch === 'yes',
      '已复核确认的派单行被跳过，未确认的仍可批量派单：' + JSON.stringify(batch));

    /* ---------- 6. 人员移除后旧分人状态不再复活 ---------- */
    const trim = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'sm_free');
      p.staffIds = ['pe2','pe3'];
      p.dispatchPeople = {
        pe1:{ dispatch:'yes', approveRv:'no', approvedAt:null },
        pe2:{ dispatch:'yes', approveRv:'yes', approvedAt:1 },
        pe3:{ dispatch:'no', approveRv:'no', approvedAt:null },
        ghost:{ dispatch:'yes', approveRv:'yes', approvedAt:2 }
      };
      const t = personTaskOf(p, 'pe3');
      const st = dstateOf(t);
      return { keys:Object.keys(p.dispatchPeople).sort(), ghost:!!p.dispatchPeople.ghost,
        pe3:st.dispatch, pe2:p.dispatchPeople.pe2.approveRv };
    })()`);
    check(trim.ghost === false && trim.keys.indexOf('pe1') >= 0 && trim.pe3 === 'no' && trim.pe2 === 'yes',
      '读时裁掉已移除人员，保留名单内与「我」那一格：' + JSON.stringify(trim));

    /* ---------- 7. 删除事项清干净引用，followIssueId 能落盘 ---------- */
    const del = await ev(`(() => {
      DATA.logs = [{ id:'sm_issue', kind:'issue', title:'持续跟进', status:'open',
        planIds:['sm_owner'], updates:[], createdAt:Date.now() }];
      DATA.plans = [{ id:'sm_owner', projectId:'', date:todayKey(), title:'原安排', status:'todo',
        period:'morning', staffIds:[], staff:'', issueIds:[], followIssueId:'sm_issue' }];
      DATA.attachments = [{ id:'sm_att', name:'附件', size:0,
        links:[{ type:'log', id:'sm_issue' }, { type:'plan', id:'sm_owner' }] }];
      applyPlanIssueLinks('sm_issue', ['sm_owner']);
      const before = { issueIds:DATA.plans[0].issueIds.slice(), follow:DATA.plans[0].followIssueId };
      removeLogCleanup('sm_issue');
      const p = DATA.plans[0], a = DATA.attachments[0];
      const after = { logs:DATA.logs.length, issueIds:p.issueIds.slice(), follow:p.followIssueId || '',
        links:a.links.map(k => k.type + ':' + k.id) };
      const copy = JSON.parse(JSON.stringify(DATA));
      copy.plans = [{ id:'p2', followIssueId:'sm_issue', date:todayKey(), title:'t', status:'todo' }];
      copy.logs = [];
      const kept = normalize(copy).plans[0].followIssueId;
      return { before, after, kept };
    })()`);
    check(del.before.issueIds.indexOf('sm_issue') >= 0 && del.after.logs === 0 &&
      del.after.issueIds.length === 0 && !del.after.follow &&
      del.after.links.join(',') === 'plan:sm_owner' && del.kept === 'sm_issue',
      '删除事项清 issueIds / followIssueId / 附件链接，且 followIssueId 进白名单：' + JSON.stringify(del));

    /* ---------- 8. kind 转换归一状态 ---------- */
    const kind = await ev(`(() => {
      DATA.logs = [{ id:'sm_kind', kind:'issue', title:'待确认转小事', status:'waiting', solution:'',
        planIds:['sm_owner'], updates:[], reopenCount:0, createdAt:Date.now() }];
      DATA.plans = [{ id:'sm_owner', projectId:'', date:todayKey(), title:'原安排', status:'todo',
        period:'morning', staffIds:[], staff:'', issueIds:['sm_kind'] }];
      convertLogKind('sm_kind', 'work');
      const l = DATA.logs[0];
      const toWork = { kind:l.kind, status:l.status, reopen:l.reopenCount, planIds:l.planIds.slice(), updates:l.updates.length };
      convertLogKind('sm_kind', 'todo');
      return { toWork, back:{ kind:l.kind, status:l.status, reopen:l.reopenCount,
        last:(l.updates || []).slice(-1)[0].text } };
    })()`);
    check(kind.toWork.kind === 'work' && kind.toWork.status === 'resolved' &&
      kind.toWork.reopen === 0 && kind.toWork.planIds.length === 0 && kind.toWork.updates === 1,
      '问题待确认 → 小事：归一已解决、清关联、留流水：' + JSON.stringify(kind.toWork));
    check(kind.back.kind === 'todo' && kind.back.status === 'open' && /重新打开/.test(kind.back.last),
      '小事 → 待办：重新打开，不再停在已完成：' + JSON.stringify(kind.back));

    console.log('\n合计 ' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
