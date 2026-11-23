/* 项目信息表同步服务端单测：预览分组 / 新增更新分流 / record_id 回填 / 清标记 / 配置状态 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProjectSync, hashOf } = require('../server/projectsync.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const SCHEMA = { fCode: { title: '项目编号', type: 'text' }, fName: { title: '项目名称', type: 'text' } };
let pushedCalls = [], updatedCalls = [];
const wecomStub = {
  getTable: () => ({ configured: true, hasSchema: true, schema: SCHEMA }),
  push: async (recs, table) => { pushedCalls.push({ recs, table }); return { ok: true, count: recs.length, ids: recs.map((_, i) => 'pr' + pushedCalls.length + '_' + i) }; },
  update: async (ups, table) => { updatedCalls.push({ ups, table }); return { ok: true, count: ups.length }; }
};
const storeStub = { read: () => ({ bytes: Buffer.from('') }) };
const sync = createProjectSync({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projsync-')), store: storeStub, wecom: wecomStub, log: () => {} });

const data = {
  people: [],
  projects: [
    { id: 'p1', code: 'GF-001', name: '广发WAF', client: {} },
    { id: 'p2', code: 'ZF-002', name: '招商WAF', client: {} }
  ]
};

(async () => {
  /* 配置状态 */
  const st = await sync.status();
  check(st.configured === true && st.hasSchema === true && st.linkedCount === 0, 'status 回报项目表配置与关联数');

  /* 预览：全部新建 */
  const p1 = await sync.preview({ data });
  check(p1.total === 2 && p1.records.length === 2 && p1.added === 2 && p1.updated === 0, '首次预览 2 条全为新建');
  check(p1.projectIds[0] === 'p1' && p1.projectIds[1] === 'p2', '预览返回 projectIds');

  /* 推送顺序：按「项目编号 → 名称」排序，与录入顺序无关（新行只能追加到表尾） */
  const dataOrd = { people: [], projects: [
    { id: 'x2', code: 'ZF-002', name: '招商WAF', client: {} },
    { id: 'x1', code: 'GF-001', name: '广发WAF', client: {} }
  ] };
  const pOrd = await sync.preview({ data: dataOrd });
  check(pOrd.projectIds.join(',') === 'x1,x2', '项目按编号排序后提交：' + pOrd.projectIds.join(','));

  /* 首次推送：全新增，回填 record_id，走 project 表 */
  await sync.pushRecords(p1.records, p1.projectIds);
  check(pushedCalls.length === 1 && pushedCalls[0].table === 'project', '新增走 push 且指定 project 表');
  check(!!sync.state().recordIds['p1'] && !!sync.state().recordIds['p2'], '新增 record_id 按 projectId 回填');

  /* 二次预览：内容和上次完全一样 → 全部跳过（增量推送的核心） */
  const p2 = await sync.preview({ data });
  check(p2.added === 0 && p2.updated === 0 && p2.unchanged === 2 && p2.records.length === 0,
    '内容没变时二次预览全部跳过，不产生任何写入');

  /* 只改一个项目的名称 → 只有它需要更新，另一条跳过 */
  const data2 = JSON.parse(JSON.stringify(data));
  data2.projects[0].name = '广发WAF（二期）';
  const p2b = await sync.preview({ data: data2 });
  check(p2b.added === 0 && p2b.updated === 1 && p2b.unchanged === 1 &&
    p2b.projectIds.length === 1 && p2b.projectIds[0] === 'p1',
    '只改了一个项目时，仅该条进入推送列表，其余跳过');
  check(p2b.changed.length === 1 && p2b.changed[0].name === '广发WAF（二期）' && p2b.changed[0].kind === 'update',
    '预览回报变更明细（项目名 + 新建/更新）');

  /* 增量推送：只发 1 条更新、不新增 */
  const out2 = await sync.pushRecords(p2b.records, p2b.projectIds);
  check(updatedCalls.length === 1 && updatedCalls[0].table === 'project' && updatedCalls[0].ups.length === 1,
    '增量推送只把改动的那 1 条发更新');
  check(pushedCalls.length === 1, '增量推送不新增行（无重复行）');
  check(out2.added === 0 && out2.updated === 1, '推送结果回报 0 新建 / 1 更新');
  check(updatedCalls[0].ups[0].record_id === sync.state().recordIds['p1'], '更新带正确 record_id');
  check(!!sync.state().hashes['p1'] && !!sync.state().hashes['p2'], '推送成功后记下内容指纹');

  /* 推完这次内容又一致了 → 再次预览应全部跳过 */
  const p2c = await sync.preview({ data: data2 });
  check(p2c.unchanged === 2 && p2c.records.length === 0, '更新后再预览恢复为全部跳过');

  /* 强制全量：忽略指纹，全部按更新 */
  const pf = await sync.preview({ data: data2, force: true });
  check(pf.added === 0 && pf.updated === 2 && pf.unchanged === 0, 'force 忽略指纹，全部标注更新');

  /* 指纹本身：与字段顺序无关，值变了就变 */
  check(hashOf({ a: '1', b: ['x'] }) === hashOf({ b: ['x'], a: '1' }), '指纹与字段顺序无关');
  check(hashOf({ a: '1' }) !== hashOf({ a: '2' }), '值变化会得到不同指纹');

  /* 清标记后重建 */
  const c = await sync.clear();
  check(c.linkedCount === 0 && Object.keys(sync.state().recordIds).length === 0, '清除后 record_id 映射清空');
  check(Object.keys(sync.state().hashes).length === 0, '清除标记同时清掉内容指纹');
  const p3 = await sync.preview({ data });
  check(p3.added === 2 && p3.updated === 0, '清除后预览全为新建');

  /* 实施人员列：项目档案没有这个字段，从该项目的安排汇总（去重保序，兼容老 staff 文本） */
  const staffSync = createProjectSync({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projsync3-')), store: storeStub,
    wecom: { getTable: () => ({ configured: true, hasSchema: true,
      schema: { fS: { title: '实施人员', type: 'user' }, fN: { title: '项目名称', type: 'text' } } }) },
    log: () => {}
  });
  const sp = await staffSync.preview({ data: {
    people: [{ id: 'pe1', name: '唐绍庆' }, { id: 'pe2', name: '徐子君(Mangmang)' }],
    projects: [{ id: 'p1', name: '广发WAF' }],
    plans: [
      { id: 'a1', projectId: 'p1', date: '2026-11-16', staffIds: ['pe1', 'pe2'] },
      { id: 'a2', projectId: 'p1', date: '2026-11-17', staffIds: ['pe1'] },
      { id: 'a3', projectId: 'p1', date: '2026-11-18', staff: '李四' },
      { id: 'a4', projectId: 'p2', date: '2026-11-18', staffIds: ['pe2'] }
    ]
  } });
  const sv = sp.records[0].values.fS || [];
  check(sv.length === 3 && sv[0] === '唐绍庆' && sv[1] === '徐子君(Mangmang)' && sv[2] === '李四',
    '实施人员由本项目安排汇总：去重保序，staffIds 与老 staff 文本都认');

  /* 未配置时给出明确提示 */
  const bare = createProjectSync({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projsync2-')), store: storeStub,
    wecom: { getTable: () => ({ configured: false, hasSchema: false }) }, log: () => {}
  });
  let noCfg = false;
  try { await bare.preview({ data }); } catch (e) { noCfg = /项目信息表/.test(e.message); }
  check(noCfg, '未配置项目表时给出明确提示');

  console.log('\n项目信息表同步：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
