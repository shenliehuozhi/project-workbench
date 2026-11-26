#!/usr/bin/env node
/* ============================================================================
 * tests/filesopen-test.cjs —— 本机打开接口 /api/files/open 与 /api/docpath/open 的测试
 *
 * 这两个接口比扫描危险：它们能让服务端唤起本机默认程序。所以这里验证的是
 * 「不该打开的统统打回」，而不是「能打开」：
 *   · 没登录 → 401；
 *   · 路径不在这条项目登记的目录里（哪怕真实存在）→ 403；
 *   · 传的是目录 → 400；文件或项目不存在 → 404；相对路径 → 400；
 *   · 只有登记目录里的真实文件能过，且必须带项目 id。
 * 全程 WB_DOCPATH_DRYRUN=1，只校验、不真的弹窗。
 *
 * 单独运行：node tests/filesopen-test.cjs
 * ========================================================================== */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 8915);
const BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fileopen-'));
const ROOTDIR = path.join(TMP, 'registered');   // 项目登记的目录
const OUTSIDE = path.join(TMP, 'outside');      // 目录外，同样存在的文件
const FILE = path.join(ROOTDIR, '验收单.pdf');
const DIR = path.join(ROOTDIR, '图纸');
const OUT_FILE = path.join(OUTSIDE, '机密.pdf');
const PID = 'p-open-1';

let pass = 0, fail = 0;
const results = [];
async function t(name, fn) {
  try { await fn(); pass++; results.push('  PASS  ' + name); }
  catch (e) { fail++; results.push('  FAIL  ' + name + '\n        ' + (e && e.message)); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || '断言失败'); }
function eq(a, b, msg) {
  if (a !== b) throw new Error((msg || '不相等') + '：' + JSON.stringify(a) + ' !== ' + JSON.stringify(b));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

let cookie = '';
async function json(p, opts) {
  const headers = Object.assign({ Cookie: cookie }, (opts && opts.headers) || {});
  const r = await fetch(BASE + p, Object.assign({}, opts, { headers }));
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}
const open = (projectId, target) => json('/api/files/open', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId, path: target })
});
const openDir = (projectId, target) => json('/api/docpath/open', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId, path: target })
});

function seedDb() {
  const SQL = require(path.join(ROOT, 'vendor', 'sql-asm.js'));
  /* sql.js 的工厂是异步初始化的；这里用同步包装，下面 await 一次即可 */
  return Promise.resolve(SQL()).then(ctor => {
    const db = new ctor.Database();
    db.run('CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    db.run('INSERT INTO projects VALUES (?, ?)', [PID, JSON.stringify({ id: PID, name: '测试项目', docPath: ROOTDIR })]);
    db.run('INSERT INTO projects VALUES (?, ?)', ['p-no-path', JSON.stringify({ id: 'p-no-path', name: '没填目录的项目', docPath: '' })]);
    const bytes = Buffer.from(db.export());
    db.close();
    return bytes;
  });
}

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(OUTSIDE, { recursive: true });
  fs.writeFileSync(FILE, Buffer.alloc(1024, 7));
  fs.writeFileSync(OUT_FILE, Buffer.alloc(512, 9));
  const bytes = await seedDb();

  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT), WB_DATA_DIR: TMP, WB_DOCPATH_DRYRUN: '1'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  child.stdout.on('data', d => { out += d.toString(); });
  child.stderr.on('data', d => { out += d.toString(); });

  let up = false;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) { up = true; break; } } catch (e) { /* 等 */ }
    await sleep(200);
  }
  if (!up) { console.error('服务没起来：\n' + out); child.kill(); process.exit(1); }

  try {
    const pw = (fs.readFileSync(path.join(TMP, '初始密码.txt'), 'utf8').match(/密  码：(\S+)/) || [])[1];
    const login = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    eq(login.status, 200, '登录应成功');
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];

    /* 上传带项目行的库：让服务端能按 id 读到登记的 docPath */
    const put = await fetch(BASE + '/api/db', {
      method: 'PUT',
      headers: {
        Cookie: cookie, 'Content-Type': 'application/octet-stream',
        'X-WB-Protocol': '2', 'X-DB-Version': '0'
      },
      body: bytes
    });
    eq(put.status, 200, '写入测试库应成功：' + (await put.text()).slice(0, 200));

    await t('未登录打开 → 401', async () => {
      const saved = cookie; cookie = '';
      const r = await open(PID, FILE);
      cookie = saved;
      eq(r.status, 401, '应要求登录');
    });

    await t('登记目录里的真实文件 → dryrun 成功', async () => {
      const r = await open(PID, FILE);
      eq(r.status, 200, JSON.stringify(r.body));
      eq(r.body.ok, true);
      eq(r.body.dryRun, true);
      eq(r.body.path, path.resolve(FILE), '返回规范化后的路径');
    });

    await t('目录外的真实文件 → 403 拒绝', async () => {
      const r = await open(PID, OUT_FILE);
      eq(r.status, 403, JSON.stringify(r.body));
      ok(/不在项目登记/.test(r.body.error || ''), '应说明越界：' + r.body.error);
    });

    await t('传的是文件夹 → 400', async () => {
      const r = await open(PID, DIR);
      eq(r.status, 400, JSON.stringify(r.body));
      ok(/文件夹/.test(r.body.error || ''), '应说明不是文件：' + r.body.error);
    });

    await t('不存在的文件 → 404', async () => {
      const r = await open(PID, path.join(ROOTDIR, '没有这个文件.pdf'));
      eq(r.status, 404, JSON.stringify(r.body));
    });

    await t('项目 id 不存在 → 404', async () => {
      const r = await open('p-missing', FILE);
      eq(r.status, 404, JSON.stringify(r.body));
      ok(/还没登记/.test(r.body.error || ''), '应说明项目没登记目录：' + r.body.error);
    });

    await t('没带项目 id → 400', async () => {
      const r = await open('', FILE);
      eq(r.status, 400, JSON.stringify(r.body));
    });

    await t('相对路径 → 400', async () => {
      const r = await open(PID, 'registered\\验收单.pdf');
      eq(r.status, 400, JSON.stringify(r.body));
      ok(/绝对路径/.test(r.body.error || ''), '应说明不是绝对路径');
    });

    await t('盘符根 → 403 拒绝（不在登记目录内）', async () => {
      const drive = path.parse(FILE).root;
      const r = await open(PID, drive);
      ok(r.status === 400 || r.status === 403, '盘符根不应被打开：' + r.status);
    });

    await t('路径里带 .. 想绕出登记目录 → 403', async () => {
      const tricky = path.join(ROOTDIR, '..', 'outside', '机密.pdf');
      const r = await open(PID, tricky);
      eq(r.status, 403, JSON.stringify(r.body));
    });

    /* docpath/open 和 files/open 是同一类「唤起本机」能力，必须同一套边界 */
    await t('打开文件夹：未登录 → 401', async () => {
      const saved = cookie; cookie = '';
      const r = await openDir(PID, ROOTDIR);
      cookie = saved;
      eq(r.status, 401, '应要求登录');
    });

    await t('打开文件夹：项目登记目录本身 → dryrun 成功', async () => {
      const r = await openDir(PID, ROOTDIR);
      eq(r.status, 200, JSON.stringify(r.body));
      eq(r.body.ok, true);
      eq(r.body.dryRun, true);
    });

    await t('打开文件夹：登记目录的子目录 → dryrun 成功', async () => {
      const r = await openDir(PID, DIR);
      eq(r.status, 200, JSON.stringify(r.body));
      eq(r.body.dryRun, true);
    });

    await t('打开文件夹：登记目录外的真实目录 → 403', async () => {
      const r = await openDir(PID, OUTSIDE);
      eq(r.status, 403, JSON.stringify(r.body));
      ok(/不在项目登记/.test(r.body.error || ''), '应说明越界：' + r.body.error);
    });

    await t('打开文件夹：用 .. 绕出去 → 403', async () => {
      const tricky = path.join(ROOTDIR, '..', 'outside');
      const r = await openDir(PID, tricky);
      eq(r.status, 403, JSON.stringify(r.body));
    });

    await t('打开文件夹：传的是文件 → 400', async () => {
      const r = await openDir(PID, FILE);
      eq(r.status, 400, JSON.stringify(r.body));
      ok(/不是文件夹/.test(r.body.error || ''), '应说明不是目录：' + r.body.error);
    });

    await t('打开文件夹：没带项目 id → 400', async () => {
      const r = await openDir('', ROOTDIR);
      eq(r.status, 400, JSON.stringify(r.body));
      ok(/项目 id/.test(r.body.error || ''), '应说明缺项目：' + r.body.error);
    });

    await t('打开文件夹：项目没登记目录 → 404', async () => {
      const r = await openDir('p-no-path', ROOTDIR);
      eq(r.status, 404, JSON.stringify(r.body));
      ok(/还没登记/.test(r.body.error || ''), '应说明项目没填：' + r.body.error);
    });
  } finally {
    child.kill();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 临时目录 */ }
    console.log(results.join('\n'));
    console.log('\n打开文件接口：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
