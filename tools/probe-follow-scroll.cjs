/* 量测：点「跟进」打开长详情后，输入框到底落在哪里（是否在一屏内、离视口中心多远）。
   用法：node tools/probe-follow-scroll.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8999, CDP = 9000;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probefollow-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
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
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, 'server');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,900', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', evt => {
      const m = JSON.parse(evt.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);

    /* 造一条很长的记录：一轮跟进带两张图 + 多段文字，撑到比一屏还高 */
    await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id;
      const now = Date.now();
      const ups = [];
      for (let i = 1; i <= 4; i++) ups.push({ at: now - i * 86400000, status: 'doing', author: '我',
        text: '第 ' + i + ' 轮：已跟客户沟通，近期 SP 版本是 F02SP02，可能在明年 1-2 月发布解决问题，暂无意见。' +
              '本轮还核对了一遍节点告警抑制策略的下发状态，逐个比对配置，记录如下：\\n\\n' +
              Array.from({ length: 6 }, (_, j) => '- 节点 ' + (j + 1) + ' 策略未生效，版本 ' + (j % 2 ? 'F02SP01' : 'F02SP02')).join('\\n'),
        next: '需要跟进 SP 发布情况，督促产品经理出包，1 月中旬开始需要开始询问相关进度，截止 1 月 31 日' });
      DATA.logs = [{ id: 'long-issue', projectId: pid, date: todayKey(), kind: 'issue', status: 'doing',
        title: '广州期货交易所弱口令误报', detail: '弱口令误报的问题（auth字段，客户参数是isSelfAuth 被认为密码字段）',
        owner: '', ownerId: '', planIds: [], nextAction: '等 SP 版本', createdAt: now - 5 * 86400000,
        resolvedAt: null, updates: ups }];
      await save();
      state.view = 'issues'; state.issueTab = 'todo'; render();
    })()`);
    await sleep(400);

    const probe = async (follow) => await ev(`(async () => {
      closeModal();
      openIssueModal('long-issue', ${follow ? '{ follow: true }' : '{}'});
      await new Promise(r => setTimeout(r, 420));
      const m = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      const ta = f && f.querySelector('textarea[name="text"]');
      const uFormBtn = () => f && f.querySelector('button[type="submit"]');
      const ed = ta && (ta.closest('.md-edit') || ta);
      const box = el => { const b = el.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height) }; };
      const mb = m.getBoundingClientRect();
      return {
        scrollTop: Math.round(m.scrollTop),
        modal: box(m), form: f ? box(f) : null, editor: ed ? box(ed) : null, ta: ta ? box(ta) : null,
        focused: !!ta && document.activeElement === ta,
        taInView: !!ta && ta.getBoundingClientRect().top >= mb.top && ta.getBoundingClientRect().bottom <= mb.bottom,
        btn: (() => { const e = uFormBtn(); if (!e) return null; const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom) }; })(),
        btnInView: (() => { const e = uFormBtn(); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= mb.top + 24 && r.bottom <= mb.bottom - 50; })(),
        taCenterDelta: ta ? Math.round((ta.getBoundingClientRect().top + ta.getBoundingClientRect().bottom) / 2 - (mb.top + mb.bottom) / 2) : null
      };
    })()`);

    /* 模拟时间线截图懒加载：打开后在上方塞进 520px 的图，看对位会不会被顶掉 */
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    const late = await ev(`(async () => {
      closeModal();
      openIssueModal('long-issue', { follow: true });
      await new Promise(r => setTimeout(r, 300));
      const m = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      const ta = f.querySelector('textarea[name="text"]');
      const before = Math.round(ta.getBoundingClientRect().top);
      const holder = document.createElement('div');
      holder.style.height = '520px';
      holder.style.background = '#ccc';
      m.querySelector('.modal-body').insertBefore(holder, f.closest('.divider') || f);
      const pushed = Math.round(ta.getBoundingClientRect().top);
      await new Promise(r => setTimeout(r, 700));      // 等对位定时器跑
      const mb = m.getBoundingClientRect();
      const tb = ta.getBoundingClientRect();
      return { before, pushed, after: Math.round(tb.top),
        inView: tb.top >= mb.top && tb.bottom <= mb.bottom };
    })()`);
    console.log('late-image ' + JSON.stringify(late));

    /* 用户自己滚了一下，就不再自动对位（别跟人抢） */
    const userScroll = await ev(`(async () => {
      closeModal();
      openIssueModal('long-issue', { follow: true });
      await new Promise(r => setTimeout(r, 250));
      const m = document.getElementById('modal');
      m.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true }));
      m.scrollTop -= 300;
      const mine = Math.round(m.scrollTop);
      const holder = document.createElement('div');
      holder.style.height = '520px';
      m.querySelector('.modal-body').insertBefore(holder, document.getElementById('formLogUpdate'));
      await new Promise(r => setTimeout(r, 700));
      return { mine, after: Math.round(m.scrollTop), kept: Math.abs(m.scrollTop - mine) < 2 };
    })()`);
    console.log('user-scroll ' + JSON.stringify(userScroll));

    for (const h of [900, 800, 700]) {
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      console.log('H=' + h + ' follow ' + JSON.stringify(await probe(true)));
      if (h === 800) {
        const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
        fs.writeFileSync(path.join(ROOT, '.shots', 'follow-scroll-800.png'), Buffer.from(r.data, 'base64'));
        console.log('saved .shots/follow-scroll-800.png');
      }
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    console.log('read   ' + JSON.stringify(await probe(false)));
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
