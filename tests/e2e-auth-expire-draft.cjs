/* 会话过期草稿保护 · 回归
 * 根因：页面只在打开那一刻查登录态，会话中途失效后界面仍是"已登录"，
 *       新建能点（纯前端），只有保存撞 401。修复：撞 401 时暂存未保存改动并引导重登，
 *       重登回来弹确认恢复。
 * ① 有效会话打开应用、造一笔内存改动
 * ② 外部清会话 → 触发 save → 服务端 401 → 草稿写入 + 明确确认框（不再只报 HTTP 401）
 * ③ 确认框文案含"暂存/去登录/回来恢复"；不再叠普通 toast；不重复弹
 * ④ 草稿内容含刚才的改动、带时间戳
 * ⑤ 重新登录 + reload → boot 弹"恢复未保存的改动"，恢复后 DATA 命中改动且草稿清除
 * ⑥ 会话无效时直接打开首页会被 302 到登录页（服务端门禁仍在）
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8899, CDP = 9399;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-authexp-'));
const DATA = path.join(TMP, 'data');
const SETTINGS = path.join(DATA, 'settings.json');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(SETTINGS, JSON.stringify({ requireLogin: true }));

const BASE = 'http://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}
/* 外部改写 sessions.json：mtime 变化会让服务端 loadIfChanged 清掉全部会话，模拟
 * "命令行改了密码 / 会话被清"，而浏览器手里的 cookie 原样不动。 */
function killSessions() {
  const f = path.join(DATA, 'sessions.json');
  fs.writeFileSync(f, JSON.stringify({ sessions: [] }));
  const t = Date.now() + 2000;
  while (Date.now() < t) {}   // 确保 mtime 与上次不同
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch(BASE + '/api/health'); return r.ok; } catch (e) { return false; }
    }, '测试服务启动');

    /* 门禁仍在：未登录访问首页被 302 到登录页 */
    const noAuth = await fetch(BASE + '/', { redirect: 'manual' });
    check(noAuth.status === 302 && (noAuth.headers.get('location') || '').indexOf('/login?next=') === 0,
      '会话无效：直接打开首页被 302 到登录页');

    /* API 登录拿 admin 会话 */
    const note = fs.readFileSync(path.join(DATA, '初始密码.txt'), 'utf8');
    const pw = /密\s*码：\s*(\S+)/.exec(note)[1];
    const login = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    const sid = /wb_sid=([^;]+)/.exec(login.headers.get('set-cookie') || '')[1];
    check(login.ok && !!sid, 'API 登录拿到会话 cookie');

    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?about:blank', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');

    /* 注入有效会话 cookie 后打开应用 */
    await send('Network.setCookie', { name: 'wb_sid', value: sid, domain: '127.0.0.1', path: '/' });
    await send('Page.navigate', { url: BASE + '/' });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!document.body.dataset.boot`); } catch (e) { return false; }
    }, '应用到就绪');
    check(await ev(`DB.status.mode === 'server' && !!ACCOUNT.me`), '有效会话：应用以 server 模式加载且有登录用户');

    /* 造一笔内存改动（不落盘）：加一条项目记录 */
    const marker = '草稿保护验证_' + Date.now();
    await ev(`(() => { DATA.projects.push({ id: 'draft_probe', name: ${JSON.stringify(marker)} }); return true; })()`);
    check(await ev(`DATA.projects.some(p => p.id === 'draft_probe')`), '页面内制造未落盘的内存改动');

    /* 外部清会话 + 触发保存 */
    killSessions();
    await ev(`save()`);
    await waitFor(async () => ev(`!document.getElementById('confirmLayer').hidden`), '会话过期确认框出现');

    const confirmText = await ev(`document.getElementById('confirmLayer').innerText.replace(/\\s+/g,'')`);
    check(/登录已过期|登录状态已过期/.test(confirmText), '确认框明确说「登录已过期」');
    check(/暂存|去登录|恢复/.test(confirmText), '确认框说明内容已暂存、去登录、回来可恢复');
    check(!/HTTP\s*401/.test(confirmText), '确认框不再显示含糊的「HTTP 401」');
    const toastText = await ev(`(document.getElementById('toastBox')||{innerText:''}).innerText`);
    check(!/数据库未保存/.test(toastText || ''), '会话过期不再叠普通「数据库未保存」toast');

    const draft = await ev(`JSON.parse(localStorage.getItem('pwb_auth_draft_v1')||'null')`);
    check(!!draft && typeof draft.at === 'number' && draft.reason === 'expired', '草稿已写入、带时间戳与原因');
    check(!!draft && draft.data.projects.some(p => p.id === 'draft_probe' && p.name === marker),
      '草稿内容含刚才未保存的改动');

    /* 不重复弹：连续再存一次不新开确认框（同一个框仍是同一个） */
    const before = await ev(`document.getElementById('confirmTitle').textContent`);
    await ev(`save()`);
    const after = await ev(`document.getElementById('confirmTitle').textContent`);
    check(before === after && /过期/.test(after), '连续保存失败不重复弹确认框');

    /* 关闭确认框（留在当前页），重新登录 */
    await ev(`document.getElementById('confirmCancel').click(); true`);
    await sleep(200);
    const login2 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    const sid2 = /wb_sid=([^;]+)/.exec(login2.headers.get('set-cookie') || '')[1];
    await send('Network.setCookie', { name: 'wb_sid', value: sid2, domain: '127.0.0.1', path: '/' });

    /* reload：boot 应弹恢复确认 */
    await send('Page.reload', { ignoreCache: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !document.getElementById('confirmLayer').hidden`); }
      catch (e) { return false; }
    }, '恢复确认框出现');
    const recoverText = await ev(`document.getElementById('confirmLayer').innerText.replace(/\\s+/g,'')`);
    check(/恢复未保存的改动/.test(recoverText), '重登后 boot 弹「恢复未保存的改动」确认');

    await ev(`document.getElementById('confirmOk').click(); true`);
    await waitFor(async () => ev(`DATA.projects.some(p => p.id === 'draft_probe')`), '草稿恢复进 DATA');
    check(await ev(`DATA.projects.some(p => p.id === 'draft_probe' && p.name === ${JSON.stringify(marker)})`),
      '点恢复后改动回到 DATA');
    check(await ev(`localStorage.getItem('pwb_auth_draft_v1') === null`), '恢复后草稿键被清除');

    console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
  } catch (e) {
    fail++;
    console.error('FAIL  ' + e.stack);
  } finally {
    cleanup();
    process.exit(fail ? 1 : 0);
  }
})();
