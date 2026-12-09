/* 修复：上一轮批量结项把 projects.data 写成了 {"status":"done"}
 * 做法：以当前库为基础，用备份里完整的项目 JSON 逐行恢复 data，
 * 状态沿用当前表列（该结项的仍是 done），其他表一律不动。
 * 用法：node tools/fix-projects-from-backup.cjs [--dry]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const BACKUP = process.env.WB_BACKUP || path.join(DATA, 'backups', 'manual-before-close-20261130-215514.sqlite');
const DRY = process.argv.includes('--dry');
const toStr = v => (typeof v === 'string' ? v : Buffer.from(v || '').toString('utf8'));

function readLogin() {
  try {
    const txt = fs.readFileSync(path.join(DATA, '初始密码.txt'), 'utf8');
    let u = '', p = '';
    for (const line of txt.split(/\r?\n/)) {
      let m = line.match(/用户名\s*[:：]\s*(\S+)/); if (m) u = m[1];
      m = line.match(/密\s*码\s*[:：]\s*(\S+)/); if (m) p = m[1];
    }
    return p ? { u: u || 'admin', p } : null;
  } catch (e) { return null; }
}

(async () => {
  if (!fs.existsSync(BACKUP)) throw new Error('找不到备份：' + BACKUP);

  let cookie = '';
  const acc = readLogin();
  if (acc) {
    try {
      const lr = await fetch(BASE + '/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(acc)
      });
      const mm = lr.ok ? /wb_sid=([^;]+)/.exec(lr.headers.get('set-cookie') || '') : null;
      if (mm) cookie = 'wb_sid=' + mm[1];
    } catch (e) {}
  }
  const authHeaders = cookie ? { Cookie: cookie } : {};

  const g = await fetch(BASE + '/api/db', { headers: Object.assign({}, authHeaders, { 'X-WB-Protocol': '2' }) });
  if (!g.ok) throw new Error('读取当前库失败：HTTP ' + g.status);
  const version = Number(g.headers.get('x-db-version'));
  const curBytes = Buffer.from(await g.arrayBuffer());

  const SQL = await require(path.join(ROOT, 'vendor', 'sql-asm.js'))();
  const cur = new SQL.Database(new Uint8Array(curBytes));
  const bak = new SQL.Database(new Uint8Array(fs.readFileSync(BACKUP)));

  /* 备份里的完整对象 */
  const full = new Map();
  const bs = bak.prepare('SELECT id, data FROM projects');
  while (bs.step()) {
    const o = bs.getAsObject();
    const raw = toStr(o.data);
    try {
      const obj = JSON.parse(raw);
      if (!obj || !obj.id) throw new Error('缺 id');
      full.set(String(o.id), raw);
    } catch (e) { throw new Error('备份里的项目 ' + o.id + ' 也不完整：' + e.message); }
  }
  bs.free();
  bak.close();

  /* 当前行：表列 status 决定最终状态，data 用备份补全 */
  const rs = cur.prepare('SELECT id, status, data FROM projects');
  const rows = [];
  while (rs.step()) rows.push(rs.getAsObject());
  rs.free();

  const upd = cur.prepare('UPDATE projects SET data = ? WHERE id = ?');
  let fixed = 0, changed = 0;
  for (const r of rows) {
    const raw = toStr(r.data);
    let need = true;
    try {
      const obj = JSON.parse(raw);
      need = !obj || obj.id !== r.id;
    } catch (e) { need = true; }
    if (!need) continue;
    const src = full.get(String(r.id));
    if (!src) throw new Error('备份里找不到项目 ' + r.id + '，停止以免丢数据');
    const obj = JSON.parse(src);
    obj.status = r.status;                 // 沿用已定的 active / done
    upd.run([JSON.stringify(obj), r.id]);
    fixed++;
  }
  upd.free();

  /* 全量校验：每行都能解析、id 对得上、状态一致 */
  const chk = cur.prepare('SELECT id, status, data FROM projects');
  let ok = 0, bad = 0;
  while (chk.step()) {
    const r = chk.getAsObject();
    try {
      const obj = JSON.parse(toStr(r.data));
      if (obj && obj.id === r.id && obj.status === r.status) ok++; else bad++;
    } catch (e) { bad++; }
  }
  chk.free();
  console.log('当前版本 ' + version + '，需修复 ' + fixed + ' 行；校验通过 ' + ok + '，异常 ' + bad);
  if (DRY) { cur.close(); return; }
  if (bad) throw new Error('校验未通过，放弃保存（' + bad + ' 行异常）');

  const out = Buffer.from(cur.export());
  cur.close();

  const p = await fetch(BASE + '/api/db', {
    method: 'PUT',
    headers: Object.assign({}, authHeaders, {
      'X-WB-Protocol': '2',
      'Content-Type': 'application/octet-stream',
      'X-DB-Version': String(version),
      'X-DB-Rows': String(rows.length)
    }),
    body: out
  });
  const txt = await p.text();
  if (!p.ok) throw new Error('保存失败：HTTP ' + p.status + ' ' + txt);
  console.log('已保存：' + txt);
})().catch(e => { console.error('ERROR ' + e.message); process.exit(1); });
