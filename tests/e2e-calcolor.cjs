/* 日历块配色：红 还没到 / 绿 已完成 / 紫 没做完 · 回归
 * 关心三件事：状态类是否正确、实际渲染色是否就是状态色、已完成有没有被淡化。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8810, CDP = 9344;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-calcolor-'));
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* 三条自造安排：今天往后 3 天（还没到）、今天（已完成）、今天往前 3 天（没做完）。
       不落库，只在内存里铺出来看渲染。 */
    const seeded = await ev(`(() => {
      const t = todayKey();
      const mk = (id, date, status) => ({
        id, date, title: 'T-' + id, status, period: 'morning',
        projectId: '', createdAt: Date.now()
      });
      DATA.plans = [];   // 只留自造的 4 条：demo 数据会把格子占满 3 条上限，自造的就排到「还有 N 条」里去了
      DATA.plans.push(mk('cal-future', toKey(addDays(fromKey(t), 3)), 'todo'));
      DATA.plans.push(mk('cal-done', t, 'done'));
      DATA.plans.push(mk('cal-open', toKey(addDays(fromKey(t), -3)), 'todo'));
      DATA.plans.push(mk('cal-part', toKey(addDays(fromKey(t), -1)), 'part'));
      state.view = 'calendar';
      state.weekView = 'calendar';
      state.planRange = 'month';
      state.monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      render();
      return document.querySelectorAll('.mcal-ev').length;
    })()`);
    check(seeded > 0, '月历渲染出安排块（共 ' + seeded + ' 条）');

    const readCells = `(() => Array.from(document.querySelectorAll('.mcal-ev'))
      .filter(el => /^T-/.test((el.querySelector('.mcal-ev-txt') || {}).textContent || ''))
      .map(el => {
        const cs = getComputedStyle(el);
        const txt = el.querySelector('.mcal-ev-txt');
        const tc = getComputedStyle(txt).color;
        return {
          tag: txt.textContent.replace(/^T-/, ''),
          cls: el.className,
          ev: (el.getAttribute('style') || '').match(/--ev:\\s*([^;"]+)/) ? (el.getAttribute('style').match(/--ev:\\s*([^;"]+)/)[1]).trim() : '',
          bg: cs.backgroundColor,
          opacity: cs.opacity,
          txt: tc,
          bar: getComputedStyle(el.querySelector('.mcal-ev-bar')).backgroundColor
        };
      }))()`;

    const m = await ev(readCells);
    const by = tag => m.find(x => x.tag === 'cal-' + tag) || {};

    check(m.length === 4, '四条自造安排都画在月历里（实际 ' + m.length + '）');
    check(/is-st-future/.test(by('future').cls || ''), '未来安排带 is-st-future');
    check(/is-st-done/.test(by('done').cls || ''), '已完成带 is-st-done');
    check(/is-st-open/.test(by('open').cls || ''), '逾期未做带 is-st-open');
    check(/is-st-open/.test(by('part').cls || ''), '「部分」也算没做完，归 is-st-open');

    /* 色值就是三态标准色（inline --ev 与左侧色条一致） */
    const norm = s => String(s || '').replace(/\s/g, '').toLowerCase();
    check(norm(by('future').ev) === '#e05252', '未来 = 红色 #e05252（实际 ' + by('future').ev + '）');
    check(norm(by('done').ev) === '#169c63', '已完成 = 绿色 #169c63（实际 ' + by('done').ev + '）');
    check(norm(by('open').ev) === '#7a5ad9', '没做完 = 紫色 #7a5ad9（实际 ' + by('open').ev + '）');
    const rgb = h => 'rgb(' + parseInt(h.slice(1, 3), 16) + ', ' + parseInt(h.slice(3, 5), 16) + ', ' + parseInt(h.slice(5, 7), 16) + ')';
    check(by('done').bar === rgb('#169c63'), '已完成左侧色条渲染为绿色');
    check(by('open').bar === rgb('#7a5ad9'), '没做完左侧色条渲染为紫色');
    check(by('future').bar === rgb('#e05252'), '未来左侧色条渲染为红色');

    /* 关键：已完成不再是浅色 */
    check(by('done').opacity === '1', '已完成块不再淡出（opacity = 1）');
    check(by('done').bg !== by('open').bg && by('done').bg !== by('future').bg,
      '已完成底色与红 / 紫两态不同（' + by('done').bg + '）');
    check(!!by('done').txt && by('done').txt !== by('open').txt && by('done').txt !== by('future').txt, '已完成标题色与其他两态不同（' + by('done').txt + '）');

    /* 图例跟着说人话 */
    await ev(`(() => { const d = document.getElementById('planStatPick'); if (d) d.open = true; return true; })()`);
    const legend = await ev(`(() => {
      const p = document.querySelector('#planStatPick .wk-legend-panel');
      return p ? p.textContent : '';
    })()`);
    check(/日历块颜色/.test(legend), '图例里有「日历块颜色」一组');
    check(/还没到/.test(legend) && /已完成/.test(legend) && /没做完/.test(legend), '图例写明 还没到 / 已完成 / 没做完');

    /* 周视图日历用同一套色 */
    await ev(`(() => {
      state.planRange = 'week'; state.weekStart = mondayOf(new Date()); render(); return true;
    })()`);
    const w = await ev(`(() => Array.from(document.querySelectorAll('.wcal-ev'))
      .filter(el => /^T-/.test(el.textContent))
      .map(el => ({
        tag: (el.querySelector('.wcal-ev-t') || {}).textContent.replace(/^T-/, ''),
        cls: el.className,
        bc: getComputedStyle(el).borderLeftColor,
        opacity: getComputedStyle(el).opacity
      })))()`);
    const wb = tag => w.find(x => x.tag === 'cal-' + tag) || {};
    check(w.length >= 2, '周视图日历也画出本周的安排（' + w.length + ' 块）');
    check(/is-st-done/.test(wb('done').cls || ''), '周视图里已完成同样带 is-st-done');
    check(wb('done').opacity === '1', '周视图里已完成不淡出');
    check(wb('done').bc === rgb('#169c63'), '周视图已完成左边条 = 绿色');
    check(wb('part').bc === rgb('#7a5ad9'), '周视图没做完（部分）左边条 = 紫色');

    /* 请假走青色，不挤进红绿紫 */
    const leave = await ev(`(() => {
      const t = todayKey();
      DATA.plans.push({ id: 'cal-leave', date: t, title: 'T-leave', status: 'todo', period: 'allday',
        kind: 'leave', leaveType: 'annual', projectId: '', createdAt: Date.now() });
      render();
      const el = Array.from(document.querySelectorAll('.wcal-ev')).find(e => /^T-leave/.test(e.textContent));
      return el ? { bc: getComputedStyle(el).borderLeftColor, cls: el.className } : null;
    })()`);
    check(!!leave && leave.bc === rgb('#0f8fa0'), '请假用青色 #0f8fa0，不占红绿紫');
    check(!!leave && /is-leave/.test(leave.cls), '请假块仍带 is-leave 标识');

    console.log('\n日历配色回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
