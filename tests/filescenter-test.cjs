#!/usr/bin/env node
/* ============================================================================
 * tests/filescenter-test.cjs —— 文件中心目录扫描接口 /api/files/scan 的测试
 *
 * 这个接口把「本地资料文件夹」从一串路径变成看得见的东西：几个文件、多大、
 * 最近动过没有。它要读真实磁盘，所以边界比功能更重要：
 *   · 只读一层，不递归、不读文件内容；
 *   · 路径必须绝对、必须存在、必须是目录，盘符根不扫；
 *   · 明细有上限，统计也有上限，超了要说清楚是「被截断」而不是「就这么多」；
 *   · 没登录一律拒绝。
 *
 * 单独运行：node tests/filescenter-test.cjs
 * ========================================================================== */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 8909);
const BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-filescan-'));
/* 被测目录放在临时区里，测完整个删掉，不碰用户真实文件夹 */
const PROBE = path.join(TMP, 'probe');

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
const scan = paths => json('/api/files/scan', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths })
});

/* 造一个固定形状的目录：2 个子目录 + 3 个文件（大小可控，便于断言字节数） */
function seed() {
  fs.mkdirSync(path.join(PROBE, '图纸'), { recursive: true });
  fs.mkdirSync(path.join(PROBE, '合同'), { recursive: true });
  fs.writeFileSync(path.join(PROBE, '拓扑.vsdx'), Buffer.alloc(1024, 1));
  fs.writeFileSync(path.join(PROBE, '配置备份.cfg'), Buffer.alloc(2048, 2));
  fs.writeFileSync(path.join(PROBE, '验收单.pdf'), Buffer.alloc(4096, 3));
  /* 让三个文件的 mtime 拉开，验证「最近动过的排前面」 */
  const now = Date.now();
  fs.utimesSync(path.join(PROBE, '拓扑.vsdx'), new Date(now - 3000), new Date(now - 3000));
  fs.utimesSync(path.join(PROBE, '配置备份.cfg'), new Date(now - 2000), new Date(now - 2000));
  fs.utimesSync(path.join(PROBE, '验收单.pdf'), new Date(now - 1000), new Date(now - 1000));
}

(async () => {
  seed();
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: TMP }),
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
    ok(/wb_sid=/.test(cookie), '应拿到会话');

    await t('未登录扫描 → 401', async () => {
      const saved = cookie; cookie = '';
      const r = await scan([PROBE]);
      cookie = saved;
      eq(r.status, 401, '应要求登录');
    });

    await t('空目录列表 → 400', async () => {
      const r = await scan([]);
      eq(r.status, 400);
      ok(/没有要检查/.test(r.body.error || ''), '应说明没有目录');
    });

    await t('超过 50 个目录 → 413', async () => {
      const many = Array.from({ length: 51 }, (_, i) => path.join(PROBE, 'x' + i));
      const r = await scan(many);
      eq(r.status, 413);
      ok(/50/.test(r.body.error || ''), '应说明上限');
    });

    await t('正常目录：存在、计数正确、字节数正确', async () => {
      const r = await scan([PROBE]);
      eq(r.status, 200);
      const d = r.body.dirs[0];
      eq(d.exists, true, '应判定为存在');
      eq(d.error, '', '不应有错误');
      eq(d.count, 5, '2 个目录 + 3 个文件');
      eq(d.dirCount, 2);
      eq(d.fileCount, 3);
      eq(d.bytes, 1024 + 2048 + 4096, '字节数只算文件');
      eq(d.truncated, false);
      eq(d.more, false);
      ok(d.newest > 0, '应给出最近修改时间');
    });

    await t('明细：目录排前面，其余按修改时间倒序', async () => {
      const r = await scan([PROBE]);
      const files = r.body.dirs[0].files;
      eq(files.length, 5);
      ok(files[0].dir && files[1].dir, '两个目录应在最前');
      eq(files[2].name, '验收单.pdf', '最新的文件应排在文件组第一个');
      eq(files[3].name, '配置备份.cfg');
      eq(files[4].name, '拓扑.vsdx');
      eq(files[2].size, 4096, '明细里带大小');
      ok(files[2].at > 0, '明细里带修改时间');
    });

    await t('不存在的路径 → 不报错，标记 exists:false 并说明原因', async () => {
      const r = await scan([path.join(PROBE, '没有这个目录')]);
      eq(r.status, 200, '整体仍是成功响应，单条失败不影响其他');
      const d = r.body.dirs[0];
      eq(d.exists, false);
      ok(/不存在/.test(d.error), '应说明文件夹不存在，实际：' + d.error);
    });

    await t('相对路径 → 标记不是绝对路径', async () => {
      const r = await scan(['relative\\folder']);
      eq(r.body.dirs[0].exists, false);
      ok(/绝对路径/.test(r.body.dirs[0].error));
    });

    await t('路径指向文件 → 标记「是文件，不是文件夹」', async () => {
      const r = await scan([path.join(PROBE, '拓扑.vsdx')]);
      eq(r.body.dirs[0].exists, false);
      ok(/不是文件夹/.test(r.body.dirs[0].error));
    });

    await t('盘符根目录 → 拒绝扫描', async () => {
      const root = path.parse(TMP).root;
      const r = await scan([root]);
      eq(r.body.dirs[0].exists, false);
      ok(/盘符根/.test(r.body.dirs[0].error), '实际：' + r.body.dirs[0].error);
    });

    await t('路径过长 → 拒绝', async () => {
      const r = await scan(['C:\\' + 'a'.repeat(320)]);
      ok(/过长/.test(r.body.dirs[0].error), '实际：' + r.body.dirs[0].error);
    });

    await t('非字符串项 → 标记路径不合法，不影响同批其他目录', async () => {
      const r = await scan([123, PROBE]);
      eq(r.status, 200);
      ok(/不合法/.test(r.body.dirs[0].error));
      eq(r.body.dirs[1].exists, true, '第二个应正常');
    });

    await t('空目录 → exists:true 但计数全为 0', async () => {
      const empty = path.join(TMP, 'empty-dir');
      fs.mkdirSync(empty, { recursive: true });
      const r = await scan([empty]);
      const d = r.body.dirs[0];
      eq(d.exists, true);
      eq(d.count, 0);
      eq(d.files.length, 0);
      eq(d.bytes, 0);
    });

    await t('文件很多：明细截断到 200 条，但计数仍是全量', async () => {
      const big = path.join(TMP, 'big-dir');
      fs.mkdirSync(big, { recursive: true });
      for (let i = 0; i < 205; i++) {
        fs.writeFileSync(path.join(big, 'f' + String(i).padStart(3, '0') + '.txt'), 'x');
      }
      const r = await scan([big]);
      const d = r.body.dirs[0];
      eq(d.count, 205, '计数应是全量');
      eq(d.files.length, 200, '明细只给 200 条');
      eq(d.truncated, true, '应标记明细被截断');
      eq(d.bytes, 205, '每个文件 1 字节');
    });

    await t('一次扫多个目录：各自独立结算', async () => {
      const missing = path.join(TMP, 'nope');
      const r = await scan([PROBE, missing]);
      eq(r.status, 200);
      eq(r.body.dirs.length, 2);
      eq(r.body.dirs[0].exists, true);
      eq(r.body.dirs[1].exists, false);
      eq(r.body.dirs[0].path, path.resolve(PROBE), '返回规范化后的绝对路径');
    });

    await t('不读文件内容：扫描任意二进制文件也不会把内容带回来', async () => {
      const r = await scan([PROBE]);
      const row = r.body.dirs[0].files.find(f => f.name === '验收单.pdf');
      ok(row && !('data' in row) && !('content' in row), '明细里不应有文件内容');
      ok(Object.keys(row).sort().join(',') === 'at,dir,name,size', '明细字段白名单：' + Object.keys(row).join(','));
    });
  } finally {
    child.kill();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 临时目录，删不掉也不影响结论 */ }
    console.log(results.join('\n'));
    console.log('\n文件中心扫描接口：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
