/* 真实库副本：打开某一周的「工作总结」，核对自动生成的正文里
 *   1) 分组标题是否带「项目名称 + 项目编号」；
 *   2) 现场情况是否完整（不再出现省略号）。
 * 只读副本，不改真实数据。用法：node tools/check-wr-label.cjs [周内某天=2026-12-09]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8849, CDP = 9385;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DAY = process.argv[2] || '2026-12-09';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wr-label-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
if (fs.existsSync(path.join(ROOT, 'data', 'files')))
  fs.cpSync(path.join(ROOT, 'data', 'files'), path.join(DATA, 'files'), { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成');

    const out = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = mondayOf(new Date(${JSON.stringify(DAY)}));
      render();
      await new Promise(r => setTimeout(r, 300));
      const wsKey = toKey(state.weekStart);
      const d = workReportDraft(wsKey);
      /* 项目档案对照：编号 / 名称是否齐全 */
      const projs = DATA.projects.filter(p => DATA.plans.some(x => x.projectId === p.id &&
        x.date >= wsKey && x.date <= toKey(addDays(state.weekStart, 6)) && !isRetired(x) && !isLeave(x)))
        .map(p => ({ name: p.name, code: p.code, label: wrLabelOf({ projectId: p.id }) }));
      return { week: wsKey, projs: projs,
        progress: d.progress, unfinished: d.unfinished, nextPlan: d.nextPlan,
        dots: (d.progress + d.unfinished + d.nextPlan).split('…').length - 1,
        equal: (d.progress + d.unfinished).indexOf('等 ') };
    })()`);
    console.log(JSON.stringify(out, null, 1));

    /* 打开周报弹窗截图（自动生成的三段在里面） */
    await ev(`(async () => {
      openWorkReport(${JSON.stringify(DAY)});
      await new Promise(r => setTimeout(r, 700));
      return true;
    })()`);
    await send('Page.captureScreenshot', { format: 'png' }).then(s => {
      fs.writeFileSync(path.join(ROOT, '.shots', 'wr-label.png'), Buffer.from(s.result.data, 'base64'));
      console.log('saved .shots/wr-label.png');
    });
    cleanup();
    process.exit(0);
  } catch (e) {
    console.error('ERROR', e && e.message);
    cleanup();
    process.exit(1);
  }
})();
