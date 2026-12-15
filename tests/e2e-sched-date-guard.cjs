/* 待办「排到工作安排」的日期防误点 回归
 * 起因：把待办排到「本周五」，结果落到了上一周的周五（12-11），工作安排停在当前周看不到这条。
 * 覆盖：
 *   1) 弹窗日期默认是今天 / 待办截止日，不再拿登记日期当锚（登记日期可能是好几天前）；
 *   2) 日期框下实时显示「周几 · 本周 / 上周 / 下周」，非本周标橙（is-away）；
 *   3) 「今天 / 明天 / 本周五（下周五）」快捷按钮能直接落到正确的那一天；
 *   4) 保存后工作安排的查看周跟着对齐到新安排那一周，toast 带周几 / 跨周提示；
 *   5) 落在这一周 / 下一周都真的出现在工作安排表格里。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8919, CDP = 8932;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sched-date-e2e-'));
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
    const settle = (fallback = 900) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__sdErr = [];
      window.addEventListener('error', e => window.__sdErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__sdErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------------- 0. 造数据：一条很久前登记的待办 + 一条带截止日的待办 ---------------- */
    const seeded = await ev(`(() => {
      const pid = (DATA.projects[0] || {}).id || '';
      DATA.logs = DATA.logs.filter(l => !/^sd_/.test(l.id));
      DATA.plans = (DATA.plans || []).filter(p => !/^sd_plan_/.test(p.id));
      const now = Date.now();
      DATA.logs.push({
        id: 'sd_old', kind: 'todo', status: 'open', title: '很久前登记的待办', date: toKey(addDays(new Date(), -35)),
        dueDate: '', projectId: pid, priority: '', detail: '', updates: [],
        planId: null, planIds: [], createdAt: now, updatedAt: now
      });
      DATA.logs.push({
        id: 'sd_due', kind: 'todo', status: 'open', title: '有截止日的待办', date: toKey(addDays(new Date(), -20)),
        dueDate: toKey(addDays(new Date(), 3)), projectId: pid, priority: '', detail: '', updates: [],
        planId: null, planIds: [], createdAt: now, updatedAt: now
      });
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      save(); render();
      const tk = todayKey(), d0 = fromKey(tk), idx = (d0.getDay() + 6) % 7;
      return {
        pid, today: tk, idx, due: toKey(addDays(d0, 3)), thisFriMon: toKey(mondayOf(d0)),
        thisFri: toKey(addDays(d0, (4 - idx + 7) % 7)),
        lastFri: toKey(addDays(mondayOf(d0), -3)),
        nextMon: toKey(addDays(mondayOf(d0), 7))
      };
    })()`);
    await settle();
    check(!!seeded.pid, '测试数据就绪（有可用项目）');

    /* ---------------- 1. 默认日期 = 今天；不是登记日期 ---------------- */
    const open1 = await ev(`(async () => {
      openScheduleModal('sd_old');
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formScheduleLog');
      const inp = f && f.querySelector('input[name="date"]');
      const hint = f && f.querySelector('[data-sched-date-hint]');
      const quick = f ? Array.from(f.querySelectorAll('.sched-date-btn')).map(b => b.textContent.trim()) : [];
      return { open: !!f, val: inp && inp.value, hint: hint && hint.textContent, away: hint && hint.classList.contains('is-away'), quick };
    })()`);
    check(open1.open && open1.val === seeded.today,
      '排期弹窗日期默认是今天，不再用 35 天前的登记日期：' + open1.val);
    check(/今天/.test(open1.hint || '') && /本周/.test(open1.hint || '') && !open1.away,
      '日期下方显示「周几 · 今天（本周）」且不标橙：' + JSON.stringify([open1.hint, open1.away]));
    const wantFri = seeded.idx <= 4 ? '本周五' : '下周五';
    check(JSON.stringify(open1.quick) === JSON.stringify(['今天', '明天', wantFri]),
      '快捷按钮是 今天 / 明天 / ' + wantFri + '：' + JSON.stringify(open1.quick));

    /* ---------------- 2. 改到上周五：提示变「上周」并标橙 ---------------- */
    const last = await ev(`(() => {
      const f = document.getElementById('formScheduleLog');
      const inp = f.querySelector('input[name="date"]');
      inp.value = ${JSON.stringify(seeded.lastFri)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const hint = f.querySelector('[data-sched-date-hint]');
      return { val: inp.value, hint: hint.textContent, away: hint.classList.contains('is-away'),
        color: getComputedStyle(hint).color };
    })()`);
    check(/上周/.test(last.hint) && /周五/.test(last.hint) && last.away,
      '日期落到上周五时提示写「上周」并标橙：' + JSON.stringify([last.hint, last.away]));

    /* ---------------- 3. 点「本周五」快捷：落回本周，提示不标橙 ---------------- */
    const quick = await ev(`(() => {
      const f = document.getElementById('formScheduleLog');
      const btns = Array.from(f.querySelectorAll('.sched-date-btn'));
      const target = btns.find(b => /周/.test(b.textContent));
      target.click();
      const inp = f.querySelector('input[name="date"]');
      const hint = f.querySelector('[data-sched-date-hint]');
      return { val: inp.value, hint: hint.textContent, away: hint.classList.contains('is-away'),
        pressed: target.getAttribute('aria-pressed') };
    })()`);
    check(quick.val === seeded.thisFri, '点「' + wantFri + '」快捷直接落到本周五：' + quick.val);
    check(/本周/.test(quick.hint) && !/上周/.test(quick.hint) && !quick.away && quick.pressed === 'true',
      '提示同步为「本周」、取消标橙并选中该快捷：' + JSON.stringify([quick.hint, quick.away, quick.pressed]));

    await ev(`closeModal({ hard: true })`);
    await settle(200);

    /* ---------------- 4. 有截止日的待办：默认用截止日 ---------------- */
    const due = await ev(`(async () => {
      openScheduleModal('sd_due');
      await new Promise(r => setTimeout(r, 150));
      const inp = document.querySelector('#formScheduleLog input[name="date"]');
      return inp ? inp.value : '';
    })()`);
    check(due === seeded.due, '有待办截止日的按截止日预填：' + due + ' / ' + seeded.due);
    await ev(`closeModal({ hard: true })`);
    await settle(200);

    /* ---------------- 5. 提交：落在本周五，视图与 toast 跟着走 ---------------- */
    const saved = await ev(`(async () => {
      state.view = 'issues';
      openScheduleModal('sd_old');
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formScheduleLog');
      /* 先故意把周视图停在上一周，验证保存后会跟着新安排对齐 */
      state.weekStart = mondayOf(addDays(fromKey(${JSON.stringify(seeded.today)}), -28));
      const target = Array.from(f.querySelectorAll('.sched-date-btn')).find(b => /周/.test(b.textContent));
      target.click();
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 300));
      const plan = DATA.plans.find(p => p.issueIds && p.issueIds.indexOf('sd_old') >= 0);
      const log = DATA.logs.find(l => l.id === 'sd_old');
      const toast = (document.querySelector('#toast .toast-msg') || {}).textContent || '';
      return {
        planId: plan && plan.id, date: plan && plan.date, note: plan && plan.note,
        logStatus: log && log.status, schedResolved: log && log.schedResolved,
        solution: log && log.solution, toast,
        weekStart: toKey(state.weekStart),
        modalOpen: !document.getElementById('modalLayer').hidden,
        inWeek: !!(plan && inWeek(plan.date))
      };
    })()`);
    check(saved.planId && saved.date === seeded.thisFri && /由待办排期生成/.test(saved.note || ''),
      '安排按点选的本周五生成：' + JSON.stringify([saved.date, saved.note]));
    check(saved.logStatus === 'resolved' && saved.schedResolved === saved.planId,
      '待办同步结案并记下来源安排');
    check(/周五/.test(saved.toast) && /已生成/.test(saved.toast),
      'toast 里写明日期 + 周几：' + saved.toast);
    check(seeded.thisFriMon === saved.weekStart && saved.inWeek,
      '工作安排的查看周已对齐到新安排所在周：' + saved.weekStart);
    check(!saved.modalOpen, '提交后弹窗关闭');

    const inTable = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table'; render();
      await new Promise(r => setTimeout(r, 300));
      const txt = Array.from(document.querySelectorAll('.wk-work .wk-link')).map(b => b.textContent);
      return { found: txt.some(t => /很久前登记的待办/.test(t)), weekStart: toKey(state.weekStart) };
    })()`);
    check(inTable.found, '切到工作安排当周就能看到这条安排（' + inTable.weekStart + '）');

    /* ---------------- 6. 排到下一周周一：提示「下周」标橙，保存后视图跟到下周 ---------------- */
    const next = await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id || '';
      const now = Date.now();
      DATA.logs.push({ id: 'sd_next', kind: 'todo', status: 'open', title: '下周一的待办', date: toKey(addDays(new Date(), -5)),
        dueDate: '', projectId: pid, priority: '', detail: '', updates: [],
        planId: null, planIds: [], createdAt: now, updatedAt: now });
      state.view = 'calendar'; state.weekStart = mondayOf(fromKey(${JSON.stringify(seeded.today)})); render();
      openScheduleModal('sd_next');
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formScheduleLog');
      const inp = f.querySelector('input[name="date"]');
      inp.value = ${JSON.stringify(seeded.nextMon)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const hint = f.querySelector('[data-sched-date-hint]');
      const hintText = hint.textContent, away = hint.classList.contains('is-away');
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 300));
      const plan = DATA.plans.find(p => p.issueIds && p.issueIds.indexOf('sd_next') >= 0);
      const toast = (document.querySelector('#toast .toast-msg') || {}).textContent || '';
      const cells = Array.from(document.querySelectorAll('.wk-work .wk-link')).map(b => b.textContent);
      return { hintText, away, date: plan && plan.date, toast, weekStart: toKey(state.weekStart),
        inTable: cells.some(t => /下周一的待办/.test(t)) };
    })()`);
    check(/下周/.test(next.hintText) && next.away, '排到下周一时提示写「下周」并标橙：' + JSON.stringify([next.hintText, next.away]));
    check(next.date === seeded.nextMon, '按选择的日期保存：' + next.date);
    check(next.weekStart === seeded.nextMon, '周视图自动对齐到新安排所在周：' + next.weekStart);
    check(/下周/.test(next.toast) && /已切到那一周/.test(next.toast), 'toast 说明跨周并已切过去：' + next.toast);
    check(next.inTable, '下周的工作安排表格里能看到这条');

    const errs = await ev(`window.__sdErr`);
    check(Array.isArray(errs) && errs.length === 0, '全程没有脚本错误：' + JSON.stringify(errs));

    console.log('\n排期日期防误点：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
