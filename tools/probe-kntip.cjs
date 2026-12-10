/* 知识库页 .md 同步条尺寸探针：node tools/probe-kntip.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8933, CDP = 9433;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-kntip-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const info = await ev(`(async () => {
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true, assets: [], accounts: []
      }));
      state.view = 'knowledge'; render();
      await new Promise(r => setTimeout(r, 1000));
      const tip = document.getElementById('knMdTip');
      const svgs = [...document.querySelectorAll('.kn-md-tip svg')].map(s => {
        const b = s.getBoundingClientRect();
        const cs = getComputedStyle(s);
        return { w: Math.round(b.width), h: Math.round(b.height), cssW: cs.width, cssH: cs.height };
      });
      const tb = tip.getBoundingClientRect();
      return { tipH: Math.round(tb.height), tipW: Math.round(tb.width), svgs, tipText: tip.textContent.slice(0, 80) };
    })()`);
    console.log(JSON.stringify(info, null, 2));
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'probe-kntip.png'), Buffer.from(r.result.data, 'base64'));
    console.log('截图：.shots/probe-kntip.png');

    /* 全局体检：切几个主视图，看有没有别的 SVG 仍被撑大 */
    const views = ['dashboard', 'calendar', 'projects', 'issues', 'ops', 'knowledge', 'resources', 'expense', 'files', 'assets', 'people', 'data'];
    for (const v of views) {
      const bad = await ev(`(async () => {
        state.view = ${JSON.stringify(v)}; render();
        await new Promise(r => setTimeout(r, 500));
        return [...document.querySelectorAll('svg')].map(s => {
          const b = s.getBoundingClientRect();
          return { w: Math.round(b.width), h: Math.round(b.height), parent: s.parentElement ? s.parentElement.className : '' };
        }).filter(x => x.w > 60 || x.h > 60);
      })()`);
      console.log(v + ' 超尺寸 SVG：' + (bad.length ? JSON.stringify(bad) : '无'));
    }

  } catch (e) {
    console.error('失败：' + e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
