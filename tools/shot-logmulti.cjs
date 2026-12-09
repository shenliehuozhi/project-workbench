/* 问题 / 待办「涉及设备」多选截图：node tools/shot-logmulti.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8916, CDP = 9416;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-logmulti-'));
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
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const dev = (id, sn, model) => ({ id, projectId: 'pa', sn, model, category: 'ADS',
        ip: '', stage: 'warranty', stageLog: [], licenses: [] });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '广州农村商业银行股份有限公司 · 2026广州农商行ads采购项目', code: '433973', status: 'active',
          client: Object.assign({ company: '广州农村商业银行股份有限公司' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [dev('d1', '26-35-GF-0006', 'ADS-NXS-HFC6000'), dev('d2', '26-35-GF-0056', 'ADS-NXS-HFC6000'),
          dev('d3', '26-35-GF-0057', 'ADS-NXS-HFC6000'), dev('d4', '26-38-00-1640', 'UTSNXI-VM100C')],
        accounts: []
      }));
      state.view = 'issues'; render();
      closeModal(); openLogModal(null, todayKey(), 'todo', '');
      const f = document.getElementById('formLogEdit');
      f.querySelector('[name="title"]').value = '12月4日DDOS变更';
      return true;
    })()`);
    await sleep(400);

    const opened = await ev(`(async () => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      sel.parentElement.querySelector('[data-ui-trigger]').click();
      await new Promise(r => setTimeout(r, 260));
      return { multi: sel.multiple, panel: !document.getElementById('uiSelectPanel').hidden,
        hint: document.getElementById('uiSelectHint').textContent,
        opts: document.querySelectorAll('#uiSelectList .ui-select-opt').length };
    })()`);
    console.log('打开下拉：' + JSON.stringify(opened));
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'logmulti-open-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    const picked = await ev(`(async () => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      for (const i of [0, 1]) {
        document.querySelectorAll('#uiSelectList .ui-select-opt')[i].click();
        await new Promise(r => setTimeout(r, 160));
      }
      return { open: !document.getElementById('uiSelectPanel').hidden,
        checked: Array.from(sel.selectedOptions).map(o => o.value),
        chips: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length,
        text: sel.parentElement.querySelector('.ui-select-text').textContent };
    })()`);
    console.log('连勾两台：' + JSON.stringify(picked));
    const geo = await ev(`(() => {
      const p = document.getElementById('uiSelectPanel');
      const rect = e => { const r = e.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; };
      return { panel: rect(p), picked: rect(document.getElementById('uiSelectPicked')),
        search: rect(document.getElementById('uiSelectSearchWrap')),
        list: rect(document.getElementById('uiSelectList')),
        max: p.style.maxHeight, scroll: p.scrollTop };
    })()`);
    console.log('浮层几何：' + JSON.stringify(geo));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'logmulti-picked-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    const saved = await ev(`(async () => {
      document.getElementById('uiSelectPanel').hidden = true;
      document.getElementById('formLogEdit').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 900));
      const l = DATA.logs[DATA.logs.length - 1];
      openIssueModal(l.id);
      await new Promise(r => setTimeout(r, 300));
      const row = Array.from(document.querySelectorAll('.issue-meta-item')).find(x => /涉及设备/.test(x.textContent || ''));
      return { ids: l.assetIds, chips: row ? row.querySelectorAll('.ent-chip').length : 0 };
    })()`);
    console.log('保存后：' + JSON.stringify(saved));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'logmulti-detail-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：logmulti-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
