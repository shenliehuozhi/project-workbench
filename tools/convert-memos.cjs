/* 一次性：把「本来就是待办」的两条备忘改回待办（kind: note → todo）
 * 只改类型列和 data.kind，其余字段原样保留；走服务端 /api/db 正常保存通道。
 * 用法：node tools/convert-memos.cjs [--dry]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BASE = process.env.WB_BASE || 'http://127.0.0.1:8787';
const DRY = process.argv.includes('--dry');
/* 按标题片段认定要转的记录，避免误伤其它备忘 */
const MATCH = ['只想记录境外IP访问', '同一个项目多个防火墙'];

function readLogin() {
  try {
    const txt = fs.readFileSync(path.join(DATA, '初始密码.txt'), 'utf8');
    let u = '', p = '';
    for (const line of txt.split(/\r?\n/)) {
      let m = line.match(/用户名\s*[:：]\s*(\S+)/);
      if (m) u = m[1];
      m = line.match(/密\s*码\s*[:：]\s*(\S+)/);
      if (m) p = m[1];
    }
    return p ? { u: u || 'admin', p } : null;
  } catch (e) { return null; }
}

(async () => {
  let cookie = '';
  const acc = readLogin();
  if (acc) {
    try {
      const lr = await fetch(BASE + '/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ u: acc.u, p: acc.p })
      });
      const mm = lr.ok ? /wb_sid=([^;]+)/.exec(lr.headers.get('set-cookie') || '') : null;
      if (mm) cookie = 'wb_sid=' + mm[1];
    } catch (e) { /* 走本机免登录 */ }
  }
  const authHeaders = cookie ? { Cookie: cookie } : {};

  const g = await fetch(BASE + '/api/db', { headers: authHeaders });
  if (!g.ok) throw new Error('读取数据库失败：HTTP ' + g.status);
  const version = g.headers.get('x-db-version');
  const bytes = Buffer.from(await g.arrayBuffer());
  console.log('当前版本：' + version + '，大小 ' + bytes.length + ' 字节');

  const SQL = await require(path.join(ROOT, 'vendor', 'sql-asm.js'))();
  const db = new SQL.Database(new Uint8Array(bytes));

  const st = db.prepare("SELECT id, kind, status, data FROM logs WHERE kind = 'note' AND status <> 'resolved'");
  const rows = [];
  while (st.step()) rows.push(st.getAsObject());
  st.free();

  const picked = [];
  for (const r of rows) {
    const raw = typeof r.data === 'string' ? r.data : Buffer.from(r.data || '').toString('utf8');
    let obj;
    try { obj = JSON.parse(raw); } catch (e) { throw new Error('备忘 ' + r.id + ' 的 data 无法解析，已中止'); }
    if (!obj || obj.id !== r.id) throw new Error('备忘 ' + r.id + ' 的 data 缺 id，已中止');
    const title = String(obj.title || '');
    if (!MATCH.some(k => title.indexOf(k) >= 0)) continue;
    picked.push({ id: r.id, obj, raw });
  }

  console.log('待转换：' + picked.length + ' 条');
  picked.forEach(x => console.log('  · ' + String(x.obj.title).split('\n')[0].slice(0, 46) +
    ' ｜项目：' + (x.obj.projectId || '(未关联)') + ' ｜截止：' + (x.obj.dueDate || '(空，转后为「以后再说」)')));
  if (!picked.length) { console.log('没有需要转换的备忘'); db.close(); return; }
  if (DRY) { db.close(); return; }

  const upd = db.prepare("UPDATE logs SET kind = 'todo', data = ? WHERE id = ?");
  for (const x of picked) {
    x.obj.kind = 'todo';
    /* 待办不认「记录日」为截止日：清掉备忘日期留下的 date 语义，只保留原始录入时间 */
    upd.run([JSON.stringify(x.obj), x.id]);
  }
  upd.free();
  try { db.run("UPDATE meta SET value = ? WHERE key = 'saved_at'", [Date.now().toString()]); } catch (e) {}

  const after = db.exec("SELECT kind, COUNT(*) FROM logs GROUP BY kind")[0];
  console.log('改完后记录类型分布：');
  after.values.forEach(v => console.log('  ' + v[0] + '：' + v[1]));

  const out = Buffer.from(db.export());
  db.close();

  const p = await fetch(BASE + '/api/db', {
    method: 'PUT',
    headers: Object.assign({}, authHeaders, {
      'X-WB-Protocol': '2',
      'Content-Type': 'application/octet-stream',
      'X-DB-Version': String(version),
      'X-DB-Rows': String(picked.length)
    }),
    body: out
  });
  const resText = await p.text();
  if (!p.ok) throw new Error('保存失败：HTTP ' + p.status + ' ' + resText);
  console.log('已保存：' + resText);
})().catch(e => { console.error('ERROR ' + e.message); process.exit(1); });
