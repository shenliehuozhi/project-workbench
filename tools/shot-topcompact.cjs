/* 顶栏紧凑化 / 常驻返回入口：截图核对（浅色 / 深色）
   用法：node tools/shot-topcompact.cjs [YYYY-MM] [light|midnight] [calendar|leave|review] [视角] [more|hover]
   第 6 个参数：more = 展开「更多」下拉；hover = 把鼠标悬停在「当前范围」那张可点卡片上。
   数据：把真实 data 复制到临时目录跑，不写真实库。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const MONTH = process.argv[2] || '2026-10';
const THEME = process.argv[3] || 'light';
const VIEW = process.argv[4] || 'calendar';
const DIM = process.argv[5] || '';
const EXTRA = process.argv[6] || '';
const OPEN_MORE = EXTRA === 'more';
const HOVER_CARD = EXTRA === 'hover';
const PORT = 8851, CDP = 9386;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-dq-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const info = await ev(`(async () => {
      const me = (DATA.people.find(p => /徐子君/.test(p.name)) || DATA.people[0]).id;
      localStorage.setItem('pwb_me_v1', me);
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      state.view = ${JSON.stringify(VIEW)}; state.weekView = 'table'; state.planRange = 'week';
      if (${JSON.stringify(DIM)}) state.reviewDim = ${JSON.stringify(DIM)};
      render();
      await new Promise(r => setTimeout(r, 700));
      const acts = document.querySelector('#topActions');
      const btns = Array.from(acts.querySelectorAll(':scope > .btn, :scope > .top-more'));
      return { width: Math.round(acts.getBoundingClientRect().width),
        btns: btns.map(b => ({ text: b.textContent.trim().slice(0, 18), w: Math.round(b.getBoundingClientRect().width) })),
        titleW: Math.round(document.querySelector('.topbar-left').getBoundingClientRect().width) };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    /* 展开「更多」：核对菜单里剩下的项（视角切换已从顶栏移除，这里应该只剩导出 / 账号） */
    let moreText = '';
    if (OPEN_MORE) {
      moreText = await ev(`(async () => {
        const d = document.getElementById('topMore');
        if (!d) return '没有更多菜单';
        d.open = true;
        await new Promise(r => setTimeout(r, 400));
        const panel = d.querySelector('.top-more-panel');
        return panel ? panel.textContent.replace(/\\s+/g, ' ').trim() : '';
      })()`);
      console.log('more → ' + moreText);
    }

    /* 悬停在「当前范围」那张可点卡片上：核对 hover 反馈（边框变蓝、微阴影、图标下沉） */
    if (HOVER_CARD) {
      const box = await ev(`(() => {
        const el = document.querySelector('.stat-card.is-click');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      if (box) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
        await sleep(350);
        console.log('hover → ' + JSON.stringify(box));
      }
    }

    /* on:<筛选值> —— 先点那张 KPI 卡再截图，核对「点击切换筛选」后的清单与高亮 */
    if (EXTRA.startsWith('on:')) {
      const val = EXTRA.slice(3);
      const hit = await ev(`(async () => {
        const el = document.querySelector('.stat-card[data-value="' + ${JSON.stringify(val)} + '"]');
        if (!el) return { ok: false };
        el.click();
        await new Promise(r => setTimeout(r, 500));
        return { ok: true, filter: state.reviewFilter,
          on: Array.from(document.querySelectorAll('.stat-card.is-on')).map(c => c.dataset.value),
          rows: document.querySelectorAll('.review-table tbody tr').length };
      })()`);
      console.log('click → ' + JSON.stringify(hit));
    }

    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(ROOT, '.shots', 'topcompact-' + VIEW + (DIM ? '-' + DIM : '') + '-' + THEME +
      (EXTRA ? '-' + EXTRA : '') + '.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('shot → ' + out);
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
