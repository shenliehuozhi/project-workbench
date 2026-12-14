'use strict';

/* ============================================================================
 * tests/server-login-limit-test.cjs —— 登录失败次数限制
 *
 * 单测直接用 createAuth 驱动，另有真起进程的一组验证 /api/login 的 429 契约。
 * 只用 OS 临时目录，绝不碰真实 data/ 与 8787 服务。
 * 单独运行：node tests/server-login-limit-test.cjs
 * ========================================================================== */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { createAuth } = require(path.join(ROOT, 'server/auth.js'));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-login-limit-'));
const children = new Set();
let passed = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
function fixture(name) { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; }
async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }

(async () => {
  const dir = fixture('main');
  const auth = createAuth(dir);
  auth.addUser('alice', 'correct-horse', 'admin');
  auth.addUser('bob', 'bob-secret', 'member');
  const IP = '10.0.0.7', IP2 = '10.0.0.8';

  await test('连续 4 次失败还不锁', () => {
    for (let i = 0; i < 4; i++) assert.equal(auth.login('alice', 'wrong-pw', IP), null);
    assert.equal(auth.blockedFor('alice', IP), 0);
  });

  await test('第 5 次失败锁定约 5 分钟', () => {
    assert.equal(auth.login('alice', 'wrong-pw', IP), null);
    const wait = auth.blockedFor('alice', IP);
    assert.ok(wait > 4 * 60 * 1000 && wait <= 5 * 60 * 1000, '锁定应约 5 分钟，实际 ' + wait + 'ms');
  });

  await test('锁定期间即使密码正确也拒绝，且带 retryAfter', () => {
    const r = auth.login('alice', 'correct-horse', IP);
    assert.ok(r && r.blocked, '应判定为 blocked');
    assert.ok(r.retryAfter > 0, 'retryAfter 应大于 0');
  });

  await test('账号维度独立于来源：同账号换 IP 仍锁，其他账号正常', () => {
    const same = auth.login('alice', 'correct-horse', IP2);
    assert.ok(same && same.blocked, '同一账号换来源仍应锁定');
    const ok = auth.login('bob', 'bob-secret', IP2);
    assert.equal(ok && ok.u, 'bob', '未失败的账号 / 来源应能登录');
  });

  await test('成功登录清掉该账号与该来源的失败计数', () => {
    auth.addUser('carol', 'carol-secret', 'member');
    const ip3 = '10.0.0.9';
    for (let i = 0; i < 4; i++) assert.equal(auth.login('carol', 'nope', ip3), null);
    assert.equal(auth.blockedFor('carol', ip3), 0, '4 次仍未锁');
    assert.equal(auth.login('carol', 'carol-secret', ip3).u, 'carol');
    assert.equal(auth.blockedFor('carol', ip3), 0, '成功后计数应清零');
    assert.equal(auth.login('carol', 'nope', ip3), null);
    assert.equal(auth.blockedFor('carol', ip3), 0, '清零后一次失败不应直接触发锁定');
  });

  await test('失败计数落盘：重建 auth 实例后仍处于锁定', () => {
    auth.addUser('dave', 'dave-secret', 'member');
    const ip4 = '10.0.0.10';
    for (let i = 0; i < 5; i++) auth.login('dave', 'nope', ip4);
    assert.ok(auth.blockedFor('dave', ip4) > 0);
    const again = createAuth(dir);
    assert.ok(again.blockedFor('dave', ip4) > 0, '重启后锁定应仍然有效');
  });

  await test('超过 15 分钟窗口的旧记录在加载时被丢弃', () => {
    const old = fixture('stale');
    const staleAt = Date.now() - 20 * 60 * 1000;
    fs.writeFileSync(path.join(old, 'login-attempts.json'), JSON.stringify({
      entries: [{ key: 'user:eve', fails: 9, firstAt: staleAt, until: 0 },
        { key: 'ip:10.0.0.11', fails: 9, firstAt: staleAt, until: 0 }]
    }), 'utf8');
    const a = createAuth(old);
    a.addUser('eve', 'eve-secret', 'member');
    assert.equal(a.blockedFor('eve', '10.0.0.11'), 0, '过期窗口不应再锁');
    assert.equal(a.login('eve', 'eve-secret', '10.0.0.11').u, 'eve');
  });

  await test('记录上限 500 条：超量后裁剪，不无限增长', () => {
    const big = fixture('cap');
    const entries = [];
    for (let i = 0; i < 600; i++) entries.push({ key: 'ip:10.1.' + (i >> 8) + '.' + (i & 255), fails: 1, firstAt: Date.now(), until: 0 });
    fs.writeFileSync(path.join(big, 'login-attempts.json'), JSON.stringify({ entries }), 'utf8');
    const a = createAuth(big);
    a.addUser('frank', 'frank-secret', 'member');
    a.login('frank', 'nope', '10.2.0.1');
    const saved = JSON.parse(fs.readFileSync(path.join(big, 'login-attempts.json'), 'utf8'));
    assert.ok(Array.isArray(saved.entries) && saved.entries.length <= 500,
      '落盘条目应被裁剪到 500 以内，实际 ' + saved.entries.length);
  });

  /* ---------- 真起进程：/api/login 的 429 契约 ---------- */

  const httpDir = fixture('http');
  const seed = createAuth(httpDir);
  seed.addUser('admin', 'http-admin-pw', 'admin');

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
  const post = async body => {
    const r = await fetch(base + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
    });
    return { status: r.status, json: await r.json().catch(() => null), retryAfter: r.headers.get('retry-after') };
  };

  await test('HTTP：前 5 次错误是 401，第 6 次变 429 并带 Retry-After', async () => {
    for (let i = 1; i <= 5; i++) {
      const r = await post({ u: 'admin', p: 'wrong' });
      assert.equal(r.status, 401, '第 ' + i + ' 次错误应为 401');
    }
    const locked = await post({ u: 'admin', p: 'http-admin-pw' });
    assert.equal(locked.status, 429, '锁定后应是 429，拿到 ' + locked.status);
    assert.ok(Number(locked.retryAfter) > 0, 'Retry-After 应为正数');
    assert.match(String(locked.json && locked.json.error), /稍后再试/);
  });

  child.kill();
  for (const c of children) { try { c.kill(); } catch (e) { /* 已退出 */ } }
  await sleep(50);

  console.log('\n登录失败限制：' + passed + ' 项全过');
  process.exit(0);
})().catch(err => {
  for (const c of children) { try { c.kill(); } catch (e) { /* 已退出 */ } }
  console.error('FAIL ' + (err && err.message ? err.message : err));
  console.error(err && err.stack);
  process.exit(1);
});
