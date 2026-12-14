/* 真实库副本：验证老库（v17）升级到 v18 后知识库与 .md 同步都正常
 * 只在临时副本上跑，不改真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8853, CDP = 9387;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kn-upgrade-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'workbench.sqlite'), path.join(DATA, 'workbench.sqlite'));
fs.copyFileSync(path.join(ROOT, 'data', 'meta.json'), path.join(DATA, 'meta.json'));
/* 知识附件要能被同步出来，原文件目录也得一起复制，否则拿不到字节 */
if (fs.existsSync(path.join(ROOT, 'data', 'files')))
  fs.cpSync(path.join(ROOT, 'data', 'files'), path.join(DATA, 'files'), { recursive: true });
const KNMD = path.join(DATA, 'knowledge-md');
if (fs.existsSync(path.join(ROOT, 'data', 'knowledge-md', '.sync-state.json')))
  fs.copyFileSync(path.join(ROOT, 'data', 'knowledge-md', '.sync-state.json'), path.join(DATA, '.sync-state-old.json'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'c'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const boot = async () => {
      await send('Page.enable'); await send('Runtime.enable');
      await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); } catch (e) { return false; } }, 'boot', 90000);
    };
    await boot();
    const first = await ev(`(async () => {
      const raw = DATA.knowledge.length;
      const lives = knowledgeLive().length;
      const trashed = knowledgeTrashList().length;
      const revs = (DATA.krevisions || []).length;
      const scriptVersion = (document.querySelector('script[src*="app.js"]') || {}).src || '';
      await save();
      const j = await syncKnowledgeMd(true);
      return { raw: raw, lives: lives, trashed: trashed, revs: revs, scriptVersion: scriptVersion,
        sync: j ? { count: j.count, pending: j.pending, docs: j.docs, written: j.written } : null,
        schema: DB.status.rows };
    })()`);
    console.log('FIRST', JSON.stringify(first, null, 1));
    await send('Page.reload', { ignoreCache: true });
    await boot();
    await sleep(800);
    const second = await ev(`(() => ({
      raw: DATA.knowledge.length, lives: knowledgeLive().length, revs: (DATA.krevisions || []).length,
      boot: document.body.dataset.boot, db: document.body.dataset.db,
      tags: knowledgeTagOptions().slice(0, 5),
      status: DB.status.error || ''
    }))()`);
    console.log('AFTER-RELOAD', JSON.stringify(second, null, 1));
    const stateFile = path.join(KNMD, '.sync-state.json');
    const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    console.log('STATE', JSON.stringify({ files: Object.keys(st.files || {}).length, pending: st.pending, docs: st.docs }));
    console.log('MD', fs.existsSync(KNMD) ? fs.readdirSync(KNMD).filter(f => f.endsWith('.md')).length + ' 篇' : '无目录');
    console.log('DOCS', fs.existsSync(path.join(KNMD, 'assets', 'docs')) ? fs.readdirSync(path.join(KNMD, 'assets', 'docs')) : []);
    /* 顺手截一张知识库页，确认计数条 / 卡片没被新样式弄乱 */
    await ev(`(async () => { state.view = 'knowledge'; state.knowledgeCat = 'all'; state.knowledgeTrash = false; render();
      await new Promise(r => setTimeout(r, 400)); return true; })()`);
    await sleep(250);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, '.shots', 'knowledge-list-v295.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('shot knowledge-list-v295.png');
  } catch (e) { console.error('ERR', e.stack || e.message); process.exitCode = 1; }
  finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
