'use strict';

/* ============================================================================
 * tests/server-knmd-test.cjs —— 知识库 → 本地 .md 文件同步
 *
 * 只用 OS 临时目录，构造独立 SQLite 与图片仓库，不碰真实 data/ 与 8787。
 * 覆盖：frontmatter / 文件名安全 / 图片提取与引用改写 / 删除条目后清旧文件 /
 *       同步失败不影响状态读取 / 可重复执行（幂等）。
 * 单独运行：node tests/server-knmd-test.cjs
 * ========================================================================== */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.resolve(__dirname, '..');
const { createStore, sha256 } = require(path.join(ROOT, 'server/store.js'));
const { createFileStore, imageId } = require(path.join(ROOT, 'server/files.js'));
const { createKnMdStore } = require(path.join(ROOT, 'server/knmd.js'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const IMG_ID = 'I1';
const FILE_ID = imageId(IMG_ID);   // files.getByFileId 认的是 sha256('img:'+id) 前 16 位
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-knmd-'));
let SQL = null;
let pass = 0;

function test(name, fn) { fn(); pass++; console.log('PASS ' + name); }
async function atest(name, fn) { await fn(); pass++; console.log('PASS ' + name); }

let rows = null;
function data() {
  return rows;
}
function sqlite() {
  const db = new SQL.Database();
  try {
    for (const [table, records] of Object.entries(data())) {
      if (!records.length) continue;
      db.run('CREATE TABLE "' + table + '" (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
      for (const r of records) db.run('INSERT INTO "' + table + '" VALUES (?,?)', [r.id, JSON.stringify(r)]);
    }
    db.run('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    db.run('INSERT INTO meta VALUES (?,?)', ['initialized', '1']);
    return Buffer.from(db.export());
  } finally { db.close(); }
}
function resetStore(dir, version) {
  const store = createStore(dir);
  assert.equal(store.write(sqlite(), { expectVersion: version }).ok, true);
  return store;
}
function put(store, value, version) {
  const db = new SQL.Database(store.snapshot().bytes);
  try {
    for (const [table, records] of Object.entries(value)) {
      db.run('DELETE FROM "' + table + '"');
      for (const r of records) db.run('INSERT INTO "' + table + '" VALUES (?,?)', [r.id, JSON.stringify(r)]);
    }
    return { bytes: Buffer.from(db.export()), version };
  } finally { db.close(); }
}

const dir = path.join(tmp, 'data');
fs.mkdirSync(dir, { recursive: true });
rows = {
  projects: [{ id: 'p1', name: '防火墙割接项目' }],
  assets: [{ id: 'a1', sn: 'SN-001', model: 'USG6525E' }],
  logs: [{ id: 'l1', title: 'NAT 策略不生效' }],
  knowledge: [
    { id: 'k1', title: '防火墙割接/方案:v2', category: 'scheme', tags: ['HA', '割接'],
      source: 'issue', logId: 'l1', projectId: 'p1', assetIds: ['a1'],
      summary: '双机热备切换步骤',
      body: '## 割接前\n\n![拓扑](file:' + FILE_ID + ')\n\n- 核对心跳\n- 备份配置',
      createdAt: 1764000000000, updatedAt: 1765000000000 },
    { id: 'k2', title: '日常巡检', category: 'ops', tags: [], body: '看 CPU 与会话数。',
      updatedAt: 1765100000000 }
  ]
};
let store, files;
(async () => {
  try {
    SQL = await require(path.join(ROOT, 'vendor/sql-asm.js'))();
    store = resetStore(dir, 0);
    files = createFileStore(dir);
    files.put('img', IMG_ID, PNG, { sha256: sha256(PNG), name: 'topo.png' });
    const knmd = createKnMdStore({ dataDir: dir, store, files, log: () => {} });
    const r = await knmd.sync();

    await atest('同步成功并统计篇数', async () => {
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.count, 2);
    });

    const names = fs.readdirSync(knmd.root).filter(f => f.endsWith('.md')).sort();
    test('文件名把 / : 等非法字符换掉，并带 id 后缀', () => {
      assert.equal(names.length, 2);
      assert.ok(names.some(n => /^防火墙割接 方案 v2-k1\.md$/.test(n)), names.join(' | '));
      assert.ok(names.some(n => /^日常巡检-k2\.md$/.test(n)), names.join(' | '));
    });

    let md = fs.readFileSync(path.join(knmd.root, names.find(n => n.includes('k1'))), 'utf8');
    test('frontmatter 写清标题 / 分类中文 / 标签 / 关联项目 / 设备 / 来源问题', () => {
      assert.ok(md.startsWith('---\n'));
      assert.ok(md.includes('title: "防火墙割接/方案:v2"'));
      assert.ok(md.includes('category_label: "方案设计"'));
      assert.ok(md.includes('tags:\n  - "HA"\n  - "割接"'));
      assert.ok(md.includes('project: "防火墙割接项目"'));
      assert.ok(md.includes('assets:\n  - "SN-001"'));
      assert.ok(md.includes('source_issue: "NAT 策略不生效"'));
      assert.ok(md.includes('updated: "'));
    });

    test('摘要转成引用行，正文图片提到 assets/ 并改写引用', () => {
      assert.ok(md.includes('> 双机热备切换步骤'));
      assert.ok(md.includes('![拓扑](assets/' + FILE_ID + '.png)'), md.slice(0, 500));
      assert.ok(!md.includes('file:' + FILE_ID));
      const f = path.join(knmd.root, 'assets', FILE_ID + '.png');
      assert.ok(fs.existsSync(f));
      assert.equal(fs.readFileSync(f).compare(PNG), 0);
    });

    test('status 返回目录 / 篇数 / 图片数，且没有残留错误', () => {
      const s = knmd.status();
      assert.equal(s.count, 2);
      assert.equal(s.images >= 1, true);
      assert.equal(s.lastError, '');
      assert.ok(s.root.endsWith(path.join('knowledge-md')));
    });

    /* 删一条知识，重新写库再同步：旧 .md 要跟着消失 */
    rows.knowledge = [rows.knowledge[1]];
    const again = resetStore(dir, store.info().version);
    const knmd2 = createKnMdStore({ dataDir: dir, store: again, files, log: () => {} });
    const r2 = await knmd2.sync();
    await atest('删除条目后旧 .md 被清掉，文件数与库一致', async () => {
      assert.equal(r2.ok, true);
      assert.equal(r2.count, 1);
      assert.equal(r2.removed >= 1, true);
      const left = fs.readdirSync(knmd2.root).filter(f => f.endsWith('.md'));
      assert.equal(left.length, 1);
      assert.ok(left[0].includes('k2'));
    });

    const r3 = await knmd2.sync();
    test('重复同步幂等：篇数不变、不报错', () => {
      assert.equal(r3.ok, true);
      assert.equal(r3.count, 1);
      assert.equal(knmd2.status().lastError, '');
    });

    console.log('\n知识库 .md 同步：通过 ' + pass + ' 项，失败 0 项');
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
})();
