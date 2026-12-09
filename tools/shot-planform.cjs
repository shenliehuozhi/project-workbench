/* 新增工作安排弹窗（两栏布局 + 加班开关）的截图，开发自用。
   用法：node tools/shot-planform.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8941, CDP = 9441;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-planform-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const opened = await ev(`(async () => {
      const proj = DATA.projects.find(p => p.status !== 'closed') || DATA.projects[0];
      openPlanModal(null, todayKey(), proj ? proj.id : '', 'morning', '');
      await new Promise(r => setTimeout(r, 500));
      const f = document.getElementById('formPlan');
      const cols = document.querySelector('#modal .pf-cols');
      const side = document.querySelector('#modal .pf-side');
      const main = document.querySelector('#modal .pf-main');
      const ot = f && f.querySelector('.ot-toggle-chip');
      return {
        form: !!f,
        cols: cols ? getComputedStyle(cols).gridTemplateColumns : '',
        mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
        sideW: side ? Math.round(side.getBoundingClientRect().width) : 0,
        otTrack: ot ? !!ot.querySelector('.ot-track') : false,
        otChecked: ot ? ot.querySelector('input').checked : null,
        titleH: f ? Math.round(f.querySelector('textarea[name="title"]').getBoundingClientRect().height) : 0
      };
    })()`);
    console.log('表单结构 →', JSON.stringify(opened));
    await sleep(300);
    await shot('planform-' + THEME);

    /* 打开加班开关，看开启态 */
    const otOn = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const chip = f.querySelector('.ot-toggle-chip');
      chip.querySelector('input').click();
      await new Promise(r => setTimeout(r, 300));
      return { on: chip.classList.contains('is-on'), bg: getComputedStyle(chip.querySelector('.ot-track')).backgroundColor };
    })()`);
    console.log('加班开关开启 →', JSON.stringify(otOn));
    await shot('planform-ot-' + THEME);
    /* 编辑态：排期表单只留工作内容，反馈三列已挪到工作反馈窗 */
    const editInfo = await ev(`(async () => {
      closeModal();
      const base = DATA.plans.find(x => !isLeave(x)) || DATA.plans[0];
      if (!base) return null;
      base.caseNote = '现场处理过程：主备心跳抖动，两端 MTU 统一为 9000 后恢复。';
      base.leftover = '还有一条证书更新待办没闭环。';
      base.note = '依赖客户窗口确认。';
      openPlanModal(base.id);
      await new Promise(r => setTimeout(r, 500));
      const f = document.getElementById('formPlan');
      const sn = f && f.querySelector('[data-plan-head3] .sub-note');
      return { form: !!f, hasFb: ['caseNote','leftover','note'].filter(n => !!f && !!f.elements[n]),
        hint: sn ? sn.textContent : '' };
    })()`);
    console.log('编辑态 →', JSON.stringify(editInfo));
    await sleep(300);
    await shot('planform-edit-' + THEME);
    console.log('已存图：planform-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
