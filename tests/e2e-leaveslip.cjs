/* 请假条确认 · 端到端回归
 *
 * 请假条确认和加班申请同构，都在「考勤记录」里做，不进工作复核：
 *   ① 记一条请假 → 请假条默认「待确认」，表单不收请假条字段
 *   ② 请假页有醒目的待补提醒 + KPI 待补卡，明细视角不再提供按人汇总
 *   ③ 明细下拉确认四态齐全，改完立即落库并留一条事件痕迹
 *   ④ 按结论能筛、待补按钮能一键筛；确认后提醒消失
 *   ⑤ 复核表没有请假条列，刷新后结论仍在
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8963, CDP = 8964;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-leaveslip-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* 刷新瞬间执行上下文会被销毁，求值会抛「DATA is not defined」——
       这是正常的过渡态，吞掉继续等，别当成测试失败。 */
    try { if (await fn()) return; } catch (e) { /* 上下文尚未就绪 */ }
    await sleep(150);
  }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const consoleErrors = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        consoleErrors.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    const addLeave = async (title, date) => ev(`(async () => {
      /* 请假必须指定人：测试库可能没有人员档案，先备一位 */
      let sid = (DATA.people[0] || {}).id || '';
      if (!sid) { sid = 'pe-slip'; DATA.people.push({ id: sid, name: '请假测试员', status: 'active' }); save(); }
      openPlanModal('', '${date}', '', 'allday', 'leave');
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formPlan');
      const preset = !!f.querySelector('input[name="planKind"][value="leave"]:checked');
      f.elements['title'].value = '${title}';
      f.elements['leaveType'].value = 'annual';
      /* 人员选择器是搜索式下拉，直接补一条勾选的隐藏项（提交以它为准） */
      const picker = f.querySelector('[data-person-picker]');
      if (picker) picker.insertAdjacentHTML('beforeend',
        '<input type="checkbox" name="staffIds" value="' + sid + '" checked hidden>');
      const hasSlipField = !!f.querySelector('[data-leave-slip], input[name="leaveRv"]');
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 350));
      const q = DATA.plans.find(x => x.title === '${title}');
      return q ? { id: q.id, kind: q.kind, type: q.leaveType, slip: leaveSlipOf(q),
        raw: q.leaveRv || '', preset: preset, hasSlipField: hasSlipField } : { err: 'not saved', preset: preset,
        names: Array.from(f.elements).map(x => x.name).filter(Boolean).join(','),
        valid: f.checkValidity(), msg: f.elements['title'] ? f.elements['title'].validationMessage : '',
        titles: DATA.plans.map(x => x.title).slice(-4).join('|') };
    })()`);

    /* 1. 记一条请假：默认待确认，表单不收请假条字段 */
    const saved = await addLeave('年假 · 体检', '2026-11-27');
    check(!saved.err, '请假记录能正常保存：' + JSON.stringify(saved));
    check(saved.kind === 'leave' && saved.type === 'annual', '假别落库正确');
    check(saved.slip === 'pending', '请假条默认「待确认」，不预设已提交');
    check(saved.preset && !saved.hasSlipField, '表单预选请假，且不收请假条字段——确认在考勤记录做');

    /* 2. 考勤记录 → 请假明细：四态下拉、待补提醒、KPI 待补卡 */
    const ledger = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'leave'; state.leaveMonth = '2026-11';
      state.leaveDim = 'list'; state.leaveKeyword = ''; state.leaveType = 'all'; state.leaveSlipFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const sel = document.querySelector('[data-leave-slip]');
      const alert = document.querySelector('.leave-slip-alert');
      const kpi = Array.from(document.querySelectorAll('.stat-card'))
        .find(x => x.textContent.indexOf('请假条待补') >= 0);
      const heads = Array.from(document.querySelectorAll('.leave-table thead th')).map(x => x.textContent);
      return { rows: document.querySelectorAll('.leave-table tbody tr').length,
        body: document.querySelector('.leave-table tbody') ? document.querySelector('.leave-table tbody').textContent : '',
        hasSel: !!sel, val: sel ? sel.value : '',
        opts: sel ? Array.from(sel.options).map(x => x.textContent) : [],
        alert: alert ? alert.textContent : '', kpi: kpi ? kpi.textContent : '',
        heads: heads.join(' / ') };
    })()`);
    check(ledger.rows === 1 && /年假 · 体检/.test(ledger.body),
      '请假明细列出这条请假（' + ledger.rows + ' 行）');
    check(ledger.hasSel && ledger.val === 'pending', '明细里是可操作的请假条下拉，默认「待确认」');
    check(ledger.opts.join(',') === '已提交,未提交,无需提交,待确认', '请假条四态齐全：' + ledger.opts.join('/'));
    check(/请假条/.test(ledger.heads), '明细表头有「请假条」列：' + ledger.heads);
    check(/1 条请假还没确认请假条/.test(ledger.alert), '有待补时出现醒目提醒：' + ledger.alert.slice(0, 60));
    check(/请假条待补/.test(ledger.kpi) && /1/.test(ledger.kpi), 'KPI 有「请假条待补」卡：' + ledger.kpi.slice(0, 60));

    /* 3. 单人使用：考勤页不再有「按人汇总」切换，默认就是明细 */
    const dim = await ev(`(() => {
      state.view = 'leave'; state.leaveTab = 'leave'; render();
      const segs = Array.from(document.querySelectorAll('.leave-bar .seg button'))
        .map(x => x.textContent);
      return { segs: segs, dim: state.leaveDim };
    })()`);
    check(dim.segs.length === 0 && dim.dim === 'list',
      '考勤页没有按人汇总切换，固定明细视角：' + JSON.stringify(dim));

    /* 4. 明细确认：选「未提交」落库并留痕 */
    const setNo = await ev(`(async () => {
      const sel = document.querySelector('[data-leave-slip]');
      sel.value = 'no';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const q = DATA.plans.find(x => x.id === '${saved.id}');
      const ev = (DATA.events || []).slice(-1)[0] || {};
      const sel2 = document.querySelector('[data-leave-slip]');
      return { rv: q.leaveRv, slip: leaveSlipOf(q), val: sel2 ? sel2.value : '',
        event: ev.text || '', kind: ev.kind || '' };
    })()`);
    check(setNo.rv === 'no' && setNo.slip === 'no' && setNo.val === 'no', '在明细选「未提交」→ 落库并回显');
    check(/请假条确认「未提交」/.test(setNo.event), '确认留了一条事件痕迹：' + setNo.event);

    /* 5. 筛选：按结论 / 只看待补 */
    const filter = await ev(`(async () => {
      state.leaveSlipFilter = 'no'; render();
      await new Promise(r => setTimeout(r, 180));
      const noRows = document.querySelectorAll('.leave-table tbody tr').length;
      state.leaveSlipFilter = 'yes'; render();
      await new Promise(r => setTimeout(r, 180));
      const yesRows = document.querySelectorAll('.leave-table tbody tr').length;
      state.leaveSlipFilter = 'all'; render();
      return { noRows: noRows, yesRows: yesRows };
    })()`);
    check(filter.noRows === 1 && filter.yesRows === 0,
      '按结论筛选生效（未提交 1 行 / 已提交 0 行）：' + JSON.stringify(filter));

    /* 6. 改成「已提交」：提醒消失，筛选与 KPI 跟着变 */
    const setYes = await ev(`(async () => {
      const sel = document.querySelector('[data-leave-slip]');
      sel.value = 'yes';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const q = DATA.plans.find(x => x.id === '${saved.id}');
      const alert = document.querySelector('.leave-slip-alert');
      const kpi = Array.from(document.querySelectorAll('.stat-card'))
        .find(x => x.textContent.indexOf('请假条待补') >= 0);
      return { rv: q.leaveRv, hasAlert: !!alert, kpi: kpi ? kpi.textContent : '' };
    })()`);
    check(setYes.rv === 'yes', '改成「已提交」正常落库');
    check(!setYes.hasAlert, '全部确认后待补提醒消失');
    check(/请假条待补/.test(setYes.kpi) && /0/.test(setYes.kpi), 'KPI 待补数归零');

    /* 7. 待补按钮：再记一条，点提醒直接筛出待补 */
    await addLeave('调休 · 面诊', '2026-11-24');
    const goto = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'leave'; state.leaveMonth = '2026-11';
      state.leaveSlipFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 200));
      const btn = document.querySelector('.leave-slip-alert [data-action="leave-slip-goto"]');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 250));
      return { clicked: !!btn, dim: state.leaveDim, filter: state.leaveSlipFilter,
        tab: state.leaveTab, rows: document.querySelectorAll('.leave-table tbody tr').length };
    })()`);
    check(goto.clicked && goto.dim === 'list' && goto.filter === 'todo' && goto.tab === 'leave',
      '点「只看待补」直接切到请假明细并筛出待补：' + JSON.stringify(goto));
    check(goto.rows === 1, '待补筛选只剩未确认的那条（' + goto.rows + ' 行）');

    /* 8. 「无需提交」也要能显式选 */
    const none = await ev(`(async () => {
      const sel = document.querySelector('[data-leave-slip]');
      sel.value = 'none';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      return { rv: DATA.plans.find(x => x.id === sel.dataset.leaveSlip).leaveRv,
        alert: !!document.querySelector('.leave-slip-alert') };
    })()`);
    check(none.rv === 'none' && !none.alert, '选「无需提交」也算确认，提醒消失');

    /* 9. 复核表没有请假条列；顶部不再有提醒条，请假 / 退场只在完成率脚注里说一次 */
    const review = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = '2026-11-27'; state.settleMonth = '2026-11'; render();
      await new Promise(r => setTimeout(r, 220));
      const foot = document.querySelector('.stat-card .stat-foot');
      return {
        heads: Array.from(document.querySelectorAll('.review-table thead th')).map(x => x.textContent).join(' / '),
        foot: foot ? foot.textContent.replace(/\\s+/g, ' ').trim() : '',
        bars: document.querySelectorAll('.review-alert, .settle-note').length
      };
    })()`);
    check(review.heads.indexOf('请假条') < 0, '复核表没有请假条列：' + review.heads);
    check(review.bars === 0, '工作复核顶部不再有提醒条 / 口径条：' + review.bars);
    check(/请假 2/.test(review.foot) && /不计入/.test(review.foot),
      '请假条数只在完成率脚注里说明不计入：' + review.foot);

    /* 10. 刷新后结论仍在 */
    await ev(`DB.flush()`);
    await send('Page.reload', { ignoreCache: false });
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), '刷新后 boot 完成', 60000);
    const reloaded = await ev(`(() => {
      const q = DATA.plans.find(x => x.id === '${saved.id}');
      return q ? { rv: q.leaveRv, slip: leaveSlipOf(q) } : { err: 'missing' };
    })()`);
    check(reloaded.rv === 'yes' && reloaded.slip === 'yes', '刷新页面后请假条结论仍在：' + JSON.stringify(reloaded));

    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n请假条 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
