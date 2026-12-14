/* 企业微信每周同步服务端单测：周计算 / 状态判定 / 计划组装 / 推送标记 / 配置 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createWecomSync, justEndedWeek, isTodo, isRetired, pushOrder } = require('../server/wecomsync.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
const toKeyLocal = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/* --- 纯函数 --- */
check(isTodo({ status: 'todo' }) === true && isTodo({}) === true, '未开始/todo 判定为未更新');
check(isTodo({ status: 'done' }) === false && isTodo({ status: 'part' }) === false &&
  isTodo({ status: 'cancel' }) === false && isTodo({ status: 'carry' }) === false, '结果状态不算未更新');
check(isRetired({ status: 'cancel' }) === true && isRetired({ status: 'carry' }) === true &&
  isRetired({ status: 'done' }) === false, '取消/顺延判定为退场');

/* 周日 2026-11-22 应取 11-16(一) ~ 11-22(日) */
const sun = new Date(2026, 10, 22, 23, 30);
const wk = justEndedWeek(sun);
check(wk.length === 7 && wk[0] === '2026-11-16' && wk[6] === '2026-11-22',
  '周日取刚结束的本周：' + wk[0] + ' ~ ' + wk[6]);
/* 周一取到的仍是刚过去那一周 */
const mon = new Date(2026, 10, 23, 9, 0);
const wk2 = justEndedWeek(mon);
check(wk2[0] === '2026-11-16' && wk2[6] === '2026-11-22', '周一仍取上一周，符合刚结束口径');

/* --- 用注入数据组装计划 --- */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sync-'));
let pushedCalls = [], updatedCalls = [];
const wecomStub = {
  get: () => ({ configured: true, hasSchema: true,
    schema: { fDfdRn: { title: '日期', type: 'date_time' }, fL6Bhi: { title: '工作内容', type: 'text' } } }),
  push: async recs => { pushedCalls.push(recs); return { ok: true, count: recs.length, ids: recs.map((_, i) => 'r' + (pushedCalls.length) + '_' + i) }; },
  update: async ups => { updatedCalls.push(ups); return { ok: true, count: ups.length, ids: ups.map(u => u.record_id) }; }
};
const storeStub = { read: () => ({ bytes: Buffer.from('') }) };
const sync = createWecomSync({ dataDir: DIR, store: storeStub, wecom: wecomStub, log: () => {} });

const DAY = '2026-11-16', DAY2 = '2026-11-17';
const data = {
  projects: [{ id: 'p1', code: 'GF-001', name: '广发银行WAF', manager: '唐绍庆', client: { company: '广发银行' } }],
  people: [{ id: 'pe1', name: '唐绍庆' }],
  logs: [],
  plans: [
    { id: 'a1', projectId: 'p1', date: DAY, period: 'morning', title: '## 已完成盘点', status: 'done', staffIds: ['pe1'], createdAt: 1 },
    { id: 'a2', projectId: 'p1', date: DAY2, period: 'morning', title: '## 还没做的事', status: 'todo', createdAt: 2 }
  ]
};

(async () => {
  /* 有未开始 → pendingTodo 非空 */
  const p1 = await sync.preview([DAY, DAY2], { data });
  check(p1.pendingTodo.length === 1 && p1.pendingTodo[0].id === 'a2', '预览列出未更新状态的安排');
  check(p1.fresh === 1 && p1.records.length === 1, '只生成已更新且未推过的记录：' + p1.fresh);

  /* 全部更新后 → 无 pending，记录 2 条 */
  const data2 = JSON.parse(JSON.stringify(data));
  data2.plans[1].status = 'part';
  const p2 = await sync.preview([DAY, DAY2], { data: data2 });
  check(p2.pendingTodo.length === 0 && p2.records.length === 2, '全部更新后生成 2 条记录');

  /* 推送顺序：按「日期 → 时段」排序，跟数据里的录入顺序无关
     （企微只能把新行追加到表尾，提交顺序决定新行排布） */
  const dataOrd = {
    projects: data.projects, people: data.people, logs: [],
    plans: [
      { id: 'o3', projectId: 'p1', date: DAY2, period: 'afternoon', title: '下午的', status: 'done', staff: '张三', createdAt: 3 },
      { id: 'o2', projectId: 'p1', date: DAY, period: 'morning', title: '上午的', status: 'done', staff: '张三', createdAt: 2 },
      { id: 'o1', projectId: 'p1', date: DAY, period: 'allday', title: '全天的', status: 'done', staff: '张三', createdAt: 1 },
      { id: 'o0', projectId: 'p1', date: DAY, period: 'evening', title: '夜晚的', status: 'done', staff: '张三', createdAt: 0 }
    ]
  };
  const pOrd = await sync.preview([DAY, DAY2], { data: dataOrd });
  check(pOrd.planIds.join(',') === 'o1,o2,o0,o3',
    '推送按日期 + 时段排序（全天→上午→夜晚→下午，跨日升序）：' + pOrd.planIds.join(','));
  check(pOrd.changed.map(x => x.id).join(',') === 'o1,o2,o0,o3', '变更清单顺序与写入顺序一致');

  /* 排序函数本身：同一天同一时段按人员/内容稳定排序 */
  const ord = pushOrder([
    { id: 'b', date: DAY, period: 'morning', staff: '张三', title: 'B' },
    { id: 'a', date: DAY, period: 'morning', staff: '李四', title: 'A' },
    { id: 'c', date: DAY, period: 'morning', staff: '张三', title: 'A' }
  ], {}).map(x => x.id);
  check(ord.join(',') === 'a,c,b', '同一天同一时段按人员、内容排序：' + ord.join(','));
  check(pushOrder([], {}).length === 0, '空列表排序不报错');

  /* 取消/顺延不参与 */
  const data3 = JSON.parse(JSON.stringify(data2));
  data3.plans.push({ id: 'a3', date: DAY, title: '取消的', status: 'cancel' });
  data3.plans.push({ id: 'a4', date: DAY, title: '顺延的', status: 'carry', carryTo: '2026-11-20' });
  const p3 = await sync.preview([DAY, DAY2], { data: data3 });
  check(p3.total === 2 && p3.records.length === 2, '取消/顺延原记录不参与推送');

  /* 首次推送：两条都未关联 record_id → 全部走新增，并回填 record_id */
  await sync.pushRecords(p2.records, p2.planIds);
  check(pushedCalls.length === 1 && pushedCalls[0].length === 2, '首次推送两条都走 add_records');
  check(updatedCalls.length === 0, '首次推送没有走更新');
  const mapped = sync.state().recordIds;
  check(!!mapped['a1'] && !!mapped['a2'], '新增返回的 record_id 按 planId 回填映射');

  /* 预览：内容与指纹一致 → 全部跳过，不再整周重写 */
  const p4 = await sync.preview([DAY, DAY2], { data: data2 });
  check(p4.added === 0 && p4.updated === 0 && p4.unchanged === 2 && p4.records.length === 0,
    '内容没变时二次预览全部跳过');
  check(p4.fresh === 0, 'fresh（新建数）归零');

  /* 只改一条（改工作内容）→ 只有它进更新列表 */
  const data4 = JSON.parse(JSON.stringify(data2));
  data4.plans[0].title = '## 已完成盘点（补录）';
  const p5 = await sync.preview([DAY, DAY2], { data: data4 });
  check(p5.updated === 1 && p5.added === 0 && p5.unchanged === 1 &&
    p5.planIds.length === 1 && p5.planIds[0] === 'a1', '只改一条时仅该条标注更新，另一条跳过');
  check(p5.changed.length === 1 && p5.changed[0].kind === 'update' && /补录/.test(p5.changed[0].title),
    '预览回报变更明细（日期 + 标题 + 新建/更新）');

  const out2 = await sync.pushRecords(p5.records, p5.planIds);
  check(updatedCalls.length === 1 && updatedCalls[0].length === 1, '增量推送只更新改动的那 1 条');
  check(pushedCalls.length === 1, '增量推送没有产生新的 add_records（无重复行）');
  check(out2.added === 0 && out2.updated === 1, '推送结果回报 0 新建 / 1 更新');
  check(updatedCalls[0][0].record_id === mapped['a1'], '更新带去正确的 record_id');
  check(!!sync.state().hashes['a1'] && !!sync.state().hashes['a2'], '推送成功后记下内容指纹');

  /* 推完这次，内容又一致了 → 再次预览全部跳过 */
  const p5b = await sync.preview([DAY, DAY2], { data: data4 });
  check(p5b.unchanged === 2 && p5b.records.length === 0, '更新后再次预览恢复为全部跳过');

  /* force：忽略指纹，全部按更新（企微表被手动改脏后重写用） */
  const pf = await sync.preview([DAY, DAY2], { data: data4, force: true });
  check(pf.updated === 2 && pf.added === 0 && pf.unchanged === 0, 'force 预览忽略指纹，全部按更新');

  /* 清标记：连 record_id 与指纹一起清，之后重建为新行 */
  const cleared = await sync.clearPushed();
  check(cleared.pushedCount === 0 && cleared.linkedCount === 0, '清除标记同时清空 record_id 映射');
  check(Object.keys(sync.state().recordIds).length === 0, '映射已清空');
  check(Object.keys(sync.state().hashes).length === 0, '清除标记同时清空内容指纹');
  const p6 = await sync.preview([DAY, DAY2], { data: data2 });
  check(p6.added === 2 && p6.updated === 0, '清除后再次预览全部标注为新建');

  /* 重新建行后 status 回报已关联数 */
  await sync.pushRecords(p6.records, p6.planIds);
  const s2 = await sync.status();
  check(s2.linkedCount === 2 && s2.pushedCount === 2, 'status 回报已关联与已推送条数');

  /* 真实读库路径：initSqlJs() 返回 Promise，preview 必须 await 后 new SQL.Database。
   * 注入含真实 SQLite bytes 的 store，确认不再抛 "SQLDatabase is not a constructor"。 */
  let realOk = false, realErr = '';
  try {
    const SQL = await require('../vendor/sql-asm.js')();
    const db = new SQL.Database();
    db.run('CREATE TABLE plans (id TEXT PRIMARY KEY, mirror TEXT, data TEXT NOT NULL)');
    const rp = { id: 'rp1', date: DAY, title: '真实库里的安排', status: 'done', createdAt: 1 };
    db.run('INSERT INTO plans VALUES (?,?,?)', [rp.id, '', JSON.stringify(rp)]);
    const bytes = Buffer.from(db.export()); db.close();
    const syncReal = createWecomSync({
      dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sync-real-')),
      store: { read: () => ({ bytes: bytes }) }, wecom: wecomStub, log: () => {}
    });
    const rp2 = await syncReal.preview([DAY, DAY2]);
    realOk = rp2.total === 1 && rp2.added === 1 && rp2.records.length === 1;
    syncReal.stop();
  } catch (e) { realErr = e.message; }
  check(realOk, 'preview 从真实 SQLite 快照读数据成功' + (realOk ? '' : '（' + realErr + '）'));

  /* 内置任务表：示例 JSON 里有「项目经理」列时，按人员档案姓名写入 */
  const mgrSchema = { fMgr: { title: '项目经理', type: 'user' } };
  const syncMgr = createWecomSync({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sync-mgr-')),
    store: storeStub,
    wecom: Object.assign({}, wecomStub, { get: () => ({ configured: true, hasSchema: true, schema: mgrSchema }) }),
    log: () => {}
  });
  const dataMgr = {
    projects: [{ id: 'p1', code: 'GF-001', name: '广发WAF', manager: '徐子君(Mangmang)', managerId: 'pe1' }],
    people: [{ id: 'pe1', name: '徐子君' }],
    logs: [],
    plans: [{ id: 'm1', projectId: 'p1', date: DAY, period: 'morning', title: '巡检', status: 'done' }]
  };
  const pm = await syncMgr.preview([DAY], { data: dataMgr });
  check(pm.records.length === 1 && Array.isArray(pm.records[0].values.fMgr) &&
    pm.records[0].values.fMgr[0] === '徐子君',
    '定时任务表项目经理写人员档案姓名：' + JSON.stringify(pm.records[0] && pm.records[0].values.fMgr));
  syncMgr.stop();

  /* 设置项 */
  const s = sync.setSettings({ enabled: true, time: '23:30', weekday: 0 });
  check(s.enabled === true && s.time === '23:30' && s.weekday === 0, '定时设置保存生效');
  check((await sync.status()).settings.enabled === true, 'status 回显定时设置');
  check(sync.nextRunAt().getTime() > Date.now(), '下次运行时间在未来');
  sync.setSettings({ enabled: false });
  check(sync.nextRunAt().getTime() === 0, '关闭后无下次运行时间');

  /* 实时推送：开关保存 + 自动推送范围（本周 + 上周，共 14 天） */
  const sa = sync.setSettings({ auto: true });
  check(sa.auto === true, '实时推送开关保存生效');
  check((await sync.status()).settings.auto === true, 'status 回显实时推送开关');
  const ak = sync.autoWeekKeys();
  const today = new Date();
  check(ak.length === 14 && ak.indexOf(toKeyLocal(today)) >= 0, '自动推送范围覆盖今天（本周 + 上周 14 天）');
  sync.setSettings({ auto: false });
  check((await sync.status()).settings.auto === false, '可以关闭实时推送');

  /* runWeekly 未配置时报错不崩 */
  sync.stop();
  console.log('\n企业微信每周同步：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
