/* NGFW 许可详情：特性模块（中英文对照 + 各自到期）—— 截图核对
   用法：node tools/shot-licfeat.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8898, CDP = 9398;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-licfeat-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
/* 真实 NGFW 培训证书（明文 XML，19 项 feature），拷到可静态访问的目录里让页面自己 fetch */
const SRC = 'C:/Users/angelbeats/Documents/Qoder/2026-11-13/067915c2/xml/NF-6.0.3-nosecret-内部培训专用-21-19-P-0206-352517.xml';
const PUBLIC = path.join(ROOT, '.shots', '_lic');
fs.mkdirSync(PUBLIC, { recursive: true });
const LIC = path.join(PUBLIC, 'NF-6.0.3-nosecret.xml');
if (fs.existsSync(SRC)) fs.copyFileSync(SRC, LIC);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) {} await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
    try { fs.rmSync(PUBLIC, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    if (!fs.existsSync(SRC)) throw new Error('找不到 NGFW 证书样本：' + SRC);
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    const probe = await fetch('http://127.0.0.1:' + PORT + '/.shots/_lic/NF-6.0.3-nosecret.xml');
    if (!probe.ok) throw new Error('静态目录读不到证书样本：HTTP ' + probe.status);
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1100', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => { try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, '页面 boot', 60000);
    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    const ok = await ev(`(async () => {
      const text = await (await fetch('/.shots/_lic/NF-6.0.3-nosecret.xml')).text();
      const bytes = new TextEncoder().encode(text);
      const r = await LicParse.parseBytes(bytes, 'NF-6.0.3-nosecret-内部培训专用-21-19-P-0206-352517.xml');
      if (!r.ok) return '解析失败：' + r.error;
      const pm = LicParse.toMeta(r);
      const id = 'licnf1';
      await licPut(id, new File([bytes], 'NF-6.0.3-nosecret.xml', { type: 'text/xml' }));
      pendingLic = [{ id: id, name: 'NF-6.0.3-nosecret-内部培训专用-21-19-P-0206-352517.xml',
        size: bytes.length, type: 'text/xml', kind: 'lic', startAt: pm.beginAt, expireAt: pm.expireAt,
        note: licNoteOf(pm), uploadedAt: Date.now(), parsed: pm }];
      openLicDetail('', id);
      return 'ok ' + pm.features.length;
    })()`);
    console.log('解析并打开详情：' + ok);
    await waitFor(async () => { try { return await ev(`!!document.getElementById('licFeat')`); } catch (e) { return false; } }, '特性模块渲染', 30000);
    await sleep(250);

    const shotEl = async (name, sel) => {
      const r = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.left + window.scrollX), y: Math.round(b.top + window.scrollY),
          w: Math.round(b.width), h: Math.round(b.height) };
      })()`);
      if (!r) { console.log('跳过（没有元素）：' + name); return; }
      const res = await send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true,
        clip: { x: r.x - 10, y: r.y - 10, width: r.w + 20, height: r.h + 20, scale: 1 }
      });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(res.result.data, 'base64'));
      console.log('已存图：' + name + '.png  (' + r.w + '×' + r.h + ')');
    };
    await shotEl('lic-feat-' + THEME, '.modal');
    /* 滚到底：看特性 + 与设备核对 + 原始内容 */
    await ev(`(() => { const m = document.getElementById('modal'); m.scrollTop = m.scrollHeight; return true; })()`);
    await sleep(250);
    await shotEl('lic-feat-bottom-' + THEME, '.modal');

    /* ICEYE（NIDPS）：型号取 <product model="ips">，模块来自 <service><function> */
    const ICEYE = [
      '<?xml version="1.0" encoding="utf-8" ?>',
      '<license type="try" id="394903" version="5.6.11">',
      '  <product type="ICEYE" model="ips"/>  <expiration begin="20241223" end="20261222" />',
      '  <user name="试用证书6725567" />',
      '  <hashes count="1"><hash value="32C0-59B7-2892-F39F" /></hashes>',
      '  <serial value="32C0-59B7-2892-F39F"/>',
      '  <private><config type="engine" mode="all" nic="4" model="ips" language="zh_CN" libversion="CN" /></private>',
      '  <pubservice><nti key="d2fa399c"/><tac key="e37b846d"/></pubservice>',
      '  <service>',
      '    <function id="1" enabled="true" begin_time="20241223" end_time="20261222" name="application_management" />',
      '    <function id="2" enabled="true" begin_time="20241223" end_time="20261222" name="reputation_lib" />',
      '    <function id="3" enabled="true" begin_time="20241223" end_time="20261222" name="url_category" />',
      '    <function id="4" enabled="true" begin_time="20241223" end_time="20261222" name="antivirus" />',
      '    <function id="5" enabled="true" begin_time="20241223" end_time="20261222" name="tac_cloud" />',
      '    <function id="6" enabled="true" begin_time="20241223" end_time="20261222" name="nti" />',
      '    <function id="7" enabled="true" begin_time="20241223" end_time="20261222" name="idps" />',
      '    <function id="8" enabled="false" begin_time="" end_time="" name="av_stream" />',
      '    <function id="9" enabled="false" begin_time="" end_time="" name="ssl" trial="false"/>',
      '  </service>',
      '</license>'
    ].join('\n');
    const iceye = await ev(`(async () => {
      closeModal(true);
      const bytes = new TextEncoder().encode(${JSON.stringify(ICEYE)});
      const r = await LicParse.parseBytes(bytes, 'eoi.agent.lic');
      if (!r.ok) return '解析失败：' + r.error;
      const pm = LicParse.toMeta(r);
      const id = 'liciceye1';
      await licPut(id, new File([bytes], 'eoi.agent.lic', { type: 'text/xml' }));
      pendingLic = [{ id: id, name: 'eoi.agent.lic', size: bytes.length, type: 'text/xml', kind: 'lic',
        startAt: pm.beginAt, expireAt: pm.expireAt, note: licNoteOf(pm), uploadedAt: Date.now(), parsed: pm }];
      openLicDetail('', id);
      return 'ok ' + pm.features.length + ' / ' + pm.model + ' / ' + pm.modelLabel;
    })()`);
    console.log('ICEYE 解析并打开详情：' + iceye);
    await waitFor(async () => { try { return await ev(`!!document.getElementById('licFeat')`); } catch (e) { return false; } }, 'ICEYE 特性渲染', 30000);
    await ev(`(() => { const m = document.getElementById('modal'); m.scrollTop = 0; return true; })()`);
    await sleep(250);
    await shotEl('lic-iceye-' + THEME, '.modal');
    await ev(`(() => { const m = document.getElementById('modal'); m.scrollTop = m.scrollHeight; return true; })()`);
    await sleep(250);
    await shotEl('lic-iceye-bottom-' + THEME, '.modal');
  } catch (e) {
    console.error('截图失败：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
