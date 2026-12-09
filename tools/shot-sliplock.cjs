/* 考勤记录 · 「已提交 / 已申请」锁定展示：截图核对（浅色 / 深色）
   用法：node tools/shot-sliplock.cjs [light|midnight]
   数据：复制真实 data 到临时目录，只在副本里把几条请假标成已提交、几条加班标成已申请，
   验证台账这两格是「可点的锁徽标」而不是随手可滚的下拉。不写真实库。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8857, CDP = 9392;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-slip-'));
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
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1100', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1584, height: 1100, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const info = await ev(`(async () => {
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const month = todayKey().slice(0, 7);
      /* 请假：前面几条确认成「已提交」，留一条待确认，用来看两种形态的对比 */
      const leaves = DATA.plans.filter(p => p.kind === 'leave' && p.date.slice(0, 7) === month);
      leaves.forEach((p, i) => { p.leaveRv = i < leaves.length - 1 ? 'yes' : 'pending'; });
      /* 加班：一条已申请（锁）、一条未申请（下拉） */
      const ots = DATA.plans.filter(p => p.date.slice(0, 7) === month && p.kind !== 'leave').slice(0, 2);
      ots.forEach((p, i) => { p.ot = true; p.otKind = p.otKind || 'workday'; p.otRv = i ? 'no' : 'yes'; });
      state.view = 'leave'; state.leaveTab = 'leave'; state.leaveMonth = month;
      state.leaveDim = 'list'; state.leaveKeyword = ''; state.leaveType = 'all'; state.leaveSlipFilter = 'all';
      render();
      await new Promise(r => setTimeout(r, 700));
      const cells = document.querySelectorAll('.leave-table [data-slip-cell]');
      const chip = document.querySelector('.leave-table .slip-lock');
      return { month: month, leaves: leaves.length, locked: cells.length,
        chip: chip ? chip.textContent.trim() : '', rows: document.querySelectorAll('.leave-table tbody tr').length };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    const outDir = path.join(ROOT, '.shots');
    fs.mkdirSync(outDir, { recursive: true });
    const shoot = async name => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(outDir, name + '-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
      console.log('shot → ' + out);
    };
    await shoot('sliplock-leave');

    /* 放大看锁徽标本体：锁图标有没有被裁、静止态尺寸是否正常 */
    const box = await ev(`(() => {
      const cell = document.querySelector('.leave-table [data-slip-cell]');
      if (!cell) return null;
      const r = cell.getBoundingClientRect();
      return { x: r.x - 6, y: r.y - 6, width: r.width + 12, height: r.height + 12 };
    })()`);
    if (box) {
      const crop = await send('Page.captureScreenshot', {
        format: 'png', clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 4 }
      });
      const out = path.join(outDir, 'sliplock-chip-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(crop.result.data, 'base64'));
      console.log('shot → ' + out);

      /* 悬停态：徽标右缘滑出一支铅笔，告诉人「这个能点」 */
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4, button: 'none' });
      await sleep(160);
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), button: 'none'
      });
      await sleep(300);
      const hover = await send('Page.captureScreenshot', {
        format: 'png', clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 4 }
      });
      const out2 = path.join(outDir, 'sliplock-chip-hover-' + THEME + '.png');
      fs.writeFileSync(out2, Buffer.from(hover.result.data, 'base64'));
      console.log('shot → ' + out2);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4, button: 'none' });

      /* 第一下点过之后：锁扣打开、徽标变琥珀色，下拉还没出来 —— 这是「已解锁待改」的中间态 */
      const unlockedBox = await ev(`(() => {
        const btn = document.querySelector('.leave-table [data-slip-cell] .slip-lock');
        if (!btn) return null;
        btn.click();
        const cell = btn.closest('[data-slip-cell]');
        const r = cell.getBoundingClientRect();
        return { x: r.x - 6, y: r.y - 6, width: Math.max(r.width, 120) + 12, height: r.height + 12,
          ok: cell.classList.contains('is-unlocked') };
      })()`);
      await sleep(200);
      if (unlockedBox && unlockedBox.ok) {
        const shot2 = await send('Page.captureScreenshot', {
          format: 'png',
          clip: { x: unlockedBox.x, y: unlockedBox.y, width: unlockedBox.width, height: unlockedBox.height, scale: 4 }
        });
        const out3 = path.join(outDir, 'sliplock-chip-unlocked-' + THEME + '.png');
        fs.writeFileSync(out3, Buffer.from(shot2.result.data, 'base64'));
        console.log('shot → ' + out3);
        /* 再看一眼整张台账：解锁那一格变琥珀色后，列宽有没有被撑歪 */
        await shoot('sliplock-unlocked-table');
      }
    }

    const otInfo = await ev(`(async () => {
      state.leaveTab = 'ot'; state.otApplyFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 600));
      return { locked: document.querySelectorAll('.leave-table [data-slip-cell]').length,
        chip: (document.querySelector('.leave-table .slip-lock') || {}).textContent };
    })()`);
    console.log(JSON.stringify(otInfo, null, 2));
    await shoot('sliplock-ot');
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
