/* 加班 · 端到端回归
 *
 * 加班是工作安排上的一个勾选项：申请情况在「考勤记录 → 加班」里确认，不进工作复核。
 * 这个用例把整条链走一遍：
 *   ① 排期表单只有「这条算加班」一个勾选框，没有审批单 / 档位输入；档位按日期自动判
 *   ② 表格里能看到加班小签；复核表不再有「加班」列，复核恒三项
 *   ③ 加班未申请也不拦复核签字
 *   ④ 到考勤记录的加班页签，用下拉确认申请结论，签字后仍可改
 *   ⑤ 按申请结论能筛出来，请假页签不受影响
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

    /* 1. 表单：只有一个勾选项，没有审批单那堆字段；位置紧跟在时段之后 */
    const formProbe = await ev(`(async () => {
      openPlanModal('', '2026-11-28');
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formPlan');
      const cb = f.querySelector('input[name="ot"]');
      const chip = f.querySelector('.ot-toggle-chip');
      const tip = f.querySelector('[data-ot-tip]');
      const periodField = Array.from(f.querySelectorAll('.field')).find(x => x.textContent.indexOf('时段') >= 0);
      const before = { checked: cb.checked, tipHidden: tip.hidden, on: chip.classList.contains('is-on') };
      cb.checked = true;
      refreshPlanOt(f.elements['date'].value);
      return { before: before, tipHidden: tip.hidden, on: chip.classList.contains('is-on'),
        hint: tip.textContent, label: chip.textContent.trim(),
        hasKind: !!f.elements['otKind'], hasNo: !!f.elements['otNo'], hasNote: !!f.elements['otNote'],
        beforePeriod: periodField ? !!periodField.nextElementSibling && periodField.nextElementSibling.contains(chip) : false };
    })()`);
    check(formProbe.before.checked === false && formProbe.before.tipHidden === true && !formProbe.before.on,
      '默认不勾加班，芯片保持未选中');
    check(!formProbe.hasKind && !formProbe.hasNo && !formProbe.hasNote,
      '表单只有勾选项，没有加班类型 / 申请单号 / 审批说明输入');
    check(/这条算加班/.test(formProbe.label), '勾选按钮就写「这条算加班」：' + formProbe.label);
    check(formProbe.beforePeriod, '加班勾选块紧跟在时段字段之后，不埋在表单最底');
    check(!formProbe.tipHidden && formProbe.on && /休息日加班/.test(formProbe.hint),
      '勾上后按钮变色，提示按日期自动判为休息日：' + formProbe.hint.slice(0, 30));

    /* 2. 真存一条：档位自动落库，不收单号 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      f.elements['projectId'].value = DATA.projects[0].id;
      f.elements['title'].value = '客户网关割接（夜间窗口）';
      const sid = (DATA.people[0] || {}).id || '';
      const sInp = f.querySelector('input[name="staffIds"][value="' + sid + '"]');
      if (sInp) sInp.checked = true;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 350));
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      return q ? { ot: !!q.ot, kind: q.otKind, no: q.otNo || '', apply: otApplyOf(q),
        keys: reviewKeysOf(q).join(',') } : { err: 'not saved' };
    })()`);
    check(!saved.err, '加班安排能正常保存');
    check(saved.ot === true && saved.kind === 'restday' && saved.no === '',
      '加班标记 / 自动档位落库，单号不再收集：' + JSON.stringify([saved.ot, saved.kind, saved.no]));
    check(saved.apply === 'pending', '申请结论默认「待确认」，不预设已申请也不预设未申请');
    check(saved.keys === 'dispatch,checkin,hours', '复核恒三项，加班不在里面：' + saved.keys);

    /* 3. 表格视图：有加班小签，但复核列不再多一枚「加」 */
    const table = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = fromKey('2026-11-23'); render();
      await new Promise(r => setTimeout(r, 200));
      const tag = document.querySelector('#weekTableWrap .ot-tag');
      const tr = Array.from(document.querySelectorAll('#weekTableWrap tbody tr'))
        .find(x => x.textContent.indexOf('客户网关割接') >= 0);
      const rv = tr ? tr.querySelector('.wk-review .wk-rv') : null;
      const pills = tr ? Array.from(tr.querySelectorAll('.wk-review .rv-pill')).map(x => x.textContent) : [];
      return {
        tag: tag ? tag.textContent : '', title: tag ? tag.getAttribute('title') : '',
        pills: pills, rvText: rv ? rv.textContent.trim() : '', rvTitle: rv ? rv.getAttribute('title') : ''
      };
    })()`);
    check(/加班/.test(table.tag), '表格里能看到加班小签：' + table.tag);
    check(/休息日加班/.test(table.title), '小签悬停说明带上档位与申请结论：' + table.title);
    check(table.pills.length === 3 && table.pills.indexOf('加') < 0,
      '复核列只有三项、没有「加」小签：' + table.pills.join(''));

    /* 4. 复核表：没有加班列，加班未申请也不拦签字 */
    const reviewTable = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = '2026-11-28'; state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const heads = Array.from(document.querySelectorAll('.review-table thead th')).map(x => x.textContent);
      const sel = document.querySelector('.review-table [data-review-key="ot"]');
      const tr = Array.from(document.querySelectorAll('.review-table tbody tr'))
        .find(x => x.textContent.indexOf('客户网关割接') >= 0);
      const cell = tr ? tr.querySelector('.wk-confirm .confirm-btn') : null;
      return { heads: heads, hasOt: !!sel, cls: cell ? cell.className : '', txt: cell ? cell.textContent : '',
        miss: confirmMissing(DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）')).join(',') };
    })()`);
    check(reviewTable.heads.indexOf('加班') < 0, '复核表不再有「加班」列：' + reviewTable.heads.join(' / '));
    check(!reviewTable.hasOt, '复核表里没有加班下拉');
    check(reviewTable.miss.indexOf('加班') < 0 && /onekey/.test(reviewTable.cls),
      '加班未申请不进缺口、签字按钮仍是一键设为已：' + reviewTable.txt);

    /* 5. 三项补齐 → 自动确认 */
    const autoDone = await ev(`(async () => {
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      applyReview(q.id, 'dispatch', 'yes');
      applyReview(q.id, 'checkin', 'yes');
      applyReview(q.id, 'hours', 'yes');
      save();
      return { confirmed: isConfirmed(q), locked: reviewLocked(q), apply: otApplyOf(q) };
    })()`);
    check(autoDone.confirmed === true && autoDone.locked === true, '三项都是「已」→ 自动复核确认并锁定');
    check(autoDone.apply === 'pending', '复核签字时加班申请仍待确认——两边互不影响');

    /* 6. 考勤记录：从加班页签直接确认申请结论，签字后仍可改 */
    const ledger = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'ot'; state.leaveMonth = '2026-11';
      state.leaveDim = 'list'; state.leaveKeyword = ''; state.otApplyFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const tabs = Array.from(document.querySelectorAll('.att-tab')).map(x => x.textContent);
      const rows = document.querySelectorAll('.leave-table tbody tr').length;
      const sel = document.querySelector('[data-ot-apply]');
      const optTexts = sel ? Array.from(sel.options).map(x => x.textContent) : [];
      return { tabs: tabs, rows: rows, hasSel: !!sel, val: sel ? sel.value : '',
        optTexts: optTexts, score: document.querySelectorAll('.stat-card').length,
        title: document.querySelector('.leave-table tbody') ? document.querySelector('.leave-table tbody').textContent : '' };
    })()`);
    check(ledger.tabs.length === 2 && /请假/.test(ledger.tabs[0]) && /加班/.test(ledger.tabs[1]),
      '考勤记录合成「请假 / 加班」两个页签：' + ledger.tabs.join(' | '));
    check(ledger.rows >= 1 && /客户网关割接/.test(ledger.title), '加班台账列出这条加班（' + ledger.rows + ' 行）');
    check(ledger.hasSel && ledger.val === 'pending', '明细里是可操作的申请下拉，默认「待确认」');
    check(ledger.optTexts.join(',') === '已申请,未申请,无需申请,待确认', '结论四态齐全：' + ledger.optTexts.join('/'));
    check(ledger.score === 4, '加班 KPI 四张卡（条数 / 工时 / 人数 / 未申请）');

    const ledgerApply = await ev(`(async () => {
      const sel = document.querySelector('[data-ot-apply]');
      sel.value = 'no';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      const sel2 = document.querySelector('[data-ot-apply]');
      return { apply: otApplyOf(q), val: sel2 ? sel2.value : '', confirmed: isConfirmed(q),
        locked: reviewLocked(q) };
    })()`);
    check(ledgerApply.apply === 'no' && ledgerApply.val === 'no', '在考勤记录选「未申请」→ 落库并回显');
    check(ledgerApply.confirmed === true && ledgerApply.locked === true,
      '复核签字不受影响：仍是已确认且锁定');

    const filtered = await ev(`(async () => {
      state.otApplyFilter = 'no'; render();
      await new Promise(r => setTimeout(r, 200));
      const rows = document.querySelectorAll('.leave-table tbody tr').length;
      state.otApplyFilter = 'all'; render();
      return rows;
    })()`);
    check(filtered === 1, '按「未申请」筛选只剩这一条（' + filtered + ' 行）');

    /* 7. 往月待申请：翻到 12 月也不能把 11 月的未申请藏起来 */
    const seedOld = await ev(`(async () => {
      /* 清掉演示数据里零散的加班标记，只留本用例造的两批，断言才好算 */
      DATA.plans.forEach(p => { if (p.ot) { p.ot = false; p.otKind = ''; p.otRv = ''; } });
      const proj = DATA.projects[0];
      const sid = (DATA.people[0] || {}).id;
      for (let i = 0; i < 8; i++) {
        DATA.plans.push({ id: 'otold' + i, title: '往月加班 ' + (i + 1),
          date: '2026-10-' + String(5 + i).padStart(2, '0'), period: 'evening', status: 'done',
          projectId: proj ? proj.id : '', ot: true, otKind: 'workday',
          otRv: i % 2 ? 'pending' : 'no', staffIds: sid ? [sid] : [], createdAt: Date.now() });
      }
      const nov = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      nov.ot = true; nov.otKind = 'restday'; nov.otRv = 'no';
      state.view = 'leave'; state.leaveTab = 'ot'; state.leaveMonth = '2026-11';
      state.otApplyFilter = 'all'; state.otPendingMore = false; state.leaveKeyword = '';
      render();
      await new Promise(r => setTimeout(r, 250));
      const card = document.querySelector('.ot-pending-card');
      const txt = card ? card.textContent.replace(/\\s+/g, ' ') : '';
      const moreBtn = document.querySelector('[data-action="ot-pending-more"]');
      return { card: !!card, text: txt,
        rows: card ? card.querySelectorAll('.ot-pending-body tbody tr').length : 0,
        sels: card ? card.querySelectorAll('.ot-pending-body [data-ot-apply]').length : 0,
        more: moreBtn ? moreBtn.textContent.trim() : '',
        stateMonth: state.leaveMonth, tab: document.querySelector('.att-tab.active').textContent };
    })()`);
    check(seedOld.card, '加班页顶部出现「往月待申请」卡片');
    check(/往月还有 8 条加班没申请/.test(seedOld.text) && /10月 8 条/.test(seedOld.text),
      '往月未申请按月份汇总：' + (seedOld.text.match(/往月还有[^。]*/) || [''])[0]);
    check(seedOld.rows === 6 && seedOld.sels === 6 && /展开全部 8 条/.test(seedOld.more),
      '默认只露 6 条，其余折叠（' + seedOld.rows + ' 行 / ' + seedOld.more + '）');
    check(!/客户网关割接/.test(seedOld.text), '当月那几条不重复进往月清单，避免同一个台账看两遍');

    /* 角标长在「工作安排」顶栏上：这是不进考勤页时唯一能看到的提醒 */
    const badgeProbe = await ev(`(async () => {
      state.view = 'calendar'; render();
      await new Promise(r => setTimeout(r, 200));
      const b = Array.from(document.querySelectorAll('#topActions .mode-count'))
        .find(x => /待申请/.test(x.textContent));
      const out = { cls: b ? b.className : '', txt: b ? b.textContent : '' };
      state.view = 'leave'; state.leaveTab = 'ot'; render();
      await new Promise(r => setTimeout(r, 200));
      return out;
    })()`);
    check(/has-alert/.test(badgeProbe.cls) && /待申请 9/.test(badgeProbe.txt),
      '工作安排顶栏的「考勤记录」角标转红并带跨月待申请数：' + badgeProbe.txt);

    /* 12 月本月没待申请时，别只说「本月没有」，要把人指到往月清单 */
    const todoEmpty = await ev(`(async () => {
      state.leaveMonth = '2026-12'; state.otApplyFilter = 'todo'; render();
      await new Promise(r => setTimeout(r, 250));
      const txt = document.querySelector('#content').textContent.replace(/\\s+/g, ' ');
      state.leaveMonth = '2026-11'; state.otApplyFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 200));
      return txt;
    })()`);
    check(/还没有加班记录/.test(todoEmpty) && /往月还有 9 条没申请/.test(todoEmpty),
      '12 月一条都没有时，空态直接指向往月那 9 条，不让人以为没数据');

    const expanded = await ev(`(async () => {
      document.querySelector('[data-action="ot-pending-more"]').click();
      await new Promise(r => setTimeout(r, 250));
      const card = document.querySelector('.ot-pending-card');
      return { rows: card ? card.querySelectorAll('.ot-pending-body tbody tr').length : 0,
        more: (document.querySelector('[data-action="ot-pending-more"]') || {}).textContent || '' };
    })()`);
    check(expanded.rows === 8 && /收起/.test(expanded.more), '「展开全部」后 8 条全露，按钮变「收起」');

    const applied = await ev(`(async () => {
      const sel = document.querySelectorAll('.ot-pending-body [data-ot-apply]')[0];
      sel.value = 'yes';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const card = document.querySelector('.ot-pending-card');
      const txt = card ? card.textContent.replace(/\\s+/g, ' ') : '';
      const q = DATA.plans.find(x => x.id === 'otold0');
      return { txt: txt, rows: card ? card.querySelectorAll('.ot-pending-body tbody tr').length : 0,
        apply: otApplyOf(q) };
    })()`);
    check(applied.apply === 'yes' && /往月还有 7 条加班没申请/.test(applied.txt) && applied.rows === 7,
      '在往月清单里直接选「已申请」→ 少一条，不用先跳回那个月');

    const jumped = await ev(`(async () => {
      document.querySelector('.ot-pending-card [data-action="ot-goto-month"]').click();
      await new Promise(r => setTimeout(r, 300));
      return { month: state.leaveMonth, tab: document.querySelector('.att-tab.active').textContent,
        card: !!document.querySelector('.ot-pending-card') };
    })()`);
    check(jumped.month === '2026-10' && /加班/.test(jumped.tab),
      '「去 10月」跳到对应月份仍停在加班页签：' + jumped.month);
    check(!jumped.card, '跳过去之后这批已经算当月，往月卡片自然收起');

    const backNov = await ev(`(async () => {
      state.leaveMonth = '2026-11'; render();
      await new Promise(r => setTimeout(r, 250));
      const card = document.querySelector('.ot-pending-card');
      return { rows: card ? card.querySelectorAll('.ot-pending-body tbody tr').length : 0,
        txt: card ? card.textContent.replace(/\\s+/g, ' ') : '' };
    })()`);
    check(backNov.rows === 6 && /往月还有 7 条/.test(backNov.txt), '切回 11 月，没申请的仍然挂在那里（' + backNov.rows + ' 行）');

    const cleared = await ev(`(async () => {
      DATA.plans.forEach(p => { if (p.ot && (otApplyOf(p) === 'no' || otApplyOf(p) === 'pending')) p.otRv = 'none'; });
      render();
      await new Promise(r => setTimeout(r, 250));
      return { card: !!document.querySelector('.ot-pending-card'), badge: leaveCountBadgeHtml() };
    })()`);
    check(!cleared.card, '全部确认完（含「无需申请」）后往月卡片消失');
    check(!/has-alert/.test(cleared.badge), '角标不再泛红');

    /* 8. 请假页不受影响 */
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
    console.log('\n加班 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
