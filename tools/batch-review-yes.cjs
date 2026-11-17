'use strict';
/* ============================================================================
 * 批量把「某日期之前」工作安排的三项复核结论（派单/打卡/工时）设为「已」
 *
 * 只改三项结论，不改 confirmedAt / status / 工时数值。
 * 三项补齐后按 app.js autoConfirm 的语义把 manual 升级为 auto、清空 confirmMiss。
 *
 * 用法：
 *   node tools/batch-review-yes.cjs --file                    # 预览
 *   node tools/batch-review-yes.cjs --file --apply            # 执行（先停服务）
 *   CUTOFF=2026-11-01 node tools/batch-review-yes.cjs --file --apply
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
  if (!r.ok) throw new Error('登录失败 HTTP ' + r.status + '（改用 --file 模式）');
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
  const dest = path.join(ROOT, 'data', 'backups', 'workbench-before-reviewyes-' + stamp + '.sqlite');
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
    } catch (e) {}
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
  console.log('目标：日期 < ' + CUTOFF + ' 的工作安排，三项复核（派单/打卡/工时）全部设为「已」');
  console.log('模式：' + (FILE_MODE ? '直接文件' : 'Web 服务 API') + ' / ' + (APPLY ? '执行写入' : '预览（不写库）'));
  if (FILE_MODE && APPLY) console.log('注意：文件模式执行前请确保服务已停止。');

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
      const miss = SettleCore.confirmMissing(DATA, p);
      if (!miss.length) continue;              // 三项已经全「已」
      targets.push({ id, date, p, miss });
    }
  }

  const dist = {};
  targets.forEach(x => x.miss.forEach(k => { dist[k] = (dist[k] || 0) + 1; }));
  const confirmed = targets.filter(x => x.p.confirmedAt).length;
  console.log('\n文件大小: ' + cur.bytes.length + ' 字节');
  console.log('符合条件: ' + targets.length + ' 条（' + CUTOFF + ' 之前、非请假、至少一项未「已」）');
  console.log('其中已复核确认(confirmedAt): ' + confirmed + ' 条');
  console.log('缺口分布: ' + JSON.stringify(dist));
  console.log('\n前 12 条预览:');
  targets.slice(0, 12).forEach(x => {
    console.log('  ' + x.date + ' | ' + String(x.p.title || '').slice(0, 24) + ' | 缺口=' + x.miss.join(','));
  });

  if (!APPLY) {
    console.log('\n[预览结束] 未改动任何数据。确认无误后加 --apply 执行。');
    return;
  }

  const stmt = 'UPDATE plans SET data=? WHERE id=?';
  targets.forEach(x => {
    const p = x.p;
    p.dispatch = 'yes';
    p.dispatchRv = 'yes';
    p.checkin = 'yes';
    p.hoursRv = 'yes';
    // 三项补齐后与 app.js autoConfirm 保持一致
    if (p.confirmMode === 'manual') { p.confirmMode = 'auto'; p.confirmMiss = []; }
    db.run(stmt, [JSON.stringify(p), x.id]);
  });

  const out = Buffer.from(db.export());
  let rows = 0;
  try { rows = db.exec('SELECT count(*) FROM plans')[0].values[0][0]; } catch (e) {}
  const wr = await putDb(cookie, out, cur.version, rows);
  console.log('\n已写入: ' + targets.length + ' 条；服务端版本: ' + wr.version);

  const check = await getDb(cookie);
  const db2 = new SQL.Database(check.bytes);
  const q2 = db2.exec('SELECT id, data FROM plans WHERE date < ?', [CUTOFF]);
  const DATA2 = { projects: [], people: [], batches: [], slots: [], plans: [] };
  try {
    const t = db2.exec('SELECT data FROM batches'); DATA2.batches = t.length ? t[0].values.map(v => JSON.parse(v[0])) : [];
    const s = db2.exec('SELECT data FROM slots'); DATA2.slots = s.length ? s[0].values.map(v => JSON.parse(v[0])) : [];
  } catch (e) {}
  let notOk = 0, total = 0, modeCnt = {};
  if (q2.length) q2[0].values.forEach(([id, data]) => {
    let p; try { p = JSON.parse(data); } catch (e) { return; }
    if (p.kind === 'leave') return;
    total++;
    if (!SettleCore.reviewComplete(DATA2, p)) notOk++;
    modeCnt[p.confirmMode || '(空)'] = (modeCnt[p.confirmMode || '(空)'] || 0) + 1;
  });
  console.log('复查：' + CUTOFF + ' 之前共 ' + total + ' 条，三项未全「已」= ' + notOk + ' 条；confirmMode=' + JSON.stringify(modeCnt));
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
