/* 企微 record_id 写入数据库行：字段回写 / 幂等 / 缺行 / 与周日同步联动 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDbPatch } = require('../server/dbpatch.js');
const { createWecomSync } = require('../server/wecomsync.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

/* 最小 store：和 server/store.js 一样的版本语义（版本不符就 conflict） */
function makeStore(bytes) {
  let version = 1, cur = Buffer.from(bytes);
  return {
    info: () => ({ version }),
    read: () => ({ version, bytes: Buffer.from(cur) }),
    write: (b, opts) => {
      if (opts && opts.expectVersion !== version) return { ok: false, conflict: true, version };
      cur = Buffer.from(b); version += 1;
      return { ok: true, version };
    },
    dump: () => cur
  };
}
function readRows(bytes, table) {
  return new Promise(async resolve => {
    const SQL = await require('../vendor/sql-asm.js')();
    const db = new SQL.Database(bytes);
    const out = db.exec('SELECT id, data FROM "' + table + '"')[0].values
      .map(([id, data]) => Object.assign({ id }, JSON.parse(data)));
    db.close(); resolve(out);
  });
}

(async () => {
  const SQL = await require('../vendor/sql-asm.js')();
  const db = new SQL.Database();
  db.run('CREATE TABLE plans (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  db.run('CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  db.run('INSERT INTO plans VALUES (?,?)', ['a1', JSON.stringify({ id: 'a1', title: '巡检', date: '2026-11-16', status: 'done' })]);
  db.run('INSERT INTO projects VALUES (?,?)', ['p1', JSON.stringify({ id: 'p1', name: '广发WAF' })]);
  const bytes = Buffer.from(db.export()); db.close();

  const store = makeStore(bytes);
  const patch = createDbPatch({ store, log: () => {} });

  const r1 = await patch.patchRows('plans', [{ id: 'a1', field: 'wecomRecordId', value: 'rec1' }]);
  check(r1.ok && r1.changed === 1, '回写 record_id 到安排行成功');
  let rows = await readRows(store.dump(), 'plans');
  check(rows[0].wecomRecordId === 'rec1' && rows[0].title === '巡检', '只加字段，原字段不变');

  const r2 = await patch.patchRows('plans', [{ id: 'a1', field: 'wecomRecordId', value: 'rec1' }]);
  check(r2.changed === 0, '值相同不重复写库（版本号不白涨）');

  const r3 = await patch.patchRows('plans', [{ id: 'missing', field: 'wecomRecordId', value: 'x' }]);
  check(r3.ok && r3.changed === 0, '行不存在时跳过，不新建行');

  const r4 = await patch.patchRows('projects', [{ id: 'p1', field: 'wecomRecordId', value: 'prec1' }]);
  const prows = await readRows(store.dump(), 'projects');
  check(r4.changed === 1 && prows[0].wecomRecordId === 'prec1', '项目行同样可写 record_id');

  /* 清关联：传空串 */
  await patch.patchRows('plans', [{ id: 'a1', field: 'wecomRecordId', value: '' }]);
  rows = await readRows(store.dump(), 'plans');
  check(rows[0].wecomRecordId === '', '清标记能把行上的关联清空');

  /* 与推送联动：新增后写库 → 二次预览变更新，且不需要状态文件 */
  const wecom = {
    get: () => ({ configured: true, hasSchema: true,
      schema: { fDfdRn: { title: '日期', type: 'date_time' }, fL6Bhi: { title: '工作内容', type: 'text' } } }),
    push: async recs => ({ ok: true, count: recs.length, ids: recs.map((_, i) => 'recDB' + i) }),
    update: async ups => ({ ok: true, count: ups.length, ids: ups.map(u => u.record_id) })
  };
  const sync = createWecomSync({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-link-')), store, wecom, log: () => {} });
  const data = { people: [], logs: [], projects: [],
    plans: [{ id: 'a1', projectId: '', date: '2026-11-16', period: 'morning', title: '巡检', status: 'done' }] };
  const p1 = await sync.preview(['2026-11-16'], { data });
  check(p1.added === 1 && p1.updated === 0, '首次预览：未关联 → 新建');
  const out = await sync.pushRecords(p1.records, p1.planIds);
  check(out.added === 1, '推送新建 1 条');
  rows = await readRows(store.dump(), 'plans');
  check(rows[0].wecomRecordId === 'recDB0', '推送返回的 record_id 已落进数据库行：' + rows[0].wecomRecordId);
  check(!!rows[0].wecomHash, '推送内容指纹也落进了数据库行');
  const p2 = await sync.preview(['2026-11-16'], { data });
  check(p2.added === 0 && p2.updated === 0 && p2.unchanged === 1, '内容没变时再预览跳过，不重复写');

  /* 换一个全新实例（没有状态文件），只靠数据库行上的关联 + 指纹也能判断增量 */
  const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-link2-'));
  const sync2 = createWecomSync({ dataDir: freshDir, store, wecom, log: () => {} });
  const fromDb = { people: [], logs: [], projects: [], plans: rows };
  const fromDbChanged = JSON.parse(JSON.stringify(fromDb));
  fromDbChanged.plans[0].title = '巡检（改过）';
  const p2b = await sync2.preview(['2026-11-16'], { data: fromDbChanged });
  check(p2b.added === 0 && p2b.updated === 1, '新实例只靠数据库行上的关联也能走更新');
  sync2.stop();
  const st = await sync.status();
  check(st.linkedCount === 1, 'status 从数据库行统计已关联数');
  await sync.clearPushed();
  rows = await readRows(store.dump(), 'plans');
  check(!rows[0].wecomRecordId, '清除标记同时清掉数据库行上的关联');
  sync.stop();

  console.log('\n企微关联落库：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
