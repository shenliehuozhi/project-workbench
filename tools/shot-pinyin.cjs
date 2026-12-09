/* 拼音检索 · 截图核对（浅色 / 深色）
   用法：node tools/shot-pinyin.cjs [light|midnight]
   数据：复制真实 data 到临时目录，只加一个中文项目、不改业务记录。
   截两张：实施人员里打 xzj 的下拉、人员档案里打 qrd 的列表。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8859, CDP = 9394;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-py-'));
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
      '--no-default-browser-check', '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    const base = 'http://127.0.0.1:' + PORT + '/';
    await send('Page.navigate', { url: base });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    const OUT = path.join(ROOT, '.shots');
    fs.mkdirSync(OUT, { recursive: true });
    const shotBox = async (name, sel, pad) => {
      const box = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.max(0, r.x - ${pad || 8}), y: Math.max(0, r.y - ${pad || 8}),
          width: Math.min(r.width + ${(pad || 8) * 2}, 1400), height: Math.min(r.height + ${(pad || 8) * 2}, 980) };
      })()`);
      if (!box) { console.log('跳过（找不到 ' + sel + '）'); return; }
      const s = await send('Page.captureScreenshot', { format: 'png', clip: Object.assign({ scale: 1 }, box) });
      const out = path.join(OUT, name + '-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      console.log('shot → ' + out);
    };
    const shotPage = async name => {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(OUT, name + '-' + THEME + '.png');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      console.log('shot → ' + out);
    };

    const info = await ev(`(async () => {
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const mk = (id, name, extra) => Object.assign({
        id: id, name: name, type: 'internal', status: 'active', code: '', department: '交付一部',
        role: '实施工程师', phone: '', email: '', note: ''
      }, extra || {});
      const add = p => { if (!DATA.people.some(x => x.id === p.id)) DATA.people.push(p); };
      add(mk('shot-py1', '徐子君', { code: 'E1001', department: '交付一部' }));
      add(mk('shot-py2', '秦如东', { code: 'E1002', department: '交付二部' }));
      add(mk('shot-py3', '单田芳', { code: 'E1003', department: '交付二部' }));
      if (!DATA.projects.some(x => x.id === 'shot-proj')) {
        const copy = JSON.parse(JSON.stringify(DATA.projects[0] || {}));
        copy.id = 'shot-proj'; copy.name = '广州农商行 ads 采购项目'; copy.code = 'GZ-ADS';
        copy.client = { company: '广州农商行', contact: '' };
        DATA.projects.push(copy);
      }
      save();
      openPlanModal('', todayKey(), '', 'allday', '');
      await new Promise(r => setTimeout(r, 400));
      const i = document.querySelector('[data-person-search]');
      i.value = 'xzj';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const rows = Array.from(document.querySelectorAll('[data-person-row]')).filter(r => r.offsetParent !== null).length;
      return { rows: rows, value: i.value, ph: i.placeholder };
    })()`);
    console.log(JSON.stringify(info, null, 2));
    await shotBox('pinyin-person-xzj', '.modal', 10);
    await shotPage('pinyin-modal-page');

    /* 人员档案：qrd → 秦如东 */
    const ppl = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personKeyword = 'qrd'; render();
      await new Promise(r => setTimeout(r, 350));
      const i = document.getElementById('peopleSearch');
      return { kw: (i || {}).value, names: filteredPeople().map(p => p.name) };
    })()`);
    console.log(JSON.stringify(ppl));
    await shotPage('pinyin-people-qrd');
    await shotBox('pinyin-people-table', '.person-table, .card table', 8);

    await ev(`DB.flush()`);
  } catch (e) {
    console.log('中断：' + (e && e.message));
  } finally {
    cleanup();
  }
})();
