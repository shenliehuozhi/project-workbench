/* 知识「涉及设备」多选：点一项勾一台、面板不关、顶部列已选 chips
   用法：node tools/shot-knmulti.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8915, CDP = 9415;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-knmulti-'));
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
      const dev = (id, sn, model, ip) => ({ id: id, projectId: 'pa', sn: sn, model: model, category: 'ADS',
        ip: ip, stage: 'warranty', stageLog: [], licenses: [] });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '广州农村商业银行股份有限公司 · 2026广州农商行ads采购项目', code: '433973', status: 'active',
          client: Object.assign({ company: '广州农村商业银行股份有限公司' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          dev('d1', '26-35-GF-0006', 'ADS-NXS-HFC6000', '100.95.184.3'),
          dev('d2', '26-35-GF-0056', 'ADS-NXS-HFC6000', '100.95.184.4'),
          dev('d3', '26-35-GF-0057', 'ADS-NXS-HFC6000', '100.95.184.5'),
          dev('d4', '26-38-00-1640', 'UTSNXI-VM100C', '172.19.2.19')
        ],
        accounts: []
      }));
      state.view = 'knowledge'; render();
      openKnowledgeForm(null, { title: '设备面板图', category: 'doc', projectId: 'pa', tags: ['HA', '割接', '会话同步'] });
      return true;
    })()`);
    await sleep(500);

    /* 打开涉及设备下拉 */
    const opened = await ev(`(async () => {
      const sel = document.querySelector('#formKnowledge select[name="assetIds"]');
      const btn = sel.parentElement.querySelector('[data-ui-trigger]');
      btn.click();
      await new Promise(r => setTimeout(r, 320));
      return {
        multi: sel.multiple,
        panel: !document.getElementById('uiSelectPanel').hidden,
        hint: document.getElementById('uiSelectHint').textContent,
        count: document.getElementById('uiSelectCount').textContent.trim(),
        opts: document.querySelectorAll('#uiSelectList .ui-select-opt').length
      };
    })()`);
    console.log('打开下拉：' + JSON.stringify(opened));
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knmulti-open-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    /* 连点两台：面板应保持打开，chips 出现两条 */
    const picked = await ev(`(async () => {
      const sel = document.querySelector('#formKnowledge select[name="assetIds"]');
      const clickOpt = async i => {
        document.querySelectorAll('#uiSelectList .ui-select-opt')[i].click();
        await new Promise(r => setTimeout(r, 160));
      };
      await clickOpt(0);
      const after1 = {
        stillOpen: !document.getElementById('uiSelectPanel').hidden,
        picked: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length
      };
      await clickOpt(1);
      return {
        after1,
        stillOpen: !document.getElementById('uiSelectPanel').hidden,
        picked: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length,
        count: document.getElementById('uiSelectCount').textContent.trim(),
        btnText: sel.parentElement.querySelector('.ui-select-text').textContent
      };
    })()`);
    console.log('连点两台：' + JSON.stringify(picked));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knmulti-picked-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    /* 保存 → 详情应显示两台设备 */
    const saved = await ev(`(async () => {
      document.getElementById('uiSelectPanel').hidden = true;
      const f = document.getElementById('formKnowledge');
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 900));
      const k = DATA.knowledge[DATA.knowledge.length - 1];
      return {
        assetIds: k ? k.assetIds : null, assetId: k ? k.assetId : null,
        detailOpen: !document.getElementById('modalLayer').hidden,
        chips: document.querySelectorAll('#modal .info-grid .link-row .ent-chip').length,
        cardText: (document.querySelector('.kn-card .kn-foot') || {}).textContent || ''
      };
    })()`);
    console.log('保存后：' + JSON.stringify(saved));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knmulti-detail-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：knmulti-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
