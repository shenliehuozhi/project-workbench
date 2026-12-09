/* 复核日历截图：浅色 / 深色各一张，用临时数据副本，不碰真实库。
   用法：node tools/shot-reviewcalendar.cjs  → .shots/reviewcalendar-light.png / -dark.png */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8857, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-rcal-'));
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
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { return (await fetch('http://127.0.0.1:' + PORT + '/')).status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; }
    }, '浏览器启动');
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      const ppl = DATA.people.filter(p => p.type === 'internal');
      const me = ppl[0].id, other = ppl[1].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.batches = []; DATA.slots = [];
      ['实施进度看板演示项目', '客户现场巡检', '售后维保跟进', '新项目上线准备'].forEach((name, i) =>
        DATA.projects.push({ id: 'rc_p' + i, name: name, code: 'RC-00' + (i + 1), managerId: other,
          color: ['#2D7FF9', '#19C083', '#7C6BFF', '#e79420'][i], status: 'doing', createdAt: Date.now() }));
      const wd = monthKeysOf(fromKey('2026-11-01')).filter(k => !isRestKey(k));
      const mk = (id, date, title, pi, extra) => Object.assign({
        id: id, projectId: 'rc_p' + pi, title: title, date: date, period: 'morning', status: 'done',
        staffIds: [me], staff: personName(me), createdAt: Date.now(),
        dispatchRv: 'yes', dispatch: 'yes', checkin: 'yes', hoursRv: 'yes', hours: 4
      }, extra || {});
      for (let i = 0; i < wd.length; i++) {
        const k = wd[i], mod = i % 7;
        if (mod === 5) {
          DATA.plans.push({ id: 'rc_l' + i, title: '请假一天', kind: 'leave', leaveType: 'personal',
            date: k, period: 'morning', status: 'done', staffIds: [me], staff: personName(me),
            leaveRv: i === 5 ? 'pending' : 'yes', createdAt: Date.now() });
          continue;
        }
        if (mod === 6) continue;   // 工作日空档
        DATA.plans.push(mk('rc_' + i, k, '现场实施与对账 · 第' + (i + 1) + '批', i % 4,
          mod === 0 ? { confirmedAt: Date.now(), confirmMode: 'auto' } :
          mod === 1 ? { checkin: 'pending' } :
          mod === 2 ? { hoursRv: 'no', hours: 0 } :
          mod === 3 ? { ot: 'workday', otRv: 'no' } : {}));
      }
      state.view = 'review'; state.reviewDim = 'calendar'; state.settleMonth = '2026-11';
      state.reviewDate = '2026-11-01'; state.reviewFilter = 'all';
      render();
      return true;
    })()`);
    await sleep(800);
    let shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ROOT, '.shots', 'reviewcalendar-light.png'), Buffer.from(shot.result.data, 'base64'));
    await ev(`(() => { if (typeof applyTheme === 'function') applyTheme('midnight', true); })()`);
    await sleep(600);
    shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ROOT, '.shots', 'reviewcalendar-dark.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('saved .shots/reviewcalendar-light.png / reviewcalendar-dark.png');
    cleanup(); process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup(); process.exit(1);
  }
})();
