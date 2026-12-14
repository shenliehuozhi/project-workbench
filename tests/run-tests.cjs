/* 项目工作台 · 单元测试（Node 直接运行：node tests/run-tests.cjs）
 *
 * 覆盖七个可独立测试的模块：
 *   1. settlelogic.js —— 结算 / 时段工时 / 复核状态机（纯逻辑）
 *   2. licparse.js   —— License 文件解析（NSFL 容器 + 明文兜底）
 *   3. credvault.js  —— 凭据加密（PBKDF2 + AES-GCM 往返与口令校验）
 *   4. backupcenter.js —— 备份中心（浏览器 API 相关的纯逻辑部分）
 *   5. reportgen.js  —— 工单 / 割接 / 验收 Markdown 报告模板
 *   6. templatelogic.js —— 交付模板解析与按开始日期生成安排
 *   7. opslogic.js   —— 外部支持单统计与支持月报
 *   8. docexport.js  —— 报告落地：Markdown 解析 / A4 预览 HTML / .docx 打包
 *   9. holidays.js   —— 法定节假日 / 调休判断（数据取自 holiday-cn）
 *  10. searchlogic.js —— 全局搜索匹配与实体分桶（纯逻辑）
 *  11. timelinelogic.js —— 项目时间线聚合（纯逻辑）
 *  12. assetbatch.js —— 资产批量录入：证书/手工行归并与去重（纯逻辑）
 *
 * 说明：
 *   - NSFL 容器按文件格式规范现场构造（校验和折叠顺序、key/iv 派生都与
 *     licparse.js 内部一致），再用 LicParse.parseBytes 解回明文。
 *   - 明文 XML 的 <license> 结构提取依赖浏览器 DOMParser，Node 里不覆盖，
 *     由浏览器端到端验证补上。
 *   - BackupCenter 的目录选择 / 句柄持久化依赖浏览器 API，Node 里只覆盖
 *     状态机与无句柄路径，目录读写由浏览器端到端验证补上。
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const nodeCrypto = require('crypto');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SettleCore = require(path.join(ROOT, 'settlelogic.js'));
const { LicParse } = require(path.join(ROOT, 'licparse.js'));
const CredVault = require(path.join(ROOT, 'credvault.js'));
const BackupCenter = require(path.join(ROOT, 'backupcenter.js'));
const HubLogic = require(path.join(ROOT, 'hublogic.js'));
const SearchLogic = require(path.join(ROOT, 'searchlogic.js'));
const TimelineLogic = require(path.join(ROOT, 'timelinelogic.js'));
const TemplateLogic = require(path.join(ROOT, 'templatelogic.js'));
const OpsLogic = require(path.join(ROOT, 'opslogic.js'));
const MD = require(path.join(ROOT, 'md.js'));
const zlib = require('zlib');
const Xlsx = require(path.join(ROOT, 'xlsx.js'));
const ProjectImport = require(path.join(ROOT, 'projectimport.js'));
const PlanImport = require(path.join(ROOT, 'planimport.js'));
const AssetImport = require(path.join(ROOT, 'assetimport.js'));
const AssetBatch = require(path.join(ROOT, 'assetbatch.js'));
const KnLogic = require(path.join(ROOT, 'knlogic.js'));
const { planSync } = require(path.join(ROOT, 'server', 'knmdplan.js'));

let pass = 0, fail = 0;
const group = name => console.log('\n== ' + name + ' ==');
const pending = [];
function t(name, fn) {
  const done = (ok, e) => {
    if (ok) { pass += 1; console.log('  PASS  ' + name); }
    else { fail += 1; console.log('  FAIL  ' + name + '\n        ' + (e && e.message)); }
  };
  let r;
  try { r = fn(); } catch (e) { done(false, e); return; }
  if (r && typeof r.then === 'function') pending.push(r.then(() => done(true)).catch(e => done(false, e)));
  else done(true);
}

/* ================= SettleCore ================= */
group('SettleCore · 时段工时槽');
function fixture() {
  return {
    projects: [
      { id: 'p1', name: '防火墙割接', code: 'FW-01', manager: '陈磊', managerId: 'pe1' },
      { id: 'p2', name: '无在职经理项目', manager: '王五', managerId: 'peX' }
    ],
    people: [{ id: 'pe1', name: '陈磊' }],
    batches: [
      { id: 'b1', month: '2026-11', managerId: 'pe1', status: 'sent', createdAt: 100 },
      { id: 'b2', month: '2026-11', managerId: 'pe1', status: 'dispatched', createdAt: 200 }
    ],
    plans: [
      { id: 'pl1', date: '2026-11-10', period: 'morning', projectId: 'p1', title: '割接前检查', hours: 0, checkin: 'yes', dispatch: '', batchId: 'b1', confirmedAt: null },
      { id: 'pl2', date: '2026-11-10', period: 'morning', projectId: 'p1', title: '策略备份', hours: 0, checkin: 'yes', dispatch: '', batchId: 'b1', confirmedAt: 123 },
      { id: 'pl3', date: '2026-11-11', period: 'allday', projectId: 'p1', title: '割接实施', hours: 0, checkin: '', dispatch: '', batchId: '', confirmedAt: null },
      { id: 'pl4', date: '2026-11-11', period: 'allday', projectId: 'p2', title: '补充验收', hours: 0, checkin: 'no', dispatch: 'no', batchId: '', confirmedAt: null }
    ],
    slots: [], logs: [], events: []
  };
}

t('slotKey：日期 + 时段拼键，未知时段回退全天', () => {
  assert.strictEqual(SettleCore.slotKey({ date: '2026-11-10', period: 'morning' }), '2026-11-10@morning');
  assert.strictEqual(SettleCore.slotKey({ date: '2026-11-10', period: 'xx' }), '2026-11-10@allday');
  assert.strictEqual(SettleCore.slotKey(null), '@allday');
});

t('setSlotHours：写入槽位并同步同段安排、作废确认', () => {
  const d = fixture();
  const p1 = d.plans[0], p2 = d.plans[1];
  const r = SettleCore.setSlotHours(d, p1, 4);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.v, 4);
  assert.strictEqual(r.peerCount, 2);
  assert.strictEqual(SettleCore.slotHours(d, p1), 4);
  assert.strictEqual(SettleCore.slotHours(d, p2), 4);
  assert.strictEqual(p2.hours, 4);
  assert.strictEqual(p2.confirmedAt, null, '同段工时变化会作废已确认的复核');
  assert.strictEqual(d.slots.length, 1);
  // 同值再写一遍不算变化
  const r2 = SettleCore.setSlotHours(d, p1, 4);
  assert.strictEqual(r2.changed, false);
});

t('setSlotHours：写 0 清掉槽位', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  SettleCore.setSlotHours(d, d.plans[0], 0);
  assert.strictEqual(SettleCore.slotHours(d, d.plans[0]), 0);
  assert.strictEqual(d.slots.length, 0);
  assert.strictEqual(d.plans[1].hours, 0);
});

t('setSlotHours：上限 24 小时', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 99);
  assert.strictEqual(SettleCore.slotHours(d, d.plans[0]), 24);
});

t('slotPlans / isSlotLeader：同段第一条是填写位', () => {
  const d = fixture();
  const list = SettleCore.slotPlans(d, d.plans[0]);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(SettleCore.isSlotLeader(list, d.plans[0]), true);
  assert.strictEqual(SettleCore.isSlotLeader(list, d.plans[1]), false);
});

t('slotFillStats：按时段去重统计', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  const st = SettleCore.slotFillStats(d, d.plans.slice(0, 3));
  assert.strictEqual(st.total, 2);
  assert.strictEqual(st.filled, 1);
});

t('dropEmptySlots：清掉没有安排引用的孤立槽位', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  d.slots.push({ id: '2020-01-01@morning', date: '2020-01-01', period: 'morning', hours: 8 });
  SettleCore.dropEmptySlots(d);
  assert.strictEqual(d.slots.length, 1);
  assert.strictEqual(d.slots[0].id, '2026-11-10@morning');
});

t('syncHoursMirror：槽位是权威，plan.hours 跟着走', () => {
  const d = fixture();
  d.plans[3].hours = 6;   // 旧数据：只有镜像没有槽位 → 补槽位
  SettleCore.syncHoursMirror(d);
  assert.strictEqual(SettleCore.slotHours(d, d.plans[3]), 6);
  const s = d.slots.find(x => x.id === '2026-11-11@allday');
  assert.ok(s, '从镜像补出槽位');
  assert.strictEqual(d.plans[3].hours, 6);
  // 同段排在更前面的安排首遍不会被回填，下一次同步时按槽位补正（自愈）
  SettleCore.syncHoursMirror(d);
  assert.strictEqual(d.plans[2].hours, 6);
});

t('hoursOf：未填按时段估算，已填用实际值', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.hoursOf(d, d.plans[0]), 4);   // 上午
  assert.strictEqual(SettleCore.hoursOf(d, d.plans[2]), 8);   // 全天
  assert.strictEqual(SettleCore.hoursOf(d, { period: 'evening' }), 4);   // 晚上同样 4h
  assert.strictEqual(SettleCore.hoursOf(d, { period: 'xx' }), 8);
  SettleCore.setSlotHours(d, d.plans[0], 2.5);
  assert.strictEqual(SettleCore.hoursOf(d, d.plans[0]), 2.5);
});

group('SettleCore · 请假');
t('isLeave / leaveTypeOf / leaveLabel：老数据（没有 kind）一律当正常工作', () => {
  assert.strictEqual(SettleCore.isLeave({}), false);
  assert.strictEqual(SettleCore.isLeave(null), false);
  assert.strictEqual(SettleCore.isLeave({ kind: 'leave' }), true);
  assert.strictEqual(SettleCore.leaveTypeOf({ kind: 'leave', leaveType: 'annual' }), 'annual');
  assert.strictEqual(SettleCore.leaveLabel({ kind: 'leave', leaveType: 'annual' }), '年假');
  assert.strictEqual(SettleCore.leaveLabel({ kind: 'leave', leaveType: '不存在的类型' }), '事假');
});

t('请假不进复核进度 / 结算工时 / 完成率，但照旧占时段', () => {
  const d = fixture();
  const leave = { id: 'lv1', kind: 'leave', leaveType: 'sick', date: '2026-11-12', period: 'allday', staffIds: ['pe1'], title: '病假' };
  d.plans.push(leave);
  SettleCore.setSlotHours(d, leave, 8);
  assert.strictEqual(SettleCore.hoursOf(d, leave), 8, '请假照样有工时（人不在，不等于没记录）');

  assert.strictEqual(SettleCore.reviewStats(d, d.plans).total, 4, '复核分母不含请假');
  const st = SettleCore.settleStats(d, d.plans);
  assert.strictEqual(st.total, 4, '结算分母不含请假');
  assert.strictEqual(st.hoursFilled, 0, '请假工时不算项目工时');
  assert.strictEqual(st.hoursShould, 12, '应填工时只算项目工作（11-10 上午 4h + 11-11 全天 8h），不含请假的 8h');
  assert.strictEqual(SettleCore.resultStats(d.plans).total, 4, '完成率分母不含请假');
});

t('leaveStats：按类型 / 按人汇总，工时按「日期 + 时段」去重', () => {
  const d = fixture();
  d.plans.push(
    { id: 'lv1', kind: 'leave', leaveType: 'annual', date: '2026-11-12', period: 'allday', staffIds: ['pe1'] },
    { id: 'lv2', kind: 'leave', leaveType: 'annual', date: '2026-11-12', period: 'allday', staffIds: ['pe1'] },
    { id: 'lv3', kind: 'leave', leaveType: 'sick', date: '2026-11-13', period: 'morning', staffIds: ['pe1'] }
  );
  const s = SettleCore.leaveStats(d, d.plans);
  assert.strictEqual(s.total, 3);
  assert.strictEqual(s.byType.annual, 2);
  assert.strictEqual(s.byType.sick, 1);
  assert.strictEqual(s.byPerson.pe1, 3);
  assert.strictEqual(s.slots, 2, '同一段两条请假只算一个时段');
  assert.strictEqual(s.hours, 12, '全天 8h + 上午 4h');
  assert.strictEqual(s.dayCount, 2);
  assert.deepStrictEqual(SettleCore.workOnly(d.plans).map(p => p.id), ['pl1', 'pl2', 'pl3', 'pl4']);
});

t('leaveStats：一条请假挂两个人，两个人各算一次（按人汇总的口径）', () => {
  const d = fixture();
  d.people.push({ id: 'pe2', name: '张伟' });
  d.plans.push(
    { id: 'lv1', kind: 'leave', leaveType: 'annual', date: '2026-11-12', period: 'allday', staffIds: ['pe1', 'pe2'] },
    { id: 'lv2', kind: 'leave', leaveType: 'personal', date: '2026-11-13', period: 'morning', staffIds: ['pe2'] }
  );
  const s = SettleCore.leaveStats(d, d.plans);
  assert.strictEqual(s.byPerson.pe1, 1);
  assert.strictEqual(s.byPerson.pe2, 2, '两人同一条请假，两个人都各记一次');
  assert.strictEqual(s.hours, 12, '整体工时仍按「日期 + 时段」去重：全天 8h + 上午 4h');
  // 请假视图按人分组后，每人看到的是自己的小时数
  const per = id => SettleCore.leaveStats(d, d.plans.filter(p => (p.staffIds || []).indexOf(id) >= 0));
  assert.strictEqual(per('pe1').hours, 8);
  assert.strictEqual(per('pe2').hours, 12);
  assert.strictEqual(per('pe2').byType.personal, 1);
});

t('请假条确认：默认待确认，leaveStats 分四档并数出待补', () => {
  assert.strictEqual(SettleCore.LEAVE_SLIP.none, '无需提交');
  assert.strictEqual(SettleCore.leaveSlipStateOf({ kind: 'leave' }), 'pending', '不预设已提交，也不预设未提交');
  assert.strictEqual(SettleCore.leaveSlipStateOf({ kind: 'leave', leaveRv: 'yes' }), 'yes');
  assert.strictEqual(SettleCore.leaveSlipStateOf({ kind: 'leave', leaveRv: 'no' }), 'no');
  assert.strictEqual(SettleCore.leaveSlipStateOf({ kind: 'leave', leaveRv: 'none' }), 'none');
  assert.strictEqual(SettleCore.leaveSlipStateOf({ kind: 'leave', leaveRv: '乱填' }), 'pending');
  const d = fixture();
  d.plans.push(
    { id: 'lv1', kind: 'leave', leaveType: 'annual', date: '2026-11-12', period: 'allday', staffIds: ['pe1'], leaveRv: 'yes' },
    { id: 'lv2', kind: 'leave', leaveType: 'sick', date: '2026-11-13', period: 'morning', staffIds: ['pe1'], leaveRv: 'no' },
    { id: 'lv3', kind: 'leave', leaveType: 'personal', date: '2026-11-14', period: 'morning', staffIds: ['pe1'] }
  );
  const s = SettleCore.leaveStats(d, d.plans);
  assert.deepStrictEqual(s.bySlip, { yes: 1, no: 1, none: 0, pending: 1 });
  assert.strictEqual(s.slipTodo, 2, '未提交 + 待确认都算待补');
  assert.strictEqual(s.slipDone, 1, '已提交 / 无需提交算已确认');
});

group('SettleCore · 加班');
t('isOt / otKindOf / otLabel / OT_APPLY：没标的算普通安排，档位非法回退工作日', () => {
  assert.strictEqual(SettleCore.isOt({}), false);
  assert.strictEqual(SettleCore.isOt(null), false);
  assert.strictEqual(SettleCore.isOt({ ot: true }), true);
  assert.strictEqual(SettleCore.otKindOf({ ot: true, otKind: 'holiday' }), 'holiday');
  assert.strictEqual(SettleCore.otKindOf({ ot: true, otKind: '不存在的档位' }), 'workday');
  assert.strictEqual(SettleCore.otKindOf({ ot: true }), 'workday');
  assert.strictEqual(SettleCore.otLabel({ ot: true, otKind: 'restday' }), '休息日加班');
  assert.strictEqual(SettleCore.OT_APPLY.none, '无需申请');
});

t('otApplyStateOf：默认「待确认」，读 otRv 的 yes / no / none', () => {
  assert.strictEqual(SettleCore.otApplyStateOf({ ot: true }), 'pending', '不预设已申请，也不预设未申请');
  assert.strictEqual(SettleCore.otApplyStateOf({ ot: true, otRv: 'yes' }), 'yes');
  assert.strictEqual(SettleCore.otApplyStateOf({ ot: true, otRv: 'no' }), 'no');
  assert.strictEqual(SettleCore.otApplyStateOf({ ot: true, otRv: 'none' }), 'none');
  assert.strictEqual(SettleCore.otApplyStateOf({ ot: true, otRv: '乱填' }), 'pending');
});

t('reviewKeysOf：复核恒三项，加班不在复核里；rvOk 认「无需申请」但双参调用不串项', () => {
  assert.deepStrictEqual(SettleCore.reviewKeysOf({}), ['dispatch', 'checkin', 'hours']);
  assert.deepStrictEqual(SettleCore.reviewKeysOf({ ot: true }), ['dispatch', 'checkin', 'hours'], '加班申请在考勤记录确认');
  assert.strictEqual(SettleCore.rvOk('ot', 'yes'), true);
  assert.strictEqual(SettleCore.rvOk('ot', 'none'), true, '「无需申请」也算过了这一项');
  assert.strictEqual(SettleCore.rvOk('ot', 'pending'), false);
  assert.strictEqual(SettleCore.rvOk('ot', 'no'), false);
  assert.strictEqual(SettleCore.rvOk('checkin', 'none'), false, '别的项不吃「无需申请」');
  assert.strictEqual(SettleCore.rvOk('yes'), true, '老的单参调用照样能用');
  assert.strictEqual(SettleCore.rvOk('no'), false);
});

t('reviewStateOf / confirmMissing：加班项只是提醒，不参与签字判定', () => {
  const d = fixture();
  const ot = { id: 'ot1', date: '2026-11-28', period: 'evening', projectId: 'p1', title: '夜间割接',
    checkin: 'yes', dispatch: 'yes', ot: true, otKind: 'restday' };
  d.plans.push(ot);
  SettleCore.setSlotHours(d, ot, 4);
  ot.hoursRv = 'yes';   // 工时已由复核人核对过（填预计耗时本身不算）
  assert.strictEqual(SettleCore.reviewStateOf(d, ot, 'ot'), 'pending', '不替人填「已申请」，留着提醒');
  assert.deepStrictEqual(SettleCore.confirmMissing(d, ot), [], '待确认不算缺口');
  assert.strictEqual(SettleCore.reviewComplete(d, ot), true, '三项齐就能签');
  ot.otRv = 'no';
  assert.deepStrictEqual(SettleCore.confirmMissing(d, ot), [], '选「未申请」也只是提醒，照样能签');
  assert.strictEqual(SettleCore.otApplyStateOf(ot), 'no', '但结论要记下来进台账');
  assert.strictEqual(SettleCore.reviewInitial(d, ot), false, '三项已填过，不算全初始');
});

t('otStats：工时按「日期 + 时段」去重，人数按人，没指派单记一笔', () => {
  const d = fixture();
  d.people.push({ id: 'pe2', name: '张伟' });
  d.plans.push(
    { id: 'ot1', date: '2026-11-28', period: 'evening', projectId: 'p1', title: '夜间割接', staffIds: ['pe1'], ot: true, otKind: 'restday', otRv: 'yes' },
    { id: 'ot2', date: '2026-11-28', period: 'evening', projectId: 'p1', title: '夜间割接（同段第二人）', staffIds: ['pe2'], ot: true, otKind: 'restday', otRv: 'no' },
    { id: 'ot3', date: '2026-11-24', period: 'evening', projectId: 'p1', title: '核心库升级', staffIds: [], ot: true }
  );
  const s = SettleCore.otStats(d, d.plans);
  assert.strictEqual(s.total, 3);
  assert.strictEqual(s.slots, 2, '同一天同一时段两条只算一个时段');
  assert.strictEqual(s.hours, 8, '晚上 4h + 晚上 4h，同段不重复计');
  assert.strictEqual(s.byKind.restday, 2);
  assert.strictEqual(s.byKind.workday, 1, '没填档位按工作日');
  assert.strictEqual(s.byPerson.pe1, 1);
  assert.strictEqual(s.byPerson.pe2, 1);
  assert.strictEqual(s.noStaff, 1, '没指派人员的单独记一笔，别让「加班人数」凭空变 0');
  assert.strictEqual(s.appliedTotal, 1);
  assert.strictEqual(s.unapplied, 1);
  assert.strictEqual(s.needConfirm, 1, '没填结论的算待确认');
  assert.strictEqual(s.dayCount, 2);
  assert.strictEqual(SettleCore.otStats(d, d.plans.filter(p => !SettleCore.isOt(p))).total, 0, '普通安排不进加班台账');
});

t('reviewStats：加班单独一档，分母只算加班安排，不稀释整体完成率', () => {
  const d = fixture();
  d.plans.push(
    { id: 'ot1', date: '2026-11-28', period: 'evening', projectId: 'p1', title: '夜间割接', checkin: 'yes', dispatch: 'yes', ot: true, otKind: 'restday', otRv: 'yes' },
    { id: 'ot2', date: '2026-11-24', period: 'evening', projectId: 'p1', title: '核心库升级', checkin: 'no', dispatch: 'no', ot: true, otRv: 'no' }
  );
  const st = SettleCore.reviewStats(d, d.plans);
  assert.strictEqual(st.total, 6, '整体分母 = 4 条普通 + 2 条加班');
  assert.strictEqual(st.ot.total, 2, '加班这一档只看这 2 条');
  assert.strictEqual(st.ot.yes, 1);
  assert.strictEqual(st.ot.no, 1);
  assert.strictEqual(st.ot.unapplied, 1);
  assert.strictEqual(st.ot.rate, 50, '已申请 1 / 2 = 50%');
});

group('SettleCore · 复核状态机');
t('reviewOf / checkinOk：只有「已」算打卡，老数据 na 并入已', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.reviewOf(d.plans[0], 'checkin'), 'yes');
  assert.strictEqual(SettleCore.checkinOk(d.plans[0]), true);
  assert.strictEqual(SettleCore.checkinOk({ checkin: 'na' }), true, '老数据「不适用」并入已');
  assert.strictEqual(SettleCore.checkinOk(d.plans[2]), false, '空值 = 未打卡');
  assert.strictEqual(SettleCore.checkinOk(d.plans[3]), false);
  assert.strictEqual(SettleCore.reviewOf({ checkin: 'junk' }, 'checkin'), 'auto', '非法值交回自动推断');
});

t('planStage / dispatchOk：批次状态映射', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.planStage(d, d.plans[0]), 'applied');   // sent
  assert.strictEqual(SettleCore.dispatchOk(d, d.plans[0]), true);
  const d2 = fixture();
  d2.plans[0].batchId = 'b2';
  assert.strictEqual(SettleCore.planStage(d2, d2.plans[0]), 'dispatched');
  assert.strictEqual(SettleCore.planStage(d, d.plans[2]), 'none');      // 无批次
  assert.strictEqual(SettleCore.dispatchOk(d, d.plans[2]), false);
  assert.strictEqual(SettleCore.dispatchOk(d, d.plans[3]), false, '未派单就是未派单，不再有免检');
  // 人工标已派单也算过（不需要批次）
  assert.strictEqual(SettleCore.dispatchOk(d, { id: 'px', dispatchRv: 'yes' }), true);
});

t('派单结论与批次流程解耦：一键确认后无批次也算已派单', () => {
  const d = fixture();
  const p = d.plans[2];                              // 无批次的工作
  assert.strictEqual(p.batchId, '');
  p.dispatchRv = 'yes'; p.dispatch = 'yes';          // 模拟一键确认 / 手选「已派单」
  assert.strictEqual(SettleCore.planStage(d, p), 'none', '批次流程仍是未申请，不能拿它当结论');
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'dispatch'), 'yes', '派单结论是已派单');
  assert.strictEqual(SettleCore.dispatchOk(d, p), true);
  const st = SettleCore.settleStats(d, [p]);
  assert.strictEqual(st.miss.dispatch, 0, '汇总里不该再算「待申请」');
  assert.strictEqual(SettleCore.dispatchOk(d, { id: 'py', dispatchRv: 'unapplied' }), false, '未申请仍是未满足');
});

t('reviewInitial：三项结论全初始、没进批次就可一键设为已（预计耗时不影响）', () => {
  const d = fixture();
  const p = { id: 'pi', date: '2026-11-12', period: 'morning', projectId: 'p1', title: '新安排',
    hours: 0, checkin: 'pending', dispatchRv: 'unapplied', hoursRv: 'no', confirmedAt: null, batchId: '' };
  d.plans.push(p);
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'dispatch'), 'unapplied');
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'checkin'), 'pending');
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'hours'), 'no');
  assert.strictEqual(SettleCore.reviewInitial(d, p), true, '三项全初始 → 可以一键设为已');
  p.checkin = 'yes';
  assert.strictEqual(SettleCore.reviewInitial(d, p), false, '动过打卡就不算初始行');
  p.checkin = 'pending'; p.dispatchRv = 'no';
  assert.strictEqual(SettleCore.reviewInitial(d, p), false, '切到「未派单」也算动过');
  p.dispatchRv = 'unapplied';
  SettleCore.setSlotHours(d, p, 4);
  assert.strictEqual(SettleCore.reviewInitial(d, p), true, '填了预计耗时但三项结论没动过，仍可一键设为已');
  assert.strictEqual(SettleCore.reviewInitial(d, null), false);
});

t('reviewStateOf：互斥状态，没表态时落回初始态（未申请 / 待确认）', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  d.plans[0].hoursRv = 'yes';   // 复核人核对过工时
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'checkin'), 'yes');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'yes');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'dispatch'), 'yes');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[3], 'dispatch'), 'no', '老字段 dispatch=no 仍算明确未派单');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[2], 'dispatch'), 'unapplied', '没批次、没表态 → 未申请');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[2], 'checkin'), 'pending', '没表态 → 打卡待确认');
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[2], 'hours'), 'no');
});

t('reviewInitialOf / 额外状态：互斥单选，只有「已」算通过', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.reviewInitialOf('dispatch'), 'unapplied');
  assert.strictEqual(SettleCore.reviewInitialOf('checkin'), 'pending');
  assert.strictEqual(SettleCore.reviewInitialOf('hours'), 'no');
  assert.strictEqual(SettleCore.reviewInitialOf('unknown'), 'no');
  const p = d.plans[2];
  p.dispatchRv = 'unapplied'; p.checkin = 'pending'; p.hoursRv = 'no';
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'dispatch'), 'unapplied');
  assert.strictEqual(SettleCore.reviewStateOf(d, p, 'checkin'), 'pending');
  assert.strictEqual(SettleCore.reviewComplete(d, p), false, '未申请 / 待确认 都不是「已」');
  assert.deepStrictEqual(SettleCore.confirmMissing(d, p), ['dispatch', 'checkin', 'hours']);
  assert.strictEqual(SettleCore.reviewStats(d, [p]).bad, 1, '非「已」状态计入异常');
  // 一键全设「已」：三项齐，可自动确认
  p.dispatchRv = 'yes'; p.checkin = 'yes'; p.hoursRv = 'yes';
  assert.strictEqual(SettleCore.reviewComplete(d, p), true);
  assert.strictEqual(SettleCore.canConfirm(d, p), true);
  assert.deepStrictEqual(SettleCore.confirmMissing(d, p), []);
  assert.strictEqual(SettleCore.reviewStats(d, [p]).bad, 0);
});

t('额外状态不串项：派单只认未申请、打卡只认待确认', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.reviewOf({ checkin: 'unapplied' }, 'checkin'), 'auto', '打卡不认「未申请」');
  assert.strictEqual(SettleCore.reviewOf({ hoursRv: 'pending' }, 'hours'), 'auto', '工时不认「待确认」');
  assert.strictEqual(SettleCore.reviewOf({ dispatchRv: 'pending' }, 'dispatch'), 'auto', '派单不认「待确认」');
  assert.strictEqual(SettleCore.reviewStateOf(d, { checkin: 'unapplied' }, 'checkin'), 'pending');
});

t('reviewComplete / confirmMissing / canConfirm：缺项按 派单 → 打卡 → 工时 列出', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  d.plans[0].hoursRv = 'yes';
  assert.strictEqual(SettleCore.reviewComplete(d, d.plans[0]), true);
  assert.deepStrictEqual(SettleCore.confirmMissing(d, d.plans[0]), []);
  assert.strictEqual(SettleCore.canConfirm(d, d.plans[0]), true);
  assert.deepStrictEqual(SettleCore.confirmMissing(d, d.plans[2]),
    ['dispatch', 'checkin', 'hours']);
});

t('reviewStats：口径统计', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  SettleCore.setSlotHours(d, d.plans[2], 8);
  d.plans[0].hoursRv = 'yes'; d.plans[1].hoursRv = 'yes';   // morning 段核对过；allday 段只填了预计耗时，没核对
  // 写工时作废同段已确认的复核（见 setSlotHours 用例），此时没有人签过
  assert.strictEqual(SettleCore.reviewStats(d, d.plans).confirmed, 0);
  d.plans[1].confirmedAt = 123;   // 重新确认 pl2
  const st = SettleCore.reviewStats(d, d.plans);
  assert.strictEqual(st.total, 4);
  assert.strictEqual(st.checkin.yes, 2);   // pl1 pl2
  assert.strictEqual(st.checkin.no, 2);    // pl3 pl4
  assert.strictEqual(st.hours.yes, 2);     // 两条都经复核人核对过
  assert.strictEqual(st.dispatch.yes, 2);  // pl1 pl2 有批次
  assert.strictEqual(st.dispatch.no, 2);
  assert.strictEqual(st.complete, 2);      // pl1 pl2
  assert.strictEqual(st.confirmed, 1);     // 只有 pl2 签了
  assert.strictEqual(st.ready, 1);         // pl1 三项齐了等确认
  assert.strictEqual(st.pending, 3);
  assert.strictEqual(st.rate, 25);
  assert.strictEqual(st.bad, 2, '有「未」的行算未满足');   // pl3 pl4
});

t('工时是人工结论：填预计耗时不会自动算已填写', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);                 // 填的是「预计耗时」
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'no', '填了数字仍是未填写');
  d.plans[0].hoursRv = 'no';                                  // 人工标「未填写」
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'no');
  d.plans[0].hoursRv = '';                                    // 老数据空值 = 没表态
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'no', '空值也不按数字推断');
  d.plans[0].hoursRv = 'yes';                                 // 复核人核对后标已填写
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'yes');
  d.plans[0].hoursRv = 'auto';                                // 交回初始态
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[0], 'hours'), 'no');
  // 派单：批次已申请 → 推断已派单；人工标未派单则以人工为准
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[1], 'dispatch'), 'yes');
  d.plans[1].dispatchRv = 'no';
  assert.strictEqual(SettleCore.reviewStateOf(d, d.plans[1], 'dispatch'), 'no');
  assert.strictEqual(SettleCore.dispatchOk(d, d.plans[1]), false);
  d.plans[1].dispatchRv = 'auto';
  assert.strictEqual(SettleCore.dispatchOk(d, d.plans[1]), true);
});

t('三项里只要有一项「未」就不算自动齐', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  d.plans[0].hoursRv = 'yes';
  assert.strictEqual(SettleCore.canConfirm(d, d.plans[0]), true);
  d.plans[0].checkin = 'no';
  assert.strictEqual(SettleCore.canConfirm(d, d.plans[0]), false);
  assert.deepStrictEqual(SettleCore.confirmMissing(d, d.plans[0]), ['checkin']);
  d.plans[0].checkin = 'yes';
  d.plans[0].hoursRv = 'no';
  assert.strictEqual(SettleCore.canConfirm(d, d.plans[0]), false);
  assert.deepStrictEqual(SettleCore.settleOf(d, d.plans[0]).miss, ['hours']);
});

t('reviewLocked：已复核确认才锁定，撤销确认即解锁', () => {
  const d = fixture();
  const p = d.plans[0];
  assert.strictEqual(SettleCore.reviewLocked(p), false);
  assert.strictEqual(SettleCore.reviewLocked(null), false, '空对象不能抛异常');
  p.confirmedAt = 123;
  p.confirmMode = 'auto';
  assert.strictEqual(SettleCore.reviewLocked(p), true, '自动确认后三项锁定');
  p.confirmMode = 'manual';
  p.confirmMiss = ['checkin'];
  assert.strictEqual(SettleCore.reviewLocked(p), true, '带缺口的手动确认同样锁定');
  p.confirmedAt = null;
  assert.strictEqual(SettleCore.isConfirmed(p), false);
  assert.strictEqual(SettleCore.reviewLocked(p), false, '把复核状态改回未确认就解锁');
});

t('reviewLocked 只做只读判定，不改动三项结论', () => {
  const d = fixture();
  const p = d.plans[1];
  const keys = ['dispatch', 'checkin', 'hours'];
  const before = keys.map(k => SettleCore.reviewStateOf(d, p, k));
  p.confirmedAt = 999;
  assert.deepStrictEqual(keys.map(k => SettleCore.reviewStateOf(d, p, k)), before);
  assert.strictEqual(SettleCore.reviewLocked(p), true);
  p.confirmedAt = null;
  assert.deepStrictEqual(keys.map(k => SettleCore.reviewStateOf(d, p, k)), before);
});

group('SettleCore · 结算状态');
t('settleOf：五态与缺项', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);
  d.plans[0].hoursRv = 'yes';
  assert.deepStrictEqual(SettleCore.settleOf(d, d.plans[0]),
    { key: 'applied', miss: [], stage: 'applied' });
  const d2 = fixture();
  d2.plans[0].batchId = 'b2';
  SettleCore.setSlotHours(d2, d2.plans[0], 4);
  d2.plans[0].hoursRv = 'yes';
  assert.strictEqual(SettleCore.settleOf(d2, d2.plans[0]).key, 'settled');
  // 没有批次、但人工标了已派单 + 三项齐 → 可申请
  const d3 = fixture();
  d3.plans[3].checkin = 'yes';
  d3.plans[3].dispatchRv = 'yes';
  SettleCore.setSlotHours(d3, d3.plans[3], 8);
  d3.plans[3].hoursRv = 'yes';
  assert.deepStrictEqual(SettleCore.settleOf(d3, d3.plans[3]),
    { key: 'ready', miss: [], stage: 'none' });
  // 什么都缺 → 多项待补
  assert.strictEqual(SettleCore.settleOf(d, d.plans[2]).key, 'multi');
  assert.deepStrictEqual(SettleCore.settleOf(d, d.plans[2]).miss,
    ['dispatch', 'checkin', 'hours']);
  // 只缺工时
  const d4 = fixture();
  d4.plans[0].checkin = 'yes';
  SettleCore.setSlotHours(d4, d4.plans[0], 0);
  assert.strictEqual(SettleCore.settleOf(d4, d4.plans[0]).key, 'noHours');
  // 只缺打卡
  const d5 = fixture();
  SettleCore.setSlotHours(d5, d5.plans[0], 4);
  d5.plans[0].hoursRv = 'yes';
  d5.plans[0].checkin = 'no';
  assert.strictEqual(SettleCore.settleOf(d5, d5.plans[0]).key, 'noCheckin');
  // 只缺派单
  const d6 = fixture();
  SettleCore.setSlotHours(d6, d6.plans[0], 4);
  d6.plans[0].hoursRv = 'yes';
  d6.plans[0].batchId = '';
  d6.plans[0].dispatchRv = 'no';
  assert.strictEqual(SettleCore.settleOf(d6, d6.plans[0]).key, 'noDispatch');
});

t('settleStats：工时按时段去重、状态计数', () => {
  const d = fixture();
  SettleCore.setSlotHours(d, d.plans[0], 4);   // morning 槽 4h（pl1 pl2 共用）
  SettleCore.setSlotHours(d, d.plans[2], 8);   // allday 槽 8h（pl3 pl4 共用）
  d.plans[0].hoursRv = 'yes'; d.plans[1].hoursRv = 'yes';   // morning 段核对过；allday 段没核对
  const st = SettleCore.settleStats(d, d.plans);
  assert.strictEqual(st.total, 4);
  assert.strictEqual(st.applied, 2);   // pl1 pl2（sent 批次 + 三项齐）
  assert.strictEqual(st.ready, 0);     // 派单不再有免检，没批次就是未派单
  assert.strictEqual(st.multi, 2);     // pl3 pl4（缺派单 + 缺打卡）
  assert.strictEqual(st.slots, 2, '两个时段槽，同段多条只算一次');
  assert.strictEqual(st.hoursFilled, 12, '4h + 8h，不重复计');
  assert.strictEqual(st.hoursShould, 12, '4h + 8h 预估');
  assert.strictEqual(st.hoursAtRisk, 8, 'allday 槽首条未打卡，整段工时计风险');
  assert.strictEqual(st.hoursReady, 4, 'morning 槽首条已可申请');
  assert.strictEqual(st.hoursSettled, 0);
  assert.strictEqual(st.dispatchApplied, 2);
  assert.strictEqual(st.miss.dispatch, 2);
  assert.strictEqual(st.miss.checkin, 2);
  assert.strictEqual(st.miss.hours, 2, 'allday 段虽填了预计耗时，但没核对，两条都算缺工时结论');
  assert.strictEqual(st.rate, 50, '(ready+applied+settled)/total = 2/4');
});

group('SettleCore · 派单批次归集');
t('managerKeyOfPlan：在职人员用 id，否则退回姓名', () => {
  const d = fixture();
  assert.strictEqual(SettleCore.managerKeyOfPlan(d, d.plans[0]), 'pe1');
  assert.strictEqual(SettleCore.managerKeyOfPlan(d, d.plans[3]), 'n:王五');
  assert.strictEqual(SettleCore.managerKeyOfPlan(d, { projectId: 'pX' }), '__none');
});

t('batchesFor / activeBatchOf：按月份 + 经理筛选，新的在前', () => {
  const d = fixture();
  const list = SettleCore.batchesFor(d, '2026-11', 'pe1');
  assert.deepStrictEqual(list.map(b => b.id), ['b2', 'b1']);
  assert.strictEqual(SettleCore.activeBatchOf(d, '2026-11', 'pe1').id, 'b1', '已派单的不算活跃批次');
  assert.strictEqual(SettleCore.batchesFor(d, '2026-10', 'pe1').length, 0);
});

/* ================= LicParse ================= */
group('LicParse · 日期与明文兜底');
t('dateOf：三种常见写法', () => {
  assert.strictEqual(LicParse.dateOf('20271231'), '2027-12-31');
  assert.strictEqual(LicParse.dateOf('2027/12/31'), '2027-12-31');
  assert.strictEqual(LicParse.dateOf('2027-2-3'), '2027-02-03');
  assert.strictEqual(LicParse.dateOf('2027年12月31日'), '2027-12-31');
  assert.strictEqual(LicParse.dateOf('2027-13-01'), '', '非法月份返回空');
  assert.strictEqual(LicParse.dateOf(''), '');
});

t('parseBytes：空文件报错', async () => {
  const res = await LicParse.parseBytes(new Uint8Array(0), 'x.lic');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('文件为空') >= 0);
});

t('parseBytes：明文文本按关键字提取', async () => {
  const text = 'License for customer: 示例客户有限公司\nserial: SN-2026-001\nexpires 20271231\ncertificate id: LIC-ABC-9';
  const res = await LicParse.parseBytes(new TextEncoder().encode(text), 'demo.txt');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.fmt, 'TEXT');
  assert.strictEqual(res.fields.expireAt, '2027-12-31');
  assert.strictEqual(res.fields.serial, 'SN-2026-001');
  assert.strictEqual(res.fields.subject, '示例客户有限公司');
});

t('parseBytes：读不出任何授权字段时报错', async () => {
  const res = await LicParse.parseBytes(new TextEncoder().encode('hello world'), 'x.txt');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('没认出授权内容') >= 0);
});

t('toMeta：压成可落库结构', async () => {
  const text = 'serial: SN-M-1\nexpires 20271231\nlicensed to: 客户甲';
  const res = await LicParse.parseBytes(new TextEncoder().encode(text), 'm.txt');
  const meta = LicParse.toMeta(res);
  assert.strictEqual(meta.customer, '客户甲');
  assert.strictEqual(meta.subject, '客户甲');
  assert.strictEqual(meta.serial, 'SN-M-1');
  assert.strictEqual(meta.expireAt, '2027-12-31');
  assert.ok(typeof meta.parsedAt === 'number');
  assert.strictEqual(LicParse.toMeta({ ok: false }), null);
});

/* ---- NSFL 容器构造（与 licparse.js 内部格式一致） ---- */
function fold(order, start) {
  let a = (order[0] + order[1]) & 0xFF;
  let op = start;
  for (let i = 2; i < order.length; i++) {
    a = (op === 'x') ? (a ^ order[i]) : (a + order[i]);
    a &= 0xFF;
    op = (op === 'x') ? '+' : 'x';
  }
  return a;
}
function checksum4(d) {
  return Buffer.from([
    fold([d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7]], 'x'),
    fold([d[14], d[15], d[13], d[12], d[11], d[10], d[9], d[8]], 'x'),
    fold([d[16], d[23], d[17], d[22], d[18], d[21], d[19], d[20]], 'x'),
    fold([d[24], d[31], d[30], d[25], d[29], d[26], d[28], d[27]], 'x')
  ]);
}
function deriveKeyIvTest(r, s) {
  const c = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) {
    const x = r[i] ^ s[i];
    c[i] = (((x - 2) << 5) & 0xFF) | ((x + 0x9E) >> 3);
  }
  return [c.subarray(0, 16), c.subarray(16, 32)];
}
function buildNsfl(plain, mutate) {
  const r = Buffer.alloc(32, 0x11);
  const s = Buffer.alloc(32, 0x22);
  const kv = deriveKeyIvTest(r, s);
  const cipher = nodeCrypto.createCipheriv('aes-128-cbc', kv[0], kv[1]);
  const ct = Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]);
  const head = Buffer.alloc(0x10);
  head.write('NSFL', 0, 'ascii');
  head.writeUInt16LE(0x100, 4);
  head.writeUInt32LE(0x40 + ct.length, 8);
  const payload = Buffer.concat([r, s, ct]);
  const digest = nodeCrypto.createHash('sha256')
    .update(Buffer.concat([head.subarray(0, 12), payload])).digest();
  head.set(checksum4(digest), 12);
  const buf = Buffer.concat([head, payload]);
  if (mutate) mutate(buf);
  return buf;
}

group('LicParse · NSFL 容器');
t('parseBytes：标准容器解出明文并提取字段', async () => {
  const plain = 'License for customer NSFL客户有限公司\nserial: SN-NSFL-0001\nexpires 2028-06-30';
  const res = await LicParse.parseBytes(buildNsfl(plain), 'test.lic');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.fmt, 'NSFL');
  assert.strictEqual(res.fields.expireAt, '2028-06-30');
  assert.strictEqual(res.fields.serial, 'SN-NSFL-0001');
  assert.strictEqual(res.sign.state, 'unknown', '测试签名不在已知公钥清单');
  assert.ok(res.steps.some(s => s.ok === true && s.text.indexOf('校验') >= 0));
});

t('parseBytes：校验和被改动 → 拒绝', async () => {
  // b[7] 是保留字节：在头 12 字节内（参与校验和），但不碰魔数与版本号
  const res = await LicParse.parseBytes(buildNsfl('expires 20281231', b => { b[7] ^= 1; }), 'bad.lic');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('校验和') >= 0);
});

t('parseBytes：容器版本超预期 → 拒绝', async () => {
  const res = await LicParse.parseBytes(buildNsfl('expires 20281231', b => { b.writeUInt16LE(0x200, 4); }), 'bad.lic');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('版本号') >= 0);
});

t('parseBytes：文件被截断 → 长度不符拒绝', async () => {
  const full = buildNsfl('expires 20281231');
  const res = await LicParse.parseBytes(full.subarray(0, full.length - 1), 'trunc.lic');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('长度') >= 0 || res.error.indexOf('不完整') >= 0);
});

t('addKey：合法公钥入库、非法长度拒绝', () => {
  const hex = 'ab'.repeat(64);
  const before = LicParse.keys().length;
  assert.strictEqual(LicParse.addKey(hex, '测试公钥'), true);
  assert.strictEqual(LicParse.keys().length, before + 1);
  assert.strictEqual(LicParse.addKey('ab', '短公钥'), false);
});

/* ================= CredVault ================= */
group('CredVault · 凭据加密');

t('newVault + unlock：正确口令解开校验密文', async () => {
  const vault = await CredVault.newVault('workbench-pass-1');
  assert.strictEqual(vault.enabled, true);
  assert.ok(vault.salt && /^[A-Za-z0-9_-]+$/.test(vault.salt));
  assert.ok(vault.iter > 0);
  assert.ok(CredVault.isPayload(vault.check), 'check 是 enc:v1 格式的密文');
  const key = await CredVault.unlock('workbench-pass-1', vault);
  assert.ok(key, '正确口令返回密钥');
});

t('unlock：错误口令 → null', async () => {
  const vault = await CredVault.newVault('workbench-pass-1');
  const key = await CredVault.unlock('wrong-pass', vault);
  assert.strictEqual(key, null);
});

t('unlock：残缺保险库配置 → null', async () => {
  assert.strictEqual(await CredVault.unlock('x', null), null);
  assert.strictEqual(await CredVault.unlock('x', {}), null);
  assert.strictEqual(await CredVault.unlock('x', { enabled: true, salt: '', check: 'enc:v1:a:b' }), null);
});

t('encrypt/decrypt：往返一致，密文不含明文', async () => {
  const vault = await CredVault.newVault('pass-2026');
  const key = await CredVault.unlock('pass-2026', vault);
  const ct = await CredVault.encrypt(key, 'P@ssw0rd!设备口令');
  assert.ok(CredVault.isPayload(ct));
  assert.ok(ct.indexOf('P@ssw0rd') < 0, '密文里不能出现明文');
  const plain = await CredVault.decrypt(key, ct);
  assert.strictEqual(plain, 'P@ssw0rd!设备口令');
});

t('decrypt：篡改密文 / 非密文 → null，不抛错', async () => {
  const vault = await CredVault.newVault('pass-2026');
  const key = await CredVault.unlock('pass-2026', vault);
  const ct = await CredVault.encrypt(key, 'secret-value');
  const parts = ct.split(':');
  const last = parts[3].split('');
  last[0] = last[0] === 'A' ? 'B' : 'A';
  parts[3] = last.join('');
  assert.strictEqual(await CredVault.decrypt(key, parts.join(':')), null);
  assert.strictEqual(await CredVault.decrypt(key, 'plaintext'), null);
  assert.strictEqual(await CredVault.decrypt(key, ''), null);
  assert.strictEqual(await CredVault.decrypt(key, 'enc:v2:a:b'), null);
});

t('decrypt：别的口令派生的密钥解不开', async () => {
  const vaultA = await CredVault.newVault('pass-a-2026');
  const vaultB = await CredVault.newVault('pass-b-2026');
  const keyA = await CredVault.unlock('pass-a-2026', vaultA);
  const keyB = await CredVault.unlock('pass-b-2026', vaultB);
  const ct = await CredVault.encrypt(keyA, '跨界读取');
  assert.strictEqual(await CredVault.decrypt(keyB, ct), null);
  assert.strictEqual(await CredVault.decrypt(keyA, ct), '跨界读取');
});

t('newVault：每次盐不同，密文也不一样', async () => {
  const v1 = await CredVault.newVault('same-pass');
  const v2 = await CredVault.newVault('same-pass');
  assert.notStrictEqual(v1.salt, v2.salt);
  const k1 = await CredVault.unlock('same-pass', v1);
  const k2 = await CredVault.unlock('same-pass', v2);
  assert.notStrictEqual(await CredVault.encrypt(k1, 'x'), await CredVault.encrypt(k2, 'x'));
});

/* ================= BackupCenter ================= */
group('BackupCenter · 备份中心');

t('supported：Node 环境没有文件系统访问 API → false', () => {
  assert.strictEqual(BackupCenter.supported(), false);
});

t('状态机：初始未备份、未启用', () => {
  const st = BackupCenter.getState();
  assert.strictEqual(st.enabled, false);
  assert.strictEqual(st.lastBackupAt, 0);
  assert.strictEqual(BackupCenter.daysSince(), -1, '从未备份返回 -1');
  assert.strictEqual(BackupCenter.isActive(), false);
});

t('markBackedUp：记录时间后 daysSince 归零（无 localStorage 环境不抛错）', () => {
  BackupCenter.markBackedUp();
  assert.ok(BackupCenter.getState().lastBackupAt > 0);
  assert.strictEqual(BackupCenter.daysSince(), 0);
});

t('writeNow：没有目录句柄 → 明确报错，不碰浏览器 API', async () => {
  const res = await BackupCenter.writeNow(new Uint8Array([1, 2, 3]), 'test');
  assert.strictEqual(res.ok, false);
  assert.ok(res.error.indexOf('目录') >= 0);
});

t('start/runDue：未启用时不收集，旧 auto API 已删除', async () => {
  let collected = 0;
  BackupCenter.start(() => { collected++; return new Uint8Array([1]); });
  const result = await BackupCenter.runDue();
  assert.strictEqual(result.skipped, true);
  assert.strictEqual(collected, 0);
  assert.strictEqual(typeof BackupCenter.auto, 'undefined');
});

t('enable：不支持的环境直接报错，不吞掉', async () => {
  let msg = '';
  try { await BackupCenter.enable(); } catch (e) { msg = e.message; }
  assert.ok(msg.indexOf('不支持') >= 0 || msg.indexOf('Chrome') >= 0 || msg.indexOf('Edge') >= 0);
});

function backupHarness(options = {}) {
  const vm = require('vm');
  const shared = options.shared || {
    stored: options.state ? JSON.stringify(options.state) : null,
    records: new Map(), files: new Map(), directories: new Set(), lockTail: Promise.resolve()
  };
  const files = shared.files, events = [], timers = new Map(), removed = [];
  const stats = { writes: 0, reads: 0, entries: 0, locks: [] };
  let clock = options.now === undefined ? new Date(2026, 10, 14, 18).getTime() : options.now, timerId = 0;
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  // 仅模拟本模块所需的异步 IDB API；shared 可供重启和多标签用例复用。
  const database = {
    objectStoreNames: { contains: () => true }, createObjectStore: () => {}, close: () => {},
    transaction() {
      const tx = {};
      const request = action => {
        const req = {};
        setImmediate(() => {
          req.result = action();
          if (req.onsuccess) req.onsuccess({ target: req });
          if (tx.oncomplete) tx.oncomplete();
        });
        return req;
      };
      tx.objectStore = () => ({
        get: key => request(() => shared.records.get(key)),
        put: (value, key) => request(() => { shared.records.set(key, value); return key; }),
        delete: key => request(() => shared.records.delete(key))
      });
      return tx;
    }
  };
  const handle = {
    kind: 'directory', name: '测试内存目录',
    queryPermission: async () => options.denied ? 'denied' : 'granted',
    requestPermission: async () => { options.prompted = true; return 'denied'; },
    async *entries() {
      stats.entries++;
      if (options.failEntries) throw new Error('无法枚举目录');
      for (const name of files.keys()) yield [name, { kind: 'file', name }];
      for (const name of shared.directories) yield [name, { kind: 'directory', name }];
    },
    async removeEntry(name) {
      removed.push(name);
      if (options.failRemove) throw new Error('无法删除旧备份');
      assert.ok(!shared.directories.has(name), '不得删除目录');
      files.delete(name);
    },
    getFileHandle: async name => ({
      kind: 'file', name,
      createWritable: async () => {
        let bytes;
        return {
          write: async value => {
            stats.writes++;
            if (options.failWrite) throw new Error('磁盘已满');
            bytes = value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : value.slice();
          },
          close: async () => { files.set(name, bytes); },
          abort: async () => { options.aborted = true; }
        };
      },
      getFile: async () => {
        stats.reads++;
        const bytes = files.get(name);
        const readback = options.badRead ? bytes.map((value, index) => index === 0 ? value ^ 255 : value) : bytes;
        return new Blob([readback]);
      }
    })
  };
  const context = {
    module: { exports: {} }, Uint8Array, Blob, Date: ClockDate, Promise,
    crypto: require('node:crypto').webcrypto,
    window: { showDirectoryPicker: async () => handle },
    indexedDB: { open: () => {
      const req = { result: database };
      setImmediate(() => { if (req.onsuccess) req.onsuccess({ target: req }); });
      return req;
    } },
    localStorage: { getItem: () => shared.stored, setItem: (_, value) => { shared.stored = value; } },
    navigator: options.locks ? { locks: { request(name, opts, callback) {
      stats.locks.push(name);
      const run = shared.lockTail.then(() => (callback || opts)({ name }));
      shared.lockTail = run.catch(() => {});
      return run;
    } } } : {},
    document: { dispatchEvent: event => events.push(event) },
    CustomEvent: function (type, init) { this.type = type; this.detail = init.detail; },
    setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id)
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'backupcenter.js'), 'utf8'), context);
  return {
    center: context.module.exports, files, events, timers, removed, stats, shared, handle,
    now: () => clock, advance: ms => { clock += ms; }, setTime: value => { clock = new Date(value).getTime(); }
  };
}

function dailyBackupName(h, day) {
  return 'pwb_daily_' + h.center.getState().scheduleId + '_' + day + '.pwb.zip';
}

t('完整目录备份：手工写入读回校验，但不更新每日日期、不清理', async () => {
  const h = backupHarness();
  await h.center.enable();
  await h.center.configure({ time: '18:00', keep: 1 });
  const old = dailyBackupName(h, '20261101');
  h.files.set(old, new Uint8Array([9]));
  const day = h.center.getState().lastScheduledDay;
  const bytes = new Uint8Array([80, 75, 1, 2]);
  const result = await h.center.writeNow(async () => bytes, 'full');
  assert.strictEqual(result.ok, true);
  assert.ok(result.name.endsWith('.pwb.zip'));
  assert.deepStrictEqual(h.files.get(result.name), bytes);
  assert.strictEqual(h.stats.reads, 1);
  assert.strictEqual(h.center.getState().lastBackupAt, h.now());
  assert.strictEqual(h.center.getState().lastScheduledDay, day);
  assert.ok(h.files.has(old));
  assert.strictEqual(h.stats.entries, 0);
  h.center.start(() => bytes);
  assert.strictEqual((await h.center.runDue()).ok, true, '手工写入不占用当日定时份额');
});

t('完整目录备份：写入失败中止流且不标记成功', async () => {
  const options = { failWrite: true }, h = backupHarness(options);
  await h.center.enable();
  const result = await h.center.writeNow(new Uint8Array([1]), 'full');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(options.aborted, true);
  assert.strictEqual(h.center.getState().lastBackupAt, 0);
  assert.strictEqual(h.files.size, 0);
});

t('完整目录备份：读回不一致不得更新成功时间', async () => {
  const h = backupHarness({ badRead: true });
  await h.center.enable();
  const result = await h.center.writeNow(new Uint8Array([1, 2]), 'full');
  assert.strictEqual(result.ok, false);
  assert.match(result.error, /校验/);
  assert.strictEqual(h.center.getState().lastBackupAt, 0);
});

t('完整目录备份：收集缺件时不触碰已有备份文件', async () => {
  const h = backupHarness();
  await h.center.enable();
  const result = await h.center.writeNow(() => { throw new Error('缺少授权原文件'); }, 'full');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(h.files.size, 0);
  assert.strictEqual(h.center.daysSince(), -1);
});

t('完整备份提醒：旧SQLite备份时间不能冒充完整备份', async () => {
  const h = backupHarness({ state: { enabled: false, lastBackupAt: Date.now() } });
  await h.center.init();
  assert.strictEqual(h.center.daysSince(), -1);
});

t('每日备份：默认18:00/7份，start只注册lazy factory，检查间隔不超过60秒', async () => {
  const h = backupHarness();
  assert.strictEqual(h.center.getState().scheduleTime, '18:00');
  assert.strictEqual(h.center.getState().retentionCount, 7);
  await h.center.enable();
  assert.match(h.center.getState().scheduleId, /^[a-f0-9]{24}$/);
  let collected = 0;
  h.center.start(() => { collected++; return new Uint8Array([1]); });
  assert.strictEqual(collected, 0);
  assert.ok(h.timers.size > 0, '应安装调度检查');
  for (const timer of h.timers.values()) assert.ok(timer.delay >= 0 && timer.delay <= 60000);
  assert.strictEqual((await h.center.runDue()).ok, true);
  assert.strictEqual(collected, 1);
});

t('每日备份：时间点之前跳过，18:00写入，同日连续保存不重复，跨日再写', async () => {
  const h = backupHarness({ now: new Date(2026, 10, 14, 17, 59, 59).getTime() });
  await h.center.enable();
  let collected = 0;
  const source = () => { collected++; return new Uint8Array([80, 75, collected]); };
  h.center.start(source);
  assert.strictEqual((await h.center.runDue()).skipped, true);
  assert.strictEqual(collected, 0);
  h.advance(1000);
  const first = await h.center.runDue();
  assert.strictEqual(first.ok, true);
  assert.strictEqual(first.name, dailyBackupName(h, '20261114'));
  assert.strictEqual(h.center.getState().lastScheduledDay, '20261114');
  assert.strictEqual(h.center.getState().lastBackupAt, h.now());
  assert.strictEqual(h.stats.reads, 1);
  assert.ok(h.events.some(event => event.type === 'backup:done'));
  for (let i = 0; i < 4; i++) {
    h.center.start(source);
    assert.strictEqual((await h.center.runDue()).skipped, true);
  }
  h.setTime(new Date(2026, 10, 14, 23, 59));
  assert.strictEqual((await h.center.runDue()).skipped, true);
  h.setTime(new Date(2026, 10, 15, 17, 59, 59));
  assert.strictEqual((await h.center.runDue()).skipped, true);
  h.advance(1000);
  const second = await h.center.runDue();
  assert.strictEqual(second.ok, true);
  assert.strictEqual(second.name, dailyBackupName(h, '20261115'));
  assert.strictEqual(h.center.getState().lastScheduledDay, '20261115');
  assert.strictEqual(collected, 2);
  assert.strictEqual(h.files.size, 2);
});

t('每日备份：重启加载句柄及当天成功状态，不重复收集', async () => {
  const first = backupHarness();
  await first.center.enable();
  first.center.start(() => new Uint8Array([1]));
  assert.strictEqual((await first.center.runDue()).ok, true);
  const restored = backupHarness({ shared: first.shared, now: first.now() });
  await restored.center.init();
  assert.strictEqual(restored.center.isActive(), true);
  assert.strictEqual(restored.center.getState().scheduleId, first.center.getState().scheduleId);
  assert.strictEqual(restored.center.getState().lastScheduledDay, '20261114');
  let collected = 0;
  restored.center.start(() => { collected++; return new Uint8Array([2]); });
  assert.strictEqual((await restored.center.runDue()).skipped, true);
  assert.strictEqual(collected, 0);
  assert.strictEqual(restored.files.size, 1);
});

for (const failure of ['collect', 'write', 'readback']) {
  t('每日备份：' + failure + '失败不更新状态、不清理，30分钟后允许重试', async () => {
    const options = {}, h = backupHarness(options);
    await h.center.enable();
    await h.center.configure({ time: '18:00', keep: 1 });
    h.center.start(() => new Uint8Array([1, 2]));
    assert.strictEqual((await h.center.runDue()).ok, true);
    const before = { ...h.center.getState() }, old = dailyBackupName(h, '20261114');
    h.setTime(new Date(2026, 10, 15, 18));
    options.failWrite = failure === 'write'; options.badRead = failure === 'readback';
    let failCollect = failure === 'collect', collected = 0;
    h.center.start(() => {
      collected++;
      if (failCollect) throw new Error('缺少授权原文件');
      return new Uint8Array([3, 4]);
    });
    const entries = h.stats.entries;
    const failed = await h.center.runDue();
    assert.strictEqual(failed.ok, false);
    assert.strictEqual(h.center.getState().lastScheduledDay, before.lastScheduledDay);
    assert.strictEqual(h.center.getState().lastBackupAt, before.lastBackupAt);
    assert.strictEqual(h.stats.entries, entries);
    assert.strictEqual(h.removed.length, 0);
    assert.ok(h.files.has(old));
    assert.ok(h.events.some(event => event.type === 'backup:error'));
    if (failure === 'write') assert.strictEqual(options.aborted, true);
    options.failWrite = options.badRead = failCollect = false;
    assert.strictEqual((await h.center.runDue()).skipped, true);
    h.advance(30 * 60000 - 1);
    assert.strictEqual((await h.center.runDue()).skipped, true);
    assert.strictEqual(collected, 1);
    h.advance(1);
    assert.strictEqual((await h.center.runDue()).ok, true);
    assert.strictEqual(collected, 2);
    assert.strictEqual(h.center.getState().lastScheduledDay, '20261115');
    assert.strictEqual(h.center.getState().lastBackupAt, h.now());
    assert.ok(!h.files.has(old), '只有重试成功才清理');
  });
}

for (const keep of [7, 1]) {
  t('每日备份：保留最新' + keep + '份，只删除本任务严格有效日期文件', async () => {
    const h = backupHarness();
    await h.center.enable();
    for (const day of ['20261113', '20261101', '20261112', '20261102', '20261111', '20261103', '20261110', '20261104', '20261109']) {
      h.files.set(dailyBackupName(h, day), new Uint8Array([9]));
    }
    const id = h.center.getState().scheduleId;
    const otherId = (id[0] === 'a' ? 'b' : 'a') + id.slice(1);
    const untouched = [
      'full_20261101.pwb.zip', 'manual_20261101.pwb.zip',
      'pwb_daily_' + otherId + '_20261101.pwb.zip',
      ...['20260229', '20260431', '20261301', '20261100', '2026111', '2026-11-01', '00000000'].map(day => dailyBackupName(h, day)),
      dailyBackupName(h, '20261101') + '.tmp', 'prefix_' + dailyBackupName(h, '20261101')
    ];
    for (const name of untouched) h.files.set(name, new Uint8Array([8]));
    const directory = dailyBackupName(h, '20261001');
    h.shared.directories.add(directory);
    const count = h.files.size;
    const state = await h.center.configure({ time: '18:00', keep });
    assert.strictEqual(state.retentionCount, keep);
    assert.strictEqual(h.files.size, count, '修改设置不立即清理');
    assert.strictEqual(h.stats.entries, 0);
    h.center.start(() => new Uint8Array([1]));
    assert.strictEqual((await h.center.runDue()).ok, true);
    const expectedDays = ['20261101', '20261102', '20261103', '20261104', '20261109', '20261110', '20261111', '20261112', '20261113', '20261114'];
    assert.deepStrictEqual(h.removed.slice().sort(), expectedDays.slice(0, -keep).map(day => dailyBackupName(h, day)).sort());
    for (const day of expectedDays.slice(-keep)) assert.ok(h.files.has(dailyBackupName(h, day)));
    for (const name of untouched) assert.deepStrictEqual(h.files.get(name), new Uint8Array([8]), name + ' 不得修改');
    assert.ok(h.shared.directories.has(directory));
    assert.strictEqual(h.files.size, untouched.length + keep);
  });
}

for (const failure of ['failRemove', 'failEntries']) {
  t('每日备份：' + failure + '清理失败仍成功并警告，当天不重跑', async () => {
    const options = { [failure]: true }, h = backupHarness(options);
    await h.center.enable();
    await h.center.configure({ time: '18:00', keep: 1 });
    h.files.set(dailyBackupName(h, '20261101'), new Uint8Array([9]));
    h.center.start(() => new Uint8Array([1]));
    const result = await h.center.runDue();
    assert.strictEqual(result.ok, true);
    assert.ok(result.warning);
    assert.ok(h.events.some(event => event.type === 'backup:warning'));
    assert.strictEqual(h.center.getState().lastScheduledDay, '20261114');
    assert.strictEqual(h.center.getState().lastBackupAt, h.now());
    const entries = h.stats.entries;
    options[failure] = false;
    assert.strictEqual((await h.center.runDue()).skipped, true);
    assert.strictEqual(h.stats.entries, entries);
    assert.strictEqual(h.stats.writes, 1);
  });
}

t('每日备份：设置验证HH:mm与1..365整数，返回state并持久化', async () => {
  const h = backupHarness();
  await h.center.enable();
  for (const settings of [{ time: '00:00', keep: 1 }, { time: '23:59', keep: 365 }, { time: '18:00', keep: 7 }]) {
    const result = await h.center.configure(settings);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(h.center.getState())));
    assert.strictEqual(result.scheduleTime, settings.time);
    assert.strictEqual(result.retentionCount, settings.keep);
    assert.strictEqual(result.ok, undefined, 'configure成功返回state而非结果包装');
    const restored = backupHarness({ shared: h.shared });
    await restored.center.init();
    assert.strictEqual(restored.center.getState().scheduleTime, settings.time);
    assert.strictEqual(restored.center.getState().retentionCount, settings.keep);
  }
  const state = JSON.stringify(h.center.getState()), stored = h.shared.stored;
  for (const time of ['', '8:00', '18:0', '24:00', '23:60', '18:00:00', ' 18:00', '18:00\n', 1800, null]) {
    await assert.rejects(async () => h.center.configure({ time, keep: 7 }));
    assert.strictEqual(JSON.stringify(h.center.getState()), state);
    assert.strictEqual(h.shared.stored, stored);
  }
  for (const keep of [0, -1, 366, 1.5, '7', NaN, Infinity, null]) {
    await assert.rejects(async () => h.center.configure({ time: '18:00', keep }));
    assert.strictEqual(JSON.stringify(h.center.getState()), state);
    assert.strictEqual(h.shared.stored, stored);
  }
});

t('每日备份：权限失效禁用任务，不在后台弹授权框', async () => {
  const options = {}, h = backupHarness(options);
  await h.center.enable();
  options.denied = true;
  let collected = 0;
  h.center.start(() => { collected++; return new Uint8Array([1]); });
  const result = await h.center.runDue();
  assert.strictEqual(result.ok, false);
  assert.strictEqual(options.prompted, undefined);
  assert.strictEqual(collected, 0);
  assert.strictEqual(h.center.getState().enabled, false);
  assert.ok(h.events.some(event => event.type === 'backup:error'));
  assert.strictEqual(h.center.getState().lastBackupAt, 0);
  assert.strictEqual(h.files.size, 0);
  assert.strictEqual((await h.center.runDue()).skipped, true);
});

t('每日备份：暂停停止调度，恢复保留原factory，无需再次start', async () => {
  const h = backupHarness();
  await h.center.enable();
  let collected = 0;
  const source = () => { collected++; return new Uint8Array([1]); };
  h.center.start(source);
  await h.center.pause();
  h.center.start(source);
  assert.strictEqual(h.timers.size, 0);
  assert.strictEqual((await h.center.runDue()).skipped, true);
  assert.strictEqual(collected, 0);
  h.center.resume();
  assert.ok(h.timers.size > 0);
  assert.strictEqual((await h.center.runDue()).ok, true);
  assert.strictEqual(collected, 1);
});

t('每日备份：pause等待在途收集排空，draining不接受新的定时写入', async () => {
  const h = backupHarness();
  await h.center.enable();
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  h.center.start(async () => { entered(); await gate; return new Uint8Array([1]); });
  const running = h.center.runDue();
  await started;
  let paused = false;
  const draining = Promise.resolve(h.center.pause()).then(() => { paused = true; });
  await Promise.resolve();
  try {
    assert.strictEqual(paused, false);
    assert.strictEqual((await h.center.runDue()).skipped, true);
  } finally { release(); await running; await draining; }
  assert.strictEqual(h.timers.size, 0);
  assert.strictEqual((await h.center.runDue()).skipped, true);
});

t('每日备份：停用删除句柄但保留设置，重新选择目录重置当天状态', async () => {
  const h = backupHarness();
  await h.center.enable();
  await h.center.configure({ time: '00:00', keep: 3 });
  let collected = 0;
  const source = () => { collected++; return new Uint8Array([1]); };
  h.center.start(source);
  assert.strictEqual((await h.center.runDue()).ok, true);
  await h.center.disable();
  assert.strictEqual(h.center.getState().enabled, false);
  assert.ok(!h.center.getHandle());
  assert.strictEqual(h.shared.records.size, 0, '删除持久目录句柄');
  assert.strictEqual(h.center.getState().scheduleTime, '00:00');
  assert.strictEqual(h.center.getState().retentionCount, 3);
  assert.strictEqual(h.timers.size, 0);
  assert.strictEqual((await h.center.runDue()).skipped, true);
  assert.strictEqual(collected, 1);
  const restored = backupHarness({ shared: h.shared });
  await restored.center.init();
  assert.strictEqual(restored.center.isActive(), false);
  assert.ok(!restored.center.getHandle());
  assert.strictEqual(restored.center.getState().scheduleTime, '00:00');
  assert.strictEqual(restored.center.getState().retentionCount, 3);
  await restored.center.enable();
  assert.ok(!restored.center.getState().lastScheduledDay);
  restored.center.start(source);
  assert.strictEqual((await restored.center.runDue()).ok, true, '新目录当天可以备份');
  assert.strictEqual(collected, 2);
});

t('每日备份：执行前加载其他标签已保存的当天状态', async () => {
  const first = backupHarness();
  await first.center.enable();
  const second = backupHarness({ shared: first.shared });
  await second.center.init();
  let collected = 0;
  first.center.start(() => new Uint8Array([1]));
  second.center.start(() => { collected++; return new Uint8Array([2]); });
  assert.strictEqual((await first.center.runDue()).ok, true);
  assert.strictEqual((await second.center.runDue()).skipped, true);
  assert.strictEqual(collected, 0);
});

t('每日备份：多标签navigator.locks串行化，同日并发只写一份', async () => {
  const first = backupHarness({ locks: true });
  await first.center.enable();
  const second = backupHarness({ shared: first.shared, locks: true });
  await second.center.init();
  let collected = 0;
  const source = async () => { collected++; return new Uint8Array([1]); };
  first.center.start(source); second.center.start(source);
  const results = await Promise.all([first.center.runDue(), second.center.runDue()]);
  assert.strictEqual(results.filter(result => result.ok).length, 1);
  assert.strictEqual(results.filter(result => result.skipped).length, 1);
  assert.strictEqual(collected, 1);
  assert.ok(first.stats.locks.length > 0 && second.stats.locks.length > 0);
  assert.strictEqual(first.stats.locks[0], second.stats.locks[0]);
  assert.strictEqual(first.files.size, 1);
});

/* ================= ReportGen ================= */
const ReportGen = require(path.join(ROOT, 'reportgen.js'));
group('ReportGen · 报告模板');

const projectFixture = {
  name: '星海防火墙割接', code: 'XH-FW-2026', client: '星海供应链有限公司',
  manager: '陈磊', managerPhone: '13800000000', statusLabel: '进行中',
  startDate: '2026-11-01', dueDate: '2026-12-15'
};
const assetFixture = {
  sn: 'FW-SN-001', model: 'F1000-AI-55', brand: 'H3C', assetNo: 'XH-HW-001',
  location: '一号机房', ip: '10.20.1.1', swVersion: 'V7.1.064', sigVersion: 'IPS-2026.11.01',
  licType: '订阅制（三年）', svcLevel: '金牌 7×24×4', stageLabel: '实施中',
  acceptNo: 'YS-2026-001', acceptedAt: '2026-11-20',
  warrantyStart: '2026-11-20', warrantyEnd: '2029-11-19'
};

t('工单报告：抬头、跟进表、结论都带上', () => {
  const md = ReportGen.buildWorkOrder({
    now: Date.UTC(2026, 10, 14, 4, 0),
    project: { name: '星海防火墙割接', code: 'XH-FW-2026', client: '星海供应链有限公司', manager: '陈磊' },
    asset: { sn: 'FW-SN-001', model: 'F1000-AI-55' },
    issue: {
      title: '割接后策略未生效', kindLabel: '问题', date: '2026-11-14',
      statusLabel: '处理中', ownerLabel: '陈磊', detail: '业务侧访问不通',
      solution: '', updates: [
        { atText: '2026-11-14 10:05', statusLabel: '处理中', authorLabel: '陈磊', text: '抓包定位到策略未下发', next: '今晚补下发' }
      ]
    }
  });
  assert.ok(md.indexOf('# 工单报告 · 割接后策略未生效') === 0);
  assert.ok(md.indexOf('所属项目：星海防火墙割接（XH-FW-2026）') >= 0);
  assert.ok(md.indexOf('| 1 | 2026-11-14 10:05 | 处理中 | 陈磊 | 抓包定位到策略未下发 | 今晚补下发 |') >= 0);
  assert.ok(md.indexOf('尚未给出最终结论') >= 0);
});

t('割接报告：设备版本、风险与回退清单齐全', () => {
  const md = ReportGen.buildCutover({
    now: Date.UTC(2026, 10, 14, 4, 0),
    project: projectFixture,
    engineers: ['陈磊', '刘洋'],
    assets: [assetFixture],
    plans: [{ date: '2026-11-15', periodLabel: '晚上', title: '割接实施', staffLabel: '陈磊', statusLabel: '未开始' }],
    risks: [{ title: '业务侧未确认窗口', statusLabel: '等待中', ownerLabel: '陈磊' }]
  });
  assert.ok(md.indexOf('# 割接报告 · 星海防火墙割接') === 0);
  assert.ok(md.indexOf('| FW-SN-001 | F1000-AI-55 | H3C |') >= 0);
  assert.ok(md.indexOf('V7.1.064') >= 0 && md.indexOf('IPS-2026.11.01') >= 0);
  assert.ok(md.indexOf('订阅制（三年）') >= 0 && md.indexOf('金牌 7×24×4') >= 0);
  assert.ok(md.indexOf('业务侧未确认窗口') >= 0);
  assert.ok(md.indexOf('回退检查清单') >= 0);
  assert.ok(md.indexOf('实施人员：陈磊、刘洋') >= 0);
});

t('验收报告：交付清单、License、遗留问题、签字栏', () => {
  const md = ReportGen.buildAcceptance({
    now: Date.UTC(2026, 10, 14, 4, 0),
    project: projectFixture,
    acceptDate: '2026-11-30',
    assets: [assetFixture],
    licenses: [{ name: 'FW-license.lic', product: 'F1000', certId: 'C-001', expireAt: '2029-11-19' }],
    openLogs: [{ title: '策略未生效', kindLabel: '问题', statusLabel: '处理中', ownerLabel: '陈磊' }]
  });
  assert.ok(md.indexOf('# 验收报告 · 星海防火墙割接') === 0);
  assert.ok(md.indexOf('验收日期：2026-11-30') >= 0);
  assert.ok(md.indexOf('| FW-SN-001 | F1000-AI-55 | H3C | XH-HW-001 | 实施中 | YS-2026-001 |') >= 0);
  assert.ok(md.indexOf('| FW-license.lic | F1000 | C-001 | 2029-11-19 |') >= 0);
  assert.ok(md.indexOf('| 策略未生效 | 问题 | 处理中 | 陈磊 |') >= 0);
  assert.ok(md.indexOf('## 六、签字确认') >= 0);
});

t('Markdown 转义：标题与内容里的竖线不破坏表格', () => {
  const md = ReportGen.buildWorkOrder({
    now: 0,
    issue: { title: 'A|B 问题', statusLabel: '打开', updates: [{ atText: 't', text: 'x|y' }] }
  });
  assert.ok(md.indexOf('A|B') >= 0, '标题行保留原文');
  assert.ok(md.indexOf('x\\|y') >= 0, '表格内的竖线被转义');
});

t('空数据也能生成：给出明确的「无」而不是空白', () => {
  const md = ReportGen.buildCutover({ now: 0 });
  assert.ok(md.indexOf('（该项目下还没有登记设备）') >= 0);
  assert.ok(md.indexOf('（未关联工作安排') >= 0);
  assert.ok(md.indexOf('暂无登记的风险项') >= 0);
});

t('build 分发与未知类型', () => {
  assert.strictEqual(ReportGen.TYPES.workorder, '工单报告');
  assert.strictEqual(ReportGen.TYPES.cutover, '割接报告');
  assert.strictEqual(ReportGen.TYPES.acceptance, '验收报告');
  assert.ok(ReportGen.build('acceptance', { now: 0 }).indexOf('# 验收报告') === 0);
  assert.throws(() => ReportGen.build('unknown', {}), /未知报告类型/);
});

/* ================= 6. hublogic.js：附件分类 / 时间线 / 知识沉淀 ================= */
group('hublogic · 交付物与知识');

t('附件类型：按扩展名与 MIME 归类', () => {
  assert.strictEqual(HubLogic.attachKindOf('拓扑.png'), 'image');
  assert.strictEqual(HubLogic.attachKindOf('a.JPEG'), 'image');
  assert.strictEqual(HubLogic.attachKindOf('验收单.pdf'), 'pdf');
  assert.strictEqual(HubLogic.attachKindOf('方案.docx'), 'doc');
  assert.strictEqual(HubLogic.attachKindOf('资产台账.xlsx'), 'sheet');
  assert.strictEqual(HubLogic.attachKindOf('配置备份.cfg'), 'config');
  assert.strictEqual(HubLogic.attachKindOf('logs.txt'), 'config');
  assert.strictEqual(HubLogic.attachKindOf('bundle.zip'), 'archive');
  assert.strictEqual(HubLogic.attachKindOf('unknown.bin'), 'other');
  assert.strictEqual(HubLogic.attachKindOf('', 'application/pdf'), 'pdf');
  assert.strictEqual(HubLogic.attachKindOf('', 'image/webp'), 'image');
  assert.strictEqual(HubLogic.attachKindLabel('pdf'), 'PDF');
  assert.strictEqual(HubLogic.attachKindLabel('nope'), '文件');
});

t('时间线：倒序合并、丢无效时间、同刻稳定排序', () => {
  const list = HubLogic.mergeTimeline([
    { at: 100, kind: 'plan', title: 'p' },
    { at: 300, kind: 'log', title: 'l' },
    { at: 200, kind: 'attach', title: 'a' },
    { at: 0, kind: 'log', title: 'bad' },
    null,
    { at: 300, kind: 'asset', title: 's' }
  ]);
  assert.deepStrictEqual(list.map(x => x.title), ['s', 'l', 'a', 'p']);
  assert.strictEqual(HubLogic.filterTimeline(list, 'all').length, 4);
  assert.deepStrictEqual(HubLogic.filterTimeline(list, 'log').map(x => x.title), ['l']);
});

t('时间线：按自然日分组', () => {
  const day = 86400000;
  const base = new Date(2026, 10, 14, 10, 0).getTime();
  const groups = HubLogic.groupTimeline([
    { at: base, kind: 'plan' },
    { at: base + day, kind: 'log' },
    { at: base + 3600000, kind: 'attach' }
  ]);
  assert.strictEqual(groups.length, 2);
  assert.strictEqual(groups[0].date, '2026-11-14');
  assert.strictEqual(groups[0].items.length, 2);
  assert.strictEqual(groups[1].date, '2026-11-15');
});

t('问题 → 知识：标题、现象、过程、结论与溯源关联', () => {
  const log = {
    id: 'lg1', title: '割接后业务偶发中断', projectId: 'p1', assetId: 'a1',
    detail: '切换主备时丢包', solution: '补齐会话同步',
    updates: [
      { at: 1, status: 'doing', text: '检查心跳与 VRID', next: '核对会话同步' },
      { at: 2, status: 'resolved', text: '补齐会话同步后恢复' }
    ]
  };
  const d = HubLogic.knowledgeDraftFromLog(log);
  assert.strictEqual(d.title, '割接后业务偶发中断');
  assert.strictEqual(d.category, 'case');
  assert.strictEqual(d.projectId, 'p1');
  assert.strictEqual(d.assetId, 'a1');
  assert.strictEqual(d.logId, 'lg1');
  assert.strictEqual(d.source, 'issue');
  assert.ok(d.body.indexOf('## 现象') === 0);
  assert.ok(d.body.indexOf('## 排查过程') > 0);
  assert.ok(d.body.indexOf('检查心跳与 VRID') > 0);
  assert.ok(d.body.indexOf('下一步：核对会话同步') > 0);
  assert.ok(d.body.indexOf('## 根因与处理') > 0);
  assert.ok(d.body.indexOf('补齐会话同步') > 0);
  assert.ok(d.summary.length <= 120);
});

t('问题 → 知识：没有描述与跟进时也有可用草稿', () => {
  const d = HubLogic.knowledgeDraftFromLog({ id: 'lg2', title: '未命名' });
  assert.strictEqual(d.title, '未命名');
  assert.strictEqual(d.summary, '未命名');
  assert.strictEqual(d.body, '');
});

t('知识搜索：标题 / 摘要 / 正文 / 标签都能命中', () => {
  const k = { title: 'HA 割接', summary: '会话同步', body: '## 根因\nNAT 回流缺失', tags: ['防火墙'] };
  assert.ok(HubLogic.knowledgeMatch(k, '会话'));
  assert.ok(HubLogic.knowledgeMatch(k, 'nat'));
  assert.ok(HubLogic.knowledgeMatch(k, '防火墙'));
  assert.ok(!HubLogic.knowledgeMatch(k, 'VPN'));
  assert.ok(HubLogic.knowledgeMatch(k, ''));
});

/* ================= TemplateLogic ================= */
group('TemplateLogic · 交付模板');
t('parsePlans：完整行与简写都解析，缺标题的行丢弃', () => {
  const list = TemplateLogic.parsePlans(
    '+0 | 全天 | 现场勘察与信息收集 | 8 | 交付要点\n' +
    '+1 | 上午 | 方案评审 | 4\n' +
    '2 | 割接实施\n' +
    '+0 | 上午 | | 4\n' +
    '\n' +
    '-1 | 晚上 | 回退演练 | 3 | 第一步 | 第二步'
  );
  assert.strictEqual(list.length, 4);
  assert.deepStrictEqual(list[0], { offset: 0, period: 'allday', title: '现场勘察与信息收集', hours: 8, caseNote: '交付要点' });
  assert.deepStrictEqual(list[1], { offset: 1, period: 'morning', title: '方案评审', hours: 4, caseNote: '' });
  assert.deepStrictEqual(list[2], { offset: 2, period: 'allday', title: '割接实施', hours: 0, caseNote: '' });
  assert.strictEqual(list[3].caseNote, '第一步 | 第二步');
});
t('parsePlans：时段中英文都认，偏移与工时夹在合法区间', () => {
  const list = TemplateLogic.parsePlans('+999 | night | 夜间值守 | 99\n-999 | pm | 下午复核 | -3');
  assert.strictEqual(list[0].offset, 365);
  assert.strictEqual(list[0].period, 'evening');
  assert.strictEqual(list[0].hours, 24);
  assert.strictEqual(list[1].offset, -365);
  assert.strictEqual(list[1].period, 'afternoon');
  assert.strictEqual(list[1].hours, 0);
});
t('serializePlans：与 parsePlans 往返一致', () => {
  const src = [
    { offset: 0, period: 'allday', title: '现场勘察', hours: 8, caseNote: '要点' },
    { offset: -1, period: 'evening', title: '回退演练', hours: 0, caseNote: '' }
  ];
  const text = TemplateLogic.serializePlans(src);
  assert.ok(text.indexOf('+0 | 全天 | 现场勘察 | 8 | 要点') >= 0);
  assert.ok(text.indexOf('-1 | 晚上 | 回退演练 |') >= 0);
  assert.deepStrictEqual(TemplateLogic.parsePlans(text), src);
});
t('noteWithChecklist：备注与清单拼接，空清单只留备注', () => {
  assert.strictEqual(TemplateLogic.noteWithChecklist({ note: '交付范围', checklist: ['备份配置', '  ', '移交账号'] }),
    '交付范围\n\n【交付检查清单】\n- 备份配置\n- 移交账号');
  assert.strictEqual(TemplateLogic.noteWithChecklist({ note: '交付范围', checklist: [] }), '交付范围');
  assert.strictEqual(TemplateLogic.noteWithChecklist({ checklist: ['A'] }), '【交付检查清单】\n- A');
});
t('addDaysKey：跨月、跨年与闰日均按自然日推进', () => {
  assert.strictEqual(TemplateLogic.addDaysKey('2026-01-31', 1), '2026-02-01');
  assert.strictEqual(TemplateLogic.addDaysKey('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(TemplateLogic.addDaysKey('2024-02-28', 1), '2024-02-29');
  assert.strictEqual(TemplateLogic.addDaysKey('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(TemplateLogic.addDaysKey('', 1), '');
});
t('plansForProject：按开始日期偏移生成，非法标题与日期被过滤', () => {
  const tpl = {
    plans: [
      { offset: 0, period: 'morning', title: '开工会', hours: 2, caseNote: '' },
      { offset: 2, period: 'bad', title: '割接', hours: 30, caseNote: '夜间窗口' },
      { offset: 1, period: 'allday', title: '   ', hours: 4 }
    ]
  };
  const out = TemplateLogic.plansForProject(tpl, '2026-11-30');
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out[0], { date: '2026-11-30', period: 'morning', title: '开工会', hours: 2, caseNote: '' });
  assert.deepStrictEqual(out[1], { date: '2026-12-02', period: 'allday', title: '割接', hours: 24, caseNote: '夜间窗口' });
  assert.deepStrictEqual(TemplateLogic.plansForProject(tpl, ''), []);
});

/* ================= OpsLogic ================= */
group('OpsLogic · 外部支持单统计');
const H = 3600000;
const T0 = new Date('2026-11-10T09:00:00').getTime();
t('duration / closeMs / closeDays：处理时长与天数', () => {
  assert.strictEqual(OpsLogic.duration(75 * 60000), '1 小时 15 分');
  assert.strictEqual(OpsLogic.duration(2 * 86400000 + 3 * H), '2 天 3 小时');
  assert.strictEqual(OpsLogic.closeMs({ openedAt: T0, closedAt: T0 + 3 * H }), 3 * H);
  assert.strictEqual(OpsLogic.closeMs({ openedAt: T0 }), 0);
  assert.strictEqual(OpsLogic.closeMs({ openedAt: T0, closedAt: T0 - H }), 0);
  assert.strictEqual(OpsLogic.closeDays({ openedAt: T0, closedAt: T0 + 36 * H }), 1.5);
  assert.strictEqual(OpsLogic.closeDays({ openedAt: T0 }), 0);
});
t('monthKey：年月归属', () => {
  assert.strictEqual(OpsLogic.monthKey(T0), '2026-11');
  assert.strictEqual(OpsLogic.monthKey(0), '1970-01');
});
t('stats：未关闭 / 待厂商回复 / 本月报单与关闭 / 平均关闭时长', () => {
  const list = [
    { status: 'open', vendor: 'H3C', openedAt: T0, closedAt: 0 },
    { status: 'waiting', vendor: '奇安信', openedAt: T0, closedAt: 0 },
    { status: 'closed', vendor: 'H3C', openedAt: T0, closedAt: T0 + 12 * H },
    { status: 'closed', vendor: 'H3C', openedAt: T0 - 40 * 24 * H, closedAt: T0 - 30 * 24 * H }
  ];
  const st = OpsLogic.stats(list, '2026-11');
  assert.strictEqual(st.total, 4);
  assert.strictEqual(st.open, 2);
  assert.strictEqual(st.waiting, 1);
  assert.strictEqual(st.monthNew, 3);
  assert.strictEqual(st.monthClosed, 1);
  assert.strictEqual(st.vendors, 2);
  assert.strictEqual(st.avgClose, 0.5);
  assert.strictEqual(OpsLogic.stats([], '2026-11').avgClose, 0);
});
t('serviceReport：输出概览、明细、巡检、故障与下月关注，不再出现 SLA', () => {
  const md = OpsLogic.serviceReport({
    month: '2026-11',
    generatedText: '2026-11-14 10:00',
    tickets: [
      { no: '#CASE-H3C-1', typeKey: 'inspect', type: '巡检支持', vendor: 'H3C', contact: '李工', title: '月度巡检',
        project: '防火墙割接', asset: 'SN001', statusKey: 'closed', status: '已关闭', openedAt: T0,
        openedText: '11-10 09:00', closedText: '11-10 15:00', resolution: '12 项通过' },
      { no: '#QAX-2', typeKey: 'fault', type: '故障报修', vendor: '奇安信', contact: '王工', title: '磁盘告警',
        project: '防火墙割接', asset: 'SN002', statusKey: 'doing', status: '处理中', openedAt: T0 + H,
        openedText: '11-10 10:00', closedText: '', resolution: '' }
    ],
    stats: { monthNew: 2, monthClosed: 1, open: 1, waiting: 0, vendors: 2, avgClose: 0.3 }
  });
  assert.ok(md.indexOf('# 外部支持月报 · 2026年11月') === 0);
  assert.ok(md.indexOf('## 一、支持概览') > 0);
  assert.ok(md.indexOf('平均关闭时长') > 0);
  assert.ok(md.indexOf('## 二、支持单明细') > 0);
  assert.ok(md.indexOf('月度巡检') > 0);
  assert.ok(md.indexOf('## 三、巡检支持') > 0);
  assert.ok(md.indexOf('## 四、故障与变更') > 0);
  assert.ok(md.indexOf('### 故障报修') > 0);
  assert.ok(md.indexOf('[奇安信] #QAX-2 磁盘告警') > 0);
  assert.strictEqual(md.indexOf('SLA'), -1);
});

/* ================= 8. md.js —— 处置文本的 Markdown 渲染 ================= */
group('md.js：Markdown 渲染');

t('标题 / 粗体 / 列表 / 代码块 / 引用', () => {
  const html = MD.render('## 现象\n主备切换**丢包**\n\n- 第一项\n- 第二项\n\n```bash\nping 1.1.1.1\n```\n\n> 提醒一句');
  assert.ok(html.indexOf('<h2>现象</h2>') === 0);
  assert.ok(html.indexOf('<strong>丢包</strong>') > 0);
  assert.ok(html.indexOf('<li>第一项</li>') > 0);
  assert.ok(html.indexOf('<pre class="md-pre" data-lang="bash"><code>ping 1.1.1.1</code></pre>') > 0);
  assert.ok(html.indexOf('<blockquote><p>提醒一句</p></blockquote>') > 0);
});

t('表格与有序列表', () => {
  const html = MD.render('| 项 | 值 |\n|---|---|\n| 丢包 | 12% |\n\n1. 一\n2. 二');
  assert.ok(html.indexOf('<th>项</th><th>值</th>') > 0);
  assert.ok(html.indexOf('<td>丢包</td><td>12%</td>') > 0);
  assert.ok(html.indexOf('<ol><li>一</li><li>二</li></ol>') > 0);
});

/* 表格编辑器要「拆开 → 改 → 拼回去」，这两步必须严格互逆，否则一保存就把表弄坏 */
t('表格网格：解析出网格，再重建回 Markdown', () => {
  const src = '| 区域 | 设备 |\n| :-- | --: |\n| JD1 | K49 |\n| 收费 | K52 |';
  const blocks = MD.tableBlocks(src);
  assert.strictEqual(blocks.length, 1);
  assert.deepStrictEqual(blocks[0].head, ['区域', '设备']);
  assert.deepStrictEqual(blocks[0].rows, [['JD1', 'K49'], ['收费', 'K52']]);
  assert.deepStrictEqual(blocks[0].aligns, ['left', 'right']);
  const out = MD.tableToMd([blocks[0].head].concat(blocks[0].rows), blocks[0].aligns);
  assert.strictEqual(out, '| 区域 | 设备 |\n| :--- | ---: |\n| JD1 | K49 |\n| 收费 | K52 |');
  /* 一格里的竖线 / 换行不能把表拆坏 */
  const safe = MD.tableToMd([['a|b', 'c'], ['1\n2', '']], []);
  assert.ok(safe.indexOf('a｜b') > 0 && safe.indexOf('1 2') > 0);
  assert.strictEqual(safe.split('\n')[0].split('|').length, 4);
  /* 一张正文里多张表：各归各的位置，互不串行 */
  const two = MD.tableBlocks(src + '\n\n中间一段\n\n| x |\n| --- |\n| 1 |');
  assert.strictEqual(two.length, 2);
  assert.ok(two[1].start > blocks[0].end);
  /* 渲染出来的表格带序号，预览里才能按序号点回正文那一段 */
  assert.ok(MD.render(src).indexOf('data-md-tbl="0"') > 0);
  assert.ok(MD.render(src + '\n\n| x |\n|---|\n| 1 |').indexOf('data-md-tbl="1"') > 0);
});

t('选中内容转表格：列表 / CSV / JSON 识别与拒绝项', () => {
  /* Markdown 列表：去符号，一项一行，带竖线时拆列 */
  const list = MD.selectionGrid('- 防火墙：10.0.0.1\n- 交换机：10.0.0.2\n- [x] VPN：已完成');
  assert.strictEqual(list.kind, '列表');
  assert.strictEqual(list.hasHead, false);
  assert.deepStrictEqual(list.grid[0], ['防火墙：10.0.0.1']);
  assert.deepStrictEqual(list.grid[2], ['VPN：已完成']);
  const listCols = MD.selectionGrid('- 甲 | 1\n- 乙 | 2');
  assert.deepStrictEqual(listCols.grid, [['甲', '1'], ['乙', '2']]);
  /* CSV：首行作表头，引号里的逗号不拆 */
  const csv = MD.selectionGrid('设备,位置,备注\n防火墙,"机房A,左",主用\n交换机,机房B,备用');
  assert.strictEqual(csv.kind, 'CSV');
  assert.strictEqual(csv.hasHead, true);
  assert.deepStrictEqual(csv.grid[0], ['设备', '位置', '备注']);
  assert.deepStrictEqual(csv.grid[1], ['防火墙', '机房A,左', '主用']);
  /* TSV：Tab 优先 */
  const tsv = MD.selectionGrid('平台\t账号\n防火墙\tadmin\nVPN\tops');
  assert.strictEqual(tsv.kind, 'Excel');
  assert.deepStrictEqual(tsv.grid[1], ['防火墙', 'admin']);
  assert.deepStrictEqual(tsv.grid[2], ['VPN', 'ops']);
  /* JSON 对象数组：字段并集作表头，缺字段补空 */
  const json = MD.selectionGrid('[{"name":"防火墙","ip":"10.0.0.1"},{"name":"VPN","user":"ops"}]');
  assert.strictEqual(json.kind, 'JSON');
  assert.strictEqual(json.hasHead, true);
  assert.deepStrictEqual(json.grid[0], ['name', 'ip', 'user']);
  assert.deepStrictEqual(json.grid[2], ['VPN', '', 'ops']);
  /* 二维数组 */
  const arr = MD.selectionGrid('[["a","b"],["1","2"]]');
  assert.strictEqual(arr.kind, 'JSON');
  assert.deepStrictEqual(arr.grid, [['a', 'b'], ['1', '2']]);
  /* 拒绝项：空、单行、普通文字、已经是表格 */
  assert.strictEqual(MD.selectionGrid(''), null);
  assert.strictEqual(MD.selectionGrid('只有一行'), null);
  assert.strictEqual(MD.selectionGrid('一段普通文字\n另一段普通文字'), null);
  assert.strictEqual(MD.selectionGrid('| a | b |\n| --- | --- |\n| 1 | 2 |'), null);
  /* 认出来的网格都能写成合法 Markdown，且不丢列 */
  const out = MD.tableToMd(json.grid, []);
  assert.strictEqual(out.split('\n')[0], '| name | ip | user |');
  assert.strictEqual(MD.tableBlocks(out).length, 1);
});

t('嵌套列表与任务清单', () => {
  const html = MD.render('- 父项\n  - 子项\n- [x] 已完成\n- [ ] 未完成');
  assert.ok(html.indexOf('<li>父项<ul><li>子项</li></ul></li>') > 0);
  assert.ok(html.indexOf('checked> 已完成') > 0);
  assert.ok(html.indexOf('未完成') > 0);
});

t('裸 HTML 一律转义（XSS）', () => {
  const html = MD.render('<script>alert(1)</script><img src=x onerror=alert(2)>');
  assert.ok(html.indexOf('<script>') === -1);
  assert.ok(html.indexOf('&lt;script&gt;') > 0);
  assert.ok(html.indexOf('onerror=alert(2)&gt;') > 0);
});

t('危险链接被丢，正常链接保留', () => {
  assert.strictEqual(MD.render('[点我](javascript:alert(1))'), '<p>点我</p>');
  assert.strictEqual(MD.render('[x](data:text/html;base64,AAA)'), '<p>x</p>');
  const ok = MD.render('[官网](https://example.com/a_(b))');
  assert.ok(ok.indexOf('href="https://example.com/a_(b)"') > 0);
  assert.ok(ok.indexOf('rel="noopener noreferrer"') > 0);
});

t('图片：老 data:image 放行（历史数据兼容），data:text 拦掉', () => {
  const ok = MD.render('![图](data:image/jpeg;base64,/9j/4AAQ)');
  assert.ok(ok.indexOf('<img src="data:image/jpeg;base64,/9j/4AAQ"') > 0);
  const bad = MD.render('![图](data:text/html;base64,AAA)');
  assert.strictEqual(bad.indexOf('<img'), -1);
});

t('图片新格式：img:<id> 只留引用，不再有 base64', () => {
  const html = MD.render('![截图](img:miAbc_123)');
  assert.strictEqual(html,
    '<p><img class="md-img" data-mdimg="miAbc_123" alt="截图" loading="lazy"></p>');
  assert.strictEqual(html.indexOf('base64'), -1);
});

t('图片新格式：非法引用不当成相对路径放行', () => {
  assert.strictEqual(MD.render('![图](img:<script>)'), '<p>图</p>');
  assert.strictEqual(MD.render('![图](img:javascript:alert(1))'), '<p>图</p>');
  assert.strictEqual(MD.render('![图](img:)'), '<p>图</p>');
});

t('newImgId：生成可安全引用的短 id', () => {
  for (let i = 0; i < 20; i += 1) {
    const id = MD.newImgId();
    assert.ok(/^mi[A-Za-z0-9]+$/.test(id));
    assert.ok(MD.render('![](img:' + id + ')').indexOf('data-mdimg="' + id + '"') > 0);
  }
});

t('mdText 摘要：新引用图也折叠成［图］', () => {
  assert.strictEqual(MD.plain('![截图](img:miAbc_123)'), '［图］');
});

t('纯文本兼容：单换行变 <br>，空行分段', () => {
  assert.strictEqual(MD.render('第一行\n第二行'), '<p>第一行<br>第二行</p>');
  assert.strictEqual(MD.render('第一段\n\n第二段'), '<p>第一段</p>\n<p>第二段</p>');
  assert.strictEqual(MD.render(''), '');
  assert.strictEqual(MD.render('   \n '), '');
});

t('行内代码里的语法不被二次解析', () => {
  const html = MD.render('执行 `a * b ** c` 后确认');
  assert.ok(html.indexOf('<code>a * b ** c</code>') > 0);
  assert.ok(html.indexOf('<strong>') === -1);
});

t('mdText 摘要：图片折叠、标记去掉', () => {
  const plain = MD.plain('## 现象\n- 主备切换 **丢包**\n![图](data:image/jpeg;base64,AAAA)');
  assert.ok(plain.indexOf('##') === -1);
  assert.ok(plain.indexOf('**') === -1);
  assert.ok(plain.indexOf('［图］') > 0);
  assert.ok(plain.indexOf('主备切换 丢包') > 0);
});

/* ================= 工作反馈：状态即结果，挂在每条安排上 ================= */
t('状态只认五种，杂值一律当未开始', () => {
  assert.strictEqual(SettleCore.statusOf({ status: 'todo' }), 'todo');
  assert.strictEqual(SettleCore.statusOf({ status: 'done' }), 'done');
  assert.strictEqual(SettleCore.statusOf({ status: 'part' }), 'part');
  assert.strictEqual(SettleCore.statusOf({ status: 'carry' }), 'carry');
  assert.strictEqual(SettleCore.statusOf({ status: 'cancel' }), 'cancel');
  assert.strictEqual(SettleCore.statusOf({ status: 'doing' }), 'todo');
  assert.strictEqual(SettleCore.statusOf({ status: 'yes' }), 'todo');
  assert.strictEqual(SettleCore.statusOf({}), 'todo');
  assert.strictEqual(SettleCore.statusOf(null), 'todo');
});

t('有结果的状态才算交代：未开始返回空', () => {
  assert.strictEqual(SettleCore.resultOf({ status: 'done' }), 'done');
  assert.strictEqual(SettleCore.resultOf({ status: 'carry' }), 'carry');
  assert.strictEqual(SettleCore.resultOf({ status: 'todo' }), '');
  assert.strictEqual(SettleCore.resultOf({ status: 'doing' }), '');
  assert.strictEqual(SettleCore.resultFilled({ status: 'cancel' }), true);
  assert.strictEqual(SettleCore.resultFilled({ status: 'todo' }), false);
});

t('顺延 / 取消才算「没有投入」，部分完成仍要记工时', () => {
  assert.strictEqual(SettleCore.resultNoHours({ status: 'carry' }), true);
  assert.strictEqual(SettleCore.resultNoHours({ status: 'cancel' }), true);
  assert.strictEqual(SettleCore.resultNoHours({ status: 'part' }), false);
  assert.strictEqual(SettleCore.resultNoHours({ status: 'done' }), false);
  assert.strictEqual(SettleCore.resultNoHours({ status: 'todo' }), false);
  assert.strictEqual(SettleCore.resultNoHours({}), false);
});

t('反馈说明挂在这条安排上：没写过就是空对象，写过就算交代过', () => {
  const p1 = { status: 'todo', feedback: { note: '等客户开权限', cause: 'depend' } };
  const p2 = { status: 'todo' };
  assert.strictEqual(SettleCore.feedbackFilled(p1), true);
  assert.strictEqual(SettleCore.feedbackFilled(p2), false);
  assert.strictEqual(SettleCore.feedbackFilled({ status: 'part' }), true);
  assert.strictEqual(SettleCore.feedbackOf(p1).note, '等客户开权限');
  assert.strictEqual(SettleCore.feedbackOf(p2), null);
  assert.strictEqual(SettleCore.feedbackOf(null), null);
});

t('结果分布：完成率分母不算取消，部分完成算半个', () => {
  const st = SettleCore.resultStats([
    { status: 'done' }, { status: 'done' }, { status: 'part' }, { status: 'cancel' }, { status: 'todo' }
  ]);
  assert.strictEqual(st.total, 5);
  assert.strictEqual(st.done, 2);
  assert.strictEqual(st.part, 1);
  assert.strictEqual(st.cancel, 1);
  assert.strictEqual(st.none, 1);
  assert.strictEqual(st.filled, 4);
  assert.strictEqual(st.rate, 63);            // (2 + 0.5) / (5 - 1) = 62.5 → 63
  assert.strictEqual(SettleCore.resultStats([]).rate, 0);
});

t('一条都没交代时完成率是 0，不会算成满分', () => {
  const st = SettleCore.resultStats([{ status: 'todo' }, { status: 'todo' }]);
  assert.strictEqual(st.none, 2);
  assert.strictEqual(st.filled, 0);
  assert.strictEqual(st.rate, 0);
});

t('连续顺延次数顺着 carryFrom 往上数', () => {
  const d = { plans: [
    { id: 'a', date: '2026-11-10' },
    { id: 'b', date: '2026-11-11', carryFrom: 'a' },
    { id: 'c', date: '2026-11-12', carryFrom: 'b' },
    { id: 'x', date: '2026-11-12' }
  ] };
  assert.strictEqual(SettleCore.carryDepthOf(d, d.plans[0]), 0);
  assert.strictEqual(SettleCore.carryDepthOf(d, d.plans[1]), 1);
  assert.strictEqual(SettleCore.carryDepthOf(d, d.plans[2]), 2);
  assert.strictEqual(SettleCore.carryDepthOf(d, d.plans[3]), 0);
  // 脏数据成环也要能停，不能把页面拖死
  const loop = { plans: [{ id: 'p', carryFrom: 'q' }, { id: 'q', carryFrom: 'p' }] };
  assert.ok(SettleCore.carryDepthOf(loop, loop.plans[0]) <= 30);
});

/* ---- 闭环口径：请假 / 退场 / 顺延链尾 / 结案结论 ---- */
group('SettleCore · 闭环口径：退场与结案');
t('effectivePlans：只留真正要干的活，请假 / 取消 / 顺延全部剔除', () => {
  const plans = [
    { id: 'a', status: 'todo' },
    { id: 'b', status: 'done', kind: 'leave' },
    { id: 'c', status: 'cancel' },
    { id: 'd', status: 'carry' },
    { id: 'e', status: 'part' }
  ];
  assert.deepStrictEqual(SettleCore.effectivePlans(plans).map(p => p.id), ['a', 'e']);
  assert.deepStrictEqual(SettleCore.effectivePlans(null), []);
  assert.strictEqual(SettleCore.isRetired({ status: 'cancel' }), true);
  assert.strictEqual(SettleCore.isRetired({ status: 'todo' }), false);
});

t('retiredStats：取消 / 顺延 / 已转待办分开数，请假不算退场', () => {
  const st = SettleCore.retiredStats([
    { id: 'a', status: 'cancel' },
    { id: 'b', status: 'cancel', feedback: { cause: 'handoff' } },
    { id: 'c', status: 'carry' },
    { id: 'd', status: 'done', kind: 'leave' },
    { id: 'e', status: 'todo' }
  ]);
  assert.strictEqual(st.total, 3);
  assert.strictEqual(st.cancel, 2);
  assert.strictEqual(st.carry, 1);
  assert.strictEqual(st.handoff, 1);
  assert.strictEqual(SettleCore.retiredStats([]).total, 0);
});

t('完成率：请假与退场不进分母，一条活顺延三次只算链尾', () => {
  const plans = [
    { id: 'old1', status: 'carry' },
    { id: 'old2', status: 'carry', carryFrom: 'old1' },
    { id: 'old3', status: 'carry', carryFrom: 'old2' },
    { id: 'tail', status: 'todo', carryFrom: 'old3' },
    { id: 'ok', status: 'done' },
    { id: 'lv', status: 'done', kind: 'leave' }
  ];
  const st = SettleCore.resultStats(plans);
  assert.strictEqual(st.total, 5);           // 请假不进全量
  assert.strictEqual(st.retired, 3);         // 三条顺延原条退场
  assert.strictEqual(st.basis, 2);           // 只剩链尾 + 已完成
  assert.strictEqual(st.basisDone, 1);
  assert.strictEqual(st.rate, 50);
  assert.strictEqual(SettleCore.carryDepthOf({ plans }, plans[3]), 3);
});

t('复核与结算：退场条数单独报出来，进度分母只算有效安排', () => {
  const d = fixture();
  d.plans = [
    { id: 'a', date: '2026-11-10', period: 'allday', projectId: 'p1', status: 'todo' },
    { id: 'b', date: '2026-11-11', period: 'allday', projectId: 'p1', status: 'cancel' },
    { id: 'c', date: '2026-11-12', period: 'allday', projectId: 'p1', status: 'carry' },
    { id: 'd', date: '2026-11-13', period: 'allday', projectId: 'p1', status: 'done', kind: 'leave' }
  ];
  const r = SettleCore.reviewStats(d, d.plans);
  assert.strictEqual(r.total, 1);
  assert.strictEqual(r.retired, 2);
  const s = SettleCore.settleStats(d, d.plans);
  assert.strictEqual(s.total, 1);
  assert.strictEqual(s.retired, 2);
});

t('结案结论：空白 / 太短一律拦下，够长的才允许关闭', () => {
  const ok = SettleCore.resolveConclusionOk;
  assert.strictEqual(SettleCore.RESOLVE_MIN, 8);
  assert.strictEqual(ok(''), false);
  assert.strictEqual(ok(null), false);
  assert.strictEqual(ok(undefined), false);
  assert.strictEqual(ok('   \n \t '), false);
  assert.strictEqual(ok('1234567'), false);
  assert.strictEqual(ok('12345678'), true);
  assert.strictEqual(ok('已修复'), false);
  assert.strictEqual(ok('两端 MTU 不一致，统一 9000 后恢复，观察 3 天无复发'), true);
});

/* ================= Xlsx / ProjectImport ================= */
group('Xlsx · 零依赖读取 xlsx');
const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colLetter = i => { let s = ''; i = Number(i) || 0; do { s = String.fromCharCode(65 + i % 26) + s; i = Math.floor(i / 26) - 1; } while (i >= 0); return s; };
/* 现场造一个合规的最小 xlsx（zip + inlineStr），免得测试依赖 Excel 或第三方库 */
function makeXlsx(sheets) {
  const entries = [];
  const wb = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets.map((s, i) => '<sheet name="' + escXml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') +
    '</sheets></workbook>';
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) +
      '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
    '</Relationships>';
  entries.push(['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels]);
  sheets.forEach((s, si) => {
    const xml = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      (s.rows || []).map((row, ri) => '<row r="' + (ri + 1) + '">' + row.map((v, ci) =>
        v === '' || v == null ? '' : '<c r="' + colLetter(ci) + (ri + 1) + '" t="inlineStr"><is><t>' + escXml(v) + '</t></is></c>').join('') +
        '</row>').join('') + '</sheetData></worksheet>';
    entries.push(['xl/worksheets/sheet' + (si + 1) + '.xml', xml]);
  });
  const locals = [], centrals = [];
  let offset = 0;
  entries.forEach(([name, text]) => {
    const nb = Buffer.from(name, 'utf8'), raw = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nb);
    offset += lh.length + nb.length + comp.length;
  });
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

t('xlsx：按表头读成二维数组，空单元格不错位，长编号不丢精度', async () => {
  const buf = makeXlsx([{ name: '项目清单', rows: [
    ['项目名称', '项目编号', '客户名称', '项目经理', '任务安排记录', '实施人员'],
    ['2024年广东农商银行网络安全管理体系建设项目', '2024033034330', '', '', '广州农商银行 NDR POC', '徐子涵(Mangmang)'],
    ['2026年迁移项目', '2024033043319', '广州农村商业银行股份有限公司', '梁某', '', '']
  ] }]);
  const wb = await Xlsx.read(new Uint8Array(buf));
  assert.strictEqual(wb.sheetNames[0], '项目清单');
  assert.deepStrictEqual(wb.sheets[0].rows[0], ['项目名称', '项目编号', '客户名称', '项目经理', '任务安排记录', '实施人员']);
  assert.strictEqual(wb.sheets[0].rows[1][1], '2024033034330');
  assert.strictEqual(wb.sheets[0].rows[1][2], '');
  assert.strictEqual(wb.sheets[0].rows[1][4], '广州农商银行 NDR POC');
  assert.strictEqual(wb.sheets[0].rows[2][3], '梁某');
});

t('xlsx：多工作表按名字取，坏文件明确报错', async () => {
  const buf = makeXlsx([
    { name: '第一季', rows: [['项目编号'], ['A001']] },
    { name: '第二季', rows: [['项目编号'], ['B002']] }
  ]);
  const wb = await Xlsx.read(new Uint8Array(buf));
  assert.deepStrictEqual(wb.sheetNames, ['第一季', '第二季']);
  assert.strictEqual(wb.sheets[1].rows[1][0], 'B002');
  let err = '';
  try { await Xlsx.read(new Uint8Array([1, 2, 3, 4])); } catch (e) { err = e.message; }
  assert.ok(err.indexOf('zip') >= 0, '非法文件要报错：' + err);
});

t('xlsx：sharedStrings 富文本拼接与 XML 实体还原', () => {
  const ss = Xlsx.parseShared('<sst><si><t>项目名称</t></si><si><t>广</t><t>州银行</t></si><si><t>A&amp;B</t></si></sst>');
  assert.deepStrictEqual(ss, ['项目名称', '广州银行', 'A&B']);
  const rows = Xlsx.parseSheet('<worksheet><sheetData><row r="1">' +
    '<c r="B1" t="s"><v>1</v></c><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>', ss);
  assert.deepStrictEqual(rows[0], ['项目名称', '广州银行']);
  assert.strictEqual(Xlsx.colIndex('AA'), 26);
});

group('ProjectImport · 表头映射与去重');
const SHEET = ['项目名称', '项目编号', '客户名称', '项目经理', '任务安排记录', '实施人员'];

t('表头映射：截图这类中文表头能自动认出全部六列', () => {
  const m = ProjectImport.guessMapping(SHEET);
  assert.deepStrictEqual(m, { name: 0, code: 1, client: 2, manager: 3, staff: 5, note: 4 });
  const m2 = ProjectImport.guessMapping(['客户单位名称', '项目名', '编号']);
  assert.strictEqual(m2.client, 0);
  assert.strictEqual(m2.name, 1);
  assert.strictEqual(m2.code, 2);
  assert.strictEqual(ProjectImport.guessMapping(['完全不沾边']).name, '');
});

t('项目导入：经理 / 客户可留空，实施人员与任务记录进备注', () => {
  const rows = [SHEET,
    ['项目A', '001', '', '', '现场排查 POC', '徐子涵(Mangmang)'],
    ['项目B', '002', '广州农商银行', '梁某', '', '']
  ];
  let n = 0;
  const r = ProjectImport.buildProjects(rows, 0, ProjectImport.guessMapping(SHEET), {
    existing: [], people: [{ id: 'pe1', name: '梁某' }], id: () => 'x' + (++n)
  });
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.projects[0].client.company, '');
  assert.strictEqual(r.projects[0].manager, '');
  assert.strictEqual(r.projects[0].managerId, '');
  assert.strictEqual(r.projects[0].note, '实施人员：徐子涵(Mangmang)\n现场排查 POC');
  assert.strictEqual(r.projects[1].managerId, 'pe1');
  assert.strictEqual(r.projects[1].client.company, '广州农商银行');
  assert.strictEqual(r.skipped, 0);
});

t('项目导入：文件内与现有档案都去重，编号或名称任一命中即算重复', () => {
  const rows = [['项目名称', '项目编号'],
    ['项目A', '001'], ['项目A', '001'],
    ['项目B', '002'], ['项目B', ''],
    ['项目C', ''], ['项目C', '']
  ];
  const m = ProjectImport.guessMapping(rows[0]);
  const r = ProjectImport.buildProjects(rows, 0, m, {
    existing: [{ name: '项目B', code: '002' }], dupBy: 'code'
  });
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.skipped, 4);
  assert.strictEqual(r.duplicates.length, 4);
  assert.deepStrictEqual(r.projects.map(p => p.name), ['项目A', '项目C']);
});

t('项目导入：全角空格 / 括号不制造重复，空行与无名行单独计数', () => {
  const rows = [['项目名称', '项目编号'],
    ['　项目 D （一期）', 'D-01'], ['项目D(一期)', 'D-01'],
    ['', 'EMPTY'], ['', '']
  ];
  const r = ProjectImport.buildProjects(rows, 0, ProjectImport.guessMapping(rows[0]), { existing: [] });
  assert.strictEqual(r.added, 2);        // 「项目D」一条 + 只有编号的 EMPTY 一条都有效
  assert.strictEqual(r.skipped, 1);      // 只有「项目D(一期)」算重复
  assert.strictEqual(r.nameless, 0);     // 有编号没名字也算有效（用编号当名称）
  assert.strictEqual(r.blank, 1);        // ['', ''] 全空行才是空行
  assert.strictEqual(r.projects[1].name, 'EMPTY');   // 没名称时用编号作为项目名
  assert.strictEqual(ProjectImport.normKey('　项目 D （一期）'), ProjectImport.normKey('项目D(一期)'));
});

t('项目导入：名称或编号有一个就算有效，两个都空才跳过', () => {
  const rows = [['项目名称', '项目编号', '客户名称'],
    ['有机名', '', ''],           // 只有名称
    ['', 'ONLY-CODE', ''],        // 只有编号
    ['', '', '只有客户名'],       // 名称编号都空 → 无名（但整行有内容，不算空行）
    ['有名又有号', 'BOTH', '']
  ];
  const r = ProjectImport.buildProjects(rows, 0, ProjectImport.guessMapping(rows[0]), { existing: [] });
  assert.strictEqual(r.added, 3);
  assert.strictEqual(r.nameless, 1);
  assert.deepStrictEqual(r.projects.map(p => p.name), ['有机名', 'ONLY-CODE', '有名又有号']);
  assert.strictEqual(r.projects[1].code, 'ONLY-CODE');
});

/* ================= DocExport ================= */
const DocExport = require(path.join(ROOT, 'docexport.js'));
group('DocExport · 报告导出（预览 / Word）');

const SAMPLE_MD = [
  '# 工单报告 · 割接后访问超时',
  '',
  '- 所属项目：星海防火墙割接（XH-FW-2026）',
  '- 当前状态：**处理中**',
  '',
  '> 生成时间：2026-11-14 10:00 · 项目工作台',
  '',
  '## 一、问题描述',
  '',
  '业务侧 `ping` 不通，初步判断 NAT 规则顺序问题。',
  '',
  '## 二、处理过程',
  '',
  '| # | 处理时间 | 状态 | 进展 |',
  '| --- | --- | --- | --- |',
  '| 1 | 2026-11-14 10:05 | 处理中 | 抓包定位到策略未下发 |',
  '| 2 | 2026-11-14 20:00 | 已解决 | 重新下发策略 |',
  '',
  '## 三、后续计划',
  '',
  '- [ ] 观察 24 小时',
  '- [x] 补充监控告警'
].join('\n');

t('块解析：标题层级、引用、勾选列表都能认出来', () => {
  const blocks = DocExport.parseBlocks(SAMPLE_MD);
  assert.strictEqual(blocks[0].type, 'h');
  assert.strictEqual(blocks[0].level, 1);
  assert.ok(blocks.some(b => b.type === 'quote'));
  const ul = blocks.filter(b => b.type === 'ul');
  assert.ok(ul.length >= 2);
  assert.strictEqual(ul[0].items.length, 2);
  const tasks = ul[ul.length - 1].items;
  assert.strictEqual(tasks[0].checked, false);
  assert.strictEqual(tasks[1].checked, true);
});

t('表格：列数按表头对齐，缺列补空、多列截掉', () => {
  const blocks = DocExport.parseBlocks([
    '| A | B | C |',
    '| --- | --- | --- |',
    '| 1 | 2 |',
    '| 1 | 2 | 3 | 4 |'
  ].join('\n'));
  const tb = blocks.find(b => b.type === 'table');
  assert.deepStrictEqual(tb.head, ['A', 'B', 'C']);
  assert.deepStrictEqual(tb.rows[0], ['1', '2', '']);
  assert.deepStrictEqual(tb.rows[1], ['1', '2', '3']);
});

t('表格：单元格里的转义竖线不会把列拆散', () => {
  const cells = DocExport.splitRow('| a\\|b | c |');
  assert.deepStrictEqual(cells, ['a|b', 'c']);
});

t('行内：粗体 / 行内码 / 硬换行 / 尖括号转义', () => {
  const html = DocExport.toHtml('**粗** 和 `code` 还有<br>换行 <script>x</script>');
  assert.ok(html.indexOf('<strong>粗</strong>') >= 0);
  assert.ok(html.indexOf('<code>code</code>') >= 0);
  assert.ok(html.indexOf('<br>') >= 0);
  assert.ok(html.indexOf('&lt;script&gt;') >= 0, 'HTML 不能透传');
  assert.ok(html.indexOf('<script>') < 0);
});

t('预览 HTML：A4 版式 + 打印样式 + 标题齐全', () => {
  const doc = DocExport.htmlDocument(SAMPLE_MD, { title: '工单报告 · 割接后访问超时' });
  assert.ok(doc.indexOf('<!DOCTYPE html>') === 0);
  assert.ok(doc.indexOf('<title>工单报告 · 割接后访问超时</title>') > 0);
  assert.ok(doc.indexOf('@page{size:A4') > 0, '要带 A4 页面设置才能正确分页');
  assert.ok(doc.indexOf('@media print') > 0);
  assert.ok(doc.indexOf('<div class="paper">') > 0);
  assert.ok(doc.indexOf('<h2>一、问题描述</h2>') > 0);
});

t('空内容不报错：只剩纸和页脚', () => {
  assert.strictEqual(DocExport.parseBlocks('').length, 0);
  const doc = DocExport.htmlDocument('', { title: '空' });
  assert.ok(doc.indexOf('class="paper"') > 0);
  assert.ok(doc.indexOf('doc-foot') > 0);
});

/* 极简 ZIP 读取器：只认「存储」方式，够校验我们自己的包 */
function unzipStore(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  assert.ok(eocd >= 0, 'ZIP 里找不到目录结束标记');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < count; k++) {
    assert.strictEqual(dv.getUint32(off, true), 0x02014b50, '目录项签名不对');
    const crc = dv.getUint32(off + 16, true);
    const size = dv.getUint32(off + 24, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const cmtLen = dv.getUint16(off + 32, true);
    const localOff = dv.getUint32(off + 42, true);
    const name = Buffer.from(bytes.slice(off + 46, off + 46 + nameLen)).toString('utf8');
    assert.strictEqual(dv.getUint32(localOff, true), 0x04034b50, '本地头签名不对');
    const dataOff = localOff + 30 + dv.getUint16(localOff + 26, true) + dv.getUint16(localOff + 28, true);
    const data = bytes.slice(dataOff, dataOff + size);
    files[name] = { crc: crc, raw: data, text: Buffer.from(data).toString('utf8') };
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return files;
}

t('docx：一个完整的 OOXML 包，八个部件都在、CRC 对得上', () => {
  const bytes = DocExport.docx(SAMPLE_MD, { title: '工单报告', when: Date.UTC(2026, 10, 14, 2, 0) });
  assert.ok(bytes.length > 2000);
  const files = unzipStore(bytes);
  ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml',
    'word/footer1.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml', 'docProps/app.xml']
    .forEach(name => assert.ok(files[name], '缺部件 ' + name));
  Object.keys(files).forEach(name => {
    assert.strictEqual(DocExport.crc32(files[name].raw), files[name].crc, name + ' 的 CRC 不一致');
    assert.ok(files[name].text.length > 40, name + ' 内容像是空的');
  });
  assert.ok(files['word/document.xml'].text.indexOf('<w:document') > 0);
  assert.ok(files['[Content_Types].xml'].text.indexOf('wordprocessingml.document.main+xml') > 0);
});

t('docx：正文带标题样式、表格行数与列数不丢', () => {
  const xml = unzipStore(DocExport.docx(SAMPLE_MD, { title: 't' }))['word/document.xml'].text;
  assert.ok(xml.indexOf('<w:pStyle w:val="Heading1"/>') > 0, '标题要有 Heading 样式，导航窗格才认章节');
  assert.ok(xml.indexOf('割接后访问超时') > 0);
  assert.ok(xml.indexOf('<w:tbl>') > 0);
  const rows = (xml.match(/<w:tr>/g) || []).length;
  assert.strictEqual(rows, 3, '表头 + 两行数据');
  const cols = (xml.match(/<w:gridCol /g) || []).length;
  assert.strictEqual(cols, 4);
  assert.ok(xml.indexOf('☐') > 0 && xml.indexOf('观察 24 小时') > 0, '未勾选的要用空方框');
  assert.ok(xml.indexOf('☑') > 0 && xml.indexOf('补充监控告警') > 0, '已勾选的要用打勾方框');
});

t('docx：列宽之和严格等于版心宽度', () => {
  const xml = unzipStore(DocExport.docx(SAMPLE_MD, { title: 't' }))['word/document.xml'].text;
  const sum = (xml.match(/<w:gridCol w:w="(\d+)"\/>/g) || [])
    .reduce((a, m) => a + Number(m.replace(/\D/g, '')), 0);
  assert.strictEqual(sum, 11906 - 1134 * 2);
});

t('colWidths：总和恒定、每列都留得出位置', () => {
  const need = [1800, 800, 500, 900, 1100, 900, 1000, 900, 900, 900];
  const w = DocExport.colWidths(need, 9638);
  assert.strictEqual(w.length, need.length);
  assert.strictEqual(w.reduce((a, b) => a + b, 0), 9638);
  assert.ok(w[0] > w[2], '内容长的列要更宽');
  const many = DocExport.colWidths(new Array(14).fill(900), 9638);
  assert.strictEqual(many.reduce((a, b) => a + b, 0), 9638);
  assert.ok(Math.min.apply(null, many) > 100, '14 列也不能把某一列压没');
});

t('极端内容：只有一行字、超长单元格都不崩', () => {
  assert.ok(DocExport.docx('只有一行字').length > 1000);
  const long = '| A | B |\n| --- | --- |\n| ' + '很长的中文'.repeat(60) + ' | x |';
  const bytes = DocExport.docx(long);
  assert.ok(bytes.length > 1000);
});

/* ================= HolidayCN ================= */
const HolidayCN = require(path.join(ROOT, 'holidays.js'));
group('HolidayCN · 法定节假日与调休');

t('假期：国庆 10/1–10/7，第几天算得出来', () => {
  const a = HolidayCN.info('2026-10-01');
  assert.strictEqual(a.kind, 'holiday');
  assert.strictEqual(a.rest, true);
  assert.strictEqual(a.work, false);
  assert.strictEqual(a.name, '国庆节');
  assert.strictEqual(a.short, '国庆');
  assert.strictEqual(a.span.start, '2026-10-01');
  assert.strictEqual(a.span.end, '2026-10-07');
  assert.strictEqual(a.span.days, 7);
  assert.strictEqual(a.span.index, 1);
  const b = HolidayCN.info('2026-10-07');
  assert.strictEqual(b.span.index, 7);
  assert.ok(b.text.indexOf('第 7/7 天') > 0, b.text);
});

t('调休补班：周六 / 周日上班要算工作日', () => {
  const sat = HolidayCN.info('2026-10-10');
  assert.strictEqual(sat.kind, 'makeup');
  assert.strictEqual(sat.work, true);
  assert.strictEqual(sat.rest, false);
  assert.strictEqual(sat.tag, '补班');
  assert.strictEqual(HolidayCN.isWork('2026-10-10'), true);
  const sun = HolidayCN.info('2026-09-20');
  assert.strictEqual(sun.kind, 'makeup');
  assert.strictEqual(sun.work, true);
});

t('普通周末与工作日：公告没写就按周一到周五', () => {
  assert.strictEqual(HolidayCN.info('2026-11-21').kind, 'weekend');
  assert.strictEqual(HolidayCN.info('2026-11-22').rest, true);
  const w = HolidayCN.info('2026-11-16');
  assert.strictEqual(w.kind, 'workday');
  assert.strictEqual(w.work, true);
  assert.strictEqual(w.tag, '');
});

t('跨年：12/31 的元旦假在上一年的公告文件里也要认', () => {
  const a = HolidayCN.info('2022-12-31');
  assert.strictEqual(a.kind, 'holiday');
  assert.strictEqual(a.name, '元旦');
  assert.strictEqual(a.span.start, '2022-12-31');
  assert.strictEqual(a.span.end, '2023-01-02');
  assert.strictEqual(a.span.days, 3);
});

t('节日名去后缀：国庆节 → 国庆，「春节」保持两个字', () => {
  assert.strictEqual(HolidayCN.shortName('国庆节'), '国庆');
  assert.strictEqual(HolidayCN.shortName('国庆节、中秋节'), '国庆');
  assert.strictEqual(HolidayCN.shortName('春节'), '春节');
  assert.strictEqual(HolidayCN.shortName('中秋节'), '中秋');
  assert.strictEqual(HolidayCN.shortName(''), '');
});

t('下一工作日：跳过国庆整段假期，落到 10/8', () => {
  assert.strictEqual(HolidayCN.nextWorkday('2026-09-30'), '2026-10-08');
  /* 10/10 是周六，但那天补班，所以 10/9 的下一个工作日就是 10/10 */
  assert.strictEqual(HolidayCN.nextWorkday('2026-10-09'), '2026-10-10');
  assert.strictEqual(HolidayCN.prevWorkday('2026-10-08'), '2026-09-30');
});

t('多个工作日顺延 / 回退，n = 0 取最近的工作日', () => {
  assert.strictEqual(HolidayCN.shiftWorkdays('2026-09-30', 3), '2026-10-10');
  assert.strictEqual(HolidayCN.shiftWorkdays('2026-10-08', -3), '2026-09-28');
  assert.strictEqual(HolidayCN.shiftWorkdays('2026-10-01', 0), '2026-10-08');
  assert.strictEqual(HolidayCN.shiftWorkdays('2026-10-09', 0), '2026-10-09');
});

t('工作日计数：2026 年 10 月 18 天，本周 5 天', () => {
  assert.strictEqual(HolidayCN.workdaysBetween('2026-10-01', '2026-10-31'), 18);
  const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
  assert.strictEqual(HolidayCN.workdaysOf(week), 5);
  const ri = HolidayCN.restInfo(week);
  assert.strictEqual(ri.work, 5);
  assert.strictEqual(ri.rest, 2);
});

t('一段日期里的假期：国庆七天合成一段，补班单独列', () => {
  const keys = [];
  for (let d = 1; d <= 11; d++) keys.push('2026-10-' + String(d).padStart(2, '0'));
  const ri = HolidayCN.restInfo(keys);
  assert.strictEqual(ri.holidays.length, 1);
  assert.strictEqual(ri.holidays[0].name, '国庆节');
  assert.strictEqual(ri.holidays[0].days, 7);
  assert.deepStrictEqual(ri.makeups, ['2026-10-10']);
});

t('下一个假期：2026-11-15 之后是 2027 元旦', () => {
  const up = HolidayCN.upcoming('2026-11-15', 2);
  assert.strictEqual(up[0].short, '元旦');
  assert.strictEqual(up[0].start, '2027-01-01');
  assert.strictEqual(up[0].daysLeft, 47);
  assert.ok(up[1].days > 1, '春节应该是连着的一段');
});

t('公告未发布的年份：按周一到周五算，并注明还没公布', () => {
  const cv = HolidayCN.coverage();
  assert.ok(cv.years.indexOf(2027) >= 0);
  const a = HolidayCN.info('2028-01-01');           // 周六，且 2028 年公告还没发
  assert.strictEqual(a.kind, 'weekend');
  assert.strictEqual(a.covered, false);
  assert.ok(a.tip.indexOf('尚未公布') > 0, a.tip);
  assert.strictEqual(HolidayCN.covers(2028), false);
});

t('补充数据：合并一份 JSON 后 2028 立刻生效，reset 能还原', () => {
  const doc = {
    year: 2028,
    days: [
      { name: '元旦', date: '2028-01-01', isOffDay: true },
      { name: '元旦', date: '2028-01-02', isOffDay: true },
      { name: '元旦', date: '2028-01-03', isOffDay: true },
      { name: '春节', date: '2028-01-22', isOffDay: false }
    ]
  };
  const r = HolidayCN.merge(doc);
  assert.strictEqual(r.days, 4);
  assert.strictEqual(HolidayCN.covers(2028), true);
  const a = HolidayCN.info('2028-01-01');
  assert.strictEqual(a.kind, 'holiday');
  assert.strictEqual(a.span.days, 3);
  assert.strictEqual(HolidayCN.info('2028-01-22').work, true, '补班日要算上班');
  HolidayCN.reset();
  assert.strictEqual(HolidayCN.covers(2028), false);
  assert.strictEqual(HolidayCN.info('2028-01-01').kind, 'weekend');
});

t('脏数据不炸：空值、乱码、缺字段都返回 null 或跳过', () => {
  assert.strictEqual(HolidayCN.info(''), null);
  assert.strictEqual(HolidayCN.info('2026-13-40'), null);
  assert.strictEqual(HolidayCN.info(null), null);
  assert.strictEqual(HolidayCN.isRest('不是日期'), false);
  assert.strictEqual(HolidayCN.nextWorkday(''), null);
  const r = HolidayCN.merge({ year: 2030 });        // 没有 days
  assert.strictEqual(r.days, 0);
  const r2 = HolidayCN.merge(null);
  assert.strictEqual(r2.days, 0);
});

/* ================= HolidayCN · 公告原文解析 ================= */
group('HolidayCN · 公告原文解析（第三方仓库不可用时的兜底）');

const paperOf = y => fs.readFileSync(path.join(__dirname, 'fixtures', 'paper-' + y + '.txt'), 'utf8');

t('2024 年公告原文：解析结果与内置数据逐日一致', () => {
  const doc = HolidayCN.parsePaper(paperOf(2024), 2024);
  assert.strictEqual(doc.sections, 7);
  assert.strictEqual(doc.days.length, 36);
  const off = doc.days.filter(d => d.isOffDay).map(d => d.date);
  const work = doc.days.filter(d => !d.isOffDay).map(d => d.date);
  assert.strictEqual(off.length, 28);
  assert.deepStrictEqual(work, ['2024-02-04', '2024-02-18', '2024-04-07', '2024-04-28',
    '2024-05-11', '2024-09-14', '2024-09-29', '2024-10-12']);
  assert.strictEqual(doc.days.length, off.length + work.length);
});

t('「鼓励…安排职工在除夕休息」不会被当成放假', () => {
  const doc = HolidayCN.parsePaper(paperOf(2024), 2024);
  assert.strictEqual(doc.days.some(d => d.date === '2024-02-09'), false);
});

t('2025 年公告：括号里的农历 / 星期不干扰，合并节日名保留顿号', () => {
  const doc = HolidayCN.parsePaper(paperOf(2025), 2025);
  assert.strictEqual(doc.days.length, 33);
  const a = doc.days.find(d => d.date === '2025-01-28');
  assert.strictEqual(a.isOffDay, true);
  assert.strictEqual(a.name, '春节');
  const b = doc.days.find(d => d.date === '2025-10-01');
  assert.strictEqual(b.name, '国庆节、中秋节');
  assert.strictEqual(doc.days.filter(d => d.name === '国庆节、中秋节' && d.isOffDay).length, 8);
});

t('2026 年公告：元旦 3 天休 + 1 天补班，春节 9 天', () => {
  const doc = HolidayCN.parsePaper(paperOf(2026), 2026);
  assert.strictEqual(doc.days.length, 39);
  const ny = doc.days.filter(d => d.name === '元旦');
  assert.deepStrictEqual(ny.map(d => d.date),
    ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
  assert.strictEqual(ny.filter(d => d.isOffDay).length, 3);
  assert.strictEqual(doc.days.filter(d => d.name === '春节' && d.isOffDay).length, 9);
});

t('三份原文 ↔ 内置数据：放假日期集合完全一致', () => {
  [2024, 2025, 2026].forEach(y => {
    const doc = HolidayCN.parsePaper(paperOf(y), y);
    const pOff = doc.days.filter(d => d.isOffDay).map(d => d.date).sort();
    const bOff = [];
    for (let d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
      const k = HolidayCN.keyOf(d);
      if (HolidayCN.info(k).kind === 'holiday') bOff.push(k);
    }
    assert.deepStrictEqual(pOff, bOff, y + ' 年放假日期对不上');
  });
});

t('区间写法：跨月、同月省略月份、跨年、显式年份都能展开', () => {
  assert.strictEqual(HolidayCN.paperDates('1月28日至2月4日放假', 2025).length, 8);
  assert.deepStrictEqual(HolidayCN.paperDates('1月1日至3日放假', 2026),
    ['2026-01-01', '2026-01-02', '2026-01-03']);
  assert.deepStrictEqual(HolidayCN.paperDates('12月30日至1月1日放假', 2026),
    ['2026-12-30', '2026-12-31', '2027-01-01']);
  assert.deepStrictEqual(HolidayCN.paperDates('2022年12月31日至2023年1月2日放假', 2023),
    ['2022-12-31', '2023-01-01', '2023-01-02']);
});

t('非放假条目、缺年份、乱文本都不会误判', () => {
  assert.strictEqual(HolidayCN.parsePaper('随便一段没有编号的话', 2028).days.length, 0);
  assert.strictEqual(HolidayCN.parsePaper('', 2028).days.length, 0);
  assert.strictEqual(HolidayCN.parsePaper('一、元旦：1月1日放假。', 0).days.length, 0, '年份必须给');
  /* 前言里的「自2025年1月1日起」不在编号段内，不能算成 1 月 1 日之外的假期 */
  const doc = HolidayCN.parsePaper(paperOf(2025), 2025);
  assert.strictEqual(doc.days.some(d => d.date === '2025-01-02'), false);
});

t('从 gov.cn 真实网页抓正文：2027 年公告解析结果与内置一致', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'paper-2027.html'), 'utf8');
  const txt = HolidayCN.paperTextOf(html);
  assert.ok(txt.length > 500, '正文长度只有 ' + txt.length);
  assert.ok(txt.indexOf('国务院办公厅关于2027年') >= 0, '标题没剥出来');
  assert.strictEqual(txt.indexOf('<'), -1, '标签没剥干净');
  assert.strictEqual(txt.indexOf('&nbsp;'), -1, 'HTML 实体没还原');
  const doc = HolidayCN.parsePaper(txt, 2027);
  assert.strictEqual(doc.sections, 7);
  assert.strictEqual(doc.days.length, 34);
  const pOff = doc.days.filter(d => d.isOffDay).map(d => d.date).sort();
  const bOff = [];
  for (let d = new Date(2027, 0, 1); d.getFullYear() === 2027; d.setDate(d.getDate() + 1)) {
    const k = HolidayCN.keyOf(d);
    if (HolidayCN.info(k).kind === 'holiday') bOff.push(k);
  }
  assert.deepStrictEqual(pOff, bOff, '抓网页解析出来的假期要和内置一致');
});

t('paperTextOf 边界：br 转换行、实体还原、没有容器就整页转文本', () => {
  const html = '<div id="UCAP-CONTENT"><p>一、元旦：1月1日<br/>放假，共1天。</p>' +
    '<p>二、春节：2月10日&nbsp;至17日放假。</p></div>';
  const t = HolidayCN.paperTextOf(html);
  assert.ok(t.indexOf('\n') >= 0, 'br 要变成换行');
  assert.strictEqual(t.indexOf('\u00a0'), -1, 'nbsp 要换成普通空格');
  assert.strictEqual(HolidayCN.paperTextOf(''), '');
  assert.strictEqual(HolidayCN.paperTextOf(null), '');
  const noBox = HolidayCN.paperTextOf('<html><body><p>一、元旦：1月1日放假。</p></body></html>');
  assert.ok(noBox.indexOf('一、元旦') >= 0, '没有 UCAP-CONTENT 时退回整页转文本');
});

t('解析结果能直接 merge：假设的 2028 文本立刻生效，reset 可回滚', () => {
  const doc = HolidayCN.parsePaper('一、元旦：1月1日（周六）至3日（周一）放假调休，共3天。1月8日（周六）上班。', 2028);
  assert.strictEqual(doc.days.length, 4);
  HolidayCN.merge(doc);
  assert.strictEqual(HolidayCN.info('2028-01-01').kind, 'holiday');
  assert.strictEqual(HolidayCN.info('2028-01-08').kind, 'makeup');
  HolidayCN.reset();
  assert.strictEqual(HolidayCN.info('2028-01-01').kind, 'weekend');
});

/* ============ 自动获取：窗口 / 节流 / 校验 / 抓取状态机 ============ */
t('auto.window：11–12 月抓明年，1–2 月补当年，3–10 月不打扰', () => {
  const W = d => HolidayCN.auto.window(new Date(d + 'T10:00:00'));
  assert.deepStrictEqual(W('2026-06-15'), null);
  assert.deepStrictEqual(W('2026-10-31'), null);
  assert.deepStrictEqual(W('2026-11-01'), { year: 2027, phase: 'main' });
  assert.deepStrictEqual(W('2026-12-31'), { year: 2027, phase: 'main' });
  assert.deepStrictEqual(W('2027-01-01'), { year: 2027, phase: 'catchup' });
  assert.deepStrictEqual(W('2027-02-28'), { year: 2027, phase: 'catchup' });
  assert.deepStrictEqual(W('2027-03-01'), null);
});

t('auto.nextOpen：窗口外给出下一个 11/1，窗口内为 null', () => {
  assert.strictEqual(HolidayCN.auto.nextOpen(new Date('2027-06-15T10:00:00')), '2027-11-01');
  assert.strictEqual(HolidayCN.auto.nextOpen(new Date('2026-11-15T10:00:00')), null);
  assert.strictEqual(HolidayCN.auto.nextOpen(new Date('2027-03-01T10:00:00')), '2027-11-01');
});

t('auto.status：已覆盖年份标 covered，窗口外 year 为 null', () => {
  const a = HolidayCN.auto.status(new Date('2026-11-15T10:00:00'));
  assert.strictEqual(a.year, 2027);
  assert.strictEqual(a.covered, true);
  assert.strictEqual(a.on, true);
  const b = HolidayCN.auto.status(new Date('2027-06-15T10:00:00'));
  assert.strictEqual(b.year, null);
  assert.strictEqual(b.nextOpen, '2027-11-01');
});

t('auto.searchUrl：检索参数与 holiday-cn 的 fetch.py 一致', () => {
  const u = new URL(HolidayCN.auto.searchUrl(2028));
  assert.strictEqual(u.host, 'sousuo.www.gov.cn');
  assert.strictEqual(u.pathname, '/search-gov/data');
  assert.strictEqual(u.searchParams.get('t'), 'zhengcelibrary_gw');
  assert.strictEqual(u.searchParams.get('q'), '假期 2028');
  assert.strictEqual(u.searchParams.get('pcodeJiguan'), '国办发明电');
  assert.strictEqual(u.searchParams.get('puborg'), '国务院办公厅');
  assert.strictEqual(u.searchParams.get('filetype'), '通知');
});

t('auto.sane：日期太少或缺元旦/国庆都判为不可信', () => {
  const mk = (arr) => ({ year: 2028, days: arr.map(k => ({ name: '', date: k, isOffDay: true })) });
  const many = [];
  for (let i = 1; i <= 20; i++) many.push('2028-03-' + String(i).padStart(2, '0'));
  assert.strictEqual(HolidayCN.auto.sane(mk(many), 2028), false, '缺元旦/国庆应拒收');
  const ok = many.slice();
  ok.push('2028-01-01', '2028-10-01');
  assert.strictEqual(HolidayCN.auto.sane(mk(ok), 2028), true);
  assert.strictEqual(HolidayCN.auto.sane(mk(['2028-01-01', '2028-10-01']), 2028), false, '少于 15 天应拒收');
  assert.strictEqual(HolidayCN.auto.sane(null, 2028), false);
});

/* 注意：下面这一条把「自动获取」所有会碰 global.fetch / AUTO 状态的场景串在一起跑。
   测试 runner 是并发执行异步用例的，拆开写会互相踩 fetch 和状态。 */
t('auto.run 全状态机：done 不联网 / outside 不联网 / pending / ok 入库 / 节流 / 关闭 / 手动', async () => {
  const realFetch = global.fetch;
  const paper = require('fs').readFileSync(require('path').join(__dirname, 'fixtures/paper-2027.html'), 'utf8');
  let called = 0;
  try {
    /* ① 已覆盖 → done，一个请求都不发 */
    global.fetch = () => { called++; return Promise.reject(new Error('不该联网')); };
    HolidayCN.auto.reset();
    const r0 = await HolidayCN.auto.run({ now: new Date('2026-11-15T10:00:00') });
    assert.strictEqual(r0.status, 'done');
    assert.strictEqual(r0.year, 2027);
    assert.strictEqual(called, 0, '已就绪时不应联网');

    /* ② 3–10 月 → outside，不发请求 */
    const rOut = await HolidayCN.auto.run({ now: new Date('2047-06-15T10:00:00') });
    assert.strictEqual(rOut.status, 'outside');
    assert.strictEqual(called, 0, '窗口外不应联网');

    /* ③ 关掉开关 → off，不发请求；手动 force 仍可抓 */
    HolidayCN.auto.setOn(false);
    assert.strictEqual(HolidayCN.auto.status(new Date('2045-11-10T09:00:00')).on, false);
    global.fetch = () => { called++; return Promise.resolve({ ok: true, json: () => Promise.resolve({ searchVO: null }) }); };
    const rOff = await HolidayCN.auto.run({ year: 2046, now: new Date('2045-11-10T09:00:00') });
    assert.strictEqual(rOff.status, 'off');
    assert.strictEqual(called, 0, '开关关闭时不应联网');
    const rForce = await HolidayCN.auto.run({ year: 2046, force: true, now: new Date('2045-11-10T09:00:00') });
    assert.strictEqual(rForce.status, 'pending', '手动 force 仍可抓');
    HolidayCN.auto.setOn(true);

    /* ④ 公告未发布 */
    let hits = 0;
    global.fetch = () => { hits++; return Promise.resolve({ ok: true, json: () => Promise.resolve({ code: 200, searchVO: null }) }); };
    HolidayCN.auto.reset();
    const r1 = await HolidayCN.auto.run({ year: 2041, force: true, now: new Date('2040-11-10T09:00:00') });
    assert.strictEqual(r1.status, 'pending');
    assert.strictEqual(r1.tries, 1);
    let st = HolidayCN.auto.status(new Date('2040-11-10T09:00:00'));
    assert.strictEqual(st.triedToday, true);
    assert.strictEqual(st.note, 'notfound');

    /* ② 同一天再跑 → 节流，不再发请求 */
    const before = hits;
    const r2 = await HolidayCN.auto.run({ year: 2041, now: new Date('2040-11-10T18:00:00') });
    assert.strictEqual(r2.status, 'throttled', '同一天第二次应被节流');
    assert.strictEqual(hits, before, '节流时不应再发请求');

    /* ③ 换一天 → 重新尝试 */
    const r3 = await HolidayCN.auto.run({ year: 2041, now: new Date('2040-11-11T09:00:00') });
    assert.strictEqual(r3.status, 'pending', '第二天应重新尝试');

    /* ④ 公告已发布：检索 → 抓正文 → 解析 → 入库 */
    global.fetch = (url) => {
      if (String(url).indexOf('search-gov') >= 0) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({
          code: 200, searchVO: { listVO: [
            { title: '国务院办公厅关于<em>2027</em>年部分节假日安排的通知', url: 'https://www.gov.cn/zhengce/zhengceku/x.htm' }
          ] }
        }) });
      }
      return Promise.resolve({ ok: true, text: () => Promise.resolve(paper) });
    };
    HolidayCN.auto.reset();
    HolidayCN.reset();
    const r4 = await HolidayCN.auto.run({ year: 2027, force: true, now: new Date('2026-11-15T10:00:00') });
    assert.strictEqual(r4.status, 'ok');
    assert.ok(r4.days >= 30, '解析出的日期数异常：' + r4.days);
    st = HolidayCN.auto.status(new Date('2026-11-15T10:00:00'));
    assert.strictEqual(st.note, 'ok');
    assert.ok(st.okAt > 0);
    assert.strictEqual(HolidayCN.info('2027-02-06').kind, 'holiday', '写入后应能查到春节');
  } finally {
    global.fetch = realFetch;
    HolidayCN.auto.reset();
    HolidayCN.reset();
  }
});

/* ================= PlanImport · 工作安排导入 ================= */
group('PlanImport · 工作安排导入');
t('日期解析：常见格式与 Excel 序列号能读，缺年份拒绝', () => {
  assert.strictEqual(PlanImport.parseDate('2024/12/2'), '2024-12-02');
  assert.strictEqual(PlanImport.parseDate('2024-12-02周一'), '2024-12-02');
  assert.strictEqual(PlanImport.parseDate('2024.12.2'), '2024-12-02');
  assert.strictEqual(PlanImport.parseDate('2024年12月2日'), '2024-12-02');
  assert.strictEqual(PlanImport.parseDate('20241202'), '2024-12-02');
  assert.strictEqual(PlanImport.parseDate('45658'), '2025-01-01');
  assert.strictEqual(PlanImport.parseDate('12/2'), '');
  assert.strictEqual(PlanImport.parseDate(''), '');
});
t('时段解析：上午 / 下午 / 晚上 / 全天与英文缩写', () => {
  assert.strictEqual(PlanImport.parsePeriod('上午'), 'morning');
  assert.strictEqual(PlanImport.parsePeriod('下午'), 'afternoon');
  assert.strictEqual(PlanImport.parsePeriod('晚上'), 'evening');
  assert.strictEqual(PlanImport.parsePeriod('全天'), 'allday');
  assert.strictEqual(PlanImport.parsePeriod('am'), 'morning');
  assert.strictEqual(PlanImport.parsePeriod('PM'), 'afternoon');
});
t('表头映射：工作安排 sheet 的中文列逐列命中', () => {
  const h = ['日期', '星期', '重要', '客户', '编号', '项目名称', '项目经理', '实施人员', '工作内容', '工作反馈', 'CASE', '影响范围'];
  const m = PlanImport.guessMapping(h);
  assert.strictEqual(m.date, 0);
  assert.strictEqual(m.weekday, 1);
  assert.strictEqual(m.client, 3);
  assert.strictEqual(m.code, 4);
  assert.strictEqual(m.project, 5);
  assert.strictEqual(m.manager, 6);
  assert.strictEqual(m.staff, 7);
  assert.strictEqual(m.title, 8);
  assert.strictEqual(m.feedback, 9);
  assert.strictEqual(m.caseNote, 10);
  assert.strictEqual(m.leftover, 11);
  assert.strictEqual(m.period, '');
});
t('buildPlans：空行、无效日期、无内容分别计数', () => {
  const h = ['日期', '工作内容'];
  const rows = [h, ['', ''], ['2024/12/2', ''], ['bad-date', '有内容但日期无效'], ['2024/12/3', '正常任务']];
  const r = PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects: [], people: [], existing: [], id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.invalid, 2);
  assert.strictEqual(r.blank, 1);
});
t('buildPlans：同表新建的项目被后续行复用，重复安排被剔除', () => {
  const h = ['日期', '编号', '项目名称', '工作内容'];
  const rows = [h,
    ['2024/12/2', 'ED001', '莲湾医院安全建设', 'NDR POC 部署'],
    ['2024/12/2', 'ED001', '莲湾医院安全建设', 'NDR POC 部署'],
    ['2024/12/3', 'ED001', '莲湾医院安全建设', '防火墙策略调整']];
  const r = PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects: [], people: [], existing: [], id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.skipped, 1);
  assert.strictEqual(r.newProjects.length, 1);
  assert.strictEqual(r.plans[0].projectId, r.plans[1].projectId);
});
t('buildPlans：按编号关联现有项目，实施人员按姓名匹配且支持括号备注', () => {
  const projects = [{ id: 'p1', name: '莲湾医院安全建设', code: 'ED001', manager: '黄瑞松' }];
  const people = [{ id: 'u1', name: '徐子涵' }, { id: 'u2', name: '黄瑞松' }];
  const h = ['日期', '编号', '项目名称', '项目经理', '实施人员', '工作内容'];
  const rows = [h, ['2024/12/2', 'ED001', '莲湾医院安全建设', '黄瑞松', '徐子涵(Mangmang)', '现场部署']];
  const r = PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects, people, existing: [], id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(r.plans[0].projectId, 'p1');
  assert.deepStrictEqual(r.plans[0].staffIds, ['u1']);
  assert.strictEqual(r.newProjects.length, 0);
});
t('buildPlans：有工作反馈按已完成；不新建项目时项目名写进备注', () => {
  const h = ['日期', '项目名称', '工作内容', '工作反馈'];
  const rows = [h, ['2024/12/2', '某项目', '装设备', '已完成'], ['2024/12/3', '某项目', '调策略', '']];
  const r = PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects: [], people: [], existing: [], createMissing: false,
    id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(r.plans[0].status, 'done');
  assert.strictEqual(r.plans[0].feedback.note, '已完成');
  assert.ok(r.plans[0].feedback.at > 0);
  assert.strictEqual(r.plans[1].status, 'todo');
  assert.ok(/项目：某项目/.test(r.plans[0].note));
  assert.strictEqual(r.newProjects.length, 0);
});
t('buildPlans：loose 去重忽略时段，exact 不去重', () => {
  const h = ['日期', '时段', '工作内容'];
  const rows = [h, ['2024/12/2', '上午', '联调'], ['2024/12/2', '下午', '联调']];
  const mk = dupBy => PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects: [], people: [], existing: [], dupBy,
    id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(mk('exact').added, 2);
  assert.strictEqual(mk('loose').added, 1);
});
t('buildPlans：与现有安排比对去重', () => {
  const existing = [{ id: 'old1', date: '2024-12-02', projectId: '', period: 'allday', title: 'NDR POC 部署' }];
  const h = ['日期', '工作内容'];
  const rows = [h, ['2024/12/2', 'NDR POC 部署'], ['2024/12/3', '其他']];
  const r = PlanImport.buildPlans(rows, 0, PlanImport.guessMapping(h), {
    projects: [], people: [], existing, id: (() => { let i = 0; return () => 'x' + (++i); })()
  });
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.skipped, 1);
});

/* ================= server/mdimg.js —— 截图落盘（按项目分文件夹） ================= */
group('server/mdimg.js：截图文件仓库');
const { createMdImgStore } = require(path.join(ROOT, 'server', 'mdimg.js'));
const imgTmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'wb-mdimg-unit-'));

t('put：图片落成真实文件，文件夹按项目名', () => {
  const st = createMdImgStore(imgTmp);
  const rec = st.put('p1', '华兴银行/割接', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.match(rec.id, /^[a-f0-9]{16}$/);
  assert.strictEqual(rec.folder, '华兴银行_割接');
  assert.ok(fs.existsSync(path.join(st.root, rec.file)));
  assert.strictEqual(fs.readFileSync(path.join(st.root, rec.file)).length, 4);
  assert.ok(fs.existsSync(path.join(st.root, 'index.json')));
});

t('put：文件名带时间 / 场景 / 内容项前缀', () => {
  const st = createMdImgStore(imgTmp);
  const rec = st.put('p9', '命名测试', 'image/jpeg', Buffer.from('n'), '20261116-191946_工作安排_现场情况');
  assert.strictEqual(rec.name, '20261116-191946_工作安排_现场情况');
  assert.match(path.basename(rec.file), /^20261116-191946_工作安排_现场情况_[a-f0-9]{4}\.jpg$/);
});

t('get / list / groups：记录与文件都能取回，并按项目归组', () => {
  const st = createMdImgStore(imgTmp);
  const a = st.put('p1', '华兴银行/割接', 'image/jpeg', Buffer.from('aa'));
  const b = st.put('p2', '广州期货', 'image/png', Buffer.from('bb'));
  assert.strictEqual(st.get(a.id).rec.projectId, 'p1');
  assert.strictEqual(st.get('notexist'), null);
  assert.ok(st.list().length >= 2);
  const g = st.groups().filter(x => x.projectId === 'p1')[0];
  assert.ok(g && g.count >= 1 && g.folder === '华兴银行_割接');
  assert.ok(st.get(b.id).file.endsWith('.png'));
});

t('同名项目不同 id 分成两个文件夹', () => {
  const st = createMdImgStore(imgTmp);
  const a = st.put('pa', '同名项目', 'image/jpeg', Buffer.from('a'));
  const b = st.put('pb', '同名项目', 'image/jpeg', Buffer.from('b'));
  assert.notStrictEqual(a.folder, b.folder);
});

t('remove：删文件与索引，get 变 null', () => {
  const st = createMdImgStore(imgTmp);
  const rec = st.put('p3', '删除测试', 'image/jpeg', Buffer.from('c'));
  const file = path.join(st.root, rec.file);
  assert.strictEqual(st.remove(rec.id), true);
  assert.strictEqual(fs.existsSync(file), false);
  assert.strictEqual(st.get(rec.id), null);
  assert.strictEqual(st.remove(rec.id), false);
});

t('uploadDir：可把截图指到 data 以外的指定文件夹', () => {
  const custom = path.join(imgTmp, 'custom-uploads');
  const st = createMdImgStore(imgTmp, custom);
  const rec = st.put('px', '自定义目录', 'image/jpeg', Buffer.from('z'));
  assert.strictEqual(st.root, path.resolve(custom));
  assert.ok(fs.existsSync(path.join(custom, rec.file)));
});

t('非法输入：空内容 / 非图片 / 超限一律拒绝', () => {
  const st = createMdImgStore(imgTmp);
  assert.throws(() => st.put('p', 'x', 'image/jpeg', Buffer.alloc(0)));
  assert.throws(() => st.put('p', 'x', 'text/plain', Buffer.from('x')));
  assert.throws(() => st.put('p', 'x', 'image/jpeg', Buffer.alloc(st.maxFile + 1)));
});

group('assetimport.js：硬件设备 / 账号增量导入');
const AH = ['项目名称', '设备类别', '品牌', '型号', '序列号', '资产编号', '实施阶段', '安装位置', '管理IP', '软件版本', '维保到期', '负责人', '备注'];
const CH = ['所属项目', '平台名称', '账号类型', '用户名', '密码', '登录地址', '权限', '状态', '到期日', '负责人', '备注'];
const FX_PROJ = [{ id: 'pj1', name: '星海供应链', code: 'XH-001' }, { id: 'pj2', name: '明远科技', code: 'MY-001' }];
const aMap = AssetImport.guessMapping(AH, AssetImport.ASSET_FIELDS);
const cMap = AssetImport.guessMapping(CH, AssetImport.ACCOUNT_FIELDS);

t('表头映射：设备与账号两组的列都能自动识别', () => {
  assert.strictEqual(aMap.sn, 4);
  assert.strictEqual(aMap.model, 3);
  assert.strictEqual(aMap.ip, 8);
  assert.strictEqual(aMap.warrantyEnd, 10);
  assert.strictEqual(cMap.platform, 1);
  assert.strictEqual(cMap.username, 3);
  assert.strictEqual(cMap.credential, 4);
});

t('解析：日期多格式 + 阶段 / 账号状态枚举', () => {
  assert.strictEqual(AssetImport.parseDate('2026/11/16'), '2026-11-16');
  assert.strictEqual(AssetImport.parseDate('2026-11-16'), '2026-11-16');
  assert.strictEqual(AssetImport.parseDate('2026年11月16日'), '2026-11-16');
  assert.strictEqual(AssetImport.parseDate('20261116'), '2026-11-16');
  assert.match(AssetImport.parseDate(46295), /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(AssetImport.parseDate('不是日期'), '');
  assert.strictEqual(AssetImport.stageKey('维保中'), 'warranty');
  assert.strictEqual(AssetImport.stageKey('待验收'), 'toAccept');
  assert.strictEqual(AssetImport.stageKey('unknown'), '');
  assert.strictEqual(AssetImport.accountStatusKey('停用'), 'disabled');
});

t('buildAssets：新增设备带项目关联 / 日期 / 枚举默认值', () => {
  const rows = [AH, ['星海供应链', '安全设备', 'H3C', 'F5000', 'SN-001', 'ZC-001', '维保中', '机房A', '10.20.1.1', 'R9153', '2027-11-16', '刘洋', '备注1']];
  const r = AssetImport.buildAssets(rows, 0, aMap, { projects: FX_PROJ, existing: [], id: () => 'new1' });
  assert.strictEqual(r.added, 1);
  const a = r.assets[0];
  assert.strictEqual(a.id, 'new1');
  assert.strictEqual(a.projectId, 'pj1');
  assert.strictEqual(a.stage, 'warranty');
  assert.strictEqual(a.warrantyEnd, '2027-11-16');
  assert.strictEqual(a.sn, 'SN-001');
  assert.deepStrictEqual(a.licenses, []);
});

t('buildAssets：重复 SN 更新已有，保留 id 与内部字段、空单元格不覆盖', () => {
  const old = { id: 'sa-old', sn: 'SN-001', model: '旧型号', stage: 'toArrive', note: '老备注', licenses: ['lic1'], stageLog: ['x'], owner: '老张' };
  const rows = [AH, ['星海供应链', '安全设备', 'H3C', '', 'SN-001', '', '维保中', '', '', '', '', '', '新备注']];
  const r = AssetImport.buildAssets(rows, 0, aMap, { projects: FX_PROJ, existing: [old], id: () => 'x' });
  assert.strictEqual(r.added, 0);
  assert.strictEqual(r.updated, 1);
  assert.strictEqual(r.updates[0].id, 'sa-old');
  const p = r.updates[0].patch;
  assert.strictEqual(p.model, undefined);
  assert.strictEqual(p.assetNo, undefined);
  assert.strictEqual(p.note, '新备注');
  assert.strictEqual(p.stage, 'warranty');
  Object.assign(old, p);
  assert.strictEqual(old.id, 'sa-old');
  assert.strictEqual(old.model, '旧型号');
  assert.deepStrictEqual(old.licenses, ['lic1']);
});

t('buildAssets：按资产编号去重，缺唯一键算无效', () => {
  const rows = [AH, ['', '', '', '', '', 'ZC-001', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '', '', '', '', '', '无编号设备']];
  const r = AssetImport.buildAssets(rows, 0, aMap, { projects: [], existing: [], dupBy: 'assetNo' });
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.invalid, 1);
  assert.strictEqual(r.preview[1]._act, 'invalid');
});

t('buildAssets：同一文件内第二行同 SN 更新第一行，不建两条', () => {
  const rows = [AH,
    ['', '', '', 'A 型号', 'SN-X', '', '待到货', '', '', '', '', '', ''],
    ['', '', '', 'B 型号', 'SN-X', '', '实施中', '', '', '', '', '', '']];
  const r = AssetImport.buildAssets(rows, 0, aMap, { projects: [], existing: [], id: i => 'id' + i });
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.updated, 1);
  assert.strictEqual(r.assets[0].model, 'A 型号');
  assert.strictEqual(r.updates[0].patch.model, 'B 型号');
});

t('buildAccounts：新增账号，平台/类型/状态/有效期落对字段', () => {
  const rows = [CH, ['明远科技', 'WAF 控制台', '系统管理员', 'admin_my', 'Pwd@2026', 'https://waf.cn', '安全管理员', '启用', '2027-05-01', '周敏', '备注']];
  const r = AssetImport.buildAccounts(rows, 0, cMap, { projects: FX_PROJ, existing: [], id: () => 'sc1' });
  assert.strictEqual(r.added, 1);
  const c = r.accounts[0];
  assert.strictEqual(c.id, 'sc1');
  assert.strictEqual(c.projectId, 'pj2');
  assert.strictEqual(c.accountType, '系统管理员');
  assert.strictEqual(c.status, 'active');
  assert.strictEqual(c.credential, 'Pwd@2026');
  assert.strictEqual(c.expireDate, '2027-05-01');
  assert.strictEqual(c.credEnc, 0);
});

t('buildAccounts：重复平台+用户名更新已有，凭据加密标记不被自动改写', () => {
  const old = { id: 'sc-old', platform: 'WAF 控制台', username: 'admin_my', credential: 'enc:v1:xx:yy', credEnc: 1, assetId: 'sa1', role: '旧角色' };
  const rows = [CH, ['', 'WAF 控制台', '', 'admin_my', '', '', '新角色', '停用', '', '', '新备注']];
  const r = AssetImport.buildAccounts(rows, 0, cMap, { projects: [], existing: [old] });
  assert.strictEqual(r.added, 0);
  assert.strictEqual(r.updated, 1);
  const p = r.updates[0].patch;
  assert.strictEqual(p.role, '新角色');
  assert.strictEqual(p.status, 'disabled');
  assert.strictEqual(p.note, '新备注');
  assert.strictEqual(p.credential, undefined);
  assert.strictEqual(p.credEnc, undefined);
  Object.assign(old, p);
  assert.strictEqual(old.id, 'sc-old');
  assert.strictEqual(old.assetId, 'sa1');
  assert.strictEqual(old.credEnc, 1);
});

t('buildAccounts：仅用户名去重可跨项目命中，项目未匹配单独计数', () => {
  const old = [{ id: 'sc-a', platform: '旧平台', username: 'admin', projectId: 'pj1' }];
  const rows = [CH,
    ['', '新平台', '', 'admin', '', '', '', '', '', '', ''],
    ['不存在的项目', '别的平台', '', 'other', '', '', '', '', '', '', '']];
  const r = AssetImport.buildAccounts(rows, 0, cMap, { projects: FX_PROJ, existing: old, dupBy: 'user' });
  assert.strictEqual(r.updated, 1);
  assert.strictEqual(r.added, 1);
  assert.strictEqual(r.unmatched, 1);
});

/* ---- 导出表格 → 原样回导：字段表必须覆盖导出的每一列 ---- */
const EXP_AH = ['序列号SN（唯一）', '设备指纹HASH', '设备型号', '资产编号', '产品类别', '品牌', '软件版本',
  '特征库版本', '授权类型', '维保服务等级', '实施阶段', '停留天数', '到货日', '上架日', '上线日', '验收日',
  '验收单号', '维保开始', '维保到期', '维保状态', '安装位置', 'IP', '关联项目', '责任人',
  'License数', 'License清单', '备注'];
const EXP_CH = ['平台/系统', '账号类型', '账号', '凭据', '登录地址', '权限角色', '状态', '有效期至',
  '关联项目', '关联设备', '责任人', '备注'];

t('导入字段覆盖导出表头：HASH / 维保 / 验收单号 / 责任人 都能对上', () => {
  const m = AssetImport.guessMapping(EXP_AH, AssetImport.ASSET_FIELDS);
  assert.strictEqual(m.sn, 0);
  assert.strictEqual(m.hash, 1);
  assert.strictEqual(m.model, 2);
  assert.strictEqual(m.assetNo, 3);
  assert.strictEqual(m.category, 4);
  assert.strictEqual(m.swVersion, 6);
  assert.strictEqual(m.sigVersion, 7);
  assert.strictEqual(m.licType, 8);
  assert.strictEqual(m.svcLevel, 9);
  assert.strictEqual(m.stage, 10);
  assert.strictEqual(m.arrivedAt, 12);
  assert.strictEqual(m.acceptedAt, 15);
  assert.strictEqual(m.acceptNo, 16);
  assert.strictEqual(m.warrantyStart, 17);
  assert.strictEqual(m.warrantyEnd, 18);
  assert.strictEqual(m.location, 20);
  assert.strictEqual(m.ip, 21);
  assert.strictEqual(m.project, 22);
  assert.strictEqual(m.owner, 23);
  assert.strictEqual(m.note, 26);
});

t('导出里的计算列（停留天数 / 维保状态 / License）不会被误映射', () => {
  const m = AssetImport.guessMapping(EXP_AH, AssetImport.ASSET_FIELDS);
  const used = Object.keys(m).map(k => m[k]).filter(v => v !== '' && v != null);
  [11, 19, 24, 25].forEach(i => assert.ok(used.indexOf(i) < 0, '第 ' + i + ' 列不该被映射'));
  const mc = AssetImport.guessMapping(EXP_CH, AssetImport.ACCOUNT_FIELDS);
  assert.strictEqual(mc.platform, 0);
  assert.strictEqual(mc.asset, 9);
  assert.strictEqual(mc.owner, 10);
});

t('回导新增设备：HASH / 到货日 / 验收单号 / 维保起止 全部落库', () => {
  const m = AssetImport.guessMapping(EXP_AH, AssetImport.ASSET_FIELDS);
  const row = ['SN-900', 'FP-ABC', 'ADS-NX5', 'ZC-9', 'ADS', '绿盟', 'V3.1', 'SIG-9', '永久', '金牌',
    '维保中', '12', '2026-01-02', '2026-01-03', '2026-01-04', '2026-02-01', 'YS-001',
    '2026-02-02', '2029-02-02', '有效', '机房A', '10.0.0.9', '星海供应链', '刘洋', '2', 'A | B', '备注'];
  const r = AssetImport.buildAssets([EXP_AH, row], 0, m, { projects: FX_PROJ, existing: [], id: () => 'na1' });
  assert.strictEqual(r.added, 1);
  const a = r.assets[0];
  assert.strictEqual(a.hash, 'FP-ABC');
  assert.strictEqual(a.arrivedAt, '2026-01-02');
  assert.strictEqual(a.acceptedAt, '2026-02-01');
  assert.strictEqual(a.acceptNo, 'YS-001');
  assert.strictEqual(a.warrantyStart, '2026-02-02');
  assert.strictEqual(a.warrantyEnd, '2029-02-02');
  assert.strictEqual(a.stage, 'warranty');
  assert.strictEqual(a.projectId, 'pj1');
  assert.strictEqual(a.owner, '刘洋');
});

t('回导更新设备：空列不覆盖，HASH 与日期按填值列覆盖', () => {
  const old = { id: 'sa-1', sn: 'SN-900', hash: 'FP-OLD', arrivedAt: '2025-01-01',
    acceptNo: 'YS-OLD', warrantyEnd: '2027-01-01', licenses: ['lic1'] };
  const m = AssetImport.guessMapping(EXP_AH, AssetImport.ASSET_FIELDS);
  const row = ['SN-900', 'FP-NEW', '', '', '', '', '', '', '', '', '', '',
    '', '', '', '', '', '', '2030-12-31', '', '', '', '', '', '', '', ''];
  const r = AssetImport.buildAssets([EXP_AH, row], 0, m, { projects: [], existing: [old] });
  assert.strictEqual(r.updated, 1);
  const p = r.updates[0].patch;
  assert.strictEqual(p.hash, 'FP-NEW');
  assert.strictEqual(p.warrantyEnd, '2030-12-31');
  assert.strictEqual(p.arrivedAt, undefined);
  assert.strictEqual(p.acceptNo, undefined);
});

t('账号「关联设备」按 SN 或型号回填 assetId', () => {
  const m = AssetImport.guessMapping(EXP_CH, AssetImport.ACCOUNT_FIELDS);
  const rows = [EXP_CH,
    ['WAF 控制台', '系统管理员', 'admin', 'p', '', '管理员', '启用', '', '', 'SN-001', '刘洋', ''],
    ['VPN', '运维账号', 'ops', 'p', '', '运维', '启用', '', '', 'ADS-NX5', '刘洋', '']];
  const assets = [{ id: 'sa1', sn: 'SN-001', model: 'F5000' }, { id: 'sa2', sn: 'SN-777', model: 'ADS-NX5' }];
  const r = AssetImport.buildAccounts(rows, 0, m, { projects: [], assets: assets, existing: [], id: i => 'sc' + i });
  assert.strictEqual(r.accounts[0].assetId, 'sa1');
  assert.strictEqual(r.accounts[1].assetId, 'sa2', '型号兜底也能对上设备');
});

t('导出用的 ****** 掩码不会覆盖已有密码', () => {
  const m = AssetImport.guessMapping(EXP_CH, AssetImport.ACCOUNT_FIELDS);
  const old = { id: 'sc1', platform: 'WAF 控制台', username: 'admin', credential: 'enc:v1:aa:bb', credEnc: 1 };
  const r = AssetImport.buildAccounts([EXP_CH, ['WAF 控制台', '', 'admin', '******', '', '', '', '', '', '', '', '']],
    0, m, { projects: [], existing: [old], assets: [] });
  assert.strictEqual(r.updated, 1);
  assert.strictEqual(r.updates[0].patch.credential, undefined, '掩码不该被当成新密码');
  assert.ok(AssetImport.isMasked('******'));
  assert.ok(!AssetImport.isMasked('Pwd@2026'));
});

/* ================= SearchLogic ================= */
group('SearchLogic · 全局搜索分桶');
const SL_LABELS = {
  planPeriod: { morning: { label: '上午' }, allday: { label: '全天' } },
  logKind: { issue: { label: '问题' }, todo: { label: '待办' }, note: { label: '备忘' }, work: { label: '小事' } },
  logStatus: { open: { label: '待处理' }, resolved: { label: '已解决' } },
  batchStatus: { sent: { label: '已发出' } },
  knowledgeCat: { case: { label: '故障案例' } },
  attachKind: { pdf: { label: 'PDF' }, other: { label: '文件' } },
  ticketStatus: { open: { label: '已报单' }, waiting: { label: '待厂商回复' } },
  resKind: { link: { label: '链接' }, note: { label: '文本' } }
};
function searchData() {
  return {
    projects: [{ id: 'p1', name: '防火墙割接', code: 'FW-01', client: { company: '奇安集团', contact: '王总' }, manager: '陈磊' }],
    plans: [{ id: 'pl1', projectId: 'p1', date: '2026-11-10', period: 'morning', title: '割接前检查', staff: '刘洋', note: '含策略备份', caseNote: '注意窗口期' }],
    logs: [
      { id: 'l1', projectId: 'p1', kind: 'issue', status: 'open', date: '2026-11-09', title: '策略未生效', detail: 'NAT 不通', solution: '', owner: '孙浩' },
      { id: 'l2', projectId: 'p1', kind: 'todo', status: 'open', date: '2026-11-09', title: '补齐验收单', detail: '', owner: '' },
      { id: 'l3', projectId: 'p1', kind: 'note', status: 'open', date: '2026-11-09', title: '机房准入备忘', detail: '', owner: '' },
      { id: 'l4', projectId: 'p1', kind: 'work', status: 'resolved', date: '2026-11-09', title: '补发 IPS 升级包', detail: '客户已确认收到', owner: '' },
      /* 外部支持单已并入问题：带 ticket 的 log 同时进 issue / ticket 两个桶 */
      { id: 'l5', projectId: 'p1', assetId: 'a1', kind: 'issue', status: 'open', date: '2026-11-09', title: '板卡告警', detail: '槽位2 异常',
        solution: '', owner: '', updates: [{ text: '已远程收集诊断' }],
        ticket: { no: 'CASE-H3C-001', vendor: 'H3C', contact: '李工', chatName: '', type: 'fault', openedAt: 0, closedAt: 0 } }
    ],
    resources: [
      { id: 'r1', title: '堡垒机跳板地址', kind: 'link', url: 'https://jumphost', note: '运维入口', group: '运维', body: '' }
    ],
    people: [{ id: 'pe1', name: '刘洋', code: 'ENG-01', department: '安全交付部', role: '实施工程师', phone: '13800001111' }],
    assets: [{ id: 'a1', projectId: 'p1', model: 'F5000-AI', sn: 'XH-HW-001', hash: 'H1', assetNo: 'ZC-9', location: 'A机房', ip: '10.0.0.1', brand: 'H3C', swVersion: 'R9660', sigVersion: 'S1', licType: '永久授权', svcLevel: '金牌' }],
    accounts: [{ id: 'c1', platform: 'WAF 控制台', username: 'admin', role: '系统管理员', url: 'https://waf', accountType: '系统管理员' }],
    batches: [{ id: 'b1', month: '2026-11', managerName: '王经理', status: 'sent', planIds: ['pl1'] }],
    knowledge: [{ id: 'k1', projectId: 'p1', category: 'case', title: '防火墙 NAT 排障', summary: '摘要', body: '正文', tags: ['NAT', '排障'], updatedAt: 1700000000000 }],
    attachments: [{ id: 'at1', name: '拓扑图.pdf', size: 1024, kind: 'pdf', note: '最终版', links: [{ type: 'project', id: 'p1' }] }],
    tickets: []  // 旧表已停用：外部单只在 logs[].ticket 里
  };
}
function searchEnv(d) {
  return {
    find: {
      projectById: id => d.projects.find(p => p.id === id),
      assetById: id => d.assets.find(a => a.id === id)
    },
    text: { lic: () => '证书号 CERT-42', linkLabels: (t, id) => ((d.projects.find(p => p.id === id) || {}).name || '') },
    fmt: { cn: k => 'CN(' + k + ')', time: ts => 'T(' + ts + ') 00:00', bytes: n => n + 'B' },
    labels: SL_LABELS,
    periodOf: p => (SL_LABELS.planPeriod[p.period] ? p.period : 'allday')
  };
}

t('空关键词返回全空分组', () => {
  const r = SearchLogic.hits(searchData(), '   ', searchEnv(searchData()));
  assert.ok(Object.keys(r).every(k => Array.isArray(r[k]) && r[k].length === 0));
});

t('项目按名称 / 代号 / 客户 / 联系人 / 经理命中', () => {
  const d = searchData();
  assert.equal(SearchLogic.hits(d, '割接', searchEnv(d)).project.length, 1);
  assert.equal(SearchLogic.hits(d, 'fw-01', searchEnv(d)).project.length, 1, '代号大小写不敏感');
  assert.equal(SearchLogic.hits(d, '奇安', searchEnv(d)).project.length, 1);
  assert.equal(SearchLogic.hits(d, '王总', searchEnv(d)).project.length, 1);
  assert.equal(SearchLogic.hits(d, '陈磊', searchEnv(d)).project.length, 1);
});

t('安排按标题 / 人员 / 备注 / caseNote 命中，sub 带期间与项目名', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, '窗口期', e).plan.length, 1);
  assert.equal(SearchLogic.hits(d, '刘洋', e).plan.length, 1);
  const r = SearchLogic.hits(d, '检查', e);
  assert.equal(r.plan.length, 1);
  assert.ok(r.plan[0].sub.indexOf('CN(2026-11-10) 上午 · 防火墙割接') === 0);
});

t('安排的「工作总结 / 现场情况」「遗留问题」单独成行，按这两处也能搜到', () => {
  const d = searchData();
  d.plans[0].caseNote = '> 2026-11-10 09:00 现场情况：\n**割接** 完成，业务回归通过\n![截图](/api/attach/x.png)';
  d.plans[0].leftover = '遗留：下周复核阈值';
  const e = searchEnv(d);
  const r = SearchLogic.hits(d, '业务回归通过', e);
  assert.equal(r.plan.length, 1, '按现场情况里的句子命中');
  const kv = {};
  r.plan[0].detail.forEach(x => { kv[x.k] = x.v; });
  assert.ok(/业务回归通过/.test(kv['工作总结 / 现场情况'] || ''), '结果里列出工作总结');
  assert.ok(!/[>*#]|!\[/.test(kv['工作总结 / 现场情况'] || ''), '展示时 Markdown 已压平');
  assert.equal(kv['备注'], '含策略备份', '备注不再顶掉总结');
  assert.equal(SearchLogic.hits(d, '下周复核阈值', e).plan.length, 1, '按遗留问题命中');
});

t('问题 / 待办 / 备忘按 kind 分桶', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, 'NAT', e).issue.length, 1);
  assert.equal(SearchLogic.hits(d, '验收单', e).todo.length, 1);
  assert.equal(SearchLogic.hits(d, '准入', e).memo.length, 1);
  assert.equal(SearchLogic.hits(d, '孙浩', e).issue.length, 1, '按跟进人命中问题');
});

t('小事单独成桶，不再混进问题', () => {
  const d = searchData();
  const e = searchEnv(d);
  const r = SearchLogic.hits(d, '补发', e);
  assert.equal(r.work.length, 1);
  assert.equal(r.issue.length, 0, '小事不能被当成问题搜出来');
  assert.equal(r.work[0].sub.indexOf('小事'), 0, '分组副标题写明是小事');
});

t('常用资源按标题 / 地址 / 备注 / 分组命中', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, '跳板', e).resource.length, 1);
  assert.equal(SearchLogic.hits(d, 'jumphost', e).resource.length, 1);
  assert.equal(SearchLogic.hits(d, '运维入口', e).resource.length, 1);
  assert.equal(SearchLogic.hits(d, '运维', e).resource[0].sub.indexOf('链接') > 0, true, '副标题带类型');
});

t('人员按工号 / 部门 / 电话命中', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, 'eng-01', e).person.length, 1);
  assert.equal(SearchLogic.hits(d, '安全交付部', e).person.length, 1);
  assert.equal(SearchLogic.hits(d, '13800001111', e).person.length, 1);
});

t('设备按 SN / IP / 授权文本命中，detail 带 SN 与 HASH', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, 'xh-hw-001', e).asset.length, 1);
  assert.equal(SearchLogic.hits(d, '10.0.0.1', e).asset.length, 1);
  assert.equal(SearchLogic.hits(d, 'CERT-42', e).asset.length, 1, '注入的 License 搜索文本参与命中');
  const hit = SearchLogic.hits(d, 'H1', e).asset[0];
  const kv = Object.fromEntries((hit.detail || []).map(x => [x.k, x.v]));
  assert.equal(kv['序列号 SN'], 'XH-HW-001');
  assert.equal(kv['硬件 HASH'], 'H1');
  assert.equal(kv['关联项目'], '防火墙割接 · FW-01', '关联项目带编号，同名项目才分得清');
});

t('账号 / 批次 / 知识（含标签）/ 交付物（含关联名）命中', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, 'waf', e).account.length, 1);
  assert.equal(SearchLogic.hits(d, '王经理', e).batch.length, 1);
  assert.equal(SearchLogic.hits(d, '排障', e).knowledge.length, 1);
  assert.equal(SearchLogic.hits(d, '最终版', e).attach.length, 1);
  assert.equal(SearchLogic.hits(d, '防火墙割接', e).attach.length, 1, '交付物按关联实体名命中');
  const acc = SearchLogic.hits(d, 'waf', e).account[0];
  const kv = Object.fromEntries((acc.detail || []).map(x => [x.k, x.v]));
  assert.equal(kv['平台 / 系统'], 'WAF 控制台');
  assert.equal(kv['账号'], 'admin');
  assert.equal(kv['权限'], '系统管理员');
  assert.ok(!JSON.stringify(acc.detail).match(/credential|密码|password/i), '纯逻辑层不带凭据字段');
});

t('支持单按工单号 / 厂商 / 对接人 / 跟进文本 / 关联项目与设备命中（新：logs[].ticket）', () => {
  const d = searchData();
  const e = searchEnv(d);
  assert.equal(SearchLogic.hits(d, 'case-h3c-001', e).ticket.length, 1);
  assert.equal(SearchLogic.hits(d, 'h3c', e).ticket.length, 1);
  assert.equal(SearchLogic.hits(d, '李工', e).ticket.length, 1);
  assert.equal(SearchLogic.hits(d, '收集诊断', e).ticket.length, 1);
  assert.equal(SearchLogic.hits(d, '防火墙割接', e).ticket.length, 1);
  assert.equal(SearchLogic.hits(d, 'XH-HW-001', e).ticket.length, 1, '按关联设备 SN 命中支持单');
  const hit = SearchLogic.hits(d, 'case-h3c-001', e).ticket[0];
  assert.equal(hit.id, 'l5', 'ticket 桶的 id 就是问题 id，点开走同一个详情');
  const kv = Object.fromEntries((hit.detail || []).map(x => [x.k, x.v]));
  assert.equal(kv['工单号'], 'CASE-H3C-001');
  assert.equal(kv['状态'], '待处理', '状态走问题的 LOG_STATUS，不再是旧 TICKET_STATUS');
  assert.equal(SearchLogic.hits(d, '板卡告警', e).issue.length, 1, '按标题搜同时进 issue 桶（同一条问题）');
  assert.equal(SearchLogic.hits(d, '板卡告警', e).ticket.length, 1, '按标题搜也进 ticket 桶');
});

t('无命中返回全空分组', () => {
  const r = SearchLogic.hits(searchData(), '不存在的关键词xyz', searchEnv(searchData()));
  assert.ok(Object.keys(r).every(k => r[k].length === 0));
});

/* ================= TimelineLogic ================= */
group('TimelineLogic · 项目时间线聚合');
const TL_LABELS = {
  planPeriod: { morning: { label: '上午' }, allday: { label: '全天' } },
  planStatus: { todo: { label: '待执行' }, done: { label: '已完成' } },
  logKind: { issue: { label: '问题' } },
  logStatus: { open: { label: '待处理' }, resolved: { label: '已解决' } },
  assetStage: { toMount: { label: '待上架' }, installing: { label: '实施中' } },
  attachKind: { pdf: { label: 'PDF' }, other: { label: '文件' } },
  knowledgeCat: { case: { label: '故障案例' } },
  ticketType: { fault: { label: '故障报修' } },
  ticketStatus: { open: { label: '已报单' } }
};
function tlData() {
  return {
    projects: [{ id: 'p1', name: '割接' }],
    plans: [{ id: 'pl1', projectId: 'p1', date: '2026-11-10', period: 'morning', status: 'done', title: '割接前检查', createdAt: 100, completedAt: 200 }],
    logs: [
      { id: 'l1', projectId: 'p1', date: '2026-11-09', kind: 'issue', status: 'resolved', title: '策略未生效', updates: [{ at: 300, text: '已修复'.repeat(20), status: 'resolved' }] },
      /* 外部支持单并入问题：带 ticket 的 log，一条记录 + 一条跟进 */
      { id: 'l2', projectId: 'p1', date: '2026-11-09', kind: 'issue', status: 'open', title: '板卡告警',
        openedAt: 700, updates: [{ at: 800, text: '跟进', status: 'open' }],
        ticket: { no: '', vendor: 'H3C', type: 'fault', openedAt: 700, closedAt: 0, contacts: [], fromTicket: '' } }
    ],
    assets: [{ id: 'a1', projectId: 'p1', sn: 'XH-1', model: 'F5000', stageLog: [{ date: '2026-11-05', from: 'toMount', to: 'installing' }], licenses: [{ name: 'lic-1.lic', uploadedAt: 400, expireAt: '2027-01-01' }] }],
    attachments: [{ id: 'at1', name: '拓扑.pdf', kind: 'pdf', size: 999, uploadedAt: 500, links: [{ type: 'project', id: 'p1' }] }],
    knowledge: [{ id: 'k1', projectId: 'p1', category: 'case', title: '排障笔记', updatedAt: 600 }],
    tickets: [],  // 旧表已停用：外部单只在 logs[].ticket 里
    events: [{ at: 900, subjectType: 'project', subjectId: 'p1', text: '项目已创建', links: [] }]
  };
}
function tlEnv() {
  return { labels: TL_LABELS, fmt: { cn: k => 'CN(' + k + ')', time: ts => 'T(' + ts + ')', bytes: n => n + 'B' } };
}

t('各实体聚合为时间线条目，种类齐全（含关联变更）', () => {
  const items = TimelineLogic.build(tlData(), 'p1', tlEnv());
  const kinds = items.map(x => x.kind);
  ['plan', 'log', 'asset', 'license', 'attach', 'knowledge', 'ticket', 'event'].forEach(k =>
    assert.ok(kinds.indexOf(k) >= 0, '缺少条目种类 ' + k));
  assert.equal(items.filter(x => x.kind === 'log').length, 2, '登记 + 跟进各一条');
  assert.equal(items.filter(x => x.kind === 'ticket').length, 2, '登记 + 支持单跟进各一条');
});

t('安排条目带上工作总结（CASE / 现场情况），Markdown 压成一行', () => {
  const d = tlData();
  d.plans[0].caseNote = '> 2026-11-10 09:00 现场情况：\n**割接完成**，业务回归通过\n![截图](/api/attach/x.png)';
  const items = TimelineLogic.build(d, 'p1', tlEnv());
  const plan = items.filter(x => x.kind === 'plan');
  /* 没写总结的安排不生成空白行 */
  const bare = plan.find(x => x.refId === 'pl2');
  assert.ok(/割接完成/.test(plan[0].note || ''), '总结进了时间线条目');
  assert.ok(!/[>*#]|!\[|\/api\/attach/.test(plan[0].note || ''), 'Markdown 与图片地址已去掉');
  assert.ok(!bare, '测试数据只有一条安排');
  d.plans.push({ id: 'pl2', projectId: 'p1', date: '2026-11-11', period: 'allday', status: 'todo', title: '无总结' });
  const again = TimelineLogic.build(d, 'p1', tlEnv()).find(x => x.refId === 'pl2');
  assert.equal(again.note, '', '没写总结时 note 为空串');
});

t('时间线筛选：默认全部不含变更，allFull 含全量', () => {
  const items = TimelineLogic.build(tlData(), 'p1', tlEnv());
  const all = HubLogic.filterTimeline(items, 'all');
  const full = HubLogic.filterTimeline(items, 'allFull');
  const events = HubLogic.filterTimeline(items, 'event');
  assert.ok(all.length > 0 && all.every(x => x.kind !== 'event'), '「全部」不含关联变更');
  assert.equal(full.length, items.length, '「全部（含关联变更）」等于全量');
  assert.equal(full.length, all.length + events.length, '全量 = 默认全部 + 关联变更');
  assert.ok(events.length > 0 && events.every(x => x.kind === 'event'), '「关联变更」筛选只剩变更');
});

t('小事独立成一类时间线，不混进问题 / 待办', () => {
  const d = tlData();
  d.logs.push({ id: 'lw1', projectId: 'p1', date: '2026-11-11', kind: 'work', status: 'resolved',
    title: '补发升级包', detail: '发给星海供应链', updates: [] });
  const items = TimelineLogic.build(d, 'p1', tlEnv());
  const work = items.filter(x => x.kind === 'work');
  assert.equal(work.length, 1, '小事在时间线里有一条');
  assert.equal(work[0].title, '小事：补发升级包', '标题带小事前缀，和问题区分开');
  assert.equal(work[0].sub, '发给星海供应链', '补充说明进副标题');
  assert.equal(work[0].refType, 'log', '仍指回原始记录，可以点开查看');
  assert.equal(items.filter(x => x.kind === 'log').length, 2, '小事没有被算成问题登记或跟进');
  assert.equal(HubLogic.filterTimeline(items, 'work').length, 1, '按小事筛选只留下这一条');
  assert.equal(HubLogic.filterTimeline(items, 'log').length, 2, '按问题筛选看不到小事');
});

t('按时间倒序合并', () => {
  const items = TimelineLogic.build(tlData(), 'p1', tlEnv());
  for (let i = 1; i < items.length; i++) assert.ok(items[i - 1].at >= items[i].at, '第 ' + i + ' 条时间倒序被破坏');
  assert.equal(items[0].kind, 'plan', '日期级安排时间戳最大，排最前');
  const last = items[items.length - 1];
  assert.equal(last.kind, 'log');
  assert.ok(last.title.indexOf('跟进：') === 0, '毫秒级跟进记录排最后');
});

t('完成安排带上完成时间，未知时段回退全天', () => {
  const d = tlData();
  d.plans.push({ id: 'pl2', projectId: 'p1', date: '2026-11-11', period: 'xx', status: 'todo', title: '回退验证', createdAt: 0, completedAt: null });
  const items = TimelineLogic.build(d, 'p1', tlEnv());
  const done = items.find(x => x.refId === 'pl1');
  assert.ok(done.sub.indexOf('已完成 · 完成于 T(200)') >= 0);
  const fb = items.find(x => x.refId === 'pl2');
  assert.ok(fb.sub.indexOf('全天') >= 0, '未知时段回退全天标签');
});

t('支持单工单号前置显示，无号显示未编号', () => {
  const items = TimelineLogic.build(tlData(), 'p1', tlEnv());
  const t = items.find(x => x.refId === 'l2' && x.kind === 'ticket' && x.title.indexOf('登记') >= 0);
  assert.ok(t.title.indexOf('#未编号 · 登记') === 0, '工单号前置在标题开头');
  const ups = items.filter(x => x.refId === 'l2' && x.kind === 'ticket' && x.title.indexOf('支持单跟进') >= 0);
  assert.ok(ups.length > 0 && ups.every(x => x.title.indexOf('#未编号 · 支持单跟进') === 0), '跟进条目也带工单号');
});

t('支持单有工单号时前置显示真实单号', () => {
  const d = tlData();
  d.logs.find(x => x.id === 'l2').ticket.no = 'GD-2026-001';
  const items = TimelineLogic.build(d, 'p1', tlEnv());
  assert.ok(items.some(x => x.kind === 'ticket' && x.title.indexOf('#GD-2026-001 · 登记') === 0), '真实工单号前置');
  assert.ok(items.some(x => x.kind === 'ticket' && x.title.indexOf('#GD-2026-001 · 支持单跟进') === 0), '跟进也带真实工单号');
});

t('跟进文本超 42 字截断加省略号', () => {
  const items = TimelineLogic.build(tlData(), 'p1', tlEnv());
  const u = items.find(x => x.title.indexOf('跟进：') === 0 && x.kind === 'log');
  assert.equal(u.title, '跟进：' + '已修复'.repeat(20).slice(0, 42) + '…');
});

t('空项目 id 返回空列表', () => {
  assert.deepEqual(TimelineLogic.build(tlData(), '', tlEnv()), []);
  assert.deepEqual(TimelineLogic.build(tlData(), null, tlEnv()), []);
});

t('无关实体不进入时间线（links 与 projectId 过滤）', () => {
  const d = tlData();
  d.attachments.push({ id: 'at2', name: '别的项目.pdf', kind: 'pdf', size: 1, uploadedAt: 9999, links: [{ type: 'project', id: 'pX' }] });
  d.tickets.push({ id: 't2', projectId: 'pX', type: 'fault', status: 'open', title: '别的支持单', openedAt: 9999 });
  const items = TimelineLogic.build(d, 'p1', tlEnv());
  assert.equal(items.filter(x => x.refId === 'at2').length, 0);
  assert.equal(items.filter(x => x.refId === 't2').length, 0);
});

t('预览按自然日截断，同一天的安排不被当晚变更挤掉', () => {
  /* 复刻线上场景：安排锚点 09:00，同一天 21:00 后有一堆事件，硬截前 10 条会整天看不到安排 */
  const at = (ds, h) => new Date(ds + 'T' + h + ':00:00').getTime();
  const items = [
    { at: at('2026-11-24', '09'), kind: 'plan', title: '24日安排' },
    { at: at('2026-11-22', '14'), kind: 'ticket', title: '22日事件' },
    { at: at('2026-11-20', '23'), kind: 'event', title: '20日晚变更1' },
    { at: at('2026-11-20', '23'), kind: 'event', title: '20日晚变更2' },
    { at: at('2026-11-20', '22'), kind: 'event', title: '20日晚变更3' },
    { at: at('2026-11-20', '21'), kind: 'event', title: '20日晚变更4' },
    { at: at('2026-11-20', '21'), kind: 'event', title: '20日晚变更5' },
    { at: at('2026-11-20', '09'), kind: 'plan', title: '20日安排A' },
    { at: at('2026-11-20', '09'), kind: 'plan', title: '20日安排B' },
    { at: at('2026-11-19', '09'), kind: 'plan', title: '19日安排' }
  ];
  const hardCut = items.slice(0, 7);
  assert.equal(hardCut.some(x => x.title === '20日安排A'), false, '硬截前 7 条确实看不到 20 日安排');
  const preview = TimelineLogic.previewByDays(items, 3);
  assert.ok(preview.some(x => x.title === '20日安排A'), '按天预览能看到 20 日安排 A');
  assert.ok(preview.some(x => x.title === '20日安排B'), '按天预览能看到 20 日安排 B');
  assert.equal(preview.some(x => x.title === '19日安排'), false, '只保留最近 3 个有记录的日期');
  assert.equal(TimelineLogic.previewByDays(items, 99).length, items.length, '天数够大时返回全部');
});

/* ================= AssetBatch ================= */
group('AssetBatch · 资产批量录入');

const abLic = (name, meta, extra) => Object.assign({
  eid: 'e-' + name, kind: 'lic', name: name, size: 1000,
  parsed: Object.assign({
    certId: '', productType: '', model: '', serial: '', fingerprint: '',
    beginAt: '', expireAt: '', customer: '', subject: ''
  }, meta)
}, extra || {});
const abManual = (eid, fields) => Object.assign({
  eid: eid, kind: 'manual', sn: '', hash: '', category: '', brand: '', model: '',
  location: '', ip: '', warrantyStart: '', warrantyEnd: '', note: ''
}, fields || {});
const abOpts = extra => Object.assign({
  projectId: 'p1', projectCompany: '星海供应链', existing: [],
  projectLabel: id => ({ p1: '防火墙割接', p2: '另一个项目' }[id] || id)
}, extra || {});

t('证书字段落成一台设备：SN / HASH / 类别 / 维保区间', () => {
  const r = AssetBatch.plan([abLic('fw.lic', {
    certId: 'C-1', serial: 'sn-001', fingerprint: 'aaaa-bbbb-cccc-dddd',
    productType: 'WAF V6', beginAt: '2026-01-01', expireAt: '2027-01-01', customer: '星海供应链'
  })], abOpts());
  assert.equal(r.rows.length, 1);
  const row = r.rows[0];
  assert.equal(row.act, 'add');
  assert.equal(row.sn, 'SN-001');
  assert.equal(row.hash, 'AAAA-BBBB-CCCC-DDDD');
  assert.equal(row.category, 'WAF V6');
  assert.equal(row.warrantyStart, '2026-01-01');
  assert.equal(row.warrantyEnd, '2027-01-01');
  assert.equal(row.newLics.length, 1);
  assert.equal(r.stats.add, 1);
  assert.equal(r.stats.licenses, 1);
});

t('同 SN 多证合并成一台，维保区间取最晚的一段', () => {
  const r = AssetBatch.plan([
    abLic('first.lic', { certId: 'C-1', serial: 'SN-1', beginAt: '2025-01-01', expireAt: '2026-01-01', customer: '星海供应链' }),
    abLic('renew.lic', { certId: 'C-2', serial: 'sn-1', beginAt: '2026-01-01', expireAt: '2028-01-01', customer: '星海供应链' })
  ], abOpts());
  assert.equal(r.rows.length, 1);
  const row = r.rows[0];
  assert.equal(row.licCount, 2);
  assert.equal(row.newLics.length, 2);
  assert.equal(row.warrantyStart, '2026-01-01', '续期后起算日往前推');
  assert.equal(row.warrantyEnd, '2028-01-01');
});

t('证书 serial / fingerprint 写反时自动归位', () => {
  const r = AssetBatch.plan([abLic('swap.lic', {
    serial: '7F2A-9C04-B8E1-3D6F', fingerprint: 'SN-SWAP', customer: '星海供应链'
  })], abOpts());
  const row = r.rows[0];
  assert.equal(row.sn, 'SN-SWAP');
  assert.equal(row.hash, '7F2A-9C04-B8E1-3D6F');
});

t('证书没有 SN 的行标为缺 SN，不允许直接确认', () => {
  const r = AssetBatch.plan([abLic('nosn.lic', { fingerprint: 'AAAA-BBBB-CCCC-DDDD' })], abOpts());
  assert.equal(r.rows[0].act, 'invalid');
  assert.ok(r.rows[0].reasons[0].indexOf('缺 SN') === 0);
  assert.equal(r.stats.invalid, 1);
});

t('同一 SN 的证书指纹不一致标为冲突', () => {
  const r = AssetBatch.plan([
    abLic('a.lic', { serial: 'SN-2', fingerprint: 'AAAA-BBBB-CCCC-DDDD' }),
    abLic('b.lic', { serial: 'SN-2', fingerprint: '1111-2222-3333-4444' })
  ], abOpts());
  assert.equal(r.rows[0].act, 'invalid');
  assert.ok(r.rows[0].reasons.some(x => x.indexOf('HASH 冲突') === 0));
});

t('证书客户与所选项目不符时默认不录入', () => {
  const r = AssetBatch.plan([abLic('other.lic', {
    serial: 'SN-3', customer: '另一家公司'
  })], abOpts());
  assert.equal(r.rows[0].act, 'mismatch');
  assert.equal(r.stats.mismatch, 1);
  assert.equal(r.rows[0].newLics, undefined);
});

t('项目没有客户名称时不做客户校验', () => {
  const r = AssetBatch.plan([abLic('x.lic', { serial: 'SN-4', customer: '谁家都行' })],
    abOpts({ projectCompany: '' }));
  assert.equal(r.rows[0].act, 'add');
});

t('已存在同项目设备：只补空字段并挂新证书', () => {
  const existing = [{
    id: 'a1', projectId: 'p1', sn: 'SN-5', category: '', model: 'F5000', brand: 'H3C',
    hash: '', location: '', ip: '', note: '',
    licenses: [{
      id: 'old', name: 'old.lic', size: 1,
      parsed: { certId: 'C-OLD', serial: 'SN-5', beginAt: '2025-01-01', expireAt: '2026-01-01' }
    }]
  }];
  const r = AssetBatch.plan([
    abLic('old.lic', { certId: 'C-OLD', serial: 'SN-5', beginAt: '2025-01-01', expireAt: '2026-01-01' }),
    abLic('new.lic', { certId: 'C-NEW', serial: 'SN-5', productType: 'WAF V6', beginAt: '2026-01-01', expireAt: '2028-01-01' })
  ], abOpts({ existing: existing }));
  const row = r.rows[0];
  assert.equal(row.act, 'update');
  assert.equal(row.patch.category, 'WAF V6', '空类别补上');
  assert.ok(!('model' in row.patch), '已有型号不覆盖');
  assert.equal(row.newLics.length, 1, '重复证书不重复挂');
  assert.equal(row.newLics[0].parsed.certId, 'C-NEW');
  assert.equal(row.patch.warrantyEnd, '2028-01-01');
  assert.equal(r.stats.update, 1);
  assert.equal(r.stats.licenses, 1);
});

t('已存在且没有任何补充内容时标为跳过', () => {
  const existing = [{
    id: 'a2', projectId: 'p1', sn: 'SN-6', category: 'WAF', model: 'F5000', brand: '',
    hash: 'AAAA-BBBB-CCCC-DDDD', location: '', ip: '', note: '',
    warrantyStart: '2026-01-01', warrantyEnd: '2028-01-01',
    licenses: [{ id: 'l1', name: 'same.lic', size: 1000, parsed: { certId: 'C-1' } }]
  }];
  const r = AssetBatch.plan([abLic('same.lic', {
    certId: 'C-1', serial: 'SN-6', productType: 'WAF', beginAt: '2026-01-01', expireAt: '2028-01-01',
    fingerprint: 'AAAA-BBBB-CCCC-DDDD'
  })], abOpts({ existing: existing }));
  assert.equal(r.rows[0].act, 'skip');
  assert.ok(r.rows[0].reasons.some(x => x.indexOf('已存在') === 0));
});

t('SN 已存在但挂在别的项目：标为跨项目冲突', () => {
  const existing = [{ id: 'a3', projectId: 'p2', sn: 'SN-7', licenses: [] }];
  const r = AssetBatch.plan([abLic('x.lic', { serial: 'SN-7' })], abOpts({ existing: existing }));
  assert.equal(r.rows[0].act, 'conflict');
  assert.ok(r.rows[0].reasons.some(x => x.indexOf('另一个项目') >= 0));
});

t('手工行只填 SN 也能新增，字段按输入归一化', () => {
  const r = AssetBatch.plan([abManual('m1', {
    sn: ' sn-8 ', model: 'PowerEdge R750', brand: 'Dell', category: '服务器',
    location: 'A 机房', ip: '10.0.0.8', note: '到货未拆箱'
  })], abOpts());
  const row = r.rows[0];
  assert.equal(row.act, 'add');
  assert.equal(row.sn, 'SN-8');
  assert.equal(row.model, 'PowerEdge R750');
  assert.equal(row.newLics.length, 0);
  assert.equal(r.stats.licenses, 0);
});

t('手工行与证书行同 SN 合并，手工值优先、证书补空', () => {
  const r = AssetBatch.plan([
    abLic('x.lic', { serial: 'SN-9', productType: '证书类别', beginAt: '2026-02-01', expireAt: '2027-02-01' }),
    abManual('m2', { sn: 'SN-9', category: '手工类别', location: '核心机房' })
  ], abOpts());
  assert.equal(r.rows.length, 1);
  const row = r.rows[0];
  assert.equal(row.sn, 'SN-9');
  assert.equal(row.category, '手工类别');
  assert.equal(row.location, '核心机房');
  assert.equal(row.warrantyStart, '2026-02-01');
  assert.equal(row.newLics.length, 1);
});

t('手工 SN 可给没有序列号的证书兜底归并', () => {
  const r = AssetBatch.plan([
    abLic('nosn.lic', { fingerprint: 'AAAA-BBBB-CCCC-DDDD' }, { sn: 'SN-10' })
  ], abOpts());
  const row = r.rows[0];
  assert.equal(row.act, 'add');
  assert.equal(row.sn, 'SN-10');
  assert.equal(row.hash, 'AAAA-BBBB-CCCC-DDDD');
});

t('批内重复证书只保留一份，并给出提示', () => {
  const r = AssetBatch.plan([
    abLic('a.lic', { certId: 'C-DUP', serial: 'SN-11' }),
    abLic('cup-copy.lic', { certId: 'C-DUP', serial: 'SN-11' })
  ], abOpts());
  const row = r.rows[0];
  assert.equal(row.licCount, 2);
  assert.equal(row.newLics.length, 1);
  assert.equal(row.dupLicenseCount, 1);
  assert.ok(row.reasons.some(x => x.indexOf('批内重复') >= 0));
});

t('手工行支持实施阶段 / 数量 / 固件 / 软件 / 特征库字段', () => {
  const r = AssetBatch.plan([abManual('m3', {
    sn: 'SN-12', stage: 'installing', quantity: '2', firmware: 'V7.1.064',
    swVersion: 'V6.0.7 R2', sigVersion: 'IPS-2026.06.01'
  })], abOpts());
  const row = r.rows[0];
  assert.equal(row.act, 'add');
  assert.equal(row.stage, 'installing');
  assert.equal(row.quantity, '2');
  assert.equal(row.firmware, 'V7.1.064');
  assert.equal(row.swVersion, 'V6.0.7 R2');
  assert.equal(row.sigVersion, 'IPS-2026.06.01');
});

t('证书行的覆盖值优先于证书字段，并随行输出', () => {
  const lic = abLic('ov.lic', {
    serial: 'SN-13', productType: 'WAF V6', beginAt: '2026-03-01', expireAt: '2028-03-01'
  });
  lic.over = { category: '边界防护', brand: 'H3C', model: 'F5000', quantity: '3',
    firmware: 'V7.1', swVersion: 'R2', sigVersion: '20260901', stage: 'warranty' };
  const r = AssetBatch.plan([lic], abOpts());
  const row = r.rows[0];
  assert.equal(row.sn, 'SN-13');
  assert.equal(row.category, '边界防护', '人工覆盖优先');
  assert.equal(row.brand, 'H3C');
  assert.equal(row.model, 'F5000');
  assert.equal(row.quantity, '3');
  assert.equal(row.firmware, 'V7.1');
  assert.equal(row.swVersion, 'R2');
  assert.equal(row.sigVersion, '20260901');
  assert.equal(row.stage, 'warranty');
  assert.equal(row.warrantyStart, '2026-03-01', '证书日期仍然带入');
});

t('已有设备：人工值直接改，证书值仍只补空', () => {
  const existing = [{
    id: 'a5', projectId: 'p1', sn: 'SN-14', category: '防火墙', brand: 'H3C', model: '',
    hash: '', location: '旧机房', ip: '', firmware: 'V6', swVersion: '', sigVersion: '',
    note: '', quantity: 1, stage: 'warranty', warrantyStart: '2026-01-01', warrantyEnd: '2028-01-01',
    licenses: []
  }];
  const lic = abLic('upd.lic', { certId: 'C-14', serial: 'SN-14', productType: '证书类别' });
  lic.over = { brand: '华为', model: 'USG6000', firmware: 'V7', stage: 'toAccept' };
  const r = AssetBatch.plan([lic], abOpts({ existing: existing }));
  const row = r.rows[0];
  assert.equal(row.act, 'update');
  assert.equal(row.patch.brand, '华为', '人工覆盖值覆盖原值');
  assert.ok(!('category' in row.patch), '证书类别不覆盖已有类别');
  assert.equal(row.patch.model, 'USG6000', '空型号补上人工值');
  assert.equal(row.patch.firmware, 'V7');
  assert.equal(row.patch.stage, 'toAccept');
  assert.equal(row.stageChanged, true);
});

t('已有设备的人工维保日期可前移，证书日期只往后推', () => {
  const existing = [{
    id: 'a6', projectId: 'p1', sn: 'SN-15', licenses: [],
    warrantyStart: '2026-01-01', warrantyEnd: '2028-01-01'
  }];
  const lic = abLic('w.lic', { certId: 'C-15', serial: 'SN-15', beginAt: '2026-01-01', expireAt: '2027-01-01' });
  const r1 = AssetBatch.plan([lic], abOpts({ existing: existing }));
  assert.ok(!('warrantyEnd' in r1.rows[0].patch), '证书到期日更早时不回退');
  lic.over = { warrantyEnd: '2027-06-30' };
  const r2 = AssetBatch.plan([lic], abOpts({ existing: existing }));
  assert.equal(r2.rows[0].patch.warrantyEnd, '2027-06-30', '人工改写按填的值生效');
});

t('统计各动作数量', () => {
  const existing = [{ id: 'a4', projectId: 'p1', sn: 'SN-EX', licenses: [] }];
  const r = AssetBatch.plan([
    abLic('a.lic', { serial: 'SN-A', customer: '星海供应链' }),
    abLic('b.lic', { serial: 'SN-EX', customer: '星海供应链' }),
    abLic('c.lic', { serial: '', customer: '星海供应链' }),
    abLic('d.lic', { serial: 'SN-M', customer: '别家' })
  ], abOpts({ existing: existing }));
  assert.equal(r.stats.add, 1);
  assert.equal(r.stats.update, 1);
  assert.equal(r.stats.invalid, 1);
  assert.equal(r.stats.mismatch, 1);
});

/* ================= 样式：类名不许劫持表格单元格 =================
 * 真实事故：小事流水为了排版用了 .wk-proj（inline-flex + nowrap），
 * 而工作安排 / 复核 / 结算三张表也把 wk-proj 挂在 <td> 上，
 * 于是 td 被改成 inline-flex + 不换行：长项目名撑出列宽、压到「实施人员」列，
 * 看起来像文字重影。这里把「td 类名不得被组件样式改掉 display」钉住。 */
group('样式 · 表格单元格类名');
function cssText() {
  return fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}
function appText() { return fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'); }

t('用在 <td> 上的类名不会被设成 flex / block（否则会撑出列宽压住隔壁列）', () => {
  const css = cssText(), app = appText();
  const tdCls = new Set();
  const reTd = /<td[^>]*\sclass="([^"]+)"/g;
  let m;
  while ((m = reTd.exec(app))) m[1].split(/\s+/).forEach(c => { if (c) tdCls.add(c); });
  assert.ok(tdCls.size > 5, '应该能从 app.js 里认出若干 td 类名，实际 ' + tdCls.size);
  const bad = [];
  const reRule = /(?:^|\})\s*\.([\w-]+)\s*\{([^}]*)\}/g;
  while ((m = reRule.exec(css))) {
    const name = m[1], body = m[2];
    if (!tdCls.has(name)) continue;
    const dm = /(?:^|;)\s*display\s*:\s*([a-z-]+)/.exec(body);
    if (dm && /^(inline-)?(flex|grid|block|inline-block)$/.test(dm[1])) bad.push('.' + name + ' → ' + dm[1]);
  }
  assert.deepEqual(bad, [], '这些类既用作 td 又被设成非表格显示：' + bad.join('，'));
});

t('小事流水只用 wf- 前缀，不占用工作安排表格的 wk- 类名', () => {
  const app = appText(), css = cssText();
  const start = app.indexOf('function workRowHtml');
  const end = app.indexOf('function workBody');
  assert.ok(start > 0 && end > start, '找不到 workRowHtml / workBody');
  const src = app.slice(start, end);
  const leaked = src.match(/wk-[a-z-]+/g) || [];
  assert.deepEqual(leaked, [], '小事流水行里又出现了 wk- 类名：' + leaked.join('，'));
  ['wf-row', 'wf-proj', 'wf-title', 'wf-acts', 'wf-day', 'wf-day-head'].forEach(c => {
    assert.ok(new RegExp('\\.' + c + '\\s*\\{').test(css), '样式里缺少 .' + c);
  });
  /* wk-row / wk-day / wk-title 这类只属于小事流水的名字，不应再有人定义 */
  ['wk-row', 'wk-day', 'wk-title', 'wk-acts'].forEach(c => {
    assert.ok(!new RegExp('\\.' + c + '\\s*\\{').test(css), '样式里残留了已弃用的 .' + c);
  });
});

/* ================= Pinyin ================= */
group('Pinyin · 拼音检索（首字母 / 全拼 / 多音字姓氏）');
const PY = require(path.join(ROOT, 'pinyin.js'));

t('单个汉字转无声调拼音，生僻字不报错', () => {
  assert.equal(PY.ofChar('徐'), 'xu');
  assert.equal(PY.ofChar('子'), 'zi');
  assert.equal(PY.ofChar('A'), '', '英文不该被当成汉字');
  assert.equal(PY.ofChar('\uE000'), '', '私用区字符也该安静返回空串');
});

t('姓名 → 首字母缩写 + 全拼', () => {
  const p = PY.of('徐子君');
  assert.equal(p.ini, 'xzj');
  assert.equal(p.full, 'xuzijun');
});

t('检索索引同时含中文、缩写、全拼，三种打法都能 indexOf 到', () => {
  const idx = PY.index('徐子君');
  assert.ok(idx.includes('徐子君'), '原文要在');
  assert.ok(idx.includes(' xzj'), '首字母要在');
  assert.ok(idx.includes('xuzijun'), '全拼要在');
  assert.ok(PY.index('运维部').includes('ywb'));
});

t('工号 / 英文原样保留，标点丢掉（MAN-01 → man01）', () => {
  const p = PY.of('MAN-01');
  assert.equal(p.full, 'man01');
  assert.equal(p.ini, 'man01');
  assert.equal(PY.of('徐子君(Mangmang)').ini, 'xzjmangmang');
});

t('多音字姓氏按姓氏读音：单田芳 → stf / shantianfang', () => {
  const p = PY.ofName('单田芳');
  assert.equal(p.ini, 'stf');
  assert.equal(p.full, 'shantianfang');
  /* 覆盖只走「姓名」这条通道，普通文字仍按常规读音（单元 → danyuan） */
  assert.equal(PY.of('单元').ini, 'dy');
  assert.equal(PY.of('单元').full, 'danyuan');
});

t('空串 / null 不炸，返回空索引', () => {
  assert.equal(PY.index(''), '');
  assert.equal(PY.index(null), '');
  assert.deepEqual(PY.of(null), { full: '', ini: '' });
});

t('缓存命中不改变结果（同一段文字两次一致）', () => {
  const a = PY.index('广州农商行');
  const b = PY.index('广州农商行');
  assert.equal(a, b);
  /* 多音词按词读：商行 = shang hang，所以首字母是 gznsh 而不是 gznsx */
  assert.ok(a.includes('gznsh'), '广州农商行 → gznsh：' + a);
  assert.ok(PY.index('重庆分公司').includes('cqfgs'), '重庆 = chong qing，不是 zhong');
});

/* ================= 知识库治理：回收站 / 版本 / 同步判定 ================= */
const KNBASE = {
  id: 'k1', title: '防火墙 NAT 排障', category: 'case', tags: ['NAT'], summary: '摘要',
  body: '正文', projectId: 'p1', assetIds: ['a1'], planIds: [], logId: '', source: 'manual',
  createdAt: 1700000000000, updatedAt: 1700000000000
};
const DAY = 24 * 60 * 60 * 1000;

t('回收站：30 天内可还原，剩 1 天时仍算在库，过期归零', () => {
  const now = Date.now();
  assert.equal(KnLogic.trashDaysLeft({ trashAt: now }, now), 30);
  assert.equal(KnLogic.trashDaysLeft({ trashAt: now - 29 * DAY }, now), 1);
  assert.equal(KnLogic.trashDaysLeft({ trashAt: now - 31 * DAY }, now), 0);
  assert.equal(KnLogic.trashDaysLeft({}, now), 0, '不在回收站的条目没有剩余天数');
});

t('回收站清理只动超过 30 天的，正常条目与未到期条目都留着', () => {
  const now = Date.now();
  const list = [{ id: 'old', trashAt: now - 31 * DAY }, { id: 'new', trashAt: now - 2 * DAY },
    { id: 'live' }, { id: 'k', trashAt: 0 }];
  const r = KnLogic.purgeTrash(list, now);
  assert.deepEqual(r.removed.map(k => k.id), ['old']);
  assert.deepEqual(r.keep.map(k => k.id), ['new', 'live', 'k']);
});

t('版本：留最近 20 版，新的在前，第一条永远是上一版内容', () => {
  let list = [];
  for (let i = 0; i < 25; i++) {
    const k = Object.assign({}, KNBASE, { body: 'v' + i });
    list = KnLogic.pushRevision(list, k, { at: 1000 + i, id: 'r' + i });
  }
  const revs = KnLogic.revisionsOf(list, 'k1');
  assert.equal(revs.length, 20, '只留 20 版');
  assert.equal(revs[0].body, 'v24', '最新一版在最前');
  assert.equal(revs[19].body, 'v5', '最早留下的是第 6 次');
  assert.ok(revs.every(r => r.knowledgeId === 'k1'), '每版都带知识点 id');
});

t('版本：可以直接塞「保存前取好的快照」，不会把快照 id 当成知识点 id', () => {
  const snap = KnLogic.snapshotOf(KNBASE, 2000, 'snap1');
  const list = KnLogic.pushRevision([], snap, { id: 'rnew' });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'rnew');
  assert.equal(list[0].knowledgeId, 'k1');
  assert.equal(list[0].body, '正文');
});

t('版本：没改内容不算一版，改标题 / 换标签 / 换设备都算', () => {
  assert.equal(KnLogic.changed(KNBASE, Object.assign({}, KNBASE)), false);
  assert.equal(KnLogic.changed(KNBASE, Object.assign({}, KNBASE, { title: '改了' })), true);
  assert.equal(KnLogic.changed(KNBASE, Object.assign({}, KNBASE, { tags: ['NAT', 'HA'] })), true);
  assert.equal(KnLogic.changed(KNBASE, Object.assign({}, KNBASE, { assetIds: [] })), true);
});

t('版本：彻底删除后只留活着的知识的历史', () => {
  const list = [{ id: 'r1', knowledgeId: 'k1' }, { id: 'r2', knowledgeId: 'k2' }, { id: 'r3', knowledgeId: 'k1' }];
  const out = KnLogic.pruneRevisions(list, ['k1']);
  assert.deepEqual(out.map(r => r.id), ['r1', 'r3']);
});

t('列表筛选：回收站与正常条目互斥，分类与关键字同时生效', () => {
  const list = [
    Object.assign({}, KNBASE, { id: 'a', title: 'NAT 排查', category: 'case' }),
    Object.assign({}, KNBASE, { id: 'b', title: 'NAT 手册', category: 'ops' }),
    Object.assign({}, KNBASE, { id: 'c', title: 'NAT 旧文', category: 'case', trashAt: Date.now() })
  ];
  assert.deepEqual(KnLogic.filterEntries(list, { cat: 'all' }).map(k => k.id), ['a', 'b']);
  assert.deepEqual(KnLogic.filterEntries(list, { cat: 'ops' }).map(k => k.id), ['b']);
  assert.deepEqual(KnLogic.filterEntries(list, { cat: 'all', trash: true }).map(k => k.id), ['c']);
  assert.deepEqual(KnLogic.filterEntries(list, { cat: 'all', keyword: '手册' }).map(k => k.id), ['b']);
});

t('分页：前 60 条 + 剩余条数，够用时不分页', () => {
  const list = Array.from({ length: 70 }, (_, i) => ({ id: 'k' + i }));
  const p1 = KnLogic.pageOf(list, 60);
  assert.equal(p1.items.length, 60);
  assert.equal(p1.rest, 10);
  assert.equal(p1.total, 70);
  const p2 = KnLogic.pageOf(list, 120);
  assert.equal(p2.items.length, 70);
  assert.equal(p2.rest, 0);
});

t('.md 同步判定：外部改过的不覆盖，改过的删除文件也不删', () => {
  const plan = planSync(
    [{ name: 'a.md', hash: 'new' }, { name: 'b.md', hash: 'same' }, { name: 'd.md', hash: 'x' }],
    { 'a.md': 'edited', 'b.md': 'same', 'c.md': 'deleted-entry-edited', 'e.md': 'ours' },
    { 'a.md': 'ours', 'b.md': 'same', 'c.md': 'ours-c', 'e.md': 'ours' }
  );
  assert.deepEqual(plan.pending.sort(), ['a.md', 'c.md'], '外部改过的写与删都跳过');
  assert.deepEqual(plan.write, ['d.md'], '新增文件照写');
  assert.deepEqual(plan.keep, ['b.md'], '内容一致的不重写');
  assert.deepEqual(plan.remove, ['e.md'], '没人动过、条目又没了的才移出');
});

t('.md 同步判定：上次没有记录（老版本升级）时按自己的文件处理', () => {
  const plan = planSync([{ name: 'a.md', hash: 'new' }], { 'a.md': 'old' }, {});
  assert.deepEqual(plan.write, ['a.md']);
  assert.equal(plan.pending.length, 0);
});

/* ================= 汇总 ================= */
Promise.all(pending).then(() => {
  console.log('\n==============================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) { console.log('有失败用例，请检查上方 FAIL 输出'); process.exit(1); }
  console.log('全部通过');
});
