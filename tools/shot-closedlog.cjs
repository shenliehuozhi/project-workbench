/* 已解决记录 / 已交代安排的只读详情截图（开发自用）。
   用来核对「完成了就不该再有跟进与上传」这条规则在界面上的样子。
   用法：node tools/shot-closedlog.cjs [outDir=.shots] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const PORT = 8993, CDP = 8994;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-closeshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('saved ' + file);
}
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
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, 'server');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);

    /* 造一条已完成的待办（带一次跟进、一个交付物）和一条进行中的问题做对照 */
    await ev(`(async () => {
      const p = DATA.projects[0], pid = p ? p.id : '';
      const now = Date.now();
      DATA.logs = [
        { id: 'shot-done', projectId: pid, date: todayKey(), kind: 'todo', status: 'resolved',
          title: '广州期货交易所 ADS 培训', detail: '已确认培训环境可正常登录',
          owner: '', ownerId: '', planIds: [], nextAction: '',
          createdAt: now - 7 * 86400000, updatedAt: now - 86400000, resolvedAt: now - 86400000,
          solution: '已完成 NDR + ADS + ADSM 培训',
          updates: [{ at: now - 86400000, text: '已完成 NDR + ADS + ADSM 培训', status: 'resolved', author: '我' }] },
        { id: 'shot-open', projectId: pid, date: todayKey(), kind: 'issue', status: 'open',
          title: '华东节点告警抑制规则未生效', detail: '策略下发后仍然告警',
          owner: '', ownerId: '', planIds: [], nextAction: '等厂商确认规则版本',
          createdAt: now - 2 * 86400000, updatedAt: now - 7200000, resolvedAt: null,
          updates: [{ at: now - 7200000, text: '抓包确认策略已下发，怀疑版本差异', status: 'doing', author: '我' }] }
      ];
      DATA.attachments = [{ id: 'shot-att', name: '验收报告-广州期货.pdf', size: 2202009, type: 'application/pdf',
        kind: 'doc', note: '客户签字版', uploadedAt: now - 86400000, links: [{ type: 'log', id: 'shot-done' }] }];
      DATA.plans = [{ id: 'shot-plan', projectId: pid, date: toKey(addDays(fromKey(todayKey()), -1)), period: 'afternoon',
        title: '广州期货交易所 ADS 培训（现场）', status: 'done', staff: '徐子君', createdAt: now - 3 * 86400000,
        feedback: { at: now - 86400000, note: '两小时培训，客户运维 4 人参加', cause: '', supportIds: [] } }];
      DATA.attachments.push({ id: 'shot-att2', name: '培训签到表.pdf', size: 130000, type: 'application/pdf',
        kind: 'doc', note: '', uploadedAt: now - 86400000, links: [{ type: 'plan', id: 'shot-plan' }] });
      await save();
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'done'; render();
    })()`);
    await sleep(400);
    await shot('closed-log-list');

    await ev(`openIssueModal('shot-done')`);
    await sleep(350);
    await shot('closed-log-detail');

    await ev(`closeModal(); openIssueModal('shot-open')`);
    await sleep(350);
    await shot('open-log-detail');

    /* 只读详情比较长，把视口拉高再拍，一次看全 9 节 */
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false });
    await ev(`closeModal(); openPlanReadOnly('shot-plan', 'plan')`);
    await sleep(400);
    await shot('closed-plan-detail');
    await ev(`closeModal()`);

    /* 已结项项目：档案页顶部的「以回看为主」提示 */
    await ev(`(async () => {
      const p = DATA.projects[0];
      if (!p) return false;
      p.status = 'done';
      await save();
      state.view = 'projects'; state.selectedProjectId = p.id; state.projectView = 'detail'; render();
      return true;
    })()`);
    await sleep(400);
    await shot('closed-project-head');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
