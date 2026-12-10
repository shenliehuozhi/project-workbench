/* 复核页「漏填工作日」检测 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8807, CDP = 9341;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-gapdays-'));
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

    // 清空示例安排，只留可控数据：c1 正常工作 / c2 请假 / c3 取消，其余工作日应报空档
    const setup = await ev(`(() => {
      DATA.plans.length = 0;
      const month = todayKey().slice(0, 7);
      const all = monthKeysOf(fromKey(month + '-01'))
        .filter(k => k <= todayKey() && !isRestKey(k));
      window.__month = month;
      window.__all = all;
      window.__c1 = all[0]; window.__c2 = all[1]; window.__c3 = all[2];
      DATA.plans.push({ id:'ut_work', date:window.__c1, projectId:'', title:'正常排的活', status:'todo', period:'allday', kind:'', staffIds:[], createdAt:1 });
      DATA.plans.push({ id:'ut_leave', date:window.__c2, projectId:'', title:'请假', status:'done', period:'allday', kind:'leave', leaveType:'personal', staffIds:[], createdAt:2 });
      DATA.plans.push({ id:'ut_cancel', date:window.__c3, projectId:'', title:'已取消', status:'cancel', period:'allday', kind:'', staffIds:[], createdAt:3 });
      state.view = 'review'; state.reviewScope = 'month'; state.reviewDate = month + '-01';
      render();
      return { month:month, total:all.length, covered:[window.__c1,window.__c2,window.__c3] };
    })()`);
    check(setup.total >= 5, '构造出足够多的当月工作日用于测试');

    const s0 = await ev(`(() => ({
      panels: document.querySelectorAll('.gap-summary').length,
      title: (document.querySelector('.gap-summary b')||{}).textContent || '',
      tip: (document.querySelector('.gap-summary .gs-main > span')||{}).textContent || '',
      chips: Array.from(document.querySelectorAll('.gap-chip')).map(x => x.dataset.date),
      restListed: Array.from(document.querySelectorAll('.gap-chip')).filter(x => isRestKey(x.dataset.date)).length,
      futureListed: Array.from(document.querySelectorAll('.gap-chip')).filter(x => x.dataset.date > todayKey()).length,
      coveredListed: [window.__c1,window.__c2,window.__c3].filter(d =>
        Array.from(document.querySelectorAll('.gap-chip')).some(x => x.dataset.date === d))
    }))()`);
    check(s0.panels === 1, '复核页出现漏填工作日面板');
    check(/还没排任何安排/.test(s0.title), '面板标题提示有工作日未排安排');
    check(/复核只看已经排了的日子/.test(s0.tip), '说明文案点明复核看不见空档');
    check(s0.chips.length === setup.total - 3, '漏填数量 = 工作日总数 - 已排/请假/取消三天');
    check(s0.coveredListed.length === 0, '请假与取消的工作日不算漏填');
    check(s0.restListed === 0 && s0.futureListed === 0, '周末 / 节假日与未来工作日都不报漏填');

    // 点第一个空档日：应打开新增安排并预填那天
    const first = s0.chips[0];
    check(!!first, '存在可点击的空档日期');
    await ev(`(() => { document.querySelector('.gap-chip').click(); return true; })()`);
    const s1 = await ev(`(() => ({
      open: !document.getElementById('modalLayer').hidden && !!document.getElementById('formPlan'),
      date: (document.querySelector('#formPlan input[name="date"]')||{}).value || '',
      title: (document.querySelector('.modal-head')||{}).textContent || ''
    }))()`);
    check(s1.open, '点击空档日期打开新增安排弹窗');
    check(s1.date === first, '新增安排预填为所点的那天');
    check(/新增工作安排/.test(s1.title), '打开的是「新增工作安排」而非其它弹窗');

    // 保存一条安排：该日从空档清单里消失（新增不再预选项目，先像用户一样点一条）
    await ev(`(() => {
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-proj-picker]');
      box.querySelector('[data-proj-search]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      /* 菜单顶部多了「未分类项目」出口，这里要点真实项目 */
      const opt = box.querySelector('[data-proj-pick]:not(.combo-opt-none)');
      opt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      f.querySelector('[name="title"]').value = '补上的安排';
      f.requestSubmit();
      return true;
    })()`);
    const s2 = await ev(`(() => ({
      modalClosed: document.getElementById('modalLayer').hidden === true && !document.getElementById('modal').innerHTML,
      chips: Array.from(document.querySelectorAll('.gap-chip')).map(x => x.dataset.date),
      saved: DATA.plans.some(p => p.title === '补上的安排'),
      savedDate: (DATA.plans.find(p => p.title === '补上的安排')||{}).date || ''
    }))()`);
    check(s2.modalClosed && s2.saved, '补填安排保存成功，弹窗关闭');
    check(s2.savedDate === first && s2.chips.indexOf(first) < 0, '补填那天从空档清单消失');
    check(s2.chips.length === setup.total - 4, '空档清单数量相应减一');

    console.log('\n漏填工作日检测回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
