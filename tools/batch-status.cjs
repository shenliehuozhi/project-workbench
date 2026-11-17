'use strict';
/* ============================================================================
 * 批量修改「某日期之前」工作安排的状态
 *
 * 与批量确认（batch-confirm.cjs）分开：这里改的是 status（未开始/已完成/部分/
 * 顺延/取消），不改 confirmedAt；按 app.js 的 setPlanStatus 语义同步 completedAt。
 *
 * 用法：
 *   node tools/batch-status.cjs --file                       # 预览
 *   node tools/batch-status.cjs --file --apply               # 执行（先停服务）
 *   STATUS=done CUTOFF=2026-11-01 node tools/batch-status.cjs --file --apply
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const initSqlJs = require('../vendor/sql-asm.js');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const CUTOFF = process.env.CUTOFF || '2026-11-01';
const STATUS = process.env.STATUS || 'done';
const APPLY = process.argv.includes('--apply');
const FILE_MODE = process.argv.includes('--file');
const DB_FILE = path.join(ROOT, 'data', 'workbench.sqlite');
const META_FILE = path.join(ROOT, 'data', 'meta.json');
const STATUS_LABEL = { todo: '未开始', done: '已完成', part: '部分', carry: '顺延', cancel: '取消' };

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
  return String(r.headers.get('set-cookie') || '').split(';')[0];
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
  const dest = path.join(ROOT, 'data', 'backups', 'workbench-before-batchstatus-' + stamp + '.sqlite');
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
    return { version: version };
  }
  const r = await fetch(BASE + '/api/db', {
    method: 'PUT',
    headers: { Cookie: cookie, 'Content-Type': 'application/x-sqlite3',
      'X-DB-Version': String(version), 'X-DB-Rows': String(rows || 0) },
    body: bytes
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('写回 /api/db 失败 HTTP ' + r.status + ' ' + JSON.stringify(j));
  return j;
}

(async function main() {
  if (!STATUS_LABEL[STATUS]) throw new Error('未知状态 ' + STATUS + '，可选：' + Object.keys(STATUS_LABEL).join('/'));
  console.log('目标：日期 < ' + CUTOFF + ' 的工作安排，状态改为「' + STATUS_LABEL[STATUS] + '」(' + STATUS + ')');
  console.log('模式：' + (FILE_MODE ? '直接文件' : 'Web 服务 API') + ' / ' + (APPLY ? '执行写入' : '预览（不写库）'));
  if (FILE_MODE && APPLY) console.log('注意：文件模式执行前请确保服务已停止。');

  const cookie = FILE_MODE ? '' : await login();
  const cur = await getDb(cookie);
  const SQL = await initSqlJs();
  const db = new SQL.Database(cur.bytes);

  const qr = db.exec('SELECT id, date, status, data FROM plans ORDER BY date');
  const targets = [];
  if (qr.length) {
    for (const [id, date, status, dataJson] of qr[0].values) {
      if (!date || date >= CUTOFF) continue;
      let p;
      try { p = JSON.parse(dataJson); } catch (e) { continue; }
      if (p.kind === 'leave') continue;              // 请假不是工作安排
      if ((p.status || status || 'todo') === STATUS) continue;  // 已经是目标状态
      targets.push({ id, date, p, prev: p.status || status || 'todo' });
    }
  }

  const dist = {};
  targets.forEach(x => { dist[x.prev] = (dist[x.prev] || 0) + 1; });
  console.log('\n文件大小: ' + cur.bytes.length + ' 字节');
  console.log('符合条件: ' + targets.length + ' 条（' + CUTOFF + ' 之前、非请假、非当前状态）');
  console.log('原状态分布: ' + JSON.stringify(dist));
  console.log('\n前 12 条预览:');
  targets.slice(0, 12).forEach(x => {
    console.log('  ' + x.date + ' | ' + String(x.p.title || '').slice(0, 24) +
      ' | ' + STATUS_LABEL[x.prev] + ' → ' + STATUS_LABEL[STATUS]);
  });

  if (!APPLY) {
    console.log('\n[预览结束] 未改动任何数据。确认无误后加 --apply 执行。');
    return;
  }

  const now = Date.now();
  const stmt = 'UPDATE plans SET status=?, data=? WHERE id=?';
  targets.forEach(x => {
    const p = x.p;
    p.status = STATUS;
    p.completedAt = STATUS === 'done' ? now : null;   // 与 app.js setPlanStatus 一致
    db.run(stmt, [STATUS, JSON.stringify(p), x.id]);
  });

  const out = Buffer.from(db.export());
  let rows = 0;
  try { rows = db.exec('SELECT count(*) FROM plans')[0].values[0][0]; } catch (e) {}
  const wr = await putDb(cookie, out, cur.version, rows);
  console.log('\n已写入: ' + targets.length + ' 条；服务端版本: ' + wr.version);

  const check = await getDb(cookie);
  const db2 = new SQL.Database(check.bytes);
  const rr = db2.exec('SELECT status FROM plans WHERE date < ?', [CUTOFF]);
  const after = {};
  if (rr.length) rr[0].values.forEach(([s]) => { after[s || '(空)'] = (after[s || '(空)'] || 0) + 1; });
  console.log('复查：' + CUTOFF + ' 之前状态分布 = ' + JSON.stringify(after));
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
