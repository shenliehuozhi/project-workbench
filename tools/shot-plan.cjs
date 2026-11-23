/* 工作安排表格截图（开发自用）：无头 Chrome + 独立端口，用现成的种子数据目录。
   用法：node tools/shot-plan.cjs <dataDir> <outDir> [theme=midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.argv[2];
const OUT = process.argv[3] || path.join(ROOT, '.shots');
const THEME = process.argv[4] || 'midnight';
const PORT = 8961, CDP = 8962;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(OUT, 'chrome'),
      '--window-size=1600,900', 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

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
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; }
    }, 'boot');
    await sleep(600);

    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      return document.querySelectorAll('.week-table tbody tr').length;
    })()`);
    await sleep(500);
    console.log('rows', await ev(`document.querySelectorAll('.week-table tbody tr').length`));
    await shot('plan-' + THEME);

    /* 顺带把月表 / 周历也拍一张，确认换色后没在别的视图翻车 */
    for (const cfg of [{ range: 'month', mode: 'table' }, { range: 'week', mode: 'calendar' }, { range: 'month', mode: 'calendar' }]) {
      await ev(`(() => { state.planRange = ${JSON.stringify(cfg.range)}; state.weekView = ${JSON.stringify(cfg.mode)}; render(); })()`);
      await sleep(400);
      await shot('plan-' + THEME + '-' + cfg.range + '-' + cfg.mode);
    }

    /* 工作反馈弹窗（表格里点「反馈」那一列进来），确认深色下没有白底药丸 */
    const opened = await ev(`(() => {
      state.planRange = 'week'; state.weekView = 'table'; render();
      const b = document.querySelector('.week-table .wk-fb-btn');
      if (b) b.click();
      return !!b;
    })()`);
    if (opened) {
      await sleep(600);
      await shot('plan-' + THEME + '-feedback');
      await ev(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1; })()`);
      await sleep(300);
    }

    /* 顺便统计一遍表格里所有「亮底」元素，方便定位深色下的白块 */
    const light = await ev(`(() => {
      const parse = s => { const n = s.slice(s.indexOf('(')+1, s.indexOf(')')).split(/[^0-9.]+/).filter(Boolean).slice(0,4).map(Number);
        return s.trim().indexOf('color') === 0 ? n.map(v => v*255) : n; };
      const cand = Array.from(document.querySelectorAll('.week-table *'));
      const bad = [];
      const seen = new Set();
      for (const el of cand) {
        const cs = getComputedStyle(el);
        const a = parse(cs.backgroundColor);
        if (!a || a.length < 3) continue;
        const alpha = a.length > 3 ? a[3] : 1;
        if (alpha < 0.05) continue;
        const lum = (0.2126*a[0] + 0.7152*a[1] + 0.0722*a[2]);
        if (lum < 120) continue;
        const key = cs.backgroundColor + '|' + el.className;
        if (seen.has(key)) continue; seen.add(key);
        bad.push({ cls: String(el.className).slice(0,60), tag: el.tagName, bg: cs.backgroundColor, color: cs.color });
      }
      return bad.slice(0, 40);
    })()`);
    console.log(JSON.stringify(light, null, 1));
    const cal = await ev(`(() => {
      const cs = getComputedStyle(document.documentElement);
      const evEl = document.querySelector('.wcal-ev, .mcal-ev');
      return { fill: cs.getPropertyValue('--cal-fill').trim(), base: cs.getPropertyValue('--cal-base').trim(),
        bg: evEl ? getComputedStyle(evEl).backgroundColor : '', color: evEl ? getComputedStyle(evEl).color : '' };
    })()`);
    console.log('CAL', JSON.stringify(cal));
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    process.exit(0);
  }
})();
