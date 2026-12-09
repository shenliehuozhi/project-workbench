/* 入场页回归：免登录 / 开启登录两种模式共用同一张「只有一个动态指示器」的页
 * 1) 免登录：直接开 / 先给入场页，不是直接进应用
 * 2) 点指示器走 /enter 记会话 cookie，之后刷新不再弹回入场页
 * 3) next 只认本站路径（//evil.com、https://… 一律退回 /）
 * 4) 开启登录：/ 未登录跳 /login，入场页 data-mode="login"
 * 5) 点一下原位展开表单，返回按钮能收回入场态
 * 6) 真点一次：免登录 → 进应用；登录态 → 停在表单
 * 7) 入场页没有任何可见文字（不写「点击登录」之类文案）
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8893, CDP = 9393;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-entry-'));
const DATA = path.join(TMP, 'data');
const SETTINGS = path.join(DATA, 'settings.json');
fs.mkdirSync(DATA, { recursive: true });
const setLogin = on => fs.writeFileSync(SETTINGS, JSON.stringify({ requireLogin: !!on }));
setLogin(false);

const BASE = 'http://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  const get = (p, headers) => fetch(BASE + p, { redirect: 'manual', headers: headers || {} });
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch(BASE + '/api/health'); return r.ok; } catch (e) { return false; }
    }, '测试服务启动');

    /* ---- 免登录模式 ---- */
    let r = await get('/');
    let html = await r.text();
    check(r.status === 200 && /id="entry"[^>]*data-mode="enter"/.test(html), '免登录：打开 / 先看到入场页（enter 模式）');
    check(html.indexOf('class="orb"') >= 0, '免登录：入场页有动态指示器');
    check(html.indexOf('点击') < 0, '免登录：入场页没有任何文字');
    check(html.indexOf('class="sidebar"') < 0, '免登录：入场页不是应用本体');
    check(html.indexOf('id="f"') >= 0 && /id="f"[^>]*hidden/.test(html), '免登录：表单默认收起');

    r = await get('/enter?next=/');
    check(r.status === 302, '点进入：/enter 返回 302');
    check((r.headers.get('location') || '') === '/', '点进入：跳回 next');
    check(/wb_entered=1/.test(r.headers.get('set-cookie') || ''), '点进入：写入会话 cookie');

    r = await get('/', { cookie: 'wb_entered=1' });
    html = await r.text();
    check(r.status === 200 && html.indexOf('class="sidebar"') >= 0, '已入场：再开 / 直接进应用');

    r = await get('/enter?next=//evil.com');
    check((r.headers.get('location') || '') === '/', '外站跳板：//evil.com 被打回 /');
    r = await get('/enter?next=https://evil.com');
    check((r.headers.get('location') || '') === '/', '外站跳板：绝对地址被打回 /');
    r = await get('/enter?next=/projects');
    check((r.headers.get('location') || '') === '/projects', '站内路径：/projects 正常放行');

    r = await get('/login');
    html = await r.text();
    check(r.status === 200 && /id="entry"[^>]*data-mode="enter"/.test(html), '免登录：/login 也是入场页而不是白填表单');

    /* ---- 开启登录模式 ---- */
    setLogin(true);
    r = await get('/');
    check(r.status === 302 && (r.headers.get('location') || '').indexOf('/login?next=') === 0, '开启登录：未登录访问 / 跳登录页');
    r = await get('/login');
    html = await r.text();
    check(r.status === 200 && /id="entry"[^>]*data-mode="login"/.test(html), '开启登录：入场页走 login 模式');
    check(html.indexOf('点击') < 0, '开启登录：入场页同样不显示文字');
    r = await get('/login?next=https%3A%2F%2Fevil.com');
    html = await r.text();
    check(html.indexOf('const next = "/";') >= 0, '登录页 next 参数被清洗成 /');

    /* ---- 浏览器里点一次 ---- */
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const x = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return x.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + BASE + '/login', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const x = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      return x.result && x.result.result && x.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Network.enable');
    /* 服务端对 HeadlessChrome 是放行的（免得一百多个用例都要多点一次），
       这里换成普通 Chrome 的 UA，走真实用户那条分支。 */
    await send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    });
    await waitFor(async () => ev(`document.readyState === 'complete' && !!document.getElementById('entry')`), '入场页就绪');

    check(await ev(`!document.getElementById('entry').hidden && document.getElementById('f').hidden`), '浏览器：初始是入场态');
    check(await ev(`document.body.innerText.replace(/\\s/g,'') === ''`), '浏览器：入场页没有任何可见文字');
    check(await ev(`document.querySelectorAll('#entry .orb .ring, #entry .orb .arc, #entry .orb .core').length === 4`), '浏览器：指示器由光环/弧/光点组成');
    await ev(`document.getElementById('entry').click(); true`);
    await sleep(500);
    check(await ev(`document.getElementById('entry').hidden && !document.getElementById('f').hidden`), '浏览器：点一下原地展开登录表单');
    check(await ev(`document.activeElement && document.activeElement.id === 'u'`), '浏览器：展开后焦点落在用户名');
    await ev(`document.getElementById('back').click(); true`);
    await sleep(400);
    check(await ev(`!document.getElementById('entry').hidden && document.getElementById('f').hidden`), '浏览器：返回按钮收回入场态');

    /* 免登录模式下真点一次：应该直接进应用 */
    setLogin(false);
    await send('Network.clearBrowserCookies');
    await send('Page.navigate', { url: BASE + '/' });
    await waitFor(async () => ev(`!!document.getElementById('entry')`), '免登录入场页', 20000);
    await ev(`document.getElementById('entry').click(); true`);
    await waitFor(async () => ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset && document.body.dataset.boot)`), '进入应用', 30000);
    check(await ev(`location.pathname === '/' && document.querySelectorAll('.sidebar').length === 1`), '免登录：点一下直接进应用');

    await send('Page.navigate', { url: BASE + '/' });
    await sleep(600);
    check(await ev(`!!document.querySelector('.sidebar') && !document.getElementById('entry')`), '免登录：刷新后不再弹回入场页');

    console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
  } catch (e) {
    fail++;
    console.error('FAIL  ' + e.message);
  } finally {
    cleanup();
    process.exit(fail ? 1 : 0);
  }
})();
