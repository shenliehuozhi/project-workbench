'use strict';
/* ============================================================================
 * 批量把「某日期之前」的工作安排标记为已确认（复核签字）
 *
 * 两种模式：
 *   --file     直接读写 data/workbench.sqlite（需先停服务，脚本会自动备份）
 *   默认       通过 Web 服务 /api/db 读写（需登录，服务端缓存/版本自动一致）
 *
 * 用法：
 *   node tools/batch-confirm.cjs                 # 服务模式预览
 *   node tools/batch-confirm.cjs --apply          # 服务模式执行
 *   node tools/batch-confirm.cjs --file           # 文件模式预览
 *   node tools/batch-confirm.cjs --file --apply   # 文件模式执行（先停服务）
 *   CUTOFF=2026-11-01 node ...                    # 自定义截止日期（不含当天）
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const initSqlJs = require('../vendor/sql-asm.js');
const SettleCore = require('../settlelogic.js');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CUTOFF = process.env.CUTOFF || '2026-11-01';
const APPLY = process.argv.includes('--apply');
const FILE_MODE = process.argv.includes('--file');
const DB_FILE = path.join(ROOT, 'data', 'workbench.sqlite');
const META_FILE = path.join(ROOT, 'data', 'meta.json');

async function login() {
  const txt = fs.readFileSync(path.join(ROOT, 'data', '初始密码.txt'), 'utf8');
  const m = txt.match(/密\s*码[：:]\s*(\S+)/);
  const password = process.env.WB_PASSWORD || (m ? m[1] : '');
  if (!password) throw new Error('无法解析密码，请用 WB_PASSWORD 指定');
  const r = await fetch(BASE + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ u: process.env.WB_USER || 'admin', p: password })
  });
  if (!r.ok) throw new Error('登录失败 HTTP ' + r.status + '（密码已改请用 WB_PASSWORD；或改用 --file 模式）');
  const cookie = String(r.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie) throw new Error('登录未拿到会话 cookie');
  return cookie;
}

async function getDb(cookie) {
  if (FILE_MODE) return { version: 0, bytes: fs.readFileSync(DB_FILE) };
  const r = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
  if (!r.ok) throw new Error('读取 /api/db 失败 HTTP ' + r.status);
  return { version: Number(r.headers.get('x-db-version') || 0), bytes: Buffer.from(await r.arrayBuffer()) };
}

function backupFile() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
    '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  const dest = path.join(ROOT, 'data', 'backups', 'workbench-before-batchconfirm-' + stamp + '.sqlite');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(DB_FILE, dest);
  return dest;
}

async function putDb(cookie, bytes, version, rows) {
  if (FILE_MODE) {
    const dest = backupFile();
    console.log('数据库已备份: ' + path.basename(dest));
    fs.writeFileSync(DB_FILE, bytes);
    try {
      const meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
      meta.size = bytes.length;
      meta.savedAt = Date.now();
      meta.rows = rows;
      fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8');
    } catch (e) { /* meta 更新失败不影响数据 */ }
    return { version: version, size: bytes.length };
  }
  const r = await fetch(BASE + '/api/db', {
    method: 'PUT',
    headers: {
      Cookie: cookie, 'Content-Type': 'application/x-sqlite3',
      'X-DB-Version': String(version), 'X-DB-Rows': String(rows || 0)
    },
    body: bytes
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('写回 /api/db 失败 HTTP ' + r.status + ' ' + JSON.stringify(j));
  return j;
}

(async function main() {
  console.log('目标：将日期 < ' + CUTOFF + ' 的工作安排标记为已确认');
  console.log('模式：' + (FILE_MODE ? '直接文件' : 'Web 服务 API') + ' / ' + (APPLY ? '执行写入' : '预览（不写库）'));
  if (FILE_MODE && APPLY) {
    // Stop-Process 由外部完成；这里再做一次保护性提示无法判断，故靠备份兜底
    console.log('注意：文件模式执行前请确保服务已停止，否则改动可能被服务缓存覆盖。');
  }

  const cookie = FILE_MODE ? '' : await login();
  const cur = await getDb(cookie);
  const SQL = await initSqlJs();
  const db = new SQL.Database(cur.bytes);

  function readAll(table) {
    try {
      const r = db.exec('SELECT data FROM ' + table);
      return r.length ? r[0].values.map(v => JSON.parse(v[0])) : [];
    } catch (e) { return []; }
  }
  const DATA = {
    projects: readAll('projects'), people: readAll('people'), batches: readAll('batches'),
    slots: readAll('slots'), plans: readAll('plans')
  };

  const qr = db.exec('SELECT id, date, data FROM plans ORDER BY date');
  const targets = [];
  if (qr.length) {
    for (const [id, date, dataJson] of qr[0].values) {
      if (!date || date >= CUTOFF) continue;
      let p;
      try { p = JSON.parse(dataJson); } catch (e) { continue; }
      if (p.kind === 'leave') continue;
      if (p.confirmedAt) continue;
      targets.push({ id, date, p, miss: SettleCore.confirmMissing(DATA, p) });
    }
  }

  const missStat = {};
  targets.forEach(x => x.miss.forEach(k => { missStat[k] = (missStat[k] || 0) + 1; }));
  const full = targets.filter(x => !x.miss.length).length;
  console.log('\n数据版本: ' + cur.version + '  文件大小: ' + cur.bytes.length + ' 字节');
  console.log('符合条件: ' + targets.length + ' 条（' + CUTOFF + ' 之前、非请假、未确认）');
  console.log('三项全齐(自动确认): ' + full + ' 条；有缺口(手动确认留痕): ' + (targets.length - full) + ' 条');
  console.log('缺口分布: ' + JSON.stringify(missStat));
  console.log('\n前 12 条预览:');
  targets.slice(0, 12).forEach(x => {
    console.log('  ' + x.date + ' | ' + String(x.p.title || '').slice(0, 24) + ' | 缺口=' + (x.miss.join(',') || '无'));
  });

  if (!APPLY) {
    console.log('\n[预览结束] 未改动任何数据。确认无误后加 --apply 执行。');
    return;
  }

  const now = Date.now();
  let changed = 0;
  const stmt = 'UPDATE plans SET confirmed_at=?, data=? WHERE id=?';
  for (const x of targets) {
    const p = x.p;
    p.confirmedAt = now;
    p.confirmMode = x.miss.length ? 'manual' : 'auto';
    p.confirmMiss = x.miss.slice();
    p.reviewedAt = p.reviewedAt || now;
    db.run(stmt, [String(now), JSON.stringify(p), x.id]);
    changed++;
  }
  if (!changed) { console.log('\n没有需要修改的数据。'); return; }

  const out = Buffer.from(db.export());
  const wr = await putDb(cookie, out, cur.version, readAll('plans').length);
  console.log('\n已写入: ' + changed + ' 条；服务端版本: ' + wr.version);

  const check = await getDb(cookie);
  const db2 = new SQL.Database(check.bytes);
  const rr = db2.exec('SELECT date, confirmed_at FROM plans');
  let beforeTotal = 0, beforeConfirmed = 0;
  if (rr.length) rr[0].values.forEach(([date, ca]) => {
    if (date && date < CUTOFF) { beforeTotal++; if (ca) beforeConfirmed++; }
  });
  console.log('复查：日期 < ' + CUTOFF + ' 共 ' + beforeTotal + ' 条，已确认 ' + beforeConfirmed +
    ' 条，未确认 ' + (beforeTotal - beforeConfirmed) + ' 条');
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
