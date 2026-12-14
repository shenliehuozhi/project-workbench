/* 重复发票跨费用拦截 · 端到端回归
 *
 * 同一张票被记进两笔费用，月底财务退单才发现就晚了。要求：
 *   ① 按发票号跨费用命中，金额 / 日期只标「完全同一张」，不参与命中判断
 *   ② 识别清单里命中就标红，写明已在哪笔费用里
 *   ③ 保存前再拦一次，取消不落库、确认才保存
 *   ④ 已保存的票在详情里互指；原票不会自己标自己
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8993, CDP = 8994;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-invdup-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) {} await sleep(150); }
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
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
      }
    });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot', 60000);

    console.log('\n--- 跨费用查重判定 ---');
    await ev(`(() => {
      DATA.expenses.push({ id:'dupA', title:'深圳出差 · 已记过的票', date:'2026-12-01', amount:100,
        category:'travel', projectId:'', note:'', status:'submitted', reportNo:'ER-001',
        invoiceNo:'NO-DUP-001', invoiceDate:'2026-12-01', invoiceAmount:100,
        invoices:[{ id:'ivA', no:'NO-DUP-001', date:'2026-12-01', amount:100, seller:'', source:'ocr', fileName:'', attId:'', raw:'' }],
        createdAt:Date.now(), updatedAt:Date.now() });
      DATA.expenses.push({ id:'dupB', title:'这笔重复录了同一张票', date:'2026-12-05', amount:0,
        category:'travel', projectId:'', note:'', status:'draft', reportNo:'',
        invoiceNo:'', invoiceDate:'', invoiceAmount:'', invoices:[],
        createdAt:Date.now(), updatedAt:Date.now() });
      return true;
    })()`);
    const hit = JSON.parse(await ev(`JSON.stringify((() => {
      const d = expenseInvDupOf('NO-DUP-001', 100, '2026-12-01', 'dupB');
      return d ? { id:d.expenseId, title:d.title, amount:d.amount, exact:d.exact, reportNo:d.reportNo } : null;
    })())`));
    check(!!hit && hit.id === 'dupA' && hit.exact === true && hit.amount === 100,
      '同号同额同日命中，标记金额日期一致：' + JSON.stringify(hit));
    const fuzzy = JSON.parse(await ev(`JSON.stringify((() => {
      const d = expenseInvDupOf('NO-DUP-001', 88, '2026-12-02', 'dupB');
      return d ? { id:d.expenseId, exact:d.exact, amount:d.amount } : null;
    })())`));
    check(!!fuzzy && fuzzy.id === 'dupA' && fuzzy.exact === false,
      '金额 / 日期不同仍按发票号命中，但不标「完全一致」：' + JSON.stringify(fuzzy));
    const self = await ev(`expenseInvDupOf('NO-DUP-001', 100, '2026-12-01', 'dupA')`);
    check(self === null, '排除本笔费用，原票不会自己标自己');
    check(await ev(`expenseInvDupOf('', 100, '2026-12-01', 'dupB')`) === null, '空发票号不查重');
    check(await ev(`expenseInvDupOf('NO-OTHER', 100, '2026-12-01', 'dupB')`) === null, '别的号码不命中');

    console.log('\n--- 识别清单标红 ---');
    await ev(`(() => {
      const box = document.createElement('div'); box.id = 'expOcrList'; document.body.appendChild(box);
      window.__expInvDraftOwner = 'dupB';
      window.__expInvDraft = [{ key:'k1', id:'', no:'NO-DUP-001', date:'2026-12-01', amount:100,
        source:'ocr', fileName:'dup.pdf', raw:'', trip:null }];
      refreshInvoiceEditor(expenseById('dupB'));
      return true;
    })()`);
    const rowHtml = await ev(`document.getElementById('expOcrList').innerHTML`);
    check(rowHtml.includes('exp-inv-edit is-dup'), '重复票所在行加了 is-dup 标记');
    check(rowHtml.includes('exp-inv-dup is-exact') && rowHtml.includes('已在费用「深圳出差 · 已记过的票」里'),
      '红条写明已在费用「深圳出差 · 已记过的票」里，且标完全一致');

    console.log('\n--- 保存前拦截 ---');
    await ev(`window.__askOrig = askConfirm; askConfirm = async () => false;`);
    const cancel = JSON.parse(await ev(`(async () => {
      await saveInvoiceEditor('dupB');
      const e = expenseById('dupB');
      return JSON.stringify({ status:e.status, invs:(e.invoices || []).length });
    })()`));
    check(cancel.status === 'draft' && cancel.invs === 0,
      '点取消不保存、不推进阶段：' + JSON.stringify(cancel));
    await ev(`askConfirm = async msg => { window.__dupMsg = String(msg); return true; };`);
    const ok = JSON.parse(await ev(`(async () => {
      await saveInvoiceEditor('dupB');
      const e = expenseById('dupB');
      return JSON.stringify({ status:e.status, invs:(e.invoices || []).length, amount:e.amount });
    })()`));
    check(ok.status === 'submit' && ok.invs === 1 && ok.amount === 100,
      '点确认才保存，金额按发票合计回填：' + JSON.stringify(ok));
    const msg = await ev(`window.__dupMsg || ''`);
    check(msg.includes('已在其它费用里') && msg.includes('深圳出差') && msg.includes('ER-001'),
      '确认文案列出对方费用标题和报销单号');
    await ev(`askConfirm = window.__askOrig;`);

    console.log('\n--- 详情互指 ---');
    const cardB = await ev(`expenseInvoiceCardHtml(expenseById('dupB'), expenseById('dupB').invoices[0])`);
    check(cardB.includes('exp-inv-dup') && cardB.includes('深圳出差'), '保存后的重复票在详情里指向另一笔费用');
    const cardA = await ev(`expenseInvoiceCardHtml(expenseById('dupA'), expenseById('dupA').invoices[0])`);
    check(cardA.includes('exp-inv-dup') && cardA.includes('这笔重复录了同一张票'),
      '两笔都存了同号票时详情互指，点开任一边都能发现冲突');
    check(await ev(`window.__dupMsg.indexOf('仍要保存到这笔费用吗') >= 0`), '确认问句写明后果');

    console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
