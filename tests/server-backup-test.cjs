'use strict';

/* ============================================================================
 * tests/server-backup-test.cjs —— 服务端每日完整备份调度
 *
 * 两部分：
 *   1. 注入时钟的单测：到点触发 / 同日去重 / 缺件整体失败 / 30 分钟冷却重试 /
 *      重启续算 / 保留份数只清本命名空间 / 空库跳过 / 并发互斥 / 配置校验。
 *   2. 真起进程的 HTTP 组：管理员权限边界、配置部分更新、手动备份、下载与非法文件名。
 *
 * 只用 OS 临时目录，绝不碰真实 data/ 与 8787 服务。
 * 单独运行：node tests/server-backup-test.cjs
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
const FullBackup = require(path.join(ROOT, 'fullbackup.js'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const LICENSE = Buffer.from([0, 255, 12, 65, 66, 0]);
const ATTACHMENT = Buffer.from('<script>not executable</script>\n');
const LEGACY_ID = '1234567890abcdef';
const RETRY_MS = 30 * 60 * 1000;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-server-backup-'));
const children = new Set();
let SQL, passed = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
function fixture(name) { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; }
function opts(bytes, name) { return { sha256: sha256(bytes), name }; }
async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(25); }
  throw new Error('等待超时');
}
const pad = n => String(n).padStart(2, '0');
const dayKey = d => String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate());

function data() {
  return {
    assets: [{ id: 'asset', licenses: [{ id: 'L1', name: 'original.lic', type: 'application/octet-stream' }] }],
    attachments: [{ id: 'A1', name: 'notes.html', type: 'text/html' }],
    knowledge: [{ id: 'K1', body: '![pixel](img:I1) ![legacy](file:' + LEGACY_ID + ')' }]
  };
}
function sqlite() {
  const db = new SQL.Database();
  try {
    for (const [table, records] of Object.entries(data())) {
      db.run('CREATE TABLE "' + table + '" (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
      for (const row of records) db.run('INSERT INTO "' + table + '" VALUES (?,?)', [row.id, JSON.stringify(row)]);
    }
    db.run('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    db.run('INSERT INTO meta VALUES (?,?)', ['initialized', '1']);
    return Buffer.from(db.export());
  } finally { db.close(); }
}
function legacyFixture(dir) {
  const root = path.join(dir, 'uploads'); fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'legacy.png'), PNG);
  fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({
    files: { [LEGACY_ID]: { id: LEGACY_ID, file: 'legacy.png', size: PNG.length, mime: 'image/png', name: 'legacy', at: 1 } }
  }));
  return root;
}
function components(name, seed = true) {
  const dir = fixture(name);
  const store = createStore(dir);
  const legacy = createMdImgStore(dir, legacyFixture(dir));
  const files = createFileStore(dir, { legacyExists: id => !!legacy.get(id) });
  const settings = createSettings(dir);
  if (seed) {
    assert.equal(store.write(sqlite(), { expectVersion: 0 }).ok, true);
    files.put('license', 'L1', LICENSE, opts(LICENSE, 'original.lic'));
    files.put('attachment', 'A1', ATTACHMENT, opts(ATTACHMENT, 'notes.html'));
    files.put('img', 'I1', PNG, opts(PNG, 'pixel.png'));
  }
  return { dir, store, legacy, files, settings };
}
function clocked(c, start) {
  const box = { t: start || new Date(2026, 10, 17, 9, 0, 0) };
  const job = createBackupJob({ dataDir: c.dir, store: c.store, files: c.files, mdimg: c.legacy,
    settings: c.settings, log: () => {}, now: () => box.t });
  return { job, box };
}
function licenseDir(c, id = 'L1') {
  return path.join(c.files.root, 'license-' + sha256('license:' + id));
}
async function assertBundle(bytes, c) {
  const bundle = await FullBackup.unpack(bytes);
  assert.equal(sha256(bundle.database), sha256(c.store.snapshot().bytes), '包内数据库与快照逐字节一致');
  const db = new SQL.Database(bundle.database);
  try {
    const { extract } = require(path.join(ROOT, 'server/migration.js'));
    FullBackup.assertReferences(extract(db).data, bundle.files);
  } finally { db.close(); }
  assert.equal(bundle.files.length, 4, 'license + attachment + img + 旧截图共 4 份原件');
}

(async () => {
  SQL = await require(path.join(ROOT, 'vendor/sql-asm.js'))();

  /* ---------- 注入时钟的单测 ---------- */

  const c1 = components('tick');
  const { job, box } = clocked(c1);
  const day1 = dayKey(box.t);

  await test('未到点 tick 不跑，nextRunAt 指向当天配置时间', async () => {
    job.tick();
    assert.equal(job.status().running, false);
    assert.equal(job.status().lastDay, '');
    assert.equal(job.status().nextRunAt, new Date(2026, 10, 17, 18, 0).getTime());
    assert.deepEqual(job.status().files, []);
  });

  await test('到点 tick 自动生成完整包：数据库与快照一致、覆盖全部引用', async () => {
    box.t = new Date(2026, 10, 17, 18, 0, 0);
    job.tick();
    await waitFor(() => job.status().lastDay === day1 && !job.status().running);
    const st = job.status();
    assert.equal(st.lastResult, 'ok');
    assert.equal(st.lastError, '');
    assert.equal(st.lastName, 'workbench-full-' + day1 + '.zip');
    assert.equal(st.files.length, 1);
    const bytes = fs.readFileSync(path.join(job.root, st.lastName));
    await assertBundle(bytes, c1);
    const saved = JSON.parse(fs.readFileSync(job.stateFile, 'utf8'));
    assert.equal(saved.lastDay, day1, '状态应落盘');
  });

  await test('同日成功不重复跑，nextRunAt 指向明天到点', async () => {
    const before = job.status().lastOkAt;
    box.t = new Date(2026, 10, 17, 23, 59, 0);
    job.tick();
    await sleep(100);
    assert.equal(job.status().running, false);
    assert.equal(job.status().lastOkAt, before);
    assert.equal(job.status().files.length, 1);
    assert.equal(job.status().nextRunAt, new Date(2026, 10, 18, 18, 0).getTime());
  });

  await test('缺原件整体失败：不产新包、旧包保留、进入 30 分钟冷却', async () => {
    const aside = licenseDir(c1) + '.aside';
    fs.renameSync(licenseDir(c1), aside);
    c1.aside = aside;
    box.t = new Date(2026, 10, 18, 18, 0, 0);
    const r = await job.run(false);
    assert.equal(r.ok, false);
    assert.match(r.error, /缺少.*原文件/);
    const st = job.status();
    assert.equal(st.lastDay, day1, '失败不推进 lastDay');
    assert.equal(st.files.length, 1, '昨天的旧包必须保留');
    assert.equal(st.nextRunAt, box.t.getTime() + RETRY_MS);
    assert.equal(fs.readdirSync(job.root).some(n => n.endsWith('.tmp-' + process.pid)), false, '不留临时文件');
  });

  await test('冷却期内不重试；冷却到点再试；补回原件后成功', async () => {
    const day2 = '20261118';
    box.t = new Date(2026, 10, 18, 18, 10, 0);
    job.tick();
    assert.equal(job.status().running, false, '冷却期内 tick 不应启动');
    box.t = new Date(2026, 10, 18, 18, 31, 0);
    job.tick();
    await waitFor(() => job.status().nextRunAt === box.t.getTime() + RETRY_MS && !job.status().running);
    assert.equal(job.status().lastDay, day1, '仍缺件，再次失败');
    fs.renameSync(c1.aside, licenseDir(c1));
    box.t = new Date(2026, 10, 18, 19, 2, 0);
    job.tick();
    await waitFor(() => job.status().lastDay === day2 && !job.status().running);
    assert.equal(job.status().lastError, '');
    await assertBundle(fs.readFileSync(path.join(job.root, 'workbench-full-' + day2 + '.zip')), c1);
  });

  await test('保留份数只清本命名空间，无关文件不动', async () => {
    c1.settings.set({ backup: { enabled: true, time: '18:00', keep: 2 } });
    fs.writeFileSync(path.join(job.root, 'notes.txt'), '别删我');
    fs.writeFileSync(path.join(job.root, 'workbench-full-invalid.zip'), '不是本任务的命名');
    for (const day of [19, 20]) {
      box.t = new Date(2026, 10, day, 18, 0, 0);
      const r = await job.run(true);
      assert.equal(r.ok, true, '第 ' + day + ' 天备份应成功');
    }
    const names = fs.readdirSync(job.root).sort();
    assert.deepEqual(names.filter(n => /^workbench-full-\d{8}\.zip$/.test(n)),
      ['workbench-full-20261119.zip', 'workbench-full-20261120.zip'], '只保留最新 2 份');
    assert.ok(names.includes('notes.txt'), '无关文件保留');
    assert.ok(names.includes('workbench-full-invalid.zip'), '非本命名空间文件保留');
  });

  await test('重启后状态续算：lastDay/lastOkAt 读回，到点继续跑', async () => {
    const again = createBackupJob({ dataDir: c1.dir, store: c1.store, files: c1.files, mdimg: c1.legacy,
      settings: c1.settings, log: () => {}, now: () => box.t });
    box.t = new Date(2026, 10, 21, 9, 0, 0);
    assert.equal(again.status().lastDay, '20261120');
    assert.ok(again.status().lastOkAt > 0);
    assert.equal(again.status().nextRunAt, new Date(2026, 10, 21, 18, 0).getTime());
    again.tick();
    assert.equal(again.status().running, false);
    box.t = new Date(2026, 10, 21, 18, 0, 0);
    again.tick();
    await waitFor(() => again.status().lastDay === '20261121' && !again.status().running);
    again.stop();
  });

  await test('空数据库跳过并记当天，不进入失败重试', async () => {
    const c = components('empty', false);
    const { job: j, box: b } = clocked(c, new Date(2026, 10, 17, 18, 0, 0));
    const r = await j.run(false);
    assert.deepEqual(r, { ok: true, skipped: 'empty' });
    assert.equal(j.status().lastDay, dayKey(b.t));
    assert.equal(j.status().lastResult, 'empty');
    assert.equal(j.status().nextRunAt, new Date(2026, 10, 18, 18, 0).getTime());
    j.tick();
    assert.equal(j.status().running, false);
    assert.deepEqual(j.status().files, []);
  });

  await test('并发手动备份互斥：第二个请求拿到 busy', async () => {
    const c = components('busy');
    const { job: j } = clocked(c, new Date(2026, 10, 17, 18, 0, 0));
    const p1 = j.run(true);
    const r2 = await j.run(true);
    assert.equal(r2.busy, true);
    const r1 = await p1;
    assert.equal(r1.ok, true);
  });

  await test('配置写入严格校验；部分补丁合法；坏文件读档回落默认', async () => {
    const c = components('config', false);
    const s = c.settings;
    for (const bad of [{ time: '25:00' }, { time: '9:00' }, { keep: 0 }, { keep: 366 }, { keep: 1.5 },
      { enabled: 'yes' }, 'not-an-object']) {
      assert.throws(() => s.set({ backup: bad }), '非法配置应拒绝：' + JSON.stringify(bad));
    }
    s.set({ backup: { enabled: true, time: '07:30', keep: 3 } });
    assert.deepEqual(s.get().backup, { enabled: true, time: '07:30', keep: 3 });
    s.set({ requireLogin: false });
    assert.deepEqual(s.get().backup, { enabled: true, time: '07:30', keep: 3 }, '改别的设置不动备份配置');
    const broken = fixture('broken-settings');
    fs.writeFileSync(path.join(broken, 'settings.json'), '{oops');
    assert.deepEqual(createSettings(broken).get().backup, { enabled: true, time: '18:00', keep: 7 });
    const weird = fixture('weird-settings');
    fs.writeFileSync(path.join(weird, 'settings.json'),
      JSON.stringify({ backup: { enabled: false, time: '99:99', keep: 0 } }));
    assert.deepEqual(createSettings(weird).get().backup, { enabled: false, time: '18:00', keep: 7 },
      '读档容错：非法字段回落默认，明确的 false 保留');
  });

  await test('禁用调度后 tick 不跑、nextRunAt 为 0；file() 只认合法命名', async () => {
    const c = components('disabled');
    const { job: j, box: b } = clocked(c, new Date(2026, 10, 17, 18, 0, 0));
    c.settings.set({ backup: { enabled: false, time: '18:00', keep: 7 } });
    j.tick();
    assert.equal(j.status().running, false);
    assert.equal(j.status().nextRunAt, 0);
    const r = await j.run(true);
    assert.equal(r.ok, true, '禁用只停调度，手动备份仍可用');
    assert.ok(j.file(r.name), '合法名字能找到');
    assert.equal(j.file('../settings.json'), null);
    assert.equal(j.file('notes.txt'), null);
    assert.equal(j.file('workbench-full-19990101.zip'), null);
    assert.equal(b.t.getDate(), 17);
  });

  job.stop();

  /* ---------- 真起进程的 HTTP 组 ---------- */

  const httpDir = fixture('http');
  const hc = components('http-seed');
  /* 把种子数据搬进 HTTP 服务的数据目录（同一套 store/files 布局） */
  fs.cpSync(hc.dir, httpDir, { recursive: true });
  const auth = createAuth(httpDir);
  auth.addUser('admin', 'isolated-backup-admin', 'admin');
  auth.addUser('member', 'isolated-backup-member', 'member');

  const boot = String.raw`
    const http = require('node:http'), path = require('node:path'), root = process.argv[1];
    require('node:os').networkInterfaces = () => ({});
    const original = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      this.once('listening', () => process.send({ port: this.address().port }));
      return original.call(this, { host: '127.0.0.1', port: 0 }, args.find(v => typeof v === 'function'));
    };
    // 测试子进程：停掉节假日与备份的自动调度，只测路由本身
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
  async function request(url, method = 'GET', body, headers = {}) {
    const response = await fetch(base + url, { method, headers, body, signal: AbortSignal.timeout(30000) });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers: response.headers, bytes,
      json: /application\/json/.test(response.headers.get('content-type') || '') ? JSON.parse(bytes.toString()) : null };
  }
  const json = (url, method, value, headers) => request(url, method, JSON.stringify(value), { 'Content-Type': 'application/json', ...headers });
  async function login(u, p) {
    const r = await json('/api/login', 'POST', { u, p });
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const admin = await login('admin', 'isolated-backup-admin');
  const member = await login('member', 'isolated-backup-member');

  await test('HTTP：备份调度状态只有管理员能看（匿名 401 / 普通 403）', async () => {
    assert.equal((await request('/api/backup/status')).status, 401);
    assert.equal((await request('/api/backup/status', 'GET', undefined, { Cookie: member })).status, 403);
    const r = await request('/api/backup/status', 'GET', undefined, { Cookie: admin });
    assert.equal(r.status, 200);
    assert.equal(r.json.enabled, true);
    assert.equal(r.json.time, '18:00');
    assert.equal(r.json.keep, 7);
    assert.ok(Array.isArray(r.json.files));
  });

  await test('HTTP：配置部分更新保留未传字段，并落盘', async () => {
    const r = await json('/api/backup/config', 'POST', { keep: 3 }, { Cookie: admin });
    assert.equal(r.status, 200);
    assert.deepEqual({ enabled: r.json.enabled, time: r.json.time, keep: r.json.keep },
      { enabled: true, time: '18:00', keep: 3 });
    const saved = JSON.parse(fs.readFileSync(path.join(httpDir, 'settings.json'), 'utf8'));
    assert.deepEqual(saved.backup, { enabled: true, time: '18:00', keep: 3 });
    const r2 = await json('/api/backup/config', 'POST', { time: '06:15', enabled: false }, { Cookie: admin });
    assert.equal(r2.status, 200);
    assert.deepEqual({ enabled: r2.json.enabled, time: r2.json.time, keep: r2.json.keep },
      { enabled: false, time: '06:15', keep: 3 });
    await json('/api/backup/config', 'POST', { enabled: true, time: '18:00' }, { Cookie: admin });
  });

  await test('HTTP：非法配置 400 且不改动现值', async () => {
    for (const bad of [{ time: '25:00' }, { keep: 0 }, { keep: 400 }, { enabled: 'yes' }]) {
      const r = await json('/api/backup/config', 'POST', bad, { Cookie: admin });
      assert.equal(r.status, 400, JSON.stringify(bad) + ' 应 400');
    }
    const st = (await request('/api/backup/status', 'GET', undefined, { Cookie: admin })).json;
    assert.deepEqual({ enabled: st.enabled, time: st.time, keep: st.keep }, { enabled: true, time: '18:00', keep: 3 });
  });

  await test('HTTP：普通用户与跨站请求不能改配置 / 手动备份', async () => {
    assert.equal((await json('/api/backup/config', 'POST', { keep: 9 }, { Cookie: member })).status, 403);
    assert.equal((await request('/api/backup/run', 'POST', undefined, { Cookie: member })).status, 403);
    assert.equal((await json('/api/backup/config', 'POST', { keep: 9 },
      { Cookie: admin, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await request('/api/backup/run', 'POST', undefined,
      { Cookie: admin, 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  });

  let todayName = '';
  await test('HTTP：管理员手动备份成功，包内容与数据一致', async () => {
    const r = await request('/api/backup/run', 'POST', undefined, { Cookie: admin });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    todayName = r.json.name;
    assert.equal(todayName, 'workbench-full-' + dayKey(new Date()) + '.zip');
    const disk = fs.readFileSync(path.join(httpDir, 'full-backups', todayName));
    assert.equal(disk.length, r.json.size);
    const bundle = await FullBackup.unpack(new Uint8Array(disk));
    const cur = createStore(httpDir).snapshot();
    assert.equal(sha256(bundle.database), sha256(cur.bytes));
    assert.equal(bundle.files.length, 4);
  });

  await test('HTTP：下载备份字节一致；权限与非法文件名被拒', async () => {
    const r = await request('/api/backup/file/' + todayName, 'GET', undefined, { Cookie: admin });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /application\/zip/);
    assert.match(r.headers.get('content-disposition'), /attachment/);
    const disk = fs.readFileSync(path.join(httpDir, 'full-backups', todayName));
    assert.ok(r.bytes.equals(disk), '下载字节与磁盘一致');
    assert.equal((await request('/api/backup/file/' + todayName, 'GET', undefined, { Cookie: member })).status, 403);
    assert.equal((await request('/api/backup/file/' + todayName)).status, 401);
    assert.equal((await request('/api/backup/file/..%2Fsettings.json', 'GET', undefined, { Cookie: admin })).status, 404);
    assert.equal((await request('/api/backup/file/workbench-full-19990101.zip', 'GET', undefined, { Cookie: admin })).status, 404);
  });

  /* 收尾：只停自己起的进程，只删自己的临时目录 */
  child.kill();
  await waitFor(() => child.exitCode !== null || child.signalCode !== null, 5000).catch(() => {});
  children.delete(child);
  await sleep(200);
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }

  console.log('\n==============================');
  console.log('通过 ' + passed + ' 组');
  console.log('全部通过');
  process.exit(0);
})().catch(e => {
  for (const child of children) { try { child.kill(); } catch (_) { /* 忽略 */ } }
  console.error('FAIL', e);
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* 忽略 */ }
  process.exit(1);
});