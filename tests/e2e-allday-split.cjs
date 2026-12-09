/* 工作安排：全天安排拆成上午 / 下午两行、其它列 rowspan 合并 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8816, CDP = 9350;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-allday-split-'));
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
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = () => ev(`new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))); setTimeout(r, 1000); })`);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造两条全天安排：第一天只放全天；第二天放全天 + 一条晚上的，验证日期格 rowspan=3 */
    const days = await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      const ks = weekKeys();
      const src = DATA.plans.find(p => !p.kind && p.projectId) || DATA.plans[0];
      const mk = (date, id, period, title) => Object.assign(JSON.parse(JSON.stringify(src)), {
        id: id, date: date, period: period, title: title || src.title, feedback: null
      });
      const d0 = ks[0], d1 = ks[1];
      DATA.plans = DATA.plans.filter(p => p.date !== d0 && p.date !== d1);
      DATA.plans.push(mk(d0, 'sp_all_1', 'allday'));
      DATA.plans.push(mk(d1, 'sp_all_2', 'allday'));
      DATA.plans.push(mk(d1, 'sp_eve_1', 'evening', '夜间窗口'));
      render();
      return [d0, d1];
    })()`);
    await settle();

    const s = await ev(`(() => {
      const dayRows = id => Array.from(document.querySelectorAll('.week-table tbody tr'))
        .filter(tr => tr.querySelector('td.wk-period[data-id="' + id + '"]'));
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr'));
      const split = rows.filter(r => r.classList.contains('wk-allday'));
      const info = r => {
        const td = r.querySelector('td.wk-period');
        const merged = Array.from(r.querySelectorAll('td[rowspan="2"]:not(.wk-date)'));
        return {
          slot: td ? td.textContent.trim() : '',
          hasNoAllDay: !(td && /全天/.test(td.textContent)),
          isSplit: !!(td && td.classList.contains('is-split')),
          tds: r.children.length,
          merged: merged.length,
          valign: merged.length ? getComputedStyle(merged[0]).verticalAlign : '',
          dateSpan: r.querySelector('td.wk-date') ? Number(r.querySelector('td.wk-date').getAttribute('rowspan')) : 0
        };
      };
      const day0 = dayRows('sp_all_1').map(info);
      const first = document.querySelector('.week-table tbody tr.wk-allday');
      const projCell = first ? first.querySelector('td[data-col="proj"]') : null;
      const normalSel = document.querySelector('.week-table td.wk-period .period-select');
      return {
        day0: day0,
        splitCount: split.length,
        allDayTexts: split.map(r => (r.querySelector('td.wk-period') || {}).textContent.trim()),
        projText: projCell ? projCell.textContent.trim() : '',
        projSpan: projCell ? projCell.getAttribute('rowspan') : '',
        projValign: projCell ? getComputedStyle(projCell).verticalAlign : '',
        /* 第二天：全天拆两行 + 一条晚上，日期格跨 3 行 */
        day1DateSpan: (() => {
          const r = rows.find(x => x.querySelector('td.wk-period[data-id="sp_all_2"]'));
          const td = r ? r.querySelector('td.wk-date') : null;
          return td ? Number(td.getAttribute('rowspan')) : 0;
        })(),
        normalSel: !!normalSel,
        errs: window.__alldayErr || []
      };
    })()`);

    check(s.day0.length === 2, '全天安排占两行（上午 / 下午各一行）：' + s.day0.length);
    check(s.day0[0] && s.day0[0].slot === '上午' && s.day0[1] && s.day0[1].slot === '下午',
      '两行时段依次是上午 / 下午：' + JSON.stringify(s.allDayTexts));
    check(s.day0.every(x => x.hasNoAllDay), '时段列里不再出现「全天」字样');
    check(s.day0[0].dateSpan === 2 && s.day0[1].dateSpan === 0,
      '日期格只出一次、rowspan=2；第二行不再重复日期格');
    check(s.day0[0].tds === 14 && s.day0[1].tds === 1,
      '第一行 14 格（日期 + 时段 + 12 个合并格），第二行只有 1 个时段格：' + JSON.stringify([s.day0[0].tds, s.day0[1].tds]));
    check(s.day0[0].merged === 12, '除时段外的 12 个格子全部 rowspan=2 合并：' + s.day0[0].merged);
    check(s.day0[0].valign === 'middle' && s.projValign === 'middle',
      '合并格垂直居中（含项目名）：' + s.day0[0].valign + ' / ' + s.projValign);
    check(s.projSpan === '2' && s.projText.length > 0,
      '项目名只在合并格里出现一次：' + s.projText);
    check(s.day1DateSpan === 3, '全天两行 + 晚上一行时，日期格 rowspan=3：' + s.day1DateSpan);
    check(s.normalSel, '单时段安排仍是原来的下拉，可点一下改时段');

    /* 点上午那格应进编辑，且仍选中全天（数据没被拆成两条） */
    const opened = await ev(`(async () => {
      const el = document.querySelector('.week-table td.wk-period.is-split');
      el.click();
      await new Promise(r => setTimeout(r, 400));
      const f = document.querySelector('#modal #formPlan');
      const picked = f ? (f.querySelector('input[name="period"]:checked') || {}).value : '';
      const ids = Array.from(document.querySelectorAll('#modal input[name="period"]')).map(x => x.value);
      return { picked: picked, hasAllDay: ids.indexOf('allday') >= 0 };
    })()`);
    check(opened.picked === 'allday' && opened.hasAllDay,
      '点上午格进编辑弹窗，仍选中「全天」——数据是一条没拆：' + JSON.stringify(opened));

    console.log('\n全天拆两行回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
