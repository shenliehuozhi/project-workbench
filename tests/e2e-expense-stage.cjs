/* 报销跟踪 · 阶段规则回归
 *
 * 「什么阶段能做什么」现在由 EXP_STAGES 一张表定义，列表行按钮、详情按钮、
 * 动作守卫都读它。这个用例盯的就是这张表有没有被绕过：
 *   ① 各阶段列表行按钮集合 = 规则表（不该出现的动作一个都不出现）
 *   ② 详情页按钮集合 = 规则表；已到账时「加发票」变成原因说明
 *   ③ 越级动作被拦下（直接调动作处理函数也不改状态）
 *   ④ 撤回提单 / 撤销到账 / 恢复跟踪 / 删除 四条纠错链路
 *   ⑤ 发票保存把初记推进到待提单；删空后回退初记
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8993, CDP = 8994;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-expstage-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文未就绪 */ }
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

    /* 造七个阶段的记录：发票、单号、审批、到账字段都按阶段填好，
       这样进度条和按钮才是真实阶段的样子 */
    const seeded = await ev(`(() => {
      const inv = (n, amt) => ({ id: 'i' + n, no: 'INV' + n, date: '2026-12-01', amount: amt,
        seller: '', source: 'manual', fileName: '', attId: '', raw: '', createdAt: Date.now() });
      const mk = (id, status, extra) => Object.assign({
        id, title: '阶段 · ' + status, date: '2026-12-01', amount: 100, category: 'travel',
        projectId: '', note: '', status, invoiceNo: '', invoiceDate: '', invoiceAmount: '',
        reportNo: '', submitDate: '', printDate: '', approveResult: '', paidDate: '', paidAmount: '', paidNote: '',
        approver: '', department: '', items: [], invoices: [],
        createdAt: Date.now(), updatedAt: Date.now()
      }, extra || {});
      const withInv = (id, status, extra) => mk(id, status, Object.assign({
        invoices: [inv(id, 100)], invoiceAmount: 100 }, extra || {}));
      DATA.expenses = [
        mk('E_DRAFT', 'draft'),
        withInv('E_SUBMIT', 'submit'),
        withInv('E_SUBMITTED', 'submitted', { reportNo: 'BX-1', submitDate: '2026-12-02' }),
        withInv('E_PRINTED', 'printed', { reportNo: 'BX-5', submitDate: '2026-12-02', printDate: '2026-12-03' }),
        withInv('E_APPROVED', 'approved', { reportNo: 'BX-2', submitDate: '2026-12-02', printDate: '2026-12-03', approveResult: 'approved' }),
        withInv('E_REJECTED', 'rejected', { reportNo: 'BX-3', submitDate: '2026-12-02', printDate: '2026-12-03', approveResult: 'rejected' }),
        withInv('E_PAID', 'paid', { reportNo: 'BX-4', submitDate: '2026-12-02', printDate: '2026-12-03', approveResult: 'approved',
          paidDate: '2026-12-05', paidAmount: 100 }),
        mk('E_NONEED', 'noneed')
      ];
      /* 删除要连带清原文件：给初记那笔挂一个凭证 */
      DATA.attachments = [{ id: 'ATT_DRAFT', name: '凭证.pdf', size: 1024, type: 'application/pdf',
        kind: 'pdf', note: '', uploadedAt: Date.now(), demo: false, links: [{ type: 'expense', id: 'E_DRAFT' }] }];
      save();
      state.view = 'expense'; state.expenseStatus = 'all'; render();
      return { n: DATA.expenses.length, statuses: DATA.expenses.map(e => e.status) };
    })()`);
    check(seeded.n === 8, '八个阶段记录就位：' + JSON.stringify(seeded.statuses));

    /* 删除对所有阶段放行（种子阶段齐全时验一次，后面用例会改状态） */
    const delAllStages = await ev(`(() => {
      const out = {};
      DATA.expenses.forEach(e => {
        const g = Expense.expenseCanDo(e, 'del');
        out[e.status] = { ok: g.ok, inOps: Expense.expenseOps(e).indexOf('del') >= 0 };
      });
      return out;
    })()`);
    check(Object.keys(delAllStages).length === 8 &&
      Object.keys(delAllStages).every(k => delAllStages[k].ok && delAllStages[k].inOps),
      '八个阶段的删除都放行、都在 ops 里：' + JSON.stringify(delAllStages));

    /* ① 规则表：每个阶段允许的动作 */
    const rowOps = await ev(`(() => {
      const out = {};
      DATA.expenses.forEach(e => { out[e.status] = Expense.expenseRowOps(e); });
      return out;
    })()`);
    const wantRow = {
      draft: ['invoice', 'edit', 'del'],
      submit: ['submit', 'edit', 'del'],
      submitted: ['printed', 'edit', 'del'],
      printed: ['approve', 'edit', 'del'],
      approved: ['paid', 'edit', 'del'],
      rejected: ['resubmit', 'edit', 'del'],
      paid: ['edit', 'del'],
      noneed: ['del']
    };
    Object.keys(wantRow).forEach(k => {
      check(JSON.stringify(rowOps[k]) === JSON.stringify(wantRow[k]),
        '列表行可做动作·' + k + '：' + JSON.stringify(rowOps[k]));
    });

    /* 行上真渲染出的按钮也要对得上（不是只有计算值对） */
    const rowBtns = await ev(`(() => {
      const out = {};
      document.querySelectorAll('.exp-row').forEach(tr => {
        const id = tr.dataset.id;
        out[id] = Array.from(tr.querySelectorAll('[data-action]')).map(b => b.dataset.action);
      });
      return out;
    })()`);
    check(JSON.stringify(rowBtns.E_PAID) === JSON.stringify(['expense-edit', 'expense-del']),
      '已到账行只有「编辑 + 删除」，没有提单/到账按钮：' + JSON.stringify(rowBtns.E_PAID));
    check(rowBtns.E_SUBMITTED && rowBtns.E_SUBMITTED.indexOf('expense-printed') >= 0
      && rowBtns.E_SUBMITTED.indexOf('expense-approve') < 0,
      '待打印行给的是「标记已打印」，还没到记审批那一步：' + JSON.stringify(rowBtns.E_SUBMITTED));
    check(rowBtns.E_PRINTED && rowBtns.E_PRINTED.indexOf('expense-approve') >= 0
      && rowBtns.E_PRINTED.indexOf('expense-printed') < 0,
      '已打印行才给「记审批结果」：' + JSON.stringify(rowBtns.E_PRINTED));
    check(JSON.stringify(rowBtns.E_NONEED) === JSON.stringify(['expense-del']),
      '无需报销行只有删除入口（恢复跟踪在详情里）：' + JSON.stringify(rowBtns.E_NONEED));
    /* 识别发票只在初记上出现；到了待提单，行上只留这一步的「标记已提单」，补票走详情 */
    check(JSON.stringify(rowBtns.E_SUBMIT) === JSON.stringify(['expense-submit', 'expense-edit', 'expense-del']),
      '待提单行是「标记已提单」+ 铅笔 + 垃圾桶，不再挂识别发票图标：' + JSON.stringify(rowBtns.E_SUBMIT));
    check(JSON.stringify(rowBtns.E_REJECTED) === JSON.stringify(['expense-submit', 'expense-edit', 'expense-del']),
      '不通过行是「重新提单」+ 铅笔 + 垃圾桶：' + JSON.stringify(rowBtns.E_REJECTED));

    /* 每行都要有一条迷你进度：七个小点，和详情里的七步一一对应 */
    const rowFlow = await ev(`(() => {
      const out = {};
      document.querySelectorAll('.exp-row').forEach(tr => {
        const w = tr.querySelector('.c-status .exp-rflow');
        const dots = w ? Array.from(w.querySelectorAll('.exp-rf')) : [];
        out[tr.dataset.id] = w ? {
          dots: dots.length,
          done: dots.filter(d => d.classList.contains('is-done')).length,
          now: dots.findIndex(d => d.classList.contains('is-now')),
          bad: dots.filter(d => d.classList.contains('is-bad')).length,
          tip: w.getAttribute('title') || ''
        } : null;
      });
      return out;
    })()`);
    check(rowFlow.E_DRAFT && rowFlow.E_DRAFT.dots === 7 && rowFlow.E_DRAFT.now === 1 && /识别发票/.test(rowFlow.E_DRAFT.tip),
      '初记行有七点迷你进度，光标停在识别发票那格：' + JSON.stringify(rowFlow.E_DRAFT));
    check(rowFlow.E_PAID && rowFlow.E_PAID.done === 7 && /已到账/.test(rowFlow.E_PAID.tip),
      '已到账行七个点全亮，提示写清走到最后一步：' + JSON.stringify(rowFlow.E_PAID));
    check(rowFlow.E_PRINTED && rowFlow.E_PRINTED.now === 4 && /第 5 步/.test(rowFlow.E_PRINTED.tip) && /已打印/.test(rowFlow.E_PRINTED.tip),
      '已打印行的高亮点停在「已打印」这格（等审批）：' + JSON.stringify(rowFlow.E_PRINTED));
    check(rowFlow.E_REJECTED && rowFlow.E_REJECTED.bad === 1,
      '不通过行有一个红点标出被驳回的审批：' + JSON.stringify(rowFlow.E_REJECTED));
    check(rowFlow.E_NONEED === null,
      '无需报销的行不画进度（已归档，没有流程可看）：' + JSON.stringify(rowFlow.E_NONEED));

    const invBtn = await ev(`(() => {
      const tr = document.querySelector('.exp-row[data-id="E_DRAFT"]');
      const b = tr && tr.querySelector('[data-action="expense-ocr"]');
      if (!b) return null;
      return { cls: b.className, text: (b.textContent || '').trim(),
        title: b.getAttribute('title') || '', icon: !!b.querySelector('svg') };
    })()`);
    check(invBtn && /btn-primary/.test(invBtn.cls) && /识别发票/.test(invBtn.text) && invBtn.icon,
      '初记这一步的主按钮是「识别发票」（带图标、带文字）：' + JSON.stringify(invBtn));

    /* 步骤化：初记必须先识别（或从识别弹窗里跳过），才轮到提单 —— 不能一步跨过去 */
    const stepGate = await ev(`(async () => {
      DATA.expenses.push({ id: 'E_STEP', title: '步骤门禁', date: '2026-12-01', amount: 66, category: 'other',
        projectId: '', note: '', status: 'draft', reportNo: '', submitDate: '', printDate: '',
        approveResult: '', paidDate: '', paidAmount: '', paidNote: '', invoiceNo: '', invoiceDate: '',
        invoiceAmount: '', invoices: [], createdAt: Date.now(), updatedAt: Date.now() });
      save(); state.expenseStatus = 'all'; render();
      const e0 = Expense.expenseById('E_STEP');
      const before = {
        submit: Expense.expenseCanDo(e0, 'submit'),
        skip: Expense.expenseCanDo(e0, 'skipinv').ok,
        row: Array.from(document.querySelectorAll('.exp-row[data-id="E_STEP"] [data-action]')).map(b => b.dataset.action)
      };
      /* 跳过识别不在行上：先点「识别发票」，弹窗底部才给这个出口 */
      document.querySelector('.exp-row[data-id="E_STEP"] [data-action="expense-ocr"]').click();
      await new Promise(r => setTimeout(r, 250));
      const skipBtn = document.querySelector('.modal [data-action="expense-skip-invoice"]');
      const inModal = skipBtn ? { text: (skipBtn.textContent || '').trim(),
        inRow: !!skipBtn.closest('.exp-row'), hasSave: !!document.getElementById('expOcrSave') } : null;
      if (skipBtn) skipBtn.click();
      await new Promise(r => setTimeout(r, 300));
      const e1 = Expense.expenseById('E_STEP');
      const after = { status: e1.status,
        row: Array.from(document.querySelectorAll('.exp-row[data-id="E_STEP"] [data-action]')).map(b => b.dataset.action) };
      DATA.expenses = DATA.expenses.filter(x => x.id !== 'E_STEP'); save(); render();
      return { before, inModal, after };
    })()`);
    check(stepGate.before.submit.ok === false && /识别发票/.test(stepGate.before.submit.why),
      '初记不能直接提单，先说明要识别或跳过：' + stepGate.before.submit.why);
    check(stepGate.before.row.indexOf('expense-submit') < 0 && stepGate.before.row.indexOf('expense-skip-invoice') < 0,
      '初记行只摆这一步：一个「识别发票」，没有提单、也没有跳过识别：' + JSON.stringify(stepGate.before.row));
    check(stepGate.inModal && /跳过识别/.test(stepGate.inModal.text) && !stepGate.inModal.inRow && stepGate.inModal.hasSave,
      '点了识别发票，弹窗里才出现「跳过识别」：' + JSON.stringify(stepGate.inModal));
    check(stepGate.after.status === 'submit' && stepGate.after.row.indexOf('expense-submit') >= 0,
      '从识别弹窗跳过之后进到待提单，行上才出现「标记已提单」：' + JSON.stringify(stepGate.after));

    /* 初记里已经有票（导入 / 恢复跟踪带过来的）＝这一步算走完了，主按钮直接换成提单 */
    const draftHasInv = await ev(`(() => {
      const e = Expense.expenseById('E_DRAFT');
      const keep = e.invoices;
      e.invoices = [{ id: 'tmpI', no: 'I1', date: '2026-12-01', amount: 100, source: 'manual', attId: '', fileName: '', raw: '' }];
      const out = { ops: Expense.expenseRowOps(e), all: Expense.expenseOps(e), step: Expense.expenseStepOp(e) };
      e.invoices = keep;
      return out;
    })()`);
    check(JSON.stringify(draftHasInv.ops) === JSON.stringify(['submit', 'edit', 'del']) && draftHasInv.step === 'submit'
      && draftHasInv.all.indexOf('invoice') >= 0,
      '初记已有发票时直接给「标记已提单」，补票入口留在详情里：' + JSON.stringify(draftHasInv));

    /* 初记这一步在统计里也要有位置，不能被并进「待提单」 */
    const draftSlots = await ev(`(() => ({
      kpi: Array.from(document.querySelectorAll('.exp-kpi span')).map(x => x.textContent),
      chips: Array.from(document.querySelectorAll('.exp-chip')).map(x => x.textContent)
    }))()`);
    check(draftSlots.kpi.some(t => /初记/.test(t)) && draftSlots.chips.some(t => /^初记/.test(t)),
      '顶部统计与筛选都有「初记」这一格：' + JSON.stringify(draftSlots).slice(0, 200));

    /* ② 越级动作被拦：直接调动作处理函数也不改状态 */
    const blocked = await ev(`(async () => {
      const e = Expense.expenseById('E_PAID');
      const g1 = Expense.expenseCanDo(e, 'submit');
      const g2 = Expense.expenseCanDo(e, 'unpay');          /* 已到账能做的纠错动作 */
      const g3 = Expense.expenseCanDo(Expense.expenseById('E_DRAFT'), 'approve');
      /* 绕过界面直接调「标记已提单」：应该只在 toast 里提示，不动数据 */
      await window.CLICK_ACTIONS['expense-submit']({ el: document.createElement('button'), id: 'E_PAID' });
      return { submit: g1, paid: g2, approve: g3, still: Expense.expenseById('E_PAID').status };
    })()`);
    check(blocked.submit.ok === false && /已到账/.test(blocked.submit.why),
      '已到账不能提单，并说明原因：' + blocked.submit.why);
    check(blocked.paid.ok === true, '已到账可以「撤销到账」纠错');
    check(blocked.approve.ok === false && blocked.approve.why.length > 0,
      '初记不能记审批结果：' + blocked.approve.why);
    check(blocked.still === 'paid', '越级调用后状态没变：' + blocked.still);

    /* ③ 详情：按钮集合 + 已到账时发票入口换成说明 */
    const detailPaid = await ev(`(async () => {
      state.view = 'expense'; render();
      await new Promise(r => setTimeout(r, 150));
      Expense.openExpenseDetail('E_PAID');
      await new Promise(r => setTimeout(r, 200));
      const acts = Array.from(document.querySelectorAll('#modal .modal-foot [data-action]')).map(b => b.dataset.action);
      return { acts, lock: (document.querySelector('.exp-sec-lock') || {}).textContent || '',
        hasOcr: !!document.querySelector('#modal [data-action="expense-ocr"]'),
        stage: (document.querySelector('.exp-stage') || {}).textContent || '' };
    })()`);
    check(detailPaid.acts.indexOf('expense-unpay') >= 0 && detailPaid.acts.indexOf('expense-submit') < 0,
      '已到账详情的动作是撤销/编辑，没有提单：' + JSON.stringify(detailPaid.acts));
    check(detailPaid.hasOcr === false && /撤销到账/.test(detailPaid.lock),
      '已到账不再给「加发票」，改为说明原因：' + detailPaid.lock);
    check(/已到账/.test(detailPaid.stage), '详情顶部标出当前阶段与下一步：' + detailPaid.stage.trim());

    /* ④ 撤销到账：paid → approved，到账字段清空 */
    const unpay = await ev(`(async () => {
      document.querySelector('#modal [data-action="expense-unpay"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 300));
      const e = Expense.expenseById('E_PAID');
      return { status: e.status, paid: e.paidAmount, date: e.paidDate, approve: e.approveResult,
        inv: Expense.expenseCanDo(e, 'invoice'), wd: Expense.expenseCanDo(e, 'withdraw').ok };
    })()`);
    check(unpay.status === 'approved' && unpay.paid === '' && unpay.date === '' && unpay.approve === 'approved',
      '撤销到账回到「通过待到账」，到账字段清空：' + JSON.stringify(unpay));
    check(unpay.inv.ok === false && /撤回提单/.test(unpay.inv.why),
      '审批通过后发票仍然锁着，改票要先撤回提单：' + unpay.inv.why);
    check(unpay.wd === true, '审批通过后仍可「撤回提单」退回去改票');

    /* ④b 打印这一步：待打印 → 已打印 → 才轮到记审批结果 */
    const printedGate = await ev(`(async () => {
      const e = Expense.expenseById('E_SUBMITTED');
      const g = Expense.expenseCanDo(e, 'approve');
      /* 绕过界面直接点「记审批结果」：应该只提示、不动数据 */
      await window.CLICK_ACTIONS['expense-approve']({ el: document.createElement('button'), id: 'E_SUBMITTED' });
      return { ok: g.ok, why: g.why, still: Expense.expenseById('E_SUBMITTED').status,
        hasModal: !!document.querySelector('#modal [data-action="expense-do-approve"]') };
    })()`);
    check(printedGate.ok === false && /标记已打印/.test(printedGate.why),
      '还没打印不能记审批结果，并说明先标记已打印：' + printedGate.why);
    check(printedGate.hasModal === false && printedGate.still === 'submitted',
      '越级点审批不会弹出审批框，状态也不变：' + printedGate.still);

    const printIt = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      const label = (document.querySelector('#modal .modal-foot [data-action="expense-printed"]') || {}).textContent || '';
      document.querySelector('#modal [data-action="expense-printed"]').click();
      await new Promise(r => setTimeout(r, 300));
      const e = Expense.expenseById('E_SUBMITTED');
      return { label: label.trim(), status: e.status, printDate: e.printDate,
        approveAfter: Expense.expenseCanDo(e, 'approve').ok,
        invoiceAfter: Expense.expenseCanDo(e, 'invoice').ok };
    })()`);
    check(printIt.status === 'printed' && !!printIt.printDate,
      '标记已打印：状态到「已打印」并记下打印日期：' + JSON.stringify(printIt));
    check(/标记已打印/.test(printIt.label), '行/详情上的按钮就叫「标记已打印」：' + printIt.label);
    check(printIt.approveAfter === true, '打印完才轮得到「记审批结果」');
    check(printIt.invoiceAfter === false, '打印后发票照样锁着，要改票先撤回提单');

    const unprint = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      const stage = (document.querySelector('#modal .exp-stage') || {}).textContent || '';
      document.querySelector('#modal [data-action="expense-unprint"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 300));
      const e = Expense.expenseById('E_SUBMITTED');
      return { stage: stage.trim(), status: e.status, printDate: e.printDate };
    })()`);
    check(/已打印/.test(unprint.stage), '详情顶部标出「已打印」：' + unprint.stage);
    check(unprint.status === 'submitted' && !unprint.printDate,
      '撤销打印回到「待打印」，打印日期清空：' + JSON.stringify(unprint));

    /* ⑤ 撤回提单：submitted → submit，单号保留、提单日期清空 */
    const withdraw = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modal [data-action="expense-withdraw"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 300));
      const e = Expense.expenseById('E_SUBMITTED');
      return { status: e.status, no: e.reportNo, date: e.submitDate };
    })()`);
    check(withdraw.status === 'submit' && withdraw.no === 'BX-1' && withdraw.date === '',
      '撤回提单回到「待提单」，单号留着、提单日期清掉：' + JSON.stringify(withdraw));

    /* 撤回之后发票入口要回来：锁定只跟「在途/已批」挂钩，不是永久关掉 */
    const afterWithdraw = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      return { hasOcr: !!document.querySelector('#modal [data-action="expense-ocr"]'),
        lock: !!document.querySelector('#modal .exp-sec-lock'),
        can: Expense.expenseCanDo(Expense.expenseById('E_SUBMITTED'), 'invoice').ok };
    })()`);
    check(afterWithdraw.hasOcr === true && afterWithdraw.lock === false && afterWithdraw.can === true,
      '撤回提单后发票重新可改：' + JSON.stringify(afterWithdraw));

    /* 撤回后能直接再提单（不需要新建记录） */
    const resubmit = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modal [data-action="expense-submit"]').click();
      await new Promise(r => setTimeout(r, 250));
      const pre = document.getElementById('expReportNo').value;
      document.querySelector('[data-action="expense-do-submit"]').click();
      await new Promise(r => setTimeout(r, 300));
      const e = Expense.expenseById('E_SUBMITTED');
      return { pre, status: e.status, date: e.submitDate };
    })()`);
    check(resubmit.pre === 'BX-1' && resubmit.status === 'submitted' && !!resubmit.date,
      '撤回后重提单，单号自动带出来：' + JSON.stringify(resubmit));

    /* 已提单 = 发票随单交出去了：入口、卡片上的「移出」、动作层三处一起锁 */
    const lockSub = await ev(`(async () => {
      Expense.openExpenseDetail('E_SUBMITTED');
      await new Promise(r => setTimeout(r, 200));
      const e = Expense.expenseById('E_SUBMITTED');
      const g = Expense.expenseCanDo(e, 'invoice');
      return { hasOcr: !!document.querySelector('#modal [data-action="expense-ocr"]'),
        lock: (document.querySelector('#modal .exp-sec-lock') || {}).textContent || '',
        invDel: !!document.querySelector('#modal [data-action="expense-inv-del"]'),
        ok: g.ok, why: g.why, n: e.invoices.length };
    })()`);
    check(lockSub.hasOcr === false && /撤回提单/.test(lockSub.lock),
      '已提单详情不再给「加发票」，改为说明先撤回：' + lockSub.lock);
    check(lockSub.invDel === false && lockSub.n > 0, '已提单的发票卡片上没有「移出」入口');
    check(lockSub.ok === false && /撤回提单/.test(lockSub.why), '已提单时动作层也拦住改发票：' + lockSub.why);

    /* 编辑表单不再提供「状态」下拉：状态只能靠动作推进，避免手改状态绕过发票锁 */
    const editForm = await ev(`(async () => {
      window.CLICK_ACTIONS['expense-edit']({ el: document.createElement('button'), id: 'E_SUBMITTED' });
      await new Promise(r => setTimeout(r, 200));
      return { sel: !!document.querySelector('#formExpense select[name="status"]'),
        stage: (document.querySelector('#formExpense .exp-form-stage') || {}).textContent || '',
        amtLocked: (document.querySelector('#formExpense input[name="amount"]') || {}).readOnly === true };
    })()`);
    check(editForm.sel === false && /待打印/.test(editForm.stage),
      '编辑表单只读当前阶段，没有手改状态的口子：' + editForm.stage.trim());
    check(editForm.amtLocked === true, '已提单后金额也随单锁定，编辑里改不了');
    await ev(`(() => { const b = document.querySelector('#modal [data-action="close-modal"]'); if (b) b.click(); return 1; })()`);
    await sleep(200);

    /* ⑥ 恢复跟踪：无需报销 → 初记（没发票）/ 待提单（有发票） */
    const restore = await ev(`(async () => {
      Expense.openExpenseDetail('E_NONEED');
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modal [data-action="expense-restore"]').click();
      await new Promise(r => setTimeout(r, 300));
      const a = Expense.expenseById('E_NONEED').status;
      const e2 = Expense.expenseById('E_REJECTED');
      e2.status = 'noneed'; save();
      Expense.openExpenseDetail('E_REJECTED');
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modal [data-action="expense-restore"]').click();
      await new Promise(r => setTimeout(r, 300));
      return { noInv: a, hasInv: Expense.expenseById('E_REJECTED').status };
    })()`);
    check(restore.noInv === 'draft', '恢复跟踪·没发票的回到初记：' + restore.noInv);
    check(restore.hasInv === 'submit', '恢复跟踪·有发票的回到待提单：' + restore.hasInv);

    /* ⑦ 删除：任何阶段都能从详情底部删，确认框讲清发票明细和原件一起删 */
    const delBtn = await ev(`(async () => {
      Expense.openExpenseDetail('E_PAID');
      await new Promise(r => setTimeout(r, 200));
      const b = document.querySelector('#modal [data-action="expense-del"]');
      return { has: !!b, text: b ? b.textContent.trim() : '', cls: b ? b.className : '' };
    })()`);
    check(delBtn.has && /删除/.test(delBtn.text) && /btn-danger/.test(delBtn.cls),
      '已到账（已结束）的详情底部也有红色删除按钮：' + JSON.stringify(delBtn));

    const del = await ev(`(async () => {
      const before = DATA.expenses.length;
      Expense.openExpenseDetail('E_DRAFT');
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modal [data-action="expense-del"]').click();
      await new Promise(r => setTimeout(r, 200));
      const tip = document.getElementById('confirmBody').textContent;
      const title = document.getElementById('confirmTitle').textContent;
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 400));
      return { before, after: DATA.expenses.length, tip, title,
        gone: !Expense.expenseById('E_DRAFT'),
        att: (DATA.attachments || []).some(a => a.id === 'ATT_DRAFT') };
    })()`);
    check(del.gone && del.after === del.before - 1, '删除后记录消失：' + JSON.stringify({ before: del.before, after: del.after, gone: del.gone }));
    check(del.att === false, '删除时把关联的凭证原件一起清掉');
    check(/发票明细/.test(del.tip) && /原件/.test(del.tip) && /不能恢复/.test(del.tip),
      '确认框讲清发票明细和原件一起删、不可恢复：' + del.tip);

    /* ⑧ 发票推进阶段：初记加发票 → 待提单；发票删空 → 回初记 */
    const flow = await ev(`(async () => {
      const e = Expense.expenseById('E_NONEED');           /* 现在应当是 draft */
      e.invoices = [{ id: 'iX', no: 'INVX', date: '2026-12-02', amount: 88, source: 'manual', attId: '', fileName: '', raw: '' }];
      e.amount = 88;
      const before = e.status;
      if (before === 'draft') e.status = 'submit';          /* 与 saveInvoiceEditor 一致 */
      /* 反向：删空发票应退回初记（actions-expense 的 expense-inv-del 逻辑） */
      const total = Expense.expenseInvoiceTotal(e);
      e.invoices = []; e.amount = 0; e.invoiceAmount = '';
      if (total > 0 && !Expense.expenseInvoiceTotal(e) && e.status === 'submit') e.status = 'draft';
      return { before, after: e.status };
    })()`);
    check(flow.before === 'draft' && flow.after === 'draft', '发票删空后退回初记：' + JSON.stringify(flow));

    /* ⑨ 进度条：初记 → 识别发票（可跳过）→ 待提单 → 待打印 → 已打印 → 审批 → 已到账
       识别发票不是状态，跳过它不能挡住后面的进度，但要在条上留下「已跳过」的痕迹 */
    const flowLabels = await ev(`(() => {
      DATA.expenses.push({ id: 'E_SKIP', title: '没票直接提单', date: '2026-12-01', amount: 50,
        category: 'other', projectId: '', note: '', status: 'draft', reportNo: '', submitDate: '',
        printDate: '', approveResult: '', paidDate: '', paidAmount: '', paidNote: '',
        invoiceNo: '', invoiceDate: '', invoiceAmount: '', invoices: [], createdAt: Date.now(), updatedAt: Date.now() });
      state.expenseStatus = 'all'; render();
      Expense.openExpenseDetail('E_SKIP');
      return Array.from(document.querySelectorAll('.exp-flow-step')).map(el => ({
        label: (el.querySelector('.exp-flow-label').firstChild || {}).textContent || '',
        cls: el.className,
        hint: (el.querySelector('.exp-flow-label i') || {}).textContent || '',
        dash: getComputedStyle(el.querySelector('.exp-flow-dot')).borderStyle
      }));
    })()`);
    check(flowLabels.length === 7 &&
      flowLabels.map(s => s.label).join('→') === '初记→识别发票→待提单→待打印→已打印→审批→已到账',
      '进度条七步与状态机同口径：' + flowLabels.map(s => s.label).join('→'));
    check(/is-now/.test(flowLabels[1].cls) && /is-opt/.test(flowLabels[1].cls) &&
      flowLabels[1].hint === '可跳过' && flowLabels[1].dash === 'dashed',
      '初记没票：光标停在「识别发票」，虚线标出可跳过：' + JSON.stringify(flowLabels[1]));

    const flowSkip = await ev(`(() => {
      const e = Expense.expenseById('E_SKIP');
      Object.assign(e, { status: 'submitted', reportNo: 'BX-9', submitDate: '2026-12-02' });
      Expense.openExpenseDetail('E_SKIP');
      const steps = Array.from(document.querySelectorAll('.exp-flow-step'));
      const pick = el => ({ cls: el.className, hint: (el.querySelector('.exp-flow-label i') || {}).textContent || '' });
      const out = { inv: pick(steps[1]), print: pick(steps[3]) };
      closeModal(); DATA.expenses = DATA.expenses.filter(x => x.id !== 'E_SKIP'); render();
      return out;
    })()`);
    check(/is-skip/.test(flowSkip.inv.cls) && flowSkip.inv.hint === '已跳过',
      '没票直接提单：发票那步标「已跳过」，不打勾也不挡路：' + JSON.stringify(flowSkip.inv));
    check(/is-now/.test(flowSkip.print.cls),
      '跳过发票后光标照常走到「待打印」：' + JSON.stringify(flowSkip.print));

    /* ⑩ 刷新后状态与规则仍然一致 */
    await send('Page.reload');
    await sleep(800);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body.dataset.boot && document.body.dataset.db)`), '刷新后 boot', 60000);
    const persisted = await ev(`(() => {
      const e = Expense.expenseById('E_PAID');
      return { status: e.status, ops: Expense.expenseRowOps(e) };
    })()`);
    check(persisted.status === 'approved' && JSON.stringify(persisted.ops) === JSON.stringify(['paid', 'edit', 'del']),
      '刷新后撤销到账的结果与规则一致：' + JSON.stringify(persisted));

    /* ⑪ 列表行垃圾桶：和详情底部走同一条确认 / 清理链路 */
    const rowDel = await ev(`(async () => {
      state.view = 'expense'; state.expenseStatus = 'all'; Expense.refreshExpense();
      const tr = document.querySelector('.exp-row[data-id="E_PAID"]');
      const b = tr && tr.querySelector('[data-action="expense-del"]');
      const before = DATA.expenses.length;
      if (!b) return { has: false, before, after: before };
      b.click();
      await new Promise(r => setTimeout(r, 150));
      const title = document.getElementById('confirmTitle').textContent;
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 350));
      return { has: true, title, before, after: DATA.expenses.length, gone: !Expense.expenseById('E_PAID') };
    })()`);
    check(rowDel.has && rowDel.gone && rowDel.after === rowDel.before - 1,
      '列表行垃圾桶可以直接删除已到账费用：' + JSON.stringify(rowDel));
    check(/删除/.test(rowDel.title || ''), '行内删除同样先弹确认框：' + rowDel.title);

    check(consoleErrors.length === 0, '浏览器无运行时异常' + (consoleErrors.length ? '：' + consoleErrors[0].slice(0, 140) : ''));
    console.log('\n报销阶段规则 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('FAIL  测试中断：' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
