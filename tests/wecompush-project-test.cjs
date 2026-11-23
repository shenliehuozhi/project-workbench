/* 项目信息表记录生成单测：字段按标题映射 / 类型处理 / 不支持字段跳过 / projectIds 对齐 */
'use strict';
const WPP = require('../wecompush-project.js');
let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const PROJECT = {
  id: 'p1', code: 'GF-001', name: '广发银行WAF', status: 'active',
  managerId: 'pe1', manager: '唐绍庆', managerPhone: '13800000000',
  startDate: '2026-01-01', dueDate: '2026-06-30', serviceStart: '2026-07-01', serviceEnd: '2027-06-30',
  note: '## 交付范围\n- 部署 WAF',
  client: { company: '广发银行', contact: '李经理', phone: '13900000000', email: 'li@bank.com',
    address: '广州市天河区', addresses: [{ text: '广州市天河区' }, { text: '深圳市南山区' }] }
};
const ctx = { personName: id => id === 'pe1' ? '唐绍庆' : '' };

/* 全类型 schema */
const schema = {
  fCode: { title: '项目编号', type: 'text' },
  fName: { title: '项目名称', type: 'text' },
  fClient: { title: '客户名称', type: 'text' },
  fContact: { title: '联系人', type: 'text' },
  fManager: { title: '项目经理', type: 'text' },
  fStage: { title: '项目阶段', type: 'single_select', enum: ['进行中', '暂停', '已结项'] },
  fStart: { title: '开始日期', type: 'date_time' },
  fEnd: { title: '维保到期', type: 'date_time' },
  fAddr: { title: '项目地址', type: 'text' },
  fNote: { title: '备注', type: 'text' },
  fLink: { title: '关联项目', type: 'two_way_link_records' }
};
const r = WPP.buildValues(PROJECT, Object.assign({ schema: schema }, ctx));
check(r.values.fCode === 'GF-001', '项目编号映射');
check(r.values.fName === '广发银行WAF', '项目名称映射');
check(r.values.fClient === '广发银行', '客户名称取 client.company');
check(r.values.fContact === '李经理', '联系人映射');
check(r.values.fManager === '唐绍庆', '项目经理映射');
check(Array.isArray(r.values.fStage) && r.values.fStage[0].text === '进行中', '阶段 active→进行中 且单选包成 [{text}]');
check(/^\d{13}$/.test(r.values.fStart) && /^\d{13}$/.test(r.values.fEnd), '日期字段转毫秒时间戳');
check(r.values.fAddr === '广州市天河区；深圳市南山区', '多地址拼接');
check(/交付范围/.test(r.values.fNote) && !/#/.test(r.values.fNote), '备注去 Markdown 记号');
check(!r.values.fLink && r.skipped.some(s => /关联项目/.test(s)), '关联字段跳过并回报');
check(WPP.dayStamp('2026-01-01') === String(Date.UTC(2026, 0, 1)), '日期转 UTC 零点时间戳');

/* 成员类型：直接写姓名数组，不依赖账号映射 */
const uSchema = { fM: { title: '项目经理', type: 'user' } };
const uMiss = WPP.buildValues(PROJECT, { schema: uSchema });
check(uMiss.values.fM && uMiss.values.fM[0] === '唐绍庆', '成员列按姓名写入项目经理');
/* 旧配置里残留的 userMap 不应改变写入格式 */
const uLegacy = WPP.buildValues(PROJECT, { schema: uSchema, userMap: { '唐绍庆': 'tangshaoqing' } });
check(uLegacy.values.fM[0] === '唐绍庆', '历史人员映射不影响写入：成员列始终是姓名');

/* 实施人员：项目档案不存人，由该项目安排汇总；多人、去重、老数据 staff 文本都认 */
const staffCtx = Object.assign({}, ctx, {
  staffNamesOf: () => ['唐绍庆', '徐子君(Mangmang)']
});
const uStaffSchema = { fS: { title: '实施人员', type: 'user' } };
const uStaff = WPP.buildValues(PROJECT, { schema: uStaffSchema, staffNamesOf: staffCtx.staffNamesOf });
check(uStaff.values.fS.length === 2 && uStaff.values.fS[0] === '唐绍庆' && uStaff.values.fS[1] === '徐子君(Mangmang)',
  '实施人员列可按姓名写入多人');
const noStaff = WPP.buildValues(PROJECT, { schema: uStaffSchema, staffNamesOf: () => [] });
check(noStaff.values.fS === undefined, '项目没有安排时不写空的实施人员');
check(WPP.mapFields({ fS: { title: '实施人员', type: 'user' } }).fS.key === 'staff', '「实施人员」列被识别为 staff 用途');

/* status 中文映射 */
check(WPP.buildValues(Object.assign({}, PROJECT, { status: 'done' }), { schema: { f: { title: '状态', type: 'text' } } }).values.f === '已结项', 'done→已结项');
check(WPP.buildValues(Object.assign({}, PROJECT, { status: 'paused' }), { schema: { f: { title: '状态', type: 'text' } } }).values.f === '暂停', 'paused→暂停');

/* 批量：projectIds 与 records 对齐；空记录不留 id */
const p2 = Object.assign({}, PROJECT, { id: 'p2', code: 'ZF-002', name: '招商WAF' });
const empty = { id: 'pe', code: 'EMPTY' }; // 无匹配字段值会被跳过（最小 schema）
const bulk = WPP.buildRecords([PROJECT, p2], Object.assign({ schema: schema }, ctx));
check(bulk.records.length === 2 && bulk.projectIds.length === 2 && bulk.projectIds[0] === 'p1' && bulk.projectIds[1] === 'p2', '批量记录与 projectIds 一一对齐');
const onlyCode = { fCode: { title: '项目编号', type: 'text' } };
const bulk2 = WPP.buildRecords([PROJECT, { id: 'no-code', name: '无编号' }], Object.assign({ schema: onlyCode }, ctx));
check(bulk2.records.length === 1 && bulk2.projectIds[0] === 'p1', '生成不出值的记录被跳过，不留 projectId');

/* describe 给配置卡用 */
const d = WPP.describe(schema);
check(d.length === 11 && d.find(x => x.id === 'fCode').key === 'code', 'describe 回报字段用途映射');

console.log('\n项目信息记录生成：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
