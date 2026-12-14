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
const { createKnMdStore } = require('./knmd.js');
const { createMdImgStore } = require('./mdimg.js');
const { createWecom } = require('./wecom.js');
const { createWecomSync } = require('./wecomsync.js');
const { createProjectSync } = require('./projectsync.js');
const { createWecomTable } = require('./wecomtable.js');
const { createExpiryRemind } = require('./expiryremind.js');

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
/* 只读数据库用：vendor 自带的 sql.js，和企微同步、dbpatch 同一份引擎。
   只在需要按 id 取项目档案时加载，不影响启动路径。 */
let sqlEngineSingleton = null;
function sqlEngine() {
  return sqlEngineSingleton || (sqlEngineSingleton = require('../vendor/sql-asm.js')());
}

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
/* 知识库派生 .md：数据库仍是权威源，这里单向同步出可供外部工具读取的文件 */
const knmd = createKnMdStore({ dataDir: DATA_DIR, store, files, log });
const wecom = createWecom(DATA_DIR, log);
const wecomSync = createWecomSync({ dataDir: DATA_DIR, store, wecom, log });
const projectSync = createProjectSync({ dataDir: DATA_DIR, store, wecom, log });
const wecomTable = createWecomTable({ dataDir: DATA_DIR, store, wecom, log });
const expiryRemind = createExpiryRemind({ dataDir: DATA_DIR, store, wecom, log });

const boot = auth.ensureAdmin();

/* 关掉登录保护后的访客身份。
   本机（坐在服务这台电脑前）沿用原来的「本机管理员」，单人使用时不用再切账号；
   局域网来访者只能算普通成员 —— 「免登录」是省掉输密码，不是把别人变成管理员。
   两个身份都带 open:true，前端据此显示「免登录」并允许重新上锁。 */
const OPEN_LOCAL = { u: '本机', role: 'admin', open: true, local: true };
const OPEN_REMOTE = { u: '来访者', role: 'member', open: true, local: false };

/* ---------------- HTTP 工具 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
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
  /* 每次现读设置，改完开关不用重启服务。免登录时按「请求来自哪台机器」分身份：
     本机仍是管理员，局域网访客只是普通成员。 */
  if (!settings.get().requireLogin) return isLocalRequest(req) ? OPEN_LOCAL : OPEN_REMOTE;
  return auth.session(cookies(req).wb_sid);
}

function setCookie(res, token) {
  const parts = ['wb_sid=' + encodeURIComponent(token), 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + (12 * 3600)];
  return parts.join('; ');
}

function clientIp(req) {
  return (req.socket && req.socket.remoteAddress) || '';
}

/* 是不是「坐在服务这台电脑前」打开的页面。局域网同事访问时不是本机，
   像「打开资料文件夹」这种操作的是服务器的磁盘，对他们没有意义，前端要区别对待。 */
function isLocalRequest(req) {
  const ip = String(clientIp(req) || '');
  return ip === '' || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

/* 项目档案里的资料目录：从服务端当前库现读，绝不相信前端传来的「根目录」。
   /api/files/open 与 /api/docpath/open 共用这一条，避免两边收口尺度不一致。 */
async function projectDocPath(pid) {
  const SQL = await sqlEngine();
  const cur = store.read();
  if (!cur || !cur.bytes || !cur.bytes.length) return '';
  const db = new SQL.Database(cur.bytes);
  try {
    const q = db.prepare('SELECT data FROM projects WHERE id = ?');
    try {
      q.bind([pid]);
      if (!q.step()) return '';
      const row = q.getAsObject();
      const obj = JSON.parse(row.data || '{}');
      return String(obj.docPath || '').trim();
    } finally { try { q.free(); } catch (e) { /* 老版本 sql.js */ } }
  } finally { try { db.close(); } catch (e) { /* 已关闭 */ } }
}

/* 角色边界：admin 是「管配置、管账号、管备份、往外推数据」，
   member 照常读写业务数据。之前只有备份/账号做了检查，企微、推送、到期提醒、
   节假日同步这些能改配置或打外网的接口谁都能调，角色等于白设。 */
const ADMIN_PATH = [
  /^\/api\/wecom(\/|$)/,
  /^\/api\/expiry-remind(\/|$)/,
  /^\/api\/db\/(backups|restore|verify-backup)$/,
  /^\/api\/backup(\/|$)/,
  /^\/api\/users(\/|$)/,
  /^\/api\/files\/purge$/,
  /^\/api\/holidays\/sync$/
];
function needsAdmin(pathname) {
  return ADMIN_PATH.some(re => re.test(pathname));
}
/* 会读本地磁盘 / 唤起本机程序的接口，只能由坐在服务这台机器上的请求调用。
   页面在局域网下已经隐藏这些按钮，服务端再拦一层，防止直接打接口。 */
const LOCAL_PATH = [
  /^\/api\/docpath\/(list|open)$/,
  /^\/api\/files\/(open|scan)$/
];
function needsLocal(pathname) {
  return LOCAL_PATH.some(re => re.test(pathname));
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

/* ---------------- 入场页 / 登录页 ---------------- */
/* 两种模式共用一张「入场页」：背景 + 呼吸光环 + 一颗按钮。
   · 没开登录保护 → 点击直接进，靠会话级 cookie 记住「点过了」，否则刷新又弹回来；
   · 开了登录保护 → 点击后原位展开账号密码表单（不整页跳转，动效连贯）。 */
const ENTRY_COOKIE = 'wb_entered';

/* next 只能是本站路径：别让人拿 /login?next=https://evil 当跳板 */
function safeNextPath(v) {
  const s = String(v || '/');
  if (!s || s.charAt(0) !== '/' || s.charAt(1) === '/' || /[\\<>"'\r\n]/.test(s)) return '/';
  return s;
}

/* 无头浏览器（回归测试、截图脚本）直接放进应用：它们每次都是「全新会话」，
   要是也走入场页，一百多个用例每个都得多一步点击。只是省一次点击，不涉及权限。 */
function isAutomated(req) {
  return /HeadlessChrome|PhantomJS|jsdom/i.test(String(req.headers['user-agent'] || ''));
}

function loginPage(next, needLogin) {
  const safeNext = safeNextPath(next);
  /* 页面上不出现任何文字，只给读屏软件留一句说明 */
  const label = needLogin ? '登录入口' : '进入工作台';
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>项目工作台</title>
<link rel="preload" as="image" href="/assets/login-bg.jpg" fetchpriority="high">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:flex-end;
    padding: 40px clamp(20px, 6vw, 96px);
    background: #07100f url('/assets/login-bg.jpg') center center / cover no-repeat;
    color: #e9f1f4;
    font: 14px/1.6 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;
    -webkit-font-smoothing: antialiased; }
  /* 压暗蒙层：左侧留出画面，右侧加深给卡片垫底 */
  body::before { content:''; position:fixed; inset:0; z-index:0; pointer-events:none;
    background:
      linear-gradient(100deg, rgba(3,9,11,.12) 0%, rgba(3,9,11,.34) 46%, rgba(3,9,11,.74) 100%),
      radial-gradient(130% 100% at 50% 0%, rgba(3,9,11,0) 40%, rgba(3,9,11,.55) 100%); }
  /* 入场卡片和登录表单叠在同一格里，切换时原地淡入淡出，不会跳一下 */
  .stage { position:relative; z-index:1; display:grid; width:384px; max-width:100%;
    transition: opacity .3s ease, transform .3s ease; }
  .stage > * { grid-area: 1 / 1; }
  body.leaving .stage { opacity:0; transform: translateY(-8px) scale(.99); }
  .card { position:relative; width:100%; padding: 30px 28px 24px; border-radius:16px;
    align-self: center;
    background: rgba(9,20,25,.44);
    border: 1px solid rgba(198,229,238,.16);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 26px 64px rgba(0,0,0,.46);
    backdrop-filter: blur(20px) saturate(130%);
    -webkit-backdrop-filter: blur(20px) saturate(130%);
    transition: opacity .26s ease, transform .26s ease; }
  .card[hidden] { display:none; }
  .card.in { animation: rise .42s cubic-bezier(.2,.7,.3,1) both; }
  .card.out { opacity:0; transform: translateY(-8px) scale(.985); pointer-events:none; }
  @keyframes rise { from { opacity:0; transform: translateY(12px) scale(.99); } }
  h1 { margin:0 0 5px; font-size:17px; font-weight:600; letter-spacing:.3px; color:#f4fafc; }
  p.sub { margin:0 0 22px; font-size:12.5px; color:#9db3bd; }

  /* —— 入场态：只有一颗呼吸指示，没有文字、没有卡片 —— */
  /* 位置由脚本按背景图的 cover 变换换算，正好落在人物指尖上（见 placeOrb） */
  .entry { position:fixed; z-index:3; left:50%; top:50%; transform: translate(-50%,-50%);
    display:grid; place-items:center; padding:14px; cursor:pointer;
    -webkit-tap-highlight-color:transparent; transition: opacity .24s ease; }
  .entry[hidden] { display:none; }
  .entry.in { animation: fadeIn .5s ease both; }
  .entry.out { opacity:0; pointer-events:none; }
  @keyframes fadeIn { from { opacity:0 } }
  .entry:focus-visible { outline:none; }
  .entry:focus-visible .orb { filter: brightness(1.2); }

  .orb { position:relative; width:152px; height:152px; display:grid; place-items:center;
    transition: transform .4s cubic-bezier(.2,.7,.3,1), filter .4s ease; }
  .entry:hover .orb { transform: scale(1.05); filter: brightness(1.14); }
  .entry:active .orb { transform: scale(.97); }
  /* 外圈柔光：整体呼吸，给暗背景垫一层青色雾 */
  .orb .halo { position:absolute; inset:-30px; border-radius:50%;
    background: radial-gradient(circle, rgba(126,198,208,.34) 0%, rgba(96,172,186,.13) 44%, rgba(60,120,140,0) 72%);
    animation: haloBreathe 4.8s ease-in-out infinite; }
  /* 扩散光环，两圈错开半个周期 */
  .orb .ring { position:absolute; inset:26px; border-radius:50%;
    border:1px solid rgba(178,228,233,.55);
    animation: ping 3.4s cubic-bezier(.15,.6,.3,1) infinite; }
  .orb .ring.d2 { animation-delay:1.7s; }
  /* 一小段旋转弧，暗示“等在门口” */
  .orb .arc { position:absolute; inset:6px; border-radius:50%;
    background: conic-gradient(from 0deg,
      rgba(196,240,243,0) 0deg, rgba(196,240,243,0) 205deg,
      rgba(146,212,220,.5) 300deg, rgba(220,248,250,.95) 356deg, rgba(220,248,250,0) 360deg);
    -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px));
    mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px));
    animation: spin 4.4s linear infinite; }
  /* 中心光点：呼吸 + 内高光，颜色取自背景的林间青光 */
  .orb .core { position:relative; width:40px; height:40px; border-radius:50%;
    background: radial-gradient(circle at 38% 32%, #f5fcfc, #b0e2e8 42%, #58a3b1 76%, #2e6f80 100%);
    animation: coreBreathe 3.4s ease-in-out infinite; }

  @keyframes ping { 0% { transform:scale(.5); opacity:.85 } 70% { opacity:0 } 100% { transform:scale(1.1); opacity:0 } }
  @keyframes spin { to { transform: rotate(360deg) } }
  @keyframes haloBreathe { 0%,100% { opacity:.6; transform:scale(.96) } 50% { opacity:1; transform:scale(1.06) } }
  @keyframes coreBreathe {
    0%, 100% { box-shadow: 0 0 0 1px rgba(216,246,248,.34), 0 0 16px rgba(126,198,208,.45), 0 0 40px rgba(90,170,185,.26); }
    50% { box-shadow: 0 0 0 1px rgba(228,250,252,.6), 0 0 24px rgba(140,214,224,.66), 0 0 60px rgba(104,186,201,.42); }
  }
  @media (prefers-reduced-motion: reduce) {
    .orb .ring, .orb .arc, .orb .core, .orb .halo, .entry.in, .card.in { animation: none; }
  }

  /* —— 登录表单态 —— */
  label { display:block; font-size:12px; color:#b3c7d0; margin:14px 0 6px; }
  input { width:100%; height:38px; padding:0 11px; font-size:13.5px; color:#eef6f9;
    border:1px solid rgba(255,255,255,.16); border-radius:8px;
    background: rgba(255,255,255,.06); outline:none;
    transition: border-color .15s, box-shadow .15s, background .15s; }
  input::placeholder { color: rgba(233,245,249,.34); }
  input:focus { border-color:#6ea6e8; background: rgba(255,255,255,.10);
    box-shadow:0 0 0 3px rgba(110,166,232,.20); }
  /* Chrome 自动填充会强刷淡黄底，这里用 inset 阴影盖回去 */
  input:-webkit-autofill, input:-webkit-autofill:hover, input:-webkit-autofill:focus {
    -webkit-text-fill-color:#eef6f9; caret-color:#eef6f9;
    -webkit-box-shadow: 0 0 0 1000px rgba(18,34,41,.98) inset;
    transition: background-color 9999s ease-in-out 0s; }
  .primary { width:100%; height:38px; margin-top:20px; border:0; border-radius:8px;
    background: linear-gradient(135deg, #4a72e8, #2f8fd0);
    color:#fff; font: inherit; font-size:13.5px; font-weight:500; cursor:pointer;
    box-shadow: 0 8px 20px rgba(40,90,190,.34);
    transition: filter .15s, transform .06s; }
  .primary:hover { filter: brightness(1.07); }
  .primary:active { transform: translateY(1px); }
  .primary:disabled { opacity:.6; cursor:default; filter:none; }
  .back { position:absolute; top:11px; right:11px; width:28px; height:28px; padding:0;
    display:grid; place-items:center; border:1px solid rgba(255,255,255,.14); border-radius:8px;
    background: rgba(255,255,255,.07); color:#c6d8e1; cursor:pointer;
    transition: background .15s, color .15s, border-color .15s; }
  .back:hover { background: rgba(255,255,255,.16); color:#fff; border-color: rgba(255,255,255,.26); }
  .back svg { width:14px; height:14px; stroke:currentColor; stroke-width:2; fill:none;
    stroke-linecap:round; stroke-linejoin:round; }
  .err { margin-top:12px; font-size:12.5px; color:#ff9b9b; min-height:18px; }
  .tip { margin-top:18px; padding-top:16px; font-size:12px; color:#93a9b2; line-height:1.85;
    border-top:1px solid rgba(255,255,255,.10); }
  .tip b { color:#cfdfe6; font-weight:600; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size:.93em;
    padding:1px 4px; border-radius:3px; background: rgba(255,255,255,.10);
    color:#dcebf1; white-space:nowrap; }
  @media (max-width: 720px) {
    body { justify-content:center; padding: 24px 18px; }
    body::before { background: linear-gradient(180deg, rgba(3,9,11,.52), rgba(3,9,11,.86)); }
    .stage { width:100%; max-width:380px; }
    .card { padding:26px 22px 22px; }
    .orb { width:136px; height:136px; }
  }
</style></head><body>
<div class="entry in" id="entry" role="button" tabindex="0" aria-label="${label}"
     data-mode="${needLogin ? 'login' : 'enter'}">
  <span class="orb" aria-hidden="true">
    <span class="halo"></span>
    <span class="ring"></span><span class="ring d2"></span>
    <span class="arc"></span>
    <span class="core"></span>
  </span>
</div>
<div class="stage">
  <form class="card" id="f" autocomplete="on" hidden>
    <button class="back" id="back" type="button" title="返回" aria-label="返回">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
    </button>
    <h1>项目工作台</h1>
    <p class="sub">运维项目与资产管理工作台</p>
    <label for="u">用户名</label>
    <input id="u" name="u" autocomplete="username">
    <label for="p">密码</label>
    <input id="p" name="p" type="password" autocomplete="current-password">
    <button class="primary" id="b" type="submit">登录</button>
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
</div>
<script>
const needLogin = ${needLogin ? 'true' : 'false'};
const next = ${JSON.stringify(safeNext)};
const entry = document.getElementById('entry'), f = document.getElementById('f');
const e = document.getElementById('e'), b = document.getElementById('b');

/* 光点要落在人物指尖上。背景是 background-size:cover，图片坐标不能直接当页面坐标用，
   得先算 cover 的缩放与居中偏移，再换算 —— 换窗口大小、换屏都能贴住指尖。
   TIP 是源图（1920×1080）里指尖的位置，略往上抬一点，光就像托在指尖上。 */
const BG = { w: 1920, h: 1080, x: 1468, y: 739 };
function placeOrb() {
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const s = Math.max(vw / BG.w, vh / BG.h);
  const ox = (vw - BG.w * s) / 2, oy = (vh - BG.h * s) / 2;
  /* 留出半个光点的余量，免得窄屏上光圈被右边裁掉 */
  const m = Math.max(64, (entry.offsetWidth || 180) / 2 + 4);
  const x = Math.min(Math.max(ox + BG.x * s, m), vw - m);
  const y = Math.min(Math.max(oy + BG.y * s, m), vh - m);
  entry.style.left = x + 'px';
  entry.style.top = y + 'px';
}
placeOrb();
window.addEventListener('resize', placeOrb);
window.addEventListener('orientationchange', placeOrb);

function showForm() {
  if (!f.hidden) return;
  /* 先后而不是同时：两张卡片高度不同，交叉淡入会让还在淡出的那张先被拉高，看着跳一下 */
  entry.classList.remove('in');
  entry.classList.add('out');
  setTimeout(function () {
    entry.hidden = true;
    f.hidden = false;
    f.classList.add('in');
    setTimeout(function () { document.getElementById('u').focus(); }, 40);
  }, 180);
}

function showEntry() {
  f.hidden = true;
  f.classList.remove('in');
  entry.hidden = false;
  entry.classList.remove('out');
  entry.classList.add('in');
}

/* 入场：要登录就展开表单，不需要登录就直接走 —— 先去 /enter 记个会话 cookie，
   否则刷新又会被弹回这一页。 */
let busy = false;
function act() {
  if (busy) return;
  if (needLogin) { showForm(); return; }
  busy = true;
  entry.classList.remove('in');
  entry.classList.add('out');
  setTimeout(function () { location.href = '/enter?next=' + encodeURIComponent(next); }, 240);
}

/* 页面上没有文字，光点又小，所以整屏都算「点一下」——表单展开后不再接管单击 */
document.addEventListener('click', function (ev) {
  if (!f.hidden) return;
  if (ev.target && ev.target.closest && ev.target.closest('#f')) return;
  act();
});
document.getElementById('back').addEventListener('click', showEntry);
document.addEventListener('keydown', function (ev) {
  if (!f.hidden) return;                                   /* 表单里的回车交给表单 */
  if (ev.target && ev.target.tagName === 'BUTTON') return;  /* 按钮自己会触发 click */
  if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(); }
});

f.addEventListener('submit', async function (ev) {
  ev.preventDefault();
  e.textContent = ''; b.disabled = true; b.textContent = '正在登录…';
  try {
    const r = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: document.getElementById('u').value, p: document.getElementById('p').value })
    });
    const j = await r.json();
    if (!r.ok) {
      const wait = j.retryAfter ? '（约 ' + Math.max(1, Math.ceil(j.retryAfter / 60)) + ' 分钟后再试）' : '';
      e.textContent = (j.error || '登录失败') + wait;
      b.disabled = false; b.textContent = '登录'; return;
    }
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
      local: isLocalRequest(req),
      dataVersion: store.info().version,
      holidays: holidayJob.snapshot()
    });
    return true;
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readJson(req);
    const s = auth.login(body.u, body.p, clientIp(req));
    if (s && s.blocked) {
      const secs = Math.max(1, Math.ceil(s.retryAfter / 1000));
      log('登录被限流：' + String(body.u || '') + ' @ ' + clientIp(req) + '，还需 ' + secs + ' 秒');
      sendJson(res, 429, { error: '试错次数太多，请稍后再试', retryAfter: secs },
        { 'Retry-After': String(secs) });
      return true;
    }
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

  /* ---- 角色边界 ----
   * 登录开关单独处理：免登录时任何人都可以重新上锁（否则把自己关在外面），
   * 但其余管理接口一律只认管理员。普通成员仍可读写业务数据。 */
  if (needsAdmin(pathname) && me.role !== 'admin') {
    sendJson(res, 403, { error: '只有管理员能执行这个操作' });
    return true;
  }
  if (needsLocal(pathname) && !isLocalRequest(req)) {
    sendJson(res, 403, { error: '本地文件操作只能在运行服务的这台电脑上使用' });
    return true;
  }

  /* ---- 企业微信智能表格 Webhook ----
   * Webhook key 是写入密钥，只在服务端保存：GET 回显掩码，POST 存配置，push 才真正外网调用。 */
  if (pathname === '/api/wecom') {
    const tbl = (query.get('table') || 'task');
    if (method === 'GET') { sendJson(res, 200, tbl === 'all' ? { tables: wecom.list() } : wecom.getTable(tbl)); return true; }
    if (method === 'POST') {
      const body = await readJson(req);
      try { sendJson(res, 200, wecom.setTable(tbl, body)); }
      catch (e) { sendJson(res, 400, { error: e.message }); }
      return true;
    }
    if (method === 'DELETE') { sendJson(res, 200, wecom.clearTable(tbl)); return true; }
  }
  if (pathname === '/api/wecom/push' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecom.push(body.records, body.table)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/test' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecom.test(body.table)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  /* ---- 表格清单：任意多张智能表格 ----
   * 「+」新建一张、改名/换数据源、删表都走这里；内置 task / project 两张由 setTable 兼容处理。 */
  if (pathname === '/api/wecom/tables' && method === 'GET') {
    sendJson(res, 200, { tables: wecom.list(), sources: require('./wecom.js').SOURCES });
    return true;
  }
  if (pathname === '/api/wecom/tables' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, wecom.addTable(body)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/tables/remove' && method === 'POST') {
    const body = await readJson(req);
    try {
      const out = wecom.removeTable(String(body.table || ''));
      wecomTable.forget(String(body.table || ''));
      sendJson(res, 200, out);
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  /* ---- 自建表推送：预览 / 推送 / 清标记 / 状态（数据源决定取哪些行） ---- */
  if (pathname === '/api/wecom/table/status' && method === 'GET') {
    try { sendJson(res, 200, await wecomTable.status(query.get('table') || '')); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/table/preview' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecomTable.preview(String(body.table || ''), { force: !!body.force })); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/table/push' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecomTable.push(String(body.table || ''), { force: !!body.force })); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/table/clear' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecomTable.clear(String(body.table || ''))); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  /* 每周日自动同步：配置 / 状态 / 手动预览 / 手动确认 / 立即跑一次 / 清标记 */
  if (pathname === '/api/wecom/sync' && method === 'GET') {
    sendJson(res, 200, await wecomSync.status()); return true;
  }
  if (pathname === '/api/wecom/sync/settings' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, wecomSync.setSettings(body)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/sync/preview' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecomSync.preview(body.week, { force: !!body.force })); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/sync/push' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await wecomSync.pushRecords(body.records, body.planIds)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/sync/run' && method === 'POST') {
    try { sendJson(res, 200, await wecomSync.runWeekly()); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  /* 立即跑一次增量推送（不用等下一次保存）：只写新建/有改动的安排 */
  if (pathname === '/api/wecom/sync/auto' && method === 'POST') {
    try { sendJson(res, 200, await wecomSync.runAuto()); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/sync/clear' && method === 'POST') {
    sendJson(res, 200, await wecomSync.clearPushed()); return true;
  }
  /* 项目信息表同步：状态 / 预览 / 确认推送 / 清标记 */
  if (pathname === '/api/wecom/project' && method === 'GET') {
    sendJson(res, 200, await projectSync.status()); return true;
  }
  if (pathname === '/api/wecom/project/settings' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, projectSync.setSettings(body)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  /* 立即跑一次项目表自动同步：只写新建/内容有改动的项目 */
  if (pathname === '/api/wecom/project/auto' && method === 'POST') {
    try { sendJson(res, 200, await projectSync.runAuto()); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/project/preview' && method === 'POST') {
    /* force=1 → 忽略内容指纹，全部按更新推送（企微表被手动改脏后强制覆盖用） */
    const force = query.get('force') === '1';
    try { sendJson(res, 200, await projectSync.preview({ force })); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/project/push' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await projectSync.pushRecords(body.records, body.projectIds)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/project/clear' && method === 'POST') {
    sendJson(res, 200, await projectSync.clear()); return true;
  }
  /* ---- 到期主动提醒（企业微信群机器人）----
   * bot 配置单独读写；提醒的开关/时间/阈值/范围/预览/推送/清指纹走 expiryRemind。 */
  if (pathname === '/api/wecom/bot' && method === 'GET') {
    sendJson(res, 200, wecom.getBot()); return true;
  }
  if (pathname === '/api/wecom/bot' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, wecom.setBot(body)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/wecom/bot/clear' && method === 'POST') {
    sendJson(res, 200, wecom.clearBot()); return true;
  }
  if (pathname === '/api/expiry-remind' && method === 'GET') {
    sendJson(res, 200, expiryRemind.status()); return true;
  }
  if (pathname === '/api/expiry-remind/settings' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, expiryRemind.setSettings(body)); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/expiry-remind/preview' && method === 'POST') {
    try { sendJson(res, 200, await expiryRemind.preview()); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/expiry-remind/send' && method === 'POST') {
    const body = await readJson(req);
    try { sendJson(res, 200, await expiryRemind.runAuto({ force: !!body.force })); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/expiry-remind/test' && method === 'POST') {
    try { sendJson(res, 200, await expiryRemind.sendTest()); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (pathname === '/api/expiry-remind/clear' && method === 'POST') {
    sendJson(res, 200, expiryRemind.clearSent()); return true;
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
    /* 开了「实时推送」就顺手排一次增量同步（节流、不阻塞保存、也不写库，不会引发版本冲突） */
    try { wecomSync.onDataSaved(); } catch (e) { log('实时推送调度失败：' + e.message); }
    /* 项目信息表同样支持「保存后自动同步」（开关在前端控制，未开时这里直接返回） */
    try { projectSync.onDataSaved(); } catch (e) { log('项目实时同步调度失败：' + e.message); }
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

  /* ---- 恢复演练（只读，不覆盖当前库）----
   * 校验完整备份包：解包、逐字节 SHA-256、引用完整性、表 / 行数。
   * 只回结论，不动任何文件；用来在平时确认「这份备份真能恢复」。 */
  if (pathname === '/api/db/verify-backup' && method === 'POST') {
    const body = await readJson(req);
    try {
      const report = await backupJob.verifyFile(body.name);
      log('恢复演练通过：' + report.name + '（' + report.tables + ' 表 / ' + report.rows + ' 条 / ' + report.files + ' 份原件）');
      sendJson(res, 200, report);
    } catch (e) { sendJson(res, e.status || 422, { error: e.message }); }
    return true;
  }

  /* ---- 清空 / 载入前的安全闸门 ----
   * 任何登录用户都能问一句「现在有没有可用备份」，但只回结论与时间，不下发文件名。
   * 完整备份（含附件的 zip）才算数；数据库历史版本只作为提示，不能顶替完整备份。 */
  if (pathname === '/api/backup/state' && method === 'GET') {
    const st = backupJob.status();
    const full = Array.isArray(st.files) ? st.files : [];
    const versions = me.role === 'admin' ? store.backups() : [];
    const newest = full.slice().sort((a, b) => b.at - a.at)[0] || null;
    const info = store.info();
    sendJson(res, 200, {
      ok: true,
      hasBackup: !!newest,
      fullCount: full.length,
      lastAt: newest ? newest.at : 0,
      lastName: newest ? newest.name : '',
      lastSize: newest ? newest.size : 0,
      /* 数据库历史版本：不含附件，只用来解释「为什么还不能清空」 */
      versionCount: versions.length,
      lastVersionAt: versions.length ? versions[0].at : 0,
      enabled: !!st.enabled,
      time: st.time || '',
      canBackup: me.role === 'admin',
      savedAt: info.savedAt || 0,
      rows: info.rows || 0
    });
    return true;
  }
  /* ---- 知识库 → .md 文件（单向派生，随时可从数据库重建）---- */
  if (pathname === '/api/knmd/status' && method === 'GET') {
    sendJson(res, 200, Object.assign({ ok: true }, knmd.status())); return true;
  }
  if (pathname === '/api/knmd/sync' && method === 'POST') {
    const r = await knmd.sync();
    sendJson(res, r.ok ? 200 : 500, Object.assign({ ok: !!r.ok }, r)); return true;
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
    /* 两条链一起列：① Markdown 粘贴截图 data/uploads（按项目分目录）
     *              ② 常用资源 / 图片资源上传的原件 data/files（按 fileId 反查） */
    const uploadList = mdimg.list();
    const uploadGroups = mdimg.groups().map(g => Object.assign({ source: 'upload' }, g));
    const resourceImages = files.listImages();
    const groups = uploadGroups.slice();
    if (resourceImages.length) {
      groups.push({ projectId: '__resource__', projectName: '图片资源 / 常用资源上传',
        folder: path.relative(ROOT, files.root).replace(/\\/g, '/') || 'data/files',
        source: 'resource', count: resourceImages.length,
        bytes: resourceImages.reduce((n, r) => n + (r.size || 0), 0),
        files: resourceImages.map(r => ({ id: r.fileId, fileId: r.fileId, file: r.name || r.fileId,
          name: r.name, size: r.size, at: r.at })) });
    }
    const bytes = uploadList.reduce((n, r) => n + (r.size || 0), 0) +
      resourceImages.reduce((n, r) => n + (r.size || 0), 0);
    sendJson(res, 200, { total: uploadList.length + resourceImages.length, bytes, groups,
      root: shown || 'uploads', uploadTotal: uploadList.length, resourceTotal: resourceImages.length });
    return true;
  }

  const mdimgDel = /^\/api\/mdimg\/([a-f0-9]{16})$/.exec(pathname);
  if (mdimgDel && method === 'DELETE') {
    const exists = !!mdimg.get(mdimgDel[1]) || !!files.getByFileId(mdimgDel[1]);
    sendJson(res, 200, { ok: true, retained: true, exists, message: '为避免破坏现有引用，原图片保留，不执行物理删除' });
    return true;
  }

  /* ---- 受控清理：只删「当前业务数据确实没引用」的文件 ----
   * 唯一用途是恢复完整备份失败后的回滚：那批文件是本次刚上传的暂存件，
   * 不清理就会在 data/files 里越攒越多。这里不做「调用方说删就删」，
   * 而是逐份查当前数据库：只要编号还出现在业务数据里，一律保留。 */
  if (pathname === '/api/files/purge' && method === 'POST') {
    let body = null;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: '请求体不合法' }); return true; }
    const images = Array.isArray(body && body.images) ? body.images : [];
    const plain = Array.isArray(body && body.files) ? body.files : [];
    if (!images.length && !plain.length) { sendJson(res, 400, { error: '没有要清理的文件' }); return true; }
    if (images.length + plain.length > 200) { sendJson(res, 413, { error: '一次最多清理 200 份文件' }); return true; }
    if (images.some(id => typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id))) {
      sendJson(res, 400, { error: '图片编号不合法' }); return true;
    }
    if (plain.some(ref => !ref || !Object.hasOwn({ license: 1, attachment: 1 }, ref.kind) ||
        typeof ref.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(ref.id))) {
      sendJson(res, 400, { error: '文件种类或编号不合法' }); return true;
    }
    let raw;
    try {
      const cur = store.read();
      /* 还没有数据库（全新安装）时按“没有引用”处理；读失败才算异常，一律不删 */
      raw = cur && cur.bytes ? cur.bytes.toString('utf8') : '';
    } catch (e) { sendJson(res, 409, { error: '读取当前业务数据失败，未删除任何文件' }); return true; }
    const removed = [], retained = [], missing = [];
    const keep = label => retained.push(label);
    const gone = label => removed.push(label);
    for (const id of images) {
      const got = files.getByFileId(id);
      if (!got) { missing.push(id); continue; }
      if (raw.includes(id) || raw.includes(got.rec.id)) { keep(id); continue; }
      files.remove('img', got.rec.id) ? gone(id) : keep(id);
    }
    for (const ref of plain) {
      const label = ref.kind + ':' + ref.id;
      if (raw.includes(ref.id)) { keep(label); continue; }
      const legacy = mdimg.get(ref.id);           // 图片资源链里同编号的截图
      if (legacy) { mdimg.remove(ref.id) ? gone(label) : keep(label); continue; }
      if (!files.get(ref.kind, ref.id)) { missing.push(label); continue; }
      files.remove(ref.kind, ref.id) ? gone(label) : keep(label);
    }
    if (removed.length || retained.length) {
      log('受控清理暂存文件：删除 ' + removed.length + ' 份，保留 ' + retained.length + ' 份 by ' + me.u);
    }
    sendJson(res, 200, { ok: true, removed, retained, missing,
      message: '已删除 ' + removed.length + ' 份未被引用的暂存文件' + (retained.length ? '，保留 ' + retained.length + ' 份仍被引用的' : '') });
    return true;
  }


  /* ---- 浏览本机目录（只列子目录，不读文件内容） ----
   * 网页拿不到本地绝对路径，所以由本机服务端列目录给前端选择；选中后前端自动回填路径。 */
  if (pathname === '/api/docpath/list' && method === 'POST') {
    const body = await readJson(req);
    const raw = String((body && body.path) || '').trim();
    if (raw.length > 300) { sendJson(res, 400, { error: '路径过长' }); return true; }
    if (!raw) {
      const drives = [];
      if (process.platform === 'win32') {
        const sys = String(process.env.SystemDrive || 'C:').slice(0, 2).toUpperCase();
        const letters = [sys].concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(c => c + ':').filter(x => x !== sys));
        letters.forEach(d => {
          const p = d + '\\';
          try { if (fs.statSync(p).isDirectory()) drives.push(p); } catch (e) {}
        });
      } else {
        drives.push('/');
      }
      sendJson(res, 200, { path: '', parent: '', dirs: drives, truncated: false });
      return true;
    }
    if (!/^[a-zA-Z]:[\\/]/.test(raw) && !/^\\\\/.test(raw) && !raw.startsWith('/')) {
      sendJson(res, 400, { error: '不是绝对路径' }); return true;
    }
    let target;
    try { target = path.resolve(raw); } catch (e) { sendJson(res, 400, { error: '路径不合法' }); return true; }
    let st;
    try { st = fs.statSync(target); } catch (e) { sendJson(res, 404, { error: '这个文件夹不存在，可能被移动或改名了' }); return true; }
    if (!st.isDirectory()) { sendJson(res, 400, { error: '这个路径是文件，不是文件夹' }); return true; }
    const dirs = [];
    let entries = [];
    try { entries = fs.readdirSync(target, { withFileTypes: true }); }
    catch (e) { sendJson(res, 403, { error: '没有权限读取这个文件夹' }); return true; }
    for (const ent of entries) {
      if (dirs.length >= 500) break;
      try {
        const full = path.join(target, ent.name);
        if (ent.isDirectory() || (ent.isSymbolicLink() && fs.statSync(full).isDirectory())) dirs.push(ent.name);
      } catch (e) {}
    }
    dirs.sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }));
    const parent = path.parse(target).root === target ? '' : path.dirname(target);
    sendJson(res, 200, { path: target, parent: parent, dirs: dirs, truncated: dirs.length >= 500 });
    return true;
  }

  /* ---- 打开本地资料文件夹 ----
   * 工作台只存清单与状态，合同原件 / 图纸 / 安装包这些大文件留在本地目录里。
   * 浏览器不允许网页直跳 file://（Chrome 会报 Not allowed to load local resource），
   * 所以由本机服务端替用户唤起资源管理器。
   *
   * 以前只校验「绝对路径存在」，等于给本机上任意目录开了一个按钮；现在和
   * /api/files/open 同一套收口：必须带项目 id，目标必须落在该项目登记的
   * docPath 内（realpath 后比，符号链接也绕不过去），盘符根和文件一律拒绝。
   * 用 spawn 传参数数组，不经 shell，路径里的 & | ^ 不会被当成命令。 */
  if (pathname === '/api/docpath/open' && method === 'POST') {
    let body = null;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: '请求体不合法' }); return true; }
    const pid = String((body && body.projectId) || '').trim();
    const raw = String((body && body.path) || '').trim();
    if (!pid || pid.length > 200) { sendJson(res, 400, { error: '缺少项目 id' }); return true; }
    if (!raw || raw.length > 500) { sendJson(res, 400, { error: '路径为空或过长' }); return true; }
    if (!/^[a-zA-Z]:[\\/]/.test(raw) && !/^\\\\/.test(raw) && !raw.startsWith('/')) {
      sendJson(res, 400, { error: '不是绝对路径' }); return true;
    }
    let target;
    try { target = path.resolve(raw); } catch (e) { sendJson(res, 400, { error: '路径不合法' }); return true; }
    if (path.parse(target).root === target) { sendJson(res, 400, { error: '不能直接打开盘符根目录' }); return true; }
    let st;
    try { st = fs.statSync(target); } catch (e) { sendJson(res, 404, { error: '这个文件夹不存在，可能被移动或改名了' }); return true; }
    if (!st.isDirectory()) { sendJson(res, 400, { error: '这个路径是文件，不是文件夹' }); return true; }
    /* 从库里现读项目登记的目录，不信前端传来的任何「根目录」 */
    let root = '';
    try { root = await projectDocPath(pid); }
    catch (e) { sendJson(res, 500, { error: '读取项目档案失败：' + e.message }); return true; }
    if (!root) { sendJson(res, 404, { error: '这个项目还没登记资料文件夹' }); return true; }
    let rootReal, targetReal;
    try { rootReal = fs.realpathSync(path.resolve(root)); }
    catch (e) { sendJson(res, 404, { error: '项目登记的资料文件夹已不存在' }); return true; }
    try { targetReal = fs.realpathSync(target); }
    catch (e) { sendJson(res, 404, { error: '这个文件夹读不到，可能被移动或改名了' }); return true; }
    const rel = path.relative(rootReal, targetReal);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      sendJson(res, 403, { error: '这个文件夹不在项目登记的资料文件夹里' }); return true;
    }
    /* 自动化测试里不让它真的弹窗：WB_DOCPATH_DRYRUN=1 时只校验不唤起 */
    if (process.env.WB_DOCPATH_DRYRUN === '1') {
      sendJson(res, 200, { ok: true, path: targetReal, dryRun: true }); return true;
    }
    try {
      const cmd = process.platform === 'win32' ? 'explorer.exe'
        : process.platform === 'darwin' ? 'open' : 'xdg-open';
      const child = require('child_process').spawn(cmd, [targetReal], { stdio: 'ignore' });
      /* explorer.exe 打开成功也常返回 1，不能拿退出码判断成败；不监听 exit，也不让子进程拖住服务 */
      child.on('error', () => {});
      child.unref();
      log('打开资料文件夹：' + targetReal + '（项目 ' + pid + '）by ' + me.u);
      sendJson(res, 200, { ok: true, path: targetReal });
    } catch (e) {
      sendJson(res, 500, { error: '唤起资源管理器失败：' + e.message });
    }
    return true;
  }

  /* ---- 打开项目资料目录里的某个文件（用系统默认程序） ----
   * 文件中心的本地文件行从「纯文字」变成「点一下就打开原件」。
   * 浏览器不能自己起本地程序，只能由服务端代劳；也正因为能起程序，
   * 限制比扫描更死：必须登录、必须带项目 id、路径必须落在该项目登记的
   * docPath 内、必须是真实文件。目录会被移走，所以属主目录也要现读现校验。 */
  if (pathname === '/api/files/open' && method === 'POST') {
    let body = null;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: '请求体不合法' }); return true; }
    const pid = String((body && body.projectId) || '').trim();
    const raw = String((body && body.path) || '').trim();
    if (!pid || !raw || pid.length > 200 || raw.length > 500) {
      sendJson(res, 400, { error: '缺少项目或文件路径' }); return true;
    }
    if (!/^[a-zA-Z]:[\\/]/.test(raw) && !/^\\\\/.test(raw) && !raw.startsWith('/')) {
      sendJson(res, 400, { error: '不是绝对路径' }); return true;
    }
    /* 从库里读该项目的登记目录，绝不相信前端传来的「根目录」 */
    let root = '';
    try { root = await projectDocPath(pid); }
    catch (e) { sendJson(res, 500, { error: '读取项目档案失败：' + e.message }); return true; }
    if (!root) { sendJson(res, 404, { error: '这个项目还没登记资料文件夹' }); return true; }

    let target, rootReal, targetReal;
    try { target = path.resolve(raw); } catch (e) { sendJson(res, 400, { error: '路径不合法' }); return true; }
    try { rootReal = fs.realpathSync(path.resolve(root)); }
    catch (e) { sendJson(res, 404, { error: '项目登记的资料文件夹已不存在' }); return true; }
    try { targetReal = fs.realpathSync(target); }
    catch (e) { sendJson(res, 404, { error: '这个文件不存在，可能被移动或改名了' }); return true; }
    const within = base => {
      const rel = path.relative(base, targetReal);
      return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    };
    if (!within(rootReal)) {
      sendJson(res, 403, { error: '这个文件不在项目登记的资料文件夹里' }); return true;
    }
    let st;
    try { st = fs.statSync(targetReal); } catch (e) { sendJson(res, 404, { error: '文件读不到' }); return true; }
    if (!st.isFile()) { sendJson(res, 400, { error: '这是一个文件夹，不是文件' }); return true; }

    if (process.env.WB_DOCPATH_DRYRUN === '1') {
      sendJson(res, 200, { ok: true, path: targetReal, dryRun: true }); return true;
    }
    try {
      const cmd = process.platform === 'win32' ? 'explorer.exe'
        : process.platform === 'darwin' ? 'open' : 'xdg-open';
      const child = require('child_process').spawn(cmd, [targetReal], { stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
      log('打开项目文件：' + targetReal + ' by ' + me.u);
      sendJson(res, 200, { ok: true, path: targetReal });
    } catch (e) {
      sendJson(res, 500, { error: '唤起默认程序失败：' + e.message });
    }
    return true;
  }

  /* ---- 扫描本地资料目录（只读一层清单，不读文件内容） ----
   * 文件中心要把「本地文件夹」从一串路径变成看得见的东西：里面有几个文件、多大、
   * 最近什么时候动过。不递归、不读内容 —— 这一层就是「够用」和「越界」的分界。
   * 目录来自项目档案里人工填的 docPath，也来自文件中心里现场指定的文件夹，
   * 所以这里不收白名单；靠的是：必须登录、批量上限、单目录上限、全量记日志。 */
  if (pathname === '/api/files/scan' && method === 'POST') {
    let body = null;
    try { body = await readJson(req); } catch (e) { sendJson(res, 400, { error: '请求体不合法' }); return true; }
    const paths = Array.isArray(body && body.paths) ? body.paths : [];
    if (!paths.length) { sendJson(res, 400, { error: '没有要检查的目录' }); return true; }
    if (paths.length > 50) { sendJson(res, 413, { error: '一次最多检查 50 个目录' }); return true; }
    const DETAIL_MAX = 200;      // 明细（前端能看到的行）
    const SCAN_MAX = 2000;       // 计数上限：再大就不数了，避免把服务拖住
    const dirs = paths.map(raw => {
      const one = { path: '', exists: false, error: '', count: 0, fileCount: 0, dirCount: 0,
        bytes: 0, newest: 0, files: [], truncated: false, more: false };
      if (typeof raw !== 'string') { one.error = '路径不合法'; return one; }
      const p = raw.trim();
      if (!p) { one.error = '路径为空'; return one; }
      if (p.length > 300) { one.error = '路径过长'; return one; }
      one.path = p;
      if (!/^[a-zA-Z]:[\\/]/.test(p) && !/^\\\\/.test(p) && !p.startsWith('/')) { one.error = '不是绝对路径'; return one; }
      let target;
      try { target = path.resolve(p); } catch (e) { one.error = '路径不合法'; return one; }
      one.path = target;
      if (path.parse(target).root === target) { one.error = '这是盘符根目录，不扫描'; return one; }
      let st;
      try { st = fs.statSync(target); } catch (e) { one.error = '文件夹不存在，可能被移动或改名了'; return one; }
      if (!st.isDirectory()) { one.error = '这个路径是文件，不是文件夹'; return one; }
      let entries = [];
      try { entries = fs.readdirSync(target, { withFileTypes: true }); }
      catch (e) { one.error = '没有权限读取这个文件夹'; return one; }
      one.exists = true;
      const detail = [];
      for (const ent of entries) {
        if (one.count >= SCAN_MAX) { one.more = true; break; }
        const full = path.join(target, ent.name);
        let s = null;
        try { s = fs.statSync(full); } catch (e) { continue; }
        const isDir = s.isDirectory();
        one.count++;
        if (isDir) one.dirCount++; else { one.fileCount++; one.bytes += s.size; }
        if (s.mtimeMs > one.newest) one.newest = Math.round(s.mtimeMs);
        if (detail.length < DETAIL_MAX) {
          detail.push({ name: ent.name.slice(0, 200), size: isDir ? 0 : s.size,
            dir: isDir, at: Math.round(s.mtimeMs) });
        } else one.truncated = true;
      }
      /* 最近动过的排前面：文件中心默认就想知道「这份资料最后更新到哪一步」 */
      detail.sort((a, b) => (b.dir - a.dir) || (b.at - a.at));
      one.files = detail;
      return one;
    });
    log('扫描资料目录 ' + dirs.length + ' 个 by ' + me.u);
    sendJson(res, 200, { ok: true, dirs });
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
    const needLogin = settings.get().requireLogin !== false;
    /* 免登录模式下已经点过「进入」了，再来 /login 就直接回应用，不必多点一次 */
    if (!needLogin && cookies(req)[ENTRY_COOKIE] === '1') {
      res.writeHead(302, { Location: '/' });
      res.end();
      return;
    }
    const next = safeNextPath(u.searchParams.get('next') || '/');
    sendBytes(res, 200, Buffer.from(loginPage(next, needLogin), 'utf8'), 'text/html; charset=utf-8');
    return;
  }

  /* 免登录模式的「点一下进入」：记一个会话级 cookie 再跳过去。
     用 cookie 而不是 URL 参数，是为了刷新页面不会被再弹回入场页。 */
  if (pathname === '/enter') {
    const next = safeNextPath(u.searchParams.get('next') || '/');
    if (!settings.get().requireLogin) {
      res.writeHead(302, {
        'Location': next,
        'Set-Cookie': ENTRY_COOKIE + '=1; Path=/; SameSite=Lax'
      });
      res.end();
      return;
    }
    res.writeHead(302, { Location: '/login?next=' + encodeURIComponent(next) });
    res.end();
    return;
  }

  /* 首页要登录；其余静态资源放行（js/css 本身不含数据） */
  if (pathname === '/' || pathname === '/index.html') {
    if (!settings.get().requireLogin) {
      /* 免登录也先看一眼入场页：点过才放行；?entry=1 可以强制再看一次 */
      const entered = cookies(req)[ENTRY_COOKIE] === '1';
      const force = u.searchParams.has('entry');
      if (!entered && !force && !isAutomated(req)) {
        const next = safeNextPath(pathname);
        sendBytes(res, 200, Buffer.from(loginPage(next, false), 'utf8'), 'text/html; charset=utf-8');
        return;
      }
    } else if (!currentUser(req)) {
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

/* 主用出口地址：UDP connect 不会真的发包，只是让系统按默认路由选出主网卡。
   这台机器常挂着虚拟机 / VPN 网卡，按名字筛完还是有好几个 192.168.x，
   拿不到就返回空串，上层退回按网段排序。 */
function primaryLocalIp() {
  return new Promise(resolve => {
    let done = false;
    let sock = null;
    const finish = ip => {
      if (done) return;
      done = true;
      try { if (sock) sock.close(); } catch (e) { /* 已关闭 */ }
      resolve(ip || '');
    };
    try {
      sock = require('dgram').createSocket('udp4');
      sock.on('error', () => finish(''));
      const timer = setTimeout(() => finish(''), 600);
      if (timer.unref) timer.unref();
      sock.connect(53, '223.5.5.5', () => {
        clearTimeout(timer);
        try { finish(sock.address().address); } catch (e) { finish(''); }
      });
    } catch (e) { finish(''); }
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
  const primary = await primaryLocalIp();
  const hits = await Promise.all(cand.map(c => probeSelf(c.ip, port).then(ok => ({ c: c, ok: ok }))));
  const live = hits.filter(h => h.ok).map(h => h.c);
  /* Windows 上「连自己」的包根本不出网卡，VMware 那种断开的虚拟网卡也测得出 200，
     所以光靠探测区分不了真假 —— 再按适配器名筛一层。万一全被误判成虚拟网卡，
     宁可把探测结果全给出来，也不要一个都不显示。 */
  const real = live.filter(c => !VIRTUAL_IF.test(c.name));
  const out = real.length ? real : live;
  out.forEach(c => { c.primary = !!primary && c.ip === primary; });
  const rank = ip => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : 2);
  out.sort((a, b) => (b.primary - a.primary) || (rank(a.ip) - rank(b.ip)) || a.ip.localeCompare(b.ip));
  return out;
}

/* 端口被占用就直接失败退出，不再往后顺延。
   顺手换成 8788，浏览器 / 书签 / 发给同事的地址都还是 8787，进程却在 8788 上活着 ——
   表现就是「服务挂了」，还查不到原因。要换端口请显式设 PORT 环境变量。 */
const tryPort = PORT;
function listen() {
  server.once('error', err => {
    if (err.code === 'EADDRINUSE') {
      log('');
      log('启动失败：端口 ' + tryPort + ' 已被占用（大概还有一个实例没退）。');
      log('  1) 查占用进程：netstat -ano | findstr :' + tryPort);
      log('  2) 结束它：taskkill /F /PID <上面最后一列的数字>');
      log('  真要换端口：先设 PORT 环境变量再启动，例如 set PORT=8790');
      log('');
      process.exit(1);
    }
    log('启动失败：' + err.message);
    process.exit(1);
  });
  server.listen(tryPort, '0.0.0.0', async () => {
    const lines = ['', '  项目工作台服务已启动', ''];
    lines.push('    本机    http://localhost:' + tryPort + '/');
    const lans = await lanAddresses(tryPort);
    if (lans.length) {
      lans.forEach(a => lines.push('    局域网  http://' + a.ip + ':' + tryPort + '/' +
        (a.primary ? '   ← 同一网络下的同事用这个' : '')));
      if (lans.length > 1) lines.push('            （列了多块网卡；给同事发地址时用标了箭头的那条，连不通再换一条）');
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
      lines.push('  想要别人先登录：右上角点「免登录」→ 打开登录保护，或双击 登录保护.bat');
    } else {
      lines.push('', '  局域网已开放：同事打开上面的地址会先要求登录（用工作台的账号密码）。');
      lines.push('  别人打不开时，多半是这台电脑的防火墙拦了 ' + tryPort + ' 端口 ——');
      lines.push('  双击 允许局域网访问.bat（需要管理员权限）放行一次即可。');
    }
    lines.push('', '  按 Ctrl+C 停止服务', '');
    lines.forEach(log);
    holidayJob.start();
    backupJob.start();
    wecomSync.start();
    projectSync.start();
    expiryRemind.start();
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
  try { wecomSync.stop(); } catch (e) { /* 忽略 */ }
  try { projectSync.stop(); } catch (e) { /* 忽略 */ }
  try { expiryRemind.stop(); } catch (e) { /* 忽略 */ }
  server.close(() => { log('已停止'); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', e => { log('未捕获异常：' + ((e && e.stack) || e)); });
process.on('unhandledRejection', e => { log('未处理的 Promise 拒绝：' + ((e && e.message) || e)); });
