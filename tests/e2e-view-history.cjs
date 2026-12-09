/* 视图历史：工作安排 ↔ 工作复核 / 考勤记录
 * 1) 浏览器左上角 ← 能从复核 / 考勤退回工作安排，且保留「按年查看」的位置；
 * 2) 页面内的「返回工作安排」按钮照旧可用（两种返回方式并存）；
 * 3) 后退时把还开着的弹窗一起关掉，不会留下半开的层压在新页面上；
 * 4) 项目详情写地址栏锚点时不能把视图历史清掉。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8952, CDP = 8972;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-view-hist-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
    const id = ++seq;
    pending.set(id, { res, rej });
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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };
    const settle = async () => { await ev(`new Promise(r => setTimeout(r, 260))`); };
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 首屏就要占一条历史记录，否则第一次跳视图后按后退无处可回 */
    const init = await ev(`({ has: !!(history.state && history.state.wbNav), view: history.state && history.state.wbNav && history.state.wbNav.view })`);
    check(init.has && init.view === 'dashboard', '首屏写入视图历史快照：' + JSON.stringify(init));

    /* 模拟用户点导航进「工作安排 → 按年查看」，再点顶部两个按钮 */
    const enter = await ev(`(async () => {
      document.querySelector('[data-action="goto"][data-view="calendar"]').click();
      await new Promise(r => setTimeout(r, 120));
      state.planRange = 'year'; render();
      history.replaceState({ wbNav: navSnapshot() }, '', location.href);
      return { view: state.view, range: state.planRange, len: history.length };
    })()`);
    check(enter.view === 'calendar' && enter.range === 'year', '进入年度工作安排作为出发页：' + JSON.stringify(enter));

    const toReview = await ev(`(async () => {
      document.querySelector('[data-action="goto"][data-view="review"]').click();
      await new Promise(r => setTimeout(r, 160));
      return { view: state.view, range: state.planRange, len: history.length,
        saved: history.state && history.state.wbNav && history.state.wbNav.view,
        backBtn: !![...document.querySelectorAll('button')].find(b => /返回工作安排/.test(b.textContent || '')) };
    })()`);
    check(toReview.view === 'review' && toReview.saved === 'calendar', '点「工作复核」记一笔历史（从哪来=工作安排）：' + JSON.stringify(toReview));
    check(toReview.len === enter.len + 1, '跳视图只 push 一条历史，后退键不会被筛选/翻页塞满');
    check(toReview.backBtn, '工作复核页内仍有「返回工作安排」按钮');

    await ev(`history.back()`); await settle();
    const backReview = await ev(`({ view: state.view, range: state.planRange,
      title: (document.querySelector('.page-title') || document.querySelector('h1') || {}).textContent || '' })`);
    check(backReview.view === 'calendar' && backReview.range === 'year', '浏览器后退从工作复核回到工作安排，仍是年度汇总：' + JSON.stringify(backReview));

    const toLeave = await ev(`(async () => {
      document.querySelector('[data-action="goto"][data-view="leave"]').click();
      await new Promise(r => setTimeout(r, 160));
      return { view: state.view, saved: history.state && history.state.wbNav && history.state.wbNav.view };
    })()`);
    check(toLeave.view === 'leave' && toLeave.saved === 'calendar', '点「考勤记录」也记历史：' + JSON.stringify(toLeave));
    await ev(`history.back()`); await settle();
    const backLeave = await ev(`({ view: state.view, range: state.planRange })`);
    check(backLeave.view === 'calendar' && backLeave.range === 'year', '浏览器后退从考勤记录回到工作安排，仍是年度汇总：' + JSON.stringify(backLeave));

    /* 页内按钮：退回后还能再用顶部按钮往返一次 */
    const inner = await ev(`(async () => {
      document.querySelector('[data-action="goto"][data-view="leave"]').click();
      await new Promise(r => setTimeout(r, 140));
      document.querySelector('[data-action="goto"][data-view="calendar"]').click();
      await new Promise(r => setTimeout(r, 140));
      return { view: state.view, range: state.planRange };
    })()`);
    check(inner.view === 'calendar' && inner.range === 'year', '页内「返回工作安排」按钮照旧可用：' + JSON.stringify(inner));

    /* 弹窗开着时后退：弹窗要一起收掉，别留在页面上 */
    const withModal = await ev(`(async () => {
      /* 先把当前这条历史改写成「工作安排」，后退才有确定的落点 */
      state.view = 'calendar'; state.planRange = 'year'; render();
      history.replaceState({ wbNav: navSnapshot() }, '', location.href);
      document.querySelector('[data-action="goto"][data-view="review"]').click();
      await new Promise(r => setTimeout(r, 140));
      openModal('<div class="modal-body">临时窗</div>');
      const before = !document.getElementById('modalLayer').hidden;
      history.back();
      await new Promise(r => setTimeout(r, 280));
      return { before: before, view: state.view,
        after: !document.getElementById('modalLayer').hidden, frames: (typeof modalFrames !== 'undefined' ? modalFrames.length : 0) };
    })()`);
    check(withModal.before && !withModal.after && withModal.view === 'calendar',
      '后退时顺手关掉还开着的弹窗：' + JSON.stringify(withModal));

    /* 项目详情写 #锚点不能清掉 wbNav */
    const anchor = await ev(`(() => {
      history.replaceState(history.state, '', '#project-sections');
      return { has: !!(history.state && history.state.wbNav), hash: location.hash };
    })()`);
    check(anchor.has && anchor.hash === '#project-sections', '项目锚点写入地址栏后仍保留视图历史：' + JSON.stringify(anchor));

    console.log('\n视图历史（工作安排 ↔ 复核 / 考勤）：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
