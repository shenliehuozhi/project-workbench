/* 文件中心「全量归集 + 来源标注」截图（开发自用）
   用法：node tools/shot-fcsrc.cjs [theme] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '.shots');
const THEME = process.argv[2] || 'daylight';
const PORT = 8909, CDP = 8910;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fcsrcshot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
}
let srv, chrome, ws, seq = 0; const pending = new Map();
function send(m, p) { return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p || {} })); }); }
(async () => {
  srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore' });
  await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/api/health')).ok; } catch (e) { return false; } }, 'srv');
  chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=1440,1200', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
  await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, 'chrome');
  const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent('http://127.0.0.1:' + PORT + '/'), { method: 'PUT' })).json();
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
  const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
  await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length && document.body.dataset.boot`), 'boot', 60000);
  await ev(`(async () => {
    const p = DATA.projects[0];
    const as = DATA.assets.find(x => x.projectId === p.id) || DATA.assets[0];
    if (as) as.projectId = p.id;
    const lg = DATA.logs[0]; if (lg) lg.projectId = p.id;
    const pl = DATA.plans[0]; if (pl) pl.projectId = p.id;
    const kn = DATA.knowledge[0]; if (kn) kn.projectId = p.id;
    const mk = (id, name, kind, links) => DATA.attachments.push({ id, name, size: 210000, type: '', kind,
      note: '', uploadedAt: Date.now() - 3600000, demo: true, links });
    if (as) mk('shot-src-a', 'F5000-C_割接前配置备份.cfg', 'config', [{ type: 'asset', id: as.id }]);
    if (lg) mk('shot-src-l', '割接后访问超时_排查记录.pdf', 'pdf', [{ type: 'log', id: lg.id }]);
    if (pl) mk('shot-src-p', '星海出口割接实施方案.xlsx', 'doc', [{ type: 'plan', id: pl.id }]);
    if (kn) mk('shot-src-k', '双机割接排障手册.md', 'md', [{ type: 'knowledge', id: kn.id }]);
    /* 直接挂项目的也来一份，好对比「没有来源小签」的样子 */
    mk('shot-src-d', '验收报告_签字版.pdf', 'pdf', [{ type: 'project', id: p.id }]);
    await save();
    state.view = 'files'; state.filesFilter = 'all'; state.filesKeyword = '';
    if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
    render();
    await new Promise(r => setTimeout(r, 150));
    /* 附件多时默认收起，展开好让来源小签露出来 */
    const row = document.querySelector('[data-fc-project="' + p.id + '"]');
    const t = row && row.querySelector('[data-action="files-toggle"][data-part="att"][data-open="0"]');
    if (t) t.click();
  })()`);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'fcsrc-full-' + THEME + '.png');
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log('saved ' + file);

  /* 放大右栏第一张卡片 */
  const targetPid = await ev(`DATA.projects[0].id`);
  const box = await ev(`(() => {
    const row = document.querySelector('[data-fc-project="' + ${JSON.stringify(targetPid)} + '"]');
    if (!row) return null;
    const col = row.querySelectorAll('.fc-col')[1] || row;
    const b = col.getBoundingClientRect();
    return { x: Math.max(0, b.x - 6), y: Math.max(0, b.y - 6), width: Math.min(1500, b.width + 12), height: Math.min(900, b.height + 12) };
  })()`);
  if (box) {
    const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: Object.assign({ scale: 2 }, box) });
    const file2 = path.join(OUT, 'fcsrc-col-' + THEME + '.png');
    fs.writeFileSync(file2, Buffer.from(shot2.data, 'base64'));
    console.log('saved ' + file2);
  }
  try { ws.close(); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
  try { srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
