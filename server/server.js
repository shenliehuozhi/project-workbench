/* ============================================================================
 * server/server.js —— 项目工作台的 Web 服务（零依赖，只用 Node 内置模块）
 *
 * 职责：
 *   1. 托管前端静态文件（原来 file:// 直开的那些 js/css/html）
 *   2. 提供数据 API：把 sql.js 导出的 SQLite 文件字节落盘到 data/workbench.sqlite
 *   3. 账号登录 + 会话（多人共用同一份数据，靠账号区分「谁在改」）
 *   4. 常驻定时任务：节假日每年 11 月起自动同步，页面关着也照跑
 *
 * 为什么是「文件字节」而不是「每张表一个 REST 接口」：
 *   前端 13000 行业务代码是「内存里算完 → 全量落盘」的模型，DB.save 全项目
 *   只有 2 个调用点。把落盘介质从 IndexedDB 换成 HTTP，业务代码一行不用改，
 *   却能立刻拿到「数据在磁盘上、多端可访问、服务端能跑定时任务」三个收益。
 *   表级 API 需要重写全部数据操作，风险远大于收益。
 *
 * 启动：node server/server.js  （或双击 start.bat）
 * 端口：默认 8787，可用环境变量 PORT 覆盖
 * ========================================================================== */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { createStore, safeVersion, fail, sha256 } = require('./store.js');
const { createFileStore, validate: validateFile, digestHeader, safeMime, responseHeaders } = require('./files.js');
const { createMigration } = require('./migration.js');
const { createAuth } = require('./auth.js');
const { createSettings } = require('./settings.js');
const { createHolidayJob } = require('./jobs.js');
const { createBackupJob } = require('./backupjob.js');
const { createMdImgStore } = require('./mdimg.js');

const ROOT = path.join(__dirname, '..');
/* 数据目录可被环境变量覆盖，测试用临时目录，避免污染真实数据 */
const DATA_DIR = process.env.WB_DATA_DIR ? path.resolve(process.env.WB_DATA_DIR) : path.join(ROOT, 'data');
const LOG_FILE = path.join(DATA_DIR, 'server.log');
const PORT = Number(process.env.PORT || 8787);
const MAX_JSON = 1024 * 1024;          // 1MB，足够所有 JSON 接口
const MAX_DB = 300 * 1024 * 1024;      // 300MB，数据库上传上限

/* ---------------- 日志 ---------------- */
let logStream = null;
try { fs.mkdirSync(DATA_DIR, { recursive: true }); logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' }); } catch (e) { /* 忽略 */ }

function log(msg) {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const line = '[' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '] ' + msg;
  console.log(line);
  if (logStream) {
    try { logStream.write(line + '\n'); } catch (e) { /* 忽略 */ }
  }
}

/* 日志超过 2MB 就换一个，避免长期运行撑爆磁盘 */
try {
  if (logStream && fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1024 * 1024) {
    logStream.end();
    fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
  }
} catch (e) { /* 忽略 */ }

/* ---------------- 组件 ---------------- */
const store = createStore(DATA_DIR);
const settings = createSettings(DATA_DIR, log);
const auth = createAuth(DATA_DIR, log);
/* 截图文件夹：默认 data/uploads，可用 WB_MDIMG_DIR 改到指定位置 */
const MDIMG_DIR = process.env.WB_MDIMG_DIR ? path.resolve(process.env.WB_MDIMG_DIR) : path.join(DATA_DIR, 'uploads');
const mdimg = createMdImgStore(DATA_DIR, MDIMG_DIR);
const files = createFileStore(DATA_DIR, { legacyExists: id => !!mdimg.get(id) || mdimg.list().some(r => r.id === id) });
const migration = createMigration(DATA_DIR, store, files, mdimg);
const HolidayCN = require(path.join(ROOT, 'holidays.js'));
const holidayJob = createHolidayJob(DATA_DIR, HolidayCN, log);
const backupJob = createBackupJob({ dataDir: DATA_DIR, store, files, mdimg, settings, log });

const boot = auth.ensureAdmin();

/* 关掉登录后的「访客身份」：日志里记成「本机」，权限等同管理员，
   因为这时候能打开页面的人本来就能改数据，再分成两个角色没有意义。 */
const OPEN_USER = { u: '本机', role: 'admin', open: true };

/* ---------------- HTTP 工具 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json'
};

function sendJson(res, code, obj, headers) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(buf);
}

function sendBytes(res, code, buf, type, headers) {
  res.writeHead(code, Object.assign({
    'Content-Type': type || 'application/octet-stream',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(buf);
}

function readBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw fail(413, '请求体过大');
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0, exceeded = false;
    req.on('data', c => {
      if (exceeded) return;
      total += c.length;
      if (total > limit) { exceeded = true; chunks.length = 0; reject(fail(413, '请求体过大')); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!exceeded) resolve(Buffer.concat(chunks)); });
    req.on('aborted', () => reject(fail(400, '请求已中断')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, MAX_JSON);
  if (!buf.length) return {};
  let result;
  try { result = JSON.parse(buf.toString('utf8')); }
  catch (e) { throw fail(400, 'JSON 格式不对'); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw fail(400, '需要 JSON 对象');
  return result;
}

function mutationGuard(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return;
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') throw fail(403, '拒绝跨站修改');
  if (req.headers.origin !== undefined) {
    let origin, own;
    try {
      origin = new URL(req.headers.origin);
      own = new URL((req.socket.encrypted ? 'https://' : 'http://') + req.headers.host);
    } catch (_) { throw fail(403, 'Origin 不合法'); }
    if (origin.origin === 'null' || origin.origin !== own.origin || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash) throw fail(403, '拒绝跨源修改');
  }
}
function protocol(req, withVersion) {
  if (req.headers['x-wb-protocol'] !== '2') throw fail(428, '需要 X-WB-Protocol: 2，请刷新客户端');
  if (!withVersion) return;
  const text = req.headers['x-db-version'];
  if (typeof text !== 'string' || !/^(0|[1-9][0-9]*)$/.test(text) || !safeVersion(Number(text))) throw fail(428, '必须提供安全整数 X-DB-Version（包括 0）');
  return Number(text);
}
function uploadOptions(req) {
  let name = req.headers['x-file-name'] || '';
  try { name = decodeURIComponent(name); } catch (_) { throw fail(400, '文件名编码不合法'); }
  return { sha256: digestHeader(req.headers['x-content-sha256']), name };
}

function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i < 0) return;
    try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (_) { /* Invalid cookies are not sessions. */ }
  });
  return out;
}

function currentUser(req) {
  /* 关掉登录保护时，谁来都当「本机管理员」——这是开这个开关的字面意思。
     注意这里必须每次现读设置，改完开关不用重启服务。 */
  if (!settings.get().requireLogin) return OPEN_USER;
  return auth.session(cookies(req).wb_sid);
}

function setCookie(res, token) {
  const parts = ['wb_sid=' + encodeURIComponent(token), 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + (12 * 3600)];
  return parts.join('; ');
}

function clientIp(req) {
  return (req.socket && req.socket.remoteAddress) || '';
}

/* ---------------- 静态文件 ---------------- */
const BLOCKED = /^(server|data|tools|tests|\.workbuddy|\.git|node_modules)(\/|$)/i;

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const norm = path.posix.normalize(rel).replace(/^\/+/, '');
  if (BLOCKED.test(norm) || norm.indexOf('..') >= 0) {
    sendJson(res, 403, { error: '不让访问' });
    return;
  }
  const file = path.join(ROOT, norm);
  if (!file.startsWith(ROOT)) { sendJson(res, 403, { error: '不让访问' }); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { sendJson(res, 404, { error: '文件不存在' }); return; }
    const ext = path.extname(file).toLowerCase();
    /* 版本号用「大小 + 修改时间」就够：内网工具没必要算内容哈希。
       全部走 no-cache + ETag：改了代码刷新就能看到，没改则 304 不传字节。
       之前 js/css 给了 max-age=300，改完 5 分钟内刷新还是旧文件，很容易
       让人以为「改的没生效」。 */
    const etag = 'W/"' + st.size.toString(16) + '-' + Math.round(st.mtimeMs).toString(16) + '"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache' });
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'ETag': etag,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------- 登录页 ---------------- */
function loginPage(next) {
  const safeNext = String(next || '/').replace(/[<>"']/g, '');
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>登录 · 项目工作台</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center;
    background:#f4f6fa; color:#1b2537;
    font: 14px/1.6 "PingFang SC","Microsoft YaHei",system-ui,sans-serif; }
  .card { width: 340px; padding: 30px 28px 24px; background:#fff; border-radius:14px;
    box-shadow:0 1px 2px rgba(24,39,75,.05), 0 12px 36px rgba(24,39,75,.10); }
  h1 { margin:0 0 4px; font-size:17px; font-weight:600; }
  p.sub { margin:0 0 22px; font-size:12.5px; color:#8792a6; }
  label { display:block; font-size:12px; color:#4a566b; margin:14px 0 6px; }
  input { width:100%; height:38px; padding:0 11px; font-size:13.5px; color:#1b2537;
    border:1px solid #d6dce7; border-radius:8px; background:#fff; outline:none; }
  input:focus { border-color:#3b63e8; box-shadow:0 0 0 3px rgba(59,99,232,.14); }
  button { width:100%; height:38px; margin-top:20px; border:0; border-radius:8px;
    background:#3b63e8; color:#fff; font-size:13.5px; font-weight:500; cursor:pointer; }
  button:hover { background:#2c50cc; }
  button:disabled { opacity:.6; cursor:default; }
  .err { margin-top:12px; font-size:12.5px; color:#e05252; min-height:18px; }
  .tip { margin-top:18px; font-size:11.5px; color:#8792a6; line-height:1.7; }
  .tip b { color:#4a566b; font-weight:600; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size:.93em;
    padding:1px 4px; border-radius:3px; background:#f2f5fa; color:#1b2537; white-space:nowrap; }
</style></head><body>
<form class="card" id="f" autocomplete="on">
  <h1>项目工作台</h1>
  <p class="sub">运维项目与资产管理工作台</p>
  <label for="u">用户名</label>
  <input id="u" name="u" autocomplete="username" autofocus>
  <label for="p">密码</label>
  <input id="p" name="p" type="password" autocomplete="current-password">
  <button id="b" type="submit">登录</button>
  <div class="err" id="e"></div>
  <div class="tip">
    <b>首次使用：</b>打开服务所在目录的 <code>data/初始密码.txt</code> 查看 admin 的初始密码，登录后请立刻修改。<br>
    <b>忘了密码：</b>到运行服务的这台电脑上双击 <code>reset-password.bat</code>，
    或执行 <code>node tools/reset-password.cjs</code> 并带上用户名，
    会把密码重置并打印出来，服务不用重启。<br>
    <b>不想每次都输密码：</b>登录后在右上角账号面板里可以把登录保护关掉
    （数据不加密，关掉后同一个网络下谁能打开地址谁就能用）。
  </div>
</form>
<script>
const next = ${JSON.stringify(safeNext)};
const f = document.getElementById('f'), e = document.getElementById('e'), b = document.getElementById('b');
f.addEventListener('submit', async ev => {
  ev.preventDefault();
  e.textContent = ''; b.disabled = true; b.textContent = '正在登录…';
  try {
    const r = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: document.getElementById('u').value, p: document.getElementById('p').value })
    });
    const j = await r.json();
    if (!r.ok) { e.textContent = j.error || '登录失败'; b.disabled = false; b.textContent = '登录'; return; }
    location.href = next;
  } catch (err) {
    e.textContent = '连不上服务：' + err.message; b.disabled = false; b.textContent = '登录';
  }
});
</script></body></html>`;
}

/* ---------------- 路由 ---------------- */
async function handleApi(req, res, pathname, query) {
  const method = req.method.toUpperCase();
  mutationGuard(req);
  let expectedVersion;
  if ((pathname === '/api/db' && ['PUT', 'POST'].includes(method)) || (pathname === '/api/db/restore' && method === 'POST')) {
    expectedVersion = protocol(req, true); // Reject old clients before attaching body readers.
  }
  if (pathname === '/api/mdimg/upload' && method === 'POST') protocol(req, false);

  /* 探测接口：不鉴权，前端启动时用它判断「有没有服务」 */
  if (pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true, app: 'project-workbench', version: 1, protocol: 2,
      requireLogin: settings.get().requireLogin,
      dataVersion: store.info().version,
      holidays: holidayJob.snapshot()
    });
    return true;
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readJson(req);
    const s = auth.login(body.u, body.p);
    if (!s) {
      log('登录失败：' + String(body.u || '') + ' @ ' + clientIp(req));
      sendJson(res, 401, { error: '用户名或密码不对' });
      return true;
    }
    log('登录成功：' + s.u + ' @ ' + clientIp(req));
    sendJson(res, 200, { u: s.u, role: s.role }, { 'Set-Cookie': setCookie(res, s.token) });
    return true;
  }

  if (pathname === '/api/logout' && method === 'POST') {
    auth.logout(cookies(req).wb_sid);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'wb_sid=; Path=/; HttpOnly; Max-Age=0' });
    return true;
  }

  // Migration ALWAYS requires a real administrator session, even in open mode.
  if (pathname === '/api/migration' || pathname.startsWith('/api/migration/')) {
    const admin = auth.session(cookies(req).wb_sid);
    if (!admin) throw fail(401, '迁移需要管理员登录会话');
    if (admin.role !== 'admin') throw fail(403, '只有管理员能迁移原文件');
    if (pathname === '/api/migration/inventory' && method === 'GET') {
      sendJson(res, 200, await migration.inventory()); return true;
    }
    if (pathname === '/api/migration/batches' && method === 'POST') {
      const body = await readJson(req);
      sendJson(res, 200, migration.create(body.id, body.source)); return true;
    }
    const upload = /^\/api\/migration\/batches\/([^/]+)\/files\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (upload && method === 'PUT') {
      const [, batch, kind, id] = upload;
      validateFile(kind, id);
      migration.get(batch); // Reject missing/invalid batches before reading originals.
      const options = uploadOptions(req);
      const bytes = await readBody(req, files.limits[kind]);
      sendJson(res, 200, migration.put(batch, kind, id, bytes, options)); return true;
    }
    const commit = /^\/api\/migration\/batches\/([^/]+)\/commit$/.exec(pathname);
    if (commit && method === 'POST') {
      const body = await readJson(req);
      sendJson(res, 200, await migration.commit(commit[1], body.expectedVersion)); return true;
    }
    const batch = /^\/api\/migration\/batches\/([^/]+)$/.exec(pathname);
    if (batch && method === 'GET') { sendJson(res, 200, migration.get(batch[1])); return true; }
    return false;
  }

  /* 以下全部需要登录 */
  const me = currentUser(req);
  if (!me) { sendJson(res, 401, { error: '请先登录' }); return true; }

  if (pathname === '/api/session') {
    sendJson(res, 200, {
      u: me.u, role: me.role,
      open: !!me.open,                       // true = 当前是「免登录」模式
      requireLogin: settings.get().requireLogin,
      users: auth.count()
    });
    return true;
  }

  /* ---- 服务级开关：要不要登录 ----
   * 关掉（requireLogin:false）需要管理员会话 —— 不能让路过的任何人把门锁拆了。
   * 打开（true）不设门槛：此刻本来就是谁都能进的状态，把门重新锁上不该被拦。 */
  if (pathname === '/api/settings') {
    if (method === 'GET') {
      sendJson(res, 200, {
        requireLogin: settings.get().requireLogin,
        accounts: auth.count(),
        open: !!me.open
      });
      return true;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      const want = body.requireLogin !== false;
      const cur = settings.get().requireLogin;
      if (want && !auth.count()) {
        sendJson(res, 400, { error: '还没有任何账号，先建一个再打开登录保护' });
        return true;
      }
      if (!want && cur && me.role !== 'admin') {
        sendJson(res, 403, { error: '只有管理员能关闭登录保护' });
        return true;
      }
      if (want !== cur) {
        settings.set({ requireLogin: want });
        log((want ? '已打开登录保护' : '已关闭登录保护（任何人打开地址即可使用）') + ' by ' + me.u);
      }
      sendJson(res, 200, { ok: true, requireLogin: want });
      return true;
    }
  }

  if (pathname === '/api/password' && method === 'POST') {
    const body = await readJson(req);
    try {
      auth.changePassword(me.u, body.old, body.next);
      log('改密码：' + me.u);
      sendJson(res, 200, { ok: true });
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }

  const original = /^\/api\/files\/([^/]+)\/([^/]+)(\/info)?$/.exec(pathname);
  if (original) {
    const [, kind, id, info] = original;
    validateFile(kind, id);
    if (method === 'GET') {
      const got = files.get(kind, id);
      if (!got) throw fail(404, '原文件不存在');
      if (info) sendJson(res, 200, got.rec);
      else sendBytes(res, 200, got.bytes, got.rec.type, responseHeaders(got.rec));
      return true;
    }
    if (method === 'PUT' && !info) {
      const options = uploadOptions(req);
      const bytes = await readBody(req, files.limits[kind]);
      sendJson(res, 200, files.put(kind, id, bytes, options)); return true;
    }
    throw fail(405, '原文件仅支持 GET / PUT，保留原文件，不提供删除');
  }

  /* ---- 数据 ---- */
  if (pathname === '/api/db' && method === 'GET') {
    const cur = store.read();
    if (!cur) { sendJson(res, 404, { error: '还没有数据', version: 0 }); return true; }
    sendBytes(res, 200, cur.bytes, 'application/x-sqlite3', {
      'X-DB-Version': String(cur.version),
      'X-DB-SavedAt': String(store.info().savedAt)
    });
    return true;
  }

  if (pathname === '/api/db' && (method === 'PUT' || method === 'POST')) {
    const expect = expectedVersion;
    if (expect !== store.info().version) {
      const version = store.info().version;
      sendJson(res, 409, { error: '数据已被别人改过', version }, { 'X-DB-Version': String(version) }); return true;
    }
    const bytes = await readBody(req, MAX_DB);
    const r = store.write(bytes, { expectVersion: expect, by: me.u, rows: Number(req.headers['x-db-rows'] || 0) || undefined });
    if (r.conflict) {
      log('保存冲突：' + me.u + ' 带着版本 ' + expect + '，服务端已是 ' + r.version);
      sendJson(res, 409, { error: '数据已被别人改过', version: r.version }, { 'X-DB-Version': String(r.version) });
      return true;
    }
    if (!r.ok) { sendJson(res, 400, { error: r.error || '保存失败' }); return true; }
    sendJson(res, 200, { ok: true, version: r.version, size: r.size }, { 'X-DB-Version': String(r.version) });
    return true;
  }

  if (pathname === '/api/db/info') {
    sendJson(res, 200, store.info());
    return true;
  }

  if (pathname === '/api/db/backups') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能看备份' }); return true; }
    sendJson(res, 200, { backups: store.backups() });
    return true;
  }

  if (pathname === '/api/db/restore' && method === 'POST') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能恢复备份' }); return true; }
    const body = await readJson(req);
    try {
      if (body.expectedVersion !== undefined && body.expectedVersion !== expectedVersion) throw fail(409, '恢复版本与请求头不一致');
      const info = store.restore(body.name, { expectVersion: expectedVersion });
      log('恢复备份：' + body.name + ' → 版本 ' + info.version);
      sendJson(res, 200, info);
    } catch (e) { sendJson(res, e.status || 400, { error: e.message, version: e.version }); }
    return true;
  }

  /* ---- 服务端每日完整备份（管理员）---- */
  if (pathname === '/api/backup/status' && method === 'GET') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能看备份调度' }); return true; }
    sendJson(res, 200, backupJob.status()); return true;
  }
  if (pathname === '/api/backup/config' && method === 'POST') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能改备份调度' }); return true; }
    const body = await readJson(req);
    try {
      const cur = settings.get().backup;
      settings.set({ backup: {
        enabled: body.enabled !== undefined ? body.enabled : cur.enabled,
        time: body.time !== undefined ? body.time : cur.time,
        keep: body.keep !== undefined ? body.keep : cur.keep
      } });
      log('备份调度配置更新：' + JSON.stringify(settings.get().backup) + ' by ' + me.u);
      sendJson(res, 200, backupJob.status());
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/backup/run' && method === 'POST') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能手动备份' }); return true; }
    const result = await backupJob.run(true);
    sendJson(res, result.busy ? 409 : 200, result); return true;
  }
  const backupFile = /^\/api\/backup\/file\/([^/]+)$/.exec(pathname);
  if (backupFile && method === 'GET') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能下载备份' }); return true; }
    const got = backupJob.file(backupFile[1]);
    if (!got) { sendJson(res, 404, { error: '备份不存在' }); return true; }
    sendBytes(res, 200, fs.readFileSync(got.file), 'application/zip', {
      'Content-Disposition': 'attachment; filename="' + got.name + '"',
      'Cache-Control': 'no-store'
    });
    return true;
  }

  /* ---- Markdown 截图：真实文件按项目分文件夹存到 data/uploads/ ----
   * 上传走二进制 body + 请求头带归属，避免把图片再编码成 base64 传一遍。 */
  if (pathname === '/api/mdimg/upload' && method === 'POST') {
    const mime = String(req.headers['content-type'] || '');
    if (!/^image\//i.test(mime)) { sendJson(res, 400, { error: '只接受图片' }); return true; }
    let buf;
    try { buf = await readBody(req, mdimg.maxFile); }
    catch (e) { sendJson(res, 400, { error: '图片太大（上限 ' + Math.round(mdimg.maxFile / 1024 / 1024) + 'MB）' }); return true; }
    const dec = v => { try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); } };
    try {
      const rec = mdimg.put(dec(req.headers['x-md-project']), dec(req.headers['x-md-name']), mime, buf,
        dec(req.headers['x-md-label']));
      log('Markdown 截图归档：' + rec.file + '（' + Math.round(rec.size / 1024) + 'KB）by ' + me.u);
      sendJson(res, 200, { ok: true, id: rec.id, url: '/api/mdimg/file/' + rec.id,
        projectName: rec.projectName, folder: rec.folder, name: rec.name, size: rec.size });
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }

  if (pathname.startsWith('/api/mdimg/file/') && method === 'GET') {
    const id = pathname.slice('/api/mdimg/file/'.length);
    if (!/^[a-f0-9]{16}$/.test(id)) { sendJson(res, 400, { error: '图片编号不合法' }); return true; }
    const legacy = mdimg.get(id);
    const got = legacy || files.getByFileId(id);
    if (!got) { sendJson(res, 404, { error: '图片不存在' }); return true; }
    const bytes = legacy ? fs.readFileSync(legacy.file) : got.bytes;
    const rec = { ...got.rec, type: safeMime(bytes), sha256: sha256(bytes) };
    const etag = '"' + rec.sha256 + '"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache' }); res.end(); return true;
    }
    sendBytes(res, 200, bytes, rec.type, { ...responseHeaders(rec), 'ETag': etag, 'Cache-Control': 'no-cache' });
    return true;
  }

  if (pathname === '/api/mdimg/list') {
    const rel = path.relative(ROOT, mdimg.root);
    const shown = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.replace(/\\/g, '/') : mdimg.root;
    sendJson(res, 200, { total: mdimg.list().length, bytes: mdimg.list().reduce((n, r) => n + (r.size || 0), 0),
      groups: mdimg.groups(), root: shown || 'uploads' });
    return true;
  }

  const mdimgDel = /^\/api\/mdimg\/([a-f0-9]{16})$/.exec(pathname);
  if (mdimgDel && method === 'DELETE') {
    const exists = !!mdimg.get(mdimgDel[1]) || !!files.getByFileId(mdimgDel[1]);
    sendJson(res, 200, { ok: true, retained: true, exists, message: '为避免破坏现有引用，原图片保留，不执行物理删除' });
    return true;
  }

  /* ---- 节假日 ---- */
  if (pathname === '/api/holidays' && method === 'GET') {
    sendJson(res, 200, {
      docs: holidayJob.payload(),
      status: holidayJob.snapshot()
    });
    return true;
  }

  if (pathname === '/api/holidays/sync' && method === 'POST') {
    /* 默认按窗口+节流走（不 force）；页面上的「立即同步」才带 force=1 强抓 */
    const force = query.get('force') === '1';
    const r = await holidayJob.sync(force);
    sendJson(res, 200, { result: r, status: holidayJob.snapshot() });
    return true;
  }

  /* ---- 账号（管理员）---- */
  if (pathname === '/api/users') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能管账号' }); return true; }
    if (method === 'GET') { sendJson(res, 200, { users: auth.list() }); return true; }
    if (method === 'POST') {
      const body = await readJson(req);
      try {
        const u = auth.addUser(body.u, body.p, body.role);
        log('新增账号：' + u.u + '（' + u.role + '）by ' + me.u);
        sendJson(res, 200, { ok: true, user: u });
      } catch (e) { sendJson(res, 400, { error: e.message }); }
      return true;
    }
  }

  if (pathname === '/api/users/delete' && method === 'POST') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能管账号' }); return true; }
    const body = await readJson(req);
    try {
      auth.removeUser(body.u);
      log('删除账号：' + body.u + ' by ' + me.u);
      sendJson(res, 200, { ok: true });
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }

  if (pathname === '/api/users/reset' && method === 'POST') {
    if (me.role !== 'admin') { sendJson(res, 403, { error: '只有管理员能管账号' }); return true; }
    const body = await readJson(req);
    try {
      auth.adminResetPassword(body.u, body.p);
      log('重置密码：' + body.u + ' by ' + me.u);
      sendJson(res, 200, { ok: true });
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }

  return false;
}

const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://localhost'); } catch (e) { sendJson(res, 400, { error: '地址不对' }); return; }
  const pathname = u.pathname;

  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname, u.searchParams)
      .then(done => { if (!done) sendJson(res, 404, { error: '没有这个接口' }); })
      .catch(e => {
        log('接口异常 ' + pathname + '：' + ((e && e.message) || e));
        if (!res.headersSent) sendJson(res, e.status || 500, { error: String((e && e.message) || e), version: e.version });
      });
    return;
  }

  if (pathname === '/login') {
    /* 已经不用登录了，登录页就别让人白填一遍 */
    if (!settings.get().requireLogin) {
      res.writeHead(302, { Location: '/' });
      res.end();
      return;
    }
    const next = u.searchParams.get('next') || '/';
    sendBytes(res, 200, Buffer.from(loginPage(next), 'utf8'), 'text/html; charset=utf-8');
    return;
  }

  /* 首页要登录；其余静态资源放行（js/css 本身不含数据） */
  if (pathname === '/' || pathname === '/index.html') {
    if (!currentUser(req)) {
      res.writeHead(302, { Location: '/login?next=' + encodeURIComponent(pathname) });
      res.end();
      return;
    }
  }

  serveStatic(req, res, pathname);
});

/* 探测某个本机地址是不是真能连上自己。
   机器上常见一堆虚拟网卡（VMware / VirtualBox / Hyper-V / TUN），它们平时是
   断开状态，照着 interface 列表全打印出来只会让人以为「这些都行」，结果挨个
   试都是超时。这里发一个本地 HTTP 请求实测，只留通的。 */
function probeSelf(ip, port) {
  return new Promise(resolve => {
    const req = http.get({ host: ip, port: port, path: '/api/health', timeout: 800 }, res => {
      res.resume();
      resolve(true);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/* 返回真正可达的局域网地址，家庭 / 办公网段排前面，虚拟网卡排后面 */
const VIRTUAL_IF = /vmware|virtualbox|hyper-?v|vethernet|loopback|tap|nstun|tailscale|^wt0$|^tun\d|^utun/i;
async function lanAddresses(port) {
  const cand = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(name => {
    (nets[name] || []).forEach(n => {
      if (n.family !== 'IPv4' || n.internal) return;
      if (/^169\.254\./.test(n.address)) return;      // APIPA，拿不到 DHCP 时的占位地址
      cand.push({ name: name, ip: n.address });
    });
  });
  const hits = await Promise.all(cand.map(c => probeSelf(c.ip, port).then(ok => ({ c: c, ok: ok }))));
  const live = hits.filter(h => h.ok).map(h => h.c);
  /* Windows 上「连自己」的包根本不出网卡，VMware 那种断开的虚拟网卡也测得出 200，
     所以光靠探测区分不了真假 —— 再按适配器名筛一层。万一全被误判成虚拟网卡，
     宁可把探测结果全给出来，也不要一个都不显示。 */
  const real = live.filter(c => !VIRTUAL_IF.test(c.name));
  const out = real.length ? real : live;
  const rank = ip => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : 2);
  out.sort((a, b) => (rank(a.ip) - rank(b.ip)) || a.ip.localeCompare(b.ip));
  return out;
}

/* 端口被占用就往后找，最多试 10 个 */
let tryPort = PORT;
function listen() {
  server.once('error', err => {
    if (err.code === 'EADDRINUSE' && tryPort < PORT + 10) {
      tryPort += 1;
      log('端口 ' + (tryPort - 1) + ' 被占用，改用 ' + tryPort);
      listen();
    } else {
      log('启动失败：' + err.message);
      process.exit(1);
    }
  });
  server.listen(tryPort, '0.0.0.0', async () => {
    const lines = ['', '  项目工作台服务已启动', ''];
    lines.push('    本机    http://localhost:' + tryPort + '/');
    const lans = await lanAddresses(tryPort);
    if (lans.length) {
      lans.forEach(a => lines.push('    局域网  http://' + a.ip + ':' + tryPort + '/'));
      if (lans.length > 1) lines.push('            （同一网络下的手机 / 其它电脑用上面任意一个）');
    } else {
      lines.push('    局域网  —— 没探测到可用的局域网地址，只能本机访问');
    }
    lines.push('    数据    ' + store.file);
    lines.push('    日志    ' + LOG_FILE);
    if (boot) {
      lines.push('', '  首次启动，已创建账号 admin，密码：' + boot.pw);
      lines.push('  （同一个密码也写进了 data/初始密码.txt）');
    }
    if (!settings.get().requireLogin) {
      lines.push('', '  注意：登录保护是关着的 —— 同一个网络下谁打开上面的地址都能直接用。');
      lines.push('  想重新锁上：右上角点「免登录」→ 打开登录保护，或双击 登录保护.bat');
    }
    lines.push('', '  按 Ctrl+C 停止服务', '');
    lines.forEach(log);
    holidayJob.start();
    backupJob.start();
    /* 双击启动时自动开浏览器；用 --open 才会触发，服务被别处拉起时不打扰 */
    if (process.argv.indexOf('--open') >= 0) {
      try {
        require('child_process').spawn('cmd', ['/c', 'start', '', 'http://localhost:' + tryPort + '/'],
          { detached: true, stdio: 'ignore' }).unref();
      } catch (e) { /* 打不开就算了，地址已经打印出来了 */ }
    }
  });
}

listen();

function shutdown(sig) {
  log('收到 ' + sig + '，正在停止…');
  try { holidayJob.stop(); } catch (e) { /* 忽略 */ }
  try { backupJob.stop(); } catch (e) { /* 忽略 */ }
  server.close(() => { log('已停止'); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', e => { log('未捕获异常：' + ((e && e.stack) || e)); });
process.on('unhandledRejection', e => { log('未处理的 Promise 拒绝：' + ((e && e.message) || e)); });
