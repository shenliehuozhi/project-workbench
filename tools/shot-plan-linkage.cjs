/* 新增安排：周条 ↔ 月历联动 + 已有安排打点，浅/深两套主题截图 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || '.shots';
const PORT = 8859, CDP = 9393;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plalink-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
if (fs.existsSync(path.join(ROOT, 'data', 'workbench.sqlite'))) fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
if (fs.existsSync(path.join(ROOT, 'data', 'meta.json'))) fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'c'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot', 90000);

    async function shot(theme, name, shiftBack) {
      await ev(`(() => { applyTheme(${JSON.stringify(theme)}, false); return 1; })()`);
      await ev(`(async () => {
        state.view='calendar'; render(); closeModal({hard:true});
        const t = todayKey(), mon = mondayOf(fromKey(t)), idx = (fromKey(t).getDay()+6)%7;
        const mk = (id, date) => ({ id, projectId:(DATA.projects[0]||{}).id||'', date, title:id,
          note:'', status:'todo', period:'morning', staff:'', staffIds:[], caseNote:'', leftover:'', kind:'' });
        [mk('shot_a', toKey(addDays(mon, idx))), mk('shot_b', toKey(addDays(mon, idx))),
         mk('shot_c', toKey(addDays(mon, 4))), mk('shot_d', toKey(addDays(mon, 6)))].forEach(p => {
          DATA.plans = DATA.plans.filter(x => x.id !== p.id); DATA.plans.push(p);
        });
        openPlanModal(null, t);
        await new Promise(r=>setTimeout(r,250));
        const f=document.getElementById('formPlan');
        f.querySelector('[data-action="plan-cal-toggle"]').click();
        ${shiftBack ? `f.querySelector('[data-action="plan-week-shift"][data-delta="-1"]').click();` : ''}
        await new Promise(r=>setTimeout(r,150));
        return 1;
      })()`);
      await sleep(200);
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(ROOT, OUT, name), Buffer.from(r.result.data, 'base64'));
      console.log('shot ' + name);
      await ev(`closeModal({hard:true})`);
      await sleep(150);
    }
    await shot('daylight', 'plan-linkage-daylight.png', false);
    await shot('midnight', 'plan-linkage-midnight-linked.png', true);
    console.log('shots done');
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
