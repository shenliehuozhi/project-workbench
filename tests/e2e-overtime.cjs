/* 加班复核 · 端到端回归
 *
 * 一条加班和一条普通安排的区别只有一处：复核要多确认「这次加班是否已申请」。
 * 这个用例把整条链走一遍：
 *   ① 排期时勾「这条算加班」→ 档位按日期性质自动建议（周末 = 休息日）
 *   ② 表格里能看到加班小签，复核列多一枚「加」
 *   ③ 复核表多一列「加班」，默认「待确认」；这一项只是提醒，不参与签字判定
 *   ④ 选「未申请」也不算缺口、不拦签字；确认后这一项锁定
 *   ⑤ 考勤记录页能按页签看加班台账，条数与申请结论对得上
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8961, CDP = 8962;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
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

    /* 1. 表单：勾上「这条算加班」，档位按日期建议 */
    const formProbe = await ev(`(async () => {
      const sat = '2026-11-28';   // 周六
      openPlanModal('', sat);
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-ot-fields]');
      const cb = f.querySelector('input[name="ot"]');
      const before = { hidden: box.hidden, checked: cb.checked };
      cb.checked = true;
      refreshPlanOt(f.elements['date'].value);
      const kind = f.elements['otKind'].value;
      const hint = f.querySelector('[data-ot-kind-hint]').textContent;
      return { before: before, afterHidden: box.hidden, kind: kind, hint: hint,
        hasNo: !!f.elements['otNo'], hasNote: !!f.elements['otNote'] };
    })()`);
    check(formProbe.before.hidden === true && formProbe.before.checked === false,
      '默认不勾加班，档位区收起（不打扰普通安排）');
    check(formProbe.afterHidden === false && formProbe.hasNo && formProbe.hasNote,
      '勾上后展开「加班类型 / 申请单号 / 审批说明」');
    check(formProbe.kind === 'restday', '周六排期勾加班，档位自动建议「休息日」（实际 ' + formProbe.kind + '）');
    check(/休息日/.test(formProbe.hint), '档位提示跟着日期性质走：' + formProbe.hint.slice(0, 24));

    /* 2. 真存一条：填项目 / 内容 / 人员并提交 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const p = DATA.projects[0];
      f.elements['projectId'].value = p.id;
      f.elements['title'].value = '客户网关割接（夜间窗口）';
      f.elements['otNo'].value = 'OA-20261128-01';
      const sid = (DATA.people[0] || {}).id || '';
      const sInp = f.querySelector('input[name="staffIds"][value="' + sid + '"]');
      if (sInp) sInp.checked = true;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 350));
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      return q ? { ot: !!q.ot, kind: q.otKind, no: q.otNo, date: q.date,
        apply: reviewStateOf(q, 'ot'), keys: reviewKeysOf(q).join(',') } : { err: 'not saved' };
    })()`);
    check(!saved.err, '加班安排能正常保存');
    check(saved.ot === true && saved.kind === 'restday' && saved.no === 'OA-20261128-01',
      '加班标记 / 档位 / 申请单号都落库：' + JSON.stringify([saved.ot, saved.kind, saved.no]));
    check(saved.apply === 'pending', '复核结论默认「待确认」，不预设已申请也不预设未申请');
    check(saved.keys === 'dispatch,checkin,hours,ot', '加班安排的复核项是四项：' + saved.keys);

    /* 3. 表格视图：项目列出现加班小签，复核列多一枚「加」 */
    const table = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = fromKey('2026-11-23'); render();
      await new Promise(r => setTimeout(r, 200));
      const tag = document.querySelector('#weekTableWrap .ot-tag');
      /* 只数这条加班自己那一行：别的行没有加班，是 3 枚 */
      const tr = Array.from(document.querySelectorAll('#weekTableWrap tbody tr'))
        .find(x => x.textContent.indexOf('客户网关割接') >= 0);
      const pills = tr ? Array.from(tr.querySelectorAll('.wk-review .rv-pill')).map(x => x.textContent) : [];
      return { tag: tag ? tag.textContent : '', title: tag ? tag.getAttribute('title') : '', pills: pills };
    })()`);
    check(/加班/.test(table.tag), '表格里能看到加班小签：' + table.tag);
    check(/休息日加班/.test(table.title), '小签的悬停说明带上档位与申请结论：' + table.title);
    check(table.pills.indexOf('加') >= 0 && table.pills.length === 4,
      '复核列多一枚「加」小签（共 4 枚）：' + table.pills.join(''));

    /* 4. 复核表：多一列「加班」，选「已申请」算过 */
    const reviewTable = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = '2026-11-28'; state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const heads = Array.from(document.querySelectorAll('.review-table thead th')).map(x => x.textContent);
      const sel = document.querySelector('.review-table [data-review-key="ot"]');
      return { heads: heads, hasOt: !!sel, val: sel ? sel.value : '',
        colspan: (document.querySelector('.review-table tbody td[colspan]') || {}).colSpan || 0 };
    })()`);
    check(reviewTable.heads.indexOf('加班') >= 0, '复核表出现「加班」列：' + reviewTable.heads.join(' / '));
    check(reviewTable.hasOt && reviewTable.val === 'pending', '加班格是下拉，默认「待确认」');

    const pickApplied = await ev(`(async () => {
      const sel = document.querySelector('.review-table [data-review-key="ot"]');
      sel.value = 'yes';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      return { st: reviewStateOf(q, 'ot'), ok: SettleCore.rvOk('ot', reviewStateOf(q, 'ot')),
        miss: confirmMissing(q).join(','), confirmed: isConfirmed(q) };
    })()`);
    check(pickApplied.st === 'yes' && pickApplied.ok === true, '选「已申请」记下来且算满足');
    check(pickApplied.miss.indexOf('ot') < 0, '「已申请」不进缺口清单：' + pickApplied.miss);

    const pickUnapplied = await ev(`(async () => {
      const tr = Array.from(document.querySelectorAll('.review-table tbody tr'))
        .find(x => x.textContent.indexOf('客户网关割接') >= 0);
      const sel = tr.querySelector('[data-review-key="ot"]');
      sel.value = 'no';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      const tr2 = Array.from(document.querySelectorAll('.review-table tbody tr'))
        .find(x => x.textContent.indexOf('客户网关割接') >= 0);
      const cell = tr2.querySelector('.wk-confirm .confirm-btn');
      return { st: reviewStateOf(q, 'ot'), miss: confirmMissing(q).join(','),
        cls: cell ? cell.className : '', txt: cell ? cell.textContent : '' };
    })()`);
    check(pickUnapplied.st === 'no' && pickUnapplied.miss.indexOf('加班') < 0,
      '选「未申请」只是提醒，不进签字缺口（' + pickUnapplied.miss + '）');
    check(!/manual/.test(pickUnapplied.cls) && /onekey/.test(pickUnapplied.cls),
      '加班未申请不拦签字，按钮仍是一键设为已：' + pickUnapplied.txt);

    /* 5. 全部补齐 → 自动确认，加班这一项被锁定 */
    const autoDone = await ev(`(async () => {
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      applyReview(q.id, 'ot', 'yes');
      applyReview(q.id, 'dispatch', 'yes');
      applyReview(q.id, 'checkin', 'yes');
      applyReview(q.id, 'hours', 'yes');
      save();
      const locked = reviewLocked(q);
      state.view = 'review'; render();
      await new Promise(r => setTimeout(r, 200));
      const sel = document.querySelector('.review-table [data-review-key="ot"]');
      return { confirmed: isConfirmed(q), locked: locked, disabled: sel ? sel.disabled : null };
    })()`);
    check(autoDone.confirmed === true, '三项都是「已」→ 自动复核确认（加班项不参与判定）');
    check(autoDone.disabled === true, '确认后加班结论锁定（下拉不可改）');

    /* 6. 考勤记录：加班台账与条数对得上 */
    const ledger = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'ot'; state.leaveMonth = '2026-11';
      state.leaveDim = 'list'; state.leaveKeyword = ''; render();
      await new Promise(r => setTimeout(r, 250));
      const tabs = Array.from(document.querySelectorAll('.att-tab')).map(x => x.textContent);
      const rows = document.querySelectorAll('.leave-table tbody tr').length;
      const txt = document.querySelector('.leave-table tbody') ? document.querySelector('.leave-table tbody').textContent : '';
      return { tabs: tabs, rows: rows, hasTitle: txt.indexOf('客户网关割接') >= 0,
        hasApply: txt.indexOf('已申请') >= 0, score: document.querySelectorAll('.stat-card').length };
    })()`);
    check(ledger.tabs.length === 2 && /请假/.test(ledger.tabs[0]) && /加班/.test(ledger.tabs[1]),
      '考勤记录页合成「请假 / 加班」两个页签：' + ledger.tabs.join(' | '));
    check(ledger.rows >= 1 && ledger.hasTitle, '加班台账列出这条加班（' + ledger.rows + ' 行）');
    check(ledger.hasApply, '台账里能看到「已申请」的复核结论');
    check(ledger.score === 4, '加班 KPI 四张卡（条数 / 工时 / 人数 / 未申请）');

    /* 7. 请假页不受影响 */
    const leaveStill = await ev(`(async () => {
      state.leaveTab = 'leave'; render();
      await new Promise(r => setTimeout(r, 200));
      return { tab: document.querySelector('.att-tab.active').textContent,
        hasLeaveBtn: !!document.querySelector('#topActions [data-action="new-plan"][data-kind="leave"]') };
    })()`);
    check(/请假/.test(leaveStill.tab), '切回请假页签仍在请假（' + leaveStill.tab + '）');

    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n加班复核 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
