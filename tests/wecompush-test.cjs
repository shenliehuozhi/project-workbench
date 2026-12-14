/* 企业微信智能表格记录生成单测：用用户提供的真实 schema */
'use strict';
const W = require('../wecompush.js');
let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const SCHEMA = {
  fDfdRn: { title: '日期', type: 'date_time' },
  f8RZeu: { title: '单选', type: 'single_select', enum: ['上午', '下午', '全天', '夜晚'] },
  fsqDWw: { title: '项目名称', type: 'two_way_link_records' },
  fShOs4: { title: '实施人员', type: 'user' },
  fL6Bhi: { title: '工作内容', type: 'text' },
  fMQt6O: { title: '工作总结', type: 'text' },
  fLM1EZ: { title: 'CASE', type: 'text' },
  fufC71: { title: '遇到的问题', type: 'image' },
  fqR4oe: { title: '待办', type: 'text' },
  fdsrSy: { title: '文件', type: 'attachment' },
  fhaSAX: { title: '是否打卡', type: 'single_select', enum: ['是', '否'] },
  fdY0v8: { title: '是否派单', type: 'single_select', enum: ['是', '否'] },
  f4ylfJ: { title: '是否填写工时', type: 'single_select', enum: ['是', '否'] },
  fNiJbU: { title: '结束时间', type: 'date_time' }
};

const map = W.mapFields(SCHEMA);
check(map.fDfdRn.key === 'date', '日期字段识别为 date');
check(map.f8RZeu.key === 'period', '「单选」字段按枚举识别成时段');
check(map.fShOs4.key === 'staff' && map.fL6Bhi.key === 'work' && map.fMQt6O.key === 'summary',
  '实施人员/工作内容/工作总结分别识别');
check(map.fhaSAX.key === 'checkin' && map.fdY0v8.key === 'dispatch' && map.f4ylfJ.key === 'hours',
  '三项复核字段识别');
check(map.fNiJbU.key === 'endTime' && map.fDfdRn.key !== 'endTime', '结束时间与日期不混淆');
check(map.fsqqw === undefined && map.fdsrSy.type === 'attachment', '关联/附件字段类型保留供跳过');

check(W.dayStamp('2026-11-19') === String(Date.UTC(2026, 10, 19)), '日期转成 UTC 零点毫秒');
check(W.endStamp('2026-11-19', 'morning') === String(Date.UTC(2026, 10, 19, 4)),
  '上午结束时间按北京 12 点（UTC 4 点）');
check(W.endStamp('2026-11-19', 'allday') === String(Date.UTC(2026, 10, 19, 10)),
  '全天结束时间按北京 18 点（UTC 10 点）');

const CTX = {
  schema: SCHEMA,
  periodOf: p => p.period || 'allday',
  planPeriod: { morning: { label: '上午' }, afternoon: { label: '下午' }, evening: { label: '晚上' }, allday: { label: '全天' } },
  projectById: id => ({ p1: { id: 'p1', code: 'GF-001', name: '广发银行WAF' } })[id] || null,
  staffLabel: p => p.staff || '',
  feedbackOf: p => p.feedback || null,
  logTitlesOfPlan: p => p.issues || '',
  reviewStateOf: (p, k) => (p.reviews || {})[k] === 'yes',
  todoTextOf: p => p.todo || '',
  logs: [
    { id: 'lg1', title: '策略缺失', ticket: { no: 'CASE-H3C-2026-0001' } },
    { id: 'lg2', title: '心跳抖动', ticket: { no: 'QAX-2026-02051' } }
  ],
  tickets: [
    { id: 'tk1', logId: 'lg1', no: 'CASE-H3C-2026-0001' },
    { id: 'tk2', logId: 'lg2', no: 'QAX-2026-02051' },
    { id: 'tk3', logId: 'lg2', no: 'QAX-2026-02051' },   // 重复工单号去重
    { id: 'tk4', logId: '', no: 'NO-LINK' },             // 没挂在问题上的单不算关联
    { id: 'tk5', logId: 'lg1', no: '' }                  // 没填工单号的单跳过
  ]
};

const one = W.buildValues({
  id: 'a1', date: '2026-11-19', period: 'morning', projectId: 'p1',
  title: '## 盘点接口联调\n- 核对 WAF 策略', staff: '唐绍庆', caseNote: '现场环境',
  feedback: { note: '已完成盘点' }, issues: '问题：策略缺失', todo: '补文档',
  reviews: { checkin: 'yes', dispatch: 'no', hours: 'yes' }
}, CTX);

check(one.values.fDfdRn === String(Date.UTC(2026, 10, 19)), '按真实字段 ID 写入日期');
check(one.values.f8RZeu[0].text === '上午', '写入时段枚举');
check(one.values.fShOs4[0] === '唐绍庆', '成员列按姓名写入（企微实测接受，无需账号映射）');

/* 多个实施人员按顿号拆开，仍逐个写姓名，不掺 user_id 形态 */
const multi = W.buildValues({ id: 'a1', date: '2026-11-19', period: 'morning', staff: '唐绍庆、张三' }, CTX);
check(multi.values.fShOs4.length === 2 && multi.values.fShOs4[0] === '唐绍庆' && multi.values.fShOs4[1] === '张三',
  '多实施人员逐个按姓名写入');
/* 旧配置里可能残留 userMap，也不应把写入格式改成 user_id */
const legacy = W.buildValues({ id: 'a1', date: '2026-11-19', period: 'morning', staff: '唐绍庆' },
  Object.assign({}, CTX, { userMap: { '唐绍庆': 'tangshaoqing' } }));
check(legacy.values.fShOs4[0] === '唐绍庆', '历史人员映射不影响写入：成员列始终是姓名');
check(/盘点接口联调/.test(one.values.fL6Bhi) && !/##|\[|\*/.test(one.values.fL6Bhi), '工作内容去掉 Markdown 记号');
check(one.values.fMQt6O === '已完成盘点', '工作总结写现场情况 / 反馈说明');
check(one.values.fLM1EZ === undefined, '无关联原厂工单号时 CASE 列不写（不再重复现场情况）');

/* CASE 列改为关联外部支持单的原厂工单号：安排 → 关联问题 → 支持单 logId → 工单号，多个去重 */
const withCase = W.buildValues({
  id: 'a3', date: '2026-11-20', period: 'morning', title: '防火墙巡检',
  caseNote: '现场情况', feedback: { note: '巡检完成' }, issueIds: ['lg1', 'lg2', 'nope']
}, CTX);
check(withCase.values.fLM1EZ === 'CASE-H3C-2026-0001、QAX-2026-02051',
  'CASE 列写关联原厂工单号并去重：' + withCase.values.fLM1EZ);
check(withCase.values.fMQt6O === '巡检完成' && withCase.values.fMQt6O !== withCase.values.fLM1EZ,
  '工作总结与 CASE 内容不再重复');

/* 安排侧 issueIds 没镜像过来时，仍可凭 log.planIds 反向找到关联工单号 */
const viaLog = W.buildValues({
  id: 'a4', date: '2026-11-21', period: 'morning', title: '回连老数据',
  feedback: { note: 'ok' }, issueIds: []
}, Object.assign({}, CTX, {
  logs: [{ id: 'lg9', planIds: ['a4'], ticket: { no: 'CASE-OLD-0099' } }]
}));
check(viaLog.values.fLM1EZ === 'CASE-OLD-0099', 'log.planIds 反向关联也能取到原厂工单号');
check(one.values.fhaSAX[0].text === '是' && one.values.fdY0v8[0].text === '否', '打卡/派单按复核结论写是/否');
check(one.skipped.some(s => /关联/.test(s)) && one.skipped.some(s => /附件/.test(s)), '关联/附件字段明确回报跳过');
check(one.values.fsqDWw === undefined && one.values.fdsrSy === undefined, '关联/附件不出现在写入值里');

const evening = W.buildValues({ date: '2026-11-19', period: 'evening', title: '夜班' }, CTX);
check(evening.values.f8RZeu[0].text === '夜晚', '工作台「晚上」映射成企微枚举「夜晚」');

/* 新增文本列：项目编号 / 客户名称 / 项目地址 —— 重新粘示例 JSON 后可写入；
   项目名称仍是关联字段写不了，但项目名可落到文本型「项目名称」列（若表里有）。 */
const SCHEMA2 = Object.assign({}, SCHEMA, {
  fCode: { title: '项目编号', type: 'text' },
  fClient: { title: '客户名称', type: 'text' },
  fAddr: { title: '项目地址', type: 'text' },
  fProjTxt: { title: '项目名称文本', type: 'text' }
});
const CTX2 = Object.assign({}, CTX, {
  schema: SCHEMA2,
  projectById: id => ({ p1: { id: 'p1', code: 'GF-001', name: '广发银行WAF',
    client: { company: '广发银行', addresses: [{ text: '广州市天河区xx路', note: '主地址' }] } } })[id] || null
});
const m2 = W.mapFields(SCHEMA2);
check(m2.fCode.key === 'projectCode' && m2.fClient.key === 'client' && m2.fAddr.key === 'projectAddr',
  '项目编号/客户名称/项目地址 映射识别');
check(m2.fProjTxt.key === 'projectName', '文本型「项目名称」映射成 projectName（只写名称）');
check(m2.fsqDWw.key === 'projectName', '关联型「项目名称」也按标题映射（写入时被跳过）');
const v2 = W.buildValues({ date: '2026-11-19', title: '盘点', projectId: 'p1' }, CTX2);
check(v2.values.fCode === 'GF-001', '项目编号写入文本列');
check(v2.values.fClient === '广发银行', '客户名称写入文本列');
check(v2.values.fAddr === '广州市天河区xx路', '项目地址写入文本列（取 client.addresses 第一条）');
check(v2.values.fProjTxt === '广发银行WAF', '文本型项目名称只写项目名，不带编号');

/* 项目经理列：以前没有识别规则，示例 JSON 里即使有「项目经理」也会落到通用的「项目」规则，
   写成「编号 + 名称」或整列留空。现在按人员档案姓名写入，和项目表推送口径一致。 */
const SCHEMA3 = Object.assign({}, SCHEMA, {
  fMgr: { title: '项目经理', type: 'user' },
  fMgrTxt: { title: '项目经理文本', type: 'text' }
});
const m3 = W.mapFields(SCHEMA3);
check(m3.fMgr.key === 'manager' && m3.fMgrTxt.key === 'manager',
  '「项目经理」列识别成 manager，不被当成实施人员或项目名');
check(!!W.SOURCE_KEYS.manager, '列映射下拉里有「项目经理」来源');
const CTX3 = Object.assign({}, CTX, {
  schema: SCHEMA3,
  projectById: id => ({ p1: { id: 'p1', code: 'GF-001', name: '广发银行WAF',
    manager: '徐子君(Mangmang)', managerId: 'pe1' } })[id] || null,
  managerLabel: x => (({ pe1: '徐子君' })[x && x.managerId] || String((x && x.manager) || ''))
});
const v3 = W.buildValues({ date: '2026-11-19', title: '盘点', projectId: 'p1' }, CTX3);
check(Array.isArray(v3.values.fMgr) && v3.values.fMgr[0] === '徐子君' &&
  v3.values.fMgrTxt === '徐子君',
  '项目经理写入人员档案姓名（不写括号账号），文本列同样写姓名：' + JSON.stringify([v3.values.fMgr, v3.values.fMgrTxt]));
const v3fb = W.buildValues({ date: '2026-11-19', title: '盘点', projectId: 'p1' },
  Object.assign({}, CTX3, { managerLabel: null }));
check(Array.isArray(v3fb.values.fMgr) && v3fb.values.fMgr[0] === '徐子君(Mangmang)',
  '没有 managerLabel 上下文时回落到项目档案的手填经理');

const batch = W.buildRecords([
  { date: '2026-11-19', title: '甲' },
  { date: '2026-11-20', title: '乙' }
], CTX);
check(batch.records.length === 2 && batch.records[0].values.fL6Bhi === '甲', '批量生成两条记录');
check(batch.skipped.length === 3 && new Set(batch.skipped).size === 3,
  '跳过的字段去重回报（关联/图片/附件三类）：' + batch.skipped.join('、'));

const empty = W.buildRecords([{ date: '', title: '' }], CTX);
check(Array.isArray(empty.records), '空数据不报错');

console.log('\n企业微信记录生成：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
