'use strict';

/* ============================================================================
 * tests/check-consistency-test.cjs —— 一致性校验脚本自身的行为
 *
 * 在临时目录里搭一个最小项目结构，验证它能抓到：
 *   改文件没 bump ?v、TABLES 与 normalize 不对齐、schema 改了没 +1、
 *   引用不存在、分组脚本未引入；以及正常情况不误报。
 *
 * 单独运行：node tests/check-consistency-test.cjs
 * ========================================================================== */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools/check-consistency.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-consistency-'));
let passed = 0;

const sleep = () => {};
async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
function fixture(name) { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; }

function run(dir) {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', dir, '--json'], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (e) { /* 解析失败留空 */ }
  return { code: r.status, json: json, stdout: r.stdout, stderr: r.stderr };
}

function appJs(extraNorm) {
  return [
    'function normalize(o) {',
    '  o.projects = (o.projects || []).map(p => ({ id: p.id }));',
    extraNorm || '',
    '}',
    'function finalizeData(d) {',
    '  if (!Array.isArray(d.projects)) d.projects = [];',
    '  return d;',
    '}',
    ''
  ].join('\n');
}
function dbJs(extraTable, version) {
  return [
    'const DB_SCHEMA_VERSION = ' + (version == null ? 3 : version) + ';',
    'const TABLES = {',
    '    projects: { cols: [\'name TEXT\'], pick: o => [o.name || \'\'] }' + (extraTable ? ',' : ''),
    extraTable ? '    ' + extraTable : '',
    '  };',
    ''
  ].join('\n');
}
function make(name, edits) {
  const dir = fixture(name);
  const files = {
    'index.html': '<link rel="stylesheet" href="styles.css?v=1">\n' +
      '<script src="app.js?v=1"></script>\n<script src="db.js"></script>\n<script src="actions-shell.js"></script>\n',
    'styles.css': 'body { color: #000; }\n',
    'app.js': appJs(''),
    'db.js': dbJs('', 3),
    'actions-shell.js': "'use strict';\n"
  };
  if (edits) Object.assign(files, edits);
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), body);
  return dir;
}

(async () => {
  await test('正常结构：全部通过，退出码 0', () => {
    const dir = make('ok');
    const r = run(dir);
    assert.equal(r.code, 0, 'stdout=' + r.stdout + ' stderr=' + r.stderr);
    assert.equal(r.json.ok, true);
    assert.deepEqual(r.json.fails, []);
    assert.ok(fs.existsSync(path.join(dir, '.workbuddy', 'check-consistency.json')), '应建立基线');
  });

  await test('改了 app.js 但没 bump ?v：报错', () => {
    const dir = make('stale');
    assert.equal(run(dir).code, 0, '先建立基线');
    fs.appendFileSync(path.join(dir, 'app.js'), '/* 新改了一行 */\n');
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /版本号仍是 \?v=1/.test(x)), '应提示没 bump 版本：' + JSON.stringify(r.json.fails));
  });

  await test('bump ?v 之后恢复通过', () => {
    const dir = make('bumped');
    assert.equal(run(dir).code, 0);
    fs.appendFileSync(path.join(dir, 'app.js'), '/* 又改了 */\n');
    assert.equal(run(dir).code, 1);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace('app.js?v=1', 'app.js?v=2');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    const r = run(dir);
    assert.equal(r.code, 0, 'bump 后应通过：' + JSON.stringify(r.json && r.json.fails));
  });

  await test('TABLES 加了表但 normalize 没处理：报错', () => {
    const dir = make('orphan-table');
    assert.equal(run(dir).code, 0);
    fs.writeFileSync(path.join(dir, 'db.js'), dbJs('plans: { cols: [\'date TEXT\'], pick: o => [o.date || \'\'] }', 4));
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /TABLES 有表「plans」/.test(x)), JSON.stringify(r.json.fails));
  });

  await test('normalize 处理了 TABLES 里没有的表：报错', () => {
    const dir = make('orphan-norm');
    assert.equal(run(dir).code, 0);
    fs.writeFileSync(path.join(dir, 'app.js'), appJs('  o.ghosts = (o.ghosts || []).map(x => x);'));
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /normalize\(\) 处理了「ghosts」/.test(x)), JSON.stringify(r.json.fails));
  });

  await test('schema 结构变了但 DB_SCHEMA_VERSION 没 +1：报错', () => {
    const dir = make('schema-bump');
    assert.equal(run(dir).code, 0);
    /* 表和 normalize 同步加，但版本号保持 3 */
    fs.writeFileSync(path.join(dir, 'db.js'), dbJs('plans: { cols: [\'date TEXT\'], pick: o => [o.date || \'\'] }', 3));
    fs.writeFileSync(path.join(dir, 'app.js'), appJs('  o.plans = (o.plans || []).map(x => x);'));
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /DB_SCHEMA_VERSION 仍是 3/.test(x)), JSON.stringify(r.json.fails));
  });

  await test('版本号 +1 后通过', () => {
    const dir = make('schema-ok');
    assert.equal(run(dir).code, 0);
    fs.writeFileSync(path.join(dir, 'db.js'), dbJs('plans: { cols: [\'date TEXT\'], pick: o => [o.date || \'\'] }', 4));
    fs.writeFileSync(path.join(dir, 'app.js'), appJs('  o.plans = (o.plans || []).map(x => x);'));
    /* app.js 内容也变了，版本号要一起 bump，否则会正确报「没 bump」 */
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace('app.js?v=1', 'app.js?v=2');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    const r = run(dir);
    assert.equal(r.code, 0, JSON.stringify(r.json && r.json.fails));
  });

  await test('index.html 引用不存在的文件：报错', () => {
    const dir = make('missing-ref');
    fs.appendFileSync(path.join(dir, 'index.html'), '<script src="nope.js"></script>\n');
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /不存在的文件：nope\.js/.test(x)), JSON.stringify(r.json.fails));
  });

  await test('分组脚本没在 index.html 引入：报错', () => {
    const dir = make('unlinked-actions');
    fs.writeFileSync(path.join(dir, 'actions-extra.js'), "'use strict';\n");
    const r = run(dir);
    assert.equal(r.code, 1);
    assert.ok(r.json.fails.some(x => /actions-extra\.js 没有在 index.html/.test(x)), JSON.stringify(r.json.fails));
  });

  console.log('\n一致性校验脚本：' + passed + ' 项全过');
  process.exit(0);
})().catch(err => {
  console.error('FAIL ' + (err && err.message ? err.message : err));
  console.error(err && err.stack);
  process.exit(1);
});
