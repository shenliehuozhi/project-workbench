/* 自建企业微信表格通用推送引擎单测：
 * 新建表格 → 按数据源取行 → 排序 → 增量（新建 / 更新 / 跳过）→ 改列映射 → 清标记
 * 全部用内存 store，不碰网络与真实数据库。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createWecomTable } = require('../server/wecomtable.js');
const WecomPush = require('../wecompush.js');
const WecomProjectPush = require('../wecompush-project.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const TASK_SCHEMA = {
  fDate: { title: '日期', type: 'date_time' },
  fPeriod: { title: '时段', type: 'single_select' },
  fStaff: { title: '实施人员', type: 'user' },
  fWork: { title: '工作内容', type: 'text' },
  fNote: { title: '备注说明', type: 'text' }      // 认不出来，留给用户手动指定
};
const PROJ_SCHEMA = {
  fCode: { title: '项目编号', type: 'text' },
  fName: { title: '项目名称', type: 'text' },
  fStage: { title: '项目阶段', type: 'single_select' }
};

let pushed = [], updated = [];
const tables = {
  tblA: { configured: true, hasSchema: true, schema: TASK_SCHEMA, map: {}, label: '巡检记录表', source: 'task', builtin: false },
  tblB: { configured: true, hasSchema: true, schema: PROJ_SCHEMA, map: {}, label: '项目台账', source: 'project', builtin: false },
  tblC: { configured: false, hasSchema: false, schema: null, map: {}, label: '没配的表', source: 'task', builtin: false }
};
const wecomStub = {
  getTable: name => tables[name] || { configured: false, hasSchema: false, schema: null, map: {}, label: name },
  push: async (recs, table) => {
    pushed.push({ recs, table });
    return { ok: true, count: recs.length, ids: recs.map((_, i) => table + '-r' + pushed.length + '-' + i) };
  },
  update: async (ups, table) => { updated.push({ ups, table }); return { ok: true, count: ups.length }; }
};
const storeStub = { read: () => ({ bytes: Buffer.from('') }) };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecomtable-'));
const engine = createWecomTable({ dataDir: dir, store: storeStub, wecom: wecomStub, log: () => {} });

const data = {
  people: [{ id: 'u1', name: '徐子君' }, { id: 'u2', name: '李雷' }],
  projects: [
    { id: 'p2', code: 'ZF-002', name: '招商WAF', status: 'active', client: {} },
    { id: 'p1', code: 'GF-001', name: '广发WAF', status: 'done', client: {} }
  ],
  logs: [],
  plans: [
    { id: 'a2', date: '2026-11-18', period: 'afternoon', title: '下午割接', status: 'done', projectId: 'p1', staffIds: ['u1'] },
    { id: 'a1', date: '2026-11-17', period: 'morning', title: '上午巡检', status: 'doing', projectId: 'p1', staffIds: ['u2'] },
    { id: 'a3', date: '2026-11-17', period: 'morning', title: '被取消的', status: 'cancel' }
  ]
};

(async () => {
  /* 1. 未配置的表：明确报错，不静默 */
  let err = '';
  try { await engine.preview('tblC'); } catch (e) { err = e.message; }
  check(/还没填 Webhook/.test(err), '未配置 Webhook 时直接报错：' + err);

  /* 2. 首次预览：按日期→时段排序，取 2 条（取消的不参与），全是新建 */
  const p1 = await engine.preview('tblA', { data });
  check(p1.total === 2 && p1.records.length === 2 && p1.added === 2 && p1.updated === 0, '首次预览 2 条全为新建');
  check(p1.rowIds.join(',') === 'a1,a2', '按日期 + 时段排序后提交：' + p1.rowIds.join(','));
  check(p1.source === 'task' && p1.label === '巡检记录表', '预览回报数据源与表名');

  /* 3. 首次推送：新增走这张表自己的 Webhook，record_id 记进状态 */
  const out1 = await engine.push('tblA', { data });
  check(pushed.length === 1 && pushed[0].table === 'tblA', '新增调用 push 且指定自建表 id');
  check(out1.added === 2 && out1.updated === 0, '推送结果回报 2 新建');
  const st1 = await engine.status('tblA');
  check(st1.linkedCount === 2, '状态里已关联 2 行：' + st1.linkedCount);
  check(st1.lastRun && st1.lastRun.added === 2, '记下上次推送结果');

  /* 4. 内容没变 → 全部跳过，不再写 */
  const p2 = await engine.preview('tblA', { data });
  check(p2.records.length === 0 && p2.unchanged === 2, '内容没变时二次预览全部跳过');

  /* 5. 只改一条 → 只有它进更新队列，带正确 record_id */
  data.projects.find(p => p.id === 'p1').manager = '徐子君(Mangmang)';
  data.projects.find(p => p.id === 'p1').managerId = 'u1';
  const data2 = JSON.parse(JSON.stringify(data));
  data2.plans[1].title = '上午巡检（补）';
  const p3 = await engine.preview('tblA', { data: data2 });
  check(p3.updated === 1 && p3.unchanged === 1 && p3.rowIds[0] === 'a1', '只改一条时仅该条需要更新');
  const out2 = await engine.push('tblA', { data: data2 });
  check(out2.updated === 1 && out2.added === 0, '推送只更新 1 条');
  check(updated[0].ups.length === 1 && updated[0].ups[0].record_id === 'tblA-r1-0', '更新带首次新增拿到的 record_id');
  check(pushed.length === 1, '增量推送不产生新行');

  /* 6. force：忽略指纹全部按更新 */
  const pf = await engine.preview('tblA', { data: data2, force: true });
  check(pf.updated === 2 && pf.unchanged === 0, 'force 忽略指纹，全部按更新');

  /* 7. 列映射覆盖：把「备注说明」手动指到「工作内容」→ 值写进这一列 */
  tables.tblA.map = { fNote: 'work' };
  const pMap = await engine.preview('tblA', { data: data2, force: true });
  const rec = pMap.records.find(r => r.values.fNote);
  check(!!rec && /巡检|割接/.test(String(rec.values.fNote)), '手动映射的列按来源字段写入：' + (rec && rec.values.fNote));
  tables.tblA.map = {};

  /* 7b. 自建表也有「项目经理」列时，按人员档案姓名写入（和内置任务表同一口径） */
  TASK_SCHEMA.fMgr = { title: '项目经理', type: 'user' };
  const pMgr = await engine.preview('tblA', { data: data2, force: true });
  const mgrRec = pMgr.records.find(r => r.values.fMgr);
  check(Array.isArray(mgrRec && mgrRec.values.fMgr) && mgrRec.values.fMgr[0] === '徐子君',
    '自建表项目经理列写入人员档案姓名：' + JSON.stringify(mgrRec && mgrRec.values.fMgr));
  delete TASK_SCHEMA.fMgr;

  /* 8. mapFields 覆盖：空串 = 这列不写；非法 key 回落自动识别 */
  const mapped = WecomPush.mapFields(TASK_SCHEMA, { fStaff: '', fNote: 'work', fWork: 'nope' });
  check(mapped.fStaff.key === '', '映射传空串表示这列不写');
  check(mapped.fNote.key === 'work', '映射可把认不出的列指派到任意来源字段');
  check(mapped.fWork.key === '', '非法来源字段被忽略（不会写出乱七八糟的列）');
  check(WecomProjectPush.mapFields(PROJ_SCHEMA, { fStage: 'note' }).fStage.key === 'note', '项目表同样支持映射覆盖');

  /* 9. 换数据源：同一张表改成项目档案，按编号排序取行 */
  tables.tblB.source = 'project';
  const pProj = await engine.preview('tblB', { data });
  check(pProj.total === 2 && pProj.rowIds.join(',') === 'p1,p2', '项目数据源按编号排序：' + pProj.rowIds.join(','));
  const outP = await engine.push('tblB', { data });
  check(outP.added === 2 && pushed[pushed.length - 1].table === 'tblB', '项目数据源写进自己的表');

  /* 10. 清标记：关联与指纹一起清，下次重新建行 */
  const c = await engine.clear('tblA');
  check(c.linkedCount === 0, '清除后关联数归零');
  const pClear = await engine.preview('tblA', { data: data2 });
  check(pClear.added === 2 && pClear.updated === 0, '清标记后重新按新建推送');
  const stClear = await engine.status('tblA');
  check(stClear.lastRun === null, '清标记同时清掉上次推送记录');

  /* 11. 删表时把状态一起忘掉 */
  engine.forget('tblB');
  check(!engine.state().links.tblB, 'forget 清掉这张表的状态，不留垃圾');

  console.log('\n自建企微表引擎单测：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
