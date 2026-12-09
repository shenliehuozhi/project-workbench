/* 报销跟踪 · 端到端回归
 *
 * 只记自己的费用，核心是不遗漏该报的钱；不做审批流，到账才结束：
 *   ① 初记只要说明 + 大概金额 → 默认 draft 未结束
 *   ② 状态流转：draft → 提单(submitted) → 通过(approved) / 不通过(rejected→回 submit)
 *   ③ 报销单号必填；不通过重提不新建记录、沿用原费用
 *   ④ 到账记日期/金额/差额，paid 结束；默认视图只看未结束
 *   ⑤ OCR 提取规则单测 + 状态过滤 + 刷新后仍在
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8983, CDP = 8984;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-expense-'));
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

    /* 1. 初记一笔：说明 + 大概金额，默认 draft */
    const added = await ev(`(async () => {
      state.view = 'expense'; state.expenseStatus = 'open'; render();
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('[data-action="expense-new"]').click();
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formExpense');
      f.elements['title'].value = '杭州客户现场高铁票';
      f.elements['amount'].value = '580';
      f.elements['date'].value = '2026-12-01';
      document.querySelector('[data-action="expense-save"]').click();
      await new Promise(r => setTimeout(r, 250));
      const e = DATA.expenses.find(x => x.title === '杭州客户现场高铁票');
      return { id: e && e.id, status: e && e.status, amount: e && e.amount,
        total: DATA.expenses.length, card: !!document.querySelector('.exp-row') };
    })()`);
    check(!!added.id && added.status === 'draft' && added.amount === 580,
      '初记一笔落成 draft，金额大概值可先记：' + JSON.stringify(added));
    check(added.card, '未结束视图列出这一行');

    /* 2. 只填说明也能记 */
    const vague = await ev(`(async () => {
      document.querySelector('[data-action="expense-new"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formExpense');
      f.elements['title'].value = '打车去客户那';
      document.querySelector('[data-action="expense-save"]').click();
      await new Promise(r => setTimeout(r, 200));
      const e = DATA.expenses.find(x => x.title === '打车去客户那');
      return { ok: !!e, amount: e && e.amount };
    })()`);
    check(vague.ok && vague.amount === 0, '只写一句说明也能记下来，金额可空：' + JSON.stringify(vague));

    const EID = added.id;

    /* 3. 初记这一步：先识别发票（这张没票就在识别弹窗里跳过），才轮到提单 */
    const gate = await ev(`(() => {
      const row = document.querySelector('.exp-row[data-id="${EID}"]');
      return { submit: !!(row && row.querySelector('[data-action="expense-submit"]')),
        skip: !!(row && row.querySelector('[data-action="expense-skip-invoice"]')),
        ocr: !!(row && row.querySelector('[data-action="expense-ocr"]')) };
    })()`);
    check(!gate.submit && !gate.skip && gate.ocr,
      '初记行只有一个「识别发票」，跳过要点了识别才出现：' + JSON.stringify(gate));

    const skipped = await ev(`(async () => {
      document.querySelector('[data-action="expense-ocr"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      const b = document.querySelector('.modal [data-action="expense-skip-invoice"]');
      if (!b) return { noSkip: true };
      b.click();
      await new Promise(r => setTimeout(r, 350));
      const e = DATA.expenses.find(x => x.id === '${EID}');
      return { status: e.status,
        submit: !!document.querySelector('.exp-row[data-id="${EID}"] [data-action="expense-submit"]') };
    })()`);
    check(skipped.status === 'submit' && skipped.submit,
      '在识别弹窗里跳过之后进到待提单，行上才出现「标记已提单」：' + JSON.stringify(skipped));

    /* 3b. 提单：单号必填 */
    const submitOpen = await ev(`(async () => {
      document.querySelector('[data-action="expense-submit"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 150));
      return !!document.getElementById('expReportNo');
    })()`);
    check(submitOpen, '点提单弹出单号填写框');
    const submitGuard = await ev(`(async () => {
      document.getElementById('expReportNo').value = '';
      document.querySelector('[data-action="expense-do-submit"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 120));
      const before = DATA.expenses.find(x => x.id === '${EID}').status;
      const stillOpen = !!document.getElementById('expReportNo');
      document.getElementById('expReportNo').value = 'BX-20261201-01';
      document.querySelector('[data-action="expense-do-submit"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      const after = DATA.expenses.find(x => x.id === '${EID}');
      return { before, stillOpen, status: after.status, no: after.reportNo };
    })()`);
    check(submitGuard.before === 'submit' && submitGuard.stillOpen, '单号为空时不让提单');
    check(submitGuard.status === 'submitted' && submitGuard.no === 'BX-20261201-01',
      '填了单号后落到「待打印」：' + JSON.stringify(submitGuard));

    /* 3b. 打印：待打印 → 已打印，审批按钮这时才出现 */
    const printed = await ev(`(async () => {
      const before = !!document.querySelector('[data-action="expense-approve"][data-id="${EID}"]');
      document.querySelector('[data-action="expense-printed"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      const e = DATA.expenses.find(x => x.id === '${EID}');
      return { before, status: e.status, printDate: e.printDate };
    })()`);
    check(printed.before === false, '待打印时行上没有「记审批结果」，先要打印');
    check(printed.status === 'printed' && !!printed.printDate,
      '标记已打印后进入「已打印」并记下日期：' + JSON.stringify(printed));

    /* 4. 审批不通过 → 回待提单（独立 evaluate 读取，避免同上下文连续点击的时序问题） */
    const approveOpened = await ev(`(async () => {
      document.querySelector('[data-action="expense-approve"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 180));
      return !!document.querySelector('[data-action="expense-do-approve"][data-result="rejected"]');
    })()`);
    check(approveOpened, '审批弹窗有通过 / 不通过两个按钮');
    const rejected = await ev(`(async () => {
      document.querySelector('[data-action="expense-do-approve"][data-id="${EID}"][data-result="rejected"]').click();
      await new Promise(r => setTimeout(r, 250));
      const e = DATA.expenses.find(x => x.id === '${EID}');
      return { status: e.status, approve: e.approveResult };
    })()`);
    check(rejected.status === 'rejected' && rejected.approve === 'rejected',
      '不通过记为 rejected：' + JSON.stringify(rejected));
    const reSubmit = await ev(`(async () => {
      const n0 = DATA.expenses.length;
      document.querySelector('[data-action="expense-submit"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 150));
      const hint = document.querySelector('.exp-step .hint-bar');
      document.getElementById('expReportNo').value = 'BX-20261203-02';
      document.querySelector('[data-action="expense-do-submit"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      const e = DATA.expenses.find(x => x.id === '${EID}');
      return { hint: hint ? hint.textContent : '', status: e.status, no: e.reportNo, n0, n1: DATA.expenses.length };
    })()`);
    check(/原费用继续/.test(reSubmit.hint), '重提弹窗说明原费用继续，不新建');
    check(reSubmit.status === 'submitted' && reSubmit.no === 'BX-20261203-02' && reSubmit.n0 === reSubmit.n1,
      '重提沿用原记录、只换单号，条数不变：' + JSON.stringify(reSubmit));

    /* 4b. 重提后同样要走一遍打印 */
    const printedAgain = await ev(`(async () => {
      document.querySelector('[data-action="expense-printed"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      return DATA.expenses.find(x => x.id === '${EID}').status;
    })()`);
    check(printedAgain === 'printed', '重提后再标记已打印：' + printedAgain);

    /* 5. 通过 → 待到账 → 到账（差额） */
    const approved = await ev(`(async () => {
      document.querySelector('[data-action="expense-approve"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('[data-action="expense-do-approve"][data-id="${EID}"][data-result="approved"]').click();
      await new Promise(r => setTimeout(r, 250));
      return DATA.expenses.find(x => x.id === '${EID}').status;
    })()`);
    check(approved === 'approved', '通过后进入待到账');
    const paid = await ev(`(async () => {
      document.querySelector('[data-action="expense-paid"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 150));
      document.getElementById('expPaidDate').value = '2026-12-05';
      document.getElementById('expPaidAmount').value = '560';
      document.getElementById('expPaidNote').value = '扣了 20 元手续费';
      document.querySelector('[data-action="expense-do-paid"][data-id="${EID}"]').click();
      await new Promise(r => setTimeout(r, 250));
      const e = DATA.expenses.find(x => x.id === '${EID}');
      return { status: e.status, paidDate: e.paidDate, paidAmount: e.paidAmount, note: e.paidNote };
    })()`);
    check(paid.status === 'paid' && paid.paidDate === '2026-12-05' && paid.paidAmount === 560,
      '到账后结束并记下日期金额：' + JSON.stringify(paid));
    check(/手续费/.test(paid.note), '金额不一致时备注说明原因');

    /* 6. 默认视图不含已到账 */
    const filter = await ev(`(async () => {
      state.expenseStatus = 'open'; state.expenseKeyword = ''; refreshExpense();
      await new Promise(r => setTimeout(r, 120));
      const openHas = document.body.textContent.indexOf('杭州客户现场高铁票') >= 0;
      state.expenseStatus = 'all'; refreshExpense();
      await new Promise(r => setTimeout(r, 120));
      const allHas = document.body.textContent.indexOf('杭州客户现场高铁票') >= 0;
      return { openHas, allHas };
    })()`);
    check(!filter.openHas && filter.allHas, '默认只看未结束，已到账要切「全部」才显示：' + JSON.stringify(filter));

    /* 7. 无需报销归档：入口在详情底部，行内只留主流程按钮 */
    const noneed = await ev(`(async () => {
      const e = DATA.expenses.find(x => x.title === '打车去客户那');
      document.querySelector('.exp-row[data-id="' + e.id + '"]').click();
      await new Promise(r => setTimeout(r, 180));
      const btn = document.querySelector('[data-action="expense-noneed"][data-id="' + e.id + '"]');
      if (!btn) return 'no-btn';
      btn.click();
      await new Promise(r => setTimeout(r, 220));
      return DATA.expenses.find(x => x.id === e.id).status;
    })()`);
    check(noneed === 'noneed', '无需报销直接归档');

    /* 8. OCR 字段提取规则（纯函数） */
    const ocr = await ev(`(() => InvoiceOCR.extract('发票号码：12345678\\n价税合计（小写）￥1,280.50\\n开票日期 2026年12月02日'))()`);
    check(ocr.amount === '1280.5', 'OCR 提取金额（带千分位）：' + ocr.amount);
    check(ocr.date === '2026-12-02', 'OCR 提取中文日期：' + ocr.date);
    check(ocr.no === '12345678', 'OCR 提取发票号：' + ocr.no);

    /* 9. 数据库往返 */
    const roundtrip = await ev(`(async () => {
      await save();
      const raw = await DB.load();
      return { has: Array.isArray(raw.expenses), n: raw.expenses ? raw.expenses.length : -1,
        statuses: raw.expenses ? raw.expenses.map(x => x.status) : [] };
    })()`);
    check(roundtrip.has && roundtrip.n === 2 && roundtrip.statuses.indexOf('paid') >= 0,
      'expenses 落库并能读回：' + JSON.stringify(roundtrip));

    /* 10. 刷新后仍在 */
    await send('Page.reload');
    await sleep(800);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body.dataset.boot && document.body.dataset.db) && Array.isArray(DATA.expenses)`), '刷新后 boot', 60000);
    const reloaded = await ev(`(() => {
      const e = (DATA.expenses || []).find(x => x.id === '${EID}');
      return e ? { status: e.status, no: e.reportNo, paid: e.paidAmount } : { err: 'missing' };
    })()`);
    check(reloaded.status === 'paid' && reloaded.no === 'BX-20261203-02' && reloaded.paid === 560,
      '刷新页面后费用状态仍在：' + JSON.stringify(reloaded));

    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n报销跟踪 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
