'use strict';

/* ============================================================================
 * tests/server-verify-backup-test.cjs —— 恢复演练（只读校验备份包）
 *
 *   1. 单测：完整备份包演练通过，表数 / 行数 / 原件数 / SHA-256 都与快照一致；
 *      包被篡改能报错；文件名不合法 404；演练不改变当前数据版本。
 *   2. 真起进程：匿名 401、普通成员 403、管理员 200，且演练后数据版本不变。
 *
 * 只用 OS 临时目录，绝不碰真实 data/ 与 8787 服务。
 * 单独运行：node tests/server-verify-backup-test.cjs
 * ========================================================================== */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { createStore, sha256 } = require(path.join(ROOT, 'server/store.js'));
const { createFileStore } = require(path.join(ROOT, 'server/files.js'));
const { createMdImgStore } = require(path.join(ROOT, 'server/mdimg.js'));
const { createSettings } = require(path.join(ROOT, 'server/settings.js'));
const { createAuth } = require(path.join(ROOT, 'server/auth.js'));
const { createBackupJob } = require(path.join(ROOT, 'server/backupjob.js'));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-verify-backup-'));
const children = new Set();
let SQL, passed = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
function fixture(name) { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; }
async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }

function sqlite(tag) {
  const db = new SQL.Database();
  try {
    db.run('CREATE TABLE "projects" (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    db.run('INSERT INTO "projects" VALUES (?,?)', ['P1', JSON.stringify({ id: 'P1', name: '项目甲' })]);
    db.run('INSERT INTO "projects" VALUES (?,?)', ['P2', JSON.stringify({ id: 'P2', name: '项目乙' })]);
    db.run('CREATE TABLE "plans" (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    for (let i = 1; i <= 3; i++) db.run('INSERT INTO "plans" VALUES (?,?)', ['L' + i, JSON.stringify({ id: 'L' + i, title: '安排' + i })]);
    db.run('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    db.run('INSERT INTO meta VALUES (?,?)', ['initialized', '1']);
    if (tag) db.run('INSERT INTO meta VALUES (?,?)', ['tag', tag]);
    return Buffer.from(db.export());
  } finally { db.close(); }
}

function components(name) {
  const dir = fixture(name);
  const store = createStore(dir);
  const legacy = createMdImgStore(dir, path.join(dir, 'uploads'));
  const files = createFileStore(dir, { legacyExists: id => !!legacy.get(id) });
  const settings = createSettings(dir);
  assert.equal(store.write(sqlite(), { expectVersion: 0 }).ok, true);
  const job = createBackupJob({ dataDir: dir, store, files, mdimg: legacy, settings, log: () => {} });
  return { dir, store, files, legacy, settings, job };
}

(async () => {
  SQL = await require(path.join(ROOT, 'vendor/sql-asm.js'))();

  const c = components('kit');
  const packed = await c.job.run(true);
  assert.equal(packed.ok, true, '测试前置：应先能生成完整备份');

  const infoBefore = c.store.info();

  await test('演练通过：表数 / 行数 / 原件数与快照一致', async () => {
    const r = await c.job.verifyFile(packed.name);
    assert.equal(r.ok, true);
    assert.equal(r.name, packed.name);
    assert.equal(r.tables, 2, '应识别出 projects / plans 两张业务表');
    assert.equal(r.rows, 5, '2 个项目 + 3 条安排');
    assert.equal(r.files, 0);
    assert.equal(r.databaseSha256, c.store.info().sha256, '包内数据库 SHA-256 应与当前快照一致');
    assert.match(String(r.exportedAt), /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(r.tablesList, ['plans', 'projects']);
  });

  await test('演练是只读的：当前数据版本与哈希都不变', () => {
    const after = c.store.info();
    assert.equal(after.version, infoBefore.version);
    assert.equal(after.sha256, infoBefore.sha256);
    assert.equal(fs.existsSync(path.join(c.job.root, packed.name)), true, '备份包仍在原位');
  });

  await test('包被篡改时演练失败，不会假装能恢复', async () => {
    const file = path.join(c.job.root, packed.name);
    const original = fs.readFileSync(file);
    const broken = Buffer.from(original);
    broken[Math.floor(broken.length / 2)] ^= 0xff;
    fs.writeFileSync(file, broken);
    await assert.rejects(() => c.job.verifyFile(packed.name), /CRC|SHA-256|manifest|ZIP/i,
      '篡改过的包必须报错');
    fs.writeFileSync(file, original);
    const ok = await c.job.verifyFile(packed.name);
    assert.equal(ok.ok, true, '恢复原文件后应重新通过');
  });

  await test('文件名不合法 / 不存在：404，不读任意路径', async () => {
    for (const bad of ['../settings.json', 'workbench-full-19990101.zip', '', 'notes.txt']) {
      await assert.rejects(() => c.job.verifyFile(bad),
        e => e.status === 404, '应拒绝：' + JSON.stringify(bad));
    }
  });

  await test('灾难兜底：只剩 sqlite 快照、元信息丢失时能重新起库', () => {
    const d = fixture('manual-restore');
    const s = createStore(d);
    assert.equal(s.write(sqlite('one'), { expectVersion: 0 }).ok, true);
    assert.equal(s.write(sqlite('two'), { expectVersion: 1 }).ok, true);
    const snaps = s.backups();
    assert.ok(snaps.length >= 1, '写第二版前应留了一份旧快照');
    /* 模拟灾难现场：服务停、meta / 收据 / 提交意图都丢了，只剩 sqlite 文件 */
    for (const f of ['meta.json', 'db-intent.json', 'db-candidate.sqlite']) {
      try { fs.unlinkSync(path.join(d, f)); } catch (e) { /* 本来就没有 */ }
    }
    fs.rmSync(path.join(d, 'db-receipts'), { recursive: true, force: true });
    fs.copyFileSync(path.join(d, 'backups', snaps[0].name), path.join(d, 'workbench.sqlite'));
    /* 重新起库：recover() 应接受这份 sqlite 并重建元信息 */
    const again = createStore(d);
    assert.ok(again.info().version >= 1, '应重建版本号');
    const db = new SQL.Database(again.read().bytes);
    try {
      const tag = db.exec("SELECT value FROM meta WHERE key='tag'")[0].values[0][0];
      assert.equal(tag, 'one', '恢复出来的应是快照那一版');
    } finally { db.close(); }
  });

  /* ---------- 真起进程：权限边界 ---------- */

  const httpDir = fixture('http');
  const seed = components('http-seed');
  fs.cpSync(seed.dir, httpDir, { recursive: true });
  const httpStore = createStore(httpDir);
  const legacy = createMdImgStore(httpDir, path.join(httpDir, 'uploads'));
  const files = createFileStore(httpDir, { legacyExists: id => !!legacy.get(id) });
  const settings = createSettings(httpDir);
  const job = createBackupJob({ dataDir: httpDir, store: httpStore, files, mdimg: legacy, settings, log: () => {} });
  const made = await job.run(true);
  assert.equal(made.ok, true);
  const auth = createAuth(httpDir);
  auth.addUser('admin', 'verify-admin-pw', 'admin');
  auth.addUser('member', 'verify-member-pw', 'member');

  const boot = String.raw`
    const http = require('node:http'), path = require('node:path'), root = process.argv[1];
    require('node:os').networkInterfaces = () => ({});
    const original = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      this.once('listening', () => process.send({ port: this.address().port }));
      return original.call(this, { host: '127.0.0.1', port: 0 }, args.find(v => typeof v === 'function'));
    };
    const jobs = require(path.join(root, 'server/jobs.js')), makeJob = jobs.createHolidayJob;
    jobs.createHolidayJob = (...a) => { const j = makeJob(...a); j.start = () => {}; return j; };
    const bj = require(path.join(root, 'server/backupjob.js')), makeBackup = bj.createBackupJob;
    bj.createBackupJob = (...a) => { const j = makeBackup(...a); j.start = () => {}; return j; };
    require(path.join(root, 'server/server.js'));
  `;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PORT|WB_DATA_DIR|WB_MDIMG_DIR|NODE_OPTIONS)$/i.test(k)));
  Object.assign(env, { PORT: '0', WB_DATA_DIR: httpDir, WB_MDIMG_DIR: path.join(httpDir, 'uploads') });
  const child = spawn(process.execPath, ['-e', boot, ROOT], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  children.add(child);
  let output = '';
  child.stdout.on('data', d => { output += d; });
  child.stderr.on('data', d => { output += d; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('服务启动超时：' + output)), 20000);
    child.once('message', m => { clearTimeout(timer); resolve(m.port); });
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('服务退出 ' + code + '：' + output)); });
  });
  assert.ok(port > 0 && port !== 8787, '绝不连接真实服务');
  const base = 'http://127.0.0.1:' + port;
  async function post(body, cookie) {
    const r = await fetch(base + '/api/db/verify-backup', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(30000)
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  }
  async function login(u, p) {
    const r = await fetch(base + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u, p }), signal: AbortSignal.timeout(20000)
    });
    assert.equal(r.status, 200, '登录应成功：' + u);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const adminCookie = await login('admin', 'verify-admin-pw');
  const memberCookie = await login('member', 'verify-member-pw');
  const versionBefore = httpStore.info().version;

  await test('HTTP：匿名 401、普通成员 403，只有管理员能演练', async () => {
    assert.equal((await post({ name: made.name })).status, 401);
    assert.equal((await post({ name: made.name }, memberCookie)).status, 403);
    const r = await post({ name: made.name }, adminCookie);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.tables, 2);
    assert.equal(r.json.rows, 5);
  });

  await test('HTTP：演练后服务端数据版本不变', () => {
    assert.equal(httpStore.info().version, versionBefore);
  });

  child.kill();
  for (const c2 of children) { try { c2.kill(); } catch (e) { /* 已退出 */ } }
  await sleep(50);

  console.log('\n恢复演练：' + passed + ' 项全过');
  process.exit(0);
})().catch(err => {
  for (const c of children) { try { c.kill(); } catch (e) { /* 已退出 */ } }
  console.error('FAIL ' + (err && err.message ? err.message : err));
  console.error(err && err.stack);
  process.exit(1);
});
