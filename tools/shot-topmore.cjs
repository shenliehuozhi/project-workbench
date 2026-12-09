/* 顶栏 / 表格工具栏截图（开发自用）：确认「列显示」「导出」进了「更多」，推送到企微留在顶栏。
   用法：node tools/shot-topmore.cjs [theme=midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'midnight';
const OUT = path.join(os.tmpdir(), 'wb-shot-topmore');
const PORT = 8971, CDP = 8972;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-topmore-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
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
    const shot = async (name, clip) => {
      const opts = { format: 'png', captureBeyondViewport: false };
      if (clip) opts.clip = Object.assign({ scale: 1 }, clip);
      const r = await send('Page.captureScreenshot', opts);
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; }
    }, 'boot');
    await sleep(700);

    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      if (typeof setTodoSide === 'function' && typeof todoSideOpen === 'function' && todoSideOpen()) setTodoSide(false);
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      return 1;
    })()`);
    await sleep(500);
    console.log('TOPBAR', JSON.stringify(await ev(`Array.from(document.querySelectorAll('#topActions > *')).map(e => e.tagName === 'DETAILS' ? '更多' : (e.textContent || '').trim())`)));
    console.log('TOOLBAR', JSON.stringify(await ev(`Array.from(document.querySelectorAll('.week-toolbar-right > *')).map(e => (e.textContent || '').replace(/\\s+/g, ' ').trim())`)));
    console.log('MEASURE', JSON.stringify(await ev(`(() => {
      const bar = document.getElementById('topActions'), left = document.querySelector('.topbar-left');
      return { barW: Math.round(bar.getBoundingClientRect().width), barScroll: bar.scrollWidth,
        leftW: Math.round(left.getBoundingClientRect().width),
        h1: Math.round(document.querySelector('.topbar h1').getBoundingClientRect().width),
        h1Scroll: document.querySelector('.topbar h1').scrollWidth,
        items: Array.from(bar.children).map(c => Math.round(c.getBoundingClientRect().width)),
        innerW: window.innerWidth, docW: document.documentElement.clientWidth,
        barRight: Math.round(bar.getBoundingClientRect().right),
        lastRight: Math.round(bar.lastElementChild.getBoundingClientRect().right),
        bodyScroll: document.documentElement.scrollWidth,
        sidebar: Math.round((document.querySelector('.sidebar')||{getBoundingClientRect:()=>({width:0})}).getBoundingClientRect().width),
        topbar: (() => { const r = document.querySelector('.topbar').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; })(),
        barLeft: Math.round(bar.getBoundingClientRect().left) };
    })()`)));
    await shot('top-' + THEME, { x: 0, y: 0, width: 1440, height: 220 });

    await ev(`(() => { document.querySelector('#topMore > summary').click(); return 1; })()`);
    await sleep(400);
    await shot('top-' + THEME + '-more', { x: 0, y: 0, width: 1440, height: 620 });

    /* 顺手确认「列显示」里的勾选还能直接改表格：取消「客户名称」列，看表头是否跟着消失 */
    const chk = await ev(`(() => {
      const cb = document.querySelector('.top-more-col-list [data-plan-col="client"]');
      if (!cb) return 'no-checkbox';
      cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
      return { count: (document.getElementById('planColCount') || {}).textContent,
        hidden: document.querySelector('.week-table').classList.contains('wk-hide-client') };
    })()`);
    console.log('COLS', JSON.stringify(chk));

    /* 窄屏与桌面中间宽度：顶栏按钮多了一个「推送到企微」，确认没被挤爆 */
    for (const w of [1100, 430]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: 820, deviceScaleFactor: 1, mobile: w < 600 });
      await sleep(400);
      console.log('WIDTH', w, JSON.stringify(await ev(`(() => {
        const bar = document.getElementById('topActions');
        return { scrollW: bar.scrollWidth, clientW: bar.clientWidth, wrapH: Math.round(bar.getBoundingClientRect().height) };
      })()`)));
      await shot('top-width-' + w, { x: 0, y: 0, width: w, height: 200 });
    }
    await ev(`(() => { const d = document.getElementById('topMore'); if (d) d.setAttribute('open', ''); return 1; })()`);
    await sleep(400);
    console.log('MOREPANEL', JSON.stringify(await ev(`(() => {
      const d = document.getElementById('topMore'), p = d && d.querySelector('.top-more-panel');
      if (!p) return 'none';
      const r = p.getBoundingClientRect(), cs = getComputedStyle(p);
      return { open: d.hasAttribute('open'), pos: cs.position, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], vh: innerHeight };
    })()`)));
    await shot('top-width-430-more', { x: 0, y: 0, width: 430, height: 820 });
    await send('Emulation.clearDeviceMetricsOverride');
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    process.exit(0);
  }
})();
