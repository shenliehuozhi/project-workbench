/* 工作复核 · 复核日历（热力月历 + 当日清单）
 * 覆盖：按工作日分色、缺安排 / 未确认 / 缺卡 / 缺工时 / 加班未申请 / 请假待确认、
 *      请假固定蓝色（假条确认后仍蓝色）、点格子开清单直接确认、加班跳去申请、切回按时间视角。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8855, CDP = 9389;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-reviewcal-'));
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
    const settle = (fallback = 450) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__rcErr = [];
      window.addEventListener('error', e => window.__rcErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__rcErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    const dates = await ev(`(() => {
      const ppl = DATA.people.filter(p => p.type === 'internal');
      const me = ppl[0].id, other = ppl[1].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      DATA.projects.push({ id: 'rc_p1', name: '复核日历测试项目', code: 'RC-001', managerId: other,
        color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      const wd = monthKeysOf(fromKey('2026-11-01')).filter(k => !isRestKey(k));
      const rest = monthKeysOf(fromKey('2026-11-01')).find(k => isRestKey(k));
      const mk = (id, date, title, extra) => Object.assign({
        id: id, projectId: 'rc_p1', title: title, date: date, period: 'morning', status: 'done',
        staffIds: [me], staff: personName(me), createdAt: Date.now(),
        dispatchRv: 'yes', dispatch: 'yes', checkin: 'yes', hoursRv: 'yes', hours: 4
      }, extra || {});
      DATA.plans.push(mk('rc_done', wd[0], '已闭环', { confirmedAt: Date.now(), confirmMode: 'auto' }));
      DATA.plans.push(mk('rc_pending', wd[1], '还没签字'));
      DATA.plans.push(mk('rc_checkin', wd[2], '缺打卡', { checkin: 'pending' }));
      DATA.plans.push(mk('rc_hours', wd[3], '缺工时', { hoursRv: 'no', hours: 0 }));
      DATA.plans.push({ id: 'rc_leave', title: '请假一天', kind: 'leave', leaveType: 'personal',
        date: wd[4], period: 'morning', status: 'done', staffIds: [me], staff: personName(me),
        leaveRv: 'pending', createdAt: Date.now() });
      DATA.plans.push(mk('rc_ot', wd[6], '加班没申请', {
        ot: 'workday', otRv: 'no', confirmedAt: Date.now(), confirmMode: 'auto'
      }));
      state.view = 'review'; state.reviewDim = 'calendar'; state.settleMonth = '2026-11';
      state.reviewDate = '2026-11-01'; state.reviewFilter = 'all';
      render();
      return { wd: wd.slice(0, 7), rest: rest };
    })()`);
    check(dates.wd.length === 7 && !!dates.rest, '测试数据就位：7 个工作日 + 休息日');
    await settle(600);

    /* 1. 视角与格子分色 */
    const nav = await ev(`Array.from(document.querySelectorAll('.review-toolbar .seg button')).map(b =>
      ({ text: b.textContent.replace(/\\s+/g, ' ').trim(), active: b.classList.contains('active') }))`);
    check(nav.some(b => /复核日历/.test(b.text) && b.active), '视角里有「复核日历」且当前选中：' + JSON.stringify(nav.map(b => b.text)));
    const kpi = await ev(`document.querySelector('#content').textContent.replace(/\\s+/g, ' ')`);
    check(/工作日闭环率/.test(kpi) && /未确认天数/.test(kpi) && /缺打卡天数/.test(kpi),
      '日历 KPI 按天统计闭环 / 未确认 / 缺卡');
    check(/已闭环 1 \/ 应复核 21 天/.test(kpi) && /未确认天数\s*20\s*天/.test(kpi),
      'KPI 数字按真实工作日算，不把邻月空格算进来：' + kpi.slice(0, 160));

    const cells = await ev(`(function(){
      const out = {};
      ${JSON.stringify(dates.wd)}.forEach(k => {
        const c = document.querySelector('.rcal-cell[data-date="' + k + '"]');
        out[k] = c ? { cls: c.className, txt: c.textContent.replace(/\\s+/g, ' ').trim(), title: c.title } : null;
      });
      const r = document.querySelector('.rcal-cell[data-date="' + ${JSON.stringify(dates.rest)} + '"]');
      out.rest = r ? { cls: r.className, txt: r.textContent.replace(/\\s+/g, ' ').trim() } : null;
      return out;
    })()`);
    check(!!cells[dates.wd[0]] && /is-done/.test(cells[dates.wd[0]].cls), '当天三项齐且已签 → 绿色已闭环');
    check(/is-pending/.test(cells[dates.wd[1]].cls) && /未确认/.test(cells[dates.wd[1]].txt),
      '没签字 → 红色未确认：' + cells[dates.wd[1]].txt);
    check(/is-checkin/.test(cells[dates.wd[2]].cls) && /缺卡/.test(cells[dates.wd[2]].txt),
      '缺打卡 → 橙色缺卡：' + cells[dates.wd[2]].txt);
    check(/is-hours/.test(cells[dates.wd[3]].cls) && /缺工时/.test(cells[dates.wd[3]].txt),
      '缺工时 → 紫色缺工时：' + cells[dates.wd[3]].txt);
    check(/is-leave/.test(cells[dates.wd[4]].cls) && /假条/.test(cells[dates.wd[4]].txt),
      '请假待确认 → 蓝色格子 + 红色假条 chip：' + cells[dates.wd[4]].txt);
    check(/is-gap/.test(cells[dates.wd[5]].cls) && /缺安排/.test(cells[dates.wd[5]].txt),
      '工作日一条都没排 → 红色缺安排：' + cells[dates.wd[5]].txt);
    check(/is-ot/.test(cells[dates.wd[6]].cls) && /加班未申请/.test(cells[dates.wd[6]].txt),
      '加班没申请 → 粉色告警，即使三项已齐也不算闭环：' + cells[dates.wd[6]].txt);
    check(!!cells.rest && /is-rest/.test(cells.rest.cls), '休息日不算工作日缺口');

    /* 2. 点格子打开当天清单，未打卡 / 未填工时有提醒 */
    await ev(`document.querySelector('.rcal-cell[data-date="' + '${dates.wd[2]}' + '"]').click()`);
    await settle(500);
    const dayModal = await ev(`(() => {
      const m = document.querySelector('.modal');
      return { open: !m.hidden, txt: m.textContent.replace(/\\s+/g, ' '),
        confirm: !!m.querySelector('[data-action="review-day-confirm"][data-id="rc_checkin"]') };
    })()`);
    check(dayModal.open && /复核日历/.test(dayModal.txt), '点格子打开当天复核清单');
    check(dayModal.confirm && /提醒补卡/.test(dayModal.txt), '清单里直接提示未打卡要补卡');

    /* 3. 清单里手动确认：签字留痕，但缺卡缺口仍在，格子不能变绿 */
    await ev(`document.querySelector('.modal [data-action="review-day-confirm"][data-id="rc_checkin"]').click()`);
    await settle(500);
    const asked = await ev(`!!document.querySelector('#confirmLayer [data-action="confirm-ok"]')`);
    check(asked, '缺卡状态下确认要先过二次确认');
    if (asked) {
      await ev(`document.querySelector('#confirmLayer [data-action="confirm-ok"]').click()`);
      await settle(600);
    }
    const afterConfirm = await ev(`(() => {
      const c = document.querySelector('.rcal-cell[data-date="' + '${dates.wd[2]}' + '"]');
      return { cls: c ? c.className : '', signed: isConfirmed(DATA.plans.find(p => p.id === 'rc_checkin')) };
    })()`);
    check(afterConfirm.signed && /is-checkin/.test(afterConfirm.cls),
      '人工确认留痕，但缺卡仍是橙色、不算闭环：' + JSON.stringify(afterConfirm));

    /* 4. 请假条在当天清单里确认 → 格子自动变绿 */
    await ev(`document.querySelector('.rcal-cell[data-date="' + '${dates.wd[4]}' + '"]').click()`);
    await settle(500);
    await ev(`document.querySelector('.modal [data-action="review-day-leave"][data-id="rc_leave"][data-value="yes"]').click()`);
    await settle(600);
    const afterLeave = await ev(`(() => {
      const c = document.querySelector('.rcal-cell[data-date="' + '${dates.wd[4]}' + '"]');
      return c ? { cls: c.className, txt: c.textContent.replace(/\\s+/g, ' ').trim() } : null;
    })()`);
    check(afterLeave && /is-leaveOk/.test(afterLeave.cls) && /请假 1/.test(afterLeave.txt),
      '确认请假条后仍是蓝色请假，不再混进闭环绿：' + JSON.stringify(afterLeave));

    /* 5. 从清单切回按时间，落在这天 */
    await ev(`document.querySelector('.modal [data-action="review-day-list"]').click()`);
    await settle(500);
    const view = await ev(`(() => ({ dim: state.reviewDim, scope: state.reviewScope, date: state.reviewDate,
      modal: !document.getElementById('modalLayer').hidden }))()`);
    check(view.dim === 'time' && view.scope === 'month' && view.date === dates.wd[4] && !view.modal,
      '「按时间查看这天」直接落到对应月份：' + JSON.stringify(view));

    /* 6. 加班未申请：当天清单有「去申请」，点了落到考勤记录的待申请筛选 */
    await ev(`(() => { state.view = 'review'; state.reviewDim = 'calendar'; state.settleMonth = '2026-11'; render(); })()`);
    await settle(400);
    await ev(`document.querySelector('.rcal-cell[data-date="' + '${dates.wd[6]}' + '"]').click()`);
    await settle(500);
    const otModal = await ev(`(() => {
      const m = document.querySelector('.modal');
      const btn = m.querySelector('[data-action="goto"][data-leave-tab="ot"]');
      return { txt: m.textContent.replace(/\\s+/g, ' '), hasBtn: !!btn,
        filter: btn ? btn.dataset.otApplyFilter : '' };
    })()`);
    check(/加班未申请/.test(otModal.txt) && /去申请/.test(otModal.txt) && otModal.hasBtn,
      '加班未申请的当天清单提示去申请：' + otModal.txt.slice(0, 120));
    check(otModal.filter === 'todo', '去申请按钮带待申请筛选：' + otModal.filter);
    await ev(`document.querySelector('.modal [data-action="goto"][data-leave-tab="ot"]').click()`);
    await settle(600);
    const otPage = await ev(`({ view: state.view, tab: state.leaveTab, month: state.leaveMonth,
      filter: state.otApplyFilter, modal: !document.getElementById('modalLayer').hidden })`);
    check(otPage.view === 'leave' && otPage.tab === 'ot' && otPage.month === '2026-11' &&
      otPage.filter === 'todo' && !otPage.modal,
      '跳到考勤记录 → 加班并只看待申请：' + JSON.stringify(otPage));

    const errors = await ev(`window.__rcErr || []`);
    check(!errors.length, '全程没有未捕获异常：' + JSON.stringify(errors));

    console.log('\n工作复核 · 复核日历：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
