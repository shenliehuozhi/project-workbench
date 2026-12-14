#!/usr/bin/env node
/* ============================================================================
 * tools/check-consistency.cjs —— 把「手工约定」变成可执行的检查
 *
 * 这个项目刻意不上打包器，于是有几条约定只能靠人记：
 *   · 改 app.js / styles.css 后要 bump index.html 里的 ?v=N
 *   · 新增实体要 DB_SCHEMA_VERSION +1，并同时改 normalize() / finalizeData()
 *   · 分组脚本要在 index.html 按序引入，单文件不超过 650 行
 *
 * 本脚本只读这些文件并核对，不做任何构建或改写：
 *   1. index.html 引用的本地文件是否都存在；同一文件的 ?v 是否一致
 *   2. 带 ?v= 的 js/css 内容变了但版本号没变 → 报错（缓存旧文件的经典坑）
 *   3. db.js 的 TABLES 与 app.js 的 normalize() / finalizeData() 字段是否对得上
 *   4. schema 结构变了但 DB_SCHEMA_VERSION 没 +1 → 报错
 *   5. 根目录 actions-*.js 是否都在 index.html 引入、是否超过 650 行
 *
 * 用法：
 *   node tools/check-consistency.cjs            正常检查（首次自动建立基线）
 *   node tools/check-consistency.cjs --json     输出 JSON（给测试 / CI 用）
 *   node tools/check-consistency.cjs --root DIR 指定项目根目录（测试用）
 *
 * 基线存在 .workbuddy/check-consistency.json（不进版本库），记录每个文件的
 * 内容哈希 + 版本号，用来判断「改动后到底有没有 bump」。
 * ========================================================================== */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const args = process.argv.slice(2);
const argVal = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] || '' : ''; };
const ROOT = path.resolve(argVal('--root') || path.join(__dirname, '..'));
const JSON_OUT = args.includes('--json');
const BASELINE = path.join(ROOT, '.workbuddy', 'check-consistency.json');

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const readText = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));

const fails = [], notes = [];
const fail = msg => fails.push(msg);
const note = msg => notes.push(msg);

/* 取 `marker` 之后第一对花括号包住的完整块，按大括号深度配对 */
function blockAfter(src, marker) {
  const i = src.indexOf(marker);
  if (i < 0) return '';
  let depth = 0, started = false, end = i;
  for (; end < src.length; end++) {
    const c = src[end];
    if (c === '{') { depth++; started = true; }
    else if (c === '}') { depth--; if (started && depth === 0) { end++; break; } }
  }
  return src.slice(i, end);
}

let base = { files: {}, schema: null };
try { base = JSON.parse(fs.readFileSync(BASELINE, 'utf8')) || base; } catch (e) { /* 首次运行 */ }
const fresh = !base.files || !Object.keys(base.files).length;

/* ---------- 1 / 2. index.html 引用与版本号 ---------- */

let html = '';
try { html = readText('index.html'); } catch (e) { fail('读不到 index.html：' + e.message); }

const refs = [];
if (html) {
  const re = /(?:src|href)="([^"?#]+)(?:\?v=(\d+))?"/g;
  let m;
  while ((m = re.exec(html))) {
    const p = m[1];
    if (!p || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(p)) continue;
    if (!/\.(js|css|svg|png|ico|jpe?g|webp|woff2?)$/i.test(p)) continue;
    refs.push({ path: p, v: m[2] == null ? null : Number(m[2]) });
  }
}

const versionOf = new Map();
for (const r of refs) {
  if (!exists(r.path)) fail('index.html 引用了不存在的文件：' + r.path);
  if (r.v == null) continue;
  if (versionOf.has(r.path) && versionOf.get(r.path) !== r.v) {
    fail(r.path + ' 在 index.html 里出现了多个版本号：?v=' + versionOf.get(r.path) + ' 与 ?v=' + r.v);
  }
  versionOf.set(r.path, r.v);
}

const nextFiles = {};
for (const [p, v] of versionOf) {
  if (!/\.(js|css)$/i.test(p) || !exists(p)) continue;
  const sha = sha256(fs.readFileSync(path.join(ROOT, p)));
  nextFiles[p] = { v: v, sha: sha };
  const prev = base.files && base.files[p];
  if (!prev || fresh) continue;
  if (prev.sha !== sha && prev.v === v) {
    fail(p + ' 的内容已改动，但版本号仍是 ?v=' + v + '（改完请 bump index.html 里的版本）');
  }
}

/* ---------- 3 / 4. schema 与归一化字段 ---------- */

let version = null, fingerprint = null;
try {
  const dbSrc = readText('db.js');
  const vm = /const DB_SCHEMA_VERSION\s*=\s*(\d+)/.exec(dbSrc);
  version = vm ? Number(vm[1]) : null;
  if (version == null) fail('db.js 里找不到 DB_SCHEMA_VERSION');

  const tablesBlock = blockAfter(dbSrc, 'const TABLES = {');
  const tables = [...tablesBlock.matchAll(/^\s{4}([A-Za-z_]\w*)\s*:\s*\{\s*cols:/gm)].map(x => x[1]);
  if (!tables.length) fail('db.js 的 TABLES 里没解析出任何表（结构可能变了）');

  const appSrc = readText('app.js');
  const normBlock = blockAfter(appSrc, 'function normalize(o)');
  const finBlock = blockAfter(appSrc, 'function finalizeData(d)');
  const normAll = [...new Set([...normBlock.matchAll(/^\s*o\.([A-Za-z_]\w*)\s*=/gm)].map(x => x[1]))];
  /* 只有「自兜底数组」才算实体表：o.X = (o.X || [])... / Array.isArray(o.X)...
     o.templatesSeeded / o.credVault 这类是 meta 的别名字段，不是表。 */
  const normKeys = [...new Set([...normBlock.matchAll(
    /^\s*o\.([A-Za-z_]\w*)\s*=\s*(?:\(o\.\1\s*\|\|\s*\[\]\)|Array\.isArray\(o\.\1\))/gm)].map(x => x[1]))];
  const finKeys = [...new Set([...finBlock.matchAll(/!Array\.isArray\(d\.([A-Za-z_]\w*)\)/g)].map(x => x[1]))];

  const tableSet = new Set(tables), allSet = new Set(normAll), normSet = new Set(normKeys), finSet = new Set(finKeys);
  for (const t of tableSet) if (!allSet.has(t)) fail('TABLES 有表「' + t + '」，但 normalize() 没有处理它');
  for (const k of normSet) if (!tableSet.has(k)) fail('normalize() 处理了「' + k + '」，但 TABLES 里没有这张表（拼写或漏建表）');
  for (const k of finSet) if (!tableSet.has(k)) fail('finalizeData() 兜底了「' + k + '」，但 TABLES 里没有这张表');

  fingerprint = sha256(tables.slice().sort().join(',') + '|' + normKeys.slice().sort().join(','));
} catch (e) {
  fail('schema 检查失败：' + e.message);
}

if (base.schema && version != null && fingerprint) {
  const prev = base.schema;
  if (Number.isFinite(prev.version) && version < prev.version) {
    fail('DB_SCHEMA_VERSION 从 ' + prev.version + ' 回退到 ' + version + '（只能递增）');
  } else if (prev.fingerprint && prev.fingerprint !== fingerprint && prev.version === version) {
    fail('TABLES / normalize 的字段有变化，但 DB_SCHEMA_VERSION 仍是 ' + version + '（新增实体或字段请 +1）');
  }
}

/* ---------- 5. 分组脚本 ---------- */

try {
  const groups = fs.readdirSync(ROOT).filter(f => /^actions-.*\.js$/.test(f));
  for (const f of groups) {
    if (html && html.indexOf(f) < 0) fail(f + ' 没有在 index.html 里引入');
    const lines = readText(f).split('\n').length;
    if (lines > 650) fail(f + ' 有 ' + lines + ' 行，超过单文件 650 行的约定，请拆分');
  }
} catch (e) {
  fail('分组脚本检查失败：' + e.message);
}

/* ---------- 输出与基线 ---------- */

if (!fails.length) {
  try {
    fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
    fs.writeFileSync(BASELINE, JSON.stringify({
      files: nextFiles,
      schema: fingerprint ? { version: version, fingerprint: fingerprint } : null,
      updatedAt: new Date().toISOString()
    }, null, 2) + '\n');
  } catch (e) {
    note('基线写入失败（不影响本次结果）：' + e.message);
  }
  if (fresh) note('首次运行：已建立基线 .workbuddy/check-consistency.json');
}

if (JSON_OUT) {
  console.log(JSON.stringify({ ok: !fails.length, fails: fails, notes: notes }, null, 2));
} else {
  for (const n of notes) console.log('NOTE ' + n);
  for (const f of fails) console.error('FAIL ' + f);
  console.log(fails.length ? '\n一致性检查：' + fails.length + ' 项不通过' : '\n一致性检查：全部通过');
}
process.exit(fails.length ? 1 : 0);
