/* 文件中心截图（开发自用）：无头 Chrome + 独立端口 + 临时数据目录，
   顺手把第一个项目指到本仓库目录，好让「本地文件夹」那栏有真实的文件可列。
   用法：node tools/shot-files-center.cjs [outDir=.shots] [theme=daylight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const THEME = process.argv[3] || 'daylight';
const PORT = 8999, CDP = 9000;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fcshot-'));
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
    p.docPath = ${JSON.stringify(ROOT)};
    await save();
    DATA.attachments.push({ id: 'shot-a1', name: '星海出口割接_网络拓扑_现状与目标.vsdx', size: 2731000, type: '', kind: 'other', note: '客户确认版', uploadedAt: Date.now() - 86400000, demo: true, links: [{ type: 'project', id: p.id }] });
    DATA.attachments.push({ id: 'shot-a2', name: 'F5000-C_割接前配置备份_2026-11-12.cfg', size: 190000, type: '', kind: 'config', note: '回滚时先比对', uploadedAt: Date.now() - 3600000, demo: true, links: [{ type: 'project', id: p.id }] });
    await save();
    state.view = 'files';
    if (${JSON.stringify(THEME)}) applyTheme(${JSON.stringify(THEME)});
    render();
  })()`);
  await waitFor(async () => await ev(`fcScan.at > 0 && !fcScan.pending`), 'scan', 20000);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'files-center' + (THEME === 'daylight' ? '' : '-' + THEME) + '.png');
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log('saved ' + file);
  /* 点路径弹窗看文件：卡片里不再摊开文件列表 */
  const modalShot = await ev(`(async () => {
    const p = DATA.projects[0];
    const btn = document.querySelector('[data-fc-project="' + p.id + '"] .fc-path');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 200));
    return !!document.querySelector('#modal .fc-local-modal');
  })()`);
  if (modalShot) {
    const shotM = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    const fileM = path.join(OUT, 'files-center-modal' + (THEME === 'daylight' ? '' : '-' + THEME) + '.png');
    fs.writeFileSync(fileM, Buffer.from(shotM.data, 'base64'));
    console.log('saved ' + fileM);
  }
  /* 再深入一级，看看面包屑和子目录清单长什么样（在弹窗里点） */
  const target = await ev(`(async () => {
    const btn = document.querySelector('#modal [data-action="files-browse"]');
    if (!btn) return '';
    const t = btn.dataset.path;
    btn.click();
    await new Promise(r => setTimeout(r, 220));
    return t;
  })()`);
  if (target) {
    await waitFor(async () => await ev(`!!fcScan.byPath[fcPathKey(${JSON.stringify(target)})] && !fcScan.pending`), 'sub scan', 20000);
    await sleep(300);
    const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    const file2 = path.join(OUT, 'files-center-sub' + (THEME === 'daylight' ? '' : '-' + THEME) + '.png');
    fs.writeFileSync(file2, Buffer.from(shot2.data, 'base64'));
    console.log('saved ' + file2);
  }
  try { ws.close(); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
  try { srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
