/* 当日小结 · 端到端回归
 *
 * 回答一个问题：今天到底做了什么？
 *   · 顶栏一键打开，不必先去日历找格子；
 *   · 工作安排的结果与随手记的小事按时间合成一条线；
 *   · 小事不再挂着无意义的「跟进」按钮；
 *   · 前后翻天、选日期、从小结里补记小事都能用。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8987, CDP = 8988;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-daysum-'));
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 1. 顶栏入口 */
    check(await ev(`!!document.querySelector('#topActions [data-action="daily-today"]')`), '顶栏有「看今天」入口');

    /* 2. 造同一天的安排 + 小事 + 待办，时间错开好验证合并后的顺序 */
    const expected = await ev(`(async () => {
      const p = DATA.projects[0], t = todayKey(), base = fromKey(t).getTime();
      DATA.plans.push({ id: 'ds-plan', date: t, projectId: p.id, title: '客户现场联调',
        status: 'done', period: 'morning', kind: '', staffIds: [], hours: 2,
        createdAt: base + 9 * 3600000,
        feedback: { note: '联调通了，剩下证书待客户导出', cause: '', causeNote: '',
          supportIds: [], at: Date.now(), by: '' } });
      DATA.logs.push({ id: 'ds-work', projectId: p.id, planId: null, planIds: [],
        date: t, kind: 'work', title: '补发特征库升级包', detail: '已发到客户邮箱',
        status: 'resolved', solution: '', owner: '', ownerId: '', updates: [],
        reopenCount: 0, createdAt: base + 10 * 3600000, updatedAt: base + 10 * 3600000 });
      DATA.logs.push({ id: 'ds-todo', projectId: p.id, planId: null, planIds: [],
        date: t, kind: 'todo', title: '整理验收清单', detail: '下周一前给客户',
        status: 'open', solution: '', owner: '', ownerId: '', updates: [],
        reopenCount: 0, createdAt: base + 11 * 3600000, updatedAt: base + 11 * 3600000 });
      await save(); render();
      const d = todayKey();
      return { p: DATA.plans.filter(x => x.date === d).length,
        w: DATA.logs.filter(x => x.date === d && x.kind === 'work').length,
        o: DATA.logs.filter(x => x.date === d && x.kind !== 'work').length };
    })()`);

    await ev(`document.querySelector('#topActions [data-action="daily-today"]').click()`);
    await waitFor(async () => await ev(`!!document.querySelector('#modalLayer .day-ev-list')`), '当日小结打开', 10000);
    check(/当天做了什么/.test(await ev(`document.querySelector('#modalLayer .modal-title').textContent`)),
      '弹窗标题就是「当天做了什么」');
    const head = await ev(`document.querySelector('#modalLayer .fb-head').textContent`);
    check(head.includes(expected.p + ' 项安排') && head.includes(expected.w + ' 件小事') &&
      head.includes(expected.o + ' 条其他记录'), '小结头部给出三类数量：' + head.slice(0, 60));

    /* 3. 安排结果与小事在同一条时间线上，按时间排 */
    const merged = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('#modalLayer .day-ev'));
      return { n: rows.length, titles: rows.map(r => (r.querySelector('.day-ev-title') || {}).textContent || '') };
    })()`);
    check(merged.n >= 3, '安排与记录合到一条线里（' + merged.n + ' 条）');
    check(merged.titles.includes('客户现场联调') && merged.titles.includes('补发特征库升级包') &&
      merged.titles.includes('整理验收清单'), '安排、小事、待办都出现了');
    check(merged.titles.indexOf('客户现场联调') < merged.titles.indexOf('补发特征库升级包') &&
      merged.titles.indexOf('补发特征库升级包') < merged.titles.indexOf('整理验收清单'),
      '按时间先后排：上午安排 → 10 点小事 → 11 点待办');
    check(/联调通了/.test(await ev(`document.querySelector('#modalLayer .day-ev-list').textContent`)),
      '安排的实际结果直接显示在小结里，不用再点进反馈');
    check(/已发到客户邮箱/.test(await ev(`document.querySelector('#modalLayer .day-ev-list').textContent`)),
      '小事的补充说明也显示出来');

    /* 4. 小事不再挂着「跟进」按钮 */
    const workRow = await ev(`(() => {
      const row = Array.from(document.querySelectorAll('#modalLayer .day-ev'))
        .find(r => r.textContent.includes('补发特征库升级包'));
      return row ? { hasFollow: !!row.querySelector('[data-action="open-issue"]'),
        hasEdit: !!row.querySelector('[data-action="edit-log"], [data-action="worklog-edit"]') } : null;
    })()`);
    check(workRow && !workRow.hasFollow, '小事行没有无意义的「跟进」按钮');
    check(workRow && workRow.hasEdit, '小事行仍可编辑');

    /* 5. 前后翻天 / 选日期 / 回到今天 */
    const prev = await ev(`toKey(addDays(fromKey(todayKey()), -1))`);
    await ev(`document.querySelector('#modalLayer [data-action="daily-shift"][data-delta="-1"]').click()`);
    check(await ev(`document.getElementById('dailyDatePick').value`) === prev, '「前一天」翻到昨天');
    await ev(`document.querySelector('#modalLayer [data-action="daily-today"]').click()`);
    check(await ev(`document.getElementById('dailyDatePick').value`) === await ev(`todayKey()`), '「回到今天」回到今天');
    await ev(`(async () => {
      const el = document.getElementById('dailyDatePick');
      el.value = ${JSON.stringify(prev)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
    })()`);
    check(await ev(`document.getElementById('dailyDatePick').value`) === prev, '日期选择器可直接跳到任意一天');

    /* 6. 从这一天直接补记小事，日期预填成那天 */
    const today = await ev(`todayKey()`);
    await ev(`(async () => {
      const el = document.getElementById('dailyDatePick');
      el.value = ${JSON.stringify(today)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
    })()`);
    await ev(`document.querySelector('#modalLayer [data-action="daily-worklog"]').click()`);
    check(await ev(`(document.querySelector('#formWorkLog input[name="date"]') || {}).value`) === today,
      '「补记小事」预填当前查看的日期');

    /* 7. 超过 60 条要给展开入口，不能悄悄把记录藏掉 */
    await ev(`(() => {
      const b = document.querySelector('#modalLayer [data-action="close-modal"]');
      if (b) b.click();
      const t = todayKey(), base = fromKey(t).getTime();
      const p = DATA.projects[0];
      for (let i = 0; i < 70; i++) {
        DATA.logs.push({ id: 'ds-many-' + i, projectId: p.id, planId: null, planIds: [],
          date: t, kind: 'work', title: '批量小事 ' + i, detail: '', status: 'resolved',
          solution: '', owner: '', ownerId: '', updates: [], reopenCount: 0,
          createdAt: base + 12 * 3600000 + i * 60000,
          updatedAt: base + 12 * 3600000 + i * 60000 });
      }
      openDailyModal(t);
      return true;
    })()`);
    const capped = await ev(`({
      shown: document.querySelectorAll('#modalLayer .day-ev').length,
      toggle: !!document.querySelector('#modalLayer [data-action="daily-activity-toggle"]'),
      text: document.querySelector('#modalLayer .day-ev-toggle').textContent
    })`);
    check(capped.shown === 60 && capped.toggle, '超过 60 条时先显示 60 条并给展开按钮（实际 ' + capped.shown + '）');
    check(/展开剩下/.test(capped.text), '按钮写明还剩多少条：' + capped.text);
    await ev(`document.querySelector('#modalLayer [data-action="daily-activity-toggle"]').click()`);
    const expanded = await ev(`({
      shown: document.querySelectorAll('#modalLayer .day-ev').length,
      hasLast: document.querySelector('#modalLayer .day-ev-list').textContent.includes('批量小事 69'),
      text: document.querySelector('#modalLayer .day-ev-toggle').textContent
    })`);
    check(expanded.shown > capped.shown && expanded.hasLast,
      '展开后能看到全部记录，包括最后一条（实际 ' + expanded.shown + '）');
    check(/收起/.test(expanded.text), '展开后按钮变成收起：' + expanded.text);

    /* 7.1 从「看今天」跳到小事页签：月份自动对齐，记录不丢 */
    const jump = await ev(`(async () => {
      const b = document.querySelector('#modalLayer [data-action="work-list-all"]');
      if (!b) return { btn: false };
      b.click();
      await new Promise(r => setTimeout(r, 200));
      return { btn: true, view: state.view, tab: state.issueTab, month: state.workMonth,
        rows: document.querySelectorAll('.wf-row').length,
        tabText: (document.querySelector('.tabs-bar .tab.active') || {}).textContent || '' };
    })()`);
    check(jump.btn && jump.view === 'issues' && jump.tab === 'work', '「看全部小事」跳到待办备忘的小事页签');
    check(jump.month === (await ev(`todayKey().slice(0, 7)`)), '跳转后按这一天所在的月份筛选');
    check(jump.rows >= 70 && /小事/.test(jump.tabText), '跳转后列出当月全部小事（' + jump.rows + ' 件）');

    /* 8. 整页没有未捕获异常 */
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n当日小结 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
