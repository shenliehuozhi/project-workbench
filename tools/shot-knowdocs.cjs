/* 知识库文档截图：node tools/shot-knowdocs.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8922, CDP = 9422;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-knowdocs-'));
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

    const ids = await ev(`(async () => {
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true, assets: [], accounts: []
      }));
      state.view = 'knowledge'; render();
      openKnowledgeForm();
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formKnowledge');
      f.querySelector('[name="title"]').value = 'ADS 部署手册';
      f.querySelector('[name="summary"]').value = '现场部署与割接的标准步骤';
      const pj = f.querySelector('[name="projectId"]');
      pj.value = 'pa'; pj.dispatchEvent(new Event('change', { bubbles: true }));
      f.querySelector('[name="body"]').value = '## 适用范围\\nADS 系列设备现场部署。\\n\\n## 关键步骤\\n1. 准备账户\\n2. 验证连通';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      const kid = DATA.knowledge[0].id;
      const put = async (name, bytes, type) => {
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], name, { type: type || '' }));
        const input = document.createElement('input');
        input.type = 'file'; input.multiple = true; input.files = dt.files;
        input.dataset.attType = 'knowledge'; input.dataset.attId = kid;
        await handleAttUpload(input);
        await new Promise(r => setTimeout(r, 320));
      };
      await put('部署手册.md', '# ADS 部署\\n\\n## 准备账户\\n先建 admin 账号。\\n\\n## 验证\\n用 ping 检查连通。', 'text/markdown');
      await put('现场记录.txt', '2026-12-04 现场记录\\n设备 26-35-GF-0006 正常。', 'text/plain');
      /* 用工作台自己的 Word 导出器造一份真实 docx（带样式、页脚、表格），才能看出页面级预览的真实效果 */
      const docMd = ['# 割接步骤', '', '第一步：**备份配置**', '', '第二步：切换流量', '',
        '| 设备 | 状态 |', '| --- | --- |', '| 26-35-GF-0006 | 正常 |'].join('\\n');
      await put('割接方案.docx', DocExport.docx(docMd, { title: '割接方案' }),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      await put('旧版说明.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'application/msword');
      const box = document.querySelector('#modal [data-att-box]');
      if (box) box.scrollIntoView({ block: 'center' });
      return { kid, md: DATA.attachments.find(a => /\.md$/.test(a.name)).id,
        docx: DATA.attachments.find(a => /\.docx$/.test(a.name)).id };
    })()`);
    console.log('上传完成：' + JSON.stringify(ids));
    await sleep(350);
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knowdocs-detail-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    const md = await ev(`(async () => {
      await attPreview(${JSON.stringify(ids.md)});
      await new Promise(r => setTimeout(r, 500));
      const s = document.getElementById('attPvStage');
      return { h2: s.querySelectorAll('h2').length, text: s.textContent.slice(0, 60) };
    })()`);
    console.log('md 预览：' + JSON.stringify(md));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knowdocs-md-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));

    const docx = await ev(`(async () => {
      closeModal(); await new Promise(r => setTimeout(r, 250));
      await attPreview(${JSON.stringify(ids.docx)});
      await new Promise(r => setTimeout(r, 600));
      const s = document.getElementById('attPvStage');
      const nat = s.querySelector('.att-pv-docx-native');
      return { text: s.textContent.slice(0, 90), fail: s.textContent.indexOf('解析失败') >= 0,
        h1: s.querySelectorAll('h1').length, strong: s.querySelectorAll('strong').length,
        tables: s.querySelectorAll('table').length,
        nativePages: s.querySelectorAll('.att-pv-docx-native .docx-wrapper > section.docx').length,
        nativeText: nat ? nat.textContent.slice(0, 70) : '' };
    })()`);
    console.log('docx 预览：' + JSON.stringify(docx));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'knowdocs-docx-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log('已存图：knowdocs-*-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
