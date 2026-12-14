/* 新增 / 编辑安排的时段：按当天已排的挑空档 + 具体时间默认折叠
 * 断言：空天 → 全天；只有上午 → 下午；只有下午 → 上午；上下午都有 → 晚上；
 *       改日期会自动重挑（手动点过时段后不再覆盖）；
 *       时段下方默认显示「09:00–12:00」这类区间，编辑区默认收起，点开能改、能存、能还原；
 *       复制本周安排仍按上午 / 下午 / 晚上，不带具体时间。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8912, CDP = 9412;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plan-time-'));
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
      '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => {
      const d = JSON.parse(m.data);
      if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = () => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, 700);
    })`);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · WAF 替换采购', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      window.__d1 = '2027-03-01'; window.__d2 = '2027-03-02'; window.__d3 = '2027-03-03';
      window.__mk = (date, period) => { DATA.plans.push({ id: 'k_' + date + '_' + period, date, period,
        title: '占用 ' + period, status: 'todo', projectId: 'p1', createdAt: Date.now() }); };
      render();
      return true;
    })()`);

    /* 打开新增弹窗，返回当前选中的时段与那行时间文本 */
    const openProbe = async date => ev(`(async () => {
      closeModal();
      openPlanModal(null, ${JSON.stringify(date)}, 'p1', '', 'work');
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formPlan');
      const picked = f.querySelector('input[name="period"]:checked');
      return { period: picked ? picked.value : '',
        span: (f.querySelector('[data-plan-span-text]') || {}).textContent || '',
        editHidden: !!f.querySelector('[data-plan-span-edit]').hidden };
    })()`);

    /* 2027-03-01：先空 → 全天 */
    const empty = await openProbe('2027-03-01');
    check(empty.period === 'allday' && empty.span === '09:00–18:00',
      '当天还没有安排：默认全天，区间 09:00–18:00：' + JSON.stringify(empty));

    await ev(`(window.__mk('2027-03-01', 'morning'), true)`);
    const onlyM = await openProbe('2027-03-01');
    check(onlyM.period === 'afternoon' && onlyM.span === '12:00–18:00',
      '当天只有上午：默认下午：' + JSON.stringify(onlyM));

    await ev(`(window.__mk('2027-03-01', 'afternoon'), true)`);
    const mAndA = await openProbe('2027-03-01');
    check(mAndA.period === 'evening' && mAndA.span === '18:00–24:00',
      '上午下午都排了：默认晚上，且能写到 24:00：' + JSON.stringify(mAndA));

    await ev(`(window.__mk('2027-03-01', 'evening'), true)`);
    const all3 = await openProbe('2027-03-01');
    check(all3.period === 'evening', '三个时段都占满时仍给晚上（只能叠加）：' + JSON.stringify(all3));

    /* 只有下午：默认上午 */
    await ev(`(window.__mk('2027-03-02', 'afternoon'), true)`);
    const onlyA = await openProbe('2027-03-02');
    check(onlyA.period === 'morning' && onlyA.span === '09:00–12:00',
      '当天只有下午：默认上午：' + JSON.stringify(onlyA));

    /* 换日期：没手动点过时段，跟着新那天的空档走 */
    const dateSwitch = await ev(`(() => {
      closeModal();
      openPlanModal(null, '2027-03-03', 'p1', '', 'work');
      const f = document.getElementById('formPlan');
      const before = f.querySelector('input[name="period"]:checked').value;
      const inp = f.querySelector('input[name="date"]');
      inp.value = '2027-03-01';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const after = f.querySelector('input[name="period"]:checked').value;
      inp.value = '2027-03-03';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const back = f.querySelector('input[name="period"]:checked').value;
      return { before, after, back };
    })()`);
    check(dateSwitch.before === 'allday' && dateSwitch.after === 'evening' && dateSwitch.back === 'allday',
      '改日期会自动按那天的空档重挑时段：' + JSON.stringify(dateSwitch));

    /* 手动点过时段后，改日期不再覆盖 */
    const touched = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      inp.value = '2027-03-03';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const r = f.querySelector('input[name="period"][value="morning"]');
      r.checked = true;
      r.dispatchEvent(new Event('change', { bubbles: true }));
      inp.value = '2027-03-01';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return { period: f.querySelector('input[name="period"]:checked').value,
        span: f.querySelector('[data-plan-span-text]').textContent };
    })()`);
    check(touched.period === 'morning' && touched.span === '09:00–12:00',
      '手动点过时段后，改日期不再被自动改掉：' + JSON.stringify(touched));

    /* 时间编辑：默认收起 → 展开 → 改 → 存 → 再改回默认清空 */
    const editFlow = await ev(`(async () => {
      closeModal();
      openPlanModal(null, '2027-03-03', 'p1', '', 'work');
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-plan-span-edit]');
      const out = { hidden0: !!box.hidden };
      f.querySelector('[data-action="plan-span-toggle"]').click();
      await new Promise(r => setTimeout(r, 60));
      out.hidden1 = !!box.hidden;
      const from = f.querySelector('select[name="timeFrom"]'), to = f.querySelector('select[name="timeTo"]');
      from.value = '10:00'; from.dispatchEvent(new Event('change', { bubbles: true }));
      to.value = '13:00'; to.dispatchEvent(new Event('change', { bubbles: true }));
      out.spanEdited = f.querySelector('[data-plan-span-text]').textContent;
      f.querySelector('textarea[name="title"]').value = '改过时间的安排';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const saved = DATA.plans.find(p => p.title === '改过时间的安排');
      out.saved = saved ? { from: saved.timeFrom, to: saved.timeTo, period: saved.period } : null;
      out.modalClosed = document.getElementById('modalLayer').hidden;
      /* 再打开编辑，看是否回显，再点「用默认」存回去 */
      openPlanModal(saved.id, '', '', '', '');
      await new Promise(r => setTimeout(r, 200));
      const f2 = document.getElementById('formPlan');
      out.shown = f2.querySelector('[data-plan-span-text]').textContent;
      f2.querySelector('[data-action="plan-span-toggle"]').click();
      await new Promise(r => setTimeout(r, 60));
      f2.querySelector('[data-action="plan-span-reset"]').click();
      out.reset = f2.querySelector('[data-plan-span-text]').textContent;
      f2.querySelector('textarea[name="title"]').value = '改过时间的安排';
      f2.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const after = DATA.plans.find(p => p.id === saved.id);
      out.cleared = { from: after.timeFrom, to: after.timeTo };
      return out;
    })()`);
    check(editFlow.hidden0 && !editFlow.hidden1,
      '具体时间默认收起，点「改时间」才展开：' + JSON.stringify({ h0: editFlow.hidden0, h1: editFlow.hidden1 }));
    check(editFlow.spanEdited === '10:00–13:00', '改完两个下拉，行内文字跟着变：' + editFlow.spanEdited);
    check(editFlow.saved && editFlow.saved.from === '10:00' && editFlow.saved.to === '13:00',
      '保存后具体时间落到这条安排上：' + JSON.stringify(editFlow.saved));
    check(editFlow.shown === '10:00–13:00', '再次编辑能回显改过的时间：' + editFlow.shown);
    check(editFlow.reset === '09:00–18:00' && editFlow.cleared.from === '' && editFlow.cleared.to === '',
      '「用默认」把时间还原，并清掉自定义字段：' + JSON.stringify({ reset: editFlow.reset, cleared: editFlow.cleared }));

    /* 起止反了不保存 */
    const bad = await ev(`(async () => {
      closeModal();
      openPlanModal(null, '2027-03-03', 'p1', '', 'work');
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formPlan');
      const n0 = DATA.plans.length;
      f.querySelector('[data-action="plan-span-toggle"]').click();
      const from = f.querySelector('select[name="timeFrom"]'), to = f.querySelector('select[name="timeTo"]');
      from.value = '15:00'; to.value = '12:00';
      f.querySelector('textarea[name="title"]').value = '起止反了';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 250));
      return { n0, n1: DATA.plans.length, stillOpen: !document.getElementById('modalLayer').hidden };
    })()`);
    check(bad.n1 === bad.n0 && bad.stillOpen,
      '开始时间晚于结束时间时不保存、弹窗留着：' + JSON.stringify(bad));

    /* 复制本周安排：仍按上午 / 下午 / 晚上，不带具体时间 */
    const copy = await ev(`(() => {
      closeModal();
      DATA.plans = DATA.plans.filter(p => p.date !== weekKeys()[0]);
      DATA.plans.push({ id: 'cw', date: weekKeys()[0], period: 'morning', title: '本周早上的活',
        status: 'todo', projectId: 'p1', timeFrom: '10:00', timeTo: '11:00', createdAt: Date.now() });
      const txt = weekPlanCopyText();
      return { has: /本周早上的活/.test(txt), noTime: !/10:00/.test(txt), lines: txt.split('\\n').length };
    })()`);
    check(copy.has && copy.noTime && copy.lines === 3,
      '复制本周安排仍是上午 / 下午 / 晚上三行，不带具体时间：' + JSON.stringify(copy));

    /* 只读详情把时段区间写出来 */
    const ro = await ev(`(() => {
      const p = DATA.plans.find(x => x.title === '改过时间的安排');
      return p ? periodSpanText(p) : '';
    })()`);
    check(ro === '09:00–18:00', '只读详情 / 复核详情用同一个区间文案：' + ro);

    const errs = await ev(`window.__planTimeErr || 0`);
    check(!errs, '全程没有未捕获异常');

    console.log('\n时段智能默认 + 具体时间折叠：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
