#!/usr/bin/env node
/* ============================================================================
 * tests/purge-test.cjs —— 受控清理接口 /api/files/purge 的端到端测试
 *
 * 这个接口只服务一件事：完整备份恢复失败后，把本次上传的暂存文件删掉。
 * 因此它的核心不是「能删」，而是「只在确实没被引用时才删」。
 *
 * 覆盖：无引用可删 + 删后取不到；被当前数据引用则保留；不存在只报告；
 *       参数非法一律 400 且不动任何文件。
 *
 * 单独运行：node tests/purge-test.cjs
 * ========================================================================== */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 8907);
const BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-purge-'));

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

/* 1x1 PNG —— safeMime 靠魔数识别，别用假字节 */
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
  '1f15c4890000000a49444154789c6300010000050001' +
  '0d0a2db40000000049454e44ae426082', 'hex');
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');

let cookie = '';
async function req(p, opts = {}) {
  const headers = Object.assign({ Cookie: cookie }, opts.headers || {});
  return fetch(BASE + p, Object.assign({}, opts, { headers }));
}
async function json(p, opts) {
  const r = await req(p, opts);
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}
async function putImage(id) {
  const r = await json('/api/files/img/' + id, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png', 'X-WB-Protocol': '2', 'X-Content-SHA256': sha(PNG) },
    body: PNG
  });
  eq(r.status, 200, '图片应上传成功');
  ok(/^[a-f0-9]{16}$/.test(r.body.fileId || ''), '应返回 fileId');
  return r.body.fileId;
}
const purge = payload => json('/api/files/purge', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
});

(async () => {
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

    await t('未登录调用清理接口 → 401，且不动文件', async () => {
      const saved = cookie; cookie = '';
      const r = await json('/api/files/purge', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: ['0123456789abcdef'] })
      });
      cookie = saved;
      eq(r.status, 401, '应要求登录');
    });

    let freeId = '';
    await t('上传一张没被引用的图 → 清理时被删除，且之后取不到', async () => {
      freeId = await putImage('purge-free-a');
      const before = await req('/api/mdimg/file/' + freeId);
      eq(before.status, 200, '清理前应能取到');
      const r = await purge({ images: [freeId] });
      eq(r.status, 200, '清理应成功');
      ok((r.body.removed || []).includes(freeId), '应报告已删除');
      ok(!(r.body.retained || []).includes(freeId), '不应出现在保留名单');
      const after = await req('/api/mdimg/file/' + freeId);
      eq(after.status, 404, '清理后应取不到');
    });

    await t('清理后不再出现在图片列表里', async () => {
      const r = await json('/api/mdimg/list');
      eq(r.status, 200);
      const ids = r.body.groups.flatMap(g => g.files).map(f => f.id);
      ok(!ids.includes(freeId), '列表里不应还有它');
    });

    let keptId = '';
    await t('被当前业务数据引用的图 → 一律保留，文件还在', async () => {
      keptId = await putImage('purge-keep-b');
      /* 让当前数据库字节里出现这个编号：服务端正是按「字节里有没有这个编号」判断引用 */
      const file = path.join(TMP, 'seed.sqlite');
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(file);
      db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('ref', 'purge-keep-b');
      db.close();
      const put = await req('/api/db', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'X-WB-Protocol': '2', 'X-DB-Version': '0' },
        body: fs.readFileSync(file)
      });
      ok(put.status === 200, '写入数据库应成功，实际 ' + put.status);

      const r = await purge({ images: [keptId] });
      eq(r.status, 200);
      ok((r.body.retained || []).includes(keptId), '应报告保留');
      ok(!(r.body.removed || []).includes(keptId), '不应被删除');
      const still = await req('/api/mdimg/file/' + keptId);
      eq(still.status, 200, '文件应仍可取到');
    });

    await t('附件原文件同样支持清理，未引用则删除', async () => {
      const att = await json('/api/files/attachment/purge-att-c', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf', 'X-WB-Protocol': '2', 'X-Content-SHA256': sha(Buffer.from('%PDF-1.4 purge')) },
        body: Buffer.from('%PDF-1.4 purge')
      });
      eq(att.status, 200, '附件应上传成功');
      const r = await purge({ files: [{ kind: 'attachment', id: 'purge-att-c' }] });
      eq(r.status, 200);
      ok((r.body.removed || []).includes('attachment:purge-att-c'), '应报告已删除');
      const after = await req('/api/files/attachment/purge-att-c/info');
      eq(after.status, 404, '清理后应取不到');
    });

    await t('不存在的编号 → 只报告 missing，不报错', async () => {
      const r = await purge({ images: ['ffffffffffffffff'] });
      eq(r.status, 200);
      ok((r.body.missing || []).includes('ffffffffffffffff'), '应报告未找到');
      eq((r.body.removed || []).length, 0, '不应有删除');
    });

    await t('参数非法 → 400，且不删任何文件', async () => {
      const before = await req('/api/mdimg/file/' + keptId);
      eq(before.status, 200);
      eq((await purge({})).status, 400, '空请求应拒绝');
      eq((await purge({ images: ['not-a-hex-id'] })).status, 400, '编号格式错应拒绝');
      eq((await purge({ files: [{ kind: 'img', id: 'x' }] })).status, 400, 'kind 只允许 license/attachment');
      eq((await purge({ files: [{ kind: 'attachment', id: '../../etc/passwd' }] })).status, 400, '路径穿越应拒绝');
      const after = await req('/api/mdimg/file/' + keptId);
      eq(after.status, 200, '被引用的文件必须还在');
    });

    await t('清理接口不会碰「仍在引用」的既有图片（幂等重试安全）', async () => {
      const r = await purge({ images: [keptId] });
      eq(r.status, 200);
      ok((r.body.retained || []).includes(keptId), '重复调用仍应保留');
      const still = await req('/api/mdimg/file/' + keptId);
      eq(still.status, 200);
    });
  } finally {
    child.kill();
    fs.rmSync(TMP, { recursive: true, force: true });
  }

  console.log(results.join('\n'));
  console.log('\n' + (fail ? '失败 ' + fail + ' / 共 ' + (pass + fail) : '全部通过：' + pass + ' 项'));
  process.exit(fail ? 1 : 0);
})();
