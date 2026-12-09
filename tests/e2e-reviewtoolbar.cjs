/* 工作复核 · 工具栏（参考稿重排后）
 * 覆盖：四个视角都只有视角页签 + 范围控件，不再放批量按钮、也不放规则按钮；
 *      规则入口收进清单页脚右侧链接（四个视角都在）；
 *      行内「一键设为已」仍在；规则弹窗不再提到已删除的批量按钮。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8853, CDP = 9387;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-reviewtb-'));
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
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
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
    const settle = (fallback = 400) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__tbErr = [];
      window.addEventListener('error', e => window.__tbErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__tbErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    await ev(`(() => {
      const me = DATA.people.filter(p => p.type === 'internal')[0].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      DATA.projects.push({ id: 'rt_p1', name: '工具栏测试项目', code: 'RT-001', managerId: me,
        color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      DATA.plans.push({ id: 'rt_initial', projectId: 'rt_p1', title: '还没开始核对的活',
        date: todayKey(), period: 'morning', status: 'todo', staffIds: [me], staff: personName(me),
        createdAt: Date.now() });
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'day';
      state.reviewDate = todayKey(); state.reviewFilter = 'all';
      state.settleMonth = todayKey().slice(0, 7); state.settleIncludeFuture = true;
      render();
      return true;
    })()`);
    await settle(600);

    for (const dim of ['time', 'manager', 'dispatch']) {
      await ev(`(() => { state.reviewDim = '${dim}'; render(); })()`);
      await settle();
      const tb = await ev(`(() => ({
        tabs: Array.from(document.querySelectorAll('.review-toolbar .seg-tabs button'))
          .map(b => b.textContent.replace(/\\s+/g, ' ').trim()),
        actions: ['review-all-yes', 'review-bulk', 'review-confirm-bulk']
          .map(a => document.querySelector('.review-toolbar [data-action="' + a + '"]') ? a : ''),
        anyText: document.querySelector('.review-toolbar').textContent
      }))()`);
      check(tb.tabs.length === 4 && /按时间/.test(tb.tabs[0]),
        dim + ' 视角仍是四个视角页签：' + JSON.stringify(tb.tabs));
      check(!tb.actions.filter(Boolean).length, dim + ' 视角没有三个批量按钮：' + JSON.stringify(tb.actions));
      check(!/一键确认|一键补齐|手动确认未满足|全部已确认|确认已齐的/.test(tb.anyText),
        dim + ' 视角工具栏文案也不再出现批量按钮：' + tb.anyText.replace(/\s+/g, ' ').trim());
      check(!/工作复核规则/.test(tb.anyText), dim + ' 视角工具栏不再放规则按钮（已收进清单页脚）');
    }

    /* 行内入口与整组确认保留，别把正常的逐条处理一起删掉 */
    await ev(`(() => { state.reviewDim = 'time'; render(); })()`);
    await settle();
    const kept = await ev(`(() => ({
      onekey: !!document.querySelector('.review-table [data-action="review-row-all-yes"]'),
      help: !!document.querySelector('.review-foot [data-action="settle-help"]'),
      footText: (document.querySelector('.review-foot') || {}).textContent || ''
    }))()`);
    check(kept.onekey, '行内「一键设为已」入口仍在');
    check(kept.help, '「工作复核规则」入口仍在（清单页脚右侧链接）');
    check(/查看完整复核与回填工时规则/.test(kept.footText), '页脚链接文案说明去处：' + kept.footText.replace(/\s+/g, ' ').trim());

    /* 四张 KPI 卡都是「点击切换筛选」的圆角矩形按钮：点哪张清单就切到哪个口径。
       卡内不能嵌 button，否则点内层图标不算点卡面 */
    const kpiCards = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.stat-grid .stat-card'));
      return cards.map(c => {
        const r = c.getBoundingClientRect();
        return { tag: c.tagName, action: c.dataset.action || '', value: c.dataset.value || '',
          w: Math.round(r.width), h: Math.round(r.height),
          innerBtn: c.querySelectorAll('button').length,
          cursor: getComputedStyle(c).cursor };
      });
    })()`);
    check(kpiCards.length === 4, '四张 KPI 卡都在：' + kpiCards.length);
    check(kpiCards.every(c => c.tag === 'BUTTON' && c.action === 'review-filter'),
      '四张卡都是可点的筛选按钮：' + JSON.stringify(kpiCards.map(c => c.tag + ':' + c.action)));
    check(JSON.stringify(kpiCards.map(c => c.value)) === JSON.stringify(['all', 'noCheckin', 'noHours', 'noDispatch']),
      '卡对应筛选值（全部 / 缺打卡 / 缺工时 / 派单未满足）：' + JSON.stringify(kpiCards.map(c => c.value)));
    check(kpiCards.every(c => c.innerBtn === 0 && c.cursor === 'pointer'),
      '卡内没有嵌套按钮、鼠标是手型：' + JSON.stringify(kpiCards.map(c => c.innerBtn + '/' + c.cursor)));

    /* 点第三张「缺工时」→ 清单切到 noHours，只有它亮 */
    await ev(`document.querySelector('.stat-card[data-value="noHours"]').click()`);
    await settle(400);
    const clicked = await ev(`(() => {
      const on = Array.from(document.querySelectorAll('.stat-card.is-on')).map(c => c.dataset.value);
      const seg = Array.from(document.querySelectorAll('.filter-bar .seg button.active')).map(b => b.textContent.trim().slice(0, 4));
      return { filter: state.reviewFilter, on: on, segActive: seg };
    })()`);
    check(clicked.filter === 'noHours' && JSON.stringify(clicked.on) === JSON.stringify(['noHours']),
      '点「缺工时」卡后筛选切到 noHours、只有它高亮：' + JSON.stringify(clicked));
    check(/缺工时/.test((clicked.segActive || []).join('')), '筛选条同步高亮到「缺工时」：' + JSON.stringify(clicked.segActive));

    /* 点第一张「当前范围」→ 回到全部 */
    await ev(`document.querySelector('.stat-card[data-value="all"]').click()`);
    await settle(400);
    const backAll = await ev(`(() => ({ filter: state.reviewFilter,
      on: Array.from(document.querySelectorAll('.stat-card.is-on')).map(c => c.dataset.value) }))()`);
    check(backAll.filter === 'all' && JSON.stringify(backAll.on) === JSON.stringify(['all']),
      '点「当前范围」卡回到全部：' + JSON.stringify(backAll));

    await ev(`document.querySelector('.review-foot [data-action="settle-help"]').click()`);
    await settle(500);
    const modalText = await ev(`(() => {
      const m = document.querySelector('.modal');
      return m ? m.textContent.replace(/\\s+/g, ' ') : '';
    })()`);
    check(!!modalText && !/一键确认|一键补齐|手动确认未满足/.test(modalText),
      '规则弹窗不再提到已删除的批量按钮');
    check(/一键设为已/.test(modalText), '规则弹窗仍说明行内「一键设为已」');

    const errors = await ev(`window.__tbErr || []`);
    check(!errors.length, '全程没有未捕获异常：' + JSON.stringify(errors));

    console.log('\n工作复核 · 工具栏：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
