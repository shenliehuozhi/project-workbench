/* P0 完整备份 E2E（Node >= 22，Chrome）：node tests/e2e-fullbackup.cjs
 * 只使用临时数据、截图目录、下载目录与全新 Chrome profiles；不连接已有服务/CDP。
 * 默认保留单独的临时 diagnostics 目录（截图与错误日志），其绝对路径打印到 stdout。
 * 业务模块尚未实现时应明确失败，不跳过断言；只检查语法：node --check tests/e2e-fullbackup.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const FullBackup = require('../fullbackup.js');

const ROOT = path.resolve(__dirname, '..');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FORBIDDEN_PORT = 8787;
const children = [], servers = [], browsers = [], diagnostics = [], screenshots = [];
let temp, artifacts, cleanupTask, passed = 0;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function pass(label) { passed++; console.log('PASS ' + label); }
async function waitFor(fn, label, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(80);
  }
  throw new Error('等待超时：' + label);
}
function loopback(port) {
  assert(Number.isInteger(port) && port > 0 && port !== FORBIDDEN_PORT, '禁止连接真实 8787 服务');
  return 'http://127.0.0.1:' + port;
}
function childEnv(extra = {}) {
  // Windows 环境变量名不区分大小写；也移除可能向新 Node 进程注入代码的 NODE_OPTIONS。
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !/^(WB_DATA_DIR|WB_MDIMG_DIR|PORT|NODE_OPTIONS)$/i.test(k)));
  return Object.assign(env, extra);
}
function trackChild(child, label) {
  children.push(child);
  child.on('error', error => { child.testError = error; });
  for (const stream of [child.stdout, child.stderr]) {
    if (stream) stream.on('data', chunk => {
      if (diagnostics.length < 10000) diagnostics.push({ source: label, text: chunk.toString() });
    });
  }
  return child;
}

// 不列目录；只允许前端根文件和 vendor JS/WASM。拒绝路径穿越、符号链接以及 data/server。
function sourcePath(url) {
  let name;
  try { name = decodeURIComponent(new URL(url, 'http://127.0.0.1').pathname); } catch (_) { return null; }
  if (name === '/') name = '/index.html';
  if (!/^\/(?:[a-z0-9][a-z0-9._-]*\.(?:html|js|css)|vendor\/[a-z0-9][a-z0-9._-]*\.(?:js|wasm))$/i.test(name)) return null;
  if (name.includes('..')) return null;
  return path.resolve(ROOT, '.' + name);
}
async function staticServer() {
  const server = http.createServer((req, res) => {
    // 返回非 Workbench 的 health，令 DB 真正选择 local 后端（不篡改 DB.mode）。
    if (req.url === '/api/health') {
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"isolated static"}'); return;
    }
    const filename = sourcePath(req.url);
    if (!filename || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(403); res.end(); return; }
    try {
      const rel = path.relative(ROOT, filename);
      if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('outside root');
      const parts = rel.split(path.sep);
      let current = ROOT;
      for (const part of parts) {
        current = path.join(current, part);
        if (fs.lstatSync(current).isSymbolicLink()) throw new Error('symlink');
      }
      if (!fs.statSync(filename).isFile()) throw new Error('not file');
      const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm' }[path.extname(filename)];
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(filename).on('error', () => res.destroy()).pipe(res);
    } catch (_) { res.writeHead(404); res.end(); }
  });
  servers.push(server);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = loopback(server.address().port);
  for (const url of ['/data/__e2e_blocked__', '/server/server.js', '/%2e%2e/data/__e2e_blocked__']) {
    const response = await fetch(origin + url);
    assert.equal(response.status, 403, '静态服务器必须阻止私有目录');
  }
  return origin;
}

async function applicationServer() {
  const dataDir = path.join(temp, 'server-data'), imageDir = path.join(temp, 'server-images');
  fs.mkdirSync(dataDir); fs.mkdirSync(imageDir);
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ requireLogin: false }));
  require('../server/auth.js').createAuth(dataDir, () => {}).addUser('admin', 'isolated-migration-password', 'admin');
  // 仅在自己 spawn 的子进程中约束监听地址；现有 server.js 硬编码 0.0.0.0，不能直接使用。
  // IPC 回报实际绑定的随机端口，避免“先找空闲端口再被抢占”后误连其他进程。
  const boot = String.raw`
    const http = require('node:http'), path = require('node:path');
    const root = process.argv[1];
    require('node:os').networkInterfaces = () => ({});
    const listen = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      const callback = args.find(x => typeof x === 'function');
      this.once('listening', () => process.send({ port: this.address().port }));
      return listen.call(this, { host: '127.0.0.1', port: 0 }, callback);
    };
    const createServer = http.createServer;
    http.createServer = function (handler) {
      return createServer.call(http, (req, res) => {
        let p;
        try { p = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
        catch (_) { res.writeHead(400); res.end(); return; }
        const frontend = /^\/(?:[a-z0-9][a-z0-9._-]*\.(?:html|js|css)|vendor\/[a-z0-9][a-z0-9._-]*\.(?:js|wasm))$/i.test(p);
        if (p.includes('..') || !(p === '/' || p === '/login' || p.startsWith('/api/') || frontend)) {
          res.writeHead(403); res.end(); return;
        }
        handler(req, res);
      });
    };
    // 节假日联网与本次备份测试无关，禁用此子进程的后台定时任务，不修改项目配置。
    const jobs = require(path.join(root, 'server', 'jobs.js'));
    const make = jobs.createHolidayJob;
    jobs.createHolidayJob = (...args) => {
      const job = make(...args); job.start = () => {}; return job;
    };
    const backupJobs = require(path.join(root, 'server', 'backupjob.js'));
    const makeBackup = backupJobs.createBackupJob;
    backupJobs.createBackupJob = (...args) => {
      const job = makeBackup(...args); job.start = () => {}; return job;
    };
    require(path.join(root, 'server', 'server.js'));
  `;
  const child = trackChild(spawn(process.execPath, ['-e', boot, ROOT], {
    cwd: ROOT, env: childEnv({ PORT: '0', WB_DATA_DIR: dataDir, WB_MDIMG_DIR: imageDir }),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  }), 'isolated-server');
  /* 子进程要 require 整个服务端（本仓库在网络盘上，冷启动慢），失败时把 stderr 带出来，
     否则「启动超时」根本看不出是慢还是 require 崩了 */
  let childErr = '';
  child.stderr.on('data', chunk => { childErr = (childErr + String(chunk)).slice(-4000); });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('隔离服务 60 秒内没有报出端口。子进程 stderr：\n' + (childErr || '(空)'))), 60000);
    child.once('message', msg => { clearTimeout(timer); resolve(msg.port); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('隔离服务退出：' + code + '\n' + (childErr || ''))); });
  });
  const origin = loopback(port);
  const health = await (await fetch(origin + '/api/health')).json();
  assert.equal(health.app, 'project-workbench');
  return origin;
}

class CDP {
  constructor(socket) {
    this.socket = socket; this.seq = 0; this.pending = new Map(); this.listeners = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const task = this.pending.get(message.id);
        if (!task) return;
        clearTimeout(task.timer); this.pending.delete(message.id);
        if (message.error) task.reject(new Error(JSON.stringify(message.error)));
        else task.resolve(message.result || {});
      } else for (const handler of this.listeners.get(message.method) || []) handler(message.params);
    });
    socket.addEventListener('close', () => {
      for (const task of this.pending.values()) { clearTimeout(task.timer); task.reject(new Error('CDP closed')); }
      this.pending.clear();
    });
  }
  static async connect(url) {
    const u = new URL(url);
    assert(['127.0.0.1', 'localhost'].includes(u.hostname) && Number(u.port) !== FORBIDDEN_PORT);
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { ws.close(); reject(new Error('CDP connect timeout')); }, 10000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connect failed')); }, { once: true });
    });
    return new CDP(ws);
  }
  on(method, callback) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(callback);
  }
  send(method, params = {}, timeout = 60000) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result && result.result.value;
  }
  close() { this.socket.close(); }
}

async function startBrowser(label, origin, mode) {
  const profile = path.join(temp, 'profile-' + label), downloads = path.join(temp, 'downloads-' + label);
  fs.mkdirSync(profile); fs.mkdirSync(downloads);
  const child = trackChild(spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--disable-features=Translate,MediaRouter', '--password-store=basic', '--window-size=1440,1000',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'], env: childEnv() }), label);
  const browser = { label, origin, mode, child, downloads, errors: [] };
  browsers.push(browser);
  const portFile = path.join(profile, 'DevToolsActivePort');
  const port = await waitFor(() => {
    if (child.testError) throw child.testError;
    if (child.exitCode !== null) throw new Error(label + ' Chrome 提前退出');
    if (!fs.existsSync(portFile)) return false;
    /* Windows 上 Chrome 正在写这个文件时会 EBUSY/EPERM，下一轮再读 */
    let text;
    try { text = fs.readFileSync(portFile, 'utf8'); } catch (e) {
      if (['EBUSY', 'EPERM', 'ENOENT'].includes(e.code)) return false;
      throw e;
    }
    const n = Number(text.split(/\r?\n/)[0]);
    return Number.isInteger(n) && n > 0 ? n : false;
  }, label + ' CDP');
  const endpoint = loopback(port);
  const version = await (await fetch(endpoint + '/json/version')).json();
  browser.control = await CDP.connect(version.webSocketDebuggerUrl);
  await browser.control.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
  const target = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
  browser.cdp = await CDP.connect(target.webSocketDebuggerUrl);
  browser.ev = expression => browser.cdp.evaluate(expression);
  browser.cdp.on('Runtime.consoleAPICalled', p => {
    if (p.type === 'error') browser.errors.push({ type: 'console.error', args: p.args, stack: p.stackTrace });
  });
  browser.cdp.on('Runtime.exceptionThrown', p => browser.errors.push({ type: 'runtime', detail: p.exceptionDetails }));
  // 页面只可访问自己的隔离 origin；包括运行时意外出现的 8787/file:// 请求也会被阻止。
  browser.cdp.on('Fetch.requestPaused', p => {
    const u = new URL(p.request.url);
    const local = u.origin === origin && Number(u.port) !== FORBIDDEN_PORT;
    const inMemory = ['data:', 'blob:', 'about:'].includes(u.protocol);
    const command = local || inMemory ? 'Fetch.continueRequest' : 'Fetch.failRequest';
    const params = local || inMemory ? { requestId: p.requestId } : { requestId: p.requestId, errorReason: 'BlockedByClient' };
    browser.cdp.send(command, params).catch(error => browser.errors.push({ type: 'interception', message: error.message }));
  });
  await browser.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await browser.cdp.send('Page.enable'); await browser.cdp.send('Runtime.enable');
  await browser.cdp.send('Page.navigate', { url: origin + '/' });
  await ready(browser);
  return browser;
}
/* boot 卡住时唯一能拿到线索的地方就是页面自己的状态。以前这里只报「等待超时：
   local-a app boot」，看不出是卡在连数据库、脚本没加载、还是 Fetch 拦截把资源挡了，
   排查得手工开浏览器看。现在超时会把快照打出来、截图留档，并记进 diagnostics.json。 */
async function bootSnapshot(browser) {
  try {
    return await browser.ev(`(() => {
      const safe = fn => { try { return fn(); } catch (e) { return '抛错: ' + e.message; } };
      const hint = document.getElementById('storageHint');
      const db = typeof DB === 'undefined' ? null : DB;
      const assets = performance.getEntriesByType('resource')
        .filter(r => r.name.indexOf('.js') > 0 || r.name.indexOf('.wasm') > 0)
        .map(r => r.name.split('/').pop() + ':' + Math.round(r.duration) + 'ms');
      return {
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: hint ? hint.textContent.trim().slice(0, 120) : '(没有 storageHint)',
        dbDeclared: typeof DB,
        dbStatus: db && db.status ? safe(() => JSON.stringify({ ready: db.status.ready, mode: db.status.mode,
          boot: db.status.boot, error: db.status.error, writeLocked: db.status.writeLocked })) : '(无)',
        dbModeFn: db && typeof db.mode === 'function' ? safe(() => db.mode()) : '(无)',
        secure: window.isSecureContext,
        hasIndexedDb: typeof indexedDB !== 'undefined',
        loadedAssets: assets,
        bodyText: ((document.body && document.body.textContent) || '').replace(/\\s+/g, ' ').trim().slice(0, 200)
      };
    })()`);
  } catch (error) { return { snapshotError: error.message }; }
}
/* 页面要加载 40 多个脚本、且是经典 <script> 串行加载（本仓库在网络盘上，实测单个
   xlsx.full.min.js 就要 47 秒，整体 boot 可能是分钟级）。这里给 3 分钟，超时也不猜：
   直接把页面状态打出来，是慢还是挂了看快照就知道。 */
async function waitBoot(browser, expr, label, timeout = 180000) {
  try {
    await waitFor(async () => { try { return await browser.ev(expr); } catch (_) { return false; } }, label, timeout);
  } catch (error) {
    const snapshot = await bootSnapshot(browser);
    diagnostics.push({ source: label, snapshot, errors: browser.errors.slice(-8) });
    try { await screenshot(browser, 'boot-timeout'); } catch (_) { /* 截图失败不影响报错 */ }
    throw new Error(label + '：' + Math.round(timeout / 1000) + ' 秒内没完成 boot。页面状态：' + JSON.stringify(snapshot, null, 2) +
      '\n页面错误：' + JSON.stringify(browser.errors.slice(-8), null, 2));
  }
}
async function ready(browser) {
  await waitBoot(browser,
    `document.readyState === 'complete' && !!document.body.dataset.boot && !!document.body.dataset.db`,
    browser.label + ' app boot');
  const status = await browser.ev(`({ mode: DB.mode(), engine: DB.status.mode, missing:
    ['FullBackup','createFullBackup','importFullBackupFile','backupNow','backupWriteNow'].filter(n => globalThis.eval('typeof ' + n) === 'undefined') })`);
  assert.equal(status.mode, browser.mode, browser.label + ' 必须使用真实后端模式');
  assert.notEqual(status.engine, 'memory', '测试必须持久落盘，不能接受内存兜底');
  assert.deepEqual(status.missing, [], 'P0 接口尚未完成');
  await browser.ev(`(${pageHarness.toString()})()`);
}
async function reload(browser) {
  await browser.cdp.send('Page.reload', { ignoreCache: true });
  await waitBoot(browser,
    `document.readyState === 'complete' && typeof window.__fb === 'undefined' && !!document.body.dataset.boot && !!document.body.dataset.db`,
    browser.label + ' reload');
  await ready(browser);
}
async function screenshot(browser, suffix) {
  if (!browser.cdp) return;
  const filename = path.join(artifacts, browser.label + '-' + suffix + '.png');
  const result = await browser.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 5000);
  fs.writeFileSync(filename, Buffer.from(result.data, 'base64')); screenshots.push(filename);
}

// 此函数完整序列化到隔离页面，不依赖 Node 闭包。
function pageHarness() {
  const T = window.__fb = {};
  T.assert = (ok, text) => { if (!ok) throw new Error('E2E: ' + text); };
  for (const key of ['pack', 'unpack', 'references', 'assertReferences']) T.assert(typeof FullBackup[key] === 'function', '缺 FullBackup.' + key);
  for (const key of ['encodeData', 'inspectFile', 'restoreFile', 'flush']) T.assert(typeof DB[key] === 'function', '缺 DB.' + key);
  T.assert(Number.isFinite(FullBackup.MAX_BYTES) && FullBackup.MAX_BYTES > 0, 'MAX_BYTES');
  T.bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  T.b64 = value => {
    const a = value instanceof Uint8Array ? value : new Uint8Array(value);
    let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
    return btoa(s);
  };
  T.blob64 = async blob => { T.assert(blob instanceof Blob, '缺原文件 Blob'); return T.b64(await blob.arrayBuffer()); };
  T.png = async color => {
    const canvas = document.createElement('canvas'); canvas.width = 24; canvas.height = 16;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 24, 16);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(3, 4, 6, 5);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    T.assert(blob && blob.type === 'image/png', 'canvas PNG'); return blob;
  };
  T.persist = async () => {
    const promise = save(); T.assert(promise && typeof promise.then === 'function', 'save 必须返回 Promise');
    T.assert(await promise !== false, 'save 失败'); T.assert(await DB.flush() !== false, 'flush 失败');
  };
  T.watch = promise => {
    T.assert(promise && typeof promise.then === 'function', '操作必须返回 Promise');
    T.task = { done: false };
    promise.then(value => { T.task = { done: true, value }; }, error => { T.task = { done: true, error: String(error.stack || error) }; });
  };
  T.seed = async () => {
    const lic = new Blob([Uint8Array.of(0, 1, 2, 65, 66, 255, 13, 10)], { type: 'application/octet-stream' });
    const att = new Blob([new TextEncoder().encode('isolated-fullbackup-attachment\n固定测试字节\n')], { type: 'text/plain' });
    const local = await T.png('#2357a1'), remote = await T.png('#b34d20');
    T.assert(await licPut('lictest', lic), 'licPut'); T.assert(await attPut('att-test', att), 'attPut');
    T.assert(await MD.imgPut('miFullBackupLocal', local), 'imgPut');
    await FileTransfer.put('img', 'miFullBackupLocal', local);
    const uploaded = await MD.uploadImageBlob(remote, 'ptest', '完整备份隔离项目', 'e2e-fixed-image');
    T.assert(uploaded.ok && /^[a-f0-9]{16}$/i.test(uploaded.j.id), '上传 file 图片');
    const vault = await CredVault.newVault('E2E-only-passphrase', 1000);
    const key = await CredVault.unlock('E2E-only-passphrase', vault);
    const credential = await CredVault.encrypt(key, 'E2E-only-secret');
    const at = 1735689600000;
    DATA = finalizeData(normalize({
      projects: [{ id: 'ptest', name: '完整备份隔离项目', code: 'E2E-ONLY', note: '非真实业务' }],
      people: [{ id: 'person-test', name: '隔离测试人员' }], plans: [], slots: [], batches: [], copies: [], tickets: [],
      assets: [{ id: 'asset-test', projectId: 'ptest', model: 'E2E device', sn: 'E2E-SN',
        licenses: [{ id: 'lictest', name: 'fixed.lic', size: lic.size, type: lic.type, uploadedAt: at }] }],
      attachments: [{ id: 'att-test', name: 'fixed.txt', type: att.type, size: att.size, uploadedAt: at,
        links: [{ type: 'project', id: 'ptest' }, { type: 'asset', id: 'asset-test' }] }],
      knowledge: [{ id: 'knowledge-test', title: '本机图片', body: '![local-source](img:miFullBackupLocal)',
        projectId: 'ptest', assetId: 'asset-test', logId: 'log-test', createdAt: at, updatedAt: at }],
      logs: [{ id: 'log-test', projectId: 'ptest', title: '服务端图片', date: '2025-01-01',
        detail: '![server-source](file:' + uploaded.j.id + ')', createdAt: at, updatedAt: at, updates: [] }],
      events: [{ id: 'event-test', at, subjectType: 'project', subjectId: 'ptest', text: 'typed attachment reference',
        links: [{ type: 'attach', id: 'att-test' }, { type: 'project', id: 'ptest' }] }],
      accounts: [{ id: 'account-test', projectId: 'ptest', assetId: 'asset-test', platform: 'E2E',
        username: 'test-only', credential, credEnc: 1 }],
      credVault: vault, templates: [], templatesSeeded: true
    }));
    cred.unlocked = false; cred.key = null; cred.plain = {};
    state.selectedProjectId = 'ptest'; state.view = 'data'; await T.persist(); render();
    return { data: JSON.parse(JSON.stringify(DATA)), vault, credential,
      lic: await T.blob64(lic), att: await T.blob64(att), local: await T.blob64(local), remote: await T.blob64(remote), remoteId: uploaded.j.id };
  };
  T.sentinels = async base64 => {
    const blob = new Blob([Uint8Array.of(222, 173, 190, 239, 0)], { type: 'application/octet-stream' });
    const bundle = await FullBackup.unpack(T.bytes(base64));
    // 与输入包使用相同 ID、不同字节：即使上一步恢复已重分配 ID，也能检出覆盖旧文件。
    for (const file of bundle.files) {
      const put = file.kind === 'license' ? licPut : file.kind === 'attachment' ? attPut : MD.imgPut;
      T.assert(await put(file.id, blob), '创建同 ID 原文件哨兵：' + file.kind);
    }
    DATA = finalizeData(normalize({ projects: [{ id: 'before-test', name: '恢复前隔离项目' }],
      people: [{ id: 'before-person', name: '原人员' }], templates: [], templatesSeeded: true }));
    state.selectedProjectId = 'before-test'; await T.persist(); render();
  };
  T.bundle = async () => {
    const bytes = await createFullBackup(); T.assert(bytes instanceof Uint8Array, 'createFullBackup -> Uint8Array');
    T.assert(bytes.length > 0 && bytes.length <= FullBackup.MAX_BYTES, '包大小');
    const bundle = await FullBackup.unpack(bytes), data = DB.inspectFile(bundle.database);
    FullBackup.assertReferences(data, bundle.files);
    T.assert(FullBackup.references(data).length === 4 && bundle.files.length === 4, '四份去重原文件');
    return T.b64(bytes);
  };
  T.snapshot = async () => {
    T.assert(await DB.flush() !== false, 'snapshot flush');
    const stores = [];
    const existing = await indexedDB.databases();
    for (const name of ['project_workbench_sqlite', 'project_workbench_licenses', 'project_workbench_attachments', 'project_workbench_mdimgs']) {
      if (!existing.some(x => x.name === name)) continue;
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(name); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      try {
        for (const store of Array.from(db.objectStoreNames)) {
          const values = await new Promise((resolve, reject) => {
            const out = [], tx = db.transaction(store, 'readonly');
            const req = tx.objectStore(store).openCursor();
            req.onsuccess = () => { const c = req.result; if (c) { out.push([c.key, c.value]); c.continue(); } };
            tx.oncomplete = () => resolve(out); tx.onerror = () => reject(tx.error);
          });
          for (const [id, v] of values) {
            const bytes = v instanceof Blob ? await T.blob64(v) :
              (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? T.b64(v) : JSON.stringify(v));
            stores.push({ store: name + '/' + store, id: String(id), bytes });
          }
        }
      } finally { db.close(); }
    }
    if (DB.mode() === 'server') {
      const response = await fetch('/api/mdimg/list'); T.assert(response.ok, '列表 GET');
      const list = await response.json();
      for (const file of list.groups.flatMap(g => g.files)) {
        const res = await fetch('/api/mdimg/file/' + file.id); T.assert(res.ok, '原图片 GET');
        stores.push({ store: 'server-images', id: file.id, bytes: T.b64(await res.arrayBuffer()) });
      }
      const res = await fetch('/api/db'); T.assert(res.ok, '数据库 GET');
      stores.push({ store: 'server-db', id: 'db', bytes: T.b64(await res.arrayBuffer()) });
    }
    stores.sort((a, b) => (a.store + '/' + a.id).localeCompare(b.store + '/' + b.id));
    return { data: JSON.parse(JSON.stringify(DATA)), database: DB.inspectFile(DB.exportFile()), stores,
      lastBackupAt: BackupCenter.getState().lastBackupAt };
  };
  T.verify = async expected => {
    const license = DATA.assets[0].licenses[0], attachment = DATA.attachments[0];
    T.assert(await T.blob64(await licGet(license.id)) === expected.lic, 'License 字节');
    T.assert(await T.blob64(await attGet(attachment.id)) === expected.att, '附件字节');
    T.assert(attachment.links.some(x => x.type === 'project' && x.id === 'ptest'), '附件 project link');
    T.assert(DATA.events[0].links.some(x => x.type === 'attach' && x.id === attachment.id), 'typed attach target 更新');
    T.assert(license.id !== 'lictest' && attachment.id !== 'att-test', '恢复分配新的原文件 IDs');
    for (const [text, bytes] of [[DATA.knowledge[0].body, expected.local], [DATA.logs[0].detail, expected.remote]]) {
      const match = /\((img|file):([A-Za-z0-9_-]+)\)/.exec(text); T.assert(match, '图片引用');
      T.assert(match[1] === (DB.mode() === 'server' ? 'file' : 'img'), '跨模式转换引用');
      let actual;
      if (match[1] === 'img') actual = await T.blob64(await MD.imgGet(match[2]));
      else { const res = await fetch('/api/mdimg/file/' + match[2]); T.assert(res.ok, '服务端图片 GET'); actual = T.b64(await res.arrayBuffer()); }
      T.assert(actual === bytes, '图片原始字节一致');
    }
    T.assert(JSON.stringify(DATA.credVault) === JSON.stringify(expected.vault), '保险库配置原样');
    T.assert(DATA.accounts[0].credential === expected.credential && DATA.accounts[0].credEnc === 1, '凭据密文原样');
    T.assert(!cred.unlocked && !cred.key && !Object.keys(cred.plain).length, '恢复后凭据仍锁定');
    T.assert(await CredVault.unlock('wrong-passphrase', DATA.credVault) === null, '错误口令不能解锁');
    const key = await CredVault.unlock('E2E-only-passphrase', DATA.credVault);
    T.assert(await CredVault.decrypt(key, DATA.accounts[0].credential) === 'E2E-only-secret', '原口令可以解密');
    const box = document.createElement('div'); box.id = 'e2e-hydrate';
    box.innerHTML = MD.render(DATA.knowledge[0].body + '\n\n' + DATA.logs[0].detail); document.body.appendChild(box);
    return JSON.parse(JSON.stringify(DATA));
  };
  T.installFault = kind => {
    T.staged = []; T.writes = []; T.toasts = []; T.restoreCalls = 0; const undos = [];
    const replace = (obj, key, value) => { const old = obj[key]; obj[key] = value; undos.push(() => { obj[key] = old; }); return old; };
    const originalLic = licPut, originalAtt = attPut, originalToast = toast;
    licPut = async (id, blob) => { T.staged.push({ kind: 'license', id }); const ok = await originalLic(id, blob); return kind === 'lic-false' ? false : ok; };
    attPut = async (id, blob) => { T.staged.push({ kind: 'attachment', id }); return originalAtt(id, blob); };
    toast = (...args) => { T.toasts.push(String(args[0])); return originalToast(...args); };
    undos.push(() => { licPut = originalLic; attPut = originalAtt; toast = originalToast; });
    const imgPut = MD.imgPut, upload = MD.uploadImageBlob, restore = DB.restoreFile;
    replace(MD, 'imgPut', async (id, blob) => { T.staged.push({ kind: 'img', id }); return imgPut(id, blob); });
    replace(MD, 'uploadImageBlob', async (...args) => {
      const r = await upload(...args); if (r.ok) T.staged.push({ kind: 'file', id: r.j.id }); return r;
    });
    /* 服务端恢复的截图直接走 FileTransfer.put；license/attachment 已由上面的包装记录，避免重复计数 */
    const ftPut = FileTransfer.put;
    replace(FileTransfer, 'put', async (kind, id, ...rest) => {
      if (kind === 'img') T.staged.push({ kind, id });
      return ftPut(kind, id, ...rest);
    });
    replace(DB, 'restoreFile', async (...args) => {
      T.restoreCalls++; if (kind === 'db-reject') throw new Error('E2E injected DB.restoreFile rejection');
      return restore(...args);
    });
    for (const method of ['put', 'add', 'delete', 'clear']) {
      const old = IDBObjectStore.prototype[method];
      replace(IDBObjectStore.prototype, method, function (...args) {
        T.writes.push(this.transaction.db.name + ':' + method); return old.apply(this, args);
      });
    }
    const oldFetch = window.fetch;
    replace(window, 'fetch', function (input, init) {
      const method = String((init && init.method) || (input instanceof Request && input.method) || 'GET').toUpperCase();
      if (!['GET', 'HEAD'].includes(method)) T.writes.push('http:' + method + ':' + String(input));
      return oldFetch.call(this, input, init);
    });
    T.undo = () => { undos.reverse().forEach(fn => fn()); delete T.undo; };
  };
  T.checkStagedGone = async () => {
    for (const ref of T.staged) {
      if (DB.mode() === 'server') {
        /* 回滚必须“不留痕”：本次上传的暂存件由 /api/files/purge 清掉。
           旧的实现是保留不删，但那既让快照不可能不变，也会在 data/files 里攒孤儿文件。 */
        if (ref.kind === 'file') T.assert((await fetch('/api/mdimg/file/' + ref.id)).status === 404, '暂存服务端图已清理');
        else T.assert(await FileTransfer.get(ref.kind, ref.id) == null, '暂存服务端原文件已清理：' + ref.kind);
        continue;
      }
      if (ref.kind === 'file') {
        T.assert((await fetch('/api/mdimg/file/' + ref.id)).status === 404, '暂存服务端图已清理');
      } else {
        const getter = ref.kind === 'license' ? licGet : ref.kind === 'attachment' ? attGet : MD.imgGet;
        T.assert(await getter(ref.id) == null, '暂存 Blob（含内存兜底）已清理：' + ref.kind);
      }
    }
    return { count: T.staged.length, writes: T.writes.slice(), restoreCalls: T.restoreCalls, toasts: T.toasts.slice() };
  };
}

function normalizeBusiness(data) {
  const copy = structuredClone(data), attachmentIds = new Map();
  delete copy.meta; // 数据库簿记（saved_at/schema_version 等），不是业务字段
  copy.assets.forEach((asset, a) => asset.licenses.forEach((lic, l) => { lic.id = `license-${a}-${l}`; }));
  copy.attachments.forEach((attachment, i) => { attachmentIds.set(attachment.id, 'attachment-' + i); attachment.id = 'attachment-' + i; });
  const walk = value => {
    if (typeof value === 'string') return value.replace(/\b(?:img|file):[A-Za-z0-9_-]+/g, 'image-reference');
    if (!value || typeof value !== 'object') return value;
    if (value.type === 'attach') value.id = attachmentIds.get(value.id) || value.id;
    for (const key of Object.keys(value)) value[key] = walk(value[key]);
    return value;
  };
  return walk(copy);
}
function preservedFiles(before, after) {
  const original = before.stores.filter(x => !['server-db', 'project_workbench_sqlite/files'].includes(x.store));
  for (const entry of original) assert.deepEqual(after.stores.find(x => x.store === entry.store && x.id === entry.id), entry,
    '恢复不得覆盖原文件 ' + entry.store + '/' + entry.id);
}
async function settled(browser) {
  const task = await waitFor(() => browser.ev('window.__fb.task && window.__fb.task.done ? window.__fb.task : null'), browser.label + ' 操作完成', 60000);
  assert(!task.error, task.error);
  assert.equal(await browser.ev(`backupWorking === false && document.getElementById('backupProgress').hidden &&
    !document.querySelector('.app').inert && !document.getElementById('modalLayer').inert`), true, '操作结束解除交互锁');
  return task.value;
}
async function restore(browser, base64, decision = 'ok', expectConfirm = true) {
  // 关键：首个 evaluation 只发起 Promise；不可 await import 后再点击确认（会死锁）。
  const start = await browser.ev(`(() => {
    const file = new File([__fb.bytes(${JSON.stringify(base64)})], 'isolated.pwb.zip', { type: 'application/zip' });
    window.testRestore = importFullBackupFile(file); __fb.watch(window.testRestore);
    return { promise: typeof window.testRestore.then === 'function', working: backupWorking,
      progress: !document.getElementById('backupProgress').hidden };
  })()`);
  assert.deepEqual(start, { promise: true, working: true, progress: true });
  const stage = await waitFor(() => browser.ev(`(() => {
    if (!document.getElementById('confirmLayer').hidden) return 'confirm';
    return __fb.task.done ? 'done' : null;
  })()`), '校验/确认');
  if (expectConfirm) {
    assert.equal(stage, 'confirm', '有效包必须先确认');
    assert.equal(await browser.ev(`backupWorking && document.querySelector('.app').inert`), true, '确认期间仍禁止其他业务交互');
    const reentrant = await browser.ev('Promise.resolve(backupNow()).then(x => x === true)');
    assert.equal(reentrant, false, 'backupWorking 阻止重复备份');
    await browser.ev(`document.getElementById(${JSON.stringify(decision === 'cancel' ? 'confirmCancel' : 'confirmOk')}).click(); true`);
  } else assert.equal(stage, 'done', '损坏包必须在确认/写入之前拒绝');
  return settled(browser);
}
async function verifyRestored(browser, expected, before) {
  assert.equal(await browser.ev(`!cred.unlocked && !cred.key && !Object.keys(cred.plain).length &&
    !Object.keys(state.credentialShown || {}).length`), true, '恢复立即清除解锁状态，不依赖 reload');
  await reload(browser);
  const data = await browser.ev(`__fb.verify(${JSON.stringify(expected)})`);
  assert.deepEqual(normalizeBusiness(data), normalizeBusiness(expected.data), '业务 DB 除迁移后的 Blob IDs 外完整一致');
  await waitFor(() => browser.ev(`(() => {
    const images = [...document.querySelectorAll('#e2e-hydrate img.md-img')];
    return images.length === 2 && images.every(img => img.dataset.mdimgDone && img.complete && img.naturalWidth === 24);
  })()`), 'MD.render hydrate');
  const after = await browser.ev('__fb.snapshot()'); preservedFiles(before, after);
  await screenshot(browser, 'restored');
  await browser.ev(`document.getElementById('e2e-hydrate').remove(); true`);
  pass(browser.label + '：确认、reload、DB/原文件/引用/PNG hydrate/凭据解密与锁定');
}

function corruptCRC(base64) {
  const bytes = Buffer.from(base64, 'base64');
  // ZIP 中央目录给出 local header 偏移；同步改两处 CRC，避免只测 header 不一致。
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert(eocd >= 0, 'ZIP EOCD');
  const central = bytes.readUInt32LE(eocd + 16);
  assert.equal(bytes.readUInt32LE(central), 0x02014b50);
  const local = bytes.readUInt32LE(central + 42);
  assert.equal(bytes.readUInt32LE(local), 0x04034b50);
  const wrong = (bytes.readUInt32LE(central + 16) ^ 1) >>> 0;
  bytes.writeUInt32LE(wrong, central + 16); bytes.writeUInt32LE(wrong, local + 14);
  return bytes.toString('base64');
}
async function unchangedRestore(browser, bytes, label, fault, confirm, decision = 'ok') {
  const before = await browser.ev('__fb.snapshot()');
  await browser.ev(`__fb.installFault(${JSON.stringify(fault)}); true`);
  try {
    assert.equal(await restore(browser, bytes, decision, confirm), false, label + ' 返回 false');
    const trace = await browser.ev('__fb.checkStagedGone()');
    assert(!trace.toasts.some(x => /已恢复完整备份|完整备份已生成|已写入并校验完整备份/.test(x)), '失败不能显示成功提示');
    if (!fault) {
      assert.deepEqual(trace.writes, [], '取消/校验失败不得写入 DB 或 Blob');
      assert.equal(trace.restoreCalls, 0);
    } else {
      assert(trace.count > 0, '故障注入必须实际命中暂存写入');
      assert.equal(trace.restoreCalls, fault === 'db-reject' ? 1 : 0);
      if (fault === 'db-reject') assert.equal(trace.count, 4, '提交拒绝前四份原文件都已暂存');
    }
    assert.deepEqual(await browser.ev('__fb.snapshot()'), before, label + ' 旧 DATA、数据库字节、原 Blob、备份时间不变');
  } finally { await browser.ev(`if (__fb.undo) __fb.undo(); closeModal(); true`); }
  await reload(browser);
  const reloaded = await browser.ev('__fb.snapshot()');
  /* boot 每次启动都会例行落盘一次，meta.saved_at 属于簿记噪声；业务字段与原文件必须不变 */
  const withoutDbFile = snapshot => {
    const data = structuredClone(snapshot.data); delete data.meta;
    const database = structuredClone(snapshot.database); delete database.meta;
    return Object.assign({}, snapshot, { data, database,
      stores: snapshot.stores.filter(x => !['server-db', 'project_workbench_sqlite/files'].includes(x.store)) });
  };
  assert.deepEqual(withoutDbFile(reloaded), withoutDbFile(before), label + ' reload 后业务与原文件也不变');
  pass(browser.label + '：' + label);
}
async function negativeCases(browser, valid) {
  await unchangedRestore(browser, valid, '用户取消零写入', '', true, 'cancel');
  await unchangedRestore(browser, corruptCRC(valid), 'CRC 损坏拒绝', '', false);
  await unchangedRestore(browser, Buffer.from(valid, 'base64').subarray(0, -17).toString('base64'), '截断 ZIP 拒绝', '', false);
  const missing = await browser.ev(`(async () => {
    const bundle = await FullBackup.unpack(__fb.bytes(${JSON.stringify(valid)}));
    const data = DB.inspectFile(bundle.database);
    data.attachments.push({ id: 'missing-manifest-attachment', name: 'missing.txt', size: 5, type: 'text/plain',
      uploadedAt: 1735689600000, links: [{ type: 'project', id: 'ptest' }] });
    const bytes = await FullBackup.pack(DB.encodeData(data), bundle.files);
    const check = await FullBackup.unpack(bytes);
    let refused = false; try { FullBackup.assertReferences(DB.inspectFile(check.database), check.files); } catch (_) { refused = true; }
    __fb.assert(refused, '缺清单引用必须被 assertReferences 检出');
    return __fb.b64(bytes);
  })()`);
  await unchangedRestore(browser, missing, '数据库引用缺少清单文件', '', false);
  await unchangedRestore(browser, valid, 'licPut 返回 false 回滚并清理', 'lic-false', true);
  await unchangedRestore(browser, valid, 'DB.restoreFile 拒绝回滚并清理', 'db-reject', true);
  // 真正移除隔离数据中的原文件，而不是只 mock getter；验证收集器拒绝后恢复此测试原件。
  const before = await browser.ev('__fb.snapshot()');
  let rejected;
  if (browser.mode === 'server') {
    /* 服务端模式下权威原件在隔离服务目录里；浏览器 IDB 副本无关。
       从 Node 侧真实移走这份原件（只动本脚本的临时目录），验证后再移回。 */
    const id = await browser.ev('DATA.assets[0].licenses[0].id');
    const dir = path.join(temp, 'server-data', 'files',
      'license-' + crypto.createHash('sha256').update('license:' + id).digest('hex'));
    const aside = dir + '.e2e-aside';
    fs.renameSync(dir, aside);
    try {
      rejected = await browser.ev(`(async () => {
        try { await createFullBackup(); return false; }
        catch (e) { return /缺少|原文件|license/i.test(e.message); }
      })()`);
    } finally { fs.renameSync(aside, dir); }
    assert.ok(await browser.ev(`licGet(${JSON.stringify(id)})`), '移回后服务端原件可读');
  } else {
    rejected = await browser.ev(`(async () => {
      const id = DATA.assets[0].licenses[0].id, blob = await licGet(id);
      __fb.assert(blob && await licDrop(id), '测试移除 License');
      try { await createFullBackup(); return false; }
      catch (e) { return /缺少|原文件|license/i.test(e.message); }
      finally { __fb.assert(await licPut(id, blob), '恢复测试 License'); }
    })()`);
  }
  assert.equal(rejected, true, '缺 License 原文件不得生成完整备份');
  assert.deepEqual(await browser.ev('__fb.snapshot()'), before);
  pass(browser.label + '：缺 License 原文件拒绝生成');
}

async function legacyImportCases(browser) {
  for (const format of ['json', 'sqlite']) {
    for (const scenario of ['cancel', 'reject', 'corrupt', 'ok']) {
      const before = await browser.ev('__fb.snapshot()');
      await browser.ev(`(() => {
        const format = ${JSON.stringify(format)}, scenario = ${JSON.stringify(scenario)};
        const payload = scenario === 'corrupt' ? 'invalid backup' :
          format === 'json' ? JSON.stringify(DATA) : DB.exportFile();
        const file = new File([payload], 'records.' + format);
        const original = DB.restoreFile;
        __fb.legacyCalls = 0;
        __fb.restoreLegacy = () => { DB.restoreFile = original; };
        DB.restoreFile = async (...args) => {
          __fb.legacyCalls++;
          if (scenario === 'reject') throw new Error('E2E legacy commit rejected');
          return original(...args);
        };
        if (scenario === 'ok') {
          cred.unlocked = true; cred.plain = { sentinel: 'E2E-only-cache' };
          state.credentialShown = { sentinel: true };
        }
        __fb.watch(format === 'json' ? importData(file) : importSqliteFile(file));
        return true;
      })()`);
      try {
        const stage = await waitFor(() => browser.ev(`!document.getElementById('confirmLayer').hidden ? 'confirm' :
          __fb.task.done ? 'done' : null`), '旧格式校验/确认');
        if (scenario === 'corrupt') assert.equal(stage, 'done', '坏记录文件应预检拒绝');
        else {
          assert.equal(stage, 'confirm');
          assert.equal(await browser.ev(`/只恢复记录/.test(document.getElementById('confirmLayer').textContent)`), true);
          await browser.ev(`document.getElementById('${scenario === 'cancel' ? 'confirmCancel' : 'confirmOk'}').click(); true`);
        }
        assert.equal(await settled(browser), scenario === 'ok');
        assert.equal(await browser.ev('__fb.legacyCalls'), ['reject', 'ok'].includes(scenario) ? 1 : 0);
        if (scenario === 'ok') {
          assert.equal(await browser.ev(`!cred.unlocked && !cred.key && !Object.keys(cred.plain).length &&
            !Object.keys(state.credentialShown).length`), true, '旧格式导入清除凭据缓存');
          const after = await browser.ev('__fb.snapshot()');
          const afterData = structuredClone(after.data); delete afterData.meta;
          const beforeData = structuredClone(before.data); delete beforeData.meta;
          assert.deepEqual(afterData, beforeData, '旧格式导入保留业务语义');
          preservedFiles(before, after);
        } else assert.deepEqual(await browser.ev('__fb.snapshot()'), before, '旧格式取消或失败不得改变数据库和原文件');
      } finally { await browser.ev('__fb.restoreLegacy(); closeModal(); true'); }
    }
    await reload(browser);
    pass(browser.label + '：' + format + ' 旧记录导入取消、坏文件、提交失败及成功落盘');
  }
}

function installMockDirectory() {
  const T = window.__fb, picker = Object.getOwnPropertyDescriptor(window, 'showDirectoryPicker'), RealDate = window.Date;
  const tomorrow = new RealDate(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(12, 0, 0, 0);
  let clock = tomorrow.getTime(), permission = 'prompt';
  const mock = T.directory = {
    files: new Map(), directories: new Set(), removed: [], writes: 0, closes: 0, aborts: 0,
    reads: 0, requests: 0, queries: 0, failure: '', errors: [], warnings: []
  };
  class ClockDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  window.Date = ClockDate;
  T.advance = (ms = 31000) => { clock += ms; };
  T.nextDay = () => { const day = new ClockDate(); day.setDate(day.getDate() + 1); day.setHours(0, 0, 0, 0); clock = day.getTime(); };
  T.directoryDay = () => {
    const day = new ClockDate();
    return '' + day.getFullYear() + String(day.getMonth() + 1).padStart(2, '0') + String(day.getDate()).padStart(2, '0');
  };
  const onError = event => mock.errors.push(event.detail), onWarning = event => mock.warnings.push(event.detail);
  document.addEventListener('backup:error', onError); document.addEventListener('backup:warning', onWarning);
  const handle = {
    kind: 'directory', name: 'E2E-IN-MEMORY-NOT-A-REAL-DIRECTORY',
    async queryPermission() { mock.queries++; return permission; },
    async requestPermission() { mock.requests++; permission = 'granted'; return permission; },
    async *entries() {
      for (const name of mock.files.keys()) yield [name, { kind: 'file', name }];
      for (const name of mock.directories) yield [name, { kind: 'directory', name }];
    },
    async removeEntry(name) {
      T.assert(!mock.directories.has(name), '不删除目录');
      if (mock.failure === 'remove') throw new Error('E2E injected cleanup failure');
      mock.removed.push(name); mock.files.delete(name);
    },
    async getFileHandle(name, options) {
      T.assert(mock.files.has(name) || (options && options.create), '目录创建文件');
      return {
        kind: 'file', name,
        async createWritable() {
          let staged;
          return {
            async write(value) {
              mock.writes++;
              if (mock.failure === 'write') throw new Error('E2E injected write failure');
              staged = value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : new Uint8Array(value).slice();
            },
            async close() {
              mock.closes++;
              if (mock.failure === 'close') throw new Error('E2E injected close failure');
              T.assert(staged, '先写后 close'); mock.files.set(name, staged.slice());
            },
            async abort() { mock.aborts++; staged = undefined; }
          };
        },
        async getFile() {
          mock.reads++; const bytes = mock.files.get(name) || new Uint8Array();
          const readback = mock.failure === 'readback' ? bytes.map((value, index) => index === 0 ? value ^ 255 : value) : bytes;
          return new File([readback], name, { type: 'application/zip' });
        }
      };
    }
  };
  Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: async () => handle });
  T.restoreDirectory = async () => {
    try { await BackupCenter.disable(); }
    finally {
      window.Date = RealDate;
      document.removeEventListener('backup:error', onError); document.removeEventListener('backup:warning', onWarning);
      if (picker) Object.defineProperty(window, 'showDirectoryPicker', picker); else delete window.showDirectoryPicker;
    }
  };
  let cloneFailed = false;
  try { structuredClone(handle); } catch (e) { cloneFailed = e.name === 'DataCloneError'; }
  T.assert(cloneFailed, 'mock handle 必须实际不可 structured-clone');
  return true;
}
async function directoryCases(browser) {
  await browser.ev(`(${installMockDirectory.toString()})()`);
  try {
    const legacy = await browser.ev(`(async () => {
      const old = BackupCenter.getState().lastBackupAt; __fb.advance();
      await exportSqlite(); await exportData(); return { old, after: BackupCenter.getState().lastBackupAt };
    })()`);
    assert.equal(legacy.after, legacy.old, '旧导出不更新完整备份时间');
    assert.equal(await browser.ev(`(async () => {
      await BackupCenter.configure({ time: '23:59', keep: 7 });
      await BackupCenter.enable(); return BackupCenter.isActive() && !!BackupCenter.getHandle();
    })()`), true, 'IDB 句柄 clone 失败仍保留活 session');
    assert.equal(await browser.ev('backupWriteNow()'), true, '手动目录写入返回 true');
    const first = await browser.ev(`(async () => {
      const m = __fb.directory; __fb.assert(m.files.size === 1 && m.reads > 0 && m.requests > 0 && m.queries > 0, '权限与读回');
      const [name, bytes] = [...m.files][0]; const bundle = await FullBackup.unpack(bytes);
      FullBackup.assertReferences(DB.inspectFile(bundle.database), bundle.files);
      __fb.assert(bundle.files.length === 4 && /\.zip$/.test(name), '目录存的是完整 ZIP');
      m.files.set(name, Uint8Array.of(99)); __fb.advance();
      return { name, at: BackupCenter.getState().lastBackupAt };
    })()`);
    assert(first.at > legacy.old);
    assert.equal(await browser.ev('backupWriteNow()'), true, '同日同文件覆盖写入');
    const overwrite = await browser.ev(`(async () => {
      const m = __fb.directory, bytes = m.files.get(${JSON.stringify(first.name)});
      const bundle = await FullBackup.unpack(bytes); FullBackup.assertReferences(DB.inspectFile(bundle.database), bundle.files);
      return { size: m.files.size, at: BackupCenter.getState().lastBackupAt };
    })()`);
    assert.equal(overwrite.size, 1); assert(overwrite.at > first.at);
    for (const failure of ['write', 'close', 'readback']) {
      const result = await browser.ev(`(async () => {
        const m = __fb.directory, before = BackupCenter.getState().lastBackupAt, aborted = m.aborts;
        m.failure = ${JSON.stringify(failure)}; __fb.advance();
        const ok = await backupWriteNow(); m.failure = ''; closeModal();
        return { ok, before, after: BackupCenter.getState().lastBackupAt, aborted: m.aborts - aborted };
      })()`);
      assert.equal(result.ok, false); assert.equal(result.after, result.before, failure + ' 不更新 lastBackupAt');
      if (failure !== 'readback') assert.equal(result.aborted, 1, failure + ' 调用 abort');
    }
    const automatic = await browser.ev(`(async () => {
      __fb.advance();
      await BackupCenter.configure({ time: '00:00', keep: 7 });
      BackupCenter.start(createFullBackup);
      const result = await BackupCenter.runDue();
      __fb.assert(result.name === 'pwb_daily_' + BackupCenter.getState().scheduleId + '_' + __fb.directoryDay() + '.pwb.zip', '每日文件名');
      __fb.assert(BackupCenter.getState().lastScheduledDay === __fb.directoryDay(), '记录当天成功');
      return result;
    })()`);
    assert(automatic.ok && /^pwb_daily_[a-f0-9]{24}_\d{8}\.pwb\.zip$/.test(automatic.name), '每日调度写入内存目录');
    assert.equal(await browser.ev(`(async () => {
      const b = await FullBackup.unpack(__fb.directory.files.get(${JSON.stringify(automatic.name)}));
      FullBackup.assertReferences(DB.inspectFile(b.database), b.files);
      const at = BackupCenter.getState().lastBackupAt, writes = __fb.directory.writes; __fb.advance();
      await exportSqlite(); await exportData();
      for (let i = 0; i < 3; i++) {
        BackupCenter.start(createFullBackup);
        __fb.assert((await BackupCenter.runDue()).skipped, '同日保存不重复备份');
      }
      return BackupCenter.getState().lastBackupAt === at && __fb.directory.writes === writes;
    })()`), true, '每日ZIP内容完整，旧导出及同日保存不重复写入');
    const autoBefore = await browser.ev(`({ at: BackupCenter.getState().lastBackupAt,
      day: BackupCenter.getState().lastScheduledDay, aborts: __fb.directory.aborts, errors: __fb.directory.errors.length })`);
    const autoFailure = await browser.ev(`(async () => {
      __fb.nextDay(); __fb.directory.failure = 'write';
      BackupCenter.start(createFullBackup);
      return await BackupCenter.runDue();
    })()`);
    assert.equal(autoFailure.ok, false, '次日定时写入失败');
    const autoAfter = await browser.ev(`(() => {
      __fb.directory.failure = ''; return { at: BackupCenter.getState().lastBackupAt,
        day: BackupCenter.getState().lastScheduledDay, aborts: __fb.directory.aborts, errors: __fb.directory.errors.length };
    })()`);
    assert.equal(autoAfter.at, autoBefore.at); assert.equal(autoAfter.day, autoBefore.day);
    assert.equal(autoAfter.aborts, autoBefore.aborts + 1); assert.equal(autoAfter.errors, autoBefore.errors + 1);
    assert.equal(await browser.ev(`(async () => {
      const writes = __fb.directory.writes;
      __fb.assert((await BackupCenter.runDue()).skipped, '失败立即重试被冷却阻止');
      __fb.advance(30 * 60000 - 1);
      __fb.assert((await BackupCenter.runDue()).skipped, '30分钟前不重试');
      return __fb.directory.writes === writes;
    })()`), true, '失败不更新时间，冷却期间不写入');
    const retry = await browser.ev(`(async () => {
      __fb.advance(1); const result = await BackupCenter.runDue();
      __fb.assert(BackupCenter.getState().lastScheduledDay === __fb.directoryDay(), '重试更新当天状态');
      return result;
    })()`);
    assert.equal(retry.ok, true); assert.notEqual(retry.name, automatic.name, '次日使用不同日期文件');
    const retained = await browser.ev(`(async () => {
      const m = __fb.directory, id = BackupCenter.getState().scheduleId;
      const prefix = 'pwb_daily_' + id + '_';
      const otherId = (id[0] === 'a' ? 'b' : 'a') + id.slice(1);
      const untouched = ['manual_20000101.pwb.zip', 'pwb_daily_' + otherId + '_20000101.pwb.zip',
        prefix + '20260229.pwb.zip', prefix + '20000101.pwb.zip.tmp'];
      for (const name of untouched) m.files.set(name, Uint8Array.of(99));
      m.directories.add(prefix + '20000101.pwb.zip');
      const count = m.files.size;
      await BackupCenter.configure({ time: '00:00', keep: 1 });
      __fb.assert(m.files.size === count && !m.removed.length, '配置保留份数不立即清理');
      __fb.nextDay(); const result = await BackupCenter.runDue();
      __fb.assert(result.ok, '下一次每日备份成功');
      const bundle = await FullBackup.unpack(m.files.get(result.name));
      FullBackup.assertReferences(DB.inspectFile(bundle.database), bundle.files);
      __fb.assert(untouched.every(name => m.files.get(name)[0] === 99), '保留手工、其他任务及无效文件名');
      __fb.assert(m.directories.has(prefix + '20000101.pwb.zip'), '保留同名目录');
      __fb.assert(m.files.has(${JSON.stringify(first.name)}), '不删除之前手工生成的真实完整包');
      return { removed: m.removed.slice(), name: result.name };
    })()`);
    assert.deepEqual(retained.removed.sort(), [automatic.name, retry.name].sort(), '保留1份仅清理当前任务历史日期');
    const warned = await browser.ev(`(async () => {
      const m = __fb.directory, warnings = m.warnings.length;
      m.failure = 'remove'; __fb.nextDay(); const result = await BackupCenter.runDue();
      const writes = m.writes; m.failure = '';
      __fb.assert((await BackupCenter.runDue()).skipped && m.writes === writes, '清理失败当天不重跑');
      __fb.assert(m.files.has(${JSON.stringify(retained.name)}), '清理失败保留旧文件');
      return { ok: result.ok, warning: !!result.warning, warnings: m.warnings.length - warnings };
    })()`);
    assert.equal(warned.ok, true); assert.equal(warned.warning, true); assert.equal(warned.warnings, 1);
    pass('模拟目录：clone失败活会话、手工读回、每日一次/跨日、失败冷却、保留份数/命名空间/清理警告、旧导出');
  } finally { await browser.ev('__fb.restoreDirectory()'); }
}

async function migrationCases(web) {
  assert.equal(await web.ev(`fetch('/api/migration/inventory').then(r => r.status)`), 401, '未登录没有迁移管理权限（开放模式的 401/403 边界由 server-migration-test 覆盖）');
  assert.equal(await web.ev(`fetch('/api/login', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({u:'admin',p:'isolated-migration-password'}) }).then(r => r.status)`), 200);
  const original = await web.ev(`(async () => {
    const png = await __fb.png('#324d78');
    const local = [{kind:'license', id:'migration-license', blob:new Blob(['original-license'],{type:'text/plain'})},
      {kind:'attachment',id:'migration-attachment',blob:new Blob(['original-attachment'],{type:'text/plain'})}];
    for (const f of local) {
      const db = await (f.kind === 'license' ? licDb() : attDb());
      await new Promise((ok,fail)=>{ const tx=db.transaction('files','readwrite');tx.objectStore('files').put(f.blob,f.id);tx.oncomplete=ok;tx.onerror=()=>fail(tx.error); });
    }
    await MD.imgPut('migration-img', png);
    DATA = finalizeData(normalize({ projects:[{id:'migration-project',name:'迁移隔离测试',note:'业务字段必须保留'}],
      assets:[{id:'migration-asset',projectId:'migration-project',sn:'MIGRATION-TEST',licenses:[{id:'migration-license',name:'original.lic'}]}],
      attachments:[{id:'migration-attachment',name:'original.txt',links:[{type:'project',id:'migration-project'}]},
        {id:'other-origin',name:'来自另一来源.txt',links:[{type:'project',id:'migration-project'}]}],
      knowledge:[{id:'migration-knowledge',title:'截图原件',body:'![image](img:migration-img)',projectId:'migration-project'}],
      templates:[],templatesSeeded:true }));
    state.view='data';state.selectedProjectId='migration-project';await __fb.persist();render();
    return {data:JSON.parse(JSON.stringify(DATA)), png:await __fb.blob64(png)};
  })()`);
  assert.equal((await web.ev('FileTransfer.inventory()')).counts.missing, 4);
  assert.equal(await web.ev(`!document.querySelector('[data-action="files-migrate"]') &&
    !/原文件迁移与核对/.test(document.getElementById('content').textContent)`), true, '迁移功能入口已撤下');
  await web.ev(`(() => { __fb.watch(migrateBrowserOriginals()); return true; })()`);
  await waitFor(() => web.ev('!document.getElementById("confirmLayer").hidden || __fb.task.done'), '迁移确认');
  assert.equal(await web.ev('document.getElementById("confirmLayer").hidden'), false);
  await web.ev('document.getElementById("confirmOk").click();true');
  assert.equal((await settled(web)).state, 'committed');
  const first = await web.ev(`(async()=>({inventory:await FileTransfer.inventory(),files:(await collectBrowserOriginals()).files.map(f=>f.kind+':'+f.id),data:JSON.parse(JSON.stringify(DATA))}))()`);
  assert.equal(first.inventory.counts.missing, 1);
  assert.equal(first.inventory.counts.conflict, 0);
  assert(first.files.includes('license:migration-license') && first.files.includes('attachment:migration-attachment') && first.files.includes('img:migration-img'), '全部浏览器源文件保留');
  const changed = structuredClone(first.data); changed.knowledge[0].body = original.data.knowledge[0].body;
  /* meta 是数据库簿记（saved_at 等），不是业务字段；基线手工构造时没有经过 DB 往返 */
  delete changed.meta;
  const expectedData = structuredClone(original.data); delete expectedData.meta;
  assert.deepEqual(changed, expectedData, '只修改目标截图引用，不覆盖业务字段');
  assert.match(first.data.knowledge[0].body, /file:[a-f0-9]{16}/);
  await screenshot(web, 'migration-partial');
  pass('迁移函数级驱动：免登录管理权限拒绝、管理员分批补齐、只改截图引用、保留源文件与缺件、入口已撤');

  const foreign = await startBrowser('migration-source', await staticServer(), 'local');
  const package64 = await foreign.ev(`(async()=>{
    const blob=new Blob(['other-origin-original'],{type:'text/plain'});await attPut('other-origin',blob);
    const originals=await collectBrowserOriginals();return __fb.b64(await FullBackup.packFiles(originals.files,{origin:location.origin}));
  })()`);
  const before = await web.ev('JSON.parse(JSON.stringify(DATA))');
  await web.ev(`(() => {
    const fetchOriginal=window.fetch;
    window.fetch=async function(input,opts){const r=await fetchOriginal.call(this,input,opts);if(String(input).endsWith('/commit')){window.fetch=fetchOriginal;throw new Error('模拟提交响应丢失');}return r;};
    const f=new File([__fb.bytes(${JSON.stringify(package64)})],'originals.pwb-files.zip',{type:'application/zip'});
    __fb.watch(migrateBrowserOriginals(f,false));return true;
  })()`);
  await waitFor(() => web.ev('!document.getElementById("confirmLayer").hidden || __fb.task.done'), '跨来源补齐确认');
  assert.equal(await web.ev('document.getElementById("confirmLayer").hidden'), false);
  await web.ev('document.getElementById("confirmOk").click();true');
  assert.equal((await settled(web)).state, 'committed');
  assert.deepEqual(await web.ev('JSON.parse(JSON.stringify(DATA))'), before);
  assert.equal((await web.ev('FileTransfer.inventory()')).counts.missing, 0);
  assert.equal(await web.ev('FileTransfer.pending()'), null, '响应丢失经批次状态确认成功');
  pass('跨来源仅原文件包补齐，不导入业务数据库；提交响应丢失后先查批次状态');

  const reader = await startBrowser('migration-reader', web.origin, 'server');
  const verification = await reader.ev(`(async()=>{
    const refs=FullBackup.references(DATA), read=[];
    for(const ref of refs)read.push({kind:ref.kind,id:ref.id,bytes:await __fb.blob64(await backupBlob(ref))});
    state.view='data';render();return {read,local:(await collectBrowserOriginals()).files.length};
  })()`);
  assert.equal(verification.local, 0, '新浏览器没有本机原件');
  assert.equal(verification.read.length, 4);
  assert.equal(verification.read.find(f => f.kind === 'file').bytes, original.png);
  await reader.cdp.send('Emulation.setDeviceMetricsOverride', {width:525,height:1145,deviceScaleFactor:1,mobile:false});
  await screenshot(reader, 'migration-narrow');
  assert.equal(await reader.ev('document.documentElement.scrollWidth <= innerWidth'), true, '窄屏无横向溢出');
  pass('全新浏览器只从服务器读取全部原件，图片字节一致，窄屏数据页无横向溢出');
}

async function serverBackupCases(web) {
  await web.ev(`(() => { state.view = 'data'; render(); return true; })()`);
  await waitFor(() => web.ev(`!!document.getElementById('formServerBackupSchedule')`), '服务端备份卡片加载');
  /* 表单先渲染，默认配置是异步读回来的：等文案落地再断言，避免偶发误报 */
  await waitFor(() => web.ev(`/已启用/.test(document.getElementById('serverBackupBox').textContent)`), '服务端备份默认启用配置加载');
  await web.ev(`(() => {
    const f = document.getElementById('formServerBackupSchedule');
    f.elements.time.value = '06:15'; f.elements.keep.value = '3'; f.elements.enabled.checked = false;
    f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor(() => web.ev(`/已停用/.test(document.getElementById('serverBackupBox').textContent)`), '调度设置保存');
  const saved = JSON.parse(fs.readFileSync(path.join(temp, 'server-data', 'settings.json'), 'utf8'));
  assert.deepEqual(saved.backup, { enabled: false, time: '06:15', keep: 3 }, '配置落盘');
  assert.equal(await web.ev(`(async () => {
    const r = await fetch('/api/backup/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keep: 0 }) });
    return r.status;
  })()`), 400, '非法保留份数被服务端拒绝');
  await web.ev(`(() => {
    const original = serverBackupRun;
    serverBackupRun = (...args) => { const p = original(...args); __fb.watch(p); return p; };
    try { document.querySelector('[data-action="server-backup-run"]').click(); } finally { serverBackupRun = original; }
    return true;
  })()`);
  assert.equal(await settled(web), true, '停用调度后手动备份仍成功');
  await waitFor(() => web.ev(`/workbench-full-\\d{8}\\.zip/.test(document.getElementById('serverBackupBox').textContent)`), '备份列表出现');
  const dir = path.join(temp, 'server-data', 'full-backups');
  const names = fs.readdirSync(dir).filter(n => /^workbench-full-\d{8}\.zip$/.test(n));
  assert.equal(names.length, 1, '只生成一份当日备份');
  const bundle = await FullBackup.unpack(new Uint8Array(fs.readFileSync(path.join(dir, names[0]))));
  assert.equal(bundle.files.length, 4, '包含全部四份原件');
  const live = fs.readFileSync(path.join(temp, 'server-data', 'workbench.sqlite'));
  assert.equal(crypto.createHash('sha256').update(bundle.database).digest('hex'),
    crypto.createHash('sha256').update(live).digest('hex'), '包内数据库与服务端当前快照一致');
  const dl = await web.ev(`(async () => {
    const a = document.querySelector('#serverBackupBox a[download]');
    const r = await fetch(a.href); const b = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, zip: b[0] === 0x50 && b[1] === 0x4b, type: r.headers.get('Content-Type') };
  })()`);
  assert.deepEqual(dl, { status: 200, zip: true, type: 'application/zip' }, '管理员下载链接可用');
  assert.equal(await web.ev(`(async () => {
    const r = await fetch('/api/backup/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true, time: '18:00', keep: 7 }) });
    return r.ok;
  })()`), true, '恢复默认调度');
  await web.ev(`(() => { state.view = 'data'; render(); return true; })()`);
  await waitFor(() => web.ev(`/已启用/.test(document.getElementById('serverBackupBox').textContent)`), '恢复后的卡片');
  await screenshot(web, 'server-backup');
  pass(web.label + '：服务端备份卡片配置落盘、非法值拒绝、手动备份、包校验与下载');
}

/* 模块关联回归：问题↔外部支持单、概览今日议程、安排↔知识/交付物。只用隔离数据。 */
async function linkageCases(web) {
  const setup = await web.ev(`(async () => {
    const at = Date.now(), today = todayKey();
    DATA = finalizeData(normalize({
      projects: [{ id: 'lk-p', name: '关联验证项目', code: 'LK-E2E', status: 'active', manager: '关联测试',
        managerId: 'lk-person', startDate: today, dueDate: today, note: 'E2E 隔离数据' }],
      people: [{ id: 'lk-person', name: '关联测试人员' }],
      plans: [{ id: 'lk-plan', projectId: 'lk-p', date: today, period: 'morning', title: '关联验证安排',
        status: 'todo', staff: '关联测试人员' }],
      logs: [{ id: 'lk-log', projectId: 'lk-p', date: today, kind: 'issue', title: '关联验证问题',
        detail: 'E2E 隔离数据', status: 'open', planIds: ['lk-plan'] }],
      tickets: [{ id: 'lk-tk', no: 'CASE-LK-E2E-0001', vendor: 'H3C', contact: '原厂 400 · 李工',
        projectId: 'lk-p', type: 'fault', status: 'open', title: '关联验证支持单', detail: 'E2E 隔离数据',
        resolution: '', openedAt: at, createdAt: at, updatedAt: at, updates: [], logId: 'lk-log', source: 'issue' }],
      knowledge: [{ id: 'lk-kn', title: '关联验证知识', category: 'case', summary: 'E2E 隔离数据',
        body: 'E2E 隔离数据', planIds: ['lk-plan'], createdAt: at, updatedAt: at }],
      attachments: [{ id: 'lk-att', name: 'lk-e2e.txt', size: 16, type: 'text/plain', uploadedAt: at,
        links: [{ type: 'plan', id: 'lk-plan' }] }],
      assets: [], accounts: [], batches: [], slots: [], copies: [], events: [], templates: [], templatesSeeded: true
    }));
    state.selectedProjectId = 'lk-p'; state.view = 'dashboard';
    await __fb.persist(); render();
    const text = document.getElementById('content').textContent;
    return {
      ticketKept: DATA.tickets.length === 1 && DATA.tickets[0].logId === 'lk-log' && DATA.tickets[0].source === 'issue',
      mirror: (DATA.plans[0].issueIds || []).join(',') === 'lk-log',
      agenda: /今日议程/.test(text),
      /* 概览汇总的文案不是固定四段：只有「接下来 N 天」「逾期待办」「设备待办」有量时才出现，
         所以这里只锁今天安排数与两个恒有段，别把可选段写死进正则（写死过一次，后来改文案就假红） */
      summary: /今天 1 项安排.* · 未排期待办 0 · 久未跟进 0/.test(text),
      row: /关联验证安排/.test(text),
      order: text.indexOf('本周完成率') < text.indexOf('今日议程') &&
        text.indexOf('今日议程') < text.indexOf('各项目任务完成进度'),
      /* 只数「今日议程」这个面板自己的动作按钮：概览页还有「今日现场」等卡片也带
         .panel-acts 和 goto，用全页选择器会把它们算进来（曾经因此假红过一次） */
      acts: (() => {
        const panel = Array.from(document.querySelectorAll('.panel')).find(p => {
          const title = p.querySelector('.panel-title');
          return title && /^今日议程$/.test(title.textContent.trim());
        });
        return !!panel && panel.querySelectorAll('.panel-acts [data-action="goto"]').length === 3;
      })()
    };
  })()`);
  await screenshot(web, 'dashboard-agenda');
  assert.deepEqual(setup, { ticketKept: true, mirror: true, agenda: true, summary: true, row: true,
    order: true, acts: true }, '问题↔支持单归一化与今日议程汇总');
  pass('今日议程汇总当天安排/逾期/未排期/久未跟进；支持单来源问题与双向镜像在归一化后保留');

  const issue = await web.ev(`(() => {
    openIssueModal('lk-log');
    const m = document.getElementById('modal'), text = m.textContent;
    const out = {
      plans: /关联工作安排（1）/.test(text),
      tickets: /关联外部支持单（1）/.test(text) && !!m.querySelector('[data-action="open-entity"][data-type="ticket"][data-id="lk-tk"]'),
      /* 产出型动作不在底部按钮里：「沉淀为知识 / 转外部支持单」收在标题栏⋯，
         已下线的「生成工单报告」则完全不再出现 */
      noFoot: !m.querySelector('.modal-foot [data-action="log-to-ticket"]') &&
        !m.querySelector('.modal-foot [data-action="issue-report"]') &&
        !m.querySelector('.modal-foot [data-action="log-to-knowledge"]'),
      headMore: !!m.querySelector('.modal-head-btns [data-action="row-more"]'),
      noText: !/生成工单报告|登记外部支持单|沉淀为知识/.test(text)
    };
    /* 底层一键开单能力保留，直接调函数验证预填与来源隐藏仍正确 */
    closeModal();
    openTicketFromLog('lk-log');
    const f = document.getElementById('formTicket');
    out.form = !!f;
    out.prefill = !!f && f.elements.title.value === '关联验证问题' &&
      f.elements.detail.value === 'E2E 隔离数据' && f.elements.projectId.value === 'lk-p';
    out.hidden = !!f && f.elements.logId.value === 'lk-log' && f.elements.source.value === 'issue';
    return out;
  })()`);
  assert.deepEqual(issue, { plans: true, tickets: true, noFoot: true, headMore: true, noText: true,
    form: true, prefill: true, hidden: true },
  '问题详情显示关联支持单，产出型动作收进标题栏⋯而非底部，底层一键开单预填仍正确');
  pass('问题详情关联外部支持单；产出型入口已移除，底层开单预填逻辑保留');

  await web.ev(`(() => {
    document.getElementById('formTicket').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor(() => web.ev(`document.getElementById('modalLayer').hidden && DATA.tickets.length === 2`), '从问题创建支持单');
  assert.equal(await web.ev(`DATA.tickets.filter(t => t.logId === 'lk-log' && t.source === 'issue').length`), 2,
    '新支持单落库保留来源问题');
  const detail = await web.ev(`(async () => {
    const t = DATA.tickets.find(x => x.no !== 'CASE-LK-E2E-0001');
    openTicketDetail(t.id);
    await DB.flush();
    const text = document.getElementById('modal').textContent;
    return /来源问题/.test(text) &&
      !!document.querySelector('#modal [data-action="open-entity"][data-type="log"][data-id="lk-log"]');
  })()`);
  assert.equal(detail, true, '支持单详情显示来源问题');
  await web.ev('closeModal();true');
  pass('提交后新支持单带 logId 落库，支持单详情可回到来源问题');

  const support = await web.ev(`(() => {
    state.view = 'ops'; state.opsTab = 'tickets'; state.opsProject = 'all'; state.opsType = 'all'; state.opsStatus = 'all'; render();
    const text = document.getElementById('content').textContent;
    const rows = document.querySelectorAll('.ops-table tbody tr').length;
    openTicketDetail('lk-tk');
    const dt = document.getElementById('modal').textContent;
    const out = {
      tab: /外部支持单/.test(text),
      sla: text.indexOf('SLA') === -1,
      row: /CASE-LK-E2E-0001/.test(text) && /H3C/.test(text) && rows === 2,
      detail: /原厂工单号/.test(dt) && /对接人/.test(dt) && /处理时长/.test(dt) && dt.indexOf('SLA') === -1,
      noRespond: !document.querySelector('#modal [data-action="ticket-respond"]')
    };
    closeModal();
    openOpsReport(todayKey().slice(0, 7));
    out.report = /外部支持月报/.test(reportDoc.md) && reportDoc.md.indexOf('SLA') === -1 && /支持单明细/.test(reportDoc.md);
    closeModal(); return out;
  })()`);
  assert.deepEqual(support, { tab: true, sla: true, row: true, detail: true, noRespond: true, report: true },
    '外部支持单页签、详情与月报不再出现 SLA');
  pass('外部支持单页签按厂商工单号展示；详情与月报均无 SLA 字段');

  const plan = await web.ev(`(() => {
    openPlanModal('lk-plan');
    const text = document.getElementById('modal').textContent;
    const ctx = attContextOf('plan', 'lk-plan');
    return {
      knowledge: /关联知识（1）/.test(text) &&
        !!document.querySelector('#modal [data-action="open-entity"][data-type="knowledge"][data-id="lk-kn"]'),
      attach: /交付物 \\/ 附件（1）/.test(text) && /lk-e2e\\.txt/.test(text) &&
        !!document.querySelector('#modal [data-att-box][data-att-type="plan"][data-att-id="lk-plan"]'),
      context: !!ctx && ctx.links.some(x => x.type === 'plan' && x.id === 'lk-plan') &&
        ctx.links.some(x => x.type === 'project' && x.id === 'lk-p')
    };
  })()`);
  assert.deepEqual(plan, { knowledge: true, attach: true, context: true }, '安排关联知识与交付物');
  await web.ev('closeModal();true');
  pass('工作安排弹窗显示关联知识与交付物，上传上下文带上计划与项目');

  const knowledge = await web.ev(`(() => {
    openKnowledgeForm('lk-kn');
    const checked = document.querySelector('#formKnowledge input[name="planIds"][value="lk-plan"]');
    const out = { checked: !!checked && checked.checked,
      count: /已关联 1 条/.test(document.getElementById('modal').textContent) };
    closeModal();
    openKnowledgeModal('lk-kn');
    out.chip = !!document.querySelector('#modal [data-action="open-entity"][data-type="plan"][data-id="lk-plan"]');
    closeModal();
    return out;
  })()`);
  assert.deepEqual(knowledge, { checked: true, count: true, chip: true }, '知识关联工作安排');
  pass('知识表单可勾选工作安排，知识详情反向显示关联安排');
  await web.ev(`(() => { state.view = 'dashboard'; render(); return true; })()`);
}

async function stopChild(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  if (process.platform === 'win32') {
    // 只能指定本脚本 spawn 的已知 PID；绝不 taskkill /IM 或按 Chrome 名称批量杀进程。
    await new Promise(resolve => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('error', resolve); killer.once('exit', resolve);
    });
  } else child.kill('SIGTERM');
  await Promise.race([exited, delay(3000)]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}
async function cleanup() {
  if (cleanupTask) return cleanupTask;
  cleanupTask = (async () => {
    for (const browser of browsers) {
      if (browser.control) {
        const exit = new Promise(resolve => browser.child.once('exit', resolve));
        try { await browser.control.send('Browser.close', {}, 2000); } catch (_) { /* shutdown can close CDP first */ }
        if (browser.child.exitCode === null) await Promise.race([exit, delay(2000)]);
      }
      if (browser.cdp) browser.cdp.close(); if (browser.control) browser.control.close();
    }
    for (const child of children.slice().reverse()) await stopChild(child);
    for (const server of servers) {
      server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    }
    if (temp) fs.rmSync(temp, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 });
  })();
  return cleanupTask;
}

(async () => {
  try {
    assert(typeof WebSocket === 'function', '需要 Node >= 22（内置 WebSocket）');
    assert(fs.existsSync(CHROME), '缺少指定 Chrome：' + CHROME);
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fullbackup-'));
    artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fullbackup-artifacts-'));
    console.log('隔离运行目录：' + temp); console.log('保留的诊断目录：' + artifacts);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
      cleanup().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
    });
    const webOrigin = await applicationServer(), localOriginA = await staticServer(), localOriginB = await staticServer();
    assert.equal(new Set([webOrigin, localOriginA, localOriginB]).size, 3);
    const web = await startBrowser('web', webOrigin, 'server');
    await migrationCases(web);
    await web.ev('(async()=>{DATA=finalizeData(normalize(await DB.reload()));render();return true;})()');
    const expected = await web.ev('__fb.seed()');
    const initial = await web.ev('__fb.snapshot()');
    const ui = await web.ev(`(() => {
      state.view = 'data'; render();
      const btn = document.querySelector('[data-action="backup-now"]');
      return { backup: !!btn && /完整备份/.test(btn.textContent), restore: !!document.querySelector('[data-action="import-full-backup"]'),
        explanation: /完整备份/.test(document.getElementById('content').textContent),
        progress: !!document.getElementById('backupProgress') };
    })()`);
    assert.deepEqual(ui, { backup: true, restore: true, explanation: true, progress: true });
    await web.ev(`(() => {
      const original = backupNow;
      backupNow = (...args) => { const p = original(...args); __fb.watch(p); return p; };
      try { document.querySelector('[data-action="backup-now"]').click(); } finally { backupNow = original; }
      return true;
    })()`);
    assert.equal(await settled(web), true, '真实完整备份按钮返回 true');
    const downloaded = await waitFor(() => {
      const names = fs.readdirSync(web.downloads);
      if (names.some(x => x.endsWith('.crdownload'))) return false;
      const zip = names.find(x => x.endsWith('.zip')); return zip && path.join(web.downloads, zip);
    }, '真实 Chrome ZIP 下载');
    const downloadBytes = fs.readFileSync(downloaded);
    assert.equal(downloadBytes.readUInt32LE(0), 0x04034b50);
    assert.equal(await web.ev(`(async () => {
      const b = await FullBackup.unpack(__fb.bytes(${JSON.stringify(downloadBytes.toString('base64'))}));
      FullBackup.assertReferences(DB.inspectFile(b.database), b.files); return b.files.length;
    })()`), 4);
    assert(await web.ev('BackupCenter.getState().lastBackupAt') > initial.lastBackupAt);
    const webPack = await web.ev('__fb.bundle()');
    await screenshot(web, 'download'); pass('数据页文案、真实按钮/Promise、CDP 下载 ZIP、createFullBackup 与四份原文件');

    const localA = await startBrowser('local-a', localOriginA, 'local');
    await localA.ev(`__fb.sentinels(${JSON.stringify(webPack)})`); const beforeA = await localA.ev('__fb.snapshot()');
    assert.equal(await restore(localA, webPack), true);
    await verifyRestored(localA, expected, beforeA);
    const localPack = await localA.ev('__fb.bundle()');

    const localB = await startBrowser('local-b', localOriginB, 'local');
    await localB.ev(`__fb.sentinels(${JSON.stringify(localPack)})`); const beforeB = await localB.ev('__fb.snapshot()');
    assert.equal(await restore(localB, localPack), true);
    await verifyRestored(localB, expected, beforeB);

    const beforeWeb = await web.ev('__fb.snapshot()');
    await web.ev(`(async () => {
      cred.key = await CredVault.unlock('E2E-only-passphrase', DATA.credVault);
      __fb.assert(cred.key, '预先解锁测试凭据'); cred.unlocked = true;
      cred.plain = { 'account-test': 'E2E-only-secret' }; state.credentialShown = { 'account-test': true };
      return true;
    })()`);
    assert.equal(await restore(web, localPack), true);
    await verifyRestored(web, expected, beforeWeb);
    await negativeCases(localB, localPack);
    await negativeCases(web, localPack);
    await legacyImportCases(localB);
    await legacyImportCases(web);
    await directoryCases(localB);
    await serverBackupCases(web);
    await linkageCases(web);
    for (const browser of browsers) assert.deepEqual(browser.errors, [], browser.label + ' console.error / runtime exceptions');
    console.log('完整备份 E2E：通过 ' + passed + ' 组；含真实 AES-GCM 口令解密验证。');
  } catch (error) {
    process.exitCode = 1; console.error('FAIL ' + (error.stack || error));
    for (const browser of browsers) {
      try { await screenshot(browser, 'failure'); } catch (e) { diagnostics.push({ source: browser.label, screenshotError: e.message }); }
    }
  } finally {
    if (artifacts) {
      fs.writeFileSync(path.join(artifacts, 'diagnostics.json'), JSON.stringify({
        passed, diagnostics, browsers: browsers.map(b => ({ label: b.label, origin: b.origin, errors: b.errors })), screenshots
      }, null, 2));
      for (const filename of screenshots) console.log('截图：' + filename);
      console.log('诊断日志：' + path.join(artifacts, 'diagnostics.json'));
    }
    try { await cleanup(); } catch (error) { process.exitCode = 1; console.error('清理失败：' + error.message); }
  }
})();
