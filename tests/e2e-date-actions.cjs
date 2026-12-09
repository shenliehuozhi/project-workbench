/* 工作安排日期列：操作分层 + 加安排直达弹窗 + 今天行辨识 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8813, CDP = 9353;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-date-acts-'));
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
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = msg => {
      const m = JSON.parse(msg.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render(); return 1;
    })()`);
    await settle();

    /* 常态：日期格里只有一个「+ 加安排」入口，点了直接进弹窗（时段在弹窗里选） */
    const rest = await ev(`(() => {
      const tds = Array.from(document.querySelectorAll('.week-table tbody td.wk-date'));
      return {
        days: tds.length,
        oneTrigger: tds.filter(td => td.querySelectorAll('.wk-add-trigger').length === 1).length,
        oldGroup: document.querySelectorAll('.wk-add-group').length,
        menus: document.querySelectorAll('.wk-add-menu').length,
        triggerAction: tds[0] ? tds[0].querySelector('.wk-add-trigger').dataset.action : '',
        triggerText: tds[0] ? tds[0].querySelector('.wk-add-trigger').textContent.trim() : '',
        hasPeriodAttr: tds.some(td => {
          const b = td.querySelector('.wk-add-trigger');
          return !!(b && b.dataset.period);
        }),
        restOpacity: parseFloat(getComputedStyle(tds[0].querySelector('.wk-date-acts')).opacity),
        dailyText: tds[0].querySelector('.wk-daily').textContent.trim(),
        badges: tds.filter(td => td.querySelector('.wk-items')).length,
        expectedBadges: tds.filter(td => {
          const c = itemCountsOn(td.querySelector('.wk-daily').dataset.date);
          return !!(c.memo || c.todo || c.issue);
        }).length
      };
    })()`);
    check(rest.days > 0, '周表格日期列已渲染（' + rest.days + ' 天）');
    check(rest.oneTrigger === rest.days, '每天只有一个「+ 加安排」入口');
    check(rest.oldGroup === 0, '旧的 2×2 常驻快加按钮已移除');
    check(rest.menus === 0, '不再有中间的时段浮层（少一次点击）');
    check(rest.triggerAction === 'new-plan', '「+ 加安排」直接触发新增安排');
    check(rest.triggerText === '+ 加安排', '入口文案是「+ 加安排」');
    check(!rest.hasPeriodAttr, '入口不再携带时段参数，时段交给弹窗');
    check(rest.restOpacity < 0.7, '操作区常态退到背景（opacity ' + rest.restOpacity + '）');
    check(rest.dailyText === '反馈', '反馈入口收成短文案');
    check(rest.badges === rest.expectedBadges, '事项角标只在有事项时出现');

    /* 点「+ 加安排」：直接进新增安排表单，日期预填、时段在表单里可选 */
    const clicked = await ev(`(() => {
      const b = document.querySelector('.week-table tbody td.wk-date .wk-add-trigger');
      const date = b.dataset.date;
      b.click();
      const f = document.getElementById('formPlan');
      return {
        date,
        hasForm: !!f,
        formDate: f ? (f.querySelector('input[name="date"]') || {}).value : '',
        periods: f ? Array.from(f.querySelectorAll('input[name="period"]')).map(x => x.value) : [],
        picked: f ? (f.querySelector('input[name="period"]:checked') || {}).value : '',
        formTitle: (document.querySelector('#modal .modal-title, #modal h2') || {}).textContent || ''
      };
    })()`);
    await settle(400);
    check(clicked.hasForm, '点「+ 加安排」直接打开新增安排弹窗');
    check(clicked.formDate === clicked.date, '表单预填点中的日期');
    check(clicked.periods.join(',') === 'morning,afternoon,evening,allday', '时段在弹窗里可选（上午/下午/晚上/全天，全天在最后）');
    check(clicked.picked === 'allday', '默认时段为全天');

    await ev(`(() => { const b = document.querySelector('#modal [data-action="close-modal"]'); if (b) b.click(); return 1; })()`);
    await settle();

    /* 今天那一行要能一眼认出来：底色、日期数字、实心「今天」签、左侧主色竖条 */
    const today = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr'));
      const tr = rows.find(x => x.classList.contains('wk-today'));
      const other = rows.find(x => !x.classList.contains('wk-today') && x.querySelector('td:not(.wk-date)'));
      if (!tr) return { found: false };
      const td = tr.querySelector('td.wk-date');
      const cell = tr.querySelector('td:not(.wk-date)');
      const tag = tr.querySelector('.wk-date-tags .tag-blue');
      return {
        found: true,
        weeks: document.querySelectorAll('.week-table tbody tr.wk-today').length,
        bg: cell ? getComputedStyle(cell).backgroundColor : '',
        otherBg: other ? getComputedStyle(other.querySelector('td:not(.wk-date)')).backgroundColor : '',
        barWidth: getComputedStyle(td, '::before').width,
        dateColor: getComputedStyle(tr.querySelector('.wk-date-main')).color,
        tagText: tag ? tag.textContent.trim() : '',
        tagBg: tag ? getComputedStyle(tag).backgroundColor : '',
        tagInk: tag ? getComputedStyle(tag).color : '',
        dateKey: td.querySelector('.wk-daily').dataset.date,
        todayKey: todayKey()
      };
    })()`);
    check(today.found && today.dateKey === today.todayKey, '今天那一行带 wk-today 标记（' + today.dateKey + '）');
    check(today.bg !== today.otherBg, '今天行底色和其他日期不同：' + today.bg);
    check(today.barWidth === '6px', '日期列左侧竖条加粗到 6px（' + today.barWidth + '）');
    check(today.dateColor !== 'rgb(27, 37, 55)', '日期数字改用主色（' + today.dateColor + '）');
    check(today.tagText === '今天' && today.tagInk === 'rgb(255, 255, 255)',
      '「今天」签改成实心主色（' + today.tagBg + ' / 白字）');

    /* 反馈入口没丢：还是能进当天反馈弹窗 */
    const daily = await ev(`(() => {
      const b = document.querySelector('.week-table tbody td.wk-date .wk-daily');
      const date = b.dataset.date;
      b.click();
      const box = document.querySelector('.fb-body[data-daily]');
      return { date, opened: box ? box.dataset.daily : '' };
    })()`);
    await settle();
    check(daily.opened === daily.date, '反馈入口仍打开对应日期的当天反馈');

    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (error) {
    console.error('测试异常：', error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
