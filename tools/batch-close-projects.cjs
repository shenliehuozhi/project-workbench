/* 一次性批量操作：把「非徐子君负责」的进行中项目改为已结项
 * 走服务端 /api/db 的正常保存通道（版本校验 + 自动备份），
 * 不直接改磁盘上的 sqlite，避免版本号与回执不一致。
 * 用法：node tools/batch-close-projects.cjs [--dry]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const KEEP_NAME = '徐子君';
const DRY = process.argv.includes('--dry');

function readLogin() {
  const txt = fs.readFileSync(path.join(DATA, '初始密码.txt'), 'utf8');
  let u = '', p = '';
  for (const line of txt.split(/\r?\n/)) {
    let m = line.match(/用户名\s*[:：]\s*(\S+)/);
    if (m) u = m[1];
    m = line.match(/密\s*码\s*[:：]\s*(\S+)/);
    if (m) p = m[1];
  }
  if (!p) throw new Error('没有在 data/初始密码.txt 里读到密码');
  return { u: u || 'admin', p };
}

(async () => {
  /* 优先用账号登录；若密码已改过（401），且本机已临时免登录，则直接以本机管理员身份访问 */
  let cookie = '';
  try {
    const acc = readLogin();
    const lr = await fetch(BASE + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: acc.u, p: acc.p })
    });
    const mm = lr.ok ? /wb_sid=([^;]+)/.exec(lr.headers.get('set-cookie') || '') : null;
    if (mm) cookie = 'wb_sid=' + mm[1];
  } catch (e) { /* 读不到密码文件就走本机免登录 */ }
  const authHeaders = cookie ? { Cookie: cookie } : {};

  const g = await fetch(BASE + '/api/db', { headers: authHeaders });
  if (!g.ok) throw new Error('读取数据库失败：HTTP ' + g.status);
  const version = g.headers.get('x-db-version');
  const bytes = Buffer.from(await g.arrayBuffer());
  console.log('当前版本：' + version + '，大小 ' + bytes.length + ' 字节');

  const SQL = await require(path.join(ROOT, 'vendor', 'sql-asm.js'))();
  const db = new SQL.Database(new Uint8Array(bytes));

  const ps = db.prepare('SELECT id FROM people WHERE name LIKE ? LIMIT 1');
  ps.bind([KEEP_NAME + '%']);
  const keepId = ps.step() ? ps.getAsObject().id : null;
  ps.free();
  if (!keepId) throw new Error('人员档案里没找到「' + KEEP_NAME + '」');

  const now = Date.now().toString();
  const st = db.prepare("SELECT id, name, code, data FROM projects WHERE status = 'active' AND COALESCE(manager_id, '') <> ?");
  st.bind([keepId]);
  const rows = [];
  while (st.step()) rows.push(st.getAsObject());
  st.free();

  console.log('保留（' + KEEP_NAME + '）：' + (db.exec("SELECT COUNT(*) FROM projects WHERE status='active'")[0].values[0][0] - rows.length) + ' 个');
  console.log('将改为已结项：' + rows.length + ' 个');
  if (DRY) {
    rows.slice(0, 8).forEach(r => console.log('  · ' + (r.name || '(未命名)') + ' / ' + (r.code || '无编号')));
    if (rows.length > 8) console.log('  … 其余 ' + (rows.length - 8) + ' 个');
    db.close();
    return;
  }

  const upd = db.prepare("UPDATE projects SET status = 'done', data = ? WHERE id = ?");
  let changed = 0;
  for (const r of rows) {
    const raw = typeof r.data === 'string' ? r.data : Buffer.from(r.data || '').toString('utf8');
    let obj;
    try { obj = JSON.parse(raw); } catch (e) { throw new Error('项目 ' + r.id + ' 的 data 无法解析，已中止'); }
    if (!obj || obj.id !== r.id) throw new Error('项目 ' + r.id + ' 的 data 缺 id，已中止');
    obj.status = 'done';
    upd.run([JSON.stringify(obj), r.id]);
    changed++;
  }
  upd.free();

  /* 表内「上次保存」时间顺手推进，避免界面显示旧时间 */
  try { db.run("UPDATE meta SET value = ? WHERE key = 'saved_at'", [now]); } catch (e) {}

  const left = db.exec("SELECT status, COUNT(*) FROM projects GROUP BY status")[0];
  console.log('改完后项目状态分布：');
  left.values.forEach(v => console.log('  ' + v[0] + '：' + v[1]));

  const out = Buffer.from(db.export());
  db.close();

  const p = await fetch(BASE + '/api/db', {
    method: 'PUT',
    headers: Object.assign({}, authHeaders, {
      'X-WB-Protocol': '2',
      'Content-Type': 'application/octet-stream',
      'X-DB-Version': String(version),
      'X-DB-Rows': String(changed)
    }),
    body: out
  });
  const resText = await p.text();
  if (!p.ok) throw new Error('保存失败：HTTP ' + p.status + ' ' + resText);
  console.log('已保存：' + resText);
})().catch(e => { console.error('ERROR ' + e.message); process.exit(1); });
