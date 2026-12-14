/* 放大 + 双栏布局诊断：截图 + 打印关键节点的 computed style / 位置。
 * 临时库 + 独立端口，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8898, CDP = 9398;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mdlivezoom-'));
const DATA = path.join(TMP, 'data');
const SHOT = path.join(ROOT, '.shots', 'mdlive-zoom.png');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(path.dirname(SHOT), { recursive: true });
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
const base64 = (() => {
  // 兼容没有全局 WebSocket 的旧 Node：用 CDP 自带能力即可，这里用 Node 内置 fetch + ws 包若存在
  return null;
})();

(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1280,720', '--remote-debugging-port=' + CDP,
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot) && typeof MD !== 'undefined'`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      const ta = document.createElement('textarea');
      ta.id = 'liveTa'; ta.dataset.md = '1'; ta.dataset.mdProject = 'p1';
      ta.value = '## 现场记录\\n\\n- 第一项\\n- 第二项\\n\\n| 列一 | 列二 |\\n| --- | --- |\\n| A | B |';
      document.body.appendChild(ta);
      MD.mount(ta);
      const wrap = ta.closest('.md-edit');
      wrap.querySelector('[data-md-tab=split]').click();
      wrap.querySelector('[data-md-zoom]').click();
      return true;
    })()`);
    await sleep(400);

    const info = await ev(`(() => {
      const ta = document.getElementById('liveTa');
      const wrap = ta.closest('.md-edit');
      const cs = getComputedStyle(wrap);
      const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
      return {
        wrapClass: wrap.className,
        display: cs.display, direction: cs.flexDirection, wrap: cs.flexWrap,
        wrapBox: box(wrap),
        bar: box(wrap.querySelector('.md-bar')),
        projBar: box(wrap.querySelector('.md-proj-bar')),
        input: box(ta),
        preview: box(wrap.querySelector('.md-preview')),
        hint: box(wrap.querySelector('.md-hint')),
        zoomHold: box(document.querySelector('.md-zoom-hold'))
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    if (shot.result && shot.result.data) fs.writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));
    console.log('截图：' + SHOT);
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
