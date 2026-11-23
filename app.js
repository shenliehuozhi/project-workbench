/* 项目工作台 Project Workbench — 纯前端应用，数据存于本机 IndexedDB 数据库（见 db.js） */
'use strict';

/* ============ 图标 ============ */
const ICONS = {
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  database: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21a9 9 0 1 1 9-9c0 1.7-1.3 3-3 3h-1.6a1.9 1.9 0 0 0-1.4 3.2c.5.6.1 1.8-1 1.8z"/><circle cx="7.6" cy="12" r="1"/><circle cx="10" cy="8" r="1"/><circle cx="14.5" cy="7.6" r="1"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/><path d="m8.5 13 2 2 4-4"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0 4 4m-4-4L8 8M4 17v3h16v-3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 4.5v9L12 21l-9-4.5v-9z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9 2 2-2 2 1.5 1.5-2 2L18 9l-2 2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2z"/><path d="M4 17a2 2 0 0 1 2-2h13M8 7h7M8 11h5"/></svg>',
  paperclip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-2.8-2.8l7.6-7.6"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M8 16h8v5H8z"/></svg>',
  expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>',
  shrink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5H8l-4.5 3v-6.2A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/><path d="M8.5 11.5h7M8.5 15h4"/></svg>',
  leave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z"/><path d="M12 12v7a2.5 2.5 0 0 0 5 0"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.3"/><path d="M14 10.5a4 4 0 0 0-5.7 0L5.5 13.3a4 4 0 0 0 5.7 5.7l1.3-1.3"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m21 16-5-5-9 9"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 4 6 2 6-2v14l-6 2-6-2-6 2V6z"/><path d="M9 4v14M15 6v14"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
};
const icon = n => ICONS[n] || '';

/* ============ 常量 ============ */
const STORAGE_KEY = 'pwb_data_v1';
const COLORS = ['#3b63e8', '#169c63', '#e79420', '#e05252', '#7a5ad9', '#0ea5b7'];
const WEEK_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
/* 工作安排状态 = 工作反馈的结果，两者合成一个字段。
 * 一条安排做到哪一步，改状态就是交代一次：初始「未开始」，切成
 * 已完成 / 部分 / 顺延 / 取消 时弹工作反馈，把产出、原因、顺延日期一起落下来。
 * 不再有「一天一条日报」那一层 —— 反馈永远挂在具体某条安排上。 */
const PLAN_STATUS = {
  todo: { label: '未开始', short: '未开始', cls: 'tag-gray', dot: '#b9c2d0', result: false },
  done: { label: '已完成', short: '已完成', cls: 'tag-green', dot: '#169c63', result: true },
  part: { label: '部分', short: '部分', cls: 'tag-blue', dot: '#3b63e8', result: true },
  carry: { label: '顺延', short: '顺延', cls: 'tag-orange', dot: '#e79420', result: true },
  cancel: { label: '取消', short: '取消', cls: 'tag-gray', dot: '#94a3b8', result: true }
};
const PLAN_STATUS_ORDER = ['todo', 'done', 'part', 'carry', 'cancel'];
/* 改到这四个状态要交代一次反馈；改回「未开始」等于撤销交代，不弹窗 */
const PLAN_RESULT_KEYS = ['done', 'part', 'carry', 'cancel'];
const statusLabel = k => (PLAN_STATUS[k] || PLAN_STATUS.todo).label;
const statusIsResult = k => !!(PLAN_STATUS[k] && PLAN_STATUS[k].result);
/* 没做完的原因：唯一能产出管理价值的一栏，按月看分布就知道卡在哪 */
const RESULT_CAUSE = {
  client: '客户变更',
  depend: '依赖未就绪',
  tech: '技术阻塞',
  people: '人力冲突',
  estimate: '估时偏差'
};
// 时段只区分上午 / 下午 / 晚上，不记录具体时间点；「全天」= 上午 + 下午，占两个时段
const PLAN_PERIOD = {
  allday: { label: '全天', cls: 'tag-green', order: 0 },
  morning: { label: '上午', cls: 'tag-blue', order: 1 },
  afternoon: { label: '下午', cls: 'tag-orange', order: 2 },
  evening: { label: '晚上', cls: 'tag-purple', order: 3 }
};
/* 请假：和正常安排共用一张表，靠 kind 区分。
   请假也是「这天这个时段这个人不在」，所以照样占一个时段（月底不会显示漏填工时），
   但它不挂项目、不进派单 / 复核 / 项目工时结算 —— 见 settlelogic.js 的 isLeave。 */
const LEAVE_TYPE = { personal: '事假', sick: '病假', annual: '年假', comp: '调休', other: '其他' };
const isLeave = p => !!(p && p.kind === 'leave');
const leaveTypeOf = p => (p && LEAVE_TYPE[p.leaveType]) ? p.leaveType : 'personal';
const leaveLabel = p => LEAVE_TYPE[leaveTypeOf(p)];
/* 请假在日历 / 表格里的统一颜色（和项目色区分开，一眼看出不是项目活）
   用青色：日历里红 / 绿 / 紫已经专门表示「未来 / 已完成 / 非完成」，
   请假不是工作安排，不能再挤进这三色里 */
const LEAVE_COLOR = '#0f8fa0';
/* 退场：取消 / 顺延。这两种状态意味着「当天这条已经不是待办了」——
   取消是不做了（或转成了待办），顺延是把活挪到了别的日期（目标日另有新条）。
   数据要留（对账、连续顺延次数），但日历上不再占格子、复核里不再算一条。 */
const RETIRE_STATUS = ['cancel', 'carry'];
const isRetired = p => RETIRE_STATUS.indexOf(p && p.status) >= 0;
/* 日历块只回答三件事：还没到（未来）、做完了（已完成）、该做没做完（非完成）。
   所以颜色只按这三态给，不再用「浅色淡出」表示已完成 —— 淡了就既看不清是什么、
   也分不出是完成还是没填。项目名 / 编号退到 title 提示里，一块地方只留一个主导色。 */
const CAL_STATE = {
  future: { cls: 'st-future', color: '#e05252', label: '还没到' },
  done: { cls: 'st-done', color: '#169c63', label: '已完成' },
  open: { cls: 'st-open', color: '#7a5ad9', label: '没做完' }
};
const CAL_STATE_ORDER = ['future', 'done', 'open'];
/* 顺延 / 取消已经在 RETIRE_STATUS 里被日历过滤掉，走不到这里；
   剩下的「部分」是做了没做完，和逾期未做一样算非完成 */
function calStateOf(p) {
  if (p && p.status === 'done') return 'done';
  const d = String((p && p.date) || '');
  if (d && d > todayKey()) return 'future';
  return 'open';
}
const calStateMeta = p => CAL_STATE[calStateOf(p)] || CAL_STATE.open;
const retiredName = p => {
  const f = (p && p.feedback) || {};
  if (p && p.status === 'carry') return '已顺延';
  return f.cause === 'handoff' ? '已转待办' : '已取消';
};
/* 复核三项：派单 → 打卡 → 工时。
 * 顺序即业务顺序：先派单，再确认打卡，最后才填工时 —— 没派单、没打卡的工时不算有效工时。
 * 每项是互斥单选：只有「已」算通过，其余（未 / 未申请 / 待确认）都算未满足、界面标红。 */
const REVIEW_ITEMS = [
  { key: 'dispatch', label: '派单', full: '是否派单' },
  { key: 'checkin', label: '打卡', full: '是否打卡' },
  { key: 'hours', label: '工时', full: '是否填写工时' }
];
/* 每项能选的状态，三选一，只能占其中一个：
 *   派单多一个「未申请」（还没走派单流程）；打卡多一个初始态「待确认」（还没核对考勤）。 */
const REVIEW_OPTIONS = {
  dispatch: [
    { key: 'yes', label: '已派单' },
    { key: 'no', label: '未派单' },
    { key: 'unapplied', label: '未申请' }
  ],
  checkin: [
    { key: 'yes', label: '已打卡' },
    { key: 'no', label: '未打卡' },
    { key: 'pending', label: '待确认' }
  ],
  hours: [
    { key: 'yes', label: '已填写' },
    { key: 'no', label: '未填写' }
  ]
};
/* 非「已」一律标红：明确否定的「未…」和还没走的「未申请 / 待确认」都算未满足 */
const REVIEW_STATE = {
  yes: { label: '已', cls: 'rv-yes' },
  no: { label: '未', cls: 'rv-no' },
  unapplied: { label: '未申请', cls: 'rv-no' },
  pending: { label: '待确认', cls: 'rv-no' }
};
const reviewOptions = key => REVIEW_OPTIONS[key] || REVIEW_OPTIONS.hours;
const reviewInitialOf = key => SettleCore.reviewInitialOf(key);
const reviewStateCls = v => (REVIEW_STATE[v] || REVIEW_STATE.no).cls;
/* 存进 plan 的合法取值：yes / no / unapplied / pending 是人的结论；'auto' 表示还没表态 */
const RV_SET = ['yes', 'no', 'unapplied', 'pending', 'auto'];
/* 老数据归一：'na'（不适用 / 不派单）并入「已」；'' / 非法值回到自动推断（显示初始态） */
const rvNorm = v => (v === 'yes' || v === 'na') ? 'yes' : (v === 'no') ? 'no'
  : (v === 'unapplied' || v === 'pending') ? v : 'auto';
/* 复核确认 = 签字。签字后派单 / 打卡 / 工时 三项全部冻结，
 * 只有把复核状态改回「未确认」（撤销确认）才能再改；批量派单 / 补工时的旁路也要遵守。 */
const REVIEW_LOCK_TIP = '已复核确认：派单 / 打卡 / 工时 已锁定；请先在「复核确认」里撤销确认，再修改';
const HOURS_LOCK_TIP = '工时按「日期 + 时段」共用：这一时段里还有已复核确认的安排，整段工时已锁定；请到「复核确认」把这一时段已确认的行都撤销，再修改';
const reviewLocked = p => SettleCore.reviewLocked(p);
/* 工时按「日期 + 时段」共用一格：同段只要有一条已确认，这一格工时也一起锁 */
const slotReviewLocked = p => !!p && (reviewLocked(p) || slotPlans(p).some(reviewLocked));
/* 某一项某个状态在界面上的说法：已派单 / 未派单 / 未申请 …，未知状态回落初始态 */
function rvLabel(key, state) {
  const opt = reviewOptions(key).find(x => x.key === state);
  if (opt) return opt.label;
  return (reviewOptions(key).find(x => x.key === reviewInitialOf(key)) || {}).label || '未';
}
/* 对外展示（申请单 / 安排表单 / 导出表格 / TXT）里，「派单 / 打卡」状态一律取复核结论。
 * 批次阶段只记录「这张申请单发给谁、经理派了没」，是流程进度、不是结论：
 * 手选「已派单」或「一键确认」不会生成批次，若还拿批次阶段展示，就会出现
 * 复核里明明「已派单」、申请单里却写「未申请」的两本账。 */
function reviewStateText(p, key) { return rvLabel(key, reviewStateOf(p, key)); }
function reviewTagHtml(p, key) {
  const st = reviewStateOf(p, key);
  return '<span class="tag ' + (st === 'yes' ? 'tag-green' : 'tag-red') + '">' + esc(rvLabel(key, st)) + '</span>';
}
/* 结算：工时填报的口径。月底按项目经理归集申请派单，三项齐全且经理已派单才算结算完成 */
// 工时预估：上午 / 下午 / 晚上 各 4 小时，全天 8 小时
const HOURS_BY_PERIOD = { morning: 4, afternoon: 4, evening: 4, allday: 8 };
/* 派单批次状态：none 未申请 · draft 草稿 · applied 已申请待派 · dispatched 经理已派单 */
const DISPATCH_STAGE = {
  none: { label: '未申请', cls: 'tag-gray' },
  draft: { label: '草稿', cls: 'tag-blue' },
  applied: { label: '已申请', cls: 'tag-orange' },
  dispatched: { label: '已派单', cls: 'tag-green' }
};
const BATCH_STATUS = {
  draft: { label: '草稿', cls: 'tag-blue' },
  sent: { label: '已发出', cls: 'tag-orange' },
  dispatched: { label: '经理已派单', cls: 'tag-green' }
};
/* 交付模板：项目档案按模板一次铺开安排与检查清单 */
const TEMPLATE_CAT = {
  cutover: { label: '割接实施', cls: 'tag-blue' },
  compliance: { label: '等保整改', cls: 'tag-orange' },
  waf: { label: '安全上线', cls: 'tag-green' },
  ops: { label: '运维服务', cls: 'tag-purple' },
  custom: { label: '自定义', cls: 'tag-gray' }
};
/* 外部支持单：打原厂 400 报修 / 巡检 / 变更 / 技术支持，凭厂商工单号跟进 */
const TICKET_TYPE = {
  inspect: { label: '巡检支持', cls: 'tag-blue' },
  fault: { label: '故障报修', cls: 'tag-red' },
  change: { label: '变更支持', cls: 'tag-orange' },
  tech: { label: '技术支持', cls: 'tag-green' }
};
const TICKET_STATUS = {
  open: { label: '已报单', cls: 'tag-orange' },
  doing: { label: '处理中', cls: 'tag-blue' },
  waiting: { label: '待厂商回复', cls: 'tag-purple' },
  closed: { label: '已关闭', cls: 'tag-green' }
};
/* 对接人可以多个：contacts 是结构化数组，contact 仍是拼接后的兼容字符串
   （数据库索引、全局搜索、报表导出都读它；两边在 normalize 里互相补齐）。 */
function ticketContactText(list) {
  return (Array.isArray(list) ? list : [])
    .map(x => [x && x.name, x && x.phone].filter(Boolean).join(' · '))
    .filter(Boolean).join('；');
}
function ticketContactsOf(raw, list) {
  const out = (Array.isArray(list) ? list : [])
    .filter(x => x && (x.name || x.phone)).slice(0, 20).map(x => ({
      name: String(x.name || '').trim().slice(0, 80),
      phone: String(x.phone || '').trim().slice(0, 80)
    }));
  if (!out.length) {
    String(raw || '').trim().split(/[；;\n]+/).map(s => s.trim()).filter(Boolean).forEach(s => {
      out.push({ name: s.slice(0, 80), phone: '' });
    });
  }
  return out;
}
const SETTLE_STATE = {
  settled: { label: '已结算', cls: 'st-ready' },
  applied: { label: '已申请待派', cls: 'st-applied' },
  ready: { label: '可申请', cls: 'st-ready' },
  noDispatch: { label: '派单未满足', cls: 'st-dispatch' },
  noHours: { label: '缺工时', cls: 'st-hours' },
  noCheckin: { label: '缺打卡', cls: 'st-checkin' },
  multi: { label: '多项待补', cls: 'st-multi' }
};
const LOG_KIND = {
  issue: { label: '问题', cls: 'tag-red' },
  todo: { label: '待办', cls: 'tag-orange' },
  note: { label: '备忘', cls: 'tag-gray' }
};
const LOG_STATUS = {
  open: { label: '待处理', cls: 'tag-orange' },
  doing: { label: '处理中', cls: 'tag-blue' },
  waiting: { label: '待确认', cls: 'tag-purple' },
  resolved: { label: '已解决', cls: 'tag-green' }
};
/* 待办四象限优先级（艾森豪威尔矩阵）：重要 × 紧急。空值表示未分类，兼容旧数据。 */
const PRIORITY = {
  q1: { label: '重要紧急', cls: 'tag-red', dot: 'p-q1', order: 0 },
  q2: { label: '重要不紧急', cls: 'tag-orange', dot: 'p-q2', order: 1 },
  q3: { label: '不重要但紧急', cls: 'tag-blue', dot: 'p-q3', order: 2 },
  q4: { label: '不重要不紧急', cls: 'tag-gray', dot: 'p-q4', order: 3 }
};
const priorityOf = l => PRIORITY[l && l.priority] ? l.priority : '';
/* 四象限标签：有分类给彩色标签；没分类也给一个虚线灰标签占位，
   这样每行都能看到「优先级」这一格，不会以为标签丢了。 */
const priorityTagHtml = (l, extraTitle) => {
  const k = priorityOf(l);
  const titleAttr = extraTitle ? ' title="' + esc(extraTitle) + '"' : '';
  return k
    ? '<span class="tag ' + PRIORITY[k].cls + '"' + titleAttr + '>' + PRIORITY[k].label + '</span>'
    : '<span class="tag tag-none"' + (titleAttr || ' title="还没分象限：编辑这条即可选择"') + '>未分类</span>';
};
/* 子任务：列表 / 看板只显示完成进度，增删与打勾在详情弹窗里做 */
const subtasksOf = l => (l && Array.isArray(l.subtasks)) ? l.subtasks : [];
const subtaskDoneN = l => subtasksOf(l).filter(s => s.done).length;
const subtaskChipHtml = l => {
  const all = subtasksOf(l);
  if (!all.length) return '';
  const d = subtaskDoneN(l);
  return '<span class="link-badge st-badge' + (d === all.length ? ' st-all-done' : '') +
    '" title="子任务 ' + d + '/' + all.length + ' 已完成">' + icon('check') + '<b>' + d + '</b>/' + all.length + '</span>';
};
const STALE_DAYS = 3;
const PROJ_STATUS = {
  active: { label: '进行中', cls: 'tag-green' },
  paused: { label: '暂停', cls: 'tag-orange' },
  done: { label: '已结项', cls: 'tag-gray' }
};
/* 设备实施阶段：SN 唯一 ⇒ 一台设备只属于一个项目，阶段直接挂在设备上。
   days = 在该阶段停留超过多少天要报警（0 表示不参与卡点计算）。
   mark = 「完成本阶段」时要写入的时间字段。 */
const ASSET_STAGE = {
  toArrive:   { label: '待到货', cls: 'tag-gray',   days: 15, mark: 'arrivedAt' },
  toMount:    { label: '待上架', cls: 'tag-orange', days: 7,  mark: 'mountedAt' },
  installing: { label: '实施中', cls: 'tag-blue',   days: 15, mark: 'liveAt' },
  toAccept:   { label: '待验收', cls: 'tag-purple', days: 7,  mark: 'acceptedAt' },
  warranty:   { label: '维保中', cls: 'tag-green',  days: 0,  mark: '' },
  stopped:    { label: '已停用', cls: 'tag-gray',   days: 0,  mark: '' }
};
const STAGE_FLOW = ['toArrive', 'toMount', 'installing', 'toAccept', 'warranty'];
const STAGE_MARK_LABEL = {
  toArrive: '标记到货', toMount: '标记上架', installing: '标记上线',
  toAccept: '标记验收', warranty: '', stopped: ''
};
const STOP_REASON = { scrap: '报废', retire: '退役', handover: '移交客户', idle: '闲置不用' };
const ACCOUNT_STATUS = {
  active: { label: '启用', cls: 'tag-green' },
  disabled: { label: '停用', cls: 'tag-orange' },
  recycled: { label: '已回收', cls: 'tag-gray' }
};
const ASSET_CATEGORIES = ['安全设备', '网络设备', '服务器', '工控机', '终端 / 手持机', '安防设备', '存储设备', '外设 / 配件', '其他'];
/* 产品类别 / 品牌：既能手填也能下拉选。用户在表单里输入过的值（含未保存的）去重留在本机，
   下次打开同样的表单直接出现在候选里；已建档设备的取值也一并列进候选。 */
const ASSET_FIELD_HISTORY_KEY = 'pwb_asset_field_history_v1';
function assetFieldHistory() {
  const empty = { category: [], brand: [] };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const o = JSON.parse(localStorage.getItem(ASSET_FIELD_HISTORY_KEY) || '{}') || {};
    ['category', 'brand'].forEach(k => {
      empty[k] = Array.isArray(o[k]) ? o[k].filter(x => typeof x === 'string' && x.trim()) : [];
    });
  } catch (e) { /* 存不了就只用本次会话里的候选 */ }
  return empty;
}
function rememberAssetField(kind, value) {
  if (kind !== 'category' && kind !== 'brand') return;
  if (typeof localStorage === 'undefined') return;
  const v = String(value == null ? '' : value).trim();
  if (!v) return;
  const h = assetFieldHistory();
  if (h[kind].indexOf(v) >= 0) return;
  h[kind].push(v);
  try { localStorage.setItem(ASSET_FIELD_HISTORY_KEY, JSON.stringify(h)); } catch (e) {}
}
function assetCandidateList(kind) {
  const base = kind === 'category' ? ASSET_CATEGORIES.slice() : [];
  const used = (DATA.assets || []).map(x => String((x && x[kind]) || '').trim()).filter(Boolean);
  return base.concat(used).concat(assetFieldHistory()[kind] || [])
    .filter((v, i, a) => a.indexOf(v) === i);
}
/* 原生 datalist 保留手输能力，右侧小箭头调用 showPicker 把候选直接展开 */
function listInputHtml(name, value, listId, opts) {
  const o = opts || {};
  return '<div class="list-input">' +
    '<input name="' + esc(name) + '" list="' + esc(listId) + '" value="' + esc(value) + '"' +
      (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') +
      (o.history ? ' data-history="' + esc(o.history) + '"' : '') + '>' +
    '<button type="button" class="list-input-arrow" data-action="list-pick"' +
      ' title="展开候选项（也可以直接输入）" tabindex="-1">▾</button></div>';
}
/* 安全交付口径：授权类型决定到期后设备还能不能跑，服务等级决定出问题多久到场。
   两者都允许手填（各家合同叫法不同），datalist 只给常用值提示 */
const LICENSE_TYPES = ['永久授权', '订阅制（年付）', '订阅制（三年）', '试用授权', '随设备附赠'];
const SERVICE_LEVELS = ['金牌 7×24×4', '银牌 5×8×NBD', '铜牌 5×8', '标准原厂保修', '无维保'];
/* 交付物 / 附件：拓扑、方案、配置备份、截图、验收材料都挂到项目 / 设备 / 问题上，
   文件字节存独立 IndexedDB，清单进 SQLite，页面按实体反查 */
const ATTACH_KIND = {
  image: { label: '图片', cls: 'att-image' },
  pdf: { label: 'PDF', cls: 'att-pdf' },
  doc: { label: '文档', cls: 'att-doc' },
  sheet: { label: '表格', cls: 'att-sheet' },
  archive: { label: '压缩包', cls: 'att-archive' },
  config: { label: '配置 / 文本', cls: 'att-config' },
  other: { label: '文件', cls: 'att-other' }
};
/* 知识分类：故障案例由问题沉淀而来，其余为手工整理的交付经验 */
const KNOWLEDGE_CAT = {
  case: { label: '故障案例', cls: 'tag-orange' },
  scheme: { label: '方案设计', cls: 'tag-blue' },
  ops: { label: '运维手册', cls: 'tag-green' },
  product: { label: '产品资料', cls: 'tag-purple' },
  lesson: { label: '经验复盘', cls: 'tag-gray' }
};
const ACCOUNT_TYPES = ['系统管理员', '普通用户', '运维账号', '接口 / API', '数据库', '第三方平台', '其他'];
/* 人员档案：所有项目人员的唯一来源 */
const PERSON_TYPE = {
  internal: { label: '我方人员', cls: 'tag-blue' },
  customer: { label: '客户方', cls: 'tag-purple' },
  partner: { label: '第三方', cls: 'tag-orange' }
};
const PERSON_STATUS = {
  active: { label: '在职', cls: 'tag-green' },
  inactive: { label: '停用', cls: 'tag-gray' }
};
const PERSON_ROLES = ['项目经理', '实施工程师', '实施工程师（网络安全）', '安全服务工程师', '售前工程师', '运维工程师', '开发工程师', '测试工程师', '前端 / 设计', '数据分析师', '客户联系人', '客户方 IT', '客户运维主管', '其他'];
// 旧版演示数据里的临时称呼，升级时映射到正式人员姓名
const DEMO_NAME_ALIAS = { '刘工': '刘洋', '我方运维': '孙浩' };
const DEMO_VERSION = 26;

/* 预置交付模板：老库首次升级时补一次，用户删空后不再自动加回 */
function defaultTemplates() {
  const at = Date.now() - 86400000 * 30;
  return [
    {
      id: 'tpl-cutover', name: '防火墙割接（标准）', category: 'cutover',
      summary: '双机替换 / 策略迁移 / 凌晨窗口割接，覆盖现状梳理、回滚预案、业务验证与验收归档。',
      note: '适用范围：出口防火墙替换或双机割接。\n关键控制点：割接前导出配置与策略清单，明确回退窗口；割接后 24 小时内完成业务回归与观察。',
      plans: [
        { offset: -3, period: 'allday', title: '现场勘察与现状信息收集', hours: 8, caseNote: '机柜、电源、上行链路、现网策略与 NAT 规则清单。' },
        { offset: -2, period: 'allday', title: '割接方案与回滚预案', hours: 8, caseNote: '与客户确认割接窗口、回退条件与联系人。' },
        { offset: -1, period: 'afternoon', title: '配置备份与双机预配置', hours: 4, caseNote: '导出全量配置，主备心跳与 VRID 按现网规划预配置。' },
        { offset: 0, period: 'evening', title: '割接窗口实施与业务切换', hours: 4, caseNote: '按方案切换，逐项记录变更与验证结果。' },
        { offset: 1, period: 'morning', title: '业务回归验证与观察', hours: 4, caseNote: '核心业务逐条回归，观察会话同步、丢包与告警。' },
        { offset: 2, period: 'allday', title: '策略固化与文档移交', hours: 8, caseNote: '交付割接报告、策略清单、配置备份与回滚步骤。' },
        { offset: 3, period: 'afternoon', title: '客户验收与资料归档', hours: 4, caseNote: '验收单签字，资料归档到项目交付物。' }
      ],
      checklist: [
        '割接前配置与策略清单已导出并双方确认',
        '回退方案、回退条件与窗口时间已书面确认',
        '主备心跳、会话同步与 VRID 核对完成',
        '核心业务回归验证通过并留痕',
        '割接报告、拓扑与配置备份已归档',
        '验收单签字并登记维保起止日期'
      ],
      createdAt: at, updatedAt: at
    },
    {
      id: 'tpl-compliance', name: '等保 2.0 整改（三级）', category: 'compliance',
      summary: '按测评差距逐项整改：主机基线、日志留存、账号权限与审计，最后配合测评闭环。',
      note: '适用范围：等保三级差距整改。\n推进方式：先做不花钱的加固项，再排需要采购或客户配合的整改项，每周同步一次进度。',
      plans: [
        { offset: 0, period: 'allday', title: '测评报告解读与差距确认', hours: 8, caseNote: '按控制项拆解差距，标注责任人与所需资源。' },
        { offset: 2, period: 'allday', title: '主机与网络基线加固', hours: 8, caseNote: '账号口令、服务端口、访问控制与补丁基线。' },
        { offset: 5, period: 'allday', title: '日志审计与留存配置', hours: 8, caseNote: '日志接入范围与 180 天留存策略。' },
        { offset: 8, period: 'allday', title: '账号权限与审计策略整改', hours: 8, caseNote: '特权账号、双因子与操作审计。' },
        { offset: 12, period: 'allday', title: '整改自查与复核', hours: 8, caseNote: '按差距清单逐项回填证据。' },
        { offset: 15, period: 'allday', title: '测评配合与问题闭环', hours: 8, caseNote: '现场配合测评，记录新发现问题并排期。' },
        { offset: 18, period: 'afternoon', title: '整改报告与验收归档', hours: 4, caseNote: '输出整改报告与证据材料清单。' }
      ],
      checklist: [
        '差距清单已拆到控制项、责任人与完成时间',
        '主机 / 网络 / 数据库基线加固完成并留证据',
        '日志接入范围与 180 天留存已落实',
        '特权账号与操作审计策略已启用',
        '整改证据按控制项归档，能直接提交测评',
        '整改报告与验收材料已交付客户'
      ],
      createdAt: at, updatedAt: at
    },
    {
      id: 'tpl-waf', name: 'WAF 上线（反向代理）', category: 'waf',
      summary: '业务梳理 → 部署与证书 → 策略调优 → 业务回归 → 上线观察与运维交接。',
      note: '适用范围：官网 / 业务系统 WAF 反向代理上线。\n关键控制点：回源地址与证书提前确认，策略先观察后拦截，误拦截要有快速白名单通道。',
      plans: [
        { offset: 0, period: 'allday', title: '业务资产与回源梳理', hours: 8, caseNote: '域名、回源 IP、端口、证书与业务接口清单。' },
        { offset: 1, period: 'afternoon', title: '部署架构与证书方案确认', hours: 4, caseNote: '串联 / 旁路、证书部署方式与回源放行范围。' },
        { offset: 2, period: 'morning', title: 'WAF 部署与证书配置', hours: 4, caseNote: '完成设备上线、证书导入与回源连通性验证。' },
        { offset: 3, period: 'allday', title: '防护策略上线与调优', hours: 8, caseNote: '先观察模式，再按命中情况开启拦截。' },
        { offset: 5, period: 'allday', title: '业务回归与误拦截处理', hours: 8, caseNote: '覆盖登录、上传、支付等关键路径。' },
        { offset: 7, period: 'morning', title: '规则库更新与上线观察', hours: 4, caseNote: '规则库更新窗口与告警接收人确认。' },
        { offset: 10, period: 'afternoon', title: '运维交接与验收', hours: 4, caseNote: '交接策略、白名单流程与巡检要求。' }
      ],
      checklist: [
        '域名、回源 IP 与证书清单已确认',
        '回源放行与健康检查已通过',
        '防护策略先观察后拦截，误拦截有白名单流程',
        '关键业务路径回归验证通过',
        '规则库更新窗口与告警接收人已确认',
        '运维手册与验收单已交付'
      ],
      createdAt: at, updatedAt: at
    }
  ];
}

/* ============ 工具 ============ */
const uid = () => 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const toKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); }
const fmtCN = k => { const d = fromKey(k); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; };
/* 今年的日期省年份，跨年的带上——时间轴一跨年就不容易看错 */
const fmtDateShort = k => {
  if (!k) return '';
  const d = fromKey(k);
  const y = new Date().getFullYear();
  const md = (d.getMonth() + 1) + '/' + d.getDate();
  return d.getFullYear() === y ? md : String(d.getFullYear()).slice(2) + '/' + md;
};
const fmtFullCN = k => { const d = fromKey(k); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; };
const WEEK_FULL_NAMES = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
/* 星期简称（配合日期列「星期 / 六」两行版式）：单字，周日用「日」 */
const WEEK_SHORT_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
const fmtTime = ts => { const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
/* 顺延说明里要写明「什么时候动的这次手」：带年份的完整时间，多次顺延能按时间排开 */
const fmtStamp = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const todayKey = () => toKey(new Date());
/* 次日：顺延默认落到第二天，再让用户改 */
const nextDayKey = k => toKey(addDays(fromKey(k), 1));
function weekRangeLabel(s) {
  const e = addDays(s, 6);
  return s.getFullYear() + '年' + (s.getMonth() + 1) + '月' + s.getDate() + '日 — ' + (e.getMonth() + 1) + '月' + e.getDate() + '日';
}
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const nl = v => esc(v).replace(/\n/g, '<br>');
/* ---- 处置类文本：Markdown 渲染 ----
 * 详情区（问题详情、外部支持单跟进、时间线）按 Markdown 渲染；
 * 列表摘要只能用纯文本，否则一张内嵌图就能把列表撑爆。 */
function mdHtml(v) {
  const raw = String(v == null ? '' : v);
  if (!raw.trim()) return '';
  if (typeof MD === 'undefined' || !MD || !MD.render) return nl(raw);
  return '<div class="md-body">' + MD.render(raw) + '</div>';
}
function mdText(v) {
  if (typeof MD === 'undefined' || !MD || !MD.plain) return String(v == null ? '' : v).trim();
  return MD.plain(v);
}
/* 截图文件名用：问题 / 待办 / 备忘，按记录本身的类型取 */
const mdKindOf = l => (l && LOG_KIND[l.kind] ? LOG_KIND[l.kind].label : '问题');
/* 事项级「下一步动作」卡片条：GTD 里清单上该显示的是可动手的下一步，
   而不只是结果描述。已完成的事项不显示，免得误导。 */
function nextActionHtml(l, opt) {
  const v = String((l && l.nextAction) || '').trim();
  if (!v || (l && l.status === 'resolved')) return '';
  const cls = 'next-action' + (opt && opt.compact ? ' is-compact' : '');
  return '<div class="' + cls + '"><span class="na-tag">' + icon('right') + '下一步</span>' +
    '<span class="na-text">' + esc(tlClip(mdText(v), opt && opt.compact ? 70 : 160)) + '</span></div>';
}

/* 表格单元格里的正文：保留换行，只把 Markdown 记号去掉（## 、- 、** 、图片语法），
   这样反馈原文在窄列里也能读，又不会把「##」当成正文显示出来 */
function cellText(v) {
  return String(v == null ? '' : v).split('\n').map(line => line
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/^\s*[-*+]\s+/, '· ')
    .replace(/^\s*>\s?/, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*\|(.*)\|\s*$/, (m, inner) => inner.split('|').join(' ').replace(/\s+/g, ' ').trim())
    .trim()
  ).filter(l => l !== '').join('\n');
}

/* ============ 数据 ============ */
function seed() {
  const ws = mondayOf(new Date());
  const k = n => toKey(addDays(ws, n));
  const projects = [
    { id: 'p1', name: '星海集团 · 互联网出口防火墙割接', code: 'XH-2026-FW', manager: '陈磊', managerId: 'pe1', managerPhone: '138 0000 1122', status: 'active', color: '#3b63e8', startDate: k(-14), dueDate: k(56), note: 'F1000-AI-55 双机替换为 F5000-C，含策略迁移、NAT 梳理与凌晨割接窗口；每周四下午与客户同步进度。',
      client: { company: '星海供应链有限公司', contact: '张伟', phone: '138 0012 8891', email: 'zhangwei@xinghai.com', address: '上海市浦东新区张江路 88 号 A 座 12 层' } },
    { id: 'p2', name: '明远科技 · WAF 与堡垒机上线', code: 'MY-2026-WAF', manager: '周敏', managerId: 'pe3', managerPhone: '139 0000 3344', status: 'active', color: '#169c63', startDate: k(-7), dueDate: k(28), note: '官网 WAF 反向代理上线，含 HTTPS 证书部署、防护策略调优与堡垒机账号纳管。',
      client: { company: '明远科技有限公司', contact: '李娜', phone: '139 2200 4476', email: 'lina@mingyuan.cn', address: '杭州市余杭区文一西路 969 号 3 幢 5 楼' } },
    { id: 'p3', name: '恒安物流 · 等保 2.0 三级整改', code: 'HA-2026-DJBH', manager: '赵鹏', managerId: 'pe4', managerPhone: '136 0000 5566', status: 'paused', color: '#e79420', startDate: k(-21), dueDate: k(42), note: '按三级测评报告 21 项差距整改：主机基线、数据库审计、日志留存 180 天；客户预算审批中，先行推进不花钱的加固项。',
      client: { company: '恒安物流股份公司', contact: '王建国', phone: '136 5580 1123', email: 'wangjg@hengan-log.com', address: '深圳市南山区科技南十二路 18 号' } }
  ];
  let n = 0;
  const P = (pid, day, title, status, o) => {
    o = o || {};
    return {
      id: 'sp' + (++n), projectId: pid, date: k(day), title, status,
      period: o.period || 'allday', staff: o.staff || '',
      caseNote: o.caseNote || '', leftover: o.leftover || '', note: o.note || '',
      createdAt: Date.now()
    };
  };
  const plans = [
    P('p1', 0, '割接前策略梳理与配置备份', 'done', { period: 'morning', staff: '陈磊、刘洋', note: '导出 312 条策略与 NAT 规则，逐条与客户确认保留项' }),
    P('p2', 0, 'WAF 部署方案确认', 'done', { period: 'afternoon', staff: '周敏' }),
    P('p1', 1, '防火墙双机预配置', 'done', { period: 'allday', staff: '刘洋', caseNote: '主备心跳与 VRID 按现网规划完成旁路预配置，割接窗口只做链路切换。', note: '重点核对双机热备与策略顺序' }),
    P('p3', 1, '等保差距项评审会', 'done', { period: 'afternoon', staff: '赵鹏、王建国' }),
    P('p1', 2, '割接窗口：凌晨业务切换', 'todo', { period: 'evening', staff: '陈磊、刘洋', leftover: '切换后财务系统回包异常，已回退策略顺序待复核' }),
    P('p2', 2, 'HTTPS 证书与回源配置', 'done', { period: 'morning', staff: '周敏' }),
    P('p1', 3, '业务验证与回退演练', 'todo', { period: 'morning', staff: '刘洋' }),
    P('p2', 3, 'WAF 上线与防护策略调优', 'todo', { period: 'afternoon', staff: '周敏', leftover: '上传接口被误拦截，白名单需要收窄到具体路径' }),
    P('p3', 3, '主机基线加固清单编制', 'todo', { period: 'evening', staff: '赵鹏', note: '按等保三级要求逐台梳理' }),
    P('p1', 4, '割接后巡检与客户汇报', 'todo', { period: 'afternoon', staff: '陈磊', note: '巡检完成后出割接报告' }),
    P('p2', 4, '堡垒机账号纳管', 'todo', { period: 'morning', staff: '孙浩' }),
    P('p1', 5, '策略固化与文档移交', 'todo', { period: 'allday', staff: '刘洋', caseNote: '交付《割接报告》《策略清单》与配置备份。' })
  ];
  // 同一时段多条安排：一个上午可能同时推进两件事，但工时只有一个「上午 4 小时」，
  // 所以这两条共用一个时段工时，月底统计不会重复计
  plans.push(P('p1', 0, '设备上架与链路对接', 'todo', { period: 'morning', staff: '刘洋', note: '与策略梳理同步进行' }));
  plans.push(P('p2', 3, 'WAF 规则库更新', 'todo', { period: 'afternoon', staff: '周敏' }));
  // 跨周 / 跨月 / 跨年示例，让「按月」「按年」查看与复核历史都有数据
  const todayD = new Date();
  const backPlan = (mb, day, pid, title, status, o) => {
    const dt = new Date(todayD.getFullYear(), todayD.getMonth() - mb, day);
    const item = P(pid, 0, title, status, o);
    item.date = toKey(dt);
    item.createdAt = dt.getTime();
    plans.push(item);
    return item;
  };
  backPlan(0, 2, 'p1', '割接前现场勘察', 'done', { period: 'morning', staff: '陈磊、刘洋', caseNote: '确认机柜空间、电源与上行链路。' });
  backPlan(0, 9, 'p2', 'WAF 回源架构确认', 'done', { period: 'afternoon', staff: '周敏' });
  backPlan(0, 16, 'p1', '割接方案评审', 'done', { period: 'allday', staff: '陈磊、刘洋', caseNote: '客户确认凌晨 0–4 点窗口与回退方案。' });
  backPlan(1, 8, 'p1', '防火墙到货验收', 'done', { period: 'morning', staff: '陈磊、刘洋' });
  backPlan(1, 15, 'p3', '等保差距分析现场访谈', 'done', { period: 'afternoon', staff: '赵鹏' });
  backPlan(1, 22, 'p2', 'WAF 上线立项沟通', 'done', { period: 'morning', staff: '周敏' });
  backPlan(2, 11, 'p1', '现网策略与 NAT 采集', 'done', { period: 'allday', staff: '孙浩' });
  backPlan(3, 6, 'p3', '测评报告解读与整改排期', 'done', { period: 'afternoon', staff: '赵鹏' });
  /* 补充排期：当前周后半段 → 后两周 → 跨月，四种时段（上午 / 下午 / 晚上 / 全天）均匀铺开，
     三个项目、五位工程师交叉排，日历、周泳道、按月复核都有足量数据可看。
     同一时段偶尔放两条安排，用来验证「工时按日期 + 时段共用一格、不重复计」。 */
  [
    ['p1', -13, '新防火墙到货清点与登记', 'done', { period: 'morning', staff: '陈磊、刘洋', caseNote: '核对型号、SN、配件与随箱授权函。' }],
    ['p2', -12, '官网业务域名与回源梳理', 'done', { period: 'afternoon', staff: '周敏' }],
    ['p3', -11, '等保差距报告内部评审', 'done', { period: 'allday', staff: '赵鹏', caseNote: '21 项差距按整改成本分三批排期。' }],
    ['p1', -10, '割接方案初稿编写', 'done', { period: 'afternoon', staff: '刘洋' }],
    ['p1', -7, '割接前拓扑与链路核对', 'done', { period: 'morning', staff: '陈磊、刘洋' }],
    ['p2', -6, 'WAF 回源链路连通性测试', 'done', { period: 'afternoon', staff: '周敏' }],
    ['p3', -5, '主机资产盘点与归属确认', 'done', { period: 'allday', staff: '赵鹏、孙浩' }],
    ['p1', -4, '策略迁移脚本与回滚清单', 'done', { period: 'morning', staff: '刘洋', caseNote: '脚本先在测试环境跑通，再用于割接窗口。' }],
    ['p2', -3, '证书申请材料准备', 'done', { period: 'afternoon', staff: '周敏' }],
    ['p1', -3, '设备上架与走线', 'done', { period: 'morning', staff: '孙浩', note: '与策略迁移脚本同步推进' }],
    ['p1', 2, '割接窗口值守与变更记录', 'done', { period: 'evening', staff: '刘洋', caseNote: '窗口内共 6 项变更，逐项记下回退点与验证结果。' }],
    ['p3', 2, '等保整改责任分工确认', 'done', { period: 'morning', staff: '赵鹏、王建国', note: '按 21 项差距逐条落到责任人' }],
    ['p2', 4, 'WAF 误拦截白名单收窄', 'done', { period: 'afternoon', staff: '周敏', caseNote: '白名单从 /activity/* 收窄到 /activity/upload，避免整段放行。' }],
    ['p3', 5, '主机基线加固抽查', 'todo', { period: 'morning', staff: '赵鹏', leftover: '3 台 CentOS 主机口令策略未生效，需重推一次基线' }],
    ['p2', 5, '堡垒机纳管范围确认', 'todo', { period: 'afternoon', staff: '孙浩', note: '客户希望先纳管 12 台核心服务器' }],
    ['p1', 6, '割接后首周巡检报告', 'todo', { period: 'afternoon', staff: '刘洋', caseNote: '巡检 12 项，输出报告与遗留问题清单。' }],

    ['p1', 7, '策略固化与冗余规则清理', 'todo', { period: 'morning', staff: '刘洋' }],
    ['p2', 7, 'WAF 防护策略月度调优', 'todo', { period: 'afternoon', staff: '周敏' }],
    ['p2', 7, 'WAF 访问日志抽样复核', 'todo', { period: 'afternoon', staff: '孙浩', note: '与策略调优同一时段，工时共用' }],
    ['p3', 7, '数据库审计策略梳理', 'todo', { period: 'allday', staff: '赵鹏' }],
    ['p1', 8, '客户月度交付例会', 'todo', { period: 'morning', staff: '陈磊、刘洋' }],
    ['p2', 8, '堡垒机账号权限复核', 'todo', { period: 'afternoon', staff: '孙浩' }],
    ['p1', 9, '配置基线与变更台账整理', 'todo', { period: 'allday', staff: '刘洋' }],
    ['p3', 9, '日志留存策略核对（180 天）', 'todo', { period: 'morning', staff: '赵鹏、孙浩' }],
    ['p2', 10, 'WAF 证书到期前更新', 'todo', { period: 'morning', staff: '周敏', caseNote: '提前 30 天换证，避免 HTTPS 中断。' }],
    ['p1', 10, '割接验收材料补充', 'todo', { period: 'afternoon', staff: '陈磊' }],
    ['p3', 11, '等保整改证据归档', 'todo', { period: 'afternoon', staff: '赵鹏' }],
    ['p2', 12, 'WAF 上线首月运行报告', 'todo', { period: 'morning', staff: '周敏' }],
    ['p1', 12, 'IPS 特征库升级窗口确认', 'todo', { period: 'evening', staff: '孙浩', note: '与客户确认夜间变更窗口' }],

    ['p1', 14, '出口链路带宽与丢包巡检', 'todo', { period: 'morning', staff: '孙浩' }],
    ['p2', 14, '官网业务回归测试', 'todo', { period: 'afternoon', staff: '周敏、孙浩' }],
    ['p3', 14, '等保整改阶段汇报', 'todo', { period: 'allday', staff: '赵鹏、王建国' }],
    ['p1', 15, '双机主备切换演练', 'todo', { period: 'evening', staff: '刘洋', caseNote: '演练前导出配置，切换后核对会话同步与业务连通。' }],
    ['p2', 16, 'WAF 规则库升级', 'todo', { period: 'morning', staff: '周敏' }],
    ['p3', 16, '主机基线二次复核', 'todo', { period: 'afternoon', staff: '赵鹏' }],
    ['p1', 17, '客户运维培训（防火墙日常运维）', 'todo', { period: 'allday', staff: '陈磊、刘洋' }],
    ['p2', 18, '堡垒机运维交接', 'todo', { period: 'afternoon', staff: '孙浩' }],
    ['p3', 19, '测评机构沟通与复测排期', 'todo', { period: 'morning', staff: '赵鹏' }],
    ['p1', 20, '本月工时与派单归集', 'todo', { period: 'afternoon', staff: '陈磊', note: '月底前把派单、打卡、工时三项复核补齐' }],

    ['p1', 21, '十一月交付总结', 'todo', { period: 'allday', staff: '陈磊' }],
    ['p2', 24, 'WAF 季度策略评审', 'todo', { period: 'afternoon', staff: '周敏、李娜' }],
    ['p3', 28, '等保整改验收准备', 'todo', { period: 'allday', staff: '赵鹏' }],
    ['p1', 32, '十二月割接计划评审', 'todo', { period: 'morning', staff: '陈磊、刘洋' }]
  ].forEach(a => plans.push(P(a[0], a[1], a[2], a[3], a[4])));
  // 复核示例：历史安排大多已打卡，留少量不符合，便于筛选与催办
  plans.forEach((p, i) => {
    if (p.date >= toKey(todayD)) return;
    p.checkin = i % 7 === 3 ? 'no' : 'yes';
    p.dispatch = i % 5 === 2 ? 'na' : '';
    p.reviewedAt = fromKey(p.date).getTime() + 18 * 3600000;
    p.reviewNote = p.checkin === 'no' ? '现场未打卡，已提醒补录' : '';
  });
  // 工时示例：已完成的安排多数已填工时，留一部分缺口体验月底补录
  plans.forEach((p, i) => {
    if (p.status !== 'done') return;
    p.hours = HOURS_BY_PERIOD[p.period] || 8;
    if (i % 4 === 0) { p.hours = 0; return; }
  });
  // 派单批次示例：上月两位经理各一批（陈磊已派单、周敏待派），本月陈磊一批已发出
  const batches = [];
  const mkBatch = (month, managerId, managerName, status, ids, sent, dispatched) => {
    if (!ids.length) return;
    const b = { id: 'sb' + (batches.length + 1), month, managerId, managerName, planIds: ids.slice(),
      status, createdAt: sent, sentAt: sent, dispatchedAt: dispatched || null, note: '' };
    batches.push(b);
    ids.forEach(id => {
      const p = plans.find(x => x.id === id);
      if (!p) return;
      p.batchId = b.id; p.dispatch = 'yes'; p.submittedAt = sent;
      if (dispatched) p.dispatchedAt = dispatched;
    });
  };
  const monthOf = dt => toKey(dt).slice(0, 7);
  const curM = monthOf(new Date(todayD.getFullYear(), todayD.getMonth(), 1));
  const prevM = monthOf(new Date(todayD.getFullYear(), todayD.getMonth() - 1, 1));
  const pickIds = (m, pid, filter) => plans.filter(p => String(p.date).slice(0, 7) === m &&
    p.projectId === pid && (!filter || filter(p))).map(p => p.id);
  const prevSent = fromKey(prevM + '-26').getTime();
  mkBatch(prevM, 'pe1', '陈磊', 'dispatched', pickIds(prevM, 'p1'), prevSent, prevSent + 3 * 86400000);
  mkBatch(prevM, 'pe3', '周敏', 'sent', pickIds(prevM, 'p2'), prevSent + 3600000);
  mkBatch(curM, 'pe1', '陈磊', 'sent', pickIds(curM, 'p1', p => p.status === 'done'), fromKey(curM + '-08').getTime());
  // 本月已到期、还没进批次的安排也补一个「已发出」批次：模拟月中已经找经理申请过的状态，
  // 否则演示数据里本月几乎全是「未申请」，看不到确认与整组确认
  const patch = {};
  batches.forEach(b => { patch[b.month + '|' + (b.managerId || '')] = b; });
  plans.forEach(p => {
    if (p.batchId || p.date > toKey(todayD)) return;
    const proj = projects.find(x => x.id === p.projectId) || {};
    const month = String(p.date).slice(0, 7);
    const key = month + '|' + (proj.managerId || '');
    if (!patch[key]) {
      const sent = fromKey(month + '-05').getTime();
      const earlier = month < prevM;
      patch[key] = { id: 'sb' + (batches.length + 1), month, managerId: proj.managerId || '',
        managerName: proj.manager || '', planIds: [], status: earlier ? 'dispatched' : 'sent',
        createdAt: sent, sentAt: sent, dispatchedAt: earlier ? sent + 2 * 86400000 : null,
        note: '月度汇总批次' };
      batches.push(patch[key]);
    }
    patch[key].planIds.push(p.id);
    p.batchId = patch[key].id;
  });
  // 有派单批次的历史工作视为三项齐备：补齐打卡与工时，让「待确认 / 整组确认」一进来就有真实数据可操作
  plans.forEach(p => {
    if (p.date >= toKey(todayD) || !p.batchId) return;
    if (!p.checkin) p.checkin = 'yes';
    if (!(Number(p.hours) > 0)) p.hours = HOURS_BY_PERIOD[p.period] || 8;
  });
  // 复核确认示例：经理已派单的都签了；已申请待派的签一部分，留几条待确认，便于直接体验确认与提醒
  plans.forEach((p, i) => {
    if (p.date >= toKey(todayD)) return;
    const b = batches.find(x => x.id === p.batchId);
    if (!b) return;
    if (b.status === 'dispatched') {
      p.confirmedAt = (p.reviewedAt || fromKey(p.date).getTime() + 19 * 3600000) + 3600000;
    } else if (b.status === 'sent' && i % 3 === 0) {
      p.confirmedAt = p.reviewedAt || fromKey(p.date).getTime() + 20 * 3600000;
    }
  });
  /* 有缺口但已经线下处置过的示例：签成「手动确认」，把缺口留在复核记录里，
     比清一色的「已确认」更接近真实月底 —— 打卡异常、工时后补都是这么处理的 */
  plans.forEach(p => {
    if (!p.confirmedAt) return;
    const miss = [];
    if (p.checkin !== 'yes') miss.push('checkin');
    if (!(Number(p.hours) > 0)) miss.push('hours');
    if (!miss.length) return;
    p.confirmMode = 'manual';
    p.confirmMiss = miss;
    p.reviewNote = p.reviewNote || '已与项目经理核实并处置，先手动确认';
  });
  const L = (pid, day, kind, title, detail, status, solution) => ({
    id: 'sl' + (++n), projectId: pid, planId: null, date: k(day), kind, title, detail, status,
    solution: solution || '', owner: '', updates: [], reopenCount: 0,
    createdAt: fromKey(k(day)).getTime(),
    updatedAt: fromKey(k(day)).getTime(),
    resolvedAt: null
  });
  const logs = [
    L('p1', 1, 'issue', '割接后部分业务访问超时', '切换后财务系统与 OA 回包不通，初步判断新 NAT 规则与拒绝策略的顺序冲突。', 'resolved', '调整策略顺序并补充 NAT 例外规则，业务恢复正常。'),
    L('p2', 2, 'todo', '整理 WAF 回源 IP 清单', '需覆盖官网与活动页两套回源地址，交给客户网络组放行。', 'open', ''),
    L('p1', 3, 'issue', '防火墙双机心跳偶发中断', '备机每隔数小时出现心跳超时告警，需核对心跳口 VLAN 与专线质量。', 'open', ''),
    L('p3', 3, 'note', '客户确认等保整改范围', '以三级测评报告 21 项差距为准，先做主机加固与日志审计。', 'resolved', '会议纪要已发客户，等待回邮确认。'),
    L('p2', 4, 'todo', '等待客户提供域名证书', '影响 WAF HTTPS 正式上线时间。', 'open', ''),
    L('p1', 4, 'note', '割接后首日客户沟通会', '收集业务侧反馈，确认巡检频次与告警接收人。', 'open', ''),
    // 备忘示例：只记一句话，之后可以转待办、转问题，或直接排到某一天的工作安排
    L('p1', 4, 'note', '客户想追加 IPS 特征库三年授权', '先记着，等割接稳定后再评估报价与生效方式。', 'open', ''),
    L('', 4, 'note', '整理防火墙割接报告发客户', '含设备清单、版本、策略迁移记录与回退步骤。', 'open', ''),
    L('p2', 0, 'note', '问一下 WAF 规则库升级窗口', '规则库每月更新，需与客户确认变更窗口。', 'open', ''),
    L('p2', -1, 'issue', 'WAF 上传接口被误拦截', '活动页上传接口命中防护规则返回 403，需要把白名单收窄到具体路径并回归验证。', 'waiting', '')
  ];
  // 示例：跟进时间一律从登记时刻往后推，保证时间线自洽
  const U = (l, hours, status, text, next, author) => {
    const at = Math.min(fromKey(l.date).getTime() + hours * 3600000, Date.now() - 60000);
    l.updates.push({
      id: 'su' + l.id + '_' + l.updates.length, at, date: toKey(new Date(at)),
      status, text, next: next || '', author: author || ''
    });
  };
  U(logs[0], 5, 'doing', '定位到策略顺序问题：新 NAT 例外规则排在拒绝策略之后，已调整顺序。', '业务侧回归验证', '刘洋');
  U(logs[0], 28, 'resolved', '财务与 OA 访问恢复，回归 12 项核心业务全部正常。', '', '刘洋');
  logs[0].owner = '刘洋'; logs[0].resolvedAt = logs[0].updates[1].at; logs[0].updatedAt = logs[0].updates[1].at;
  U(logs[2], 3, 'doing', '首次告警：备机心跳口误接了管理 VLAN，已记录端口配置。', '与客户网络组核对专线', '刘洋');
  U(logs[2], 9, 'doing', '调整心跳口 VLAN 后告警间隔拉长，仍需观察 24 小时。', '观察期结束后复测', '刘洋');
  U(logs[2], 20, 'waiting', '已持续观察 24 小时，等待客户网络组提供专线抖动记录。', '周四例会跟进确认', '陈磊');
  logs[2].status = 'waiting'; logs[2].owner = '刘洋'; logs[2].updatedAt = logs[2].updates[2].at;
  // 一条上周登记、久未跟进的待办，用于演示催办提醒
  logs[4].date = toKey(addDays(new Date(), -8));
  logs[4].createdAt = fromKey(logs[4].date).getTime();
  U(logs[4], 6, 'waiting', '已发邮件催域名证书，客户运维回复本周内提供。', '周一电话跟进', '周敏');
  logs[4].status = 'waiting'; logs[4].owner = '周敏'; logs[4].updatedAt = logs[4].updates[0].at;

  // 示例双向关联：问题挂到对应的工作安排上，安排侧由 normalize 反向镜像
  const planByTitle = title => plans.find(x => x.title === title);
  const linkLog = (l, titles) => {
    l.planIds = titles.map(t => (planByTitle(t) || {}).id).filter(Boolean);
    l.planId = l.planIds[0] || null;
  };
  linkLog(logs[0], ['割接窗口：凌晨业务切换', '业务验证与回退演练']);
  linkLog(logs[2], ['割接窗口：凌晨业务切换', '割接方案评审']);
  linkLog(logs[4], ['HTTPS 证书与回源配置', 'WAF 规则库更新']);
  linkLog(logs[1], ['WAF 上线与防护策略调优']);
  linkLog(logs[9], ['WAF 上线与防护策略调优']);

  const t = n => toKey(addDays(new Date(), n));
  /* 演示设备按真实实施进度铺开：有正常推进的，也有卡在某一阶段的 */
  const A = (pid, category, brand, model, sn, assetNo, stage, location, firmware, ip, o) => {
    o = o || {};
    /* 履历按已有的时间点回填，让详情页一打开就有东西看 */
    const step = (from, to, date, note) => date
      ? { from, to, at: fromKey(date).getTime(), date, note: note || '', by: '' } : null;
    const log = [
      step('toArrive', 'toMount', o.arrivedAt, '到货签收'),
      step('toMount', 'installing', o.mountedAt, '上架完成'),
      step('installing', 'toAccept', o.liveAt, '联调通过'),
      step('toAccept', 'warranty', o.acceptedAt, o.acceptNo ? '验收单 ' + o.acceptNo : '验收通过')
    ].filter(Boolean);
    if (o.stopReason) log.push({
      from: stage, to: 'stopped', at: fromKey(o.stoppedAt || t(0)).getTime(),
      date: o.stoppedAt || '', note: STOP_REASON[o.stopReason] || '', by: ''
    });
    return {
      id: 'sa' + (++n), projectId: pid, category, brand, model, sn, assetNo, quantity: 1, stage,
      stageAt: o.stageAt || o.acceptedAt || o.liveAt || o.mountedAt || o.arrivedAt || t(-30),
      arrivedAt: o.arrivedAt || '', mountedAt: o.mountedAt || '', liveAt: o.liveAt || '', acceptedAt: o.acceptedAt || '',
      acceptNo: o.acceptNo || '', warrantyMonths: o.warrantyMonths || 0,
      stopReason: o.stopReason || '', stoppedAt: o.stoppedAt || '', stageLog: log,
      hash: o.hash || '',
      location, firmware, ip,
      /* 安全产品按「软件版本 + 特征库/规则库版本」对账：版本不一致时特征库可能压根没更新成功 */
      swVersion: o.swVersion || '', sigVersion: o.sigVersion || '',
      licType: o.licType || '', svcLevel: o.svcLevel || '',
      /* 维保开始：证书生效日 / 合同维保起算日。以前的 purchaseDate 直接沿用，语义就并到这一列 */
      warrantyStart: o.warrantyStart || o.purchaseDate || o.acceptedAt || '',
      warrantyEnd: o.warrantyEnd || warrantyEndOf(o.warrantyStart || o.acceptedAt, o.warrantyMonths),
      owner: o.owner || '', note: o.note || ''
    };
  };
  const assets = [
    A('p1', '安全设备', 'H3C', 'SecPath F5000-C', '210235A2FW5000C01', 'XH-FW-001', 'toAccept', '一号机房 A 区 3 号柜', 'Comware V7', '10.20.1.1',
      { hash: 'A1B2-C3D4-E5F6-7A8B', arrivedAt: t(-62), mountedAt: t(-55), liveAt: t(-5), warrantyMonths: 36, owner: '刘洋',
        note: '割接已切主链路，等客户签验收单',
        swVersion: 'R9153P38', sigVersion: 'IPS-2026.11.01', licType: '订阅制（三年）', svcLevel: '金牌 7×24×4' }),
    A('p1', '安全设备', 'H3C', 'SecPath F1000-AI-55', '210235A1BXH1000234', 'XH-FW-000', 'stopped', '一号机房 A 区 3 号柜', 'Comware V7', '',
      { arrivedAt: t(-360), mountedAt: t(-350), liveAt: t(-340), acceptedAt: t(-320), acceptNo: 'YS-XH-2023-011',
        warrantyMonths: 12, warrantyEnd: t(-12), stopReason: 'retire', stoppedAt: t(-5), owner: '张伟',
        note: '割接后下线，配置已备份，等客户回收处置',
        swVersion: 'R9153P26', sigVersion: 'IPS-2025.09.15', licType: '永久授权', svcLevel: '银牌 5×8×NBD' }),
    A('p1', '安全设备', '奇安信', 'LAS-3000 日志审计', 'LAS3000-2026-0417', 'XH-FW-002', 'toAccept', '一层弱电机房', 'V8.0.5', '10.20.1.30',
      { arrivedAt: t(-40), mountedAt: t(-33), liveAt: t(-11), warrantyMonths: 36, owner: '孙浩',
        note: '日志留存 180 天，已接入防火墙与核心交换',
        swVersion: 'V8.0.5', licType: '随设备附赠', svcLevel: '标准原厂保修' }),
    A('p1', '网络设备', '华为', 'S5735-S24T4X', '210235A1BXH1000555', 'XH-NET-001', 'warranty', '一层弱电机房', 'VRP 5.170', '10.20.255.1',
      { arrivedAt: t(-420), mountedAt: t(-410), liveAt: t(-395), acceptedAt: t(-380), acceptNo: 'YS-XH-2023-003',
        warrantyMonths: 24, warrantyEnd: t(320), owner: '孙浩', note: '核心交换，割接链路上联',
        swVersion: 'V200R019C10SPC500', licType: '永久授权', svcLevel: '银牌 5×8×NBD' }),
    A('p2', '安全设备', '长亭科技', 'SafeLine SL-1000 WAF', 'SL1000-2026-8812', 'MY-WAF-001', 'toAccept', '华东1（杭州）', 'V6.6.1', '121.40.10.21',
      { arrivedAt: t(-26), mountedAt: t(-25), liveAt: t(-3), warrantyMonths: 12, owner: '周敏',
        note: '官网流量已切到 WAF，防护策略持续调优',
        swVersion: 'V6.6.1', sigVersion: 'rules-2026.11.10', licType: '订阅制（年付）', svcLevel: '银牌 5×8×NBD' }),
    A('p2', '安全设备', '奇安信', 'C6100 堡垒机', 'C6100-2026-0915', 'MY-SA-001', 'installing', '华东1（杭州）', 'C6100 V3.2', '10.30.1.15',
      { arrivedAt: t(-20), mountedAt: t(-14), owner: '孙浩', note: '系统装完，卡在客户网络策略未放行',
        swVersion: 'V3.2.6', licType: '永久授权', svcLevel: '标准原厂保修' }),
    A('p3', '安全设备', '安恒信息', 'DAS-3300 数据库审计', 'DAS3300-2026-1103', 'HA-AUD-001', 'toArrive', '客户机房', '', '',
      { stageAt: t(-12), owner: '王建国', note: '供应商缺货，已等 12 天',
        licType: '永久授权', svcLevel: '标准原厂保修' }),
    A('p3', '安全设备', '深信服', 'LAS-1000 日志审计', 'LAS1000-2026-0622', 'HA-LAS-001', 'installing', '客户机房 A 区 3 号柜', 'V7.0.3', '10.8.1.20',
      { arrivedAt: t(-26), mountedAt: t(-20), owner: '赵鹏', note: '系统装完，等待客户开放日志上报端口',
        swVersion: 'V7.0.3', licType: '随设备附赠', svcLevel: '铜牌 5×8' }),
    A('p3', '安全设备', '绿盟科技', 'RSAS NX3 漏扫', 'RSASNX3-2026-0725', 'HA-SCAN-001', 'toAccept', '客户机房 A 区 3 号柜', 'V6.0.11', '10.8.1.30',
      { arrivedAt: t(-40), mountedAt: t(-33), liveAt: t(-11), warrantyMonths: 12, owner: '赵鹏',
        note: '已完成第一轮全量扫描，报告待客户确认',
        swVersion: 'V6.0.11', sigVersion: '漏洞库 2026.11.08', licType: '订阅制（年付）', svcLevel: '铜牌 5×8' })
  ];
  /* 演示用的 License 清单：只有元数据，没有真实文件（列表里会标「示例条目」）
     parsed 是「上传时从授权文件里读出来」的那几项，跟真实解析结果同构 */
  let licSeq = 0;
  const LIC = (name, size, kind, expireAt, note, parsed, startAt) => ({
    id: 'sl' + (++licSeq), name, size, type: '', kind,
    startAt: startAt || (parsed && parsed.beginAt) || '', expireAt, note: note || '',
    uploadedAt: Date.now() - 86400000 * 30, demo: true, parsed: parsed || null
  });
  assets[0].licenses = [LIC('H3C_F5000_IPS特征库_2026-2029.lic', 3.1 * 1024, 'lic', t(700),
    '客户：星海供应链有限公司 · SecPath F5000-C · IPS 特征库三年订阅 · 证书 502233', {
      fmt: 'NSFL', certId: '502233', licType: 'subscription', product: 'SecPath F5000-C', mode: '', model: '',
      subject: '星海供应链有限公司', customer: '星海供应链有限公司', serial: '210235A2FW5000C01',
      fingerprint: 'A1B2-C3D4-E5F6-7A8B', beginAt: t(-5), expireAt: t(700),
      seats: [{ label: '吞吐', value: '20G' }, { label: '虚拟防火墙', value: '32' }],
      flags: [], sign: 'verified', signBy: '内置默认公钥', parsedAt: Date.now() - 86400000 * 30
    }, t(-5))];
  assets[1].licenses = [LIC('F1000-AI-55_永久授权函.pdf', 486 * 1024, 'pdf', t(-12),
    '随设备终身授权，已随旧防火墙退役归档')];
  assets[4].licenses = [LIC('SafeLine_WAF_订阅授权_2026.lic', 2.4 * 1024, 'lic', t(120),
    '客户：明远科技有限公司 · 官网防护 · 证书 402117', {
      fmt: 'NSFL', certId: '402117', licType: 'subscription', product: 'SafeLine WAF', mode: '', model: '',
      subject: '明远科技有限公司', customer: '明远科技有限公司', serial: 'SL1000-2026-8812',
      fingerprint: '', beginAt: t(-3), expireAt: t(120),
      seats: [{ label: '防护域名', value: '12' }, { label: 'QPS', value: '2000' }],
      flags: [], sign: 'verified', signBy: '内置默认公钥', parsedAt: Date.now() - 86400000 * 30
    }, t(-3))];
  assets[8].licenses = [
    LIC('RSAS_NX3_漏洞库订阅_2026-2027.pdf', Math.round(1.2 * 1024 * 1024), 'pdf', t(320), '漏洞库年度订阅，升级前先做快照'),
    LIC('RSAS_NX3_上一期订阅_已到期.pdf', 268 * 1024, 'pdf', t(-10), '已过期，续保合同审批中')
  ];
  const C = (pid, assetId, platform, accountType, username, credential, url, role, status, expireDate, owner, note) => ({
    id: 'sc' + (++n), projectId: pid, assetId, platform, accountType, username, credential, url, role, status, expireDate, owner, note
  });
  const accounts = [
    C('p1', assets[0].id, '防火墙 Web 控制台', '系统管理员', 'admin_xh', 'Xh@Fw2026', 'https://10.20.1.1', '超级管理员', 'active', t(300), '张伟', '客户持有，双人共管'),
    C('p1', assets[2].id, '日志审计后台', '系统管理员', 'admin_las', 'Las#2026xh', 'https://10.20.1.30', '审计管理员', 'active', t(120), '孙浩', '仅安全组可见，日志留存 180 天'),
    C('p1', '', '现场 VPN', '运维账号', 'ops_vpn_xh', 'Vpn!2026xh', 'vpn.xinghai.com', '运维', 'active', t(60), '孙浩', '到期需申请续期'),
    C('p1', assets[1].id, '旧防火墙管理', '系统管理员', 'admin_old', 'OldFw#2025', 'https://10.20.1.0', '超级管理员', 'disabled', '', '张伟', '设备已退役，账号停用待回收'),
    C('p2', assets[4].id, 'WAF 控制台', '系统管理员', 'admin_my', 'My@Waf2026', 'https://waf.mingyuan.cn', '安全管理员', 'active', t(240), '周敏', '含防护策略与证书管理权限'),
    C('p2', assets[5].id, '堡垒机控制台', '运维账号', 'admin_sa', 'Sa#C6100-2026', 'https://10.30.1.15:8443', '运维管理员', 'active', t(90), '孙浩', '纳管范围待客户确认'),
    C('p3', assets[6].id, '数据库审计控制台', '系统管理员', 'admin_das', 'Das#Ha2026', 'https://10.8.1.25', '审计员', 'disabled', t(30), '王建国', '设备未到货，账号待启用')
  ];
  logs[2].assetId = assets[0].id;
  const E = (id, name, code, type, department, role, phone, email, note) => ({
    id, name, code, type, department, role, phone, email, status: 'active', note
  });
  const people = [
    E('pe1', '陈磊', 'EMP-001', 'internal', '项目管理部', '项目经理', '138 0000 1122', 'chenlei@ourteam.cn', '负责安全交付项目群整体推进'),
    E('pe2', '刘洋', 'EMP-002', 'internal', '实施交付部', '实施工程师（网络安全）', '138 0000 2233', 'liuyang@ourteam.cn', '防火墙割接与策略迁移'),
    E('pe3', '周敏', 'EMP-003', 'internal', '安全服务部', '安全服务工程师', '139 0000 3344', 'zhoumin@ourteam.cn', 'WAF 上线与防护策略调优'),
    E('pe4', '赵鹏', 'EMP-004', 'internal', '售前咨询部', '售前工程师', '136 0000 5566', 'zhaopeng@ourteam.cn', '等保差距分析与整改方案'),
    E('pe5', '孙浩', 'EMP-005', 'internal', '运维服务部', '运维工程师', '137 0000 6677', 'sunhao@ourteam.cn', '设备巡检、日志审计与 VPN 运维'),
    E('pe6', '张伟', 'CUS-001', 'customer', '星海供应链', '客户联系人', '138 0012 8891', 'zhangwei@xinghai.com', '客户方项目接口人'),
    E('pe7', '李娜', 'CUS-002', 'customer', '明远科技', '客户运维主管', '139 2200 4476', 'lina@mingyuan.cn', '客户方运维与安全接口人'),
    E('pe8', '王建国', 'CUS-003', 'customer', '恒安物流', '客户方 IT', '136 5580 1123', 'wangjg@hengan-log.com', '客户方信息中心主任')
  ];
  // 演示交付物：只有清单、没有文件字节，点预览会提示「示例条目」
  const attachments = [
    { id: 'sat1', name: '星海出口割接_网络拓扑_现状与目标.vsdx', size: Math.round(2.6 * 1024 * 1024), type: '',
      kind: 'other', note: '客户确认版，割接窗口按目标拓扑执行', uploadedAt: t(-3), demo: true,
      links: [{ type: 'project', id: 'p1' }, { type: 'asset', id: assets[0].id }] },
    { id: 'sat2', name: 'F5000-C_割接前配置备份_2026-11-12.cfg', size: 186 * 1024, type: '',
      kind: 'config', note: '割接前整机配置快照，回滚时先比对', uploadedAt: t(-2), demo: true,
      links: [{ type: 'project', id: 'p1' }, { type: 'asset', id: assets[0].id }] },
    { id: 'sat3', name: '明远WAF_上线验收单_签字版.pdf', size: Math.round(1.4 * 1024 * 1024), type: '',
      kind: 'pdf', note: '客户已签字，原件在项目经理处', uploadedAt: t(-1), demo: true,
      links: [{ type: 'project', id: 'p2' }, { type: 'asset', id: assets[4].id }] }
  ];
  // 时段工时槽：同「日期 + 时段」只留一份工时（取最大值，不重复相加）
  const slots = [];
  const slotMap = {};
  plans.forEach(p => {
    const h = Number(p.hours) > 0 ? Math.min(24, Number(p.hours)) : 0;
    if (!h) return;
    const key = p.date + '@' + p.period;
    if (slotMap[key]) { slotMap[key].hours = Math.max(slotMap[key].hours, h); return; }
    slotMap[key] = { id: key, date: p.date, period: p.period, hours: h };
    slots.push(slotMap[key]);
  });
  // 演示用的关联动态：把示例里已经存在的关联补成事件，时间线不至于空白
  const events = [];
  const evAt = (l, i) => (l.updatedAt || l.createdAt || Date.now()) + i * 60000;
  logs.forEach((l, i) => {
    if (l.assetId) {
      const as = assets.find(a => a.id === l.assetId) || {};
      events.push({
        id: 'sev' + (events.length + 1), at: (l.updatedAt || l.createdAt || Date.now()) + 30000, kind: 'link',
        subjectType: 'log', subjectId: l.id,
        text: '关联设备：挂到「' + (as.model || '设备') + '」上排查',
        links: [{ type: 'asset', id: l.assetId }, { type: 'log', id: l.id }]
          .concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
      });
    }
    if (!(l.planIds || []).length) return;
    events.push({
      id: 'sev' + (events.length + 1), at: evAt(l, 1), kind: 'link',
      subjectType: 'log', subjectId: l.id,
      text: '关联工作安排：挂上 ' + l.planIds.map(pid => '「' + ((plans.find(x => x.id === pid) || {}).title || '安排') + '」').join('、'),
      links: l.planIds.map(pid => ({ type: 'plan', id: pid })).concat([{ type: 'log', id: l.id }])
        .concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
    });
  });
  // 演示知识：一条从问题沉淀的故障案例、一条手工整理的上线检查清单
  const knowledge = [
    { id: 'sk1', title: '防火墙双机割接后业务偶发中断的排查路径', category: 'case',
      tags: ['HA', '割接', '会话同步'],
      summary: '割接后偶发丢包，优先查主备会话同步与 ARP 老化，再回看策略顺序与 NAT 转换。',
      body: '## 现象\n割接完成后业务偶发中断，切换主备时丢包明显。\n\n## 排查过程\n1. 核对主备心跳与 VRID，确认抢占已关闭且优先级一致。\n2. 检查会话同步状态，发现长连接未建立同步。\n3. 对比新旧策略顺序，定位到 NAT 转换后的回流路径缺失。\n\n## 根因与处理\n补齐会话同步与回流路由后恢复稳定；割接前必须导出策略与 NAT 做逐条比对。',
      projectId: 'p1', assetId: assets[0].id, logId: logs[2].id, source: 'issue',
      createdAt: Date.now() - 86400000 * 5, updatedAt: Date.now() - 86400000 * 4 },
    { id: 'sk2', title: '安全设备上线验收材料清单', category: 'ops', tags: ['验收', '交付'],
      summary: '验收前按设备、授权、账号、拓扑、配置备份五类材料逐项核对，避免现场补件。',
      body: '## 交付前自检\n- 设备：SN、型号、位置、软件版本、特征库版本\n- 授权：License 文件、有效期、绑定 SN 核对\n- 账号：管理员账号交接与权限确认\n- 拓扑：现状与目标拓扑图各一份\n- 配置：割接前备份与回滚方案\n\n## 验收现场\n按清单逐项签字，验收单扫描件及时归档到项目下。',
      projectId: '', assetId: '', logId: '', source: 'manual',
      createdAt: Date.now() - 86400000 * 9, updatedAt: Date.now() - 86400000 * 9 }
  ];
  /* 外部支持单示例：打原厂 400 报修 / 巡检 / 变更支持，凭厂商工单号跟进 */
  const at = (n, h, m) => fromKey(t(n)).getTime() + h * 3600000 + (m || 0) * 60000;
  const tickets = [
    {
      id: 'stk1', no: 'CASE-H3C-20261104-0137', vendor: 'H3C', contact: '原厂 400 · 李工',
      projectId: 'p1', assetId: assets[0].id,
      type: 'inspect', status: 'closed',
      title: '割接后首周安全设备巡检', detail: '检查双机状态、会话同步、策略命中与特征库版本，确认割接后无遗留告警。',
      resolution: '巡检 12 项全部通过；IPS 特征库已更新至最新，会话同步正常。',
      openedAt: at(-4, 9, 10), closedAt: at(-4, 15, 20),
      updates: [
        { id: 'stku1', at: at(-4, 9, 35), status: 'doing', text: '原厂已受理，按巡检表逐项核对设备状态。', by: '李工' },
        { id: 'stku2', at: at(-4, 15, 20), status: 'closed', text: '巡检完成，12 项全部通过，报告已发客户。', by: '李工' }
      ],
      createdAt: at(-4, 9, 10), updatedAt: at(-4, 15, 20)
    },
    {
      id: 'stk2', no: 'QAX-20261106-2051', vendor: '奇安信', contact: '原厂 400 · 王工',
      projectId: 'p1', assetId: assets[2].id,
      type: 'fault', status: 'closed',
      title: '日志审计磁盘使用率超过 85%', detail: '客户告警：日志审计设备磁盘使用率持续升高，需确认留存策略与清理方式。',
      resolution: '清理历史索引并调整保留策略为 180 天，磁盘使用率回落至 62%。',
      openedAt: at(-2, 14, 5), closedAt: at(-2, 16, 40),
      updates: [
        { id: 'stku3', at: at(-2, 14, 18), status: 'doing', text: '远程接入检查，定位到历史索引占用过大。', by: '王工' },
        { id: 'stku4', at: at(-2, 16, 40), status: 'closed', text: '清理索引并调整保留策略，使用率回落，已回复客户。', by: '王工' }
      ],
      createdAt: at(-2, 14, 5), updatedAt: at(-2, 16, 40)
    },
    {
      id: 'stk3', no: 'CASE-H3C-20261110-0288', vendor: 'H3C', contact: '原厂 400 · 李工',
      projectId: 'p1', assetId: assets[0].id,
      type: 'inspect', status: 'open',
      title: '月度安全策略与特征库巡检', detail: '按月检查策略命中、冗余规则、特征库版本与授权有效期，输出巡检记录。',
      resolution: '',
      openedAt: at(0, 8, 30), closedAt: 0,
      updates: [], createdAt: at(0, 8, 30), updatedAt: at(0, 8, 30)
    },
    {
      id: 'stk4', no: 'SL-20261109-0712', vendor: '长亭科技', contact: '售后群 · 陈工',
      projectId: 'p2', assetId: assets[4].id,
      type: 'change', status: 'waiting',
      title: 'WAF 活动页白名单规则变更', detail: '活动页上传接口被误拦截，需要把白名单收窄到具体路径并验证。',
      logId: logs[9].id, source: 'issue',
      resolution: '',
      openedAt: at(-1, 10, 0), closedAt: 0,
      updates: [
        { id: 'stku5', at: at(-1, 10, 12), status: 'doing', text: '已确认误拦截规则，准备收窄白名单到 /activity/upload。', by: '陈工' },
        { id: 'stku6', at: at(-1, 15, 30), status: 'waiting', text: '变更已提交客户确认，等待业务侧回归。', by: '陈工' }
      ],
      createdAt: at(-1, 10, 0), updatedAt: at(-1, 15, 30)
    }
  ];
  /* ---- 工作反馈的演示数据 ----
   * 反馈挂在每条安排上：过去几天的安排都有明确状态（已完成 / 部分 / 顺延 / 取消），
   * 今天的刻意留几条「未开始」，用来看未交代的红点与「改状态 → 弹反馈」这条路径。
   * 顺延项会带 carryTo，能顺着 carryFrom 往上数连续顺延次数。 */
  const todayK = toKey(new Date());
  const pastDates = Array.from(new Set(plans.map(p => p.date))).filter(x => x < todayK).sort();
  const RESULT_PATTERN = ['done', 'done', 'part', 'done', 'carry', 'done', 'cancel', 'done'];
  pastDates.forEach((day, di) => {
    plans.filter(p => p.date === day).forEach((p, i) => {
      const r = RESULT_PATTERN[(di * 3 + i) % RESULT_PATTERN.length];
      p.status = r;
      p.completedAt = r === 'done' ? fromKey(day).getTime() + 18 * 3600 * 1000 : null;
      p.feedback = { note: '', cause: '', causeNote: '', supportIds: [], at: fromKey(day).getTime() + 18 * 3600 * 1000, by: 'pe1' };
      if (r === 'part') {
        p.feedback.note = '主要步骤已完成，剩余部分留到下次窗口继续。';
        p.feedback.cause = 'depend';
        p.feedback.causeNote = '客户侧环境未就绪，剩余验证等对方开放权限。';
      }
      if (r === 'carry') {
        p.feedback.note = '客户侧环境未就绪，顺延到次日同一时段。';
        p.feedback.cause = 'client';
        p.feedback.causeNote = '客户临时占用窗口，已约次日同一时段。';
        p.feedback.supportIds = ['pe3'];
        p.carryTo = toKey(addDays(fromKey(day), 1));
      }
      if (r === 'cancel') {
        p.feedback.note = '客户临时取消本次窗口，需求待重新确认。';
        p.feedback.cause = 'client';
      }
      if (r === 'done') {
        p.feedback.note = '按计划完成，产出与配置记录已归档。';
      }
    });
  });
  const d = { projects, plans, logs, assets, accounts, people, batches, slots, events, attachments, knowledge,
    resources: [], templates: defaultTemplates(), tickets, copies: [], templatesSeeded: true, demoVersion: DEMO_VERSION };
  linkPeopleIds(d);
  return d;
}
/* 项目地址：多条 { text, note }。兼容老数据（只有 client.address 一个字符串）；
   第一条作为主地址，与 client.address 保持同步。去掉空条目，至少留一条空行给表单用不算数据。 */
function normalizeProjectAddresses(c, legacyAddress) {
  const src = Array.isArray(c.addresses) && c.addresses.length ? c.addresses
    : [{ text: c.address || legacyAddress || '', note: '' }];
  const list = src.map(x => ({
    text: String((x && (x.text !== undefined ? x.text : x.address)) || '').trim(),
    note: String((x && x.note) || '').trim()
  })).filter(x => x.text || x.note).slice(0, 20);   // 防脏数据灌爆表单
  return list.length ? list : [{ text: String(c.address || legacyAddress || ''), note: '' }];
}
/* 资料文件夹：从资源管理器「复制文件地址」粘过来常带一层引号，末尾还连着反斜杠，
   直接存进去点开就是坏路径。这里只做最小收敛：去引号、去尾部分隔符、压掉多余空白，
   盘符 / 分隔符风格保持用户原样（Windows 反斜杠、Mac 正斜杠都认）。 */
function normDocPath(v) {
  let s = String(v == null ? '' : v).trim();
  s = s.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
  s = s.replace(/[\\/]+$/, '');
  return s.slice(0, 300);
}
/* 判断填的像不像本地路径：盘符开头、UNC（\\\\server\\share）或 file:// */
function looksLikeLocalPath(s) {
  const t = String(s || '').trim();
  return /^[a-zA-Z]:[\\/]/.test(t) || /^\\\\/.test(t) || /^file:\/\//i.test(t) || /^\//.test(t);
}
/* 电子邮箱可填多个：存储仍是字符串，用「、」分隔（和项目标签同一套口径）。
   兼容老数据与各种录入分隔（逗号 / 分号 / 空格 / 换行），去空去重、顺序不变。
   保持字符串而非数组：email 在展示、搜索、导出、企微、备份里有十多处消费，
   数组化会牵一发动全身；字符串方案只需要在录入/展示两处规范化。 */
function normalizeEmailText(v) {
  const parts = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[、,，;；\s]+/);
  const seen = [];
  parts.forEach(x => {
    const s = String(x == null ? '' : x).trim();
    if (s && seen.indexOf(s) < 0) seen.push(s);
  });
  return seen.join('、');
}
function normalize(o) {
  o.projects = (o.projects || []).map(p => {
    const c = p.client || {};
    return {
      id: p.id || uid(), name: p.name || '未命名项目', code: p.code || '',
      manager: p.manager || '', managerId: p.managerId || '', managerPhone: p.managerPhone || '', status: p.status || 'active',
      /* 企业微信「项目信息表」对应的行 ID：服务端推送成功后写回，再次推送据此更新原行；
         wecomHash 是上次推送内容的指纹，前端保存时必须原样带回，否则下次会当成「内容变了」全量更新 */
      wecomRecordId: p.wecomRecordId || '', wecomHash: p.wecomHash || '',
      color: p.color || COLORS[0], startDate: p.startDate || '', dueDate: p.dueDate || '', note: p.note || '',
      /* 维保服务期：项目级合同口径，设备登记时自动带入；设备证书上的维保期可反向同步回这里 */
      serviceStart: p.serviceStart || '', serviceEnd: p.serviceEnd || '',
      /* 资料文件夹：本地那个按项目建的过程/交付文档目录。工作台存清单与状态，
         大文件仍在本地，这里记路径以便随手跳回去。 */
      docPath: normDocPath(p.docPath),
      client: { company: c.company || '', contact: c.contact || '', contactId: c.contactId || '',
        phone: c.phone || '', email: normalizeEmailText(c.email), address: c.address || '',
        /* 项目地址可挂多处，每处带一条说明。老数据只有 address 字符串，迁移成第一条；
           address 继续保留为主地址，供地图选点 / 补全 / 周报等既有逻辑使用 */
        addresses: normalizeProjectAddresses(c, p.address) }
    };
  });
  o.plans = (o.plans || []).map(p => {
    /* 老数据迁移：以前 status 只有「待开始 / 进行中 / 已完成」，结果另存在 result 上。
       现在两者合成一个字段：有 result 就以 result 为准；「进行中」不存在了，回落成「未开始」。 */
    const oldResult = PLAN_RESULT_KEYS.indexOf(p.result) >= 0 ? p.result : '';
    let status = PLAN_STATUS[p.status] ? p.status : 'todo';
    if (p.status === 'doing') status = 'todo';
    if (oldResult) status = oldResult;
    const fbRaw = p.feedback || {};
    const feedback = {
      /* 反馈说明与 CASE / 现场情况是同一份内容：老数据可能只填了 caseNote，
         这里补一手，复核才不会把「写了现场情况」当成「没交代」 */
      note: fbRaw.note || p.resultNote || p.caseNote || '',
      cause: RESULT_CAUSE[fbRaw.cause] ? fbRaw.cause : '',
      causeNote: fbRaw.causeNote || '',
      supportIds: Array.isArray(fbRaw.supportIds) ? fbRaw.supportIds.filter(Boolean) : [],
      at: fbRaw.at || null,
      by: fbRaw.by || ''
    };
    return {
    id: p.id || uid(), projectId: p.projectId || '', date: p.date || todayKey(), title: p.title || '',
    period: PLAN_PERIOD[p.period] ? p.period : 'allday',
    staff: p.staff || '', staffIds: Array.isArray(p.staffIds) ? p.staffIds.slice() : [],
    caseNote: p.caseNote || '', leftover: p.leftover || '',
    /* 状态即反馈结果：todo / done / part / carry / cancel，初始「未开始」。
       反馈说明（产出、原因、支持人）挂在 feedback 上，一条安排一份，不按天汇总。
       carryTo 记顺延到哪天，carryFrom 记这条是从哪天顺延来的（连续顺延次数顺着它往上数） */
    /* kind='leave' = 请假（不挂项目、不进复核结算）；leaveType 是事假 / 病假 / 年假 / 调休 / 其他 */
    kind: p.kind === 'leave' ? 'leave' : '',
    leaveType: p.kind === 'leave' && LEAVE_TYPE[p.leaveType] ? p.leaveType : '',
    status,
    feedback,
    carryTo: p.carryTo || '', carryFrom: p.carryFrom || '', carryReason: p.carryReason || '',
    // 复核三查：互斥单选（已 / 未，派单另有未申请、打卡另有待确认）；'auto' 表示还没表态
    // 工时与派单的结论单独存（hoursRv / dispatchRv），不跟工时数值、批次状态抢同一个字段
    checkin: rvNorm(p.checkin),
    hoursRv: rvNorm(p.hoursRv),
    dispatch: p.dispatch === 'yes' || p.dispatch === 'na' ? 'yes' : (p.dispatch === 'no' ? 'no' : ''),
    dispatchRv: rvNorm(p.dispatchRv),
    ticket: REVIEW_STATE[p.ticket] ? p.ticket : '',
    reviewNote: p.reviewNote || '', reviewedAt: p.reviewedAt || null, reviewerId: p.reviewerId || '',
    // 复核确认：由复核人显式签字（confirmedAt 为空 = 还没确认），与「三项是否齐全」分开记
    confirmedAt: p.confirmedAt || null, confirmedBy: p.confirmedBy || '',
    // 确认方式：auto = 三项都是「已」自动签；manual = 有未满足项，人工确认「已处置」后签的
    confirmMode: p.confirmMode === 'manual' ? 'manual' : (p.confirmedAt ? 'auto' : ''),
    confirmMiss: Array.isArray(p.confirmMiss) ? p.confirmMiss.filter(Boolean) : [],
    // 结算：工时按小时记；batchId 指向「按项目经理发出的派单批次」；submittedAt 记录申请发出时间
    // 工时归属「日期 + 时段」这个槽位，同一时段多条安排共用一个工时；
    // plan.hours 只是镜像值（便于导出与 SQL 查询），权威数据在 o.slots
    hours: Number(p.hours) > 0 ? Number(p.hours) : 0,
    // 关联的问题 / 待办（由 log.planIds 反向镜像，两边始终一致）
    issueIds: Array.isArray(p.issueIds) ? p.issueIds.filter(Boolean) : [],
    // 直接关联的外部支持单（与问题 / 待办并列；剔除已删除的单，避免留下悬空 id）
    ticketIds: Array.isArray(p.ticketIds)
      ? p.ticketIds.filter(id => id && o.tickets.some(t => t.id === id)) : [],
    batchId: p.batchId || '', dispatchedAt: p.dispatchedAt || null,
    ticketNo: p.ticketNo || '', submittedAt: p.submittedAt || null,
    /* 企业微信「任务安排表」对应的行 ID / 上次推送的内容指纹：服务端推送后写回，
       再次推送据此更新原行、并跳过没改过的。前端保存时必须原样带回。 */
    wecomRecordId: p.wecomRecordId || '', wecomHash: p.wecomHash || '',
    note: p.note || '', createdAt: p.createdAt || Date.now()
    };
  });
  o.logs = (o.logs || []).map(l => {
    const status = LOG_STATUS[l.status] ? l.status : 'open';
    const createdAt = l.createdAt || Date.now();
    const resolvedAt = l.resolvedAt || null;
    const base = {
      id: l.id || uid(), projectId: l.projectId || '', planId: l.planId || null, assetId: l.assetId || null,
      // 一条问题 / 待办可以关联多条工作安排（例如同一个问题跨了三天）
      planIds: Array.isArray(l.planIds) ? l.planIds.filter(Boolean) : (l.planId ? [l.planId] : []),
      /* 截止日期：待办允许留空（空 = 以后再说，排最后、不催办）；其他类型仍用登记日兜底 */
      date: l.date || (l.kind === 'todo' ? '' : todayKey()), kind: LOG_KIND[l.kind] ? l.kind : 'issue', title: l.title || '', detail: l.detail || '',
      /* 下一步动作：事项级「当前该做的那一件事」（GTD 的 next action），动词开头、可立即执行。
         与跟进流水的 u.next 不同：u.next 是每轮留下的一句话，这里始终指向此刻的下一步。 */
      nextAction: l.nextAction || '',
      /* 四象限优先级：重要紧急 / 重要不紧急 / 不重要但紧急 / 不重要不紧急；空表示未分类 */
      priority: PRIORITY[l.priority] ? l.priority : '',
      /* 子任务：把一件事拆成几小步，各自打勾；只用于看进度，不改变主事项状态 */
      subtasks: Array.isArray(l.subtasks) ? l.subtasks.filter(s => s && String(s.title || '').trim())
        .map(s => ({ id: s.id || uid(), title: String(s.title).trim(), done: s.done === true })) : [],
      status, solution: l.solution || '', owner: l.owner || '', ownerId: l.ownerId || '', reopenCount: l.reopenCount || 0,
      createdAt, resolvedAt
    };
    // 已解决但没有解决时间的旧记录：用最后一次跟进时间补齐，归档留档才不会缺日期
    if (status === 'resolved' && !base.resolvedAt) base.resolvedAt = l.updatedAt || createdAt;
    if (Array.isArray(l.updates)) {
      base.updates = l.updates.map(u => ({
        id: u.id || uid(), at: u.at || Date.now(), date: u.date || todayKey(),
        status: LOG_STATUS[u.status] ? u.status : status,
        text: u.text || '', next: u.next || '', author: u.author || '', authorId: u.authorId || ''
      }));
      base.updatedAt = l.updatedAt || (base.updates.length
        ? Math.max.apply(null, base.updates.map(u => u.at)) : createdAt);
    } else {
      // 旧备份只有单个「解决情况」字段：迁移为第一条跟进流水，历史信息不丢
      base.updates = base.solution ? [{
        id: uid(), at: resolvedAt || createdAt, date: toKey(new Date(resolvedAt || createdAt)),
        status, text: base.solution, next: '', author: '', authorId: ''
      }] : [];
      base.updatedAt = base.updates.length ? base.updates[0].at : createdAt;
    }
    return base;
  });
  o.assets = (o.assets || []).map(a => ({
    id: a.id || uid(), projectId: a.projectId || '', category: a.category || '', brand: a.brand || '',
    model: a.model || '', sn: String(a.sn || '').trim(), assetNo: a.assetNo || '', quantity: a.quantity || 1,
    /* 设备指纹：证书里的 hash 值，导入 License 时自动带上，用来核对「授权是不是给了这台机器」 */
    hash: hashKey(a.hash),
    /* 实施阶段：老字段 status 只在缺阶段时兜底一次 */
    stage: ASSET_STAGE[a.stage] ? a.stage : (a.status === 'stock' ? 'toMount' : 'warranty'),
    stageAt: a.stageAt || a.arrivedAt || '',
    arrivedAt: a.arrivedAt || '', mountedAt: a.mountedAt || '', liveAt: a.liveAt || '',
    acceptedAt: a.acceptedAt || '', acceptNo: a.acceptNo || '',
    warrantyMonths: Number(a.warrantyMonths) || 0,
    stopReason: a.stopReason || '', stoppedAt: a.stoppedAt || '',
    stageLog: Array.isArray(a.stageLog) ? a.stageLog.filter(x => x && x.to).map(x => ({
      from: x.from || '', to: x.to, at: x.at || '', date: x.date || '', note: x.note || '', by: x.by || ''
    })) : [],
    location: a.location || '', firmware: a.firmware || '', ip: a.ip || '',
    /* 安全产品交付对账用：软件版本 / 特征库版本 / 授权类型 / 维保服务等级 */
    swVersion: a.swVersion || '', sigVersion: a.sigVersion || '',
    licType: a.licType || '', svcLevel: a.svcLevel || '',
    warrantyStart: a.warrantyStart || a.purchaseDate || '', warrantyEnd: a.warrantyEnd || '',
    owner: a.owner || '', ownerId: a.ownerId || '', note: a.note || '',
    /* License 清单：只存元数据，文件字节在 IndexedDB */
    licenses: Array.isArray(a.licenses) ? a.licenses.filter(x => x && (x.id || x.name)).map(x => ({
      id: x.id || uid(), name: x.name || '未命名文件', size: Number(x.size) || 0,
      type: x.type || '', kind: x.kind || licKindOf(x.name, x.type),
      /* 生效 / 到期两个日期都留着：证书里给的是一段区间，只看到期日会丢掉「什么时候生效」 */
      startAt: x.startAt || (x.parsed && x.parsed.beginAt) || '',
      expireAt: x.expireAt || '', note: x.note || '',
      uploadedAt: Number(x.uploadedAt) || Date.now(), demo: !!x.demo,
      parsed: normLicParsed(x.parsed), parseError: String(x.parseError || '')
    })) : []
  }));
  o.people = (o.people || []).map(p => ({
    id: p.id || uid(), name: p.name || '', code: p.code || '',
    type: PERSON_TYPE[p.type] ? p.type : 'internal', department: p.department || '', role: p.role || '',
    phone: p.phone || '', email: normalizeEmailText(p.email), status: PERSON_STATUS[p.status] ? p.status : 'active',
    note: p.note || ''
  }));
  o.batches = (o.batches || []).map(b => ({
    id: b.id || uid(), month: b.month || String(todayKey()).slice(0, 7), managerId: b.managerId || '',
    managerName: b.managerName || '', planIds: Array.isArray(b.planIds) ? b.planIds.slice() : [],
    status: BATCH_STATUS[b.status] ? b.status : 'sent', createdAt: b.createdAt || Date.now(),
    sentAt: b.sentAt || b.createdAt || null, dispatchedAt: b.dispatchedAt || null, note: b.note || ''
  }));
  /* 派单申请复制记录：按「月份 + 项目经理」一行，记次数与每次复制时间（只留最近 20 次） */
  o.copies = (o.copies || []).filter(x => x && x.month && x.key).map(x => ({
    id: x.id || (x.month + '|' + x.key), month: x.month, key: String(x.key), managerId: x.managerId || '',
    count: Number(x.count) > 0 ? Number(x.count) : 0,
    times: Array.isArray(x.times) ? x.times.map(n => Number(n) || 0).filter(Boolean).slice(-20) : [],
    lastAt: Number(x.lastAt) || 0
  }));
  /* 时段工时槽：一个「日期 + 时段」一条记录，同段多条安排共用这一个工时 */
  o.slots = (o.slots || []).map(x => {
    const date = x.date || '';
    const period = PLAN_PERIOD[x.period] ? x.period : 'allday';
    return {
      id: x.id || (date + '@' + period), date, period,
      hours: Number(x.hours) > 0 ? Math.min(24, Number(x.hours)) : 0
    };
  }).filter(x => x.date && x.hours > 0);
  // 旧数据：只有单条 plan.hours。按「日期 + 时段」合并成槽位，同段取最大值而不是相加
  if (!o.slots.length) {
    const maxes = {};
    o.plans.forEach(p => {
      if (!(Number(p.hours) > 0)) return;
      const k = p.date + '@' + p.period;
      maxes[k] = Math.max(maxes[k] || 0, Math.min(24, Number(p.hours)));
    });
    o.slots = Object.keys(maxes).map(k => {
      const at = k.lastIndexOf('@');
      return { id: k, date: k.slice(0, at), period: k.slice(at + 1), hours: maxes[k] };
    });
  }
  /* v23 统一工时口径：晚上也按 4 小时算。老库里晚上记成 3h 的时段一并改过来，
     只动「晚上」这一档，不碰上午 / 下午 / 全天的既有数字。 */
  if (Number(o.demoVersion) < 23) {
    o.slots.forEach(s => {
      if (s.period === 'evening' && Math.abs(Number(s.hours) - 3) < 0.01) s.hours = 4;
    });
    o.plans.forEach(p => {
      if (p.period === 'evening' && Math.abs(Number(p.hours) - 3) < 0.01) p.hours = 4;
    });
  }
  // 双向关联对齐：以 log.planIds 为准，plan.issueIds 作为镜像；两边并集都能恢复
  const planIssue = {};
  o.plans.forEach(p => { planIssue[p.id] = {}; (p.issueIds || []).forEach(i => { planIssue[p.id][i] = 1; }); });
  o.logs.forEach(l => {
    (l.planIds || []).forEach(pid => { if (planIssue[pid]) planIssue[pid][l.id] = 1; });
  });
  o.logs.forEach(l => {
    const set = {};
    (l.planIds || []).forEach(pid => { if (planIssue[pid]) set[pid] = 1; });
    // 反向：plan 上登记了但 log 没记的，补回 log（兼容导入的旧数据）
    Object.keys(planIssue).forEach(pid => {
      if (planIssue[pid][l.id]) set[pid] = 1;
    });
    l.planIds = Object.keys(set).filter(pid => o.plans.some(p => p.id === pid));
    l.planId = l.planIds[0] || null;
  });
  o.plans.forEach(p => {
    // 以 log.planIds 为权威重建镜像，顺手清掉指向已删除安排的关联
    p.issueIds = o.logs.filter(l => (l.planIds || []).indexOf(p.id) >= 0).map(l => l.id);
  });

  o.accounts = (o.accounts || []).map(a => ({
    id: a.id || uid(), projectId: a.projectId || '', assetId: a.assetId || null, platform: a.platform || '',
    accountType: a.accountType || '其他', username: a.username || '', credential: a.credential || '',
    credEnc: a.credEnc === 1 ? 1 : 0,
    url: a.url || '', role: a.role || '', status: a.status || 'active',     expireDate: a.expireDate || '',
    owner: a.owner || '', ownerId: a.ownerId || '', note: a.note || ''
  }));
  // 关系变更日志：老数据没有这张表，补成空数组即可，之后每次插挂都会追加
  o.events = (o.events || []).filter(e => e && e.at).map(e => ({
    id: e.id || uid(), at: Number(e.at) || Date.now(), kind: e.kind || 'link',
    subjectType: e.subjectType || '', subjectId: e.subjectId || '',
    text: e.text || '', links: Array.isArray(e.links) ? e.links.filter(x => x && x.type && x.id) : []
  })).sort((a, b) => a.at - b.at);
  /* 通用交付物：只留清单与关联，文件字节在独立 IndexedDB */
  o.attachments = (o.attachments || []).filter(a => a && (a.id || a.name)).map(a => ({
    id: a.id || uid(), name: a.name || '未命名文件', size: Number(a.size) || 0,
    type: a.type || '',
    kind: ATTACH_KIND[a.kind] ? a.kind : attKindOf(a.name, a.type),
    note: a.note || '', uploadedAt: Number(a.uploadedAt) || Date.now(),
    demo: !!a.demo,
    links: Array.isArray(a.links) ? a.links.filter(l => l && l.type && l.id)
      .map(l => ({ type: String(l.type), id: String(l.id) })) : []
  }));
  /* 知识条目：从问题沉淀或手工编写，保留项目 / 设备 / 问题三条溯源边 */
  o.knowledge = (o.knowledge || []).filter(k => k && (k.id || k.title)).map(k => ({
    id: k.id || uid(), title: k.title || '未命名条目',
    category: KNOWLEDGE_CAT[k.category] ? k.category : 'case',
    tags: Array.isArray(k.tags) ? k.tags.filter(Boolean).map(String) : [],
    summary: k.summary || '', body: k.body || '',
    projectId: k.projectId || '', assetId: k.assetId || '', logId: k.logId || '',
    planIds: Array.isArray(k.planIds) ? k.planIds.filter(Boolean) : (k.planId ? [k.planId] : []),
    source: k.source === 'issue' ? 'issue' : 'manual',
    createdAt: Number(k.createdAt) || Date.now(), updatedAt: Number(k.updatedAt) || Number(k.createdAt) || Date.now()
  }));
  /* 交付模板：模板行只保留有效字段，检查清单统一成字符串数组 */
  o.templates = (o.templates || []).filter(t => t && (t.id || t.name)).map(t => ({
    id: t.id || uid(), name: t.name || '未命名模板',
    category: TEMPLATE_CAT[t.category] ? t.category : 'custom',
    summary: t.summary || '', note: t.note || '',
    plans: Array.isArray(t.plans) ? t.plans.filter(p => p && p.title).map(p => ({
      offset: Math.max(-365, Math.min(365, Number(p.offset) || 0)),
      period: PLAN_PERIOD[p.period] ? p.period : 'allday',
      title: String(p.title),
      hours: Number(p.hours) > 0 ? Math.min(24, Number(p.hours)) : 0,
      caseNote: p.caseNote || ''
    })) : [],
    checklist: Array.isArray(t.checklist) ? t.checklist.filter(Boolean).map(String) : [],
    createdAt: Number(t.createdAt) || Date.now(), updatedAt: Number(t.updatedAt) || Number(t.createdAt) || Date.now()
  }));
  o.templatesSeeded = !!o.templatesSeeded;
  /* 外部支持单：类型 / 状态回落到合法值，跟进流水按时间排序 */
  o.tickets = (o.tickets || []).filter(t => t && (t.id || t.title)).map(t => {
    const openedAt = Number(t.openedAt) || Date.now();
    const contacts = ticketContactsOf(t.contact, t.contacts);
    const closedAt = Number(t.closedAt) || 0;
    /* 老数据 / 手工导入可能只写了关闭时间却没改状态：有 closedAt 就一定是关掉了，
       否则列表会一边显示关闭时间、一边还挂着「处理中」 */
    const status = (closedAt && t.status !== 'closed') ? 'closed'
      : (TICKET_STATUS[t.status] ? t.status : 'open');
    return {
      id: t.id || uid(), no: String(t.no || '').trim(), vendor: String(t.vendor || '').trim(),
      contact: ticketContactText(contacts), contacts: contacts,
      chatName: String(t.chatName || '').trim(),
      projectId: t.projectId || '', assetId: t.assetId || '',
      logId: t.logId || '', source: t.source === 'issue' ? 'issue' : 'manual',
      type: TICKET_TYPE[t.type] ? t.type : 'fault',
      status: status,
      title: t.title || '未命名支持单', detail: t.detail || '', resolution: t.resolution || '',
      openedAt, closedAt: closedAt,
      updates: Array.isArray(t.updates) ? t.updates.filter(u => u && u.text).map(u => ({
        id: u.id || uid(), at: Number(u.at) || openedAt,
        status: TICKET_STATUS[u.status] ? u.status : '',
        text: String(u.text), by: u.by || '', byId: u.byId || ''
      })).sort((a, b) => a.at - b.at) : [],
      createdAt: Number(t.createdAt) || openedAt,
      updatedAt: Number(t.updatedAt) || openedAt
    };
  });
  /* 常用资源：图片引用只认 file:/img:<编号> 这两种（备份按字符串扫描引用，别放野格式进来） */
  o.resources = (o.resources || []).filter(r => r && (r.id || r.title)).map(r => {
    let ref = String(r.ref || '').trim();
    const kind = RES_KIND[r.kind] ? r.kind : (/^(file|img):/i.test(ref) || /^!\[/.test(ref) ? 'image' : (r.url ? 'link' : 'note'));
    if (ref && !/^!\[/.test(ref)) {
      const bare = /^(file|img):[A-Za-z0-9_-]{1,100}$/i.exec(ref);
      ref = bare ? '![' + String(r.title || '图片').replace(/[\[\]()]/g, '') + '](' + ref + ')' : '';
    }
    if (!/^!\[[^\]\r\n]*\]\((file|img):[A-Za-z0-9_-]{1,100}\)$/.test(ref)) ref = '';
    return {
      id: r.id || uid(), kind: kind,
      title: String(r.title || '').trim() || '未命名资源',
      url: String(r.url || '').trim(),
      ref: kind === 'image' ? ref : '',
      body: String(r.body || ''), note: String(r.note || ''),
      group: String(r.group || '').trim(),
      tags: Array.isArray(r.tags) ? r.tags.filter(Boolean).map(String).slice(0, 8) : [],
      pinned: !!r.pinned,
      useCount: Math.max(0, Number(r.useCount) || 0),
      lastUsedAt: Number(r.lastUsedAt) || 0,
      createdAt: Number(r.createdAt) || Date.now(),
      updatedAt: Number(r.updatedAt) || Number(r.createdAt) || Date.now()
    };
  });
  /* 凭据加密配置：只认结构完整的，损坏或残缺就当没开过加密 */
  o.credVault = (o.credVault && o.credVault.enabled && o.credVault.salt)
    ? {
        enabled: true,
        salt: String(o.credVault.salt),
        iter: Number(o.credVault.iter) > 0 ? Number(o.credVault.iter) : 150000,
        check: String(o.credVault.check || '')
      }
    : null;
  return o;
}
/* 旧版 localStorage 数据：首次启动时一次性迁入本机数据库 */
function readLegacy() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !Array.isArray(o.projects) || !Array.isArray(o.plans) || !Array.isArray(o.logs)) return null;
    return o;
  } catch (e) { return null; }
}
/* 开发阶段不做历史版本迁移：load 之后统一走 normalize 补齐结构，字段缺就补默认值 */
/* 保存：走本机数据库（IndexedDB），异步排队写入，不阻塞界面 */
function save() {
  dropEmptySlots();    // 删掉没有任何安排引用的时段工时
  syncHoursMirror();   // 槽位是权威，plan.hours 是镜像，落盘前统一补正
  return DB.save(DATA).then(ok => {
    if (!ok) {
      updateStorageHint();
      /* 冲突有专门的事件提示；其余失败在这里统一兜底，避免调用点漏判返回值时静默丢保存 */
      if (!(DB.status.lastError && DB.status.lastError.conflict))
        toast('数据库未保存：' + (DB.status.error || '请检查存储状态'), 'warn', 7000);
    }
    return ok;
  });
}

/* ============ 表格视图：可选列显隐 ============
 * 项目档案类信息（客户名称 / 项目编号 / 项目名称 / 项目经理 / 实施人员）在宽表里很占横向空间，
 * 允许按人隐藏；只影响「工作安排 → 表格视图」，编辑弹窗、日历视图、导出 Excel 始终完整。
 * 偏好单独存 localStorage，与业务数据（IndexedDB）分开：清业务数据不会顺带丢掉界面习惯。 */
const PLAN_COL_KEY = 'pwb_plan_cols_v1';
const PLAN_COLS = [
  { key: 'client',  label: '客户名称', width: 150 },
  { key: 'code',    label: '项目编号', width: 112 },
  { key: 'proj',    label: '项目名称', width: 182 },
  { key: 'manager', label: '项目经理', width: 86 },
  { key: 'staff',   label: '实施人员', width: 108 }
];
const PLAN_COL_KEYS = PLAN_COLS.map(c => c.key);
/* 第一次打开（本地还没存过偏好）默认只留「项目名称 / 实施人员」这类排期必须看的列：
 * 客户名称 / 项目编号 / 项目经理属于档案信息，宽表里最占横向空间，要用时在「列显示」里勾上即可。 */
const PLAN_COL_DEFAULT_HIDDEN = ['client', 'code', 'manager'];
const PLAN_HEAD_KEYS = ['date', 'period', 'client', 'code', 'proj', 'manager', 'staff',
  'work', 'status', 'case', 'leftover', 'note', 'review', 'ops'];
const PLAN_TABLE_COLS = PLAN_HEAD_KEYS.length;      // 14 列，首列「日期 / 星期」跨行固定
const PLAN_TABLE_MIN_WIDTH = 1914;                  // 14 列固定宽之和；隐藏列时按各自宽度递减
function defaultHiddenCols() {
  const hidden = Object.create(null);
  PLAN_COL_DEFAULT_HIDDEN.forEach(k => { hidden[k] = true; });
  return hidden;
}
function loadPlanCols() {
  let raw = null;
  try { raw = localStorage.getItem(PLAN_COL_KEY); } catch (e) { raw = null; }
  if (raw == null) return defaultHiddenCols();      // 从没设置过 → 用默认隐藏，不是全显示
  const hidden = Object.create(null);
  try {
    const arr = JSON.parse(raw);
    (Array.isArray(arr) ? arr : []).forEach(k => { if (PLAN_COL_KEYS.indexOf(k) >= 0) hidden[k] = true; });
  } catch (e) { return defaultHiddenCols(); }        // 存坏了也别丢默认视图
  return hidden;
}
function savePlanCols() {
  try {
    localStorage.setItem(PLAN_COL_KEY, JSON.stringify(
      PLAN_COL_KEYS.filter(k => state.planColsHidden[k])));
  } catch (e) { /* 存不了就只在本页生效 */ }
}
function planColHiddenCount() { return PLAN_COL_KEYS.filter(k => state.planColsHidden[k]).length; }
function planColsAtDefault() {
  return planColHiddenCount() === PLAN_COL_DEFAULT_HIDDEN.length &&
    PLAN_COL_DEFAULT_HIDDEN.every(k => state.planColsHidden[k]);
}
function planColVisibleCount() { return PLAN_TABLE_COLS - planColHiddenCount(); }
function planTableMinWidth() {
  return PLAN_TABLE_MIN_WIDTH - PLAN_COLS.reduce((n, c) => n + (state.planColsHidden[c.key] ? c.width : 0), 0);
}
function planTableHiddenCls() {
  return PLAN_COL_KEYS.filter(k => state.planColsHidden[k]).map(k => 'wk-hide-' + k).join(' ');
}

/* 启动时先给一份示例，真实数据由 init() 从数据库载入 */
let DATA = seed();
const state = {
  planColsHidden: loadPlanCols(),   // 表格视图里被隐藏的列，见 PLAN_COLS
  view: 'dashboard',
  weekView: 'table',
  weekStart: mondayOf(new Date()),
  planRange: 'week',            // week | month | year
  monthStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  planYear: new Date().getFullYear(),
  selectedProjectId: (DATA.projects[0] || {}).id || null,
  issueFilter: 'all',            // 问题列表：all | open | doing | waiting | stale | resolved
  issueTab: 'todo',              // 待办备忘：todo 待办 | memo 备忘
  todoFilter: 'open',            // 待办：open | done | all
  todoView: 'list',              // 待办视图：list 列表 | board 状态分组看板
  todoPriority: 'all',           // 待办按四象限筛选：all | q1 | q2 | q3 | q4
  itemProject: 'all',            // 待办 / 备忘按项目过滤
  opsTab: 'board',               // 问题跟进：board 看板 | list 列表 | tickets 外部支持单 | archive 归档
  issueProject: 'all',           // 问题看板 / 列表按项目过滤
  issueKeyword: '',
  issueStaleOnly: false,
  archiveYear: 'all',
  archiveProject: 'all',
  archiveKeyword: '',
  archiveOpen: {},              // 归档卡片时间线展开状态
  reviewDim: 'time',            // time 按时间 | manager 按项目经理
  reviewScope: 'day',           // day | week | month
  reviewDate: todayKey(),
  reviewFilter: 'all',          // all | pending | late | noCheckin | noHours | noDispatch | applied | settled
  settleMonth: todayKey().slice(0, 7),   // YYYY-MM：按项目经理归集申请派单的归属月
  settleIncludeFuture: false,   // 归集口径默认只看已到期（或已完成）的工作
  leaveMonth: todayKey().slice(0, 7),   // 请假记录：按月查看
  leaveDim: 'person',           // person 按人汇总 | list 明细
  leaveType: 'all',             // all | personal | sick | annual | comp | other
  leaveKeyword: '',
  projectKeyword: '',
  projectView: 'table',          // table 表格总览 | detail 单个项目完整档案
  projectStatus: 'all',          // 表格总览按状态筛选：all | active | paused | done
  assetTab: 'assets',            // assets 硬件设备 | accounts 账号资产 | expiry 到期与续期
  assetProject: 'all',
  assetCustomer: 'all',          // 按客户名称过滤：客户 → 项目 → 设备
  assetStatus: 'all',
  assetKeyword: '',
  stagePick: {},          // 看板里勾选待批量推进的设备
  expiryKind: 'all',             // all | warranty | license | account
  expiryLevel: 'all',            // all | expired | urgent | soon
  credentialShown: {},
  personType: 'all',
  personStatus: 'all',
  personKeyword: '',
  timelineFilter: 'all',          // 项目时间线：all | plan | log | asset | license | attach | knowledge | event
  knowledgeCat: 'all',
  knowledgeKeyword: '',
  resKind: 'all',               // 常用资源：all | link | image | note
  resGroup: 'all',              // 常用资源：all | __none 未分组 | 分组名
  resKeyword: '',
  opsType: 'all',                 // 支持单类型：all | inspect | fault | change
  opsStatus: 'all',               // all 全部状态 | unclosed 未关闭 | waiting 待厂商回复 | open/doing/waiting/closed 具体状态
  opsProject: 'all',
  opsKeyword: '',
  opsMonth: todayKey().slice(0, 7)
};

/* ============ 查询 ============ */
/* ---- 凭据加密（可选功能）：口令 → PBKDF2 → AES-GCM，只在本次会话解锁 ---- */
/* 保险库配置（salt/iter/check）随数据落库；密钥只存在内存里，刷新即失效 */
const cred = { unlocked: false, key: null, plain: {}, onDone: null };
const credVaultOn = () => !!(DATA.credVault && DATA.credVault.enabled);
const credLocked = () => credVaultOn() && !cred.unlocked;
/* 解锁后把全部密文解出来放进缓存：渲染是同步的，解密只能提前异步做完 */
async function credFillPlain() {
  cred.plain = {};
  if (!cred.unlocked || !cred.key) return 0;
  let n = 0;
  for (const c of DATA.accounts) {
    if (c.credEnc !== 1 || !c.credential) continue;
    try { cred.plain[c.id] = await CredVault.decrypt(cred.key, c.credential) || ''; }
    catch (e) { cred.plain[c.id] = ''; }
    n++;
  }
  return n;
}
/* 账号凭据的显示内容：锁定时密文不给明文；解锁后读缓存（解密已提前完成） */
function credDisplayOf(c) {
  if (!c) return { text: '', enc: false, has: false };
  if (c.credEnc !== 1) return { text: c.credential || '', enc: false, has: !!c.credential };
  if (!c.credential) return { text: '', enc: true, has: false };
  if (!cred.unlocked) return { text: '', enc: true, has: true };
  if (!(c.id in cred.plain)) return { text: '', enc: true, has: true, loading: true };
  return { text: cred.plain[c.id], enc: true, has: true };
}
/* 把库里所有明文凭据加密：启用保险库时一次性调用 */
async function credMigratePlain() {
  let n = 0;
  for (const c of DATA.accounts) {
    if (c.credEnc === 1 || !c.credential) continue;
    try {
      const plain = c.credential;
      c.credential = await CredVault.encrypt(cred.key, plain);
      c.credEnc = 1;
      cred.plain[c.id] = plain;
      n++;
    } catch (e) { /* 单条失败不影响其他 */ }
  }
  return n;
}
const projectById = id => DATA.projects.find(p => p.id === id);
const ticketById = id => (DATA.tickets || []).find(t => t.id === id) || null;
const ticketsOf = pid => (DATA.tickets || []).filter(t => t.projectId === pid);
const templateById = id => (DATA.templates || []).find(t => t.id === id) || null;
const plansOn = key => DATA.plans.filter(p => p.date === key);
const logsOn = key => DATA.logs.filter(l => l.date === key);
const plansOf = pid => DATA.plans.filter(p => p.projectId === pid).sort((a, b) => a.date.localeCompare(b.date));
const logsOf = pid => DATA.logs.filter(l => l.projectId === pid).sort((a, b) => b.date.localeCompare(a.date));
/* 项目进度和「完成率」共用一套口径：请假 / 取消 / 顺延不进分母，部分完成折半。
   顺延链只留链尾，一条活挪三次不会被稀释成四份。 */
const progressOf = pid => SettleCore.resultStats(plansOf(pid)).rate;
const weekKeys = () => Array.from({ length: 7 }, (_, i) => toKey(addDays(state.weekStart, i)));
const inWeek = key => { const ks = weekKeys(); return key >= ks[0] && key <= ks[6]; };

/* ---- 周 / 月 / 年：同一个数据源，三种查看范围 ---- */
const monthStartOf = d => new Date(d.getFullYear(), d.getMonth(), 1);
const monthLabel = d => d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
function monthKeysOf(d) {
  const y = d.getFullYear(), m = d.getMonth();
  const n = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => toKey(new Date(y, m, i + 1)));
}
function rangeKeys() {
  if (state.planRange === 'month') return monthKeysOf(state.monthStart);
  if (state.planRange === 'year') return []; // 年度视图按月汇总，不逐日铺表
  return weekKeys();
}
function rangeLabel() {
  if (state.planRange === 'month') return monthLabel(state.monthStart);
  if (state.planRange === 'year') return state.planYear + '年';
  return weekRangeLabel(state.weekStart);
}
function plansInRange() {
  if (state.planRange === 'year') {
    const key = String(state.planYear) + '-';
    return DATA.plans.filter(p => String(p.date).indexOf(key) === 0);
  }
  const keys = rangeKeys();
  const set = {};
  keys.forEach(k => { set[k] = 1; });
  return DATA.plans.filter(p => set[p.date]);
}
const dowOf = key => (fromKey(key).getDay() + 6) % 7;

/* 10月1日 → 10/1：统计面板那行字要短 */
const mdShortOf = k => { const d = fromKey(k); return (d.getMonth() + 1) + '/' + d.getDate(); };

/* ---- 节假日 / 调休 ----
 * 判断逻辑全在 holidays.js：国务院公告里写了的日期按公告走（放假 / 调休上班），
 * 没写的按周末休、周一到周五上班；公告尚未发布的年份会在 tooltip 里注明。
 * 这里只做渲染封装，视图里不再用「周六周日」硬判断。 */
const HOL = key => (typeof HolidayCN !== 'undefined' && HolidayCN ? HolidayCN.info(key) : null);
const isRestKey = key => { const h = HOL(key); return h ? h.rest : dowOf(key) >= 5; };
/* 下一个工作日（用于新增默认日期、顺延落点） */
const nextWorkdayKey = key => {
  if (typeof HolidayCN !== 'undefined' && HolidayCN) {
    const n = HolidayCN.nextWorkday(key);
    if (n) return n;
  }
  return nextDayKey(key);
};
/* 「休 / 补班」小角标：只有假期与调休补班才出现，普通周末不打扰 */
function holBadgeHtml(key) {
  const h = HOL(key);
  if (!h || !h.tag) return '';
  return '<span class="hol-badge is-' + h.kind + '" title="' + esc(h.tip) + '">' + esc(h.tag) + '</span>';
}

/* ---- 复核：派单 / 打卡 / 工时 ---- */
const reviewOf = (p, key) => SettleCore.reviewOf(p, key);
const reviewItem = key => REVIEW_ITEMS.find(i => i.key === key) || REVIEW_ITEMS[0];
/* 一个下拉只呈现该项自己的几个状态，互斥单选（派单 / 打卡三态，工时两态）。
 * 没表态时按事实推断；推断结果不在选项里就回落到这一项的初始态。 */
function reviewSelectHtml(p, item, cls) {
  const key = item.key;
  const opts = reviewOptions(key);
  const cur = reviewStateOf(p, key);
  const v = opts.some(o => o.key === cur) ? cur : reviewInitialOf(key);
  const locked = reviewLocked(p);
  const tip = locked ? REVIEW_LOCK_TIP
    : (item.full + '：' + opts.map(o => o.label).join(' / ') + '，只能选其中一个');
  return '<select class="review-select ' + reviewStateCls(v) + (cls ? ' ' + cls : '') + (locked ? ' is-locked' : '') + '" ' +
    'data-review="' + esc(p.id) + '" data-review-key="' + key + '" title="' + esc(tip) + '"' +
    (locked ? ' disabled' : '') + '>' +
    opts.map(o => '<option value="' + o.key + '"' + (o.key === v ? ' selected' : '') + '>' +
      esc(o.label) + '</option>').join('') + '</select>';
}
/* 三项都能记结论，且只认这一项自己的合法状态。标「已填写」但工时还是 0 时，按时段预估补上，
 * 避免出现「复核说已填、结算说没填」的两本账。 */
function applyReview(planId, key, value) {
  const p = DATA.plans.find(x => x.id === planId);
  if (!p || !REVIEW_ITEMS.some(i => i.key === key)) return null;
  if (reviewLocked(p)) return null;              // 已复核确认：三项结论一律拒绝改动
  if (!reviewOptions(key).some(o => o.key === value)) return null;   // 非法状态 / 串项一律不收
  // 标「已填写」要顺手补工时，但这格工时被同段已确认的安排锁着，补不了 → 别制造「说已填、实际没填」的两本账
  if (key === 'hours' && value === 'yes' && !hoursFilled(p) && slotReviewLocked(p)) return null;
  const field = SettleCore.reviewFieldOf(key);
  const prev = reviewStateOf(p, key);
  p[field] = value;
  if (key === 'dispatch') p.dispatch = value === 'yes' ? 'yes' : 'no';  // 老字段只认 yes / no，导出与历史数据都读它
  p.reviewedAt = Date.now();
  if (key === 'hours' && value === 'yes' && !hoursFilled(p)) setSlotHours(p, hoursOf(p));
  // 结论变了，之前签的字作废；三项重新齐了会在下面自动补签
  if (reviewStateOf(p, key) !== prev) clearConfirm(p);
  autoConfirm(p);
  return p;
}
/* 撤掉签字（结论变了、数据改了都要撤），保留撤销动作本身的留痕字段 */
function clearConfirm(p) {
  if (!p) return;
  p.confirmedAt = null;
  p.confirmMode = '';
  p.confirmMiss = [];
}
/* 三项都是「已」→ 自动复核确认，不用人再点一次；有一项「未」就不自动签 */
function autoConfirm(p) {
  if (!p) return false;
  if (isConfirmed(p)) {
    // 之前是带缺口手动签的，后来三项补齐了 → 升级成自动确认，不再挂着「手动确认」的告警
    if (p.confirmMode === 'manual' && canConfirm(p)) { p.confirmMode = 'auto'; p.confirmMiss = []; }
    return false;
  }
  if (!canConfirm(p)) return false;
  p.confirmedAt = Date.now();
  p.confirmMode = 'auto';
  p.confirmMiss = [];
  p.reviewedAt = p.reviewedAt || p.confirmedAt;
  return true;
}
/* 改工时 / 补数据之后给一句统一的提示：三项又齐了就说已自动确认，否则提醒要重新确认 */
function autoTip(reConfirmed, hadConfirmed) {
  if (reConfirmed) return '，三项已齐，已自动确认';
  return hadConfirmed ? '，复核确认已撤销，请重新确认' : '';
}
/* 批量兜底：给一批安排补自动确认，返回新签的条数 */
function autoConfirmSweep(list) {
  let n = 0;
  (list || []).forEach(p => { if (autoConfirm(p)) n += 1; });
  return n;
}
/* 工时数值改了之后，人工结论跟事实对齐：填了就别还挂着「未填写」，清零了也别还挂「已填写」 */
function syncHoursReview(p) {
  if (!p || reviewLocked(p)) return;   // 签过字的结论不能由工时数值偷偷改掉
  const filled = hoursFilled(p);
  if (filled && p.hoursRv === 'no') p.hoursRv = 'auto';
  if (!filled && p.hoursRv === 'yes') p.hoursRv = 'auto';
}

/* ---- 派单批次：一次申请 = 一个批次，按「月份 + 项目经理」归集 ----
 * 不再要求回填工单号。批次只记「申请发出」（draft 草稿 → sent 已发出）；
 * 经理到底派没派不在这里标记，以工作复核的派单结论为准（老数据里的 dispatched 仍按已派单显示）。 */
/* 以下结算 / 时段工时 / 复核状态机全部委托给 SettleCore（settlelogic.js）：
   那里是纯函数实现，可跑单测；这里只留薄包装，保持原有调用点不变。 */
const batchesOf = () => SettleCore.batchesOf(DATA);
const batchById = id => SettleCore.batchById(DATA, id);
const batchOfPlan = p => SettleCore.batchOfPlan(DATA, p);
const planStage = p => SettleCore.planStage(DATA, p);
const dispatchNeeded = p => SettleCore.dispatchNeeded(p);
const dispatchOk = p => SettleCore.dispatchOk(DATA, p);
const managerKeyOfPlan = p => SettleCore.managerKeyOfPlan(DATA, p);
const batchesFor = (month, managerId) => SettleCore.batchesFor(DATA, month, managerId);
const activeBatchOf = (month, managerId) => SettleCore.activeBatchOf(DATA, month, managerId);

/* 三项复核的统一取值：yes / no，加派单的 unapplied、打卡的 pending */
function reviewStateOf(p, key) { return SettleCore.reviewStateOf(DATA, p, key); }
const reviewComplete = p => SettleCore.reviewComplete(DATA, p);
const reviewInitial = p => SettleCore.reviewInitial(DATA, p);
const reviewMissingKeys = p => SettleCore.confirmMissing(DATA, p);
/* 非正常状态的处置动作：除「已确认」外都要人工跟进，提示里按缺口逐项给出 */
const REVIEW_TODO = {
  dispatch: '督促项目经理派单',
  checkin: '处理打卡异常 / 补卡',
  hours: '跟进工时填写'
};
function reviewTodoText(p) {
  return reviewMissingKeys(p).map(k => (reviewItem(k) || {}).label + '：' + (REVIEW_TODO[k] || '核实处置情况')).join('；');
}

/* 复核确认的两种来路：
 *   auto   —— 三项都是「已」，系统直接签，不需要人点；
 *   manual —— 有未满足项，人工确认「这些都已处置」之后才签，签字上带着缺口清单。 */
const isConfirmed = p => SettleCore.isConfirmed(p);
const confirmMissing = p => reviewMissingKeys(p)
  .map(k => (REVIEW_ITEMS.find(i => i.key === k) || {}).label);
const canConfirm = p => SettleCore.canConfirm(DATA, p);
function confirmPlan(p, on, mode) {
  if (!p) return false;
  if (on) {
    if (isConfirmed(p)) return false;
    const miss = reviewMissingKeys(p);
    // 三项不齐也允许签，但必须是人工确认过「未满足项已处置」；三项齐的直接算自动签
    const kind = mode === 'manual' ? 'manual' : (miss.length ? 'manual' : 'auto');
    p.confirmedAt = Date.now();
    p.confirmMode = kind;
    p.confirmMiss = miss;
    p.reviewedAt = p.reviewedAt || p.confirmedAt;
    logEvent('review', (kind === 'manual' ? '手动确认复核（未满足：' + confirmMissing(p).join('、') + '，已确认处置）' : '自动确认复核') +
      '「' + mdText(p.title) + '」' + fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label,
      [{ type: 'plan', id: p.id }].concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []),
      { type: 'plan', id: p.id });
  } else {
    clearConfirm(p);
  }
  return true;
}
/* 手动确认前的二次确认：除「已确认」外都算非正常状态，逐项摆清楚该处置什么再签 */
async function askManualConfirm(p) {
  const miss = confirmMissing(p);
  if (!miss.length) return true;
  return askConfirm('「' + mdText(p.title) + '」还有 ' + miss.length + ' 项没满足：' + miss.join('、') + '。\n' +
    '这条已进入处理流程，除「已确认」外都属非正常状态，需先按下面逐项处置：\n' +
    reviewMissingKeys(p).map(k => '· ' + (reviewItem(k) || {}).label + ' —— ' + (REVIEW_TODO[k] || '核实处置情况')).join('\n') + '\n\n' +
    '请确认这些未满足项都已处置。确认后会记为「手动确认」，缺口会留在复核记录里，方便以后追溯。',
    { title: '这些未满足项是否已处置？', okText: '已处置，确认复核', cancelText: '还没处置' });
}
/* 安排状态统一从这里改：状态就是反馈结果，改一次就留一条时间线。
 * 弹不弹反馈窗由调用方决定（见 changePlanStatus），这里只负责落数据。 */
function setPlanStatus(p, next) {
  if (!p) return false;
  next = PLAN_STATUS[next] ? next : 'todo';
  const prev = p.status || 'todo';
  if (prev === next) return false;
  p.status = next;
  p.completedAt = next === 'done' ? Date.now() : null;
  const links = [{ type: 'plan', id: p.id }].concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []);
  const when = fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label;
  logEvent('feedback', '「' + p.title + '」' + when + ' 状态：' + statusLabel(prev) + ' → ' + statusLabel(next), links, { type: 'plan', id: p.id });
  return true;
}
/* 一条安排一份反馈：产出说明 + 原因 + 需要谁配合，都挂在这条安排上 */
function feedbackOf(p) {
  if (!p) return null;
  if (!p.feedback || typeof p.feedback !== 'object') {
    p.feedback = { note: '', cause: '', causeNote: '', supportIds: [], at: null, by: '' };
  }
  const f = p.feedback;
  f.note = f.note || ''; f.cause = f.cause || ''; f.causeNote = f.causeNote || '';
  if (!Array.isArray(f.supportIds)) f.supportIds = [];
  f.at = f.at || null; f.by = f.by || '';
  return f;
}
/* 状态 + 反馈一步到位：改状态后按需弹工作反馈窗，回退到「未开始」不弹 */
function changePlanStatus(p, next, opt) {
  opt = opt || {};
  if (!p) return;
  if (!PLAN_STATUS[next]) return;
  if (p.status === next) { if (opt.silent !== true) openPlanFeedbackModal(p.id); return; }
  setPlanStatus(p, next);
  save();
  renderKeepWeekScroll();
  if (statusIsResult(next)) openPlanFeedbackModal(p.id, { backDate: opt.backDate || '', forceEdit: true });
  else toast('状态已改为「' + statusLabel(next) + '」');
}
function reviewStats(plans) { return SettleCore.reviewStats(DATA, plans); }

/* ---- 时段工时槽：一个「日期 + 时段」只有一份工时，同段多条安排共用 ----
 * 现实中一个上午可能同时做三件事，工时却只有一个「上午 4 小时」，
 * 所以工时不能挂在单条安排上，否则月底结算会重复计。
 * DATA.slots[] 是权威数据；plan.hours 是镜像，方便导出与 SQL 直接查。 */
const slotKey = p => SettleCore.slotKey(p);
const slotOf = p => SettleCore.slotOf(DATA, p);
function slotHours(p) { return SettleCore.slotHours(DATA, p); }
function slotPlans(p) { return SettleCore.slotPlans(DATA, p); }
const isSlotLeader = (list, p) => SettleCore.isSlotLeader(list, p);
/* 写工时：核心改动在 SettleCore（槽位 + 镜像 + 作废确认），这里补事件留痕 */
function setSlotHours(p, h) {
  // 兜底：任何旁路（批量补工时、改时段、模板生成…）都不许改到已确认安排所在的时段工时
  if (slotReviewLocked(p)) return slotHours(p);
  const r = SettleCore.setSlotHours(DATA, p, h);
  if (r.changed) {
    logEvent('hours', '时段工时 ' + fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label +
      '：' + (r.prev || 0) + 'h → ' + r.v + 'h（同段 ' + r.peerCount + ' 条安排共用）',
      [{ type: 'plan', id: p.id }].concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []),
      { type: 'plan', id: p.id });
  }
  return r.v;
}
function slotFillStats(plans) { return SettleCore.slotFillStats(DATA, plans); }
function dropEmptySlots() { SettleCore.dropEmptySlots(DATA); }
function syncHoursMirror() { SettleCore.syncHoursMirror(DATA); }
const hoursOf = p => SettleCore.hoursOf(DATA, p);
const hoursFilled = p => SettleCore.hoursFilled(DATA, p);
const checkinOk = p => SettleCore.checkinOk(p);
const SETTLE_MISS = { dispatch: '派单', hours: '工时', checkin: '打卡' };
function settleOf(p) { return SettleCore.settleOf(DATA, p); }
function settleStats(plans) { return SettleCore.settleStats(DATA, plans); }
/* 称呼：一律「姓 + 总」。复姓保留两个字（欧阳明 → 欧阳总），单姓取首字（陈磊 → 陈总） */
const COMPOUND_SURNAMES = ['欧阳', '司马', '上官', '诸葛', '东方', '皇甫', '尉迟', '公孙', '慕容',
  '令狐', '长孙', '宇文', '司徒', '夏侯', '轩辕', '独孤', '南宫', '西门', '百里', '呼延', '澹台', '端木'];
function managerHonorific(name) {
  const s = String(name || '').trim();
  if (!s) return '经理';
  const two = COMPOUND_SURNAMES.find(x => s.indexOf(x) === 0);
  return (two || s.charAt(0)) + '总';
}
/* 发给项目经理的派单申请文本：按项目归集，一个项目一段，只写项目名称 / 编号 / 工作内容 / 工时，
 * 不带考勤，也不加结尾寒暄 —— 目的就是让项目经理照着项目逐条派单 */
function dispatchText(group, month) {
  const [y, m] = month.split('-');
  const list = group.plans.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
    (PLAN_PERIOD[periodOf(a)].order - PLAN_PERIOD[periodOf(b)].order) ||
    String(a.title).localeCompare(String(b.title), 'zh-Hans-CN'));
  const who = managerHonorific(group.name);
  const byProject = {};
  const order = [];
  list.forEach(p => {
    const key = p.projectId || '__none';
    if (!byProject[key]) { byProject[key] = []; order.push(key); }
    byProject[key].push(p);
  });
  const seenSlot = {};      // 同段多条共用一份工时，只算一次
  let total = 0;
  const blocks = order.map((key, idx) => {
    const proj = key === '__none' ? null : projectById(key);
    const items = byProject[key];
    const lines = items.map((p, i) => {
      const k = slotKey(p);
      const h = slotHours(p);
      let hoursTxt;
      if (!(h > 0)) hoursTxt = '工时 待填';
      else if (seenSlot[k]) hoursTxt = '工时 ' + h + 'h（与上一条同时段）';
      else { hoursTxt = '工时 ' + h + 'h'; total += h; }
      seenSlot[k] = 1;
      return '　' + (i + 1) + '. ' + fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label +
        ' · ' + mdText(p.title) + ' · ' + hoursTxt;
    });
    return '项目：' + (proj ? proj.name : '未关联项目') +
      (proj && proj.code ? '（编号 ' + proj.code + '）' : '') + '\n' + lines.join('\n');
  });
  return [
    '【工时派单申请】' + y + '年' + Number(m) + '月',
    who + ' 您好：',
    '本月共 ' + list.length + ' 条工作、' + order.length + ' 个项目，合计 ' + total + ' 小时，请按项目派单。',
    '',
    blocks.join('\n\n')
  ].join('\n');
}

/* ---- 派单申请复制记录：按「月份 + 项目经理」记次数与每次时间 ----
 * 复制过一眼就该看得出来发没发过：按钮变绿，右上角一个次数角标，鼠标移到数字上看复制时间。 */
function copyRecordOf(month, key) {
  return (DATA.copies || []).find(x => x && x.month === month && x.key === key) || null;
}
function markCopied(month, key, managerId) {
  DATA.copies = DATA.copies || [];
  let r = copyRecordOf(month, key);
  if (!r) {
    r = { id: month + '|' + key, month: month, key: key, managerId: managerId || '', count: 0, times: [], lastAt: 0 };
    DATA.copies.push(r);
  }
  r.count = (Number(r.count) || 0) + 1;
  r.lastAt = Date.now();
  r.times = (r.times || []).concat([r.lastAt]).slice(-20);
  return r;
}
function copyBadgeTip(r) {
  const times = (r.times || []).slice(-6).reverse();
  return '已复制 ' + r.count + ' 次（最近 ' + fmtTime(r.lastAt) + '）' +
    (times.length ? '\n' + times.map(t => '· ' + fmtTime(t)).join('\n') : '');
}
function copyBadgeHtml(r) {
  if (!r || !(r.count > 0)) return '';
  // 时间只到分钟：同一分钟点多次会得到相同文本，这里按文本归并成「11/14 22:36 ×3」
  const list = [];
  (r.times || []).slice(-9).reverse().forEach(t => {
    const s = fmtTime(t);
    const hit = list.find(x => x.s === s);
    if (hit) hit.n += 1; else list.push({ s: s, n: 1 });
  });
  const last = list.shift() || { s: fmtTime(r.lastAt), n: 1 };
  const more = list.slice(0, 2);
  const stamp = x => esc(x.s) + (x.n > 1 ? ' ×' + x.n : '');
  return '<span class="copy-badge" aria-label="' + esc(copyBadgeTip(r)) + '">' + r.count +
    '<span class="cb-tip" role="tooltip">' +
      '<b>已复制 ' + r.count + ' 次</b>' +
      '<span>最近 ' + stamp(last) + '</span>' +
      more.map(x => '<i>' + stamp(x) + '</i>').join('') +
    '</span></span>';
}
/* 复制成功后不重开弹窗，直接把按钮改成绿色并补角标（弹窗与背后的列表一起改） */
function paintCopyBtns(month, key) {
  const r = copyRecordOf(month, key);
  document.querySelectorAll('[data-action="copy-dispatch"]').forEach(btn => {
    if (btn.dataset.key !== key || (btn.dataset.month || '') !== month) return;
    btn.classList.toggle('btn-copied', !!r);
    btn.classList.toggle('btn-primary', !r);
    const old = btn.querySelector('.copy-badge');
    if (old) old.remove();
    if (r) btn.insertAdjacentHTML('beforeend', copyBadgeHtml(r));
  });
}

/* ============ 问题跟进 ============ */
const logOpen = l => l.status !== 'resolved';
const openIssues = () => DATA.logs.filter(logOpen);
const updatesOf = l => l.updates || [];
const followCount = l => updatesOf(l).length;
const lastFollowAt = l => l.updatedAt || l.createdAt || Date.now();
const daysSince = ts => Math.max(0, Math.floor((Date.now() - ts) / 86400000));
const staleDaysOf = l => daysSince(lastFollowAt(l));
/* 只有「问题」需要持续跟进；待办按日期执行、备忘只是先存着，都不该被催办 */
const isStale = l => !!l && l.kind === 'issue' && logOpen(l) && staleDaysOf(l) >= STALE_DAYS;
function logStatusTag(l) {
  const s = LOG_STATUS[l.status] || LOG_STATUS.open;
  return '<span class="tag ' + s.cls + '">' + s.label + '</span>';
}
function logDurationDays(l) {
  const end = l.status === 'resolved' && l.resolvedAt ? l.resolvedAt : Date.now();
  return Math.max(0, Math.round((end - (l.createdAt || Date.now())) / 86400000));
}
function followBadge(l) {
  const n = followCount(l), d = staleDaysOf(l);
  return '<span class="follow-badge' + (isStale(l) ? ' text-red' : '') + '">' +
    (n ? '跟进 ' + n + ' 次' : '尚未跟进') + ' · ' +
    (d === 0 ? '今天更新' : d + ' 天前更新') + '</span>';
}
/* ---- 「最近进展」的时间戳 ----
   列表里只写一条进展时，最常被问的是「这是什么时候写的」，光有登记日期不够。
   当天说「今天 14:32」、隔天说「昨天 09:10」、更早给「11-20 17:02」，跨年才补年份；
   完整时刻挂在 title 上，鼠标停一下就能看到，不占行内宽度。 */
function followWhen(ts) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  const hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const dayDiff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) -
    new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (dayDiff === 0) return '今天 ' + hm;
  if (dayDiff === 1) return '昨天 ' + hm;
  const md = pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + hm;
  /* 未来时间（补录、机器时钟偏了）不写成「今天」，直接给日期，免得看着像算错了 */
  if (dayDiff < 0) return md;
  return d.getFullYear() === now.getFullYear() ? md : d.getFullYear() + '-' + md;
}
function fullStamp(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes());
}
/* 各处「最近进展」行统一走这里：标签 + 时间 + 内容。
   内容由调用方决定怎么裁（列表裁 120 字、项目档案裁 70 字），这里只管别把标签写歪。 */
function lastUpdateLine(u, bodyHtml, cls) {
  if (!u || !u.text) return '';
  const when = followWhen(u.at);
  return '<div class="' + (cls || 'last-update') + '">最近进展' +
    (when ? '<span class="lu-time" title="' + esc(fullStamp(u.at)) + '">' + esc(when) + '</span>' : '') +
    '：' + bodyHtml + '</div>';
}
/* 每次排查、状态变化、重新解决都追加一条流水，原记录永不覆盖 */
function addLogUpdate(l, data) {
  const now = Date.now();
  const prev = l.status;
  const nextStatus = data.status || prev;
  if (!Array.isArray(l.updates)) l.updates = [];
  l.updates.push({
    id: uid(), at: now, date: todayKey(), status: nextStatus,
    text: data.text || '', next: data.next || '', author: data.author || '', authorId: data.authorId || ''
  });
  if (prev === 'resolved' && nextStatus !== 'resolved') l.reopenCount = (l.reopenCount || 0) + 1;
  l.status = nextStatus;
  l.updatedAt = now;
  if ('ownerId' in data) {
    l.ownerId = data.ownerId || '';
    l.owner = personName(l.ownerId) || data.owner || '';
  } else if (data.owner) { l.owner = data.owner; l.ownerId = ''; }
  if (data.solution) l.solution = data.solution;
  if (nextStatus === 'resolved') {
    if (!l.resolvedAt) l.resolvedAt = now;
  } else l.resolvedAt = null;
  return l.updates.length;
}
/* 看板拖动 / 状态按钮：状态变化必须留一条跟进流水，不能时间线里凭空跳变 */
function moveLogStatus(l, status, note) {
  if (!l || !LOG_STATUS[status] || l.status === status) return false;
  const from = (LOG_STATUS[l.status] || LOG_STATUS.open).label;
  const to = LOG_STATUS[status].label;
  addLogUpdate(l, { status, text: note || ('状态从「' + from + '」调整为「' + to + '」') });
  logEvent('status', (LOG_KIND[l.kind] || LOG_KIND.issue).label + '「' + l.title + '」：' + from + ' → ' + to,
    [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : []),
    { type: 'log', id: l.id });
  return true;
}

/* ============ 事项联动：备忘 → 待办 → 问题 → 工作安排 → 复核 ============
 * 四种东西本质是同一条「事项」的不同阶段，用 kind 区分，随时可以就地换形态：
 *   备忘 note  —— 先记下来，不用立刻决定归属
 *   待办 todo  —— 某天要做的一件事，落到日历上的某一天
 *   问题 issue —— 需要多轮跟进到解决，可跨天挂多条工作安排
 * 换形态只改 kind，跟进流水、关联安排、项目归属全部保留，不产生第二条记录。 */
const isMemo = l => !!l && l.kind === 'note';
const isIssue = l => !!l && l.kind === 'issue';
/* 以后再说 = 没填截止日期：不留独立开关，日期一空就当暂缓，排到清单最后、不催办也不算逾期。
   补上日期即自动恢复正常排序，不必再来回切 tab。 */
const isSomeday = l => !!l && !l.date;
const openMemos = () => DATA.logs.filter(l => isMemo(l) && logOpen(l));
/* 待办一旦排进工作安排，身份就变成了「安排」，不再留在待办里占位置。
 * 这里只按关联判断，不删数据、不改完成状态：删掉那条安排后，它会自动回到待办。 */
const planIdsOf = l => l && Array.isArray(l.planIds) ? l.planIds : [];
const isScheduled = l => planIdsOf(l).length > 0;
const openTodos = () => DATA.logs.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l));
const openIssueOnly = () => DATA.logs.filter(l => isIssue(l) && logOpen(l));
const allIssues = () => DATA.logs.filter(isIssue);
/* 某一天挂着的事项：日期决定它落在日历 / 表格的哪一格 */
function itemCountsOn(key) {
  const ls = logsOn(key);
  return {
    todo: ls.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l)).length,
    issue: ls.filter(l => l.kind === 'issue' && logOpen(l)).length,
    memo: ls.filter(l => isMemo(l) && logOpen(l)).length,
    all: ls.length
  };
}
function itemBadgesHtml(key) {
  const c = itemCountsOn(key);
  const out = [];
  if (c.memo) out.push('<span class="item-chip ic-memo">备忘 ' + c.memo + '</span>');
  if (c.todo) out.push('<span class="item-chip ic-todo">待办 ' + c.todo + '</span>');
  if (c.issue) out.push('<span class="item-chip ic-issue">问题 ' + c.issue + '</span>');
  return out.length ? '<div class="wk-items">' + out.join('') + '</div>' : '';
}
/* 换形态：只改 kind，不新增记录 */
function convertLogKind(id, kind) {
  const l = DATA.logs.find(x => x.id === id);
  if (!l || !LOG_KIND[kind] || l.kind === kind) return;
  const to = LOG_KIND[kind].label;
  l.kind = kind;
  commit('已转为「' + to + '」');
}
/* 备忘 / 待办 / 问题 → 工作安排：把事项落到某天某个时段，并双向关联 */
function scheduleLogToPlan(logId, opt) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) return null;
  const o = opt || {};
  const period = PLAN_PERIOD[o.period] ? o.period : 'allday';
  const staffIds = o.staffId && personById(o.staffId) ? [o.staffId] : [];
  const plan = {
    id: uid(), projectId: o.projectId || l.projectId || '', date: o.date || l.date || todayKey(),
    title: (o.title || l.title || '未命名安排').slice(0, 160), period,
    staffIds, staff: staffIds.map(personName).join('、'),
    caseNote: '', leftover: '', checkin: '', dispatch: '', ticket: '',
    reviewNote: '', reviewedAt: null, reviewerId: '', confirmedAt: null, confirmedBy: '',
    hours: 0, issueIds: [], ticketIds: [], batchId: '', dispatchedAt: null, ticketNo: '', submittedAt: null,
    note: '由' + (LOG_KIND[l.kind] || LOG_KIND.note).label + '排期生成', status: 'todo', createdAt: Date.now()
  };
  DATA.plans.push(plan);
  if (Number(o.hours) > 0) setSlotHours(plan, Math.min(24, Number(o.hours)));
  applyPlanIssueLinks(l.id, (l.planIds || []).concat(plan.id));
  // 备忘一旦落到日历上，就说明它要被执行了，自动升级为待办
  if (isMemo(l)) l.kind = 'todo';
  return plan;
}
const weekPlans = () => DATA.plans.filter(p => inWeek(p.date));
const periodOf = p => PLAN_PERIOD[p && p.period] ? p.period : 'allday';
const periodTag = p => { const m = PLAN_PERIOD[periodOf(p)]; return '<span class="tag ' + m.cls + '">' + m.label + '</span>'; };
// 表格与日历都按「全天 → 上午 → 下午 → 晚上」排列，不出现具体时间点
function plansOnSorted(key) {
  return plansOn(key).slice().sort((a, b) =>
    (PLAN_PERIOD[periodOf(a)].order - PLAN_PERIOD[periodOf(b)].order) ||
    ((a.createdAt || 0) - (b.createdAt || 0)));
}
/* 遗留问题的来源记录，分三档：
 * registered —— 在这条安排的「遗留问题 / 关联事项」里按类型登记的，属于本条遗留但没挂到安排上；
 *               登记不等于排期：不写 planIds，待办 / 问题列表里照常显示，点「挂上」才进 linked。
 * linked     —— 已经挂在这条安排上的（log.planIds 含本安排），反馈窗顶部置顶显示；
 * auto       —— 同项目同一天登记、还没解决的，只说明「那天这个项目还有这些事」。
 * 三档分开，表格里才看得出哪条真属于这条安排，也能一键挂上去。 */
function leftoverPartsOf(p) {
  const registered = [], linked = [], auto = [];
  if (!p) return { registered, linked, auto };
  (DATA.logs || []).forEach(l => {
    if (!logOpen(l)) return;
    const pl = l.planIds || [];
    if (pl.indexOf(p.id) >= 0) { linked.push(l); return; }   // log.planIds 是权威，两边镜像可能滞后
    if (l.leftoverPlanId === p.id) { registered.push(l); return; }  // 遗留里登记的，点「挂上」才会置顶
    if (pl.length) return;                                   // 已明确挂到别的安排上，不在这里重复出现
    if (l.projectId && l.projectId === p.projectId && l.date === p.date) auto.push(l);
  });
  const byTitle = (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh');
  return { linked: linked.sort(byTitle), registered: registered.sort(byTitle), auto: auto.sort(byTitle) };
}
/* 「遗留」只算登记为本条遗留的 + 同项目当天自动带出的。
   linked（仅 planIds 挂到本安排、没在遗留里登记）是这条安排的正常关联任务，
   在工作内容列角标、反馈窗顶部关联区显示，不再混进遗留列/遗留计数。 */
const leftoverAllOf = p => { const x = leftoverPartsOf(p); return x.registered.concat(x.auto); };
/* 遗留问题（导出用文字）：手填说明 + 按类型登记的待办 / 问题 + 自动带出的线索，
 * 已登记的要带上类型，别混进「自动汇总」里让人看不出哪条是待办、哪条是问题。 */
function leftoverOf(p) {
  if (!p) return '';
  const parts = leftoverPartsOf(p);
  const manual = String(p.leftover || '').trim();
  const reg = parts.registered.length
    ? '登记 ' + parts.registered.length + ' 条：' + parts.registered.map(l =>
        '[' + (LOG_KIND[l.kind] || LOG_KIND.issue).label + ']' + l.title).join('；')
    : '';
  const auto = manual ? [] : parts.auto;
  const autoTxt = auto.length ? '自动带出：' + auto.map(l => l.title).join('；') : '';
  return [manual, reg, autoTxt].filter(Boolean).join('\n');
}
/* 表格里的遗留问题单元格：手填说明是正文；按类型登记 / 自动带出的待办 / 问题直接列成条目，
 * 带类型徽标、可点开跟进、可挂上或摘掉——不再折叠成「已登记 N 条」的小签，也不再需要二次转换。 */
function leftoverItemHtml(l, on, p) {
  const k = LOG_KIND[l.kind] || LOG_KIND.issue;
  const s = LOG_STATUS[l.status] || LOG_STATUS.open;
  const last = updatesOf(l).slice(-1)[0];
  /* 提示按行拆开：类型 / 状态 / 挂接情况 / 最近进展 / 动作，比一整句好扫读 */
  const tip = [
    k.label + ' · ' + s.label,
    on ? '已挂在这条安排上' : '',
    (last && last.text) ? '最近：' + tlClip(mdText(last.text), 40) : '还没有跟进记录',
    '点击查看完整跟进记录'
  ].filter(Boolean).join('\n');
  return '<span class="wk-left-item' + (on ? ' is-linked' : '') + '">' +
    '<span class="wk-left-kind kind-' + esc(l.kind) + '">' + esc(k.label) + '</span>' +
    '<button type="button" class="wk-left-link" data-action="open-issue" data-id="' + esc(l.id) + '"' +
      ' title="' + esc(tip) + '">' + esc(l.title) + '</button>' +
    '<button type="button" class="wk-left-pin' + (on ? ' is-on' : '') + '" data-action="leftover-link" data-id="' + esc(l.id) +
      '" data-plan="' + esc(p.id) + '" title="' + (on ? '已挂在这条安排上\n点击摘掉' : '挂到这条安排上\n工作反馈里会同步显示') + '">' +
      icon(on ? 'check' : 'plus') + '</button>' +
    '</span>';
}
function leftoverCellHtml(p) {
  if (!p) return '<span class="muted">—</span>';
  const parts = leftoverPartsOf(p);
  const manual = String(p.leftover || '').trim();
  const manualHtml = manual ? '<span class="wk-left-manual">' + nl(p.leftover) + '</span>' : '';
  const groups = [];
  /* 只有「在这条遗留里登记」的才算遗留；仅挂到本安排（planIds）的关联任务
     在工作内容列有角标、反馈窗顶部有关联区，不再塞进遗留列冒充「已登记」。 */
  if (parts.registered.length) groups.push('<span class="wk-left-tag">本条遗留登记</span>' +
    parts.registered.map(l => leftoverItemHtml(l, false, p)).join(''));
  /* 已经手填说明时，同项目当天的自动线索不再堆进格子，免得把正文挤没了 */
  const auto = manual ? [] : parts.auto;
  if (auto.length) groups.push(
    '<span class="wk-left-tag" title="没手填遗留问题时，自动带出该项目当天还没解决的事项；点标题可跟进，点 ＋ 挂到这条安排上">同项目当天未闭环</span>' +
    auto.map(l => leftoverItemHtml(l, false, p)).join(''));
  if (!manualHtml && !groups.length) return '<span class="muted">—</span>';
  return manualHtml + (groups.length ? '<div class="wk-left">' + groups.join('') + '</div>' : '');
}
/* 项目下拉统一按「客户名称 · 项目名称 · 项目编号」显示。
   三段分别存进 data-cust / data-name / data-code，自定义下拉会拆成两行渲染；
   data-search 里再带上项目经理、客户联系人等，搜索时既能打公司名也能打编号。 */
/* 资产台账的客户过滤：客户名来自项目档案里的客户公司，设备挂在哪个项目就归哪个客户 */
function assetCompanyOf(x) {
  const p = x && x.projectId ? projectById(x.projectId) : null;
  return (p && p.client && p.client.company ? p.client.company : '').trim();
}
function assetCustomerNames() {
  const names = [];
  DATA.projects.forEach(p => {
    const c = (p.client && p.client.company ? p.client.company : '').trim();
    if (c && names.indexOf(c) < 0) names.push(c);
  });
  return names.sort((a, b) => a.localeCompare(b, 'zh'));
}
/* 客户 ↔ 项目双向联动：选了项目，客户下拉只剩该项目所属客户；
   没选项目时列出全部。客户名取自项目档案，和 assetCompanyOf 的口径一致。 */
function assetCustomerOptionsHtml() {
  let names;
  if (state.assetProject && state.assetProject !== 'all') {
    const p = projectById(state.assetProject);
    const c = p && p.client && p.client.company ? String(p.client.company).trim() : '';
    names = c ? [c] : [];
  } else {
    names = assetCustomerNames();
  }
  return '<option value="all">全部客户</option>' +
    names.map(c => '<option value="' + esc(c) + '"' + (state.assetCustomer === c ? ' selected' : '') + '>' +
      esc(c) + '</option>').join('');
}
function customerFilterHtml() {
  return '<select class="filter-select" data-asset-filter="customer" data-ui-search="1" data-ui-search-hint="搜索客户名称">' +
    assetCustomerOptionsHtml() + '</select>';
}
/* 台账的项目筛选：项目名称与项目编号一一对应，搜哪个都行，客户名称也能搜到 */
const ASSET_PROJ_SEL_ATTRS = ' data-ui-search="1" data-ui-cols="1" data-ui-search-hint="搜索项目名称 / 项目编号（客户名称也能搜）"';
/* 选了客户后，项目下拉只列该客户名下的项目（名称/编号都在选项里，搜哪个都行） */
function assetProjectOptionsHtml() {
  const cust = state.assetCustomer;
  let list = sortProjectsByActivity(DATA.projects);
  if (cust && cust !== 'all') {
    list = list.filter(p => String((p.client && p.client.company) || '').trim() === cust);
  }
  return '<option value="all">全部项目</option>' +
    list.map(p => projectOptionHtml(p, state.assetProject === p.id)).join('');
}
function assetProjectSelectHtml() {
  return '<select class="filter-select" data-asset-filter="project"' + ASSET_PROJ_SEL_ATTRS + '>' +
    assetProjectOptionsHtml() + '</select>';
}
function projectOptionText(p) {
  return [(p.client && p.client.company) || '', p.name, p.code].filter(Boolean).join(' · ');
}
function projectOptionAttrs(p) {
  const cust = (p.client && p.client.company) || '';
  const search = [cust, p.name, p.code, managerLabel(p), p.managerPhone,
    (p.client && p.client.contact) || '', participantNames(p.id)].join(' ').toLowerCase();
  return ' data-cust="' + esc(cust) + '" data-name="' + esc(p.name || '') +
    '" data-code="' + esc(p.code || '') + '" data-search="' + esc(search) + '"';
}
function projectOptionHtml(p, selected) {
  return '<option value="' + esc(p.id) + '"' + (selected ? ' selected' : '') +
    projectOptionAttrs(p) + '>' + esc(projectOptionText(p)) + '</option>';
}
/* 关联项目下拉的候选顺序：当前已选置顶，其余按「最近有活动」倒序。
   项目几十上百条时，打开第一屏就是手上正在推的那几个；没有任何活动记录的
   老项目按名称排在后面，顺序稳定不跳。和工作安排的项目选择器、项目档案表格同一套口径。 */
function projectOptions(sel, allowEmpty, emptyLabel) {
  let h = allowEmpty ? '<option value="">' + esc(emptyLabel || '未关联项目') + '</option>' : '';
  // 关联的项目档案若已被删除，给出明确占位，强制重新选择而不是静默丢失关联
  if (sel && !DATA.projects.some(p => p.id === sel)) {
    h += '<option value="' + esc(sel) + '" selected disabled data-stale="1">（原项目档案已删除，请重新选择）</option>';
  }
  /* 候选一律按活动情况排（最近有安排 / 记录 / 设备的在前），
     不再把「上次选中的那个」顶到第一位；编辑已有记录时仍保留它自己的选中值。 */
  const list = sortProjectsByActivity(DATA.projects);
  return h + list.map(p => projectOptionHtml(p, p.id === sel)).join('');
}
function projectSearchText(p) {
  return [p.name, p.code, managerLabel(p), p.managerPhone, p.client.company, p.client.contact,
    participantNames(p.id), normDocPath(p.docPath)].join(' ').toLowerCase();
}
function projectMatches(p, q) {
  const s = String(q || '').trim().toLowerCase();
  return !s || projectSearchText(p).indexOf(s) !== -1;
}
/* ============ 搜索选择控件（项目 / 人员共用一套外观） ============
 * 原来是把档案列表整个铺在表单里（项目：4 行列表 + 档案摘要卡 + 两个按钮；人员：一整片卡片网格），
 * 新增一条安排得往下滚好几屏。现在统一收成一个搜索框 + 下拉：输入即筛，点一下选中。 */
function projSearchText(p) {
  return [p.name, p.code, (p.client && p.client.company) || '', managerLabel(p)]
    .filter(Boolean).join(' ').toLowerCase();
}
/* 默认项目：和「默认实施人员」一个思路，存在本机偏好里（不进业务数据，导出 / 备份不受影响）。
   自己常年只做一两个项目时，新建安排不用每次去列表里翻。 */
const DEFAULT_PROJECT_KEY = 'pwb_default_project_v1';
function defaultProjectId() {
  let id = '';
  try { id = localStorage.getItem(DEFAULT_PROJECT_KEY) || ''; } catch (e) { id = ''; }
  return id && projectById(id) ? id : '';
}
function setDefaultProject(id) {
  try {
    if (id) localStorage.setItem(DEFAULT_PROJECT_KEY, id);
    else localStorage.removeItem(DEFAULT_PROJECT_KEY);
  } catch (e) { /* 存不了就本次生效 */ }
}

/* ============ 人员档案：唯一人员来源 ============ */
const personById = id => DATA.people.find(p => p.id === id);
const personName = id => { const p = personById(id); return p ? p.name : ''; };
function splitPersonNames(text) {
  return String(text || '').split(/[、,，;；\/|]+/).map(s => s.trim()).filter(Boolean);
}
function personByName(name) {
  const n = String(name || '').trim();
  return DATA.people.find(p => p.name === n) || null;
}
/* 显示名一律优先取人员档案，档案被删时回落到旧文本镜像，历史记录不会丢字 */
const managerLabel = p => personName(p.managerId) || p.manager || '';
const ownerLabel = o => personName(o.ownerId) || o.owner || '';
const authorLabel = u => personName(u.authorId) || u.author || '';
function staffIdsOf(p) {
  const ids = Array.isArray(p.staffIds) ? p.staffIds.filter(personById) : [];
  if (ids.length) return ids;
  return splitPersonNames(p.staff).map(n => { const q = personByName(n); return q ? q.id : ''; }).filter(Boolean);
}
function staffLabel(p) {
  const names = (Array.isArray(p.staffIds) ? p.staffIds : []).map(personName).filter(Boolean);
  return names.length ? names.join('、') : (p.staff || '');
}
function managerIdOf(p) {
  if (p.managerId && personById(p.managerId)) return p.managerId;
  const q = personByName(p.manager); return q ? q.id : '';
}
function ownerIdOf(o) {
  if (o.ownerId && personById(o.ownerId)) return o.ownerId;
  const q = personByName(o.owner); return q ? q.id : '';
}
function authorIdOf(u) {
  if (u.authorId && personById(u.authorId)) return u.authorId;
  const q = personByName(u.author); return q ? q.id : '';
}
function contactIdOf(c) {
  if (!c) return '';
  if (c.contactId && personById(c.contactId)) return c.contactId;
  const q = personByName(c.contact); return q ? q.id : '';
}
function makePerson(o) {
  return {
    id: uid(), name: o.name || '', code: o.code || '', type: PERSON_TYPE[o.type] ? o.type : 'internal',
    department: o.department || '', role: o.role || '', phone: o.phone || '', email: o.email || '',
    status: PERSON_STATUS[o.status] ? o.status : 'active', note: o.note || ''
  };
}
/* 旧版数据里人员都是自由文本：扫描所有人员字段，自动生成一份人员档案 */
function buildPeopleFromLegacy(d) {
  const names = new Map();
  const add = (text, type) => splitPersonNames(text).forEach(n => {
    const key = DEMO_NAME_ALIAS[n] || n;
    if (!names.has(key)) names.set(key, type);
  });
  d.projects.forEach(p => { add(p.manager, 'internal'); add(p.client && p.client.contact, 'customer'); });
  d.plans.forEach(p => add(p.staff, 'internal'));
  d.logs.forEach(l => { add(l.owner, 'internal'); (l.updates || []).forEach(u => add(u.author, 'internal')); });
  (d.assets || []).concat(d.accounts || []).forEach(a => add(a.owner, 'internal'));
  const people = Array.from(names, ([name, type]) => makePerson({ name, type, note: '由旧版自由文本自动导入' }));
  const byName = n => people.find(p => p.name === (DEMO_NAME_ALIAS[n] || n));
  d.projects.forEach(p => {
    const q = byName(p.manager); if (q && !q.phone) q.phone = p.managerPhone || '';
    const c = p.client || {}; const t = byName(c.contact);
    if (t) { if (!t.phone) t.phone = c.phone || ''; if (!t.email) t.email = c.email || ''; }
  });
  return people;
}
/* 把自由文本姓名映射为人员 ID，并同步姓名镜像；可重复执行、不覆盖已有有效关联 */
function linkPeopleIds(d) {
  d.people = d.people || [];
  const byName = new Map();
  d.people.forEach(p => { if (p.name && !byName.has(p.name)) byName.set(p.name, p.id); });
  const personIn = id => d.people.find(p => p.id === id);
  const findId = name => {
    const n = String(name || '').trim();
    if (!n) return '';
    return byName.get(n) || byName.get(DEMO_NAME_ALIAS[n] || '') || '';
  };
  const resolve = (text, id) => (id && personIn(id) ? id : findId(text));
  d.projects.forEach(p => {
    p.managerId = resolve(p.manager, p.managerId);
    if (p.managerId) {
      const q = personIn(p.managerId);
      p.manager = q.name;
      if (!p.managerPhone && q.phone) p.managerPhone = q.phone;
    }
    const c = p.client || (p.client = {});
    c.contactId = resolve(c.contact, c.contactId);
    if (c.contactId) {
      const q = personIn(c.contactId);
      c.contact = q.name;
      if (!c.phone && q.phone) c.phone = q.phone;
      if (!c.email && q.email) c.email = q.email;
    }
  });
  d.plans.forEach(p => {
    const ids = Array.isArray(p.staffIds) ? p.staffIds.filter(personIn) : [];
    splitPersonNames(p.staff).forEach(n => { const id = findId(n); if (id && ids.indexOf(id) < 0) ids.push(id); });
    p.staffIds = ids;
    if (ids.length) p.staff = ids.map(id => personIn(id).name).join('、');
  });
  d.logs.forEach(l => {
    l.ownerId = resolve(l.owner, l.ownerId);
    if (l.ownerId) l.owner = personIn(l.ownerId).name;
    (l.updates || []).forEach(u => {
      u.authorId = resolve(u.author, u.authorId);
      if (u.authorId) u.author = personIn(u.authorId).name;
    });
  });
  (d.assets || []).concat(d.accounts || []).forEach(a => {
    a.ownerId = resolve(a.owner, a.ownerId);
    if (a.ownerId) a.owner = personIn(a.ownerId).name;
  });
  return d;
}
function finalizeData(d) {
  if (!Array.isArray(d.people) || !d.people.length) d.people = buildPeopleFromLegacy(d);
  linkPeopleIds(d);
  d.demoVersion = DEMO_VERSION;
  /* 三项都是「已」的安排，一进来就补上自动确认 —— 不管数据是新建、恢复还是导入的，
     都不需要人再逐条点一遍「确认复核」 */
  (d.plans || []).forEach(p => {
    if (p.confirmedAt) return;
    if (!SettleCore.reviewComplete(d, p)) return;
    p.confirmedAt = Date.now();
    p.confirmMode = 'auto';
    p.confirmMiss = [];
    p.reviewedAt = p.reviewedAt || p.confirmedAt;
  });
  return d;
}
/* 项目参与人员：完全由项目经理 + 计划实施人员 + 问题责任人 / 跟进记录人 + 资产责任人自动推导 */
function participantsOf(pid) {
  const map = {};
  const add = (id, src) => {
    const q = personById(id);
    if (!q) return;
    if (!map[id]) map[id] = { person: q, manager: 0, plan: 0, issue: 0, follow: 0, asset: 0 };
    map[id][src] += 1;
  };
  const p = projectById(pid);
  if (p) add(managerIdOf(p), 'manager');
  plansOf(pid).forEach(pl => staffIdsOf(pl).forEach(id => add(id, 'plan')));
  logsOf(pid).forEach(l => {
    add(ownerIdOf(l), 'issue');
    updatesOf(l).forEach(u => add(authorIdOf(u), 'follow'));
  });
  assetsOf(pid).concat(accountsOf(pid)).forEach(a => add(ownerIdOf(a), 'asset'));
  return Object.keys(map).map(k => map[k]).sort((a, b) =>
    (b.manager * 10000 + b.plan * 100 + b.issue * 10 + b.follow + b.asset) -
    (a.manager * 10000 + a.plan * 100 + a.issue * 10 + a.follow + a.asset) ||
    a.person.name.localeCompare(b.person.name, 'zh'));
}
const participantNames = pid => participantsOf(pid).map(x => x.person.name).join('、');
function personProjectsOf(id) {
  return DATA.projects.map(p => {
    const hit = participantsOf(p.id).find(x => x.person.id === id);
    return hit ? { project: p, info: hit } : null;
  }).filter(Boolean);
}
function personPlansOf(id) {
  return DATA.plans.filter(p => staffIdsOf(p).indexOf(id) >= 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}
function personLogsOf(id) {
  return DATA.logs.filter(l => ownerIdOf(l) === id || updatesOf(l).some(u => authorIdOf(u) === id))
    .sort((a, b) => b.date.localeCompare(a.date));
}
/* 人员改名后同步各处姓名镜像，导出与旧字段显示保持一致 */
function syncPersonMirrors(p) {
  DATA.projects.forEach(x => {
    if (x.managerId === p.id) x.manager = p.name;
    if (x.client && x.client.contactId === p.id) x.client.contact = p.name;
  });
  DATA.plans.forEach(x => {
    if ((x.staffIds || []).indexOf(p.id) >= 0) {
      x.staff = x.staffIds.map(personName).filter(Boolean).join('、');
    }
  });
  DATA.logs.forEach(l => {
    if (l.ownerId === p.id) l.owner = p.name;
    (l.updates || []).forEach(u => { if (u.authorId === p.id) u.author = p.name; });
  });
  DATA.assets.concat(DATA.accounts).forEach(a => { if (a.ownerId === p.id) a.owner = p.name; });
}
function personRefCount(id) {
  const p = DATA.projects.filter(x => managerIdOf(x) === id).length;
  const pl = DATA.plans.filter(x => staffIdsOf(x).indexOf(id) >= 0).length;
  const lg = DATA.logs.filter(x => ownerIdOf(x) === id || updatesOf(x).some(u => authorIdOf(u) === id)).length;
  const as = DATA.assets.concat(DATA.accounts).filter(x => ownerIdOf(x) === id).length;
  return p + pl + lg + as;
}
function personColor(id) {
  let h = 0; String(id || '').split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) % 997; });
  return COLORS[h % COLORS.length];
}
function personAvatar(p, cls) {
  if (!p) return '';
  return '<span class="person-avatar ' + (cls || '') + '" style="background:' + personColor(p.id) + '">' +
    esc(String(p.name || '?').slice(0, 1)) + '</span>';
}
function personOptions(sel, allowEmpty, emptyLabel, filterType) {
  let h = '<option value="">' + esc(emptyLabel || (allowEmpty ? '未指定人员' : '请选择人员档案')) + '</option>';
  if (sel && !personById(sel)) {
    h += '<option value="' + esc(sel) + '" selected disabled data-stale="1">（原人员已删除，请重新选择）</option>';
  }
  /* filterType：只列某一类人员（客户联系人只列客户方）。已选中的人即使类型不符也保留，
     否则老数据一打开就被静默清空。 */
  return h + DATA.people.filter(p => !filterType || p.type === filterType || p.id === sel).map(p => {
    const txt = [p.name, p.code, p.department || p.role].filter(Boolean).join(' · ');
    const off = filterType && p.type !== filterType
      ? '（非' + esc((PERSON_TYPE[filterType] || {}).label || '指定类型') + '）' : '';
    return '<option value="' + esc(p.id) + '"' + (p.id === sel ? ' selected' : '') + '>' +
      esc(txt) + off + (p.status === 'inactive' ? '（停用）' : '') + '</option>';
  }).join('');
}
/* 单选人员字段：下拉 + 新增。默认就地快速新增（只填姓名）；
   opts.fullAdd 时改为打开完整人员档案弹窗（可填电话 / 邮箱 / 部门等），保存后回填到本字段。 */
function personFieldHtml(name, sel, opts) {
  const o = opts || {};
  const fullAdd = !!o.fullAdd;
  const addBtn = fullAdd
    ? '<button type="button" class="btn btn-sm btn-ghost" data-action="person-add-full" ' +
        'data-return-field="' + esc(name) + '" data-default-type="' + esc(o.addType || 'internal') + '" ' +
        'title="打开完整人员档案新增">+ 新增</button>'
    : '<button type="button" class="btn btn-sm btn-ghost" data-action="toggle-person-quick" title="快速新增人员">+ 新增</button>';
  return '<div class="field ' + (o.full ? 'full' : '') + '"><label>' + esc(o.label || '人员') +
    (o.required ? ' <span class="req">*</span>' : '') + '</label>' +
    '<div class="person-field" data-person-field>' +
      '<select name="' + name + '" data-person-select ' + (o.attr || '') + (o.required ? ' required' : '') + '>' +
        personOptions(sel, !o.required, o.emptyLabel, o.filterType) + '</select>' +
      addBtn +
      (fullAdd ? '' : '<div class="person-quick" hidden><input data-person-quick-name placeholder="输入姓名，快速加入人员档案">' +
        '<button type="button" class="btn btn-sm btn-primary" data-action="quick-add-person" data-mode="single">添加并选中</button></div>') +
    '</div>' + (o.hint ? '<div class="field-hint">' + o.hint + '</div>' : '') + '</div>';
}
/* 默认实施人员：不选人也自动带出，存在本机偏好里（不进业务数据，导出 / 备份不受影响） */
const DEFAULT_STAFF_KEY = 'pwb_default_staff_v1';
function defaultStaffId() {
  let id = '';
  try { id = localStorage.getItem(DEFAULT_STAFF_KEY) || ''; } catch (e) { id = ''; }
  return id && personById(id) ? id : '';
}
function setDefaultStaff(id) {
  try {
    if (id) localStorage.setItem(DEFAULT_STAFF_KEY, id);
    else localStorage.removeItem(DEFAULT_STAFF_KEY);
  } catch (e) { /* 存不了就本次生效 */ }
}
/* 「我」= 当前使用人的身份标记（个人使用）：人员档案里指定一位为我。
   同样只存本机偏好，不进业务数据；首页只看我当项目经理的项目用它判断。 */
const ME_KEY = 'pwb_me_v1';
function meId() {
  let id = '';
  try { id = localStorage.getItem(ME_KEY) || ''; } catch (e) { id = ''; }
  return id && personById(id) ? id : '';
}
function setMe(id) {
  try {
    if (id && personById(id)) localStorage.setItem(ME_KEY, id);
    else localStorage.removeItem(ME_KEY);
  } catch (e) { /* 存不了就本次生效 */ }
}
function staffSearchText(p) {
  return [p.name, p.code, p.department, p.role, p.phone].filter(Boolean).join(' ').toLowerCase();
}
function staffChipHtml(p) {
  return '<span class="mpick-chip" data-person-chip="' + esc(p.id) + '">' + personAvatar(p) +
    '<span>' + esc(p.name) + '</span>' +
    '<button type="button" class="mpick-x" data-person-remove="' + esc(p.id) + '" title="移除' + esc(p.name) + '">×</button></span>';
}
function staffRowHtml(p, checked, isDefault) {
  return '<div class="combo-opt mpick-opt' + (checked ? ' is-on' : '') + '" role="option" ' +
      'data-person-row="' + esc(p.id) + '" data-search="' + esc(staffSearchText(p)) + '">' +
    '<i class="mpick-check">' + (checked ? icon('check') : '') + '</i>' + personAvatar(p) +
    '<span class="grow">' + esc(p.name) + '<small>' +
      esc([p.department, p.role].filter(Boolean).join(' · ') || '未填部门 / 岗位') + '</small></span>' +
    (p.type === 'customer' ? '<span class="tag tag-purple">客户方</span>' : '') +
    '<button type="button" class="mpick-star' + (isDefault ? ' is-on' : '') + '" data-person-default="' + esc(p.id) + '"' +
      ' title="' + (isDefault ? '当前默认人员（不选人时自动带出），点击取消' : '设为默认人员：新建安排时不选人就用这位') + '">' +
      (isDefault ? '★' : '☆') + '</button></div>';
}
/* 多选：已选的做成小标签，下面一个搜索框，点开下拉里勾选；不再铺一整片卡片网格 */
function staffPickerHtml(selIds) {
  const sel = (Array.isArray(selIds) ? selIds : []).filter(personById);
  const def = defaultStaffId();
  const list = DATA.people.filter(p => p.status === 'active' || sel.indexOf(p.id) >= 0);
  return '<div class="combo-pick" data-person-picker>' +
    sel.map(id => '<input type="checkbox" name="staffIds" value="' + esc(id) + '" checked hidden>').join('') +
    '<div class="mpick-picked" data-person-picked>' + (sel.length
      ? sel.map(id => staffChipHtml(personById(id))).join('')
      : '<span class="mpick-empty">未选择' + (def ? '，保存时默认带出 <b>' + esc(personName(def)) + '</b>' : '（可多选）') + '</span>') +
    '</div>' +
    '<div class="combo-anchor"><div class="combo-field">' + icon('search') +
      '<input type="search" class="combo-input" data-person-search data-no-draft autocomplete="off" spellcheck="false" ' +
        'placeholder="搜索姓名 / 工号 / 部门 / 岗位，点击选择">' +
      '<i class="combo-caret"></i>' +
    '</div>' +
    '<div class="combo-menu" data-person-menu hidden>' +
      (list.length ? list.map(p => staffRowHtml(p, sel.indexOf(p.id) >= 0, p.id === def)).join('')
        : '<div class="combo-empty">人员档案还是空的，用下面这一行先加一位</div>') +
      '<div class="mpick-foot" data-person-field>' +
        '<input data-person-quick-name data-no-draft placeholder="新人员姓名，回车快速加入档案">' +
        '<button type="button" class="btn btn-sm" data-action="quick-add-person" data-mode="staff">+ 加入</button>' +
      '</div>' +
      '<div class="mpick-hint">☆ 设为默认人员：以后新建安排不选人时自动带出</div>' +
    '</div></div>' +
  '</div>';
}
/* 选中态同步：隐藏的 checkbox 才是表单提交的权威，标签与行样式跟着它走 */
function mpickHas(picker, id) {
  return !!picker.querySelector('input[name="staffIds"][value="' + id + '"]');
}
function mpickSync(picker) {
  const picked = picker.querySelector('[data-person-picked]');
  const ids = Array.from(picker.querySelectorAll('input[name="staffIds"]'))
    .map(x => x.value).filter(personById);
  if (picked) picked.innerHTML = ids.length ? ids.map(id => staffChipHtml(personById(id))).join('')
    : '<span class="mpick-empty">未选择' + (defaultStaffId() ? '，保存时默认带出 <b>' + esc(personName(defaultStaffId())) + '</b>' : '（可多选）') + '</span>';
  picker.querySelectorAll('[data-person-row]').forEach(row => {
    const on = mpickHas(picker, row.dataset.personRow);
    row.classList.toggle('is-on', on);
    const box = row.querySelector('.mpick-check');
    if (box) box.innerHTML = on ? icon('check') : '';
  });
  updatePersonPickerCount(picker);
}
function mpickToggle(picker, id, on) {
  const has = mpickHas(picker, id);
  if (on && !has) {
    picker.insertAdjacentHTML('beforeend', '<input type="checkbox" name="staffIds" value="' + esc(id) + '" checked hidden>');
  } else if (!on && has) {
    picker.querySelectorAll('input[name="staffIds"][value="' + id + '"]').forEach(x => x.remove());
  }
  mpickSync(picker);
}

const assetById = id => DATA.assets.find(a => a.id === id);
const accountById = id => DATA.accounts.find(a => a.id === id);
const assetsOf = pid => DATA.assets.filter(a => a.projectId === pid);
const accountsOf = pid => DATA.accounts.filter(a => a.projectId === pid);

/* ---- 项目「最近活动」：项目档案默认按它倒序 ----
   口径是「这个项目最近一次真的有人动过」：
   - 项目自身创建时间
   - 工作安排：创建 / 反馈 / 复核签字 / 派单 / 提交，以及已经到点的安排日期
   - 问题与待办：创建 / 最后跟进 / 解决时间，加上每条跟进流水
   - 资产：阶段变更、License 上传
   - 动态日志：以项目或它的下属对象为主体、或挂在关联里的事件
   未来排期按「今天零点」算：有排期但一直没动过的项目，排在今天真动过的之后、
   久未打理的之前，既不会让远期安排把项目顶到最前，也不会被当成死项目。
   一次遍历聚合成 Map，渲染时只算一遍。 */
function projectActivityMap() {
  const map = new Map();
  const bump = (pid, t) => {
    if (!pid) return;
    const v = Number(t) || 0;
    if (v > (map.get(pid) || 0)) map.set(pid, v);
  };
  const dayTs = k => (/^\d{4}-\d{2}-\d{2}$/.test(String(k || '')) ? fromKey(k).getTime() : 0);
  const todayStart = fromKey(todayKey()).getTime();
  /* 下属对象 → 项目，事件日志只挂了 plan/log/asset 的 id 时也能顺回项目 */
  const pidOf = new Map();

  (DATA.projects || []).forEach(p => bump(p.id, p.createdAt));

  (DATA.plans || []).forEach(pl => {
    if (!pl || !pl.projectId) return;
    pidOf.set(pl.id, pl.projectId);
    bump(pl.projectId, pl.createdAt);
    const dts = dayTs(pl.date);
    if (dts) bump(pl.projectId, Math.min(dts, todayStart));
    const fb = pl.feedback || {};
    bump(pl.projectId, fb.at);
    bump(pl.projectId, pl.confirmedAt);
    bump(pl.projectId, pl.reviewedAt);
    bump(pl.projectId, pl.dispatchedAt);
    bump(pl.projectId, pl.submittedAt);
  });

  (DATA.logs || []).forEach(l => {
    if (!l || !l.projectId) return;
    pidOf.set(l.id, l.projectId);
    bump(l.projectId, l.createdAt);
    bump(l.projectId, l.updatedAt);
    bump(l.projectId, l.resolvedAt);
    const dts = dayTs(l.date);
    if (dts) bump(l.projectId, Math.min(dts, todayStart));
    (l.updates || []).forEach(u => bump(l.projectId, u && u.at));
  });

  (DATA.assets || []).forEach(a => {
    if (!a || !a.projectId) return;
    pidOf.set(a.id, a.projectId);
    (a.stageLog || []).forEach(x => {
      if (!x) return;
      bump(a.projectId, x.at);
      const dts = dayTs(x.date);
      if (dts) bump(a.projectId, Math.min(dts, todayStart));
    });
    (a.licenses || []).forEach(x => bump(a.projectId, x && x.uploadedAt));
  });

  (DATA.accounts || []).forEach(a => { if (a && a.projectId) pidOf.set(a.id, a.projectId); });

  (DATA.events || []).forEach(e => {
    if (!e) return;
    if (e.subjectType === 'project') bump(e.subjectId, e.at);
    else if (e.subjectType) bump(pidOf.get(e.subjectId), e.at);
    (e.links || []).forEach(x => {
      if (!x) return;
      bump(x.type === 'project' ? x.id : pidOf.get(x.id), e.at);
    });
  });

  return map;
}
const projectLastActiveAt = (pid, act) => {
  const m = act || projectActivityMap();
  return m.get(pid) || 0;
};
/* 新增记录时的智能默认项目：最近活动过的那个。
   结项项目不参与（除非所有项目都结了），免得默认带出一个已经交付完的项目。
   用户显式设了「默认项目」时以那个为准，这里只在没设时兜底。 */
function recentActiveProjectId() {
  const act = projectActivityMap();
  const pickBest = list => list.reduce((best, p) => {
    if (!p || !p.id) return best;
    const t = act.get(p.id) || 0;
    return (!best || t > best.t) ? { id: p.id, t: t } : best;
  }, null);
  const live = (DATA.projects || []).filter(p => p && p.id && p.status !== 'done');
  const hit = pickBest(live) || pickBest(DATA.projects || []);
  return hit ? hit.id : '';
}
/* 最近活动的项目排前面；时间一样时按名称稳定排序，避免每次刷新顺序乱跳 */
function sortProjectsByActivity(list) {
  const act = projectActivityMap();
  return list.slice().sort((a, b) => {
    const d = (act.get(b.id) || 0) - (act.get(a.id) || 0);
    if (d) return d;
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh');
  });
}
/* 相对时间：近的说「几小时前」，一周内说「几天前」，更久直接给日期 */
function fmtAgo(ts) {
  if (!ts) return '—';
  const now = Date.now();
  const diff = now - ts;
  if (diff < 0) return '刚刚';
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  const d = new Date(ts), t = new Date();
  const dayDiff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) -
    new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (dayDiff <= 1) return '昨天';
  if (dayDiff < 7) return dayDiff + ' 天前';
  if (dayDiff < 30) return Math.floor(dayDiff / 7) + ' 周前';
  return fmtDateShort(toKey(d));
}

/* ---- 设备的业务唯一标识是序列号 SN ----
   查找、去重、对账都以 SN 为准；内部 id 仍然保留，因为 SN 录错要能改，
   改完不能让已经挂在它上面的问题、账号、License 断掉。 */
const snKey = sn => String(sn == null ? '' : sn).trim().toUpperCase();
const hashKey = h => String(h == null ? '' : h).replace(/\s+/g, '').toUpperCase();
/* 身份串统一归一化：去空白/分隔符、只留字母数字、大写。
   SN 和 HASH 是两条独立的核对线：设备 SN ↔ 证书 SN、设备 HASH ↔ 证书 HASH，绝不交叉硬比。
   但厂商的试用证书常把机器指纹写进 <serial>，甚至两个字段写法对调，
   所以先按「值」把证书字段归到它真正对应的设备字段上，再比较（见 licIdBucket）。 */
const idBare = v => snKey(v).replace(/[^0-9A-Z]/g, '');
const idSame = (a, b) => { const x = idBare(a), y = idBare(b); return !!x && !!y && x === y; };
/* 机器指纹的典型形状：4 组 4 位十六进制（7F2A-9C04-B8E1-3D6F / 7F2A9C04B8E13D6F）。
   设备档案两个字段都空时，靠它把试用证书里写在 serial 位的指纹认出来 */
const looksFingerprint = v => /^[0-9A-F]{4}(?:[-\s]?[0-9A-F]{4}){3}$/i.test(String(v || '').trim());
const assetBySn = sn => {
  const k = snKey(sn);
  return k ? DATA.assets.find(a => snKey(a.sn) === k) || null : null;
};
/* 重复的 SN：返回值里出现 2 次及以上的序列号 */
function dupSnMap() {
  const seen = {};
  DATA.assets.forEach(a => {
    const k = snKey(a.sn);
    if (k) seen[k] = (seen[k] || 0) + 1;
  });
  const out = {};
  Object.keys(seen).forEach(k => { if (seen[k] > 1) out[k] = seen[k]; });
  return out;
}
const assetLabel = a => a ? ([a.sn, a.model].filter(Boolean).join(' · ') || '未命名设备') : '';

/* ============ 设备实施阶段 ============
   一台设备只属于一个项目（SN 唯一），所以阶段直接挂在设备上，不做 deployments。
   阶段可在登记 / 编辑弹窗里直接选（补录历史设备用），但每一步都要留时间戳与履历，
   否则算不出「卡了多久」，也就谈不上生命周期维护。 */
const stageOf = a => (a && ASSET_STAGE[a.stage] ? a.stage : 'warranty');
const stageRank = a => STAGE_FLOW.indexOf(stageOf(a));
const isStopped = a => stageOf(a) === 'stopped';
/* 当前阶段已经停留多少天 */
function stageDays(a) {
  const base = (a && (a.stageAt || a.arrivedAt)) || '';
  if (!base) return 0;
  return Math.max(0, Math.round((fromKey(todayKey()) - fromKey(base)) / 86400000));
}
/* 卡点判定：ok 未超阈值 / warn 已超 / over 超出一倍以上 / none 不参与 */
function stageAlert(a) {
  const m = ASSET_STAGE[stageOf(a)];
  const d = stageDays(a);
  const th = (m && m.days) || 0;
  if (!th) return { level: 'none', days: d, threshold: 0, over: 0 };
  const over = d - th;
  if (over <= 0) return { level: 'ok', days: d, threshold: th, over: 0 };
  return { level: over > th ? 'over' : 'warn', days: d, threshold: th, over: over };
}
/* 维保状态：未进维保 / 维保中 / 即将到期 / 超保运行 / 已停用 */
function svcState(a) {
  if (isStopped(a)) return { key: 'stopped', label: '已停用', level: 'none', days: 0 };
  if (stageRank(a) < STAGE_FLOW.indexOf('warranty'))
    return { key: 'pre', label: '未进维保', level: 'none', days: 0 };
  if (!a.warrantyEnd) return { key: 'none', label: '无维保期', level: 'warn', days: 0 };
  const d = daysUntil(a.warrantyEnd);
  if (d < 0) return { key: 'over', label: '超保运行', level: 'over', days: -d };
  if (d <= 90) return { key: 'soon', label: '即将到期', level: 'warn', days: d };
  return { key: 'in', label: '维保中', level: 'ok', days: d };
}
/* 老数据里存过「合同维保月数」，这里只作读取兜底：新记录不再有月数，起止日都是明确日期 */
function warrantyEndOf(startAt, months) {
  if (!startAt || !months) return '';
  const d = fromKey(startAt);
  const last = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
  return toKey(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), last)));
}
/* 完成当前阶段所需的信息：写哪个日期字段、推进到哪 */
function stageStep(a) {
  const from = stageOf(a);
  const i = STAGE_FLOW.indexOf(from);
  if (i < 0 || i >= STAGE_FLOW.length - 1) return null;
  const to = STAGE_FLOW[i + 1];
  return { from, to, field: ASSET_STAGE[from].mark, label: STAGE_MARK_LABEL[from], next: ASSET_STAGE[to].label };
}
/* 唯一的阶段推进入口：写时间戳、必要时重算维保、留履历、记事件 */
function advanceStage(a, date, opt) {
  const step = stageStep(a);
  if (!a || !step) return null;
  const d = date || todayKey();
  const fromLabel = ASSET_STAGE[step.from].label;
  if (step.field) a[step.field] = d;
  if (step.from === 'toAccept') {
    /* 维保开始优先：证书里的生效日往往早于验收日，按验收日算会把维保期白送一段。
       到期日不再按合同月数推算；手工没填时，用最新一份授权的有效期兜底 */
    a.warrantyStart = a.warrantyStart || a.acceptedAt || d;
    if (!a.warrantyEnd) {
      const top = licNewestOf(assetLicList(a));
      if (top && top.expireAt) a.warrantyEnd = top.expireAt;
    }
  }
  a.stage = step.to;
  a.stageAt = d;
  a.stageLog = (a.stageLog || []).concat([{
    from: step.from, to: step.to, at: Date.now(), date: d,
    note: (opt && opt.note) || '', by: (opt && opt.by) || ''
  }]);
  logEvent('asset', '「' + (a.model || a.sn) + '」' + step.label.replace('标记', '') + '：' +
    fromLabel + ' → ' + ASSET_STAGE[step.to].label + '（' + fmtCN(d) + '）',
    [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
    { type: 'asset', id: a.id });
  return step;
}
/* 停用 / 恢复关注：显式动作，走过之后不再进任何提醒 */
function stopAsset(a, reason, date, note) {
  if (!a || isStopped(a)) return false;
  const d = date || todayKey();
  a.prevStage = stageOf(a);
  a.stage = 'stopped';
  a.stageAt = d;
  a.stoppedAt = d;
  a.stopReason = reason || 'idle';
  a.stageLog = (a.stageLog || []).concat([{
    from: a.prevStage, to: 'stopped', at: Date.now(), date: d,
    note: [STOP_REASON[a.stopReason], note].filter(Boolean).join(' · '), by: ''
  }]);
  logEvent('asset', '「' + (a.model || a.sn) + '」停止使用：' + (STOP_REASON[a.stopReason] || '停用') +
    (note ? '（' + note + '）' : '') + '，不再进入关注列表',
    [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
    { type: 'asset', id: a.id });
  return true;
}
function resumeAsset(a, date, note) {
  if (!a || !isStopped(a)) return false;
  const back = ASSET_STAGE[a.prevStage] ? a.prevStage : 'warranty';
  a.stage = back;
  a.stageAt = date || todayKey();
  a.stoppedAt = ''; a.stopReason = '';
  a.stageLog = (a.stageLog || []).concat([{
    from: 'stopped', to: back, at: Date.now(), date: a.stageAt,
    note: note || '恢复关注', by: ''
  }]);
  logEvent('asset', '「' + (a.model || a.sn) + '」恢复关注：回到' + ASSET_STAGE[back].label,
    [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
    { type: 'asset', id: a.id });
  return true;
}
/* 需要关注的设备：卡在某一阶段，或超保仍在运行 */
function stageAlerts() {
  const out = [];
  DATA.assets.forEach(a => {
    if (isStopped(a)) return;
    const al = stageAlert(a);
    if (al.level === 'warn' || al.level === 'over') {
      out.push({
        kind: 'stage', id: a.id, asset: a, level: al.level, days: al.days,
        title: (a.model || '设备') + ' 卡在' + ASSET_STAGE[stageOf(a)].label,
        meta: [a.sn, '已 ' + al.days + ' 天', '阈值 ' + al.threshold + ' 天'].filter(Boolean).join(' · '),
        sort: -al.over
      });
    }
    const sv = svcState(a);
    if (sv.key === 'over') {
      out.push({
        kind: 'svc', id: a.id, asset: a, level: 'over', days: sv.days,
        title: (a.model || '设备') + ' 超保运行',
        meta: [a.sn, '超保 ' + sv.days + ' 天', '需决定续保或停用'].filter(Boolean).join(' · '),
        sort: -sv.days
      });
    }
  });
  return out.sort((x, y) => x.sort - y.sort);
}

const assetLicList = a => Array.isArray(a && a.licenses) ? a.licenses : [];
const assetLicCount = a => assetLicList(a).length;
/* License 的一行副标题：解析过就写证书号 / 授权类型 / 授权对象，没解析就退回文件类型 */
function licSubOf(x) {
  const p = x && x.parsed;
  const bits = [];
  if (p) {
    if (p.certId) bits.push('证书 ' + p.certId);
    if (p.licType) bits.push(LIC_TYPE_LABEL[p.licType] || p.licType);
    if (p.customer || p.subject) bits.push(p.customer || p.subject);
  }
  if (x && x.startAt) bits.push(x.startAt + ' 起');
  if (!bits.length) bits.push(LIC_KIND_LABEL[x && x.kind] || '文件');
  return bits.join(' · ');
}
/* 一台设备可以压着多份授权（初次签发、续期、补发）：按证书生效日排，最新的一份说了算；
   没有生效日的退到上传时间，排在后面 */
function licSortDesc(list) {
  return (list || []).slice().sort((a, b) => {
    const pa = (a && a.parsed) || {}, pb = (b && b.parsed) || {};
    const ka = pa.beginAt || (a && a.startAt) || '';
    const kb = pb.beginAt || (b && b.startAt) || '';
    if (ka !== kb) return kb.localeCompare(ka);
    return (Number(b && b.uploadedAt) || 0) - (Number(a && a.uploadedAt) || 0);
  });
}
function licNewestOf(list) {
  const s = licSortDesc(list);
  return s.length ? s[0] : null;
}
function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(v < 10240 ? 1 : 0) + ' KB';
  return (v / 1024 / 1024).toFixed(1) + ' MB';
}

/* 原文件不进入 SQLite；服务端原件写后校验，本机原件按来源保留。 */
const LIC_DB_NAME = 'project_workbench_licenses';
const LIC_STORE = 'files';
const LIC_MAX_BYTES = 10 * 1024 * 1024;
const licMem = {};
let licDbPromise = null;
function licDb() {
  if (licDbPromise) return licDbPromise;
  licDbPromise = new Promise(resolve => {
    let settled = false;
    const done = v => { if (!settled) { settled = true; resolve(v); } };
    if (typeof indexedDB === 'undefined' || !indexedDB) return done(null);
    let req;
    try { req = indexedDB.open(LIC_DB_NAME, 1); } catch (e) { return done(null); }
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(LIC_STORE)) d.createObjectStore(LIC_STORE);
    };
    req.onsuccess = () => done(req.result);
    req.onerror = () => done(null);
    req.onblocked = () => done(null);
    setTimeout(() => done(null), 2500);
  });
  return licDbPromise;
}
function licPut(id, blob) {
  if (DB.mode() === 'server') return FileTransfer.put('license', id, blob).then(() => true);
  return licDb().then(db => {
    if (!db) { licMem[id] = blob; return false; }
    return new Promise(resolve => {
      try {
        const tx = db.transaction(LIC_STORE, 'readwrite');
        tx.objectStore(LIC_STORE).put(blob, id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => { licMem[id] = blob; resolve(false); };
        tx.onabort = () => { licMem[id] = blob; resolve(false); };
      } catch (e) { licMem[id] = blob; resolve(false); }
    });
  });
}
function licGet(id) {
  if (DB.mode() === 'server') return FileTransfer.get('license', id);
  if (licMem[id]) return Promise.resolve(licMem[id]);
  return licDb().then(db => {
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const req = db.transaction(LIC_STORE, 'readonly').objectStore(LIC_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  });
}
function licDrop(id) {
  if (DB.mode() === 'server') return Promise.resolve(true);
  delete licMem[id];
  return licDb().then(db => {
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(LIC_STORE, 'readwrite');
        tx.objectStore(LIC_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  });
}
function licKindOf(name, type) {
  const n = String(name || '').toLowerCase();
  const t = String(type || '').toLowerCase();
  if (/\.(png|jpe?g|gif|webp|bmp)$/.test(n) || /^image\//.test(t)) return 'image';
  if (/\.pdf$/.test(n) || /pdf/.test(t)) return 'pdf';
  if (/\.lic(?:ense)?$/.test(n)) return 'lic';
  if (/\.(cer|crt|pem|key|pfx|p12|txt|xml|zip|rar|7z)$/.test(n)) return 'other';
  return 'file';
}
const LIC_KIND_LABEL = { pdf: 'PDF', image: '图片', lic: '授权文件', other: '证书 / 其他', file: '文件' };

/* ---- 通用交付物：字节放独立 IndexedDB，清单与关联进 SQLite ----
   跟 License 同一套思路：文件本体不进数据库，避免每次保存整库重写；
   可按任意实体（项目 / 设备 / 问题）反查，删除实体后清单仍在，由关联自检提示。 */
const ATT_DB_NAME = 'project_workbench_attachments';
const ATT_STORE = 'files';
const ATT_MAX_BYTES = 20 * 1024 * 1024;
const attMem = {};
let attDbPromise = null;
function attDb() {
  if (attDbPromise) return attDbPromise;
  attDbPromise = new Promise(resolve => {
    let settled = false;
    const done = v => { if (!settled) { settled = true; resolve(v); } };
    if (typeof indexedDB === 'undefined' || !indexedDB) return done(null);
    let req;
    try { req = indexedDB.open(ATT_DB_NAME, 1); } catch (e) { return done(null); }
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(ATT_STORE)) d.createObjectStore(ATT_STORE);
    };
    req.onsuccess = () => done(req.result);
    req.onerror = () => done(null);
    req.onblocked = () => done(null);
    setTimeout(() => done(null), 2500);
  });
  return attDbPromise;
}
function attPut(id, blob) {
  if (DB.mode() === 'server') return FileTransfer.put('attachment', id, blob).then(() => true);
  return attDb().then(db => {
    if (!db) { attMem[id] = blob; return false; }
    return new Promise(resolve => {
      try {
        const tx = db.transaction(ATT_STORE, 'readwrite');
        tx.objectStore(ATT_STORE).put(blob, id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => { attMem[id] = blob; resolve(false); };
        tx.onabort = () => { attMem[id] = blob; resolve(false); };
      } catch (e) { attMem[id] = blob; resolve(false); }
    });
  });
}
function attGet(id) {
  if (DB.mode() === 'server') return FileTransfer.get('attachment', id);
  if (attMem[id]) return Promise.resolve(attMem[id]);
  return attDb().then(db => {
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const req = db.transaction(ATT_STORE, 'readonly').objectStore(ATT_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  });
}
function attDrop(id) {
  if (DB.mode() === 'server') return Promise.resolve(true);
  delete attMem[id];
  return attDb().then(db => {
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(ATT_STORE, 'readwrite');
        tx.objectStore(ATT_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  });
}
const attKindOf = (name, type) => HubLogic.attachKindOf(name, type);
function attachmentsOf(type, id) {
  if (!id) return [];
  return (DATA.attachments || []).filter(a =>
    (a.links || []).some(l => l.type === type && l.id === id)
  ).sort((a, b) => (Number(b.uploadedAt) || 0) - (Number(a.uploadedAt) || 0));
}
/* 上传上下文：把关联一次补齐（设备 → 所属项目，问题 → 项目 + 设备） */
function attContextOf(type, id) {
  if (type === 'project') {
    const p = projectById(id);
    return p ? { type, id, links: [{ type: 'project', id }], label: p.name } : null;
  }
  if (type === 'asset') {
    const a = assetById(id);
    if (!a) return null;
    return { type, id, links: [{ type: 'asset', id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []), label: a.sn || a.model || '' };
  }
  if (type === 'log') {
    const l = DATA.logs.find(x => x.id === id);
    if (!l) return null;
    return { type, id, links: [{ type: 'log', id }]
      .concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
      .concat(l.assetId ? [{ type: 'asset', id: l.assetId }] : []), label: l.title || '' };
  }
  if (type === 'plan') {
    const p = planById(id);
    if (!p) return null;
    return { type, id, links: [{ type: 'plan', id }]
      .concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []), label: mdText(p.title) || '' };
  }
  return null;
}
/* 附件是多对多关联：设备 / 问题 / 安排上传时都会顺手挂一份到所属项目，
   所以项目「交付物」里看到的其实是整个项目的合集。既然合到了一处，
   就得标清楚每个文件是从哪台设备、哪条问题传上来的，否则一堆文件看不出出处。
   越具体的来源排越前（设备 > 问题 > 安排 > 项目本身）。 */
const ATT_SRC_ORDER = { asset: 0, log: 1, plan: 2, account: 3, project: 9 };
function attSourceLink(a, ctxType, ctxId) {
  const links = (a.links || []).filter(l => l && l.id && !(l.type === ctxType && l.id === ctxId));
  if (!links.length) return null;
  const rank = t => (ATT_SRC_ORDER[t] === undefined ? 5 : ATT_SRC_ORDER[t]);
  links.sort((x, y) => rank(x.type) - rank(y.type));
  return links[0];
}
function attRowHtml(a, ctxType, ctxId) {
  const k = ATTACH_KIND[a.kind] || ATTACH_KIND.other;
  const bits = [k.label, fmtBytes(a.size), fmtTime(a.uploadedAt)];
  if (a.demo) bits.push('示例条目');
  /* 只有项目是「聚合视图」—— 设备 / 问题 / 安排上传的都会挂一份到项目，
     所以在项目里要标出处。反过来在设备详情里看文件，标一句「来自所属项目」是废话。 */
  const src = ctxType === 'project' ? attSourceLink(a, ctxType, ctxId) : null;
  const srcName = src ? entityLabel(src.type, src.id, true) : '';
  if (srcName) bits.push('来自 ' + srcName);
  /* 备注直接在文件行上就地编辑，不用先填再上传，也不必另开弹窗 */
  return '<div class="att-row"><span class="att-kind ' + k.cls + '">' + k.label + '</span>' +
    '<div class="att-main"><div class="att-name" title="' + esc(a.name) + '">' + esc(a.name) + '</div>' +
    '<div class="att-meta" title="' + esc(bits.join(' · ')) + '">' + esc(bits.join(' · ')) + '</div></div>' +
    '<input class="att-note-input" type="text" data-att-note-row="' + esc(a.id) + '" maxlength="200" ' +
      'value="' + esc(a.note || '') + '" placeholder="加备注…" title="在这个文件上写备注，回车或移开焦点即保存">' +
    '<div class="att-acts">' +
      '<button class="link-btn" data-action="att-preview" data-id="' + esc(a.id) + '">预览</button>' +
      '<button class="link-btn" data-action="att-download" data-id="' + esc(a.id) + '">下载</button>' +
      '<button class="icon-btn" data-action="att-delete" data-id="' + esc(a.id) + '" title="删除">' + icon('trash') + '</button>' +
    '</div></div>';
}
function attBoxInner(type, id) {
  const list = attachmentsOf(type, id);
  return '<div class="att-bar">' +
      '<label class="lic-upload">' + icon('upload') + '上传交付物' +
        '<input type="file" multiple data-att-upload data-att-type="' + esc(type) + '" data-att-id="' + esc(id) + '" hidden></label>' +
      '<span class="lic-hint">拓扑 / 方案 / 配置备份 / 截图 / 验收材料都可放这里；上传后在文件行上直接写备注；单个不超过 ' +
        fmtBytes(ATT_MAX_BYTES) + (DB.mode() === 'server' ? '，原文件校验后存服务器' : '，文件存本机浏览器') + '，.sqlite 导出只含清单</span>' +
    '</div>' +
    (list.length ? '<div class="att-list">' + list.map(a => attRowHtml(a, type, id)).join('') + '</div>'
      : '<div class="att-empty">还没有交付物。把拓扑、方案、配置备份或验收材料传上来，项目里就能一处找齐。</div>');
}
function attBoxHtml(type, id) {
  return '<div class="att-box" data-att-box data-att-type="' + esc(type) + '" data-att-id="' + esc(id) + '">' +
    attBoxInner(type, id) + '</div>';
}
/* 上传 / 删除后只刷新附件容器和计数，不整页重绘，避免滚动位置跳走 */
function attRefreshUi() {
  document.querySelectorAll('[data-att-box]').forEach(box => {
    const t = box.dataset.attType, id = box.dataset.attId;
    if (!t || !id) return;
    box.innerHTML = attBoxInner(t, id);
  });
  document.querySelectorAll('[data-att-count-type][data-att-count-id]').forEach(el => {
    el.textContent = attachmentsOf(el.dataset.attCountType, el.dataset.attCountId).length;
  });
}
async function handleAttUpload(input) {
  const files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  const ctx = attContextOf(input.dataset.attType || 'project', input.dataset.attId || '');
  if (!ctx) { toast('关联对象已不存在，无法上传'); return; }
  const names = [], uploadedIds = [], failures = [];
  let over = 0;
  let offline = false;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > ATT_MAX_BYTES) { over++; continue; }
    const meta = {
      id: uid(), name: f.name, size: f.size, type: f.type || '',
      kind: attKindOf(f.name, f.type), note: '', uploadedAt: Date.now(),
      demo: false, links: ctx.links.slice()
    };
    try {
      if (!await attPut(meta.id, f)) offline = true;
    } catch (e) { failures.push(f.name + '：' + e.message); continue; }
    DATA.attachments.push(meta);
    uploadedIds.push(meta.id);
    names.push(f.name);
  }
  if (!names.length) {
    toast(failures.length ? '原文件未录入：' + failures.join('；') : over ? '文件超过 ' + fmtBytes(ATT_MAX_BYTES) + '，未上传' : '没有文件被上传');
    return;
  }
  const previousEvents = DATA.events.slice();
  logEvent('attach', '上传交付物 ' + names.length + ' 个：' + names.join('、'), ctx.links,
    { type: ctx.type, id: ctx.id });
  if (!await save() && DB.mode() === 'server') {
    DATA.attachments = DATA.attachments.filter(a => !uploadedIds.includes(a.id));
    DATA.events = previousEvents;
    attRefreshUi();
    toast('原文件已保留，但业务关联提交未确认：' + DB.status.error + '；请核对服务端后再操作');
    return;
  }
  attRefreshUi();
  toast('已上传 ' + names.length + ' 个文件' +
    (over ? '，' + over + ' 个超过 ' + fmtBytes(ATT_MAX_BYTES) + ' 未上传' : '') +
    (offline ? '；浏览器未允许本地存储，刷新后会丢' : '') +
    (failures.length ? '；未录入：' + failures.join('；') : ''));
}
function attBlobOf(id) {
  const meta = (DATA.attachments || []).find(x => x.id === id) || {};
  if (meta.demo) {
    toast('「' + (meta.name || '示例附件') + '」只有清单，没有文件内容；上传自己的文件即可预览');
    return Promise.resolve(null);
  }
  return attGet(id).then(blob => {
    if (blob) return blob;
    toast((DB.mode() === 'server' ? '服务端缺少「' : '本机找不到「') + (meta.name || '该文件') + '」原件；请在数据管理中从保存原件的浏览器补齐');
    return null;
  }).catch(e => { toast(e.message); return null; });
}
function attPreview(id) {
  attBlobOf(id).then(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank');
    if (!w) {
      const a = document.createElement('a');
      a.href = url; a.download = ((DATA.attachments || []).find(x => x.id === id) || {}).name || '附件';
      document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}
function attDownload(id) {
  attBlobOf(id).then(blob => {
    if (!blob) return;
    const meta = (DATA.attachments || []).find(x => x.id === id) || {};
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = meta.name || '附件';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('已下载「' + (meta.name || '附件') + '」');
  });
}
/* 在文件行上就地保存备注：不改文件本体，只改清单上的 note 字段 */
async function attSaveRowNote(id, note) {
  const a = (DATA.attachments || []).find(x => x.id === id);
  if (!a) return;
  note = String(note || '').trim().slice(0, 200);
  if (note === (a.note || '')) return;
  const previous = a.note;
  a.note = note;
  if (!await save()) {
    a.note = previous;
    attRefreshUi();
    toast('备注未保存：' + DB.status.error);
    return;
  }
  toast(note ? '备注已保存' : '备注已清除');
}
async function attDelete(id) {
  const a = (DATA.attachments || []).find(x => x.id === id);
  if (!a) return;
  if (!await askConfirm('删除交付物「' + a.name + '」？\n' + (DB.mode() === 'server' ? '只移除清单与关联，服务端及浏览器原件保留。' : '保存清单成功后删除本机文件，无法恢复。'))) return;
  const previousAttachments = DATA.attachments.slice(), previousEvents = DATA.events.slice();
  DATA.attachments = DATA.attachments.filter(x => x.id !== id);
  const links = (a.links || []).slice();
  logEvent('attach', '删除交付物「' + a.name + '」', links, links[0] || null);
  if (!await save()) {
    DATA.attachments = previousAttachments; DATA.events = previousEvents;
    toast('清单变更未确认，原件保留：' + DB.status.error); return;
  }
  await attDrop(id);
  attRefreshUi();
  toast('已删除「' + a.name + '」');
}
function openAttachModal(type, id) {
  const label = entityLabel(type, id) || '当前对象';
  const html = modalHead('交付物 · ' + esc(label), '拓扑 / 方案 / 配置备份 / 截图 / 验收材料，按关联对象归档') +
    '<div class="modal-body">' + attBoxHtml(type, id) + '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>');
  openModal(html, true);
}

/* 授权类型：容器里 type="try" 这类取值，只做展示，不参与计算 */
const LIC_TYPE_LABEL = {
  try: '试用', trial: '试用', eval: '评估', temp: '临时',
  formal: '正式', normal: '正式', release: '正式', permanent: '永久'
};
/* 解析结果的白名单清洗：只留下面这些短字段，不把 XML 全文塞进数据库 */
function normLicParsed(p) {
  if (!p || typeof p !== 'object') return null;
  const kvList = (arr, n) => Array.isArray(arr) ? arr.slice(0, n)
    .filter(x => x && (typeof x === 'string' || x.label || x.name))
    .map(x => typeof x === 'string' ? x
      : { label: String(x.label || x.name), value: String(x.value || ''),
        enabled: String(x.enabled || ''), end: String(x.end || '') }) : [];
  return {
    fmt: String(p.fmt || ''), cls: String(p.cls || ''),
    certId: String(p.certId || ''), licType: String(p.licType || ''),
    product: String(p.product || ''), productType: String(p.productType || ''),
    productVersion: String(p.productVersion || ''), certVersion: String(p.certVersion || ''),
    typeDesc: String(p.typeDesc || ''),
    mode: String(p.mode || ''), model: String(p.model || ''),
    subject: String(p.subject || ''), customer: String(p.customer || p.subject || ''), serial: String(p.serial || ''),
    serialFrom: p.serialFrom === 'name' ? 'name' : '',
    fingerprint: String(p.fingerprint || '').toUpperCase(),
    fingerprints: Array.isArray(p.fingerprints) ? p.fingerprints.slice(0, 12).filter(Boolean).map(x => String(x).toUpperCase()) : [],
    hashCount: String(p.hashCount || ''),
    beginAt: String(p.beginAt || ''), expireAt: String(p.expireAt || ''),
    seats: kvList(p.seats, 8), details: kvList(p.details, 16), services: kvList(p.services, 16),
    desc: String(p.desc || ''),
    flags: Array.isArray(p.flags) ? p.flags.filter(Boolean).slice(0, 6).map(String) : [],
    sign: p.sign === 'verified' ? 'verified' : 'unknown',
    signBy: String(p.signBy || ''), keyBy: String(p.keyBy || ''), parsedAt: Number(p.parsedAt) || 0
  };
}
/* 设备下拉：rich=true 时把客户/项目/编号/SN/型号塞进 data-*，
   自定义浮层既能按这些关键词搜，也能拆成「客户 / 项目 · 设备」两列显示。
   其它表单继续用普通单行选项，保持原样。 */
/* 关联设备下拉的统一搜索属性：按客户 / 项目 / 编号 / SN / 型号检索。
   所有「关联设备」「涉及设备」选择器都带这三个属性 + assetOptions 的 rich 参数，
   才会在下拉面板里显示客户 / 项目两列并支持关键词过滤。 */
const ASSET_SEARCH_ATTRS = ' data-ui-search="1" data-ui-cols="1"' +
  ' data-ui-cols-label="客户名称|项目 · 设备 SN / 型号"' +
  ' data-ui-search-hint="搜索客户 / 项目 / 编号 / 设备 SN / 型号"';
function assetOptions(sel, allowEmpty, rich, onlyProject) {
  let h = allowEmpty ? '<option value="">不关联设备</option>' : '';
  DATA.projects.forEach(p => {
    /* 表单里选了项目后只列该项目的设备：传 onlyProject 时跳过其它项目，
       避免选了客户 A 的项目却还能挂到客户 B 的设备上 */
    if (onlyProject && p.id !== onlyProject) return;
    const list = assetsOf(p.id);
    if (!list.length) return;
    h += '<optgroup label="' + esc(p.name) + '">' + list.map(a => {
      const label = (a.sn || '无 SN') + ' · ' + (a.model || '未命名设备');
      if (!rich) return '<option value="' + esc(a.id) + '"' + (a.id === sel ? ' selected' : '') + '>' +
        esc(label) + '</option>';
      const cust = assetCompanyOf(a) || (p.client && p.client.company) || '';
      const search = [cust, p.name, p.code, a.sn, a.model, a.brand, a.platform, a.customer, a.ip]
        .filter(Boolean).join(' ').toLowerCase();
      return '<option value="' + esc(a.id) + '"' + (a.id === sel ? ' selected' : '') +
        ' data-cust="' + esc(cust) + '" data-name="' + esc(p.name || '') + '"' +
        ' data-code="' + esc(p.code || '') + '"' +
        /* 设备 SN / 型号单独占一行，不再和项目名、编号挤在一起被省略号截断 */
        ' data-sn="' + esc(label) + '"' +
        ' data-search="' + esc(search) + '">' + esc(label) + '</option>';
    }).join('') + '</optgroup>';
  });
  return h;
}
/* 项目 → 关联设备 联动：所有「关联项目/所属项目 + 关联设备/涉及设备」成对出现的表单
   （账号、知识、外部支持单、问题待办）都走这里。项目一改就重建设备下拉，
   只保留所选项目的设备；原选设备若不属于新项目就清空，避免跨项目脏关联。 */
function syncFormAssetOptions(projSel) {
  const form = projSel && projSel.closest('form');
  if (!form) return;
  const assetSel = form.querySelector('select[name="assetId"]');
  if (!assetSel) return;
  const pid = projSel.value || '';
  const prev = assetSel.value;
  const rich = assetSel.hasAttribute('data-ui-search');
  assetSel.innerHTML = assetOptions(prev, true, rich, pid);
  /* 选中的设备不在新项目里 → 清空，让「不关联设备」成为默认 */
  if (prev && !Array.prototype.some.call(assetSel.options, o => o.value === prev)) assetSel.value = '';
  uiSyncSelect(assetSel);
}
/* ---- 统一到期模型：设备保修 / License 授权 / 账号有效期 ----
   三类到期收敛成一张表，概览、资产台账、侧栏红点都读这一份，
   不再各写一套判断。日期统一用 YYYY-MM-DD 字符串比较。 */
const EXPIRY_URGENT_DAYS = 30;   // 30 天内到期 → 红色，要动手
const EXPIRY_SOON_DAYS = 90;     // 90 天内到期 → 蓝色，先排期
const EXPIRY_KIND = {
  warranty: { label: '保修', full: '设备保修', ico: 'box', cls: 'ek-warranty' },
  license: { label: '授权', full: 'License 授权', ico: 'clipboard', cls: 'ek-license' },
  account: { label: '账号', full: '账号有效期', ico: 'key', cls: 'ek-account' }
};
const EXPIRY_LEVEL = {
  expired: { label: '已到期', tag: 'tag-red', rank: 0 },
  urgent: { label: '30 天内', tag: 'tag-orange', rank: 1 },
  soon: { label: '90 天内', tag: 'tag-blue', rank: 2 },
  /* 90 天以上不主动提醒，但搜索、导出时仍要能显示，所以级别表里留一项 */
  ok: { label: '90 天以上', tag: 'tag-gray', rank: 3 }
};
function daysUntil(key) {
  if (!key) return null;
  return Math.round((fromKey(key) - fromKey(todayKey())) / 86400000);
}
function expiryLevelOf(key) {
  const n = daysUntil(key);
  if (n === null) return 'ok';
  if (n < 0) return 'expired';
  if (n <= EXPIRY_URGENT_DAYS) return 'urgent';
  if (n <= EXPIRY_SOON_DAYS) return 'soon';
  return 'ok';
}
function expiryLabel(x) {
  if (x.days === null || x.days === undefined) return '';
  if (x.days < 0) return '已过期 ' + Math.abs(x.days) + ' 天';
  if (x.days === 0) return '今天到期';
  return '还剩 ' + x.days + ' 天';
}
/* 全量到期项。默认只返回已到期 + 90 天内；opt.all 取全部（含正常的） */
function expiryItems(opt) {
  opt = opt || {};
  const out = [];
  DATA.assets.forEach(a => {
    if (isStopped(a)) return;      // 报废设备不再提醒续期
    const proj = projectById(a.projectId);
    const base = {
      assetId: a.id, licId: '',
      projectId: a.projectId,
      projectName: proj ? proj.name : '',
      projectColor: proj ? proj.color : '#b9c2d0',
      subject: a.sn || a.model || '未命名设备',
      devModel: a.model || '设备'
    };
    if (a.warrantyEnd) out.push(Object.assign({}, base, {
      key: 'w:' + a.id, kind: 'warranty', date: a.warrantyEnd,
      title: a.model || '未命名设备',
      sub: [a.assetNo, a.brand, a.category].filter(Boolean).join(' · '),
      target: { type: 'asset', id: a.id }
    }));
    /* 一台设备压着多份授权时，只提醒「当前有效」的那份：
       续期后旧证书的到期日已经没意义，留在清单里只会刷一堆假过期 */
    const topLic = licNewestOf(assetLicList(a));
    if (topLic && topLic.expireAt) {
      out.push(Object.assign({}, base, {
        key: 'l:' + a.id + ':' + topLic.id, kind: 'license', date: topLic.expireAt,
        licId: topLic.id, title: topLic.name, sub: licSubOf(topLic),
        target: { type: 'asset', id: a.id }
      }));
    }
  });
  DATA.accounts.forEach(c => {
    if (!c.expireDate || c.status === 'disabled') return;
    const proj = projectById(c.projectId);
    out.push({
      key: 'a:' + c.id, kind: 'account', date: c.expireDate,
      assetId: c.assetId || '', licId: '',
      projectId: c.projectId,
      projectName: proj ? proj.name : '',
      projectColor: proj ? proj.color : '#b9c2d0',
      subject: c.username || '未填账号',
      title: c.platform || '未命名平台',
      sub: [c.accountType, c.role].filter(Boolean).join(' · '),
      target: { type: 'account', id: c.id }
    });
  });
  out.forEach(x => { x.days = daysUntil(x.date); x.level = expiryLevelOf(x.date); });
  const list = opt.all ? out : out.filter(x => x.level !== 'ok');
  // 到期日越早越靠前：过的最久的在最上面
  const rankOf = x => (EXPIRY_LEVEL[x.level] || { rank: 9 }).rank;
  return list.sort((x, y) => x.date.localeCompare(y.date) || rankOf(x) - rankOf(y));
}
function expiryStats(list) {
  const s = { expired: 0, urgent: 0, soon: 0, total: list.length };
  list.forEach(x => { if (s[x.level] != null) s[x.level] += 1; });
  return s;
}
/* 侧栏红点：按「台/个」去重统计必须动手的对象——
   实施卡点、超保运行、已到期、30 天内到期，同一台设备只算一次 */
function assetActionCount() {
  const ids = {};
  let n = 0;
  stageAlerts().forEach(x => {
    const k = 'asset:' + x.id;
    if (ids[k]) return;
    ids[k] = 1; n++;
  });
  expiryItems().forEach(x => {
    if (x.level !== 'expired' && x.level !== 'urgent') return;
    const k = x.target.type + ':' + x.target.id;
    if (ids[k]) return;
    ids[k] = 1; n++;
  });
  return n;
}
/* 概览面板的「全部」数字：卡点 + 到期，按设备去重 */
function attentionTotal() {
  const ids = {};
  let n = 0;
  stageAlerts().forEach(x => { const k = 'a:' + x.id; if (!ids[k]) { ids[k] = 1; n++; } });
  expiryItems().forEach(x => { const k = 'a:' + x.target.id; if (!ids[k]) { ids[k] = 1; n++; } });
  return n;
}
/* 概览「待处理设备」：卡点、超保排前面，再接到期类 */
function attentionItems() {
  const out = [];
  const seen = {};
  /* 优先：实施卡点与超保运行——这两类是「设备本身走不动了」，比日期类更该先看 */
  stageAlerts().forEach(x => {
    if (x.kind === 'stage') {
      out.push({
        key: 's:' + x.id, kind: 'asset', action: 'advance', btnText: (stageStep(x.asset) || {}).label || '推进',
        target: { type: 'asset', id: x.id },
        date: todayKey(), level: x.level,
        title: x.title, meta: x.meta,
        tag: x.level === 'over' ? 'tag-red' : 'tag-orange',
        tagText: x.level === 'over' ? '严重超期' : '已超期'
      });
      seen[x.id] = 1;
      return;
    }
    out.push({
      key: 'v:' + x.id, kind: 'asset', action: 'stop', btnText: '停用',
      target: { type: 'asset', id: x.id },
      date: todayKey(), level: 'over',
      title: x.title, meta: x.meta,
      tag: 'tag-red', tagText: '超保运行'
    });
    seen[x.id] = 1;
  });
  expiryItems().forEach(x => {
    if (x.target.type === 'asset' && seen[x.target.id]) return;
    out.push({
      key: x.key, kind: x.kind, action: 'renew', btnText: '续期',
      target: x.target, date: x.date, days: x.days, level: x.level,
      title: x.title + (x.level === 'expired' ? ' 已到期' : ' 即将到期'),
      meta: [x.subject, EXPIRY_KIND[x.kind].full, x.date, expiryLabel(x)].filter(Boolean).join(' · '),
      tag: EXPIRY_LEVEL[x.level].tag, tagText: EXPIRY_LEVEL[x.level].label
    });
  });
  return out.slice(0, 8);
}

/* ============ 统一下拉：把原生 select 的弹出层换成应用内浮层 ============
   原生下拉由操作系统绘制：蓝色高亮、宽度跟着最长选项跑、不能搜索，和这套界面完全不搭。
   这里保留 <select> 只当「值容器」——表单提交、required 校验、已有的 change 监听一律不动，
   只把它视觉隐藏；选项用挂在 body 上的浮层画，避免被弹窗的滚动容器裁掉。 */
let uiSelOpen = null;
let uiSelActive = -1;
const uiNorm = s => String(s == null ? '' : s).toLowerCase().replace(/[\s·・.。,，、()（）\-—_\/]/g, '');
const uiSkipSelect = sel => sel.multiple || Number(sel.getAttribute('size') || 0) > 1 || sel.hasAttribute('data-ui-native');
/* 事件直接派发到 document 时 e.target 不是元素，别让 closest 把监听器打断 */
const uiClosest = (t, q) => t && t.nodeType === 1 && t.closest ? t.closest(q) : null;

function uiPanel() {
  let p = document.getElementById('uiSelectPanel');
  if (p) return p;
  p = document.createElement('div');
  p.id = 'uiSelectPanel';
  p.className = 'ui-select-panel';
  p.hidden = true;
  p.innerHTML =
    '<div class="ui-select-cols" id="uiSelectCols" hidden><span id="uiSelectCol1">客户名称</span><span id="uiSelectCol2">项目名称 · 项目编号</span></div>' +
    '<div class="ui-select-search-wrap" id="uiSelectSearchWrap">' + icon('search') +
      '<input type="search" id="uiSelectSearch" class="ui-select-search" placeholder="搜索…" autocomplete="off" spellcheck="false"></div>' +
    '<div class="ui-select-list" id="uiSelectList" role="listbox"></div>' +
    '<div class="ui-select-foot"><span>↑↓ 移动　Enter 选择　Esc 关闭</span><span id="uiSelectCount"></span></div>';
  document.body.appendChild(p);
  p.addEventListener('click', e => {
    const opt = e.target.closest('.ui-select-opt');
    if (opt && !opt.disabled) uiChoose(opt.dataset.val);
  });
  p.addEventListener('mousemove', e => {
    const opt = e.target.closest('.ui-select-opt');
    if (!opt || opt.disabled) return;
    const i = uiVisibleOpts().indexOf(opt);
    if (i >= 0) uiSetActive(i);
  });
  p.querySelector('#uiSelectSearch').addEventListener('input', e => uiRenderOpts(e.target.value));
  p.addEventListener('keydown', uiSelKeydown);
  return p;
}
function uiVisibleOpts() {
  return Array.prototype.slice.call(document.querySelectorAll('#uiSelectList .ui-select-opt:not([disabled])'));
}
function uiTriggerOf(sel) {
  const w = sel && sel.parentElement;
  return w && w.classList.contains('ui-select') ? w.querySelector('[data-ui-trigger]') : null;
}
function uiLabelOf(sel) {
  const o = sel.options[sel.selectedIndex];
  return (o ? o.textContent : '').trim() || '请选择';
}
function uiSyncSelect(sel) {
  const btn = uiTriggerOf(sel);
  if (!btn) return;
  const span = btn.querySelector('.ui-select-text');
  const text = uiLabelOf(sel);
  if (span && span.textContent !== text) span.textContent = text;
  btn.classList.toggle('is-empty', !sel.value);
  btn.setAttribute('aria-expanded', uiSelOpen === sel ? 'true' : 'false');
}
function uiSyncAll() {
  document.querySelectorAll('select[data-ui-enhanced="1"]').forEach(uiSyncSelect);
}
function enhanceUiSelect(sel) {
  if (sel.dataset.uiEnhanced) return;
  sel.dataset.uiEnhanced = uiSkipSelect(sel) ? 'skip' : '1';
  if (sel.dataset.uiEnhanced !== '1') return;
  const compact = /period-select|cell-select|review-select/.test(sel.className || '');
  const locked = sel.disabled;   // 例如「已复核确认」锁住的复核下拉：显示结论，但不给弹出选项
  const wrap = document.createElement('div');
  wrap.className = 'ui-select' + (compact ? ' ui-select-compact' : '') + (locked ? ' is-locked' : '');
  /* title 会被浮动提示接管、迁移成 data-tip，这里两个都取，重绘后提示不丢 */
  if (locked) wrap.title = sel.getAttribute('title') || sel.getAttribute('data-tip') || '';
  /* 工具栏 / 快记条里的下拉是行内尺寸，不能像表单字段那样撑满整行 */
  wrap.dataset.uiName = sel.getAttribute('name') || '';
  wrap.dataset.uiKind = sel.classList.contains('filter-select') ? 'filter'
    : compact ? 'compact'
    : sel.closest('.inbox-form') ? 'inbox' : 'field';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ui-select-btn' + (sel.className ? ' ' + sel.className : '') + (locked ? ' is-locked' : '');
  btn.setAttribute('data-ui-trigger', '');
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.innerHTML = '<span class="ui-select-text"></span>' +
    (locked ? '<span class="ui-select-lock">' + icon('lock') + '</span>' :
      '<svg class="ui-select-caret" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>');
  if (locked) btn.disabled = true;
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  wrap.appendChild(btn);
  sel.classList.add('ui-select-native');
  sel.tabIndex = -1;                 // 键盘焦点交给可见按钮，别落进隐身 select
  uiSyncSelect(sel);
}
function enhanceUiSelects() {
  document.querySelectorAll('select:not([data-ui-enhanced])').forEach(enhanceUiSelect);
}
function uiSearchable(sel) {
  return sel.dataset.uiSearch === '1' || sel.getAttribute('name') === 'projectId' ||
    sel.hasAttribute('data-person-select') || sel.options.length >= 8;
}
function uiPlace(p, btn) {
  const r = btn.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(Math.max(r.width, p.classList.contains('has-search') ? 340 : 200), Math.max(240, vw - 16));
  const below = vh - r.bottom - 10;
  const above = r.top - 10;
  p.style.width = w + 'px';
  p.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
  p.style.maxHeight = Math.max(160, Math.min(360, Math.max(below, above))) + 'px';
  const h = p.offsetHeight;
  const useBelow = below >= Math.min(h, 260) || below >= above;
  const rawTop = useBelow ? r.bottom + 6 : r.top - h - 6;
  p.style.top = Math.max(8, Math.min(rawTop, vh - h - 8)) + 'px';   // 触发器滚出视口时也别把浮层带出去
  p.querySelector('#uiSelectList').style.maxHeight =
    Math.max(110, Math.min(280, (useBelow ? below : above) - 78)) + 'px';
}
function uiOpenSelect(sel) {
  const btn = uiTriggerOf(sel);
  if (!btn || sel.disabled) return;
  if (uiSelOpen === sel) { uiCloseSelect(true); return; }
  uiCloseSelect();
  uiSelOpen = sel;
  uiSelActive = -1;
  const p = uiPanel();
  const searchable = uiSearchable(sel);
  const isProj = sel.getAttribute('name') === 'projectId';
  const richCols = isProj || sel.dataset.uiCols === '1';
  p.classList.toggle('has-search', searchable);
  p.querySelector('#uiSelectCols').hidden = !richCols;
  if (richCols && sel.dataset.uiColsLabel) {
    const labels = String(sel.dataset.uiColsLabel).split('|');
    p.querySelector('#uiSelectCol1').textContent = labels[0] || '客户名称';
    p.querySelector('#uiSelectCol2').textContent = labels[1] || '项目名称 · 项目编号';
  } else {
    p.querySelector('#uiSelectCol1').textContent = '客户名称';
    p.querySelector('#uiSelectCol2').textContent = '项目名称 · 项目编号';
  }
  const input = p.querySelector('#uiSelectSearch');
  input.value = '';
  input.placeholder = sel.dataset.uiSearchHint || (isProj ? '搜索客户名称 / 项目名称 / 项目编号' :
    (sel.hasAttribute('data-person-select') ? '搜索姓名 / 工号 / 部门' : '输入关键字快速查找'));
  uiRenderOpts('');
  p.hidden = false;
  uiSyncSelect(sel);
  btn.classList.add('is-open');
  uiPlace(p, btn);
  if (searchable) input.focus(); else btn.focus();
}
function uiRenderOpts(q) {
  const sel = uiSelOpen;
  if (!sel) return;
  const p = uiPanel();
  const tokens = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).map(uiNorm).filter(Boolean);
  const opts = Array.prototype.slice.call(sel.options).filter(o => {
    if (!tokens.length) return true;
    const hay = uiNorm(o.dataset.search || [o.textContent, o.dataset.cust, o.dataset.name, o.dataset.code, o.value].join(' '));
    return tokens.every(t => hay.indexOf(t) >= 0);
  });
  uiSelActive = -1;
  p.querySelector('#uiSelectList').innerHTML = opts.length ? opts.map(o => {
    const rich = !!(o.dataset.cust || o.dataset.name || o.dataset.code);
    const cls = 'ui-select-opt' + (o.value === sel.value ? ' is-selected' : '') + (o.disabled ? ' is-disabled' : '');
    return '<button type="button" role="option" class="' + cls + '" data-val="' + esc(o.value) + '"' +
      (o.disabled ? ' disabled' : '') + ' aria-selected="' + (o.value === sel.value) + '">' +
      (rich
        ? '<span class="ui-opt-line"><b>' + esc(o.dataset.cust || '未填客户') + '</b></span>' +
          '<span class="ui-opt-sub">' + esc(o.dataset.name || '') +
            (o.dataset.code ? '<i>·</i><code>' + esc(o.dataset.code) + '</code>' : '') + '</span>' +
          /* 设备 SN · 型号独占一行，完整可见（项目下拉没有 data-sn，不受影响） */
          (o.dataset.sn ? '<span class="ui-opt-sn">' + esc(o.dataset.sn) + '</span>' : '')
        : '<span class="ui-opt-line">' + esc(o.textContent.trim() || '请选择') + '</span>') +
      '<span class="ui-opt-check">' + icon('check') + '</span></button>';
  }).join('') : '<div class="ui-select-empty">没有匹配项，换个关键字试试</div>';
  p.querySelector('#uiSelectCount').textContent = opts.length + ' 项';
  const active = p.querySelector('.ui-select-opt.is-selected:not([disabled])');
  if (active) uiSetActive(uiVisibleOpts().indexOf(active));
}
function uiSetActive(i) {
  const items = uiVisibleOpts();
  if (!items.length || i < 0) return;
  uiSelActive = Math.max(0, Math.min(items.length - 1, i));
  items.forEach((x, j) => x.classList.toggle('is-active', j === uiSelActive));
  items[uiSelActive].scrollIntoView({ block: 'nearest' });
}
function uiChoose(val) {
  const sel = uiSelOpen;
  if (!sel || sel.disabled) return;
  const o = Array.prototype.slice.call(sel.options).find(x => x.value === val);
  if (!o || o.disabled) return;
  sel.value = val;
  sel.dispatchEvent(new Event('change', { bubbles: true }));  // 原有 change 逻辑照常触发
  uiSyncSelect(sel);
  uiCloseSelect(true);
}
function uiCloseSelect(keepFocus) {
  const p = document.getElementById('uiSelectPanel');
  if (p) p.hidden = true;
  const sel = uiSelOpen;
  uiSelOpen = null; uiSelActive = -1;
  if (sel) {
    const btn = uiTriggerOf(sel);
    if (btn) {
      btn.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
      if (keepFocus && document.contains(btn)) btn.focus();
    }
  }
}
function uiSelKeydown(e) {
  if (!uiSelOpen) return;
  const cf = document.getElementById('confirmLayer');
  if (cf && !cf.hidden) return;                 // 确认框优先
  if (e.key === 'Escape' || e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
    e.stopImmediatePropagation();               // 别让业务层把弹窗一起关掉
  }
  if (e.key === 'Escape') { e.preventDefault(); uiCloseSelect(true); return; }
  if (e.key === 'Tab') { uiCloseSelect(); return; }
  const items = uiVisibleOpts();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!items.length) return;
    const cur = items.findIndex(x => x.classList.contains('is-active'));
    uiSetActive(e.key === 'ArrowDown' ? (cur + 1) % items.length : (cur <= 0 ? items.length - 1 : cur - 1));
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const cur = items.find(x => x.classList.contains('is-active'));
    if (cur) uiChoose(cur.dataset.val);
  }
}
/* 点触发器开合、点其它地方收起；这个监听在最外层，早于业务事件委托 */
document.addEventListener('click', e => {
  if (uiClosest(e.target, '#toast')) { hideToast(); return; }   // 点提示本身可以提前收起
  if (uiClosest(e.target, '#uiSelectPanel')) return;
  const btn = uiClosest(e.target, '[data-ui-trigger]');
  if (btn) {
    const sel = btn.parentElement.querySelector('select');
    if (sel) uiOpenSelect(sel);
    return;
  }
  if (uiSelOpen) uiCloseSelect();
});
document.addEventListener('keydown', e => {
  if (uiSelOpen) {
    if (!uiClosest(e.target, '#uiSelectPanel')) uiSelKeydown(e);
    return;
  }
  /* 焦点在触发器上时，上下方向键也能展开（Enter / 空格由按钮原生行为负责） */
  const btn = uiClosest(e.target, '[data-ui-trigger]');
  if (btn && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const sel = btn.parentElement.querySelector('select');
    if (sel) uiOpenSelect(sel);
  }
});
/* 焦点进入搜索框就展开候选，键盘 / Tab 进来也一样 */
document.addEventListener('focusin', e => {
  const t = e.target;
  if (!t || !t.closest) return;
  const p = t.closest('[data-proj-search]');
  if (p) openProjMenu(p.closest('[data-proj-picker]'), true);
  const s2 = t.closest('[data-person-search]');
  if (s2) openPersonMenu(s2.closest('[data-person-picker]'), true);
});
document.addEventListener('change', () => { setTimeout(uiSyncAll, 0); });
window.addEventListener('resize', () => {
  if (uiSelOpen) uiCloseSelect();
  if (document.getElementById('weekTableWrap')) syncTablePan();  // 窗口变宽变窄，可拖动提示跟着重算
});
window.addEventListener('scroll', e => {
  if (!uiSelOpen || uiClosest(e.target, '#uiSelectPanel')) return;  // 列表自身滚动不要重定位
  const btn = uiTriggerOf(uiSelOpen);
  if (btn && document.contains(btn)) uiPlace(uiPanel(), btn);
  else uiCloseSelect();
}, true);
/* 页面到处都是 innerHTML 重绘：新出现的 select 立刻接管，程序改值时同步按钮文字 */
if (typeof MutationObserver !== 'undefined') {
  new MutationObserver(() => {
    enhanceUiSelects();
    uiSyncAll();
    if (uiSelOpen && !document.contains(uiSelOpen)) uiCloseSelect();
  }).observe(document.body, { childList: true, subtree: true });
}

/* ============ 通用 UI ============ */
/* 轻提示：白卡片 + 类型图标 + 倒计时细条。type 不传就按文案猜（失败/请先… 走提醒色），
 * 绝大多数调用只传一句话，不用改调用点。 */
const TOAST_TTL = 2800;
const TOAST_WARN_RE = /失败|错误|异常|无法|不能|请先|不足|不可|已过期|冲突|重复|未通过|没有/;
let toastTimer = null, toastOutTimer = null;
function hideToast() {
  const t = document.getElementById('toast');
  if (!t || t.hidden) return;
  clearTimeout(toastTimer); clearTimeout(toastOutTimer);
  t.classList.remove('is-in');
  t.classList.add('is-out');
  toastOutTimer = setTimeout(() => {
    t.hidden = true;
    t.classList.remove('is-out');
  }, 200);
}
function toast(msg, type) {
  const t = document.getElementById('toast');
  if (!t) return;
  const kind = type || (TOAST_WARN_RE.test(String(msg || '')) ? 'warn' : 'ok');
  t.className = 'toast is-' + kind;
  t.style.setProperty('--toast-ms', TOAST_TTL + 'ms');
  t.innerHTML = '<span class="toast-ico">' + icon(kind === 'warn' ? 'alert' : (kind === 'info' ? 'info' : 'check')) + '</span>' +
    '<span class="toast-msg">' + esc(msg) + '</span>' +
    '<i class="toast-bar"></i>';
  t.hidden = false;
  clearTimeout(toastTimer); clearTimeout(toastOutTimer);
  t.classList.remove('is-in', 'is-out');
  void t.offsetWidth;                 // 重启动画：先回流再加类
  t.classList.add('is-in');
  toastTimer = setTimeout(hideToast, TOAST_TTL);
}
function commit(msg) { save(); render(); if (msg) toast(msg); }
/* 弹窗一律按最宽档（880px）打开：用户要的「放大后的页面」就是这一档。
   560px 小页面与 720px 中档都不再作为默认，所有弹窗统一走 xl。 */
const modalSizeCls = () => ' modal-xl';
function openModal(html, wide) {
  const m = document.getElementById('modal');
  /* 整窗重开（例如提交跟进后刷新详情）时，旧弹窗的内容已经落库，
     必须先把它的暂存草稿清掉，否则 modalAfterOpen 会把上一次的输入又填回新表单。 */
  clearTimeout(draftTimer);
  draftDrop(modalDraftKey(m));
  modalFrames = [];                 // 重新开一个弹窗：之前的层级作废，别留着被 pop 出来
  licRejects = [];                  // 拒收提示只属于本次上传，重开弹窗就清掉
  m.className = 'modal' + modalSizeCls(wide);
  m.innerHTML = html;
  document.getElementById('modalLayer').hidden = false;
  enhanceUiSelects();
  markdownMount(m);                 // 处置类文本框升级成 Markdown 编辑器
  modalAfterOpen(m);
}
/* 在现有弹窗之上再叠一层（授权详情就是这样盖在设备表单/抽屉上的） */
function openModalAbove(html, wide) {
  modalPush();
  const m = document.getElementById('modal');
  m.className = 'modal' + modalSizeCls(wide);
  m.innerHTML = html;
  document.getElementById('modalLayer').hidden = false;
  enhanceUiSelects();
  markdownMount(m);
  modalAfterOpen(m);
}
function markdownMount(root) {
  if (typeof MD === 'undefined' || !MD || !MD.enhance) return;
  try { MD.enhance(root); } catch (e) { console.warn('Markdown 编辑器挂载失败', e); }
}
/* 已填内容的 Markdown 字段默认进「预览（只读）」：先看渲染排版，要改再点「编辑」。
 * 只对标记了 data-md-preview-first 的字段生效（编辑安排的工作内容、工作反馈的现场情况 / 卡点说明）。
 * 必须在 markdownMount + 草稿恢复之后调用，否则预览会用旧值、草稿填回后还是编辑态。 */
function markdownPreviewFilled(root) {
  if (typeof MD === 'undefined' || !MD || !MD.setMode || !root) return;
  try {
    (root.querySelectorAll ? root.querySelectorAll('textarea[data-md][data-md-preview-first]') : []).forEach(ta => {
      if (String(ta.value || '').trim()) MD.setMode(ta, true);
    });
  } catch (e) { /* 预览失败就保持编辑态，不拦录入 */ }
}

/* ============ 弹窗：防误关 + 输入暂存 ============
 * 长文本弹窗最烦的是「手一抖点到遮罩，写的东西全没了」。这里分两层兜：
 * ① 关之前先看有没有改过，改过就问一句，而不是直接关；
 * ② 输到一半的内容自动存到本机（localStorage，留 3 天），同一个弹窗再打开自动带出来。
 * 只存「改过的字段」，且体积超上限（图多的 base64）就不存 —— 宁可没草稿，也不要把存储写满。
 * 密码框既不参与判断，也绝不落盘。 */
const DRAFT_PREFIX = 'wbModalDraft:';
const DRAFT_TTL = 3 * 24 * 3600 * 1000;
const DRAFT_MAX_CHARS = 900 * 1024;
let modalBase = null;          // 打开那一刻各字段的值，用来判断「改没改」
let draftTimer = 0;
let draftTrimAt = 0;

function modalFieldEls(m) {
  if (!m) return [];
  /* data-no-draft：纯界面控件（关联列表筛选框、项目 / 人员搜索框、快速加人输入框），
     不算内容、也不参与脏值/草稿比对；否则上次搜的关键词会被当成没保存的内容回填。
   * 草稿按「字段位置 + 签名」比对，这类控件必须在两端一致地排除，否则后面所有字段会错位。 */
  return Array.prototype.slice.call(m.querySelectorAll('input, textarea, select')).filter(el =>
    !el.hasAttribute('data-no-draft') &&
    /* 只读展示框（如验收报告的 Markdown 源码）用户改不了，填值只是展示，不算「没保存的内容」 */
    !el.readOnly &&
    el.type !== 'file' && el.type !== 'password' && el.type !== 'submit' &&
    el.type !== 'button' && el.type !== 'reset');
}
function modalFieldSig(el) {
  const t = el.type || el.tagName.toLowerCase();
  return (el.name || el.id || '?') + '|' + t + ((t === 'radio' || t === 'checkbox') ? '|' + el.value : '');
}
function modalFieldVal(el) {
  const t = el.type || '';
  return (t === 'checkbox' || t === 'radio') ? (el.checked ? '1' : '0') : String(el.value == null ? '' : el.value);
}
function modalSetBase() {
  modalBase = modalFieldEls(document.getElementById('modal')).map(el => ({ sig: modalFieldSig(el), val: modalFieldVal(el) }));
}
/* 改过的字段：按「位置 + 字段签名」比对，弹窗里动态增删字段也不至于全错位 */
function modalChanges() {
  const m = document.getElementById('modal');
  if (!m || !modalBase) return [];
  const out = [];
  modalFieldEls(m).forEach((el, i) => {
    if (el.disabled) return;                    // 锁住的字段变不了，别拿它当脏数据
    const b = modalBase[i];
    const sig = modalFieldSig(el), val = modalFieldVal(el);
    if (b && b.sig === sig && b.val === val) return;
    out.push({ el: el, sig: sig, val: val });
  });
  return out;
}
function modalDirty() { return modalChanges().length > 0; }
/* 草稿用「表单 id + 记录 id + 标题」做键：同一个对象再打开能对上，换个对象不会串 */
function modalDraftKey(m) {
  if (!m) return '';
  const form = m.querySelector('form[id]');
  const hid = form && form.querySelector('input[name="id"], input[name="logId"], input[name="ticketId"], input[name="projectId"]');
  const pf = m.querySelector('[data-pf]');
  const rid = (form && (form.dataset.rid || form.dataset.editId)) || (pf && pf.dataset.pf) || (hid && hid.value) || '';
  const title = ((m.querySelector('.modal-title') || {}).textContent || '').trim().slice(0, 60);
  /* 表单里有 name="id" 的隐藏字段时，form.id 会被这个同名字段遮蔽成一个 input 元素，
     所以这里必须读属性本身，否则草稿键会变成「[object HTMLInputElement]|…」。 */
  const fid = form ? (form.getAttribute('id') || 'plain') : 'plain';
  return fid + '|' + rid + '|' + title;
}
function draftLoad(key) {
  try { const raw = localStorage.getItem(DRAFT_PREFIX + key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function draftDrop(key) {
  if (!key) return;
  try { localStorage.removeItem(DRAFT_PREFIX + key); } catch (e) { /* 存不了就算了，不影响主流程 */ }
}
/* 最多留 20 份，攒太多就按时间把最旧的删掉 */
function draftTrim() {
  const now = Date.now();
  if (now - draftTrimAt < 20000) return;
  draftTrimAt = now;
  try {
    const list = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf(DRAFT_PREFIX) !== 0) continue;
      let t = 0;
      try { t = (JSON.parse(localStorage.getItem(k)) || {}).t || 0; } catch (e) { t = 0; }
      if (!t || now - t > DRAFT_TTL) { localStorage.removeItem(k); i--; continue; }
      list.push({ k: k, t: t });
    }
    if (list.length > 20) {
      list.sort((a, b) => a.t - b.t).slice(0, list.length - 20).forEach(x => localStorage.removeItem(x.k));
    }
  } catch (e) { /* 隐私模式禁用存储：静默跳过 */ }
}
function draftSaveNow() {
  const m = document.getElementById('modal');
  if (!m || !modalBase) return;
  const key = modalDraftKey(m);
  if (!key) return;
  const ch = modalChanges();
  if (!ch.length) { draftDrop(key); return; }
  const payload = {
    t: Date.now(),
    title: ((m.querySelector('.modal-title') || {}).textContent || '').trim().slice(0, 60),
    fields: ch.map(c => ({ s: c.sig, v: c.val }))
  };
  const raw = JSON.stringify(payload);
  if (raw.length > DRAFT_MAX_CHARS) return;     // 图太多，别硬塞进 localStorage
  try { localStorage.setItem(DRAFT_PREFIX + key, raw); } catch (e) { return; }
  draftTrim();
}
/* 有新草稿就填回去，返回写入时间；没恢复就返回 0 */
function draftRestore(m) {
  const key = modalDraftKey(m);
  if (!key) return 0;
  const d = draftLoad(key);
  if (!d || !Array.isArray(d.fields) || !d.fields.length) return 0;
  if (Date.now() - (d.t || 0) > DRAFT_TTL) { draftDrop(key); return 0; }
  const els = modalFieldEls(m);
  let n = 0;
  d.fields.forEach(f => {
    const el = els.find(x => modalFieldSig(x) === f.s);
    if (!el || el.disabled) return;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = f.v === '1';
    else el.value = f.v;
    n++;
  });
  if (!n) { draftDrop(key); return 0; }
  return d.t || Date.now();
}
function draftBarShow(m, at) {
  if (!m || m.querySelector('.draft-bar')) return;
  const head = m.querySelector('.modal-head');
  const bar = document.createElement('div');
  bar.className = 'draft-bar';
  bar.innerHTML = '<span class="draft-ico">' + icon('clock') + '</span>' +
    '<span class="draft-txt">已恢复上次没保存的内容（' + esc(fmtTime(at)) + '），确认没问题再保存</span>' +
    '<button type="button" class="btn btn-sm" data-action="draft-drop" title="清掉这份暂存，当前内容不动">丢弃草稿</button>';
  if (head && head.nextSibling) m.insertBefore(bar, head.nextSibling);
  else m.appendChild(bar);
}
function modalZoomOff() {
  if (typeof MD !== 'undefined' && MD && MD.cancelZoom) { try { MD.cancelZoom(); } catch (e) { /* 忽略 */ } }
}
/* 每次开弹窗：记基准值 → 有草稿就填回去（填回去算「改过」，关的时候仍会提醒） */
function modalAfterOpen(m) {
  modalZoomOff();
  modalBase = null;
  modalSetBase();
  /* 草稿和当前数据一致时（例如刚在别处把同一份内容存进数据）就别再提示「没保存」，
     否则用户会以为又冒出一份没落盘的版本 */
  const before = modalFieldEls(m).map(modalFieldVal);
  const at = draftRestore(m);
  if (at) {
    const after = modalFieldEls(m).map(modalFieldVal);
    const diff = after.some((v, i) => v !== before[i]);
    if (diff) {
      /* 下拉是套了一层自绘 UI 的，值填回去后要把按钮上的文字同步一下 */
      if (typeof uiSyncAll === 'function') uiSyncAll();
      draftBarShow(m, at);
    } else {
      draftDrop(modalDraftKey(m));
    }
  }
  /* 项目 → 关联设备：草稿/预置项目落定后，把设备下拉收敛到该项目（编辑态原有设备会保留） */
  const projSel = m.querySelector('select[name="projectId"]');
  if (projSel && m.querySelector('select[name="assetId"]')) syncFormAssetOptions(projSel);
  /* 草稿落定后，已填内容的 Markdown 字段默认进预览（只读），要改再点「编辑」 */
  markdownPreviewFilled(m);
}
/* 用户主动关（遮罩 / Esc / × / 取消）：改过就先问一句，不闷声把内容扔掉 */
async function requestCloseModal(opt) {
  const o = opt || {};
  const m = document.getElementById('modal');
  if (!m) { closeModal(); return; }
  /* 正在放大编辑时点到遮罩（弹窗外面的那点边距），本意是「退出放大」而不是「关掉整个弹窗」；
     点右上角的 × 或底部的关闭按钮才是真的要关 */
  if (o.outside && m.querySelector('.md-edit.is-zoom')) { modalZoomOff(); return; }
  if (!modalDirty()) { closeModal(); return; }
  draftSaveNow();
  const decision = await askConfirm('这个弹窗里还有没保存的内容。\n「暂存并关闭」会把这些输入留在本机（保留 3 天），下次打开同一个弹窗自动带出来；「关闭」直接丢掉、不留草稿；想改回继续写就点「继续编辑」。',
    { title: '还有没保存的内容', okText: '暂存并关闭', cancelText: '继续编辑', thirdText: '关闭', thirdValue: 'discard' });
  if (decision === 'discard') closeModal();               // 直接关：草稿一并清掉
  else if (decision === true) closeModal({ keepDraft: true }); // 暂存：草稿留到下次
}
/* 应用内确认框：返回 Promise<boolean>。原生 confirm 会把整个页面压暗、盖在弹窗头顶，
   且带着「此网页显示」的浏览器样式，和这套界面完全不搭 */
let confirmResolve = null;
let confirmThirdValue = null;   // 第三个按钮（如「关闭」）点下去要回传的值，默认不启用
let confirmPhrase = '';         // 需要手打确认的文字；空串表示不需要校验
function askConfirm(msg, opts) {
  const o = opts || {};
  const layer = document.getElementById('confirmLayer');
  const lines = String(msg || '').split('\n');
  let title = o.title || '';
  let body = '';
  /* 老文案第一行多半就是一句问话，拿它当标题，剩下当说明 */
  if (!title && lines.length > 1 && lines[0].trim().length <= 90) {
    title = lines[0].trim();
    body = lines.slice(1).join('\n').trim();
  }
  if (!title) {
    const one = lines.join('\n').trim();
    /* 只有一句话的短问句直接做标题；长说明还是放正文，标题用「请确认」 */
    if (one.length <= 24) { title = one; body = ''; }
    else { title = '请确认'; body = one; }
  } else if (!body) {
    /* 调用方自己给了标题时，正文仍要展示完整说明（不能只剩一句标题） */
    body = lines.join('\n').trim();
  }
  const danger = o.danger != null ? o.danger : /删除|清空|覆盖|移除|撤销|撤回|无法恢复|不可恢复/.test(String(msg));
  document.getElementById('confirmTitle').textContent = title;
  const box = document.getElementById('confirmBody');
  box.textContent = '';
  body.split('\n').filter(Boolean).forEach(t => {
    const p = document.createElement('div'); p.textContent = t; box.appendChild(p);
  });
  document.getElementById('confirmIco').innerHTML = icon(danger ? 'alert' : 'info');
  document.getElementById('confirmCard').className = 'confirm-card' + (danger ? ' confirm-danger' : '');
  const okBtn = document.getElementById('confirmOk');
  okBtn.className = 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary');
  okBtn.textContent = o.okText || '确定';
  /* 危险操作再加一道手打校验：确认按钮先禁用，只有把指定文字原样敲进去才能点。
     光标焦点默认落在输入框里，避免用户一路回车就把数据清空。 */
  confirmPhrase = o.requireText ? String(o.requireText) : '';
  const checkBox = document.getElementById('confirmCheck');
  const checkInput = document.getElementById('confirmCheckInput');
  const checkHint = document.getElementById('confirmCheckHint');
  const checkLabel = document.getElementById('confirmCheckLabel');
  if (checkBox && checkInput) {
    checkBox.hidden = !confirmPhrase;
    if (confirmPhrase) {
      if (checkLabel) checkLabel.innerHTML = '为确认这是你的本意，请输入 <b>' + esc(confirmPhrase) + '</b>';
      if (checkHint) checkHint.textContent = o.requireHint || '输入一致后下方的确认按钮才会变亮';
      checkInput.value = '';
      checkInput.placeholder = confirmPhrase;
      checkInput.oninput = () => {
        const ok = checkInput.value.trim() === confirmPhrase;
        okBtn.disabled = !ok;
        if (ok && checkHint) checkHint.textContent = '校验通过，可以继续';
        else if (checkHint) checkHint.textContent = o.requireHint || '输入一致后下方的确认按钮才会变亮';
      };
      okBtn.disabled = true;
    } else {
      checkInput.oninput = null;
      okBtn.disabled = false;
    }
  }
  document.getElementById('confirmCancel').textContent = o.cancelText || '取消';
  /* 纯告知型弹窗（例如「没有备份，已阻止」）不需要两个都等于关闭的按钮 */
  document.getElementById('confirmCancel').hidden = !!o.hideCancel;
  const thirdBtn = document.getElementById('confirmThird');
  if (thirdBtn) {
    thirdBtn.hidden = !o.thirdText;
    if (o.thirdText) thirdBtn.textContent = o.thirdText;
    confirmThirdValue = o.thirdValue !== undefined ? o.thirdValue : 'third';
  }
  layer.hidden = false;
  if (confirmPhrase && checkInput) checkInput.focus();
  else okBtn.focus();
  return new Promise(resolve => { confirmResolve = resolve; });
}
/* 危险操作的统一入口：先查有没有可用备份，再要求手打确认文字。
 * 返回 true 表示可以继续；false 表示用户放弃或被拦下。 */
async function askDanger(msg, opts) {
  const o = opts || {};
  const okBtn = document.getElementById('confirmOk');
  if (okBtn) okBtn.disabled = false;
  return await askConfirm(msg, Object.assign({ danger: true }, o, {
    requireText: o.requireText || o.phrase
  })) === true;
}
function settleConfirm(v) {
  const layer = document.getElementById('confirmLayer');
  if (!layer || layer.hidden) return;
  /* 手打校验没过就不放行（按钮已禁用，这里再兜一层，防止回车/脚本绕过） */
  if (v === true && confirmPhrase) {
    const input = document.getElementById('confirmCheckInput');
    if (!input || input.value.trim() !== confirmPhrase) {
      const hint = document.getElementById('confirmCheckHint');
      if (hint) hint.textContent = '确认文字不一致，请按提示原样输入「' + confirmPhrase + '」';
      if (input) input.focus();
      return;
    }
  }
  layer.hidden = true;
  confirmPhrase = '';
  const checkBox = document.getElementById('confirmCheck');
  if (checkBox) checkBox.hidden = true;
  const okBtn = document.getElementById('confirmOk');
  if (okBtn) okBtn.disabled = false;
  const r = confirmResolve;
  confirmResolve = null;
  if (r) r(v);
}
/* 弹窗可以往上叠一层：授权详情压在表单/抽屉上，关闭时回到上一级而不是整个关掉。
   上一层的 DOM 节点是原样搬到离屏容器里存着的（不重建 HTML），
   所以人填了一半的值、挂在上面的监听、滚动位置都还在 */
let modalFrames = [];
function modalPush() {
  const m = document.getElementById('modal');
  if (!m || !m.firstChild) return false;
  const hold = document.createElement('div');
  while (m.firstChild) hold.appendChild(m.firstChild);
  modalFrames.push({ hold: hold, cls: m.className, scroll: m.scrollTop || 0, base: modalBase });
  return true;
}
function modalPop() {
  const f = modalFrames.pop();
  if (!f) return false;
  const m = document.getElementById('modal');
  m.className = f.cls;
  m.textContent = '';
  while (f.hold.firstChild) m.appendChild(f.hold.firstChild);
  m.scrollTop = f.scroll;
  modalBase = f.base || null;        // 回到上一层：沿用它的基准值，之前在表单里改的字仍算「改过」
  return true;
}
function closeModal(opts) {
  const o = opts || {};
  if (modalPop()) {
    /* 回到上一层：日期可能刚在详情里被改过，清单要跟着刷一下 */
    if (document.getElementById('licBox')) licRefreshUi();
    return;
  }
  /* 正常关闭（保存成功 / 没改过直接关）就把草稿清掉；用户选「暂存并关闭」时保留 */
  if (!o.keepDraft) draftDrop(modalDraftKey(document.getElementById('modal')));
  modalBase = null;
  modalZoomOff();
  document.getElementById('modalLayer').hidden = true;
  document.getElementById('modal').innerHTML = '';
  if (pendingLic.length) dropPendingLic();   // 取消登记时，顺手清掉只选过还没保存的文件
}
function modalHead(title, sub, headBtns) {
  return '<div class="modal-head"><div><div class="modal-title">' + title + '</div>' + (sub ? '<div class="modal-sub">' + sub + '</div>' : '') + '</div>' +
    '<div class="modal-head-btns">' + (headBtns || '') +
      '<button class="icon-btn" data-action="modal-max" title="放大 / 还原弹窗（Alt+Z）">' + icon('expand') + '</button>' +
      '<button class="icon-btn" data-action="close-modal" title="关闭">' + icon('x') + '</button>' +
    '</div></div>';
}
function modalFoot(rightHtml, leftHtml) {
  return '<div class="modal-foot">' + (leftHtml || '') + (rightHtml || '') + '</div>';
}
function emptyBox(title, desc) {
  return '<div class="empty"><b>' + title + '</b>' + (desc || '') + '</div>';
}

/* 概览上的月底结算提醒：本月还差多少条才能结算 */
function settleReminderHtml() {
  let month = todayKey().slice(0, 7);
  let list = settleScopedPlans(month, false);
  if (!list.length) { month = shiftMonth(month, -1); list = settleScopedPlans(month, false); }
  if (!list.length) return '';
  const st = settleStats(list);
  const rv = reviewStats(list);
  const groups = settleGroupsOf(list);
  const late = list.filter(p => isReviewLate(p)).length;
  const backlog = st.total - (st.ready + st.applied + st.settled);
  const tone = (!backlog && !st.applied) ? 'ok' : (late || st.miss.checkin) ? 'warn' : 'info';
  const facts = [
    st.total + ' 条工作',
    '已填 ' + st.hoursFilled + 'h',
    rv.ready ? '待确认 ' + rv.ready + ' 条' : '',
    rv.pending && !rv.ready ? '未复核完 ' + rv.pending + ' 条' : '',
    !rv.pending ? '复核已确认' : '',
    late ? '逾期 ' + late + ' 条' : '',
    st.miss.dispatch ? '派单未满足 ' + st.miss.dispatch + ' 条' : '',
    st.applied ? '已申请待派 ' + st.applied + ' 条' : '',
    st.settled ? '已结算 ' + st.settled + ' 条' : ''
  ].filter(Boolean).join(' · ');
  return '<div class="settle-reminder ' + tone + '">' +
    '<span class="sr-ico">' + icon(late ? 'alert' : 'clock') + '</span>' +
    '<div class="sr-main"><b>' + settleMonthLabel(month) + ' · 工作复核' +
      (backlog ? '还有 ' + backlog + ' 条待补齐'
        : st.applied ? '等经理派单'
        : rv.ready ? '有 ' + rv.ready + ' 条待确认复核'
        : '已全部结算') + '</b>' +
      '<span>' + facts + ' · ' + groups.length + ' 位项目经理</span></div>' +
    (st.miss.dispatch ? '<button class="btn btn-sm" data-action="goto" data-view="review" data-review-dim="manager" data-settle-month="' + month + '">按经理申请派单</button>' : '') +
    '<button class="btn btn-sm" data-action="goto" data-view="review" data-review-scope="month" data-review-date="' + month + '-01">' +
      (backlog ? '去复核' : '查看明细') + '</button></div>';
}

/* ============ 视图：概览 ============ */
/* 一条活最早是从哪天开始顺延的：顺着 carryFrom 一路往上找根，用来显示「从 11/10 起挪了几次」 */
function carryRootOf(p) {
  let cur = p, seen = {}, guard = 0;
  while (cur && cur.carryFrom && !seen[cur.id] && guard < 30) {
    seen[cur.id] = 1;
    cur = DATA.plans.find(x => x.id === cur.carryFrom) || null;
  }
  return cur || p;
}
/* 两块「该收口了」的清单：排过但一直没交代结果的、反复顺延卡住的。
 * 单人用的时候最怕漏 —— 日历翻不过来、侧栏红点只管当天，这两块替你捞出来。
 * 都为空时整块不渲染，不占首屏。 */
function followupCardHtml() {
  const today = todayKey();
  const cutoff = toKey(addDays(fromKey(today), -7));
  const unstated = DATA.plans.filter(p =>
    !isLeave(p) && !isRetired(p) && (p.status || 'todo') === 'todo' && p.date <= cutoff)
    .sort((a, b) => a.date.localeCompare(b.date));
  const carried = DATA.plans
    .filter(p => !isLeave(p) && !isRetired(p) && SettleCore.carryDepthOf(DATA, p) >= 2)
    .map(p => ({ p: p, depth: SettleCore.carryDepthOf(DATA, p) }))
    .sort((a, b) => b.depth - a.depth || a.p.date.localeCompare(b.p.date));
  if (!unstated.length && !carried.length) return '';

  const rowOf = (p, tagHtml, meta, btnText) => {
    const proj = projectById(p.projectId);
    return '<div class="list-row fu-row"><div class="list-row-main">' +
      '<div class="list-row-title">' + esc(mdText(p.title)) + '</div>' +
      '<div class="list-row-meta"><span>' + fmtCN(p.date) + '</span><span>·</span><span>' +
        esc(proj ? proj.name : '未关联项目') + '</span><span>·</span><span>' +
        esc(PLAN_PERIOD[periodOf(p)].label) + '</span>' +
        (meta ? '<span>·</span><span>' + meta + '</span>' : '') +
      '</div></div>' +
      '<div class="list-row-side">' + tagHtml +
        '<button class="btn btn-sm" data-action="plan-feedback" data-id="' + esc(p.id) + '">' + btnText + '</button>' +
      '</div></div>';
  };

  const leftRows = unstated.map(p => {
    const days = Math.max(1, Math.round((fromKey(today) - fromKey(p.date)) / 86400000));
    return rowOf(p, '<span class="tag tag-orange">已过 ' + days + ' 天</span>', '', '写反馈');
  }).join('');

  const rightRows = carried.map(x => {
    const root = carryRootOf(x.p);
    return rowOf(x.p, '<span class="tag tag-red">顺延 ' + x.depth + ' 次</span>',
      root && root.id !== x.p.id ? '从 ' + fmtCN(root.date) + ' 起' : '', '处理');
  }).join('');

  const panel = (title, desc, rows) => '<div class="card panel fu-panel">' +
    '<div class="panel-head"><div class="panel-title">' + title + '</div>' +
      '<span class="section-desc">' + desc + '</span></div>' +
    '<div class="fu-list">' + rows + '</div></div>';

  const blocks = [];
  if (unstated.length) blocks.push(panel('排了但没交代结果',
    '过去 7 天 · ' + unstated.length + ' 条待交代', leftRows));
  if (carried.length) blocks.push(panel('卡住的活',
    '连续顺延 ≥2 次 · ' + carried.length + ' 条', rightRows));
  return '<div class="two-col fu-col' + (blocks.length === 1 ? ' is-single' : '') + '">' + blocks.join('') + '</div>';
}
/* 今日议程：把「今日安排、接下来几天、逾期待办/未排期待办、久未跟进问题」汇成一处，单人的一天从这里开始。
   工作安排自带日期与状态跟踪，不判逾期；逾期只针对过了日期又没排期的待办。 */
const AGENDA_MAX_ROWS = 12;          // 一屏能扫完的行数上限，超出的给「还有 N 条」
const AGENDA_AHEAD_DAYS = 7;         // 往后预览几天：本周录的培训、割接大多就在这几天
const agendaOpen = p => p.status !== 'done' && !isRetired(p) && !isLeave(p);
/* 工作安排自带日期和状态跟踪，不判逾期；该催的是还躺在待办里、既没排期又过了日期的。 */
/* 未来几天的安排（不含今天），按日期 + 时间排，避免同一天里顺序乱跳 */
function aheadPlans() {
  const today = todayKey();
  return DATA.plans.filter(p => p.date && p.date > today && agendaOpen(p) && daysUntil(p.date) <= AGENDA_AHEAD_DAYS)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
}
/* 未来那几天用「明天 / 后天 / 周三」说，比抽象日期更容易对上节奏；
 * 第 7 天正好是下周同一天，加「下周」前缀；再远的（不在窗口内）仍写几月几日 */
function aheadDayLabel(k) {
  const n = daysUntil(k);
  if (n === 1) return '明天';
  if (n === 2) return '后天';
  const w = WEEK_NAMES[(fromKey(k).getDay() + 6) % 7];
  if (n > 2 && n <= 6) return w;
  if (n === 7) return '下周' + w;
  return fmtCN(k);
}
/* 日签的颜色按「离今天多近」分档：明天橙、后天蓝、再远的周几保持灰。
 * 原来全是灰 chip，一排看下去「后天」和「下周五」一样淡，要提前准备的活儿容易漏。 */
function aheadDayTag(k) {
  const n = daysUntil(k);
  if (n === 1) return 'tag-orange';
  if (n === 2) return 'tag-blue';
  return 'tag-gray';
}
function todayAgendaHtml() {
  const today = todayKey();
  const todayPlans = DATA.plans.filter(p => p.date === today && agendaOpen(p));
  const ahead = aheadPlans();
  /* 逾期只认「还没排期、又过了日期」的待办：工作安排自带日期/状态，不判逾期。
     暂缓（以后再说）的待办没有确定推进日，也不催。逾期排在未排期待办前面。 */
  const todoUnplanned = openTodos().filter(l => !(l.planIds || []).length && !isSomeday(l));
  const isLateTodo = l => l.date && l.date < today;
  const lateTodos = todoUnplanned.filter(isLateTodo).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const restTodos = todoUnplanned.filter(l => !isLateTodo(l)).sort((a, b) => lastFollowAt(a) - lastFollowAt(b));
  const staleIssues = allIssues().filter(isStale).sort((a, b) => staleDaysOf(b) - staleDaysOf(a));
  const pendingAssets = attentionTotal();

  const planRow = (p, tag, tagText) => {
    const proj = projectById(p.projectId);
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' +
      '<span class="tag ' + tag + '">' + tagText + '</span> ' + esc(mdText(p.title)) + '</div>' +
      '<div class="list-row-meta"><span>' + fmtCN(p.date) + '</span><span>·</span><span>' + esc(proj ? proj.name : '未关联项目') +
      '</span><span>·</span><span>' + esc((PLAN_PERIOD[periodOf(p)] || {}).label || '') + '</span></div></div>' +
      '<div class="list-row-side">' + entityChip('plan', p.id, { plain: true }) + '</div></div>';
  };
  const todoRow = l => {
    const proj = projectById(l.projectId);
    const late = isLateTodo(l);
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' +
      (late ? '<span class="tag tag-red">逾期 ' + Math.max(1, -daysUntil(l.date)) + ' 天</span> '
            : '<span class="tag tag-orange">待办</span> ') + esc(l.title) + '</div>' +
      '<div class="list-row-meta"><span>' + (l.date ? fmtCN(l.date) : '未定日期') + '</span><span>·</span><span>' + esc(proj ? proj.name : '未关联项目')
      + '</span><span>·</span><span>未排期</span></div></div>' +
      '<div class="list-row-side"><button class="btn btn-sm" data-action="schedule-log" data-id="' + esc(l.id) + '">' + icon('calendar') + '排期</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="open-issue" data-id="' + esc(l.id) + '">跟进</button></div></div>';
  };
  const staleRow = l => {
    const proj = projectById(l.projectId);
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' +
      '<span class="tag tag-red">待催办</span> ' + esc(l.title) + '</div>' +
      '<div class="list-row-meta"><span>' + staleDaysOf(l) + ' 天未更新</span><span>·</span><span>' + esc(proj ? proj.name : '未关联项目') + '</span></div></div>' +
      '<div class="list-row-side"><button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">跟进</button></div></div>';
  };

  /* 三段：今天的安排 → 接下来几天（提前看）→ 逾期待办/待排期/待催办。工作安排不判逾期。 */
  const groups = [
    { title: '', rows: todayPlans.slice(0, 4).map(p => planRow(p, 'tag-blue', '今天')) },
    { title: '接下来 ' + AGENDA_AHEAD_DAYS + ' 天', extra: ahead.length + ' 项',
      rows: ahead.slice(0, 4).map(p => planRow(p, aheadDayTag(p.date), aheadDayLabel(p.date))) },
    { title: '待排期 / 待催办', extra: (todoUnplanned.length + staleIssues.length) + ' 项',
      rows: lateTodos.slice(0, 3).map(todoRow).concat(restTodos.slice(0, 3).map(todoRow)).concat(staleIssues.slice(0, 2).map(staleRow)) }
  ];
  const out = [];
  let used = 0;
  groups.forEach(g => {
    if (!g.rows.length) return;
    const room = AGENDA_MAX_ROWS - used;
    if (room <= 0) return;
    const take = g.rows.slice(0, room);
    if (g.title) out.push('<div class="agenda-sec"><span>' + esc(g.title) + '</span><em>' + esc(g.extra) + '</em></div>');
    out.push(take.join(''));
    used += take.length;
  });
  const totalAll = todayPlans.length + ahead.length + todoUnplanned.length + staleIssues.length;
  const more = Math.max(0, totalAll - used);
  const summary = '今天 ' + todayPlans.length + ' 项安排' +
    (lateTodos.length ? ' · 逾期待办 ' + lateTodos.length : '') +
    (ahead.length ? ' · 接下来 ' + AGENDA_AHEAD_DAYS + ' 天 ' + ahead.length + ' 项' : '') +
    ' · 未排期待办 ' + todoUnplanned.length + ' · 久未跟进 ' + staleIssues.length +
    (pendingAssets ? ' · 设备待办 ' + pendingAssets : '');
  return '<div class="card panel" style="grid-column:1/-1;margin-bottom:16px"><div class="panel-head">' +
    '<div class="panel-title">今日议程</div><span class="section-desc">' + esc(summary) + '</span>' +
    '<div class="panel-acts">' +
    '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="calendar">工作安排</button>' +
    '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="issues" data-tab="todo">待办</button>' +
    '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="ops" data-ops-tab="board">问题看板</button>' +
    (pendingAssets ? '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="assets" data-asset-tab="board">设备待办</button>' : '') +
    '</div></div>' +
    (used
      ? out.join('') + (more > 0 ? '<div class="list-row"><div class="list-row-main"><div class="list-row-meta">还有 ' + more + ' 条，去对应页面查看</div></div></div>' : '')
      : emptyBox('这几天没有待办', '今天的安排、接下来 7 天的安排、逾期待办与久未跟进的问题会自动汇总到这里')) + '</div>';
}
function dashboardBody() {
  const wp = weekPlans();
  /* 完成率不再用「已完成 ÷ 本周安排条数」：请假、取消、顺延都不该算进分母，
     顺延过的活也只算最后那条（否则一条活挪三次，完成率被稀释四次）。 */
  const wrs = SettleCore.resultStats(wp);
  const doneN = wrs.basisDone;
  const rate = wrs.rate;
  const leaveN = wp.filter(isLeave).length;
  const activeN = DATA.projects.filter(p => p.status === 'active').length;
  const issueLogs = allIssues();
  const unresolvedIssues = issueLogs.filter(logOpen).length;
  const doingN = issueLogs.filter(l => l.status === 'doing').length;
  const staleN = issueLogs.filter(isStale).length;
  const followTotalN = issueLogs.reduce((n, l) => n + followCount(l), 0);
  const repairN = DATA.assets.filter(a => a.status === 'repair').length;
  const stockN = DATA.assets.filter(a => a.status === 'stock').length;
  const accActiveN = DATA.accounts.filter(a => a.status === 'active').length;
  const accDisabledN = DATA.accounts.filter(a => a.status === 'disabled').length;

  const stats = [
    { label: '进行中项目', value: activeN, foot: '共 ' + DATA.projects.length + ' 个项目', ico: 'folder', bg: 'bg-blue' },
    { label: '本周工作安排', value: wrs.basis,
      foot: '共 ' + wp.length + ' 条' +
        (leaveN ? ' · 请假 ' + leaveN : '') + (wrs.retired ? ' · 退场 ' + wrs.retired : '') +
        ' · 覆盖 ' + new Set(wp.map(p => p.date)).size + ' 天' +
        (typeof HolidayCN !== 'undefined' ? ' · 工作日 ' + HolidayCN.workdaysOf(weekKeys()) + ' 天' : ''),
      ico: 'calendar', bg: 'bg-blue' },
    { label: '本周完成率', value: rate + '%',
      foot: '已完成 ' + doneN + ' / ' + wrs.basis + ' 项' + (wrs.basisPart ? ' · 部分 ' + wrs.basisPart : '') +
        (wrs.retired ? '（不含请假与退场）' : ''),
      ico: 'check', bg: 'bg-green' },
    { label: '未解决问题', value: unresolvedIssues, foot: '处理中 ' + doingN + ' · 久未跟进 ' + staleN + ' · 累计跟进 ' + followTotalN + ' 次', ico: 'alert', bg: unresolvedIssues ? 'bg-red' : 'bg-green' },
    { label: '硬件资产', value: DATA.assets.length, foot: '在库 ' + stockN + ' 台 · 维修 ' + repairN + ' 台', ico: 'box', bg: 'bg-orange' },
    { label: '账号资产', value: DATA.accounts.length, foot: '启用 ' + accActiveN + ' 个 · 停用 ' + accDisabledN + ' 个', ico: 'key', bg: 'bg-blue' },
    { label: '人员档案', value: DATA.people.filter(p => p.status === 'active').length,
      foot: '我方 ' + DATA.people.filter(p => p.type === 'internal').length + ' 人 · 客户方 ' + DATA.people.filter(p => p.type === 'customer').length + ' 人 · 本周投入 ' + new Set(weekPlans().reduce((a, p) => a.concat(staffIdsOf(p)), [])).size + ' 人',
      ico: 'users', bg: 'bg-green' }
  ].map(s => '<div class="card stat-card"><div class="stat-label">' + s.label + '</div><div class="stat-value">' + s.value + '</div>' +
    '<div class="stat-foot">' + s.foot + '</div><div class="stat-badge ' + s.bg + '">' + icon(s.ico) + '</div></div>').join('');

  /* 首页项目区块只看「我」当项目经理的项目；没设「我」时维持原来的全部项目 */
  const me = meId();
  const homeProjects = me ? DATA.projects.filter(p => managerIdOf(p) === me) : DATA.projects;
  const mineTip = me ? ' · 只看我（' + esc(personName(me)) + '）当项目经理' : '';
  const projBars = homeProjects.length ? homeProjects.map(p => {
    const pc = progressOf(p.id);
    return '<div class="bar-row"><div class="bar-name" title="' + esc(p.name) + '">' + esc(p.name) + '</div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pc + '%;background:' + esc(p.color) + '"></div></div>' +
      '<div class="bar-num">' + pc + '%</div></div>';
  }).join('') : emptyBox(me ? '我还没有当项目经理的项目' : '还没有项目',
    me ? '在人员档案里可更换「我」，或到项目档案把经理设为我' : '从右上角新建第一个项目');

  /* 柱状图也按有效安排画，别和上面的「本周工作安排 / 完成率」对不上 */
  const counts = weekKeys().map(k => {
    const ps = plansOn(k).filter(p => !isLeave(p) && !isRetired(p));
    return { k, total: ps.length, done: ps.filter(p => p.status === 'done').length };
  });
  const max = Math.max(1, ...counts.map(c => c.total));
  const dayChart = '<div class="day-chart">' + counts.map((c, i) => {
    const dh = c.done ? Math.max(6, Math.round(c.done / max * 108)) : 0;
    const ph = (c.total - c.done) ? Math.max(6, Math.round((c.total - c.done) / max * 108)) : 0;
    return '<div class="day-col"><div class="day-total">' + (c.total ? c.done + '/' + c.total : '') + '</div>' +
      '<div class="day-stack">' +
      (dh ? '<div class="day-seg done" style="height:' + dh + 'px"></div>' : '') +
      (ph ? '<div class="day-seg pending" style="height:' + ph + 'px"></div>' : '') +
      '</div><div class="day-label ' + (c.k === todayKey() ? 'today' : '') + '">' + WEEK_NAMES[i] + '</div></div>';
  }).join('') + '</div>';

  const recentLogs = allIssues().filter(logOpen).sort((a, b) => lastFollowAt(a) - lastFollowAt(b)).slice(0, 6);
  const logRows = recentLogs.length ? recentLogs.map(l => {
    const p = projectById(l.projectId);
    const last = updatesOf(l).slice(-1)[0];
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' + tagOf(LOG_KIND, l.kind) + ' ' + esc(l.title) + '</div>' +
      '<div class="list-row-meta"><span>' + fmtCN(l.date) + '</span><span>·</span><span>' + esc(p ? p.name : '未关联项目') + '</span><span>·</span>' +
        logStatusTag(l) + followBadge(l) + '</div>' +
      (last && last.next ? '<div class="issue-detail">下一步：' + nl(last.next) + '</div>' : '') + '</div>' +
      '<div class="list-row-side">' + (isStale(l) ? '<span class="tag tag-red">待催办</span>' : '') +
      '<button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">跟进</button></div></div>';
  }).join('') : emptyBox('没有待跟进的问题', '当天安排或「问题跟进」里登记问题后，会自动汇总到这里');

  const projRows = homeProjects.length ? homeProjects.map(p => {
    const st = PROJ_STATUS[p.status] || PROJ_STATUS.active;
    const issues = DATA.logs.filter(l => l.projectId === p.id && isIssue(l) && logOpen(l)).length;
    return '<div class="list-row"><span class="dot" style="background:' + esc(p.color) + ';margin-top:7px"></span><div class="list-row-main">' +
      '<div class="list-row-title">' + esc(p.name) + '</div><div class="list-row-meta"><span>' + esc(p.code || '无编号') + '</span><span>·</span><span>经理 ' + esc(managerLabel(p) || '未填') + '</span><span>·</span><span>' + esc(p.client.company || '未填客户') + '</span><span>·</span><span>' + plansOf(p.id).length + ' 项安排</span><span>·</span><span>' + issues + ' 个未解决问题</span></div></div>' +
      '<div class="list-row-side"><span class="tag ' + st.cls + '">' + st.label + '</span></div></div>';
  }).join('') : emptyBox(me ? '我还没有当项目经理的项目' : '暂无项目', '');

  const att = attentionItems();
  const attentionRows = att.length ? att.map(x => {
    const mk = EXPIRY_KIND[x.kind] || { label: '设备', cls: 'ek-warranty' };
    const act = x.action === 'advance'
      ? '<button class="btn btn-sm" data-action="stage-advance" data-id="' + esc(x.target.id) + '">' + esc(x.btnText || '推进') + '</button>'
      : x.action === 'stop'
        ? '<button class="btn btn-sm" data-action="stage-stop" data-id="' + esc(x.target.id) + '">停用</button>'
        : x.action === 'renew'
          ? '<button class="btn btn-sm" data-action="renew" data-key="' + esc(x.key) + '">续期</button>' : '';
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' +
      '<span class="ek-chip ' + mk.cls + '">' + mk.label + '</span>' + esc(x.title) + '</div>' +
      '<div class="list-row-meta"><span>' + esc(x.meta) + '</span></div></div>' +
      '<div class="list-row-side"><span class="tag ' + x.tag + '">' + x.tagText + '</span>' + act +
      '<button class="icon-btn" data-action="open-entity" data-type="' + x.target.type + '" data-id="' + esc(x.target.id) + '" title="查看关联">' + icon('right') + '</button></div></div>';
  }).join('') : emptyBox('暂无需要关注的设备', '实施卡点、超保运行、保修与 License 到期会自动汇总到这里');

  const assetMax = Math.max(1, ...homeProjects.map(p => assetsOf(p.id).length + accountsOf(p.id).length));
  const assetBars = homeProjects.length ? homeProjects.map(p => {
    const an = assetsOf(p.id).length, cn = accountsOf(p.id).length;
    const w = Math.round((an + cn) / assetMax * 100);
    return '<div class="bar-row"><div class="bar-name" title="' + esc(p.name) + '">' + esc(p.name) + '</div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%;background:' + esc(p.color) + '"></div></div>' +
      '<div class="bar-num">' + an + ' / ' + cn + '</div></div>';
  }).join('') : emptyBox(me ? '我还没有当项目经理的项目' : '暂无项目', '');

  return settleReminderHtml() + followupCardHtml() + '<div class="stat-grid">' + stats + '</div>' +
    todayAgendaHtml() +
    '<div class="two-col">' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">各项目任务完成进度</div><span class="section-desc">按有效安排计算 · 部分完成折半 · 不含请假与退场' + mineTip + '</span></div>' + projBars + '</div>' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">本周每日安排</div><span class="section-desc">只算有效安排 · 深色为已完成</span></div>' + dayChart + '</div>' +
    '</div>' +
    '<div class="two-col">' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">待跟进问题</div>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="ops" data-ops-tab="board">问题看板</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="ops" data-ops-tab="board" data-issue-stale="1">久未跟进 ' + staleN + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="issues" data-tab="todo">待办 ' + openTodos().length + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="issues" data-tab="memo">备忘 ' + openMemos().length + '</button></div>' + logRows + '</div>' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">项目状态</div>' + (me ? '<span class="section-desc">只看我当项目经理</span>' : '') + '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="projects">项目档案</button></div>' + projRows + '</div>' +
    '</div>' +
    '<div class="two-col">' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">待处理设备</div>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="assets" data-asset-tab="board">' +
          (attentionTotal() ? '查看全部 ' + attentionTotal() + ' 项' : '实施进度') + '</button></div>' + attentionRows + '</div>' +
      '<div class="card panel"><div class="panel-head"><div class="panel-title">各项目资产分布</div><span class="section-desc">设备数 / 账号数' + mineTip + '</span></div>' + assetBars + '</div>' +
    '</div>';
}

/* ============ 视图：工作安排（表格 / 日历双视图） ============ */
/* 勾选列显隐时故意不重绘整页：只切 class / colspan / min-width，
 * 「快速填一行」里敲了一半的字、表格横向滚动位置、下拉本身的展开状态都原样留着。 */
function applyPlanColsInDom() {
  const table = document.querySelector('#weekTableWrap .week-table');
  const full = planColVisibleCount(), rest = Math.max(1, full - 1), hidden = planColHiddenCount();
  if (table) {
    PLAN_COL_KEYS.forEach(k => table.classList.toggle('wk-hide-' + k, !!state.planColsHidden[k]));
    table.style.minWidth = planTableMinWidth() + 'px';
    table.querySelectorAll('[data-colspan-full]').forEach(td => td.setAttribute('colspan', String(full)));
    table.querySelectorAll('[data-colspan-rest]').forEach(td => td.setAttribute('colspan', String(rest)));
  }
  document.querySelectorAll('[data-plan-col]').forEach(cb => { cb.checked = !state.planColsHidden[cb.dataset.planCol]; });
  const badge = document.getElementById('planColBadge');
  if (badge) { badge.hidden = !hidden; badge.textContent = hidden ? '已隐藏 ' + hidden + ' 列' : ''; }
  const count = document.getElementById('planColCount');
  if (count) count.textContent = full + ' / ' + PLAN_TABLE_COLS + ' 列';
  /* 面板是随页面渲染一次的，「恢复默认」的可用态得跟着勾选实时变，不能只在渲染时算 */
  const res = document.querySelector('[data-action="plan-cols-reset"]');
  if (res) res.disabled = planColsAtDefault();
}
function setPlanColVisible(key, visible) {
  if (PLAN_COL_KEYS.indexOf(key) < 0) return;
  if (visible) delete state.planColsHidden[key];
  else state.planColsHidden[key] = true;
  savePlanCols();
  applyPlanColsInDom();                     // 面板里的计数 / 徽标即时反馈，不打断输入
  syncTablePan();                           // 列变了，表格总宽跟着变，拖动提示要重新判断
}
/* 两种复位：回到默认视图（藏起档案类三列）／真的全部显示 */
function resetPlanCols(mode) {
  state.planColsHidden = mode === 'all' ? Object.create(null) : defaultHiddenCols();
  savePlanCols();
  applyPlanColsInDom();
  syncTablePan();
  toast(mode === 'all' ? '已显示全部表格列' : '已恢复默认列（隐藏客户名称 / 项目编号 / 项目经理）');
}
/* ============ 宽表横向查看：滚动盒子 + 按住拖动 ============
 * 以前靠在表格上方粘一条「假滚动条」，很碍眼，页面往上翻还得再去找它。
 * 现在表格框本身就是一个滚动盒子（高度封顶、表头吸顶），横竖滚动条都固定在盒子边上，
 * 任何时候都摸得到；再补两个手势：
 *   ① 按住表格任意空白处左右拖动即平移（超过 5px 才算拖，拖完那一次点击会被吞掉，不会误开弹窗）；
 *   ② Shift + 滚轮横滚，触控板左右滑是原生支持。 */
const PAN_SKIP = 'button,a,input,select,textarea,label,summary,optgroup,[contenteditable="true"]';
function syncTablePan() {
  const wrap = document.getElementById('weekTableWrap');
  if (!wrap) return;
  const table = wrap.querySelector('.week-table');
  const need = table ? table.scrollWidth - wrap.clientWidth : 0;
  wrap.classList.toggle('is-panready', need > 2);   // 只有真溢出时才给「可拖动」的手型
  /* 高度按内容区剩余空间算（相对内容区，不受页面滚动位置影响）：
   * 表格框自己滚，横向滚动条就永远贴在框底，不用先把页面翻到底才够得着。 */
  const content = document.getElementById('content');
  if (!content) return;
  const cr = content.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
  const topInContent = wr.top - cr.top + content.scrollTop;
  const avail = content.clientHeight - topInContent - 16;
  wrap.style.setProperty('--wk-maxh', Math.round(Math.max(260, avail)) + 'px');
}
function initTablePan() {
  const wrap = document.getElementById('weekTableWrap');
  if (!wrap || wrap.dataset.panBound) return;
  wrap.dataset.panBound = '1';
  let down = null, swallow = false;
  wrap.addEventListener('click', e => {
    if (!swallow) return;
    swallow = false;                        // 只吞紧跟拖动的那一次
    e.stopPropagation(); e.preventDefault();
  }, true);
  wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.pointerType === 'touch') return;   // 触屏交给原生滑动
    if (e.target && e.target.closest && e.target.closest(PAN_SKIP)) return;
    down = { x: e.clientX, y: e.clientY, left: wrap.scrollLeft, top: wrap.scrollTop, moved: false, id: e.pointerId };
  });
  wrap.addEventListener('pointermove', e => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!down.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (!down.moved) {
      down.moved = true;
      wrap.classList.add('is-panning');
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* 不支持就算了 */ }
    }
    wrap.scrollLeft = down.left - dx;
    wrap.scrollTop = down.top - dy;
    e.preventDefault();
  });
  const end = () => {
    if (!down) return;
    if (down.moved) swallow = true;
    down = null;
    wrap.classList.remove('is-panning');
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
  wrap.addEventListener('wheel', e => {
    if (!e.shiftKey || e.deltaX) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 2) return;
    wrap.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  syncTablePan();
}
function planColPickerHtml() {
  const hidden = planColHiddenCount();
  const isDefault = planColsAtDefault();
  return '<details class="wk-col-pick" id="planColPick">' +
    '<summary class="btn btn-sm" title="选择表格里要显示的列\n客户名称 / 项目编号 / 项目经理默认隐藏，勾上就能显示；导出 Excel 始终包含全部列">' +
      icon('grid') + '<span>列显示</span>' +
      '<span class="wk-col-badge" id="planColBadge"' + (hidden ? '' : ' hidden') + '>' +
        (hidden ? '已隐藏 ' + hidden + ' 列' : '') + '</span>' +
      '<i class="wk-col-caret"></i>' +
    '</summary>' +
    '<div class="wk-col-panel">' +
      '<div class="wk-col-title">表格列显示 <span id="planColCount">' + planColVisibleCount() + ' / ' + PLAN_TABLE_COLS + ' 列</span></div>' +
      '<div class="wk-col-sub">客户名称 / 项目编号 / 项目经理默认隐藏，勾上即显示。只影响表格视图；编辑弹窗、日历视图与导出 Excel 仍包含全部信息。</div>' +
      '<div class="wk-col-list">' + PLAN_COLS.map(c =>
        '<label class="wk-col-item"><input type="checkbox" data-plan-col="' + c.key + '"' +
          (state.planColsHidden[c.key] ? '' : ' checked') + '>' +
          '<span>' + c.label + '</span>' +
          (PLAN_COL_DEFAULT_HIDDEN.indexOf(c.key) >= 0 ? '<i class="wk-col-def">默认隐藏</i>' : '') +
        '</label>').join('') + '</div>' +
      '<div class="wk-col-foot">' +
        '<button type="button" class="btn btn-sm" data-action="plan-cols-reset"' + (isDefault ? ' disabled' : '') + '>恢复默认</button>' +
        '<button type="button" class="btn btn-sm" data-action="plan-cols-all">全部显示</button>' +
        '<span>设置会记住；表格宽时按住表格即可左右拖动</span>' +
      '</div>' +
    '</div></details>';
}
function weekToolbar(todoBtn) {
  const isTable = state.weekView === 'table';
  const rp = plansInRange();
  const st = reviewStats(rp);
  const scopeWord = state.planRange === 'week' ? '本周' : state.planRange === 'month' ? '本月' : '本年';
  const periodRows = Object.keys(PLAN_PERIOD).map(k =>
    ({ label: PLAN_PERIOD[k].label, n: rp.filter(p => periodOf(p) === k).length }));
  /* 这一段有几天上班、几天休息、有没有假期：排期前先看清节奏 */
  const holStat = (state.planRange !== 'year' && typeof HolidayCN !== 'undefined')
    ? HolidayCN.restInfo(rangeKeys()) : null;
  const holNote = holStat
    ? scopeWord + ' ' + holStat.total + ' 天：工作日 <b>' + holStat.work + '</b> 天 · 休息 ' + holStat.rest + ' 天' +
      (holStat.holidays.length ? '（' + holStat.holidays.map(h =>
        esc(h.short) + ' ' + mdShortOf(h.start) + (h.days > 1 ? '–' + mdShortOf(h.end) : '')).join('、') + '）' : '') +
      (holStat.makeups.length ? ' · 调休补班 ' + holStat.makeups.length + ' 天' : '')
    : '';
  const rangeSeg = '<div class="seg">' +
    [['week', '按周'], ['month', '按月'], ['year', '按年']].map(([k, label]) =>
      '<button class="' + (state.planRange === k ? 'active' : '') + '" data-action="plan-range" data-value="' + k + '">' + label + '</button>').join('') +
    '</div>';
  const viewSeg = state.planRange === 'year'
    ? ''
    : '<div class="seg">' +
      '<button class="' + (isTable ? '' : 'active') + '" data-action="week-view" data-value="calendar">日历视图</button>' +
      '<button class="' + (isTable ? 'active' : '') + '" data-action="week-view" data-value="table">表格视图</button></div>';
  const exportLabel = state.planRange === 'month' ? '导出本月 Excel' : state.planRange === 'year' ? '导出本年 Excel' : '导出本周 Excel';
  // 只有表格视图才有列；日历 / 年度汇总没有这几列，别放一个点了没反应的入口
  const colPick = (isTable && state.planRange !== 'year') ? planColPickerHtml() : '';
  /* 原来「状态图例 + 时段明细 + 统计」独占一整行，两头各一句、中间大片留白。
   * 现在合成右上角一枚小 chip：标题只留「本周 21 条 · 待复核 2」，点开才是统计明细与图例。 */
  const statPick = '<details class="wk-col-pick wk-stat-pick" id="planStatPick">' +
    '<summary class="week-period-sum" data-tip="' + esc(scopeWord + '共 ' + rp.length + ' 条安排 · 待复核 ' + st.pending +
      ' 条\n点开可看时段分布与状态图例') + '">' + scopeWord + ' ' + rp.length + ' 条 · 待复核 ' +
      '<b class="' + (st.pending ? 'text-orange' : '') + '">' + st.pending + '</b>' +
      '<i class="wk-col-caret"></i></summary>' +
    '<div class="wk-col-panel wk-legend-panel">' +
      '<div class="wk-col-title">' + scopeWord + ' ' + rp.length + ' 条安排 <span>待复核 ' + st.pending + ' 条</span></div>' +
      '<div class="wk-legend-stats">' + periodRows.map(x =>
        '<span><b>' + x.n + '</b>' + x.label + '</span>').join('') + '</div>' +
      '<div class="wk-legend-sub">状态标记</div>' +
      '<div class="wk-legend-rows">' + PLAN_STATUS_ORDER.map(k =>
        '<span class="wk-legend-row"><i class="dot" style="background:' + PLAN_STATUS[k].dot + '"></i>' +
          PLAN_STATUS[k].label + '</span>').join('') + '</div>' +
      (state.weekView === 'calendar'
        ? '<div class="wk-legend-sub">日历块颜色</div>' +
          '<div class="wk-legend-rows">' + CAL_STATE_ORDER.map(k =>
            '<span class="wk-legend-row"><i class="dot" style="background:' + CAL_STATE[k].color + '"></i>' +
              CAL_STATE[k].label + '</span>').join('') + '</div>'
        : '') +
      (holNote ? '<div class="wk-legend-note is-hol">' + holNote + '</div>' : '') +
      '<div class="wk-legend-note">时段：上午 / 下午 / 晚上，不记录具体时间点；全天 = 上午 + 下午。</div>' +
      (state.weekView === 'calendar' && state.planRange === 'week'
        ? '<div class="wk-legend-note is-hint">横看一天、竖看一个时段；全天安排跨上下午两格，空白格点「+」按该时段排期。</div>' : '') +
    '</div></details>';
  return '<div class="week-toolbar"><div class="week-nav">' +
    '<button class="btn btn-icon" data-action="range-prev" title="上一' + (state.planRange === 'week' ? '周' : state.planRange === 'month' ? '月' : '年') + '">' + icon('left') + '</button>' +
    '<div class="week-range">' + rangeLabel() + '</div>' +
    '<button class="btn btn-icon" data-action="range-next" title="下一' + (state.planRange === 'week' ? '周' : state.planRange === 'month' ? '月' : '年') + '">' + icon('right') + '</button>' +
    '<button class="btn btn-sm" data-action="range-today">回到本周</button></div>' +
    '<div class="week-toolbar-right">' + rangeSeg + viewSeg + colPick + statPick + (todoBtn || '') +
      '<button class="btn btn-sm" data-action="export-week-csv">' + icon('download') + exportLabel + '</button></div></div>';
}
/* Outlook 式周视图：7 天 × 上午 / 下午 / 晚上 三条泳道。
 * 「全天」不是第四个时段，它就是「上午 + 下午」：所以不单独占一条泳道，
 * 而是在上午、下午两格各铺一块，下午那块标「续」接上，一眼看出这条安排横跨两个时段 */
const CAL_LANES = ['morning', 'afternoon', 'evening'];
const CAL_LANE_HOURS = { morning: 4, afternoon: 4, evening: 4 };
const CAL_ALDAY_LANES = ['morning', 'afternoon'];
/* 某天某条泳道上该出现的安排：本时段自己的 + 全天的（上下午都算） */
function lanePlansOf(key, lane) {
  return plansOnSorted(key).filter(p => {
    const pd = periodOf(p);
    if (pd === lane) return true;
    return pd === 'allday' && CAL_ALDAY_LANES.indexOf(lane) >= 0;
  });
}
function wcalEventHtml(p, lane) {
  const proj = projectById(p.projectId);
  const leave = isLeave(p);
  const pd = periodOf(p);
  const allDay = pd === 'allday';
  // 全天安排的第二块（下午格）：接着上午那格显示，避免看成两条不同的事
  const cont = allDay && lane === 'afternoon';
  const projName = leave ? '请假 · ' + leaveLabel(p) : (proj ? proj.name : '未关联项目');
  const tip = [
    allDay ? '全天（上午 + 下午）' : PLAN_PERIOD[pd].label,
    projName,
    proj && proj.code ? proj.code : '',
    (PLAN_STATUS[p.status] || PLAN_STATUS.todo).label,
    staffLabel(p) ? '实施 ' + staffLabel(p) : ''
  ].filter(Boolean).join(' · ');
  const meta = allDay ? (cont ? '全天 · 续' : '全天 · ' + projName) : projName;
  /* 颜色只表状态：红 = 还没到，绿 = 已完成，紫 = 该做没做完；请假单独用青色 */
  const st = calStateMeta(p);
  const evColor = leave ? LEAVE_COLOR : st.color;
  return '<div class="wcal-ev is-' + st.cls + (leave ? ' is-leave' : '') +
    (allDay ? ' is-allday' : '') + (cont ? ' is-cont' : '') + '"' +
    ' data-action="edit-plan" data-id="' + esc(p.id) + '"' +
    ' title="' + esc(tip) + '" style="--ev:' + esc(evColor) + '">' +
    '<span class="wcal-ev-t">' + esc(mdText(p.title)) + '</span>' +
    '<span class="wcal-ev-m">' + esc(meta) + '</span></div>';
}
function weekCalendar() {
  const ks = weekKeys();
  const tk = todayKey();
  const head = '<div class="wcal-head"><div class="wcal-corner">时段</div>' +
    ks.map((k, i) => {
      const d = fromKey(k), today = k === tk, hi = HOL(k);
      const allOfDay = plansOn(k);
      const n = allOfDay.length;
      const outN = allOfDay.filter(isRetired).length;
      const open = logsOn(k).filter(logOpen).length;
      const meta = [
        hi && hi.tag ? '<b class="wcal-hol is-' + hi.kind + '">' + esc(hi.tag) + '</b>' : '',
        n ? n + ' 条安排' : '', outN ? outN + ' 退场' : '', open ? '待办 ' + open : ''
      ].filter(Boolean).join(' · ');
      return '<div class="wcal-dayhead' + (today ? ' is-today' : '') +
        (hi && hi.rest ? ' is-weekend' : '') +
        (hi && hi.kind === 'holiday' ? ' is-holiday' : '') +
        (hi && hi.kind === 'makeup' ? ' is-makeup' : '') + '"' +
        ' data-action="daily" data-date="' + k + '" title="' +
        esc(fmtFullCN(k) + ' · ' + (hi ? hi.tip : '') + ' · 点击查看当天安排与反馈') + '">' +
        '<span class="wcal-dow">' + WEEK_NAMES[i] + '</span>' +
        '<span class="wcal-date">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span>' + fbDotHtml(k) +
        (today ? '<span class="wcal-today">今天</span>' : '') +
        '<span class="wcal-count">' + (meta || '—') + '</span></div>';
    }).join('') + '</div>';

  let body = '';
  CAL_LANES.forEach(lane => {
    body += '<div class="wcal-lane"><span class="wcal-lane-name">' + PLAN_PERIOD[lane].label + '</span>' +
      '<span class="wcal-lane-hour">' + CAL_LANE_HOURS[lane] + 'h</span></div>';
    ks.forEach((k, i) => {
      /* 取消 / 顺延当天不再是待办，格子里不画；
         它们只在表头「N 退场」里计数，点那天看明细仍然能看到原记录 */
      const ps = lanePlansOf(k, lane).filter(p => !isRetired(p));
      const items = ps.slice(0, 4).map(p => wcalEventHtml(p, lane)).join('');
      const more = ps.length > 4
        ? '<button type="button" class="wcal-more" data-action="daily" data-date="' + k + '">还有 ' + (ps.length - 4) + ' 条</button>' : '';
      const cls = ['wcal-cell'];
      if (!ps.length) cls.push('is-empty');
      if (k === tk) cls.push('is-today');
      const hi = HOL(k);
      if (hi && hi.rest) cls.push('is-weekend');
      if (hi && hi.kind === 'holiday') cls.push('is-holiday');
      if (hi && hi.kind === 'makeup') cls.push('is-makeup');
      body += '<div class="' + cls.join(' ') + '">' + items + more +
        '<button type="button" class="wcal-add" data-action="new-plan" data-date="' + k + '" data-period="' + lane + '"' +
        ' title="在 ' + fmtFullCN(k) + ' ' + PLAN_PERIOD[lane].label + ' 新增安排">+</button></div>';
    });
  });
  return '<div class="cal-wrap"><div class="wcal">' + head + '<div class="wcal-body">' + body + '</div></div></div>';
}

/* 标准月历：周一为第一列，按整月铺满（4~6 行），带上下月溢出日
 * 按周查看时仍铺整月，只把本周 7 天高亮 —— 只给 7 个格子看不出"这个月还剩什么" */
function calEventHtml(p) {
  const proj = projectById(p.projectId);
  const leave = isLeave(p);
  const pk = periodOf(p);
  const pd = PLAN_PERIOD[pk] || PLAN_PERIOD.allday;
  const pdName = PLAN_STATUS[p.status] ? PLAN_STATUS[p.status].label : '';
  const tip = [
    leave ? '请假 · ' + leaveLabel(p) : (proj ? proj.name : '未关联项目'),
    proj && proj.code ? proj.code : '',
    pd.label, pdName,
    staffLabel(p) ? '实施 ' + staffLabel(p) : ''
  ].filter(Boolean).join(' · ');
  /* 底色 = 状态色（红 / 绿 / 紫），左侧色条同色：一块只留一个主导色，
     项目名和编号退到 title 里，才不会红一块绿一块看不出做没做完 */
  const st = calStateMeta(p);
  const evColor = leave ? LEAVE_COLOR : st.color;
  return '<div class="mcal-ev is-' + st.cls + (leave ? ' is-leave' : '') +
    '" style="--ev:' + esc(evColor) + '" data-action="edit-plan" data-id="' + esc(p.id) + '" title="' + esc(tip) + '">' +
    '<i class="mcal-ev-bar"></i>' +
    '<span class="mcal-ev-p mcal-p-' + pk + '">' + pd.label.slice(0, 1) + '</span>' +
    '<span class="mcal-ev-txt">' + esc(mdText(p.title)) + '</span>' +
    '</div>';
}
function calendarGrid() {
  const anchor = state.planRange === 'week' ? state.weekStart : state.monthStart;
  const y = anchor.getFullYear(), m = anchor.getMonth();
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;                       // 周一起始的偏移
  const dim = new Date(y, m + 1, 0).getDate();
  const rows = Math.ceil((lead + dim) / 7) || 5;
  const start = addDays(first, -lead);
  const tk = todayKey();
  const focus = state.planRange === 'week' ? weekKeys() : [];
  const mp = y + '-' + pad(m + 1) + '-';

  const head = '<div class="mcal-head">' + WEEK_NAMES.map((n, i) =>
    '<span class="' + (i >= 5 ? 'is-weekend' : '') + '">' + n + '</span>').join('') + '</div>';

  let cells = '';
  for (let i = 0; i < rows * 7; i++) {
    const d = addDays(start, i);
    const k = toKey(d);
    const allPlans = plansOnSorted(k);
    const ps = allPlans.filter(p => !isRetired(p));
    const outN = allPlans.length - ps.length;
    const openItems = logsOn(k).filter(logOpen);
    const hi = HOL(k);
    const cls = ['mcal-cell'];
    if (k.indexOf(mp) !== 0) cls.push('is-out');
    if (hi && hi.rest) cls.push('is-weekend');
    if (hi && hi.kind === 'holiday') cls.push('is-holiday');
    if (hi && hi.kind === 'makeup') cls.push('is-makeup');
    if (k === tk) cls.push('is-today');
    if (focus.indexOf(k) >= 0) cls.push('is-focus');

    // 一天最多铺 3 条安排，其余收进「还有 N 条」，格子不会被撑爆
    const evs = ps.slice(0, 3).map(calEventHtml).join('');
    const more = ps.length > 3
      ? '<button type="button" class="mcal-more" data-action="daily" data-date="' + k + '">还有 ' + (ps.length - 3) + ' 条</button>' : '';
    // 当天的待办 / 问题 / 备忘压缩成计数 chip，点开就是当日明细
    const chips = ['issue', 'todo', 'memo'].map(kk => {
      const n = openItems.filter(l => (l.kind || 'issue') === kk).length;
      if (!n) return '';
      return '<span class="item-chip ic-' + kk + '" data-action="daily" data-date="' + k + '" title="' +
        esc(LOG_KIND[kk].label + ' ' + n + ' 条，点击查看当日明细') + '">' + LOG_KIND[kk].label + ' ' + n + '</span>';
    }).join('') +
      /* 取消 / 顺延不画在格子里（当天已经不是待办），只留一个计数，点开当天明细还能看到原记录 */
      (outN ? '<span class="item-chip ic-out" data-action="daily" data-date="' + k + '" title="' +
        esc('有 ' + outN + ' 条已取消 / 已顺延，当天不算待办；点开可以看原记录挪去了哪') + '">退场 ' + outN + '</span>' : '');

    cells += '<div class="' + cls.join(' ') + '">' +
      '<div class="mcal-top"><span class="mcal-num">' + d.getDate() + '</span>' + holBadgeHtml(k) + fbDotHtml(k) +
        '<button type="button" class="mcal-add" data-action="new-plan" data-date="' + k + '" title="在 ' + fmtFullCN(k) + ' 新增安排">+</button></div>' +
      '<div class="mcal-list">' + evs + more + '</div>' +
      (chips ? '<div class="mcal-foot">' + chips + '</div>' : '') +
      '</div>';
  }

  return '<div class="cal-wrap"><div class="mcal">' + head + '<div class="mcal-body">' + cells + '</div></div></div>';
}
function periodOptions(sel) {
  return Object.keys(PLAN_PERIOD).map(k =>
    '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + PLAN_PERIOD[k].label + '</option>').join('');
}
/* 表格视图：按日期逐行铺开（周 / 月通用），有安排则一天可占多行，空白日期保留一行方便直接填写 */
function planTableBody(keys, opt) {
  opt = opt || {};
  const heads = ['日期 / 星期', '时段', '客户名称', '项目编号', '项目名称', '项目经理', '实施人员',
    '工作内容', '状态', 'CASE / 现场情况', '遗留问题', '备注', '复核', '操作'];
  /* 隐藏列用 CSS display:none，colspan 与表格最小宽度跟着可见列数走，避免空白行撑出多余的格。
   * 日期与星期合并成一个跨行单元格，所以空白行只扣掉首列（full - 1）。 */
  const full = planColVisibleCount(), rest = Math.max(1, full - 1);
  /* 排期只用两种入口：日期列的「+全天 / +上午…」快加，和右上角「新增安排」。
   * 原来那条「快速填一行」独占一整行，字段和新增弹窗完全重复，已去掉。 */
  const noProjTip = DATA.projects.length ? ''
    : '<div class="info-tip">还没有项目档案，请先在「项目档案」新建后再填写工作安排表格。</div>';

  // 按月查看时按自然周分组，跨周也看得清节奏
  const groups = [];
  keys.forEach(k => {
    const g = toKey(mondayOf(fromKey(k)));
    if (!groups.length || groups[groups.length - 1].g !== g) groups.push({ g: g, keys: [] });
    groups[groups.length - 1].keys.push(k);
  });
  const multiDay = keys.length > 7;
  const rows = groups.map((grp, gi) => {
    const groupHead = (opt.group && multiDay)
      ? '<tr class="wk-group"><td colspan="' + full + '" data-colspan-full><b>第 ' + (gi + 1) + ' 周</b>' +
        '<span>' + (grp.keys.length > 1
          ? fmtCN(grp.keys[0]) + ' — ' + fmtCN(grp.keys[grp.keys.length - 1])
          : fmtCN(grp.keys[0])) + '</span>' +
        '<span class="wk-group-count">' + grp.keys.reduce((n, k) => n + plansOn(k).filter(p => !isRetired(p)).length, 0) + ' 条安排</span></td></tr>'
      : '';
    return groupHead + grp.keys.map((k, ki) => {
      /* 取消 / 顺延的原条已经退场：表格里不再占一行，来源写进新安排的备注 */
      const ps = plansOnSorted(k).filter(p => !isRetired(p));
      const isToday = k === todayKey();
      const dow = dowOf(k);
      const n = Math.max(1, ps.length);
      const hi = HOL(k);
      /* 周末底色只给「真的休息」的那天：调休补班的周六不上灰底，反而要能一眼看出是上班日。
       * wk-dow-0..6 给日期列一根星期色条，相邻日期再加斑马纹，宽表里扫一眼就能分出是哪天。 */
      const rowCls = (isToday ? 'wk-today ' : '') + (hi && hi.rest ? 'wk-weekend ' : '') +
        (hi && hi.kind === 'holiday' ? 'wk-holiday ' : '') + (hi && hi.kind === 'makeup' ? 'wk-makeup ' : '') +
        ' wk-dow-' + dow + (ki % 2 ? ' wk-alt' : '');
      return Array.from({ length: n }, (_, idx) => {
        const p = ps[idx];
        let h = '<tr class="' + rowCls + (p ? '' : ' wk-blank') + '">';
        if (idx === 0) {
          /* 日期与星期合成一个跨行单元格：原来是两列，宽表横向滚动时白占 92px。
           * 星期、今天标签、反馈入口、事项徽标、快速添加都收在这一格里，信息一条不少。 */
          const kd = fromKey(k);
          h += '<td class="wk-date" rowspan="' + n + '">' +
            /* 上半部分 2×2：左上年份 / 右上「星期」标签 / 左下月日 / 右下星期简称，中间竖线分隔 */
            '<div class="wk-date-top">' +
              '<div class="wk-date-year">' + kd.getFullYear() + '</div>' +
              '<div class="wk-date-dow-label">星期</div>' +
              '<div class="wk-date-main" title="' + esc(fmtFullCN(k)) + '">' +
                ((kd.getMonth() + 1) + '月' + kd.getDate()) + fbDotHtml(k) + '</div>' +
              '<div class="wk-date-dow">' + WEEK_SHORT_NAMES[dow] +
                (hi && hi.tag ? '<b class="wk-hol-word is-' + hi.kind + '">' + esc(hi.tag) + '</b>' : '') + '</div>' +
            '</div>' +
            '<div class="wk-date-tags">' + (isToday ? '<span class="tag tag-blue">今天</span>' : '') +
              (hi && hi.kind === 'holiday' && hi.span && hi.span.days > 1
                ? '<span class="tag tag-gray">第 ' + hi.span.index + '/' + hi.span.days + ' 天</span>' : '') +
              '<button class="wk-daily" data-action="daily" data-date="' + k + '">反馈 / 事项</button></div>' +
            itemBadgesHtml(k) +
            '<div class="wk-add-group">' + Object.keys(PLAN_PERIOD).map(pk =>
              '<button class="wk-add-mini" data-action="new-plan" data-date="' + k + '" data-period="' + pk + '" title="直接新增' + PLAN_PERIOD[pk].label + '安排">+' + PLAN_PERIOD[pk].label + '</button>').join('') + '</div></td>';
        }
        if (!p) {
          h += '<td colspan="' + rest + '" data-colspan-rest class="wk-empty-cell">当天暂无安排　' +
            '<button class="wk-add" data-action="new-plan" data-date="' + k + '">+ 按上午 / 下午 / 晚上填写</button></td>';
        } else {
          const proj = projectById(p.projectId);
          const rv = reviewStats([p]);
          const caseVal = caseTextOf(p);
          const fbAt = p.feedback && p.feedback.at;
          h +=
            '<td class="wk-period"><select class="period-select p-' + periodOf(p) + '" data-plan-period="' + esc(p.id) + '" title="点击快速改时段">' + periodOptions(periodOf(p)) + '</select>' +
              (slotPlans(p).length > 1 ? '<div class="cell-sub wk-slot-sub" title="同一时段 ' + slotPlans(p).length +
                ' 条安排，工时按这一段合计">×' + slotPlans(p).length + ' · ' +
                (hoursFilled(p) ? slotHours(p) + 'h' : '待填') + '</div>' : '') + '</td>' +
            '<td class="wk-nowrap" data-col="client">' + esc(proj ? (proj.client.company || '未填客户名称') : '—') + '</td>' +
            '<td class="wk-mono" data-col="code">' + esc(proj ? proj.code : '') + '</td>' +
            '<td class="wk-proj" data-col="proj">' + (isLeave(p)
              ? '<span class="tag tag-purple">请假 · ' + esc(leaveLabel(p)) + '</span>'
              : '<i class="dot" style="background:' + esc(proj ? proj.color : '#b9c2d0') + '"></i>' + esc(proj ? proj.name : '未关联项目档案')) + '</td>' +
            '<td data-col="manager">' + esc(proj ? managerLabel(proj) : '') + '</td>' +
            '<td class="wk-staff" data-col="staff">' + staffChips(p) + '</td>' +
            '<td class="wk-work"><button class="wk-link" data-action="edit-plan" data-id="' + esc(p.id) + '" title="点击编辑这条安排">' + esc(mdText(p.title)) + '</button>' + issueBadgeHtml(p) + '</td>' +
            '<td><select class="cell-select st-' + esc(p.status) + '" data-plan-status="' + esc(p.id) + '" title="点击快速改状态">' + optionList(PLAN_STATUS, p.status) + '</select></td>' +
            /* 这三列就是反馈窗里的三块内容：点格子直接进反馈编辑，保存后回到这里看 */
            '<td class="wk-text wk-fb" data-action="plan-feedback" data-id="' + esc(p.id) + '"' +
              ' title="点击填写 / 编辑这条的反馈（CASE / 现场情况）">' +
              (caseVal ? '<span class="wk-clamp">' + nl(cellText(caseVal)) + '</span>' : '<span class="wk-fb-empty">' + icon('plus') + '填写反馈</span>') + '</td>' +
            '<td class="wk-text wk-fb" data-action="plan-feedback" data-id="' + esc(p.id) + '"' +
              ' title="点击编辑遗留问题（与工作反馈同一处）">' + leftoverCellHtml(p) + '</td>' +
            '<td class="wk-text wk-fb" data-action="plan-feedback" data-id="' + esc(p.id) + '"' +
              ' title="点击编辑备注 / 交付说明（与工作反馈同一处）">' +
              (p.note ? '<span class="wk-clamp">' + nl(cellText(p.note)) + '</span>' : '<span class="muted">—</span>') + '</td>' +
            /* 请假不参与派单 / 打卡 / 工时复核，这一列直接说明，别摆三个红点唬人 */
            '<td class="wk-review">' + (isLeave(p)
              ? '<span class="cell-sub">请假 · 不参与复核</span>'
              : '<span class="review-pills">' +
                  REVIEW_ITEMS.map(it => {
                    const st = reviewStateOf(p, it.key);
                    return '<span class="rv-pill ' + reviewStateCls(st) + '" title="' + it.full + ' ' + rvLabel(it.key, st) + '">' +
                      it.label.charAt(0) + '</span>';
                  }).join('') + '</span>' +
                  '<span class="cell-sub">' + (reviewComplete(p) ? '已复核' : '未复核') + '</span>') + '</td>' +
            '<td class="wk-ops">' + (isLeave(p) ? '' :
              '<button class="icon-btn" data-action="review-plan" data-id="' + esc(p.id) + '" title="复核打卡 / 工时 / 派单">' + icon('clipboard') + '</button>') +
            '<button class="icon-btn wk-fb-btn' + (fbAt ? ' is-on' : '') + '" data-action="plan-feedback" data-id="' + esc(p.id) +
              '" title="' + esc(fbAt ? '查看 / 编辑反馈（' + fmtTime(fbAt) + ' 交代过）' : '填写工作反馈：CASE / 遗留问题 / 备注') + '">' + icon('chat') + '</button>' +
            '<button class="icon-btn" data-action="edit-plan" data-id="' + esc(p.id) + '" title="编辑安排（项目 / 日期 / 时段 / 人员 / 工时）">' + icon('edit') + '</button>' +
            '<button class="icon-btn" data-action="delete-plan" data-id="' + esc(p.id) + '" title="删除">' + icon('trash') + '</button></td>';
        }
        return h + '</tr>';
      }).join('');
    }).join('');
  }).join('');

  /* 表格框本身就是滚动盒子（见 #weekTableWrap）：高度封顶、表头吸顶，
   * 横竖滚动条都固定在框边上，不再需要顶部那条假滚动条。 */
  return noProjTip + '<div class="card table-wrap" id="weekTableWrap"><table class="week-table ' +
    planTableHiddenCls() + '" style="min-width:' + planTableMinWidth() + 'px"><thead><tr>' +
    heads.map((x, i) => '<th data-col="' + PLAN_HEAD_KEYS[i] + '">' + x + '</th>').join('') +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}

/* 年度视图：12 个月逐月汇总，点一行跳到该月明细 */
function yearBody() {
  const y = state.planYear;
  const yp = plansInRange();
  const st = reviewStats(yp);
  const yrs = SettleCore.resultStats(yp);
  const done = yrs.basisDone;
  const rate = yrs.rate;
  const months = Array.from({ length: 12 }, (_, m) => {
    const start = new Date(y, m, 1);
    const keys = monthKeysOf(start);
    const set = {};
    keys.forEach(k => { set[k] = 1; });
    const ps = yp.filter(p => set[p.date]);
    const ms = reviewStats(ps);
    const mrs = SettleCore.resultStats(ps);
    const mdone = mrs.basisDone;
    const mrate = mrs.rate;
    const sf = slotFillStats(ps);
    const projs = new Set(ps.map(p => p.projectId)).size;
    const staff = new Set();
    ps.forEach(p => staffIdsOf(p).forEach(id => staff.add(id)));
    return '<tr class="' + (m === state.monthStart.getMonth() && y === state.monthStart.getFullYear() ? 'wk-today' : '') + '">' +
      '<td class="wk-mono"><b>' + (m + 1) + ' 月</b></td>' +
      '<td>' + mrs.basis + '</td><td>' + mdone + '</td>' +
      '<td><div class="year-bar"><i style="width:' + mrate + '%"></i><span>' + mrate + '%</span></div></td>' +
      '<td>' + (ms.checkin.yes + '/' + ms.total) + '</td>' +
      '<td>' + (sf.filled + '/' + sf.total) + '</td>' +
      '<td>' + (ms.dispatch.yes + '/' + ms.total) + '</td>' +
      '<td>' + (ms.pending ? '<span class="tag tag-orange">' + ms.pending + ' 待复核</span>' : '<span class="tag tag-green">已复核</span>') + '</td>' +
      '<td>' + (ms.bad ? '<span class="tag tag-red">' + ms.bad + ' 异常</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + projs + ' 个 / ' + staff.size + ' 人</td>' +
      '<td class="wk-ops"><button class="btn btn-sm" data-action="open-month" data-month="' + (m + 1) + '">查看本月</button>' +
      '<button class="icon-btn" data-action="open-review" data-month="' + (m + 1) + '" title="复核本月">' + icon('clipboard') + '</button></td></tr>';
  }).join('');

  return '<div class="stat-grid stat-grid-4">' +
      '<div class="stat-card"><div class="stat-top"><span>全年有效安排</span><span class="stat-ico bg-blue">' + icon('calendar') + '</span></div><div class="stat-value">' + yrs.basis + '</div><div class="stat-foot">共 ' + yp.length + ' 条 · 请假 ' + yp.filter(isLeave).length + ' · 退场 ' + yrs.retired + ' · 已完成 ' + done + ' 项 · 完成率 ' + rate + '%</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>复核完成率</span><span class="stat-ico bg-green">' + icon('clipboard') + '</span></div><div class="stat-value">' + st.rate + '%</div><div class="stat-foot">已复核 ' + st.done + ' / ' + st.total + ' 条</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>打卡 / 工时 / 派单</span><span class="stat-ico bg-blue">' + icon('check') + '</span></div><div class="stat-value">' + st.checkin.rate + '%</div><div class="stat-foot">工时 ' + st.hours.rate + '% · 派单 ' + st.dispatch.rate + '%（已…占比）</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>待复核 / 异常</span><span class="stat-ico ' + (st.pending || st.bad ? 'bg-red' : 'bg-green') + '">' + icon('alert') + '</span></div><div class="stat-value">' + st.pending + ' / ' + st.bad + '</div><div class="stat-foot">异常指未打卡、未填工时或未派单</div></div>' +
    '</div>' +
    '<div class="card" style="overflow-x:auto"><table class="issue-table year-table"><thead><tr>' +
    '<th>月份</th><th>安排数</th><th>已完成</th><th>完成率</th><th>打卡符合</th><th>工时填报</th><th>派单符合</th><th>复核状态</th><th>异常</th><th>涉及项目 / 人员</th><th>操作</th>' +
    '</tr></thead><tbody>' + months + '</tbody></table></div>' +
    '<div class="hint-bar">按年查看是 12 个月的汇总口径：点「查看本月」进入该月明细表，点复核图标直接进入该月复核。' +
    '完成率 / 安排数 / 复核分母都只算有效安排（请假、取消、顺延原条不计入，顺延只算链尾，部分完成折半）；' +
    '「工时填报」按日期 + 时段计，同一时段多条安排只算一格。</div>';
}

/* 待复核条数：以前挂在模式条上，模式条去掉后改挂右上角「工作复核」按钮，提醒一点不丢 */
function pendingReviewBadgeHtml() {
  const n = DATA.plans.filter(p => !isConfirmed(p) && p.date <= todayKey()).length;
  return n ? '<span class="mode-count">' + n + ' 待复核</span>' : '';
}
/* 右上角「请假记录」上的当月条数，和待复核角标同一个样式，一眼知道这个月有没有人请假 */
function leaveCountBadgeHtml() {
  const m = todayKey().slice(0, 7);
  const n = DATA.plans.filter(p => isLeave(p) && String(p.date).slice(0, 7) === m).length;
  return n ? '<span class="mode-count">' + n + ' 条</span>' : '';
}
/* ============ 工作安排右侧的待办栏 ============ */
/* 折叠状态单独存 localStorage：跟「列显示」一样只是界面习惯，清业务数据不该顺带把它重置 */
const TODO_SIDE_KEY = 'pwb_todo_side_v1';
function todoSideOpen() {
  try { return localStorage.getItem(TODO_SIDE_KEY) !== '0'; } catch (e) { return true; }
}
function setTodoSide(open) {
  try { localStorage.setItem(TODO_SIDE_KEY, open ? '1' : '0'); } catch (e) { /* 存不了就只在本页生效 */ }
  render();
}
/* 待办挂在哪些安排上：优先取今天及以后最近的那天，全部过期就退回最后一天 */
function logNextPlanDate(l) {
  const ds = (l.planIds || []).map(id => (DATA.plans.find(p => p.id === id) || {}).date).filter(Boolean).sort();
  const today = todayKey();
  return ds.find(d => d >= today) || ds[ds.length - 1] || '';
}
function todoSideRowHtml(l) {
  const proj = projectById(l.projectId);
  const next = logNextPlanDate(l);
  const idle = staleDaysOf(l);
  /* 未排期 / 已排期已经由分组标题说明了，行里只留「哪天 · 哪个项目 · 多久没动」，不再重复一遍。
   * 项目名可能很长，单独给个可省略的槽位，整行始终压成一行 */
  const meta = [];
  if (next) {
    const n = daysUntil(next);
    meta.push({ text: fmtCN(next) + (n < 0 ? '（已过期）' : n === 0 ? '（今天）' : '') });
  }
  meta.push({ cls: 'ts-proj', text: proj && proj.name ? proj.name : '未关联项目' });
  if (idle >= 7) meta.push({ text: idle + ' 天未动' });
  return '<div class="ts-row">' +
    '<button type="button" class="ts-check" data-action="todo-side-done" data-id="' + esc(l.id) + '"' +
      ' title="标记已完成（跟进流水里会留一条记录）"></button>' +
    '<div class="ts-main">' +
      '<button type="button" class="ts-title" data-action="open-issue" data-id="' + esc(l.id) + '"' +
        ' title="点击查看跟进记录">' + esc(l.title) + '</button>' +
      '<div class="ts-meta">' + meta.map(x => '<span' + (x.cls ? ' class="' + x.cls + '"' : '') + '>' + esc(x.text) + '</span>')
        .join('<i>·</i>') + '</div>' +
    '</div>' +
    '<button type="button" class="icon-btn ts-sched" data-action="schedule-log" data-id="' + esc(l.id) + '"' +
      ' title="排到某一天">' + icon('calendar') + '</button>' +
  '</div>';
}
/* ---------- 问题：需要多轮跟进到解决的那种，按「多久没动」排，先催办 ---------- */
function todoSideIssueRowHtml(l) {
  const proj = projectById(l.projectId);
  const idle = staleDaysOf(l);
  const st = LOG_STATUS[l.status] || LOG_STATUS.open;
  const meta = [{ cls: 'ts-st', text: st.label }];
  meta.push({ cls: 'ts-proj', text: proj && proj.name ? proj.name : '未关联项目' });
  meta.push({ text: idle >= 1 ? idle + ' 天未跟进' : '今天跟进过' });
  return '<div class="ts-row ts-row-issue">' +
    '<i class="ts-dot' + (idle >= STALE_DAYS ? ' is-stale' : '') + '"></i>' +
    '<div class="ts-main">' +
      '<button type="button" class="ts-title" data-action="open-issue" data-id="' + esc(l.id) + '"' +
        ' title="点击查看跟进记录">' + esc(l.title) + '</button>' +
      '<div class="ts-meta">' + meta.map(x => '<span' + (x.cls ? ' class="' + x.cls + '"' : '') + '>' + esc(x.text) + '</span>')
        .join('<i>·</i>') + '</div>' +
    '</div>' +
    '<button type="button" class="icon-btn ts-sched" data-action="open-issue" data-id="' + esc(l.id) + '"' +
      ' title="跟进 / 记一条进展">' + icon('chat') + '</button>' +
  '</div>';
}
/* ---------- 安排：未来已排好的活（今天及以后、未完成、非请假 / 退场），按日期时间排 ---------- */
function todoSidePlans() {
  const today = todayKey();
  return DATA.plans.filter(p => p.date && p.date >= today && agendaOpen(p))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
}
/* 侧栏里用「今天 / 明天 / 周X」说，比月日更贴节奏；更远的仍写几月几日 */
function planSideDayLabel(k) {
  const n = daysUntil(k);
  if (n === 0) return '今天';
  return aheadDayLabel(k);
}
function todoSidePlanRowHtml(p) {
  const proj = projectById(p.projectId);
  const pd = PLAN_PERIOD[periodOf(p)] || {};
  const leave = isLeave(p);
  const meta = [{ text: planSideDayLabel(p.date) }];
  if (pd.label) meta.push({ text: pd.label });
  meta.push({ cls: 'ts-proj', text: proj && proj.name ? proj.name : '未关联项目' });
  return '<div class="ts-row ts-row-plan">' +
    '<i class="ts-bar" style="background:' + esc(leave ? LEAVE_COLOR : ((proj && proj.color) || '#b9c2d0')) + '"></i>' +
    '<div class="ts-main">' +
      '<button type="button" class="ts-title" data-action="edit-plan" data-id="' + esc(p.id) + '"' +
        ' title="点击编辑这条安排">' + esc(mdText(p.title)) + '</button>' +
      '<div class="ts-meta">' + meta.map(x => '<span' + (x.cls ? ' class="' + x.cls + '"' : '') + '>' + esc(x.text) + '</span>')
        .join('<i>·</i>') + '</div>' +
    '</div>' +
    '<button type="button" class="icon-btn ts-sched" data-action="edit-plan" data-id="' + esc(p.id) + '"' +
      ' title="编辑这条安排">' + icon('edit') + '</button>' +
  '</div>';
}
/* 三个页签：待办 / 问题 / 安排（未来的）。切换状态同样只是界面习惯，存本地 */
const TODO_SIDE_TAB_KEY = 'pwb_todo_side_tab_v1';
const TODO_SIDE_TABS = ['todo', 'issue', 'plan'];
function todoSideTab() {
  try {
    const v = localStorage.getItem(TODO_SIDE_TAB_KEY) || '';
    return TODO_SIDE_TABS.indexOf(v) >= 0 ? v : 'todo';
  } catch (e) { return 'todo'; }
}
function setTodoSideTab(t) {
  try { localStorage.setItem(TODO_SIDE_TAB_KEY, t); } catch (e) { /* 存不了就只在本页生效 */ }
  render();
}
function todoSidebarHtml() {
  const tab = todoSideTab();
  const byIdle = (a, b) => lastFollowAt(a) - lastFollowAt(b);   // 先看久没动的，免得一直沉在下面
  const todos = openTodos();
  const issues = openIssueOnly();
  const plans = todoSidePlans();
  const counts = { todo: todos.length, issue: issues.length, plan: plans.length };

  let body = '';
  let groups = [];
  if (tab === 'issue') {
    const stale = issues.filter(isStale).sort((a, b) => staleDaysOf(b) - staleDaysOf(a));
    const rest = issues.filter(l => !isStale(l)).sort(byIdle);
    if (stale.length) groups.push({ title: '待催办', n: stale.length, rows: stale.map(todoSideIssueRowHtml) });
    if (rest.length) groups.push({ title: '跟进中', n: rest.length, rows: rest.map(todoSideIssueRowHtml) });
    body = groups.length
      ? groups.map(g => '<div class="ts-sec"><span>' + g.title + '</span><b>' + g.n + '</b></div>' + g.rows.join('')).join('')
      : '<div class="ts-empty">没有未解决的问题<div class="ts-empty-tip">需要多轮跟进的活记成「问题」，会一直留在这里直到标为已解决</div></div>';
  } else if (tab === 'plan') {
    /* 按「今天 / 明天 / 之后」切三档：未来几天的安排一眼看清，不用逐条读日期 */
    const dayGroups = [];
    plans.forEach(p => {
      const n = daysUntil(p.date);
      const key = n === 0 ? '今天' : n === 1 ? '明天' : '之后';
      const g = dayGroups.filter(x => x.title === key)[0];
      if (g) g.rows.push(todoSidePlanRowHtml(p)); else dayGroups.push({ title: key, rows: [todoSidePlanRowHtml(p)] });
    });
    body = dayGroups.length
      ? dayGroups.map(g => '<div class="ts-sec"><span>' + g.title + '</span><b>' + g.rows.length + '</b></div>' + g.rows.join('')).join('')
      : '<div class="ts-empty">接下来没有安排<div class="ts-empty-tip">点右上角「+」记一条，或去工作安排里排期</div></div>';
  } else {
    /* openTodos 已经剔除已排期的，这里只剩真正还没落到日历上的待办 */
    const unplanned = todos.slice().sort(byIdle);
    if (unplanned.length) groups.push({ title: '待排期', n: unplanned.length, rows: unplanned.map(todoSideRowHtml) });
    body = groups.length
      ? groups.map(g => '<div class="ts-sec"><span>' + g.title + '</span><b>' + g.n + '</b></div>' + g.rows.join('')).join('')
      : '<div class="ts-empty">没有未完成的待办<div class="ts-empty-tip">点右上角「+」记一条，或在某条安排的遗留事项里登记；排到期的事项到「安排」里看</div></div>';
  }

  const tabName = { todo: '待办', issue: '问题', plan: '安排' }[tab];
  const addBtn = tab === 'plan'
    ? '<button type="button" class="icon-btn" data-action="new-plan" title="新增安排">' + icon('plus') + '</button>'
    : '<button type="button" class="icon-btn" data-action="new-log" data-kind="' + (tab === 'issue' ? 'issue' : 'todo') + '"' +
      ' title="' + (tab === 'issue' ? '新增问题' : '新增待办') + '">' + icon('plus') + '</button>';
  const foot = tab === 'issue'
    ? '<button type="button" class="ts-all" data-action="goto" data-view="ops" data-ops-tab="list">查看全部问题' +
      (counts.issue ? '（' + counts.issue + '）' : '') + '</button>'
    : tab === 'plan'
    ? '<button type="button" class="ts-all" data-action="goto" data-view="calendar">打开工作安排</button>'
    : '<button type="button" class="ts-all" data-action="goto" data-view="issues" data-tab="todo">查看全部待办' +
      (counts.todo ? '（' + counts.todo + '）' : '') + '</button>';

  return '<aside class="todo-side" aria-label="待办 / 问题 / 安排">' +
    '<div class="ts-head"><div class="ts-head-top">' +
      '<span class="ts-head-title">' + tabName + ' <b>' + counts[tab] + '</b></span>' +
      '<span class="ts-head-acts">' + addBtn +
        '<button type="button" class="icon-btn" data-action="todo-side-toggle" title="收起侧栏">' + icon('right') + '</button>' +
      '</span></div>' +
      '<div class="ts-tabs" role="tablist">' +
        [['todo', '待办'], ['issue', '问题'], ['plan', '安排']].map(([k, label]) =>
          '<button type="button" role="tab" class="ts-tab' + (tab === k ? ' active' : '') + '"' +
            ' aria-selected="' + (tab === k) + '" data-action="todo-side-tab" data-tab="' + k + '">' +
            label + (counts[k] ? '<b>' + counts[k] + '</b>' : '') + '</button>').join('') +
      '</div></div>' +
    '<div class="ts-body">' + body + '</div>' +
    foot +
  '</aside>';
}
function calendarBody() {
  /* 工作安排 ↔ 工作复核 的切换已经在右上角（工作复核 / 返回工作安排），不再在正文顶端重复一条模式条 */
  const open = todoSideOpen();
  const n = openTodos().length;
  /* 收起时不能在右边留一条占位的竖标签（会白拿走一列宽度）：
   * 展开入口改成工具栏右上角的一枚小按钮，日历直接拿到整行宽度 */
  const todoBtn = open ? '' :
    '<button class="btn btn-sm todo-open-btn" data-action="todo-side-toggle"' +
      ' data-tip="展开右侧待办栏">' + icon('clipboard') + '待办' +
      (n ? '<b>' + n + '</b>' : '') + '</button>';
  let inner;
  if (state.planRange === 'year') inner = weekToolbar(todoBtn) + yearBody();
  else {
    const keys = rangeKeys();
    const table = planTableBody(keys, { group: state.planRange === 'month' });
    if (state.weekView === 'table') inner = weekToolbar(todoBtn) + table;
    // 参考 Outlook：按周是「7 天 × 时段」的周视图，按月是整月网格
    else inner = weekToolbar(todoBtn) + (state.planRange === 'week' ? weekCalendar() : calendarGrid());
  }
  /* 右侧待办栏：跟 Outlook 的「待办」侧栏一个意思，随时点开跟进；收起时整条移出，不占位 */
  return '<div class="cal-shell' + (open ? '' : ' is-collapsed') + '">' +
    '<div class="cal-main">' + inner + '</div>' +
    (open ? todoSidebarHtml() : '') +
  '</div>';
}

/* ============ 视图：项目档案 ============ */
/* 项目档案：默认表格总览，点一行进完整档案，档案页可返回表格（与工作安排「列表 → 详情 → 返回」一致） */
function projectsBody() {
  return state.projectView === 'detail' ? projectsDetailBody() : projectsTableBody();
}

function projectsTableBody() {
  const kw = state.projectKeyword;
  const fs = state.projectStatus || 'all';
  const act = projectActivityMap();
  const shown = sortProjectsByActivity(DATA.projects.filter(p =>
    (fs === 'all' || p.status === fs) && projectMatches(p, kw)));
  const seg = '<div class="seg">' +
    [['all', '全部']].concat(Object.keys(PROJ_STATUS).map(k => [k, PROJ_STATUS[k].label]))
      .map(([k, label]) => '<button class="' + (fs === k ? 'active' : '') + '" data-action="project-status" data-value="' + k + '">' + label + '</button>').join('') + '</div>';
  const search = '<input class="search-input" id="projectSearch" type="search" placeholder="搜索名称 / 编号 / 经理 / 客户 / 参与人员" value="' + esc(kw) + '">';
  const stats = '<div class="person-stats">' +
    [['项目总数', DATA.projects.length],
     ['进行中', DATA.projects.filter(p => p.status === 'active').length],
     ['已结项', DATA.projects.filter(p => p.status === 'done').length],
     ['暂停', DATA.projects.filter(p => p.status === 'paused').length]]
      .map(([k, v]) => '<div class="card person-stat"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>';
  const rows = shown.length ? shown.map(p => {
    const pc = progressOf(p.id);
    const ps = plansOf(p.id);
    const ls = logsOf(p.id);
    const openIssueN = ls.filter(l => isIssue(l) && logOpen(l)).length;
    const openTodoN = ls.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l)).length;
    const pa = assetsOf(p.id), ca = accountsOf(p.id);
    return '<tr>' +
      '<td><div class="person-cell"><span class="dot" style="background:' + esc(p.color) + '"></span><div>' +
        '<button class="link-btn proj-open" data-action="select-project" data-id="' + esc(p.id) + '" title="打开完整档案">' + esc(p.name) + '</button>' +
        '<div class="cell-sub mono">' + esc(p.code || '无编号') + '</div></div></div></td>' +
      '<td>' + esc(p.client.company || '—') + (p.client.contact ? '<div class="cell-sub">' + esc(p.client.contact) + '</div>' : '') + '</td>' +
      '<td>' + esc(managerLabel(p) || '—') + (p.managerPhone ? '<div class="cell-sub">' + esc(p.managerPhone) + '</div>' : '') + '</td>' +
      '<td>' + tagOf(PROJ_STATUS, p.status) + '</td>' +
      '<td><div class="proj-progress"><div class="mini-track"><i style="width:' + pc + '%;background:' + esc(p.color) + '"></i></div><span>' + pc + '%</span></div></td>' +
      '<td>' + ps.length + ' 安排' + (openIssueN ? '<div class="cell-sub">' + openIssueN + ' 个未结问题</div>' : '') +
        (openTodoN ? '<div class="cell-sub">' + openTodoN + ' 条待办</div>' : '') + '</td>' +
      '<td>' + pa.length + ' 设备<div class="cell-sub">' + ca.length + ' 账号</div></td>' +
      '<td>' + esc(p.startDate || '—') + (p.dueDate ? '<div class="cell-sub">预计 ' + esc(p.dueDate) + '</div>' : '') + '</td>' +
      '<td class="nowrap">' + (() => {
        const at = act.get(p.id) || 0;
        if (!at) return '<span class="muted">暂无</span>';
        return '<span title="' + esc(fmtTime(at)) + '">' + esc(fmtAgo(at)) + '</span>';
      })() + '</td>' +
      '<td class="nowrap"><button class="icon-btn" data-action="edit-project" data-id="' + esc(p.id) + '" title="编辑">' + icon('edit') + '</button>' +
        '<button class="icon-btn" data-action="project-report" data-id="' + esc(p.id) + '" data-value="cutover" title="生成报告">' + icon('clipboard') + '</button></td>' +
      '</tr>';
  }).join('') : '<tr><td colspan="10">' + emptyBox(DATA.projects.length ? '没有匹配的项目' : '还没有项目档案',
      DATA.projects.length ? '换个关键词或筛选条件试试' : '点击右上角「新建项目档案」，或从 Excel 导入') + '</td></tr>';
  return stats + '<div class="filter-bar">' + seg + search +
    '<span class="muted" style="font-size:12px">共 ' + shown.length + ' 个项目</span></div>' +
    '<div class="card" style="overflow-x:auto"><table class="issue-table project-table"><thead><tr>' +
    '<th>项目名称 / 编号</th><th>客户名称</th><th>项目经理</th><th>状态</th><th>整体进度</th><th>安排 / 问题</th><th>资产</th><th>日期</th>' +
    '<th title="最近一次有动作的时间，默认按它倒序">最近活动</th><th>操作</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="hint-bar">按「最近活动」倒序：最近有安排、问题跟进、资产变更的项目排在前面；点击项目名称打开完整档案，档案页顶部可返回这张表格。</div>';
}

/* ---- 项目档案：工作安排进展表 ----
 * 时间线的「安排」只列标题，看不出这个项目到底干到哪一步。
 * 这里把该项目的安排摊成一张表：工作内容 / 工作总结 / 遗留问题并列，
 * 打开档案横向扫一遍就能看清进展。只在此处展示，编辑仍回原来的安排与反馈弹窗。 */
function projectPlanProgressTableHtml(p, ps) {
  if (!ps.length) return emptyBox('暂无工作安排', '在工作安排表格或日历中为该项目添加安排');
  const rows = ps.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const body = rows.map(x => {
    const st = PLAN_STATUS[x.status] || PLAN_STATUS.todo;
    const caseTxt = cellText(caseTextOf(x));
    const leftTxt = cellText(x.leftover || '');
    const fbAt = x.feedback && x.feedback.at;
    return '<tr>' +
      '<td class="pp-date"><span>' + esc(x.date || '未设日期') + '</span>' +
        (x.date ? '<em>周' + WEEK_SHORT_NAMES[dowOf(x.date)] + '</em>' : '') + '</td>' +
      '<td>' + periodTag(x) + '</td>' +
      '<td class="pp-work"><button class="ref-title" data-action="edit-plan" data-id="' + esc(x.id) +
        '" title="编辑这条安排">' + esc(mdText(x.title)) + '</button>' + issueBadgeHtml(x) + '</td>' +
      '<td class="pp-text pp-fb-cell" data-action="plan-feedback" data-id="' + esc(x.id) + '" title="点击填写 / 编辑这条的工作总结（CASE / 现场情况）">' +
        (caseTxt ? '<span class="pp-clamp" title="' + esc(caseTxt) + '">' + nl(caseTxt) + '</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td class="pp-text pp-fb-cell" data-action="plan-feedback" data-id="' + esc(x.id) + '" title="点击填写 / 编辑遗留问题">' +
        (leftTxt ? '<span class="pp-clamp" title="' + esc(leftTxt) + '">' + nl(leftTxt) + '</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td><span class="tag ' + st.cls + '">' + st.label + '</span></td>' +
      '<td class="pp-staff">' + staffChips(x, true) + '</td>' +
      '<td class="pp-fb">' + (fbAt ? '<span class="tag tag-blue" title="' + esc(fmtTime(fbAt)) + '">已交代</span>' : '<span class="muted">未交代</span>') +
        (reviewComplete(x) ? '<span class="tag tag-blue">已复核</span>' : '') + '</td>' +
      '<td class="pp-ops">' +
        '<button class="icon-btn' + (fbAt ? ' is-on' : '') + '" data-action="plan-feedback" data-id="' + esc(x.id) + '" title="查看 / 填写反馈">' + icon('chat') + '</button>' +
        '<button class="icon-btn" data-action="edit-plan" data-id="' + esc(x.id) + '" title="编辑安排">' + icon('edit') + '</button>' +
      '</td></tr>';
  }).join('');
  const heads = ['日期 / 星期', '时段', '工作内容', '工作总结 / 现场情况', '遗留问题', '状态', '实施人员', '反馈 / 复核', '操作'];
  return '<div class="table-wrap pp-table-wrap"><table class="issue-table pp-table"><thead><tr>' +
    heads.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
}
function exportProjectPlanProgress(pid) {
  const p = projectById(pid);
  const ps = (p ? plansOf(pid) : []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const heads = ['日期', '星期', '时段', '工作内容', '工作总结 / 现场情况', '遗留问题', '状态', '实施人员', '反馈时间'];
  const lines = ps.map(x => [
    x.date || '', x.date ? '周' + WEEK_SHORT_NAMES[dowOf(x.date)] : '',
    (PLAN_PERIOD[periodOf(x)] || {}).label || '',
    mdText(x.title), caseTextOf(x), cellText(x.leftover || ''),
    (PLAN_STATUS[x.status] || PLAN_STATUS.todo).label,
    staffIdsOf(x).map(id => (personById(id) || {}).name || '').filter(Boolean).join('、'),
    x.feedback && x.feedback.at ? fmtTime(x.feedback.at) : ''
  ]);
  exportTableXlsx('工作安排进展_' + ((p && p.code) || (p && p.name) || pid) + '_' + todayKey(),
    '工作安排进展', heads, lines);
  toast('已导出 ' + lines.length + ' 条安排进展');
}

function projectsDetailBody() {
  const p = projectById(state.selectedProjectId);
  /* 还没选项目：给一份可搜索的项目列表挑一个；选了之后列表就收起来，改用标题区的「切换项目」 */
  if (!p) {
    const kw = state.projectKeyword;
    const act = projectActivityMap();
    const shown = sortProjectsByActivity(DATA.projects.filter(x => projectMatches(x, kw)));
    const search = '<input id="projectSearch" class="project-search" type="search" placeholder="搜索名称 / 编号 / 经理 / 客户 / 参与人员" value="' + esc(kw) + '">';
    const list = shown.length ? shown.map(x => {
      const pc = progressOf(x.id);
      const at = act.get(x.id) || 0;
      return '<div class="proj-item " data-action="select-project" data-id="' + esc(x.id) + '">' +
        '<div class="proj-item-top"><span class="dot" style="background:' + esc(x.color) + '"></span><span class="proj-item-name">' + esc(x.name) + '</span>' + tagOf(PROJ_STATUS, x.status) + '</div>' +
        '<div class="proj-item-code">' + esc(x.code || '无编号') + ' · 经理 ' + esc(managerLabel(x) || '未填写') +
          (at ? ' · 最近 ' + esc(fmtAgo(at)) : '') + '</div>' +
        '<div class="proj-item-client">' + esc(x.client.company || '未填写客户名称') + (x.client.contact ? ' · ' + esc(x.client.contact) : '') +
          ' · 成员 ' + participantsOf(x.id).length + ' 人</div>' +
        '<div class="proj-item-foot"><div class="mini-track"><i style="width:' + pc + '%;background:' + esc(x.color) + '"></i></div><span class="proj-item-pct">' + pc + '%</span></div></div>';
    }).join('') : emptyBox(DATA.projects.length ? '没有匹配的项目' : '还没有项目档案', DATA.projects.length ? '换个关键词试试' : '点击右上角「新建项目档案」');
    return '<div class="project-layout"><div class="card project-list">' + search + list + '</div>' +
      '<div class="card panel">' + emptyBox('选择一个项目档案', '左侧选择项目后可查看档案信息、任务、问题与进度') + '</div></div>';
  }

  const pc = progressOf(p.id);
  const ps = plansOf(p.id);
  const ls = logsOf(p.id);
  const info = [
    ['项目名称', p.name], ['项目编号', p.code],
    ['项目经理', managerLabel(p)], ['经理电话', p.managerPhone],
    ['客户名称', p.client.company], ['客户联系人', p.client.contact],
    ['联系电话', p.client.phone], ['电子邮箱', p.client.email],
    ['项目地址', null, 'addr'], ['开始日期', p.startDate],
    ['预计完成', p.dueDate], ['项目状态', (PROJ_STATUS[p.status] || PROJ_STATUS.active).label],
    ['维保服务期', (p.serviceStart || p.serviceEnd)
      ? (p.serviceStart || '未填起算日') + ' → ' + (p.serviceEnd || '未填到期日')
      : '未设置'],
    ['资料文件夹', null, 'docpath']
  ].map(([k, v, special]) => {
    if (special === 'addr') {
      return '<div class="info-item"><span class="info-label">' + k + '</span><span class="info-value">' +
        projectAddrDetailHtml(p) + '</span></div>';
    }
    if (special === 'docpath') {
      return '<div class="info-item info-item-full"><span class="info-label">' + k + '</span><span class="info-value">' +
        docPathHtml(p) + '</span></div>';
    }
    /* 电子邮箱可多个：分行陈列，别挤成一行逗号串 */
    const val = k === '电子邮箱' && v
      ? String(v).split('、').filter(Boolean).map(e => '<div>' + esc(e) + '</div>').join('')
      : (v ? esc(v) : '<span class="muted">未填写</span>');
    return '<div class="info-item"><span class="info-label">' + k + '</span><span class="info-value">' + val + '</span></div>';
  }).join('');

  const pa = assetsOf(p.id);
  const ca = accountsOf(p.id);
  const members = participantsOf(p.id);
  const expN = expiryItems().filter(x => x.projectId === p.id).length;
  const openIssueN = ls.filter(l => isIssue(l) && logOpen(l)).length;
  const openTodoN = ls.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l)).length;
  const openMemoN = ls.filter(l => isMemo(l) && logOpen(l)).length;
  const archivedIssueN = ls.filter(l => isIssue(l) && l.status === 'resolved').length;
  const chips = '<div class="detail-chips">' +
    '<span class="chip">' + ps.length + ' 项安排</span>' +
    '<button class="chip chip-btn" data-action="goto" data-view="ops" data-ops-tab="board" data-issue-project="' + esc(p.id) + '">问题 ' + openIssueN + '</button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="issues" data-tab="todo" data-item-project="' + esc(p.id) + '">待办 ' + openTodoN + '</button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="issues" data-tab="memo" data-item-project="' + esc(p.id) + '">备忘 ' + openMemoN + '</button>' +
    '<span class="chip">' + pa.length + ' 台设备</span>' +
    '<span class="chip">' + ca.length + ' 个账号</span>' +
    '<button class="chip chip-btn' + (expN ? ' chip-warn' : '') + '" data-action="goto" data-view="assets" data-asset-tab="expiry" data-project="' + esc(p.id) + '">到期 ' + expN + ' 项</button>' +
    '<span class="chip chip-person">' + members.length + ' 位参与人员</span>' +
    '<button class="chip chip-btn" data-action="goto" data-view="ops" data-ops-tab="archive" data-archive-project="' + esc(p.id) + '">问题归档 ' + archivedIssueN + '</button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="assets" data-project="' + esc(p.id) + '">查看资产台账</button>' +
    '<button class="chip chip-btn" data-action="att-all" data-att-type="project" data-att-id="' + esc(p.id) + '">交付物 ' +
      '<span data-att-count-type="project" data-att-count-id="' + esc(p.id) + '">' + attachmentsOf('project', p.id).length + '</span></button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="knowledge">知识 ' + knowledgeOfProject(p.id).length + '</button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="ops" data-ops-tab="tickets" data-ops-project="' + esc(p.id) + '">支持单 ' + ticketsOf(p.id).length + '</button>' +
    '<button class="chip chip-btn" data-action="goto" data-view="people">人员档案</button></div>';

  const head = '<div class="card detail-head"><div class="detail-title-row"><div>' +
    '<div class="detail-name"><span class="dot" style="background:' + esc(p.color) + ';width:10px;height:10px"></span>' + esc(p.name) + '</div>' +
    '<div class="detail-code">' + esc(p.code || '无编号') + ' · 项目经理 ' + esc(managerLabel(p) || '未填写') + ' · 客户 ' + esc(p.client.company || '未填写客户名称') + '</div></div>' +
    '<div class="detail-actions"><button class="btn btn-sm" data-action="switch-project" title="搜索并切换到另一个项目档案（不用返回表格）">' + icon('search') + '切换项目</button>' +
    '<button class="btn btn-sm" data-action="project-back-table" title="返回项目表格">' + icon('left') + '返回表格</button>' +
    '<button class="btn btn-sm" data-action="edit-project" data-id="' + esc(p.id) + '">' + icon('edit') + '编辑</button>' +
    '<button class="btn btn-sm" data-action="project-report" data-id="' + esc(p.id) + '" data-value="cutover">' + icon('clipboard') + '生成报告</button>' +
    '<button class="btn btn-sm btn-primary" data-action="new-plan" data-project="' + esc(p.id) + '">' + icon('plus') + '加安排</button></div></div>' +
    '<div class="detail-progress"><div class="progress-meta"><span>整体进度（按已完成安排计算）</span><b>' + pc + '% · ' + ps.filter(x => x.status === 'done').length + '/' + ps.length + ' 项</b></div>' +
    '<div class="progress-line"><i style="width:' + pc + '%;background:' + esc(p.color) + '"></i></div></div>' + chips + '</div>';

  const infoCard = '<div class="card panel"><div class="panel-head"><div class="panel-title">项目档案信息</div><span class="section-desc">' + tagOf(PROJ_STATUS, p.status) + '</span></div>' +
    '<div class="info-grid">' + info + '</div>' + (p.note ? '<div class="info-note"><b>项目备注：</b>' + nl(p.note) + '</div>' : '') + '</div>';

  const memberCard = '<div class="card panel" style="margin-top:16px"><div class="panel-head">' +
    '<div class="panel-title">项目参与人员</div><span class="section-desc">自动关联 · 共 ' + members.length + ' 人</span></div>' +
    (members.length ? '<div class="member-grid">' + members.map(m => {
      const tags = [
        m.manager ? '项目经理' : '', m.plan ? '计划 ' + m.plan + ' 条' : '',
        m.issue ? '问题 ' + m.issue + ' 条' : '', m.follow ? '跟进 ' + m.follow + ' 次' : '',
        m.asset ? '资产 ' + m.asset + ' 项' : ''
      ].filter(Boolean).map(t => '<span class="tag tag-blue">' + t + '</span>').join('');
      return '<div class="member-card"><div class="member-top">' + personAvatar(m.person) +
        '<div class="member-name"><b>' + esc(m.person.name) + '</b><span>' + esc(m.person.role || m.person.department || '未填岗位') + '</span></div>' +
        tagOf(PERSON_TYPE, m.person.type) + '</div>' +
        '<div class="member-tags">' + tags + '</div>' +
        '<button class="link-btn member-link" data-action="open-person-projects" data-id="' + esc(m.person.id) + '">查看人员关联 →</button></div>';
    }).join('') + '</div>' : emptyBox('暂无参与人员', '在工作安排中选为实施人员，或在问题里设为责任人后自动出现')) + '</div>';

  const tlCount = projectTimeline(p.id).length;
  const projectEv = '<div class="card panel" style="margin-top:16px"><div class="panel-head">' +
    '<div class="panel-title">项目时间线</div>' +
    '<span class="section-desc">安排 · 问题 · 设备 · 授权 · 交付物 · 知识，共 ' + tlCount + ' 条</span>' +
    '<button class="btn btn-sm btn-ghost" data-action="project-timeline" data-id="' + esc(p.id) + '">查看全部</button></div>' +
    timelineListHtml(p.id, 3) + '</div>';

  const planProgressCard = '<div class="card panel" id="projectProgressCard"><div class="mini-head">' +
    '<div class="mini-title">工作安排进展表</div>' +
    '<div class="mini-acts"><span class="count-pill">' + ps.length + '</span>' +
    '<button class="btn btn-sm btn-ghost" data-action="project-plan-export" data-id="' + esc(p.id) + '" title="导出这个项目的安排进展表">' + icon('download') + '导出</button>' +
    '<button class="btn btn-sm btn-ghost" data-action="new-plan" data-project="' + esc(p.id) + '"' +
      ' title="为这个项目新增一条工作安排，项目已带出，只需填日期和工作内容">+ 记安排</button></div></div>' +
    '<div class="section-desc pp-desc">工作内容、工作总结（CASE / 现场情况）、遗留问题按安排并列，横扫一遍就能看清项目进展；点单元格进入编辑。</div>' +
    projectPlanProgressTableHtml(p, ps) + '</div>';

  const issueRows = ls.length ? ls.slice(0, 30).map(l => {
    const last = updatesOf(l).slice(-1)[0];
    return '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' + tagOf(LOG_KIND, l.kind) + ' ' + esc(l.title) + '</div>' +
      '<div class="list-row-meta"><span>' + fmtCN(l.date) + '</span><span>·</span>' + logStatusTag(l) +
      '<span>' + followBadge(l) + '</span>' +
      (ownerLabel(l) ? '<span>· ' + esc(ownerLabel(l)) + '</span>' : '') +
      (isStale(l) ? '<span class="tag tag-red">久未跟进</span>' : '') +
      (l.assetId ? entityChip('asset', l.assetId) : '') + '</div>' +
      nextActionHtml(l, { compact: true }) +
      (l.detail ? '<div class="issue-detail">' + leftoverRegDetailHtml(l) + '</div>' : '') +
      (last && last.text ? lastUpdateLine(last, esc(mdText(last.text))) : '') +
      (l.solution ? '<div class="solution-box">最终结论：' + esc(mdText(l.solution)) + '</div>' : '') + '</div>' +
      '<div class="list-row-side"><button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">跟进</button>' +
      '<button class="icon-btn" data-action="edit-log" data-id="' + esc(l.id) + '" title="编辑">' + icon('edit') + '</button></div></div>';
  }).join('') : emptyBox('暂无关联事项', '在当天安排中记录问题、待办与备忘；问题也可以在「问题跟进」里新建');

  /* 设备与账号合并成一张卡：账号直接挂在它所属的那台设备下面。
     原来左右两张卡各排一列，账号只写平台和用户名，看到「ADS3-X3 VM」还得回头找是哪台设备的；
     现在一台设备带几个账号、账号什么状态、归谁，顺着设备读下来就是完整交付链。 */
  const paIds = {};
  pa.forEach(a => { paIds[a.id] = true; });
  const accOfAsset = a => ca.filter(c => c.assetId === a.id);
  const orphanAccs = ca.filter(c => !c.assetId || !paIds[c.assetId]);

  const accLine = c => {
    const st = ACCOUNT_STATUS[c.status] || ACCOUNT_STATUS.active;
    /* 一行读完：状态 · 账号类型 · 平台 · 账号 · 权限角色 · 登录地址，到期与编辑收在行尾。
       字段之间用一根 1px 竖线（真元素，不是字符）分开 —— 口令里什么都可能有，
       · / | / - 这些字符混在值里根本分不清哪是分隔符、哪是密码本身。 */
    const sep = '<i class="acc-sep" aria-hidden="true"></i>';
    const url = String(c.url || '').trim();
    const urlText = url.replace(/^https?:\/\//i, '');
    /* 到期日只在 90 天内才占一行宽度（红 / 橙提示续期），远期到期交给账号详情和「到期与续期」，
       否则一行里塞「角色 + 到期」会把平台名挤成省略号 */
    const expLevel = expiryLevelOf(c.expireDate);
    const expCls = expLevel === 'expired' ? ' is-red' : (expLevel === 'urgent' ? ' is-orange' : '');
    return '<div class="acc-row">' +
      '<span class="tag ' + st.cls + '">' + st.label + '</span>' +
      (c.accountType ? '<span class="acc-type" title="账号类型">' + esc(c.accountType) + '</span>' + sep : '') +
      '<button class="ref-title acc-plat" data-action="open-entity" data-type="account" data-id="' + esc(c.id) + '"' +
        ' title="查看这个账号的详情">' + esc(c.platform || '未命名平台') + '</button>' + sep +
      '<span class="acc-user" title="账号">' + esc(c.username || '—') + '</span>' +
      (c.role ? sep + '<span class="acc-role" title="权限角色">' + esc(c.role) + '</span>' : '') +
      /* 访问地址就接在账号后面：登哪台、用什么账号、敲哪个地址是一条连续的读法，
         甩到行尾等于把同一件事拆成两段；行尾只留到期和编辑 */
      sep + (url
        ? '<button class="acc-url" data-action="open-account-url" data-url="' + esc(url) + '"' +
          ' title="打开登录地址 ' + esc(url) + '">' + icon('link') + esc(urlText) + '</button>'
        : '<span class="acc-url-none">未填登录地址</span>') +
      '<span class="acc-tail">' +
        (c.expireDate && expLevel !== 'ok'
          ? '<span class="acc-exp' + expCls + '" title="账号到期日 ' + esc(c.expireDate) + '（' + expiryLabel({ days: daysUntil(c.expireDate) }) + '）">至 ' + esc(c.expireDate) + '</span>'
          : '') +
        '<button class="icon-btn" data-action="edit-account" data-id="' + esc(c.id) + '" title="编辑账号">' + icon('edit') + '</button>' +
      '</span>' +
      '</div>';
  };
  const deviceBlock = a => {
    const list = accOfAsset(a);
    const addBtn = 'data-action="new-account" data-project="' + esc(p.id) + '" data-asset="' + esc(a.id) + '"';
    /* 维保截至时间直接摊在设备行上：这是现场最常被问的一句「这台还保到什么时候」，
       以前只能点进设备详情或跳到「到期与续期」才看得到。快到期的按紧急程度上色 */
    const svc = svcState(a);
    const svcCls = svc.level === 'over' ? ' text-red' : svc.level === 'warn' ? ' text-orange' : '';
    const wDays = a.warrantyEnd ? daysUntil(a.warrantyEnd) : 0;
    const svcTip = (wDays >= 0 ? '还剩 ' + wDays + ' 天' : '已超保 ' + (-wDays) + ' 天') + ' · ' + svc.label;
    const svcBit = a.warrantyEnd
      ? '<span>·</span><span class="dev-svc' + svcCls + '" title="维保到期 ' + esc(a.warrantyEnd) + '（' + esc(svcTip) + '）">维保至 ' + esc(a.warrantyEnd) + '</span>'
      : (stageOf(a) === 'warranty'
        ? '<span>·</span><span class="dev-svc text-orange" title="这台设备还没填维保到期日，续期提醒与到期日历都无法计算">维保期未设置</span>'
        : '');
    return '<div class="dev-block">' +
      '<div class="list-row dev-row"><div class="list-row-main"><div class="list-row-title">' +
        '<button class="ref-title" data-action="open-entity" data-type="asset" data-id="' + esc(a.id) + '">' + esc(a.model || '未命名设备') + '</button> ' + tagOf(ASSET_STAGE, stageOf(a)) +
        (assetLicCount(a) ? ' ' + licBadgeHtml(a) : '') +
        (list.length ? '<span class="acc-count">' + icon('key') + list.length + ' 个账号</span>' : '') +
      '</div>' +
      '<div class="list-row-meta"><span>' + esc(a.brand || '—') + '</span><span>·</span><span>SN ' + esc(a.sn || '—') + '</span>' +
      svcBit +
      (a.ip ? '<span>· ' + esc(a.ip) + '</span>' : '') +
      (a.assetNo ? '<span>· ' + esc(a.assetNo) + '</span>' : '') +
      (a.swVersion ? '<span>· 软件 ' + esc(a.swVersion) + '</span>' : '') +
      (a.sigVersion ? '<span>· 特征库 ' + esc(a.sigVersion) + '</span>' : '') +
      (a.location ? '<span>· ' + esc(a.location) + '</span>' : '') + '</div></div>' +
      '<div class="list-row-side">' +
        /* 这里原来用 btn-ghost + 「账号」两个字，跟同行的「1 个账号」计数长得一样，
           看着像标签不像按钮。改成有边框的次操作 + 完整文案，一眼是能点的 */
        '<button class="btn btn-sm" ' + addBtn + ' title="为这台设备登记账号：设备与项目自动带出">' + icon('key') + '登记账号</button>' +
        '<button class="icon-btn" data-action="edit-asset" data-id="' + esc(a.id) + '" title="编辑设备">' + icon('edit') + '</button></div></div>' +
      '<div class="acc-under">' + (list.length ? list.map(accLine).join('')
        : '<div class="acc-none">还没有账号 · <button class="link-btn" ' + addBtn + '>+ 登记这台设备的账号</button></div>') +
      '</div></div>';
  };
  const assetBlock = (pa.length || orphanAccs.length)
    ? pa.map(deviceBlock).join('') +
      (orphanAccs.length ? '<div class="dev-block dev-orphan"><div class="acc-orphan-head">' + icon('key') +
        '未关联设备的账号<span class="count-pill">' + orphanAccs.length + '</span></div>' +
        '<div class="acc-under acc-under-flat">' + orphanAccs.map(accLine).join('') + '</div></div>' : '')
    : emptyBox('暂无设备与账号', '登记设备型号、序列号与保修信息；账号直接挂在对应设备下面');

  /* 进了某个项目就不再摆左侧项目列表（太占地方、也没必要）：改成单列，靠标题区「切换项目」搜索切换 */
  return '<div class="project-layout project-layout-single"><div>' + head + infoCard + projectEv + memberCard +
    planProgressCard +
    /* 问题 / 待办 / 备忘 与 设备与账号 并排：一个是「项目还剩哪些事」，一个是「现场有哪些设备和账号」，
       两栏一起看才像一张项目全景，也省掉一屏的纵向滚动 */
    '<div class="detail-panels detail-panels-even" style="margin-top:16px">' +
      '<div class="card panel"><div class="mini-head"><div class="mini-title">问题 / 待办 / 备忘</div>' +
        '<div class="mini-acts"><span class="count-pill">' + ls.length + '</span>' +
        '<button class="btn btn-sm btn-ghost" data-action="new-log" data-kind="todo" data-project="' + esc(p.id) + '"' +
          ' title="为这个项目记一条待办，项目已带出；类型可在弹窗里改成问题 / 备忘">+ 记待办</button></div></div>' +
        '<div class="scroll-box scroll-box-pair">' + issueRows + '</div></div>' +
      '<div class="card panel"><div class="mini-head">' +
        '<div class="mini-title">设备与账号 <span class="count-pill">' + pa.length + ' 台设备 · ' + ca.length + ' 个账号</span></div>' +
        '<div class="mini-acts">' +
          '<button class="btn btn-sm btn-ghost" data-action="new-account" data-project="' + esc(p.id) + '">' + icon('key') + '登记账号</button>' +
          '<button class="btn btn-sm btn-ghost" data-action="new-asset" data-project="' + esc(p.id) + '">' + icon('plus') + '登记设备</button>' +
        '</div></div>' +
        '<div class="scroll-box scroll-box-pair">' + assetBlock + '</div></div>' +
    '</div>' +
    '<div class="detail-panels" style="margin-top:16px">' +
      '<div class="card panel"><div class="mini-head"><div class="mini-title">交付物 / 附件</div>' +
        '<span class="count-pill" data-att-count-type="project" data-att-count-id="' + esc(p.id) + '">' + attachmentsOf('project', p.id).length + '</span></div>' +
        attBoxHtml('project', p.id) + '</div>' +
      '<div class="card panel"><div class="mini-head"><div class="mini-title">关联知识（' + knowledgeOfProject(p.id).length + '）</div>' +
        '<button class="btn btn-sm btn-ghost" data-action="goto" data-view="knowledge">去知识库</button></div>' +
        (knowledgeOfProject(p.id).length
          ? '<div class="kn-mini-list">' + knowledgeOfProject(p.id).slice(0, 6).map(k => {
              const cat = KNOWLEDGE_CAT[k.category] || KNOWLEDGE_CAT.case;
              return '<button class="kn-mini" data-action="knowledge-open" data-id="' + esc(k.id) + '">' +
                '<span class="tag ' + cat.cls + '">' + cat.label + '</span>' +
                '<b>' + esc(k.title) + '</b>' +
                '<span>' + esc(k.summary || tlClip(k.body, 70)) + '</span></button>';
            }).join('') + '</div>'
          : '<div class="att-empty">还没有沉淀知识。点右上角「新建知识」或在知识库页添加，项目里就能查到。</div>') +
      '</div>' +
    '</div>' +
    '</div></div>';
}

/* ============ 视图：工作复核（按时间 / 按项目经理） ============ */
const weekKeysOf = key => {
  const s = mondayOf(fromKey(key));
  return Array.from({ length: 7 }, (_, i) => toKey(addDays(s, i)));
};
function reviewRangeKeys() {
  if (state.reviewScope === 'week') return weekKeysOf(state.reviewDate);
  if (state.reviewScope === 'month') return monthKeysOf(fromKey(state.reviewDate));
  return [state.reviewDate];
}
/* 漏填工作日：复核只认「已有安排」，某天一条都没排就不会出现在任何复核清单里。
   只扫当前复核月份、且只到今天为止（未来的日子不算漏）；周末 / 法定假排除，
   调休上班的周末按工作日算。请假 / 取消 / 顺延都留着记录，算「这天有交代」。 */
function gapWorkdays(month) {
  const keys = monthKeysOf(fromKey(month + '-01'));
  const today = todayKey();
  const covered = {};
  DATA.plans.forEach(p => { if (p.date) covered[p.date] = 1; });
  return keys.filter(k => k <= today && !isRestKey(k) && !covered[k]);
}
function stepReviewDate(dir) {
  const d = fromKey(state.reviewDate);
  if (state.reviewScope === 'month') return toKey(new Date(d.getFullYear(), d.getMonth() + dir, 1));
  if (state.reviewScope === 'week') return toKey(addDays(d, dir * 7));
  return toKey(addDays(d, dir));
}
function reviewLabel() {
  const d = fromKey(state.reviewDate);
  if (state.reviewScope === 'week') return weekRangeLabel(mondayOf(d));
  if (state.reviewScope === 'month') return monthLabel(d);
  const hi = HOL(state.reviewDate);
  return fmtFullCN(state.reviewDate) + ' · ' + WEEK_FULL_NAMES[(d.getDay() + 6) % 7] +
    (hi && hi.tag ? ' · ' + hi.tag : '');
}
function reviewPlans() {
  const keys = reviewRangeKeys();
  const set = {};
  keys.forEach(k => { set[k] = 1; });
  /* 请假不进复核：没有派单 / 打卡这回事，混进来只会让「待复核」永远清不完。
     取消 / 顺延同样退场：当天已经不是待办，硬要求派单打卡只会卡在「待确认」里。 */
  return DATA.plans.filter(p => set[p.date] && !isLeave(p) && !isRetired(p)).sort((a, b) =>
    a.date.localeCompare(b.date) || (PLAN_PERIOD[periodOf(a)].order - PLAN_PERIOD[periodOf(b)].order));
}

/* ---- 月份 / 分组 ---- */
function settleMonthLabel(month) {
  const [y, m] = String(month).split('-');
  return y + '年' + Number(m) + '月';
}
function shiftMonth(month, n) {
  const [y, m] = String(month).split('-').map(Number);
  return toKey(new Date(y, m - 1 + n, 1)).slice(0, 7);
}
function settlePlansOf(month) {
  /* 请假不挂项目、不参与派单与工时结算；取消 / 顺延当天已退场，同样不参与结算 */
  return DATA.plans.filter(p => String(p.date).slice(0, 7) === month && !isLeave(p) && !isRetired(p))
    .sort((a, b) => a.date.localeCompare(b.date) ||
      (PLAN_PERIOD[periodOf(a)].order - PLAN_PERIOD[periodOf(b)].order));
}
/* 结算口径：默认只看已到期或已完成的工作，月末几天的未来安排不该干扰月底归集 */
function settleScopedPlans(month, includeFuture) {
  const list = settlePlansOf(month);
  if (includeFuture) return list;
  const t = todayKey();
  return list.filter(p => p.date <= t || p.status === 'done');
}
function settleGroupsOf(plans) {
  const map = {};
  plans.forEach(p => {
    const proj = projectById(p.projectId);
    const mid = proj && proj.managerId && personById(proj.managerId) ? proj.managerId : '';
    const key = mid || (proj && proj.manager ? 'n:' + proj.manager : '__none');
    if (!map[key]) {
      map[key] = {
        key, managerId: mid,
        name: mid ? personName(mid) : (proj && proj.manager ? proj.manager : ''),
        phone: (mid && personById(mid) ? personById(mid).phone : '') || (proj ? proj.managerPhone : '') || '',
        plans: [], projectIds: {}
      };
    }
    const g = map[key];
    g.plans.push(p);
    if (proj) {
      g.projectIds[proj.id] = 1;
      if (!g.phone) g.phone = proj.managerPhone || '';
    }
  });
  return Object.keys(map).map(k => map[k])
    .sort((a, b) => (a.name || 'zzzz').localeCompare(b.name || 'zzzz', 'zh-Hans-CN'));
}
function settleGroupByKey(key, month) {
  const m = month || state.settleMonth;
  return settleGroupsOf(settleScopedPlans(m, state.settleIncludeFuture)).find(g => g.key === key) || null;
}
/* 超过 3 天还没「确认复核」就算久未复核：三项没齐是没做完，齐了没签也是没做完 */
const isReviewLate = p => p.date < toKey(addDays(new Date(), -STALE_DAYS)) && !isConfirmed(p);

/* 当前范围：按时间 = 当天 / 本周 / 本月；按项目经理 = 当月（可含未到期） */
function reviewScopeList() {
  if (state.reviewDim === 'manager') return settleScopedPlans(state.settleMonth, state.settleIncludeFuture);
  return reviewPlans();
}
function reviewFilterMatch(p, f) {
  if (f === 'all') return true;
  if (f === 'pending') return !isConfirmed(p);
  if (f === 'toConfirm') return !isConfirmed(p) && canConfirm(p);
  if (f === 'late') return isReviewLate(p);
  if (f === 'noCheckin') return !checkinOk(p);
  if (f === 'noHours') return !hoursFilled(p);
  if (f === 'noDispatch') return dispatchNeeded(p) && !dispatchOk(p);
  if (f === 'applied') return settleOf(p).key === 'applied';
  if (f === 'settled') return settleOf(p).key === 'settled';
  return true;
}

/* 批量确认：三项齐的自动签；还有没齐的，得先二次确认「这些都已处置」才一起签 */
async function confirmPlans(list, label) {
  const pending = list.filter(p => !isConfirmed(p));
  if (!pending.length) { toast('这些工作都已经确认过了'); return 0; }
  const done = pending.filter(p => canConfirm(p));
  const blocked = pending.filter(p => !canConfirm(p));
  let force = [];
  if (blocked.length) {
    const ok = await askConfirm('「' + (label || '当前范围') + '」还有 ' + blocked.length + ' 条没满足全部三项（派单 / 打卡 / 工时）。\n' +
      '除「已确认」外都属非正常状态，需先处置：派单 —— ' + REVIEW_TODO.dispatch +
      '；打卡 —— ' + REVIEW_TODO.checkin + '；工时 —— ' + REVIEW_TODO.hours + '。\n\n' +
      '请确认这些未满足项都已处置。确认后会记为「手动确认」，缺口会留在复核记录里。',
      { title: '未满足项是否都已处置？', okText: '已处置，一起确认', cancelText: '只确认已齐的' });
    if (ok) force = blocked;
  }
  const target = done.concat(force);
  if (!target.length) { toast('未满足的三项还没处置，没有确认任何一条'); return 0; }
  const now = Date.now();
  target.forEach(p => {
    p.confirmedAt = now;
    p.confirmMode = canConfirm(p) ? 'auto' : 'manual';
    p.confirmMiss = reviewMissingKeys(p);
    p.reviewedAt = p.reviewedAt || now;
  });
  logEvent('review', '批量确认复核 ' + target.length + ' 条' + (label ? '（' + label + '）' : '') +
    (force.length ? '，其中 ' + force.length + ' 条含未满足项（已确认处置）' : ''),
    target.map(p => ({ type: 'plan', id: p.id })).concat(target[0] && target[0].projectId ? [{ type: 'project', id: target[0].projectId }] : []),
    target[0] ? { type: 'plan', id: target[0].id } : null);
  commit('已确认复核 ' + target.length + ' 条' + (label ? '（' + label + '）' : '') +
    (force.length ? '，含 ' + force.length + ' 条手动确认' : ''));
  return target.length;
}

/* ---- 行渲染 ---- */
/* 关联问题 / 待办的小徽标（工作安排一侧） */
/* 工作内容旁的关联角标：挂上来的可能是问题，也可能是待办 / 备忘（选择框里就叫「选择问题 / 待办」），
   所以不能再一律写成「问题 N」。按实际类型分别计数，如「问题 1 · 待办 2」。 */
function issueBadgeHtml(p) {
  const ids = (p && p.issueIds) || [];
  const tIds = (p && p.ticketIds) || [];
  if (!ids.length && !tIds.length) return '';
  const items = ids.map(id => DATA.logs.find(x => x.id === id)).filter(Boolean);
  const tickets = tIds.map(id => (DATA.tickets || []).find(x => x.id === id)).filter(Boolean);
  if (!items.length && !tickets.length) return '';
  const cnt = {}, order = [];
  const bump = k => { if (cnt[k] == null) { cnt[k] = 0; order.push(k); } cnt[k] += 1; };
  items.forEach(l => bump(LOG_KIND[l.kind] ? l.kind : 'issue'));
  if (tickets.length) bump('ticket');
  const text = order.map(k => (k === 'ticket' ? '支持单' : LOG_KIND[k].label) + ' ' + cnt[k]).join(' · ');
  const tips = items.map(l => (LOG_KIND[l.kind] || LOG_KIND.issue).label + '：' + (l.title || ''));
  tickets.forEach(t => tips.push('支持单：' + (t.title || '')));
  return '<span class="link-badge" title="' + esc(tips.join('\n')) + '">' + icon('alert') + esc(text) + '</span>';
}
/* 时段标记：同一时段有多条安排时，在时段后面标 ×N，说明工时是这几条合起来的一份 */
function slotShareTag(p) {
  const n = slotPlans(p).length;
  return n > 1 ? '<span class="slot-share" title="同一时段共 ' + n + ' 条安排，工时只算这一份合计">×' + n + '</span>' : '';
}
/* 工时的填写位：同一时段只留一个输入框，其余行显示「同段合计」，避免重复填同一份工时 */
function hoursCellHtml(p, opt) {
  opt = opt || {};
  const n = opt.slotCount || slotPlans(p).length;
  const h = slotHours(p);
  // 软提醒：整段安排当天结果都是顺延 / 取消 → 这一格标黄，但照样可以填
  const mates = slotPlans(p);
  const noHours = mates.length ? mates.every(x => SettleCore.resultNoHours(x)) : SettleCore.resultNoHours(p);
  const noTip = '这段安排的状态是「顺延 / 取消」，通常没有实际投入；要记工时请按实际填，别用预估值。';
  if (n > 1 && opt.slotLeader === false) {
    return '<div class="hours-merged' + (noHours ? ' is-nohours' : '') + '" title="' +
      esc(noHours ? noTip : '同一时段 ' + n + ' 条安排共用这一份工时') + '">' +
      '<b>' + (h > 0 ? h + 'h' : '待填') + '</b></div>';
  }
  const locked = slotReviewLocked(p);
  return '<div class="hours-cell' + (locked ? ' is-locked' : '') + (noHours ? ' is-nohours' : '') + '"' +
    (locked ? ' title="' + esc(HOURS_LOCK_TIP) + '"' : (noHours ? ' title="' + esc(noTip) + '"' : '')) + '>' +
    '<input class="hours-input' + (h > 0 ? ' filled' : '') + '" type="number" ' +
    'min="0" max="24" step="0.5" data-plan-hours="' + esc(p.id) + '" value="' + (h > 0 ? h : '') +
    '" placeholder="' + hoursOf(p) + '"' + (locked ? ' disabled' : '') + '><span>h</span>' +
    (locked ? icon('lock') : '') + '</div>';
}
/* 派单这一格只显示「一个状态」（下面的三态下拉）。批次不再是第二块状态标签，
 * 而是一个不带状态文字的小图标入口：点它仍能按项目经理归集申请派单，详情在 tooltip 和复核弹窗里。 */
function dispatchCellHtml(p) {
  const d = DISPATCH_STAGE[planStage(p)] || DISPATCH_STAGE.none;
  const month = String(p.date).slice(0, 7);
  return '<button class="stage-btn stage-icon ' + d.cls + '" data-action="dispatch-modal" data-key="' +
    esc(managerKeyOfPlan(p)) + '" data-month="' + esc(month) +
    '" title="派单批次（流程）：' + esc(d.label) + ' · 不影响复核结论；点击按项目经理归集申请派单">' + icon('clipboard') + '</button>';
}
/* 复核确认格按「有没有开始核对」分两种待办：
 *   三项全初始（未申请 / 待确认 / 未填写，且没填工时、没进批次）→ 还没动过，给「一键设为已」直接代填并自动确认；
 *   只要动过任意一项 → 已进入处理流程，除「已确认」外都是非正常状态，未齐一律「手动确认」，
 *   并在提示 / 二次确认里写清该处置什么（督促派单、处理打卡异常、跟进工时填写）。
 * 三项都是「已」时系统会自动签，这里只在极少数未补签的情况下显示「确认复核」。 */
function confirmCellHtml(p) {
  if (isConfirmed(p)) {
    const manual = p.confirmMode === 'manual';
    const miss = (p.confirmMiss || []).map(k => (reviewItem(k) || {}).label).filter(Boolean);
    return '<button class="confirm-btn done' + (manual ? ' is-manual' : '') + '" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="off" ' +
      'title="' + esc(fmtTime(p.confirmedAt) + (manual ? ' 手动确认（未满足：' + miss.join('、') + '，已确认处置）' : ' 三项已齐，自动确认')) +
        '；派单 / 打卡 / 工时 已锁定，点这里撤销确认后可修改">' +
      icon('check') + '<span>' + (manual ? '手动确认' : '已确认') + '</span><em>' + esc(fmtTime(p.confirmedAt).split(' ')[0]) + '</em></button>';
  }
  const miss = confirmMissing(p);
  if (!miss.length) {
    return '<button class="confirm-btn ready" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="on" ' +
      'title="三项已齐，点击确认">确认复核</button>';
  }
  if (reviewInitial(p)) {
    return '<button class="confirm-btn onekey" data-action="review-row-all-yes" data-id="' + esc(p.id) + '" ' +
      'title="三项都还是初始状态，还没开始核对：一键把派单 / 打卡 / 工时 全设为「已」，补上时段预估工时并自动复核确认。' +
      '若实际有缺口，请逐项改状态后再手动确认">' +
      icon('check') + '<span>一键设为已</span></button>';
  }
  return '<button class="confirm-btn manual" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="on" ' +
    'title="还缺：' + esc(miss.join('、')) + '；除「已确认」外都属非正常状态，需先处置（' + esc(reviewTodoText(p)) +
      '）；点击后还需二次确认是否已处置">' +
    icon('alert') + '<span>手动确认</span><em>缺 ' + miss.length + '</em></button>';
}
/* 复核行里的状态小签：只为「看得见」，不参与任何校验 —— 软提醒，不拦操作 */
function resultBadgeHtml(p) { return planStatusMiniHtml(p); }
function reviewRowHtml(p, opt) {
  opt = opt || {};
  const proj = projectById(p.projectId);
  return '<tr class="' + (isReviewLate(p) ? 'row-late' : '') + (isConfirmed(p) ? ' row-ok' : '') + '">' +
    '<td class="wk-mono">' + fmtCN(p.date) + '<div class="cell-sub">' + WEEK_NAMES[dowOf(p.date)] + '</div></td>' +
    (opt.noPeriod ? '' : '<td class="wk-period">' + periodTag(p) + slotShareTag(p) + '</td>') +
    '<td class="wk-proj"><i class="dot" style="background:' + esc(proj ? proj.color : '#b9c2d0') + '"></i>' +
      (proj ? entityChip('project', proj.id, { short: true, plain: true }) : '<span class="muted">未关联项目档案</span>') +
      '<div class="cell-sub">' + esc(proj ? (proj.code || '') : '') + '</div></td>' +
    '<td class="wk-work"><button class="wk-link" data-action="edit-plan" data-id="' + esc(p.id) + '">' +
      esc(mdText(p.title)) + '</button>' + issueBadgeHtml(p) + resultBadgeHtml(p) +
      (opt.noPeriod ? '<div class="cell-sub">' + periodTag(p) + slotShareTag(p) + '</div>' : '') + '</td>' +
    '<td class="wk-staff">' + staffChips(p, true) + '</td>' +
    // 顺序就是业务顺序：先派单 → 再确认打卡 → 最后才是工时
    // 工时的「数值」和「状态」并排显示，不再上下堆两行
    '<td class="rv-cell"><div class="rv-row">' + dispatchCellHtml(p) +
      reviewSelectHtml(p, reviewItem('dispatch'), 'review-select-sm') + '</div></td>' +
    '<td class="rv-cell">' + reviewSelectHtml(p, reviewItem('checkin'), 'review-select-sm') + '</td>' +
    '<td class="rv-cell"><div class="rv-row rv-hours">' + hoursCellHtml(p, opt) +
      reviewSelectHtml(p, reviewItem('hours'), 'review-select-sm') + '</div></td>' +
    '<td class="wk-confirm">' + confirmCellHtml(p) + '</td>' +
    '<td><input class="review-note" data-review-note="' + esc(p.id) + '" value="' +
      esc(p.reviewNote || '') + '" placeholder="复核备注（选填）"></td>' +
    '<td class="wk-ops"><button class="icon-btn" data-action="review-plan" data-id="' + esc(p.id) +
      '" title="复核详情">' + icon('clipboard') + '</button></td></tr>';
}

/* ---- 工具栏 / 指标 / 提醒 / 筛选 ---- */
function reviewNavHtml() {
  const dimSeg = '<div class="seg">' +
    [['time', '按时间'], ['manager', '按项目经理']].map(([k, label]) =>
      '<button class="' + (state.reviewDim === k ? 'active' : '') + '" data-action="review-dim" data-value="' + k + '">' + label + '</button>').join('') +
    '</div>';
  let middle = '';
  if (state.reviewDim === 'manager') {
    middle = '<button class="btn btn-icon" data-action="settle-prev" title="上个月">' + icon('left') + '</button>' +
      '<input type="month" id="settleMonth" class="month-input" value="' + esc(state.settleMonth) + '">' +
      '<button class="btn btn-icon" data-action="settle-next" title="下个月">' + icon('right') + '</button>' +
      '<button class="btn btn-sm" data-action="settle-now">回到本月</button>' +
      '<label class="check-inline"><input type="checkbox" id="settleFuture"' + (state.settleIncludeFuture ? ' checked' : '') + '>含未到期</label>';
  } else {
    middle = '<button class="btn btn-icon" data-action="review-prev" title="上一个范围">' + icon('left') + '</button>' +
      '<div class="week-range">' + reviewLabel() + '</div>' +
      '<button class="btn btn-icon" data-action="review-next" title="下一个范围">' + icon('right') + '</button>' +
      '<button class="btn btn-sm" data-action="review-today">回到今天</button>' +
      '<div class="seg seg-soft">' +
      [['day', '按天'], ['week', '按周'], ['month', '按月']].map(([k, label]) =>
        '<button class="' + (state.reviewScope === k ? 'active' : '') + '" data-action="review-scope" data-value="' + k + '">' + label + '</button>').join('') +
      '</div>';
  }
  const scoped = reviewScopeList();
  const readyN = scoped.filter(p => !isConfirmed(p) && canConfirm(p)).length;
  const pendingN = scoped.filter(p => !isConfirmed(p)).length;
  const doneN = scoped.filter(p => isConfirmed(p)).length;
  // 一键确认只动没签字、且所在时段没被锁的安排
  const editableN = scoped.filter(p => !reviewLocked(p) && !slotReviewLocked(p)).length;
  // 已齐的本来就会自动签，这里主要给「一批都还没齐」时一条批量手动确认的入口
  const bulkText = readyN ? '确认已齐的 ' + readyN + ' 条'
    : pendingN ? '手动确认未满足的 ' + pendingN + ' 条' : '全部已确认 ' + doneN + ' 条';
  return '<div class="week-toolbar review-toolbar"><div class="week-nav">' + dimSeg + middle + '</div>' +
    '<div class="week-toolbar-right">' +
      '<button class="btn btn-sm" data-action="settle-help">工作复核规则</button>' +
      '<button class="btn btn-sm' + (editableN ? ' btn-primary' : '') + '" data-action="review-all-yes"' +
        (editableN ? '' : ' disabled') + ' title="' + (editableN
          ? '把当前范围未锁定的 ' + editableN + ' 条安排，派单 / 打卡 / 工时 一键全设为「已」；工时空缺按时段预估补录，三项齐后自动复核确认'
          : '当前范围没有可修改的安排（都已复核确认或同段已锁定）') + '">' +
        icon('check') + '一键确认</button>' +
      '<button class="btn btn-sm" data-action="review-bulk" title="打卡记为已打卡，并按时段预估补工时">' + icon('check') + '一键补齐</button>' +
      '<button class="btn btn-sm' + (pendingN ? (readyN ? ' btn-primary' : '') : '') + '" data-action="review-confirm-bulk"' +
        (pendingN ? '' : ' disabled') + ' title="' + (pendingN ? '批量确认；有未满足项时会先问一次「是否已处置」' : '当前范围全部已确认') + '">' +
        icon('clipboard') + bulkText + '</button>' +
    '</div></div>';
}
function reviewKpiHtml(list) {
  const st = reviewStats(list);
  const sst = settleStats(list);
  return '<div class="stat-grid stat-grid-4">' +
    '<div class="stat-card"><div class="stat-top"><span>复核完成率</span><span class="stat-ico bg-blue">' + icon('clipboard') + '</span></div>' +
      '<div class="stat-value">' + st.rate + '%</div><div class="stat-foot">已确认 ' + st.confirmed + ' / ' + st.total +
      ' 条 · 待确认 ' + st.ready + ' 条 · 三项未齐 ' + (st.total - st.complete) + ' 条' +
      (st.retired ? ' · 退场 ' + st.retired + ' 条不计入' : '') + '</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>缺打卡</span><span class="stat-ico ' + (sst.miss.checkin ? 'bg-red' : 'bg-green') + '">' + icon('alert') + '</span></div>' +
      '<div class="stat-value">' + sst.miss.checkin + '<small>条</small></div>' +
      '<div class="stat-foot">' + (sst.hoursAtRisk ? '涉及工时 ' + sst.hoursAtRisk + 'h 可能不被认可' : '打卡齐全，工时有效') + '</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>缺工时</span><span class="stat-ico ' + (sst.miss.hours ? 'bg-orange' : 'bg-green') + '">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + sst.miss.hours + '<small>条</small></div>' +
      '<div class="stat-foot">已填 ' + sst.hoursFilled + 'h / ' + sst.slots + ' 个时段 · 按时段预估共 ' + sst.hoursShould + 'h</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>已派单</span><span class="stat-ico ' + (sst.miss.dispatch ? 'bg-orange' : 'bg-green') + '">' + icon('users') + '</span></div>' +
      '<div class="stat-value">' + st.dispatch.yes + '<small>/ ' + list.length + '</small></div>' +
      '<div class="stat-foot">未派单 ' + st.dispatch.no + ' · 已申请待派 ' + sst.applied + ' · 已结算 ' + sst.settled + '</div></div>' +
    '</div>';
}
function reviewAlertHtml(list) {
  if (!list.length) return '';
  const st = reviewStats(list);
  const sst = settleStats(list);
  const late = list.filter(p => isReviewLate(p));
  if (!st.pending) {
    return '<div class="review-alert ok"><span class="ra-ico">' + icon('check') + '</span>' +
      '<div class="ra-main"><b>当前范围已全部确认复核</b><span>共 ' + list.length + ' 条，全部已签字确认</span></div>' +
      (sst.applied ? '<button class="btn btn-sm" data-action="review-filter" data-value="applied">看已申请待派的 ' + sst.applied + ' 条</button>' : '') + '</div>';
  }
  const facts = [
    late.length ? '超 ' + STALE_DAYS + ' 天未复核 ' + late.length + ' 条' : '',
    st.ready ? '三项已齐待确认 ' + st.ready + ' 条' : '',
    sst.miss.checkin ? '缺打卡 ' + sst.miss.checkin : '',
    sst.miss.hours ? '缺工时 ' + sst.miss.hours : '',
    sst.miss.dispatch ? '派单未满足 ' + sst.miss.dispatch : ''
  ].filter(Boolean).join(' · ');
  return '<div class="review-alert ' + (late.length ? 'warn' : '') + '">' +
    '<span class="ra-ico">' + (late.length ? icon('alert') : icon('clipboard')) + '</span>' +
    '<div class="ra-main"><b>还有 ' + st.pending + ' 条工作没确认复核' + (late.length ? '，其中 ' + late.length + ' 条已拖过 ' + STALE_DAYS + ' 天' : '') + '</b>' +
      '<span>' + facts + '</span></div>' +
    '<button class="btn btn-sm" data-action="review-filter" data-value="' + (late.length ? 'late' : 'pending') + '">' +
      (late.length ? '只看逾期' : '只看未完成') + '</button>' +
    (st.ready ? '<button class="btn btn-sm" data-action="review-confirm-bulk">' + icon('check') + '确认已齐的 ' + st.ready + ' 条</button>' : '') +
    (sst.miss.dispatch ? '<button class="btn btn-sm btn-primary" data-action="review-dim" data-value="manager">按经理去申请派单</button>' : '') +
    '</div>';
}
/* 空档日提示：漏填的日子根本不在 DATA.plans 里，复核和 KPI 都看不见。
   点日期直接开「新增安排」并预填那天，补完这条就从清单里消失。 */
function gapSummaryHtml() {
  const month = state.reviewDate.slice(0, 7);
  const days = gapWorkdays(month);
  if (!days.length) return '';
  const chips = days.map(k =>
    '<button class="gap-chip" data-action="gap-add" data-date="' + esc(k) +
      '" title="点一下给这天补一条安排">' + esc(mdShortOf(k)) +
      '<small>周' + '日一二三四五六'[fromKey(k).getDay()] + '</small></button>').join('');
  return '<div class="gap-summary">' +
    '<span class="gap-ico">' + icon('alert') + '</span>' +
    '<div class="gs-main"><b>' + settleMonthLabel(month) + '有 ' + days.length + ' 个工作日还没排任何安排</b>' +
    '<span>复核只看已经排了的日子，这些空档不会出现在下面的清单里。点日期直接补安排。</span>' +
    '<div class="gap-chips">' + chips + '</div></div></div>';
}
function reviewFilterHtml(list) {
  const st = reviewStats(list);
  const sst = settleStats(list);
  const f = state.reviewFilter;
  const opts = [['all', '全部 ' + list.length], ['pending', '未确认 ' + st.pending]];
  if (list.some(p => isReviewLate(p))) opts.push(['late', '逾期 ' + list.filter(p => isReviewLate(p)).length]);
  if (st.ready) opts.push(['toConfirm', '待确认 ' + st.ready]);
  opts.push(['noCheckin', '缺打卡 ' + sst.miss.checkin]);
  opts.push(['noHours', '缺工时 ' + sst.miss.hours]);
  opts.push(['noDispatch', '派单未满足 ' + sst.miss.dispatch]);
  opts.push(['applied', '已申请 ' + sst.applied]);
  opts.push(['settled', '已结算 ' + sst.settled]);
  return '<div class="filter-bar"><div class="seg seg-soft">' +
    opts.map(([k, label]) => '<button class="' + (f === k ? 'active' : '') + '" data-action="review-filter" data-value="' + k + '">' + label + '</button>').join('') +
    '</div><span class="muted filter-note">每项互斥单选，除「已」外都标红；三项全初始（未申请 / 待确认 / 未填写）时复核确认格给「一键设为已」，点一下三项设已并自动确认；只要动过任一项，未齐就走「手动确认」并二次确认处置（督促派单 / 处理打卡异常 / 跟进工时填写）；已确认后三项锁定</span></div>';
}

/* ---- 按时间：逐条复核 ---- */
function reviewTimeTable(list) {
  const rows = list.filter(p => reviewFilterMatch(p, state.reviewFilter));
  const body = rows.length ? rows.map(p => reviewRowHtml(p, {
    slotLeader: isSlotLeader(rows, p), slotCount: slotPlans(p).length
  })).join('')
    : '<tr><td colspan="11">' + emptyBox('没有符合条件的安排', '换个范围或筛选条件看看') + '</td></tr>';
  return '<div class="card" style="overflow-x:auto"><table class="issue-table review-table"><thead><tr>' +
    '<th>日期</th><th>时段</th><th>项目档案</th><th>工作内容</th><th>实施人员</th>' +
    '<th>派单</th><th>打卡</th><th>工时</th><th>复核确认</th><th>复核备注</th><th>操作</th>' +
    '</tr></thead><tbody>' + body + '</tbody></table></div>' +
    '<div class="hint-bar">复核顺序：<b>先派单 → 再确认打卡 → 最后填工时</b>，没派单、没打卡的工时不算有效工时。' +
    '每项<b>互斥单选</b>：派单「已派单 / 未派单 / 未申请」、打卡「已打卡 / 未打卡 / 待确认」、工时「已填写 / 未填写」；除「已」外都<b>标红</b>并算未满足。' +
    '三项都是「已」→ <b>自动复核确认</b>；<b>三项全初始</b>（未申请 / 待确认 / 未填写）时，复核确认格给蓝色「<b>一键设为已</b>」，点一下把三项全设已、补时段预估工时并自动确认；' +
    '只要动过任一项，除「已确认」外都算非正常状态，未齐一律<b>手动确认</b>并二次确认处置（督促项目经理派单 / 处理打卡异常 / 跟进工时填写），也可用工具栏「一键确认」批量处理。' +
    '<b>已复核确认后，派单 / 打卡 / 工时 全部锁定</b>（带锁图标），需先点「已确认」把复核状态改回未确认，才能再改。' +
    '工时按<b>日期 + 时段</b>合计：同一时段有多条安排时只填一个数，其余行显示「同段 N 条」，不会重复计。' +
    '超 ' + STALE_DAYS + ' 天没确认的行会标红提醒。</div>';
}

/* ---- 按项目经理：先归集申请派单，再逐条复核 ---- */
function managerGroupsHtml(month) {
  const all = settleScopedPlans(month, state.settleIncludeFuture);
  const groups = settleGroupsOf(all);
  const f = state.reviewFilter;
  if (!groups.length) {
    return '<div class="card panel">' + emptyBox('本月还没有工作安排', '先在工作安排里填写安排，月底再按经理归集申请派单') + '</div>';
  }
  return groups.map(g => {
    const gst = settleStats(g.plans);
    const rst = reviewStats(g.plans);
    const batch = activeBatchOf(month, g.managerId);
    const sentN = batch ? batch.planIds.length : 0;
    const cpy = copyRecordOf(month, g.key);
    const projChips = Object.keys(g.projectIds).map(pid => {
      const proj = projectById(pid);
      return proj ? '<span class="chip chip-mini"><i class="dot" style="background:' + esc(proj.color) + '"></i>' +
        esc(proj.name) + '<em>' + esc(proj.code || '') + '</em></span>' : '';
    }).join('');
    const rows = g.plans.filter(p => reviewFilterMatch(p, f));
    const tbody = rows.length ? rows.map(p => reviewRowHtml(p, {
      noPeriod: true, slotLeader: isSlotLeader(rows, p), slotCount: slotPlans(p).length
    })).join('')
      : '<tr><td colspan="10">' + emptyBox('这条筛选下没有工作', '切换到「全部」看看') + '</td></tr>';
    return '<div class="card settle-group">' +
      '<div class="sg-head"><div class="sg-who">' +
        (g.managerId ? personAvatar(personById(g.managerId), 'large') : '<span class="person-avatar large" style="background:#c3cbd9">?</span>') +
        '<div><div class="sg-name">' + esc(g.name || '未指定项目经理') +
          (g.name ? ' <span class="sg-role">项目经理</span>' : '') + '</div>' +
          '<div class="sg-meta">' + esc(g.phone || '未填写电话') + ' · ' + Object.keys(g.projectIds).length + ' 个项目 · ' + g.plans.length + ' 条工作' +
          (batch ? ' · <b class="text-orange">本批已申请 ' + sentN + ' 条</b>（' + fmtTime(batch.sentAt) + ' 发出）' : '') + '</div></div></div>' +
        '<div class="sg-nums">' +
          '<span><b>' + gst.hoursFilled + '</b>h 已填</span>' +
          '<span><b>' + (gst.ready + gst.applied + gst.settled) + '</b>/' + gst.total + ' 可结算</span>' +
          '<span class="' + (gst.miss.dispatch ? 'sg-warn' : '') + '"><b>' + gst.miss.dispatch + '</b> 派单未满足</span>' +
          '<span class="' + (gst.miss.checkin ? 'sg-warn' : '') + '"><b>' + gst.miss.checkin + '</b> 缺打卡</span>' +
          '<span class="' + (rst.ready ? 'sg-warn' : '') + '"><b>' + rst.confirmed + '</b>/' + rst.total + ' 已确认' +
            (rst.ready ? '（待确认 ' + rst.ready + '）' : '') + '</span>' +
        '</div>' +
        '<div class="sg-acts">' +
          '<button class="btn btn-sm ' + (cpy ? 'btn-copied' : 'btn-primary') + '" data-action="dispatch-modal" data-key="' + esc(g.key) + '" data-month="' + esc(month) + '">' +
            icon('clipboard') + (gst.miss.dispatch ? '申请派单（' + gst.miss.dispatch + ' 条）' : '派单申请单') + copyBadgeHtml(cpy) + '</button>' +
          '<button class="btn btn-sm' + (rst.ready ? ' btn-primary' : '') + '" data-action="review-confirm-group" data-key="' + esc(g.key) + '"' +
            (g.plans.length - rst.confirmed ? '' : ' disabled') + ' title="' + (rst.ready ? '把这位经理名下三项已齐的 ' + rst.ready + ' 条批量确认' : '还有未满足项时会先问一次「是否已处置」') + '">' +
            icon('check') + (rst.ready ? '整组确认 ' + rst.ready + ' 条'
              : (g.plans.length - rst.confirmed ? '整组确认 ' + (g.plans.length - rst.confirmed) + ' 条' : '整组已确认')) + '</button>' +
          '<button class="btn btn-sm" data-action="settle-fill-hours" data-key="' + esc(g.key) + '">按预估补工时</button>' +
          '<button class="btn btn-sm btn-ghost" data-action="export-settle-group" data-key="' + esc(g.key) + '">导出本组</button>' +
        '</div></div>' +
      '<div class="sg-projects">' + projChips +
        '<span class="sg-progress"><i style="width:' + gst.rate + '%"></i><em>' + gst.rate + '% 可结算</em></span></div>' +
      '<div class="sg-table-wrap"><table class="issue-table settle-table"><thead><tr>' +
        '<th>日期</th><th>项目档案</th><th>工作内容</th><th>实施人员</th><th>派单</th><th>打卡</th><th>工时</th>' +
        '<th>复核确认</th><th>复核备注</th><th></th>' +
      '</tr></thead><tbody>' + tbody + '</tbody></table></div></div>';
  }).join('') + batchLogHtml(month) +
    '<div class="hint-bar">按经理复核：<b>派单 → 打卡 → 工时</b>三项都是「已」的会<b>自动确认</b>；标成「未 / 未申请 / 待确认」的需手动确认，' +
    '并在二次确认里回答「未满足项是否已处置」。组头的「整组确认」会先自动签已齐的，缺项的再单独问一次；工具栏「一键确认」可把当前范围三项全设为「已」。' +
    '<b>已确认的行三项锁定</b>，撤销确认后才能再改；批量申请派单 / 补工时会自动跳过这些行。' +
    '超 ' + STALE_DAYS + ' 天没确认的行会标红。</div>';
}

/* ---- 派单批次记录：某月发给谁、什么时候发的 ----
 * 只记录「申请发出」这一件事；经理到底派没派，以工作复核里的派单结论为准，
 * 这里不再做标记（否则又多出一本和结论对不上的账）。 */
function batchLogHtml(month) {
  const list = batchesOf().filter(b => b.month === month).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) return '';
  const rows = list.map(b => {
    const bs = BATCH_STATUS[b.status] || BATCH_STATUS.sent;
    return '<tr><td class="wk-mono">' + esc(settleMonthLabel(b.month)) + '</td>' +
      '<td>' + esc(b.managerName || '未指定') + '</td>' +
      '<td>' + (b.planIds || []).length + ' 条</td>' +
      '<td><span class="tag ' + bs.cls + '">' + bs.label + '</span>' +
        (b.status === 'dispatched' && b.dispatchedAt ? '<div class="cell-sub">' + fmtTime(b.dispatchedAt) + ' 派单</div>' : '') + '</td>' +
      '<td class="wk-mono">' + (b.sentAt ? fmtTime(b.sentAt) : '—') + '</td>' +
      '<td class="wk-ops">' +
        '<button class="btn btn-sm btn-ghost" data-action="batch-revoke" data-id="' + esc(b.id) + '">撤回</button>' +
      '</td></tr>';
  }).join('');
  return '<div class="card panel batch-log"><div class="mini-head"><div class="mini-title">派单申请记录（' + settleMonthLabel(month) + '）</div>' +
    '<span class="count-pill">' + list.length + '</span></div>' +
    '<div class="scroll-box"><table class="issue-table batch-table"><thead><tr>' +
    '<th>归属月</th><th>项目经理</th><th>条数</th><th>状态</th><th>发出时间</th><th>操作</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="hint-bar" style="margin:10px 12px 12px">批次只记「申请发出去」这件事；经理是否派单，看工作复核里这条工作的<b>派单结论</b>，两处口径一致。</div></div>';
}

function reviewBody() {
  const list = reviewScopeList();
  return reviewNavHtml() + reviewKpiHtml(list) + reviewAlertHtml(list) +
    gapSummaryHtml() +
    leaveSummaryHtml(state.settleMonth) + retiredSummaryHtml(state.settleMonth) +
    reviewFilterHtml(list) +
    (state.reviewDim === 'manager' ? managerGroupsHtml(state.settleMonth) : reviewTimeTable(list));
}
/* 请假提示条：本月有请假才出现。只做说明与跳转，不占复核/结算的任何分母 */
function leaveSummaryHtml(month) {
  const ps = DATA.plans.filter(p => String(p.date).slice(0, 7) === month && isLeave(p));
  if (!ps.length) return '';
  const st = SettleCore.leaveStats(DATA, ps);
  const types = Object.keys(st.byType).map(k => (LEAVE_TYPE[k] || k) + ' ' + st.byType[k]).join(' · ');
  const people = Object.keys(st.byPerson).map(id => personName(id)).filter(Boolean).join('、');
  return '<div class="leave-summary">' + icon('clock') +
    '<div class="ls-main"><b>' + settleMonthLabel(month) + '请假 ' + st.total + ' 条 · ' + st.hours + ' 小时</b>' +
    '<span>' + esc(types) + (people ? ' · ' + esc(people) : '') +
      '。请假不挂项目、不走派单与复核，也不进下面的工时结算。</span></div>' +
    '<button class="btn btn-sm" data-action="goto" data-view="leave" data-leave-month="' + month + '">查看请假记录</button></div>';
}

/* 取消 / 顺延条：这两种当天已经退场，不进复核分母。
   给一条说明，避免「上月 30 条，这里只数 28 条」的困惑。 */
function retiredSummaryHtml(month) {
  const list = DATA.plans.filter(p => String(p.date).slice(0, 7) === month && !isLeave(p) && isRetired(p));
  if (!list.length) return '';
  const st = SettleCore.retiredStats(list);
  const cancelN = st.cancel - st.handoff;
  const facts = [
    st.carry ? '顺延 ' + st.carry : '',
    st.handoff ? '转待办 ' + st.handoff : '',
    cancelN ? '取消 ' + cancelN : ''
  ].filter(Boolean).join(' · ');
  return '<div class="retire-summary">' + icon('clock') +
    '<div class="ls-main"><b>' + settleMonthLabel(month) + '有 ' + st.total + ' 条已退场</b>' +
    '<span>' + esc(facts) + '。取消 / 顺延当天就不再是待办，所以不计入下面的复核分母与工时结算；' +
      '原记录不再占工作安排的位置，顺延说明（含操作时间）写在新安排的备注里，点开当天明细仍能看到它挪到了哪天。</span></div>' +
    '<button class="btn btn-sm" data-action="goto" data-view="calendar">去工作安排看</button></div>';
}

/* ============ 请假记录（侧栏独立视图） ============
 * 数据就是 kind=leave 的工作安排，这里只是换个视角：按月看条数、工时、谁请了、请的什么假。
 * 只读 + 跳转，不往 DATA 里写任何东西；改请假还是回「工作安排」的弹窗。 */
function leaveScopePlans(month) {
  return DATA.plans.filter(p => isLeave(p) && String(p.date).slice(0, 7) === month);
}
function leaveFilteredPlans(month) {
  const kw = state.leaveKeyword.trim().toLowerCase();
  return leaveScopePlans(month).filter(p => {
    if (state.leaveType !== 'all' && leaveTypeOf(p) !== state.leaveType) return false;
    if (!kw) return true;
    return [mdText(p.title), mdText(p.note), leaveLabel(p), staffLabel(p), p.date]
      .join(' ').toLowerCase().includes(kw);
  }).sort((a, b) => a.date.localeCompare(b.date) ||
    (PLAN_PERIOD[periodOf(a)].order - PLAN_PERIOD[periodOf(b)].order));
}
/* 按人汇总：一条请假挂了两个人，两个人各算一次（各自都不在岗） */
function leavePersonGroups(plans) {
  const map = new Map();
  plans.forEach(p => {
    const ids = staffIdsOf(p);
    (ids.length ? ids : ['']).forEach(id => {
      const k = id || '__none';
      if (!map.has(k)) map.set(k, { id, plans: [] });
      map.get(k).plans.push(p);
    });
  });
  return Array.from(map.values()).map(g => {
    const m = SettleCore.leaveStats(DATA, g.plans);
    return { id: g.id, plans: g.plans, total: m.total, hours: m.hours, days: m.dayCount, byType: m.byType };
  }).sort((a, b) => b.hours - a.hours || b.total - a.total);
}
function leaveTypeChipsHtml(month) {
  const all = leaveScopePlans(month);
  const st = SettleCore.leaveStats(DATA, all);
  const item = (k, label, n) => '<button class="leave-chip' + (state.leaveType === k ? ' is-on' : '') +
    '" data-action="leave-type" data-value="' + k + '">' + esc(label) +
    (n ? '<b>' + n + '</b>' : '') + '</button>';
  const rest = Object.keys(LEAVE_TYPE).filter(k => (st.byType[k] || 0) > 0)
    .map(k => item(k, LEAVE_TYPE[k], st.byType[k])).join('');
  return '<div class="leave-types">' + item('all', '全部类型', all.length) + rest + '</div>';
}
function leaveBarHtml(month, bare) {
  const yAll = DATA.plans.filter(p => isLeave(p) && String(p.date).slice(0, 4) === month.slice(0, 4));
  const yst = SettleCore.leaveStats(DATA, yAll);
  const dimSeg = bare ? '' : '<div class="seg">' +
    [['person', '按人汇总'], ['list', '明细列表']].map(([k, label]) =>
      '<button class="' + (state.leaveDim === k ? 'active' : '') + '" data-action="leave-dim" data-value="' + k + '">' + label + '</button>').join('') +
    '</div>' +
    '<input class="search-input" id="leaveSearch" type="search" placeholder="搜索姓名 / 事由 / 类型" value="' + esc(state.leaveKeyword) + '">';
  return '<div class="filter-bar leave-bar">' +
    '<button class="btn btn-icon" data-action="leave-prev" title="上个月">' + icon('left') + '</button>' +
    '<input type="month" id="leaveMonth" class="month-input" value="' + esc(month) + '">' +
    '<button class="btn btn-icon" data-action="leave-next" title="下个月">' + icon('right') + '</button>' +
    '<button class="btn btn-sm" data-action="leave-now">回到本月</button>' +
    dimSeg +
    '<span class="muted leave-year-note">' + month.slice(0, 4) + ' 年累计 ' + yst.total + ' 条 · ' + yst.hours + ' 小时 · ' +
      Object.keys(yst.days).length + ' 天有请假</span>' +
    '</div>';
}
function leaveKpiHtml(month, list) {
  const st = SettleCore.leaveStats(DATA, list);
  const people = Object.keys(st.byPerson).length;
  const types = Object.keys(st.byType).length;
  const topType = Object.keys(st.byType).sort((a, b) => st.byType[b] - st.byType[a])[0];
  return '<div class="stat-grid stat-grid-4">' +
    '<div class="stat-card"><div class="stat-top"><span>请假条数</span><span class="stat-ico bg-purple">' + icon('leave') + '</span></div>' +
      '<div class="stat-value">' + st.total + '<small>条</small></div>' +
      '<div class="stat-foot">涉及 ' + types + ' 种假' +
        (topType ? ' · ' + esc(LEAVE_TYPE[topType] || topType) + '最多' : '') + '</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>折合工时</span><span class="stat-ico bg-orange">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + st.hours + '<small>小时</small></div>' +
      '<div class="stat-foot">上午 / 下午 4h、晚上 4h、全天 8h</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>请假人数</span><span class="stat-ico bg-blue">' + icon('users') + '</span></div>' +
      '<div class="stat-value">' + people + '<small>人</small></div>' +
      '<div class="stat-foot">' + (people ? '人均 ' + Math.round(st.hours / people * 10) / 10 + ' 小时' : '本月没有人请假') + '</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>涉及天数</span><span class="stat-ico bg-green">' + icon('calendar') + '</span></div>' +
      '<div class="stat-value">' + st.dayCount + '<small>天</small></div>' +
      '<div class="stat-foot">' + (st.dayCount
        ? '平均每天 ' + (Math.round(st.total / st.dayCount * 10) / 10) + ' 条'
        : '本月无请假') + '</div></div>' +
    '</div>';
}
function leaveTypeMini(byType) {
  const keys = Object.keys(byType || {}).sort((a, b) => byType[b] - byType[a]);
  if (!keys.length) return '<span class="muted">—</span>';
  return '<span class="leave-tags">' + keys.map(k =>
    '<span class="leave-tag lt-' + k + '">' + esc(LEAVE_TYPE[k] || k) +
      (byType[k] > 1 ? ' ×' + byType[k] : '') + '</span>').join('') + '</span>';
}
function leaveDatesText(plans) {
  const list = plans.slice().sort((a, b) => a.date.localeCompare(b.date));
  const shown = list.slice(0, 4).map(p => fmtCN(p.date).replace('月', '/').replace('日', '') +
    (periodOf(p) === 'allday' ? '' : ' ' + PLAN_PERIOD[periodOf(p)].label.charAt(0)));
  return esc(shown.join('、')) + (list.length > 4 ? ' 等 ' + list.length + ' 条' : '');
}
function leavePersonTableHtml(list) {
  const groups = leavePersonGroups(list);
  if (!groups.length) return '<div class="card">' +
    emptyBox('这个月没有请假记录', '点右上角「记一条请假」，或在「工作安排」里把一条安排改成请假') + '</div>';
  const rows = groups.map(g => {
    const p = g.id ? personById(g.id) : null;
    return '<tr>' +
      '<td><div class="person-cell">' + (p ? personAvatar(p) : '<span class="acct-ava">?</span>') +
        '<div><b>' + (p ? esc(p.name) : '未指定人员') + '</b>' +
        '<div class="cell-sub">' + esc((p && [p.department, p.role].filter(Boolean).join(' · ')) || '—') + '</div></div></div></td>' +
      '<td class="wk-mono">' + g.total + ' 条</td>' +
      '<td><b>' + g.hours + '</b> 小时</td>' +
      '<td>' + g.days + ' 天</td>' +
      '<td>' + leaveTypeMini(g.byType) + '</td>' +
      '<td class="leave-dates">' + leaveDatesText(g.plans) + '</td>' +
      '<td class="nowrap"><button class="link-btn" data-action="leave-person" data-id="' + esc(g.id) + '" ' +
        'data-name="' + esc(p ? p.name : '') + '">看明细</button></td></tr>';
  }).join('');
  return '<div class="card" style="overflow-x:auto"><table class="issue-table leave-table"><thead><tr>' +
    '<th>人员</th><th>条数</th><th>折合工时</th><th>涉及天数</th><th>假别构成</th><th>请假日期</th><th>操作</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="hint-bar">按人汇总：一条请假挂了两个人，两个人各算一次。点「看明细」跳到明细列表并自动筛这个人。</div>';
}
function leaveListTableHtml(list) {
  if (!list.length) return '<div class="card">' +
    emptyBox('这个月没有符合条件的请假记录', '换个月份、清零筛选条件，或点右上角「记一条请假」先记一条') + '</div>';
  const rows = list.map(p => {
    const t = leaveTypeOf(p);
    return '<tr>' +
      '<td class="wk-mono nowrap">' + esc(fmtCN(p.date)) + '<div class="cell-sub">' + WEEK_FULL_NAMES[dowOf(p.date)] + '</div></td>' +
      '<td><span class="tag ' + (PLAN_PERIOD[periodOf(p)] || PLAN_PERIOD.allday).cls + '">' +
        (PLAN_PERIOD[periodOf(p)] || PLAN_PERIOD.allday).label + '</span></td>' +
      '<td>' + esc(staffLabel(p) || '未指定人员') + '</td>' +
      '<td>' + leaveTypeMini({ [t]: 1 }) + '</td>' +
      '<td>' + esc(mdText(p.title || leaveLabel(p))) + (p.note ? '<div class="cell-sub">' + esc(mdText(p.note)) + '</div>' : '') + '</td>' +
      '<td class="wk-mono">' + (SettleCore.hoursOf(DATA, p) || 0) + ' h</td>' +
      '<td class="nowrap">' +
        '<button class="icon-btn" data-action="edit-plan" data-id="' + esc(p.id) + '" title="编辑这条请假">' + icon('edit') + '</button>' +
        '<button class="icon-btn" data-action="delete-plan" data-id="' + esc(p.id) + '" title="删除这条请假">' + icon('trash') + '</button>' +
      '</td></tr>';
  }).join('');
  return '<div class="card" style="overflow-x:auto"><table class="issue-table leave-table"><thead><tr>' +
    '<th>日期</th><th>时段</th><th>人员</th><th>假别</th><th>说明</th><th>折合工时</th><th>操作</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function leaveBody() {
  const month = state.leaveMonth;
  const monthPlans = leaveScopePlans(month);
  const tail = '<div class="hint-bar">折合工时按上午 / 下午 4h、晚上 4h、全天 8h 折算，同一天同一时段只算一次。' +
    '请假就是一条特殊的<b>工作安排</b>（类型 = 请假），所以占用「日期 + 时段」，' +
    '同一天这个人不能再排项目活。它不进派单 / 复核 / 项目工时结算，也不挂项目与问题；' +
    '要改要删，在明细里点编辑，或直接到「工作安排」里改那一条。</div>';
  /* 整个月一条都没有：别摆一堆 0，直接给一个能动手的空态 */
  if (!monthPlans.length) {
    return leaveBarHtml(month, true) +
      '<div class="card leave-empty">' +
        emptyBox(settleMonthLabel(month) + '还没有请假记录', '在「工作安排」里把某条安排切成请假，或直接点下面这个按钮记一条') +
        '<div class="leave-empty-act"><button class="btn btn-primary" data-action="new-plan" data-kind="leave">' +
          icon('plus') + '记一条请假</button></div>' +
      '</div>' + tail;
  }
  const list = leaveFilteredPlans(month);
  return leaveBarHtml(month) + leaveKpiHtml(month, list) + leaveTypeChipsHtml(month) +
    (state.leaveDim === 'person' ? leavePersonTableHtml(list) : leaveListTableHtml(list)) + tail;
}
function exportLeaveCsv() {
  const month = state.leaveMonth;
  const heads = ['日期', '星期', '时段', '人员', '假别', '说明', '折合工时(h)', '备注', '记录时间'];
  const lines = leaveFilteredPlans(month).map(p => [
    fmtFullCN(p.date), WEEK_FULL_NAMES[dowOf(p.date)], (PLAN_PERIOD[periodOf(p)] || PLAN_PERIOD.allday).label,
    staffLabel(p), leaveLabel(p), mdText(p.title) || '', SettleCore.hoursOf(DATA, p) || 0,
    p.note || '', p.createdAt ? fmtTime(p.createdAt) : ''
  ]);
  exportTableXlsx('请假记录_' + month, '请假记录', heads, lines);
  toast('已导出 ' + lines.length + ' 条请假记录');
}

/* ============ 弹窗：派单申请单 ============ */
function openDispatchModal(key, monthArg, planId) {
  const month = monthArg || state.settleMonth;
  const g = settleGroupByKey(key, month);
  if (!g) { toast('这位经理 ' + settleMonthLabel(month) + ' 没有工作记录'); return; }
  const st = settleStats(g.plans);
  const pending = g.plans.filter(p => dispatchNeeded(p) && !dispatchOk(p));
  const batch = activeBatchOf(month, g.managerId);
  const rows = g.plans.map((p, i) => {
    const proj = projectById(p.projectId);
    return '<tr><td class="wk-mono">' + (i + 1) + '</td><td>' + fmtCN(p.date) + '</td>' +
      '<td>' + esc(proj ? proj.name : '未关联项目') + '<div class="cell-sub">' + esc(proj ? proj.code : '') + '</div></td>' +
      '<td>' + esc(mdText(p.title)) + '</td><td>' + esc(staffLabel(p) || '—') + '</td>' +
      '<td>' + (hoursFilled(p) ? p.hours + 'h' : '<span class="muted">待填</span>') + '</td>' +
      '<td>' + reviewTagHtml(p, 'checkin') + '</td>' +
      '<td>' + reviewTagHtml(p, 'dispatch') + '</td></tr>';
  }).join('');
  const batchLine = batch
    ? '<div class="info-tip">本批已发出 ' + batch.planIds.length + ' 条（' + fmtTime(batch.sentAt) + '）。' +
        '批次只记发出时间；经理实际派没派，回来在下面「派单」列按结论勾选（发出后默认按已派单推断，没派就改成未派单）。</div>'
    : (pending.length
        ? '<div class="info-tip">本次将把 ' + pending.length + ' 条派单未满足的工作归入同一批，发给 ' + esc(g.name || '项目经理') + ' 统一派单。</div>'
        : '<div class="info-tip">本组派单结论均为「已派单」（工作复核口径），无需再发申请；下方清单可留档或发给经理核对。' +
          '批次流程尚未发起不影响结论：一键确认 / 手选「已派单」不会生成批次。</div>');
  const cpy = copyRecordOf(month, g.key);
  const html = modalHead('派单申请 · ' + esc(g.name || '未指定项目经理') + ' · ' + settleMonthLabel(month),
    '同一项目经理名下本月工作按项目归集，复制成一段文本发给经理，不需要回填工单号') +
    '<div class="modal-body"><div class="dispatch-doc">' +
      '<div class="doc-head"><div class="doc-title">工时派单申请</div>' +
        '<div class="doc-meta">致：' + esc(managerHonorific(g.name)) + (g.phone ? ' · ' + esc(g.phone) : '') +
        '　｜　归属月份：' + settleMonthLabel(month) + '</div></div>' +
      '<p class="doc-p">本月共 <b>' + g.plans.length + '</b> 条工作，合计已填工时 <b>' + st.hoursFilled + ' 小时</b>，' +
        '其中 <b class="text-orange">' + pending.length + ' 条派单未满足</b>' +
        (st.miss.checkin ? '、<b class="text-red">' + st.miss.checkin + ' 条考勤未确认</b>' : '') + '。</p>' +
      '<table class="doc-table"><thead><tr><th>#</th><th>日期</th><th>项目</th><th>工作内容</th><th>人员</th><th>工时</th><th>考勤</th><th>派单</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
      '<div class="doc-total">合计：' + g.plans.length + ' 条 · ' + st.hoursFilled + ' 小时 · 派单未满足 ' + pending.length + ' 条</div>' +
      '<div class="doc-foot">说明：表格里的「考勤 / 派单」取工作复核结论，供内部核对；<b>复制的申请文本只写项目名称 / 项目编号 / 工作内容 / 工时</b>，按项目分段，不带考勤。</div>' +
    '</div>' + batchLine +
    '<div class="dispatch-actions">' +
      '<button class="btn ' + (cpy ? 'btn-copied' : 'btn-primary') + '" data-action="copy-dispatch" data-key="' + esc(g.key) + '" data-month="' + esc(month) + '">' +
        icon('clipboard') + '复制申请文本' + copyBadgeHtml(cpy) + '</button>' +
      '<button class="btn" data-action="download-dispatch" data-key="' + esc(g.key) + '" data-month="' + esc(month) + '">' + icon('download') + '下载 TXT</button>' +
      '<button class="btn" data-action="export-settle-group" data-key="' + esc(g.key) + '" data-month="' + esc(month) + '">' + icon('download') + '导出本组 Excel</button>' +
      (pending.length ? '<button class="btn btn-primary" data-action="dispatch-apply" data-key="' + esc(g.key) + '" data-month="' + esc(month) + '" data-plan="' + esc(planId || '') + '">' + icon('check') + '标记已发给经理</button>' : '') +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="close-modal">完成</button>');
  /* 从复核弹窗进来时叠一层，关闭后回到原来的安排，不用重新找 */
  (document.getElementById('modalLayer').hidden ? openModal : openModalAbove)(html, true);
}

/* 标记已发给经理：建档 / 追加到本批 */
async function applyDispatch(key, month, planId) {
  const g = settleGroupByKey(key, month);
  if (!g) { toast('没有可申请的工作'); return null; }
  const lockedN = g.plans.filter(p => reviewLocked(p) && dispatchNeeded(p) && !dispatchOk(p)).length;
  // 已复核确认的安排派单结论已签字，这一批跳过；要改得先撤销那几条的复核确认
  const target = g.plans.filter(p => dispatchNeeded(p) && !dispatchOk(p) && !reviewLocked(p));
  let batch = activeBatchOf(month, g.managerId);
  if (!target.length) {
    toast(lockedN ? '这 ' + lockedN + ' 条已复核确认，派单已锁定；请先撤销复核确认'
      : '这批派单结论都已是「已派单」，无需再申请');
    return batch;
  }
  if (!await askConfirm('把「' + (g.name || '未指定经理') + '」名下 ' + target.length + ' 条工作标记为「已申请派单」？\n\n' +
    '会记下发出时间与批次，只代表申请已经发出去；经理实际派没派，回来在「派单」列按结论勾选。' +
    (lockedN ? '\n另有 ' + lockedN + ' 条已复核确认、派单已锁定，本次会跳过；如需处理请先撤销复核确认。' : ''))) return null;
  const now = Date.now();
  if (!batch) {
    batch = { id: uid(), month, managerId: g.managerId || '', managerName: g.name || '', planIds: [],
      status: 'sent', createdAt: now, sentAt: now, dispatchedAt: null, note: '' };
    DATA.batches.push(batch);
  }
  target.forEach(p => {
    p.batchId = batch.id;
    p.dispatch = 'yes';
    p.dispatchRv = 'auto';             // 批次发出去了，派单按事实算「已」
    p.submittedAt = now;
    if (batch.planIds.indexOf(p.id) < 0) batch.planIds.push(p.id);
  });
  autoConfirmSweep(target);            // 三项齐了自动确认
  batch.status = 'sent';
  batch.sentAt = now;
  batch.planIds = batch.planIds.filter(id => DATA.plans.some(x => x.id === id));
  logEvent('dispatch', '对「' + (g.name || '项目经理') + '」发出 ' + month + ' 派单申请（本批共 ' +
    batch.planIds.length + ' 条，本次新增 ' + target.length + ' 条）',
    batch.planIds.map(id => ({ type: 'plan', id: id })).concat([{ type: 'batch', id: batch.id }]),
    { type: 'batch', id: batch.id });
  const back = planId && modalFrames.length ? planId : '';
  save(); render(); closeModal();
  if (back) openReviewModal(back);   // 从复核弹窗进来：回到同一条安排并刷新派单状态
  toast('已记录派单申请 ' + target.length + ' 条' +
    (lockedN ? '；' + lockedN + ' 条已复核确认的已跳过' : ''));
  return batch;
}
async function revokeBatch(batchId) {
  const b = batchById(batchId);
  if (!b) return;
  const locked = DATA.plans.filter(p => p.batchId === b.id && reviewLocked(p));
  if (locked.length) {
    toast('这批里有 ' + locked.length + ' 条已复核确认，派单已锁定；请先到「工作复核」撤销这些复核确认，再撤回批次');
    return;
  }
  if (!await askConfirm('撤回这批派单申请？\n这 ' + b.planIds.length + ' 条工作会回到「未申请」，可以重新归集。')) return;
  DATA.plans.forEach(p => {
    if (p.batchId === b.id) {
      p.batchId = '';
      p.submittedAt = null;
      clearConfirm(p);                 // 派单凭证撤回，之前的复核签字失效
      p.dispatch = '';
      p.dispatchRv = 'auto';           // 回到「未派单」，等人重新申请
    }
  });
  DATA.batches = DATA.batches.filter(x => x.id !== b.id);
  save(); render();
  toast('已撤回本批，' + b.planIds.length + ' 条工作回到未申请');
}

/* ============ 弹窗：工作复核规则 ============ */
function openSettleHelpModal() {
  const html = modalHead('工作复核规则', '按 派单 → 打卡 → 工时 的顺序核对：每项互斥单选，三项都「已」自动确认，其余状态需手动确认') +
    '<div class="modal-body"><div class="rule-list">' +
      '<div class="rule-item"><b>① 是否派单 → 已派单</b><span>下拉三选一：<b>已派单 / 未派单 / 未申请</b>，只能占一个状态。没表态时按批次推断：同一项目经理名下的工作合成一张申请单发出后即算「已派单」，还没走流程的显示「未申请」；手选或「一键确认」则以人选的为准。<b>不需要回填工单号</b>，派单格旁的小图标可打开批次申请。</span></div>' +
      '<div class="rule-item"><b>② 是否打卡 → 已打卡</b><span>下拉三选一：<b>已打卡 / 未打卡 / 待确认</b>。新安排初始是「待确认」，核对考勤后再改成已 / 未打卡。除「已」外都标红，缺打卡的工时不算有效工时。</span></div>' +
      '<div class="rule-item"><b>③ 是否填写工时 → 已填写</b><span>下拉二选一：<b>已填写 / 未填写</b>，和工时数值并排显示。工时按「日期 + 时段」记一格：同一时段放多条安排也只算一份合计，不会重复。填了小时数会自动记为「已填写」；反过来标「已填写」而工时是空的，会按「上午 / 下午 / 晚上 4h、全天 8h」自动补上。</span></div>' +
      '<div class="rule-item"><b>④ 确认复核：先看有没有开始核对</b><span>三项都是「已」→ <b>自动确认</b>，不用手点。<b>三项全初始</b>（派单未申请 / 打卡待确认 / 工时未填写，且没填过工时、没进批次）→ 复核确认格给蓝色「<b>一键设为已</b>」，点一下把三项一次全设为「已」、补时段预估工时、自动确认并锁定。<b>只要动过任意一项</b>，就说明已进入处理流程：除「已确认」外都算非正常状态，未齐一律<b>手动确认</b>，并二次确认这些项是否已处置 —— 派单：' + REVIEW_TODO.dispatch + '；打卡：' + REVIEW_TODO.checkin + '；工时：' + REVIEW_TODO.hours + '。确认后缺口会留在复核记录里。工具栏「<b>一键确认</b>」可把当前范围未锁定行批量全设为「已」。</span></div>' +
      '<div class="rule-item"><b>⑤ 确认即锁定</b><span>已复核确认之后，<b>派单 / 打卡 / 工时（含工时数值、日期 / 时段）全部锁定</b>，界面上显示锁图标；批量派单、一键补齐、一键确认、按预估补工时也会自动跳过。要改只有一条路：先把复核状态改回「未确认」（点「已确认」撤销确认），改完再重新确认。</span></div>' +
      '<div class="rule-item"><b>⑥ 反馈是另一层</b><span>每条安排的状态就是它的反馈结果（未开始 / 已完成 / 部分 / 顺延 / 取消），改状态时弹窗交代产出与原因；复核判的是这份工时能不能结算 —— <b>两层各管各的，不互相覆盖</b>。顺延 / 取消的安排在工时旁标黄提醒，不拦操作，「按预估补工时」也会跳过这些时段；已复核确认的安排仍可改状态，但会留一条事件痕迹供月底对账。</span></div>' +

    '</div>' +
    '<div class="sub-head" style="margin-top:14px">两种复核视角</div>' +
    '<div class="hint-bar" style="margin:0">按时间：按天 / 周 / 月逐条过一遍，适合日常收尾。<br>按项目经理：先归集申请派单，再逐条确认或整组确认，适合月底。<br>两种视角看的是同一批数据，改哪边都同步，确认也同步。</div>' +
    '<div class="sub-head" style="margin-top:14px">状态流转</div>' +
    '<div class="hint-bar" style="margin:0">批次流程：未申请 →（点「标记已发给经理」）→ 已申请，批次只记「什么时候发出去」；<b>经理到底派没派，以工作复核里的派单结论为准</b>，不再单独做「经理已派单」的标记。撤回批次会让这批工作回到未申请，可重新归集。<br><b>批次进度 ≠ 派单结论</b>：派单申请单、安排表单、导出的 Excel / TXT 里的「派单 / 考勤」列一律显示工作复核的结论，手选「已派单」或「一键确认」不会生成批次，也不会因此显示「未申请」。表里不再单列「结算状态」：三项结论 + 复核确认就是全部口径。</div>' +
    '<div class="sub-head" style="margin-top:14px">提醒规则</div>' +
    '<div class="hint-bar" style="margin:0">超过 ' + STALE_DAYS + ' 天还没「确认复核」的工作会标红，并在页面顶部与工作概览提示；本月待确认、派单未满足的条数会显示在左侧栏。</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn btn-primary" data-action="close-modal">知道了</button>');
  openModal(html);
}

/* ============ 视图：问题归档 ============ */
function archivedLogs() {
  const kw = state.archiveKeyword.trim().toLowerCase();
  return DATA.logs.filter(l => isIssue(l) && l.status === 'resolved').filter(l => {
    if (state.archiveProject !== 'all' && l.projectId !== state.archiveProject) return false;
    if (state.archiveYear !== 'all') {
      const y = String(new Date(l.resolvedAt || l.createdAt).getFullYear());
      if (y !== String(state.archiveYear)) return false;
    }
    if (!kw) return true;
    const p = projectById(l.projectId);
    const hay = [l.title, l.detail, l.nextAction, l.solution, ownerLabel(l), p ? p.name : '', p ? p.code : '',
      PRIORITY[priorityOf(l)] ? PRIORITY[l.priority].label : '',
      subtasksOf(l).map(s => s.title).join(' '),
      updatesOf(l).map(u => u.text + ' ' + u.next).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(kw) >= 0;
  }).sort((a, b) => (b.resolvedAt || b.updatedAt || 0) - (a.resolvedAt || a.updatedAt || 0));
}
function archiveTimelineHtml(l) {
  const ups = updatesOf(l);
  return '<div class="timeline tl-compact">' +
    '<div class="tl-item"><div class="tl-dot start"></div><div class="tl-body">' +
      '<div class="tl-meta"><b>问题登记</b><span>' + fmtFullCN(l.date) + '</span>' + tagOf(LOG_KIND, l.kind) + '</div>' +
      (l.detail ? '<div class="tl-text">' + leftoverRegDetailHtml(l) + '</div>' : '') + '</div></div>' +
    ups.map((u, i) => {
      const us = LOG_STATUS[u.status] || LOG_STATUS.open;
      return '<div class="tl-item"><div class="tl-dot' + (u.status === 'resolved' ? ' done' : '') + '"></div><div class="tl-body">' +
        '<div class="tl-meta"><b>第 ' + (i + 1) + ' 次跟进</b><span>' + fmtTime(u.at) + '</span>' +
        '<span class="tag ' + us.cls + '">' + us.label + '</span>' +
        (authorLabel(u) ? '<span>· ' + esc(authorLabel(u)) + '</span>' : '') + '</div>' +
        (u.text ? '<div class="tl-text">' + mdHtml(u.text) + '</div>' : '') +
        (u.next ? '<div class="tl-next">下一步：' + nl(u.next) + '</div>' : '') + '</div></div>';
    }).join('') + '</div>';
}
function archiveBody() {
  const resolvedAll = DATA.logs.filter(l => isIssue(l) && l.status === 'resolved');
  const list = archivedLogs();
  const avgDays = resolvedAll.length
    ? Math.round(resolvedAll.reduce((n, l) => n + logDurationDays(l), 0) / resolvedAll.length) : 0;
  const avgFollow = resolvedAll.length
    ? (resolvedAll.reduce((n, l) => n + followCount(l), 0) / resolvedAll.length).toFixed(1) : '0';
  const thisMonth = resolvedAll.filter(l => {
    const d = new Date(l.resolvedAt || l.updatedAt || l.createdAt);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  const reopened = resolvedAll.filter(l => (l.reopenCount || 0) > 0).length;

  const years = Array.from(new Set(resolvedAll.map(l => String(new Date(l.resolvedAt || l.createdAt).getFullYear())))).sort().reverse();
  const yearSel = '<select class="filter-select" id="archiveYear"><option value="all">全部年份</option>' +
    years.map(y => '<option value="' + y + '"' + (state.archiveYear === y ? ' selected' : '') + '>' + y + ' 年</option>').join('') + '</select>';
  const projSel = '<select class="filter-select" id="archiveProject"><option value="all">全部项目</option>' +
    DATA.projects.map(p => projectOptionHtml(p, state.archiveProject === p.id)).join('') + '</select>';

  const cards = list.length ? list.map(l => {
    const p = projectById(l.projectId);
    const days = logDurationDays(l);
    return '<div class="archive-card">' +
      '<div class="archive-head">' + tagOf(LOG_KIND, l.kind) +
        '<button class="issue-link archive-title" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
        '<span class="tag tag-green">已解决</span>' +
        ((l.reopenCount || 0) > 0 ? '<span class="tag tag-orange">重开 ' + l.reopenCount + ' 次</span>' : '') +
        '<span class="archive-proj">' + esc(p ? p.name : '未关联项目') + (p && p.code ? ' · ' + esc(p.code) : '') + '</span></div>' +
      '<div class="archive-stats">' +
        '<span>登记 ' + fmtCN(l.date) + '</span>' +
        '<span>解决 ' + (l.resolvedAt ? toKey(new Date(l.resolvedAt)) : '—') + '</span>' +
        '<span>历时 ' + days + ' 天</span>' +
        '<span>跟进 ' + followCount(l) + ' 次</span>' +
        '<span>责任人 ' + esc(ownerLabel(l) || '未指派') + '</span></div>' +
      (l.solution ? '<div class="solution-box">最终结论：' + mdHtml(l.solution) + '</div>' : '<div class="muted" style="font-size:12px">未填写最终结论</div>') +
      '<details class="archive-details"><summary>查看完整跟进留档（' + followCount(l) + ' 次）</summary>' + archiveTimelineHtml(l) + '</details>' +
      '<div class="archive-foot"><button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">查看 / 追加留档</button>' +
        '<button class="btn btn-sm" data-action="reopen-log" data-id="' + esc(l.id) + '">重新打开</button>' +
        '<button class="btn btn-sm btn-ghost" data-action="edit-log" data-id="' + esc(l.id) + '">编辑原始记录</button></div>' +
      '</div>';
  }).join('') : emptyBox('还没有归档的问题', '问题状态改为「已解决」后会自动进入归档，全过程随时可查');

  return '<div class="stat-grid stat-grid-4">' +
      '<div class="stat-card"><div class="stat-top"><span>归档总数</span><span class="stat-ico bg-green">' + icon('check') + '</span></div>' +
        '<div class="stat-value">' + resolvedAll.length + '</div><div class="stat-foot">未解决 ' + openIssueOnly().length + ' 条仍在跟进</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>平均解决耗时</span><span class="stat-ico bg-blue">' + icon('clock') + '</span></div>' +
        '<div class="stat-value">' + avgDays + ' 天</div><div class="stat-foot">平均跟进 ' + avgFollow + ' 次 / 条</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>本月归档</span><span class="stat-ico bg-blue">' + icon('calendar') + '</span></div>' +
        '<div class="stat-value">' + thisMonth + '</div><div class="stat-foot">可按年份 / 项目筛选留档</div></div>' +
      '<div class="stat-card"><div class="stat-top"><span>解决后又复现</span><span class="stat-ico ' + (reopened ? 'bg-orange' : 'bg-green') + '">' + icon('alert') + '</span></div>' +
        '<div class="stat-value">' + reopened + '</div><div class="stat-foot">重开记录完整保留在时间线中</div></div>' +
    '</div>' +
    '<div class="filter-bar">' + yearSel + projSel +
      '<input class="search-input" id="archiveSearch" value="' + esc(state.archiveKeyword) + '" placeholder="搜索标题 / 结论 / 跟进内容 / 责任人">' +
      '<span class="muted" style="font-size:12px">共 ' + list.length + ' 条留档</span>' +
      '<button class="btn btn-sm" style="margin-left:auto" data-action="export-archive-csv">' + icon('download') + '导出归档 Excel</button></div>' +
    '<div class="archive-list">' + cards + '</div>';
}

/* ============ 视图：待办备忘 ============
 * 待办 = 某天要做的一件事，落到日历与当天安排里按日期执行；
 * 备忘 = 先记下来，不排期也不催办，之后再决定转待办、转问题或直接排期。
 * 问题不在这里 —— 问题要跨天多轮跟进，统一放在「问题跟进」里看板管理。 */
function itemProjectOptions(sel) {
  return '<option value="all"' + (sel === 'all' ? ' selected' : '') + '>全部项目</option>' +
    DATA.projects.map(p => '<option value="' + esc(p.id) + '"' + (sel === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
}
function issuesBody() {
  const tab = state.issueTab === 'memo' ? 'memo' : 'todo';
  const tabs = '<div class="tabs-bar">' +
    '<button class="tab ' + (tab === 'todo' ? 'active' : '') + '" data-action="issue-tab" data-value="todo">待办 <b>' + openTodos().length + '</b></button>' +
    '<button class="tab ' + (tab === 'memo' ? 'active' : '') + '" data-action="issue-tab" data-value="memo">备忘 <b>' + openMemos().length + '</b></button>' +
    '</div>';
  return tabs + (tab === 'memo' ? memoBody() : todoBody());
}
/* 待办看板卡片：按状态分列，卡片上带四象限优先级与状态圆点（圆点直接改状态） */
function todoBoardCard(l) {
  const p = projectById(l.projectId);
  const sm = isSomeday(l);
  const late = !sm && logOpen(l) && l.date && l.date < todayKey();
  /* 待办只用三态：待处理 / 处理中 / 已完成，不带「待确认」（那是问题跟进才需要的状态） */
  const dots = ['open', 'doing', 'resolved'].map(k =>
    '<button class="ik-dot ik-dot-' + k + ((l.status === k || (k === 'doing' && l.status === 'waiting')) ? ' on' : '') +
      '" data-action="issue-status" data-id="' + esc(l.id) +
      '" data-status="' + k + '" title="移到「' + LOG_STATUS[k].label + '」"></button>').join('');
  return '<div class="ik-card' + (late ? ' ik-card-alert' : '') + '" data-issue-card="' + esc(l.id) + '">' +
    '<div class="ik-top">' +
      (p ? '<span class="ik-proj"><i class="dot" style="background:' + esc(p.color) + '"></i>' + esc(p.name) + '</span>'
        : '<span class="ik-proj muted">未关联项目</span>') +
      priorityTagHtml(l) +
      (sm ? '<span class="tag tag-gray">以后再说</span>' : '') + '</div>' +
    '<button class="ik-title" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
    nextActionHtml(l, { compact: true }) +
    '<div class="ik-meta"><span class="' + (late ? 'text-red' : '') + '">' + (l.date ? fmtCN(l.date) : '以后再说') + (late ? ' · 已逾期' : '') + '</span>' +
      subtaskChipHtml(l) +
      ((l.planIds || []).length ? '<span class="link-badge">' + icon('calendar') + '安排 ' + (l.planIds || []).length + '</span>' : '') + '</div>' +
    '<div class="ik-foot">' +
      /* 完成 / 重开用低调的小图标，不再用实心蓝按钮：卡片密集时既抢眼又容易误点。
         右下角状态圆点同样能改到「已完成」，两条路都在，但都收进为轻量的图标。 */
      (logOpen(l)
        ? '<button class="icon-btn" data-action="resolve-log" data-id="' + esc(l.id) + '" title="标记完成">' + icon('check') + '</button>'
        : '<button class="icon-btn" data-action="reopen-log" data-id="' + esc(l.id) + '" title="重新打开">' + icon('left') + '</button>') +
      '<button class="icon-btn" data-action="edit-log" data-id="' + esc(l.id) + '" title="编辑（可改优先级）">' + icon('edit') + '</button>' +
      '<span class="ik-dots" title="点圆点直接改状态">' + dots + '</span></div></div>';
}
function todoBoardHtml(list) {
  /* 三列：待处理 / 处理中 / 已完成。waiting（问题跟进的状态）若有旧数据，归入「处理中」 */
  const cols = [['open', '待处理', 'tag-orange'], ['doing', '处理中', 'tag-blue'], ['resolved', '已完成', 'tag-green']];
  return '<div class="ik-board todo-board">' + cols.map(([st, label, cls]) => {
    const items = list.filter(l => st === 'doing'
      ? (l.status === 'doing' || l.status === 'waiting')
      : l.status === st).sort((a, b) => {
      const pa = PRIORITY[priorityOf(a)] ? PRIORITY[priorityOf(a)].order : 4;
      const pb = PRIORITY[priorityOf(b)] ? PRIORITY[priorityOf(b)].order : 4;
      return pa - pb || String(a.date || '9999').localeCompare(String(b.date || '9999'));
    });
    return '<div class="ik-col" data-drop-status="' + st + '">' +
      '<div class="ik-col-head"><span class="tag ' + cls + '">' + label + '</span><b>' + items.length + '</b></div>' +
      (items.length ? items.map(todoBoardCard).join('') : '<div class="ik-empty">暂无待办</div>') + '</div>';
  }).join('') + '</div>';
}
/* 待办：有日期、有完成状态，完成即闭环；也可以随时转成需要多轮跟进的问题 */
function todoBody() {
  const all = DATA.logs.filter(l => l.kind === 'todo').filter(l => state.itemProject === 'all' || l.projectId === state.itemProject);
  /* 已排期的待办不再是待办：从默认视图剔除，只在「全部」里保留供追溯（带「安排 N」徽章） */
  const open = all.filter(l => logOpen(l) && !isScheduled(l));
  const done = all.filter(l => !logOpen(l));
  const f = ['done', 'all'].indexOf(state.todoFilter) >= 0 ? state.todoFilter : 'open';
  const pr = state.todoPriority === 'none' ? 'none' : (PRIORITY[state.todoPriority] ? state.todoPriority : 'all');
  /* 四象限是次级筛选：先按未完成/已完成/全部取集合，再按象限收窄；排序仍按状态→暂缓→日期 */
  const base = (f === 'done' ? done : f === 'all' ? all : open);
  const inPr = l => pr === 'all' ? true : pr === 'none' ? !priorityOf(l) : priorityOf(l) === pr;
  const scoped = base.filter(inPr);
  const list = scoped.slice().sort((a, b) => {
    const sa = logOpen(a) ? 0 : 1, sb = logOpen(b) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    /* 四象限：重要紧急排最前，不重要不紧急排最后 */
    const pa = PRIORITY[priorityOf(a)] ? PRIORITY[priorityOf(a)].order : 4;
    const pb = PRIORITY[priorityOf(b)] ? PRIORITY[priorityOf(b)].order : 4;
    if (pa !== pb) return pa - pb;
    /* 标了「以后再说」的暂不推进，排到同类后面；空日期也沉底 */
    const ya = isSomeday(a) ? 1 : 0, yb = isSomeday(b) ? 1 : 0;
    if (ya !== yb) return ya - yb;
    return String(a.date || '9999').localeCompare(String(b.date || '9999'));
  });
  const today = todayKey();
  /* 暂缓事项没有确定的推进日，不催办：不计入逾期 / 今天统计 */
  const urgent = open.filter(l => !isSomeday(l));
  const overdueN = urgent.filter(l => l.date && l.date < today).length;
  const todayN = urgent.filter(l => l.date === today).length;
  const q1N = open.filter(l => l.priority === 'q1').length;
  const q2N = open.filter(l => l.priority === 'q2').length;

  const quick = '<form id="formItemInline" class="inbox-form">' +
    '<input type="hidden" name="kind" value="todo">' +
    '<input name="title" placeholder="新增待办：某天要做的一件事" required>' +
    '<select name="projectId" title="关联项目（可选）">' + projectOptions('', true) + '</select>' +
    '<input type="date" name="date" value="' + todayKey() + '" title="默认今天；清空即「以后再说」">' +
    '<button type="submit" class="btn btn-sm">' + icon('plus') + '加待办</button></form>';

  const seg = '<div class="seg">' +
    [['open', '未完成 ' + open.length],
      ['done', '已完成 ' + done.length], ['all', '全部 ' + all.length]].map(([k, label]) =>
      '<button class="' + (f === k ? 'active' : '') + '" data-action="todo-filter" data-value="' + k + '">' + label + '</button>').join('') + '</div>';

  const rows = list.length ? list.map(l => {
    const p = projectById(l.projectId);
    const linked = (l.planIds || []).map(id => DATA.plans.find(x => x.id === id)).filter(Boolean).length;
    const sm = isSomeday(l);
    const late = !sm && logOpen(l) && l.date && l.date < today;
    return '<tr><td style="width:110px" class="' + (late ? 'text-red' : '') + '">' + (l.date ? fmtCN(l.date) : '<span class="muted" title="没填截止日期，视为以后再说">以后再说</span>') +
        (late ? '<div class="cell-sub">已逾期</div>' : '') + '</td>' +
      '<td><div class="td-title">' +
          '<button class="issue-link" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
          (logOpen(l)
            ? '<button type="button" class="st-quick-btn" data-action="subtask-quick" data-id="' + esc(l.id) +
              '" title="加一条子任务">' + icon('plus') + '</button>'
            : '') +
        '</div>' +
        (l.assetId ? entityChip('asset', l.assetId) : '') +
        (linked ? '<span class="link-badge" title="已关联 ' + linked + ' 条工作安排">' + icon('calendar') + '安排 ' + linked + '</span>' : '') +
        subtaskChipHtml(l) +
        nextActionHtml(l, { compact: true }) +
        (l.detail ? '<div class="issue-detail">' + leftoverRegDetailHtml(l, { clip: 160 }) + '</div>' : '') + '</td>' +
      '<td style="width:280px" title="' + esc(p ? p.name : '未关联项目') + '">' + esc(p ? p.name : '未关联项目') + '</td>' +
      '<td style="width:104px">' + priorityTagHtml(l, '四象限优先级') + '</td>' +
      '<td style="width:82px">' + (logOpen(l)
          ? '<span class="tag tag-orange">未完成</span>'
          : '<span class="tag tag-green">已完成</span>') + '</td>' +
      '<td style="width:104px;white-space:nowrap">' +
        (logOpen(l)
          ? '<button class="icon-btn" data-action="resolve-log" data-id="' + esc(l.id) + '" title="标记完成">' + icon('check') + '</button>'
          : '<button class="icon-btn" data-action="reopen-log" data-id="' + esc(l.id) + '" title="重新打开">' + icon('left') + '</button>') +
        '<button class="icon-btn row-more-btn" data-action="row-more" data-id="' + esc(l.id) +
          '" title="更多：排到工作安排、转为问题、编辑、删除">' + icon('more') + '</button></td></tr>';
  }).join('') : '<tr><td colspan="6">' + emptyBox(
      f === 'done' ? '还没有完成的待办' : '还没有待办',
      '待办是「某天要做的一件事」；上面的输入框加一条，或点右上角「快记」选择待办。' +
      '排到工作安排的事项会移到「安排」里；想看它们可在「全部」里找，带「安排 N」标记') + '</td></tr>';

  /* 统计概览：未完成 / 已完成 / 重要紧急 / 已逾期，一眼看轻重缓急 */
  const kpi = '<div class="stat-grid stat-grid-4">' +
    '<div class="stat-card"><div class="stat-top"><span>未完成待办</span><span class="stat-ico bg-orange">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + open.length + '</div><div class="stat-foot">今天 ' + todayN + ' 条 · 共 ' + all.length + ' 条</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>已完成</span><span class="stat-ico bg-green">' + icon('check') + '</span></div>' +
      '<div class="stat-value">' + done.length + '</div><div class="stat-foot">点完成即闭环</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>重要紧急</span><span class="stat-ico bg-red">' + icon('alert') + '</span></div>' +
      '<div class="stat-value">' + q1N + '</div><div class="stat-foot">优先处理 · 重要不紧急 ' + q2N + ' 条</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>已逾期</span><span class="stat-ico ' + (overdueN ? 'bg-red' : 'bg-green') + '">' + icon('alert') + '</span></div>' +
      '<div class="stat-value">' + overdueN + '</div><div class="stat-foot">过了日期还没完成</div></div></div>';

  const viewSeg = '<div class="seg">' +
    '<button class="' + (state.todoView !== 'board' ? 'active' : '') + '" data-action="todo-view" data-value="list">' + icon('clipboard') + '列表</button>' +
    '<button class="' + (state.todoView === 'board' ? 'active' : '') + '" data-action="todo-view" data-value="board">' + icon('grid') + '看板</button></div>';
  const prSel = '<select class="filter-select" data-item-filter="todoPriority" title="按四象限筛选">' +
    '<option value="all"' + (pr === 'all' ? ' selected' : '') + '>全部优先级</option>' +
    Object.keys(PRIORITY).map(k => '<option value="' + k + '"' + (pr === k ? ' selected' : '') + '>' + PRIORITY[k].label + '</option>').join('') +
    '<option value="none"' + (pr === 'none' ? ' selected' : '') + '>未分类</option></select>';
  /* 看板按状态分列，需覆盖全部状态（含已完成），所以不套用列表的 open/done 过滤，
     但仍遵守项目与四象限筛选；已排期的同样归入「安排」徽章展示。 */
  const boardList = all.filter(inPr);
  const body = state.todoView === 'board'
    ? todoBoardHtml(boardList)
    : '<div class="card" style="overflow-x:auto"><table class="issue-table"><thead><tr>' +
      '<th>截止日期</th><th>待办</th><th>关联项目</th><th>优先级</th><th>状态</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';

  return kpi +
    '<div class="hint-bar">待办是「某天要做的一件事」：排到工作安排后就从待办里移出，去「安排」里继续跟进；' +
      '删掉那条安排，它会自动回到待办。做完点「完成」即可闭环；' +
      '点「编辑原始记录」可以把它拆成<b>子任务</b>，做一步勾一步。' +
      '用四象限分轻重：<b>重要紧急</b>先做、不重要不紧急缓做；' +
      '登记的待办<b>默认落在今天</b>，要缓一缓就把日期清掉——<b>空日期</b>就是「以后再说」，排到最后、不算逾期也不催办，补上日期即可唤醒。' +
      (overdueN ? ' 当前有 <b class="text-red">' + overdueN + '</b> 条已逾期。' : '') + '</div>' + quick +
    '<div class="filter-bar">' + seg + viewSeg + prSel +
      '<select class="filter-select" data-item-filter="itemProject">' + itemProjectOptions(state.itemProject) + '</select>' +
      '<span class="muted" style="font-size:12px">今天 ' + todayN + ' 条 · 逾期 ' + overdueN + ' 条</span>' +
      '<button class="btn btn-sm" style="margin-left:auto" data-action="export-log-csv">' + icon('download') + '导出明细</button></div>' +
    body;
}
/* 备忘：先记下来，处理方式只有四种 —— 排到日历、转待办、转问题、归档 */
function memoBody() {
  const all = DATA.logs.filter(isMemo)
    .filter(l => state.itemProject === 'all' || l.projectId === state.itemProject)
    /* 标了「以后再说」的暂缓备忘排到最后 */
    .sort((a, b) => (logOpen(b) - logOpen(a)) ||
      ((isSomeday(a) ? 1 : 0) - (isSomeday(b) ? 1 : 0)) || b.date.localeCompare(a.date));
  const open = all.filter(logOpen);
  const done = all.filter(l => !logOpen(l));
  const quick = '<form id="formItemInline" class="inbox-form">' +
    '<input type="hidden" name="kind" value="note">' +
    '<input name="title" placeholder="随手记一条：想到什么写什么，先不用管归到哪" required>' +
    '<select name="projectId" title="关联项目（可选）">' + projectOptions('', true) + '</select>' +
    '<input type="date" name="date" value="' + todayKey() + '" title="记在哪天">' +
    '<button type="submit" class="btn btn-sm">' + icon('plus') + '记下来</button></form>';

  const cards = open.length ? open.map(l => {
    const p = projectById(l.projectId);
    const linked = (l.planIds || []).map(id => DATA.plans.find(x => x.id === id)).filter(Boolean).length;
    return '<div class="memo-card">' +
      '<div class="memo-top">' + tagOf(LOG_KIND, l.kind) +
        '<span class="memo-date">' + (l.date ? fmtCN(l.date) : '以后再说') + '</span>' +
        (p ? '<span class="memo-proj"><i class="dot" style="background:' + esc(p.color) + '"></i>' + esc(p.name) + '</span>' : '<span class="memo-proj muted">未关联项目</span>') +
        (linked ? '<span class="link-badge">' + icon('calendar') + '安排 ' + linked + '</span>' : '') +
        '<span class="memo-acts">' +
          '<button class="icon-btn" data-action="resolve-log" data-id="' + esc(l.id) + '" title="不用处理了，归档">' + icon('check') + '</button>' +
          '<button class="icon-btn" data-action="edit-log" data-id="' + esc(l.id) + '" title="补充说明">' + icon('edit') + '</button>' +
          '<button class="icon-btn" data-action="delete-log" data-id="' + esc(l.id) + '" title="删除">' + icon('trash') + '</button>' +
        '</span></div>' +
      '<div class="memo-title">' + esc(l.title) + '</div>' +
      (l.detail ? '<div class="memo-detail">' + leftoverRegDetailHtml(l, { clip: 160 }) + '</div>' : '') +
      '<div class="memo-foot">' +
        '<button class="btn btn-sm btn-primary" data-action="schedule-log" data-id="' + esc(l.id) + '">' + icon('calendar') + '排到日历</button>' +
        '<button class="btn btn-sm" data-action="convert-kind" data-id="' + esc(l.id) + '" data-kind="todo">转为待办</button>' +
        '<button class="btn btn-sm" data-action="convert-kind" data-id="' + esc(l.id) + '" data-kind="issue">转为问题</button>' +
      '</div></div>';
  }).join('') : emptyBox('备忘是空的', '点右上角「快记」或上面的输入框记一条');

  const doneRows = done.length ? '<div class="memo-done"><div class="mini-head"><div class="mini-title">已处理的备忘</div>' +
    '<span class="count-pill">' + done.length + '</span></div>' +
    done.slice(0, 12).map(l =>
      '<div class="memo-done-row"><span class="muted">' + fmtCN(l.date) + '</span>' +
      '<button class="issue-link" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
      '<span class="tag tag-gray">已归档</span></div>').join('') + '</div>' : '';

  return '<div class="hint-bar">备忘只用来「先记下来」，不排期、不催办、不参与复核。要推进它，就转成待办 / 问题，或直接排到某一天的工作安排 —— ' +
      '换形态不会新建记录，原来的内容和关联都保留。</div>' + quick +
    '<div class="filter-bar"><select class="filter-select" data-item-filter="itemProject">' + itemProjectOptions(state.itemProject) + '</select>' +
      '<span class="muted" style="font-size:12px">待整理 ' + open.length + ' 条 · 已归档 ' + done.length + ' 条</span></div>' +
    '<div class="memo-grid">' + cards + '</div>' + doneRows;
}

/* ============ 视图：实施进度看板 ============ */
function boardAssets() {
  const kw = state.assetKeyword.trim().toLowerCase();
  return DATA.assets.filter(a => {
    if (state.assetProject !== 'all' && a.projectId !== state.assetProject) return false;
    if (state.assetCustomer !== 'all' && assetCompanyOf(a) !== state.assetCustomer) return false;
    if (!kw) return true;
    const pj = a.projectId ? projectById(a.projectId) : null;
    const pjText = pj ? [pj.name, pj.code, (pj.client && pj.client.company) || ''].join(' ') : '';
    return [a.model, a.brand, a.category, a.sn, a.hash, a.assetNo, a.location, a.owner, a.note, pjText, licSearchText(a)]
      .join(' ').toLowerCase().indexOf(kw) >= 0;
  });
}
function stageCardHtml(a) {
  const al = stageAlert(a);
  const bad = al.level === 'warn' || al.level === 'over';
  const step = stageStep(a);
  const p = projectById(a.projectId);
  const on = !!state.stagePick[a.id];
  return '<div class="kb-card' + (bad ? ' kb-card-alert' : '') + '">' +
    '<div class="kb-card-top">' +
      '<span class="kb-pick' + (on ? ' on' : '') + '" data-action="stage-pick" data-id="' + esc(a.id) + '" title="勾选后可批量推进"></span>' +
      '<button class="kb-sn mono" data-action="open-entity" data-type="asset" data-id="' + esc(a.id) + '">' + esc(a.sn || '缺 SN') + '</button>' +
    '</div>' +
    '<div class="kb-card-model">' + esc(a.model || '未命名设备') + '</div>' +
    '<div class="kb-card-sub">' + (p ? esc(p.name) : '未关联项目') + (a.location ? ' · ' + esc(a.location) : '') + '</div>' +
    '<div class="kb-card-foot">' +
      '<span class="' + (bad ? 'text-red' : 'muted') + '">已 ' + al.days + ' 天' +
        (al.over > 0 ? ' · 超 ' + al.over + ' 天' : '') + '</span>' +
      (step ? '<button class="kb-go" data-action="stage-advance" data-id="' + esc(a.id) + '" title="' + step.label + '">' + icon('check') + '</button>' : '') +
    '</div></div>';
}
function stageBoardHtml() {
  const list = boardAssets();
  const cols = STAGE_FLOW.map(st => {
    const items = list.filter(a => stageOf(a) === st);
    const overN = items.filter(a => { const l = stageAlert(a).level; return l === 'warn' || l === 'over'; }).length;
    const cards = items.sort((x, y) => stageDays(y) - stageDays(x)).map(stageCardHtml).join('');
    return '<div class="kb-col"><div class="kb-col-head">' +
      '<span class="kb-col-title">' + tagOf(ASSET_STAGE, st) + '</span>' +
      '<span class="kb-col-n">' + items.length + (overN ? '<b class="text-red"> · ' + overN + ' 超期</b>' : '') + '</span>' +
      '</div>' + (cards || '<div class="kb-empty">暂无设备</div>') + '</div>';
  }).join('');
  return '<div class="kb-board">' + cols + '</div>';
}
function boardStatHtml() {
  const list = boardAssets();
  const ids = {};
  list.forEach(a => { ids[a.id] = 1; });
  const cardN = list.filter(a => !isStopped(a)).length;
  const alertN = stageAlerts().filter(x => ids[x.id]).length;
  const overN = list.filter(a => svcState(a).key === 'over').length;
  return '实施中 ' + cardN + ' 台' +
    (alertN ? ' · <b class="text-red">' + alertN + ' 项卡点</b>' : ' · 无卡点') +
    (overN ? ' · <b class="text-red">' + overN + ' 台超保运行</b>' : '');
}
function boardBody() {
  const list = boardAssets();
  const stoppedN = list.filter(isStopped).length;
  const cardN = list.filter(a => !isStopped(a)).length;
  const alertN = stageAlerts().length;
  const overN = list.filter(a => svcState(a).key === 'over').length;
  const projSel = assetProjectSelectHtml();
  const search = '<input class="search-input" id="assetSearch" type="search" placeholder="搜索型号 / SN / 项目名称 / 项目编号 / 客户" value="' + esc(state.assetKeyword) + '">';
  const picked = Object.keys(state.stagePick).filter(id => state.stagePick[id] && assetById(id));
  const bulk = picked.length
    ? '<div class="kb-bulk"><b>已选 ' + picked.length + ' 台</b>' +
      '<button class="btn btn-sm btn-primary" data-action="stage-batch">批量标记完成</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="stage-pick-clear">取消选择</button>' +
      '<span class="muted" style="font-size:12px">每台各自推进到下一阶段，日期记为今天</span></div>'
    : '';
  return assetSegHtml() +
    '<div class="filter-bar">' + projSel + customerFilterHtml() + search +
      '<span class="muted" style="font-size:12px" id="boardStat">' + boardStatHtml() + '</span>' +
      '<button class="btn btn-sm" style="margin-left:auto" data-action="export-csv">' + icon('download') + '导出 Excel</button></div>' +
    bulk + '<div id="stageBoardWrap">' + stageBoardHtml() + '</div>' +
    '<div class="hint-bar">按实施阶段分列，卡片右下角是「标记完成」，点一下就把设备推进到下一阶段并记下今天的日期。' +
      '停留超过阈值的会标红：到场 15 天、到货后 7 天未上架、上架后 15 天未上线、上线后 7 天未验收。' +
      (stoppedN ? '另有 <b>' + stoppedN + '</b> 台已停用，不占看板、也不再进提醒。' : '') + '</div>';
}

function expiryBody() {
  const all = expiryItems();
  const st = expiryStats(all);
  const byKind = k => all.filter(x => x.kind === k).length;
  const list = filteredExpiry();
  const cards = [['expired', '已到期', st.expired, 'bg-red'], ['urgent', '30 天内', st.urgent, 'bg-orange'], ['soon', '90 天内', st.soon, 'bg-blue']]
    .map(([key, label, n, bg]) =>
      '<button class="card expiry-stat' + (state.expiryLevel === key ? ' active' : '') + '" data-action="expiry-level" data-value="' + key + '">' +
      '<span class="expiry-stat-label">' + label + '</span><b>' + n + '</b>' +
      '<span class="stat-badge ' + bg + '">' + icon(key === 'expired' ? 'alert' : 'clock') + '</span></button>').join('');
  const kindSeg = '<div class="seg">' +
    [['all', '全部 ' + all.length], ['warranty', '设备保修 ' + byKind('warranty')],
      ['license', 'License ' + byKind('license')], ['account', '账号 ' + byKind('account')]].map(([k, label]) =>
      '<button class="' + (state.expiryKind === k ? 'active' : '') + '" data-action="expiry-kind" data-value="' + k + '">' + label + '</button>').join('') + '</div>';
  const projSel = assetProjectSelectHtml();
  const search = '<input class="search-input" id="assetSearch" type="search" placeholder="搜索设备 SN / License / 账号 / 项目名称或编号 / 客户" value="' + esc(state.assetKeyword) + '">';
  const clear = (state.expiryKind !== 'all' || state.expiryLevel !== 'all' || state.assetProject !== 'all' ||
    state.assetCustomer !== 'all' || state.assetKeyword)
    ? '<button class="btn btn-sm btn-ghost" data-action="expiry-clear">清除筛选</button>' : '';
  return assetSegHtml() + '<div class="expiry-stats">' + cards +
      '<div class="card expiry-stat expiry-stat-sum"><span class="expiry-stat-label">待处理合计</span><b>' + (st.expired + st.urgent + st.soon) + '</b>' +
      '<span class="expiry-stat-foot">' + (st.expired ? '其中 ' + st.expired + ' 项已到期，需要立即处理' : '暂无已到期项，按 30 / 90 天提前排期即可') + '</span></div></div>' +
    '<div class="filter-bar">' + kindSeg + projSel + customerFilterHtml() + search + clear +
      '<span class="muted" style="font-size:12px" id="expiryCount">' + list.length + ' 条</span>' +
      '<button class="btn btn-sm" style="margin-left:auto" data-action="export-expiry-csv">' + icon('download') + '导出 Excel</button></div>' +
    '<div class="card" id="assetTableWrap" style="overflow-x:auto">' + expiryTableHtml() + '</div>' +
    '<div class="hint-bar">到期与续期把三类有效期收在一张表：<b>设备保修</b>来自设备档案的「保修至」，' +
      '<b>License</b>来自上传文件时填的有效期，<b>账号</b>来自账号记录的有效期。留空表示长期有效，不参与提醒。' +
      '点「续期」直接改到期日并留痕；报废设备与停用账号不再提醒。</div>';
}
/* ---- 续期：三类到期共用一个小弹窗 ---- */
function renewTargetOf(key) {
  const item = expiryItems({ all: true }).find(x => x.key === key);
  if (!item) return null;
  if (item.kind === 'warranty') {
    const a = assetById(item.assetId);
    return a ? { item, cur: a.warrantyEnd, label: '保修至', noun: (a.model || '设备') + '（SN ' + (a.sn || '未填') + '）' } : null;
  }
  if (item.kind === 'license') {
    const a = assetById(item.assetId);
    const meta = a ? assetLicList(a).find(x => x.id === item.licId) : null;
    if (!meta) return null;
    const p = meta.parsed;
    const extra = [p && p.subject ? '授权对象 ' + p.subject : '', p && p.certId ? '证书 ' + p.certId : '']
      .filter(Boolean).join(' · ');
    return { item, cur: meta.expireAt, label: 'License 有效期', noun: meta.name, extra: extra };
  }
  const c = accountById(item.target.id);
  return c ? { item, cur: c.expireDate, label: '账号有效期', noun: (c.platform || '账号') + (c.username ? ' · ' + c.username : '') } : null;
}
/* ---- 弹窗：推进实施阶段 ---- */
function openStageModal(id) {
  const a = assetById(id);
  if (!a) return;
  const step = stageStep(a);
  if (!step) { toast('已经在最后一个阶段，无需推进'); return; }
  const isAccept = step.from === 'toAccept';
  const noun = step.label.replace('标记', '');
  const html = modalHead(step.label, esc(a.model || '设备') + ' · ' + esc(a.sn || '未填 SN') +
      ' · 推进后进入「' + step.next + '」，开始计算停留天数') +
    '<form id="formStage"><div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label>' + noun + '日期 <span class="req">*</span></label>' +
        '<input type="date" name="date" required value="' + todayKey() + '" max="' + todayKey() + '"></div>' +
      (isAccept
        ? '<div class="field"><label>验收单号</label><input name="acceptNo" value="' + esc(a.acceptNo || '') + '" placeholder="客户签字的验收单编号"></div>'
        : '') +
      '<div class="field full"><label>备注</label><input name="note" placeholder="' +
        (isAccept ? '验收结论、遗留问题、客户对接人' : '签收人、上架位置、联调情况') + '"></div>' +
      (isAccept ? '<div class="field full"><div class="info-tip">维保起算日沿用证书生效日，没填就用验收日；维保到期日在设备详情或编辑里维护，也可以走「到期与续期」里的续期。</div></div>' : '') +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + step.label + '</button>'
    ) + '</form>';
  openModal(html);
  const f = document.getElementById('formStage');
  f.dataset.assetId = a.id;
}
/* ---- 弹窗：停用 / 报废 ---- */
function openStopModal(id) {
  const a = assetById(id);
  if (!a) return;
  const reasons = Object.keys(STOP_REASON).map(k =>
    '<option value="' + k + '"' + (k === 'scrap' ? ' selected' : '') + '>' + STOP_REASON[k] + '</option>').join('');
  const licN = assetLicCount(a);
  const acctN = DATA.accounts.filter(c => c.assetId === a.id).length;
  const openLog = DATA.logs.filter(l => l.assetId === a.id && logOpen(l)).length;
  const impact = [acctN ? acctN + ' 个账号' : '', licN ? licN + ' 份 License' : '', openLog ? openLog + ' 个未闭环问题' : '']
    .filter(Boolean).join('、');
  const html = modalHead('停用 · ' + esc(a.model || '设备'), esc(a.sn || '') +
      ' · 停用后退出所有到期与卡点提醒，台账仍可查') +
    '<form id="formStop"><div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label>停用原因 <span class="req">*</span></label><select name="reason">' + reasons + '</select></div>' +
      '<div class="field"><label>停用日期 <span class="req">*</span></label>' +
        '<input type="date" name="date" required value="' + todayKey() + '"></div>' +
      '<div class="field full"><label>说明</label><input name="note" placeholder="报废单号、移交对象、损坏情况等"></div>' +
      '<div class="field full"><div class="info-tip">' +
        (impact ? '这台设备还挂着 ' + impact + '，停用不会自动删除它们，需要的话请先单独处理。' : '这台设备没有挂账号、License 或未闭环问题。') +
        '</div></div>' +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">确认停用</button>'
    ) + '</form>';
  openModal(html);
  document.getElementById('formStop').dataset.assetId = a.id;
}

function openRenewModal(key) {
  const t = renewTargetOf(key);
  if (!t) { toast('这条到期记录的来源已不存在'); return; }
  const quick = [['+1 个月', 1], ['+3 个月', 3], ['+6 个月', 6], ['+1 年', 12], ['+2 年', 24]]
    .map(([label, m]) => '<button type="button" class="btn btn-sm" data-renew-quick="' + m + '">' + label + '</button>').join('');
  const html = modalHead('续期 · ' + esc(t.noun), EXPIRY_KIND[t.item.kind].full + ' · 原到期日 ' + (t.cur || '未填') +
      '（' + expiryLabel(t.item) + '）' + (t.extra ? ' · ' + esc(t.extra) : '')) +
    '<form id="formRenew"><div class="modal-body">' +
      '<div class="field"><label>' + esc(t.label) + ' <span class="req">*</span></label>' +
        '<input name="date" type="date" required value="' + esc(t.cur || toKey(addDays(new Date(), 365))) + '"></div>' +
      '<div class="renew-quick">' + quick + '</div>' +
      '<div class="info-tip">续期只改到期日，不会动设备 / 账号的其它字段。已过期的从今天重新起算，未到期的在原到期日上按自然月顺延；月末日期会自动收敛（1/31 +1 月 → 2/28）。</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存新到期日</button>'
    ) + '</form>';
  openModal(html);
  document.getElementById('formRenew').dataset.renewKey = key;
}
function applyRenewal(key, date) {
  const t = renewTargetOf(key);
  if (!t) return false;
  const old = t.cur || '未填';
  if (t.item.kind === 'warranty') {
    const a = assetById(t.item.assetId);
    a.warrantyEnd = date;
    logEvent('expiry', '设备保修续期：' + old + ' → ' + date,
      [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
      { type: 'asset', id: a.id });
  } else if (t.item.kind === 'license') {
    const a = assetById(t.item.assetId);
    const meta = assetLicList(a).find(x => x.id === t.item.licId);
    meta.expireAt = date;
    logEvent('expiry', 'License「' + meta.name + '」续期：' + old + ' → ' + date,
      [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
      { type: 'asset', id: a.id });
  } else {
    const c = accountById(t.item.target.id);
    c.expireDate = date;
    logEvent('expiry', '账号「' + (c.platform || '') + (c.username ? ' · ' + c.username : '') + '」续期：' + old + ' → ' + date,
      [{ type: 'account', id: c.id }].concat(c.projectId ? [{ type: 'project', id: c.projectId }] : []),
      { type: 'account', id: c.id });
  }
  save();
  return true;
}

/* 表格里的阶段单元格：标签 + 停留天数，超阈值标红 */
function stageCellHtml(a) {
  const st = stageOf(a);
  const al = stageAlert(a);
  const tone = al.level === 'over' ? ' text-red' : al.level === 'warn' ? ' text-orange' : '';
  let sub;
  if (st === 'warranty') sub = a.warrantyEnd ? '维保至 ' + esc(a.warrantyEnd) : '维保期未设置';
  else if (st === 'stopped') sub = esc(STOP_REASON[a.stopReason] || '已停用') + (a.stoppedAt ? ' · ' + esc(a.stoppedAt) : '');
  else sub = '已 ' + al.days + ' 天' + (al.over > 0 ? ' · 超 ' + al.over + ' 天' : '');
  return tagOf(ASSET_STAGE, st) + '<div class="cell-sub' + tone + '">' + sub + '</div>';
}
/* 维保单元格：日期 + 状态；未进维保阶段的显示占位 */
function svcCellHtml(a) {
  const s = svcState(a);
  const lvl = a.svcLevel ? '<div class="cell-sub">' + esc(a.svcLevel) + '</div>' : '';
  if (s.key === 'pre' || s.key === 'stopped') return lvl || '<span class="muted">—</span>';
  if (s.key === 'none') return '<span class="text-orange">未设置</span>' + lvl;
  const cls = s.level === 'over' ? 'text-red' : s.level === 'warn' ? 'text-orange' : '';
  const tail = s.key === 'over' ? s.label + ' ' + s.days + ' 天'
    : s.key === 'soon' ? '还剩 ' + s.days + ' 天' : '维保中';
  return '<span class="' + cls + '">' + esc(a.warrantyEnd) + '</span>' +
    '<div class="cell-sub ' + cls + '">' + tail + '</div>' + lvl;
}
function assetTableHtml() {
  if (state.assetTab === 'expiry') return expiryTableHtml();   // 搜索 / 局部刷新时也走到期表
  const isAsset = state.assetTab === 'assets';
  const list = filteredAssets();
  if (isAsset) {
    const dups = dupSnMap();
    const rows = list.map(a => {
      const p = projectById(a.projectId);
      const expired = a.warrantyEnd && a.warrantyEnd < todayKey();
      const licN = assetLicCount(a);
      /* 是否过期只看当前有效的那份：旧证书留着是为了追溯，不该让台账一直报红 */
      const topLic = licNewestOf(assetLicList(a));
      const licExpired = topLic && topLic.expireAt && topLic.expireAt < todayKey() ? 1 : 0;
      const snMiss = !snKey(a.sn);
      const snDup = !snMiss && dups[snKey(a.sn)];
      const verCell = [
        a.swVersion ? '<div class="mono">软件 ' + esc(a.swVersion) + '</div>' : '',
        a.sigVersion ? '<div class="cell-sub mono">特征库 ' + esc(a.sigVersion) + '</div>' : '',
        a.licType ? '<div class="cell-sub">' + esc(a.licType) + '</div>' : ''
      ].join('') || '<span class="muted">—</span>';
      return '<tr>' +
        '<td class="sn-cell">' + (snMiss
          ? '<span class="tag tag-red">缺 SN</span>'
          : '<button class="ref-title mono" data-action="open-entity" data-type="asset" data-id="' + esc(a.id) + '" title="SN 是设备的唯一标识">' + esc(a.sn) + '</button>' +
            (snDup ? ' <span class="tag tag-orange" title="有 ' + snDup + ' 台设备用了同一个 SN">重复</span>' : '')) +
          (a.hash ? '<div class="cell-sub mono hash-sub" title="设备指纹（证书里的 hash）">' + esc(a.hash) + '</div>' : '') + '</td>' +
        '<td>' + esc(a.model || '未命名设备') + '<div class="cell-sub">' + esc([a.category, a.brand].filter(Boolean).join(' · ')) + '</div></td>' +
        '<td>' + verCell + '</td>' +
        '<td class="mono">' + esc(a.assetNo || '—') + '</td>' +
        '<td>' + (p ? entityChip('project', p.id, { short: true }) : '<span class="muted">未关联项目</span>') + '</td>' +
        '<td>' + esc(a.location || '—') + (a.ip ? '<div class="cell-sub mono">' + esc(a.ip) + '</div>' : '') + '</td>' +
        '<td>' + stageCellHtml(a) + '</td>' +
        '<td>' + svcCellHtml(a) + '</td>' +
        '<td>' + (licN ? licBadgeHtml(a, licExpired) : '<span class="muted">—</span>') + '</td>' +
        '<td class="nowrap"><button class="icon-btn" data-action="new-account" data-project="' + esc(a.projectId || '') + '"' +
          ' data-asset="' + esc(a.id) + '" title="为这台设备登记账号（带出设备与项目）">' + icon('key') + '</button>' +
        '<button class="icon-btn" data-action="edit-asset" data-id="' + esc(a.id) + '" title="编辑">' + icon('edit') + '</button>' +
        '<button class="icon-btn" data-action="delete-asset" data-id="' + esc(a.id) + '" title="删除">' + icon('trash') + '</button></td></tr>';
    }).join('');
    return '<table class="issue-table asset-table"><thead><tr><th>序列号 SN（唯一）</th><th>型号 / 类别</th><th>软件 / 特征库 / 授权</th><th>资产编号</th><th>关联项目</th><th>位置 / IP</th><th>实施阶段</th><th>维保</th><th>License</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="10">' + emptyBox('没有符合条件的设备', '调整筛选条件，或登记第一台设备') + '</td></tr>') + '</tbody></table>';
  }
  const rows = list.map(c => {
    const p = projectById(c.projectId);
    const a = c.assetId ? assetById(c.assetId) : null;
    return '<tr>' +
      '<td><button class="ref-title" data-action="open-entity" data-type="account" data-id="' + esc(c.id) + '">' + esc(c.platform || '未命名平台') + '</button>' + (c.url ? '<div class="cell-sub">' + esc(c.url) + '</div>' : '') + '</td>' +
      '<td>' + esc(c.accountType || '—') + '</td>' +
      '<td class="mono">' + esc(c.username || '—') + '</td>' +
      '<td>' + credValHtml(c) + '</td>' +
      '<td>' + (p ? entityChip('project', p.id, { short: true }) : '<span class="muted">未关联项目</span>') + '</td>' +
      '<td>' + (a ? entityChip('asset', a.id, { short: true }) + (a.model ? '<div class="cell-sub">' + esc(a.model) + '</div>' : '') : '<span class="muted">—</span>') + '</td>' +
      '<td>' + esc(c.role || '—') + '</td>' +
      '<td>' + tagOf(ACCOUNT_STATUS, c.status) + '</td>' +
      '<td>' + esc(c.expireDate || '长期') + '</td>' +
      '<td class="nowrap"><button class="icon-btn" data-action="edit-account" data-id="' + esc(c.id) + '" title="编辑">' + icon('edit') + '</button>' +
      '<button class="icon-btn" data-action="delete-account" data-id="' + esc(c.id) + '" title="删除">' + icon('trash') + '</button></td></tr>';
  }).join('');
  return '<table class="issue-table asset-table"><thead><tr><th>平台 / 系统</th><th>类型</th><th>账号</th><th>凭据</th><th>关联项目</th><th>关联设备</th><th>权限</th><th>状态</th><th>有效期至</th><th>操作</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="10">' + emptyBox('没有符合条件的账号', '调整筛选条件，或登记第一个账号') + '</td></tr>') + '</tbody></table>';
}
/* 客户/项目联动后重建两个下拉的 option：select 本身还在 .ui-select 包装里，
   只替换 options，MutationObserver 会同步可见按钮文字，不会丢搜索/增强状态。 */
function syncAssetFilterSelects() {
  const pSel = document.querySelector('[data-asset-filter="project"]');
  const cSel = document.querySelector('[data-asset-filter="customer"]');
  if (pSel) pSel.innerHTML = assetProjectOptionsHtml();
  if (cSel) cSel.innerHTML = assetCustomerOptionsHtml();
  uiSyncAll();
}
function refreshAssetTable() {
  if (state.assetTab === 'board') {
    const wrap = document.getElementById('stageBoardWrap');
    if (wrap) wrap.innerHTML = stageBoardHtml();
    const stat = document.getElementById('boardStat');
    if (stat) stat.innerHTML = boardStatHtml();
    return;
  }
  const el = document.getElementById('assetTableWrap');
  if (el) el.innerHTML = assetTableHtml();
  const cnt = document.getElementById('assetCount');
  if (cnt) cnt.textContent = '共 ' + filteredAssets().length + ' 条';
  const ecnt = document.getElementById('expiryCount');
  if (ecnt) ecnt.textContent = filteredExpiry().length + ' 条';
}
function assetSegHtml() {
  const alertN = stageAlerts().length;
  const expN = expiryItems().length;
  const tabs = [
    ['assets', '硬件设备', DATA.assets.length, ''],
    ['board', '实施进度', alertN, alertN ? ' tab-alert' : ''],
    ['accounts', '账号资产', DATA.accounts.length, ''],
    ['expiry', '到期与续期', expN, '']
  ];
  return '<div class="seg">' + tabs.map(([k, label, n, cls]) =>
    '<button class="' + (state.assetTab === k ? 'active' : '') + cls + '" data-action="asset-tab" data-value="' + k + '">' +
    label + '（' + n + '）</button>').join('') + '</div>';
}
/* 资产台账工具栏：主操作（批量录入）单独放，导入/导出等次操作收进「更多操作」下拉，
   避免按钮一字排开挤成一团。沿用周表列选择那套 <details> 浮层，点外面自动收起。 */
function assetMoreMenuHtml() {
  const item = (act, ic, label, desc) =>
    '<button type="button" class="act-menu-item" data-action="' + act + '">' + icon(ic) +
      '<span>' + label + (desc ? '<em>' + desc + '</em>' : '') + '</span></button>';
  return '<details class="wk-col-pick asset-more-menu">' +
    '<summary class="btn btn-sm" title="导入设备 / 账号、批量录入账号、导出 Excel">' +
      icon('grid') + '<span>更多操作</span><i class="wk-col-caret"></i></summary>' +
    '<div class="wk-col-panel act-menu-panel">' +
      item('account-batch-open', 'plus', '批量录入账号', '先选项目，再按表格一次录多条') +
      item('asset-xlsx-pick', 'upload', '导入设备', 'Excel 增量导入硬件资产') +
      item('account-xlsx-pick', 'upload', '导入账号', 'Excel 增量导入账号') +
      item('export-csv', 'download', '导出 Excel', '导出当前列表') +
    '</div></details>';
}
function assetsBody() {
  if (state.assetTab === 'expiry') return expiryBody();
  if (state.assetTab === 'board') return boardBody();
  const isAsset = state.assetTab === 'assets';
  const statusMap = isAsset ? ASSET_STAGE : ACCOUNT_STATUS;
  const seg = assetSegHtml();
  const projSel = assetProjectSelectHtml();
  const statusSel = '<select class="filter-select" data-asset-filter="status"><option value="all">全部状态</option>' +
    Object.keys(statusMap).map(k => '<option value="' + k + '"' + (state.assetStatus === k ? ' selected' : '') + '>' + statusMap[k].label + '</option>').join('') + '</select>';
  const search = '<input class="search-input" id="assetSearch" type="search" placeholder="' +
    (isAsset ? '搜索型号 / SN / 项目名称 / 项目编号 / 客户' : '搜索平台 / 账号 / 权限 / 项目 / 客户') + '" value="' + esc(state.assetKeyword) + '">';
  const hint = isAsset
    ? '每台设备以序列号 SN 为唯一标识（同一 SN 不能登记两次）。实施阶段只能靠「标记完成」推进，每一步都记时间戳，用来算停留天数；' +
      '卡在某一阶段太久或超保运行会进「实施进度」看板与概览提醒。点 SN 打开详情，可推进阶段、查看履历、排查、账号与 License。'
    : (credVaultOn()
      ? '凭据已加密存储：本次会话' + (credLocked() ? '锁定中，点「解锁查看」输入口令' : '已解锁，可直接显示明文') +
        '；导出的 Excel 与脱敏备份均不含明文。账号有效期统一在「到期与续期」里跟进。'
      : '凭据默认掩码显示，导出的 Excel 与脱敏备份均不含明文；可在「数据管理」里启用凭据加密。账号有效期统一在「到期与续期」里跟进。');
  return '<div class="filter-bar">' + seg + projSel + customerFilterHtml() + statusSel + search +
    '<span class="muted" id="assetCount" style="font-size:12px">共 ' + filteredAssets().length + ' 条</span>' +
    '<span class="asset-actions">' +
      /* 蓝色只留给页头「当前列表的新建」这一个主操作：工具栏里批量录入退成次操作，
         免得同一屏出现两三个蓝按钮，谁也说不清哪个才是主操作 */
      '<button class="btn btn-sm" data-action="asset-batch-open">' + icon('plus') + '批量录入</button>' +
      assetMoreMenuHtml() +
    '</span></div>' +
    '<div class="card" id="assetTableWrap" style="overflow-x:auto">' + assetTableHtml() + '</div>' +
    '<div class="hint-bar">' + hint + '</div>';
}

/* ============ 视图：人员档案 ============ */
function filteredPeople() {
  const kw = state.personKeyword.trim().toLowerCase();
  return DATA.people.filter(p => {
    if (state.personType !== 'all' && p.type !== state.personType) return false;
    if (state.personStatus !== 'all' && p.status !== state.personStatus) return false;
    if (!kw) return true;
    return [p.name, p.code, p.department, p.role, p.phone, p.email, p.note].join(' ').toLowerCase().indexOf(kw) >= 0;
  }).sort((a, b) => (a.type || '').localeCompare(b.type || '') || a.name.localeCompare(b.name, 'zh'));
}
function peopleBody() {
  const list = filteredPeople();
  const typeSeg = '<div class="seg">' +
    [['all', '全部'], ['internal', '我方人员'], ['customer', '客户方'], ['partner', '第三方']].map(([k, label]) =>
      '<button class="' + (state.personType === k ? 'active' : '') + '" data-action="person-type" data-value="' + k + '">' + label + '</button>').join('') + '</div>';
  const statusSel = '<select class="filter-select" data-person-filter="status"><option value="all">全部状态</option>' +
    Object.keys(PERSON_STATUS).map(k => '<option value="' + k + '"' + (state.personStatus === k ? ' selected' : '') + '>' + PERSON_STATUS[k].label + '</option>').join('') + '</select>';
  const search = '<input class="search-input" id="peopleSearch" type="search" placeholder="搜索姓名 / 工号 / 部门 / 岗位 / 电话" value="' + esc(state.personKeyword) + '">';
  const activeN = DATA.people.filter(p => p.status === 'active').length;
  const internalN = DATA.people.filter(p => p.type === 'internal').length;
  const customerN = DATA.people.filter(p => p.type === 'customer').length;
  const weekIds = new Set();
  weekPlans().forEach(p => staffIdsOf(p).forEach(id => weekIds.add(id)));
  const miniStats = '<div class="person-stats">' +
    [['人员总数', DATA.people.length], ['在职', activeN], ['我方 / 客户方', internalN + ' / ' + customerN], ['本周有安排', weekIds.size]]
      .map(([k, v]) => '<div class="card person-stat"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>';
  const rows = list.length ? list.map(p => {
    const links = personProjectsOf(p.id);
    const plansN = personPlansOf(p.id).length;
    const logsN = personLogsOf(p.id).length;
    const isMe = meId() === p.id;
    return '<tr>' +
      '<td><div class="person-cell">' + personAvatar(p) + '<div><b>' + esc(p.name) + '</b>' +
        (isMe ? ' <span class="tag tag-green">我</span>' : '') +
        (p.code ? '<div class="cell-sub mono">' + esc(p.code) + '</div>' : '') + '</div></div></td>' +
      '<td>' + tagOf(PERSON_TYPE, p.type) + '</td>' +
      '<td>' + esc(p.department || '—') + '<div class="cell-sub">' + esc(p.role || '未填岗位') + '</div></td>' +
      '<td>' + esc(p.phone || '—') + (p.email ? String(p.email).split('、').filter(Boolean)
        .map(e => '<div class="cell-sub">' + esc(e) + '</div>').join('') : '') + '</td>' +
      '<td>' + tagOf(PERSON_STATUS, p.status) + '</td>' +
      '<td><button class="link-btn person-link" data-action="open-person-projects" data-id="' + esc(p.id) + '">' +
        links.length + ' 个项目</button><div class="cell-sub">计划 ' + plansN + ' 条 · 问题 ' + logsN + ' 条</div></td>' +
      '<td class="nowrap"><button class="icon-btn me-btn' + (isMe ? ' is-on' : '') + '" data-action="set-me" data-id="' + esc(p.id) + '" title="' + (isMe ? '取消「我」' : '设为我：首页只看我当项目经理的项目') + '">我</button>' +
        '<button class="icon-btn" data-action="edit-person" data-id="' + esc(p.id) + '" title="编辑">' + icon('edit') + '</button>' +
        '<button class="icon-btn" data-action="delete-person" data-id="' + esc(p.id) + '" title="删除">' + icon('trash') + '</button></td></tr>';
  }).join('') : '<tr><td colspan="7">' + emptyBox('没有符合条件的人员', '调整筛选条件，或新增第一位人员') + '</td></tr>';

  return miniStats + '<div class="filter-bar">' + typeSeg + statusSel + search +
    '<span class="muted" style="font-size:12px">共 ' + list.length + ' 人</span>' +
    '<button class="btn btn-sm" style="margin-left:auto" data-action="export-people-csv">' + icon('download') + '导出人员 Excel</button></div>' +
    '<div class="card" style="overflow-x:auto"><table class="issue-table people-table"><thead><tr>' +
    '<th>姓名 / 工号</th><th>类型</th><th>部门 / 岗位</th><th>联系方式</th><th>状态</th><th>参与项目（自动关联）</th><th>操作</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="hint-bar">人员是项目经理、实施人员、问题责任人与跟进记录人的唯一来源，所有人员字段都从这里选择。' +
      '只要某人出现在某项目的计划、问题或跟进流水里，就会自动成为该项目的参与人员，无需手动维护；点「N 个项目」可查看关联来源。' +
      (meId() ? ' 当前「我」是 <b>' + esc(personName(meId())) + '</b>，首页项目任务与项目状态只看我当项目经理的项目。'
              : ' 点人员右侧「我」设为当前使用人，首页项目任务与项目状态将只看我当项目经理的项目。') +
      '</div>';
}
function openPersonModal(id, opts) {
  const o = opts || {};
  const p = id ? personById(id) : null;
  const d = p || makePerson({ name: '', type: o.defaultType || 'internal', status: 'active' });
  const roles = PERSON_ROLES.map(r => '<option value="' + esc(r) + '"></option>').join('');
  const refN = p ? personRefCount(p.id) : 0;
  const html = modalHead(p ? '编辑人员档案' : '新增人员', '人员档案是工作安排、问题跟进与资产责任人的统一选择来源') +
    '<form id="formPerson" data-rid="' + esc(p ? p.id : '') + '"' +
      (o.returnField ? ' data-return-field="' + esc(o.returnField) + '"' : '') + '><div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label>姓名 <span class="req">*</span></label><input name="name" required value="' + esc(d.name) + '" placeholder="真实姓名"></div>' +
      '<div class="field"><label>工号 / 编号</label><input name="code" value="' + esc(d.code) + '" placeholder="EMP-001"></div>' +
      '<div class="field"><label>人员类型</label><select name="type">' + optionList(PERSON_TYPE, d.type) + '</select></div>' +
      '<div class="field"><label>状态</label><select name="status">' + optionList(PERSON_STATUS, d.status) + '</select></div>' +
      '<div class="field"><label>部门 / 团队</label><input name="department" value="' + esc(d.department) + '" placeholder="实施交付部 / 客户单位"></div>' +
      '<div class="field"><label>岗位 / 角色</label><input name="role" list="personRoles" value="' + esc(d.role) + '" placeholder="实施工程师 / 客户联系人">' +
        '<datalist id="personRoles">' + roles + '</datalist></div>' +
      '<div class="field"><label>联系电话</label><input name="phone" value="' + esc(d.phone) + '" placeholder="手机 / 分机"></div>' +
      '<div class="field"><label>电子邮箱 <span class="opt">可多个</span></label><input name="email" value="' + esc(d.email) + '" placeholder="name@company.com，多个用、分隔">' + '</div>' +
      '<div class="field full"><label>备注</label><textarea name="note" placeholder="职责范围、可用时间、交接说明等">' + esc(d.note) + '</textarea></div>' +
    '</div>' + (refN ? '<div class="info-tip">该人员已被 ' + refN + ' 处记录引用。改名会同步更新所有历史显示；删除不会删除记录，历史姓名会保留。</div>' : '') +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存人员</button>',
      p ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-person" data-id="' + esc(p.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  /* 从别的表单里点「新增」时叠在它上面（openModalAbove 内部会 modalPush），保存后回填并回到原表单 */
  if (o.above) openModalAbove(html, true);
  else openModal(html, true);
  if (p) document.getElementById('formPerson').dataset.editId = p.id;
}
function openPersonProjectsModal(id) {
  const p = personById(id);
  if (!p) { toast('人员不存在'); return; }
  const links = personProjectsOf(id);
  const plans = personPlansOf(id);
  const logs = personLogsOf(id);
  const stats = [['参与项目', links.length], ['计划安排', plans.length], ['问题 / 待办', logs.length],
    ['本周安排', plans.filter(x => inWeek(x.date)).length]]
    .map(([k, v]) => '<div class="issue-stat"><span>' + k + '</span><b>' + v + '</b></div>').join('');
  const srcTags = info => [
    info.manager ? '项目经理' : '', info.plan ? '计划 ' + info.plan + ' 条' : '',
    info.issue ? '问题 ' + info.issue + ' 条' : '', info.follow ? '跟进 ' + info.follow + ' 次' : '',
    info.asset ? '资产 ' + info.asset + ' 项' : ''
  ].filter(Boolean).map(t => '<span class="tag tag-blue">' + t + '</span>').join('');
  const projRows = links.length ? links.map(({ project, info }) =>
    '<div class="list-row"><div class="list-row-main"><div class="list-row-title">' + esc(project.name) + '</div>' +
      '<div class="list-row-meta"><span>' + esc(project.code || '无编号') + '</span><span>·</span>' + tagOf(PROJ_STATUS, project.status) + '</div>' +
      '<div class="person-src-tags">' + srcTags(info) + '</div></div>' +
      '<div class="list-row-side"><button class="btn btn-sm" data-action="goto" data-view="projects" data-select-project="' + esc(project.id) + '">查看档案</button></div></div>'
  ).join('') : emptyBox('暂未参与任何项目', '在工作安排里选为实施人员，或在问题里设为责任人，即会自动关联');
  const planRows = plans.length ? plans.slice(0, 8).map(x => {
    const proj = projectById(x.projectId);
    return '<div class="person-mini-row"><span>' + esc(x.date) + '</span>' +
      '<b><button class="ref-title" data-action="open-entity" data-type="plan" data-id="' + esc(x.id) + '">' + esc(x.title) + '</button></b>' +
      '<span class="muted">' + (proj ? entityChip('project', proj.id, { short: true, plain: true }) : '未关联项目') + '</span>' + periodTag(x) + '</div>';
  }).join('') : '<div class="muted" style="font-size:12px;padding:8px 0">暂无计划安排</div>';
  const logRows = logs.length ? logs.slice(0, 8).map(l =>
    '<div class="person-mini-row"><span>' + esc(l.date) + '</span>' +
      '<b><button class="ref-title" data-action="open-entity" data-type="log" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button></b>' +
      '<span class="muted">' + followCount(l) + ' 次跟进</span>' + logStatusTag(l) + '</div>'
  ).join('') : '<div class="muted" style="font-size:12px;padding:8px 0">暂无问题记录</div>';
  const html = modalHead('人员关联 · ' + esc(p.name), '项目参与关系由计划与问题自动推导，不手工维护') +
    '<div class="modal-body">' +
      '<div class="person-detail-head">' + personAvatar(p, 'large') + '<div><b>' + esc(p.name) + '</b>' +
        '<div class="muted" style="font-size:12px">' + esc([p.department, p.role].filter(Boolean).join(' · ') || '未填部门 / 岗位') + '</div></div>' +
        tagOf(PERSON_TYPE, p.type) + tagOf(PERSON_STATUS, p.status) + '</div>' +
      '<div class="issue-summary">' + stats + '</div>' +
      '<div class="divider"></div><div class="sub-head">参与项目（' + links.length + '）</div>' + projRows +
      '<div class="divider"></div><div class="detail-panels">' +
        '<div class="card panel"><div class="mini-head"><div class="mini-title">相关计划安排</div><span class="count-pill">' + plans.length + '</span></div>' + planRows + '</div>' +
        '<div class="card panel"><div class="mini-head"><div class="mini-title">相关问题 / 待办</div><span class="count-pill">' + logs.length + '</span></div>' + logRows + '</div>' +
      '</div></div>' + modalFoot(
        '<button type="button" class="btn" data-action="close-modal">关闭</button>' +
        '<button type="button" class="btn btn-primary" data-action="edit-person" data-id="' + esc(p.id) + '">' + icon('edit') + '编辑人员</button>'
      );
  openModal(html, true);
}

/* ============ 视图：数据管理 ============ */
/* ---- 节假日数据：覆盖范围、联网补抓、手动粘贴 ---- */
/* ---- 服务端模式：节假日由服务端定时任务负责，页面只负责展示与手动触发 ---- */
let SERVER_HOL = null;

async function pullServerHolidays() {
  if (typeof HolidayCN === 'undefined') return null;
  try {
    const r = await fetch('/api/holidays', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return null;
    const j = await r.json();
    SERVER_HOL = j.status || null;
    const docs = (j && j.docs) || [];
    if (docs.length) HolidayCN.merge(docs);
    return SERVER_HOL;
  } catch (e) { return null; }
}

async function syncServerHolidays() {
  if (HOL_AUTO_BUSY) { toast('正在查，稍等一下'); return; }
  HOL_AUTO_BUSY = true;
  toast('正在让服务端查国务院公告…');
  let j = null;
  try {
    const r = await fetch('/api/holidays/sync?force=1', { method: 'POST', credentials: 'same-origin' });
    j = await r.json();
  } catch (e) {
    toast('连不上服务：' + e.message, 'warn');
    HOL_AUTO_BUSY = false;
    return;
  }
  HOL_AUTO_BUSY = false;
  await pullServerHolidays();
  render();
  const res = (j && j.result) || {};
  if (res.status === 'ok') toast('已获取 ' + res.year + ' 年放假安排：' + res.days + ' 个日期');
  else if (res.status === 'done') toast((res.year || '') + ' 年数据已就绪，不用再抓');
  else if (res.status === 'pending' || res.status === 'notfound') toast('公告还没发布，服务端明天会自动再试');
  else if (res.status === 'outside') toast('现在不在检查窗口（11 月 – 次年 2 月）');
  else if (res.status === 'busy') toast('服务端正在同步，稍等几秒');
  else toast('检查完成：' + (res.status || '未知'));
}

function serverHolidayInnerHtml() {
  const s = SERVER_HOL || {};
  const cv = HolidayCN.coverage();
  const years = s.years || {};
  const list = Object.keys(years).sort();
  let head = '节假日由服务端自动同步';
  let sub = '';
  if (list.length) {
    sub = '服务端已抓 ' + list.map(y => y + ' 年（' + (years[y].days || 0) + ' 天）').join('、');
    const at = Math.max.apply(null, list.map(y => years[y].at || 0));
    if (at) sub += ' · 最近一次 ' + fmtTime(at);
  } else {
    sub = '当前覆盖 ' + cv.min + '–' + cv.max + ' 年（内置数据）；每年 11 月起服务端自动查下一年的公告，页面不用开着';
  }
  return '<div class="hol-auto-box is-server">' +
    '<span class="hol-auto-dot"></span>' +
    '<div class="hol-auto-txt"><b>' + esc(head) + '</b><span>' + esc(sub) + '</span></div>' +
    '<div class="hol-auto-act">' +
      '<button type="button" class="btn btn-sm" data-action="holiday-auto-run">立即同步</button>' +
    '</div></div>';
}

/* ---- 自动获取状态条：只重绘这一块，不动下面的 textarea ---- */
function holidayAutoInnerHtml() {
  const A = (typeof HolidayCN !== 'undefined' && HolidayCN.auto) ? HolidayCN.auto : null;
  if (!A) return '';
  if (DB.status.mode === 'server') return serverHolidayInnerHtml();
  const st = A.status();
  let tone = 'idle', head = '', sub = '';

  if (!st.on) {
    tone = 'off';
    head = '自动获取已关闭';
    sub = '点「立即检查」仍可随时手动补数据';
  } else if (st.year && st.covered) {
    tone = 'ok';
    head = st.year + ' 年放假安排已就绪';
    sub = st.okAt
      ? ('自动获取于 ' + fmtTime(st.okAt) + '，' + st.days + ' 个日期；' + st.year + ' 年 11 月起再检查 ' + (st.year + 1) + ' 年')
      : ('内置数据；' + st.year + ' 年 11 月起自动检查 ' + (st.year + 1) + ' 年');
  } else if (st.year) {
    tone = 'wait';
    head = st.phase === 'main'
      ? '正在等 ' + st.year + ' 年公告发布'
      : st.year + ' 年数据还没拿到，正在补抓';
    sub = st.triedToday
      ? '今天已查过（累计 ' + st.tries + ' 次），公告还没发布，明天自动再试'
      : '每年 11 月起每天查一次国务院公告，拿到就停（已试 ' + st.tries + ' 次）';
  } else {
    const open = st.nextOpen;
    const target = open ? Number(open.slice(0, 4)) + 1 : new Date().getFullYear() + 1;
    const openCn = open
      ? (open.slice(0, 4) + ' 年 ' + Number(open.slice(5, 7)) + ' 月 ' + Number(open.slice(8, 10)) + ' 日')
      : '11 月 1 日';
    head = '下次自动检查：' + openCn;
    if (open) {
      const n = Math.max(0, Math.ceil((Date.parse(open + 'T00:00:00') - Date.now()) / 86400000));
      sub = '还有 ' + n + ' 天 · 届时每天查一次 ' + target + ' 年公告，拿到就停';
    } else {
      sub = '3–10 月不联网检查，要补数据请手动操作';
    }
  }

  return '<div class="hol-auto-box is-' + tone + '">' +
    '<span class="hol-auto-dot"></span>' +
    '<div class="hol-auto-txt"><b>' + esc(head) + '</b><span>' + esc(sub) + '</span></div>' +
    '<div class="hol-auto-act">' +
      '<label class="hol-switch" title="' + (st.on ? '关闭自动检查' : '开启自动检查') + '">' +
        '<input type="checkbox" data-action="holiday-auto-toggle"' + (st.on ? ' checked' : '') + '>' +
        '<i></i></label>' +
      '<button type="button" class="btn btn-sm" data-action="holiday-auto-run">立即检查</button>' +
    '</div></div>';
}

function refreshHolidayAuto() {
  const box = document.querySelector('.data-card .hol-auto');
  if (box) box.innerHTML = holidayAutoInnerHtml();
}

/* 手动 / 自动共用的执行入口（加锁，防止连点刷政府网） */
let HOL_AUTO_BUSY = false, HOL_AUTO_LAST = 0;
async function holidayAutoRun(force) {
  if (typeof HolidayCN === 'undefined' || !HolidayCN.auto) { toast('节假日模块没加载，刷新页面再试', 'warn'); return; }
  /* 有服务时抓取交给服务端：它常驻，页面关掉也会继续跑 */
  if (DB.status.mode === 'server') { await syncServerHolidays(); return; }
  if (HOL_AUTO_BUSY) { toast('正在查，稍等一下'); return; }
  if (force && Date.now() - HOL_AUTO_LAST < 5000) { toast('刚刚查过了，过几秒再说'); return; }
  const st = HolidayCN.auto.status();
  if (!force && !st.on) return;
  HOL_AUTO_BUSY = true;
  toast(st.year ? ('正在查国务院 ' + st.year + ' 年放假安排…') : '正在查国务院公告…');
  let r;
  try { r = await HolidayCN.auto.run({ force: !!force }); }
  finally { HOL_AUTO_BUSY = false; HOL_AUTO_LAST = Date.now(); }
  if (r.status === 'ok') {
    render();
    toast('已获取 ' + r.year + ' 年放假安排：' + r.days + ' 个日期 · ' + r.sections + ' 个节日');
  } else if (r.status === 'pending') {
    refreshHolidayAuto();
    toast(r.year + ' 年通知还没发布（已查 ' + r.tries + ' 次），明天自动再试', 'warn');
  } else if (r.status === 'done') {
    refreshHolidayAuto();
    toast(r.year + ' 年数据已就绪，不用再抓');
  } else if (r.status === 'fail') {
    refreshHolidayAuto();
    toast('抓到了公告但解析失败（' + r.why + '），可改用下面的粘贴方式', 'warn');
  } else if (r.status === 'outside') {
    toast('3–10 月不自动联网检查；现在要补数据请粘贴公告链接');
  } else if (r.status === 'throttled') {
    toast('今天已经查过了，明天自动再试');
  } else if (r.status === 'off') {
    toast('自动获取已关闭');
  }
}

/* 启动时挂上：首屏之后再查，页面长开也能跨天补 */
let HOL_AUTO_TIMER = 0;
function holidayAutoBoot() {
  if (typeof HolidayCN === 'undefined' || !HolidayCN.auto) return;
  /* 服务端模式：定时任务在服务端跑，页面只要隔一阵对一下数据 */
  if (DB.status.mode === 'server') {
    const pull = () => pullServerHolidays().then(s => { if (s) refreshHolidayAuto(); }).catch(() => {});
    if (!HOL_AUTO_TIMER) HOL_AUTO_TIMER = setInterval(pull, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
    return;
  }
  const tick = async () => {
    const st = HolidayCN.auto.status();
    if (!st.on || !st.year || st.covered || st.triedToday) return;   // 已就绪 → 一个请求都不发
    const r = await HolidayCN.auto.run({});
    if (r.status === 'ok') {
      render();
      toast('已自动获取 ' + r.year + ' 年放假安排（' + r.days + ' 天），今年不用再管了');
    } else if (r.status === 'pending') {
      refreshHolidayAuto();
    }
  };
  setTimeout(tick, 3000);
  if (!HOL_AUTO_TIMER) HOL_AUTO_TIMER = setInterval(tick, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}

function holidayCardHtml() {
  if (typeof HolidayCN === 'undefined') return '';
  const cv = HolidayCN.coverage();
  const thisY = new Date().getFullYear();
  const miss = [];
  for (let y = thisY; y <= thisY + 1; y++) if (!HolidayCN.covers(y)) miss.push(y);
  /* 默认填「第一个还没有官方数据的年份」，比无脑填明年少改一次 */
  let needY = thisY;
  while (needY < thisY + 6 && HolidayCN.covers(needY)) needY++;
  const up = HolidayCN.upcoming(todayKey(), 3);
  return '<div class="card data-card is-full"><h3>节假日与调休</h3>' +
    '<p>判断口径：国务院公告里写明的日期照公告走（放假 / 调休上班），公告里没写的按「周六周日休、周一到周五上班」。' +
      '规则和 ' + cv.count + ' 个特殊日期都写在 <code>holidays.js</code> 里，已内置 ' + cv.min + '–' + cv.max + ' 年，' +
      '<b>断网、离线、没有后端也能正常判断</b>。' +
      (DB.status.mode === 'server'
        ? '数据获取交给<b>服务端定时任务</b>：每年 11 月起每天查一次国务院公告，<b>拿到就停</b>，第二年 11 月再继续，3–10 月不联网——' +
          '所以页面关掉它也会照常更新。整个过程只访问 gov.cn 自己，不经过任何第三方仓库。</p>'
        : '数据获取默认<b>全自动</b>：每年 11 月起，打开本页就会去国务院查一次下一年的通知，<b>拿到就停</b>，' +
          '第二年 11 月再继续；3–10 月不联网打扰。整个过程只访问 gov.cn 自己，不经过任何第三方仓库。</p>') +
    '<div class="hol-auto">' + holidayAutoInnerHtml() + '</div>' +
    '<div class="hol-meta">' +
      '<span class="chip">覆盖 ' + cv.min + '–' + cv.max + ' 年</span>' +
      '<span class="chip">' + cv.count + ' 个假期 / 补班日</span>' +
      '<span class="chip">离线可用</span>' +
      (cv.extraAt ? '<span class="chip">补充数据 ' + esc(fmtTime(cv.extraAt)) + '</span>' : '') +
      (miss.length ? '<span class="chip chip-warn">' + miss.join('、') + ' 年公告未发布（按周一至周五计）</span>' : '') +
    '</div>' +
    (up.length ? '<div class="hol-next">接下来：' + up.map(h =>
      '<span><b>' + esc(h.short) + '</b> ' + esc(fmtCN(h.start)) + (h.days > 1 ? '–' + esc(fmtCN(h.end)) : '') +
      '<i>' + (h.ongoing ? '进行中' : h.daysLeft + ' 天后') + '</i></span>').join('') + '</div>' : '') +
    '<div class="data-actions">' +
      '<button class="btn btn-ghost" data-action="holiday-update">' + icon('download') + '从 holiday-cn 备用源抓 JSON</button>' +
      (cv.extraAt ? '<button class="btn btn-ghost" data-action="holiday-reset">清除补充数据</button>' : '') +
    '</div>' +
    '<details class="pick-wrap hol-paste"><summary>或：粘公告链接 / 正文 / JSON（自动抓不到时用）</summary>' +
      '<div class="field-hint">自动检查失败、或者你手上有已经下载好的公告，走这里：把 gov.cn 公告页的网址直接粘进来点「解析」，' +
        '本页会自己抓正文、认年份、出预览，确认后再写库；粘正文或粘 holiday-cn 的 JSON 效果一样。' +
        '这条路径完全不依赖网络自动化，任何一年都能手工补。</div>' +
      '<div class="date-row">' +
        '<label class="field-inline">公告所属年份' +
          '<input id="holidayPaperYear" class="inp" type="number" min="2020" max="2100" value="' + needY + '"></label>' +
        '<button type="button" class="btn btn-sm" data-action="holiday-parse-paper">解析</button>' +
        '<a class="btn btn-sm btn-ghost" href="https://www.gov.cn/zhengce/zhengceku/" target="_blank" rel="noreferrer">去 gov.cn 找公告</a>' +
      '</div>' +
      '<textarea id="holidayPaper" class="hol-json" spellcheck="false" placeholder="https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm&#10;&#10;—— 或者直接粘正文 ——&#10;一、元旦：1月1日（周五）至3日（周日）放假，共3天。&#10;二、春节：2月5日（农历除夕、周五）至13日（农历正月初八、周六）放假调休，共9天。1月31日（周日）、2月14日（周日）上班。"></textarea>' +
      '<div id="holidayPaperOut" class="hol-paper-out" hidden></div>' +
    '</details>' +
    '<details class="pick-wrap hol-paste"><summary>或：粘贴 holiday-cn 的 JSON</summary>' +
      '<div class="field-hint">打开 raw.githubusercontent.com/NateScarlet/holiday-cn/master/2028.json 之类的地址，全选复制后粘到这里；' +
        '保存后立刻生效，下一年的安排不用等版本更新。</div>' +
      '<textarea id="holidayJson" class="hol-json" spellcheck="false" placeholder="{&quot;year&quot;: 2028, &quot;days&quot;: [{&quot;name&quot;: &quot;元旦&quot;, &quot;date&quot;: &quot;2028-01-01&quot;, &quot;isOffDay&quot;: true}]}"></textarea>' +
      '<button type="button" class="btn btn-sm" data-action="holiday-apply-json">导入这段 JSON</button>' +
    '</details></div>';
}
async function updateHolidayData() {
  if (typeof HolidayCN === 'undefined') { toast('节假日模块没加载，刷新页面再试', 'warn'); return; }
  const y = new Date().getFullYear();
  toast('正在从 holiday-cn 获取 ' + (y + 1) + ' / ' + y + ' 年放假安排…');
  const docs = [];
  const t0 = Date.now();
  for (const yy of [y + 1, y, y - 1]) {
    if (Date.now() - t0 > 12000) break;              // 网络慢时别让按钮转一分钟
    const j = await HolidayCN.fetchYear(yy);
    if (j) docs.push(j);
  }
  if (!docs.length) {
    toast('联网获取失败（5 个镜像都没连上）：可以改用下面「粘公告链接或正文」，或跑 node tools/holiday-sync.cjs', 'warn');
    return;
  }
  const r = HolidayCN.merge(docs);
  render();
  toast('节假日已更新：' + r.years.slice().sort().join('、') + ' 年 · ' + r.days + ' 天');
}
function applyHolidayJson() {
  if (typeof HolidayCN === 'undefined') return;
  const ta = document.getElementById('holidayJson');
  if (!ta) return;
  const raw = String(ta.value || '').trim();
  if (!raw) { toast('先把 JSON 粘进来', 'warn'); return; }
  let doc;
  try { doc = JSON.parse(raw); } catch (e) { toast('JSON 解析失败，确认复制的是完整的 {year, days} 文件', 'warn'); return; }
  const r = HolidayCN.merge(doc);
  if (!r.days) { toast('里面没有可用的 days 数组', 'warn'); return; }
  render();
  toast('已导入 ' + r.days + ' 天，覆盖 ' + r.years.filter(Boolean).sort().join('、') + ' 年');
}

/* ---- 公告原文解析：先预览，确认后才写库（年份填错能当场看出来） ---- */
let PAPER_PENDING = null;
function paperGroupsOf(doc) {
  const map = new Map();
  doc.days.forEach(d => {
    let g = map.get(d.name);
    if (!g) { g = { name: d.name, off: [], work: [], first: '' }; map.set(d.name, g); }
    (d.isOffDay ? g.off : g.work).push(d.date);
    if (d.isOffDay && !g.first) g.first = d.date;
  });
  const arr = Array.from(map.values());
  /* 按「首个休息日」排，不然国庆节的补班日（9/20）会把整组提到中秋节前面 */
  arr.forEach(g => { if (!g.first) g.first = g.work[0] || ''; });
  arr.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  return arr;
}
function paperPreviewHtml(doc) {
  const gs = paperGroupsOf(doc);
  const offN = doc.days.filter(d => d.isOffDay).length;
  const rows = gs.map(g => {
    const a = g.off[0], b = g.off[g.off.length - 1];
    const rng = !a ? '' : (a === b ? mdShortOf(a) : mdShortOf(a) + '–' + mdShortOf(b));
    return '<span class="paper-item"><b>' + esc(g.name || '未命名') + '</b>' +
      (a ? ' ' + rng + ' <i>休 ' + g.off.length + ' 天</i>' : '') +
      (g.work.length ? ' <em>补班 ' + g.work.map(mdShortOf).join('、') + '</em>' : '') +
      '</span>';
  }).join('');
  return '<div class="paper-sum">识别到 <b>' + gs.length + '</b> 个节日、<b>' + doc.days.length + '</b> 个日期' +
      '（休息 ' + offN + ' / 补班 ' + (doc.days.length - offN) + '），按 <b>' + doc.year + '</b> 年记：</div>' +
    '<div class="paper-list">' + rows + '</div>' +
    '<div class="paper-foot"><button type="button" class="btn btn-sm btn-primary" data-action="holiday-commit-paper">' +
      '确认写入 ' + doc.year + ' 年</button>' +
      '<span class="muted">写错了点上面的「清除补充数据」回滚，内置 ' + HolidayCN.coverage().min + '–' +
      HolidayCN.coverage().max + ' 年不受影响</span></div>';
}
async function parseHolidayPaper() {
  if (typeof HolidayCN === 'undefined') return;
  const ta = document.getElementById('holidayPaper');
  const yi = document.getElementById('holidayPaperYear');
  const out = document.getElementById('holidayPaperOut');
  let raw = String((ta && ta.value) || '').trim();
  let y = Number(yi && yi.value) || (new Date().getFullYear() + 1);
  if (!raw) { toast('先粘公告链接或正文', 'warn'); return; }
  if (typeof HolidayCN.parsePaper !== 'function') { toast('节假日模块没加载全，刷新页面再试', 'warn'); return; }

  /* 只粘一个链接也行：gov.cn 的公告页带 Access-Control-Allow-Origin:*，浏览器能直接抓。
     检索接口不带 CORS，所以「自己找 URL」只能在命令行脚本里做。 */
  if (/^https?:\/\/\S+$/i.test(raw)) {
    const url = raw;
    toast('正在抓取公告正文…');
    let html = '';
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      html = await r.text();
    } catch (e) {
      toast('抓不到这个链接（' + (e && e.message || '网络错误') + '）：改成把正文复制粘贴进来', 'warn');
      return;
    }
    const txt = HolidayCN.paperTextOf(html);
    if (!txt) { toast('这个页面里没找到公告正文（id="UCAP-CONTENT"），改成粘正文', 'warn'); return; }
    raw = txt;
    if (ta) ta.value = txt.slice(0, 6000);
  }

  /* 年份优先从公告标题「关于 2028 年部分节假日安排的通知」里认 */
  const gy = /(20\d{2})\s*年\s*部分节假日安排/.exec(raw);
  if (gy) { y = Number(gy[1]); if (yi) yi.value = gy[1]; }

  const doc = HolidayCN.parsePaper(raw, y);
  if (!doc.sections || !doc.days.length) {
    toast('没认出「一、元旦：1月1日放假」这类条目，确认粘的是放假安排正文', 'warn');
    return;
  }
  PAPER_PENDING = doc;
  if (out) { out.hidden = false; out.innerHTML = paperPreviewHtml(doc); }
  toast('已解析 ' + doc.days.length + ' 个日期，核对无误后点「确认写入」');
}
function commitHolidayPaper() {
  if (typeof HolidayCN === 'undefined' || !PAPER_PENDING) return;
  const y = PAPER_PENDING.year;
  const r = HolidayCN.merge(PAPER_PENDING);
  PAPER_PENDING = null;
  if (!r.days) { toast('没写进去，稍后再试', 'warn'); return; }
  render();
  toast(y + ' 年已写入 ' + r.days + ' 个日期，周历 / 月历 / 排期顺延立刻生效');
}
/* 数据库卡片说明：服务端 / 浏览器落盘 / 纯内存 三种模式说法完全不同 */
function dbCardExplainHtml() {
  const mode = DB.status.mode;
  if (mode === 'server') {
    return '数据通过 Web 服务存在服务器磁盘上的一个真正的 SQLite 文件（<code>data/workbench.sqlite</code>），浏览器只负责界面与计算。' +
      '每类实体一张表（projects / plans / logs / slots / assets / accounts / people / batches / events / attachments / knowledge / resources / templates / tickets / meta），' +
      '关键字段拆成独立列并建了索引，整行对象另存在 data 列。<br>' +
      '<b>多人可以同时打开同一个地址</b>，写入按版本号串行：两个人几乎同时保存时，后一次会收到「已被别人改过」的提示，而不是静默覆盖别人的改动。' +
      '服务端写入前会限频保留数据库历史版本（<code>data/backups/</code>，滚动保留 20 份），不包含外置原文件，不能代替完整备份。' +
      '导出的 .sqlite 就是服务器上那个文件，可以直接用 sqlite3 命令行或 DB Browser 打开核对。<br>' +
      '设备以序列号 SN 为业务唯一键（assets.sn 单独成列并建索引）；新上传的 License 与交付物校验后存在服务端原文件仓库，数据库只存清单与关联。' +
      '被引用的历史原件已由一次性后台迁移补入服务端仓库；完整备份会把数据库与全部原件一起打包。<br>' +
      '<b>登录和这份数据是两回事</b>：账号只是门锁。右上角账号面板里能把登录保护关掉（一个人用不用每次输密码），' +
      '关掉只是不再要求密码，<code>data/workbench.sqlite</code> 一个字节都不会动，随时可以再打开。';
  }
  if (mode === 'sqlite') {
    return '数据存在一个真正的 SQLite 数据库文件里，每类实体一张表（projects / plans / logs / slots / assets / accounts / people / batches / events / attachments / knowledge / resources / templates / tickets / meta）。' +
      '关键字段拆成独立列并建了索引，整行对象另存在 data 列。浏览器不允许静默写磁盘，所以文件字节保存在本机 IndexedDB，每次改动自动落盘；' +
      '可以随时导出 .sqlite 用 sqlite3 命令行或 DB Browser 打开核对。<br>' +
      '设备以序列号 SN 为业务唯一键（assets.sn 单独成列并建索引，可直接按 SN 查）；' +
      'License 文件本体存在 IndexedDB（project_workbench_licenses），通用交付物存在另一个 IndexedDB（project_workbench_attachments），' +
      '数据库里只存文件名、大小、到期日与关联这些清单信息，所以导出的 .sqlite 会带清单但不含文件内容，换机器后需要重新上传。';
  }
  return '当前浏览器未启用 IndexedDB，SQLite 只跑在内存里：本次会话的改动刷新后会丢失。请换用 Chrome / Edge，或先导出备份。';
}

/* Markdown 截图文件：按项目分组列出服务端 data/uploads 下的真实文件 */
async function openMdImgModal() {
  const html = modalHead('Markdown 截图文件', '按实际配置目录存放；原件保留，避免破坏仍在使用的引用') +
    '<div class="modal-body"><div id="mdimgList" class="mdimg-list">读取中…</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>');
  openModal(html, true);
  const box = () => document.getElementById('mdimgList');
  if (DB.mode() !== 'server') {
    if (box()) box().innerHTML = '<div class="hint-bar">当前是本机模式，截图存在浏览器里，没有可管理的服务端文件。</div>';
    return;
  }
  try {
    const r = await fetch('/api/mdimg/list', { credentials: 'same-origin' });
    const j = await r.json();
    if (!box()) return;
    if (!j.total) {
      box().innerHTML = '<div class="hint-bar">还没有截图文件。在任意 Markdown 编辑器里粘贴图片即可自动归档。</div>';
      return;
    }
    box().innerHTML = '<div class="mdimg-summary">共 ' + j.total + ' 张 · ' + fmtBytes(j.bytes) +
      ' · 目录 <code>data/' + esc(j.root) + '</code></div>' +
      j.groups.map(g => '<div class="mdimg-group"><div class="mdimg-ghead"><b>' + esc(g.projectName) +
        '</b><span>' + g.count + ' 张 · ' + fmtBytes(g.bytes) + ' · <code>' + esc(g.folder) + '/</code></span></div>' +
        '<div class="mdimg-files">' + g.files.map(f =>
          '<span class="mdimg-file"><a href="/api/mdimg/file/' + esc(f.id) + '" target="_blank" rel="noopener noreferrer">' +
          esc(f.file.split('/').pop()) + '</a></span>').join('') + '</div></div>').join('');
  } catch (e) {
    if (box()) box().innerHTML = '<div class="hint-bar">读取失败：' + esc(e.message) + '</div>';
  }
}

async function collectBrowserOriginals() {
  return FileTransfer.collect([
    { kind: 'license', db: await licDb(), memory: licMem },
    { kind: 'attachment', db: await attDb(), memory: attMem },
    await MD.localFiles()
  ], FullBackup.references(DATA));
}
function exportBrowserOriginals() {
  return backupOperation('正在保全本浏览器原件', async () => {
    const collected = await collectBrowserOriginals();
    if (!collected.files.length) throw new Error('当前来源没有可读取的原文件；请回实际上传文件的浏览器与地址导出');
    const bytes = await FullBackup.packFiles(collected.files, { origin: location.origin });
    downloadBytes(bytes, '项目工作台_仅原文件_' + todayKey() + '.pwb-files.zip', 'application/zip');
    toast('已生成 ' + collected.files.length + ' 份原件的迁移包（内存暂存 ' + collected.memoryCount + ' 份），请确认下载成功后再刷新', '', 10000);
    return true;
  });
}
function migrateBrowserOriginals(file, resume) {
  return backupOperation('正在检查原文件迁移', async () => {
    if (DB.mode() !== 'server') throw new Error('请在目标服务端补齐原件');
    if (await DB.flush() === false || DB.status.error) throw new Error('当前数据库保存异常，请先导出原件保全并核对：' + DB.status.error);
    const inventory = await FileTransfer.inventory();
    if (inventory.version !== DB.serverVersion()) throw new Error('服务端已有新记录，请先导出本浏览器原件，然后重新读取最新数据库再迁移');
    let files;
    if (file) {
      if (file.size > FullBackup.MAX_BYTES) throw new Error('迁移包超过 512 MB 上限');
      files = (await FullBackup.unpackFiles(new Uint8Array(await file.arrayBuffer()))).files;
    } else files = (await collectBrowserOriginals()).files;
    const needed = new Set(inventory.refs.filter(ref => ref.status !== 'demo').map(ref => ref.kind + ':' + ref.id));
    if (!resume) files = files.filter(f => needed.has(f.kind + ':' + f.id));
    if (!files.length && !resume) throw new Error('当前来源没有与服务端清单匹配的原件；请在保存原件的来源导出“仅文件”包');
    document.getElementById('backupProgress').hidden = true;
    const confirmed = await askConfirm((resume ? '核对并继续上次迁移批次' : '将补齐 ' + files.length + ' 份原文件') +
      '？\n不覆盖项目、资产等业务记录；截图引用按版本核对后更新。浏览器源文件和未关联的服务端原件都会保留。请让其他使用者暂时停止编辑。');
    if (!confirmed) return false;
    document.getElementById('backupProgress').hidden = false;
    const result = await FileTransfer.migrate(files, inventory.version, message => {
      document.getElementById('backupProgressText').textContent = message;
    }, resume);
    const latest = await DB.reload();
    DATA = finalizeData(normalize(latest));
    cred.unlocked = false; cred.key = null; cred.plain = {}; cred.onDone = null;
    state.credentialShown = {};
    closeModal(); render();
    toast('批次已提交，浏览器原件全部保留；请再次盘点缺件，并在新浏览器验证读取', '', 10000);
    return result;
  });
}

function dataBody() {
  const followN = DATA.logs.reduce((n, l) => n + followCount(l), 0);
  const counts = '项目 ' + DATA.projects.length + ' 个 · 工作安排 ' + DATA.plans.length + ' 条（时段 ' + (DATA.slots || []).length + ' 格）' +
    ' · 问题 ' + allIssues().length + ' 条 · 待办 ' + DATA.logs.filter(l => l.kind === 'todo').length + ' 条 · 备忘 ' + DATA.logs.filter(isMemo).length +
    ' 条（跟进流水 ' + followN + ' 次） · 硬件设备 ' + DATA.assets.length + ' 台 · 账号资产 ' + DATA.accounts.length +
    ' 个 · 人员档案 ' + DATA.people.length + ' 人 · 交付物 ' + (DATA.attachments || []).length + ' 份 · 知识 ' + (DATA.knowledge || []).length + ' 条' +
    ' · 交付模板 ' + (DATA.templates || []).length + ' 套 · 外部支持单 ' + (DATA.tickets || []).length + ' 张';
  /* 分组标题：把十几张卡按用途分成几段，宽屏铺满整页，不再挤在左侧一条窄列里 */
  const sec = (t, sub) => '<div class="data-sec"><h2>' + esc(t) + '</h2>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>';
  return '<div class="data-grid">' +
    sec('企业微信同步', '任务安排表 / 项目信息表两张智能表格各自独立配置') +
    wecomCardHtml() +
    sec('备份与恢复', '换机、迁移用完整备份；日常留档用记录导出') +
    backupCardHtml() + serverBackupCardHtml() +
    sec('导入与导出', '按需导出记录与工时结算') +
    '<div class="card data-card is-half"><h3>仅记录导出（JSON）</h3><p>保留项目、安排、资产等记录，不含外置附件、授权文件和截图，不能替代完整备份。' +
      (credVaultOn() ? '账号凭据保留密文。' : '包含账号凭据明文，请妥善保管。') +
      '清空凭据副本只移除凭据字段，其他文本与图片中的敏感内容需自行检查。</p>' +
      '<div class="data-actions"><button class="btn" data-action="export">' + icon('download') + '导出 JSON 记录</button>' +
      '<button class="btn" data-action="export-safe">导出清空凭据副本</button></div></div>' +
    '<div class="card data-card is-half"><h3>工时结算导出</h3><p>按月份导出「归属月 / 项目经理 / 项目 / 工作内容 / 工时 / 打卡 / 派单状态 / 结算状态」，可直接交财务或人事核对；也可在「工作复核 → 按项目经理」里按经理单独导出。</p>' +
      '<div class="data-actions"><button class="btn" data-action="export-settle-current">' + icon('download') + '导出本月工时结算 Excel</button></div></div>' +
    '<div class="card data-card is-half"><h3>示例数据</h3><p>重新载入演示项目、安排、问题记录、人员档案，以及设备型号 / 序列号与账号资产，方便快速体验。' +
      '会整批替换当前内容，没有完整备份时不允许执行。</p>' +
      '<div class="data-actions"><button class="btn" data-action="reseed">载入示例数据</button></div></div>' +
    sec('本机配置与文件', '内置公钥随工作台附带；额外导入的 key / 公钥只在这台设备生效，不进导出与备份；截图原件存在服务端 data/uploads') +
    holidayCardHtml() +
    (function () {
      const keys = allLicRsaKeys();
      const userN = licRsaKeys().length;
      return '<div class="card data-card is-half"><h3>设备公钥（v2 加密授权）</h3>' +
        '<p>2024 年后的 ADS / ADSM / COLLAPSAR 授权常是 v2 加密容器（256B RSA 头 + AES-256-CBC），' +
        '解密要用设备上的 <code>coll.pub</code>（DER 格式的 RSA 公钥）。常用公钥已内置，上传 <code>.lic</code> 即可自动解出有效期、客户与 SN；' +
        '其他型号可继续点下面的按钮追加。额外导入的公钥只存本机浏览器，不进导出与备份。</p>' +
        (keys.length
          ? '<div class="geo-key-row"><span class="geo-key-tag">内置 ' + BUILTIN_LIC_RSA_KEYS.length + ' 把' +
            (userN ? ' · 已导入 ' + userN + ' 把' : '') + '</span>' +
            '<span class="lic-rsa-list">' + keys.map(k => esc(k.name) + ' <span class="muted">(' + esc(k.hex.length / 2) + 'B' + (k.builtin ? ' · 内置' : '') + ')</span>').join('、') + '</span>' +
            (userN ? '<button class="btn btn-ghost" data-action="lic-rsa-clear">清空导入</button>' : '') + '</div>'
          : '') +
        '<div class="data-actions"><button class="btn" data-action="lic-rsa-import">' + icon('upload') + '导入 coll.pub</button></div></div>';
    })() +
    (function () {
      const tk = mapKey(), ak = amapKey(), sec = amapSecurity();
      const prov = geoProvider();
      const mask = v => esc(v.slice(0, 4)) + '••••' + esc(v.slice(-4));
      const row = (o) =>
        '<div class="geo-key-row"><span class="geo-key-tag">' + o.tag + '</span>' +
          '<input id="' + o.id + '" type="password" autocomplete="off" spellcheck="false" placeholder="' + o.ph + '">' +
          (o.masked ? '<span class="geo-key-mask">' + o.masked + '</span>' : '') +
          '<button class="btn" data-action="' + o.save + '">保存</button>' +
          (o.has ? '<button class="btn btn-ghost" data-action="' + o.clear + '">清除</button>' : '') +
        '</div>';
      return '<div class="card data-card is-half"><h3>地图选点（腾讯 / 高德）</h3>' +
        '<p>项目地址旁的「地图选点」要一枚地图 key 才能在页内搜索和点图选点，<b>腾讯位置服务或高德开放平台任选一家</b>即可。' +
        'key 只存在这台设备的浏览器里，不写进代码、不进导出与备份，换机器要重新填。' +
        (tk || ak ? '当前内嵌地图：<b>' + mapNameOf(prov) + '</b>。' : '当前未配置，选点会退化成「打开腾讯 / 高德网页版搜索 + 粘贴坐标」，功能仍可用。') +
        '</p>' +
        row({ tag: '腾讯', id: 'mapKeyInput', ph: '腾讯位置服务 key（JavaScript API GL 那把，不是 Secret key）',
          masked: tk ? mask(tk) : '', has: !!tk, save: 'save-map-key', clear: 'clear-map-key' }) +
        row({ tag: '高德', id: 'amapKeyInput', ph: '高德 Web端(JS API) key',
          masked: ak ? mask(ak) : '', has: !!ak, save: 'save-amap-key', clear: 'clear-amap-key' }) +
        row({ tag: '高德密钥', id: 'amapSecInput', ph: '安全密钥 securityJsCode（新 key 必填）',
          masked: sec ? mask(sec) : '', has: !!sec, save: 'save-amap-sec', clear: 'clear-amap-sec' }) +
        (tk && ak
          ? '<div class="data-actions" style="margin-top:10px">' +
              ['tencent', 'amap'].map(w => '<button class="btn' + (prov === w ? ' btn-primary' : '') +
                '" data-action="use-map-provider" data-which="' + w + '">内嵌地图用' + mapNameOf(w) + '</button>').join('') +
            '</div>'
          : '') +
        '<div class="hint-bar" style="margin-top:10px">' +
          '<b>腾讯</b>：位置服务控制台 → 应用管理 → 我的应用 → 添加 key，勾 <b>WebServiceAPI</b> 与 <b>JavaScript API GL</b>，' +
          'Referer 白名单填 <code>' + esc(location.origin) + '/*</code>。<br>' +
          '<b>高德</b>：开放平台控制台 → 应用管理 → 我的应用 → 添加 key，服务平台选 <b>Web端(JS API)</b>，' +
          '域名白名单填 <code>' + esc(location.hostname) + '</code>；2021-12-02 之后申请的 key 还要把「安全密钥」一起填上。' +
          '<br>两家都用 GCJ-02；从百度地图复制来的 BD-09 坐标会偏几百米。' +
        '</div></div>';
    })() +
    '<div class="card data-card"><h3>Markdown 截图文件</h3><p>处置文本里粘贴的截图会压成 JPEG，按所属项目分文件夹存到服务端 <code>data/uploads/</code>（启动服务时设 <code>WB_MDIMG_DIR</code> 可改到指定文件夹），Markdown 里只留一行引用。仅数据库导出不带图；完整备份会收集记录引用的服务端及本机截图。只复制 data/ 目录仍可能遗漏自定义截图目录或浏览器中的附件。</p>' +
      '<div class="data-actions"><button class="btn" data-action="open-mdimgs">' + icon('paperclip') + '查看截图文件</button></div></div>' +
    sec('安全与检查', '凭据与授权文件的保护方式，外键和到期项的体检结果') +
    credCardHtml() +
    '<div class="card data-card is-full"><h3>关联自检</h3>' +
      '<p>每次打开都会扫一遍外键与唯一键：项目被删后还指着它的安排、指向不存在设备的问题、有工时却没有安排的时段、设备缺 SN 或 SN 重复、项目已结项但设备还卡在实施阶段、项目已结项却还有未完成安排或未关闭问题、验收了没有验收单号、验收后却没填维保到期日、超保运行满一年仍未决策、设备保修 / License / 账号已到期，都会列在这里，不会再静默变成空白。</p>' +
      (function () {
        const bad = auditRefs();
        if (!bad.length) return '<div class="hint-bar" style="margin-top:0">关联完整，没有发现孤儿数据。</div>';
        return '<div class="hint-bar" style="margin-top:0">发现 ' + bad.length + ' 处需要处理：</div>' +
          '<div class="ref-list" style="max-height:220px">' + bad.slice(0, 40).map(x =>
            '<div class="ref-row">' + (x.id ? entityChip(x.type, x.id, { short: true }) : '<span class="sr-sub">' + esc(x.text) + '</span>') +
            '<span class="ref-sub">' + esc(x.text) + '</span></div>').join('') + '</div>';
      })() + '</div>' +
    sec('数据库与说明', 'SQLite 文件、写入历史、整库迁移与字段口径') +
    '<div class="card data-card is-full"><h3>数据库（SQLite）</h3>' +
      '<p>' + dbCardExplainHtml() + '</p>' +
      '<div class="db-grid">' + [
        ['存储引擎', DB.status.engine],
        ['数据库文件', DB.fileName],
        ['启动方式', ({ seeded: '首次初始化（写入示例）', restored: '从数据库载入', imported: '从 .sqlite 导入', legacy: '已从旧版迁入', migrated: '已从旧版迁入' })[DB.status.boot] || '—'],
        ['运行模式', ({ server: 'Web 服务（服务端落盘）', sqlite: 'SQLite（浏览器落盘）', memory: '内存（临时）' })[DB.status.mode] || '—'],
        ['表行数', DB.status.rows + ' 行'],
        ['文件大小', DB.status.size ? (DB.status.size / 1024).toFixed(0) + ' KB' : '—'],
        ['最近写入', DB.status.savedAt ? fmtTime(DB.status.savedAt) : '—']
      ].map(([k, v]) => '<div class="db-item' + (k === '数据库文件' ? ' wide' : '') + '"><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('') + '</div>' +
      (DB.status.tables && DB.status.tables.length
        ? '<div class="db-tables">' + DB.status.tables.map(([n, c]) => '<span class="db-table"><b>' + esc(n) + '</b><em>' + c + '</em></span>').join('') + '</div>' : '') +
      (DB.status.error ? '<div class="hint-bar" style="margin-top:10px">数据库提示：' + esc(DB.status.error) + '</div>' : '') +
      '<div class="data-actions" style="margin-top:12px">' +
        '<button class="btn btn-primary" data-action="export-sqlite">' + icon('download') + '导出 .sqlite 数据库</button>' +
        '<button class="btn" data-action="import-sqlite">' + icon('upload') + '导入 .sqlite</button>' +
      '</div>' +
      '<div class="sql-box"><div class="sql-head">只读 SQL 查询' +
        '<span class="muted" style="font-size:12px">只允许 SELECT / WITH / PRAGMA；最多显示 200 行</span></div>' +
        '<textarea id="sqlInput" rows="3" spellcheck="false" placeholder="SELECT date, period, hours FROM slots ORDER BY date DESC LIMIT 10"></textarea>' +
        '<div class="sql-actions"><button class="btn btn-sm btn-primary" data-action="run-sql">执行查询</button>' +
          '<button class="btn btn-sm btn-ghost" data-action="sql-sample">填入示例</button></div>' +
        '<div id="sqlResult"></div></div>' +
      '<div class="code-block">' + esc(counts) + '<br>数据库文件：' + esc(DB.fileName) + '（SQLite 3）<br>' +
      '迁移：上一版 IndexedDB 数据与更早的 localStorage 数据，首次启动时自动迁入 SQLite；旧数据原样保留作备份<br>' +
      (DB.status.mode === 'server'
        ? '服务端仅数据库历史版本：写入前限频留存，滚动保留 20 份；不包含外置原文件，请另做完整备份</div></div>'
        : '建议：定期下载完整备份包；换浏览器 / 清站点数据前务必先导出，并在隔离环境验证恢复</div></div>') +
    '<div class="card data-card is-full"><h3>数据存储说明</h3>' +
      '<p>' + (DB.status.mode === 'server'
        ? '数据保存在服务器磁盘上的 SQLite 文件里（<code>data/workbench.sqlite</code>），浏览器只是客户端：' +
          '换电脑、用手机在同一局域网打开同一个地址，看到的都是同一份数据；改动按版本号串行，' +
          '并发保存会被拦下并提示刷新，不会静默覆盖别人的改动。账号只用来区分「谁在改」，所有人共用同一份项目数据。'
        : '数据保存在本机 SQLite 数据库文件中，不上传服务器、无需登录、可离线使用；同一浏览器的多个标签页共享同一份数据。' +
          '若需要多人协作、跨设备同步与权限管理，把 db.js 这一层换成远端数据库即可，业务代码无需改动。') + '</p>' +
      '<div class="code-block">项目档案：项目名称 / 项目编号 / 项目经理 / 项目经理电话 / 客户名称 / 客户联系人 / 电话 / 邮箱 / 地址 / 工期 / 状态 / 备注<br>' +
      '人员档案：姓名 / 工号 / 类型 / 部门 / 岗位 / 电话 / 邮箱 / 状态 / 备注；项目经理、实施人员、问题责任人、跟进记录人、资产责任人都从这里选择；项目参与人员由计划与问题自动推导<br>' +
      '工作安排：按周 / 按月 / 按年三种查看范围（月度按自然周分组，年度 12 个月汇总）；表格与日历视图；时段固定为上午 / 下午 / 晚上（「全天」= 上午 + 下午，占两个时段）；同一时段可放多条安排，工时按「日期 + 时段」合计（slots 表），不会重复计<br>' +
      '工作复核：同一页两个视角 —— 按时间（天 / 周 / 月）逐条复核，按项目经理先归集申请派单再逐条核对；顺序是派单 → 打卡 → 工时，每项互斥单选（派单可「未申请」、打卡初始「待确认」），除「已」外标红；三项都是「已」自动确认，三项全初始时复核确认格给「一键设为已」（点一下全设已并自动确认），动过任一项但未齐则手动确认并二次确认处置（督促派单 / 处理打卡异常 / 跟进工时填写），也支持「一键确认」批量全设为「已」，超 ' + STALE_DAYS + ' 天未复核会标红提醒<br>' +
      '派单批次：一次申请一个批次（draft → sent → dispatched），记录发给哪位经理、什么时候发、经理派了没；撤回后这批工作回到未申请。批次进度只作流程留痕，申请单 / 表单 / 导出里的「派单 / 考勤」列一律显示工作复核的结论<br>' +
      '问题跟进：问题单独归到「问题跟进」，按待处理 / 处理中 / 待确认 / 已解决四列看板推进，拖动卡片即改状态并留痕；解决后进入「问题归档」<br>' +
      '待办备忘：待办（kind = todo）是某天要做的一件事，出现在日历与当天安排；备忘（kind = note）只是先记下来，不排期也不催办。两者可互相转换，也可转成问题或直接排成工作安排<br>' +
      '双向关联：问题 ↔ 工作安排可多对多（logs.plan_ids / plans.issue_ids），两边都能选择对方，删除任意一侧会自动摘掉关联<br>' +
      '关联动态：挂安排、挂设备、改时段工时、确认复核、申请派单都会写一条事件（events 表）；项目、问题、设备的「最近动态」都从这张表查，不再只有结果没有过程<br>' +
      '找东西：右上角「搜索」或 Ctrl / ⌘ + K 可跨项目、安排、问题、待办、备忘、外部支持单、人员、设备、账号、批次一次搜完，点结果直接跳过去<br>' +
      '交付模板：把割接、等保整改、安全上线这类重复交付固化成「按开工日偏移的工作安排 + 检查清单」，建项目时一键生成<br>' +
      '外部支持单：交付后打原厂 400 报修 / 巡检 / 变更支持，记录厂商工单号与对接人，跟进与关闭全程留痕，可按月导出支持月报<br>' +
      esc(counts) + '</div></div>' +
    sec('危险操作', '这些按钮会删掉数据，做完不可撤销') +
    '<div class="card data-card is-full is-danger data-danger-zone">' +
      '<div class="data-danger-main">' +
        '<h3>清空数据</h3>' +
        '<p>删除全部项目、记录、资产与人员档案，从空白开始搭建自己的工作台。此操作不可撤销：' +
        '<b>没有完整备份时会被直接拦下</b>，确认时还要手打一遍「清空全部数据」。</p>' +
      '</div>' +
      '<div class="data-danger-side">' +
        '<button class="btn btn-danger" data-action="clear">' + icon('trash') + '清空全部数据</button>' +
        '<div class="data-danger-note" id="dangerBackupNote">正在检查可用备份…</div>' +
      '</div>' +
    '</div>' +
    '</div>';
}

/* ============ 实体关联：一处反查，处处可点 ============
 * 以前每个视图各自 DATA.xxx.filter 一遍，关系只存在于代码里；
 * 现在所有出入边集中在 refsOf()，界面只负责把结果渲染成可点的 chip。
 */
const ENTITY_META = {
  project: { icon: 'folder', cls: 'ent-blue', noun: '项目档案' },
  plan: { icon: 'calendar', cls: 'ent-teal', noun: '工作安排' },
  log: { icon: 'alert', cls: 'ent-amber', noun: '事项' },
  issue: { icon: 'alert', cls: 'ent-amber', noun: '问题' },
  todo: { icon: 'check', cls: 'ent-teal', noun: '待办' },
  memo: { icon: 'edit', cls: 'ent-slate', noun: '备忘' },
  person: { icon: 'users', cls: 'ent-purple', noun: '人员档案' },
  asset: { icon: 'box', cls: 'ent-slate', noun: '硬件设备' },
  account: { icon: 'key', cls: 'ent-slate', noun: '系统账号' },
  batch: { icon: 'clipboard', cls: 'ent-slate', noun: '派单批次' },
  knowledge: { icon: 'book', cls: 'ent-blue', noun: '知识条目' },
  attach: { icon: 'paperclip', cls: 'ent-slate', noun: '交付物' },
  ticket: { icon: 'clipboard', cls: 'ent-amber', noun: '外部支持单' }
};
const planById = id => DATA.plans.find(x => x.id === id) || null;

function entityLabel(type, id, short) {
  if (!id) return '';
  if (type === 'project') { const p = projectById(id); return p ? (p.name || p.code || '未命名项目') : ''; }
  if (type === 'plan') {
    const p = planById(id); if (!p) return '';
    const t = mdText(p.title);
    return short ? t : fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label + ' · ' + t;
  }
  if (type === 'log' || type === 'issue' || type === 'todo' || type === 'memo') {
    const l = DATA.logs.find(x => x.id === id); return l ? l.title : '';
  }
  if (type === 'person') return personName(id);
  if (type === 'asset') {
    const a = assetById(id); if (!a) return '';
    const model = a.model || '未命名设备';
    /* SN 是唯一标识，所以 chip 上优先显示 SN；没有 SN 的老数据才退回型号 */
    return a.sn ? (short ? a.sn : a.sn + ' · ' + model) : model;
  }
  if (type === 'account') { const c = accountById(id); return c ? (c.platform || '未命名平台') + (short ? '' : ' · ' + (c.username || '')) : ''; }
  if (type === 'batch') { const b = batchById(id); return b ? b.month + ' · ' + (b.managerName || '未指派经理') : ''; }
  if (type === 'knowledge') {
    const k = (DATA.knowledge || []).find(x => x.id === id); return k ? k.title : '';
  }
  if (type === 'attach') {
    const a = (DATA.attachments || []).find(x => x.id === id); return a ? a.name : '';
  }
  if (type === 'ticket') {
    const t = ticketById(id); if (!t) return '';
    return short ? (t.no || t.title) : (t.no ? '#' + t.no + ' · ' : '') + t.title;
  }
  return '';
}
/* 任意实体 → 可点 chip。没有对应数据时返回空串，调用方用 || 回落成纯文本 */
function entityChip(type, id, opt) {
  opt = opt || {};
  if (!id) return '';
  const label = entityLabel(type, id, opt.short);
  if (!label) return '';
  const m = ENTITY_META[type] || {};
  return '<button class="ent-chip ' + (m.cls || '') + (opt.plain ? ' ent-plain' : '') + '"' +
    ' data-action="open-entity" data-type="' + type + '" data-id="' + esc(id) + '"' +
    ' title="打开' + (m.noun || '') + '">' +
    (opt.noIcon ? '' : icon(m.icon)) + '<span>' + esc(label) + '</span></button>';
}
function staffChips(p, plain) {
  const ids = staffIdsOf(p);
  if (ids.length) return ids.map(id => entityChip('person', id, { plain: !!plain })).join('');
  return '<span class="muted">' + esc(p.staff || '未指派') + '</span>';
}
/* 一个实体出发的所有边 */
function refsOf(type, id) {
  const out = { type, id, project: null, plans: [], logs: [], assets: [], accounts: [], people: [], batches: [] };
  if (!id) return out;
  if (type === 'project') {
    out.project = projectById(id);
    out.plans = plansOf(id);
    out.logs = logsOf(id);
    out.assets = DATA.assets.filter(a => a.projectId === id);
    out.accounts = DATA.accounts.filter(a => a.projectId === id);
    out.people = participantsOf(id).map(x => x.person);
  } else if (type === 'plan') {
    const p = planById(id); if (!p) return out;
    out.project = projectById(p.projectId);
    out.logs = DATA.logs.filter(l => (l.planIds || []).indexOf(id) >= 0);
    out.people = staffIdsOf(p).map(personById).filter(Boolean);
    if (p.batchId) { const b = batchById(p.batchId); if (b) out.batches = [b]; }
  } else if (type === 'log') {
    const l = DATA.logs.find(x => x.id === id); if (!l) return out;
    out.project = projectById(l.projectId);
    out.plans = (l.planIds || []).map(planById).filter(Boolean);
    if (l.assetId) { const a = assetById(l.assetId); if (a) out.assets = [a]; }
    const ow = personById(ownerIdOf(l)); if (ow) out.people = [ow];
  } else if (type === 'person') {
    out.plans = DATA.plans.filter(p => staffIdsOf(p).indexOf(id) >= 0);
    out.logs = DATA.logs.filter(l => ownerIdOf(l) === id ||
      (l.updates || []).some(u => authorIdOf(u) === id));
    out.projects = personProjectsOf(id).map(x => x.project);
    out.assets = DATA.assets.filter(a => ownerIdOf(a) === id);
    out.accounts = DATA.accounts.filter(a => ownerIdOf(a) === id);
  } else if (type === 'asset') {
    out.project = projectById((assetById(id) || {}).projectId);
    out.logs = DATA.logs.filter(l => l.assetId === id);
    out.accounts = DATA.accounts.filter(c => c.assetId === id);
    const ow = personById(ownerIdOf(assetById(id) || {})); if (ow) out.people = [ow];
  } else if (type === 'account') {
    const c = accountById(id); if (!c) return out;
    out.project = projectById(c.projectId);
    if (c.assetId) { const a = assetById(c.assetId); if (a) out.assets = [a]; }
    const ow = personById(ownerIdOf(c)); if (ow) out.people = [ow];
  } else if (type === 'batch') {
    const b = batchById(id); if (!b) return out;
    out.plans = (b.planIds || []).map(planById).filter(Boolean);
    const ow = personById(b.managerId); if (ow) out.people = [ow];
    out.projects = DATA.projects.filter(p => b.projects ? b.projects.indexOf(p.id) >= 0 : out.plans.some(x => x.projectId === p.id));
  }
  return out;
}
/* 统一的跳转入口 */
function openEntity(type, id) {
  if (!id) return;
  if (type === 'project') {
    closeModal();
    state.view = 'projects'; state.selectedProjectId = id; state.projectKeyword = ''; state.projectView = 'detail';
    render(); return;
  }
  if (type === 'plan') { openPlanModal(id); return; }
  if (type === 'log' || type === 'issue' || type === 'todo' || type === 'memo') { openIssueModal(id); return; }
  if (type === 'person') { openPersonProjectsModal(id); return; }
  if (type === 'asset') { openAssetDetail(id); return; }
  if (type === 'account') { openAccountDetail(id); return; }
  if (type === 'batch') { openBatchDetail(id); return; }
  if (type === 'knowledge') { openKnowledgeModal(id); return; }
  if (type === 'attach') { attPreview(id); return; }
  if (type === 'ticket') { openTicketDetail(id); return; }
}
function refRow(type, id, sub) {
  return '<div class="ref-row">' + entityChip(type, id, { short: true, noIcon: true }) +
    (sub ? '<span class="ref-sub">' + sub + '</span>' : '') + '</div>';
}
function refPanel(title, n, inner, empty) {
  return '<div class="ref-panel"><div class="ref-head"><span>' + title + '</span><b>' + n + '</b></div>' +
    (n ? '<div class="ref-list">' + inner + '</div>' : '<div class="ref-empty">' + (empty || '暂无关联') + '</div>') + '</div>';
}
/* ---- 关系变更留痕：谁在什么时候把什么挂到了什么上 ---- */
const EVENT_MAX = 2000;
function logEvent(kind, text, links, subject, at) {
  if (typeof DATA === 'undefined' || !DATA) return null;
  if (!text) return null;
  DATA.events = DATA.events || [];
  const ev = {
    id: uid(), at: Number(at) || Date.now(), kind: kind || 'link', text: text,
    subjectType: subject ? subject.type : '', subjectId: subject ? subject.id : '',
    links: (links || []).filter(x => x && x.type && x.id)
  };
  DATA.events.push(ev);
  if (DATA.events.length > EVENT_MAX) DATA.events = DATA.events.slice(-EVENT_MAX);
  return ev;
}
/* 与某个实体相关的动态：以它为主体的事件，以及把它挂在 links 里的事件 */
function eventsOf(type, id, limit) {
  if (!id) return [];
  const list = (DATA.events || []).filter(e =>
    (e.subjectType === type && e.subjectId === id) ||
    (e.links || []).some(x => x.type === type && x.id === id));
  list.sort((a, b) => b.at - a.at);
  return limit ? list.slice(0, limit) : list;
}
function eventTimelineHtml(type, id, limit) {
  const list = eventsOf(type, id, limit || 8);
  if (!list.length) return '<div class="ref-empty">还没有关联动态。挂问题、改时段工时、确认复核、申请派单都会记到这里。</div>';
  return '<div class="ev-list">' + list.map(e =>
    '<div class="ev-row"><span class="ev-dot ev-' + esc(e.kind) + '"></span>' +
    '<span class="ev-time">' + fmtTime(e.at) + '</span>' +
    '<span class="ev-text">' + esc(e.text) + '</span></div>').join('') + '</div>';
}

/* ---- 项目时间线：把安排、问题跟进、设备履历、授权、交付物、知识合成一条时间轴 ----
   原来每类记录各在各的页面，翻项目时看不到「这个项目到底经历了什么」。
   这里只做聚合与筛选，数据仍留在各自实体上，不复制。 */
const TL_KIND = {
  all: { label: '全部' },
  plan: { label: '安排' },
  log: { label: '问题 / 待办' },
  asset: { label: '设备履历' },
  license: { label: 'License' },
  attach: { label: '交付物' },
  knowledge: { label: '知识' },
  ticket: { label: '外部支持单' },
  event: { label: '关联变更' }
};
const tlClip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
};
function projectTimeline(pid) {
  return TimelineLogic.build(DATA, pid, {
    labels: {
      planPeriod: PLAN_PERIOD, planStatus: PLAN_STATUS, logKind: LOG_KIND, logStatus: LOG_STATUS,
      assetStage: ASSET_STAGE, attachKind: ATTACH_KIND, knowledgeCat: KNOWLEDGE_CAT,
      ticketType: TICKET_TYPE, ticketStatus: TICKET_STATUS
    },
    fmt: { cn: fmtCN, time: fmtTime, bytes: fmtBytes }
  });
}
function tlRowHtml(it) {
  const label = (TL_KIND[it.kind] || {}).label || it.kind;
  const title = (it.refType && it.refId)
    ? '<button class="ref-title" data-action="open-entity" data-type="' + esc(it.refType) +
      '" data-id="' + esc(it.refId) + '">' + esc(it.title) + '</button>'
    : esc(it.title);
  return '<div class="tl-row"><span class="ev-dot ev-' + esc(it.kind) + '"></span>' +
    '<span class="tl-time">' + fmtTime(it.at) + '</span>' +
    '<span class="tl-kind tl-' + esc(it.kind) + '">' + esc(label) + '</span>' +
    '<span class="tl-text">' + title +
      (it.sub ? ' <span class="muted">· ' + esc(it.sub) + '</span>' : '') + '</span></div>';
}
function timelineListHtml(pid, limit) {
  const allItems = projectTimeline(pid);
  /* 项目页的「最近条目」始终看全部；弹窗里才应用筛选 */
  const all = limit ? allItems : HubLogic.filterTimeline(allItems, state.timelineFilter);
  if (!all.length) {
    return '<div class="tl-empty">' + (state.timelineFilter === 'all' || limit
      ? '这个项目还没有可展示的记录。排一次工作安排、记一条问题或上传一份交付物，时间线就会长出来。'
      : '当前筛选下没有记录，换个类型看看。') + '</div>';
  }
  const list = limit ? TimelineLogic.previewByDays(all, limit) : all;
  /* 时间线里只能看到安排的标题与日期，想横向对比进展时引导到项目档案的进展表。
     只在弹窗（limit=0）且正筛「安排」时出现，别污染项目页的时间线预览。 */
  const planHint = (!limit && state.timelineFilter === 'plan' && all.length)
    ? '<div class="tl-plan-hint">这里按时间只列标题。要看工作内容 / 工作总结 / 遗留问题的对照表，' +
      '<button class="link-btn" data-action="goto-plan-progress" data-id="' + esc(pid) + '">打开工作安排进展表 →</button></div>'
    : '';
  return '<div class="tl-list' + (limit ? '' : ' tl-list-full') + '">' + list.map(tlRowHtml).join('') + '</div>' +
    planHint +
    (limit && all.length > list.length ? '<button class="link-btn tl-more" data-action="project-timeline" data-id="' + esc(pid) + '">还有 ' + (all.length - list.length) + ' 条，查看全部 →</button>' : '');
}
function tlFilterHtml() {
  return Object.keys(TL_KIND).map(k =>
    '<button class="chip chip-btn' + (state.timelineFilter === k ? ' chip-on' : '') +
    '" data-action="timeline-filter" data-value="' + k + '">' + TL_KIND[k].label + '</button>').join('');
}
function openProjectTimeline(pid) {
  const p = projectById(pid);
  if (!p) { toast('项目不存在'); return; }
  state.timelineFilter = 'all';
  const total = projectTimeline(pid).length;
  const html = modalHead('项目时间线 · ' + esc(p.name),
    '安排、问题跟进、设备履历、授权、交付物与知识按时间倒序，共 ' + total + ' 条') +
    '<div class="modal-body" data-tl-project="' + esc(pid) + '">' +
      '<div class="tl-filter" id="tlFilter">' + tlFilterHtml() + '</div>' +
      '<div id="tlFull">' + timelineListHtml(pid, 0) + '</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="timeline-export" data-id="' + esc(pid) + '">' +
        icon('download') + '导出 Excel</button>');
  openModal(html, true);
}
function exportTimelineCsv(pid) {
  const p = projectById(pid);
  const list = HubLogic.filterTimeline(projectTimeline(pid), state.timelineFilter);
  const heads = ['时间', '类型', '内容', '说明', '关联对象'];
  const lines = list.map(it => {
    const label = (TL_KIND[it.kind] || {}).label || it.kind;
    const ref = it.refType ? entityLabel(it.refType, it.refId) : '';
    return [fmtTime(it.at), label, it.title, it.sub || '', ref];
  });
  exportTableXlsx('项目时间线_' + ((p && p.code) || (p && p.name) || pid) + '_' + todayKey(),
    '项目时间线', heads, lines);
  toast('已导出 ' + lines.length + ' 条时间线记录');
}

/* ---- 知识库：故障案例 / 方案 / 运维手册，一条知识能追溯回项目、设备与原始问题 ---- */
const knowledgeById = id => (DATA.knowledge || []).find(k => k.id === id) || null;
function knowledgeOfProject(pid) {
  return (DATA.knowledge || []).filter(k => k.projectId === pid)
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}
/* 正文按轻量标记渲染：## 小标题、- 列表，其余按段落；全部先转义再拼 */
function knBodyHtml(body) {
  const raw = String(body || '');
  if (!raw.trim()) return '';
  // 正文本来就是 Markdown（沉淀问题结论时也是同一套语法），统一交给 MD 渲染
  if (typeof MD !== 'undefined' && MD && MD.render) return '<div class="md-body kn-md">' + MD.render(raw) + '</div>';
  return esc(raw).split('\n').map(line => {
    if (/^##\s+/.test(line)) return '<div class="kn-h">' + line.replace(/^##\s+/, '') + '</div>';
    if (/^-\s+/.test(line)) return '<div class="kn-li">· ' + line.replace(/^-\s+/, '') + '</div>';
    return line.trim() ? '<div class="kn-p">' + line + '</div>' : '<div class="kn-gap"></div>';
  }).join('');
}
function knowledgeCardHtml(k) {
  const cat = KNOWLEDGE_CAT[k.category] || KNOWLEDGE_CAT.case;
  const p = k.projectId ? projectById(k.projectId) : null;
  const a = k.assetId ? assetById(k.assetId) : null;
  const tags = (k.tags || []).slice(0, 6).map(t => '<span class="lic-chip">' + esc(t) + '</span>').join('');
  return '<div class="kn-card">' +
    '<div class="kn-card-top"><span class="tag ' + cat.cls + '">' + cat.label + '</span>' +
      '<span class="kn-date">' + fmtTime(k.updatedAt).split(' ')[0] + '</span></div>' +
    '<button class="kn-title" data-action="knowledge-open" data-id="' + esc(k.id) + '">' + esc(k.title) + '</button>' +
    '<div class="kn-sum">' + esc(k.summary || tlClip(k.body, 90) || '未填写摘要') + '</div>' +
    (tags ? '<div class="kn-tags">' + tags + '</div>' : '') +
    '<div class="kn-foot">' +
      (p ? entityChip('project', p.id, { short: true }) : '') +
      (a ? entityChip('asset', a.id, { short: true }) : '') +
      (k.source === 'issue' ? '<span class="tag tag-gray">问题沉淀</span>' : '') +
    '</div>' +
    '<div class="kn-acts">' +
      '<button class="link-btn" data-action="knowledge-open" data-id="' + esc(k.id) + '">查看</button>' +
      '<button class="link-btn" data-action="knowledge-edit" data-id="' + esc(k.id) + '">编辑</button>' +
      '<button class="icon-btn" data-action="knowledge-delete" data-id="' + esc(k.id) + '" title="删除">' + icon('trash') + '</button>' +
    '</div></div>';
}
function knowledgeBody() {
  const kw = state.knowledgeKeyword;
  const cats = [{ key: 'all', label: '全部' }].concat(Object.keys(KNOWLEDGE_CAT).map(k => ({ key: k, label: KNOWLEDGE_CAT[k].label })));
  const chips = '<div class="tl-filter">' + cats.map(c =>
    '<button class="chip chip-btn' + (state.knowledgeCat === c.key ? ' chip-on' : '') +
    '" data-action="knowledge-cat" data-value="' + c.key + '">' + c.label + '</button>').join('') + '</div>';
  const search = '<input id="knowledgeSearch" class="project-search" type="search" ' +
    'placeholder="搜索标题 / 摘要 / 正文 / 标签" value="' + esc(kw) + '">';
  const list = (DATA.knowledge || []).filter(k =>
    (state.knowledgeCat === 'all' || k.category === state.knowledgeCat) && HubLogic.knowledgeMatch(k, kw)
  ).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
  return '<div class="card panel"><div class="kn-toolbar">' + chips + search + '</div>' +
    (list.length ? '<div class="kn-grid">' + list.map(knowledgeCardHtml).join('') + '</div>'
      : emptyBox((DATA.knowledge || []).length ? '没有匹配的知识条目' : '知识库还是空的',
        '点右上角「新建知识」，把处理过程写清楚，下次遇到同类问题直接复用')) + '</div>';
}
function openKnowledgeModal(id) {
  const k = knowledgeById(id);
  if (!k) { toast('知识条目不存在'); return; }
  const cat = KNOWLEDGE_CAT[k.category] || KNOWLEDGE_CAT.case;
  const p = k.projectId ? projectById(k.projectId) : null;
  const a = k.assetId ? assetById(k.assetId) : null;
  const l = k.logId ? DATA.logs.find(x => x.id === k.logId) : null;
  const meta = infoGrid([
    ['分类', '<span class="tag ' + cat.cls + '">' + cat.label + '</span>'],
    ['更新时间', fmtTime(k.updatedAt)],
    ['关联项目', p ? entityChip('project', p.id) : ''],
    ['涉及设备', a ? entityChip('asset', a.id) : ''],
    ['关联工作安排', (k.planIds || []).length ? '<div class="link-row">' + k.planIds.map(id => entityChip('plan', id)).join('') + '</div>' : '<span class="muted">无</span>'],
    ['来源问题', l ? entityChip('log', l.id) : (k.source === 'issue' ? '<span class="muted">原始问题已删除</span>' : '<span class="muted">手工整理</span>')]
  ]);
  const tags = (k.tags || []).length
    ? '<div class="kn-tags" style="margin-top:2px">' + k.tags.map(t => '<span class="lic-chip">' + esc(t) + '</span>').join('') + '</div>' : '';
  const html = modalHead('知识 · ' + esc(k.title),
    cat.label + (k.source === 'issue' ? ' · 从问题沉淀' : ' · 手工整理') + ' · 更新于 ' + fmtTime(k.updatedAt)) +
    '<div class="modal-body">' + tags +
      '<div class="section-title">摘要</div>' +
      '<div class="kn-summary">' + (k.summary ? nl(k.summary) : '<span class="muted">未填写摘要</span>') + '</div>' +
      '<div class="section-title">正文</div>' +
      '<div class="kn-body">' + (k.body ? knBodyHtml(k.body) : '<span class="muted">还没有正文</span>') + '</div>' +
      '<div class="section-title">关联</div>' + meta +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="knowledge-edit" data-id="' + esc(k.id) + '">' + icon('edit') + '编辑</button>');
  openModal(html, true);
}
function knowledgeFormHtml(d, fromIssue) {
  d = d || {};
  return '<form id="formKnowledge"><input type="hidden" name="id" value="' + esc(d.id || '') + '">' +
    '<input type="hidden" name="logId" value="' + esc(d.logId || '') + '">' +
    '<input type="hidden" name="source" value="' + esc(d.source || 'manual') + '">' +
    (fromIssue ? '<input type="hidden" name="fromIssue" value="1">' : '') +
    '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label>标题 <span class="req">*</span></label>' +
        '<input name="title" required value="' + esc(d.title || '') + '" placeholder="一句话说清这条知识解决什么问题"></div>' +
      '<div class="field"><label>分类</label><select name="category">' + optionList(KNOWLEDGE_CAT, d.category || 'case') + '</select></div>' +
      '<div class="field"><label>标签（顿号 / 逗号分隔）</label>' +
        '<input name="tags" value="' + esc((d.tags || []).join('、')) + '" placeholder="HA、割接、会话同步"></div>' +
      '<div class="field"><label>关联项目</label><select name="projectId">' + projectOptions(d.projectId || '', true) + '</select></div>' +
      '<div class="field"><label>涉及设备</label><select name="assetId"' + ASSET_SEARCH_ATTRS + '>' + assetOptions(d.assetId || '', true, true) + '</select></div>' +
      '<div class="field full"><label>关联工作安排（可选，可多选）</label>' +
        '<details class="pick-wrap"' + ((d.planIds || []).length ? ' open' : '') + '><summary>选择工作安排' +
          '<span class="pick-sum-count">已关联 ' + (d.planIds || []).length + ' 条</span></summary>' +
          planPickListHtml(d.planIds || [], { name: 'planIds' }) + '</details></div>' +
      '<div class="field full"><label>摘要</label>' +
        '<input name="summary" value="' + esc(d.summary || '') + '" placeholder="一两句话说明适用场景，列表里直接展示"></div>' +
      '<div class="field full"><label>正文</label>' +
        '<textarea name="body" data-md data-md-project="' + esc(d.projectId || '') + '" data-md-kind="知识" data-md-title="' + esc((d.title || '').slice(0, 16)) + '" data-md-field="正文" style="min-height:220px" placeholder="## 现象&#10;...&#10;## 排查过程&#10;1. ...&#10;## 根因与处理&#10;...">' + esc(d.body || '') + '</textarea>' +
        '<div class="field-hint">用 ## 写小标题、- 写清单，查看时按段落排版</div></div>' +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('check') + (d.id ? '保存修改' : '保存知识') + '</button>') +
    '</form>';
}
function openKnowledgeForm(id, preset, above, fromIssue) {
  const k = id ? knowledgeById(id) : null;
  /* 新建时默认跟着当前筛选的分类走：在「运维手册」里点新建，不该又回到「故障案例」 */
  const catDefault = KNOWLEDGE_CAT[state.knowledgeCat] ? state.knowledgeCat : 'case';
  const d = k || preset || { title: '', category: catDefault, tags: [], summary: '', body: '', projectId: '', assetId: '', logId: '', source: 'manual' };
  const html = modalHead(k ? '编辑知识' : '新建知识',
    k ? '修改后会保留与项目、设备、原始问题的关联' : '把这次处理过程写清楚，下次遇到同类问题直接复用') +
    knowledgeFormHtml(d, fromIssue);
  if (above) openModalAbove(html, true); else openModal(html, true);
}
/* 问题 → 知识：自动带现象、跟进过程与结论，保存前还能改 */
function openKnowledgeFromLog(logId) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) { toast('问题不存在'); return; }
  const preset = HubLogic.knowledgeDraftFromLog(l);
  openKnowledgeForm(null, preset, true, true);
}
async function knowledgeDelete(id) {
  const k = knowledgeById(id);
  if (!k) return;
  if (!await askConfirm('删除知识「' + k.title + '」？\n删除后无法恢复，原始问题与设备不受影响。')) return;
  DATA.knowledge = (DATA.knowledge || []).filter(x => x.id !== id);
  save();
  if (state.view === 'knowledge') render();
  toast('已删除知识「' + k.title + '」');
}

/* ============ 外部支持单：交付后打原厂 400 报修 / 巡检 / 变更支持 ============ */
const dtLocalValue = ts => {
  const d = new Date(Number(ts) || Date.now());
  return toKey(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
};
const parseDtLocal = v => {
  const t = new Date(v).getTime();
  return isNaN(t) ? Date.now() : t;
};
function opsFilterOptions(map, allLabel, sel) {
  return '<option value="all"' + (sel === 'all' ? ' selected' : '') + '>' + allLabel + '</option>' +
    Object.keys(map).map(k => '<option value="' + k + '"' + (sel === k ? ' selected' : '') + '>' + map[k].label + '</option>').join('');
}
/* ---------- 问题跟进：看板 / 列表 / 外部支持单 / 归档 ---------- */
function issueBoardFiltered() {
  const kw = String(state.issueKeyword || '').trim().toLowerCase();
  return allIssues().filter(l => {
    if (state.issueProject !== 'all' && l.projectId !== state.issueProject) return false;
    if (state.issueStaleOnly && !isStale(l)) return false;
    if (!kw) return true;
    const p = projectById(l.projectId);
    const a = l.assetId ? assetById(l.assetId) : null;
    return [l.title, l.detail, l.solution, ownerLabel(l), p && p.name, p && p.code,
      a && a.sn, a && a.model, updatesOf(l).map(u => u.text + ' ' + u.next).join(' ')]
      .join(' ').toLowerCase().indexOf(kw) >= 0;
  });
}
function issueToolbarHtml(extra) {
  const projSel = '<select class="filter-select" data-issue-filter="issueProject">' +
    '<option value="all">全部项目</option>' +
    DATA.projects.map(p => '<option value="' + esc(p.id) + '"' + (state.issueProject === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
    '</select>';
  const search = '<input class="search-input" id="issueSearch" type="search" placeholder="搜索问题 / 最近进展 / 责任人" value="' + esc(state.issueKeyword) + '">';
  const stale = '<button class="btn btn-sm' + (state.issueStaleOnly ? ' btn-primary' : '') + '" data-action="issue-stale">久未跟进</button>';
  return (extra ? '<div class="filter-bar">' + extra + '</div>' : '') +
    '<div class="filter-bar">' + projSel + search + stale +
    '<button class="btn btn-sm" style="margin-left:auto" data-action="export-log-csv" data-kind="issue">' + icon('download') + '导出问题明细</button>' +
    '<button class="btn btn-sm btn-primary" data-action="new-log" data-kind="issue">' + icon('plus') + '新建问题</button></div>';
}
function issueCardHtml(l) {
  const p = projectById(l.projectId);
  const last = updatesOf(l).slice(-1)[0];
  const linked = (l.planIds || []).map(id => DATA.plans.find(x => x.id === id)).filter(Boolean).length;
  const dots = ['open', 'doing', 'waiting', 'resolved'].map(k =>
    '<button class="ik-dot ik-dot-' + k + (l.status === k ? ' on' : '') + '" data-action="issue-status" data-id="' + esc(l.id) +
      '" data-status="' + k + '" title="移到「' + LOG_STATUS[k].label + '」"></button>').join('');
  return '<div class="ik-card' + (isStale(l) ? ' ik-card-alert' : '') + '" draggable="true" data-issue-card="' + esc(l.id) + '">' +
    '<div class="ik-top">' +
      (p ? '<span class="ik-proj"><i class="dot" style="background:' + esc(p.color) + '"></i>' + esc(p.name) + '</span>'
        : '<span class="ik-proj muted">未关联项目</span>') +
      (isStale(l) ? '<span class="tag tag-red">久未跟进</span>' : '') + '</div>' +
    '<button class="ik-title" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
    nextActionHtml(l, { compact: true }) +
    (l.detail ? '<div class="ik-detail">' + leftoverRegDetailHtml(l, { clip: 120 }) + '</div>' : '') +
    (last && last.text ? '<div class="ik-last">最近：' + esc(tlClip(mdText(last.text), 90)) + '</div>' : '') +
    '<div class="ik-meta"><span>' + fmtCN(l.date) + '</span>' +
      (ownerLabel(l) ? '<span>' + esc(ownerLabel(l)) + '</span>' : '') +
      (linked ? '<span class="link-badge">' + icon('calendar') + '安排 ' + linked + '</span>' : '') +
      (l.assetId ? entityChip('asset', l.assetId, { short: true }) : '') + '</div>' +
    '<div class="ik-foot">' + followBadge(l) +
      (logOpen(l) ? '<button class="icon-btn" data-action="schedule-log" data-id="' + esc(l.id) + '" title="排到工作安排">' + icon('calendar') + '</button>' : '') +
      '<span class="ik-dots" title="点圆点直接改状态">' + dots + '</span></div></div>';
}
function issueBoardHtml(list) {
  return '<div class="ik-board">' + ['open', 'doing', 'waiting', 'resolved'].map(st => {
    const items = list.filter(l => l.status === st).sort((a, b) => lastFollowAt(a) - lastFollowAt(b));
    return '<div class="ik-col" data-drop-status="' + st + '">' +
      '<div class="ik-col-head"><span class="tag ' + LOG_STATUS[st].cls + '">' + LOG_STATUS[st].label + '</span><b>' + items.length + '</b></div>' +
      (items.length ? items.map(issueCardHtml).join('') : '<div class="ik-empty">暂无问题</div>') + '</div>';
  }).join('') + '</div>';
}
function issueBoardBody() {
  const list = issueBoardFiltered();
  const openN = list.filter(logOpen).length;
  const doingN = list.filter(l => l.status === 'doing').length;
  const waitingN = list.filter(l => l.status === 'waiting').length;
  const staleN = list.filter(isStale).length;
  const kpi = '<div class="stat-grid stat-grid-4">' +
    '<div class="stat-card"><div class="stat-top"><span>未解决问题</span><span class="stat-ico bg-red">' + icon('alert') + '</span></div>' +
      '<div class="stat-value">' + openN + '</div><div class="stat-foot">共 ' + list.length + ' 条 · 已解决 ' + (list.length - openN) + ' 条</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>处理中</span><span class="stat-ico bg-blue">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + doingN + '</div><div class="stat-foot">待确认 ' + waitingN + ' 条</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>久未跟进</span><span class="stat-ico ' + (staleN ? 'bg-red' : 'bg-green') + '">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + staleN + '</div><div class="stat-foot">超过 ' + STALE_DAYS + ' 天没有新进展</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>累计跟进</span><span class="stat-ico bg-green">' + icon('check') + '</span></div>' +
      '<div class="stat-value">' + list.reduce((n, l) => n + followCount(l), 0) + '</div><div class="stat-foot">每条问题都按时间留痕</div></div></div>';
  return kpi + issueToolbarHtml() + issueBoardHtml(list) +
    '<div class="hint-bar">拖动卡片到其他列，或点卡片右下角的圆点，就能改变问题状态并自动追加一条跟进流水。' +
      '超过 ' + STALE_DAYS + ' 天没有新进展会标红；解决后仍可重新打开继续跟进。外部支持单在「支持单」页签里，记录原厂工单号与处理进展。</div>';
}
function issueListBody() {
  const base = issueBoardFiltered();
  const f = state.issueFilter;
  const staleN = base.filter(isStale).length;
  const segs = [
    ['all', '全部 ' + base.length], ['open', '未解决 ' + base.filter(logOpen).length],
    ['doing', '处理中 ' + base.filter(l => l.status === 'doing').length],
    ['waiting', '待确认 ' + base.filter(l => l.status === 'waiting').length],
    ['stale', '久未跟进 ' + staleN], ['resolved', '已解决 ' + base.filter(l => l.status === 'resolved').length]
  ];
  const seg = '<div class="seg">' + segs.map(([k, label]) =>
    '<button class="' + (f === k ? 'active' : '') + '" data-action="filter" data-value="' + k + '">' + label + '</button>').join('') + '</div>';
  const filtered = base.filter(l => {
    if (f === 'open') return logOpen(l);
    if (f === 'stale') return isStale(l);
    if (f === 'resolved') return l.status === 'resolved';
    if (f === 'doing' || f === 'waiting') return l.status === f;
    return true;
  }).sort((a, b) => {
    const sa = logOpen(a) ? 0 : 1, sb = logOpen(b) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    return lastFollowAt(a) - lastFollowAt(b);
  });
  const rows = filtered.length ? filtered.map(l => {
    const p = projectById(l.projectId);
    const last = updatesOf(l).slice(-1)[0];
    return '<tr><td style="width:88px">' + fmtCN(l.date) + '</td>' +
      '<td><button class="issue-link" data-action="open-issue" data-id="' + esc(l.id) + '">' + esc(l.title) + '</button>' +
        (l.assetId ? entityChip('asset', l.assetId) : '') +
        ((l.planIds || []).length ? '<span class="link-badge" title="已关联 ' + l.planIds.length + ' 条工作安排">' + icon('calendar') + '安排 ' + l.planIds.length + '</span>' : '') +
      (l.detail ? '<div class="issue-detail">' + leftoverRegDetailHtml(l, { clip: 160 }) + '</div>' : '') +
      (last && last.text ? lastUpdateLine(last, esc(tlClip(mdText(last.text), 120))) : '') +
      (l.solution ? '<div class="solution-box">最终结论：' + esc(tlClip(mdText(l.solution), 120)) + '</div>' : '') + '</td>' +
      '<td style="width:150px">' + esc(p ? p.name : '未关联项目') + '</td>' +
      '<td style="width:82px">' + logStatusTag(l) + '</td>' +
      '<td style="width:136px"><div class="follow-cell">' + followBadge(l) +
        (ownerLabel(l) ? '<span class="cell-sub">责任人 ' + esc(ownerLabel(l)) + '</span>' : '') +
        (isStale(l) ? '<span class="tag tag-red">待催办</span>' : '') + '</div></td>' +
      '<td style="width:132px;white-space:nowrap">' +
        '<button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">跟进</button>' +
        (logOpen(l) ? '<button class="icon-btn" data-action="resolve-log" data-id="' + esc(l.id) + '" title="关闭并写结论">' + icon('check') + '</button>' : '') +
        /* 排期 / 编辑 / 删除 收进⋯，不让图标一排排地猜 */
        '<button class="icon-btn row-more-btn" data-action="row-more" data-id="' + esc(l.id) +
          '" title="更多：排到工作安排、编辑原始记录、删除">' + icon('more') + '</button></td></tr>';
  }).join('') : '<tr><td colspan="6">' + emptyBox('暂无符合条件的问题', '新建问题后会先进入「待处理」列') + '</td></tr>';
  return issueToolbarHtml(seg) +
    '<div class="card" style="overflow-x:auto"><table class="issue-table"><thead><tr>' +
      '<th>登记日期</th><th>问题 / 最近进展</th><th>关联项目</th><th>状态</th><th>跟进情况</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}
/* ============ 行内「更多」菜单 ============
 * 问题详情的底部原来挤着一排按钮，排期 / 编辑 / 删除这些次操作收进每一行的⋯里。
 * 点开就是带文字的菜单：列表上一步可达，不用猜图标含义。
 * 面板挂在 body 上做定位 —— 表格容器是 overflow:auto，放进单元格里会被裁掉。 */
let rowMoreEl = null, rowMoreBtn = null;
function closeRowMore() {
  if (rowMoreBtn) { rowMoreBtn.classList.remove('is-open'); rowMoreBtn = null; }
  if (!rowMoreEl) return;
  rowMoreEl.remove();
  rowMoreEl = null;
}
/* 一条记录能做什么，按类型和状态给：已解决的不再「排期」。
   工单报告 / 外部支持单 / 沉淀知识这三个产出型动作已从问题入口整体移除，
   要导出或沉淀就到对应页签（知识库、支持单、项目档案的报告）去做。 */
function rowMoreItems(l, opts) {
  const issue = isIssue(l);
  const out = [];
  if (l.status !== 'resolved') out.push({ act: 'schedule-log', ic: 'calendar', label: '排到工作安排', desc: '变成某天的一条安排' });
  if (!issue && l.status !== 'resolved') out.push({ act: 'convert-kind', ic: 'alert', label: '转为问题', desc: '进入问题跟进，按轮次留痕', extra: ' data-kind="issue"' });
  out.push({ act: 'edit-log', ic: 'edit', label: '编辑原始记录', desc: '' });
  out.push({ act: 'delete-log', ic: 'trash', label: '删除', desc: '', danger: true });
  /* 已摆在弹窗底部的那几颗不再进菜单，两处同时出现只会让人犹豫点哪个 */
  const skip = (opts && opts.skip) || [];
  return out.filter(it => skip.indexOf(it.act) < 0);
}
/* 问题 / 待办详情底部已经摆着的动作，⋯ 菜单里不再重复一遍 */
const MODAL_FOOT_ACTS = ['schedule-log', 'edit-log', 'reopen-log', 'resolve-log', 'delete-log'];
function openRowMore(btn, opts) {
  const id = btn.dataset.id || '';
  const l = DATA.logs.find(x => x.id === id);
  if (!l) { toast('这条记录已不存在'); return; }
  const same = !!rowMoreEl && rowMoreEl.dataset.for === id;
  closeRowMore();
  if (same) return;                       // 再点一次就是收起
  const k = LOG_KIND[l.kind] || LOG_KIND.issue;
  const el = document.createElement('div');
  el.className = 'row-more-menu';
  el.dataset.for = id;
  el.innerHTML =
    '<div class="row-more-head"><span class="tag ' + k.cls + '">' + k.label + '</span>' +
      '<span class="row-more-title">' + esc(tlClip(mdText(l.title), 24)) + '</span></div>' +
    rowMoreItems(l, opts).map(it =>
      '<button type="button" class="row-more-item' + (it.danger ? ' is-danger' : '') + '"' +
        ' data-action="' + it.act + '" data-id="' + esc(l.id) + '"' + (it.extra || '') + '>' +
        icon(it.ic) + '<span class="row-more-text">' + it.label +
        (it.desc ? '<em>' + it.desc + '</em>' : '') + '</span></button>').join('');
  document.body.appendChild(el);
  /* 贴住按钮：优先落在下方，下方放不下就翻到上方；右边界不许出屏 */
  const r = btn.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const gap = 6;
  let top = r.bottom + gap;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - gap);
  let left = r.right - w;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  el.style.top = Math.round(top) + 'px';
  el.style.left = Math.round(left) + 'px';
  rowMoreEl = el;
  rowMoreBtn = btn;
  btn.classList.add('is-open');
}

function opsBody() {
  const tab = state.opsTab;
  const issueN = openIssueOnly().length;
  const ticketAll = (DATA.tickets || []).length;
  const ticketOpen = (DATA.tickets || []).filter(t => t.status !== 'closed').length;
  const archiveN = DATA.logs.filter(l => isIssue(l) && l.status === 'resolved').length;
  const tabs = '<div class="tabs-bar">' +
    '<button class="tab ' + (tab === 'board' ? 'active' : '') + '" data-action="ops-tab" data-value="board">问题看板 <b>' + issueN + '</b></button>' +
    '<button class="tab ' + (tab === 'list' ? 'active' : '') + '" data-action="ops-tab" data-value="list">问题列表 <b>' + issueN + '</b></button>' +
    '<button class="tab ' + (tab === 'tickets' ? 'active' : '') + '" data-action="ops-tab" data-value="tickets">外部支持单 <b>' + ticketAll + '</b></button>' +
    '<button class="tab ' + (tab === 'archive' ? 'active' : '') + '" data-action="ops-tab" data-value="archive">问题归档 <b>' + archiveN + '</b></button></div>';
  const body = tab === 'tickets' ? ticketsBody() : tab === 'archive' ? archiveBody() : tab === 'list' ? issueListBody() : issueBoardBody();
  return tabs + body;
}
function ticketsBody() {
  const all = DATA.tickets || [];
  const month = todayKey().slice(0, 7);
  const st = OpsLogic.stats(all, month);
  const kpi = '<div class="stat-grid stat-grid-4">' +
    '<div class="stat-card"><div class="stat-top"><span>未关闭支持单</span><span class="stat-ico bg-blue">' + icon('clipboard') + '</span></div>' +
      '<div class="stat-value">' + st.open + '</div><div class="stat-foot">共 ' + st.total + ' 单 · 已关闭 ' + (st.total - st.open) + ' 单</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>待厂商回复</span><span class="stat-ico ' + (st.waiting ? 'bg-orange' : 'bg-green') + '">' + icon('clock') + '</span></div>' +
      '<div class="stat-value">' + st.waiting + '</div><div class="stat-foot">状态为「待厂商回复」的支持单</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>本月报单</span><span class="stat-ico bg-blue">' + icon('calendar') + '</span></div>' +
      '<div class="stat-value">' + st.monthNew + '</div><div class="stat-foot">本月关闭 ' + st.monthClosed + ' 单</div></div>' +
    '<div class="stat-card"><div class="stat-top"><span>平均关闭时长</span><span class="stat-ico bg-green">' + icon('check') + '</span></div>' +
      '<div class="stat-value">' + (st.avgClose ? st.avgClose + ' 天' : '—') + '</div><div class="stat-foot">按本月已关闭支持单计算</div></div></div>';
  const kw = String(state.opsKeyword || '').trim().toLowerCase();
  const list = all.filter(t => {
    if (state.opsType !== 'all' && t.type !== state.opsType) return false;
    if (state.opsStatus === 'waiting') {
      if (t.status !== 'waiting') return false;
    } else if (state.opsStatus === 'unclosed') {
      if (t.status === 'closed') return false;
    } else if (state.opsStatus !== 'all' && t.status !== state.opsStatus) return false;
    if (state.opsProject !== 'all' && t.projectId !== state.opsProject) return false;
    if (!kw) return true;
    const p = projectById(t.projectId) || {};
    const a = assetById(t.assetId) || {};
    return [t.no, t.vendor, t.contact, t.chatName, t.title, mdText(t.detail), mdText(t.resolution), p.name, p.code, a.sn, a.model]
      .join(' ').toLowerCase().indexOf(kw) >= 0;
  }).sort((a, b) => ((a.status === 'closed') - (b.status === 'closed')) || (b.openedAt - a.openedAt));
  const rows = list.map(t => {
    const stTag = TICKET_STATUS[t.status] || TICKET_STATUS.open;
    const p = projectById(t.projectId);
    const a = assetById(t.assetId);
    const vendor = String(t.vendor || '').trim();
    const contact = String(t.contact || '').trim();
    return '<tr class="ops-row" data-action="open-ticket" data-id="' + esc(t.id) + '">' +
      '<td class="ops-no">' + (t.no ? '<span class="ops-no-hl">#' + esc(t.no) + '</span>' : '<span class="muted">未编号</span>') + '</td>' +
      '<td>' + (t.chatName ? esc(t.chatName) : '<span class="muted">未填写</span>') + '</td>' +
      '<td>' + (vendor ? esc(vendor) : '<span class="muted">未填厂商</span>') +
        (contact ? '<div class="cell-sub">' + esc(contact) + '</div>' : '') + '</td>' +
      '<td class="ops-title">' + esc(t.title) + '</td>' +
      '<td>' + (p ? esc(p.name) : '<span class="muted">未关联项目</span>') +
        (a ? '<div class="cell-sub">设备 · ' + esc([a.sn, a.model].filter(Boolean).join(' · ') || '未命名设备') + '</div>'
           : '<div class="cell-sub muted">未关联设备</div>') + '</td>' +
      '<td><span class="tag ' + stTag.cls + '">' + stTag.label + '</span></td>' +
      '<td class="wk-mono">' + fmtTime(t.openedAt) + '</td>' +
      '<td><button class="btn btn-sm" data-action="open-ticket" data-id="' + esc(t.id) + '">打开</button></td></tr>';
  }).join('');
  const table = list.length
    ? '<div style="overflow-x:auto"><table class="issue-table ops-table"><thead><tr>' +
        '<th>外部单号</th><th>群聊名称</th><th>厂商 / 对接人</th><th>标题</th><th>项目 / 设备</th><th>状态</th><th>报单时间</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>'
    : '<div class="empty"><b>' + (all.length ? '没有匹配的支持单' : '还没有外部支持单') + '</b>' +
        (all.length ? '换个筛选条件或关键词试试' : '打原厂 400 报修、巡检支持与变更支持都可以从这里登记，填上厂商工单号就能和原厂对账。') +
        (all.length ? '' : '<div class="ops-empty-act"><button class="btn btn-primary" data-action="new-ticket">' + icon('plus') + '新建第一张支持单</button></div>') + '</div>';
  const toolbar = '<div class="card panel"><div class="ops-toolbar">' +
    '<input id="opsSearch" class="project-search" type="search" placeholder="搜索工单号 / 厂商 / 标题 / 设备" value="' + esc(state.opsKeyword) + '">' +
    '<select class="filter-select" data-ops-filter="opsType">' + opsFilterOptions(TICKET_TYPE, '全部类型', state.opsType) + '</select>' +
    '<select class="filter-select" data-ops-filter="opsStatus">' +
      '<option value="all"' + (state.opsStatus === 'all' ? ' selected' : '') + '>全部状态</option>' +
      '<option value="unclosed"' + (state.opsStatus === 'unclosed' ? ' selected' : '') + '>未关闭</option>' +
      '<option value="waiting"' + (state.opsStatus === 'waiting' ? ' selected' : '') + '>待厂商回复</option>' +
      Object.keys(TICKET_STATUS).map(k => '<option value="' + k + '"' + (state.opsStatus === k ? ' selected' : '') + '>' + TICKET_STATUS[k].label + '</option>').join('') +
    '</select>' +
    '<select class="filter-select" data-ops-filter="opsProject"><option value="all"' + (state.opsProject === 'all' ? ' selected' : '') + '>全部项目</option>' +
      DATA.projects.map(p => '<option value="' + esc(p.id) + '"' + (state.opsProject === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
    '</select></div>' + table +
    '<div class="hint-bar">外部支持单与问题同页但口径不同：问题看「多久没新进展」，支持单看厂商工单号与处理进度。' +
    '打原厂 400 报修、巡检支持与变更支持都在这里登记，点任意一行打开详情，跟进与关闭都会留下时间记录。</div></div>';
  return kpi + toolbar;
}
/* 支持单里的多对接人行：姓名与电话分开存，旧的单行 contact 由 normalize 自动转成第一行 */
function ticketContactRowsHtml(list) {
  const rows = (Array.isArray(list) && list.length ? list : [{ name: '', phone: '' }]);
  return rows.map(x => '<div class="ticket-contact-row">' +
    '<input class="tc-name" value="' + esc(x && x.name || '') + '" placeholder="姓名 / 角色，如 李工">' +
    '<input class="tc-phone" value="' + esc(x && x.phone || '') + '" placeholder="电话 / 联系方式">' +
    '<button type="button" class="icon-btn" data-action="ticket-contact-del" title="移除这位对接人">' + icon('trash') + '</button>' +
    '</div>').join('');
}
function openTicketModal(id, opts) {
  const o = opts || {};
  if (!DATA.projects.length) { toast('请先创建项目档案，外部支持单需要挂在项目下'); openProjectModal(); return; }
  const t = id ? ticketById(id) : null;
  const d = t || Object.assign({
    /* 新建支持单一律不预选项目；由 o.prefill 带项目过来时是明确的上下文 */
    projectId: '', assetId: '', type: 'fault', status: 'open',
    no: '', vendor: '绿盟', contact: '', contacts: [], chatName: '',
    title: '', detail: '', resolution: '', openedAt: Date.now()
  }, o.prefill || {}, { logId: o.logId || '', source: o.logId ? 'issue' : 'manual' });
  const html = modalHead(t ? '编辑外部支持单' : '新建外部支持单',
    '填上原厂工单号与对接人，巡检、报修与变更都按同一张单跟进') +
    '<form id="formTicket"><input type="hidden" name="id" value="' + esc(t ? t.id : '') + '">' +
      '<input type="hidden" name="logId" value="' + esc(d.logId || '') + '">' +
      '<input type="hidden" name="source" value="' + esc(d.source || 'manual') + '">' +
      '<div class="modal-body"><div class="form-grid">' +
        '<div class="field full"><label>标题 <span class="req">*</span></label>' +
          '<input name="title" required value="' + esc(d.title) + '" placeholder="例如：割接后首周安全设备巡检"></div>' +
        '<div class="field"><label>类型</label><select name="type">' + optionList(TICKET_TYPE, d.type) + '</select></div>' +
        '<div class="field"><label>状态</label><select name="status">' + optionList(TICKET_STATUS, d.status) + '</select></div>' +
        '<div class="field"><label>厂商</label><input name="vendor" value="' + esc(d.vendor || '') + '" placeholder="例如：绿盟 / H3C / 奇安信"></div>' +
        '<div class="field"><label>群聊名称</label><input name="chatName" value="' + esc(d.chatName || '') + '" placeholder="例如：XX 项目原厂支持群"></div>' +
        '<div class="field"><label>原厂工单号</label><input name="no" value="' + esc(d.no || '') + '" placeholder="400 报单后返回的工单号"></div>' +
        '<div class="field"><label>报单时间</label><input type="datetime-local" name="openedAt" value="' + dtLocalValue(d.openedAt) + '"></div>' +
        '<div class="field"><label>所属项目 <span class="req">*</span></label><select name="projectId">' + projectOptions(d.projectId, true, '— 请选择所属项目 —') + '</select></div>' +
        '<div class="field"><label>关联设备</label>' +
          '<select name="assetId"' + ASSET_SEARCH_ATTRS + '>' + assetOptions(d.assetId, true, true) + '</select></div>' +
        '<div class="field full"><label>对接人 / 电话 <span class="wecom-sub">可添加多位，姓名与电话分开记</span></label>' +
          '<div class="ticket-contacts" id="ticketContacts">' + ticketContactRowsHtml(ticketContactsOf(d.contact, d.contacts)) + '</div>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="ticket-contact-add">' + icon('plus') + ' 添加对接人</button></div>' +
        '<div class="field full"><label>问题描述</label>' +
          '<textarea name="detail" data-md data-md-project="' + esc(d.projectId || '') + '" data-md-kind="外部支持单" data-md-title="' + esc((d.title || '').slice(0, 16)) + '" data-md-field="问题描述" placeholder="现象、影响范围、客户诉求与已做过的初步判断">' + esc(d.detail) + '</textarea></div>' +
        '<div class="field full"><label>处理结论</label>' +
          '<textarea name="resolution" data-md data-md-project="' + esc(d.projectId || '') + '" data-md-kind="外部支持单" data-md-title="' + esc((d.title || '').slice(0, 16)) + '" data-md-field="处理结论" placeholder="原厂给出的根因与最终处理方式，支持 Markdown 与截图">' + esc(d.resolution) + '</textarea></div>' +
      '</div></div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">' + icon('check') + (t ? '保存修改' : '创建支持单') + '</button>',
        t ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-ticket" data-id="' + esc(t.id) + '">' + icon('trash') + '删除</button>' : '') +
    '</form>';
  if (o.above) openModalAbove(html, true); else openModal(html, true);
  const f = document.getElementById('formTicket');
  if (!f) return;
  if (t && o.returnDetail) f.dataset.returnDetail = '1';
}
/* 从问题一键开单：预填项目/设备/标题/描述，并把来源问题挂上（logId） */
function openTicketFromLog(logId) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) { toast('问题不存在'); return; }
  const prefill = { title: l.title || '', detail: l.detail || '' };
  if (l.projectId && projectById(l.projectId)) prefill.projectId = l.projectId;
  if (l.assetId && assetById(l.assetId)) prefill.assetId = l.assetId;
  openTicketModal(null, { logId: l.id, prefill: prefill });
}
function pushTicketUpdate(t, text, status) {
  if (!t || !text) return null;
  const at = Date.now();
  t.updates = t.updates || [];
  t.updates.push({ id: uid(), at, status: status || '', text: text, by: '' });
  if (status && TICKET_STATUS[status]) {
    const wasClosed = t.status === 'closed';
    t.status = status;
    if (status === 'closed') t.closedAt = at;
    else if (wasClosed) t.closedAt = 0;
  }
  t.updatedAt = at;
  return at;
}
function openTicketDetail(id, opts) {
  const t = ticketById(id);
  if (!t) { toast('外部支持单不存在'); return; }
  const o = opts || {};
  const p = projectById(t.projectId);
  const a = assetById(t.assetId);
  const ty = TICKET_TYPE[t.type] || TICKET_TYPE.fault;
  const st = TICKET_STATUS[t.status] || TICKET_STATUS.open;
  const closedMs = OpsLogic.closeMs(t);
  const meta = infoGrid([
    ['所属项目', p ? entityChip('project', p.id) : ''],
    ['关联设备', a ? entityChip('asset', a.id) : ''],
    ['来源问题', t.logId ? (entityChip('log', t.logId) || '<span class="muted">原始问题已删除</span>') : '<span class="muted">手工登记</span>'],
    ['厂商', esc(t.vendor || '')],
    ['群聊名称', esc(t.chatName || '') || '<span class="muted">未填写</span>'],
    ['对接人 / 电话', (t.contacts && t.contacts.length
      ? t.contacts.map(x => esc([x.name, x.phone].filter(Boolean).join(' · '))).join('<br>')
      : esc(t.contact || '')) || '<span class="muted">未填写</span>'],
    ['原厂工单号', t.no ? '<span class="ops-no-hl">#' + esc(t.no) + '</span>' : '<span class="muted">未填写</span>'],
    ['报单时间', esc(fmtTime(t.openedAt))],
    ['关闭时间', t.closedAt ? esc(fmtTime(t.closedAt)) : '<span class="muted">未关闭</span>'],
    ['处理时长', closedMs ? esc(OpsLogic.duration(closedMs)) : '<span class="muted">未关闭</span>']
  ]);
  const ups = (t.updates || []).slice().sort((x, y) => y.at - x.at);
  const upList = ups.length ? '<div class="ticket-updates">' + ups.map(u => {
    const us = TICKET_STATUS[u.status] || null;
    return '<div class="ticket-up"><div class="ticket-up-top"><span class="wk-mono">' + fmtTime(u.at) + '</span>' +
      (us ? '<span class="tag ' + us.cls + '">' + us.label + '</span>' : '') +
      (u.by ? '<span class="muted">' + esc(u.by) + '</span>' : '') + '</div>' +
      '<div class="ticket-up-text">' + mdHtml(u.text) + '</div></div>';
  }).join('') + '</div>' : '<div class="muted" style="padding:6px 0">还没有跟进记录</div>';
  const addForm = t.status === 'closed' ? '' :
    '<form id="formTicketUpdate" class="ticket-up-form"><input type="hidden" name="id" value="' + esc(t.id) + '">' +
      '<textarea name="text" data-md data-md-project="' + esc(t.projectId || '') + '" data-md-kind="外部支持单" data-md-title="' + esc((t.title || t.no || '').slice(0, 16)) + '" data-md-field="跟进记录" required placeholder="记录与原厂沟通的进展、原厂答复或下一步；支持 Markdown 与粘贴截图"></textarea>' +
      '<div class="ticket-up-side"><select name="status">' + optionList(TICKET_STATUS, t.status) + '</select>' +
      '<button type="submit" class="btn btn-primary">记录跟进</button></div></form>';
  const html = modalHead('外部支持单 · ' + esc(t.no || '未编号'), esc(t.title)) +
    '<div class="modal-body">' +
      '<div class="ticket-tags"><span class="tag ' + ty.cls + '">' + ty.label + '</span>' +
        '<span class="tag ' + st.cls + '">' + st.label + '</span></div>' +
      meta +
      '<div class="section-title">问题描述</div>' +
      '<div class="issue-detail">' + (t.detail ? mdHtml(t.detail) : '<span class="muted">未填写问题描述</span>') + '</div>' +
      /* 处理结论只在关闭工单时写：未关闭的详情不出现这一块，点「关闭支持单」才弹框填；
         已关闭的详情继续用只读块展示归档的结论。 */
      (t.status === 'closed'
        ? '<div class="section-title">处理结论</div>' +
          '<div class="solution-box">' + (t.resolution ? mdHtml(t.resolution) : '<span class="muted">未填写处理结论</span>') + '</div>'
        : '') +
      '<div class="section-title">跟进记录（' + ups.length + '）</div>' + upList + addForm +
    '</div>' +
    modalFoot(
      '<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      (t.status === 'closed'
        ? '<button type="button" class="btn" data-action="ticket-reopen" data-id="' + esc(t.id) + '">重新打开</button>'
        : '<button type="button" class="btn btn-primary" data-action="ticket-close" data-id="' + esc(t.id) + '">关闭支持单</button>') +
      '<button type="button" class="btn" data-action="edit-ticket" data-id="' + esc(t.id) + '">' + icon('edit') + '编辑</button>',
      '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-ticket" data-id="' + esc(t.id) + '">' + icon('trash') + '删除</button>');
  if (o.above) openModalAbove(html, true); else openModal(html, true);
}
/* 关闭支持单：处理结论只在这一步出现。叠一层弹窗填写，写进 t.resolution 再置为已关闭。 */
function openCloseTicketModal(id) {
  const t = ticketById(id);
  if (!t) return;
  const nowSt = TICKET_STATUS[t.status] || TICKET_STATUS.open;
  const html = modalHead('关闭支持单 · ' + esc(t.no || '未编号'), '写下这次的处理结论，关闭后归档到详情') +
    '<form id="formTicketClose"><input type="hidden" name="id" value="' + esc(t.id) + '">' +
      '<div class="modal-body">' +
        /* 把状态变化写明白：关闭不是只加一条跟进记录，支持单状态会一并置为「已关闭」，
           列表、未关闭统计与月报都按这个状态算 */
        '<div class="field full" style="margin-bottom:14px"><label>状态</label>' +
          '<div class="ticket-close-state">' +
            '<span class="tag ' + nowSt.cls + '">' + nowSt.label + '</span>' +
            '<span class="tcs-arrow" aria-hidden="true">→</span>' +
            '<span class="tag tag-green">已关闭</span>' +
          '</div>' +
          '<div class="field-hint">确认关闭后状态自动改成「已关闭」，并写入一条跟进记录；列表与「未关闭支持单」统计立即同步。</div></div>' +
        '<div class="field full"><label>处理结论</label>' +
          '<textarea name="resolution" data-md data-md-project="' + esc(t.projectId || '') +
            '" data-md-kind="外部支持单" data-md-title="' + esc((t.title || t.no || '').slice(0, 16)) +
            '" data-md-field="处理结论" placeholder="原厂给出的根因与最终处理方式，支持 Markdown 与截图">' + esc(t.resolution || '') + '</textarea>' +
          '<div class="field-hint">选填。关闭后这张单归档，结论可在详情里查看，月报也会引用。</div></div>' +
      '</div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">' + icon('check') + '确认关闭</button>') +
    '</form>';
  openModalAbove(html, true);
}
function doCloseTicket(id, resolution) {
  const t = ticketById(id);
  if (!t) return;
  const res = String(resolution || '').trim();
  if (res) t.resolution = res;
  pushTicketUpdate(t, '关闭支持单' + (res ? '：' + tlClip(res, 40) : ''), 'closed');
  /* 先 render 再开详情：详情是弹窗，底层列表不会自己重画。
     以前只 save() + openTicketDetail()，关掉弹窗后列表还挂着「处理中」，
     连着关几张就出现「都关了却全显示处理中」的假象。 */
  save(); render(); openTicketDetail(id);
  toast('支持单已关闭');
}
function reopenTicket(id) {
  const t = ticketById(id);
  if (!t) return;
  pushTicketUpdate(t, '重新打开支持单', 'doing');
  t.closedAt = 0;
  save(); render(); openTicketDetail(id);
  toast('支持单已重新打开');
}
async function deleteTicket(id) {
  const t = ticketById(id);
  if (!t) return;
  if (!await askConfirm('删除外部支持单 #' + (t.no || '') + '「' + t.title + '」？\n跟进记录会一并删除，且无法恢复。')) return;
  DATA.tickets = (DATA.tickets || []).filter(x => x.id !== id);
  DATA.plans.forEach(p => {
    if ((p.ticketIds || []).indexOf(id) >= 0) p.ticketIds = p.ticketIds.filter(x => x !== id);
  });
  modalFrames = [];
  closeModal(); commit('外部支持单已删除');
}
function opsTicketsInMonth(month, projectId) {
  return (DATA.tickets || []).filter(t => !projectId || projectId === 'all' || t.projectId === projectId)
    .filter(t => OpsLogic.monthKey(t.openedAt) === month || (t.closedAt && OpsLogic.monthKey(t.closedAt) === month));
}
function opsReportCtx(month, projectId) {
  const scope = (DATA.tickets || []).filter(t => !projectId || projectId === 'all' || t.projectId === projectId);
  const tickets = opsTicketsInMonth(month, projectId).map(t => {
    const p = projectById(t.projectId);
    const a = assetById(t.assetId);
    return {
      no: '#' + (t.no || '未编号'), typeKey: t.type,
      type: (TICKET_TYPE[t.type] || TICKET_TYPE.fault).label,
      vendor: t.vendor || '未填厂商',
      contact: t.contact || '',
      chatName: t.chatName || '',
      title: t.title,
      project: p ? p.name : '未关联项目',
      asset: a ? (a.sn || a.model || '') : '',
      statusKey: t.status,
      status: (TICKET_STATUS[t.status] || TICKET_STATUS.open).label,
      openedAt: Number(t.openedAt) || 0,
      openedText: fmtTime(t.openedAt),
      closedText: t.closedAt ? fmtTime(t.closedAt) : '',
      resolution: t.resolution || ''
    };
  });
  return {
    month: month, tickets: tickets,
    stats: OpsLogic.stats(scope, month),
    generatedText: fmtTime(Date.now()),
    owner: projectId && projectId !== 'all' ? ((projectById(projectId) || {}).name || '') : ''
  };
}
function openOpsReport(month, projectId) {
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : state.opsMonth;
  state.opsMonth = m;
  const pid = projectId || state.opsProject;
  const ctx = opsReportCtx(m, pid);
  const md = OpsLogic.serviceReport(ctx);
  const file = '外部支持月报_' + m + (pid && pid !== 'all' ? '_' + ((projectById(pid) || {}).name || '') : '');
  reportDocSet(md, file, '外部支持月报 · ' + m);
  const toolbar = '<div class="rpt-tools">' +
      '<input type="month" id="opsReportMonth" class="rpt-month" value="' + esc(m) + '">' +
      '<span class="field-hint">范围：' + esc(pid && pid !== 'all' ? ((projectById(pid) || {}).name || '已删除项目') : '全部项目') + '</span>' +
    '</div>';
  const html = modalHead('外部支持月报', '按支持单选定的月份与服务范围汇总；换月份会按当前数据重新生成') +
    reportBodyHtml(toolbar) + modalFoot(reportFootHtml());
  openModal(html, 'xl');
  mountReportDoc();
}

function infoGrid(pairs) {
  return '<div class="info-grid">' + pairs.map(([k, v]) =>
    '<div class="info-item"><span class="info-label">' + esc(k) + '</span><span class="info-value">' +
    (v || '<span class="muted">未填写</span>') + '</span></div>').join('') + '</div>';
}

/* 五步时间轴：到货 → 上架 → 上线 → 验收 → 维保 */
function stageFlowHtml(a) {
  const st = stageOf(a);
  const idx = STAGE_FLOW.indexOf(st);
  const stopped = st === 'stopped';
  const steps = [
    { name: '到货', date: a.arrivedAt },
    { name: '上架', date: a.mountedAt },
    { name: '上线', date: a.liveAt },
    { name: '验收', date: a.acceptedAt },
    { name: '维保', date: a.warrantyEnd }
  ];
  const al = stageAlert(a);
  const sv = svcState(a);
  let html = '<div class="stage-flow">';
  steps.forEach((sp, i) => {
    const done = stopped || idx > i;
    const cur = !stopped && idx === i;
    let sub = done ? (sp.date ? fmtDateShort(sp.date) : '—') : '—';
    if (cur) sub = i === 4 ? (sv.key === 'over' ? '超保 ' + sv.days + ' 天' : '还剩 ' + (sv.days || 0) + ' 天') : '已 ' + al.days + ' 天';
    const tone = cur && (al.level === 'over' || al.level === 'warn') ? ' warn' : '';
    html += '<div class="stage-node' + (done ? ' done' : '') + (cur ? ' cur' + tone : '') + '">' +
      '<i></i><b>' + sp.name + '</b><span>' + esc(sub) + '</span></div>';
    if (i < steps.length - 1) html += '<div class="stage-line' + (stopped || idx > i ? ' done' : '') + '"></div>';
  });
  html += '</div>';

  const step = stageStep(a);
  let bar = '<div class="stage-actions">';
  if (step) {
    bar += '<button class="btn btn-sm btn-primary" data-action="stage-advance" data-id="' + esc(a.id) + '">' +
      icon('check') + step.label + '</button>' +
      '<span class="stage-hint">推进到「' + step.next + '」，会记录今天的日期，并开始计算下一阶段的停留天数</span>';
  } else if (stopped) {
    bar += '<button class="btn btn-sm" data-action="stage-resume" data-id="' + esc(a.id) + '">恢复关注</button>' +
      '<span class="stage-hint">停用于 ' + esc(a.stoppedAt || '—') + '，原因：' + esc(STOP_REASON[a.stopReason] || '未填') + '，已退出提醒，台账仍保留</span>';
  } else {
    bar += '<span class="stage-hint">已进入维保，' + (sv.key === 'over' ? '已超保 ' + sv.days + ' 天，建议决定续保或停用' : '下次动作在到期前后处理') + '</span>';
  }
  if (!stopped) {
    bar += '<button class="btn btn-sm btn-ghost" style="margin-left:auto" data-action="stage-stop" data-id="' + esc(a.id) + '">停用 / 报废</button>';
  }
  bar += '</div>';
  return html + bar;
}
/* 阶段履历：每次推进一行 */
function stageLogHtml(a) {
  const list = (a.stageLog || []).slice().reverse();
  if (!list.length) return '<div class="ref-empty">还没有推进记录。标记到货、上架、上线、验收都会记在这里。</div>';
  return '<div class="ev-list">' + list.map(x => {
    const to = ASSET_STAGE[x.to] || {};
    const from = ASSET_STAGE[x.from] || {};
    return '<div class="ev-row"><span class="ev-dot ev-asset"></span>' +
      '<span class="ev-time">' + esc(x.date || fmtTime(x.at)) + '</span>' +
      '<span class="ev-text">' + esc((from.label || x.from || '—') + ' → ' + (to.label || x.to)) +
      (x.note ? ' <span class="muted">· ' + esc(x.note) + '</span>' : '') + '</span></div>';
  }).join('') + '</div>';
}

/* ---- 详情抽屉：硬件设备 ---- */
function openAssetDetail(id) {
  const a = assetById(id);
  if (!a) { toast('设备不存在'); return; }
  const r = refsOf('asset', id);
  const licList = assetLicList(a);
  const al = stageAlert(a);
  const sv = svcState(a);
  const infoBase = infoGrid([
    ['序列号 SN', '<span class="mono sn-strong">' + esc(a.sn || '未登记') + '</span>' +
      (a.sn ? '' : ' <span class="tag tag-red">缺 SN</span>')],
    ['设备HASH', a.hash ? '<span class="mono">' + esc(a.hash) + '</span>' : '<span class="muted">未登记</span>'],
    ['设备型号', a.model ? esc(a.model) : '<span class="muted">未填写（选填）</span>'],
    ['关联项目', r.project ? entityChip('project', r.project.id) : ''],
    ['资产编号', esc(a.assetNo || '')],
    ['类别 / 品牌', esc([a.category, a.brand].filter(Boolean).join(' · '))],
    ['安装位置', esc(a.location || '')],
    ['IP / 网络标识', '<span class="mono">' + esc(a.ip || '') + '</span>'],
    ['固件 / 系统', esc(a.firmware || '')],
    ['软件版本', a.swVersion ? '<span class="mono">' + esc(a.swVersion) + '</span>' : ''],
    ['特征库 / 规则库版本', a.sigVersion ? '<span class="mono">' + esc(a.sigVersion) + '</span>' : ''],
    ['授权类型', esc(a.licType || '')],
    ['数量', a.quantity ? esc(String(a.quantity)) : ''],
    ['责任人', r.people.length ? entityChip('person', r.people[0].id) : '']
  ]);
  const infoWarranty = infoGrid([
    ['维保开始', esc(a.warrantyStart || '')],
    ['维保服务等级', esc(a.svcLevel || '')],
    ['验收单号', esc(a.acceptNo || '')],
    ['维保期', (a.warrantyStart || a.acceptedAt || a.warrantyEnd)
      ? (esc(a.warrantyStart || a.acceptedAt || '起算日未填') + ' → ' + esc(a.warrantyEnd || '未生成') +
         (sv.key === 'over' ? ' <span class="tag tag-red">超保 ' + sv.days + ' 天</span>' : '') +
         (sv.key === 'soon' ? ' <span class="tag tag-orange">还剩 ' + sv.days + ' 天</span>' : ''))
      : '<span class="muted">填「维保开始 / 维保到期」后自动跟维保状态</span>']
  ]);
  const logRows = r.logs.map(l => refRow('log', l.id, (LOG_KIND[l.kind] || {}).label + ' · ' +
    (LOG_STATUS[l.status] || {}).label)).join('');
  const acctRows = r.accounts.map(c => refRow('account', c.id, (ACCOUNT_STATUS[c.status] || {}).label ||
    '')).join('');
  const sub = (ASSET_STAGE[stageOf(a)] || {}).label +
    (stageOf(a) !== 'warranty' && stageOf(a) !== 'stopped' ? ' · 已 ' + al.days + ' 天' : '') +
    (isStopped(a) ? ' · 不参与提醒' : '') + (a.model ? ' · ' + a.model : '');
  const html = modalHead('设备 · ' + esc(a.sn || a.model || '未命名设备'), sub) +
    '<div class="modal-body">' + stageFlowHtml(a) +
      '<div class="section-title">基本信息</div>' + infoBase +
      (a.note ? '<div class="info-note" style="margin-top:10px"><b>备注：</b>' + nl(a.note) + '</div>' : '') +
      '<div class="section-title">维保与验收</div>' + infoWarranty +
      '<div id="svcRangeHint" class="svc-hint-box">' + svcRangeHintHtml(null, a) + '</div>' +
      '<div class="section-title">关联记录</div>' +
      '<div class="ref-grid">' +
        refPanel('相关问题 / 待办', r.logs.length, logRows, '这台设备还没有挂过问题，登记问题时可选择它') +
        refPanel('关联账号', r.accounts.length, acctRows, '没有账号跑在这台设备上') +
      '</div>' +
      '<div class="section-title">License / 授权文件 <span class="section-count" id="licCount">' + licList.length + '</span></div>' +
      '<div id="custNameHint" class="svc-hint-box">' + custNameHintHtml(null, a) + '</div>' +
      '<div id="licCustomerZone" data-asset-id="' + esc(a.id) + '">' + licCustomerAlertOfAsset(a) + '</div>' +
      '<div class="lic-box" id="licBox" data-asset-id="' + esc(a.id) + '">' + licListHtml(a) + '</div>' +
      '<div id="licRejectZone">' + licRejectHtml() + '</div>' +
      '<div class="lic-bar">' +
        '<label class="lic-upload">' + icon('upload') + '上传 License<input type="file" multiple data-lic-upload accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.cer,.crt,.pem,.key,.pfx,.p12,.lic,.txt,.xml,.doc,.docx,.xls,.xlsx,.zip,.rar,.7z" hidden></label>' +
        '<span class="lic-hint">单个不超过 ' + fmtBytes(LIC_MAX_BYTES) + '；可传多份，以生效日最新的为准。后续证书按 SN↔SN、HASH↔HASH 核对，任一不一致就不入库；解析不出来的文件也会保留，生效 / 到期日手动填写；原文件按当前存储模式保存（服务端或本机），.sqlite 导出只含清单</span>' +
      '</div>' +
      '<div class="section-title">交付物 / 附件 <span class="section-count" data-att-count-type="asset" data-att-count-id="' + esc(a.id) + '">' + attachmentsOf('asset', a.id).length + '</span></div>' +
      attBoxHtml('asset', a.id) +
      '<div class="section-title">阶段履历</div>' + stageLogHtml(a) +
      '<div class="section-title">关联动态</div>' + eventTimelineHtml('asset', a.id, 6) +
      '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="edit-asset" data-id="' + esc(a.id) + '">' + icon('edit') + '编辑设备</button>',
      '<button type="button" class="btn btn-ghost" style="margin-right:auto" data-action="goto" data-view="assets" data-project="' + esc(a.projectId || '') + '">查看该项目全部资产</button>');
  openModal(html, 'xl');
}

/* ---- 详情抽屉：系统账号 ---- */
function openAccountDetail(id) {
  const c = accountById(id);
  if (!c) { toast('账号不存在'); return; }
  const r = refsOf('account', id);
  const info = infoGrid([
    ['关联项目', r.project ? entityChip('project', r.project.id) : ''],
    ['关联设备', r.assets.length ? entityChip('asset', r.assets[0].id) : ''],
    ['平台 / 系统', esc(c.platform || '')],
    ['账号类型', esc(c.accountType || '')],
    ['用户名', '<span class="mono">' + esc(c.username || '') + '</span>'],
    ['凭据', credValHtml(c, true)],
    ['权限', esc(c.role || '')],
    ['有效期至', esc(c.expireDate || '长期')],
    ['责任人', r.people.length ? entityChip('person', r.people[0].id) : ''],
    ['访问地址', c.url ? '<span class="mono">' + esc(c.url) + '</span>' : '']
  ]);
  const sameAsset = r.assets.length
    ? DATA.accounts.filter(x => x.assetId === r.assets[0].id && x.id !== c.id)
    : [];
  const html = modalHead('账号 · ' + esc(c.platform || '未命名平台'),
    (ACCOUNT_STATUS[c.status] || {}).label + (credVaultOn()
      ? ' · 凭据已加密存储' + (credLocked() ? '，本次会话锁定中' : '，本次会话已解锁')
      : ' · 凭据默认掩码，导出时不含明文')) +
    '<div class="modal-body">' + info +
      (c.note ? '<div class="info-note" style="margin-top:12px"><b>备注：</b>' + nl(c.note) + '</div>' : '') +
      '<div class="ref-grid">' +
        refPanel('同一设备上的其他账号', sameAsset.length,
          sameAsset.map(x => refRow('account', x.id, x.username || '')).join(''), '这台设备上没有其他账号') +
        refPanel('关联的问题', r.assets.length ? DATA.logs.filter(l => l.assetId === r.assets[0].id).length : 0,
          r.assets.length ? DATA.logs.filter(l => l.assetId === r.assets[0].id).map(l =>
            refRow('log', l.id, (LOG_STATUS[l.status] || {}).label)).join('') : '', '暂无相关问题') +
      '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="edit-account" data-id="' + esc(c.id) + '">' + icon('edit') + '编辑账号</button>');
  openModal(html, true);
}

/* ---- 详情抽屉：派单批次 ---- */
function openBatchDetail(id) {
  const b = batchById(id);
  if (!b) { toast('批次不存在'); return; }
  const r = refsOf('batch', id);
  const seen = {};
  let hours = 0;
  r.plans.forEach(p => {
    const k = slotKey(p);
    if (seen[k]) return;
    seen[k] = 1; hours += slotHours(p);
  });
  const confirmed = r.plans.filter(isConfirmed).length;
  const st = BATCH_STATUS[b.status] || BATCH_STATUS.sent;
  const info = infoGrid([
    ['所属月份', esc(b.month || '')],
    ['项目经理', r.people.length ? entityChip('person', r.people[0].id) : esc(b.managerName || '')],
    ['批次状态', '<span class="tag tag-blue">' + st.label + '</span>'],
    ['包含安排', r.plans.length + ' 条'],
    ['合计工时', hours + ' h（按 ' + Object.keys(seen).length + ' 个时段去重）'],
    ['复核确认', confirmed + ' / ' + r.plans.length + ' 条已签'],
    ['发出时间', b.sentAt ? fmtTime(b.sentAt) : ''],
    ['经理派单时间', b.dispatchedAt ? fmtTime(b.dispatchedAt) : '未派单']
  ]);
  const rows = r.plans.slice().sort((x, y) => x.date.localeCompare(y.date)).map(p =>
    refRow('plan', p.id, fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label +
      ' · ' + (isConfirmed(p) ? '已复核' : '未复核'))).join('');
  const html = modalHead('派单批次 · ' + esc(b.month || ''),
    '这一批在工作复核里按项目经理归集，包含哪些安排、工时多少都在这里对账') +
    '<div class="modal-body">' + info +
      '<div class="ref-grid" style="grid-template-columns:1fr">' +
        refPanel('包含的工作安排', r.plans.length, rows, '这一批没有安排') +
      '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="goto" data-view="review" data-review-dim="manager" data-settle-month="' + esc(b.month || '') + '">' + icon('clipboard') + '去复核这一批</button>');
  openModal(html, true);
}

/* ---- 全局搜索：不用记路，搜一下 ---- */
function searchHits(kw) {
  return SearchLogic.hits(DATA, kw, {
    find: { projectById, assetById },
    text: { lic: licSearchText, linkLabels: (t, i) => entityLabel(t, i) },
    fmt: { cn: fmtCN, time: fmtTime, bytes: fmtBytes },
    labels: {
      planPeriod: PLAN_PERIOD, logKind: LOG_KIND, logStatus: LOG_STATUS, batchStatus: BATCH_STATUS,
      knowledgeCat: KNOWLEDGE_CAT, attachKind: ATTACH_KIND, ticketStatus: TICKET_STATUS
    },
    periodOf
  });
}
function searchResultsHtml(kw) {
  const q = String(kw || '').trim();
  if (!q) {
    const recent = (DATA.events || []).slice(-6).reverse();
    return '<div class="sr-group"><div class="sr-group-head">最近的关联动态</div>' +
      (recent.length ? recent.map(e => '<div class="ev-row"><span class="ev-dot ev-' + esc(e.kind) + '"></span>' +
        '<span class="ev-time">' + fmtTime(e.at) + '</span><span class="ev-text">' + esc(e.text) + '</span></div>').join('')
        : '<div class="sr-empty">还没有动态</div>') + '</div>';
  }
  const hits = searchHits(q);
  const order = ['project', 'plan', 'issue', 'todo', 'memo', 'ticket', 'person', 'asset', 'account', 'knowledge', 'attach', 'batch'];
  const total = order.reduce((n, k) => n + hits[k].length, 0);
  if (!total) return '<div class="sr-empty">没有匹配「' + esc(q) + '」的内容</div>';
  return order.filter(k => hits[k].length).map(k => {
    const list = hits[k];
    const shown = list.slice(0, 6);
    return '<div class="sr-group"><div class="sr-group-head">' + ENTITY_META[k].noun + '（' + list.length + '）</div>' +
      shown.map(x => '<div class="sr-row">' + entityChip(k, x.id, { short: true }) +
        '<span class="sr-sub">' + esc(x.sub || '') + '</span></div>').join('') +
      (list.length > shown.length ? '<div class="sr-empty" style="padding:6px 0">还有 ' + (list.length - shown.length) + ' 条，请输入更精确的关键词</div>' : '') +
      '</div>';
  }).join('');
}
/* ============ 外观主题 ============
   12 套配色的四个色依次是：侧栏 / 强调色 1 / 强调色 2 / 辅助色（色值取自 linkit 主题面板实测采样）。
   组件只认 CSS 令牌，所以这里只负责「换四个色 + 定明暗基调」，细节推导全在 styles.css。 */
const THEMES = [
  { id: 'midnight', name: '午夜', en: 'Midnight', dark: true, colors: ['#0B1120', '#2D7FF9', '#19C083', '#9B8CFF'], desc: '深海军蓝的夜空底，默认观感，长时间看不累' },
  { id: 'ocean', name: '深海', en: 'Ocean', dark: true, colors: ['#04101A', '#0EA5B7', '#22D3EE', '#3DD9A0'], desc: '青蓝海水的层次，冷调但不刺眼' },
  { id: 'graphite', name: '石墨', en: 'Graphite', dark: true, colors: ['#0A0A0C', '#71717A', '#E4E4E7', '#3F3F46'], desc: '纯中性灰阶、低对比，适合专心看内容' },
  { id: 'sunset', name: '春殿', en: 'Sunset', dark: true, colors: ['#160C10', '#F97316', '#FB7185', '#FBBF24'], desc: '暖橙与玫瑰，夜色里留一点黄昏' },
  { id: 'obsidian', name: '黑曜石', en: 'Obsidian', dark: true, colors: ['#0F1117', '#6366F1', '#818CF8', '#A5B4FC'], desc: '三层明度的深灰底，配电光靛蓝' },
  { id: 'aurora', name: '极光之夜', en: 'Aurora', dark: true, colors: ['#091512', '#14B8A6', '#2DD4BF', '#5EEAD4'], desc: '北欧墨绿夜色，青绿极光落在玻璃面上' },
  { id: 'daylight', name: '日光', en: 'Daylight', dark: false, colors: ['#EEF2F8', '#2D7FF9', '#19C083', '#7C6BFF'], desc: '干净白底 + 蓝色强调，最贴近日常办公' },
  { id: 'paper', name: '纸墨', en: 'Paper', dark: false, colors: ['#F7F3EE', '#D97757', '#A87850', '#78A878'], desc: '暖纸底配赤陶色，像摊开的笔记本' },
  { id: 'cupertino', name: '库比蒂诺', en: 'Cupertino', dark: false, colors: ['#DAE8FC', '#007AFF', '#FEF4C0', '#7C6BFF'], desc: 'macOS 式浅蓝侧栏，配奶黄与淡紫' },
  { id: 'cappuccino', name: '卡布奇诺', en: 'Cappuccino', dark: false, colors: ['#E8D0B6', '#059669', '#E0F2E0', '#B08968'], desc: '咖啡与奶泡的暖调，点一点草绿' },
  { id: 'provence', name: '普罗旺斯', en: 'Provence', dark: false, colors: ['#EED4E0', '#7C3AED', '#DEE8FA', '#E879A8'], desc: '粉紫日光与薰衣草田的柔和对比' },
  { id: 'monet', name: '莫奈花园', en: 'Monet', dark: false, colors: ['#D6ECE2', '#0891B2', '#FDF2DA', '#6FAF9B'], desc: '睡莲池的浅绿、奶油光与水面青' }
];
const THEME_KEY = 'wb_theme';
const THEME_FALLBACK = 'daylight';

function themeById(id) {
  return THEMES.find(t => t.id === id) || THEMES.find(t => t.id === THEME_FALLBACK) || THEMES[0];
}
function applyTheme(id, persist) {
  const t = themeById(id);
  const el = document.documentElement;
  el.dataset.theme = t.id;
  el.dataset.tone = t.dark ? 'dark' : 'light';
  // 浏览器自带的滚动条 / 表单控件也跟着换深浅
  el.style.colorScheme = t.dark ? 'dark' : 'light';
  // 侧栏入口上的三个小圆点跟着当前主题走，点开之前就知道现在是哪套
  document.querySelectorAll('.theme-entry .te-dots i').forEach((dot, i) => {
    if (t.colors[i]) dot.style.background = t.colors[i];
  });
  if (persist !== false) {
    try { localStorage.setItem(THEME_KEY, t.id); } catch (e) { /* 隐私模式忽略 */ }
  }
}
function storedThemeId() {
  try { return localStorage.getItem(THEME_KEY) || THEME_FALLBACK; } catch (e) { return THEME_FALLBACK; }
}
function currentThemeId() {
  return themeById(document.documentElement.dataset.theme || storedThemeId()).id;
}
function themeCardsHtml(cur) {
  return THEMES.map(t =>
    '<button type="button" class="theme-card' + (t.id === cur ? ' is-active' : '') + '" data-action="theme-pick" data-id="' + t.id + '">' +
      '<div class="tc-top"><span class="tc-name">' + esc(t.name) + '</span><span class="tc-en">' + esc(t.en) + '</span>' +
        (t.id === cur ? '<span class="tc-check">' + icon('check') + '</span>' : '') + '</div>' +
      '<div class="tc-swatches">' + t.colors.map(c => '<i style="background:' + c + '"></i>').join('') + '</div>' +
      '<div class="tc-desc">' + esc(t.desc) + '</div>' +
    '</button>').join('');
}
function openThemeModal() {
  const cur = currentThemeId();
  const html = modalHead('外观主题', '12 套配色：侧栏 / 强调色 / 辅助色。点一下立刻生效，记在这台机器上') +
    '<div class="modal-body">' +
      '<div class="theme-grid">' + themeCardsHtml(cur) + '</div>' +
      '<div class="theme-note">深色系按三层明度铺：侧栏最沉、内容面板略亮、卡片再亮一档；浅色系把侧栏色淡化成整页的底色。所有页面、弹窗、表格都跟着换，不用逐页调。</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>');
  openModal(html, true);
}

function openSearchModal() {
  const html = modalHead('全局搜索', '项目 / 安排 / 问题 / 待办 / 备忘 / 外部支持单 / 人员 / 设备 / 账号 / 知识 / 交付物，一处搜完直接跳过去') +
    '<div class="modal-body">' +
      '<input class="search-input search-big" id="globalSearchInput" type="search" data-no-draft autocomplete="off" placeholder="输入关键词，例如：盘点、XH-HW-001、陈磊">' +
      '<div class="search-results" id="searchResults">' + searchResultsHtml('') + '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>');
  openModal(html, true);
  const input = document.getElementById('globalSearchInput');
  const box = document.getElementById('searchResults');
  if (!input || !box) return;
  input.focus();
  input.addEventListener('input', () => { box.innerHTML = searchResultsHtml(input.value); });
}

/* ---- 关联自检：删了东西之后，哪些引用成了孤儿 ---- */
/* 结项前还要收尾什么：未完成的工作安排与未关闭的问题 */
function projectClosurePending(p) {
  if (!p) return { plans: 0, logs: 0, total: 0 };
  const plans = DATA.plans.filter(x => x.projectId === p.id && x.status !== 'done').length;
  /* 结项只看真正的问题；待办和备忘是个人工作台里的轻量事项，不该卡住项目收尾 */
  const logs = DATA.logs.filter(x => x.projectId === p.id && isIssue(x) && logOpen(x)).length;
  return { plans, logs, total: plans + logs };
}
function auditRefs() {
  const out = [];
  const has = (list, id) => (list || []).some(x => x.id === id);
  DATA.plans.forEach(p => {
    if (p.projectId && !has(DATA.projects, p.projectId))
      out.push({ type: 'plan', id: p.id, text: '安排的所属项目已不存在' });
  });
  DATA.logs.forEach(l => {
    if (l.projectId && !has(DATA.projects, l.projectId))
      out.push({ type: 'log', id: l.id, text: '事项的所属项目已不存在' });
    if (l.assetId && !has(DATA.assets, l.assetId))
      out.push({ type: 'log', id: l.id, text: '事项挂的设备已删除' });
    (l.planIds || []).forEach(pid => {
      if (!has(DATA.plans, pid)) out.push({ type: 'log', id: l.id, text: '关联的工作安排已删除' });
    });
  });
  /* 结项结论要和执行状态对得上：安排没做完、问题没关，就先别当项目已经收尾 */
  DATA.projects.filter(p => p.status === 'done').forEach(p => {
    const pend = projectClosurePending(p);
    if (!pend.total) return;
    const parts = [];
    if (pend.plans) parts.push(pend.plans + ' 项工作安排未完成');
    if (pend.logs) parts.push(pend.logs + ' 条问题未关闭');
    out.push({ type: 'project', id: p.id, text: '已结项，但还有 ' + parts.join('、') });
  });
  DATA.assets.forEach(a => {
    if (a.projectId && !has(DATA.projects, a.projectId))
      out.push({ type: 'asset', id: a.id, text: '所属项目已不存在' });
  });
  (DATA.tickets || []).forEach(t => {
    if (t.projectId && !has(DATA.projects, t.projectId))
      out.push({ type: 'ticket', id: t.id, text: '外部支持单的所属项目已不存在' });
    if (t.assetId && !has(DATA.assets, t.assetId))
      out.push({ type: 'ticket', id: t.id, text: '外部支持单关联的设备已删除' });
  });
  /* SN 是设备的唯一标识：缺失或重复都会让「按 SN 找设备」失去意义 */
  DATA.assets.forEach(a => {
    if (!snKey(a.sn))
      out.push({ type: 'asset', id: a.id, text: '缺少序列号 SN，无法作为唯一标识（编辑设备补录）' });
  });
  const dupSn = dupSnMap();
  Object.keys(dupSn).forEach(k => {
    DATA.assets.filter(a => snKey(a.sn) === k).forEach(a => {
      out.push({ type: 'asset', id: a.id, text: '序列号 SN 有 ' + dupSn[k] + ' 台设备在用：' + a.sn });
    });
  });
  /* 实施流程上的断点：项目已经结项，设备却还没验收；验收了却没有验收单号 */
  DATA.assets.forEach(a => {
    if (isStopped(a)) return;
    const p = a.projectId ? projectById(a.projectId) : null;
    if (p && p.status === 'done' && stageRank(a) < STAGE_FLOW.indexOf('warranty'))
      out.push({ type: 'asset', id: a.id, text: '项目「' + p.name + '」已结项，但这台设备还停在「' +
        ASSET_STAGE[stageOf(a)].label + '」未走完验收' });
    if (a.acceptedAt && !a.acceptNo)
      out.push({ type: 'asset', id: a.id, text: '已验收但没填验收单号，日后对账会缺凭证' });
    if (a.acceptedAt && !a.warrantyEnd)
      out.push({ type: 'asset', id: a.id, text: '已验收但没填维保到期日，续保与超保提醒会缺失' });
  });
  /* 授权文件里绑定的 SN / 设备指纹和设备档案对不上：要么装错了机器，要么档案抄错了 */
  DATA.assets.forEach(a => {
    if (isStopped(a)) return;
    assetLicList(a).forEach(x => {
      const p = x.parsed;
      if (!p) return;
      /* 只看同类比对的结果：证书把指纹写在 SN 位不该被报成「SN 不一致」 */
      const issue = licIdentityIssue(x, a);
      if (issue) issue.rejects.forEach(r => out.push({
        type: 'asset', id: a.id,
        text: 'License「' + x.name + '」证书 ' + r.field + ' ' + r.cert + '，与设备 ' + r.field + ' ' + r.dev + ' 不一致'
      }));
      /* 证书里带了指纹，设备档案却是空的：补上才能做二次核对，也方便日后出证 */
      if (!a.hash && (p.fingerprint || (issue && issue.notes.length)))
        out.push({
          type: 'asset', id: a.id,
          text: '证书里有设备指纹 ' + (p.fingerprint || p.serial) + '，设备档案的 HASH 还空着（编辑设备补上）'
        });
    });
  });
  /* 超保运行超过一年还没决策：要么续保，要么停用，不能一直挂着 */
  DATA.assets.forEach(a => {
    const sv = svcState(a);
    if (sv.key === 'over' && sv.days > 365)
      out.push({ type: 'asset', id: a.id, text: '已超保运行 ' + sv.days + ' 天，仍未决定续保或停用' });
  });
  /* 到期检查统一走 expiryItems：保修 / License / 账号三类口径一致，避免各写一套 */
  expiryItems().filter(x => x.level === 'expired').forEach(x => {
    out.push({
      type: x.target.type, id: x.target.id,
      text: EXPIRY_KIND[x.kind].full + '「' + x.title + '」已于 ' + x.date + ' 到期（' + x.subject + '）'
    });
  });
  DATA.accounts.forEach(a => {
    if (a.projectId && !has(DATA.projects, a.projectId))
      out.push({ type: 'account', id: a.id, text: '所属项目已不存在' });
  });
  DATA.accounts.forEach(c => {
    if (c.assetId && !has(DATA.assets, c.assetId))
      out.push({ type: 'account', id: c.id, text: '挂的设备已删除' });
  });
  (DATA.batches || []).forEach(b => {
    (b.planIds || []).forEach(pid => {
      if (!has(DATA.plans, pid)) out.push({ type: 'batch', id: b.id, text: '批次里的安排已删除' });
    });
  });
  (DATA.slots || []).forEach(sl => {
    if (!DATA.plans.some(p => slotKey(p) === sl.id))
      out.push({ type: 'plan', id: '', text: '时段 ' + sl.date + ' ' + sl.period + ' 有工时但没有安排' });
  });
  /* 交付物与知识同样要能追溯到实体：源对象删了就该提醒重新挂 */
  (DATA.attachments || []).forEach(x => {
    if (!(x.links || []).length) out.push({ type: 'attach', id: x.id, text: '交付物没有关联任何项目 / 设备 / 问题' });
    (x.links || []).forEach(l => {
      const label = { project: '项目', asset: '设备', log: '问题' }[l.type];
      if (!label) return;
      const alive = l.type === 'project' ? !!projectById(l.id)
        : l.type === 'asset' ? !!assetById(l.id)
          : DATA.logs.some(z => z.id === l.id);
      if (!alive) out.push({ type: 'attach', id: x.id, text: '交付物关联的' + label + '已删除' });
    });
  });
  (DATA.knowledge || []).forEach(k => {
    if (k.projectId && !projectById(k.projectId)) out.push({ type: 'knowledge', id: k.id, text: '知识条目的关联项目已删除' });
    if (k.assetId && !assetById(k.assetId)) out.push({ type: 'knowledge', id: k.id, text: '知识条目的关联设备已删除' });
    if (k.logId && !DATA.logs.some(z => z.id === k.logId)) out.push({ type: 'knowledge', id: k.id, text: '知识条目的来源问题已删除' });
  });
  return out;
}

/* ============ 视图注册 ============ */
/* ============ 视图：常用资源 ============
 * 单人的收藏夹：常开的系统地址、机房照片 / 拓扑截图、常用命令与账号说明。
 * 图片沿用 Markdown 截图那条存储链：服务端记 file:<id>、本机记 img:<id>。
 * 引用以字符串形式存在记录里，完整备份的引用扫描与重映射因此不用另写一套。 */
const RES_KIND = {
  link: { label: '链接', cls: 'tag-blue', tip: '点开会在新标签页打开这个地址' },
  image: { label: '图片', cls: 'tag-purple', tip: '点开看大图，可下载原图' },
  note: { label: '文本', cls: 'tag-gray', tip: '常用命令 / 账号 / 说明，点开可一键复制' }
};
const RES_MAX_BYTES = 6 * 1024 * 1024;
/* 图片引用以 Markdown 图片形式存（![名称](file:<id>)）：
 * 完整备份的引用扫描只认出现在 ]( 里的 file: / img: 串，裸写会漏备。 */
const RES_REF_RE = /^!\[([^\]\r\n]*)\]\((file|img):([A-Za-z0-9_-]{1,100})\)$/;
function resImageMd(r) {
  const raw = String((r && r.ref) || '').trim();
  if (!raw) return '';
  if (/^!\[/.test(raw)) return raw;
  if (/^(file|img):[A-Za-z0-9_-]{1,100}$/i.test(raw)) return '![' + String(r && r.title || '图片').replace(/[\[\]()]/g, '') + '](' + raw + ')';
  return '';
}
function resFileRef(r) {
  const m = RES_REF_RE.exec(resImageMd(r));
  return m ? { kind: m[2], id: m[3], alt: m[1] } : null;
}
function resourceById(id) { return (DATA.resources || []).find(r => r && r.id === id) || null; }
/* 链接容错：没写协议的补 https://；mailto: / http: / \\共享路径 这些原样留着 */
function resHref(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  if (/^\\\\/.test(u)) return u;
  return 'https://' + u;
}
function resGroupList(kind) {
  const seen = [];
  (DATA.resources || []).forEach(r => {
    /* 选了类型后，分组只列该类型下真实存在的：避免点进去全是空结果。
       不传 kind（表单里的分组候选 datalist）仍列全量分组。 */
    if (kind && kind !== 'all' && r.kind !== kind) return;
    const g = String(r.group || '').trim();
    if (g && seen.indexOf(g) < 0) seen.push(g);
  });
  return seen.sort((a, b) => a.localeCompare(b, 'zh'));
}
/* 置顶在前，然后按分组聚在一起，组内最近用的先露头 */
function resFilteredList() {
  const kw = String(state.resKeyword || '').trim().toLowerCase();
  return (DATA.resources || []).filter(r => {
    if (state.resKind !== 'all' && r.kind !== state.resKind) return false;
    if (state.resGroup === '__none') {
      if (String(r.group || '').trim()) return false;
    } else if (state.resGroup !== 'all' && String(r.group || '').trim() !== state.resGroup) return false;
    if (!kw) return true;
    return [r.title, r.url, r.note, r.body, r.group, (r.tags || []).join(' ')]
      .filter(Boolean).join(' ').toLowerCase().indexOf(kw) >= 0;
  }).sort((a, b) =>
    (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
    String(a.group || '\uffff').localeCompare(String(b.group || '\uffff'), 'zh') ||
    (Number(b.lastUsedAt) || 0) - (Number(a.lastUsedAt) || 0) ||
    (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}
function resImgHtml(r) {
  const md = resImageMd(r);
  if (!md || typeof MD === 'undefined' || !MD || !MD.inline) return '';
  return MD.inline(md);
}
function resourceCardHtml(r) {
  const k = RES_KIND[r.kind] || RES_KIND.link;
  const isImg = r.kind === 'image';
  const isNote = r.kind === 'note';
  const sub = isNote ? String(r.body || '').replace(/\s+/g, ' ').trim()
    : (isImg ? String(r.note || '').trim() : String(r.url || '').trim());
  const acts = (isNote || r.kind === 'link'
    ? '<button type="button" class="icon-btn" data-action="res-copy" data-id="' + esc(r.id) + '" title="' +
      (isNote ? '复制内容' : '复制链接') + '">' + icon('clipboard') + '</button>'
    : '<button type="button" class="icon-btn" data-action="res-download" data-id="' + esc(r.id) + '" title="下载原图">' + icon('download') + '</button>') +
    '<button type="button" class="icon-btn" data-action="res-edit" data-id="' + esc(r.id) + '" title="编辑">' + icon('edit') + '</button>' +
    '<button type="button" class="icon-btn" data-action="res-del" data-id="' + esc(r.id) + '" title="删除">' + icon('trash') + '</button>';
  return '<div class="res-card' + (r.pinned ? ' is-pinned' : '') + '" data-kind="' + esc(r.kind) + '">' +
    (isImg ? '<button type="button" class="res-thumb" data-action="res-open" data-id="' + esc(r.id) + '" title="点开看大图">' +
      (resImgHtml(r) || '<span class="res-thumb-empty">' + icon('image') + '</span>') + '</button>' : '') +
    '<div class="res-top"><span class="tag ' + k.cls + '">' + k.label + '</span>' +
      (String(r.group || '').trim() ? '<span class="res-group">' + esc(r.group) + '</span>' : '') +
      '<button type="button" class="icon-btn res-pin' + (r.pinned ? ' is-on' : '') + '" data-action="res-pin" data-id="' + esc(r.id) +
        '" title="' + (r.pinned ? '取消置顶' : '置顶') + '">' + icon('pin') + '</button>' +
    '</div>' +
    '<button type="button" class="res-title" data-action="res-open" data-id="' + esc(r.id) + '" title="' + esc(k.tip) + '">' +
      esc(r.title) + '</button>' +
    (sub ? '<div class="res-sub' + (r.kind === 'link' ? ' is-url' : '') + '" title="' + esc(r.note || sub) + '">' + esc(sub) + '</div>' : '') +
    '<div class="res-foot"><span class="res-use">' + (r.useCount ? '用过 ' + r.useCount + ' 次' : '还没用过') + '</span>' +
      '<span class="res-acts">' + acts + '</span></div>' +
  '</div>';
}
function resourcesBody() {
  const all = DATA.resources || [];
  const list = resFilteredList();
  const kindN = k => (k === 'all' ? all.length : all.filter(r => r.kind === k).length);
  const kinds = [['all', '全部']].concat(Object.keys(RES_KIND).map(k => [k, RES_KIND[k].label]));
  const groups = resGroupList(state.resKind);
  const noneN = all.filter(r =>
    (state.resKind === 'all' || r.kind === state.resKind) && !String(r.group || '').trim()).length;
  const kindChips = '<div class="res-filter-row">' + kinds.map(([k, label]) =>
    '<button type="button" class="chip chip-btn' + (state.resKind === k ? ' chip-on' : '') +
      '" data-action="res-kind" data-value="' + k + '">' + label +
      (kindN(k) ? '<i>' + kindN(k) + '</i>' : '') + '</button>').join('') + '</div>';
  const groupChips = (groups.length || noneN)
    ? '<div class="res-filter-row">' +
      [['all', '全部分组']].concat(groups.map(g => [g, g])).concat(noneN ? [['__none', '未分组']] : []).map(([k, label]) =>
        '<button type="button" class="chip chip-btn res-gchip' + (state.resGroup === k ? ' chip-on' : '') +
          '" data-action="res-group" data-value="' + esc(k) + '">' + esc(label) + '</button>').join('') + '</div>'
    : '';
  return '<div class="card panel"><div class="res-toolbar">' + kindChips + groupChips +
    '<input id="resSearch" class="project-search" type="search" placeholder="搜索名称 / 地址 / 说明 / 分组" value="' +
      esc(state.resKeyword) + '"></div>' +
    (list.length
      ? '<div class="res-grid">' + list.map(resourceCardHtml).join('') + '</div>'
      : emptyBox(all.length ? '没有匹配的资源' : '还没有收录常用资源',
          all.length ? '换个关键词，或把类型 / 分组筛选切回「全部」'
            : '把常开的系统地址、机房照片、常用命令放进来，点右上角「添加资源」')) +
    '</div>';
}
/* 用过一次就记一笔：卡片上的「用过 N 次」和组内排序都靠它 */
function resUseUp(r) {
  if (!r) return;
  r.useCount = (Number(r.useCount) || 0) + 1;
  r.lastUsedAt = Date.now();
  save();
}
function openResourcePreview(r) {
  if (!r) { toast('资源不存在'); return; }
  const href = r.kind === 'link' ? resHref(r.url) : '';
  if (r.kind === 'link') {
    if (!href) { toast('这条链接还没填地址', 'warn'); return; }
    resUseUp(r);
    window.open(href, '_blank', 'noopener');
    return;
  }
  resUseUp(r);
  const isImg = r.kind === 'image';
  const body = isImg
    ? '<div class="res-full">' + (resImgHtml(r) || '<span class="muted">这张图片没有留存原图（换过设备或清理过浏览器数据）</span>') + '</div>'
    : '<pre class="res-text">' + esc(r.body || '') + '</pre>';
  const meta = infoGrid([
    ['类型', '<span class="tag ' + (RES_KIND[r.kind] || RES_KIND.link).cls + '">' + (RES_KIND[r.kind] || RES_KIND.link).label + '</span>'],
    ['分组', String(r.group || '').trim() ? esc(r.group) : '<span class="muted">未分组</span>'],
    ['添加时间', fmtTime(r.createdAt)],
    ['使用', (r.useCount ? '用过 ' + r.useCount + ' 次' : '还没用过') + (r.lastUsedAt ? ' · 最近 ' + fmtTime(r.lastUsedAt) : '')]
  ]);
  const html = modalHead((isImg ? '图片 · ' : '文本 · ') + esc(r.title),
      (String(r.note || '').trim() || (isImg ? '点下方按钮可以下载原图' : '点「复制内容」就能贴到聊天或工单里'))) +
    '<div class="modal-body">' + body +
      (isImg && String(r.note || '').trim() ? '<div class="res-note">' + nl(r.note) + '</div>' : '') +
      '<div class="section-title">信息</div>' + meta +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      (isImg
        ? '<button type="button" class="btn" data-action="res-download" data-id="' + esc(r.id) + '">' + icon('download') + '下载原图</button>'
        : '<button type="button" class="btn" data-action="res-copy" data-id="' + esc(r.id) + '">' + icon('clipboard') + '复制内容</button>') +
      '<button type="button" class="btn btn-primary" data-action="res-edit" data-id="' + esc(r.id) + '">' + icon('edit') + '编辑</button>');
  openModal(html, true);
}
async function resDownload(r) {
  const f = resFileRef(r);
  if (!f) { toast('这张图片没有可下载的原图', 'warn'); return; }
  try {
    const blob = await backupBlob({ kind: f.kind, id: f.id });
    if (!blob) throw new Error('找不到原图');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = String(r.title || '图片').replace(/[\\/:*?"<>|]/g, '_') + (/jpe?g/i.test(blob.type || '') ? '.jpg' : '.png');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    resUseUp(r);
    toast('已下载原图');
  } catch (e) {
    toast('下载失败：' + (e && e.message ? e.message : '未知原因'), 'warn');
  }
}
/* 图片入库：与 Markdown 截图同一条链，返回 file:<id> 或 img:<id> 引用串 */
async function resUploadImage(file, title) {
  if (!file) return '';
  if (!/^image\//.test(file.type || '')) throw new Error('只能选图片文件');
  if (file.size > RES_MAX_BYTES) throw new Error('图片超过 ' + fmtBytes(RES_MAX_BYTES));
  const shrunk = await MD.compressImageBlob(file);
  const named = new File([shrunk.blob], (file.name || 'resource') + '.jpg', { type: 'image/jpeg' });
  const alt = String(title || file.name || '图片').replace(/[\[\]()\r\n]/g, '');
  if (DB.mode() === 'server') {
    const saved = await FileTransfer.put('img', MD.newImgId(), named);
    const fid = String((saved && saved.fileId) || '');
    if (!/^[a-f0-9]{16}$/i.test(fid)) throw new Error('图片编号无效');
    return '![' + alt + '](file:' + fid + ')';
  }
  const id = MD.newImgId();
  if (!await MD.imgPut(id, named)) throw new Error('图片没能存进本机浏览器');
  return '![' + alt + '](img:' + id + ')';
}
function resImagePreview(input) {
  const form = input && input.closest ? input.closest('form') : null;
  const box = form ? form.querySelector('[data-res-img-preview]') : null;
  if (!box) return;
  const file = input.files && input.files[0];
  if (!file) { box.innerHTML = ''; return; }
  if (!/^image\//.test(file.type || '')) { toast('只能选图片文件', 'warn'); input.value = ''; box.innerHTML = ''; return; }
  if (file.size > RES_MAX_BYTES) { toast('图片超过 ' + fmtBytes(RES_MAX_BYTES) + '，换一张小一点的', 'warn'); input.value = ''; box.innerHTML = ''; return; }
  const url = URL.createObjectURL(file);
  box.innerHTML = '<div class="res-form-preview"><img src="' + url + '" alt="预览"><span>' +
    esc(file.name) + ' · ' + fmtBytes(file.size) + ' · 保存后生效</span></div>';
}
function resFormSyncKind(form, kind) {
  if (!form) return;
  const k = RES_KIND[kind] ? kind : 'link';
  form.dataset.resKind = k;
  const hid = form.querySelector('input[name="kind"]');
  if (hid) hid.value = k;
  form.querySelectorAll('[data-res-field]').forEach(el => { el.hidden = el.getAttribute('data-res-field') !== k; });
  form.querySelectorAll('[data-action="res-form-kind"]').forEach(b => b.classList.toggle('active', b.getAttribute('data-kind') === k));
  const tip = form.querySelector('[data-res-kind-tip]');
  if (tip) tip.textContent = RES_KIND[k].tip;
}
function resourceFormHtml(d) {
  d = d || {};
  const kind = RES_KIND[d.kind] ? d.kind : 'link';
  const groups = resGroupList();
  return '<form id="formResource" data-res-kind="' + kind + '">' +
    '<input type="hidden" name="id" value="' + esc(d.id || '') + '">' +
    '<input type="hidden" name="kind" value="' + kind + '">' +
    '<input type="hidden" name="ref" value="' + esc(d.ref || '') + '">' +
    '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label>类型</label><div class="seg">' +
        Object.keys(RES_KIND).map(k => '<button type="button" class="' + (k === kind ? 'active' : '') +
          '" data-action="res-form-kind" data-kind="' + k + '">' + RES_KIND[k].label + '</button>').join('') +
      '</div><div class="field-hint" data-res-kind-tip>' + RES_KIND[kind].tip + '</div></div>' +
      '<div class="field full"><label>名称 <span class="req">*</span></label>' +
        '<input name="title" required value="' + esc(d.title || '') + '" placeholder="比如：堡垒机 / 机房拓扑 / 常用巡检命令"></div>' +
      '<div class="field full" data-res-field="link"' + (kind === 'link' ? '' : ' hidden') + '><label>链接地址</label>' +
        '<input name="url" value="' + esc(d.url || '') + '" placeholder="https://10.0.0.8，或直接写域名，保存时自动补 https://"></div>' +
      '<div class="field full" data-res-field="image"' + (kind === 'image' ? '' : ' hidden') + '><label>图片</label>' +
        '<input type="file" name="imageFile" accept="image/*">' +
        '<div class="field-hint">png / jpg 都行，超过 1600px 会自动压缩；' +
          (d.ref ? '不选新图就沿用已经存着的这张。' : '保存后点卡片就能看大图。') + '</div>' +
        '<div data-res-img-preview></div></div>' +
      '<div class="field full" data-res-field="note"' + (kind === 'note' ? '' : ' hidden') + '><label>内容</label>' +
        '<textarea name="body" style="min-height:150px" placeholder="常用命令、账号说明、值班电话…">' + esc(d.body || '') + '</textarea></div>' +
      '<div class="field"><label>分组（可空）</label>' +
        '<input name="group" list="resGroupList" value="' + esc(d.group || '') + '" placeholder="比如：内网系统 / 常用模板">' +
        '<datalist id="resGroupList">' + groups.map(g => '<option value="' + esc(g) + '"></option>').join('') + '</datalist></div>' +
      '<div class="field"><label>说明（可空）</label>' +
        '<input name="note" value="' + esc(d.note || '') + '" placeholder="一句话说明用途，卡片上显示"></div>' +
      '<div class="field full"><label class="res-check"><input type="checkbox" name="pinned"' +
        (d.pinned ? ' checked' : '') + '> 置顶显示</label></div>' +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + (d.id ? '保存修改' : '添加资源') + '</button>');
}
function openResourceForm(id) {
  const r = id ? resourceById(id) : null;
  if (id && !r) { toast('资源不存在'); return; }
  /* 新建默认跟着当前类型筛选走：在「机房照片」里点添加，不用再手动切类型 */
  const draft = r || { kind: RES_KIND[state.resKind] ? state.resKind : 'link' };
  openModal(modalHead(r ? '编辑资源' : '添加常用资源', '常开的系统、机房照片、常用命令，一屏就能点开') +
    resourceFormHtml(draft), true);
}

const VIEWS = {
  dashboard: {
    title: '工作概览', sub: '项目 · 计划 · 问题，一屏掌握',
    actions: () => '<button class="btn" data-action="new-project">' + icon('plus') + '新建项目</button><button class="btn btn-primary" data-action="new-plan">' + icon('calendar') + '新增安排</button>',
    body: dashboardBody
  },
  calendar: {
    nav: 'calendar',
    title: '工作安排', sub: () => state.planRange === 'year'
      ? '全年的月度汇总：安排数、完成率、打卡 / 工时 / 派单复核情况'
      : state.planRange === 'month'
        ? (state.weekView === 'table'
          ? '按月查看工作安排，表格按自然周分组 · 时段只用上午 / 下午 / 晚上（全天 = 上午 + 下午）'
          : '标准月历：整月一览，格内直接看当天安排与待办；点日期右上角「+」排期')
        : (state.weekView === 'table'
          ? '表格形式按周填写工作安排 · 可切换到按月 / 按年查看'
          : '周视图：7 天 × 上午 / 下午 / 晚上，全天的安排占上午、下午两格'),
    actions: () => (state.planRange !== 'year'
      ? '<button class="btn" data-action="week-view" data-value="' + (state.weekView === 'table' ? 'calendar' : 'table') + '">切换到' + (state.weekView === 'table' ? '日历' : '表格') + '</button>'
      : '') +
      '<button class="btn" data-action="goto" data-view="review" title="切到工作复核：逐条核对派单 / 打卡 / 工时">' +
        icon('clipboard') + '工作复核' + pendingReviewBadgeHtml() + '</button>' +
      '<button class="btn" data-action="goto" data-view="leave" title="看这个人这天不在岗 · 占时段但不挂项目，也不进派单与工时结算">' +
        icon('leave') + '请假记录' + leaveCountBadgeHtml() + '</button>' +
      '<button class="btn" data-action="plan-xlsx-pick" title="从工作安排 Excel 导入安排，按表头选列">' +
        icon('upload') + '从 Excel 导入</button>' +
      '<button class="btn" data-action="copy-week-plan" title="把本周（周一到周五）安排复制成一行 20 格，粘贴到未合并的内部表；若目标行是合并单元格请用右边的「逐条复制」">' +
        icon('clipboard') + '复制本周安排</button>' +
      '<button class="btn" data-action="copy-week-plan-lines" title="合并单元格专用：每条安排一行，日期 / 项目编号 / 客户+内容 / 项目经理 / 现场，Tab 分列">' +
        icon('clipboard') + '逐条复制</button>' +
      (DB.mode() === 'server' ? (() => {
        /* 推送范围跟着「当前查看的周」走，不是固定本周：切到上上周点推送，推的就是上上周。
           悬停提示里把真实日期写出来，避免误以为永远推本周。 */
        const curMon = toKey(mondayOf(new Date()));
        const wkStart = toKey(state.weekStart), wkEnd = toKey(addDays(state.weekStart, 6));
        const isCur = wkStart === curMon;
        return '<button class="btn" data-action="wecom-push" title="把' + (isCur ? '本周' : '当前查看的 ' + wkStart + ' ~ ' + wkEnd) +
          ' 安排写进企业微信「任务安排」：只推新建和有改动的，没变的自动跳过；推送前会先给你看一遍范围">' +
          icon('upload') + '推送到企微</button>';
      })() : '') +
      '<button class="btn btn-primary" data-action="new-plan">' + icon('plus') + '新增安排</button>',
    body: calendarBody
  },
  leave: {
    /* 请假记录挂在「工作安排」下面，侧栏高亮跟着工作安排走，和「工作复核」一样 */
    nav: 'calendar',
    title: '请假记录', sub: '这个人这天不在岗 · 占住时段但不挂项目，也不进派单与工时结算',
    actions: () => '<button class="btn" data-action="goto" data-view="calendar">' + icon('calendar') + '返回工作安排</button>' +
      '<button class="btn" data-action="export-leave-csv">' + icon('download') + '导出 Excel</button>' +
      '<button class="btn btn-primary" data-action="new-plan" data-kind="leave">' + icon('plus') + '记一条请假</button>',
    body: leaveBody
  },
  review: {
    nav: 'calendar',
    title: '工作复核', sub: () => state.reviewDim === 'manager'
      ? '按项目经理归集：先申请派单，再逐条核对打卡与工时'
      : '按时间逐条复核：派单 → 打卡 → 工时，三项都是「已」自动确认',
    actions: () => '<button class="btn" data-action="goto" data-view="calendar">' + icon('calendar') + '返回工作安排</button>' +
      '<button class="btn" data-action="review-dim" data-value="' + (state.reviewDim === 'manager' ? 'time' : 'manager') + '">' +
        (state.reviewDim === 'manager' ? '按时间复核' : '按项目经理归集') + '</button>' +
      '<button class="btn btn-primary" data-action="export-review-csv">' + icon('download') + '导出 Excel</button>',
    body: reviewBody
  },
  projects: {
    title: '项目档案',
    sub: () => state.projectView === 'detail'
      ? '完整档案 · 任务 / 问题 / 进度 / 资产 / 时间线一屏查看'
      : '项目名称 · 项目经理 · 项目编号 · 客户名称，点击一行查看完整档案',
    actions: () => (state.projectView === 'detail'
      ? '<button class="btn" data-action="project-back-table">' + icon('left') + '返回项目表格</button>' : '') +
      '<button class="btn" data-action="template-picker">' + icon('clipboard') + '从模板新建</button>' +
      '<button class="btn" data-action="export-project-csv">' + icon('download') + '导出档案 Excel</button>' +
      '<button class="btn" data-action="import-projects-xlsx">' + icon('upload') + '从 Excel 导入</button>' +
      (DB.mode() === 'server' ? '<button class="btn" data-action="wecom-project-push" title="把项目档案写进企业微信「项目信息表」：只推新建和有改动的项目，没变的自动跳过">' +
        icon('upload') + '推送项目到企微</button>' : '') +
      '<button class="btn btn-primary" data-action="new-project">' + icon('plus') + '新建项目档案</button>',
    body: projectsBody
  },
  people: {
    title: '人员档案', sub: '项目人员的唯一来源 · 按计划与问题自动关联参与项目',
    actions: () => '<button class="btn btn-primary" data-action="new-person">' + icon('plus') + '新增人员</button>',
    body: peopleBody
  },
  assets: {
    title: '资产台账', sub: '设备实施进度、维保期与账号权限，一台设备一条交付链',
    /* 主操作跟着当前列表走：看硬件资产时「登记设备」是主按钮，看账号 / 到期时才轮到「登记账号」，
       免得高亮的是账号却挂在设备列表上，让人以为点错了 */
    actions: () => {
      const devFirst = state.assetTab === 'assets' || state.assetTab === 'board';
      const devBtn = '<button class="btn' + (devFirst ? ' btn-primary' : '') + '" data-action="new-asset">' + icon('plus') + '登记设备</button>';
      const accBtn = '<button class="btn' + (devFirst ? '' : ' btn-primary') + '" data-action="new-account">' + icon('key') + '登记账号</button>';
      return devBtn + accBtn;
    },
    body: assetsBody
  },
  issues: {
    title: '待办备忘', sub: '待办排期到某一天，备忘先记下来 · 两者可互相转换，也能转成问题或直接排成工作安排',
    /* 同资产页：主操作跟着当前标签走 —— 看备忘时「记备忘」才是蓝的，
       否则两个新建按钮一个蓝一个灰，还跟标签对不上，等于让人猜 */
    actions: () => {
      const isMemo = state.issueTab === 'memo';
      const memoBtn = '<button class="btn' + (isMemo ? ' btn-primary' : '') + '" data-action="new-log" data-kind="note">' + icon('edit') + '记备忘</button>';
      const todoBtn = '<button class="btn' + (isMemo ? '' : ' btn-primary') + '" data-action="new-log" data-kind="todo">' + icon('plus') + '新增待办</button>';
      return memoBtn + todoBtn;
    },
    body: issuesBody
  },
  ops: {
    title: '问题跟进', sub: '问题看解决过程，外部支持单记录原厂工单号 · 问题按状态看板推进，报修 / 巡检 / 变更按厂商跟进',
    actions: () => state.opsTab === 'tickets'
      ? '<button class="btn" data-action="ops-report">' + icon('book') + '外部支持月报</button>' +
        '<button class="btn btn-primary" data-action="new-ticket">' + icon('plus') + '新建支持单</button>'
      : '<button class="btn" data-action="new-ticket">' + icon('clipboard') + '新建支持单</button>' +
        '<button class="btn btn-primary" data-action="new-log" data-kind="issue">' + icon('plus') + '新建问题</button>',
    body: opsBody
  },
  knowledge: {
    title: '知识库', sub: '故障案例 · 方案设计 · 运维手册 · 经验复盘，一条知识能追溯回项目与设备',
    actions: () => '<button class="btn btn-primary" data-action="knowledge-edit">' + icon('plus') + '新建知识</button>',
    body: knowledgeBody
  },
  resources: {
    title: '常用资源', sub: '常开的系统地址、机房照片、常用命令与账号说明，一处收着随时点开',
    actions: () => '<button class="btn btn-primary" data-action="resource-new">' + icon('plus') + '添加资源</button>',
    body: resourcesBody
  },
  data: {
    title: '数据管理', sub: '备份、恢复与数据说明',
    actions: () => '',
    body: dataBody
  }
};

/* ============ 渲染 ============ */
function renderSideWeek() {
  const wp = weekPlans();
  /* 和概览 KPI 同源：分母只算有效安排，别让侧栏与主区出现两个完成率 */
  const wrs = SettleCore.resultStats(wp);
  const done = wrs.basisDone;
  const rate = wrs.rate;
  const sst = settleStats(settleScopedPlans(todayKey().slice(0, 7), false));
  document.getElementById('sideWeekSummary').innerHTML =
    '<div class="side-stat" title="共 ' + wp.length + ' 条 · 请假 ' + wp.filter(isLeave).length +
      ' 条 · 退场 ' + wrs.retired + ' 条不计入分母"><span>有效安排</span><b>' + wrs.basis + '</b></div>' +
    '<div class="side-stat"><span>已完成</span><b>' + done + '</b></div>' +
    '<div class="side-bar"><i style="width:' + rate + '%"></i></div>' +
    '<div class="side-stat" title="部分完成折半 · 不含请假与退场"><span>完成率</span><span>' + rate + '%</span></div>' +
    '<div class="side-stat" style="margin-top:6px"><span>待跟进问题</span><b>' + openIssueOnly().length + '</b></div>' +
    '<div class="side-stat"><span>待办</span><b>' + openTodos().length + '</b></div>' +
    '<div class="side-stat"><span>备忘待整理</span><b>' + openMemos().length + '</b></div>' +
    '<div class="side-stat"><span>久未跟进</span><b>' + allIssues().filter(isStale).length + '</b></div>' +
    '<div class="side-stat"><span>待复核（本周）</span><b>' + reviewStats(weekPlans()).pending + '</b></div>' +
    '<div class="side-stat"><span>本月派单未满足</span><b>' + sst.miss.dispatch + '</b></div>' +
    '<div class="side-stat"><span>本月待确认</span><b>' + reviewStats(settleScopedPlans(todayKey().slice(0, 7), false)).ready + '</b></div>' +
    '<div class="side-stat"><span>本月请假</span><b>' +
      SettleCore.leaveStats(DATA, DATA.plans.filter(p => isLeave(p) && String(p.date).slice(0, 7) === todayKey().slice(0, 7))).total +
      ' 条</b></div>' +
    '<div class="side-stat"><span>设备 / 账号</span><b>' + DATA.assets.length + ' / ' + DATA.accounts.length + '</b></div>' +
    '<div class="side-stat"><span>设备待处理</span><b class="' + (assetActionCount() ? 'text-red' : '') + '">' + assetActionCount() + '</b></div>' +
    '<div class="side-stat"><span>在职人员</span><b>' + DATA.people.filter(p => p.status === 'active').length + '</b></div>' +
    (typeof HolidayCN !== 'undefined' ? (function () {
      const ri = HolidayCN.restInfo(weekKeys());
      const up = HolidayCN.upcoming(todayKey(), 1)[0];
      return '<div class="side-stat"><span>本周工作日</span><b>' + ri.work + ' 天</b></div>' +
        (up ? '<div class="side-hol"><b>' + esc(up.short) + '</b> ' + esc(fmtCN(up.start)) +
          (up.days > 1 ? '–' + esc(fmtCN(up.end)) : '') +
          '<span>' + (up.ongoing ? '正在进行' : up.daysLeft + ' 天后') + '</span></div>' : '');
    })() : '');
}
/* 侧栏「资产台账」上的红点：已到期 + 30 天内到期的条数，全站可见 */
function renderNavBadge() {
  const dot = document.getElementById('navAssetDot');
  if (dot) {
    const n = assetActionCount();
    if (n) { dot.hidden = false; dot.textContent = n > 99 ? '99+' : n; }
    else { dot.hidden = true; dot.textContent = ''; }
  }
  const opsDot = document.getElementById('navOpsDot');
  if (opsDot) {
    const n = (DATA.tickets || []).filter(t => t.status === 'waiting').length +
      allIssues().filter(isStale).length;
    if (n) { opsDot.hidden = false; opsDot.textContent = n > 99 ? '99+' : n; }
    else { opsDot.hidden = true; opsDot.textContent = ''; }
  }
}
function render() {
  /* 重绘会把行换掉，浮在上面的⋯菜单要跟着收，否则会指着一条已经不存在的记录 */
  closeRowMore();
  // 旧的「月底结算」入口已合并进「工作复核」
  if (state.view === 'settlement') { state.view = 'review'; state.reviewDim = 'manager'; }
  const v = VIEWS[state.view];
  // 复核是「工作安排」菜单里的一个模式，侧栏高亮跟着所属菜单走
  const navKey = v.nav || state.view;
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === navKey));
  document.getElementById('pageTitle').textContent = v.title;
  document.getElementById('pageSub').textContent = typeof v.sub === 'function' ? v.sub() : v.sub;
  // 「快记」在任何页面都能用：先记下来，之后再归到项目、日期或工作安排
  const memoN = openMemos().length;
  document.getElementById('topActions').innerHTML =
    '<button class="btn btn-search" data-action="global-search" title="全局搜索（Ctrl+K）">' + icon('search') + '搜索</button>' +
    '<button class="btn btn-capture" data-action="quick-capture" title="随手记一条备忘 / 待办 / 问题，之后可以再归类">' +
      icon('edit') + '快记' + (memoN ? '<span class="cap-dot">' + memoN + '</span>' : '') + '</button>' + v.actions() +
    accountBtnHtml();
  document.getElementById('content').innerHTML = v.body();
  renderSideWeek();
  renderNavBadge();
  enhanceUiSelects();
  initTablePan();                           // 表格视图才有；其它视图里没有这个盒子，直接返回
  fitCalendar();
  if (state.view === 'data') {
    loadServerBackup();
    loadDangerGuardNote();
    if (!wecomLoadTried) {
      wecomLoadTried = true;
      loadWecomCfg().then(() => { if (state.view === 'data') render(); });
    }
  }
}
/* 月历撑满一屏：格子自然高度比屏幕矮时按剩余空间把行拉高，避免大屏下方留一大片空白；
 * 屏幕不够高时保持自然高度，交给内容区自己滚动，绝不裁内容 */
function fitCalendar() {
  const m = document.querySelector('.mcal') || document.querySelector('.wcal');
  if (!m) return;
  m.style.height = '';
  const content = document.getElementById('content');
  if (!content) return;
  const avail = content.getBoundingClientRect().bottom - m.getBoundingClientRect().top - 30;
  const natural = m.getBoundingClientRect().height;
  // 周视图按泳道数（上午 / 下午 / 晚上 三条）；月历按格子数反推行数
  const isWeek = m.classList.contains('wcal');
  const laneN = m.querySelectorAll('.wcal-lane').length;
  const rows = isWeek ? (laneN || CAL_LANES.length) : Math.max(1, Math.round(m.querySelectorAll('.mcal-cell').length / 7));
  // 行高封顶：周视图 250、月历 170，超大屏也不把格子拉得离谱
  const target = Math.min(avail, rows * (isWeek ? 250 : 170) + 44);
  if (target > natural + 10) m.style.height = Math.round(target) + 'px';
}
let fitCalendarRaf = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(fitCalendarRaf);
  fitCalendarRaf = requestAnimationFrame(fitCalendar);
});
// 表格很宽，行内改时段/状态后重绘时保留横向滚动位置
function renderKeepWeekScroll() {
  const old = document.getElementById('weekTableWrap');
  const left = old ? old.scrollLeft : 0;
  render();
  const now = document.getElementById('weekTableWrap');
  if (now) now.scrollLeft = left;
}
/* 结算页改工时 / 工单号后重算统计，保留当前滚动位置，避免视线跳走 */
function renderKeepScroll() {
  const y = window.scrollY;
  const active = document.activeElement;
  const key = active && active.dataset ? (active.dataset.planHours || active.dataset.planTicket || '') : '';
  render();
  window.scrollTo(0, y);
  if (key) {
    const again = document.querySelector('[data-plan-hours="' + key + '"]');
    if (again) again.focus();
  }
}

/* 一条安排关联的问题 / 支持单标题，导出用 */
function logTitlesOfPlan(p) {
  const logs = (p.issueIds || []).map(id => {
    const l = DATA.logs.find(x => x.id === id);
    return l ? (LOG_KIND[l.kind] || LOG_KIND.issue).label + '：' + l.title : '';
  }).filter(Boolean);
  const tickets = (p.ticketIds || []).map(id => {
    const t = (DATA.tickets || []).find(x => x.id === id);
    return t ? '支持单：' + (t.no ? '#' + t.no + ' ' : '') + t.title : '';
  }).filter(Boolean);
  return logs.concat(tickets).join('；');
}
/* ============ 关联选择：问题 ↔ 工作安排 ============ */
/* 一条问题可以挂多条安排（跨天的同一个问题），一条安排也可以挂多个问题。
 * 权威关系存在 log.planIds，plan.issueIds 由它镜像，因此两边都能改、两边看到的都一致。 */
function planIssueLinks(logId) {
  const l = DATA.logs.find(x => x.id === logId);
  return l ? (l.planIds || []) : [];
}
function applyPlanIssueLinks(logId, planIds) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) return;
  const before = (l.planIds || []).slice();
  l.planIds = (planIds || []).filter(pid => DATA.plans.some(p => p.id === pid));
  l.planId = l.planIds[0] || null;
  DATA.plans.forEach(p => {
    const on = l.planIds.indexOf(p.id) >= 0;
    const has = (p.issueIds || []).indexOf(l.id) >= 0;
    p.issueIds = p.issueIds || [];
    if (on && !has) p.issueIds.push(l.id);
    if (!on && has) p.issueIds = p.issueIds.filter(x => x !== l.id);
  });
  const added = l.planIds.filter(x => before.indexOf(x) < 0);
  const removed = before.filter(x => l.planIds.indexOf(x) < 0);
  if (added.length || removed.length) {
    const nameOf = id => '「' + (entityLabel('plan', id, true) || '已删除的安排') + '」';
    const parts = [];
    if (added.length) parts.push('挂上 ' + added.map(nameOf).join('、'));
    if (removed.length) parts.push('摘掉 ' + removed.map(nameOf).join('、'));
    logEvent('link', '关联工作安排：' + parts.join('；'),
      l.planIds.map(id => ({ type: 'plan', id: id })).concat([{ type: 'log', id: l.id }])
        .concat(l.projectId ? [{ type: 'project', id: l.projectId }] : []),
      { type: 'log', id: l.id });
  }
}
/* 关联列表外壳：已选置顶、分组提示，记录多时给一个筛选框。
 * 筛选只切换显示，不改 checkbox 的 checked、也不重绘表单，勾过的不会丢。 */
/* 关联列表筛选：只切显示，不碰数据；被隐藏但已勾选的记录仍会随表单提交 */
function filterPickList(input) {
  const box = input.closest('.pick-wrap');
  const list = box ? box.querySelector('.pick-list') : null;
  if (!list) return;
  const kw = String(input.value || '').trim().toLowerCase();
  let shown = 0;
  Array.prototype.forEach.call(list.querySelectorAll('.pick-item'), el => {
    const hit = !kw || String(el.textContent || '').toLowerCase().indexOf(kw) >= 0;
    el.style.display = hit ? '' : 'none';
    if (hit) shown++;
  });
  /* 筛选时分组小标题没有意义，先收起来 */
  Array.prototype.forEach.call(list.querySelectorAll('.pick-sep'), el => { el.style.display = kw ? 'none' : ''; });
  list.classList.toggle('no-match', !!kw && !shown);
  const cnt = box.querySelector('[data-pick-count]');
  if (cnt) cnt.textContent = kw ? '匹配 ' + shown + ' 条' : '';
}
function pickListShell(items, opt) {
  opt = opt || {};
  const on = items.filter(x => x.on), off = items.filter(x => !x.on);
  const filter = items.length >= 8
    ? '<div class="pick-filter-bar"><input class="pick-filter" type="text" data-no-draft data-pick-filter' +
        ' placeholder="' + esc(opt.placeholder || '筛选标题 / 项目…') + '" aria-label="筛选可关联记录">' +
        '<span class="pick-filter-count" data-pick-count></span></div>'
    : '';
  const sep = on.length && off.length
    ? '<div class="pick-sep">其他可关联记录 · ' + off.length + ' 条</div>' : '';
  return filter + '<div class="pick-list">' + on.map(x => x.html).join('') + sep + off.map(x => x.html).join('') +
    '<div class="pick-nomatch">没有匹配的记录</div></div>';
}
/* 安排选择列表（给问题用）：按日期倒序，带项目名，已选的排在前面 */
function planPickListHtml(selIds, opt) {
  opt = opt || {};
  const sel = selIds || [];
  /* 请假不参与问题关联（它不是项目工作）；已经挂上的例外，否则保存时会被当成取消勾选而丢掉 */
  const all = DATA.plans.filter(x => !isLeave(x) || sel.indexOf(x.id) >= 0)
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || 0);
  // 已关联的一定要列出来，否则保存时会被当成「取消勾选」而丢掉
  const selSet = {};
  sel.forEach(id => { selSet[id] = 1; });
  const pool = all.filter(x => selSet[x.id]).concat(all.filter(x => !selSet[x.id]).slice(0, opt.limit || 80));
  if (!pool.length) return '<div class="pick-empty">还没有工作安排，先在「工作安排」里添加</div>';
  const items = pool.map(p => {
    const proj = projectById(p.projectId);
    const on = sel.indexOf(p.id) >= 0;
    const st = PLAN_STATUS[p.status] || PLAN_STATUS.todo;
    const tip = st.label + ' · ' + (proj ? proj.name : '未关联项目') + ' · ' + fmtCN(p.date) + '\n' + mdText(p.title);
    return { on: on, html:
      '<label class="pick-item' + (on ? ' on' : '') + '" data-tip="' + esc(tip) + '">' +
      '<input type="checkbox" name="' + (opt.name || 'planIds') + '" value="' + esc(p.id) + '"' + (on ? ' checked' : '') + '>' +
      '<span class="pick-kind">' + esc(PLAN_PERIOD[periodOf(p)].label) + '</span>' +
      '<span class="pick-title">' + esc(mdText(p.title)) + '</span>' +
      '<span class="pick-st ' + st.cls + '">' + st.label + '</span>' +
      '<em>' + esc(proj ? proj.name : '未关联项目') + ' · ' + fmtCN(p.date) + '</em></label>'
    };
  });
  const onN = items.filter(x => x.on).length;
  return pickListShell(items, { placeholder: '筛选工作内容 / 项目…' }) +
    (onN ? '<div class="pick-foot">已关联 ' + onN + ' 条；改完记得保存</div>' : '');
}
/* 关联选择列表（给安排用）：问题 / 待办 + 外部支持单两组，未解决的排前面，已解决的可追溯。
 * 支持单走独立的 ticketIds 字段，不和 log.planIds 的双向镜像混在一起；
 * 两组共用同一个 pick-list 外壳，已勾的都置顶，筛选时一起过滤。 */
function logPickListHtml(selIds, opt) {
  opt = opt || {};
  const sel = selIds || [];
  const ticketSel = opt.ticketIds || [];
  const all = DATA.logs.slice().sort((a, b) => {
    const oa = logOpen(a) ? 0 : 1, ob = logOpen(b) ? 0 : 1;
    if (oa !== ob) return oa - ob;
    return String(b.date).localeCompare(String(a.date));
  });
  const selSet = {};
  sel.forEach(id => { selSet[id] = 1; });
  const pool = all.filter(x => selSet[x.id]).concat(all.filter(x => !selSet[x.id]).slice(0, opt.limit || 80));
  const items = pool.map(l => {
    const proj = projectById(l.projectId);
    const on = sel.indexOf(l.id) >= 0;
    const kind = LOG_KIND[l.kind] || LOG_KIND.issue;
    const open = logOpen(l);
    const st = open ? (LOG_STATUS[l.status] || LOG_STATUS.open) : LOG_STATUS.resolved;
    const meta = (proj ? proj.name : '未关联项目') + ' · ' + fmtCN(l.date);
    const tip = kind.label + ' · ' + st.label + '\n' + meta + '\n' + l.title;
    return { on: on, html:
      '<label class="pick-item' + (on ? ' on' : '') + (open ? '' : ' is-closed') + '" data-tip="' + esc(tip) + '">' +
      '<input type="checkbox" name="' + (opt.name || 'issueIds') + '" value="' + esc(l.id) + '"' + (on ? ' checked' : '') + '>' +
      '<span class="pick-kind ' + kind.cls + '">' + kind.label + '</span>' +
      '<span class="pick-title">' + esc(l.title) + '</span>' +
      '<span class="pick-st ' + st.cls + '">' + st.label + '</span>' +
      '<em>' + esc(meta) + '</em></label>'
    };
  });
  /* 外部支持单：未关闭排前面，再按报单时间倒序；已关联的置顶 */
  const tSelSet = {};
  ticketSel.forEach(id => { tSelSet[id] = 1; });
  const tickets = (DATA.tickets || []).slice().sort((a, b) => {
    const oa = a.status === 'closed' ? 1 : 0, ob = b.status === 'closed' ? 1 : 0;
    if (oa !== ob) return oa - ob;
    return (Number(b.openedAt) || 0) - (Number(a.openedAt) || 0);
  });
  const tPool = tickets.filter(x => tSelSet[x.id])
    .concat(tickets.filter(x => !tSelSet[x.id]).slice(0, opt.limit || 80));
  tPool.forEach(t => {
    const proj = projectById(t.projectId);
    const on = ticketSel.indexOf(t.id) >= 0;
    const st = TICKET_STATUS[t.status] || TICKET_STATUS.open;
    const meta = (proj ? proj.name : '未关联项目') + ' · ' + (t.no ? '#' + t.no : '未编号');
    const tip = '外部支持单 · ' + st.label + '\n' + meta + '\n' + (t.title || '');
    items.push({ on: on, html:
      '<label class="pick-item' + (on ? ' on' : '') + (t.status === 'closed' ? ' is-closed' : '') + '" data-tip="' + esc(tip) + '">' +
      '<input type="checkbox" name="ticketIds" value="' + esc(t.id) + '"' + (on ? ' checked' : '') + '>' +
      '<span class="pick-kind tag-blue">支持单</span>' +
      '<span class="pick-title">' + esc(t.title || '') + '</span>' +
      '<span class="pick-st ' + st.cls + '">' + st.label + '</span>' +
      '<em>' + esc(meta) + '</em></label>'
    });
  });
  if (!items.length) return '<div class="pick-empty">还没有问题 / 待办 / 外部支持单，可在「问题跟进」「待办备忘」或「外部支持单」里新增</div>';
  return pickListShell(items, { placeholder: '筛选问题 / 待办 / 支持单 / 项目…' });
}

/* ---- 项目多地址：表单行 / 详情展示 ---- */
/* 一行地址 = 文本 + 说明。第一行为主地址（name="address"），与 client.address 同步并承载项目坐标；
   其余为附加地址，可删。两行都能边打边搜 / 地图选点，但附加地址只回填文字，不动项目坐标。 */
function projectAddrRowHtml(item, main) {
  item = item || {};
  const ph = amapKey()
    ? (main ? '输入主地址，边打边搜（高德），选中即带经纬度' : '输入地址，边打边搜（高德），选中即回填')
    : (main ? '省市区、街道、楼层 / 客户地址' : '另一处地址（省市区、街道门牌）');
  return '<div class="paddr-row" data-addr-row>' +
      '<div class="addr-cell">' +
        '<input ' + (main ? 'name="address" ' : 'data-addr-extra="1" ') + 'data-addr-input ' +
          'type="text" autocomplete="off" spellcheck="false" value="' + esc(item.text || '') + '" placeholder="' + ph + '">' +
        '<div class="addr-sug" data-addr-sug hidden></div>' +
      '</div>' +
      '<input class="paddr-note" data-addr-note type="text" maxlength="120" value="' + esc(item.note || '') +
        '" placeholder="说明，如：客户总部 / 机房 / 收货地址">' +
      '<button type="button" class="btn btn-sm" data-action="geo-pick" title="' +
        (main ? '搜索地址并在地图上选点，回填主地址与经纬度' : '搜索地址并在地图上选点，回填这处地址（项目坐标仍取主地址）') + '">' +
        icon('pin') + '地图选点</button>' +
      (main ? '' : '<button type="button" class="icon-btn" data-action="addr-remove" title="删除这处地址">' + icon('trash') + '</button>') +
    '</div>';
}
function projectAddrRowsHtml(p) {
  const c = (p && p.client) || {};
  const list = normalizeProjectAddresses(c, (p && p.address) || '');
  return list.map((x, i) => projectAddrRowHtml(x, i === 0)).join('');
}
/* 纯文本版：周报 / 导出 / 只读预览里把每处地址和说明串起来 */
function projectAddressesText(p) {
  const c = (p && p.client) || {};
  return normalizeProjectAddresses(c, (p && p.address) || '')
    .map(x => x.text + (x.note ? '（' + x.note + '）' : '')).filter(Boolean).join('；');
}
function addrAddRow(form) {
  const box = form && form.querySelector('[data-addr-list]');
  if (!box) return;
  box.insertAdjacentHTML('beforeend', projectAddrRowHtml({ text: '', note: '' }, false));
  const rows = box.querySelectorAll('[data-addr-row]');
  const last = rows[rows.length - 1];
  if (last) { const inp = last.querySelector('input[type="text"]'); if (inp) inp.focus(); }
}
function addrReadRows(form) {
  if (!form) return [{ text: '', note: '' }];
  const list = Array.prototype.map.call(form.querySelectorAll('[data-addr-row]'), r => ({
    text: String(((r.querySelector('[data-addr-input]') || {}).value) || '').trim(),
    note: String(((r.querySelector('[data-addr-note]') || {}).value) || '').trim()
  }));
  return list.length ? list : [{ text: '', note: '' }];
}
/* 详情页：一处一行，标注主/附加，说明用小字；主地址带地图链接与补全入口 */
function projectAddrDetailHtml(p) {
  const c = (p && p.client) || {};
  const list = normalizeProjectAddresses(c, (p && p.address) || '');
  const geo = geoOfProject(p);
  const rows = list.map((x, i) => {
    const text = x.text ? esc(x.text) : '<span class="muted">未填写</span>';
    const note = x.note ? '<span class="paddr-vnote">' + esc(x.note) + '</span>' : '';
    let extra = '';
    if (i === 0 && geo) {
      extra += '<span class="geo-inline"><a class="geo-link" href="' + esc(geoViewUrl(geo, p.name)) +
        '" target="_blank" rel="noopener">' + icon('pin') + fmtGeo(geo) + '</a></span>';
      if (addrLacksRegion(x.text)) {
        extra += '<span class="geo-inline"><button type="button" class="link-btn" data-action="fix-addr" data-id="' +
          esc(p.id) + '" title="按已存的坐标反查一次，把省市区补进主地址">补全地址</button></span>';
      }
    }
    return '<div class="paddr-v"><span class="paddr-vtag' + (i === 0 ? ' is-main' : '') + '">' +
      (i === 0 ? '主' : (i + 1)) + '</span><span class="paddr-vtext">' + text + '</span>' + note + extra + '</div>';
  });
  return rows.join('') || '<span class="muted">未填写</span>';
}
/* 详情页：资料文件夹。路径等宽、单行省略，操作钉在右边 ——
   路径长短差别很大，不截断会把这行信息卡撑歪。 */
function docPathHtml(p) {
  const raw = normDocPath(p && p.docPath);
  if (!raw) {
    return '<span class="muted">未填写</span>' +
      '<span class="docpath-hint">合同原件、图纸、安装包这类大文件留在本地；在「编辑」里填上文件夹，以后一点就回得去</span>';
  }
  const warn = looksLikeLocalPath(raw) ? ''
    : '<span class="docpath-warn" title="看起来不是绝对路径，可能打不开">注意：不像完整路径</span>';
  return '<div class="docpath">' +
    '<code class="docpath-text" title="' + esc(raw) + '">' + esc(raw) + '</code>' + warn +
    '<span class="docpath-acts">' +
      '<button type="button" class="link-btn" data-action="copy-docpath" data-id="' + esc(p.id) + '">复制路径</button>' +
      '<button type="button" class="link-btn" data-action="open-docpath" data-id="' + esc(p.id) + '">打开文件夹</button>' +
    '</span></div>';
}
/* 打开本地文件夹：浏览器不允许网页直跳 file://（Chrome 会报 Not allowed to load local resource），
   所以走服务端 localhost 唤起资源管理器。服务端不可用 / 没开这个能力时，
   退成「复制路径」—— 粘到资源管理器地址栏一样能进去，不留死按钮。 */
function openDocPath(id) {
  const p = projectById(id);
  const path = normDocPath(p && p.docPath);
  if (!path) { toast('这个项目还没填资料文件夹', 'warn'); return; }
  /* 打开不成时统一退成复制：按钮永远有反馈，不留死按钮 */
  const copyOut = msg => copyText(path, msg, null, '复制失败，可手动选中路径复制');
  if (!looksLikeLocalPath(path)) { copyOut('这不像完整路径，已复制'); return; }
  if (DB.mode() !== 'server') { copyOut('路径已复制，粘到资源管理器地址栏回车即可打开'); return; }
  fetch('/api/docpath/open', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: path })
  }).then(r => r.json().catch(() => ({}))).then(j => {
    if (j && j.ok) { toast('已打开文件夹'); return; }
    copyOut((j && j.error ? j.error + '；' : '') + '路径已复制，粘到资源管理器地址栏回车即可打开');
  }).catch(() => {
    copyOut('服务端没响应，路径已复制，粘到资源管理器地址栏即可');
  });
}

/* 浏览本机目录并回填资料文件夹：
   浏览器拿不到本地绝对路径，改由本机服务端列目录；整窗只列子目录，不读文件内容。
   叠在项目表单上层，选完 closeModal() 回到原表单，旁边那格已经填好。 */
async function openDocPathBrowser() {
  const input = document.querySelector('#formProject [name="docPath"]');
  if (!input) { toast('没有找到资料文件夹输入框', 'warn'); return; }
  if (DB.mode() !== 'server') { toast('本地目录浏览需要工作台服务运行；当前可直接手填路径', 'warn', 5000); return; }
  const st = { path: '', parent: '', dirs: [], truncated: false, error: '', loading: true };
  const m = document.getElementById('modal');
  /* 根目录时服务端直接返回盘符全路径，不能再往前面拼反斜杠；
     否则 C:\ 会被拼成 \C:\，后端按「不是绝对路径」拒掉，表现为点盘符进不去。 */
  const joinDir = (base, name) => !base ? name : base + (/[\\/]$/.test(base) ? '' : '\\') + name;

  function draw() {
    const rows = st.loading ? '<div class="empty" style="padding:18px">正在读取目录…</div>'
      : st.dirs.length
        ? st.dirs.map(d => '<button type="button" class="doc-browse-dir" data-path="' + esc(joinDir(st.path, d)) +
          '" title="' + esc(joinDir(st.path, d)) + '">' + icon('folder') + '<span>' + esc(d) + '</span></button>').join('')
        : '<div class="empty" style="padding:18px">' + (st.path ? '这个文件夹里没有子目录' : '没有可读的磁盘') + '</div>';
    const html = modalHead('浏览本地文件夹', '点目录进入，选好后自动填回项目档案；只读目录，不读取文件内容') +
      '<div class="modal-body doc-browse">' +
        '<div class="doc-browse-bar"><input id="docBrowsePath" value="' + esc(st.path) +
          '" placeholder="输入完整路径后点进入，例如 D:\\项目\\客户" spellcheck="false">' +
          '<button type="button" class="btn btn-sm" id="docBrowseGo">进入</button>' +
          '<button type="button" class="btn btn-sm" id="docBrowseUp"' + (st.parent ? '' : ' disabled') + '>上一级</button></div>' +
        (st.error ? '<div class="doc-browse-err">' + esc(st.error) + '</div>' : '') +
        '<div class="doc-browse-list">' + rows + '</div>' +
        (st.truncated ? '<div class="field-hint">目录太多，只列出前 500 个；可在上方输入完整路径进入</div>' : '') +
        '<div class="field-hint">「选定」填的是当前所在文件夹。要进到里面一层，先点上面的目录。</div>' +
      '</div>' +
      modalFoot('<button type="button" class="btn btn-ghost" id="docBrowseCancel">取消</button>' +
        '<button type="button" class="btn btn-primary" id="docBrowsePick"' + (st.path ? '' : ' disabled') + '>选定这个文件夹</button>');
    m.innerHTML = html;
    const $ = id => document.getElementById(id);
    $('docBrowseGo').onclick = () => load($('docBrowsePath').value.trim());
    $('docBrowsePath').onkeydown = e => { if (e.key === 'Enter') load($('docBrowsePath').value.trim()); };
    $('docBrowseUp').onclick = () => { if (st.parent) load(st.parent); };
    $('docBrowseCancel').onclick = () => closeModal();
    $('docBrowsePick').onclick = () => {
      if (!st.path) return;
      input.value = normDocPath(st.path);
      closeModal();
      toast('已填入资料文件夹：' + input.value);
    };
    Array.prototype.forEach.call(m.querySelectorAll('.doc-browse-dir'), b => {
      b.onclick = () => load(b.dataset.path);
    });
  }

  async function load(p) {
    st.loading = true; st.error = ''; st.path = p; draw();
    try {
      const r = await fetch('/api/docpath/list', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || (j && j.error)) throw new Error((j && j.error) || '读取目录失败');
      st.path = j.path || ''; st.parent = j.parent || '';
      st.dirs = j.dirs || []; st.truncated = !!j.truncated;
    } catch (e) {
      st.error = e.message || '读取目录失败'; st.dirs = [];
    }
    st.loading = false; draw();
  }

  openModalAbove(modalHead('浏览本地文件夹', '正在准备目录…') + '<div class="modal-body doc-browse">正在读取目录…</div>', true);
  await load(input.value.trim());
}

/* ============ 弹窗：项目 ============ */
function openProjectModal(id, opts) {
  const o = opts || {};
  if (!DATA.projects.length && !id) { /* 允许新建 */ }
  const p = id ? projectById(id) : null;
  const d = p || { name: '', code: '', manager: '', managerPhone: '', status: 'active', color: COLORS[0], startDate: todayKey(), dueDate: '', serviceStart: '', serviceEnd: '', note: '', client: {} };
  const c = d.client || {};
  const colors = COLORS.map(c => '<button type="button" class="color-pick ' + (c === d.color ? 'active' : '') + '" data-action="pick-color" data-color="' + c + '" style="background:' + c + '"></button>').join('');
  const html = modalHead(p ? '编辑项目档案' : '新建项目档案', '项目编号与项目经理必填；项目名称、客户名称可稍后回填；安排、问题与资产均挂在项目下') +
    '<form id="formProject" data-rid="' + esc(p ? p.id : '') + '"><div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label>项目名称 <span class="opt">可稍后回填</span></label><input name="name" value="' + esc(d.name) + '" placeholder="例如：星海集团 · 互联网出口防火墙割接"></div>' +
      '<div class="field"><label>项目编号 <span class="req">*</span></label><input name="code" required value="' + esc(d.code) + '" placeholder="XH-2026-01"></div>' +
      personFieldHtml('managerId', d.managerId || managerIdOf(d), { label: '项目经理', required: true, attr: 'data-manager-select', hint: '必须从人员档案中选择；电话会自动带出' }) +
      '<div class="field"><label>项目经理电话</label><input name="managerPhone" value="' + esc(d.managerPhone) + '" placeholder="选择经理后自动带出，可修改"></div>' +
      '<div class="field"><label>项目状态</label><select name="status">' + optionList(PROJ_STATUS, d.status) + '</select><div class="field-hint" id="projDoneHint" hidden></div></div>' +
      '<div class="field"><label>开始日期</label><input type="date" name="startDate" value="' + esc(d.startDate) + '"></div>' +
      '<div class="field"><label>预计完成</label><input type="date" name="dueDate" value="' + esc(d.dueDate) + '"></div>' +
      '<div class="field"><label>维保服务开始</label><input type="date" name="serviceStart" value="' + esc(d.serviceStart || '') + '">' +
        '<div class="field-hint">项目合同上的维保起算日；登记设备时自动带入</div></div>' +
      '<div class="field"><label>维保服务到期</label><input type="date" name="serviceEnd" value="' + esc(d.serviceEnd || '') + '">' +
        '<div class="field-hint">设备证书带来的维保期可一键同步到这里</div></div>' +
      '<div class="field full"><label>资料文件夹 <span class="opt">本地路径 · 可稍后填</span></label>' +
        '<div class="docpath-input-row"><input name="docPath" value="' + esc(d.docPath || '') + '" placeholder="D:\\项目\\2026-星海集团-防火墙割接" spellcheck="false">' +
        '<button type="button" class="btn btn-sm" data-action="docpath-browse" title="浏览本机文件夹，选中后自动填入">' + icon('folder') + '浏览本地</button></div>' +
        '<div class="field-hint">工作台存清单和状态，合同原件、图纸、安装包这些大文件留在本地这个文件夹里；填好后项目档案页可一键复制路径</div></div>' +
    '</div><div class="divider"></div><div class="sub-head">客户信息</div><div class="form-grid">' +
      '<div class="field"><label>客户名称 <span class="opt">可稍后回填</span></label><input name="company" value="' + esc(c.company) + '" placeholder="客户公司全称；可先留空，导入证书后按证书回填"></div>' +
      personFieldHtml('contactId', c.contactId || contactIdOf(c), {
        label: '客户联系人', emptyLabel: '暂不指定', attr: 'data-contact-select',
        filterType: 'customer', fullAdd: true, addType: 'customer',
        hint: '默认只列客户方人员；点「新增」填完整档案后自动选中'
      }) +
      '<div class="field"><label>联系电话</label><input name="phone" value="' + esc(c.phone) + '" placeholder="选择联系人后自动带出"></div>' +
      '<div class="field"><label>电子邮箱 <span class="opt">可多个</span></label><input name="email" value="' + esc(c.email) + '" placeholder="name@company.com，多个用、分隔"></div>' +
      '<div class="field full"><label>项目地址 <span class="opt">可多处，各带说明</span></label>' +
        '<div class="addr-list" data-addr-list>' + projectAddrRowsHtml(d) + '</div>' +
        '<button type="button" class="link-btn addr-add" data-action="addr-add">' + icon('plus') + '添加地址</button>' +
        '<input type="hidden" name="geoLng" value="' + (geoOfProject(d) ? geoOfProject(d).lng : '') + '">' +
        '<input type="hidden" name="geoLat" value="' + (geoOfProject(d) ? geoOfProject(d).lat : '') + '">' +
        '<div class="geo-line" data-geo-line>' + geoLineHtml(geoOfProject(d)) + '</div></div>' +
      '<div class="field full"><label>项目备注</label><textarea name="note" placeholder="交付范围、例会节奏、验收要求等">' + esc(d.note) + '</textarea></div>' +
      '<div class="field full"><label>标识颜色</label><div class="color-picks">' + colors + '<input type="hidden" name="color" id="projectColor" value="' + esc(d.color) + '"></div></div>' +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存项目</button>',
      p ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-project" data-id="' + esc(p.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  /* above：叠在设备表单/详情之上，建完档原样回到那一层，人填的一半不会丢 */
  (o.above ? openModalAbove : openModal)(html, true);
  /* 新建保持原来的大小；编辑已有档案字段多，才默认放大，右上角按钮同步显示「还原」 */
  const pm = document.getElementById('modal');
  if (p && pm && !pm.classList.contains('modal-max')) {
    pm.classList.add('modal-max');
    const mb = pm.querySelector('.modal-head [data-action="modal-max"]');
    if (mb) { mb.innerHTML = icon('shrink'); mb.title = '还原弹窗（Alt+Z）'; }
  }
  if (p) document.getElementById('formProject').dataset.editId = p.id;
  if (p) autoFillProjectAddr(document.getElementById('formProject'), p);
  /* 选择「已结项」时先看还有没有要收尾的安排和问题，别让结项结论和执行状态脱节 */
  const statusSel = document.querySelector('#formProject [name="status"]');
  const doneHint = document.getElementById('projDoneHint');
  const refreshDoneHint = () => {
    if (!statusSel || !doneHint) return;
    const done = statusSel.value === 'done';
    doneHint.hidden = !done;
    if (!done) return;
    const pend = projectClosurePending(p);
    if (!pend.total) {
      doneHint.className = 'field-hint hint-ok';
      doneHint.textContent = '没有未完成的安排或未关闭的问题，可以结项。';
      return;
    }
    const parts = [];
    if (pend.plans) parts.push(pend.plans + ' 项安排未完成');
    if (pend.logs) parts.push(pend.logs + ' 条问题未关闭');
    doneHint.className = 'field-hint hint-warn';
    doneHint.textContent = '还有 ' + parts.join('、') + '，结项后「关联自检」会持续提示；建议先收尾再结项。';
  };
  if (statusSel) {
    statusSel.addEventListener('change', refreshDoneHint);
    refreshDoneHint();
  }
}
/* 「查看档案」：排期时想确认这个项目的客户、经理、进度对不对。
   不切视图 —— 切到项目档案会把正在填的安排丢掉；这里叠一层只读卡片，
   关掉之后原样回到表单（openModalAbove 的压栈/出栈会把节点搬回去，输入的内容都还在）。 */
function openProjectPeekModal(id) {
  const p = projectById(id);
  if (!p) { toast('项目档案不存在，可能已被删除'); return; }
  const st = PROJ_STATUS[p.status] || PROJ_STATUS.active;
  const pc = progressOf(p.id);
  const ps = plansOf(p.id);
  const ls = logsOf(p.id);
  const members = participantsOf(p.id);
  const openIssueN = ls.filter(l => isIssue(l) && logOpen(l)).length;
  const openTodoN = ls.filter(l => l.kind === 'todo' && logOpen(l) && !isScheduled(l)).length;
  const rows = [
    ['项目名称', p.name], ['项目编号', p.code],
    ['项目经理', managerLabel(p)], ['经理电话', p.managerPhone],
    ['客户名称', p.client.company], ['客户联系人', p.client.contact],
    ['联系电话', p.client.phone], ['电子邮箱', p.client.email],
    ['项目地址', projectAddressesText(p)], ['开始日期', p.startDate],
    ['预计完成', p.dueDate], ['项目状态', st.label],
    ['资料文件夹', normDocPath(p.docPath)]
  ].map(([k, v]) => '<div class="info-item"><span class="info-label">' + k + '</span>' +
      '<span class="info-value">' + (k === '电子邮箱' && v
        ? String(v).split('、').filter(Boolean).map(e => '<div>' + esc(e) + '</div>').join('')
        : (v ? esc(v) : '<span class="muted">未填写</span>')) + '</span></div>').join('');
  const recent = ps.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
  const recentHtml = recent.length
    ? '<div class="peek-list">' + recent.map(x => {
        const xs = PLAN_STATUS[x.status] || PLAN_STATUS.todo;
        return '<div class="peek-row">' +
          '<span class="peek-date">' + esc(fmtCN(x.date)) + '</span>' +
          '<span class="tag ' + PLAN_PERIOD[periodOf(x)].cls + '">' + PLAN_PERIOD[periodOf(x)].label + '</span>' +
          '<span class="peek-tx">' + esc(x.title) + '</span>' +
          '<span class="tag ' + xs.cls + '">' + xs.label + '</span></div>';
      }).join('') + '</div>'
    : '<div class="muted" style="font-size:12px">还没有为这个项目排过安排</div>';
  const html = modalHead('项目档案 · ' + esc(p.name),
      '只读预览：' + esc(p.code || '无编号') + ' · 经理 ' + esc(managerLabel(p) || '未填写') +
      ' · 客户 ' + esc(p.client.company || '未填写')) +
    '<div class="modal-body">' +
      '<div class="detail-chips">' +
        '<span class="chip">进度 ' + pc + '%</span>' +
        '<span class="chip">' + ps.length + ' 项安排</span>' +
        '<span class="chip' + (openIssueN ? ' chip-warn' : '') + '">未闭环问题 ' + openIssueN + '</span>' +
        '<span class="chip">待办 ' + openTodoN + '</span>' +
        '<span class="chip">' + members.length + ' 位参与人员</span>' +
        '<span class="chip">' + assetsOf(p.id).length + ' 台设备</span>' +
        '<span class="chip">' + accountsOf(p.id).length + ' 个账号</span>' +
        '<span class="tag ' + st.cls + '">' + st.label + '</span>' +
      '</div>' +
      '<div class="progress-line" style="margin:10px 0 4px"><i style="width:' + pc + '%;background:' + esc(p.color) + '"></i></div>' +
      '<div class="divider"></div>' +
      '<div class="info-grid">' + rows + '</div>' +
      (p.note ? '<div class="info-note"><b>项目备注：</b>' + nl(p.note) + '</div>' : '') +
      '<div class="divider"></div>' +
      '<div class="sub-head">最近的安排 <span class="sub-note">点一行可以直接打开那条安排（会先离开当前表单）</span></div>' +
      recentHtml +
    '</div>' +
    '<div class="modal-foot">' +
      '<button class="btn" data-action="close-modal">关闭</button>' +
      '<button class="btn btn-primary" data-action="proj-peek-full" data-project="' + esc(p.id) + '">打开完整档案</button>' +
    '</div>';
  openModalAbove(html, true);
}
/* 切换项目：档案页不再常驻左侧列表，改用这个弹窗 —— 输入即筛，回车直接进第一条 */
function openProjectSwitchModal() {
  const cur = projectById(state.selectedProjectId);
  const act = projectActivityMap();
  const list = sortProjectsByActivity(DATA.projects);
  const rows = list.map(x => {
    const at = act.get(x.id) || 0;
    const on = cur && cur.id === x.id;
    return '<button type="button" class="proj-switch-row' + (on ? ' is-cur' : '') + '"' +
      ' data-action="switch-project-pick" data-proj-switch-row data-id="' + esc(x.id) + '" data-search="' + esc(projectSearchText(x)) + '"' +
      ' title="' + esc(x.name) + '">' +
      '<i class="dot" style="background:' + esc(x.color) + '"></i>' +
      '<span class="proj-switch-main"><b>' + esc(x.name) + '</b>' +
        '<small>' + esc([x.code || '无编号', '经理 ' + (managerLabel(x) || '未填写'), x.client.company || '未填写客户名称'].join(' · ')) + '</small></span>' +
      '<span class="proj-switch-act">' + esc(at ? fmtAgo(at) : '暂无活动') + '</span>' +
      (on ? '<span class="tag tag-blue">当前</span>' : '') +
    '</button>';
  }).join('') || emptyBox('还没有项目档案', '先在项目档案里新建一个项目');
  const html = modalHead('切换项目', '共 ' + list.length + ' 个 · 输入名称 / 编号 / 经理 / 客户直接筛，回车进第一条') +
    '<div class="modal-body">' +
      '<input class="project-search proj-switch-search" type="search" data-proj-switch-search autocomplete="off" spellcheck="false"' +
        ' placeholder="搜索项目名称 / 编号 / 项目经理 / 客户名称 / 参与人员">' +
      '<div class="proj-switch-list" data-proj-switch-list>' + rows + '</div>' +
      '<div class="combo-empty" data-proj-switch-empty hidden>没有匹配的项目档案</div>' +
    '</div>' +
    modalFoot('<button class="btn" data-action="close-modal">关闭</button>');
  openModalAbove(html, true);
  const inp = document.querySelector('[data-proj-switch-search]');
  if (inp) {
    inp.focus();
    inp.addEventListener('input', () => filterProjSwitch(inp));
    inp.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const first = document.querySelector('[data-proj-switch-list] [data-proj-switch-row]:not([hidden])');
      if (first) { e.preventDefault(); pickProjectSwitch(first.dataset.id); }
    });
  }
}
/* 弹窗内实时过滤：只切显隐，不重绘，输入焦点不丢 */
function filterProjSwitch(input) {
  const body = input.closest('.modal-body') || document;
  const list = body.querySelector('[data-proj-switch-list]');
  if (!list) return;
  const s = String(input.value || '').trim().toLowerCase();
  let n = 0;
  list.querySelectorAll('[data-proj-switch-row]').forEach(row => {
    const hit = !s || String(row.dataset.search || '').indexOf(s) >= 0;
    row.hidden = !hit;
    if (hit) n++;
  });
  const empty = body.querySelector('[data-proj-switch-empty]');
  if (empty) empty.hidden = n > 0;
}
function pickProjectSwitch(id) {
  if (!projectById(id)) { toast('项目档案不存在，可能已被删除'); return; }
  state.selectedProjectId = id;
  state.projectView = 'detail';
  closeModal();
  render();
}
/* 从「新增安排」里跳转去建档案：保存后自动回到安排弹窗并选中新建的档案 */
function openProjectModalFromPlan(date) {
  openProjectModal();
  const f = document.getElementById('formProject');
  if (f) { f.dataset.fromPlan = '1'; f.dataset.planDate = date || ''; }
}
/* 证书客户在台账里没有对应项目：就地开一个建档弹窗，客户名称先填好。
   inForm = 设备表单里发起（建完只更新下拉）；否则是设备详情里发起（建完把设备改挂过去） */
function openProjectForCustomer(customer, assetId, inForm) {
  openProjectModal(null, { above: true });
  const f = document.getElementById('formProject');
  if (!f) return;
  f.dataset.fromLicCustomer = customer || '';
  f.dataset.fromLicAsset = assetId || '';
  f.dataset.fromLicForm = inForm ? '1' : '';
  const co = f.querySelector('[name="company"]');
  if (co && customer) { co.value = customer; co.classList.add('field-filled'); }
  const nm = f.querySelector('[name="name"]');
  if (nm) { nm.placeholder = (customer || '客户名称') + ' · 项目名称'; nm.focus(); }
}

/* ============ 弹窗：交付模板 ============ */
function templatePlanChips(t) {
  return (t.plans || []).slice(0, 4).map(p => {
    const off = p.offset === 0 ? '当天' : (p.offset > 0 ? '+' + p.offset + ' 天' : p.offset + ' 天');
    return '<span>' + esc(off + ' · ' + mdText(p.title)) + '</span>';
  }).join('');
}
function templateCardHtml(t) {
  const cat = TEMPLATE_CAT[t.category] || TEMPLATE_CAT.custom;
  return '<div class="tpl-card">' +
    '<div class="tpl-card-top"><div class="tpl-name">' + esc(t.name) + '</div>' +
      '<span class="tag ' + cat.cls + '">' + cat.label + '</span></div>' +
    '<div class="tpl-summary">' + esc(t.summary || '未填写模板说明') + '</div>' +
    '<div class="tpl-meta">' + (t.plans || []).length + ' 项工作安排 · ' + (t.checklist || []).length + ' 项检查清单</div>' +
    ((t.plans || []).length ? '<div class="tpl-plan-chips">' + templatePlanChips(t) + '</div>' : '') +
    '<div class="tpl-actions">' +
      '<button class="btn btn-sm btn-primary" data-action="use-template" data-id="' + esc(t.id) + '">' + icon('plus') + '套用并新建项目</button>' +
      '<button class="icon-btn" data-action="edit-template" data-id="' + esc(t.id) + '" title="编辑模板">' + icon('edit') + '</button>' +
      '<button class="icon-btn" data-action="delete-template" data-id="' + esc(t.id) + '" title="删除模板">' + icon('trash') + '</button>' +
    '</div></div>';
}
function openTemplatePicker() {
  const list = DATA.templates || [];
  const body = list.length
    ? '<div class="tpl-grid">' + list.map(templateCardHtml).join('') + '</div>'
    : emptyBox('还没有交付模板', '新建一套模板，把常用项目的阶段、安排和检查清单固定下来');
  const html = modalHead('从模板新建项目', '选择一套交付模板，按项目开始日期自动铺开工作安排，检查清单写入项目备注') +
    '<div class="modal-body">' + body +
      '<div class="hint-bar">模板只生成安排骨架，不会复制项目、客户或人员；生成后仍可逐条修改日期与人员。</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn btn-primary" data-action="new-template">' + icon('plus') + '新建模板</button>');
  openModal(html, 'xl');
}
function openTemplateForm(id) {
  const t = id ? templateById(id) : null;
  const d = t || { name: '', category: 'custom', summary: '', note: '', plans: [], checklist: [] };
  const html = modalHead(t ? '编辑交付模板' : '新建交付模板',
    '把固定动作写成「第几天 + 时段 + 工作内容」，新建项目时一次生成') +
    '<form id="formTemplate"><input type="hidden" name="id" value="' + esc(t ? t.id : '') + '">' +
      '<div class="modal-body"><div class="form-grid">' +
        '<div class="field full"><label>模板名称 <span class="req">*</span></label>' +
          '<input name="name" required value="' + esc(d.name) + '" placeholder="例如：防火墙割接（标准）"></div>' +
        '<div class="field"><label>分类</label><select name="category">' + optionList(TEMPLATE_CAT, d.category) + '</select></div>' +
        '<div class="field"><label>说明</label>' +
          '<input name="summary" value="' + esc(d.summary) + '" placeholder="一句话说明适用场景"></div>' +
        '<div class="field full"><label>模板备注</label>' +
          '<textarea name="note" placeholder="交付范围、关键控制点、例会节奏等">' + esc(d.note) + '</textarea></div>' +
        '<div class="field full"><label>工作安排 <span class="req">*</span></label>' +
          '<textarea name="plans" style="min-height:180px" spellcheck="false" placeholder="+0 | 全天 | 现场勘察与信息收集 | 8 | 交付要点&#10;+1 | 上午 | 方案评审 | 4">' +
            esc(TemplateLogic.serializePlans(d.plans)) + '</textarea>' +
          '<div class="field-hint">每行一条：相对开始日期的天数 | 时段（上午 / 下午 / 晚上 / 全天）| 工作内容 | 工时 | 交付要点；工时可省略。</div></div>' +
        '<div class="field full"><label>交付检查清单</label>' +
          '<textarea name="checklist" style="min-height:120px" placeholder="每行一条，套用模板时写入项目备注">' +
            esc((d.checklist || []).join('\n')) + '</textarea></div>' +
      '</div></div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="submit" class="btn btn-primary">' + icon('check') + (t ? '保存修改' : '保存模板') + '</button>') +
    '</form>';
  openModal(html, true);
}
/* 套用模板：先打开新建项目表单，把模板备注与检查清单填进去，保存时再生成安排 */
function useTemplate(id) {
  const t = templateById(id);
  if (!t) { toast('模板不存在'); return; }
  closeModal();
  openProjectModal();
  const f = document.getElementById('formProject');
  if (!f) return;
  f.dataset.templateId = t.id;
  const note = f.elements['note'];
  const noteText = TemplateLogic.noteWithChecklist(t);
  if (note && !String(note.value || '').trim()) note.value = noteText;
  const body = f.querySelector('.modal-body');
  if (body) {
    body.insertAdjacentHTML('afterbegin',
      '<div class="tpl-banner">' + icon('clipboard') +
        '<div><b>已套用模板：' + esc(t.name) + '</b>' +
          '<span>保存后按开始日期生成 ' + (t.plans || []).length + ' 项工作安排，检查清单已写入项目备注</span></div>' +
        '<button type="button" class="link-btn" data-action="clear-template">取消套用</button></div>');
  }
  toast('已套用模板「' + t.name + '」，填写项目信息后保存');
}
function clearProjectTemplate() {
  const f = document.getElementById('formProject');
  if (!f) return;
  delete f.dataset.templateId;
  const banner = f.querySelector('.tpl-banner');
  if (banner) banner.remove();
  toast('已取消套用模板，项目备注保留当前内容');
}
/* 生成安排：日期 = 项目开始日期 + 模板偏移；工时写入「日期 + 时段」槽 */
function applyTemplateToProject(p, tpl) {
  if (!p || !tpl) return 0;
  const list = TemplateLogic.plansForProject(tpl, p.startDate || todayKey());
  list.forEach(x => {
    const plan = {
      id: uid(), projectId: p.id, date: x.date, title: x.title, status: 'todo',
      period: x.period, staff: '', staffIds: [], caseNote: x.caseNote, leftover: '',
      checkin: '', dispatch: '', ticket: '', reviewNote: '', reviewedAt: null,
      reviewerId: '', confirmedAt: null, confirmedBy: '', note: '',
      hours: 0, issueIds: [], ticketIds: [], batchId: '', dispatchedAt: null, ticketNo: '', submittedAt: null,
      createdAt: Date.now()
    };
    DATA.plans.push(plan);
    /* 时段工时是全站按「日期 + 时段」共享的：槽里已经有别人的工时就不覆盖，
       只把模板工时写进空槽，避免新建项目顺手改掉同段其他项目的工时 */
    if (x.hours > 0 && !(SettleCore.slotHours(DATA, plan) > 0) && !slotReviewLocked(plan))
      SettleCore.setSlotHours(DATA, plan, x.hours);
  });
  if (list.length) {
    logEvent('project', '按交付模板「' + tpl.name + '」生成 ' + list.length + ' 项工作安排',
      [{ type: 'project', id: p.id }], { type: 'project', id: p.id });
  }
  return list.length;
}
async function deleteTemplate(id) {
  const t = templateById(id);
  if (!t) return;
  if (!await askConfirm('删除交付模板「' + t.name + '」？\n已经按它生成的项目与安排不受影响。')) return;
  DATA.templates = (DATA.templates || []).filter(x => x.id !== id);
  DATA.templatesSeeded = true;
  save();
  render();
  openTemplatePicker();
  toast('已删除模板「' + t.name + '」');
}

/* ============ 项目维保服务期 ↔ 设备维保期：带入与反向同步 ============ */
/* 项目档案存「合同上的维保服务期」，设备存「证书上的维保期」。两端各有来源，
   谁也不该悄悄把对方改掉——带入只填空，不一致摆出来让人决定用哪边。 */
function svcRangeText(r) {
  r = r || {};
  return (r.start || '未填起算日') + ' → ' + (r.end || '未填到期日');
}
function svcRangeEqual(a, b) {
  return String((a || {}).start || '') === String((b || {}).start || '') &&
    String((a || {}).end || '') === String((b || {}).end || '');
}
function svcRangeHintHtml(form, a) {
  const sel = form ? form.querySelector('[name="projectId"]') : null;
  const p = projectById(a ? a.projectId : (sel ? sel.value : ''));
  if (!p) return '';
  const pr = { start: p.serviceStart || '', end: p.serviceEnd || '' };
  const dr = a ? { start: a.warrantyStart || '', end: a.warrantyEnd || '' } : {
    start: String((form.querySelector('[name="warrantyStart"]') || {}).value || '').trim(),
    end: String((form.querySelector('[name="warrantyEnd"]') || {}).value || '').trim()
  };
  const hasP = !!(pr.start || pr.end), hasD = !!(dr.start || dr.end);
  const pid = esc(p.id), pname = esc(p.name);
  if (!hasP && !hasD) return '';
  const upBtn = '<button type="button" class="link-btn" data-action="svc-update-project"' +
    (a ? ' data-id="' + esc(a.id) + '"' : '') + '>用设备维保期更新项目档案</button>';
  if (hasP && hasD && svcRangeEqual(pr, dr)) {
    return '<div class="svc-hint svc-hint-ok">' + icon('check') +
      '<span>与项目「' + pname + '」的维保服务期一致：' + esc(svcRangeText(pr)) + '</span></div>';
  }
  if (hasP && hasD) {
    return '<div class="svc-hint svc-hint-warn">' + icon('info') + '<span>维保期不一致：设备 <b>' +
      esc(svcRangeText(dr)) + '</b>，项目「' + pname + '」<b>' + esc(svcRangeText(pr)) +
      '</b>。请确认按哪边为准。</span>' +
      '<span class="svc-hint-acts">' + (a ? '' : '<button type="button" class="link-btn" data-action="svc-apply-project">用项目服务期覆盖设备</button>') +
      upBtn + '</span></div>';
  }
  if (hasP && !hasD) {
    return '<div class="svc-hint svc-hint-ok">' + icon('check') +
      '<span>' + (a ? '项目' : '已带入项目') + '「' + pname + '」的维保服务期：' + esc(svcRangeText(pr)) +
      (a ? '；这台设备还没填维保期' : '') + '</span></div>';
  }
  return '<div class="svc-hint svc-hint-warn">' + icon('info') +
    '<span>证书维保期 ' + esc(svcRangeText(dr)) + '，项目「' + pname + '」还没设维保服务期。</span>' +
    '<span class="svc-hint-acts">' + upBtn + '</span></div>';
}
/* 项目服务期带入设备表单：只填空字段，已有值（人手填 / 证书带来）一律不覆盖 */
function svcFillFromProject(sel) {
  const form = document.getElementById('formAsset');
  if (!form || !sel) return;
  const p = projectById(sel.value);
  if (!p || (!(p.serviceStart || p.serviceEnd))) { svcRefreshHint(); return; }
  let filled = '';
  [['warrantyStart', p.serviceStart], ['warrantyEnd', p.serviceEnd]].forEach(([name, val]) => {
    const inp = form.querySelector('[name="' + name + '"]');
    if (inp && !String(inp.value || '').trim() && val) {
      inp.value = val; inp.classList.add('field-filled'); inp.dataset.svcAuto = '1';
      filled += (filled ? ' / ' : '') + name;
    }
  });
  svcRefreshHint();
  return filled;
}
function svcRefreshHint(a) {
  const form = document.getElementById('formAsset');
  const box = document.getElementById('svcRangeHint');
  if (box) box.innerHTML = svcRangeHintHtml(form, a);
}
/* 把设备当前维保期写回项目档案（证书带来的范围要能更新项目） */
async function svcUpdateProject(a) {
  const form = document.getElementById('formAsset');
  const sel = form ? form.querySelector('[name="projectId"]') : null;
  const p = projectById(a ? a.projectId : (sel ? sel.value : ''));
  if (!p) { toast('请先选择关联项目'); return; }
  const r = a ? { start: a.warrantyStart || '', end: a.warrantyEnd || '' } : {
    start: String((form.querySelector('[name="warrantyStart"]') || {}).value || '').trim(),
    end: String((form.querySelector('[name="warrantyEnd"]') || {}).value || '').trim()
  };
  if (!r.start && !r.end) { toast('设备还没有维保期，无法更新项目'); return; }
  if (svcRangeEqual({ start: p.serviceStart, end: p.serviceEnd }, r)) { toast('项目档案里的维保服务期已经是这个值'); return; }
  const old = svcRangeText({ start: p.serviceStart, end: p.serviceEnd });
  p.serviceStart = r.start; p.serviceEnd = r.end;
  logEvent('project', '更新维保服务期：' + old + ' → ' + svcRangeText(r),
    [{ type: 'project', id: p.id }], { type: 'project', id: p.id });
  if (!await save()) { toast('更新未保存：' + DB.status.error); return; }
  toast('项目「' + p.name + '」的维保服务期已更新');
  svcRefreshHint(a);
  if (a) openAssetDetail(a.id);
}
/* 项目维保期覆盖设备表单的两个日期（用户明确点了「用项目」才做） */
function svcApplyProjectToForm() {
  const form = document.getElementById('formAsset');
  const sel = form && form.querySelector('[name="projectId"]');
  const p = sel ? projectById(sel.value) : null;
  if (!form || !p) return;
  [['warrantyStart', p.serviceStart], ['warrantyEnd', p.serviceEnd]].forEach(([name, val]) => {
    const inp = form.querySelector('[name="' + name + '"]');
    if (inp && val) { inp.value = val; inp.classList.add('field-filled'); }
  });
  svcRefreshHint();
  toast('已按项目档案的维保服务期填入设备');
}

/* ============ 证书客户名 ↔ 项目客户名 一致性 ============
   客户名只有项目一处可写，证书上的是只读事实，所以只给「证书 → 项目」一个回填方向
   （与维保期双向覆盖不同）。一致给绿、不一致给黄，跟 svcRangeHint 同一个口径。 */
function custCertName(a) {
  if (a) return licCustomerOfAsset(a);
  const top = licNewestOf(pendingLic.filter(x => x && x.parsed));
  const p = top && top.parsed;
  return p ? (p.customer || p.subject || '') : '';
}
function custNameHintHtml(form, a) {
  const cert = custCertName(a);
  if (!cert) return '';
  const sel = form ? form.querySelector('[name="projectId"]') : null;
  const p = projectById(a ? a.projectId : (sel ? sel.value : ''));
  if (!p) return '';
  const co = String((p.client && p.client.company) || '').trim();
  const btn = '<button type="button" class="link-btn" data-action="cust-update-project"' +
    (a ? ' data-id="' + esc(a.id) + '"' : '') + '>用证书客户名更新项目档案</button>';
  if (customerLike(cert, co)) {
    return '<div class="svc-hint svc-hint-ok">' + icon('check') +
      '<span>证书客户名与项目「' + esc(p.name) + '」一致：<b>' + esc(co || cert) + '</b></span></div>';
  }
  if (!co) {
    return '<div class="svc-hint svc-hint-warn">' + icon('info') +
      '<span>证书授权给 <b>' + esc(cert) + '</b>，项目「' + esc(p.name) + '」还没填客户名称。</span>' +
      '<span class="svc-hint-acts">' + btn + '</span></div>';
  }
  return '<div class="svc-hint svc-hint-warn">' + icon('info') +
    '<span>客户名不一致：证书 <b>' + esc(cert) + '</b>，项目「' + esc(p.name) + '」<b>' + esc(co) +
    '</b>。项目客户名可留空，或按证书回填。</span>' +
    '<span class="svc-hint-acts">' + btn + '</span></div>';
}
function custRefreshHint(a) {
  const form = document.getElementById('formAsset');
  const box = document.getElementById('custNameHint');
  if (box) box.innerHTML = custNameHintHtml(form, a);
}
/* 把证书上的客户名写回项目档案（只回填项目，不改证书/设备） */
async function custUpdateProject(a) {
  const form = document.getElementById('formAsset');
  const sel = form ? form.querySelector('[name="projectId"]') : null;
  const p = projectById(a ? a.projectId : (sel ? sel.value : ''));
  if (!p) { toast('请先选择关联项目'); return; }
  const cert = custCertName(a);
  if (!cert) { toast('证书里没有客户名，无法回填'); return; }
  const old = String((p.client && p.client.company) || '').trim();
  if (customerLike(cert, old)) { toast('项目客户名与证书已一致，无需更新'); return; }
  p.client = p.client || {};
  p.client.company = cert;
  logEvent('project', '按证书回填客户名：' + (old || '（空）') + ' → ' + cert,
    [{ type: 'project', id: p.id }], { type: 'project', id: p.id });
  if (!await save()) {
    p.client.company = old;
    toast('回填未保存：' + DB.status.error); return;
  }
  /* 下拉里的「客户 · 项目 · 编号」文字要跟着变，设备详情里的客户告警也要重算 */
  document.querySelectorAll('select').forEach(s => {
    Array.prototype.forEach.call(s.options || [], opt => {
      if (opt.value === p.id && opt.textContent !== projectOptionText(p)) opt.textContent = projectOptionText(p);
      if (opt.value === p.id) opt.setAttribute('data-cust', cert);
    });
  });
  uiSyncAll();
  toast('项目「' + p.name + '」的客户名称已按证书回填');
  custRefreshHint(a);
  refreshLicCustomerZone();
}

/* ============ 弹窗：硬件资产 ============ */
/* 实施阶段下拉：顺序即活动顺序（待到货 → 待上架 → 实施中 → 待验收 → 维保中 → 已停用）。
   默认空着 —— 新设备让流程自己从「待到货」起步，别替人先选一个 */
function assetStageOptions(sel) {
  return '<option value="">— 不指定（按流程从「待到货」开始）—</option>' +
    Object.keys(ASSET_STAGE).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' +
      esc(ASSET_STAGE[k].label) + '</option>').join('');
}
function openAssetModal(id, presetProject) {
  if (!DATA.projects.length) { toast('请先新建一个项目'); openProjectModal(); return; }
  const a = id ? assetById(id) : null;
  if (pendingLic.length) dropPendingLic();
  const d = a || {
    projectId: presetProject || '', category: '', brand: '', model: '', sn: '', hash: '',
    assetNo: '', quantity: 1, stage: 'toArrive', location: '', firmware: '', ip: '',
    swVersion: '', sigVersion: '', licType: '', svcLevel: '',
    warrantyStart: '', warrantyEnd: '', owner: '', note: ''
  };
  /* 产品类别 / 品牌都不限定死：证书带来的 ADS / COLLAPSAR 等代号、手输的厂商名，
     输入过就进候选，下次打开可直接下拉选 */
  const catList = assetCandidateList('category');
  const brandList = assetCandidateList('brand');
  /* 长表单按「归属 → 产品 → 维保 → 授权」分段，别让二十个字段糊成一片 */
  const sec = (num, title, desc, inner) =>
    '<div class="form-section"><div class="fs-head"><span class="fs-num">' + num + '</span>' + title +
      (desc ? '<span class="fs-desc">' + desc + '</span>' : '') +
    '</div><div class="form-grid">' + inner + '</div></div>';
  const html = modalHead(a ? '编辑硬件资产' : '登记硬件资产', '序列号 SN 是设备的唯一标识：查找、去重、对账都以它为准') +
    '<form id="formAsset" data-rid="' + esc(a ? a.id : '') + '"><div class="modal-body">' +
      '<datalist id="assetCatList">' + catList.map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist>' +
      '<datalist id="assetBrandList">' + brandList.map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist>' +
      '<datalist id="licTypeList">' + LICENSE_TYPES.map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist>' +
      '<datalist id="svcLevelList">' + SERVICE_LEVELS.map(c => '<option value="' + esc(c) + '"></option>').join('') + '</datalist>' +
      sec('1', '归属与标识', '先确认这台设备属于哪个客户项目',
        '<div class="field"><label>关联项目 <span class="req">*</span></label><select name="projectId">' + projectOptions(d.projectId, true, '— 请选择项目 —') + '</select>' +
          '<div class="lic-customer-box" id="licCustomerHint">导入 License 时按证书里的客户名称自动匹配项目；匹配不到会提示先建档</div></div>' +
        '<div class="field full"><div id="custNameHint" class="svc-hint-box"></div></div>' +
        '<div class="field"><label>实施阶段</label><select name="stage">' +
          assetStageOptions(a ? stageOf(a) : '') + '</select>' +
          '<div class="field-hint">' + (a
            ? '可直接改选阶段，改动会记一条「编辑时调整」的阶段履历；按流程推进仍推荐用「标记完成」'
            : '默认不选，按流程从「待到货」开始；已经在实施 / 维保中的设备可以直接选当前阶段') + '</div></div>' +
        '<div class="field"><label>序列号 SN <span class="req">*</span></label><input name="sn" required value="' + esc(d.sn) + '" placeholder="出厂序列号，全库唯一">' +
          '<div class="field-hint">同一 SN 不能登记两次；SN 录错可直接改，历史关联不会断</div></div>' +
        '<div class="field"><label>设备指纹 HASH</label><input name="hash" value="' + esc(d.hash) + '" placeholder="如 BB7B-4063-CABC-7EA3">' +
          '<div class="field-hint">授权证书里的 hash 值，导入 License 时自动带入</div></div>' +
        '<div class="field"><label>资产编号</label><input name="assetNo" value="' + esc(d.assetNo) + '" placeholder="内部编号，如 XH-HW-001">' +
          '<div class="field-hint">内部编号可重复使用，不作为唯一依据</div></div>') +
      sec('2', '产品与部署', '设备型号选填，证书里的产品类别会自动带入',
        '<div class="field"><label>产品类别</label>' +
          listInputHtml('category', d.category, 'assetCatList', { placeholder: '例如：ADS / 服务器 / WAF V6', history: 'category' }) +
          '<div class="field-hint">可直接输入，也可点右侧箭头从候选里选；输入过的值自动记住，下次直接下拉选</div></div>' +
        '<div class="field"><label>品牌 / 厂商</label>' +
          listInputHtml('brand', d.brand, 'assetBrandList', { placeholder: '例如：绿盟 / 华为 / 戴尔', history: 'brand' }) +
          '<div class="field-hint">同样支持手填与下拉，输入过的厂商名会成为下次的候选项</div></div>' +
        '<div class="field"><label>设备型号 <span class="opt">选填</span></label><input name="model" value="' + esc(d.model) + '" placeholder="例如：PowerEdge R750">' +
          '<div class="field-hint">证书里没有具体机型，留空也能保存</div></div>' +
        '<div class="field"><label>数量</label><input type="number" min="1" name="quantity" value="' + esc(d.quantity || 1) + '"></div>' +
        personFieldHtml('ownerId', d.ownerId || ownerIdOf(d), { label: '责任人', hint: '从人员档案中选择设备责任人' }) +
        '<div class="field"><label>安装位置</label><input name="location" value="' + esc(d.location) + '" placeholder="机房 / 库区 / 楼层"></div>' +
        '<div class="field"><label>IP / 网络标识</label><input name="ip" value="' + esc(d.ip) + '" placeholder="10.20.1.20"></div>' +
        '<div class="field"><label>固件 / 系统版本</label><input name="firmware" value="' + esc(d.firmware) + '" placeholder="可选"></div>' +
        '<div class="field"><label>软件版本</label><input name="swVersion" value="' + esc(d.swVersion) + '" placeholder="例如：V6.0.7 R2">' +
          '<div class="field-hint">管理面 / 业务软件版本，交付验收时按合同版本核对</div></div>' +
        '<div class="field"><label>特征库 / 规则库版本</label><input name="sigVersion" value="' + esc(d.sigVersion) + '" placeholder="例如：20260601 或 IPS-2026.06.01">' +
          '<div class="field-hint">升级或联调后回填，用来确认特征库真的更新生效了</div></div>') +
      sec('3', '授权与维保', '授权类型决定到期后能不能继续跑，服务等级决定出问题多久到场',
        '<div class="field"><label>授权类型</label><input name="licType" list="licTypeList" value="' + esc(d.licType) + '" placeholder="永久授权 / 订阅制 / 试用">' +
          '<div class="field-hint">订阅制到期后设备功能会停用，到期跟进里会单独提醒</div></div>' +
        '<div class="field"><label>维保服务等级</label><input name="svcLevel" list="svcLevelList" value="' + esc(d.svcLevel) + '" placeholder="例如：金牌 7×24×4">' +
          '<div class="field-hint">按合同填，常见：金牌 7×24×4、银牌 5×8×NBD、标准原厂保修</div></div>' +
        '<div class="field"><label>维保开始</label><input type="date" name="warrantyStart" value="' + esc(d.warrantyStart) + '">' +
          '<div class="field-hint">证书里的生效日（begin）自动带入；没填时验收日兜底</div></div>' +
        '<div class="field"><label>维保到期</label><input type="date" name="warrantyEnd" value="' + esc(d.warrantyEnd) + '">' +
          '<div class="field-hint">证书里的到期日（end）自动带入；续保或特殊合同时手工改</div></div>' +
        '<div class="field full"><div id="svcRangeHint" class="svc-hint-box"></div></div>' +
        '<div class="field full"><label>备注</label><textarea name="note" placeholder="配置、随机附件、维保联系人等">' + esc(d.note) + '</textarea></div>') +
      '<div class="form-section"><div class="fs-head"><span class="fs-num">4</span>License / 授权文件' +
        '<span class="section-count" id="licCount">' + (a ? assetLicCount(a) : 0) + '</span>' +
        '<span class="fs-desc">可传多份，以生效日最新的为准</span></div>' +
        '<div class="lic-box" id="licBox" data-asset-id="' + esc(a ? a.id : '') + '">' + (a ? licListHtml(a) : licPendingHtml()) + '</div>' +
        '<div id="licRoute">' + (a ? '' : licRouteHtml()) + '</div>' +
        '<div id="licRejectZone">' + licRejectHtml() + '</div>' +
        '<div class="lic-bar">' +
          '<label class="lic-upload">' + icon('upload') + '上传 License<input type="file" multiple data-lic-upload accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.cer,.crt,.pem,.key,.pfx,.p12,.lic,.txt,.xml,.doc,.docx,.xls,.xlsx,.zip,.rar,.7z" hidden></label>' +
          '<span class="lic-hint">单个不超过 ' + fmtBytes(LIC_MAX_BYTES) + '；可传多份，以生效日最新的为准。后续证书按 SN↔SN、HASH↔HASH 核对，任一不一致就不入库；解析不出来的文件也会保留，生效 / 到期日手动填写；原文件按当前存储模式保存（服务端或本机），导出 .sqlite 只含清单不含文件本体。</span>' +
        '</div></div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存设备</button>',
      a ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-asset" data-id="' + esc(a.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  openModal(html, 'xl');
  const projSel = document.querySelector('#formAsset [name="projectId"]');
  /* 人一旦自己动过项目下拉，导入证书就不再自动改它 */
  if (projSel) projSel.addEventListener('change', () => {
    projSel.dataset.touched = '1';
    svcFillFromProject(projSel);
    custRefreshHint(a);   /* 客户名一致性按新选的项目重算 */
  });
  /* 人手改了维保日期也要立刻重算提示：这可能把「一致」改成「不一致」 */
  ['warrantyStart', 'warrantyEnd'].forEach(name => {
    const inp = document.querySelector('#formAsset [name="' + name + '"]');
    if (inp) inp.addEventListener('input', () => { delete inp.dataset.svcAuto; svcRefreshHint(); });
  });
  if (a) document.getElementById('formAsset').dataset.editId = a.id;
  /* 已有设备：以设备上的维保期为准，和项目服务期做比对；新设备：空字段按项目带入 */
  if (!a) svcFillFromProject(projSel);
  else svcRefreshHint();   /* 编辑弹窗里有表单，按钮走「覆盖设备表单」；详情弹窗才用设备对象渲染 */
  custRefreshHint(a);      /* 证书客户名 vs 项目客户名，同维保期口径 */
}

/* ============ 弹窗：账号资产 ============ */
/* 设备有 IP 就默认给出登录地址：https:// + IP（已带协议的原样保留，端口跟着 IP 一起带）。
   账号几乎都登在设备本机管理页上，默认值能省掉每次手敲 https://。 */
function ipLoginUrl(ip) {
  const s = String(ip || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return 'https://' + s.replace(/^\/+/, '');
}
function assetLoginUrl(a) { return a ? ipLoginUrl(a.ip) : ''; }
/* 账号表单里切换「关联设备」时重算登录地址：只覆盖空值或上一次自动带出的值，用户手写的不动 */
function applyAccountAssetDefaults() {
  const form = document.getElementById('formAccount');
  if (!form) return;
  const sel = form.querySelector('[name="assetId"]');
  const urlIn = form.querySelector('[name="url"]');
  if (!sel || !urlIn) return;
  const next = assetLoginUrl(sel.value ? assetById(sel.value) : null);
  const auto = urlIn.dataset.urlAuto === '1';
  const cur = String(urlIn.value || '').trim();
  if (!next) {
    if (auto) { urlIn.value = ''; delete urlIn.dataset.urlAuto; }
    return;
  }
  if (!cur || auto) { urlIn.value = next; urlIn.dataset.urlAuto = '1'; }
}
function openAccountModal(id, presetProject, presetAsset) {
  if (!DATA.projects.length) { toast('请先新建一个项目'); openProjectModal(); return; }
  const c = id ? accountById(id) : null;
  const pa = presetAsset ? assetById(presetAsset) : null;
  /* 从设备行登记账号：带出设备与所属项目；平台/系统默认取设备「产品类别」，保持与产品类型一致，可再改 */
  const presetPlatform = pa ? (pa.category || pa.model || '') : '';
  const d = Object.assign({}, c || {
    projectId: presetProject || (pa ? pa.projectId : ''), assetId: presetAsset || '', platform: presetPlatform,
    accountType: '系统管理员', username: '', credential: '', url: '', role: '', status: 'active',
    expireDate: '', owner: '', note: ''
  });
  /* 登录地址默认 https://+设备 IP：新建直接带出；老记录地址为空时也补上（不覆盖已填的） */
  const urlAsset = d.assetId ? assetById(d.assetId) : null;
  const urlAuto = !String(d.url || '').trim() && !!assetLoginUrl(urlAsset);
  if (urlAuto) d.url = assetLoginUrl(urlAsset);
  const types = ACCOUNT_TYPES.map(t => '<option value="' + esc(t) + '"' + (t === d.accountType ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
  const credLockedNow = credVaultOn() && !cred.unlocked;
  const html = modalHead(c ? '编辑账号资产' : '登记账号资产', '记录系统账号、权限与有效期；凭据在列表中默认掩码显示') +
    '<form id="formAccount" data-rid="' + esc(c ? c.id : '') + '"><div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label>关联项目 <span class="req">*</span></label><select name="projectId">' + projectOptions(d.projectId, true, '— 请选择项目 —') + '</select></div>' +
      '<div class="field"><label>关联设备</label><select name="assetId"' + ASSET_SEARCH_ATTRS + '>' + assetOptions(d.assetId, true, true) + '</select></div>' +
      '<div class="field"><label>平台 / 系统 <span class="req">*</span></label><input name="platform" required value="' + esc(d.platform) + '" placeholder="例如：防火墙 Web 控制台"></div>' +
      '<div class="field"><label>账号类型</label><select name="accountType">' + types + '</select></div>' +
      '<div class="field"><label>账号 / 用户名 <span class="req">*</span></label><input name="username" required value="' + esc(d.username) + '" placeholder="登录名"></div>' +
      '<div class="field"><label>权限角色</label><input name="role" value="' + esc(d.role) + '" placeholder="超级管理员 / 只读"></div>' +
      '<div class="field full"><label>凭据 / 口令</label><input name="credential" type="' + (credLockedNow ? 'password' : 'text') + '" autocomplete="off"' +
        (credLockedNow ? ' disabled' : '') + ' value="' + (credLockedNow ? '' : esc(credDisplayOf(d).text)) + '" placeholder="' +
        (credLockedNow ? '已加密 · 先解锁才能查看或修改' : '建议填写密码库条目编号而非明文口令') + '">' +
      '<div class="field-hint" data-cred-hint>' + (credLockedNow
        ? '<button type="button" class="link-btn" data-action="cred-unlock-from" data-id="' + esc(c ? c.id : '') + '" data-above="1">' + icon('unlock') + '解锁后编辑</button> 凭据已加密存储，锁定期间原样保留，不会被覆盖'
        : (credVaultOn()
          ? '已解锁：新凭据会加密保存，留空表示清除该凭据'
          : '明文仅存本机浏览器；列表默认掩码，导出的 Excel 与脱敏备份不会导出该字段')) + '</div></div>' +
      '<div class="field full"><label>登录地址</label><input name="url" value="' + esc(d.url) + '"' +
        (urlAuto ? ' data-url-auto="1"' : '') + ' placeholder="https://... 或 内网 IP:端口">' +
        (urlAuto ? '<div class="field-hint">已按设备 IP 自动带出，可直接改</div>' : '') + '</div>' +
      '<div class="field"><label>状态</label><select name="status">' + optionList(ACCOUNT_STATUS, d.status) + '</select></div>' +
      '<div class="field"><label>有效期至</label><input type="date" name="expireDate" value="' + esc(d.expireDate) + '"><div class="field-hint">留空表示长期有效</div></div>' +
      personFieldHtml('ownerId', d.ownerId || ownerIdOf(d), { label: '责任人', hint: '从人员档案中选择账号持有人' }) +
      '<div class="field"><label>备注</label><input name="note" value="' + esc(d.note) + '" placeholder="用途、交接说明"></div>' +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存账号</button>',
      c ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-account" data-id="' + esc(c.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  openModal(html, true);
  if (c) document.getElementById('formAccount').dataset.editId = c.id;
}

/* ============ 凭据加密：解锁 / 启用 / 改口令 / 关闭 ============ */
/* 列表与详情共用：加密 + 锁定时不给明文，只给「已加密」标签和解锁入口 */
function credValHtml(c, inDetail) {
  const cd = credDisplayOf(c);
  if (!cd.has) return '—';
  if (cd.enc && credLocked()) {
    return '<span class="tag tag-orange">已加密</span> <button class="link-btn" data-action="cred-unlock-from"' +
      (inDetail ? ' data-above="1"' : '') + ' data-id="' + esc(c.id) + '">' + icon('unlock') + '解锁查看</button>';
  }
  if (cd.loading) return '<span class="cred-val mono">••••••••</span>';
  const shown = !!state.credentialShown[c.id];
  return '<span class="cred-val mono">' + (shown ? esc(cd.text) : '••••••••') + '</span>' +
    ' <button class="link-btn" data-action="toggle-credential" data-id="' + esc(c.id) + '">' + (shown ? '隐藏' : '显示') + '</button>';
}
function credCardHtml() {
  if (!credVaultOn()) {
    return '<div class="card data-card is-full"><h3>凭据加密（可选）</h3>' +
      '<p>账号凭据默认明文保存在本机浏览器。启用加密后，全部凭据会用你设置的口令加密存储（PBKDF2 + AES-GCM），' +
      '每次打开页面需要解锁才能查看；完整备份里带的也是密文。口令只在本机派生密钥，不上传、不落盘，忘记口令无法找回。</p>' +
      '<div class="data-actions"><button class="btn btn-primary" data-action="cred-enable">' + icon('lock') + '启用凭据加密</button></div></div>';
  }
  const encN = DATA.accounts.filter(a => a.credEnc === 1 && a.credential).length;
  return '<div class="card data-card is-full"><h3>凭据加密</h3>' +
    '<p>已启用：' + DATA.accounts.length + ' 个账号中 ' + encN + ' 条凭据已加密。口令只在本机派生密钥，忘记口令无法找回；' +
    '完整备份里带的是密文，导入时用同一口令解锁。</p>' +
    '<div class="data-actions">' +
    (credLocked()
      ? '<button class="btn btn-primary" data-action="cred-unlock">' + icon('unlock') + '解锁本次会话</button>'
      : '<span class="tag tag-green">本次会话已解锁</span>' +
        '<button class="btn" data-action="cred-lock">' + icon('lock') + '立即锁定</button>' +
        '<button class="btn" data-action="cred-change">修改口令</button>') +
    '<button class="btn btn-danger" data-action="cred-disable">关闭加密</button>' +
    '</div></div>';
}
function backupCardHtml() {
  /* 服务端模式下备份/恢复统一由服务端卡承担，浏览器本地每日备份冗余，整卡隐藏 */
  if (DB.mode() === 'server') return '';
  const st = BackupCenter.getState();
  const days = BackupCenter.daysSince();
  const status = st.lastBackupAt
    ? '<span class="sr-sub">上次完整备份导出 / 写入：' + fmtTime(st.lastBackupAt) + '，' + days + ' 天前</span>' +
      (days > 7 ? ' <span class="tag tag-orange">已 ' + days + ' 天未完整备份</span>' : '')
    : '<span class="tag tag-orange">尚无完整备份记录（旧 SQLite / JSON 导出不计入）</span>';
  let autoHtml = '';
  if (!BackupCenter.supported()) {
    autoHtml = '<p style="margin-top:8px">当前浏览器不支持选择备份目录，请定期下载完整备份包，尤其在换电脑或清理浏览器前。</p>';
  } else if (BackupCenter.isActive()) {
    autoHtml = '<p style="margin-top:8px">定时备份目录：「' + esc(st.dirName) + '」。每天 ' + esc(st.scheduleTime) + ' 备份一次，保留最近 ' + st.retentionCount + ' 份。</p>' +
      '<p id="backupScheduleStatus">下次执行：' + (BackupCenter.nextRunAt() <= Date.now() ? '待执行（将补做今天的备份）' : fmtTime(BackupCenter.nextRunAt())) +
      (st.lastScheduledDay ? '；上次定时成功日期：' + esc(st.lastScheduledDay.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')) : '；尚未完成定时备份') + '</p>' +
      '<div class="data-actions"><button class="btn" data-action="backup-write-now">' + icon('download') + '立即写入完整备份</button>' +
      '<button class="btn" data-action="backup-enable">更换目录</button>' +
      '<button class="btn" data-action="backup-disable">停止定时备份</button></div>';
  } else if (!st.enabled && st.dirName) {
    autoHtml = '<div class="hint-bar" style="margin-top:8px">备份目录「' + esc(st.dirName) + '」需要重新授权，定时备份已暂停。</div>' +
      '<div class="data-actions"><button class="btn btn-primary" data-action="backup-reauth">' + icon('key') + '重新授权</button>' +
      '<button class="btn" data-action="backup-enable">换一个目录</button>' +
      '<button class="btn" data-action="backup-disable">停止定时备份</button></div>';
  } else {
    autoHtml = '<p style="margin-top:8px">选择本机目录即可启用每日一次的完整备份任务。</p>' +
      '<div class="data-actions"><button class="btn" data-action="backup-enable">' + icon('upload') + '选择目录并启用定时备份</button></div>';
  }
  if (BackupCenter.supported()) {
    autoHtml += '<form id="formBackupSchedule"><div class="form-grid" style="margin-top:12px">' +
      '<div class="field"><label for="backupScheduleTime">每天备份时间（本机时间）</label><input id="backupScheduleTime" name="time" type="time" required value="' + esc(st.scheduleTime) + '"></div>' +
      '<div class="field"><label for="backupRetentionCount">备份保留份数</label><input id="backupRetentionCount" name="keep" type="number" min="1" max="365" step="1" required value="' + st.retentionCount + '"></div></div>' +
      '<div class="data-actions"><button class="btn" type="submit">保存定时设置</button></div></form>' +
      '<p>页面需保持打开；关闭或休眠时不会执行，到点后重新打开会补做当天一次，不补造历史日期备份。失败不计入当天成功，30 分钟后重试；权限失效需重新授权。</p>' +
      '<p>仅在新备份写入并校验成功后，清理超出份数的本任务备份；手工下载、立即写入、旧版备份和其他任务的文件不受影响。修改份数会在下次定时备份成功后生效。</p>' +
      (st.lastError ? '<div class="hint-bar">最近定时失败：' + esc(st.lastError) + '</div>' : '') +
      (st.lastWarning ? '<div class="hint-bar">' + esc(st.lastWarning) + '</div>' : '');
  }
  return '<div class="card data-card is-full"><h3>完整备份与恢复</h3>' +
    '<p>' + status + '</p>' +
    '<p>包含 SQLite 业务数据、全部被引用的交付物附件、License 原文件、本机 / 服务端截图和 SHA-256 校验清单；单包上限 512 MB。缺件即停止，不生成不完整的包。</p>' +
    '<p>恢复前校验全部文件并二次确认；先写入新文件，再替换数据库，失败时保留原数据。加密凭据保持密文，恢复后需要原口令解锁。</p>' +
    '<div class="hint-bar">备份包本身未加密：配置、截图及未加密的账号凭据可能含敏感信息，请放在受保护的磁盘。外链图片仅保留链接；登录账号、目录授权、界面偏好和未关联的临时文件不包含在内。服务端自动保留的 .sqlite 版本也不等于完整备份。</div>' +
    '<div class="data-actions"><button class="btn btn-primary" data-action="backup-now">' + icon('download') + '下载完整备份（.pwb.zip）</button>' +
      '<button class="btn" data-action="import-full-backup">' + icon('upload') + '从完整备份恢复</button></div>' +
    autoHtml + '</div>';
}
/* ---- 服务端每日备份：权威数据在服务器，页面关着也跑；管理接口只认管理员 ---- */
function serverBackupCardHtml() {
  if (DB.mode() !== 'server') return '';
  return '<div class="card data-card is-full"><h3>完整备份与恢复</h3>' +
    '<p>服务器每天到点自动生成一份完整备份（数据库快照 + 全部被引用原文件），<b>页面关掉也会执行</b>；失败 30 分钟后自动重试，重启服务接着算。' +
    '只有新包写入并校验成功后，才清理超出保留份数的旧备份；缺任何一份原件就整体失败，不产缺件包。</p>' +
    '<p>包含 SQLite 业务数据、全部被引用的交付物附件、License 原文件、本机 / 服务端截图和 SHA-256 校验清单；单包上限 512 MB。缺件即停止，不生成不完整的包。</p>' +
    '<div class="data-actions"><button class="btn btn-primary" data-action="backup-now">' + icon('download') + '下载完整备份（.pwb.zip）</button>' +
    '<button class="btn" data-action="import-full-backup">' + icon('upload') + '从完整备份恢复</button></div>' +
    '<p>恢复前校验全部文件并二次确认；先写入新文件，再替换数据库，失败时保留原数据。加密凭据保持密文，恢复后需要原口令解锁。</p>' +
    '<div class="hint-bar">备份包本身未加密：配置、截图及未加密的账号凭据可能含敏感信息，请放在受保护的磁盘。外链图片仅保留链接；登录账号、目录授权、界面偏好和未关联的临时文件不包含在内。</div>' +
    '<div id="serverBackupBox"><p class="sr-sub">正在读取备份调度…</p></div></div>';
}
function serverBackupInnerHtml(st) {
  const day = st.lastDay ? st.lastDay.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') : '';
  const last = st.lastResult === 'ok' && st.lastOkAt ? '上次成功：' + fmtTime(st.lastOkAt) + (day ? '（' + day + '）' : '')
    : st.lastResult === 'empty' ? '上次运行：当天还没有数据，已跳过' + (day ? '（' + day + '）' : '')
    : '尚未成功备份';
  return '<p><span class="tag ' + (st.enabled ? 'tag-green' : 'tag-orange') + '">' + (st.enabled ? '已启用' : '已停用') + '</span> ' +
    '每天 ' + esc(st.time) + '（服务器时间）备份一次，保留最近 ' + st.keep + ' 份 · ' + esc(last) + '</p>' +
    (st.running ? '<p class="sr-sub">正在执行备份…</p>' : '') +
    (st.enabled && st.nextRunAt ? '<p class="sr-sub">下次执行：' + fmtTime(st.nextRunAt) + '</p>' : '') +
    (st.lastError ? '<div class="hint-bar">最近失败：' + esc(st.lastError) + '</div>' : '') +
    '<form id="formServerBackupSchedule"><div class="form-grid" style="margin-top:12px">' +
    '<div class="field"><label for="serverBackupTime">每天备份时间（服务器时间）</label><input id="serverBackupTime" name="time" type="time" required value="' + esc(st.time) + '"></div>' +
    '<div class="field"><label for="serverBackupKeep">备份保留份数</label><input id="serverBackupKeep" name="keep" type="number" min="1" max="365" step="1" required value="' + st.keep + '"></div></div>' +
    '<div class="sched-bar">' +
      '<label class="sched-toggle"><input type="checkbox" name="enabled"' + (st.enabled ? ' checked' : '') + '>' +
        '<span>启用每日定时备份</span><span class="sched-toggle-sub">停用后仍可手动备份</span></label>' +
      '<div class="data-actions"><button class="btn btn-primary" type="submit">' + icon('save') + '保存调度设置</button>' +
      '<button class="btn" type="button" data-action="server-backup-run">' + icon('download') + '立即备份一次</button>' +
      '<button class="btn btn-ghost" type="button" data-action="server-backup-refresh">刷新状态</button></div>' +
    '</div></form>' +
    (st.files.length ? '<div class="ref-list" style="max-height:220px;margin-top:10px">' + st.files.map(f =>
      '<div class="ref-row"><span>' + esc(f.name) + '</span><span class="ref-sub">' + fmtBytes(f.size) + ' · ' + fmtTime(f.at) +
      ' <a class="btn btn-sm" href="/api/backup/file/' + encodeURIComponent(f.name) + '" download>下载</a></span></div>').join('') + '</div>'
      : '<p class="sr-sub" style="margin-top:10px">还没有服务端备份包。</p>') +
    '<p class="sr-sub">存放目录：<code>' + esc(st.dir) + '</code>。备份包未加密，请控制好服务器磁盘的访问权限；下载需要管理员登录。</p>';
}
async function loadServerBackup() {
  const box = document.getElementById('serverBackupBox');
  if (!box || DB.mode() !== 'server') return;
  try {
    const r = await fetch('/api/backup/status', { credentials: 'same-origin', cache: 'no-store' });
    if (r.status === 401 || r.status === 403) {
      box.innerHTML = '<div class="hint-bar" style="margin-top:0">查看与管理服务端备份调度需要管理员登录。</div>';
      return;
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const st = await r.json();
    serverBackupLastOkAt = st.lastResult === 'ok' && st.lastOkAt ? st.lastOkAt : 0;
    if (document.getElementById('serverBackupBox') !== box) return;   // 等待期间页面已切走
    box.innerHTML = serverBackupInnerHtml(st);
    updateStorageHint();
  } catch (e) {
    box.innerHTML = '<div class="hint-bar" style="margin-top:0">读取备份调度失败：' + esc(e.message) +
      ' <button class="btn btn-sm" data-action="server-backup-refresh">重试</button></div>';
  }
}
function serverBackupRun() {
  return backupOperation('正在生成服务端完整备份', async () => {
    const r = await fetch('/api/backup/run', { method: 'POST', credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && j.busy) { toast('已有备份任务在进行，请稍后再试', 'warn'); return false; }
    if (!r.ok || !j.ok) throw new Error(j.error || 'HTTP ' + r.status);
    await loadServerBackup();
    toast(j.skipped ? '服务端还没有数据，本次未生成备份' : '服务端完整备份已生成：' + j.name + (j.warning ? '；' + j.warning : ''), '', 7000);
    return true;
  });
}
/* ============ 危险操作闸门 ============
 * 「清空数据 / 载入示例数据」这类会把现有内容整批替换掉的操作，必须先证明:
 *   ① 确实存在一份可用备份（完整包，含附件），没有就根本不放行；
 *   ② 操作人清楚自己在做什么（手打确认文字，按钮才变亮）。
 * 备份信息的来源分两处：服务端每日完整备份（权威），以及本机 BackupCenter
 * 上次写入的成功时间；数据库历史版本不含附件，只用来解释「为什么还不能清空」。 */
let backupFactsCache = null;
async function backupFacts() {
  if (backupFactsCache && Date.now() - backupFactsCache.at < 20000) return backupFactsCache.val;
  const local = (typeof BackupCenter !== 'undefined' && BackupCenter.getState) ? BackupCenter.getState() : null;
  const localAt = local ? Number(local.lastBackupAt) || 0 : 0;
  const out = { has: false, lastAt: 0, kind: '', server: null, localAt: localAt, dirName: local ? local.dirName || '' : '' };
  if (DB.mode() === 'server') {
    try {
      const r = await fetch('/api/backup/state', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) {
        out.server = await r.json();
        if (out.server.hasBackup) { out.has = true; out.lastAt = out.server.lastAt; out.kind = 'server'; }
      } else {
        out.error = r.status === 401 || r.status === 403 ? '没有权限查询备份状态' : 'HTTP ' + r.status;
      }
    } catch (e) { out.error = e.message; }
  }
  if (!out.has && localAt) { out.has = true; out.lastAt = localAt; out.kind = 'browser'; }
  backupFactsCache = { at: Date.now(), val: out };
  return out;
}
/* 统一的拦截说明：没有备份时不执行动作，告诉用户下一步该做什么 */
async function blockedByNoBackup(f, what) {
  const lines = ['没有找到任何完整备份，已阻止「' + what + '」。'];
  if (f.server && f.server.versionCount) {
    lines.push('服务器上只有 ' + f.server.versionCount + ' 份数据库历史版本（最后一次 ' +
      fmtTime(f.server.lastVersionAt) + '）。它们不含附件、License 原件和截图，不能算完整备份。');
  }
  if (f.error) lines.push('查询备份状态失败：' + f.error);
  lines.push('完整备份 = 数据库 + 全部附件 + License 原件 + 截图。');
  if (f.server && f.server.canBackup === false) {
    lines.push('当前账号没有备份权限，请让管理员在「数据管理 → 备份与恢复」里点「立即备份一次」，做完再回来。');
  } else {
    lines.push('到上面「备份与恢复」里点「立即备份一次」（或「下载完整备份」），做完再回来。');
  }
  await askConfirm(lines.join('\n'), { title: '没有备份，已阻止', okText: '知道了', hideCancel: true, danger: true });
  return false;
}
/* 主入口：返回 true 才允许继续。opts = { title, body, phrase, okText } */
async function guardDangerous(opts) {
  const o = opts || {};
  const f = await backupFacts();
  if (!f.has) return await blockedByNoBackup(f, o.what || '这个操作');
  const days = f.lastAt ? Math.floor((Date.now() - f.lastAt) / 86400000) : 0;
  const lines = [o.body || ''];
  lines.push('可用备份：' + (f.kind === 'server' ? '服务端完整备份' : '本机下载的完整备份') + ' · ' + fmtTime(f.lastAt) +
    (days >= 1 ? '（' + days + ' 天前）' : '（今天）'));
  /* 上次备份之后又保存过东西 → 备份里没有最近的改动，提醒但不拦 */
  if (f.server && f.server.savedAt && f.lastAt && f.server.savedAt > f.lastAt + 60000) {
    lines.push('注意：' + fmtTime(f.server.savedAt) + ' 还改过数据，这份备份里没有最新改动。想稳妥就先重新备份一次再继续。');
  }
  lines.push('确认无误后，请在下方输入「' + o.phrase + '」再点确认。');
  const ok = await askDanger(lines.filter(Boolean).join('\n'), {
    title: o.title || '请确认这次操作',
    okText: o.okText || '确认',
    requireText: o.phrase,
    requireHint: '需要原样输入「' + o.phrase + '」才能继续'
  });
  if (ok) backupFactsCache = null;   // 动作做完，下次重新查
  return ok;
}

/* 危险操作卡片右下角的一行实话：到底有没有备份、是哪一天 */
async function loadDangerGuardNote() {
  const box = document.getElementById('dangerBackupNote');
  if (!box) return;
  const f = await backupFacts();
  if (!f.has) {
    box.className = 'data-danger-note is-block';
    box.innerHTML = icon('alert') + '<span>没有完整备份，清空与载入示例都已被禁用。先做一次完整备份。</span>';
    return;
  }
  const days = f.lastAt ? Math.floor((Date.now() - f.lastAt) / 86400000) : 0;
  box.className = 'data-danger-note is-ok';
  box.innerHTML = '可用备份：' + (f.kind === 'server' ? '服务端完整备份' : '本机完整备份') + ' · ' +
    esc(fmtTime(f.lastAt)) + (days >= 1 ? '（' + days + ' 天前）' : '（今天）');
}
function openCredEnableModal() {
  const html = modalHead('启用凭据加密', '加密是可选功能：开启后凭据不再以明文落盘') +
    '<form id="formCredEnable"><div class="modal-body">' +
    '<div class="hint-bar" style="margin-top:0">启用后，全部账号凭据会用这个口令加密存储（PBKDF2 + AES-256-GCM）。' +
    '口令只在本机派生密钥，不上传、不落盘；忘记口令无法找回，请务必记好。</div>' +
    '<div class="form-grid">' +
    '<div class="field full"><label>设置解锁口令 <span class="req">*</span></label>' +
    '<input type="password" name="pass" minlength="8" autocomplete="new-password" required placeholder="至少 8 位，建议用短语"></div>' +
    '<div class="field full"><label>再输一遍 <span class="req">*</span></label>' +
    '<input type="password" name="pass2" minlength="8" autocomplete="new-password" required placeholder="确认口令"></div>' +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('lock') + '启用加密</button>'
    ) + '</form>';
  openModal(html, true);
}
/* opts.above：盖在现有弹窗上（账号详情 / 编辑表单），取消或成功后回到原弹窗 */
function openCredUnlockModal(opts) {
  const o = opts || {};
  cred.onDone = o.onDone || null;
  const html = modalHead('解锁凭据', '口令只用来派生密钥，验证通过后本次会话内可查看凭据') +
    '<form id="formCredUnlock"><div class="modal-body">' +
    '<div class="field full"><label>解锁口令 <span class="req">*</span></label>' +
    '<input type="password" name="pass" autocomplete="current-password" required placeholder="启用加密时设置的口令" autofocus></div>' +
    '<div id="credUnlockHint"></div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('unlock') + '解锁</button>'
    ) + '</form>';
  if (o.above) openModalAbove(html, true); else openModal(html, true);
}
function openCredChangeModal() {
  if (!credVaultOn()) return;
  const html = modalHead('修改解锁口令', '改口令会用新口令重新加密全部凭据，需验证当前口令') +
    '<form id="formCredChange"><div class="modal-body"><div class="form-grid">' +
    '<div class="field full"><label>当前口令 <span class="req">*</span></label>' +
    '<input type="password" name="oldPass" autocomplete="current-password" required placeholder="现在的解锁口令"></div>' +
    '<div class="field full"><label>新口令 <span class="req">*</span></label>' +
    '<input type="password" name="pass" minlength="8" autocomplete="new-password" required placeholder="至少 8 位"></div>' +
    '<div class="field full"><label>再输一遍新口令 <span class="req">*</span></label>' +
    '<input type="password" name="pass2" minlength="8" autocomplete="new-password" required placeholder="确认新口令"></div>' +
    '</div></div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('lock') + '更新口令</button>'
    ) + '</form>';
  openModal(html, true);
}
function openCredDisableModal() {
  if (!credVaultOn()) return;
  const html = modalHead('关闭凭据加密', '关闭后凭据恢复明文存储；需要验证当前口令') +
    '<form id="formCredDisable"><div class="modal-body">' +
    '<div class="field full"><label>当前口令 <span class="req">*</span></label>' +
    '<input type="password" name="pass" autocomplete="current-password" required placeholder="启用加密时设置的口令"></div>' +
    '<div class="field-hint">验证通过后，全部已加密凭据会解密回明文，保险库配置一并移除。</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-danger">' + icon('unlock') + '关闭加密</button>'
    ) + '</form>';
  openModal(html, true);
}

/* ============ 弹窗：工作安排 ============ */
/* 编辑已有安排时，把它关联的交付物与知识摆出来，安排↔附件/知识 不再是两处 */
function planLinkageHtml(p) {
  if (!p || !p.id || isLeave(p)) return '';
  const kn = (DATA.knowledge || []).filter(k => (k.planIds || []).indexOf(p.id) >= 0);
  return '<div class="divider"></div>' +
    '<div class="sub-head">关联知识（' + kn.length + '）</div>' +
    (kn.length
      ? '<div class="link-row">' + kn.map(k => entityChip('knowledge', k.id)).join('') + '</div>'
      : '<div class="link-empty">还没有关联知识；在知识条目的「关联工作安排」里可挂上这条。</div>') +
    '<div class="divider"></div>' +
    '<div class="sub-head">交付物 / 附件（<span data-att-count-type="plan" data-att-count-id="' + esc(p.id) + '">' +
      attachmentsOf('plan', p.id).length + '</span>）</div>' +
    attBoxHtml('plan', p.id);
}
/* 已交代过的安排：点「编辑安排 / 编写反馈」先给一份只读详情。
 * 不是把 Markdown 切到预览 tab 就完事 —— 那还是一整张表单，工具栏、下拉、选择按钮都在。
 * 这里按信息类别逐条陈述（类型 / 项目 / 日期 / 状态 / 安排内容 / 总结 / 遗留 / 关联 / 工时），
 * 弹窗里不放任何输入、选择、编辑控件；要改再点底部明确的「编辑安排 / 修改反馈」。 */
function planFeedbackDone(p) {
  if (!p || !statusIsResult(p.status)) return false;
  const f = p.feedback;
  return !!(f && f.at);
}
function roLine(label, value, cls) {
  return '<div class="ro-line' + (cls ? ' ' + cls : '') + '">' +
    '<span class="ro-k">' + esc(label) + '</span><span class="ro-v">' + value + '</span></div>';
}
function roStack(label, html) {
  return '<div class="ro-stack"><span class="ro-k">' + esc(label) + '</span>' +
    '<div class="ro-v">' + html + '</div></div>';
}
function roBlock(title, body, note) {
  return '<section class="ro-block"><div class="ro-block-head"><b>' + esc(title) + '</b>' +
    (note ? '<span>' + esc(note) + '</span>' : '') + '</div>' +
    '<div class="ro-block-body">' + body + '</div></section>';
}
function roText(v, empty) {
  const s = String(v == null ? '' : v).trim();
  return s ? mdHtml(s) : '<div class="ro-empty">' + esc(empty || '未填写') + '</div>';
}
/* 只读详情的「遗留问题」：不能只看手填的 p.leftover。
   周表格里能看到「本条遗留登记」和「同项目当天未闭环」两类事项，点进来却消失就很怪；
   这里把两类都列出来，标题仍可点开跟进详情，但不放挂上 / 摘掉等编辑控件。 */
function roLeftoverHtml(p) {
  const parts = leftoverPartsOf(p);
  const manual = String(p.leftover || '').trim();
  const row = (l, note) => {
    const k = LOG_KIND[l.kind] || LOG_KIND.issue;
    const s = LOG_STATUS[l.status] || LOG_STATUS.open;
    return '<div class="ro-linked-row">' +
      '<span class="pf-left-kind kind-' + esc(l.kind) + '">' + esc(k.label) + '</span>' +
      '<button type="button" class="ro-linked-title" data-action="open-issue" data-id="' + esc(l.id) +
        '" title="' + esc(note + ' · 点击查看跟进详情') + '">' + esc(l.title) + '</button>' +
      '<span class="tag ' + s.cls + '">' + s.label + '</span>' +
      '<span class="ro-inline">' + esc(note) + '</span></div>';
  };
  const rows = parts.registered.map(l => row(l, '本条遗留登记'))
    .concat(parts.auto.map(l => row(l, '同项目当天未闭环')));
  const bits = [];
  if (manual) bits.push(mdHtml(manual));
  if (rows.length) bits.push('<div class="ro-linked">' + rows.join('') + '</div>');
  return bits.length ? bits.join('') : '<div class="ro-empty">未填写遗留问题</div>';
}
function openPlanReadOnly(planId, from, opt) {
  const p = DATA.plans.find(x => x.id === planId);
  if (!p) return;
  const f = feedbackOf(p);
  const proj = projectById(p.projectId);
  const st = p.status || 'todo';
  const ss = PLAN_STATUS[st] || PLAN_STATUS.todo;
  const pd = PLAN_PERIOD[periodOf(p)] || PLAN_PERIOD.allday;
  const isLv = isLeave(p);
  const depth = SettleCore.carryDepthOf(DATA, p);
  const leftParts = leftoverPartsOf(p);
  const leftN = leftParts.registered.length + leftParts.auto.length;

  const basic =
    roLine('安排类型', '<span class="tag ' + (isLv ? 'tag-purple' : 'tag-blue') + '">' +
      (isLv ? '请假 / 不在岗' : '项目工作') + '</span>') +
    (isLv ? roLine('请假类型', esc(leaveLabel(p)))
      : roLine('关联项目', proj ? esc(proj.name) : '<span class="ro-empty">未关联项目</span>')) +
    roLine('日期', esc(fmtCN(p.date)) + ' · ' + esc(WEEK_FULL_NAMES[dowOf(p.date)] || '')) +
    roLine('时段', '<span class="tag ' + pd.cls + '">' + pd.label + '</span>') +
    roLine('状态', '<span class="tag ' + ss.cls + '">' + ss.label + '</span>' +
      (depth > 1 ? '<span class="ro-inline">连续顺延 ' + depth + ' 次</span>' : '')) +
    roLine('实施人员', staffLabel(p) ? esc(staffLabel(p)) : '<span class="ro-empty">未指定</span>');

  /* 关联事项只陈述事实：只读详情里不放「摘掉 / 挂上 / 带入 CASE / 记进展」那些按钮 */
  const logs = pfLinkedLogs(p), tickets = pfLinkedTickets(p);
  const linked = (!logs.length && !tickets.length)
    ? '<div class="ro-empty">未关联问题 / 待办 / 外部支持单</div>'
    : '<div class="ro-linked">' +
      logs.map(l => {
        const k = LOG_KIND[l.kind] || LOG_KIND.issue;
        const s = LOG_STATUS[l.status] || LOG_STATUS.open;
        const ups = updatesOf(l).length;
        return '<div class="ro-linked-row"><span class="pf-left-kind kind-' + esc(l.kind) + '">' + esc(k.label) + '</span>' +
          '<span class="ro-linked-title">' + esc(l.title) + '</span>' +
          '<span class="tag ' + s.cls + '">' + s.label + '</span>' +
          (ups ? '<span class="ro-inline">跟进 ' + ups + ' 次</span>' : '') + '</div>';
      }).join('') +
      tickets.map(t => {
        const s = TICKET_STATUS[t.status] || TICKET_STATUS.open;
        return '<div class="ro-linked-row"><span class="pf-left-kind kind-ticket">支持单</span>' +
          '<span class="ro-linked-title">' + (t.no ? '#' + esc(t.no) + ' ' : '') + esc(t.title || '') + '</span>' +
          '<span class="tag ' + s.cls + '">' + s.label + '</span></div>';
      }).join('') + '</div>';

  const result =
    roLine('交代于', f.at ? esc(fmtTime(f.at)) : '<span class="ro-empty">未记录</span>') +
    (f.cause ? roLine('原因分类', esc(RESULT_CAUSE[f.cause] || f.cause)) : '') +
    (f.causeNote ? roStack('卡点说明', roText(f.causeNote, '')) : '') +
    (st === 'carry' ? roLine('顺延到', p.carryTo ? esc(fmtCN(p.carryTo)) :
      (pfCarryChildOf(p) ? '<span class="ro-inline">已排到新日期</span>' : '<span class="ro-empty">未排期</span>')) : '') +
    (p.carryReason ? roStack('顺延说明', roText(p.carryReason, '')) : '') +
    (f.supportIds && f.supportIds.length
      ? roLine('需要谁配合', esc(f.supportIds.map(personName).filter(Boolean).join('、') || '未指定'))
      : '');

  const hours = roLine('本时段工时', slotHours(p) > 0
    ? Number(slotHours(p)) + ' 小时'
    : '<span class="ro-empty">按' + pd.label + '估算 ' + hoursOf(p) + 'h</span>') +
    roLine('派单结论', esc(reviewStateText(p, 'dispatch')));

  /* 从待办登记说明点进来时，页头把被点的标题带上，免得同一天多条安排分不清 */
  const roTitle = (isLv ? '请假详情' : '工作安排详情') +
    (from === 'log-leftover' ? ' · ' + (mdText(p.title) || '这条安排') : '');
  const html = modalHead(roTitle,
      esc(fmtCN(p.date)) + ' ' + pd.label + ' · ' +
      (proj ? esc(proj.name) : (isLv ? '请假 ' + leaveLabel(p) : '未关联项目')) +
      ' · ' + ss.label + (f.at ? ' · 已交代于 ' + esc(fmtTime(f.at)) : '')) +
    '<div class="modal-body plan-ro" data-ro-plan="' + esc(p.id) + '" data-ro-from="' + esc(from || '') + '">' +
      '<div class="ro-tip">' + icon('lock') + (planFeedbackDone(p)
        ? '这条已经交代过了，下面是只读详情。要改内容，点底部「编辑安排」或「修改反馈」进入编辑状态。'
        : '从待办登记说明里回看这条工作安排，当前是只读详情。要改内容，点底部「编辑安排」进入编辑状态。') + '</div>' +
      roBlock('① 这条是什么', basic) +
      roBlock('② 安排内容', roText(p.title, isLv ? '这条请假没写事由' : '未填写工作内容')) +
      roBlock('③ 工作总结 / 现场情况', roText(caseTextOf(p), '未填写工作总结 / 现场情况')) +
      roBlock('④ 遗留问题', roLeftoverHtml(p), leftN ? leftN + ' 条事项' : '') +
      roBlock('⑤ 关联问题 / 待办 / 支持单', linked) +
      roBlock('⑥ 备注 / 交付说明', roText(p.note, '未填写备注 / 交付说明')) +
      roBlock('⑦ 交代结果', result) +
      roBlock('⑧ 工时与复核', hours) +
    '</div>' +
    modalFoot('<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn" data-action="plan-ro-edit-plan" data-id="' + esc(p.id) + '">编辑安排</button>' +
      '<button type="button" class="btn btn-primary" data-action="plan-ro-edit-feedback" data-id="' + esc(p.id) + '">修改反馈</button>');
  if (opt && opt.above) openModalAbove(html, true); else openModal(html, true);
}

function openPlanModal(id, presetDate, presetProject, presetPeriod, presetKind, opt) {
  opt = opt || {};
  const p = id ? DATA.plans.find(x => x.id === id) : null;
  if (p && !opt.forceEdit && planFeedbackDone(p)) { openPlanReadOnly(p.id, 'plan'); return; }
  /* 新增时默认落到工作日：周六点「新增」默认下周一，假期点默认节后第一个工作日，
   * 免得每次都手动跳过假期（预设日期优先，从日历格子点进来就按那天） */
  const todayForPlan = isRestKey(todayKey()) ? nextWorkdayKey(todayKey()) : todayKey();
  const d = p || {
    /* 新建时不预选任何项目：项目归属是一次明确的决定，留空让人自己挑，
       免得糊里糊涂排到「上次那个项目」上。只有从某个项目的页面点「新增安排」
       进来（presetProject）才带出那个项目，那是用户自己点进去的上下文。 */
    projectId: presetProject || '',
    date: presetDate || todayForPlan, title: '', note: '', status: 'todo',
    period: presetPeriod || 'allday', staff: '', caseNote: '', leftover: '',
    kind: presetKind === 'leave' ? 'leave' : '', leaveType: 'personal'
  };
  /* 一个项目档案都没有时不要直接拦：请假也得能记。默认切到请假，提示去建档。 */
  if (!DATA.projects.length) {
    d.kind = 'leave';
    toast('还没有项目档案：先记请假没关系，要排项目工作请先在「项目档案」新建', 'warn', 5000);
  }
  const peerN = slotPlans({ date: d.date, period: periodOf(d) }).filter(x => x.id !== d.id).length;
  // 已复核确认：日期 / 时段 / 工时 会改变工时口径，跟着三项一起锁；要改先撤销确认
  const hoursLocked = !!p && slotReviewLocked(p);
  // 时段按「上午 → 下午 → 晚上 → 全天」排，全天放最后：它不是一个独立时段，而是上午 + 下午
  const periodPicks = ['morning', 'afternoon', 'evening', 'allday'].map(k =>
    '<label class="period-pick p-' + k + '"' +
    (k === 'allday' ? ' title="全天 = 上午 + 下午，按一个工作日 8h 计"' : '') +
    '><input type="radio" name="period" value="' + k + '"' +
    (k === periodOf(d) ? ' checked' : '') + (hoursLocked ? ' disabled' : '') +
    '><span>' + PLAN_PERIOD[k].label + '</span></label>').join('');
  const isLv = p ? isLeave(p) : presetKind === 'leave';
  const html = modalHead(p ? (isLeave(p) ? '编辑请假' : '编辑工作安排') : (presetKind === 'leave' ? '记一条请假' : '新增工作安排'),
    isLv
      ? '谁、哪天、上午还是全天；请假只占时段，不挂项目，也不进派单与工时结算'
      : '搜索并选中项目档案；时段只区分上午 / 下午 / 晚上，不需要填写具体时间点（全天 = 上午 + 下午）') +
    '<form id="formPlan" data-rid="' + esc(p ? p.id : '') + '"><div class="modal-body">' +
      '<div class="sub-head">① 这条是什么 <span class="req">*</span></div>' +
      '<div class="kind-picks">' +
        '<label class="kind-pick' + (isLeave(d) ? '' : ' is-on') + '" data-plan-kind-pick>' +
          '<input type="radio" name="planKind" value="work"' + (isLeave(d) ? '' : ' checked') + '>' +
          '<span>' + icon('clipboard') + '项目工作</span></label>' +
        '<label class="kind-pick is-leave' + (isLeave(d) ? ' is-on' : '') + '" data-plan-kind-pick>' +
          '<input type="radio" name="planKind" value="leave"' + (isLeave(d) ? ' checked' : '') + '>' +
          '<span>' + icon('clock') + '请假 / 不在岗</span></label>' +
      '</div>' +
      '<div data-plan-work-block' + (isLeave(d) ? ' hidden' : '') + '>' + projectPicker(d.projectId) + '</div>' +
      '<div data-plan-leave-block' + (isLeave(d) ? '' : ' hidden') + '>' +
        '<div class="form-grid"><div class="field"><label>请假类型</label><select name="leaveType">' +
          Object.keys(LEAVE_TYPE).map(k => '<option value="' + k + '"' +
            (k === leaveTypeOf(d) ? ' selected' : '') + '>' + LEAVE_TYPE[k] + '</option>').join('') +
        '</select></div></div>' +
        '<div class="field-hint">请假不挂项目，不进派单 / 复核 / 项目工时结算；但<b>照样占这个时段</b>（上午 / 下午 4h、全天 8h），' +
          '月底一眼能看出这个人当天不在岗。工作内容留空时按请假类型命名。</div>' +
      '</div>' +
      '<div class="divider"></div><div class="sub-head">② 日期、时段与人员</div><div class="form-grid">' +
      /* disabled 的 input 收不到鼠标事件，提示挂到外层 .field 上才看得到 */
      '<div class="field"' + (hoursLocked ? ' title="' + esc(REVIEW_LOCK_TIP) + '"' : '') + '><label>日期 <span class="req">*</span></label>' +
        '<div class="date-row"><input type="date" name="date" required value="' + esc(d.date) + '"' +
          (hoursLocked ? ' disabled' : '') + '>' +
          (hoursLocked ? '' : '<button type="button" class="btn btn-sm" data-action="plan-date-workday" title="跳到这一天之后的下一个工作日（自动跳过周末、法定假期与调休）">下一工作日</button>') +
        '</div>' +
        '<div class="field-hint date-hint" id="planDateHint"></div></div>' +
      '<div class="field"><label>状态</label><select name="status">' + optionList(PLAN_STATUS, d.status) + '</select></div>' +
      '<div class="field full"><label>时段 <span class="req">*</span></label><div class="period-picks">' + periodPicks + '</div>' +
      '<div class="field-hint">同一天可分别填写上午、下午、晚上多条安排；选「全天」表示上午 + 下午都占（日历里跨两格显示）</div></div>' +
      '<div class="field full"><label>实施人员（可多选）</label>' + staffPickerHtml(staffIdsOf(d)) +
      '<div class="field-hint">只能从人员档案中选择；选中的人员会自动成为该项目的参与人员' +
        (defaultStaffId() ? '；不选人时默认带出 <b>' + esc(personName(defaultStaffId())) + '</b>' : '') + '</div></div>' +
    '</div><div class="divider"></div><div class="sub-head" data-plan-head3>' +
      '<span data-head-work>③ 工作内容与关联事项</span><span data-head-leave' + (isLeave(d) ? '' : ' hidden') + '>③ 请假说明</span>' +
      '<span class="sub-note"' + (isLeave(d) ? ' hidden' : '') + '>' + (p
        ? 'CASE / 遗留问题 / 备注 就是表格里的三列，也是工作反馈弹窗里的那三块，改哪边都一样'
        : '先排期：现场情况 / 遗留问题 / 备注 保存后在表格里点「填写反馈」补') + '</span></div><div class="form-grid">' +
      '<div class="field full"><label>工作内容 <span class="req">*</span></label>' +
        '<textarea name="title" data-md data-md-preview-first data-md-project="' + esc(d.projectId || '') +
          '" data-md-kind="工作安排" data-md-title="' + esc((d.title || '').slice(0, 16)) +
          '" data-md-field="工作内容" style="min-height:150px" required' +
          ' placeholder="例如：盘点模块接口联调&#10;- WAF 策略配置 / 策略回滚预案&#10;&#10;支持 Markdown，截图可直接 Ctrl+V 粘贴">' +
          esc(d.title) + '</textarea>' +
        '<div class="field-hint">支持 Markdown（# 标题 · **加粗** · - 列表 · 表格 · 链接），点工具栏「预览」看排版；截图可直接粘贴 / 拖进来。列表与日历里只显示去掉格式符号后的摘要</div></div>' +
      /* 关联问题 / 待办紧跟工作内容：写这条安排的时候就能顺手把它挂到已有问题上，不用翻到表单最底下 */
      '<div class="field full" data-plan-issue-block' + (isLeave(d) ? ' hidden' : '') + '><label>关联问题 / 待办 / 外部支持单</label>' +
      '<div class="field-hint">把这条安排挂到已有问题、待办或外部支持单上，关联的事项在工作反馈弹窗顶部可直接写进展；直接关联支持单后，企微 CASE 列会自动带出它的原厂工单号。要新建待办 / 问题，在「工作反馈 → 遗留问题」里按类型登记即可</div>' +
      '<details class="pick-wrap"' + (((d.issueIds || []).length || (d.ticketIds || []).length) ? ' open' : '') + '><summary>选择问题 / 待办 / 支持单' +
        '<span class="pick-sum-count">已关联 ' + ((d.issueIds || []).length + (d.ticketIds || []).length) + ' 条' +
        (DATA.logs.length + (DATA.tickets || []).length
          ? ' / 共 ' + (DATA.logs.length + (DATA.tickets || []).length) + ' 条' : '') + '</span></summary>' +
        logPickListHtml(d.issueIds || [], { ticketIds: d.ticketIds || [] }) + '</details>' +
      '</div>' +
      /* 新增安排只排期：现场情况 / 遗留问题 / 备注 都是「干完活再交代」的内容，
         在表格里点对应格子（或「填写反馈」）时填，不再占新建表单的空间；编辑态照样能改 */
      (p ? '<div class="field full"><label>CASE / 现场情况</label><textarea name="caseNote" style="min-height:92px" placeholder="现场处理过程、配置变更、客户反馈等">' + esc(d.caseNote) + '</textarea></div>' +
        '<div class="field full"><label>遗留问题</label><textarea name="leftover" style="min-height:92px" placeholder="一句话说明还没闭环的事；要逐条跟进的请在工作反馈里按类型登记">' + esc(d.leftover) + '</textarea>' +
        '<div class="field-hint">这里写一句话说明；要能跟进 / 关闭的，在「工作反馈 → 遗留问题」里按「待办 / 问题」直接登记，登记后这一列会直接列出。留空时表格自动带出当天未闭环事项，点条目右侧的 ＋ 可挂到这条安排上</div></div>' +
        '<div class="field full"><label>备注 / 交付说明</label><textarea name="note" placeholder="依赖条件、交付物、注意事项等">' + esc(d.note) + '</textarea></div>'
        : '') +
    '</div><div class="divider"></div><div class="sub-head">④ 工时' +
      '<span class="sub-note">' + (p ? '月底结算用；需与考勤打卡一致' : '可留空：按上午 / 下午默认 4h、全天 8h；月底结算看这里') + '</span></div><div class="form-grid">' +
      /* 新增时没有派单结论可看（那要等工作复核），工时独占一行；编辑态两列并排 */
      '<div class="field' + (p ? '' : ' full') + '"' + (hoursLocked ? ' title="' + esc(REVIEW_LOCK_TIP) + '"' : '') + '><label>本时段工时（小时）' + (hoursLocked ? ' <span class="tag tag-gray">' + icon('lock') + ' 已锁定</span>' : '') +
        '</label><input type="number" name="hours" min="0" max="24" step="0.5" value="' +
        (slotHours(d) > 0 ? slotHours(d) : '') + '" placeholder="留空按' + PLAN_PERIOD[periodOf(d)].label + '估算 ' + hoursOf(d) + 'h"' +
        (hoursLocked ? ' disabled' : '') + '>' +
        '<div class="field-hint">' + (hoursLocked
          ? esc(REVIEW_LOCK_TIP)
          : (peerN > 0
            ? '这个' + PLAN_PERIOD[periodOf(d)].label + '已有 ' + peerN + ' 条其他安排，工时填<b>这一段合计</b>，不用每条重复填'
            : '工时需与考勤打卡一致才可结算；同一时段再有别的安排，会共用这一份工时')) + '</div></div>' +
      (p ? '<div class="field"><label>派单结论</label><div class="static-value">' +
        esc(reviewStateText(d, 'dispatch')) +
        '</div><div class="field-hint">这里显示工作复核里的派单结论；申请单的批次流程在「工作复核」里按项目经理发起，不需要填工单号</div></div>' : '') +
    '</div>' + planLinkageHtml(p) + reviewStripOfPlan(p) +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存安排</button>',
      p ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-plan" data-id="' + esc(p.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  openModal(html, true);
  // 编辑态统一在这里标记，避免调用方忘记设置而变成「新建」
  if (p) document.getElementById('formPlan').dataset.editId = p.id;
  refreshPlanDateHint();
  refreshPlanKind();
}

/* 日期旁边那句提示：假期 / 调休 / 周末 / 工作日各说清楚，
 * 颜色跟着当天性质走，扫一眼就知道有没有排到假期上 */
function planDateHintHtml(k) {
  const h = HOL(k);
  if (!h) return { cls: '', text: '' };
  if (h.kind === 'holiday') return { cls: 'is-holiday', text: h.tip + ' · 排到假期会按值班计工时' };
  if (h.kind === 'makeup') return { cls: 'is-makeup', text: h.tip + ' · 按正常工作日计' };
  if (h.kind === 'weekend') return { cls: 'is-weekend', text: h.tip + ' · 不是值班的话，点「下一工作日」换一天' };
  return { cls: 'is-workday', text: h.tip };
}
function refreshPlanDateHint() {
  const el = document.getElementById('planDateHint');
  const inp = document.querySelector('#formPlan input[name="date"]');
  if (!el || !inp) return;
  const r = planDateHintHtml(inp.value);
  el.className = 'field-hint date-hint ' + (r.cls || '');
  el.textContent = r.text;
}
/* 请假 / 项目工作切换：项目选择器和请假类型二选一，顺带把「工作内容」的必填松掉
   —— 请假可以不写事由，保存时按请假类型命名 */
function refreshPlanKind() {
  const f = document.getElementById('formPlan');
  if (!f) return false;
  const picked = f.querySelector('input[name="planKind"]:checked');
  const leave = !!picked && picked.value === 'leave';
  const wb = f.querySelector('[data-plan-work-block]');
  const lb = f.querySelector('[data-plan-leave-block]');
  if (wb) wb.hidden = leave;
  if (lb) lb.hidden = !leave;
  /* 请假不需要挂问题 / 待办，③ 的小标题也换成「请假说明」 */
  const ib = f.querySelector('[data-plan-issue-block]');
  if (ib) ib.hidden = leave;
  const hw = f.querySelector('[data-head-work]');
  const hl = f.querySelector('[data-head-leave]');
  if (hw) hw.hidden = leave;
  if (hl) hl.hidden = !leave;
  const sn = f.querySelector('[data-plan-head3] .sub-note');
  if (sn) sn.hidden = leave;
  f.querySelectorAll('[data-plan-kind-pick]').forEach(el => {
    const inp = el.querySelector('input');
    el.classList.toggle('is-on', !!inp && inp.checked);
  });
  const title = f.elements['title'];
  if (title) {
    title.required = !leave;
    title.placeholder = leave ? '请假事由（可留空，默认按请假类型命名；支持 Markdown）'
                              : '例如：盘点模块接口联调\n- WAF 策略配置\n\n支持 Markdown，截图可直接粘贴';
  }
  return leave;
}
/* 顺延日期旁的提示：用的是同一个判断，只是文案更短 */
function refreshCarryHint() {
  const el = document.getElementById('pfCarryHint');
  const inp = document.getElementById('pfCarryDate');
  if (!el || !inp) return;
  const r = planDateHintHtml(inp.value);
  el.className = 'field-hint date-hint ' + (r.cls || '');
  el.textContent = r.text;
}

/* ============ 弹窗：工作反馈（挂在单条安排上） ============
 * 一条安排一份反馈：状态 = 结果（未开始 / 已完成 / 部分 / 顺延 / 取消），
 * 说明（产出、原因、需要谁配合）挂在 plan.feedback 上。
 * 不再有「一天一条日报」——同一天三条安排就三份反馈，各算各的。 */
const PF_TIP = {
  todo: '还没开始。改状态就是交代结果，改回这里等于撤销这次交代。',
  done: '已完成：写清交出了什么，月底对账不用再问。',
  part: '部分完成：写明做到哪一步、剩下的卡在哪。',
  carry: '顺延：写一句为什么顺延、选好落到哪天，说明会连同操作时间记进新安排的备注。',
  cancel: '取消：留一句原因，才能解释这段工时为什么没有投入。'
};
function pfCarryChildOf(p) { return DATA.plans.some(x => x.carryFrom === p.id); }
function pfStatusSegHtml(p, opt) {
  opt = opt || {};
  const locked = opt.disabled ? ' disabled' : '';
  return '<div class="fb-seg pf-seg">' + PLAN_STATUS_ORDER.map(k =>
    '<button type="button" class="fb-opt' + (p.status === k ? ' is-on is-' + k : '') + '"' +
      ' data-action="pf-status" data-id="' + esc(p.id) + '" data-value="' + k + '" title="' + esc(PF_TIP[k]) + '"' + locked + '>' +
      PLAN_STATUS[k].label + '</button>').join('') + '</div>';
}
function pfReasonHtml(p, f) {
  return '<div class="fb-causes" data-pf-causes="' + esc(p.id) + '">' +
    Object.keys(RESULT_CAUSE).map(k =>
      '<button type="button" class="fb-cause' + (f.cause === k ? ' is-on' : '') + '"' +
        ' data-action="pf-cause" data-id="' + esc(p.id) + '" data-value="' + esc(k) + '">' + RESULT_CAUSE[k] + '</button>').join('') +
    '</div>';
}
function pfPeopleHtml(p, f) {
  const list = (DATA.people || []).slice(0, 12);
  if (!list.length) return '<span class="muted">人员档案为空</span>';
  return list.map(pe =>
    '<button type="button" class="fb-person' + (f.supportIds.indexOf(pe.id) >= 0 ? ' is-on' : '') + '"' +
      ' data-action="pf-person" data-id="' + esc(p.id) + '" data-value="' + esc(pe.id) + '">' + esc(pe.name) + '</button>').join('');
}
/* 弹窗里改状态时先把已经写下的字收进数据，避免重绘把草稿冲掉。
 * 反馈窗里的三块输入就是表格的三列：CASE / 现场情况 → plan.caseNote，
 * 遗留问题 → plan.leftover，备注 → plan.note；feedback.note 跟着 caseNote 走，
 * 复核与导出仍按「有没有写反馈」判断。 */
function pfCollect(p) {
  const f = feedbackOf(p);
  const cs = document.getElementById('pfCase');
  if (cs) { p.caseNote = cs.value; f.note = String(p.caseNote || ''); }
  const lf = document.getElementById('pfLeftover');
  if (lf) p.leftover = lf.value;
  const rm = document.getElementById('pfRemark');
  if (rm) p.note = rm.value;
  const cr = document.getElementById('pfCarryReason');
  if (cr) p.carryReason = cr.value;
  const cn = document.getElementById('pfCauseNote');
  if (cn) f.causeNote = cn.value;
  return f;
}
/* 表格「CASE / 现场情况」列取这段文字：新数据在 caseNote，老数据只有 feedback.note */
const caseTextOf = p => (p ? (p.caseNote || (p.feedback && p.feedback.note) || '') : '');
let pfBackDate = '';

/* ============ 遗留问题：按类型直接登记待办 / 问题 ============
 * 不再做「文字 → 待办 / 问题」的二次转换：在遗留问题里选好类型写一行，登记即生成正式 log。
 * 登记属于这条安排的遗留，但不等于挂到安排上（不写 planIds），待办 / 问题列表照常显示；
 * 要置顶到反馈窗关联区，需在该条遗留上点「挂上」。表格、问题库、月底统计用的是同一条记录。
 * 输入行支持「问题：xxx」「待办：xxx」「[问题] xxx」前缀，写了前缀就按前缀的类型登记。 */
/* 遗留登记引用工作安排时，把「哪天 + 哪个时段 + 标题」写进说明：
   翻待办时不用再点开就知道是哪条安排，点标题还能直接回看。 */
function leftoverPlanRef(p) {
  const title = mdText(p && p.title) || '这条安排';
  if (!p || !p.date) return title;
  const period = (PLAN_PERIOD[periodOf(p)] || {}).label || '';
  return fmtCN(p.date) + (period ? ' ' + period : '') + ' ' + title;
}
function parseLeftEntry(raw, fallbackKind) {
  let s = String(raw || '').trim();
  let kind = fallbackKind === 'issue' ? 'issue' : 'todo';
  const m = s.match(/^(?:\[|【)\s*(问题|待办)\s*(?:\]|】)\s*[:：]?\s*|^(问题|待办)\s*[:：]\s*/);
  const label = m && (m[1] || m[2]);
  if (label) {
    kind = label === '问题' ? 'issue' : 'todo';
    s = s.slice(m[0].length);
  }
  s = s.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, '')
       .replace(/^\s*[-*+]\s+/, '')
       .replace(/^\s*\d+[.、)]\s*/, '')
       .replace(/^#+\s*/, '')
       .replace(/^\*\*|\*\*$/g, '')
       .trim();
  return { title: s, kind: kind };
}
function createPlanLeftLog(p, title, kind) {
  const now = Date.now();
  const k = LOG_KIND[kind] ? kind : 'todo';
  /* 登记到遗留问题 ≠ 挂到工作安排：不写 planIds，反馈窗顶部就不会置顶它，
     待办 / 问题列表也不会把它当成「已排期」剔除。点遗留区里的「挂上」才会真正关联。 */
  const obj = {
    id: uid(), projectId: p.projectId || '', planId: null, planIds: [], assetId: null,
    /* 工作反馈遗留里登记的「待办」默认无日期（以后再说）：遗留事项本来就没定哪天做，
       跟待办页顶部快捷登记的「默认今天」是两条路径，别混。问题仍继承这条安排的日期。 */
    date: k === 'todo' ? '' : (p.date || todayKey()), kind: k, title: title,
    detail: '在工作安排「' + leftoverPlanRef(p) + '」的遗留问题里按「' + LOG_KIND[k].label + '」登记',
    status: 'open', solution: '', owner: '', ownerId: '', updates: [], reopenCount: 0,
    createdAt: now, updatedAt: now, resolvedAt: null,
    leftoverPlanId: p.id
  };
  DATA.logs.push(obj);
  logEvent('link', '遗留问题登记' + LOG_KIND[k].label + '：' + title,
    [{ type: 'log', id: obj.id }, { type: 'plan', id: p.id }], { type: 'plan', id: p.id });
  return obj;
}
/* 这条安排真正关联的问题 / 待办：以 log.planIds 为权威，已解决的也列出来，
 * 这样「原先在编辑安排里挂过一条」的记录不会因为它闭环了就从反馈窗消失。 */
function pfLinkedLogs(p) {
  if (!p) return [];
  return (DATA.logs || []).filter(l => (l.planIds || []).indexOf(p.id) >= 0)
    .sort((a, b) => (logOpen(a) ? 0 : 1) - (logOpen(b) ? 0 : 1) ||
      String(a.title || '').localeCompare(String(b.title || ''), 'zh'));
}
/* 这条安排直接关联的外部支持单（plan.ticketIds），未关闭排前面。
 * 与问题 / 待办分开存、分开渲染：支持单有自己的详情与跟进流程，不套用 log 的快捷输入。 */
function pfLinkedTickets(p) {
  if (!p) return [];
  const ids = p.ticketIds || [];
  return (DATA.tickets || []).filter(t => ids.indexOf(t.id) >= 0)
    .sort((a, b) => (a.status === 'closed' ? 1 : 0) - (b.status === 'closed' ? 1 : 0) ||
      (Number(b.openedAt) || 0) - (Number(a.openedAt) || 0));
}
/* 反馈窗里就地给关联事项写一条跟进：不用跳到问题详情、不用填长表单。
 * 输入内容在弹窗重开（登记事项、挂上 / 摘掉）时会按 logId 还回去，写一半不会被冲掉。 */
function pfQuickKeep() {
  const out = Object.create(null);
  Array.prototype.forEach.call(document.querySelectorAll('[data-pf-quick-text]'), el => {
    if (el.value) out[el.dataset.pfQuickText] = el.value;
  });
  return out;
}
function pfQuickRestore(map) {
  Array.prototype.forEach.call(document.querySelectorAll('[data-pf-quick-text]'), el => {
    const v = map && map[el.dataset.pfQuickText];
    if (v) el.value = v;
  });
}
const pfQuickInput = logId => Array.prototype.find.call(
  document.querySelectorAll('[data-pf-quick-text]'), x => x.dataset.pfQuickText === logId);
function pfQuickFeedback(planId, logId, mode) {
  const p = DATA.plans.find(x => x.id === planId);
  const l = DATA.logs.find(x => x.id === logId);
  if (!p || !l) return;
  if ((l.planIds || []).indexOf(planId) < 0) { toast('这条没有挂在当前安排上', 'warn'); return; }
  const input = pfQuickInput(logId);
  const text = input ? String(input.value).trim() : '';
  if (!text) {
    toast('先写一句本轮进展，或点「带入 CASE」把现场情况带过来', 'warn');
    if (input) input.focus();
    return;
  }
  pfCollect(p);                                   // 三块正文先收住，重开反馈窗不丢字
  /* 问题不允许「一句进展顺手关掉」：把刚写的这句带进结案弹窗，补足根因 / 处理方式再关。
     待办 / 备忘没有归档价值，仍旧一键完成。 */
  if (mode === 'done' && l.status !== 'resolved' && isIssue(l)) {
    openResolveModal(logId, text);
    return;
  }
  const done = mode === 'done' && l.status !== 'resolved';
  const who = (staffIdsOf(p) || [])[0] || '';
  const n = addLogUpdate(l, {
    status: done ? 'resolved' : l.status, text: text,
    author: personName(who), authorId: who,
    solution: done ? text : ''
  });
  logEvent('follow', '工作反馈就地跟进「' + l.title + '」：第 ' + n + ' 次',
    [{ type: 'log', id: l.id }, { type: 'plan', id: p.id }], { type: 'log', id: l.id });
  if (input) input.value = '';
  save(); renderKeepWeekScroll();
  pfReopen(planId);
  const again = pfQuickInput(logId);
  if (again) again.focus();                        // 接着写下一条，不用再找输入框
  toast(done ? '已记下进展并标记为已解决' : '已追加第 ' + n + ' 次跟进到这条' + (LOG_KIND[l.kind] || LOG_KIND.issue).label);
}

/* 部分完成 → 持续跟进问题：把没做完的那部分单独转成问题，进入「问题跟进」被催办。
 * 原安排保留（状态 / 工时 / 复核都不动），新问题双向挂回这条安排，在反馈窗顶部直接写进展。 */
function pfFollowIssueOf(p) {
  if (!p) return null;
  return (DATA.logs || []).find(l => (l.fromPlanId && l.fromPlanId === p.id) ||
    (p.followIssueId && l.id === p.followIssueId)) || null;
}
function pfToIssueBarHtml(p) {
  const existed = pfFollowIssueOf(p);
  if (existed) {
    return '<div class="pf-to-issue-bar is-done"><div><b>已转为持续跟进的问题</b>' +
      '<span>本条安排关联区里可直接写进展；问题跟进页也会一直盯着它。</span></div>' +
      '<button type="button" class="btn btn-sm" data-action="open-issue" data-id="' + esc(existed.id) + '">查看问题</button></div>';
  }
  return '<div class="pf-to-issue-bar"><div><b>只完成了一部分？</b>' +
    '<span>把剩下的转成一条持续跟进的问题，进「问题跟进」后会被催办；原安排、工时与复核都保留。</span></div>' +
    '<button type="button" class="btn btn-sm btn-primary" data-action="pf-to-issue" data-id="' + esc(p.id) +
      '" title="生成一条关联到本安排的问题，去问题跟进里持续跟踪">转为跟进问题</button></div>';
}
function pfLeftCountText(p) {
  const parts = leftoverPartsOf(p);
  const linked = pfLinkedLogs(p).length + pfLinkedTickets(p).length;
  const bits = [];
  if (linked) bits.push('已关联 ' + linked + ' 条已置顶显示');
  if (parts.registered.length) bits.push('本条登记 ' + parts.registered.length + ' 条');
  if (parts.auto.length) bits.push('同项目当天还有 ' + parts.auto.length + ' 条可挂上');
  return bits.length ? bits.join(' · ') : '还没登记事项';
}
/* 一条事项的完整行：类型 / 标题 / 状态 / 跟进次数 / 最近进展 / 就地写进展。
 * 置顶区块与「同项目当天」线索共用这一行；只有真正挂到本安排上的才有快捷反馈输入框，
 * 这样同一个 logId 在弹窗里只会出现一个输入框，草稿回写与回车不会找错地方。 */
function pfLeftRowHtml(p, l, on) {
  const k = LOG_KIND[l.kind] || LOG_KIND.issue;
  const s = LOG_STATUS[l.status] || LOG_STATUS.open;
  const last = updatesOf(l).slice(-1)[0];
  const ups = updatesOf(l).length;
  const quick = on ? '<div class="pf-quick" data-log="' + esc(l.id) + '">' +
      '<input type="text" class="pf-quick-text" id="pfQuick_' + esc(l.id) + '"' +
        ' data-pf-quick-text="' + esc(l.id) + '">' +
      '<button type="button" class="pf-quick-btn" data-action="pf-quick-fill" data-log="' + esc(l.id) + '"' +
        ' data-tip="把「CASE / 现场情况」带进输入框\n可再补一句结论，回车即记">带入 CASE</button>' +
      '<button type="button" class="pf-quick-btn is-main" data-action="pf-quick-add" data-id="' + esc(p.id) + '"' +
        ' data-log="' + esc(l.id) + '" data-tip="按当前状态追加一条跟进\n会写进问题跟进时间线，时间 / 记录人自动带上">记进展</button>' +
      (l.status === 'resolved' ? '' :
        '<button type="button" class="pf-quick-btn" data-action="pf-quick-done" data-id="' + esc(p.id) + '"' +
          ' data-log="' + esc(l.id) + '" data-tip="写入进展并把这条标记为已解决\n解决结论同步归档，之后仍可重新打开">✓ 已解决</button>') +
    '</div>' : '';
  /* 没有跟进记录时，把这条待办 / 问题的原始说明露出来，打开就能知道它是什么事 */
  const memo = last && last.text
    ? lastUpdateLine(last, esc(tlClip(mdText(last.text), 70)), 'pf-left-last')
    : (l.detail ? '<div class="pf-left-last">事项说明：' + leftoverRegDetailHtml(l, { clip: 70 }) + '</div>' : '');
  return '<div class="pf-left-row' + (on ? ' is-linked' : '') + '">' +
    '<span class="pf-left-kind kind-' + esc(l.kind) + '" title="' + esc(k.label) + '">' + esc(k.label) + '</span>' +
    '<button type="button" class="pf-left-title" data-action="open-issue" data-id="' + esc(l.id) + '"' +
      ' data-tip="打开完整跟进时间线 / 编辑原始记录\n（叠在反馈窗上，关掉就回来）">' + esc(l.title) + '</button>' +
    '<span class="tag ' + s.cls + '">' + s.label + '</span>' +
    (ups ? '<span class="pf-left-follow" title="累计跟进次数">跟进 ' + ups + ' 次</span>' : '') +
    '<button type="button" class="btn btn-sm' + (on ? '' : ' btn-primary') + '" data-action="leftover-link"' +
      ' data-id="' + esc(l.id) + '" data-plan="' + esc(p.id) + '"' +
      ' title="' + (on ? '从这条安排上摘掉' : '挂到这条安排上，之后就能在顶部直接写进展') + '">' +
      (on ? '摘掉' : '挂上') + '</button>' +
    '</div>' + quick + memo;
}
/* 置顶区里的外部支持单行：点工单号 / 标题叠层打开支持单详情（关掉回到反馈窗），
 * 跟进要走支持单自己的表单，所以这里不放 log 那套快捷输入框。 */
function pfTicketRowHtml(p, t) {
  const st = TICKET_STATUS[t.status] || TICKET_STATUS.open;
  const ups = (t.updates || []).length;
  const last = (t.updates || []).slice().sort((a, b) => b.at - a.at)[0];
  const memo = last && last.text
    ? lastUpdateLine(last, esc(tlClip(mdText(last.text), 70)), 'pf-left-last') : '';
  return '<div class="pf-left-row is-linked">' +
    '<span class="pf-left-kind kind-ticket" title="外部支持单">支持单</span>' +
    '<button type="button" class="pf-left-title" data-action="open-ticket-linked" data-id="' + esc(t.id) + '"' +
      ' data-tip="打开支持单详情写跟进 / 关闭\n（叠在反馈窗上，关掉就回来）">' +
      (t.no ? '#' + esc(t.no) + ' ' : '') + esc(t.title || '') + '</button>' +
    '<span class="tag ' + st.cls + '">' + st.label + '</span>' +
    (ups ? '<span class="pf-left-follow" title="累计跟进次数">跟进 ' + ups + ' 次</span>' : '') +
    '<button type="button" class="btn btn-sm" data-action="ticket-unlink-plan" data-id="' + esc(t.id) + '"' +
      ' data-plan="' + esc(p.id) + '" title="从这条安排上摘掉这张支持单">摘掉</button>' +
    '</div>' + memo;
}
/* 置顶区块：这条安排原先在「编辑安排 → 关联问题 / 待办」里挂上的记录，含已解决。
 * 打开反馈第一眼就能看到、直接写进展，不用翻到下面的「遗留问题」区块。 */
function pfLinkedRowsHtml(p) {
  const linked = pfLinkedLogs(p);
  const tickets = pfLinkedTickets(p);
  if (!linked.length && !tickets.length) return '';
  const sep = '<div class="pf-left-sep">本条安排关联 · ' + (linked.length + tickets.length) +
    ' 条 <span>问题 / 待办下面写一句进展直接追加到时间线；支持单点标题打开详情跟进</span></div>';
  return sep + linked.map(l => pfLeftRowHtml(p, l, true)).join('') + tickets.map(t => pfTicketRowHtml(p, t)).join('');
}
/* 第 ② 块「遗留问题」：本条登记的事项 + 同项目当天可挂上的线索；关联记录已经置顶，不再重复渲染。
 * 登记的事项留在这一块，不写 planIds，所以待办 / 问题列表里也照常能看到；点「挂上」才移到顶部。 */
function pfLeftRowsHtml(p) {
  const parts = leftoverPartsOf(p);
  const linked = pfLinkedLogs(p);
  const goto = linked.length
    ? '<div class="pf-left-goto"><span>已关联的 ' + linked.length +
        ' 条待办 / 问题在弹窗最前面，打开即可看到并直接写进展</span>' +
        '<button type="button" class="btn btn-sm" data-action="pf-focus-linked"' +
          ' data-tip="滚回顶部的关联区块\n并把关联区高亮一下">回到顶部查看</button></div>'
    : '';
  const reg = parts.registered;
  const regHtml = reg.length
    ? '<div class="pf-left-sep">本条遗留登记 · ' + reg.length +
        ' 条 <span>点「挂上」才属于这条安排、置顶到关联区</span></div>' +
      reg.map(l => pfLeftRowHtml(p, l, false)).join('')
    : '';
  const auto = parts.auto;
  const autoHtml = auto.length
    ? '<div class="pf-left-sep">同项目当天其他未闭环 · ' + auto.length +
        ' 条 <span>点「挂上」后才属于这条安排</span></div>' +
      auto.map(l => pfLeftRowHtml(p, l, false)).join('')
    : '';
  if (!reg.length && !auto.length) return goto || '<div class="pf-left-none">还没登记事项。在上面选「待办 / 问题」写一条；' +
    '也可以留空，表格会自动带出该项目当天还没闭环的事。</div>';
  return goto + regHtml + autoHtml;
}
/* 反馈窗真正的滚动层是 .modal（max-height + overflow-y:auto），.modal-body 只是内容区。
 * 以前按 .pf-body.scrollTop 恢复，那层根本不滚，赋值恒为 0 —— 统一按「能滚的那一层」算。 */
function pfScrollHost() {
  const m = document.getElementById('modal');
  if (m && m.scrollHeight > m.clientHeight + 4) return m;
  const b = document.querySelector('#modalLayer .pf-body');
  if (b && b.scrollHeight > b.clientHeight + 4) return b;
  return m || b;
}
/* 登记后重开反馈窗：先把刚敲的字落库、清掉旧草稿，再把滚动位置还回去，接着写第二条不用来回滚 */
function pfReopen(planId) {
  const host = pfScrollHost();
  const top = host ? host.scrollTop : 0;
  const ll = document.querySelector('#pfLinkedTop .pf-linked-list');
  const listTop = ll ? ll.scrollTop : 0;   // 关联条目多时，置顶区块自己也有滚动条
  const quick = pfQuickKeep();          // 每条关联事项「写了一半的进展」按 logId 还回去
  const m = document.getElementById('modal');
  if (m) draftDrop(modalDraftKey(m));
  const bar = document.querySelector('#modalLayer .draft-bar');
  if (bar) bar.remove();
  openPlanFeedbackModal(planId, { backDate: pfBackDate, forceEdit: true });
  pfQuickRestore(quick);
  modalSetBase();                       // 恢复后的值就是新基线，别让防误关误判成「改过」
  const nh = pfScrollHost();
  if (nh && top) nh.scrollTop = top;
  const nll = document.querySelector('#pfLinkedTop .pf-linked-list');
  if (nll && listTop) nll.scrollTop = listTop;
  return nh;
}
function addPlanLeftItem(el) {
  const p = DATA.plans.find(x => x.id === (el && el.dataset.id));
  if (!p) return;
  const input = document.getElementById('pfLeftNew');
  const row = document.querySelector('#modalLayer .pf-left-add');
  const parsed = parseLeftEntry(input ? input.value : '', row ? row.dataset.pfAddKind : 'todo');
  if (!parsed.title) { toast('先写一条待办 / 问题再登记', 'warn'); if (input) input.focus(); return; }
  pfCollect(p);
  /* 同项目已有同名未解决记录就只挂接、不重复建单；连点「登记」也不会冒出两条一样的 */
  const dup = (DATA.logs || []).find(l => logOpen(l) && l.projectId === p.projectId &&
    String(l.title || '').trim() === parsed.title);
  if (dup) {
    /* 同名记录只登记为「本条遗留」，不写 planIds：登记不等于挂到安排上，
       否则会从待办列表消失、还跑到反馈窗顶部的关联区去。 */
    if (dup.leftoverPlanId !== p.id) dup.leftoverPlanId = p.id;
    save(); renderKeepWeekScroll(); pfReopen(p.id);
    const ni2 = document.getElementById('pfLeftNew'); if (ni2) ni2.focus();
    toast('这条已在问题库里，已登记到本条遗留问题（不重复建单）');
    return;
  }
  createPlanLeftLog(p, parsed.title, parsed.kind);
  save(); renderKeepWeekScroll();
  pfReopen(p.id);
  const ni = document.getElementById('pfLeftNew');
  if (ni) ni.focus();
  toast('已按' + LOG_KIND[parsed.kind].label + '登记「' + tlClip(parsed.title, 14) + '」到本条遗留问题');
}
function openPlanFeedbackModal(planId, opt) {
  opt = opt || {};
  const p = DATA.plans.find(x => x.id === planId);
  if (!p) return;
  pfBackDate = opt.backDate || '';   // 关窗不回到旧的那一天，每次都按调用方给的来
  /* 已经交代过的：先看只读详情，不是直接把表单 / Markdown 预览摊开 */
  if (!opt.forceEdit && planFeedbackDone(p)) { openPlanReadOnly(p.id, 'feedback'); return; }
  const f = feedbackOf(p);
  const proj = projectById(p.projectId);
  const depth = SettleCore.carryDepthOf(DATA, p);
  const child = pfCarryChildOf(p);
  const st = p.status || 'todo';
  const isCarry = st === 'carry';
  const isResult = statusIsResult(st);
  const needReason = st === 'part' || st === 'cancel';
  const headTitle = '工作反馈 · ' + (proj ? proj.name : '未关联项目');
  const linkedLogs = pfLinkedLogs(p);
  const linkedTickets = pfLinkedTickets(p);
  const linkedTotal = linkedLogs.length + linkedTickets.length;
  const linkedOpenN = linkedLogs.filter(logOpen).length + linkedTickets.filter(t => t.status !== 'closed').length;
  const headSub = fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label +
    (p.title ? ' · ' + esc(mdText(p.title)) : '') + (staffLabel(p) ? ' · ' + esc(staffLabel(p)) : '') +
    (linkedTotal
      ? '<button type="button" class="pf-linked-chip" data-action="pf-focus-linked"' +
          ' data-tip="这些是原先在「编辑安排 → 关联问题 / 待办 / 支持单」里挂上的记录\n点一下回到顶部的关联区块，可直接写进展">' +
          icon('paperclip') + '关联 ' + linkedTotal + ' 条事项' +
          (linkedTickets.length ? '（含支持单 ' + linkedTickets.length + '）' : '') + '</button>'
      : '');

  const statusSec = '<div class="pf-head">' +
      '<span class="pf-label">这条安排现在</span>' + pfStatusSegHtml(p) +
      (isResult ? '' : '<span class="pf-status-warn">请先勾选一个状态再保存</span>') +
      '<span class="pf-tip">' + esc(PF_TIP[st]) + '</span>' +
      (depth > 1 ? '<span class="tag tag-red" title="这条已经连续顺延 ' + depth + ' 次">顺延 ' + depth + ' 次</span>' : '') +
    '</div>';

  /* 写反馈时得先看到这条到底干了什么：只读展示工作内容与上下文，不在这里改 */
  const workSec = '<div class="pf-work">' +
      '<div class="pf-work-label">工作内容 · 只读</div>' +
      '<div class="pf-work-title">' + (p.title ? mdHtml(p.title) : '（未填写工作内容）') + '</div>' +
      '<div class="pf-work-meta">' + esc(fmtCN(p.date)) + ' · ' + PLAN_PERIOD[periodOf(p)].label +
        ' · ' + (proj ? esc(proj.name) : (isLeave(p) ? '请假 ' + leaveLabel(p) : '未关联项目')) +
        (staffLabel(p) ? ' · ' + esc(staffLabel(p)) : '') + '</div>' +
    '</div>';

  /* 顺延没有多余内容：只要一句为什么顺延 + 落到哪天。这句话会在保存时连同操作时间
     写进新安排的备注，多次顺延逐条追加；其余 CASE / 遗留 / 备注 / 原因等区块都不渲染。 */
  if (isCarry) {
    const carryWhySec = '<div class="fb-sec"><div class="fb-head"><i>1</i><b>顺延说明</b>' +
        '<span>写一句为什么顺延；保存时连同操作时间记到新安排的备注里，多次顺延依次追加</span></div>' +
        '<textarea id="pfCarryReason" class="fb-short" style="min-height:96px">' +
        esc(p.carryReason || '') + '</textarea></div>';
    const carryWhenSec = '<div class="fb-sec"><div class="fb-head"><i>2</i><b>顺延到哪天</b>' +
        '<span>' + (child ? '这条已经排过期，不再重复生成' : '保存时按原项目 / 时段 / 人员自动生成一条新安排') + '</span></div>' +
        '<div class="pf-carry">' +
          '<input type="date" class="fb-date" id="pfCarryDate" value="' + esc(p.carryTo || nextWorkdayKey(p.date)) + '">' +
          '<label class="pf-check"><input type="checkbox" id="pfCarryMake"' + (child ? ' disabled' : ' checked') + '> 同时排到这一天</label>' +
          (child ? '<span class="fb-done-tip">已排期</span>' : '') +
        '</div>' +
        '<div class="field-hint date-hint" id="pfCarryHint"></div></div>';
    const carryHtml = modalHead(headTitle, headSub) +
      '<div class="modal-body fb-body pf-body pf-carry-body" data-pf="' + esc(p.id) + '">' +
        statusSec + workSec + carryWhySec + carryWhenSec +
        '<div class="fb-hint">顺延原条不再占工作安排表格的位置，' +
          '这句说明会写进新安排的备注（带操作时间）。' +
          (f.at ? '上次交代于 ' + esc(fmtTime(f.at)) + '。' : '') +
          (isConfirmed(p) ? '这条已复核确认，改状态会留一条留痕供月底对账。' : '') + '</div>' +
      '</div>' +
      modalFoot('<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
        (st !== 'todo' ? '<button type="button" class="btn" data-action="pf-reset" data-id="' + esc(p.id) + '">撤销交代</button>' : '') +
        '<button type="button" class="btn btn-primary" data-action="pf-save" data-id="' + esc(p.id) + '">' + icon('check') + '保存顺延</button>');
    openModal(carryHtml, true);
    refreshCarryHint();
    return;
  }

  /* 原先在「编辑安排 → 关联问题 / 待办」里挂上的记录置顶：状态条下面第一块就是它，
   * 打开反馈不用往下滚就能看到这条问题 / 待办，并就地写一句进展。
   * 不占 ①②③ 的号（那三个号对应表格三列），没有关联记录时整块不渲染。 */
  const linkedTopSec = linkedTotal
    ? '<div class="pf-linked-top" id="pfLinkedTop"><div class="pf-linked-head">' +
        '<span class="pf-linked-pin">' + icon('paperclip') + '</span>' +
        '<b>这条安排关联的待办 / 问题 / 支持单</b>' +
        '<span class="pf-linked-badge">共 ' + linkedTotal + ' 条</span>' +
        (linkedOpenN ? '<span class="tag tag-orange">' + linkedOpenN + ' 条未闭环</span>' : '') +
        (st === 'done' && linkedOpenN ? '<span class="tag tag-red">安排已完成，但还有事项没闭环</span>' : '') +
        '<span class="pf-linked-sub">打开反馈先看这里 · 问题 / 待办写一句进展按回车即可追加到跟进时间线；' +
          '支持单点标题进详情跟进；' + (linkedTotal > 3 ? '条目较多时可在框内滚动 · ' : '') + '点标题看完整记录</span>' +
      '</div>' +
      '<div class="pf-linked-list pf-left-list" data-pf-linked-list="' + esc(p.id) + '">' + pfLinkedRowsHtml(p) + '</div>' +
      '<div class="pf-linked-foot">「带入 CASE」复用现场情况 ·「✓ 已解决」顺手闭环 ·「摘掉」解除挂接 · ' +
        '新事项在下面「遗留问题 / 关联事项」里登记，点「挂上」后才会到这里</div>' +
      '</div>'
    : '';

  /* 区块编号跟着「实际显示了哪些」自动往下走，条件区块不占号 */
  let step = 0;
  const no = () => String(++step);
  const caseVal = p.caseNote || f.note || '';

  /* 这三块就是周表格里的三列，填完保存后表格立刻能看到，不用再打开编辑安排 */
  const caseSec = '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>CASE / 现场情况</b>' +
      '<span>' + (isResult ? '保存后直接显示在表格的「CASE / 现场情况」列' : '还没开始可以先留空') +
      '，支持 Markdown 与截图粘贴</span></div>' +
      '<textarea data-md data-md-preview-first data-md-project="' + esc(p.projectId || '') + '" data-md-kind="工作安排" data-md-title="' + esc((p.title || '').slice(0, 16)) + '" data-md-field="现场情况" id="pfCase">' +
      esc(caseVal) + '</textarea></div>';

  /* 遗留问题 = 一句话说明 + 按类型登记的待办 / 问题清单，同一个区块里一次写完，不用再「转换」 */
  const leftParts = leftoverPartsOf(p);
  const leftCount = leftParts.linked.length + leftParts.auto.length;
  const leftoverSec = '<div class="fb-sec pf-left-sec"><div class="fb-head"><i>' + no() + '</i><b>遗留问题 / 关联事项</b>' +
      '<span>一句话写清还剩什么；原先关联的问题 / 待办置顶显示在弹窗最前面，新事项按「待办 / 问题」登记后显示在本区块</span>' +
      '<span class="pf-left-count" data-pf-left-count>' + esc(pfLeftCountText(p)) + '</span>' +
      (st === 'done' ? '<span class="tag tag-orange" data-pf-done-tag' + (leftCount ? '' : ' hidden') + '>标记已完成，但还有事项没闭环</span>' : '') +
      '</div>' +
      /* 只完成一部分：给一个明确的「转为持续跟进问题」入口，生成的问题进问题跟进被催办 */
      (st === 'part' ? pfToIssueBarHtml(p) : '') +
      '<textarea id="pfLeftover" style="min-height:76px">' +
      esc(p.leftover || '') + '</textarea>' +
      '<div class="pf-left-add" data-pf-add-kind="todo">' +
        '<div class="pf-add-kind" role="group" aria-label="登记类型">' +
          '<button type="button" class="pf-kind is-on" data-action="pf-add-kind" data-value="todo"' +
            ' title="登记成待办：之后要做的动作，可在待办备忘里排期 / 关闭">待办</button>' +
          '<button type="button" class="pf-kind" data-action="pf-add-kind" data-value="issue"' +
            ' title="登记成问题：需要排查 / 解决的异常，可在问题跟进里逐轮记录">问题</button>' +
        '</div>' +
        '<input id="pfLeftNew">' +
        '<button type="button" class="btn btn-sm btn-primary" data-action="pf-left-add" data-id="' + esc(p.id) + '"' +
          ' title="登记到本条遗留问题，表格列直接可见；待办 / 问题列表里仍会显示">登记</button>' +
      '</div>' +
      '<div class="pf-left-list" data-pf-list="' + esc(p.id) + '">' + pfLeftRowsHtml(p) + '</div>' +
      '<div class="pf-left-foot"><span class="muted">这里登记的待办 / 问题显示在本区块，也照常留在待办 / 问题列表里；点「挂上」才会移到顶部关联区，就能就地写进展、「带入 CASE」或「✓ 已解决」。</span></div>' +
      '</div>';

  const remarkSec = '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>备注 / 交付说明</b>' +
      '<span>依赖条件、交付物、注意事项，显示在表格的「备注」列</span></div>' +
      '<textarea id="pfRemark" style="min-height:76px">' +
      esc(p.note || '') + '</textarea></div>';

  const reasonSec = needReason
    ? '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>为什么是这个结果</b><span>选一条，月底看分布就知道卡在哪</span></div>' +
        pfReasonHtml(p, f) +
        '<textarea data-md data-md-preview-first data-md-project="' + esc(p.projectId || '') + '" data-md-kind="工作安排" data-md-title="' + esc((p.title || '').slice(0, 16)) + '" data-md-field="卡点说明" id="pfCauseNote" class="fb-short">' + esc(f.causeNote) + '</textarea></div>'
    : '';

  const carrySec = st === 'carry'
    ? '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>顺延到哪天</b>' +
        '<span>' + (child ? '这条已经排过期，不再重复生成' : '保存时按原项目 / 时段 / 人员自动生成一条新安排') + '</span></div>' +
        '<div class="pf-carry">' +
          '<input type="date" class="fb-date" id="pfCarryDate" value="' + esc(p.carryTo || nextWorkdayKey(p.date)) + '">' +
          '<label class="pf-check"><input type="checkbox" id="pfCarryMake"' + (child ? ' disabled' : ' checked') + '> 同时排到这一天</label>' +
          (child ? '<span class="fb-done-tip">已排期</span>' : '') +
        '</div>' +
        '<div class="field-hint date-hint" id="pfCarryHint"></div></div>'
    : '';

  /* 第三条出路：不排日期、先挂成待办。
     顺延要赌「那天我肯定有空」，取消又等于放弃 —— 单人用最常遇到的其实是第三种：
     这条还得做，但说不清哪天。转成待办就把它从当天的档期里摘出来，等有空再排。 */
  const wayOutSec = (st === 'part' || st === 'carry')
    ? '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>换个方式收尾</b>' +
        '<span>不打算定新日期？转成待办挂起来，等有空再排，不用硬填一天</span></div>' +
        '<div class="pf-wayout">' +
          '<button type="button" class="btn btn-sm" data-action="pf-handoff" data-id="' + esc(p.id) + '">' +
            icon('clock') + '转成待办（无日期）</button>' +
          '<span class="pf-wayout-hint">按原标题和上面写的现场情况建一条待办，这条安排记为「已转待办」；' +
            '当天不再算待办，也不进复核与工时结算，原记录保留可对账。</span>' +
        '</div></div>'
    : '';

  const peopleSec = isResult
    ? '<div class="fb-sec"><div class="fb-head"><i>' + no() + '</i><b>需要谁配合</b>' +
        '<span>选填，只是留个线索，不影响工时与复核</span></div>' +
        '<div class="fb-people">' + pfPeopleHtml(p, f) + '</div></div>'
    : '';

  const html = modalHead(headTitle, headSub) +
    '<div class="modal-body fb-body pf-body" data-pf="' + esc(p.id) + '">' +
      statusSec + workSec + linkedTopSec + caseSec + leftoverSec + remarkSec + reasonSec + carrySec + wayOutSec + peopleSec +
      '<div class="fb-hint">CASE / 现场情况、遗留问题、备注就是工作安排表格里的那三列，保存后立刻能在表格看到、点开再改；' +
        '原先在「编辑安排 → 关联问题 / 待办」里挂上的事项已置顶到弹窗最前面，打开就能看到、写一句进展即可直接追加到它的跟进时间线，' +
        '按「待办 / 问题」新登记的事项也会挂到这条安排并置顶，问题跟进与月底统计共用同一条记录。' +
        '复核那一层（派单 / 打卡 / 工时能不能结算）与本反馈各管各的。' +
        (f.at ? '上次交代于 ' + esc(fmtTime(f.at)) + '。' : '') +
        (isConfirmed(p) ? '这条已复核确认，改状态会留一条留痕供月底对账。' : '') + '</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
      (st !== 'todo' ? '<button type="button" class="btn" data-action="pf-reset" data-id="' + esc(p.id) + '">撤销交代</button>' : '') +
      '<button type="button" class="btn btn-primary" data-action="pf-save" data-id="' + esc(p.id) + '">' + icon('check') +
        (isResult ? '保存反馈' : '保存') + '</button>');
  openModal(html, true);
  refreshCarryHint();
}
function savePlanFeedback(planId) {
  const p = DATA.plans.find(x => x.id === planId);
  if (!p) return;
  const st = p.status || 'todo';
  /* 反馈就是交代结果：顶部没勾「已完成 / 部分完成 / 顺延 / 取消」一律不许保存 */
  if (!statusIsResult(st)) {
    toast('请先在顶部勾选一个完成状态（已完成 / 部分完成 / 顺延 / 取消），再保存反馈', 'warn');
    const seg = document.querySelector('.pf-body .pf-seg');
    if (seg) { seg.classList.remove('pf-shake'); void seg.offsetWidth; seg.classList.add('pf-shake'); }
    return;
  }
  const f = pfCollect(p);
  const reason = String(p.carryReason || '').trim();
  const note = String(p.caseNote || f.note || '').trim();
  const opAt = Date.now();
  let made = null;
  if (st === 'carry') {
    if (!reason) return toast('先写一句为什么顺延（写在「顺延说明」里）', 'warn');
    const dateEl = document.getElementById('pfCarryDate');
    const makeEl = document.getElementById('pfCarryMake');
    const to = dateEl && /^\d{4}-\d{2}-\d{2}$/.test(dateEl.value) ? dateEl.value : nextWorkdayKey(p.date);
    p.carryTo = to;
    f.note = reason;                   // 顺延只有一句说明，复核 / 导出按它判断「交代过了」
    if (!pfCarryChildOf(p) && (!makeEl || makeEl.checked)) made = createCarryPlan(p, to, reason, opAt);
  } else {
    f.note = note;
    if ((st === 'part' || st === 'cancel') && !note)
      return toast('先写一句「做到哪一步 / 为什么没做完」（写在 CASE / 现场情况里）', 'warn');
    if ((st === 'part' || st === 'cancel') && !f.cause)
      return toast('选一条原因，月底才能按原因看分布', 'warn');
    p.carryTo = '';
  }
  f.at = opAt;
  f.by = (DATA.people[0] || {}).id || '';
  logEvent('feedback', '工作反馈：' + fmtCN(p.date) + '「' + mdText(p.title) + '」→ ' + statusLabel(st) +
    ((st === 'carry' ? reason : note) ? '：' + tlClip((st === 'carry' ? reason : note).replace(/\s+/g, ' '), 40) : ''),
    [{ type: 'plan', id: p.id }], { type: 'plan', id: p.id });
  save();
  renderKeepWeekScroll();      // 周表格重绘后停在原来的横 / 纵位置，别把视线甩回最左边
  const back = pfBackDate;
  pfBackDate = '';
  closeModal();
  if (back) { openDailyModal(back); toast(made ? '已排到 ' + fmtCN(made.date) + '，并记下这条反馈' : '反馈已保存'); }
  else toast(made ? '已顺延到 ' + fmtCN(made.date) + ' 并生成安排' : '反馈已保存');
}
/* 顺延说明写进新安排的备注：一句为什么顺延 + 操作时间；多次顺延逐条追加，不覆盖旧说明。
   原记录不再在表格里占行，靠 carryFrom 与这段备注追溯挪到了哪。 */
function carrySourceNote(p, reason, at) {
  const stamp = fmtStamp(at == null ? Date.now() : at);
  const line = '顺延说明（' + stamp + '）：' + String(reason == null ? '' : reason).replace(/\s+/g, ' ').trim();
  const base = String(p.note || '').trim();
  return base ? base + '\n' + line : line;
}
/* 顺延落排期：按原项目 / 时段 / 人员生成一条新安排，记住来源，连续顺延次数顺着 carryFrom 往上数 */
function createCarryPlan(p, to, reason, at) {
  if (!p) return null;
  to = to || p.carryTo || nextWorkdayKey(p.date);
  if (pfCarryChildOf(p)) return null;
  const why = reason == null ? (p.carryReason || '') : reason;
  const np = {
    id: uid(), projectId: p.projectId, date: to, title: p.title, status: 'todo',
    period: p.period, staff: p.staff, staffIds: (p.staffIds || []).slice(),
    caseNote: p.caseNote || '', leftover: '', note: carrySourceNote(p, why, at), carryReason: '',
    feedback: { note: '', cause: '', causeNote: '', supportIds: [], at: null, by: '' },
    carryTo: '', carryFrom: p.id,
    checkin: '', hoursRv: '', dispatch: '', dispatchRv: '', ticket: '',
    reviewNote: '', reviewedAt: null, reviewerId: '',
    confirmedAt: null, confirmedBy: '', confirmMode: '', confirmMiss: [],
    hours: 0, issueIds: [], ticketIds: [], batchId: '', dispatchedAt: null, ticketNo: '', submittedAt: null,
    createdAt: Date.now()
  };
  DATA.plans.push(np);
  p.carryTo = to;
  logEvent('plan', '顺延：' + fmtCN(p.date) + '「' + mdText(p.title) + '」→ ' + fmtCN(to),
    [{ type: 'project', id: p.projectId }], { type: 'plan', id: p.id });
  return np;
}
function togglePfCause(planId, code) {
  const p = DATA.plans.find(x => x.id === planId);
  if (!p) return;
  const f = pfCollect(p);
  f.cause = f.cause === code ? '' : code;
  save();
  document.querySelectorAll('[data-pf-causes] .fb-cause').forEach(b =>
    b.classList.toggle('is-on', b.dataset.value === f.cause));
}
function togglePfPerson(planId, id) {
  const p = DATA.plans.find(x => x.id === planId);
  if (!p) return;
  const f = feedbackOf(p);
  const at = f.supportIds.indexOf(id);
  if (at >= 0) f.supportIds.splice(at, 1); else f.supportIds.push(id);
  save();
  document.querySelectorAll('.pf-body .fb-person').forEach(b =>
    b.classList.toggle('is-on', f.supportIds.indexOf(b.dataset.value) >= 0));
}
/* 状态小签：列表、复核行、详情里统一用它，点一下直接开反馈 */
function planStatusMiniHtml(p, opt) {
  opt = opt || {};
  const st = p.status || 'todo';
  if (st === 'todo' && !opt.always) return '';
  const cls = st === 'todo' ? 'is-none' : 'is-' + st;
  const late = st === 'todo' && p.date < todayKey();
  return '<button type="button" class="fb-mini ' + cls + '" data-action="plan-feedback" data-id="' + esc(p.id) + '"' +
    ' title="' + esc(late ? '这条还没交代结果' : '工作反馈：' + statusLabel(st)) + '">' +
    (late ? '未交代' : statusLabel(st)) + '</button>';
}

/* ============ 弹窗：当天安排（状态汇总，不再是日报） ============ */
/* 当前是不是从「当天安排」里点进来的：是的话保存反馈后回到那一天 */
function currentDailyDate() {
  const box = document.querySelector('#modalLayer .fb-body[data-daily]');
  return box ? (box.dataset.daily || '') : '';
}
function dayStatusBarHtml(ps) {
  const st = SettleCore.resultStats(ps);
  // resultStats 的「没交代」落在 none 上，未开始这一格要单独取
  const chip = (k, n) => '<span class="fb-sum-chip is-' + k + '">' + statusLabel(k) + ' <b>' + n + '</b></span>';
  const chips = PLAN_STATUS_ORDER.map(k => chip(k, k === 'todo' ? st.none : st[k])).join('');
  const tip = st.none
    ? '<span class="fb-sum-tip is-warn">还有 ' + st.none + ' 条没交代结果</span>'
    : '<span class="fb-sum-tip is-ok">' + (ps.length ? '当天安排都已交代' : '当天没有工作安排') + '</span>';
  return '<div class="fb-sum">' + chips + tip +
    (ps.length ? '<span class="fb-sum-rate">按结果算完成率 ' + st.rate + '%</span>' : '') + '</div>';
}
function dayPlanRowHtml(p) {
  const proj = projectById(p.projectId);
  const f = feedbackOf(p);
  const depth = SettleCore.carryDepthOf(DATA, p);
  const st = p.status || 'todo';
  const note = String(f.note || '').trim();
  const leftN = leftoverAllOf(p).length;
  return '<div class="fb-plan is-set is-' + st + '">' +
    '<div class="fb-plan-top">' +
      '<span class="tag ' + PLAN_PERIOD[periodOf(p)].cls + '">' + PLAN_PERIOD[periodOf(p)].label + '</span>' +
      '<span class="fb-proj">' + esc(isLeave(p) ? ('请假 · ' + leaveLabel(p)) : (proj ? proj.name : '未关联项目')) + '</span>' +
      (depth > 1 ? '<span class="tag tag-red" title="连续顺延 ' + depth + ' 次">顺延 ' + depth + ' 次</span>' : '') +
      '<span class="tag ' + PLAN_STATUS[st].cls + '">' + statusLabel(st) + '</span>' +
      (leftN ? '<button type="button" class="tag tag-gray fb-left-chip" data-action="plan-feedback" data-id="' + esc(p.id) + '"' +
        ' title="这条安排还挂着 ' + leftN + ' 条未闭环事项，点开反馈可以看是哪些">遗留 ' + leftN + '</button>' : '') +
    '</div>' +
    '<div class="fb-plan-mid"><button class="wk-link" data-action="plan-feedback" data-id="' + esc(p.id) + '">' +
      esc(mdText(p.title)) + '</button>' + (staffLabel(p) ? '<span class="muted">' + esc(staffLabel(p)) + '</span>' : '') + '</div>' +
    (note ? '<div class="fb-note">' + esc(tlClip(mdText(note), 90)) + '</div>'
          : (st === 'todo' ? '<div class="fb-note is-empty">还没交代结果</div>' : '')) +
    (st === 'carry' && p.carryTo ? '<div class="fb-note is-carry">顺延到 ' + esc(fmtCN(p.carryTo)) +
      (pfCarryChildOf(p) ? ' · 已排期' : ' · 还没排期') + '</div>' : '') +
    '<div class="fb-plan-bot">' +
      '<select class="cell-select st-' + st + '" data-plan-status="' + esc(p.id) + '" title="改状态会打开工作反馈">' +
        optionList(PLAN_STATUS, st) + '</select>' +
      '<button class="btn btn-sm" data-action="plan-feedback" data-id="' + esc(p.id) + '">' +
        (note || st !== 'todo' ? '查看 / 改反馈' : '填写反馈') + '</button>' +
    '</div></div>';
}
function openDailyModal(date) {
  const ps = plansOnSorted(date);
  const ls = logsOn(date);
  const rv = reviewStats(ps);
  const logList = ls.length ? ls.map(l => {
    const proj = projectById(l.projectId);
    const last = updatesOf(l).slice(-1)[0];
    return '<div class="log-item"><div class="log-item-top">' + tagOf(LOG_KIND, l.kind) +
      '<span class="log-item-title">' + esc(l.title) + '</span>' + logStatusTag(l) +
      '<button class="btn btn-sm" data-action="open-issue" data-id="' + esc(l.id) + '">跟进 ' + followCount(l) + '</button>' +
      '<button class="icon-btn" data-action="edit-log" data-id="' + esc(l.id) + '" title="编辑">' + icon('edit') + '</button>' +
      '</div>' +
      '<div class="log-item-body">' + esc(proj ? proj.name : '未关联项目档案') +
      (ownerLabel(l) ? ' · 责任人 ' + esc(ownerLabel(l)) : '') +
      (l.detail ? ' · ' + leftoverRegDetailHtml(l, { clip: 80 }) : '') + '</div>' +
      (last && last.text ? lastUpdateLine(last, esc(tlClip(mdText(last.text), 80)), 'log-item-solution') : '') +
      '<div class="log-item-foot">' + followBadge(l) + (isStale(l) ? '<span class="tag tag-red">久未跟进</span>' : '') + '</div></div>';
  }).join('') : '<div class="empty" style="padding:14px">暂无问题 / 待办记录</div>';

  const reviewStrip = '<div class="review-strip"><div class="review-strip-stats">' +
    REVIEW_ITEMS.map(it => {
      const s = rv[it.key];
      return '<span class="rv-chip ' + (s.no ? 'rv-no' : 'rv-yes') + '">' + it.label + ' 已 ' + s.yes + ' / 共 ' + rv.total + '</span>';
    }).join('') +
    '<span class="muted">复核完成 ' + rv.done + ' / ' + rv.total + (rv.bad ? ' · 异常 ' + rv.bad : '') + '</span></div>' +
    '<button class="btn btn-sm" data-action="goto" data-view="review" data-review-date="' + date + '">' + icon('clipboard') + '去复核打卡 / 工时 / 派单</button></div>';

  const html = modalHead(fmtCN(date) + ' · 当天安排与反馈',
    '状态挂在每条安排上：改状态即交代结果，这里只是当天的汇总视图') +
    '<div class="modal-body fb-body" data-daily="' + esc(date) + '">' +
      dayStatusBarHtml(ps) +
      '<div class="fb-sec"><div class="fb-head"><b>当天安排</b><span>' + ps.length + ' 条 · 点标题或「填写反馈」逐条交代</span>' +
        '<button class="btn btn-sm" data-action="new-plan" data-date="' + date + '">+ 添加安排</button></div>' +
        '<div class="fb-plan-list">' + (ps.length ? ps.map(dayPlanRowHtml).join('') : '<div class="empty" style="padding:14px">当天还没有工作安排</div>') + '</div></div>' +
      '<div class="divider"></div>' +
      '<div class="sub-head">当天记下的事（' + ls.length + '）' +
        '<button class="btn btn-sm" data-action="quick-capture" data-date="' + date + '">' + icon('plus') + '快记一条</button></div>' +
      logList +
      '<div class="divider"></div>' +
      '<div class="sub-head">结算复核（另一层：这份工时能不能算）</div>' +
      reviewStrip +
      '<div class="fb-hint">反馈记「这条安排实际做成了什么」，复核判「这份工时能不能结算」；' +
        '顺延 / 取消的安排通常没有投入，工时格会标黄提醒，但不拦你填。</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
      '<button type="button" class="btn" data-action="new-plan" data-date="' + date + '">' + icon('plus') + '添加安排</button>');
  openModal(html, true);
}
/* 日历上的小圆点：过去的日子还有没交代的标红，全部交代过标绿，今天不打扰 */
function fbDotHtml(date) {
  const ps = plansOn(date);
  if (!ps.length) return '';
  const st = SettleCore.resultStats(ps);
  const tk = todayKey();
  if (date < tk && st.none) {
    return '<span class="fb-dot fb-overdue" title="' + esc(fmtCN(date) + ' · 还有 ' + st.none + ' 条没交代结果') + '"></span>';
  }
  if (!st.none && date <= tk) {
    return '<span class="fb-dot fb-submitted" title="' + esc(fmtCN(date) + ' · ' + ps.length + ' 条安排都已交代') + '"></span>';
  }
  return '';
}

/* ============ 弹窗：记录编辑 / 新增 ============ */
function openLogModal(id, presetDate, presetKind, presetProject) {
  const l = id ? DATA.logs.find(x => x.id === id) : null;
  const d = l || {
    kind: LOG_KIND[presetKind] ? presetKind : 'issue',
    /* 新建记录不预选项目：按活动顺序展示让人自己挑；只有从某个项目点进来时才带 presetProject */
    projectId: presetProject || '',
    /* 待办默认落在今天：登记时随手记的都要能进当天议程；想「以后再说」把日期清掉即可。
       其它类型仍留空，只有外部明确带了 presetDate 才预填。 */
    date: presetDate || (presetKind === 'todo' ? todayKey() : ''), title: '', detail: '', status: 'open', solution: '', owner: '', assetId: ''
  };
  const kindLabel = (LOG_KIND[d.kind] || LOG_KIND.issue).label;
  /* 最终结论是「问题」才有的东西：待办做完就完了，备忘只是记一笔。
     老数据里待办 / 备忘如果已经写过结论，仍然把字段显示出来，方便看见和清空，不至于藏起来丢内容。 */
  const solAnswered = String(d.solution || '').trim() !== '';
  const showSolution = d.kind === 'issue' || solAnswered;
  const followTip = l && followCount(l)
    ? '<div class="info-tip">该事项已跟进 ' + followCount(l) + ' 次；逐轮排查请在「问题跟进」里追加，此处只改原始登记信息</div>' : '';
  const html = modalHead(l ? '编辑' + kindLabel : '新增' + kindLabel, '记录会同时出现在当天安排、项目档案与问题 / 待办清单中') +
    '<form id="formLogEdit"><div class="modal-body">' + followTip + '<div class="form-grid">' +
      '<div class="field"><label>类型</label><select name="kind">' + optionList(LOG_KIND, d.kind) + '</select></div>' +
      '<div class="field"><label>截止日期</label><input type="date" name="date" value="' + esc(d.date) + '"></div>' +
      /* 关联项目单独占一整行：客户 / 项目 / 编号拼起来较长，半栏会挤成省略 */
      '<div class="field full"><label>关联项目</label><select name="projectId">' + projectOptions(d.projectId, true) + '</select></div>' +
      '<div class="field"><label>状态</label><select name="status">' + optionList(LOG_STATUS, d.status) + '</select></div>' +
      '<div class="field"><label>优先级 / 四象限</label><select name="priority">' +
        '<option value=""' + (!d.priority ? ' selected' : '') + '>未分类</option>' +
        Object.keys(PRIORITY).map(k => '<option value="' + k + '"' + (d.priority === k ? ' selected' : '') + '>' + PRIORITY[k].label + '</option>').join('') +
        '</select></div>' +
      '<div class="field full"><div class="field-hint">重要紧急的排最前、优先催办；不重要不紧急的可放到最后，避免占用注意力。待办登记默认今天；把截止日期清空 = 以后再说：仍留在清单里、排到最后，不算逾期也不催办；补上日期即可恢复正常排序。</div></div>' +
      personFieldHtml('ownerId', d.ownerId || ownerIdOf(d), { label: '责任人', emptyLabel: '暂不指定' }) +
      '<div class="field"><label>关联设备（可选）</label><select name="assetId"' + ASSET_SEARCH_ATTRS + '>' + assetOptions(d.assetId, true, true) + '</select></div>' +
      '<div class="field full"><label>标题 <span class="req">*</span></label><input name="title" required value="' + esc(d.title) + '" placeholder="简要描述问题或待办"></div>' +
      '<div class="field full"><label>关联工作安排（可选，可多选）</label>' +
        '<details class="pick-wrap"' + ((d.planIds || []).length ? ' open' : '') + '><summary>选择工作安排' +
          '<span class="pick-sum-count">已关联 ' + (d.planIds || []).length + ' 条' +
          (DATA.plans.length ? ' / 共 ' + DATA.plans.length + ' 条' : '') + '</span></summary>' +
          planPickListHtml(d.planIds || [], { name: 'planIds' }) + '</details>' +
        '<div class="field-hint">例如「某接口字段不一致」这个问题，可以同时挂上现场排查的两三天安排</div></div>' +
      '<div class="field full"><label>下一步动作（当前该做的那一件事）</label><input name="nextAction" value="' + esc(d.nextAction || '') + '" placeholder="动词开头，可立即执行：例如「联系张工要设备日志」"><div class="field-hint">GTD 视角的关键一步：留空也可以，填上后会在待办 / 问题卡片上单独标出来，提醒自己从哪一步动手</div></div>' +
      '<div class="field full"><label>问题描述 / 待办说明</label><textarea name="detail" data-md data-md-project="' + esc(d.projectId || '') + '" data-md-kind="' + esc(kindLabel) + '" data-md-title="' + esc((d.title || '').slice(0, 16)) + '" data-md-field="问题描述" placeholder="现象、影响范围、下一步动作；支持 Markdown 与截图">' + esc(d.detail) + '</textarea></div>' +
      '<div class="field full" data-log-solution' + (showSolution ? '' : ' hidden') + '><label>最终解决结论</label><textarea name="solution" data-md data-md-project="' + esc(d.projectId || '') + '" data-md-kind="' + esc(kindLabel) + '" data-md-title="' + esc((d.title || '').slice(0, 16)) + '" data-md-field="解决结论" style="min-height:92px" placeholder="根因与最终处理方式，支持 Markdown 与截图">' + esc(d.solution) + '</textarea>' +
      '<div class="field-hint">多轮排查过程请在问题跟进时间线里逐次追加；这里只保留最终结论。状态改为「已解决」后，问题会进入「问题归档」</div></div>' +
    '</div>' +
      /* 子任务的拆解与打勾属于「编辑原始记录」，详情弹窗只展示进度徽章，不再塞一整块编辑区 */
      (l ? '<div class="divider"></div><div class="sub-head"><span>子任务（' + subtaskDoneN(l) + '/' + subtasksOf(l).length + '）</span></div>' + subtaskBoxHtml(l) : '') +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">保存记录</button>',
      l ? '<button type="button" class="btn btn-danger" style="margin-right:auto" data-action="delete-log" data-id="' + esc(l.id) + '">' + icon('trash') + '删除</button>' : ''
    ) + '</form>';
  openModal(html);
  /* 弹窗里能直接换类型：切到「问题」才把结论字段放出来，切回待办 / 备忘时
     如果已经写了内容就保留可见，避免刚写的字被藏起来 */
  const kindSel = document.querySelector('#formLogEdit select[name="kind"]');
  const solField = document.querySelector('#formLogEdit [data-log-solution]');
  if (kindSel && solField) {
    const solBox = solField.querySelector('textarea[name="solution"]');
    const sync = () => {
      const answered = !!(solBox && String(solBox.value || '').trim());
      solField.hidden = kindSel.value !== 'issue' && !answered;
    };
    kindSel.addEventListener('change', sync);
    sync();
  }
}

/* 编辑安排时顺带把这条的复核状态与去向摆出来，不用再回列表找 */
function reviewStripOfPlan(p) {
  if (!p || !p.id) return '';
  const pills = REVIEW_ITEMS.map(it => {
    const st = reviewStateOf(p, it.key);
    return '<span class="rv-pill ' + reviewStateCls(st) + '" title="' + esc(it.full) + '">' +
      it.label + ' ' + rvLabel(it.key, st) + '</span>';
  }).join('');
  return '<div class="plan-review-strip">' +
    '<span class="prs-label">当前复核</span>' + pills +
    (isConfirmed(p) ? '<span class="tag tag-green">' + icon('lock') + ' 已确认 ' + esc(fmtTime(p.confirmedAt).split(' ')[0]) + ' · 三项已锁定</span>'
      : '<span class="tag tag-gray">未确认</span>') +
    '<button type="button" class="link-btn" data-action="goto" data-view="review" data-review-date="' + esc(p.date) + '">去复核这条 →</button>' +
    '</div>';
}

/* ============ 弹窗：问题跟进详情 ============ */
/* 子任务变更后重开编辑弹窗：先把主表单没保存的修改读回，重开再填回去，
   这样勾一条 / 删一条 / 加一条都不会把正在改的标题、说明冲掉。
   若当前不在编辑弹窗（列表就地操作），就不强行弹窗。 */
function reopenLogModalKeepingDraft(id) {
  const cur = document.getElementById('formLogEdit');
  let draft = null;
  if (cur && formVal(cur, 'id') === id) {
    draft = {};
    ['kind', 'date', 'projectId', 'status', 'priority', 'ownerId', 'assetId', 'title',
      'nextAction', 'detail', 'solution'].forEach(k => { draft[k] = formVal(cur, k); });
  }
  openLogModal(id);
  if (draft) {
    const ef = document.getElementById('formLogEdit');
    if (ef) Object.keys(draft).forEach(k => {
      const field = ef.elements[k];
      if (field && field.type !== 'hidden') field.value = draft[k];
    });
  }
}
const reopenAfterSubtask = id => {
  if (document.getElementById('formLogEdit')) reopenLogModalKeepingDraft(id);
};

/* 子任务清单：只在「编辑原始记录」弹窗里出现。
   点圆圈打勾、点垃圾桶删除；底部输入框回车即可新增，用来把一件事拆成几步。 */
function subtaskBoxHtml(l) {
  const all = subtasksOf(l);
  const done = subtaskDoneN(l);
  const pct = all.length ? Math.round(done * 100 / all.length) : 0;
  return '<div class="subtask-box">' +
    (all.length
      ? '<div class="subtask-progress"><span style="width:' + pct + '%"></span></div>' +
        '<ul class="subtask-list">' + all.map(s =>
          '<li class="subtask-item' + (s.done ? ' is-done' : '') + '">' +
            '<button type="button" class="st-check" data-action="subtask-toggle" data-id="' + esc(l.id) +
              '" data-sid="' + esc(s.id) + '" title="' + (s.done ? '标记为未完成' : '标记完成') + '">' + icon('check') + '</button>' +
            '<span class="st-title">' + esc(s.title) + '</span>' +
            '<button type="button" class="icon-btn st-del" data-action="subtask-del" data-id="' + esc(l.id) +
              '" data-sid="' + esc(s.id) + '" title="删除这条子任务">' + icon('trash') + '</button>' +
          '</li>').join('') + '</ul>'
      : '<div class="link-empty">还没有子任务。把这件事拆成几小步，做一步勾一步。</div>') +
    '<div class="subtask-add" data-subtask-add="' + esc(l.id) + '">' +
      '<input data-subtask-title placeholder="加一条子任务，回车添加" autocomplete="off">' +
      '<button type="button" class="btn btn-sm" data-action="subtask-add" data-id="' + esc(l.id) + '">' +
        icon('plus') + '添加</button></div></div>';
}

/* 列表标题旁的「+」：就地展开一行输入框，回车即存；存完再展开一次，方便连着加几条 */
function closeQuickSubtask() {
  document.querySelectorAll('.st-quick-form').forEach(f => f.remove());
}
function openQuickSubtask(btn) {
  if (!btn) return;
  const td = btn.closest('td');
  const id = btn.dataset.id || '';
  if (!td || !id) return;
  const opened = td.querySelector('.st-quick-form');
  if (opened) {
    const box = opened.querySelector('input[name="title"]');
    if (box) box.focus();
    return;
  }
  closeQuickSubtask();
  const l = DATA.logs.find(x => x.id === id);
  if (!l) { toast('这条待办已不存在'); return; }
  const form = document.createElement('form');
  form.id = 'formSubtaskQuick';
  form.className = 'st-quick-form';
  form.dataset.logId = id;
  form.innerHTML = '<input name="title" placeholder="子任务：要做什么？回车即添加" autocomplete="off">' +
    '<button type="submit" class="btn btn-sm">' + icon('plus') + '添加</button>' +
    '<button type="button" class="link-btn" data-action="subtask-quick-cancel">取消</button>';
  const title = td.querySelector('.td-title');
  if (title) title.insertAdjacentElement('afterend', form); else td.appendChild(form);
  const box = form.querySelector('input[name="title"]');
  if (box) box.focus();
}

/* 遗留登记那条说明里的工作安排是可点入口。
   新数据靠 leftoverPlanId 精确定位；旧数据只有标题时按标题回查一次，查不到就只显示原文。 */
function leftoverPlanOfLog(l) {
  if (!l) return null;
  const plans = DATA.plans || [];
  const byId = l.leftoverPlanId && plans.find(p => p.id === l.leftoverPlanId);
  if (byId) return byId;
  const m = String(l.detail || '').match(/^在工作安排「([^」]+)」的遗留问题里按「/);
  if (!m) return null;
  /* 标题完全相同的优先；「未完成的方案沟通」不能再误认成「方案沟通」这类短标题后缀 */
  const exact = plans.find(p => p.title === m[1] && (!l.projectId || p.projectId === l.projectId)) ||
    plans.find(p => p.title === m[1]);
  if (exact) return exact;
  return plans.find(p => p.title && m[1].endsWith(p.title) &&
    (!l.projectId || p.projectId === l.projectId)) || null;
}
/* 列表 / 卡片里只给一行位置，clip 只截后面的说明，来源安排链接始终完整保留 */
function leftoverRegDetailHtml(l, opt) {
  const clip = opt && opt.clip ? opt.clip : 0;
  const raw = String(l.detail || '');
  const p = leftoverPlanOfLog(l);
  const plain = () => clip ? esc(tlClip(mdText(raw), clip)) : mdHtml(raw);
  if (!p) return plain();
  const m = raw.match(/^在工作安排「[\s\S]*?」的遗留问题里按「([\s\S]*?)」登记([\s\S]*)$/);
  if (!m) return plain();
  const ref = leftoverPlanRef(p);
  const tail = '的遗留问题里按「' + m[1] + '」登记' + m[2];
  return '在工作安排「<button type="button" class="leftover-plan-link"' +
    ' data-action="open-leftover-plan" data-id="' + esc(p.id) + '" data-log="' + esc(l.id) + '"' +
    ' title="' + esc(ref + ' · 点击只读查看这条工作安排') + '">' + esc(ref) + '</button>」' +
    (clip ? esc(tlClip(mdText(tail), clip)) : esc(tail));
}
function openIssueModal(id, opt) {
  const l = DATA.logs.find(x => x.id === id);
  if (!l) { toast('记录不存在'); return; }
  const p = projectById(l.projectId);
  const a = l.assetId ? assetById(l.assetId) : null;
  const ups = updatesOf(l);
  const st = LOG_STATUS[l.status] || LOG_STATUS.open;

  const kindLabel = (LOG_KIND[l.kind] || LOG_KIND.issue).label;
  const summary = [
    ['当前状态', st.label], ['累计跟进', ups.length + ' 次'],
    ['登记至今', logDurationDays(l) + ' 天'],
    ['最近更新', staleDaysOf(l) === 0 ? '今天' : staleDaysOf(l) + ' 天前']
  ].map(([k, v]) => '<div class="issue-stat"><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('');
  const staleTip = isStale(l) ? '<div class="stale-tip">已 ' + staleDaysOf(l) +
    ' 天没有新进展，建议追加一次跟进，或明确下一步动作与等待对象</div>' : '';
  const issueOnly = isIssue(l);
  const metaRows = [
    ['关联项目', p ? entityChip('project', p.id) : '<span class="muted">未关联项目</span>'],
    ['责任人', ownerIdOf(l) ? entityChip('person', ownerIdOf(l)) : esc(ownerLabel(l) || '未指派')],
    ['优先级', PRIORITY[priorityOf(l)]
      ? '<span class="tag ' + PRIORITY[l.priority].cls + '">' + PRIORITY[l.priority].label + '</span>'
      : '<span class="muted">未分类</span>'],
    ['关联设备', a ? entityChip('asset', a.id) : '<span class="muted">无</span>'],
    ['登记日期', esc(fmtCN(l.date))], ['重新打开', esc((l.reopenCount || 0) + ' 次')]
  ].map(([k, v]) => '<div class="issue-meta-item"><span>' + k + '</span><b>' + v + '</b></div>').join('');
  // 关联的工作安排：点一下直接打开那条安排
  const linkedPlans = (l.planIds || []).map(pid => DATA.plans.find(x => x.id === pid)).filter(Boolean);
  const kn = (DATA.knowledge || []).filter(k => k.logId === l.id);
  const knBlock = kn.length
    ? '<div class="sub-head">已沉淀的知识（' + kn.length + '）</div><div class="link-row">' +
      kn.map(k => entityChip('knowledge', k.id)).join('') + '</div>'
    : '';
  const tk = (DATA.tickets || []).filter(t => t.logId === l.id);
  const tkBlock = tk.length
    ? '<div class="sub-head">关联外部支持单（' + tk.length + '）</div><div class="link-row">' +
      tk.map(t => entityChip('ticket', t.id)).join('') + '</div>'
    : '';
  const linkBlock = '<div class="sub-head">关联工作安排（' + linkedPlans.length + '）</div>' +
    (linkedPlans.length
      ? '<div class="link-row">' + linkedPlans.map(x =>
          '<button class="link-chip" data-action="edit-plan" data-id="' + esc(x.id) + '" title="打开这条工作安排">' +
          '<b>' + fmtCN(x.date) + ' ' + PLAN_PERIOD[periodOf(x)].label + '</b>' +
          '<span>' + esc(x.title) + '</span></button>').join('') + '</div>'
      : '<div class="link-empty">还没有关联安排。点下方「编辑原始记录」可以选择；也可以在工作安排的编辑弹窗里挂上这个问题。</div>');

  const timeline = '<div class="timeline">' +
    '<div class="tl-item"><div class="tl-dot start"></div><div class="tl-body">' +
      '<div class="tl-meta"><b>' + kindLabel + '登记</b><span>' + fmtCN(l.date) + '</span>' + tagOf(LOG_KIND, l.kind) + '</div>' +
      (l.detail ? '<div class="tl-text">' + leftoverRegDetailHtml(l) + '</div>' : '<div class="tl-text muted">未填写问题描述</div>') +
    '</div></div>' +
    ups.map((u, i) => {
      const us = LOG_STATUS[u.status] || st;
      return '<div class="tl-item"><div class="tl-dot' + (u.status === 'resolved' ? ' done' : '') + '"></div><div class="tl-body">' +
        '<div class="tl-meta"><b>第 ' + (i + 1) + ' 次跟进</b><span>' + fmtTime(u.at) + '</span>' +
        '<span class="tag ' + us.cls + '">' + us.label + '</span>' +
        (authorLabel(u) ? '<span>· ' + esc(authorLabel(u)) + '</span>' : '') + '</div>' +
        (u.text ? '<div class="tl-text">' + mdHtml(u.text) + '</div>' : '') +
        (u.next ? '<div class="tl-next">下一步：' + nl(u.next) + '</div>' : '') +
      '</div></div>';
    }).join('') + '</div>' +
    (ups.length ? '' : '<div class="empty" style="padding:12px">还没有跟进记录，在下方追加第一轮排查</div>') +
    (l.solution ? '<div class="solution-box" style="max-width:none">最终解决结论：' + mdHtml(l.solution) + '</div>' : '');

  /* 填写栏默认收起：详情先看时间线，要追加时点标题上的「展开填写栏」再打开。
     表单一直在 DOM 里，草稿恢复 / Markdown 挂载照常，只是视觉上先藏起来。 */
  const form = '<form id="formLogUpdate" class="inline-form" hidden><input type="hidden" name="logId" value="' + esc(l.id) + '">' +
    '<div class="form-grid">' +
      '<div class="field"><label>本次跟进后的状态</label><select name="status">' + optionList(LOG_STATUS, l.status) + '</select></div>' +
      personFieldHtml('authorId', l.ownerId || '', { label: '记录人', emptyLabel: '不指定', hint: '从人员档案中选择本轮处理人' }) +
      personFieldHtml('ownerId', l.ownerId || '', { label: '当前责任人', emptyLabel: '暂不指定' }) +
      '<div class="field"><label>跟进日期</label><input value="' + esc(todayKey()) + '" disabled></div>' +
      '<div class="field full"><label>本次进展 / 排查结论 <span class="req">*</span></label><textarea name="text" data-md data-md-project="' + esc(l.projectId || '') + '" data-md-kind="' + esc(mdKindOf(l)) + '" data-md-title="' + esc((l.title || '').slice(0, 16)) + '" data-md-field="跟进记录" required style="min-height:96px" placeholder="这轮做了什么、发现了什么、为什么还没解决；支持 Markdown，截图可直接粘贴"></textarea></div>' +
      '<div class="field full"><label>下一步动作 / 等待谁确认</label><input name="next" value="' + esc(l.nextAction || '') + '" placeholder="例如：等客户 DBA 确认索引方案，周四例会跟进"><div class="field-hint">填了会同步成这条的「当前下一步」，留空则保留原来的</div></div>' +
      '<div class="field full" data-log-solution' + (l.status === 'resolved' ? '' : ' hidden') + '><label>解决结论（会归档到项目档案，关闭问题时必填）</label>' +
        '<textarea name="solution" data-md data-md-project="' + esc(l.projectId || '') + '" data-md-kind="' + esc(mdKindOf(l)) + '" data-md-title="' + esc((l.title || '').slice(0, 16)) + '" data-md-field="解决结论" style="min-height:78px" placeholder="根因与最终处理方式，支持 Markdown 与截图">' + esc(l.solution || '') + '</textarea>' +
        '<div class="field-hint">把上面状态切成「已解决」才会展开这一栏；多轮排查过程写在上面的时间线里，这里只写最终结论</div></div>' +
      '<div class="field full"><button type="submit" class="btn btn-primary btn-sm">' + icon('plus') + '追加本次跟进</button>' +
        '<div class="field-hint">每次追加都会留下时间与状态；已解决后仍可重新打开继续跟进</div></div>' +
    '</div></form>';

  /* 产出型动作（工单报告 / 外部支持单 / 沉淀知识）已从问题入口整体移除：
     底部只留这条记录本身的动作（排期、关闭、编辑、删除），标题栏在有待办专属项时才出现⋯。
     要导出报告、沉淀知识、登记支持单，分别去项目档案、知识库、支持单页签。 */
  const headExtra = rowMoreItems(l, { skip: MODAL_FOOT_ACTS });
  const headMore = headExtra.length
    ? '<button class="icon-btn" data-action="row-more" data-id="' + esc(l.id) + '" data-more="extra"' +
      ' title="更多：' + headExtra.map(it => it.label).join('、') + '">' + icon('more') + '</button>'
    : '';
  const html = modalHead(kindLabel + '详情 · ' + esc(l.title), isIssue(l)
    ? '一个问题可经历多轮排查、等待与重新打开，全过程按时间留痕'
    : isMemo(l) ? '备忘先记下来，可转成待办 / 问题，或直接排到某天的工作安排'
      : '待办按日期执行，可完成 / 重新打开，也可以排到某天的工作安排', headMore) +
    '<div class="modal-body">' +
      '<div class="issue-summary">' + summary + '</div>' + staleTip +
      (nextActionHtml(l) ? '<div class="issue-next-box">' + nextActionHtml(l) +
        '<button type="button" class="link-btn" data-action="edit-log-from-issue" data-id="' + esc(l.id) + '">改下一步 →</button></div>' : '') +
      /* 子任务已挪到「编辑原始记录」弹窗，详情只留列表 / 看板上的进度徽章 */
      '<div class="divider"></div><div class="issue-meta">' + metaRows + '</div>' +
      linkBlock +
      knBlock +
      tkBlock +
      '<div class="divider"></div><div class="sub-head">关联动态</div>' + eventTimelineHtml('log', l.id, 6) +
      '<div class="divider"></div><div class="sub-head">跟进时间线（' + ups.length + ' 次）</div>' + timeline +
      '<div class="divider"></div><div class="sub-head">' +
        '<span>追加一次跟进</span>' +
        '<button type="button" class="link-btn" data-action="toggle-log-form">' + icon('plus') + '展开填写栏</button>' +
      '</div>' + form +
      '<div class="divider"></div><div class="sub-head">交付物 / 附件（' +
        '<span data-att-count-type="log" data-att-count-id="' + esc(l.id) + '">' + attachmentsOf('log', l.id).length + '</span>）</div>' +
      attBoxHtml('log', l.id) +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">关闭</button>' +
      (issueOnly && l.status !== 'resolved'
        ? '<button type="button" class="btn btn-primary" data-action="resolve-log" data-id="' + esc(l.id) + '">' + icon('check') + '关闭并写结论</button>' : '') +
      '<button type="button" class="btn' + (issueOnly && l.status !== 'resolved' ? '' : ' btn-primary') +
        '" data-action="edit-log-from-issue" data-id="' + esc(l.id) + '">' + icon('edit') + '编辑原始记录</button>',
      (l.status === 'resolved' ? '<button type="button" class="btn" data-action="reopen-log" data-id="' + esc(l.id) + '">重新打开</button>' : '') +
      (l.status !== 'resolved' ? '<button type="button" class="btn" data-action="schedule-log" data-id="' + esc(l.id) + '">' + icon('calendar') + '排到工作安排</button>' : '') +
      '<button type="button" class="btn btn-danger" data-action="delete-log" data-id="' + esc(l.id) + '">' + icon('trash') + '删除</button>'
    );
  /* opt.above：从工作反馈窗点进来时叠一层，关掉详情就回到反馈窗，写了一半的字不会丢 */
  if (opt && opt.above) openModalAbove(html, true); else openModal(html, true);
  /* 解决结论跟着「本次跟进后的状态」走：只有选了「已解决」才展开，其余状态收起不占地方。
     隐藏时 textarea 仍在 DOM 里、历史结论不会丢；提交时非 resolved 不读它（见 formLogUpdate）。 */
  const uForm = document.getElementById('formLogUpdate');
  const uStatus = uForm && uForm.querySelector('select[name="status"]');
  const uSol = uForm && uForm.querySelector('[data-log-solution]');
  if (uStatus && uSol) {
    uStatus.addEventListener('change', () => { uSol.hidden = uStatus.value !== 'resolved'; });
    uSol.hidden = uStatus.value !== 'resolved';
  }
}

/* ============ 弹窗：关闭问题（必须写一句结论） ============
 * 单人用没有审批流，唯一的把关就是「三个月后的自己还能不能看懂」。
 * 所以问题不再一键静默关闭：待办 / 备忘仍旧可以一键完成，问题必须写结论。
 * 结论同时写进 solution（归档到项目档案）和时间线（说清哪天、谁关的）。 */
function resolveActor() {
  return (typeof ACCOUNT !== 'undefined' && ACCOUNT.me && ACCOUNT.me.u) ? ACCOUNT.me.u : '我';
}
let resolveBack = null;
/* 从哪来就回哪去：当天面板 / 工作反馈窗 / 问题详情，关完别把人甩回列表 */
function resolveBackOf() {
  const layer = document.getElementById('modalLayer');
  const m = document.getElementById('modal');
  if (!m || !layer || layer.hidden) return {};
  const pf = m.querySelector('.pf-body[data-pf]');
  const daily = m.querySelector('.fb-body[data-daily]') || m.querySelector('#formLog');
  const detail = m.querySelector('#formLogUpdate');
  const detailId = detail ? String((detail.querySelector('input[name="logId"]') || {}).value || '') : '';
  return {
    planId: pf ? pf.dataset.pf : '',
    date: daily ? (daily.dataset.daily || daily.dataset.dailyDate || '') : '',
    issueId: detailId
  };
}
function openResolveModal(logId, presetText) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) { toast('记录不存在'); return; }
  if (l.kind !== 'issue') { toast('待办 / 备忘可以直接完成，不用写结案结论', 'warn'); return; }
  resolveBack = resolveBackOf();
  const ups = updatesOf(l);
  const last = ups.slice().reverse().find(u => String(u.text || '').trim());
  const linkedPlans = (l.planIds || []).map(pid => DATA.plans.find(x => x.id === pid)).filter(Boolean);
  const openPlans = linkedPlans.filter(p => !isRetired(p) && (p.status || 'todo') !== 'done');
  const html = '<form id="formResolve" data-log-id="' + esc(l.id) + '">' +
    modalHead('关闭 · ' + esc(l.title),
      '写一句最终结论：怎么解决的、或为什么不做了。这句话会归档到项目档案，也是以后回看时唯一看得懂的交代') +
    '<div class="modal-body">' +
      '<div class="field full"><label>最终结论 <span class="req">*</span></label>' +
        '<textarea name="solution" data-md data-md-project="' + esc(l.projectId || '') + '" data-md-kind="' + esc(mdKindOf(l)) + '" data-md-title="' + esc((l.title || '').slice(0, 16)) + '" data-md-field="最终结论" required style="min-height:112px" placeholder="例如：主备心跳抖动是两端 MTU 不一致，统一 9000 后恢复，已观察 3 天不再复发">' + esc(presetText || l.solution || '') + '</textarea>' +
        '<div class="field-hint">至少 8 个字，说清根因与处理方式；写长一点不亏，以后搜索问题库都靠它。</div></div>' +
      (last
        ? '<div class="resolve-last"><b>最后一条跟进</b>' +
            '<span>' + esc(tlClip(String(last.text || '').replace(/\s+/g, ' '), 130)) + '</span>' +
            '<button type="button" class="btn btn-sm" data-action="resolve-fill" data-id="' + esc(l.id) + '">带入</button></div>'
        : '<div class="field-hint">这条还没有跟进记录，直接写结论就行。</div>') +
      (openPlans.length
        ? '<div class="info-tip">还有 ' + openPlans.length + ' 条关联安排没完成（' +
            esc(openPlans.slice(0, 3).map(p => fmtCN(p.date)).join('、')) +
            '）。关问题不会自动关安排 —— 那些活要是也跟着不做了，记得去取消。</div>'
        : '') +
    '</div>' +
    modalFoot('<button type="submit" class="btn btn-primary">' + icon('check') + '确认关闭</button>',
      '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>') +
    '</form>';
  openModal(html, true);
  setTimeout(() => {
    const t = document.querySelector('#formResolve textarea[name="solution"]');
    if (t) t.focus();
  }, 60);
}
function confirmResolveLog(logId) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) return;
  const f = document.getElementById('formResolve');
  const ta = f && f.querySelector('textarea[name="solution"]');
  const sol = String(ta ? ta.value : '').trim();
  if (!SettleCore.resolveConclusionOk(sol)) {
    toast('结论至少写 8 个字，说清根因与怎么处理的', 'warn');
    if (ta) ta.focus();
    return;
  }
  const who = resolveActor();
  l.solution = sol;
  l.resolvedBy = who;
  l.nextAction = '';   // 问题已关闭：清掉「当前下一步」，卡片不再提示；重开后再填
  addLogUpdate(l, { status: 'resolved', text: sol, author: who, authorId: '' });
  logEvent('status', '问题「' + l.title + '」已关闭：' + tlClip(sol.replace(/\s+/g, ' '), 40),
    [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
      .concat(l.assetId ? [{ type: 'asset', id: l.assetId }] : []),
    { type: 'log', id: l.id });
  const back = resolveBack || {};
  resolveBack = null;
  save(); render(); closeModal();
  if (back.planId) {
    const d = back.date || pfBackDate || '';
    openPlanFeedbackModal(back.planId, { backDate: d, forceEdit: true });
  } else if (back.date) openDailyModal(back.date);
  else openIssueModal(l.id);
  toast('已关闭并记下结论');
}

/* ============ 弹窗：快记（任何页面都能用） ============ */
function openCaptureModal(presetDate, presetKind) {
  const kinds = ['note', 'todo', 'issue'].map(k =>
    '<label class="period-pick kind-pick"><input type="radio" name="kind" value="' + k + '"' +
    (k === (presetKind || 'note') ? ' checked' : '') + '><span>' + LOG_KIND[k].label + '</span></label>').join('');
  const html = modalHead('快记一条', '先记下来再说 · 之后可以转成待办 / 问题，也可以直接排到工作安排') +
    '<form id="formCapture"><div class="modal-body">' +
      '<div class="field full"><label>记什么 <span class="req">*</span></label>' +
        '<textarea name="title" required style="min-height:104px" placeholder="想到什么写什么，例如：客户周四例会要一份部署拓扑图"></textarea></div>' +
      '<div class="field full"><label>先归到</label><div class="period-picks">' + kinds + '</div>' +
        '<div class="field-hint">备忘 = 先存着；待办 = 某天要做的一件事；问题 = 需要多轮跟进到解决。三者随时可以互相转换，不会丢内容。</div></div>' +
      '<div class="form-grid">' +
        '<div class="field"><label>落在哪天</label><input type="date" name="date" value="' + esc(presetDate || todayKey()) + '">' +
          '<div class="field-hint">待办会出现在这一天的日历与当天安排里；留空则是「以后再说」，排在清单最后不催办</div></div>' +
        '<div class="field"><label>关联项目（可选）</label><select name="projectId">' +
          projectOptions('', true) + '</select></div>' +
        '<div class="field"><label>优先级 / 四象限（可选）</label><select name="priority">' +
          '<option value="">未分类</option>' +
          Object.keys(PRIORITY).map(k => '<option value="' + k + '">' + PRIORITY[k].label + '</option>').join('') +
          '</select></div>' +
      '</div>' +
      '<div class="field full"><label>补充说明（可选）</label>' +
        '<textarea name="detail" style="min-height:78px" placeholder="背景、上下文、要找谁确认"></textarea></div>' +
      '<div class="field full"><label>下一步动作（可选）</label>' +
        '<input name="nextAction" placeholder="动词开头，可立即做：例如「联系张工要日志」">' +
        '<div class="field-hint">想到第一步就顺手记下，之后打开这条会直接看到</div></div>' +
    '</div>' + modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">记下来</button>') + '</form>';
  openModal(html);
  const ta = document.querySelector('#formCapture textarea[name="title"]');
  if (ta) setTimeout(() => ta.focus(), 30);
}

/* ============ 弹窗：把事项排到某天的工作安排 ============ */
function openScheduleModal(logId) {
  const l = DATA.logs.find(x => x.id === logId);
  if (!l) { toast('这条记录已不存在'); return; }
  const proj = l.projectId || '';
  const html = modalHead('排到工作安排', '把这条事项落到某一天的某个时段，生成安排并双向关联') +
    '<form id="formScheduleLog"><input type="hidden" name="logId" value="' + esc(l.id) + '">' +
    '<div class="modal-body">' +
      '<div class="schedule-src"><div class="schedule-src-kind">' + tagOf(LOG_KIND, l.kind) + '</div>' +
        '<div class="schedule-src-title">' + esc(l.title) + '</div>' +
        (l.detail ? '<div class="memo-detail">' + leftoverRegDetailHtml(l, { clip: 160 }) + '</div>' : '') + '</div>' +
      '<div class="form-grid">' +
        '<div class="field"><label>日期</label><input type="date" name="date" value="' + esc(l.date || todayKey()) + '"></div>' +
        '<div class="field"><label>时段</label><select name="period">' + periodOptions('allday') + '</select></div>' +
        '<div class="field full"><label>关联项目</label><select name="projectId">' + projectOptions(proj, true) + '</select></div>' +
        '<div class="field full"><label>工作内容</label><input name="title" value="' + esc(l.title) + '"></div>' +
        '<div class="field"><label>实施人员（选填）</label><select name="staffId">' + personOptions('', true, '暂不指定') + '</select></div>' +
        '<div class="field"><label>本时段工时（小时）</label><input type="number" name="hours" min="0" max="24" step="0.5" placeholder="例如 4"></div>' +
      '</div>' +
      '<div class="info-tip">保存后：新建一条工作安排 → 这条事项从待办 / 备忘里移出，去「安排」里继续跟进；' +
        '关联仍然保留，删掉那条安排后会自动回到待办。之后在「工作复核」里按打卡 / 工时 / 派单核对即可。</div>' +
    '</div>' + modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('calendar') + '生成工作安排</button>') + '</form>';
  /* 从问题弹窗进来时叠一层，取消或保存后都回到原问题，不用重新找 */
  (document.getElementById('modalLayer').hidden ? openModal : openModalAbove)(html);
}

/* ============ 弹窗：单条安排复核 ============ */
function openReviewModal(id) {
  const p = DATA.plans.find(x => x.id === id);
  if (!p) { toast('这条安排已不存在'); return; }
  const proj = projectById(p.projectId);
  const stage = planStage(p);
  const dst = DISPATCH_STAGE[stage] || DISPATCH_STAGE.none;
  const batch = batchOfPlan(p);
  /* 已复核确认 = 三项签字冻结；这里全部禁用，只能先撤销确认 */
  const locked = reviewLocked(p);
  const hoursLocked = slotReviewLocked(p);
  /* 三项各给一排互斥按钮，只能占一个状态：派单 / 打卡三态，工时两态。
   * 只有全是「已」才自动确认；其余状态都要手动确认＋二次确认。 */
  const rvSegRow = (key, label) => {
    const opts = reviewOptions(key);
    const curState = reviewStateOf(p, key);
    const cur = opts.some(o => o.key === curState) ? curState : reviewInitialOf(key);
    return '<div class="review-row"><div class="review-row-label">' + label + '</div>' +
      '<div class="seg seg-review' + (locked ? ' is-locked' : '') + '"' +
        (locked ? ' title="' + esc(REVIEW_LOCK_TIP) + '"' : '') + '>' + opts.map(o =>
        '<button type="button" class="' + (o.key === cur ? 'active ' + reviewStateCls(o.key) : '') + '" ' +
        'data-action="review-pick" data-id="' + esc(p.id) + '" data-key="' + key + '" data-value="' + o.key + '"' +
        (locked ? ' disabled' : '') + '>' +
        esc(o.label) + '</button>').join('') + '</div></div>';
  };
  const dispatchSeg = rvSegRow('dispatch', '是否派单');
  const checkinSeg = rvSegRow('checkin', '是否打卡');
  const hoursSeg = rvSegRow('hours', '是否填工时');
  const peers = slotPlans(p);
  const hoursRow = '<div class="review-row"><div class="review-row-label">工时</div>' +
    '<div class="hours-cell' + (hoursLocked ? ' is-locked' : '') + '"' +
      (hoursLocked ? ' title="' + esc(HOURS_LOCK_TIP) + '"' : '') + '><input class="hours-input' + (slotHours(p) > 0 ? ' filled' : '') +
      '" type="number" min="0" max="24" step="0.5" ' +
    'data-review-hours="' + esc(p.id) + '" value="' + (slotHours(p) > 0 ? slotHours(p) : '') + '" placeholder="' + hoursOf(p) + '"' +
    (hoursLocked ? ' disabled' : '') + '>' +
    '<span>h</span>' + (hoursLocked ? icon('lock') : '') + '</div><span class="muted review-hint">' +
      (hoursLocked ? esc(HOURS_LOCK_TIP) : (peers.length > 1
        ? '这是' + fmtCN(p.date) + PLAN_PERIOD[periodOf(p)].label + '的<b>时段合计</b>工时，共 ' + peers.length + ' 条安排共用，改这里会一起生效'
        : '按时段预估 ' + hoursOf(p) + 'h，需与考勤一致；标「已填写」时若为空会自动补上预估值')) + '</span></div>';
  const dispatchRow = '<div class="review-row"><div class="review-row-label">派单批次 <span class="muted">（流程）</span></div>' +
    '<div class="review-stage"' + (locked ? ' title="' + esc(REVIEW_LOCK_TIP) + '"' : '') + '><span class="tag ' + dst.cls + '">' + dst.label + '</span>' +
    (batch ? '<span class="muted" style="font-size:12px">批次：' + esc(settleMonthLabel(batch.month)) + ' · ' +
      (BATCH_STATUS[batch.status] || {}).label + ' · ' + fmtTime(batch.sentAt) + '</span>' : '') +
    '<button type="button" class="btn btn-sm" data-action="dispatch-modal" data-key="' + esc(managerKeyOfPlan(p)) +
      '" data-month="' + esc(String(p.date).slice(0, 7)) + '" data-plan="' + esc(p.id) + '"' +
      (locked ? ' disabled' : '') + '>按经理申请派单</button>' +
    '</div></div>';
  /* 顺序：派单 → 打卡 → 工时（工时放最后，因为没派单、没打卡的工时不算有效工时） */
  const meta = [
    ['项目档案', proj ? proj.name : '未关联项目'], ['项目编号', proj ? proj.code : ''],
    ['日期', fmtFullCN(p.date) + ' ' + WEEK_NAMES[dowOf(p.date)]],
    ['时段', PLAN_PERIOD[periodOf(p)].label], ['实施人员', staffLabel(p) || '未填写'],
    ['复核确认', isConfirmed(p)
      ? (p.confirmMode === 'manual' ? '手动确认 ' : '自动确认 ') + fmtTime(p.confirmedAt)
      : (canConfirm(p) ? '三项已齐，待确认' : '未满足：' + confirmMissing(p).join('、'))]
  ].map(([k, v]) => '<div class="issue-meta-item"><span>' + k + '</span><b>' + esc(v || '—') + '</b></div>').join('');

  const footBtn = isConfirmed(p)
    ? '<button type="button" class="btn" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="off" title="撤销确认后，派单 / 打卡 / 工时 才能修改">' +
        icon('unlock') + '撤销确认后可修改</button>'
    : canConfirm(p)
      ? '<button type="button" class="btn btn-primary" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="on">' + icon('check') + '确认复核</button>'
      : reviewInitial(p)
        ? '<button type="button" class="btn btn-primary" data-action="review-row-all-yes" data-id="' + esc(p.id) +
          '" title="三项都还是初始状态：一键设为「已」、补时段预估工时并自动复核确认">' +
          icon('check') + '一键三项设为已并确认</button>'
        : '<button type="button" class="btn btn-danger-solid" data-action="review-confirm" data-id="' + esc(p.id) + '" data-value="on"' +
          ' title="未满足：' + esc(confirmMissing(p).join('、')) + '；需先处置（' + esc(reviewTodoText(p)) + '），点击后还需二次确认">' +
          icon('alert') + '手动确认（缺 ' + esc(confirmMissing(p).join('、')) + '）</button>';

  const lockBar = locked
    ? '<div class="review-lock-bar">' + icon('lock') +
        '<div><b>已复核确认，派单 / 打卡 / 工时 已锁定</b><span>' + esc(REVIEW_LOCK_TIP) +
        '；点右下「撤销确认」即可解锁。</span></div></div>'
    : '';
  const html = modalHead('工作复核 · ' + esc(mdText(p.title)), '派单 → 打卡 → 工时，每项互斥单选；三项全初始可「一键设为已」并自动确认，动过任一项后未齐需手动确认并二次确认处置；确认后三项锁定') +
    '<div class="modal-body">' +
      '<div class="issue-meta">' + meta + '</div>' + lockBar +
      '<div class="divider"></div><div class="sub-head">三项复核' +
        (locked ? ' <span class="tag tag-gray">' + icon('lock') + ' 已锁定</span>' : '') + '</div>' +
      dispatchSeg + dispatchRow + checkinSeg + hoursSeg + hoursRow +
      (((p.issueIds || []).length || (p.ticketIds || []).length)
        ? '<div class="link-row" style="margin-top:10px">' +
          (p.issueIds || []).map(lid => {
            const l = DATA.logs.find(x => x.id === lid);
            if (!l) return '';
            return '<button type="button" class="link-chip" data-action="open-issue" data-id="' + esc(l.id) + '">' +
              '<b>' + (LOG_KIND[l.kind] || LOG_KIND.issue).label + '</b><span>' + esc(l.title) + '</span></button>';
          }).join('') +
          (p.ticketIds || []).map(tid => {
            const t = (DATA.tickets || []).find(x => x.id === tid);
            if (!t) return '';
            return '<button type="button" class="link-chip" data-action="open-ticket-linked" data-id="' + esc(t.id) + '">' +
              '<b>支持单</b><span>' + (t.no ? '#' + esc(t.no) + ' ' : '') + esc(t.title) + '</span></button>';
          }).join('') + '</div>'
        : '') +
      '<div class="field" style="margin-top:12px"><label>复核备注</label>' +
        '<input data-review-note="' + esc(p.id) + '" value="' + esc(p.reviewNote || '') + '" placeholder="例如：现场未打卡，已提醒补录"></div>' +
      '<div class="field-hint">上面「是否派单」是复核结论，下面「派单批次」只是申请单的流程进度，两者不互相覆盖：' +
        '一键确认或手选「已派单」不会生成批次，批次仍可能显示「未申请」，以结论为准。派单按项目经理成批申请，同一批发一次即可，不需要逐条回填工单号。' +
        '每项只能占一个状态：派单可标「未申请」，打卡初始为「待确认」，工时为「已 / 未填写」；除「已」外都算未满足、标红并卡住自动确认。' +
        '「按时间」和「按项目经理」两个视角都能确认，确认结果两处同步；已复核确认后三项不能再改，如需修改请先撤销确认。</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">关闭</button>' + footBtn);
  openModal(html);
}

/* ============ 表单处理 ============ */
function formVal(form, name) { const el = form.elements[name]; return el ? String(el.value).trim() : ''; }

async function handleSubmit(e) {
  const f = e.target;
  /* 表单内若有 name="id" 字段，f.id 会被该 input 遮蔽，必须读属性 */
  const fid = f.getAttribute('id');
  if (!fid) return;
  e.preventDefault();

  if (fid === 'formBackupSchedule') {
    try {
      BackupCenter.configure({ time: formVal(f, 'time'), keep: Number(formVal(f, 'keep')) });
      render(); toast('定时设置已保存；历史份数将在下次定时备份成功后整理');
    } catch (error) { toast(error.message, 'warn'); }
    return;
  }

  if (fid === 'formWecomTableAdd') {
    await wecomTableAdd(f);
    return;
  }

  if (fid === 'formServerBackupSchedule') {
    const enabled = !!(f.elements.enabled && f.elements.enabled.checked);
    const time = formVal(f, 'time'), keep = Number(formVal(f, 'keep'));
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) { toast('备份时间请用 24 小时制 HH:MM', 'warn'); return; }
    if (!Number.isInteger(keep) || keep < 1 || keep > 365) { toast('保留份数必须是 1–365 的整数', 'warn'); return; }
    try {
      const r = await fetch('/api/backup/config', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, time, keep })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      const box = document.getElementById('serverBackupBox');
      if (box) box.innerHTML = serverBackupInnerHtml(j);
      toast('服务端备份调度已保存');
    } catch (error) { toast('调度设置未保存：' + error.message, 'warn', 7000); }
    return;
  }

  if (fid === 'formAssetBatch') {
    await confirmAssetBatch();
    return;
  }
  if (fid === 'formAccountBatch') {
    await confirmAccountBatch();
    return;
  }

  /* ---- 账号：改自己的密码 ---- */
  if (fid === 'formAccountPw') {
    const oldPw = formVal(f, 'old');
    const np = formVal(f, 'next');
    const np2 = formVal(f, 'next2');
    if (!oldPw) { toast('先填旧密码'); return; }
    if (np.length < 6) { toast('新密码至少 6 位'); return; }
    if (np !== np2) { toast('两次输入的新密码不一致'); return; }
    if (np === oldPw) { toast('新密码和旧密码一样，换一个吧', 'warn'); return; }
    try {
      const r = await fetch('/api/password', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old: oldPw, next: np })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast('改密码失败：' + (j.error || ('HTTP ' + r.status)), 'warn'); return; }
      closeModal();
      toast('密码已修改，下次登录用新密码');
    } catch (e) { toast('改密码失败：' + e.message, 'warn'); }
    return;
  }

  /* ---- 账号：管理员新增用户 ---- */
  if (fid === 'formAccountAdd') {
    const u = formVal(f, 'u').trim();
    const p = formVal(f, 'p');
    const role = formVal(f, 'role') || 'member';
    if (!u) { toast('用户名不能为空'); return; }
    if (p.length < 6) { toast('初始密码至少 6 位'); return; }
    try {
      const r = await fetch('/api/users', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ u: u, p: p, role: role })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast('新增失败：' + (j.error || ('HTTP ' + r.status)), 'warn'); return; }
      toast('已新增账号「' + u + '」，初始密码记得告诉他');
      openMyAccountModal();
    } catch (e) { toast('新增失败：' + e.message, 'warn'); }
    return;
  }

  /* ---- 凭据加密：启用 / 解锁 / 改口令 / 关闭 ---- */
  if (fid === 'formCredEnable') {
    const pass = formVal(f, 'pass');
    if (pass.length < 8) { toast('口令至少 8 位'); return; }
    if (pass !== formVal(f, 'pass2')) { toast('两次输入的口令不一致'); return; }
    let vault, key;
    try {
      vault = await CredVault.newVault(pass);
      key = await CredVault.unlock(pass, vault);
    } catch (e) { toast('启用失败：当前浏览器不支持 WebCrypto'); return; }
    if (!key) { toast('启用失败：口令派生异常'); return; }
    DATA.credVault = vault;
    cred.unlocked = true; cred.key = key; cred.plain = {};
    const n = await credMigratePlain();
    closeModal(); commit('凭据加密已启用' + (n ? '，已加密 ' + n + ' 条凭据' : ''));
    return;
  }
  if (fid === 'formCredUnlock') {
    const pass = formVal(f, 'pass');
    let key = null;
    try { key = await CredVault.unlock(pass, DATA.credVault); } catch (e) { key = null; }
    if (!key) {
      const hint = document.getElementById('credUnlockHint');
      if (hint) hint.innerHTML = '<div class="hint-bar" style="margin-top:6px">口令不对，再试一次</div>';
      toast('口令不正确');
      return;
    }
    cred.unlocked = true; cred.key = key; cred.plain = {};
    await credFillPlain();
    const done = cred.onDone;
    cred.onDone = null;
    closeModal();
    if (done) done(); else { render(); toast('已解锁，凭据可查看'); }
    return;
  }
  if (fid === 'formCredChange') {
    const oldPass = formVal(f, 'oldPass');
    const pass = formVal(f, 'pass');
    if (pass.length < 8) { toast('新口令至少 8 位'); return; }
    if (pass !== formVal(f, 'pass2')) { toast('两次输入的新口令不一致'); return; }
    if (pass === oldPass) { toast('新口令不能与当前口令相同'); return; }
    let oldKey = null;
    try { oldKey = await CredVault.unlock(oldPass, DATA.credVault); } catch (e) { oldKey = null; }
    if (!oldKey) { toast('当前口令不正确'); return; }
    let vault, key;
    try {
      vault = await CredVault.newVault(pass);
      key = await CredVault.unlock(pass, vault);
    } catch (e) { toast('更新失败：当前浏览器不支持 WebCrypto'); return; }
    /* 先全部解出来再动手：有解不开的就中止，避免部分凭据从此读不出来 */
    const plainMap = {};
    let fail = 0;
    for (const c of DATA.accounts) {
      if (!c.credential || c.credEnc !== 1) continue;
      try {
        const plain = await CredVault.decrypt(oldKey, c.credential);
        if (plain == null) { fail++; continue; }
        plainMap[c.id] = plain;
      } catch (e) { fail++; }
    }
    if (fail) { toast('有 ' + fail + ' 条凭据解不开（数据可能已损坏），已中止改口令'); return; }
    let reenc = 0;
    for (const id of Object.keys(plainMap)) {
      const c = accountById(id);
      if (!c) continue;
      c.credential = await CredVault.encrypt(key, plainMap[id]);
      cred.plain[id] = plainMap[id];
      reenc++;
    }
    DATA.credVault = vault;
    cred.unlocked = true; cred.key = key;
    closeModal(); commit('解锁口令已更新' + (reenc ? '，已重新加密 ' + reenc + ' 条凭据' : ''));
    return;
  }
  if (fid === 'formCredDisable') {
    const pass = formVal(f, 'pass');
    let key = null;
    try { key = await CredVault.unlock(pass, DATA.credVault); } catch (e) { key = null; }
    if (!key) { toast('口令不正确，无法关闭加密'); return; }
    const plainMap = {};
    let fail = 0;
    for (const c of DATA.accounts) {
      if (!c.credential || c.credEnc !== 1) continue;
      try {
        const plain = await CredVault.decrypt(key, c.credential);
        if (plain == null) { fail++; continue; }
        plainMap[c.id] = plain;
      } catch (e) { fail++; }
    }
    if (fail) { toast('有 ' + fail + ' 条凭据解不开（数据可能已损坏），已中止关闭加密'); return; }
    Object.keys(plainMap).forEach(id => {
      const c = accountById(id);
      if (!c) return;
      c.credential = plainMap[id];
      c.credEnc = 0;
    });
    DATA.credVault = null;
    cred.unlocked = false; cred.key = null; cred.plain = {};
    state.credentialShown = {};
    closeModal(); commit('凭据加密已关闭' + (Object.keys(plainMap).length ? '，已解密 ' + Object.keys(plainMap).length + ' 条凭据' : ''));
    return;
  }

  if (fid === 'formRenew') {
    const key = f.dataset.renewKey || '';
    const date = formVal(f, 'date');
    if (!date) { toast('请选择新的到期日'); return; }
    if (applyRenewal(key, date)) {
      closeModal();
      render();
      toast('已续期至 ' + date);
    }
    return;
  }

  if (fid === 'formPerson') {
    const id = f.dataset.editId;
    const existing = id ? personById(id) : null;
    const obj = makePerson({
      name: formVal(f, 'name'), code: formVal(f, 'code'), type: formVal(f, 'type'),
      department: formVal(f, 'department'), role: formVal(f, 'role'), phone: formVal(f, 'phone'),
      email: normalizeEmailText(formVal(f, 'email')), status: formVal(f, 'status'), note: formVal(f, 'note')
    });
    obj.id = existing ? existing.id : uid();
    if (!obj.name) { toast('请填写人员姓名'); return; }
    if (DATA.people.some(x => x.id !== obj.id && x.name === obj.name)) {
      toast('人员「' + obj.name + '」已存在，请勿重复添加'); return;
    }
    if (existing) { Object.assign(existing, obj); syncPersonMirrors(existing); }
    else DATA.people.push(obj);
    /* 从别的表单叠层打开的新增：closeModal 会 pop 回原表单，把新建的人回填到触发它的下拉并选中，
       触发 change 让「客户联系人」自动带出电话 / 邮箱。 */
    const returnField = f.dataset.returnField || '';
    closeModal();
    if (returnField && !existing) {
      const sel = document.querySelector('[data-person-field] [data-person-select][name="' + returnField + '"]');
      if (sel) {
        if (!sel.querySelector('option[value="' + obj.id + '"]')) {
          sel.insertAdjacentHTML('beforeend', '<option value="' + esc(obj.id) + '">' + esc(obj.name) + '</option>');
        }
        sel.value = obj.id;
        sel.classList.add('field-filled');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        uiSyncAll();
      }
      save();
      toast('人员「' + obj.name + '」已加入档案并选中');
      return;   // 原表单还在编辑中，别 commit/render 把它关掉
    }
    commit(existing ? '人员信息已更新' : '人员已加入档案');
    return;
  }

  if (fid === 'formTemplate') {
    const id = formVal(f, 'id');
    const existing = id ? templateById(id) : null;
    const plans = TemplateLogic.parsePlans(formVal(f, 'plans'));
    if (!formVal(f, 'name')) { toast('请填写模板名称'); return; }
    if (!plans.length) { toast('至少写一条工作安排（天数 | 时段 | 工作内容）'); return; }
    const obj = {
      id: existing ? existing.id : uid(),
      name: formVal(f, 'name'),
      category: TEMPLATE_CAT[formVal(f, 'category')] ? formVal(f, 'category') : 'custom',
      summary: formVal(f, 'summary'), note: formVal(f, 'note'),
      plans,
      checklist: String(formVal(f, 'checklist') || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean),
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };
    DATA.templates = DATA.templates || [];
    if (existing) Object.assign(existing, obj); else DATA.templates.push(obj);
    DATA.templatesSeeded = true;
    closeModal(); commit(existing ? '模板已更新' : '模板已创建');
    openTemplatePicker();
    return;
  }

  if (fid === 'formTicketUpdate') {
    const t = ticketById(formVal(f, 'id'));
    if (!t) { toast('外部支持单不存在'); return; }
    const text = String(formVal(f, 'text') || '').trim();
    if (!text) { toast('请填写本次跟进内容'); return; }
    pushTicketUpdate(t, text, formVal(f, 'status'));
    /* 跟进里可以顺手改状态：改完要重画底层列表，否则关掉弹窗还是旧状态 */
    save(); render(); openTicketDetail(t.id);
    toast('已记录跟进');
    return;
  }

  if (fid === 'formTicketClose') {
    const id = formVal(f, 'id');
    const t = ticketById(id);
    if (!t) { toast('外部支持单不存在'); return; }
    doCloseTicket(id, formVal(f, 'resolution'));
    return;
  }

  if (fid === 'formTicket') {
    const id = formVal(f, 'id');
    const existing = id ? ticketById(id) : null;
    const projectId = formVal(f, 'projectId');
    if (!projectById(projectId)) { toast('请选择所属项目'); return; }
    const title = String(formVal(f, 'title') || '').trim();
    if (!title) { toast('请填写支持单标题'); return; }
    const type = TICKET_TYPE[formVal(f, 'type')] ? formVal(f, 'type') : 'fault';
    const status = TICKET_STATUS[formVal(f, 'status')] ? formVal(f, 'status') : 'open';
    const assetId = formVal(f, 'assetId');
    const rawLogId = formVal(f, 'logId');
    const linkedLogId = rawLogId && DATA.logs.some(l => l.id === rawLogId) ? rawLogId : '';
    const openedAt = parseDtLocal(formVal(f, 'openedAt'));
    const contacts = Array.prototype.slice.call(f.querySelectorAll('.ticket-contacts .ticket-contact-row')).map(r => ({
      name: String((r.querySelector('.tc-name') || {}).value || '').trim(),
      phone: String((r.querySelector('.tc-phone') || {}).value || '').trim()
    })).filter(x => x.name || x.phone);
    const now = Date.now();
    const obj = existing || {
      id: uid(), no: '', createdAt: now, closedAt: 0, updates: []
    };
    const prevStatus = obj.status;
    Object.assign(obj, {
      no: String(formVal(f, 'no') || '').trim(),
      vendor: String(formVal(f, 'vendor') || '').trim(),
      contacts: contacts, contact: ticketContactText(contacts),
      chatName: String(formVal(f, 'chatName') || '').trim(),
      projectId: projectId,
      assetId: assetId && assetById(assetId) ? assetId : '',
      logId: linkedLogId, source: linkedLogId ? 'issue' : 'manual',
      type: type, status: status,
      title: title,
      detail: formVal(f, 'detail'),
      resolution: formVal(f, 'resolution'),
      openedAt: openedAt,
      updatedAt: now
    });
    if (existing && prevStatus !== status) {
      if (status === 'closed') obj.closedAt = now;
      else obj.closedAt = 0;
      obj.updates = obj.updates || [];
      obj.updates.push({ id: uid(), at: now, status: status, text: '状态调整为「' + TICKET_STATUS[status].label + '」', by: '' });
    } else if (!existing && status === 'closed') {
      obj.closedAt = now;
    }
    DATA.tickets = DATA.tickets || [];
    if (!existing) DATA.tickets.push(obj);
    save();
    /* 从详情进来改完要回详情：先把底层列表重画一遍，状态列才不会停在旧值 */
    if (f.dataset.returnDetail === '1') { render(); openTicketDetail(obj.id); }
    else { closeModal(); render(); }
    toast(existing ? '外部支持单已更新' : '外部支持单已创建' + (obj.no ? '：#' + obj.no : ''));
    return;
  }

  if (fid === 'formProject') {
    const id = f.dataset.editId;
    const existing = id ? projectById(id) : null;
    const contactPerson = personById(formVal(f, 'contactId'));
    const addrRows = addrReadRows(f);
    const obj = {
      id: existing ? existing.id : uid(),
      name: formVal(f, 'name'), code: formVal(f, 'code'), status: formVal(f, 'status'),
      managerId: formVal(f, 'managerId'), manager: personName(formVal(f, 'managerId')),
      managerPhone: formVal(f, 'managerPhone') || ((personById(formVal(f, 'managerId')) || {}).phone || ''),
      color: formVal(f, 'color') || COLORS[0],
      startDate: formVal(f, 'startDate'), dueDate: formVal(f, 'dueDate'), note: formVal(f, 'note'),
      serviceStart: formVal(f, 'serviceStart'), serviceEnd: formVal(f, 'serviceEnd'),
      docPath: normDocPath(formVal(f, 'docPath')),
      client: {
        company: formVal(f, 'company'),
        contactId: formVal(f, 'contactId'), contact: personName(formVal(f, 'contactId')),
        phone: formVal(f, 'phone') || (contactPerson ? contactPerson.phone : ''),
        email: normalizeEmailText(formVal(f, 'email')) || (contactPerson ? normalizeEmailText(contactPerson.email) : ''),
        address: addrRows[0].text,
        addresses: addrRows
      }
    };
    /* 坐标是可选的：只有在地图上选过点 / 手工粘过坐标才写进档案，没选就保持没有 */
    const gLng = Number(formVal(f, 'geoLng')), gLat = Number(formVal(f, 'geoLat'));
    if (formVal(f, 'geoLng') !== '' && formVal(f, 'geoLat') !== '' && geoInChina(gLng, gLat)) {
      obj.geo = { lng: gLng, lat: gLat, at: Date.now() };
    }
    /* 项目名称可留空：编号才是唯一标识，名称可等客户/合同定了再补 */
    if (!obj.code) { toast('请填写项目编号'); return; }
    if (!obj.managerId || !personById(obj.managerId)) { toast('请从人员档案中选择项目经理'); return; }
    /* 客户名称可留空：证书客户名可稍后回填，先建档案再补客户很常见 */
    if (DATA.projects.some(x => x.id !== obj.id && x.code.toLowerCase() === obj.code.toLowerCase())) {
      toast('项目编号「' + obj.code + '」已存在，请换一个'); return;
    }
    const backToPlan = f.dataset.fromPlan === '1' && !existing;
    const backDate = f.dataset.planDate || '';
    const backToLic = !!f.dataset.fromLicCustomer && !existing;
    const tplId = f.dataset.templateId || '';
    let tplMsg = '';
    if (existing) {
      /* 结项 / 暂停这类状态变化是项目档案上的关键节点，时间线必须留痕 */
      if (existing.status !== obj.status) {
        const fromLabel = (PROJ_STATUS[existing.status] || {}).label || existing.status;
        const toLabel = (PROJ_STATUS[obj.status] || {}).label || obj.status;
        logEvent('project', '项目状态：' + fromLabel + ' → ' + toLabel,
          [{ type: 'project', id: obj.id }], { type: 'project', id: obj.id });
      }
      Object.assign(existing, obj);
      if (!obj.geo) delete existing.geo;   // 清除坐标后要真的没掉，别留上一次的点
    } else {
      DATA.projects.push(obj);
      if (tplId) {
        const n = applyTemplateToProject(obj, templateById(tplId));
        if (n) tplMsg = '，已按模板生成 ' + n + ' 项安排';
      }
    }
    state.selectedProjectId = obj.id;
    if (backToLic) {
      /* 从证书客户的提醒里开的建档：回到设备那一层，并把新项目用起来 */
      const cust = f.dataset.fromLicCustomer || '';
      const assetId = f.dataset.fromLicAsset || '';
      const inForm = f.dataset.fromLicForm === '1';
      modalPop();
      if (!inForm && assetId) {
        const a = assetById(assetId);
        if (a) {
          const from = projectById(a.projectId);
          a.projectId = obj.id;
          logEvent('asset', '按证书客户新建项目「' + obj.name + '」，设备归属从「' +
            ((from && from.name) || '未关联项目') + '」改挂过来',
            [{ type: 'asset', id: a.id }, { type: 'project', id: obj.id }], { type: 'asset', id: a.id });
        }
        save(); render();
        openAssetDetail(assetId);
        toast('项目「' + obj.name + '」已创建，设备已改挂过去');
      } else {
        const sel = document.querySelector('#formAsset [name="projectId"]');
        if (sel) {
          const opt = document.createElement('option');
          opt.value = obj.id;
          opt.textContent = projectOptionText(obj);
          opt.setAttribute('data-cust', (obj.client && obj.client.company) || cust || '');
          opt.setAttribute('data-name', obj.name || '');
          opt.setAttribute('data-code', obj.code || '');
          opt.setAttribute('data-search', [opt.dataset.cust, obj.name, obj.code, cust].join(' ').toLowerCase());
          sel.appendChild(opt);
          sel.value = obj.id;
          sel.dataset.touched = '';
          sel.classList.add('field-filled');
          uiSyncAll();
        }
        const hint = document.getElementById('licCustomerHint');
        if (hint) hint.innerHTML = '<span class="lca-ok">' + icon('check') +
          '已创建项目「' + esc(obj.name) + '」，证书客户 <b>' + esc(cust) + '</b> 已归档到它下面</span>';
        save(); render();
        toast('项目「' + obj.name + '」已创建，已自动选中');
      }
      return;
    }
    closeModal(); commit(existing ? '项目已更新' : '项目档案已创建' + tplMsg);
    if (backToPlan) openPlanModal(null, backDate || todayKey(), obj.id);
    return;
  }

  if (fid === 'formPlan') {
    const id = f.dataset.editId;
    const existing = id ? DATA.plans.find(x => x.id === id) : null;
    /* 没选人时用「默认实施人员」，这样常规安排不用每次都点人 */
    const pickedStaff = Array.from(f.querySelectorAll('input[name="staffIds"]:checked'))
      .map(x => x.value).filter(personById);
    const defStaff = defaultStaffId();
    const staffIds = pickedStaff.length ? pickedStaff : (defStaff ? [defStaff] : []);
    // 已复核确认的安排：日期 / 时段 / 工时 一律保持签字时的值，防止从「编辑安排」绕过去改工时口径
    const planLocked = reviewLocked(existing);
    const hoursNum = planLocked ? SettleCore.slotHours(DATA, existing) : Number(formVal(f, 'hours'));
    const period = planLocked ? periodOf(existing)
      : (PLAN_PERIOD[formVal(f, 'period')] ? formVal(f, 'period') : 'allday');
    const dateVal = planLocked ? existing.date : formVal(f, 'date');
    // 目标时段的当前工时（改日期 / 时段时看的是新时段）
    const targetHours = slotHours({ date: dateVal, period: period });
    // 改日期 / 时段前，这条安排原来所在时段的工时
    const prevSlot = existing ? { key: slotKey(existing), hours: slotHours(existing) } : null;
    const prevStatus = existing ? (existing.status || 'todo') : 'todo';
    /* 请假和项目工作是同一张表，靠 kind 区分：请假不挂项目、不进复核结算，
       工作内容留空就按请假类型命名 */
    const kindPick = f.querySelector('input[name="planKind"]:checked');
    const wantLeave = !!kindPick && kindPick.value === 'leave';
    /* 请假只表示「这个人这个时段不在岗」，没有进度要交代，一律按已完成落库 */
    const nextStatus = wantLeave ? 'done' : (PLAN_STATUS[formVal(f, 'status')] ? formVal(f, 'status') : 'todo');
    const leaveType = LEAVE_TYPE[formVal(f, 'leaveType')] ? formVal(f, 'leaveType') : 'personal';
    const obj = {
      id: existing ? existing.id : uid(),
      projectId: wantLeave ? '' : formVal(f, 'projectId'),
      date: dateVal,
      title: wantLeave ? (formVal(f, 'title') || LEAVE_TYPE[leaveType]) : formVal(f, 'title'),
      note: formVal(f, 'note'),
      kind: wantLeave ? 'leave' : '',
      leaveType: wantLeave ? leaveType : '',
      status: nextStatus,
      period,
      staffIds, staff: staffIds.map(personName).join('、'),
      caseNote: formVal(f, 'caseNote'), leftover: formVal(f, 'leftover'),
      hours: 0,     // 工时由时段槽决定，下面统一写
      createdAt: existing ? existing.createdAt : Date.now()
    };
    if (!existing) { obj.batchId = ''; obj.dispatch = ''; obj.submittedAt = null; obj.dispatchedAt = null; }
    if (!wantLeave && (!obj.projectId || !projectById(obj.projectId))) { toast('请从项目档案中选择一个有效项目'); return; }
    if (wantLeave && !staffIds.length) { toast('请假要指定是谁请假（选一位实施人员）'); return; }
    if (!obj.title || !obj.date) { toast(wantLeave ? '请填写请假日期' : '请填写工作内容和日期'); return; }
    /* 请假不挂问题 / 支持单：挂上去会让关联方看到一条不存在的项目工作 */
    const issueIds = wantLeave ? [] : Array.from(f.querySelectorAll('input[name="issueIds"]:checked')).map(x => x.value);
    const ticketIds = wantLeave ? [] : Array.from(f.querySelectorAll('input[name="ticketIds"]:checked')).map(x => x.value)
      .filter(id => (DATA.tickets || []).some(t => t.id === id));
    obj.ticketIds = ticketIds;
    if (existing) Object.assign(existing, obj); else DATA.plans.push(obj);
    /* 这三列与工作反馈同源：CASE 内容同步到 feedback.note，复核才不会以为「没写反馈」 */
    const savedPlanRef = existing || obj;
    if (!savedPlanRef.feedback) savedPlanRef.feedback = { note: '', cause: '', causeNote: '', supportIds: [], at: null, by: '' };
    savedPlanRef.feedback.note = String(savedPlanRef.caseNote || '');
    /* 表单里改状态也要走统一入口，否则完成时间与时间线会漏记 */
    setPlanStatus(existing || obj, nextStatus);
    // 工时：落在「日期 + 时段」这一格上，同段多条共用；只在数值变了才写，免得白白作废已确认
    let nextHours = hoursNum > 0 ? Math.min(24, hoursNum) : 0;
    // 换了日期或时段，且新时段还没有工时 → 把原来的工时带过去，别让改时间把工时弄丢
    if (!nextHours && prevSlot && prevSlot.key !== slotKey(obj) && prevSlot.hours > 0 && targetHours === 0) {
      nextHours = prevSlot.hours;
    }
    if (nextHours !== targetHours) setSlotHours(obj, nextHours);
    else obj.hours = targetHours;
    // 问题关联：以问题侧的 planIds 为权威，这里逐个对齐
    DATA.logs.forEach(l => {
      const should = issueIds.indexOf(l.id) >= 0;
      const has = (l.planIds || []).indexOf(obj.id) >= 0;
      if (should === has) return;
      applyPlanIssueLinks(l.id, should ? (l.planIds || []).concat(obj.id) : (l.planIds || []).filter(x => x !== obj.id));
    });
    obj.issueIds = DATA.logs.filter(l => (l.planIds || []).indexOf(obj.id) >= 0).map(l => l.id);
    const wasDaily = f.dataset.daily === '1';
    const date = f.dataset.originDate;
    const saved = existing || obj;
    closeModal(); commit((existing ? '安排已更新' : '安排已添加') +
      (planLocked ? '（日期 / 时段 / 工时已锁定，保持复核确认时的值）' : ''));
    if (wasDaily && date) openDailyModal(date);
    // 表单里把状态改成 已完成 / 部分 / 顺延 / 取消，同样要交代一次反馈（请假不用交代）
    if (!wantLeave && statusIsResult(saved.status) && saved.status !== prevStatus)
      openPlanFeedbackModal(saved.id, { backDate: wasDaily ? date : '', forceEdit: true });
    return;
  }

  if (fid === 'formStage') {
    const a = assetById(f.dataset.assetId);
    if (!a) return;
    const step = stageStep(a);
    if (!step) { toast('阶段已变化，请重新打开'); closeModal(); return; }
    if (step.from === 'toAccept') a.acceptNo = String(formVal(f, 'acceptNo') || '').trim();
    advanceStage(a, formVal(f, 'date') || todayKey(), { note: String(formVal(f, 'note') || '').trim() });
    commit('已' + step.label.replace('标记', '') + '，进入' + step.next);
    openAssetDetail(a.id);
    return;
  }
  if (fid === 'formStop') {
    const a = assetById(f.dataset.assetId);
    if (!a) return;
    stopAsset(a, formVal(f, 'reason'), formVal(f, 'date') || todayKey(), String(formVal(f, 'note') || '').trim());
    commit('已停用，退出提醒列表');
    openAssetDetail(a.id);
    return;
  }
  if (fid === 'formAsset') {
    const id = f.dataset.editId;
    const existing = id ? assetById(id) : null;
    if (!projectById(formVal(f, 'projectId'))) { toast('请选择关联项目'); return; }
    const sn = String(formVal(f, 'sn') || '').trim();
    /* 阶段可选：登记时选了就按所选阶段建档；编辑时改了也照办，
       但必须留一条「编辑时调整」的履历，不能让阶段悄悄跳过去 */
    const pickedStage = ASSET_STAGE[formVal(f, 'stage')] ? formVal(f, 'stage') : '';
    let flow;
    if (existing) {
      const changed = !!pickedStage && pickedStage !== stageOf(existing);
      flow = {
        stage: changed ? pickedStage : existing.stage,
        stageAt: changed ? todayKey() : existing.stageAt,
        arrivedAt: existing.arrivedAt, mountedAt: existing.mountedAt, liveAt: existing.liveAt,
        acceptedAt: existing.acceptedAt, acceptNo: existing.acceptNo,
        stageLog: changed ? (existing.stageLog || []).concat([{
          from: stageOf(existing), to: pickedStage, at: Date.now(), date: todayKey(),
          note: '编辑时调整', by: ''
        }]) : existing.stageLog,
        stopReason: existing.stopReason, stoppedAt: existing.stoppedAt
      };
    } else flow = {
      stage: pickedStage || 'toArrive', stageAt: todayKey(),
      arrivedAt: '', mountedAt: '', liveAt: '', acceptedAt: '', acceptNo: '',
      stageLog: pickedStage && pickedStage !== 'toArrive'
        ? [{ from: '', to: pickedStage, at: Date.now(), date: todayKey(), note: '登记时直接指定', by: '' }]
        : [],
      stopReason: '', stoppedAt: ''
    };
    /* 直接把阶段选成「已停用」时补齐停用信息，别留一个没有原因 / 时间的停用态 */
    if (flow.stage === 'stopped' && !flow.stopReason) {
      flow.stopReason = 'idle'; flow.stoppedAt = todayKey();
    }
    const wStart = formVal(f, 'warrantyStart');
    const obj = Object.assign(flow, {
      id: existing ? existing.id : uid(), projectId: formVal(f, 'projectId'), category: formVal(f, 'category'),
      brand: formVal(f, 'brand'), model: formVal(f, 'model'), sn: sn, assetNo: formVal(f, 'assetNo'),
      hash: hashKey(formVal(f, 'hash')),
      quantity: Math.max(1, parseInt(formVal(f, 'quantity'), 10) || 1),
      location: formVal(f, 'location'), firmware: formVal(f, 'firmware'), ip: formVal(f, 'ip'),
      swVersion: String(formVal(f, 'swVersion') || '').trim(),
      sigVersion: String(formVal(f, 'sigVersion') || '').trim(),
      licType: String(formVal(f, 'licType') || '').trim(),
      svcLevel: String(formVal(f, 'svcLevel') || '').trim(),
      warrantyStart: wStart, warrantyEnd: formVal(f, 'warrantyEnd'),
      ownerId: formVal(f, 'ownerId'), owner: personName(formVal(f, 'ownerId')), note: formVal(f, 'note')
    });
    /* 保存过的取值也进候选池（change 没触发时兜底） */
    rememberAssetField('category', obj.category);
    rememberAssetField('brand', obj.brand);
    /* 设备型号是选填：证书里只有产品系列，很多设备先靠 SN 建档、型号后补 */
    if (!obj.projectId) {
      toast('请先选择关联项目；证书客户没有对应档案时，先新建项目档案');
      const pSel = f.querySelector('[name="projectId"]');
      if (pSel) { pSel.focus(); pSel.classList.add('field-error'); }
      return;
    }
    const snInput = f.querySelector('[name="sn"]');
    if (!sn) {
      toast('序列号 SN 必填：它是设备的唯一标识');
      if (snInput) { snInput.focus(); snInput.classList.add('field-error'); }
      return;
    }
    const dup = DATA.assets.find(x => x.id !== obj.id && snKey(x.sn) === snKey(sn));
    if (dup) {
      toast('SN 已存在：' + (dup.model || '另一台设备') + (dup.assetNo ? '（' + dup.assetNo + '）' : '') + '，同一台设备不要重复建档');
      if (snInput) { snInput.focus(); snInput.select(); snInput.classList.add('field-error'); }
      return;
    }
    if (existing && snKey(existing.sn) !== snKey(sn)) {
      logEvent('asset', '序列号变更：' + (existing.sn || '（空）') + ' → ' + sn,
        [{ type: 'asset', id: existing.id }].concat(existing.projectId ? [{ type: 'project', id: existing.projectId }] : []),
        { type: 'asset', id: existing.id });
    }
    /* 指纹变了通常意味着换过主板 / 重装过系统，旧证书可能已经失效，值得留一条记录 */
    if (existing && hashKey(existing.hash) !== obj.hash) {
      logEvent('asset', '设备指纹变更：' + (existing.hash || '（空）') + ' → ' + (obj.hash || '（空）'),
        [{ type: 'asset', id: existing.id }].concat(existing.projectId ? [{ type: 'project', id: existing.projectId }] : []),
        { type: 'asset', id: existing.id });
    }
    if (!existing && pendingLic.length) {
      // 文件在选择时已经写进 IndexedDB，这里只把清单挂到设备上
      obj.licenses = pendingLic.map(licMetaOf);
      pendingLic = [];
    }
    if (existing) Object.assign(existing, obj); else DATA.assets.push(obj);
    closeModal(); commit(existing ? '设备信息已更新' : '设备已登记');
    return;
  }

  if (fid === 'formAccount') {
    const id = f.dataset.editId;
    const existing = id ? accountById(id) : null;
    if (!projectById(formVal(f, 'projectId'))) { toast('请选择关联项目'); return; }
    /* 凭据：保险库开启且已解锁 → 新值加密落库；开启但锁定 → 输入框是禁用的，原值原样保留 */
    let credential = formVal(f, 'credential');
    let credEnc = existing ? existing.credEnc : 0;
    let plainVal = '';
    if (credVaultOn() && cred.unlocked) {
      if (credential) {
        try {
          plainVal = credential;
          credential = await CredVault.encrypt(cred.key, plainVal);
          credEnc = 1;
        } catch (e) { toast('凭据加密失败，请重试'); return; }
      } else {
        credEnc = 0;
      }
    } else if (credVaultOn() && !cred.unlocked && existing) {
      credential = existing.credential || '';
      credEnc = existing.credEnc || 0;
    } else {
      credEnc = 0;
    }
    const obj = {
      id: existing ? existing.id : uid(), projectId: formVal(f, 'projectId'), assetId: formVal(f, 'assetId') || null,
      platform: formVal(f, 'platform'), accountType: formVal(f, 'accountType'), username: formVal(f, 'username'),
      credential, credEnc, url: formVal(f, 'url'), role: formVal(f, 'role'),
      status: formVal(f, 'status'), expireDate: formVal(f, 'expireDate'),
      ownerId: formVal(f, 'ownerId'), owner: personName(formVal(f, 'ownerId')), note: formVal(f, 'note')
    };
    if (!obj.platform || !obj.username) { toast('请填写平台名称与账号'); return; }
    if (existing) Object.assign(existing, obj); else DATA.accounts.push(obj);
    if (credEnc === 1 && plainVal) cred.plain[obj.id] = plainVal;
    else delete cred.plain[obj.id];
    closeModal(); commit(existing ? '账号信息已更新' : '账号已登记');
    return;
  }

  if (fid === 'formCapture' || fid === 'formCaptureInline' || fid === 'formItemInline') {
    const now = Date.now();
    const kind = LOG_KIND[formVal(f, 'kind')] ? formVal(f, 'kind') : 'note';
    const obj = {
      id: uid(), projectId: formVal(f, 'projectId') || '', planId: null, planIds: [], assetId: null,
      date: formVal(f, 'date'), kind, title: formVal(f, 'title'), detail: formVal(f, 'detail'),
      nextAction: formVal(f, 'nextAction') || '',
      priority: PRIORITY[formVal(f, 'priority')] ? formVal(f, 'priority') : '',
      status: 'open', solution: '', owner: '', ownerId: '', updates: [], reopenCount: 0,
      createdAt: now, updatedAt: now, resolvedAt: null
    };
    if (!obj.title) { toast('先写点什么再记下来'); return; }
    DATA.logs.push(obj);
    if (fid === 'formCapture') closeModal();
    save(); render();
    toast(kind === 'note' ? '已记入备忘' : '已记入' + LOG_KIND[kind].label + '列表');
    return;
  }

  if (fid === 'formScheduleLog') {
    const logId = formVal(f, 'logId');
    const title = formVal(f, 'title');
    const date = formVal(f, 'date');
    const projectId = formVal(f, 'projectId');
    if (!date) { toast('请选择日期'); return; }
    if (!title) { toast('请填写工作内容'); return; }
    if (!projectId || !projectById(projectId)) { toast('请选择一个有效的项目档案'); return; }
    const plan = scheduleLogToPlan(logId, {
      date, projectId, title, period: formVal(f, 'period'),
      staffId: formVal(f, 'staffId'), hours: Number(formVal(f, 'hours')) || 0
    });
    if (!plan) { toast('这条记录已不存在'); return; }
    const backToIssue = modalFrames.length > 0;
    closeModal();
    commit('已生成「' + fmtCN(plan.date) + ' ' + PLAN_PERIOD[plan.period].label + '」的工作安排，已从待办移出');
    /* 从问题弹窗排期：回到原问题，新安排已挂在「关联工作安排」里 */
    if (backToIssue) openIssueModal(logId);
    return;
  }

  /* 关闭问题：统一走「必须写结论」的结案弹窗，校验口径放在 SettleCore 里 */
  if (fid === 'formResolve') {
    confirmResolveLog(f.dataset.logId);
    return;
  }
  if (fid === 'formProjectImport') { confirmProjectImport(); return; }

  if (fid === 'formLog') {
    const now = Date.now();
    const status = formVal(f, 'status') || 'open';
    const obj = {
      id: uid(), projectId: formVal(f, 'projectId'), planId: null, assetId: formVal(f, 'assetId') || null,
      date: formVal(f, 'date'),
      kind: formVal(f, 'kind'), title: formVal(f, 'title'), detail: formVal(f, 'detail'),
      nextAction: formVal(f, 'nextAction') || '',
      priority: PRIORITY[formVal(f, 'priority')] ? formVal(f, 'priority') : '',
      status, solution: formVal(f, 'solution'),
      ownerId: formVal(f, 'ownerId'), owner: personName(formVal(f, 'ownerId')),
      updates: [], reopenCount: 0, createdAt: now, updatedAt: now,
      resolvedAt: status === 'resolved' ? now : null
    };
    if (!obj.title) { toast('请填写标题'); return; }
    if (status === 'resolved' && obj.kind === 'issue' && !SettleCore.resolveConclusionOk(obj.solution)) {
      toast('关闭问题要先写结论：先登记为处理中，再用「关闭」写一句最终结论', 'warn'); return;
    }
    if (obj.solution || status === 'resolved') obj.updates.push({
      id: uid(), at: now, date: obj.date, status,
      text: obj.solution || '登记时即标记为已解决', next: '', author: obj.owner, authorId: obj.ownerId
    });
    const planIds = Array.from(f.querySelectorAll('input[name="planIds"]:checked')).map(x => x.value);
    DATA.logs.push(obj);
    applyPlanIssueLinks(obj.id, planIds);     // 双向写入：问题侧 planIds + 安排侧 issueIds
    save(); render(); openDailyModal(obj.date); toast('记录已添加');
    return;
  }

  if (fid === 'formLogEdit') {
    const id = f.dataset.editId;
    const existing = id ? DATA.logs.find(x => x.id === id) : null;
    const now = Date.now();
    const status = formVal(f, 'status') || 'open';
    const obj = {
      id: existing ? existing.id : uid(), projectId: formVal(f, 'projectId'), planId: existing ? existing.planId : null,
      assetId: formVal(f, 'assetId') || null,
      date: formVal(f, 'date'), kind: formVal(f, 'kind'), title: formVal(f, 'title'),
      detail: formVal(f, 'detail'), nextAction: formVal(f, 'nextAction') || '',
      priority: PRIORITY[formVal(f, 'priority')] ? formVal(f, 'priority') : '',
      status, solution: formVal(f, 'solution'),
      ownerId: formVal(f, 'ownerId'), owner: personName(formVal(f, 'ownerId')),
      updates: existing ? existing.updates : [], reopenCount: existing ? (existing.reopenCount || 0) : 0,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: existing ? existing.updatedAt : now,
      resolvedAt: status === 'resolved' ? (existing && existing.resolvedAt ? existing.resolvedAt : now) : null
    };
    if (!obj.title) { toast('请填写标题'); return; }
    if (status === 'resolved' && obj.kind === 'issue' && !SettleCore.resolveConclusionOk(obj.solution)) {
      toast('问题不能空着结论直接改成「已解决」：在下面写清根因与处理方式，或用「关闭」按钮结案', 'warn');
      const box = f.querySelector('textarea[name="solution"]');
      if (box) box.focus();
      return;
    }
    const prevStatus = existing ? existing.status : null;
    if (existing) {
      Object.assign(existing, obj);
      // 在编辑弹窗改状态也要留痕，避免时间线出现无记录的跳变
      if (prevStatus !== status) addLogUpdate(existing, {
        status, text: obj.solution || '状态调整为「' + (LOG_STATUS[status] || LOG_STATUS.open).label + '」',
        author: '', authorId: '', ownerId: obj.ownerId, owner: obj.owner, solution: obj.solution
      });
    } else DATA.logs.push(obj);
    const planIds = Array.from(f.querySelectorAll('input[name="planIds"]:checked')).map(x => x.value);
    applyPlanIssueLinks(obj.id, planIds);
    const dailyDate = f.dataset.dailyDate;
    const backIssue = f.dataset.backIssue;
    closeModal(); commit(existing ? '记录已更新' : '记录已添加');
    if (backIssue) openIssueModal(backIssue);
    else if (dailyDate) openDailyModal(dailyDate);
    return;
  }

  if (fid === 'formLogUpdate') {
    const l = DATA.logs.find(x => x.id === formVal(f, 'logId'));
    if (!l) { toast('记录不存在'); return; }
    const text = formVal(f, 'text');
    if (!text) { toast('请填写本次进展说明'); return; }
    const nextStatus = formVal(f, 'status');
    /* 结论栏只在「已解决」时展开；其它状态下即便 DOM 里还留着旧结论也不带走 */
    const sol = nextStatus === 'resolved' ? formVal(f, 'solution') : '';
    if (nextStatus === 'resolved' && isIssue(l) && !SettleCore.resolveConclusionOk(sol)) {
      toast('问题要在这轮关闭，请先在「解决结论」里写清根因与处理方式（至少 8 个字）', 'warn');
      const box = f.querySelector('textarea[name="solution"]');
      if (box) box.focus();
      return;
    }
    const nextText = formVal(f, 'next');
    const n = addLogUpdate(l, {
      status: nextStatus, text, next: nextText,
      authorId: formVal(f, 'authorId'), author: personName(formVal(f, 'authorId')),
      ownerId: formVal(f, 'ownerId'), owner: personName(formVal(f, 'ownerId')),
      solution: sol || (nextStatus === 'resolved' && !isIssue(l) ? text : '')
    });
    // 这轮写了下一步动作就同步成事项级「当前下一步」，让它始终指向此刻该做的事；
    // 留空则保留原来的，不会误清空。关闭的事项清掉指南针，重新打开后再填。
    if (nextText) l.nextAction = nextText;
    if (nextStatus === 'resolved') l.nextAction = '';
    const dailyDate = f.dataset.dailyDate;
    save(); render();
    if (dailyDate) openDailyModal(dailyDate); else openIssueModal(l.id);
    toast('已追加第 ' + n + ' 次跟进');
    return;
  }
  /* 编辑原始记录里的子任务添加框已改成 div（避免嵌在 formLogEdit 里的非法嵌套 form），
     添加动作走 data-action="subtask-add"，见 click 分发。这里不再处理 formSubtask。 */
  /* 列表里的快速子任务：不打开详情，存完留在原地继续加下一条 */
  if (fid === 'formSubtaskQuick') {
    const id = f.dataset.logId || '';
    const l = DATA.logs.find(x => x.id === id);
    if (!l) { closeQuickSubtask(); toast('这条待办已不存在'); return; }
    const title = formVal(f, 'title').trim();
    if (!title) {
      const box = f.querySelector('input[name="title"]');
      if (box) box.focus();
      return;
    }
    if (!Array.isArray(l.subtasks)) l.subtasks = [];
    l.subtasks.push({ id: uid(), title, done: false });
    save(); render();
    const btn = Array.from(document.querySelectorAll('[data-action="subtask-quick"]')).find(b => b.dataset.id === id);
    if (btn) openQuickSubtask(btn);
    toast('已加子任务：' + tlClip(title, 18));
    return;
  }
  if (fid === 'formResource') {
    const id = formVal(f, 'id');
    const title = formVal(f, 'title').trim();
    const kind = RES_KIND[formVal(f, 'kind')] ? formVal(f, 'kind') : 'link';
    if (!title) { toast('请先给这条资源起个名字'); return; }
    let ref = formVal(f, 'ref');
    if (kind === 'image') {
      const picker = f.querySelector('input[name="imageFile"]');
      const file = picker && picker.files && picker.files[0];
      if (file) {
        try {
          toast('正在保存图片…');
          ref = await resUploadImage(file, title);
        } catch (e) {
          toast('图片保存失败：' + (e && e.message ? e.message : '未知原因'), 'warn');
          return;
        }
      }
      if (!ref) { toast('请选一张图片，或先保留原来的那张'); return; }
    }
    if (kind === 'link' && !resHref(formVal(f, 'url'))) { toast('链接地址不能为空'); return; }
    if (kind === 'note' && !formVal(f, 'body').trim()) { toast('内容不能为空'); return; }
    let r = id ? resourceById(id) : null;
    const isNew = !r;
    if (!r) {
      r = { id: uid(), createdAt: Date.now(), useCount: 0, lastUsedAt: 0 };
      DATA.resources = DATA.resources || [];
      DATA.resources.push(r);
    }
    r.kind = kind;
    r.title = title;
    r.url = kind === 'link' ? resHref(formVal(f, 'url')) : '';
    r.ref = kind === 'image' ? ref : '';
    r.body = kind === 'note' ? formVal(f, 'body') : '';
    r.group = formVal(f, 'group').trim();
    r.note = formVal(f, 'note').trim();
    r.pinned = !!(f.elements.pinned && f.elements.pinned.checked);
    r.updatedAt = Date.now();
    save();
    closeModal();
    render();
    toast(isNew ? '已添加：' + r.title : '已保存：' + r.title);
    return;
  }
  if (fid === 'formKnowledge') {
    const id = formVal(f, 'id');
    const title = formVal(f, 'title');
    if (!title) { toast('请填写知识标题'); return; }
    const now = Date.now();
    let k = id ? knowledgeById(id) : null;
    const isNew = !k;
    if (!k) {
      k = {
        id: uid(), createdAt: now,
        source: formVal(f, 'source') === 'issue' ? 'issue' : 'manual',
        logId: formVal(f, 'logId')
      };
      DATA.knowledge = DATA.knowledge || [];
      DATA.knowledge.push(k);
    }
    k.title = title;
    k.category = KNOWLEDGE_CAT[formVal(f, 'category')] ? formVal(f, 'category') : 'case';
    k.tags = formVal(f, 'tags').split(/[、,，;；\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 8);
    k.summary = formVal(f, 'summary');
    k.body = formVal(f, 'body');
    k.projectId = formVal(f, 'projectId');
    k.assetId = formVal(f, 'assetId');
    k.planIds = Array.from(f.querySelectorAll('input[name="planIds"]:checked')).map(x => x.value)
      .filter(id => DATA.plans.some(p => p.id === id));
    k.updatedAt = now;
    const links = [];
    if (k.projectId) links.push({ type: 'project', id: k.projectId });
    if (k.assetId) links.push({ type: 'asset', id: k.assetId });
    if (k.logId) links.push({ type: 'log', id: k.logId });
    (k.planIds || []).forEach(id => links.push({ type: 'plan', id }));
    logEvent('knowledge', (isNew ? '沉淀知识「' : '更新知识「') + k.title + '」', links,
      { type: 'knowledge', id: k.id });
    closeModal();
    save();
    render();
    /* 从问题沉淀时回到问题弹窗；从知识详情编辑则回到知识详情 */
    if (!document.getElementById('modalLayer').hidden) {
      if (formVal(f, 'fromIssue') === '1' && k.logId && DATA.logs.some(x => x.id === k.logId)) openIssueModal(k.logId);
      else openKnowledgeModal(k.id);
    }
    toast(isNew ? '已沉淀为知识' : '知识已更新');
    return;
  }
}

/* ============ 数据导入导出 ============ */
/* ---------- SQLite 文件导出 / 导入 / 只读查询 ---------- */
function downloadBytes(bytes, filename, mime) {
  const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
let backupWorking = false;
window.addEventListener('beforeunload', e => {
  if (backupWorking || Object.keys(licMem).length || Object.keys(attMem).length || MD.memoryFileCount()) {
    e.preventDefault(); e.returnValue = '';
  }
});
async function backupOperation(label, fn) {
  if (backupWorking) return;
  backupWorking = true;
  const progress = document.getElementById('backupProgress');
  document.getElementById('backupProgressText').textContent = label + '，请勿关闭页面…';
  progress.hidden = false;
  document.querySelector('.app').inert = true;
  document.getElementById('modalLayer').inert = true;
  try {
    await BackupCenter.pause();
    return await fn();
  } catch (e) {
    openModal(modalHead('备份 / 恢复未完成', '没有将失败操作计入完整备份记录') +
      '<div class="modal-body"><div style="white-space:pre-wrap;overflow-wrap:anywhere">' + esc(e.message || '操作失败') + '</div></div>' +
      modalFoot('<button class="btn" data-action="close-modal">关闭</button>'), true);
    return false;
  } finally {
    progress.hidden = true;
    document.querySelector('.app').inert = false;
    document.getElementById('modalLayer').inert = false;
    backupWorking = false;
    BackupCenter.resume();
    updateStorageHint();
  }
}
async function backupBlob(ref) {
  if (ref.kind === 'license') return licGet(ref.id);
  if (ref.kind === 'attachment') return attGet(ref.id);
  if (ref.kind === 'img') return DB.mode() === 'server' ? FileTransfer.get('img', ref.id) : MD.imgGet(ref.id);
  if (!/^[a-f0-9]{16}$/i.test(ref.id)) throw new Error('截图编号无效');
  if (DB.mode() !== 'server') throw new Error('此截图存放在原服务端，请回原服务端导出完整备份');
  const response = await fetch('/api/mdimg/file/' + ref.id, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('读取服务端截图失败（HTTP ' + response.status + '）');
  if (!/^image\//i.test(response.headers.get('Content-Type') || '')) throw new Error('截图接口未返回图片，请确认登录状态');
  return response.blob();
}
async function createFullBackup() {
  if (await DB.flush() === false) throw new Error('数据库上次保存失败，请先解决存储错误；可用仅数据库导出抢救记录');
  let database = DB.exportFile();
  if (DB.mode() === 'server') {
    const response = await fetch('/api/db', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('读取服务端备份快照失败（HTTP ' + response.status + '）');
    database = new Uint8Array(await response.arrayBuffer());
  }
  if (!database) throw new Error('数据库还未准备好');
  const snapshot = DB.inspectFile(database);
  const refs = FullBackup.references(snapshot);
  const files = [], missing = [];
  let size = database.length;
  for (const ref of refs) {
    let blob;
    try { blob = await backupBlob(ref); }
    catch (e) { missing.push((ref.name || ref.id) + '：' + e.message); continue; }
    if (!blob) { missing.push((ref.name || ref.id) + '：原文件不存在'); continue; }
    size += blob.size;
    if (size > FullBackup.MAX_BYTES - 4 * 1024 * 1024) throw new Error('完整备份超过 512 MB 上限，请先整理交付物');
    files.push(Object.assign({}, ref, { mime: blob.type || ref.mime || 'application/octet-stream', bytes: new Uint8Array(await blob.arrayBuffer()) }));
  }
  if (missing.length) throw new Error('缺少 ' + missing.length + ' 份原文件，未生成完整备份：\n' + missing.join('\n') +
    '\n\n请在保存原文件的浏览器和服务端重试，或补回文件；仅数据库 / JSON 导出仍可用于抢救台账。');
  return FullBackup.pack(database, files);
}
function backupNow() {
  return backupOperation('正在收集并校验完整备份', async () => {
    const bytes = await createFullBackup();
    downloadBytes(bytes, '项目工作台_完整备份_' + todayKey() + '.pwb.zip', 'application/zip');
    BackupCenter.markBackedUp();
    let message = '完整备份已生成，请确认浏览器下载完成';
    if (BackupCenter.isActive()) {
      const result = await BackupCenter.writeNow(bytes, 'project_workbench_backup');
      message += result.ok ? '；目录写入并校验成功' : '；目录写入失败：' + result.error;
    }
    render(); toast(message, '', 7000);
    return true;
  });
}
function remapBackupData(data, mapping) {
  const out = FullBackup.remap(data, mapping);
  (out.assets || []).forEach(a => (a.licenses || []).forEach(l => {
    const ref = mapping.get('license:' + l.id);
    if (ref) l.id = ref.id;
  }));
  (out.attachments || []).forEach(a => {
    const ref = mapping.get('attachment:' + a.id);
    if (ref) a.id = ref.id;
  });
  const walk = value => {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'attach' && mapping.has('attachment:' + value.id)) value.id = mapping.get('attachment:' + value.id).id;
    Object.values(value).forEach(walk);
  };
  walk(out);
  return out;
}
async function restoreFullBackup(bundle, data) {
  const mapping = new Map(), staged = [];
  let committed = false;
  try {
    for (const file of bundle.files) {
      const blob = new Blob([file.bytes], { type: file.mime });
      let kind = file.kind, id = 'bk' + crypto.randomUUID().replace(/-/g, '');
      if (kind === 'license' || kind === 'attachment') {
        staged.push({ kind, id });
        const put = kind === 'license' ? licPut : attPut;
        const get = kind === 'license' ? licGet : attGet;
        if (!await put(id, blob)) throw new Error('文件未能持久保存：' + file.name);
        const saved = await get(id);
        const bytes = saved && new Uint8Array(await saved.arrayBuffer());
        if (!bytes || bytes.length !== file.bytes.length || bytes.some((b, i) => b !== file.bytes[i])) throw new Error('文件写后校验失败：' + file.name);
      } else if (DB.mode() === 'server') {
        const result = await FileTransfer.put('img', id, blob);
        if (!/^[a-f0-9]{16}$/.test(result.fileId || '')) throw new Error('截图归档编号无效');
        kind = 'file'; id = result.fileId;
        staged.push({ kind, id });
        const saved = await backupBlob({ kind, id });
        const bytes = new Uint8Array(await saved.arrayBuffer());
        if (bytes.length !== file.bytes.length || bytes.some((b, i) => b !== file.bytes[i])) throw new Error('截图写后校验失败：' + file.name);
      } else {
        kind = 'img';
        staged.push({ kind, id });
        if (!await MD.imgPut(id, blob)) throw new Error('截图未能持久保存：' + file.name);
        const saved = await MD.imgGet(id);
        const bytes = saved && new Uint8Array(await saved.arrayBuffer());
        if (!bytes || bytes.length !== file.bytes.length || bytes.some((b, i) => b !== file.bytes[i])) throw new Error('截图写后校验失败：' + file.name);
      }
      mapping.set(file.kind + ':' + file.id, { kind, id });
    }
    const restored = finalizeData(normalize(remapBackupData(data, mapping)));
    const files = bundle.files.map(f => Object.assign({}, f, mapping.get(f.kind + ':' + f.id)));
    FullBackup.assertReferences(restored, files);
    await DB.restoreFile(DB.encodeData(restored));
    committed = true;
    DATA = restored;
    cred.unlocked = false; cred.key = null; cred.plain = {}; cred.onDone = null;
    state.credentialShown = {};
    state.selectedProjectId = (DATA.projects[0] || {}).id || null;
    state.reviewFilter = 'all'; state.reviewDim = 'time';
    closeModal(); render();
    return true;
  } catch (e) {
    if (e.uncertain || committed) throw new Error(e.message + '\n提交结果需要核对，暂存文件已保留；请刷新页面确认，勿重复恢复。');
    if (DB.mode() === 'server') throw new Error(e.message + '\n原业务数据库未被替换；服务端暂存原件保留，未进行物理删除。');
    const failures = [];
    for (const ref of staged.reverse()) {
      try {
        let ok;
        if (ref.kind === 'license') ok = await licDrop(ref.id);
        else if (ref.kind === 'attachment') ok = await attDrop(ref.id);
        else if (ref.kind === 'img') ok = await MD.imgDrop(ref.id);
        else ok = false;
        if (!ok) failures.push(ref.id);
      } catch (_) { failures.push(ref.id); }
    }
    throw new Error(e.message + '\n原业务数据库与原文件未被替换。' +
      (failures.length ? '\n有 ' + failures.length + ' 份暂存文件未清理：' + failures.join('、') : '\n本次暂存文件已清理。'));
  }
}
function importFullBackupFile(file) {
  return backupOperation('正在校验完整备份', async () => {
    if (file.size > FullBackup.MAX_BYTES) throw new Error('备份包超过 512 MB 上限');
    const bundle = await FullBackup.unpack(new Uint8Array(await file.arrayBuffer()));
    const data = DB.inspectFile(bundle.database);
    FullBackup.assertReferences(data, bundle.files);
    const counts = bundle.files.reduce((o, f) => { o[f.kind] = (o[f.kind] || 0) + 1; return o; }, {});
    document.getElementById('backupProgress').hidden = true;
    const ok = await askConfirm('备份校验通过：' + data.projects.length + ' 个项目、' +
      (counts.attachment || 0) + ' 份附件、' + (counts.license || 0) + ' 份授权文件、' +
      ((counts.img || 0) + (counts.file || 0)) + ' 张截图。\n\n恢复会整体替换' +
      (DB.mode() === 'server' ? '服务端业务数据库（影响所有使用者）' : '本机业务数据库') +
      '，不会合并记录。请先导出当前完整备份，并让其他使用者停止编辑。\n登录账号、目录授权与界面偏好不在恢复范围；加密凭据仍需原口令解锁。\n确定恢复吗？');
    if (!ok) return false;
    document.getElementById('backupProgress').hidden = false;
    document.getElementById('backupProgressText').textContent = '正在暂存文件并恢复数据库，请勿关闭页面…';
    await DB.flush();
    await restoreFullBackup(bundle, data);
    toast('已恢复完整备份：数据库及 ' + bundle.files.length + ' 份原文件均已校验落盘', '', 7000);
    return true;
  });
}
async function backupEnable() {
  try {
    const name = await BackupCenter.enable();
    render(); toast('定时备份已启用：' + name);
    BackupCenter.start(createFullBackup);
  } catch (e) {
    if (e && e.name === 'AbortError') return;   // 用户取消选择目录
    toast((e && e.message) || '选择目录失败');
  }
}
async function backupDisable() {
  await BackupCenter.disable();
  render(); toast('定时备份已停止');
}
async function backupReauth() {
  const ok = await BackupCenter.reauthorize();
  render();
  if (ok) {
    toast('已重新授权，定时备份恢复');
    BackupCenter.start(createFullBackup);
  } else {
    toast('授权失败：请重新选择备份目录');
  }
}
function backupWriteNow() {
  return backupOperation('正在写入完整备份', async () => {
    const result = await BackupCenter.writeNow(createFullBackup, 'project_workbench_backup');
    if (!result.ok) throw new Error(result.error || '备份目录写入失败');
    render(); toast('已写入并校验完整备份：' + result.name);
    return true;
  });
}
function exportSqlite() {
  const bytes = DB.exportFile();
  if (!bytes) { toast('数据库还没准备好，稍后再试'); return; }
  downloadBytes(bytes, DB.fileName, 'application/vnd.sqlite3');
  toast('已导出数据库记录（不含附件、授权文件和截图本体）：' + DB.fileName);
}
function importSqliteFile(file) {
  return backupOperation('正在检查 SQLite 记录', async () => {
    if (file.size > FullBackup.MAX_BYTES) throw new Error('记录文件超过 512 MB 上限');
    const data = DB.inspectFile(new Uint8Array(await file.arrayBuffer()));
    const restored = finalizeData(normalize(data));
    const bytes = DB.encodeData(restored);
    document.getElementById('backupProgress').hidden = true;
    if (!await askConfirm('SQLite 导入只恢复记录，不含外置原文件；会覆盖' +
      (DB.mode() === 'server' ? '服务端全部业务数据，影响所有使用者' : '本机全部业务数据') +
      '。请先做完整备份，确定继续吗？')) return false;
    document.getElementById('backupProgress').hidden = false;
    await DB.restoreFile(bytes);
    DATA = restored;
    cred.unlocked = false; cred.key = null; cred.plain = {}; cred.onDone = null;
    state.credentialShown = {};
    state.selectedProjectId = (DATA.projects[0] || {}).id || null;
    state.reviewFilter = 'all'; state.reviewDim = 'time';
    closeModal(); render();
    toast('SQLite 记录已校验落盘；外置文件需另行恢复，加密凭据仍需原口令解锁', '', 7000);
    return true;
  });
}
function renderSqlResult(res) {
  const box = document.getElementById('sqlResult');
  if (!box) return;
  if (!res || !res.columns.length) {
    box.innerHTML = '<div class="hint-bar" style="margin:8px 0 0">查询没有返回数据</div>';
    return;
  }
  const head = '<tr>' + res.columns.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>';
  const body = res.values.slice(0, 200).map(r =>
    '<tr>' + r.map(v => '<td class="wk-mono">' + esc(v == null ? 'NULL' : v) + '</td>').join('') + '</tr>').join('');
  box.innerHTML = '<div class="sql-result"><table class="issue-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
    '<div class="muted" style="font-size:12px;padding:6px 2px">返回 ' + res.values.length + ' 行' +
    (res.values.length > 200 ? '（仅显示前 200 行）' : '') + '</div></div>';
}
function runSqlQuery(sqlText) {
  const input = document.getElementById('sqlInput');
  const sql = String(sqlText == null ? (input ? input.value : '') : sqlText).trim();
  if (!sql) { toast('先写一条查询'); return; }
  try {
    renderSqlResult(DB.query(sql));
  } catch (e) {
    const box = document.getElementById('sqlResult');
    const msg = (e && e.message) || '查询失败';
    if (box) box.innerHTML = '<div class="hint-bar" style="margin:8px 0 0">' + esc(msg) + '</div>';
    toast(msg);
  }
}

function downloadRawBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadBlob(content, filename, mime, bom) {
  downloadRawBlob(new Blob([(bom ? '\ufeff' : '') + content], { type: mime }), filename);
}
/* ============ 表格导出统一走 xlsx ============
 * 导入是 xlsx，导出也给 xlsx：一次生成，Excel / WPS 双击即开，不用再走「数据-分列」。
 * 表头行带筛选、列宽按内容估（中文按双宽算），长文本列封顶 60 字宽免得一列占满屏。
 * SheetJS 没加载成功时退回 CSV，保证导出这个动作永远不失败。
 */
const XL_SHEET_BAD = /[\\/:*?\[\]]/g;
function xlSheetName(s) {
  return String(s == null ? '' : s).replace(XL_SHEET_BAD, '_').slice(0, 31) || '数据';
}
function xlColWidth(heads, rows) {
  return heads.map((h, c) => {
    let w = String(h == null ? '' : h).length * 2 + 2;
    for (let r = 0; r < rows.length && w < 62; r++) {
      const v = rows[r] ? rows[r][c] : null;
      if (v == null || v === '') continue;
      const s = String(v);
      const cjk = (s.match(/[^\x00-\xff]/g) || []).length;
      const ww = s.length + cjk + 2;
      if (ww > w) w = ww;
    }
    return { wch: Math.max(8, Math.min(60, w)) };
  });
}
function exportTableXlsx(fileBase, sheetName, heads, rows) {
  const data = [heads].concat(rows || []);
  try {
    if (typeof XLSX !== 'undefined' && XLSX && XLSX.utils && XLSX.utils.aoa_to_sheet) {
      const ws = XLSX.utils.aoa_to_sheet(data);
      ws['!cols'] = xlColWidth(heads, rows || []);
      if (data.length > 1) {
        ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length - 1, c: heads.length - 1 } }) };
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, xlSheetName(sheetName));
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      downloadRawBlob(new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }), fileBase + '.xlsx');
      return;
    }
  } catch (e) { /* 落到下面的 CSV 兜底 */ }
  const csv = data
    .map(r => r.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  downloadBlob(csv, fileBase + '.csv', 'text/csv;charset=utf-8', true);
}
function exportData(safe) {
  const out = JSON.parse(JSON.stringify(DATA));
  if (safe) out.accounts = out.accounts.map(a => Object.assign({}, a, { credential: '' }));
  downloadBlob(JSON.stringify(out, null, 2),
    (safe ? '项目工作台_脱敏副本_' : '项目工作台备份_') + todayKey() + '.json',
    'application/json;charset=utf-8', false);
  toast(safe ? '已导出JSON副本（仅清空凭据，其他文本和图片可能仍含敏感信息）'
    : '已导出JSON记录（不含外置附件、授权文件和截图）');
}
function exportAssetCsv() {
  const isAsset = state.assetTab === 'assets';
  const list = filteredAssets();
  const heads = isAsset
    ? ['序列号SN（唯一）', '设备指纹HASH', '设备型号', '资产编号', '产品类别', '品牌', '软件版本', '特征库版本', '授权类型', '维保服务等级',
       '实施阶段', '停留天数', '到货日', '上架日', '上线日',
       '验收日', '验收单号', '维保开始', '维保到期', '维保状态', '安装位置', 'IP', '关联项目', '责任人', 'License数', 'License清单', '备注']
    : ['平台/系统', '账号类型', '账号', '凭据', '登录地址', '权限角色', '状态', '有效期至', '关联项目', '关联设备', '责任人', '备注'];
  const lines = list.map(x => {
    const p = projectById(x.projectId);
    if (isAsset) {
      const lics = assetLicList(x);
      const sv = svcState(x);
      return [x.sn, x.hash, x.model, x.assetNo, x.category, x.brand,
        x.swVersion, x.sigVersion, x.licType, x.svcLevel,
        (ASSET_STAGE[stageOf(x)] || {}).label, stageDays(x),
        x.arrivedAt, x.mountedAt, x.liveAt, x.acceptedAt, x.acceptNo,
        x.warrantyStart || x.acceptedAt || '', x.warrantyEnd,
        sv.label + (sv.key === 'over' ? ' ' + sv.days + ' 天' : sv.key === 'soon' ? ' 剩 ' + sv.days + ' 天' : ''),
        x.location, x.ip, p ? p.name : '', ownerLabel(x),
        lics.length,
        lics.map(l => l.name + (l.parsed ? '（' + [l.parsed.product, l.parsed.certId ? '#' + l.parsed.certId : '']
          .filter(Boolean).join(' ') + '）' : '')).join(' | '), x.note];
    }
    const a = x.assetId ? assetById(x.assetId) : null;
    return [x.platform, x.accountType, x.username, '******', x.url, x.role,
      (ACCOUNT_STATUS[x.status] || {}).label, x.expireDate, p ? p.name : '', a ? (a.sn || a.model) : '', ownerLabel(x), x.note];
  });
  exportTableXlsx('资产台账_' + (isAsset ? '硬件设备' : '账号资产') + '_' + todayKey(),
    isAsset ? '硬件设备' : '账号资产', heads, lines);
  toast('已导出 ' + list.length + ' 条资产记录');
}
function exportExpiryCsv() {
  const heads = ['到期类型', '到期对象', '设备 SN / 账号', '关联项目', '到期日', '剩余', '状态', '说明'];
  const list = filteredExpiry();
  const lines = list.map(x => {
    const p = projectById(x.projectId);
    return [EXPIRY_KIND[x.kind].full, x.title, x.subject, p ? p.name : '',
      x.date, expiryLabel(x), EXPIRY_LEVEL[x.level].label, x.sub];
  });
  exportTableXlsx('到期与续期_' + todayKey(), '到期与续期', heads, lines);
  toast('已导出 ' + list.length + ' 条到期记录');
}
function exportProjectCsv() {
  const heads = ['项目名称', '项目编号', '项目经理', '项目经理电话', '项目状态', '客户名称', '客户联系人',
    '联系电话', '电子邮箱', '项目地址', '开始日期', '预计完成', '有效安排', '已完成', '进度',
    '待处理问题', '设备数', '账号数', '参与人员（自动关联）', '资料文件夹', '项目备注'];
  const lines = DATA.projects.map(p => {
    const ps = plansOf(p.id);
    const pst = SettleCore.resultStats(ps);
    const done = pst.basisDone;
    return [p.name, p.code, managerLabel(p), p.managerPhone, (PROJ_STATUS[p.status] || {}).label || '',
      p.client.company, p.client.contact, p.client.phone, p.client.email, projectAddressesText(p),
      p.startDate, p.dueDate, pst.basis, done, progressOf(p.id) + '%',
      DATA.logs.filter(l => l.projectId === p.id && logOpen(l)).length,
      assetsOf(p.id).length, accountsOf(p.id).length, participantNames(p.id), normDocPath(p.docPath), p.note];
  });
  exportTableXlsx('项目档案_' + todayKey(), '项目档案', heads, lines);
  toast('已导出 ' + lines.length + ' 个项目档案');
}
/* ============ 从 Excel 导入项目档案 ============
 * 外部项目表格式千差万别，固定列序读不准；这里让用户按表头挑列，
 * 自动先猜一遍。项目经理 / 客户名称允许为空 —— 不能套用新建表单的必填校验。
 */
let pimpState = null;
let pimpChangeHandler = null;
const pimpColLetter = i => {
  let s = '';
  i = Number(i) || 0;
  do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
  return s;
};
const pimpRows = () => pimpState ? ((pimpState.sheets[pimpState.sheetIndex] || {}).rows || []) : [];
const pimpHeader = () => pimpRows()[pimpState ? pimpState.headerRow : 0] || [];

async function onProjectXlsxChosen(file) {
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const wb = await Xlsx.read(bytes);
    if (!wb.sheets.length) { toast('表格里没有工作表', 'warn'); return; }
    /* 默认读 Excel 打开时停在那张表；它没数据再退到第一张有数据的表。
       不能只读 sheets[0]：用户的表第一张是空的「任务安排」，真正的数据在「项目信息」。 */
    let idx = Math.max(0, Math.min(wb.sheets.length - 1, Number(wb.activeSheet) || 0));
    if (!wb.sheets[idx].rows.length) {
      const fallback = wb.sheets.findIndex(s => s.rows && s.rows.length);
      if (fallback < 0) {
        toast('每张工作表都没有数据（' + wb.sheets.length + ' 张表，共享字符串 ' + wb.sharedStrings + ' 条）', 'warn');
        return;
      }
      idx = fallback;
    }
    const first = wb.sheets[idx];
    pimpState = {
      fileName: file.name, sheets: wb.sheets, sheetIndex: idx, headerRow: 0, activeSheet: wb.activeSheet,
      mapping: ProjectImport.guessMapping(first.rows[0] || []), dupBy: 'code'
    };
    openProjectImportModal();
  } catch (e) {
    toast('读取 Excel 失败：' + ((e && e.message) || '文件无法识别'), 'warn');
  }
}

function pimpMappingHtml() {
  const head = pimpHeader();
  const opts = cur => '<option value="">不导入</option>' + head.map((x, i) =>
    '<option value="' + i + '"' + (String(cur) === String(i) ? ' selected' : '') + '>' +
      pimpColLetter(i) + ' · ' + esc(ProjectImport.cellText(x) || '(空列)') + '</option>').join('');
  return ProjectImport.FIELD_DEFS.map(f =>
    '<div class="pimp-map-row"><label>' + esc(f.label) + (f.required ? ' <span class="req">*</span>' : '') +
      '</label><select data-pimp-field="' + f.key + '">' + opts(pimpState.mapping[f.key]) + '</select></div>').join('');
}
function pimpResult() {
  return ProjectImport.buildProjects(pimpRows(), pimpState.headerRow, pimpState.mapping, {
    dupBy: pimpState.dupBy, existing: DATA.projects, people: DATA.people,
    colors: COLORS, id: () => ''
  });
}
function refreshProjectImport(remap) {
  if (!pimpState) return;
  if (remap) pimpState.mapping = ProjectImport.guessMapping(pimpHeader());
  const mapBox = document.getElementById('pimpMapping');
  if (mapBox) mapBox.innerHTML = pimpMappingHtml();
  const headHint = document.getElementById('pimpHeadHint');
  if (headHint) {
    const texts = pimpHeader().map(x => ProjectImport.cellText(x)).filter(Boolean);
    headHint.textContent = texts.length
      ? '表头读到：' + texts.slice(0, 8).join(' / ') + '（不对就改列，或调上面的行号）'
      : '这一行没读到文字，试试把「表头在第几行」调大';
  }
  const r = pimpResult();
  const cols = ['name', 'code', 'client', 'manager', 'staff', 'note'];
  const labels = ['项目名称', '项目编号', '客户名称', '项目经理', '实施人员', '任务记录'];
  const pv = document.getElementById('pimpPreview');
  if (pv) {
    const body = r.preview.slice(0, 5).map(rec => '<tr>' + cols.map(k =>
      '<td title="' + esc(rec[k]) + '">' + esc(tlClip(rec[k] || '—', k === 'note' ? 30 : 20)) + '</td>').join('') + '</tr>').join('');
    pv.innerHTML = '<table class="pimp-table"><thead><tr>' + labels.map(x => '<th>' + x + '</th>').join('') +
      '</tr></thead><tbody>' + (body || '<tr><td colspan="6" class="muted">表头下面没有数据行</td></tr>') + '</tbody></table>';
  }
  const hasName = !(pimpState.mapping.name === '' || pimpState.mapping.name == null);
  const hasCode = !(pimpState.mapping.code === '' || pimpState.mapping.code == null);
  const noKey = !hasName && !hasCode;
  const stat = document.getElementById('pimpStat');
  if (stat) stat.innerHTML = noKey
    ? '<span class="text-red">「项目名称」和「项目编号」至少选一列，才能确定导入什么</span>'
    : '将新增 <b>' + r.added + '</b> 个项目 · 跳过重复 <b>' + r.skipped + '</b> 条' +
      (r.nameless ? ' · 名称与编号都空 <b>' + r.nameless + '</b> 条' : '') + ' · 空行 ' + r.blank + ' 条' +
      (r.duplicates.length ? '<div class="pimp-dups">重复示例：' + esc(r.duplicates.join('、')) + '</div>' : '');
  const btn = document.getElementById('pimpConfirm');
  if (btn) btn.disabled = noKey || !r.added;
}
function openProjectImportModal() {
  const s = pimpState;
  const sheetOpts = s.sheets.map((sh, i) =>
    '<option value="' + i + '"' + (i === s.sheetIndex ? ' selected' : '') + '>' +
      esc(sh.name) + '（' + sh.rows.length + ' 行）' + (i === s.activeSheet ? ' · 打开时选中' : '') + '</option>').join('');
  const dupOpts = [['code', '项目编号（推荐）'], ['name', '项目名称'], ['both', '编号 + 名称都相同']].map(([v, l]) =>
    '<label class="period-pick"><input type="radio" name="pimpDup" value="' + v + '"' +
      (s.dupBy === v ? ' checked' : '') + '><span>' + esc(l) + '</span></label>').join('');
  const html = modalHead('从 Excel 导入项目档案', esc(s.fileName) + ' · 项目名称或编号有一个即可，其余可留空') +
    '<form id="formProjectImport"><div class="modal-body">' +
      '<div class="form-grid">' +
        '<div class="field"><label>工作表</label><select id="pimpSheet">' + sheetOpts + '</select></div>' +
        '<div class="field"><label>表头在第几行</label><input type="number" id="pimpHeader" min="1" max="50" value="' + (s.headerRow + 1) + '">' +
          '<div class="field-hint">前面有标题行时填实际行号</div></div>' +
      '</div>' +
      '<div class="sub-head">列映射 <span class="section-desc" id="pimpHeadHint">已按表头名称猜了一遍，不对就改</span></div>' +
      '<div id="pimpMapping" class="pimp-map"></div>' +
      '<div class="sub-head">去重依据 <span class="section-desc">与现有 ' + DATA.projects.length + ' 个项目一起比对</span></div>' +
      '<div class="period-picks">' + dupOpts + '</div>' +
      '<div class="sub-head">预览 <span class="section-desc">前 5 行</span></div>' +
      '<div class="pimp-preview" id="pimpPreview"></div>' +
      '<div class="pimp-stat" id="pimpStat"></div>' +
      '<div class="field-hint">项目名称与编号至少有一个即可建档；只有编号没名称时，用编号作为项目名称。只建项目档案，实施人员与任务记录写进备注，不自动新建人员档案。</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn btn-primary" id="pimpConfirm" data-action="pimp-confirm">' + icon('check') + '确认导入</button>',
      '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>') +
    '</form>';
  openModal(html, true);
  const m = document.getElementById('modal');
  if (pimpChangeHandler) m.removeEventListener('change', pimpChangeHandler);
  pimpChangeHandler = e => {
    const t = e.target;
    if (!pimpState) return;
    if (t.id === 'pimpSheet') {
      pimpState.sheetIndex = Number(t.value) || 0;
      pimpState.headerRow = 0;
      refreshProjectImport(true);
    } else if (t.id === 'pimpHeader') {
      pimpState.headerRow = Math.max(0, Math.min(49, (Number(t.value) || 1) - 1));
      refreshProjectImport(true);
    } else if (t.dataset && t.dataset.pimpField) {
      pimpState.mapping[t.dataset.pimpField] = t.value === '' ? '' : Number(t.value);
      refreshProjectImport(false);
    } else if (t.name === 'pimpDup') {
      pimpState.dupBy = t.value;
      refreshProjectImport(false);
    }
  };
  m.addEventListener('change', pimpChangeHandler);
  refreshProjectImport(false);
}
function confirmProjectImport() {
  if (!pimpState) return;
  const hasName = !(pimpState.mapping.name === '' || pimpState.mapping.name == null);
  const hasCode = !(pimpState.mapping.code === '' || pimpState.mapping.code == null);
  if (!hasName && !hasCode) { toast('先选「项目名称」或「项目编号」列', 'warn'); return; }
  const r = pimpResult();
  if (!r.added) { toast('没有可导入的新项目', 'warn'); return; }
  /* 预览阶段 id 故意留空，免得每次改映射 id 都乱跳；真正入库时补上唯一 id */
  const imported = r.projects.map(p => Object.assign({}, p, { id: uid() }));
  DATA.projects = DATA.projects.concat(imported);
  state.selectedProjectId = imported[0].id;
  logEvent('project', '从 Excel 导入 ' + r.added + ' 个项目（' + pimpState.fileName + '）',
    imported.slice(0, 3).map(p => ({ type: 'project', id: p.id })),
    { type: 'project', id: imported[0].id });
  save(); render(); closeModal();
  toast('已导入 ' + r.added + ' 个项目' + (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : '') +
    (r.nameless ? '，跳过 ' + r.nameless + ' 条名称与编号都空' : ''));
  pimpState = null;
}
/* ============ 从 Excel 导入工作安排 ============
 * 与项目导入同一套交互：选工作表 → 调表头行号 → 按表头选列 → 预览 → 确认。
 * 日期与工作内容必填；客户 / 编号 / 项目 / 经理 / 实施人员等列可空。
 */
let plimpState = null;
let plimpChangeHandler = null;
const plimpRows = () => plimpState ? ((plimpState.sheets[plimpState.sheetIndex] || {}).rows || []) : [];
const plimpHeader = () => plimpRows()[plimpState ? plimpState.headerRow : 0] || [];

async function onPlanXlsxChosen(file) {
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const wb = await Xlsx.read(bytes);
    if (!wb.sheets.length) { toast('表格里没有工作表', 'warn'); return; }
    /* 优先选表名带「安排 / 计划 / 工作」且有数据的工作表；
       否则退回 Excel 打开时激活的那张，再退回第一张有数据的表。 */
    let idx = wb.sheets.findIndex(s => /安排|计划|工作/.test(s.name) && s.rows && s.rows.length);
    if (idx < 0) {
      const active = Math.max(0, Math.min(wb.sheets.length - 1, Number(wb.activeSheet) || 0));
      idx = wb.sheets[active].rows && wb.sheets[active].rows.length
        ? active : wb.sheets.findIndex(s => s.rows && s.rows.length);
    }
    if (idx < 0) {
      toast('每张工作表都没有数据（' + wb.sheets.length + ' 张表）', 'warn');
      return;
    }
    plimpState = {
      fileName: file.name, sheets: wb.sheets, sheetIndex: idx, headerRow: 0, activeSheet: wb.activeSheet,
      mapping: PlanImport.guessMapping(wb.sheets[idx].rows[0] || []),
      dupBy: 'exact', createMissing: true, statusMode: 'auto'
    };
    openPlanImportModal();
  } catch (e) {
    toast('读取 Excel 失败：' + ((e && e.message) || '文件无法识别'), 'warn');
  }
}

function plimpMappingHtml() {
  const head = plimpHeader();
  const opts = cur => '<option value="">不导入</option>' + head.map((x, i) =>
    '<option value="' + i + '"' + (String(cur) === String(i) ? ' selected' : '') + '>' +
      pimpColLetter(i) + ' · ' + esc(PlanImport.cellText(x) || '(空列)') + '</option>').join('');
  return PlanImport.FIELD_DEFS.map(f =>
    '<div class="pimp-map-row"><label>' + esc(f.label) + (f.required ? ' <span class="req">*</span>' : '') +
      '</label><select data-plimp-field="' + f.key + '">' + opts(plimpState.mapping[f.key]) + '</select></div>').join('');
}
function plimpResult() {
  let seq = 0;
  return PlanImport.buildPlans(plimpRows(), plimpState.headerRow, plimpState.mapping, {
    dupBy: plimpState.dupBy, projects: DATA.projects, people: DATA.people, existing: DATA.plans,
    colors: COLORS, createMissing: plimpState.createMissing, statusMode: plimpState.statusMode,
    id: () => 'prev' + (++seq)   // 预览只需保证同一次计算内 id 唯一，避免同表多条互相撞去重
  });
}
function refreshPlanImport(remap) {
  if (!plimpState) return;
  if (remap) plimpState.mapping = PlanImport.guessMapping(plimpHeader());
  const mapBox = document.getElementById('plimpMapping');
  if (mapBox) mapBox.innerHTML = plimpMappingHtml();
  const headHint = document.getElementById('plimpHeadHint');
  if (headHint) {
    const texts = plimpHeader().map(x => PlanImport.cellText(x)).filter(Boolean);
    headHint.textContent = texts.length
      ? '表头读到：' + texts.slice(0, 8).join(' / ') + '（不对就改列，或调上面的行号）'
      : '这一行没读到文字，试试把「表头在第几行」调大';
  }
  const r = plimpResult();
  const cols = ['date', 'period', 'project', 'staff', 'title', 'feedback'];
  const labels = ['日期', '时段', '项目', '实施人员', '工作内容', '工作反馈'];
  const pv = document.getElementById('plimpPreview');
  if (pv) {
    const body = r.preview.slice(0, 5).map(rec => '<tr>' + cols.map(k => {
      const v = k === 'period' ? (PLAN_PERIOD[PlanImport.parsePeriod(rec.period)] || {}).label : rec[k];
      return '<td title="' + esc(v) + '">' + esc(tlClip(v || '—', 18)) + '</td>';
    }).join('') + '</tr>').join('');
    pv.innerHTML = '<table class="pimp-table"><thead><tr>' + labels.map(x => '<th>' + x + '</th>').join('') +
      '</tr></thead><tbody>' + (body || '<tr><td colspan="6" class="muted">表头下面没有数据行</td></tr>') + '</tbody></table>';
  }
  const hasDate = plimpState.mapping.date !== '' && plimpState.mapping.date != null;
  const hasTitle = plimpState.mapping.title !== '' && plimpState.mapping.title != null;
  const noKey = !hasDate || !hasTitle;
  const stat = document.getElementById('plimpStat');
  if (stat) stat.innerHTML = noKey
    ? '<span class="text-red">「日期」和「工作内容」都要选列，才能确定排到哪天、做什么</span>'
    : '将新增 <b>' + r.added + '</b> 条安排 · 跳过重复 <b>' + r.skipped + '</b> 条' +
      (r.newProjects.length ? ' · 新建项目档案 <b>' + r.newProjects.length + '</b> 个' : '') +
      (r.invalid ? ' · 日期或内容无效 <b>' + r.invalid + '</b> 条' : '') +
      ' · 空行 ' + r.blank + ' 条' +
      (r.duplicates.length ? '<div class="pimp-dups">重复示例：' + esc(r.duplicates.join('、')) + '</div>' : '');
  const btn = document.getElementById('plimpConfirm');
  if (btn) btn.disabled = noKey || (!r.added && !r.newProjects.length);
}
function openPlanImportModal() {
  const s = plimpState;
  const sheetOpts = s.sheets.map((sh, i) =>
    '<option value="' + i + '"' + (i === s.sheetIndex ? ' selected' : '') + '>' +
      esc(sh.name) + '（' + sh.rows.length + ' 行）' + (i === s.activeSheet ? ' · 打开时选中' : '') + '</option>').join('');
  const dupOpts = [['exact', '日期 + 项目 + 时段 + 内容（推荐）'], ['loose', '日期 + 项目 + 内容']].map(([v, l]) =>
    '<label class="period-pick"><input type="radio" name="plimpDup" value="' + v + '"' +
      (s.dupBy === v ? ' checked' : '') + '><span>' + esc(l) + '</span></label>').join('');
  const projOpts = [['1', '匹配不到就新建项目档案'], ['0', '留空，项目名写进备注']].map(([v, l]) =>
    '<label class="period-pick"><input type="radio" name="plimpProj" value="' + v + '"' +
      ((s.createMissing ? '1' : '0') === v ? ' checked' : '') + '><span>' + esc(l) + '</span></label>').join('');
  const statusOpts = [['auto', '有工作反馈的按已完成导入'], ['todo', '全部按未开始导入']].map(([v, l]) =>
    '<label class="period-pick"><input type="radio" name="plimpStatus" value="' + v + '"' +
      (s.statusMode === v ? ' checked' : '') + '><span>' + esc(l) + '</span></label>').join('');
  const html = modalHead('从 Excel 导入工作安排', esc(s.fileName) + ' · 按表头选列，日期与工作内容必填，其余可留空') +
    '<form id="formPlanImport"><div class="modal-body">' +
      '<div class="form-grid">' +
        '<div class="field"><label>工作表</label><select id="plimpSheet">' + sheetOpts + '</select></div>' +
        '<div class="field"><label>表头在第几行</label><input type="number" id="plimpHeader" min="1" max="50" value="' + (s.headerRow + 1) + '">' +
          '<div class="field-hint">前面有标题行时填实际行号</div></div>' +
      '</div>' +
      '<div class="sub-head">列映射 <span class="section-desc" id="plimpHeadHint">已按表头名称猜了一遍，不对就改</span></div>' +
      '<div id="plimpMapping" class="pimp-map"></div>' +
      '<div class="sub-head">去重依据 <span class="section-desc">与现有 ' + DATA.plans.length + ' 条安排一起比对</span></div>' +
      '<div class="period-picks">' + dupOpts + '</div>' +
      '<div class="sub-head">项目匹配 <span class="section-desc">按项目编号或名称关联现有档案</span></div>' +
      '<div class="period-picks">' + projOpts + '</div>' +
      '<div class="sub-head">导入状态 <span class="section-desc">工作反馈列有内容时如何落状态</span></div>' +
      '<div class="period-picks">' + statusOpts + '</div>' +
      '<div class="sub-head">预览 <span class="section-desc">前 5 行</span></div>' +
      '<div class="pimp-preview" id="plimpPreview"></div>' +
      '<div class="pimp-stat" id="plimpStat"></div>' +
      '<div class="field-hint">星期列只作参考，日期以「日期」列为准；未写时段按全天。实施人员按姓名自动关联人员档案，' +
        '匹配不到的保留为文本。导入的安排默认不填工时，可在工作复核里补。</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn btn-primary" id="plimpConfirm" data-action="plimp-confirm">' + icon('check') + '确认导入</button>',
      '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>') +
    '</form>';
  openModal(html, true);
  const m = document.getElementById('modal');
  if (plimpChangeHandler) m.removeEventListener('change', plimpChangeHandler);
  plimpChangeHandler = e => {
    const t = e.target;
    if (!plimpState) return;
    if (t.id === 'plimpSheet') {
      plimpState.sheetIndex = Number(t.value) || 0;
      plimpState.headerRow = 0;
      refreshPlanImport(true);
    } else if (t.id === 'plimpHeader') {
      plimpState.headerRow = Math.max(0, Math.min(49, (Number(t.value) || 1) - 1));
      refreshPlanImport(true);
    } else if (t.dataset && t.dataset.plimpField) {
      plimpState.mapping[t.dataset.plimpField] = t.value === '' ? '' : Number(t.value);
      refreshPlanImport(false);
    } else if (t.name === 'plimpDup') {
      plimpState.dupBy = t.value;
      refreshPlanImport(false);
    } else if (t.name === 'plimpProj') {
      plimpState.createMissing = t.value === '1';
      refreshPlanImport(false);
    } else if (t.name === 'plimpStatus') {
      plimpState.statusMode = t.value;
      refreshPlanImport(false);
    }
  };
  m.addEventListener('change', plimpChangeHandler);
  refreshPlanImport(false);
}
function confirmPlanImport() {
  if (!plimpState) return;
  if (plimpState.mapping.date === '' || plimpState.mapping.date == null ||
      plimpState.mapping.title === '' || plimpState.mapping.title == null) {
    toast('先选「日期」和「工作内容」列', 'warn'); return;
  }
  const r = PlanImport.buildPlans(plimpRows(), plimpState.headerRow, plimpState.mapping, {
    dupBy: plimpState.dupBy, projects: DATA.projects, people: DATA.people, existing: DATA.plans,
    colors: COLORS, createMissing: plimpState.createMissing, statusMode: plimpState.statusMode,
    id: () => uid()
  });
  if (!r.added && !r.newProjects.length) { toast('没有可导入的新安排', 'warn'); return; }
  DATA.projects = DATA.projects.concat(r.newProjects);
  DATA.plans = DATA.plans.concat(r.plans);
  logEvent('plan', '从 Excel 导入 ' + r.added + ' 条工作安排（' + plimpState.fileName + '）',
    r.plans.slice(0, 3).map(p => ({ type: 'plan', id: p.id })),
    r.plans.length ? { type: 'plan', id: r.plans[0].id } : null);
  save(); render(); closeModal();
  toast('已导入 ' + r.added + ' 条安排' +
    (r.newProjects.length ? '，新建 ' + r.newProjects.length + ' 个项目档案' : '') +
    (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : '') +
    (r.invalid ? '，跳过 ' + r.invalid + ' 条日期或内容无效' : ''));
  plimpState = null;
}

/* ============ 从 Excel 增量导入硬件设备 / 账号信息 ============
 * 两类数据共用一套交互：选工作表 → 调表头行 → 选列 → 定重复依据 → 预览 → 确认。
 * 语义是「增量」：按唯一键匹配现有记录，命中就更新（只覆盖填了值的列），否则新增。
 * 内部字段（id、关联、阶段履历、License、凭据加密标记）一律不由导入决定。
 */
let aimpState = null;
let aimpChangeHandler = null;
const aimpRows = () => aimpState ? ((aimpState.sheets[aimpState.sheetIndex] || {}).rows || []) : [];
const aimpHeader = () => aimpRows()[aimpState ? aimpState.headerRow : 0] || [];
const aimpDefs = () => (aimpState && aimpState.kind === 'account') ? AssetImport.ACCOUNT_FIELDS : AssetImport.ASSET_FIELDS;
const aimpColLetter = i => {
  let s = '';
  i = Number(i) || 0;
  do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
  return s;
};

async function onAssetXlsxChosen(file, kind) {
  if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const wb = await Xlsx.read(bytes);
    if (!wb.sheets.length) { toast('表格里没有工作表', 'warn'); return; }
    /* 优先按表名找对应数据（设备表 / 账号表），找不到再用打开时选中的表或第一张有数据的表 */
    const wants = kind === 'account' ? ['账号', '账户', '凭据'] : ['设备', '硬件', '资产'];
    const avoid = kind === 'account' ? [] : ['账号', '账户'];
    let idx = -1;
    for (let i = 0; i < wb.sheets.length; i++) {
      const sh = wb.sheets[i];
      if (!sh.rows || !sh.rows.length) continue;
      const name = String(sh.name || '');
      if (wants.some(w => name.indexOf(w) >= 0) && !avoid.some(w => name.indexOf(w) >= 0)) { idx = i; break; }
    }
    if (idx < 0) {
      const a = Number(wb.activeSheet) || 0;
      idx = (wb.sheets[a] && wb.sheets[a].rows && wb.sheets[a].rows.length)
        ? a : wb.sheets.findIndex(s => s.rows && s.rows.length);
    }
    if (idx < 0) { toast('每张工作表都没有数据（' + wb.sheets.length + ' 张表）', 'warn'); return; }
    aimpState = {
      kind: kind, fileName: file.name, sheets: wb.sheets, sheetIndex: idx, headerRow: 0,
      activeSheet: wb.activeSheet,
      mapping: AssetImport.guessMapping(wb.sheets[idx].rows[0] || [], aimpDefsOf(kind)),
      dupBy: kind === 'account' ? 'platformUser' : 'sn'
    };
    openAssetImportModal();
  } catch (e) {
    toast('读取 Excel 失败：' + ((e && e.message) || '文件无法识别'), 'warn');
  }
}
function aimpDefsOf(kind) {
  return kind === 'account' ? AssetImport.ACCOUNT_FIELDS : AssetImport.ASSET_FIELDS;
}
function aimpResult() {
  const s = aimpState;
  const opts = {
    existing: s.kind === 'account' ? DATA.accounts : DATA.assets,
    projects: DATA.projects, assets: DATA.assets, dupBy: s.dupBy, id: () => ''
  };
  return s.kind === 'account'
    ? AssetImport.buildAccounts(aimpRows(), s.headerRow, s.mapping, opts)
    : AssetImport.buildAssets(aimpRows(), s.headerRow, s.mapping, opts);
}
function aimpKeyOk() {
  const s = aimpState, m = s.mapping;
  const has = k => m[k] !== '' && m[k] != null;
  if (s.kind === 'account') {
    if (s.dupBy === 'user') return has('username');
    return has('platform') && has('username');
  }
  if (s.dupBy === 'assetNo') return has('assetNo');
  if (s.dupBy === 'both') return has('sn') && has('assetNo');
  return has('sn');
}
function aimpMappingHtml() {
  const head = aimpHeader();
  const opts = cur => '<option value="">不导入</option>' + head.map((x, i) =>
    '<option value="' + i + '"' + (String(cur) === String(i) ? ' selected' : '') + '>' +
      aimpColLetter(i) + ' · ' + esc(AssetImport.cellText(x) || '(空列)') + '</option>').join('');
  return aimpDefs().map(f =>
    '<div class="pimp-map-row"><label>' + esc(f.label) + '</label>' +
      '<select data-aimp-field="' + f.key + '">' + opts(aimpState.mapping[f.key]) + '</select></div>').join('');
}
function aimpPreviewHtml(r) {
  const isAcc = aimpState.kind === 'account';
  const cols = isAcc
    ? [['platform', '平台'], ['username', '用户名'], ['accountType', '类型'], ['project', '项目'], ['status', '状态'], ['expireDate', '有效期'], ['asset', '关联设备']]
    : [['sn', '序列号'], ['model', '型号'], ['category', '类别'], ['brand', '品牌'], ['project', '项目'], ['stage', '阶段'], ['warrantyEnd', '维保到期'], ['location', '位置']];
  const actTag = a => a === 'add' ? 'tag-green' : a === 'update' ? 'tag-blue' : 'tag-gray';
  const actText = a => a === 'add' ? '新增' : a === 'update' ? '更新' : '跳过';
  const body = r.preview.slice(0, 5).map(rec =>
    '<tr><td><span class="tag ' + actTag(rec._act) + '">' + actText(rec._act) + '</span></td>' +
    cols.map(c => '<td title="' + esc(rec[c[0]] || '') + '">' + esc(tlClip(rec[c[0]] || '—', 16)) + '</td>').join('') +
    '<td title="' + esc(rec._target || '') + '">' + esc(tlClip(rec._target || '—', 16)) + '</td></tr>').join('');
  return '<table class="pimp-table"><thead><tr><th>动作</th>' +
    cols.map(c => '<th>' + c[1] + '</th>').join('') + '<th>匹配到</th></tr></thead><tbody>' +
    (body || '<tr><td colspan="' + (cols.length + 2) + '" class="muted">表头下面没有数据行</td></tr>') + '</tbody></table>';
}
function refreshAssetImport(remap) {
  if (!aimpState) return;
  if (remap) aimpState.mapping = AssetImport.guessMapping(aimpHeader(), aimpDefs());
  const mapBox = document.getElementById('aimpMapping');
  if (mapBox) mapBox.innerHTML = aimpMappingHtml();
  const headHint = document.getElementById('aimpHeadHint');
  if (headHint) {
    const texts = aimpHeader().map(x => AssetImport.cellText(x)).filter(Boolean);
    const hits = aimpDefs().filter(f => aimpState.mapping[f.key] !== '' && aimpState.mapping[f.key] != null).length;
    headHint.textContent = texts.length
      ? '表头读到 ' + texts.length + ' 列，自动对上 ' + hits + ' 项（不对就改列，或调上面的行号）'
      : '这一行没读到文字，试试把「表头在第几行」调大';
  }
  const r = aimpResult();
  const pv = document.getElementById('aimpPreview');
  if (pv) pv.innerHTML = aimpPreviewHtml(r);
  const stat = document.getElementById('aimpStat');
  const keyOk = aimpKeyOk();
  if (stat) stat.innerHTML = !keyOk
    ? '<span class="text-red">' + (aimpState.kind === 'account'
      ? '「平台」和「用户名」都要选（按用户名去重时只需用户名）'
      : '「序列号 SN」或「资产编号」至少选一列，才能判断重复') + '</span>'
    : '将新增 <b>' + r.added + '</b> 条 · 更新已有 <b>' + r.updated + '</b> 条' +
      (r.invalid ? ' · 缺唯一键 <b>' + r.invalid + '</b> 条' : '') +
      (r.unmatched ? ' · 项目未匹配 <b>' + r.unmatched + '</b> 条' : '') +
      (r.unmatchedAsset ? ' · 关联设备没对上 <b>' + r.unmatchedAsset + '</b> 条' : '') +
      ' · 空行 ' + r.blank + ' 条' +
      (r.duplicates.length ? '<div class="pimp-dups">将更新：' + esc(r.duplicates.join('、')) + '</div>' : '');
  const btn = document.getElementById('aimpConfirm');
  if (btn) btn.disabled = !keyOk || (!r.added && !r.updated);
}
function openAssetImportModal() {
  const s = aimpState;
  if (!s) return;
  const isAcc = s.kind === 'account';
  const sheetOpts = s.sheets.map((sh, i) =>
    '<option value="' + i + '"' + (i === s.sheetIndex ? ' selected' : '') + '>' +
      esc(sh.name) + '（' + sh.rows.length + ' 行）' + (i === s.activeSheet ? ' · 打开时选中' : '') + '</option>').join('');
  const dupPairs = isAcc
    ? [['platformUser', '平台 + 用户名（推荐）'], ['user', '仅用户名（跨项目）'], ['project', '项目 + 平台 + 用户名']]
    : [['sn', '序列号 SN（推荐）'], ['assetNo', '资产编号'], ['both', 'SN 与资产编号都相同']];
  const dupOpts = dupPairs.map(p =>
    '<label class="period-pick"><input type="radio" name="aimpDup" value="' + p[0] + '"' +
      (s.dupBy === p[0] ? ' checked' : '') + '><span>' + esc(p[1]) + '</span></label>').join('');
  const html = modalHead(isAcc ? '从 Excel 增量导入账号信息' : '从 Excel 增量导入硬件设备',
      esc(s.fileName) + ' · 可直接拿导出的表格改完回导：已存在就更新（只覆盖填了值的列），不存在就新增') +
    '<form id="formAssetImport"><div class="modal-body">' +
      '<div class="form-grid">' +
        '<div class="field"><label>工作表</label><select id="aimpSheet">' + sheetOpts + '</select></div>' +
        '<div class="field"><label>表头在第几行</label><input type="number" id="aimpHeader" min="1" max="50" value="' + (s.headerRow + 1) + '">' +
          '<div class="field-hint">前面有标题行时填实际行号</div></div>' +
      '</div>' +
      '<div class="sub-head">列映射 <span class="section-desc" id="aimpHeadHint">已按表头名称猜了一遍，不对就改</span></div>' +
      '<div id="aimpMapping" class="pimp-map"></div>' +
      '<div class="sub-head">重复判定 <span class="section-desc">与现有 ' +
        ((isAcc ? DATA.accounts : DATA.assets).length) + ' 条一起比对，命中即更新</span></div>' +
      '<div class="period-picks">' + dupOpts + '</div>' +
      '<div class="sub-head">预览 <span class="section-desc">前 5 行</span></div>' +
      '<div class="pimp-preview" id="aimpPreview"></div>' +
      '<div class="pimp-stat" id="aimpStat"></div>' +
      '<div class="field-hint">' + (isAcc
        ? '平台 + 用户名是账号的唯一标识；密码列按当前凭据加密设置处理。关联设备、加密标记等内部字段不会被覆盖。'
        : '设备的 id、关联、阶段履历与 License 不会被覆盖；未匹配到项目的设备会留空，可稍后手工关联。') + '</div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn btn-primary" id="aimpConfirm" data-action="aimp-confirm">' + icon('check') + '确认导入</button>',
      '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>') +
    '</form>';
  openModal(html, true);
  const m = document.getElementById('modal');
  if (aimpChangeHandler) m.removeEventListener('change', aimpChangeHandler);
  aimpChangeHandler = e => {
    const t = e.target;
    if (!aimpState) return;
    if (t.id === 'aimpSheet') {
      aimpState.sheetIndex = Number(t.value) || 0;
      aimpState.headerRow = 0;
      refreshAssetImport(true);
    } else if (t.id === 'aimpHeader') {
      aimpState.headerRow = Math.max(0, Math.min(49, (Number(t.value) || 1) - 1));
      refreshAssetImport(true);
    } else if (t.dataset && t.dataset.aimpField) {
      aimpState.mapping[t.dataset.aimpField] = t.value === '' ? '' : Number(t.value);
      refreshAssetImport(false);
    } else if (t.name === 'aimpDup') {
      aimpState.dupBy = t.value;
      refreshAssetImport(false);
    }
  };
  m.addEventListener('change', aimpChangeHandler);
  refreshAssetImport(false);
}
async function confirmAssetImport() {
  if (!aimpState) return;
  if (!aimpKeyOk()) {
    toast(aimpState.kind === 'account' ? '先选「平台」和「用户名」列' : '先选「序列号 SN」或「资产编号」列', 'warn');
    return;
  }
  const s = aimpState, isAcc = s.kind === 'account';
  const r = aimpResult();
  if (!r.added && !r.updated) { toast('没有可导入的数据', 'warn'); return; }
  const idFn = () => uid();
  const enc = isAcc && credVaultOn() && !credLocked() && cred.key;
  if (isAcc) {
    for (const a of r.accounts) {
      a.id = idFn();
      if (a.credential && enc) { a.credential = await CredVault.encrypt(cred.key, a.credential); a.credEnc = 1; }
    }
    for (const u of r.updates) {
      if (u.patch.credential && enc) {
        u.patch.credential = await CredVault.encrypt(cred.key, u.patch.credential);
        u.patch.credEnc = 1;
      }
      const old = DATA.accounts.find(x => x.id === u.id);
      if (old) Object.assign(old, u.patch);
    }
    DATA.accounts = DATA.accounts.concat(r.accounts);
    logEvent('account', '从 Excel 增量导入账号：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条（' + s.fileName + '）',
      r.accounts.slice(0, 3).map(a => ({ type: 'account', id: a.id })),
      r.accounts.length ? { type: 'account', id: r.accounts[0].id } : null);
  } else {
    for (const a of r.assets) a.id = idFn();
    for (const u of r.updates) {
      const old = DATA.assets.find(x => x.id === u.id);
      if (old) Object.assign(old, u.patch);
    }
    DATA.assets = DATA.assets.concat(r.assets);
    logEvent('asset', '从 Excel 增量导入设备：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条（' + s.fileName + '）',
      r.assets.slice(0, 3).map(a => ({ type: 'asset', id: a.id })),
      r.assets.length ? { type: 'asset', id: r.assets[0].id } : null);
  }
  save(); render(); closeModal();
  toast('已导入：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条' +
    (r.invalid ? '，跳过 ' + r.invalid + ' 条缺唯一键' : '') +
    (r.unmatched ? '，' + r.unmatched + ' 条项目未匹配' : '') +
    (isAcc && credVaultOn() && credLocked() ? '；凭据以明文导入，解锁后可到数据管理加密' : ''));
  aimpState = null;
}

/* ============ 人员选择控件交互 ============ */
function updatePersonPickerCount(picker) {
  const el = picker.querySelector('[data-person-count]');
  if (el) el.textContent = '已选 ' + picker.querySelectorAll('input[name="staffIds"]:checked').length + ' 人';
}
/* 人员下拉：输入即筛（只切 display，不重绘，中文输入法不受影响） */
function filterPersonChips(input) {
  const picker = input && input.closest('[data-person-picker]');
  if (!picker) return;
  const menu = picker.querySelector('[data-person-menu]');
  if (!menu) return;
  menu.hidden = false;
  const q = String(input.value || '').trim().toLowerCase();
  let hit = 0;
  menu.querySelectorAll('[data-person-row]').forEach(row => {
    const on = !q || (row.dataset.search || '').indexOf(q) >= 0;
    row.hidden = !on;
    if (on) hit++;
  });
  const empty = menu.querySelector('.combo-empty');
  if (empty) empty.hidden = hit > 0;
}
function openPersonMenu(picker, open) {
  const menu = picker && picker.querySelector('[data-person-menu]');
  if (!menu) return;
  menu.hidden = !open;
  if (open) placeComboMenu(picker, menu);
}
/* 在任何表单里就地新增人员，不打断当前编辑 */
function quickAddPerson(btn) {
  const mode = btn.dataset.mode || 'single';
  const box = btn.closest('[data-person-field]');
  const input = box ? box.querySelector('[data-person-quick-name]') : null;
  const name = input ? String(input.value).trim() : '';
  if (!name) { toast('请先输入人员姓名'); if (input) input.focus(); return; }
  if (DATA.people.some(p => p.name === name)) { toast('人员「' + name + '」已在档案中'); return; }
  const p = makePerson({ name, type: 'internal', status: 'active', note: '在表单中快速新增，可到人员档案补充信息' });
  DATA.people.push(p); save();
  document.querySelectorAll('select[data-person-select]').forEach(sel => {
    if (sel.querySelector('option[value="' + p.id + '"]')) return;
    sel.insertAdjacentHTML('beforeend', '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>');
  });
  if (mode === 'single' && box) {
    const sel = box.querySelector('select[data-person-select]');
    if (sel) { sel.value = p.id; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    const quick = box.querySelector('.person-quick');
    if (quick) quick.hidden = true;
  }
  if (input) input.value = '';
  const picker = document.querySelector('[data-person-picker]');
  if (picker) {
    const menu = picker.querySelector('[data-person-menu]');
    if (menu) {
      const empty = menu.querySelector('.combo-empty');
      if (empty) empty.remove();
      const foot = menu.querySelector('.mpick-foot');
      const row = staffRowHtml(p, false, false);
      if (foot) foot.insertAdjacentHTML('beforebegin', row);
      else menu.insertAdjacentHTML('beforeend', row);
    }
    if (mode === 'staff') mpickToggle(picker, p.id, true);
  }
  toast('已加入人员档案：' + name);
}

/* ============ 事件 ============ */
function bindEvents() {
  document.addEventListener('click', async e => {
    // 列显示下拉：点外面收起；点在面板里（含复选框 / 全部显示）保持展开
    if (!(e.target.closest && e.target.closest('.wk-col-pick'))) {
      document.querySelectorAll('.wk-col-pick[open]').forEach(d => d.removeAttribute('open'));
    }
    /* 更多操作：点了菜单里的某项就立刻收起（action 由下面的 switch 继续处理） */
    if (e.target.closest && e.target.closest('.asset-more-menu [data-action]')) {
      const dd = e.target.closest('.asset-more-menu');
      if (dd) dd.removeAttribute('open');
    }
    /* 行内⋯菜单：点里面的项、点外面、点别的行都收起；点自己那个按钮交给 switch 去切换 */
    if (rowMoreEl && e.target.closest &&
        !e.target.closest('.row-more-menu') && !e.target.closest('[data-action="row-more"]')) {
      closeRowMore();
    }
    /* 地址联想：点到框外面就收起（点候选行走下面的 action，不会误收） */
    if (addrSug.input && e.target.closest && !e.target.closest('.addr-cell')) addrSugClose(addrSug.input);
    /* 搜索选择控件（项目 / 人员）：点外面收起；点在下拉里按结果走 */
    if (e.target.closest) {
      const combo = e.target.closest('.combo-pick');
      document.querySelectorAll('.combo-pick').forEach(box => {
        if (box === combo) return;
        const menu = box.querySelector('[data-proj-menu],[data-person-menu]');
        if (menu && !menu.hidden) {
          if (box.hasAttribute('data-proj-picker')) closeProjMenu(box);
          else openPersonMenu(box, false);
        }
      });
      /* 项目选择器不再有「设为默认项目」星标：新建安排一律留空，项目由人自己选 */
      const projOpt = e.target.closest('[data-proj-pick]');
      if (projOpt) { pickProject(projOpt.closest('[data-proj-picker]'), projOpt.dataset.projPick); return; }
      const star = e.target.closest('[data-person-default]');
      if (star) {                       // ☆ 设为默认人员：再点一次取消
        const id = star.dataset.personDefault;
        const on = defaultStaffId() === id;
        setDefaultStaff(on ? '' : id);
        const picker = star.closest('[data-person-picker]');
        if (picker) {
          picker.querySelectorAll('[data-person-default]').forEach(x => {
            const cur = x.dataset.personDefault === defaultStaffId();
            x.classList.toggle('is-on', cur);
            x.textContent = cur ? '★' : '☆';
            x.title = cur ? '当前默认人员（不选人时自动带出），点击取消' : '设为默认人员：新建安排时不选人就用这位';
          });
          mpickSync(picker);
        }
        toast(on ? '已取消默认人员' : '已设为默认：新建安排不选人时自动带出 ' + personName(id));
        return;
      }
      const rm = e.target.closest('[data-person-remove]');
      if (rm) {
        const picker = rm.closest('[data-person-picker]');
        if (picker) mpickToggle(picker, rm.dataset.personRemove, false);
        return;
      }
      const row = e.target.closest('[data-person-row]');
      if (row) {
        const picker = row.closest('[data-person-picker]');
        if (picker) mpickToggle(picker, row.dataset.personRow, !mpickHas(picker, row.dataset.personRow));
        return;
      }
      const pInput = e.target.closest('[data-proj-search]');
      if (pInput) openProjMenu(pInput.closest('[data-proj-picker]'), true);
      const sInput = e.target.closest('[data-person-search]');
      if (sInput) openPersonMenu(sInput.closest('[data-person-picker]'), true);
    }
    const nav = e.target.closest('.nav-item');
    if (nav) {
      state.view = nav.dataset.view;
      // 从左侧导航重新进入「项目档案」时回到表格总览，避免停在上次打开的详情里、看起来像内容没刷新
      if (state.view === 'projects') state.projectView = 'table';
      render(); return;
    }
    // 续期弹窗的快捷顺延：按自然月加，月末自动收敛（1/31 +1 月 → 2/28）
    const quick = e.target.closest('[data-renew-quick]');
    if (quick) {
      const f = document.getElementById('formRenew');
      const input = f && f.querySelector('input[name="date"]');
      if (input) {
        const m = parseInt(quick.dataset.renewQuick, 10) || 0;
        // 以输入框当前值为基准，连点可以累加；若为空才退回原到期日
        const t = renewTargetOf(f.dataset.renewKey);
        const cur = input.value || (t && t.cur) || todayKey();
        // 已经过期的从今天重新起算，没到期的在原日期上顺延
        const base = cur > todayKey() ? cur : todayKey();
        const d = fromKey(base);
        const last = new Date(d.getFullYear(), d.getMonth() + m + 1, 0).getDate();
        const next = new Date(d.getFullYear(), d.getMonth() + m, Math.min(d.getDate(), last));
        input.value = toKey(next);
      }
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const id = el.dataset.id;
    /* 点了行内⋯菜单里的项：菜单立刻收起；el / id 已经取到，后面的动作照常执行 */
    if (el.closest('.row-more-menu')) closeRowMore();

    switch (a) {
      case 'confirm-ok': settleConfirm(true); break;
      case 'confirm-cancel': settleConfirm(false); break;
      case 'confirm-third': settleConfirm(confirmThirdValue == null ? 'third' : confirmThirdValue); break;
      case 'toggle-log-form': {
        /* 详情里的跟进填写栏默认收起，点标题右侧的按钮才展开 / 收起 */
        const f = document.getElementById('formLogUpdate');
        if (!f) break;
        f.hidden = !f.hidden;
        el.innerHTML = icon(f.hidden ? 'plus' : 'x') + (f.hidden ? '展开填写栏' : '收起填写栏');
        if (!f.hidden) {
          const first = f.querySelector('textarea[name="text"]');
          if (first) first.focus();
        }
        break;
      }
      case 'list-pick': {
        /* 手填框的候选箭头：优先原生 showPicker 展开 datalist，老浏览器退回聚焦后手输 */
        const wrap = el.closest('.list-input');
        const inp = wrap && wrap.querySelector('input[list]');
        if (inp) {
          if (typeof inp.showPicker === 'function') {
            try { inp.showPicker(); } catch (e) { inp.focus(); }
          } else inp.focus();
        }
        break;
      }
      // 用户主动关：改过内容会先问一句（避免误点遮罩把写的字全丢掉）
      case 'close-modal': await requestCloseModal({ outside: el.classList.contains('modal-backdrop') }); break;
      case 'draft-drop': {
        const mm = document.getElementById('modal');
        draftDrop(modalDraftKey(mm));
        const bar = mm.querySelector('.draft-bar');
        if (bar) bar.remove();
        toast('草稿已清掉，当前内容不变');
        break;
      }
      case 'modal-max': {
        const mm = document.getElementById('modal');
        const on = mm.classList.toggle('modal-max');
        el.innerHTML = icon(on ? 'shrink' : 'expand');
        el.title = on ? '还原弹窗（Alt+Z）' : '放大弹窗（Alt+Z）';
        break;
      }
      case 'new-person': openPersonModal(); break;
      case 'set-me': {
        const p = personById(id);
        if (!p) break;
        const on = meId() === id;
        setMe(on ? '' : id);
        render();
        toast(on ? '已取消「我」，首页恢复显示全部项目' : '已设「' + p.name + '」为我：首页项目只看你当项目经理的');
        break;
      }
      case 'edit-person': openPersonModal(id); break;
      case 'delete-person': {
        const p = personById(id);
        if (!p) break;
        const n = personRefCount(id);
        if (!await askConfirm('确定删除人员「' + p.name + '」吗？' +
          (n ? '\n该人员已被 ' + n + ' 处记录引用；删除后历史记录仍保留姓名，但需重新选择人员。' : ''))) break;
        DATA.people = DATA.people.filter(x => x.id !== id);
        if (meId() === id) setMe('');
        closeModal(); commit('人员已从档案移除，历史姓名保留');
        break;
      }
      case 'export-people-csv': exportPeopleCsv(); break;
      case 'person-type': state.personType = el.dataset.value; render(); break;
      case 'open-person-projects': openPersonProjectsModal(id); break;
      case 'toggle-person-quick': {
        const box = el.closest('[data-person-field]');
        const quick = box ? box.querySelector('.person-quick') : null;
        if (quick) { quick.hidden = !quick.hidden; if (!quick.hidden) { const i = quick.querySelector('input'); if (i) i.focus(); } }
        break;
      }
      case 'person-add-full':
        openPersonModal(null, { above: true, defaultType: el.dataset.defaultType || 'internal',
          returnField: el.dataset.returnField || '' });
        break;
      case 'quick-add-person': quickAddPerson(el); break;
      case 'open-entity': openEntity(el.dataset.type, el.dataset.id); break;
      case 'open-leftover-plan': {
        const lp = (DATA.plans || []).find(x => x.id === el.dataset.id);
        if (!lp) { toast('这条工作安排已不存在'); break; }
        /* 从工作反馈窗点进来时叠一层，关掉只读详情还回到反馈窗，草稿不丢 */
        const stacked = !!document.querySelector('#modal .pf-body[data-pf]');
        openPlanReadOnly(lp.id, 'log-leftover', { above: stacked });
        break;
      }
      case 'lic-preview': licPreview(el.dataset.lic); break;
      case 'att-preview': attPreview(id); break;
      case 'att-download': attDownload(id); break;
      case 'att-delete': attDelete(id); break;
      case 'att-all': openAttachModal(el.dataset.attType || 'project', el.dataset.attId || ''); break;
      case 'project-timeline': openProjectTimeline(el.dataset.id || state.selectedProjectId); break;
      case 'knowledge-open': openKnowledgeModal(id); break;
      case 'knowledge-edit': openKnowledgeForm(id || null, null, !document.getElementById('modalLayer').hidden); break;
      case 'knowledge-delete': knowledgeDelete(id); break;
      case 'knowledge-cat': state.knowledgeCat = el.dataset.value || 'all'; render(); break;
      case 'log-to-knowledge': openKnowledgeFromLog(id); break;
      case 'log-to-ticket': openTicketFromLog(id); break;
      case 'timeline-export': exportTimelineCsv(el.dataset.id); break;
      case 'project-plan-export': exportProjectPlanProgress(el.dataset.id); break;
      case 'goto-plan-progress': {
        const ppid = el.dataset.id || state.selectedProjectId;
        closeModal();
        state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ppid; state.projectKeyword = '';
        render();
        const card = document.getElementById('projectProgressCard');
        if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
        break;
      }
      case 'timeline-filter': {
        state.timelineFilter = el.dataset.value || 'all';
        const tlp = document.querySelector('[data-tl-project]');
        const f = document.getElementById('tlFilter');
        const full = document.getElementById('tlFull');
        if (f) f.innerHTML = tlFilterHtml();
        if (full) full.innerHTML = timelineListHtml(tlp ? tlp.dataset.tlProject : state.selectedProjectId, 0);
        break;
      }
      case 'lic-detail': openLicDetail(el.dataset.id || '', el.dataset.lic); break;
      case 'lic-route': attachPendingTo(el.dataset.id || ''); break;
      case 'lic-reject-dismiss': licRejects = []; licRefreshUi(); break;
      case 'new-project-for-customer':
        openProjectForCustomer(el.dataset.customer || '', el.dataset.asset || '', el.dataset.form === '1');
        break;
      /* 同客户多个项目：点候选就选中，并把下拉标成「人工选过」，后面补传证书不再改它 */
      case 'lic-pick-project': {
        const sel = document.querySelector('#formAsset [name="projectId"]');
        const proj = projectById(el.dataset.id || '');
        if (sel && proj) {
          if (!sel.querySelector('option[value="' + proj.id + '"]')) licAllProjects(sel);
          sel.value = proj.id;
          sel.dataset.touched = '1';
          sel.classList.add('field-filled');
          uiSyncAll();
          svcFillFromProject(sel);
          custRefreshHint();
          const box = document.getElementById('licCustomerHint');
          if (box) {
            box.innerHTML = '<span class="lca-ok">' + icon('check') +
              '已选中项目「' + esc(proj.name) + '」，点「保存设备」即可归档</span>';
          }
        }
        break;
      }
      case 'lic-all-projects': {
        const sel2 = document.querySelector('#formAsset [name="projectId"]');
        if (sel2) {
          licAllProjects(sel2);
          svcRefreshHint();
          custRefreshHint();
          const box = document.getElementById('licCustomerHint');
          if (box) box.innerHTML = '<span class="lca-plain">已改为从全部项目里选；证书客户与所选项目的客户名不一致时会提示。</span>';
        }
        break;
      }
      case 'svc-apply-project': svcApplyProjectToForm(); break;
      case 'svc-update-project': await svcUpdateProject(el.dataset.id ? assetById(el.dataset.id) : null); break;
      case 'cust-update-project': await custUpdateProject(el.dataset.id ? assetById(el.dataset.id) : null); break;
      case 'lic-apply-expire': licApplyExpire(el.dataset.id || '', el.dataset.lic); break;
      case 'lic-download': licDownload(el.dataset.lic); break;
      case 'lic-delete': licDelete(el.dataset.id || '', el.dataset.lic); break;
      case 'global-search': openSearchModal(); break;
      case 'goto':
        state.view = el.dataset.view;
        // 进入「项目档案」：带具体项目就展开其详情，否则回到表格总览（含从左侧导航/概览卡片跳入）
        if (state.view === 'projects') state.projectView = el.dataset.selectProject ? 'detail' : 'table';
        if (el.dataset.filter) {
          state.issueFilter = el.dataset.filter;
          if (state.view === 'ops') state.opsTab = 'list';
        }
        if (el.dataset.tab) state.issueTab = el.dataset.tab === 'memo' ? 'memo' : 'todo';
        if (el.dataset.opsTab) {
          state.opsTab = ['list', 'tickets', 'archive'].indexOf(el.dataset.opsTab) >= 0 ? el.dataset.opsTab : 'board';
        }
        if (el.dataset.itemProject) {
          state.itemProject = el.dataset.itemProject;
        }
        if (el.dataset.issueProject) {
          state.issueProject = el.dataset.issueProject;
          state.issueKeyword = ''; state.issueStaleOnly = false;
        }
        if (el.dataset.issueStale) { state.issueStaleOnly = true; state.issueKeyword = ''; }
        if (el.dataset.assetTab) {
          state.assetTab = el.dataset.assetTab; state.assetStatus = 'all'; state.assetKeyword = '';
          state.assetCustomer = 'all';
        }
        if (el.dataset.project) {
          state.assetProject = el.dataset.project;
          // 指定了具体子页（例如到期与续期）时不要强行跳回硬件设备
          if (!el.dataset.assetTab) state.assetTab = 'assets';
          state.assetStatus = 'all'; state.assetKeyword = '';
        }
        if (el.dataset.selectProject) { state.selectedProjectId = el.dataset.selectProject; state.projectKeyword = ''; }
        if (el.dataset.opsProject) {
          state.opsProject = el.dataset.opsProject;
          state.opsStatus = 'all'; state.opsType = 'all'; state.opsKeyword = '';
        }
        if (el.dataset.reviewDate) { state.reviewScope = 'day'; state.reviewDate = el.dataset.reviewDate; state.reviewFilter = 'all'; }
        if (el.dataset.reviewScope) state.reviewScope = el.dataset.reviewScope;
        if (el.dataset.reviewDim) state.reviewDim = el.dataset.reviewDim;
        if (el.dataset.settleMonth) state.settleMonth = el.dataset.settleMonth;
        if (el.dataset.leaveMonth) {
          state.leaveMonth = /^\d{4}-\d{2}$/.test(el.dataset.leaveMonth) ? el.dataset.leaveMonth : todayKey().slice(0, 7);
          state.leaveKeyword = ''; state.leaveType = 'all';
        } else if (state.view === 'leave') {
          /* 从「工作安排」右上角点进来：默认看当月，别停在上次翻到的月份 */
          state.leaveMonth = todayKey().slice(0, 7);
          state.leaveKeyword = ''; state.leaveType = 'all';
        }
        if (el.dataset.archiveProject) {
          state.opsTab = 'archive'; state.archiveProject = el.dataset.archiveProject;
          state.archiveYear = 'all'; state.archiveKeyword = '';
        }
        closeModal();
        render();
        break;
      case 'week-prev': state.weekStart = addDays(state.weekStart, -7); render(); break;
      case 'week-next': state.weekStart = addDays(state.weekStart, 7); render(); break;
      case 'week-today': state.weekStart = mondayOf(new Date()); render(); break;
      /* 行内「更多」：菜单挂在 body 上做定位，按钮再点一次即收起（见 openRowMore） */
      case 'row-more':
        /* 详情标题栏那枚⋯只列底部没有的动作，避免两处重复 */
        openRowMore(el, el.dataset.more === 'extra' ? { skip: MODAL_FOOT_ACTS } : null);
        break;
      case 'week-view': state.weekView = el.dataset.value === 'calendar' ? 'calendar' : 'table'; render(); break;
      case 'plan-cols-reset': resetPlanCols('default'); break;
      case 'plan-cols-all': resetPlanCols('all'); break;
      case 'plan-range': {
        const v = el.dataset.value;
        state.planRange = (v === 'month' || v === 'year') ? v : 'week';
        if (state.planRange === 'month') state.monthStart = monthStartOf(mondayOf(new Date()));
        if (state.planRange === 'year') state.planYear = new Date().getFullYear();
        render();
        break;
      }
      case 'range-prev':
        if (state.planRange === 'week') state.weekStart = addDays(state.weekStart, -7);
        else if (state.planRange === 'month') state.monthStart = new Date(state.monthStart.getFullYear(), state.monthStart.getMonth() - 1, 1);
        else state.planYear -= 1;
        render();
        break;
      case 'range-next':
        if (state.planRange === 'week') state.weekStart = addDays(state.weekStart, 7);
        else if (state.planRange === 'month') state.monthStart = new Date(state.monthStart.getFullYear(), state.monthStart.getMonth() + 1, 1);
        else state.planYear += 1;
        render();
        break;
      case 'range-today':
        state.weekStart = mondayOf(new Date());
        state.monthStart = monthStartOf(new Date());
        state.planYear = new Date().getFullYear();
        render();
        break;
      case 'open-month': {
        const m = parseInt(el.dataset.month, 10) - 1;
        state.planRange = 'month';
        state.monthStart = new Date(state.planYear, m, 1);
        render();
        break;
      }
      case 'open-review': {
        const m = parseInt(el.dataset.month, 10) - 1;
        state.reviewScope = 'month';
        state.reviewDate = toKey(new Date(state.planYear, m, 1));
        state.reviewFilter = 'all';
        state.view = 'review';
        render();
        break;
      }
      case 'issue-tab': state.issueTab = el.dataset.value === 'memo' ? 'memo' : 'todo'; render(); break;
      case 'ops-tab': state.opsTab = ['list', 'tickets', 'archive'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'board'; render(); break;
      case 'todo-filter': state.todoFilter = ['done', 'all'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'open'; render(); break;
      case 'todo-view': state.todoView = el.dataset.value === 'board' ? 'board' : 'list'; render(); break;
      case 'issue-stale': state.issueStaleOnly = !state.issueStaleOnly; render(); break;
      case 'issue-status': {
        const l = DATA.logs.find(x => x.id === id);
        if (!l) break;
        if (moveLogStatus(l, el.dataset.status)) commit('已移到「' + LOG_STATUS[el.dataset.status].label + '」');
        break;
      }
      case 'gap-add': {
        const d = el.dataset.date;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) openPlanModal(null, d);
        break;
      }
      case 'quick-capture': openCaptureModal(el.dataset.date || '', el.dataset.kind || ''); break;
      case 'schedule-log': openScheduleModal(id); break;
      /* 工作安排右侧待办栏 */
      case 'todo-side-toggle': setTodoSide(!todoSideOpen()); break;
      case 'todo-side-tab': setTodoSideTab(el.dataset.tab || 'todo'); break;
      case 'resource-new': openResourceForm(''); break;
      case 'res-edit': openResourceForm(id); break;
      case 'res-open': openResourcePreview(resourceById(id)); break;
      case 'res-del': {
        const rr = resourceById(id);
        if (!rr) break;
        askConfirm('删除资源「' + rr.title + '」？\n' +
          (rr.kind === 'image' ? '只从清单里移除，原图仍留在本机 / 服务端存储里，之后可以用完整备份找回。' : '删除后无法恢复。'))
          .then(ok => {
            if (!ok) return;
            DATA.resources = (DATA.resources || []).filter(x => x.id !== id);
            save(); render();
            toast('已删除：' + rr.title);
          });
        break;
      }
      case 'res-pin': {
        const rp = resourceById(id);
        if (!rp) break;
        rp.pinned = !rp.pinned;
        rp.updatedAt = Date.now();
        save(); render();
        toast(rp.pinned ? '已置顶：' + rp.title : '已取消置顶：' + rp.title);
        break;
      }
      case 'res-copy': {
        const rc = resourceById(id);
        if (!rc) break;
        const text = rc.kind === 'note' ? String(rc.body || '') : resHref(rc.url);
        if (!text) { toast('这条资源还没有可复制的内容', 'warn'); break; }
        copyText(text, rc.kind === 'note' ? '内容已复制' : '链接已复制', () => resUseUp(rc));
        break;
      }
      case 'res-download': resDownload(resourceById(id)); break;
      case 'res-kind': {
        state.resKind = el.dataset.value || 'all';
        /* 换了类型后，原分组若在该类型下没有资源（含未分组），退回全部分组，别停在空结果上 */
        if (state.resGroup !== 'all') {
          const groups = resGroupList(state.resKind);
          const noneN = (DATA.resources || []).some(r =>
            (state.resKind === 'all' || r.kind === state.resKind) && !String(r.group || '').trim());
          const ok = state.resGroup === '__none' ? noneN : groups.indexOf(state.resGroup) >= 0;
          if (!ok) state.resGroup = 'all';
        }
        render(); break;
      }
      case 'res-group': state.resGroup = el.dataset.value || 'all'; render(); break;
      case 'res-form-kind': resFormSyncKind(el.closest('form'), el.dataset.kind); break;
      case 'todo-side-done': {
        const tl = DATA.logs.find(x => x.id === id);
        if (!tl) break;
        const sideTop = (document.querySelector('.ts-body') || {}).scrollTop || 0;   // 勾完别把列表弹回顶部
        moveLogStatus(tl, 'resolved');        // 走统一状态入口，跟进流水里会留下这条完成记录
        save(); render();
        const box = document.querySelector('.ts-body');
        if (box) box.scrollTop = sideTop;
        toast('已完成：' + tl.title);
        break;
      }
      case 'convert-kind': convertLogKind(id, el.dataset.kind); break;
      case 'review-plan': openReviewModal(id); break;
      case 'review-row-all-yes': {
        /* 三项全初始 = 还没开始核对：一键把派单 / 打卡 / 工时 全设为「已」，
         * 补上本时段预估工时、自动复核确认并锁定。同段共用一格工时，结论一起对齐。 */
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        if (isConfirmed(p)) { toast('这条已经确认过了'); break; }
        if (slotReviewLocked(p)) { toast(HOURS_LOCK_TIP); break; }
        if (!reviewInitial(p)) {
          toast('这条已开始核对，请逐项处理；仍有未满足项需手动确认并二次确认处置情况');
          render(); break;
        }
        const inModal = !!el.closest('.modal');
        const peers = slotPlans(p);
        const now = Date.now();
        p.dispatchRv = 'yes';
        p.dispatch = 'yes';
        p.checkin = 'yes';
        p.hoursRv = 'yes';
        p.reviewedAt = now;
        const hours = hoursFilled(p) ? slotHours(p) : hoursOf(p);
        if (!hoursFilled(p)) setSlotHours(p, hours);
        peers.forEach(syncHoursReview);       // 同段共用工时：别让别的行还挂着「未填写」
        clearConfirm(p);
        autoConfirm(p);                       // 三项已齐 → 自动签，随后三项锁定
        logEvent('review', '一键复核「' + p.title + '」' + fmtCN(p.date) + ' ' + PLAN_PERIOD[periodOf(p)].label +
          '：派单 / 打卡 / 工时 全设为已' + (hours ? '，补时段工时 ' + hours + ' 小时' : '') + '，自动确认',
          [{ type: 'plan', id: p.id }].concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []),
          { type: 'plan', id: p.id });
        if (inModal) closeModal();
        commit('已一键把派单 / 打卡 / 工时 设为「已」，补工时 ' + hours + ' 小时并自动复核确认' +
          (peers.length > 1 ? '（本时段 ' + peers.length + ' 条安排的工时结论已同步）' : ''));
        break;
      }
      case 'review-confirm': {
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        const inModal = !!el.closest('.modal');
        if (el.dataset.value === 'off') {
          if (!await askConfirm('撤销「' + p.title + '」的复核确认？\n\n撤销后派单 / 打卡 / 工时 才能重新修改；这条也会回到「未复核完」的提醒里。')) break;
          confirmPlan(p, false);
          if (inModal) closeModal();
          commit('已撤销复核确认');
          break;
        }
        if (isConfirmed(p)) { toast('这条已经确认过了'); break; }
        // 有未满足项：必须先二次确认「是否已处置」，不能一点就签
        if (!canConfirm(p) && !await askManualConfirm(p)) break;
        confirmPlan(p, true, canConfirm(p) ? 'auto' : 'manual');
        if (inModal) closeModal();
        commit(canConfirm(p) ? '已确认复核：' + p.title : '已手动确认（含未满足项）：' + p.title);
        break;
      }
      case 'review-confirm-group': {
        const g = settleGroupByKey(el.dataset.key, state.settleMonth);
        if (!g) { toast('这组工作已不存在'); break; }
        confirmPlans(g.plans, g.name || '未指定项目经理');
        break;
      }
      case 'review-confirm-bulk': {
        confirmPlans(reviewScopeList(), state.reviewDim === 'manager'
          ? settleMonthLabel(state.settleMonth) : reviewLabel());
        break;
      }
      case 'review-dim': state.reviewDim = el.dataset.value === 'manager' ? 'manager' : 'time'; state.reviewFilter = 'all'; render(); break;
      case 'review-scope': state.reviewScope = el.dataset.value; render(); break;
      case 'review-filter': state.reviewFilter = el.dataset.value; render(); break;
      case 'review-prev': state.reviewDate = stepReviewDate(-1); render(); break;
      case 'review-next': state.reviewDate = stepReviewDate(1); render(); break;
      case 'review-today': state.reviewDate = todayKey(); render(); break;
      case 'review-pick': {
        const key = el.dataset.key;
        const target = DATA.plans.find(x => x.id === el.dataset.id);
        if (reviewLocked(target)) { toast(REVIEW_LOCK_TIP); break; }
        const p = applyReview(el.dataset.id, key, el.dataset.value);
        if (!p) { toast(slotReviewLocked(target) ? HOURS_LOCK_TIP : REVIEW_LOCK_TIP); break; }
        save();
        render();
        // 弹窗里的三项结论会互相影响（标已填写会补工时、三项齐了会自动确认），整块重画最稳
        openReviewModal(p.id);
        toast('已记录' + (REVIEW_ITEMS.find(x => x.key === key) || {}).label + '：' + rvLabel(key, reviewStateOf(p, key)) +
          (isConfirmed(p) ? '，三项已齐，已自动确认' : ''));
        break;
      }
      case 'review-all-yes': {
        /* 一键确认：当前范围里没签字、且所在时段没被锁的行，三项一次全设为「已」。
         * 工时空缺按时段预估补一份（同段多条共用），三项齐后自动签字并锁定。 */
        const scoped = reviewScopeList();
        const lockedN = scoped.filter(p => reviewLocked(p) || slotReviewLocked(p)).length;
        const list = scoped.filter(p => !reviewLocked(p) && !slotReviewLocked(p));
        if (!list.length) {
          toast(lockedN ? '这 ' + lockedN + ' 条已复核确认（或同段已锁定），请先撤销复核确认'
            : '当前范围没有可确认的安排');
          break;
        }
        const slotSeen = {};
        let slotsN = 0, sum = 0;
        list.forEach(p => {
          if (hoursFilled(p)) return;
          const k = slotKey(p);
          if (slotSeen[k]) return;
          slotSeen[k] = 1; slotsN += 1; sum += hoursOf(p);
        });
        const scopeLabel = state.reviewDim === 'manager' ? settleMonthLabel(state.settleMonth) : reviewLabel();
        if (!await askConfirm(
          '把「' + scopeLabel + '」范围内 ' + list.length + ' 条安排的 派单 / 打卡 / 工时 一键全部设为「已」？\n' +
          '· 未填工时的 ' + slotsN + ' 个时段按预估补 ' + sum + ' 小时（同段多条只补一份）；\n' +
          '· 三项齐后系统自动复核确认，随后三项锁定，需先解除确认才能再改；\n' +
          '· 已确认 / 同段已锁定的 ' + lockedN + ' 条本次跳过。',
          { title: '一键确认 · 三项全设为「已」', okText: '全部设为「已」并确认', cancelText: '先不处理', danger: false })) break;
        const now = Date.now();
        list.forEach(p => {
          p.dispatchRv = 'yes';
          p.dispatch = 'yes';               // 老字段同步一份：导出与历史数据都读它
          p.checkin = 'yes';
          p.hoursRv = 'yes';
          p.reviewedAt = now;
          if (!hoursFilled(p)) setSlotHours(p, hoursOf(p));
          clearConfirm(p);                  // 结论全变了，旧签字一律作废，下面统一重签
        });
        const signed = autoConfirmSweep(list);
        logEvent('review', '一键确认复核 ' + list.length + ' 条（派单 / 打卡 / 工时 全设为已）' +
          (sum ? '，按时段补工时 ' + sum + ' 小时' : ''),
          list.map(p => ({ type: 'plan', id: p.id }))
            .concat(list[0] && list[0].projectId ? [{ type: 'project', id: list[0].projectId }] : []),
          list[0] ? { type: 'plan', id: list[0].id } : null);
        commit('已一键确认 ' + list.length + ' 条，补工时 ' + sum + ' 小时，' + signed + ' 条自动复核确认' +
          (lockedN ? '；' + lockedN + ' 条已锁定的已跳过' : ''));
        break;
      }
      case 'review-bulk': {
        // 一键补齐：打卡补成「已打卡」，未填工时按时段预估（派单不动）
        // 已复核确认的、以及同段有已确认安排的，一律跳过 —— 补齐会改掉签字时的结论
        const lockedN = reviewScopeList().filter(p => reviewLocked(p) || slotReviewLocked(p)).length;
        const list = reviewScopeList().filter(p => !reviewLocked(p) && !slotReviewLocked(p))
          .filter(p => reviewStateOf(p, 'checkin') !== 'yes' || !hoursFilled(p));
        if (!list.length) {
          toast(lockedN ? '这 ' + lockedN + ' 条已复核确认（或同段已锁定），请先撤销复核确认' : '当前范围的打卡与工时都已齐全');
          break;
        }
        // 补工时按时段算：同一时段只补一份
        const slotSeen = {};
        const sum = list.reduce((n, p) => {
          if (hoursFilled(p)) return n;
          const k = slotKey(p);
          if (slotSeen[k]) return n;
          slotSeen[k] = 1;
          return n + hoursOf(p);
        }, 0);
        if (!await askConfirm('把当前范围 ' + list.length + ' 条里没打卡的记为「已打卡」，未填工时按「上午 / 下午 / 晚上 4h、全天 8h」补 ' + sum + ' 小时？\n\n' +
          '「未打卡 / 待确认」都会记为「已打卡」；派单不会一并处理 —— 要三项全设为「已」请用「一键确认」，派单也可按项目经理成批申请。' +
          (lockedN ? '\n另有 ' + lockedN + ' 条已复核确认（或同段已锁定），本次跳过。' : ''))) break;
        const now = Date.now();
        list.forEach(p => {
          if (reviewStateOf(p, 'checkin') !== 'yes') p.checkin = 'yes';
          if (!hoursFilled(p)) setSlotHours(p, hoursOf(p));
          p.reviewedAt = now;
          clearConfirm(p);            // 补数据会改变结论，之前的签字作废，齐了再自动签
        });
        const signed = autoConfirmSweep(list);
        commit('已补齐 ' + list.length + ' 条，补工时 ' + sum + ' 小时' +
          (signed ? '，其中 ' + signed + ' 条三项已齐自动确认' : '') +
          (lockedN ? '；' + lockedN + ' 条已确认的已跳过' : ''));
        break;
      }
      case 'export-review-csv': exportReviewCsv(); break;
      case 'settle-prev': state.settleMonth = shiftMonth(state.settleMonth, -1); render(); break;
      case 'settle-next': state.settleMonth = shiftMonth(state.settleMonth, 1); render(); break;
      case 'settle-now': state.settleMonth = todayKey().slice(0, 7); render(); break;
      case 'settle-help': openSettleHelpModal(); break;
      /* 请假记录视图 */
      case 'leave-prev': state.leaveMonth = shiftMonth(state.leaveMonth, -1); render(); break;
      case 'leave-next': state.leaveMonth = shiftMonth(state.leaveMonth, 1); render(); break;
      case 'leave-now': state.leaveMonth = todayKey().slice(0, 7); render(); break;
      case 'leave-dim': state.leaveDim = el.dataset.value === 'list' ? 'list' : 'person'; render(); break;
      case 'leave-type': state.leaveType = el.dataset.value || 'all'; render(); break;
      case 'leave-person': {
        /* 从按人汇总跳明细：把这个人填进搜索框，正好能在明细里只看到他的记录 */
        state.leaveDim = 'list';
        state.leaveType = 'all';
        state.leaveKeyword = el.dataset.name || '';
        render();
        break;
      }
      case 'export-leave-csv': exportLeaveCsv(); break;
      case 'dispatch-modal': openDispatchModal(el.dataset.key, el.dataset.month, el.dataset.plan || ''); break;
      case 'dispatch-apply': applyDispatch(el.dataset.key, el.dataset.month || state.settleMonth, el.dataset.plan || ''); break;
      case 'batch-revoke': revokeBatch(el.dataset.id); break;
      case 'export-settle-group': exportSettlementCsv(el.dataset.key, el.dataset.month); break;
      case 'export-settle-csv': exportSettlementCsv(); break;
      case 'export-settle-current': exportSettlementCsv(null, todayKey().slice(0, 7)); break;
      case 'download-dispatch': downloadDispatchTxt(el.dataset.key, el.dataset.month); break;
      case 'copy-dispatch': {
        const month = el.dataset.month || state.settleMonth;
        const g = settleGroupByKey(el.dataset.key, month);
        if (!g) break;
        copyText(dispatchText(g, month), '复制成功', () => {
          // 复制过就留痕：次数 + 每次时间，按钮当场变绿，下次进来还是绿的
          const r = markCopied(month, g.key, g.managerId);
          save();
          render();                       // 背后列表里的「申请派单」按钮跟着变绿
          paintCopyBtns(month, g.key);    // 弹窗里这个按钮原地换样式，不重开弹窗
          toast('已复制第 ' + r.count + ' 次，可直接粘贴发给' + managerHonorific(g.name));
        });
        break;
      }
      case 'settle-fill-hours': {
        const g = settleGroupByKey(el.dataset.key, state.settleMonth);
        if (!g) break;
        // 工时按时段补：同一时段的多条安排只补一份，避免重复计
        const seenSlot = {};
        const target = [];
        let lockedSlots = 0;
        let noHourSlots = 0;
        g.plans.forEach(p => {
          if (hoursFilled(p)) return;
          const k = slotKey(p);
          if (seenSlot[k]) return;
          seenSlot[k] = 1;
          if (slotReviewLocked(p)) { lockedSlots += 1; return; }  // 已确认的时段不补，避免偷偷改掉签字结论
          // 整段都是「顺延 / 取消」的时段，没有实际投入，不按预估补成 4h
          const mates = slotPlans(p);
          if (mates.length && mates.every(x => SettleCore.resultNoHours(x))) { noHourSlots += 1; return; }
          target.push(p);
        });
        if (!target.length) {
          toast(lockedSlots ? '这 ' + lockedSlots + ' 个时段已复核确认、工时已锁定；请先撤销复核确认'
            : (noHourSlots ? '剩下的 ' + noHourSlots + ' 个时段当天结果为顺延 / 取消，没有实际投入，不按预估补工时' : '这位经理名下工时都已填写'));
          break;
        }
        const sum = target.reduce((n, p) => n + hoursOf(p), 0);
        if (!await askConfirm('按「上午 / 下午 / 晚上 4h、全天 8h」给 ' + target.length + ' 个时段补录工时，合计 ' + sum + ' 小时？\n' +
          '同一时段的多条安排共用一份工时，不会被重复计算。' +
          (lockedSlots ? '\n另有 ' + lockedSlots + ' 个时段已复核确认，本次跳过。' : '') +
          (noHourSlots ? '\n另有 ' + noHourSlots + ' 个时段的状态为顺延 / 取消，没有实际投入，已跳过。' : ''))) break;
        target.forEach(p => { setSlotHours(p, hoursOf(p)); });
        commit('已补录 ' + target.length + ' 个时段的工时，共 ' + sum + ' 小时' +
          (lockedSlots ? '；' + lockedSlots + ' 个已确认时段已跳过' : ''));
        break;
      }
      case 'export-archive-csv': exportArchiveCsv(); break;
      case 'export-week-csv': exportWeekCsv(); break;
      case 'holiday-auto-run': await holidayAutoRun(true); break;
      case 'holiday-auto-toggle': {
        const on = !!(el.checked === undefined ? el.querySelector('input') : el.checked);
        if (typeof HolidayCN !== 'undefined' && HolidayCN.auto) HolidayCN.auto.setOn(on);
        render();
        toast(on ? '已开启自动获取：每年 11 月起每天查一次，拿到就停'
                 : '已关闭自动获取，随时可点「立即检查」手动补');
        break;
      }
      case 'holiday-update': await updateHolidayData(); break;
      /* ---- 账号 ---- */
      case 'account-modal': await openMyAccountModal(); break;
      case 'login-guard': {
        const guard = el.tagName === 'INPUT' ? el : el.querySelector('input');
        const want = !!(guard && guard.checked);
        const applied = await setLoginGuard(want);
        if (!applied && guard) guard.checked = !want;   // 取消了就把勾恢复原样
        break;
      }
      case 'account-logout': await accountLogout(); break;
      case 'account-reset': await accountResetPw(el.dataset.u); break;
      case 'account-del': await accountDel(el.dataset.u); break;
      case 'holiday-apply-json': applyHolidayJson(); break;
      case 'holiday-parse-paper': await parseHolidayPaper(); break;
      case 'holiday-commit-paper': commitHolidayPaper(); break;
      case 'holiday-reset':
        if (typeof HolidayCN !== 'undefined') { HolidayCN.reset(); render(); toast('已还原为内置节假日数据'); }
        break;
      case 'new-project': openProjectModal(); break;
      case 'import-projects-xlsx': document.getElementById('projectXlsxFile').click(); break;
      case 'plan-xlsx-pick': document.getElementById('planXlsxFile').click(); break;
      case 'copy-week-plan': {
        const txt = weekPlanCopyText();
        if (!txt.replace(/[\t\s]/g, '')) { toast('本周（周一到周五）还没有工作安排可复制', 'warn'); break; }
        copyText(txt, '已复制本周安排：周一到周五 20 格。若粘出来挤在一个格子里，说明目标行是合并单元格，请用「逐条复制」');
        break;
      }
      case 'copy-week-plan-lines': {
        const txt = weekPlanCopyTextLines();
        if (!txt) { toast('本周（周一到周五）还没有工作安排可复制', 'warn'); break; }
        copyText(txt, '已复制：每条安排一行，适合粘贴到合并单元格的内部表');
        break;
      }
      case 'copy-docpath': {
        const p = projectById(id);
        const path = normDocPath(p && p.docPath);
        if (!path) { toast('这个项目还没填资料文件夹', 'warn'); break; }
        copyText(path, '已复制：粘到资源管理器地址栏回车即可打开', null, '复制失败，可手动选中路径复制');
        break;
      }
      case 'open-docpath': openDocPath(id); break;
      case 'docpath-browse': openDocPathBrowser(); break;
      case 'asset-xlsx-pick': document.getElementById('assetXlsxFile').click(); break;
      case 'asset-batch-open': openAssetBatchModal(); break;
      case 'abatch-pick-lic': {
        const inp = document.getElementById('abatchLicFile');
        if (inp) inp.click();
        break;
      }
      case 'abatch-add-row': abatchAddRow(); break;
      case 'abatch-apply-fill': abatchApplyFill(); break;
      case 'abatch-del-row': abatchDeleteRow(el.dataset.key); break;
      case 'abatch-del-lic': abatchDeleteEntry(el.dataset.eid); break;
      case 'abatch-drop-pending': abatchDropPending(el.dataset.eid); break;
      case 'abatch-switch-project': abatchSwitchProject(el.dataset.id); break;
      case 'account-batch-open': openAccountBatchModal(); break;
      case 'accbatch-add-row':
        if (accBatchState) { accBatchSyncRowsFromDom(); accBatchState.rows.push(accBatchNewRow()); accBatchRefresh(); }
        break;
      case 'accbatch-add-same': accBatchAddSameRow(el.dataset.eid); break;
      case 'accbatch-apply-fill': accBatchApplyFill(); break;
      case 'accbatch-del-row':
        if (accBatchState) {
          accBatchSyncRowsFromDom();
          accBatchState.rows = accBatchState.rows.filter(r => r.eid !== el.dataset.eid);
          accBatchRefresh();
        }
        break;
      case 'account-xlsx-pick': document.getElementById('accountXlsxFile').click(); break;
      case 'aimp-confirm': confirmAssetImport(); break;
      case 'plimp-confirm': confirmPlanImport(); break;
      case 'pimp-confirm': confirmProjectImport(); break;
      case 'new-project-from-picker': {
        if (await askConfirm('新建项目档案会离开当前正在编辑的安排，确定继续吗？')) {
          const pf = document.getElementById('formPlan');
          const date = pf && pf.elements['date'] ? pf.elements['date'].value : '';
          openProjectModalFromPlan(date || todayKey());
        }
        break;
      }
      case 'proj-peek': openProjectPeekModal(el.dataset.project); break;
      case 'proj-peek-full': {
        if (await askConfirm('将离开当前编辑并打开该项目的完整档案，已填但未保存的内容会丢，确定吗？')) {
          state.selectedProjectId = el.dataset.project;
          state.view = 'projects'; state.projectKeyword = ''; state.projectView = 'detail';
          modalFrames = [];                 // 叠起来的几层一起关掉，别留残影
          closeModal();
          render();
        }
        break;
      }
      case 'open-project-archive': {
        if (!el.dataset.project) { toast('请先选择一个项目档案'); break; }
        if (await askConfirm('将离开当前编辑并打开该项目档案，确定吗？')) {
          state.selectedProjectId = el.dataset.project;
          state.view = 'projects'; state.projectKeyword = ''; state.projectView = 'detail';
          closeModal(); render();
        }
        break;
      }
      case 'template-picker': openTemplatePicker(); break;
      case 'new-template': openTemplateForm(); break;
      case 'edit-template': openTemplateForm(el.dataset.id); break;
      case 'delete-template': deleteTemplate(el.dataset.id); break;
      case 'use-template': useTemplate(el.dataset.id); break;
      case 'clear-template': clearProjectTemplate(); break;
      case 'new-ticket': openTicketModal(null, { above: !!el.closest('.modal') }); break;
      case 'open-ticket': openTicketDetail(id); break;
      /* 从工作反馈的关联区点开支持单：先把反馈窗里写了一半的内容收住，
         再叠一层详情，关掉就回到反馈窗（与 open-issue 同一套路）。 */
      case 'open-ticket-linked': {
        const mLayer = document.getElementById('modalLayer');
        const pfBox = mLayer.hidden ? null : document.querySelector('#modalLayer .pf-body[data-pf]');
        if (pfBox) {
          const pp = DATA.plans.find(x => x.id === pfBox.dataset.pf);
          if (pp) {
            pfCollect(pp); save();
            draftDrop(modalDraftKey(document.getElementById('modal')));
            const bar = document.querySelector('#modalLayer .draft-bar');
            if (bar) bar.remove();
          }
        }
        openTicketDetail(id, { above: !!pfBox });
        break;
      }
      /* 把直接关联的支持单从这条安排上摘掉 */
      case 'ticket-unlink-plan': {
        const t = (DATA.tickets || []).find(x => x.id === id);
        const pid = el.dataset.plan || '';
        const tp = DATA.plans.find(x => x.id === pid);
        if (!t || !tp) break;
        const pfBox = document.querySelector('#modalLayer .pf-body[data-pf]');
        if (pfBox) pfCollect(tp);
        tp.ticketIds = (tp.ticketIds || []).filter(x => x !== id);
        save();
        if (pfBox) pfReopen(pid); else renderKeepWeekScroll();
        toast('已从这条安排摘掉支持单 #' + (t.no || ''));
        break;
      }
      case 'edit-ticket': openTicketModal(id, { above: !!el.closest('.modal'), returnDetail: true }); break;
      case 'delete-ticket': await deleteTicket(id); break;
      case 'ticket-close': openCloseTicketModal(id); break;
      case 'ticket-reopen': reopenTicket(id); break;
      case 'ops-report': openOpsReport(state.opsMonth, state.opsProject); break;
      case 'report-tab': switchReportPane(el.dataset.value === 'md' ? 'md' : 'preview'); break;
      case 'report-copy': await copyReportText(); break;
      case 'report-download': downloadReport(); break;
      case 'report-docx': exportReportWord(); break;
      case 'report-pdf': exportReportPdf(); break;
      case 'export-project-csv': exportProjectCsv(); break;
      case 'edit-project': openProjectModal(id); break;
      case 'select-project': state.selectedProjectId = id; state.projectView = 'detail'; render(); break;
      case 'switch-project': openProjectSwitchModal(); break;
      case 'switch-project-pick': pickProjectSwitch(id); break;
      case 'save-map-key': {
        const inp = document.getElementById('mapKeyInput');
        const v = inp ? inp.value.trim() : '';
        if (!v) { toast('先粘贴 key'); break; }
        setMapKey(v);
        tmapLoading = null;
        render();
        toast('已保存腾讯地图 key：只有这台设备生效');
        break;
      }
      case 'clear-map-key':
        setMapKey('');
        tmapLoading = null;
        render();
        toast('已清除腾讯地图 key');
        break;
      case 'save-amap-key': {
        const inp = document.getElementById('amapKeyInput');
        const v = inp ? inp.value.trim() : '';
        if (!v) { toast('先粘贴 key'); break; }
        setAmapKey(v);
        amapLoading = null;
        if (!mapProviderPref()) setMapProvider('amap');   // 只有高德有 key 时，默认就用它
        render();
        toast('已保存高德地图 key：只有这台设备生效');
        break;
      }
      case 'clear-amap-key':
        setAmapKey('');
        amapLoading = null;
        render();
        toast('已清除高德地图 key');
        break;
      case 'save-amap-sec': {
        const inp = document.getElementById('amapSecInput');
        const v = inp ? inp.value.trim() : '';
        if (!v) { toast('先粘贴安全密钥'); break; }
        setAmapSecurity(v);
        amapLoading = null;
        render();
        toast('已保存高德安全密钥');
        break;
      }
      case 'clear-amap-sec':
        setAmapSecurity('');
        amapLoading = null;
        render();
        toast('已清除高德安全密钥');
        break;
      case 'use-map-provider':
        setMapProvider(el.dataset.which);
        render();
        toast('内嵌地图改用' + mapNameOf(el.dataset.which));
        break;
      /* ---- 项目地址 · 地图选点 ---- */
      case 'geo-pick': openGeoPickerModal(el.closest('form'), el.closest('[data-addr-row]')); break;
      case 'addr-sug-pick': addrSugPick(Number(el.dataset.i)); break;
      case 'geo-prov': {
        /* 弹窗里切换内嵌地图：两家 key 都配了才出现，点了就换图商重挂地图，已选的坐标不丢 */
        const w = el.dataset.which === 'amap' ? 'amap' : 'tencent';
        if (!mapKeyOf(w)) { toast(mapNameOf(w) + '还没配 key', 'warn'); break; }
        setMapProvider(w);
        document.querySelectorAll('[data-action="geo-prov"]').forEach(b => {
          b.classList.toggle('is-on', b.dataset.which === w);
        });
        if (geoMapCtx && geoMapCtx.map) { try { geoMapCtx.map.destroy(); } catch (e) { /* 忽略 */ } }
        geoMapCtx = null;
        const box = document.getElementById('geoMap');
        if (box) box.innerHTML = '';
        const st = geoPickState();
        geoMountMap(st.geo);
        break;
      }
      case 'geo-clear': writeFormGeo(el.closest('form'), { geo: null }); toast('已清除项目坐标，地址文字不变'); break;
      case 'addr-add': addrAddRow(el.closest('form')); break;
      case 'addr-remove': {
        const row = el.closest('[data-addr-row]');
        if (row && row.parentElement) row.parentElement.removeChild(row);
        break;
      }
      case 'fix-addr': fixProjectAddr(el.dataset.id); break;
      case 'geo-open': {
        const kwEl = document.querySelector('[data-geo-kw]');
        window.open(geoSearchUrl(el.dataset.which, kwEl ? kwEl.value : ''), '_blank', 'noopener');
        break;
      }
      case 'geo-res-pick': geoSetPick(Number(el.dataset.lat), Number(el.dataset.lng), el.dataset.addr || ''); break;
      case 'geo-clear-pick': {
        const cIn = document.querySelector('[data-geo-coord]');
        if (cIn) cIn.value = '';
        geoRefreshCheck();
        const ctx = geoMapCtx;
        if (ctx && ctx.marker) {
          try {
            if (ctx.which === 'amap' && typeof ctx.marker.hide === 'function') ctx.marker.hide();
            else if (typeof ctx.marker.setGeometries === 'function') ctx.marker.setGeometries([]);
          } catch (e) { /* 忽略 */ }
        }
        break;
      }
      case 'geo-apply': {
        const st = geoPickState();
        const addr = st.addr ? st.addr.value.trim() : '';
        const raw = st.coord ? String(st.coord.value).trim() : '';
        if (raw && !st.geo) { toast('坐标没看懂：需要「经度, 纬度」，例如 113.264385, 23.129112', 'warn'); return; }
        const target = geoPickTarget, row = geoPickRow;
        geoPickTarget = null; geoPickRow = null;
        if (geoMapCtx && geoMapCtx.map) { try { geoMapCtx.map.destroy(); } catch (e) { /* 忽略 */ } }
        geoMapCtx = null;
        closeModal();                                  // 先退回项目表单那一层，再写值
        if (row && row.querySelector('[data-addr-extra]')) {
          /* 附加地址：只回填这一行的文字，项目坐标仍归主地址；短地址就按这个点反查补成完整地址 */
          const inp = row.querySelector('[data-addr-input]');
          if (inp && addr) inp.value = addr;
          toast(st.geo ? '已填入地址，项目坐标仍取主地址' : '已填入地址（未选点）');
          if (st.geo && inp && addrLacksRegion(inp.value)) {
            completeFormAddr(target, st.geo, { quiet: true, input: inp }).then(full => {
              if (full) toast('附加地址已按坐标补全为：' + full);
            });
          }
        } else {
          writeFormGeo(target, { address: addr, geo: st.geo });
          toast(st.geo ? '已选点：' + fmtGeo(st.geo) : '已更新地址（未选点）');
          /* 地址只到路口/门牌、没写省市区时，按刚选的坐标再反查一次补全 */
          if (st.geo && addrLacksRegion(addr)) {
            completeFormAddr(target, st.geo, { quiet: true }).then(full => {
              if (full) toast('地址已按坐标补全为：' + full);
            });
          }
        }
        break;
      }
      case 'project-back-table': state.projectView = 'table'; render(); break;
      case 'project-status': state.projectStatus = el.dataset.value; render(); break;
      case 'plan-date-workday': {
        /* 跳到下个工作日：跳过周末、法定假期与调休补班，用户仍然可以手动改 */
        const inp = document.querySelector('#formPlan input[name="date"]');
        if (!inp) break;
        inp.value = nextWorkdayKey(inp.value || todayKey());
        refreshPlanDateHint();
        break;
      }
      case 'new-plan': {
        const kind = el.dataset.kind || '';
        /* 请假不硬塞今天：交给 openPlanModal 落到下一个工作日（周末 / 假期默认跳过去） */
        const date = el.dataset.date || (kind === 'leave' ? '' : todayKey());
        // 从当天安排弹窗里新增安排时，记住收尾日期
        const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
        openPlanModal(null, date, el.dataset.project, el.dataset.period, kind);
        const f = document.getElementById('formPlan');
        if (f && dailyOpen) { f.dataset.daily = '1'; f.dataset.originDate = date || todayKey(); }
        break;
      }
      case 'edit-plan': {
        const p = DATA.plans.find(x => x.id === id);
        const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
        openPlanModal(id);
        const f = document.getElementById('formPlan');
        if (f) { f.dataset.editId = id; if (dailyOpen && p) { f.dataset.daily = '1'; f.dataset.originDate = p.date; } }
        break;
      }
      case 'delete-plan':
        if (await askConfirm('确定删除这条工作安排吗？')) {
          const pf = document.getElementById('formPlan');
          const backDate = pf && pf.dataset.daily === '1' ? pf.dataset.originDate : null;
          DATA.plans = DATA.plans.filter(x => x.id !== id);
          // 问题侧同步摘掉这条安排，避免留下悬空关联
          DATA.logs.forEach(l => {
            if ((l.planIds || []).indexOf(id) >= 0) {
              l.planIds = l.planIds.filter(x => x !== id);
              l.planId = l.planIds[0] || null;
            }
          });
          closeModal(); commit('安排已删除');
          if (backDate) openDailyModal(backDate);
        }
        break;
      case 'delete-project':
        if (await askConfirm('删除项目会保留其下已有关联记录（显示为未关联项目），确定删除吗？')) {
          DATA.projects = DATA.projects.filter(x => x.id !== id);
          if (state.selectedProjectId === id) state.selectedProjectId = (DATA.projects[0] || {}).id || null;
          closeModal(); commit('项目已删除');
        }
        break;
      case 'pick-color': {
        const input = document.getElementById('projectColor');
        if (input) input.value = el.dataset.color;
        document.querySelectorAll('.color-pick').forEach(b => b.classList.toggle('active', b === el));
        break;
      }
      case 'daily': openDailyModal(el.dataset.date); break;
      /* ---- 工作反馈：挂在单条安排上 ---- */
      /* 只读详情 → 明确进入编辑态（已交代过的安排默认只陈述，不摊开表单） */
      case 'plan-ro-edit-plan': openPlanModal(id, null, null, null, null, { forceEdit: true }); break;
      case 'plan-ro-edit-feedback': openPlanFeedbackModal(id, { backDate: pfBackDate, forceEdit: true }); break;
      case 'plan-feedback': openPlanFeedbackModal(id, { backDate: currentDailyDate() }); break;
      case 'pf-status': {
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        pfCollect(p);
        if (p.status === el.dataset.value) break;
        setPlanStatus(p, el.dataset.value);
        save();
        openPlanFeedbackModal(p.id, { backDate: pfBackDate, forceEdit: true });
        break;
      }
      /* 部分完成 → 持续跟进问题：新建一条 issue 并挂回原安排，原安排的状态 / 工时 / 复核都不动 */
      case 'pf-to-issue': {
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        pfCollect(p);                       // 先把写了一半的反馈收进数据，别转问题把反馈丢了
        const existed = pfFollowIssueOf(p);
        if (existed) { openIssueModal(existed.id); break; }
        const now = Date.now();
        const staffIds = (p.staffIds || []).filter(x => personById(x));
        const leftover = String(p.leftover || '').trim();
        const detail = [
          '由工作安排「' + mdText(p.title) + '」转为持续跟进（' + fmtCN(p.date) + ' ' +
            PLAN_PERIOD[periodOf(p)].label + '）。',
          '原安排状态：部分完成。',
          leftover ? '遗留说明：' + leftover : '',
          '原安排的工时与复核记录都保留，这条问题只跟进剩下没做完的部分。'
        ].filter(Boolean).join('\n');
        const issue = {
          id: uid(), projectId: p.projectId || '', planId: p.id, assetId: null,
          date: p.date || todayKey(), kind: 'issue', title: String(p.title || '未命名工作').slice(0, 160),
          /* 遗留说明就是这个问题的「当前下一步」：转问题时自动带过去，省得再想一遍从哪接手 */
          nextAction: leftover, priority: '',
          detail, status: 'open', solution: '',
          ownerId: staffIds[0] || '', owner: staffIds.length ? personName(staffIds[0]) : '',
          updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null,
          fromPlanId: p.id
        };
        DATA.logs.push(issue);
        p.followIssueId = issue.id;
        applyPlanIssueLinks(issue.id, [p.id]);
        logEvent('convert', '把部分完成的安排「' + mdText(p.title) + '」转为持续跟进的问题',
          [{ type: 'plan', id: p.id }, { type: 'log', id: issue.id }], { type: 'log', id: issue.id });
        save();
        renderKeepWeekScroll();
        openPlanFeedbackModal(p.id, { backDate: pfBackDate, forceEdit: true });
        toast('已生成跟进问题，原安排保留；在「问题跟进」里持续跟踪');
        break;
      }
      case 'ticket-contact-add': {
        const f = el.closest('form') || document.getElementById('formTicket');
        const box = f && f.querySelector('.ticket-contacts');
        if (box) {
          box.insertAdjacentHTML('beforeend', ticketContactRowsHtml([{ name: '', phone: '' }]));
          const row = box.lastElementChild;
          if (row) row.querySelector('.tc-name').focus();
        }
        break;
      }
      case 'ticket-contact-del': {
        const row = el.closest('.ticket-contact-row');
        const box = row && row.parentElement;
        if (box) {
          if (box.querySelectorAll('.ticket-contact-row').length > 1) row.remove();
          else { row.querySelector('.tc-name').value = ''; row.querySelector('.tc-phone').value = ''; }
        }
        break;
      }
      case 'pf-cause': togglePfCause(id, el.dataset.value); break;
      case 'pf-person': togglePfPerson(id, el.dataset.value); break;
      /* 遗留问题 ↔ 这条安排：挂上 / 摘掉。挂上后反馈窗、复核、问题详情三处口径一致 */
      case 'leftover-link': {
        const l = DATA.logs.find(x => x.id === id);
        const pid = el.dataset.plan || '';
        const tp = DATA.plans.find(x => x.id === pid);
        if (!l || !tp) break;
        const on = (l.planIds || []).indexOf(pid) >= 0;
        const pfBox = document.querySelector('#modalLayer .pf-body[data-pf]');
        if (pfBox) pfCollect(tp);        // 弹窗里还没保存的反馈草稿先收住，重开不丢字
        applyPlanIssueLinks(l.id, on ? (l.planIds || []).filter(x => x !== pid) : (l.planIds || []).concat(pid));
        save();
        if (pfBox) pfReopen(pid);
        else renderKeepWeekScroll();
        toast(on ? '已从这条安排摘掉「' + tlClip(l.title, 14) + '」' : '已挂到这条安排，工作反馈里能直接看到');
        break;
      }
      /* 遗留问题：登记类型只切按钮态，不重绘，免得把三块输入里写了一半的字冲掉 */
      case 'pf-add-kind': {
        const row = el.closest('.pf-left-add');
        if (!row) break;
        const v = el.dataset.value === 'issue' ? 'issue' : 'todo';
        row.dataset.pfAddKind = v;
        Array.prototype.forEach.call(row.querySelectorAll('[data-action="pf-add-kind"]'), b => {
          b.classList.toggle('is-on', b.dataset.value === v);
        });
        break;
      }
      case 'pf-left-add': addPlanLeftItem(el); break;
      /* 标题 / 第 ② 块里的「关联 N 条」入口：滚回置顶区块并高亮一下 */
      case 'pf-focus-linked': {
        const box = document.getElementById('pfLinkedTop');
        const host = pfScrollHost();
        if (box && host) {
          const y = box.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - 12;
          host.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        }
        if (box) {
          box.classList.remove('is-flash');
          void box.offsetWidth;
          box.classList.add('is-flash');
        }
        break;
      }
      /* 关联事项就地反馈：把 CASE 带过来 / 追加一条跟进 / 连同进展一起标记已解决 */
      case 'pf-quick-fill': {
        const inp = pfQuickInput(el.dataset.log || '');
        const cs = document.getElementById('pfCase');
        const v = cs ? String(cs.value).trim() : '';
        if (!inp) break;
        if (!v) { toast('「CASE / 现场情况」还是空的，先写点现场情况', 'warn'); break; }
        inp.value = (String(inp.value).trim() ? String(inp.value).replace(/\s+$/, '') + '\n' : '') + v;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.focus();
        toast('已把 CASE 带进这条事项的进展，可再补一句结论');
        break;
      }
      case 'pf-quick-add': pfQuickFeedback(id, el.dataset.log, 'add'); break;
      case 'pf-quick-done': pfQuickFeedback(id, el.dataset.log, 'done'); break;
      case 'pf-save': savePlanFeedback(id); break;
      /* 第三条出路：这条还得做、但说不清哪天 → 转成待办，安排退场。
         待办带 projectId / planIds，在待办里点「排到工作安排」就能重新排期；
         原安排那天的记录留着对账，但不再算待办、不进复核。 */
      case 'pf-handoff': {
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        if (!p.feedback || typeof p.feedback !== 'object')
          p.feedback = { note: '', cause: '', causeNote: '', supportIds: [], at: null, by: '' };
        pfCollect(p);                       // 弹窗里写了一半的现场情况先收进数据
        const note = String(p.caseNote || '').trim();
        if (!note) return toast('先写一句「做到哪一步 / 剩下什么」，转成待办时一并带过去', 'warn');
        const f = feedbackOf(p);
        const now = Date.now();
        const l = {
          id: uid(), projectId: p.projectId || '', planId: p.id, planIds: [p.id], assetId: null,
          date: todayKey(), kind: 'todo', title: mdText(p.title),
          detail: note, status: 'open', solution: '', owner: '', ownerId: '',
          updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null
        };
        DATA.logs.push(l);
        p.status = 'cancel';                // cancel + cause=handoff，统计里算「已转待办」
        p.carryTo = '';
        f.cause = 'handoff';
        f.causeNote = f.causeNote || '转成待办，等有空再排';
        f.at = now;
        f.by = (DATA.people[0] || {}).id || '';
        logEvent('link', '转成待办：' + fmtCN(p.date) + '「' + mdText(p.title) + '」',
          [{ type: 'log', id: l.id }, { type: 'plan', id: p.id }], { type: 'plan', id: p.id });
        save(); render(); closeModal();
        const handBack = pfBackDate; pfBackDate = '';
        if (handBack) openDailyModal(handBack);
        toast('已转成待办「' + tlClip(p.title, 14) + '」，可在待办备忘里排期');
        break;
      }
      case 'pf-reset': {
        const p = DATA.plans.find(x => x.id === id);
        if (!p) break;
        if (!await askConfirm('把这条改回「未开始」？反馈说明会保留，状态与顺延日期清掉（已生成的顺延安排不会删）。')) break;
        pfCollect(p);
        setPlanStatus(p, 'todo');
        p.carryTo = '';
        save(); render(); closeModal();
        const back = pfBackDate; pfBackDate = '';
        if (back) openDailyModal(back);
        toast('已撤销交代，改回未开始');
        break;
      }
      case 'new-log': openLogModal(null, todayKey(), el.dataset.kind || 'issue', el.dataset.project || ''); break;
      case 'open-issue': {
        const l = DATA.logs.find(x => x.id === id);
        const mLayer = document.getElementById('modalLayer');
        const dailyOpen = !mLayer.hidden && !!document.querySelector('#formLog');
        /* 从工作反馈窗点进来：先把写了一半的反馈收进数据，再叠一层详情，关掉详情就回到反馈窗 */
        const pfBox = mLayer.hidden ? null : document.querySelector('#modalLayer .pf-body[data-pf]');
        /* 从工作安排只读详情里点事项标题也叠一层，关掉就回到安排详情 */
        const roBox = mLayer.hidden ? null : document.querySelector('#modalLayer .plan-ro');
        if (pfBox) {
          const pp = DATA.plans.find(x => x.id === pfBox.dataset.pf);
          if (pp) {
            pfCollect(pp); save();        // 先落库，详情叠上来之后这一层内容也不会丢
            draftDrop(modalDraftKey(document.getElementById('modal')));
            const bar = document.querySelector('#modalLayer .draft-bar');
            if (bar) bar.remove();
          }
        }
        openIssueModal(id, { above: !!pfBox || !!roBox });
        const f = document.getElementById('formLogUpdate');
        if (f && dailyOpen && l) f.dataset.dailyDate = l.date;
        break;
      }
      case 'edit-log-from-issue': {
        openLogModal(id);
        const f = document.getElementById('formLogEdit');
        if (f) { f.dataset.editId = id; f.dataset.backIssue = id; }
        break;
      }
      case 'reopen-log': {
        const l = DATA.logs.find(x => x.id === id);
        if (!l) break;
        if (await askConfirm('重新打开后问题回到「待处理」，重新计入未解决问题，确定吗？')) {
          addLogUpdate(l, { status: 'open', text: '问题复现 / 结论未通过验证，重新打开继续跟进', author: ownerLabel(l), authorId: l.ownerId || '' });
          save(); render(); openIssueModal(id);
          toast('已重新打开，累计 ' + (l.reopenCount || 0) + ' 次');
        }
        break;
      }
      case 'export-log-csv': exportLogCsv(el.dataset.kind || ''); break;
      /* 外观主题：切换即落盘，卡片就地刷新选中态，不重开弹窗 */
      case 'open-theme': openThemeModal(); break;
      case 'theme-pick': {
        const tid = el.dataset.id || '';
        applyTheme(tid);
        const grid = document.querySelector('.theme-grid');
        if (grid) grid.innerHTML = themeCardsHtml(themeById(tid).id);
        toast('已切换到「' + themeById(tid).name + '」');
        break;
      }
      /* 子任务：新增 / 勾选 / 删除都即时存盘并重开编辑弹窗，进度立刻刷新。
         若当前不在编辑弹窗（如从列表就地打开），仍回列表，不强行弹详情。 */
      case 'subtask-quick': openQuickSubtask(el); break;
      case 'subtask-quick-cancel': closeQuickSubtask(); break;
      case 'subtask-add': {
        const l = DATA.logs.find(x => x.id === id);
        if (!l) { toast('这条记录已不存在'); break; }
        const box = el.closest('.subtask-add');
        const input = box && box.querySelector('[data-subtask-title]');
        const title = input ? String(input.value || '').trim() : '';
        if (!title) { toast('先写下这条子任务要做什么'); if (input) input.focus(); break; }
        if (!Array.isArray(l.subtasks)) l.subtasks = [];
        l.subtasks.push({ id: uid(), title, done: false });
        save(); render(); reopenLogModalKeepingDraft(l.id);
        toast('子任务已添加');
        break;
      }
      case 'subtask-toggle': {
        const l = DATA.logs.find(x => x.id === id);
        const s = l && subtasksOf(l).find(x => x.id === el.dataset.sid);
        if (!s) break;
        s.done = !s.done;
        save(); render(); reopenAfterSubtask(id);
        break;
      }
      case 'subtask-del': {
        const l = DATA.logs.find(x => x.id === id);
        if (!l || !Array.isArray(l.subtasks)) break;
        l.subtasks = l.subtasks.filter(x => x.id !== el.dataset.sid);
        save(); render(); reopenAfterSubtask(id);
        toast('子任务已删除');
        break;
      }
      case 'edit-log': {
        const l = DATA.logs.find(x => x.id === id);
        const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
        openLogModal(id);
        const f = document.getElementById('formLogEdit');
        if (f) { f.dataset.editId = id; if (dailyOpen && l) f.dataset.dailyDate = l.date; }
        break;
      }
      case 'delete-log':
        if (await askConfirm('确定删除这条记录吗？')) {
          const l = DATA.logs.find(x => x.id === id);
          const date = l ? l.date : null;
          const wasDaily = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
          DATA.logs = DATA.logs.filter(x => x.id !== id);
          DATA.plans.forEach(p => {
            if ((p.issueIds || []).indexOf(id) >= 0) p.issueIds = p.issueIds.filter(x => x !== id);
          });
          save();
          if (wasDaily && date) openDailyModal(date); else { closeModal(); render(); }
          toast('记录已删除');
        }
        break;
      case 'resolve-fill': {
        const l = DATA.logs.find(x => x.id === id);
        const ta = document.querySelector('#formResolve textarea[name="solution"]');
        if (!l || !ta) break;
        const last = updatesOf(l).slice().reverse().find(u => String(u.text || '').trim());
        if (!last) break;
        const v = String(last.text || '').trim();
        ta.value = String(ta.value || '').trim()
          ? String(ta.value).replace(/\s+$/, '') + '\n' + v : v;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.focus();
        toast('已带入最后一条跟进，补一句根因 / 处理方式就能关闭');
        break;
      }
      case 'resolve-log': {
        const l = DATA.logs.find(x => x.id === id);
        if (!l) break;
        /* 问题不能一键静默关闭，必须留一句能看懂的结论；待办 / 备忘仍旧一键完成 */
        if (isIssue(l)) { openResolveModal(id); break; }
        addLogUpdate(l, { status: 'resolved', text: '快速标记为已解决', author: ownerLabel(l), authorId: l.ownerId || '', solution: l.solution });
        logEvent('status', '「' + l.title + '」已完成',
          [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
            .concat(l.assetId ? [{ type: 'asset', id: l.assetId }] : []),
          { type: 'log', id: l.id });
        const wasDaily = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
        save();
        if (wasDaily && l) openDailyModal(l.date); else render();
        toast('已标记为解决，可在跟进里补充最终结论');
        break;
      }
      case 'filter': state.issueFilter = el.dataset.value; render(); break;
      case 'asset-tab':
        state.assetTab = el.dataset.value; state.assetStatus = 'all'; state.assetCustomer = 'all'; state.assetKeyword = '';
        state.stagePick = {};
        state.expiryKind = 'all'; state.expiryLevel = 'all';
        render();
        break;
      case 'expiry-level': state.expiryLevel = el.dataset.value; render(); break;
      case 'expiry-kind': state.expiryKind = el.dataset.value; render(); break;
      case 'expiry-clear':
        state.expiryKind = 'all'; state.expiryLevel = 'all'; state.assetProject = 'all';
        state.assetCustomer = 'all'; state.assetKeyword = '';
        render();
        break;
      case 'renew': openRenewModal(el.dataset.key); break;
      case 'export-expiry-csv': exportExpiryCsv(); break;
      case 'new-asset': openAssetModal(null, el.dataset.project); break;
      case 'edit-asset': openAssetModal(id); break;
      case 'stage-advance': openStageModal(id); break;
      case 'stage-pick': {
        if (state.stagePick[id]) delete state.stagePick[id]; else state.stagePick[id] = 1;
        render();
        break;
      }
      case 'stage-pick-clear': state.stagePick = {}; render(); break;
      case 'stage-batch': {
        const ids = Object.keys(state.stagePick).filter(x => state.stagePick[x]);
        let ok = 0, skip = 0;
        ids.forEach(x => {
          const a = assetById(x);
          if (!a || !stageStep(a)) { skip++; return; }
          if (advanceStage(a, todayKey())) ok++;
        });
        state.stagePick = {};
        commit('已推进 ' + ok + ' 台设备' + (skip ? '，' + skip + ' 台已在最后阶段跳过' : ''));
        break;
      }
      case 'stage-stop': openStopModal(id); break;
      case 'stage-resume': {
        const a = assetById(id);
        if (!a) break;
        resumeAsset(a);
        commit('已恢复关注，回到' + ASSET_STAGE[stageOf(a)].label);
        openAssetDetail(id);
        break;
      }
      case 'delete-asset':
        if (await askConfirm('确定删除这台设备吗？关联的账号与问题记录会保留，已上传的 License 文件也会一并删除。')) {
          const gone = assetById(id);
          if (gone) assetLicList(gone).forEach(x => licDrop(x.id));
          DATA.assets = DATA.assets.filter(x => x.id !== id);
          closeModal(); commit('设备已删除');
        }
        break;
      case 'new-account': openAccountModal(null, el.dataset.project, el.dataset.asset); break;
      case 'edit-account': openAccountModal(id); break;
      /* 项目档案里账号行直接点登录地址就能开登录页：省掉「先看详情再复制」那一步 */
      case 'open-account-url': {
        const href = resHref(el.dataset.url);
        if (!href) { toast('这个账号还没填登录地址', 'warn'); break; }
        window.open(href, '_blank', 'noopener');
        break;
      }
      case 'delete-account':
        if (await askConfirm('确定删除这个账号记录吗？')) {
          DATA.accounts = DATA.accounts.filter(x => x.id !== id);
          closeModal(); commit('账号已删除');
        }
        break;
      case 'toggle-credential': {
        /* 加密且锁定时不渲染这个按钮；万一状态漂移，转去解锁而不是傻傻地显示空串 */
        const acct = accountById(id);
        if (acct && acct.credEnc === 1 && credLocked()) { openCredUnlockModal({ onDone: () => render() }); break; }
        state.credentialShown[id] = !state.credentialShown[id];
        refreshAssetTable();
        break;
      }
      case 'cred-enable': openCredEnableModal(); break;
      case 'cred-unlock':
        openCredUnlockModal({ onDone: () => { render(); toast('已解锁，凭据可查看'); } });
        break;
      case 'cred-lock':
        cred.unlocked = false; cred.key = null; cred.plain = {};
        state.credentialShown = {};
        render(); toast('已锁定：凭据需重新解锁才能查看');
        break;
      case 'cred-change': openCredChangeModal(); break;
      case 'cred-disable': openCredDisableModal(); break;
      case 'cred-unlock-from': {
        /* 详情抽屉 / 编辑表单里点「解锁查看」：盖一层解锁弹窗，回到原位继续 */
        const above = el.dataset.above === '1';
        openCredUnlockModal({
          above,
          onDone: () => {
            const form = document.getElementById('formAccount');
            if (form && above) {
              /* 表单 DOM 被原样保留着：只把凭据输入框启用，已填内容不丢 */
              const inp = form.querySelector('[name="credential"]');
              const editId = form.dataset.editId;
              const acct = editId ? accountById(editId) : null;
              if (inp) {
                inp.disabled = false;
                inp.type = 'text';
                inp.value = acct ? credDisplayOf(acct).text : '';
                inp.placeholder = '输入新凭据，留空表示清除';
              }
              const hint = form.querySelector('[data-cred-hint]');
              if (hint) hint.innerHTML = '已解锁：新凭据会加密保存，留空表示清除该凭据';
              toast('已解锁，可以查看或修改凭据');
            } else if (above && id) {
              render(); openAccountDetail(id);
            } else {
              render(); toast('已解锁，凭据可查看');
            }
          }
        });
        break;
      }
      case 'backup-now': backupNow(); break;
      case 'backup-write-now': backupWriteNow(); break;
      case 'backup-enable': backupEnable(); break;
      case 'backup-disable': backupDisable(); break;
      case 'backup-reauth': backupReauth(); break;
      case 'server-backup-run': serverBackupRun(); break;
      case 'server-backup-refresh': loadServerBackup(); break;
      case 'goto-data': state.view = 'data'; render(); break;
      case 'export': exportData(false); break;
      case 'export-safe': exportData(true); break;
      case 'export-csv': exportAssetCsv(); break;
      case 'project-report': openReportModal('project', id, el.dataset.value || 'cutover'); break;
      case 'issue-report': openReportModal('issue', id, 'workorder'); break;
      case 'report-switch': openReportModal('project', id, el.dataset.value === 'acceptance' ? 'acceptance' : 'cutover'); break;
      case 'export-sqlite': exportSqlite(); break;
      case 'import-sqlite': document.getElementById('importSqlite').click(); break;
      case 'import-full-backup': document.getElementById('importFullBackup').click(); break;
      case 'lic-rsa-import': document.getElementById('importLicRsa').click(); break;
      case 'lic-rsa-clear':
        if (await askConfirm('清空额外导入的设备公钥？内置的 coll.pub 会保留，仍可直接解 v2 加密授权。')) {
          clearLicRsaKeys();
          toast('已清空额外导入的设备公钥，内置公钥仍可用');
          render();
        }
        break;
      case 'wecom-save': wecomSave(); break;
      case 'wecom-test': wecomTest(); break;
      case 'wecom-clear': wecomClear(); break;
      case 'wecom-refresh': wecomCfg = null; wecomLoadTried = true; loadWecomCfg().then(() => render()); break;
      case 'wecom-tab': {
        const name = el && el.dataset ? el.dataset.table : '';
        if (name && name !== wecomActiveTable) {
          wecomActiveTable = name;
          wecomCfg = wecomTableCfg(name) || null;
          wecomCustomState = null;
          render();
          loadWecomCustomState().then(() => { if (wecomActiveTable === name && state.view === 'data') render(); });
        }
        break;
      }
      case 'wecom-table-add': openWecomTableAdd(); break;
      case 'wecom-table-remove': wecomTableRemove(); break;
      case 'wecom-table-preview': wecomTablePreview(); break;
      case 'wecom-table-force': wecomTablePreview(true); break;
      case 'wecom-table-push': wecomTablePush(); break;
      case 'wecom-table-clear': {
        const label = (wecomCfg && wecomCfg.label) || '这张表';
        if (!await askConfirm('清除「' + label + '」的推送标记与行关联？\n清除后再次推送会新建行（适合你在企微表里删过行、想重建的情况）。正常改内容不用清，直接推送即可更新原行。')) break;
        fetch('/api/wecom/table/clear', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table: wecomActiveTable })
        }).then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除标记与关联，下次推送将新建行'); });
        break;
      }
      case 'wecom-push': wecomPushPreview(); break;
      case 'wecom-push-force': wecomPushPreview(wecomPushWeek || weekKeys(), true); break;
      case 'wecom-push-go': wecomPushGo(); break;
      case 'wecom-project-push': wecomProjectPushPreview(); break;
      case 'wecom-project-push-force': wecomProjectPushPreview(true); break;
      case 'wecom-project-push-go': wecomProjectPushGo(); break;
      case 'wecom-project-clear': {
        if (!await askConfirm('清除项目信息表的推送标记与行关联？清除后再次推送会新建项目行（适合你在企微表里删过行、想重建的情况）。正常改项目内容不用清，直接推送即可更新原行。')) break;
        fetch('/api/wecom/project/clear', { method: 'POST', credentials: 'same-origin' })
          .then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除项目标记与关联，下次推送将新建行'); });
        break;
      }
      case 'wecom-push-week-prev': {
        const base = fromKey((wecomPushWeek || weekKeys())[0]);
        wecomPushPreview(weekKeysOf(toKey(addDays(base, -7))));
        break;
      }
      case 'wecom-push-week-next': {
        const base = fromKey((wecomPushWeek || weekKeys())[0]);
        wecomPushPreview(weekKeysOf(toKey(addDays(base, 7))));
        break;
      }
      case 'wecom-sync-toggle': {
        const on = el && el.checked;
        fetch('/api/wecom/sync/settings', { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !!on }) })
          .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '设置失败', 'warn'); } else { await loadWecomCfg(); render(); toast(on ? '已开启每周日自动同步' : '已关闭自动同步'); } })
          .catch(e => toast('设置失败：' + e.message, 'warn'));
        break;
      }
      case 'wecom-auto-toggle': {
        const on = el && el.checked;
        fetch('/api/wecom/sync/settings', { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: !!on }) })
          .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '设置失败', 'warn'); } else { await loadWecomCfg(); render(); toast(on ? '已开启：保存后自动推送改动' : '已关闭实时推送'); } })
          .catch(e => toast('设置失败：' + e.message, 'warn'));
        break;
      }
      case 'wecom-sync-auto-run': {
        const btn = el.closest ? el.closest('button') : null;
        if (btn) btn.disabled = true;
        fetch('/api/wecom/sync/auto', { method: 'POST', credentials: 'same-origin' })
          .then(async r => {
            const j = await r.json();
            if (btn) btn.disabled = false;
            if (!r.ok) { toast(j.error || '推送失败', 'warn'); return; }
            await loadWecomCfg();
            render();
            if (j.status === 'ok') toast('已推送改动：' + (j.count || 0) + ' 条', '', 5000);
            else if (j.status === 'skipped') toast('没有需要推送的改动');
            else if (j.status === 'busy') toast('正在推送中，稍等一下就绪');
            else toast(j.error || j.detail || '推送失败', 'warn');
          })
          .catch(e => { if (btn) btn.disabled = false; toast('推送失败：' + e.message, 'warn'); });
        break;
      }
      case 'wecom-sync-run': {
        const btn = el.closest ? el.closest('button') : null;
        if (btn) btn.disabled = true;
        fetch('/api/wecom/sync/run', { method: 'POST', credentials: 'same-origin' })
          .then(async r => { const j = await r.json(); await loadWecomCfg(); render();
            if (j.status === 'failed') toast('检查完成：有 ' + (j.pendingTodo || []).length + ' 条未更新状态，未推送', 'warn');
            else if (j.status === 'ok') toast('已自动同步 ' + j.count + ' 条到企业微信');
            else toast(j.detail || '检查完成：无需推送'); })
          .catch(e => toast('检查失败：' + e.message, 'warn'));
        break;
      }
      case 'wecom-sync-clear': {
        if (!await askConfirm('清除所有「已推送」标记和与企微行的关联？清除后再次推送会新建行（适合你在企微表里删过行、想重建的情况）。正常改内容不用清，直接推送即可更新原行。')) break;
        fetch('/api/wecom/sync/clear', { method: 'POST', credentials: 'same-origin' })
          .then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除标记与关联，下次推送将新建行'); });
        break;
      }
      case 'open-mdimgs': openMdImgModal(); break;
      case 'run-sql': runSqlQuery(); break;
      case 'sql-sample': {
        const input = document.getElementById('sqlInput');
        const demo = 'SELECT s.date, s.period, s.hours, count(p.id) AS plans FROM slots s ' +
          'LEFT JOIN plans p ON p.slot = s.id GROUP BY s.id ORDER BY s.date DESC LIMIT 20';
        if (input) input.value = demo;
        runSqlQuery(demo);
        break;
      }
      case 'reseed': {
        const okSeed = await guardDangerous({
          what: '载入示例数据',
          title: '载入示例数据',
          body: '示例数据会把当前全部业务内容整批替换成演示项目、安排、问题记录、人员档案与设备资产（登录账号与本机配置不受影响）。',
          phrase: '载入示例数据',
          okText: '载入示例数据'
        });
        if (okSeed) {
          DATA = seed();
          cred.unlocked = false; cred.key = null; cred.plain = {};
          state.selectedProjectId = DATA.projects[0].id;
          state.weekStart = mondayOf(new Date());
          state.assetTab = 'assets'; state.assetProject = 'all'; state.assetStatus = 'all'; state.projectKeyword = ''; state.issueFilter = 'all';
          state.assetKeyword = ''; state.credentialShown = {}; state.expiryKind = 'all'; state.expiryLevel = 'all';
          state.personType = 'all'; state.personStatus = 'all'; state.personKeyword = '';
          commit('示例数据已载入');
        }
        break;
      }
      case 'clear': {
        const okClear = await guardDangerous({
          what: '清空全部数据',
          title: '清空全部数据',
          body: '将删除全部项目、工作安排、问题、待办备忘、设备与账号资产、人员档案、知识条目与交付物清单，且不可恢复。' +
            '企业微信表里已推送的行不会被删除，但本地与它们的对应关系会失效。',
          phrase: '清空全部数据',
          okText: '清空全部数据'
        });
        if (okClear) {
          DATA = { projects: [], plans: [], logs: [], assets: [], accounts: [], people: [], batches: [], slots: [], events: [], attachments: [], knowledge: [], templates: [], tickets: [], copies: [], templatesSeeded: true, demoVersion: DEMO_VERSION };
          cred.unlocked = false; cred.key = null; cred.plain = {};
          state.selectedProjectId = null;
          state.assetTab = 'assets'; state.assetProject = 'all'; state.assetStatus = 'all'; state.projectKeyword = ''; state.issueFilter = 'all';
          state.assetKeyword = ''; state.credentialShown = {}; state.expiryKind = 'all'; state.expiryLevel = 'all';
          state.personType = 'all'; state.personStatus = 'all'; state.personKeyword = '';
          commit('数据已清空');
        }
        break;
      }
    }
  });

  document.addEventListener('submit', handleSubmit);
/* 常用资源：选了图片先给个本地预览，真正入库在保存时做 */
document.addEventListener('change', e => {
  const t = e.target;
  if (t && t.name === 'imageFile' && t.closest && t.closest('#formResource')) resImagePreview(t);
  /* 交付物：在文件行上就地写备注，移开焦点即保存 */
  if (t && t.matches && t.matches('[data-att-note-row]')) attSaveRowNote(t.getAttribute('data-att-note-row'), t.value);
  /* 产品类别 / 品牌：输入过的唯一值立刻进候选池，不必等保存 */
  if (t && t.matches && t.matches('[data-history]')) rememberAssetField(t.getAttribute('data-history'), t.value);
});
/* 交付物备注：回车保存并留在原文件行 */
document.addEventListener('keydown', e => {
  const t = e.target;
  if (t && t.matches && t.matches('[data-att-note-row]') && e.key === 'Enter') {
    e.preventDefault();
    attSaveRowNote(t.getAttribute('data-att-note-row'), t.value);
    t.blur();
  }
});

  /* 问题看板：拖动卡片换列，状态变化同样写入跟进流水 */
  let dragIssueId = '';
  document.addEventListener('dragstart', e => {
    const card = e.target.closest && e.target.closest('[data-issue-card]');
    if (!card) return;
    dragIssueId = card.dataset.issueCard;
    card.classList.add('ik-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragIssueId); } catch (err) { /* 忽略 */ }
    }
  });
  document.addEventListener('dragend', e => {
    const card = e.target.closest && e.target.closest('[data-issue-card]');
    if (card) card.classList.remove('ik-dragging');
    document.querySelectorAll('.ik-col.drop-on').forEach(c => c.classList.remove('drop-on'));
    dragIssueId = '';
  });
  document.addEventListener('dragover', e => {
    const col = e.target.closest && e.target.closest('[data-drop-status]');
    if (!col) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.ik-col.drop-on').forEach(c => { if (c !== col) c.classList.remove('drop-on'); });
    col.classList.add('drop-on');
  });
  document.addEventListener('dragleave', e => {
    const col = e.target.closest && e.target.closest('[data-drop-status]');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('drop-on');
  });
  document.addEventListener('drop', e => {
    const col = e.target.closest && e.target.closest('[data-drop-status]');
    if (!col) return;
    e.preventDefault();
    col.classList.remove('drop-on');
    const issueId = dragIssueId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '');
    const l = DATA.logs.find(x => x.id === issueId);
    if (!l || !isIssue(l) || l.status === col.dataset.dropStatus) return;
    if (moveLogStatus(l, col.dataset.dropStatus)) commit('已移到「' + LOG_STATUS[col.dataset.dropStatus].label + '」');
  });

  document.addEventListener('change', e => {
    const t = e.target;
    /* 表单顶部的「关联项目」一改，下面 Markdown 编辑器的「截图存到项目」跟着切过去：
       图按项目分文件夹落盘，跟着这条记录的项目走才不会存错目录 */
    if (t.matches && t.matches('select[name="projectId"]')) {
      syncMdProject(t, t.value);
      syncFormAssetOptions(t);   /* 项目 → 关联设备：只列该项目的设备 */
      /* 换项目会把设备下拉清空：自动带出的登录地址也要跟着撤掉，别留下上一台设备的地址 */
      if (t.closest && t.closest('#formAccount')) applyAccountAssetDefaults();
    }
    /* 账号表单换设备 → 登录地址跟着设备的 IP 走 */
    if (t.matches && t.matches('#formAccount select[name="assetId"]')) { applyAccountAssetDefaults(); return; }
    /* 日期一改就重算「这天是工作日还是假期」，不用等保存 */
    /* 请假 / 项目工作切换：立刻换掉下面那一块和「工作内容」的必填 */
    if (t.name === 'planKind') { refreshPlanKind(); return; }
    if (t.id === 'pfCarryDate') { refreshCarryHint(); return; }
    if (t.matches && t.matches('#formPlan input[name="date"]')) { refreshPlanDateHint(); return; }
    if (t.matches && t.matches('[data-plan-col]')) {
      setPlanColVisible(t.dataset.planCol, t.checked);
      return;
    }
    if (t.id === 'abatchProject') {
      if (abatchState) { abatchState.projectId = t.value; abatchRefresh(); }
      return;
    }
    if (t.id === 'accBatchProject') {
      if (accBatchState) {
        accBatchState.projectId = t.value;
        accBatchState.platform = accBatchPlatformDefault(t.value);
        const plat = document.getElementById('accBatchPlatform');
        if (plat) plat.value = accBatchState.platform;
        /* 换项目就按新项目的设备重新铺行，避免残留上一个项目的设备关联 */
        accBatchState.rows = accBatchSeedRows(t.value);
        accBatchState.msg = t.value ? '已按新项目的 ' + assetsOf(t.value).length + ' 台设备重建行' : '';
        accBatchRefresh();
      }
      return;
    }
    if (t.id === 'accBatchFillField') {
      const wrap = document.getElementById('accBatchFillValueWrap');
      if (wrap) { wrap.innerHTML = accBatchFillValueHtml(t.value); enhanceUiSelects(); }
      return;
    }
    if (t.matches('[data-accbatch-field]')) {
      if (accBatchState) {
        const row = accBatchState.rows.find(r => r.eid === t.dataset.eid);
        if (row) {
          const field = t.dataset.accbatchField;
          if (field === 'url' && t.value !== row.url) row.urlAuto = false;   // 手改过就不再自动覆盖
          row[field] = t.value;
          if (field === 'assetId') {
            const a = t.value ? assetById(t.value) : null;
            /* 平台留空时自动带出该设备产品类别，跟产品类型一致 */
            const platIn = document.querySelector('[data-accbatch-field="platform"][data-eid="' + t.dataset.eid + '"]');
            if (a && a.category && platIn && !platIn.value) { platIn.value = a.category; row.platform = a.category; }
            /* 登录地址跟着设备 IP 走：空值或上次自动带出的才覆盖，手改过的不动 */
            const urlIn = document.querySelector('[data-accbatch-field="url"][data-eid="' + t.dataset.eid + '"]');
            const next = assetLoginUrl(a);
            const canAuto = row.urlAuto !== false || !String(urlIn ? urlIn.value : row.url || '').trim();
            if (urlIn && next && canAuto) { urlIn.value = next; row.url = next; row.urlAuto = true; }
            else if (urlIn && !next && row.urlAuto) { urlIn.value = ''; row.url = ''; row.urlAuto = false; }
          }
        }
      }
      return;
    }
    if (t.id === 'abatchFillField') {
      const wrap = document.getElementById('abatchFillValueWrap');
      if (wrap) { wrap.innerHTML = abatchFillValueHtml(t.value); enhanceUiSelects(); }
      return;
    }
    if (t.matches('[data-abatch-upload]')) { abatchHandleFiles(t.files); t.value = ''; return; }
    if (t.matches('[data-abatch-assign]')) { abatchAssignPending(t.dataset.eid, t.value); return; }
    if (t.matches('[data-abatch-field]')) { abatchFieldChanged(t); return; }
    if (t.matches('[data-att-upload]')) { handleAttUpload(t); return; }
    if (t.matches('[data-lic-upload]')) { handleLicUpload(t); return; }
    if (t.matches('[data-lic-start]')) { setLicDate(t.dataset.asset || '', t.dataset.licStart, 'startAt', t.value); return; }
    if (t.matches('[data-lic-expire]')) { setLicExpire(t.dataset.asset || '', t.dataset.licExpire, t.value); return; }
    if (t.id === 'settleFuture') {
      state.settleIncludeFuture = !!t.checked;
      render();
      return;
    }
    if (t.id === 'settleMonth') {
      const v = String(t.value || '').slice(0, 7);
      state.settleMonth = /^\d{4}-\d{2}$/.test(v) ? v : todayKey().slice(0, 7);
      render();
      return;
    }
    if (t.id === 'leaveMonth') {
      const v = String(t.value || '').slice(0, 7);
      state.leaveMonth = /^\d{4}-\d{2}$/.test(v) ? v : todayKey().slice(0, 7);
      render();
      return;
    }
    if (t.matches('[data-plan-hours]') || t.matches('[data-review-hours]')) {
      const inModal = t.matches('[data-review-hours]');
      const p = DATA.plans.find(x => x.id === (inModal ? t.dataset.reviewHours : t.dataset.planHours));
      if (!p) return;
      if (slotReviewLocked(p)) {              // 已确认的安排，工时这一格整段冻结
        toast(HOURS_LOCK_TIP);
        t.value = slotHours(p) > 0 ? String(slotHours(p)) : '';
        if (inModal) render(); else renderKeepScroll();
        return;
      }
      const peers = slotPlans(p);
      const v = setSlotHours(p, t.value);     // 写的是「这一时段」的合计工时
      peers.forEach(syncHoursReview);         // 同段共用这份工时，结论一起对齐
      if (v > 0) p.reviewedAt = p.reviewedAt || Date.now();
      const re = autoConfirmSweep(peers);     // 三项重新齐了就直接补签
      save();
      if (inModal) { render(); openReviewModal(p.id); } else renderKeepScroll();
      toast((v > 0 ? '本时段工时 ' + v + ' 小时' : '已清空本时段工时') +
        (peers.length > 1 ? '（共 ' + peers.length + ' 条安排共用）' : '') + autoTip(re, false));
      return;
    }
    if (t.matches('[data-review]')) {
      const target = DATA.plans.find(x => x.id === t.dataset.review);
      const key = t.dataset.reviewKey;
      if (reviewLocked(target)) {   // 已签字：把值拨回去，并给出解锁指引
        const cur = reviewStateOf(target, key);
        t.value = reviewOptions(key).some(o => o.key === cur) ? cur : reviewInitialOf(key);
        toast(REVIEW_LOCK_TIP);
        if (state.view === 'review') renderKeepScroll();
        return;
      }
      const p = applyReview(t.dataset.review, key, t.value);
      if (!p) {
        toast(slotReviewLocked(target) ? HOURS_LOCK_TIP : REVIEW_LOCK_TIP);
        if (state.view === 'review') renderKeepScroll();
        return;
      }
      save();
      t.className = 'review-select ' + reviewStateCls(reviewStateOf(p, key)) +
        (/review-select-sm/.test(t.className) ? ' review-select-sm' : '');
      // 改完这一项：三项又齐了系统就自动重签；没齐则原有的签字已撤销
      toast('已记录' + (REVIEW_ITEMS.find(x => x.key === key) || {}).label + '：' + rvLabel(key, reviewStateOf(p, key)) +
        (isConfirmed(p) ? '，三项已齐，已自动确认' : ''));
      // 三项结论会影响「复核确认」格与筛选统计，整块重算
      if (state.view === 'review') renderKeepScroll();
      return;
    }
    if (t.id === 'archiveYear') { state.archiveYear = t.value; render(); return; }
    if (t.id === 'archiveProject') { state.archiveProject = t.value; render(); return; }
    if (t.matches('[data-manager-select]')) {
      const q = personById(t.value);
      const f = t.closest('form');
      const phone = f && f.elements['managerPhone'];
      /* 无条件赋值：换成没电话的经理或清空时，同步清掉旧值，别串成上一个经理的 */
      if (phone) phone.value = (q && q.phone) || '';
      return;
    }
    if (t.matches('[data-contact-select]')) {
      const q = personById(t.value);
      const f = t.closest('form');
      if (f) {
        /* 无条件赋值：联系人切到没邮箱的人、或改回「暂不指定」时，电话/邮箱都要跟着清空，
           否则会残留上一个联系人的信息（用户以为带出的是当前选的人）。 */
        if (f.elements['phone']) f.elements['phone'].value = (q && q.phone) || '';
        if (f.elements['email']) f.elements['email'].value = (q && normalizeEmailText(q.email)) || '';
      }
      return;
    }
    if (t.matches('input[name="staffIds"]')) {
      const chip = t.closest('[data-person-chip]');
      if (chip) chip.classList.toggle('checked', t.checked);
      const picker = t.closest('[data-person-picker]');
      if (picker) updatePersonPickerCount(picker);
      return;
    }
    if (t.matches('[data-person-filter]')) {
      if (t.dataset.personFilter === 'status') state.personStatus = t.value;
      render();
      return;
    }
    if (t.matches('[data-plan-period]')) {
      const p = DATA.plans.find(x => x.id === t.dataset.planPeriod);
      if (p && reviewLocked(p)) {          // 换时段会连带改工时，已确认的一律不许动
        toast(REVIEW_LOCK_TIP);
        renderKeepWeekScroll();
        return;
      }
      if (p) {
        const before = slotHours(p);
        const wasConfirmed = isConfirmed(p);
        p.period = PLAN_PERIOD[t.value] ? t.value : 'allday';
        const target = slotHours(p);
        // 换时段时把这一段的工时带过去，别因为拖错了时段把工时弄丢
        if (before > 0) setSlotHours(p, target > 0 ? target : before);
        if (wasConfirmed) p.confirmedAt = null;
        save(); renderKeepWeekScroll();
        toast('时段已改为「' + PLAN_PERIOD[p.period].label + '」' +
          (before > 0 ? '，本时段工时 ' + slotHours(p) + 'h' : '') +
          (wasConfirmed ? '，复核确认已撤销' : ''));
      }
      return;
    }
    if (t.matches('[data-plan-status]')) {
      const p = DATA.plans.find(x => x.id === t.dataset.planStatus);
      // 改状态（未开始 → 已完成 / 部分 / 顺延 / 取消）立刻弹工作反馈，把结果和原因一起交代掉
      if (p) changePlanStatus(p, t.value, { backDate: currentDailyDate() });
      return;
    }
    if (t.matches('[data-plan-check]')) {
      const p = DATA.plans.find(x => x.id === t.dataset.planCheck);
      if (p) changePlanStatus(p, t.checked ? 'done' : 'todo', { backDate: t.dataset.date || '' });
      return;
    }
    if (t.matches('[data-asset-filter]')) {
      const k = t.dataset.assetFilter;
      if (k === 'project') {
        state.assetProject = t.value;
        /* 项目变了：客户下拉只剩该项目客户，原来的客户若不匹配就退回全部 */
        if (state.assetProject !== 'all') {
          const p = projectById(state.assetProject);
          const pc = p && p.client && p.client.company ? String(p.client.company).trim() : '';
          if (state.assetCustomer !== 'all' && state.assetCustomer !== pc) state.assetCustomer = 'all';
        }
      } else if (k === 'customer') {
        state.assetCustomer = t.value;
        /* 客户变了：项目下拉只剩该客户的项目，原来的项目若不属于它就退回全部 */
        if (state.assetCustomer !== 'all' && state.assetProject !== 'all') {
          const p = projectById(state.assetProject);
          const pc = p && p.client && p.client.company ? String(p.client.company).trim() : '';
          if (pc !== state.assetCustomer) state.assetProject = 'all';
        }
      } else {
        state.assetStatus = t.value;
      }
      syncAssetFilterSelects();
      refreshAssetTable();
      return;
    }
    if (t.matches('[data-ops-filter]')) {
      const k = t.dataset.opsFilter;
      if (k === 'opsType' || k === 'opsStatus' || k === 'opsProject') state[k] = t.value;
      render();
      return;
    }
    if (t.matches('[data-item-filter]')) {
      const key = t.dataset.itemFilter;
      if (key === 'itemProject') state.itemProject = t.value;
      else if (key === 'todoPriority') state.todoPriority = t.value === 'none' ? 'none' : (PRIORITY[t.value] ? t.value : 'all');
      render();
      return;
    }
    if (t.matches('[data-issue-filter]')) {
      if (t.dataset.issueFilter === 'issueProject') state.issueProject = t.value;
      render();
      return;
    }
    if (t.id === 'opsReportMonth') {
      const v = String(t.value || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(v)) openOpsReport(v, state.opsProject);
      return;
    }
    if (t.id === 'importSqlite' && t.files && t.files[0]) { importSqliteFile(t.files[0]); t.value = ''; }
    if (t.id === 'importFullBackup' && t.files && t.files[0]) { importFullBackupFile(t.files[0]); t.value = ''; }
    if (t.id === 'importLicRsa' && t.files && t.files[0]) {
      const f = t.files[0]; t.value = '';
      f.arrayBuffer().then(buf => {
        let der = new Uint8Array(buf);
        /* 允许 PEM：截出 BASE64 块解码后才是 DER（DER 文件本身以 0x30 开头，不会命中） */
        const pemText = new TextDecoder('utf-8', { fatal: false }).decode(buf);
        const m = pemText.match(/-----BEGIN PUBLIC KEY-----([\s\S]+?)-----END PUBLIC KEY-----/);
        if (m) {
          const bin = atob(m[1].replace(/\s+/g, ''));
          const raw = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
          der = raw;
        }
        if (!LicParse.addRsaPub(der, f.name.replace(/\.(pub|der|pem)$/i, ''))) {
          toast('这把公钥没能识别：需要 DER 或 PEM 格式的 RSA 公钥（设备上的 coll.pub），不是 64 字节的 ECDSA 公钥', 'warn');
          return;
        }
        if (!saveLicRsaKey(LicParse.hexOf(der), f.name.replace(/\.(pub|der|pem)$/i, '')))
          toast('这把公钥已经导入过了');
        else {
          toast('设备公钥已导入并保存：' + f.name + '。重新上传 v2 加密授权就能解出字段');
          render();
        }
      }).catch(() => toast('读取公钥文件失败', 'warn'));
    }
    if (t.id === 'projectXlsxFile' && t.files && t.files[0]) { onProjectXlsxChosen(t.files[0]); t.value = ''; }
    if (t.id === 'planXlsxFile' && t.files && t.files[0]) { onPlanXlsxChosen(t.files[0]); t.value = ''; }
    if (t.id === 'assetXlsxFile' && t.files && t.files[0]) { onAssetXlsxChosen(t.files[0], 'asset'); t.value = ''; }
    if (t.id === 'accountXlsxFile' && t.files && t.files[0]) { onAssetXlsxChosen(t.files[0], 'account'); t.value = ''; }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    /* 中文/日文输入法组合期间不重绘：render() 会重建输入框 DOM，打断 IME 会话，
     * 表现为「输入框无法输入文字」。选字上屏后浏览器会再发一次 isComposing=false
     * 的 input，那时再正常处理即可（列表筛选会跟着更新一次）。 */
    if (e.isComposing) { t.dataset.composePending = '1'; return; }
    delete t.dataset.composePending;
    /* 手动改过登录地址就不再算「自动带出」，之后换设备也不覆盖它 */
    if (t.matches && t.matches('#formAccount [name="url"]')) delete t.dataset.urlAuto;
    if (t.matches('[data-addr-input]')) { onAddrTyping(t); return; }
    if (t.matches('[data-pick-filter]')) { filterPickList(t); return; }
    if (t.matches('[data-review-note]')) {
      const p = DATA.plans.find(x => x.id === t.dataset.reviewNote);
      if (p) { p.reviewNote = t.value; if (!p.reviewedAt) p.reviewedAt = Date.now(); save(); }
      return;
    }
    if (t.id === 'archiveSearch') {
      const pos = t.selectionStart;
      state.archiveKeyword = t.value;
      render();
      const again = document.getElementById('archiveSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.id === 'assetSearch') { state.assetKeyword = t.value; refreshAssetTable(); return; }
    if (t.id === 'opsSearch') {
      const pos = t.selectionStart;
      state.opsKeyword = t.value;
      render();
      const again = document.getElementById('opsSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.id === 'issueSearch') {
      const pos = t.selectionStart;
      state.issueKeyword = t.value;
      render();
      const again = document.getElementById('issueSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.id === 'projectSearch') {
      const pos = t.selectionStart;
      state.projectKeyword = t.value;
      render();
      const again = document.getElementById('projectSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略不支持的浏览器 */ } }
      return;
    }
    if (t.id === 'resSearch') {
      const pos = t.selectionStart;
      state.resKeyword = t.value;
      render();
      const again = document.getElementById('resSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.id === 'knowledgeSearch') {
      const pos = t.selectionStart;
      state.knowledgeKeyword = t.value;
      render();
      const again = document.getElementById('knowledgeSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.matches('[data-proj-search]')) filterProjectPicker(t);
    if (t.matches('[data-person-search]')) filterPersonChips(t);
    if (t.id === 'leaveSearch') {
      const pos = t.selectionStart;
      state.leaveKeyword = t.value;
      render();
      const again = document.getElementById('leaveSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
      return;
    }
    if (t.id === 'peopleSearch') {
      const pos = t.selectionStart;
      state.personKeyword = t.value;
      render();
      const again = document.getElementById('peopleSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ } }
    }
  });

  /* 输入法组合结束兜底：组合期间的 input 上面跳过了，这里补一次处理。
   * 若浏览器随后自己派发了 input（isComposing=false），那边会先清掉标记，
   * 这里的 setTimeout 就不会重复触发。 */
  document.addEventListener('compositionend', e => {
    const t = e.target;
    setTimeout(() => {
      if (t && document.contains(t) && t.dataset && t.dataset.composePending) {
        delete t.dataset.composePending;
        t.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, 0);
  });

  /* 弹窗里输入即暂存：写到一半浏览器崩了 / 刷新了，下次打开还能接着写 */
  const modalBox = document.getElementById('modal');
  if (modalBox) {
    const kickDraft = e => {
      if (e && e.target && e.target.matches && e.target.matches('[data-no-draft]')) return;  // 纯界面控件不算内容改动
      clearTimeout(draftTimer); draftTimer = setTimeout(draftSaveNow, 800);
    };
    modalBox.addEventListener('input', kickDraft);
    modalBox.addEventListener('change', kickDraft);
  }
  window.addEventListener('pagehide', draftSaveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') draftSaveNow(); });
  /* 行内⋯菜单是 fixed 定位：页面一滚、窗口一变就对不上按钮了，直接收掉 */
  window.addEventListener('scroll', () => { if (rowMoreEl) closeRowMore(); }, true);
  window.addEventListener('resize', () => { if (rowMoreEl) closeRowMore(); });

  document.addEventListener('keydown', e => {
    /* 行内⋯菜单：Esc 先收它，别顺手把下面的详情弹窗也关了 */
    if (e.key === 'Escape' && rowMoreEl) { e.preventDefault(); closeRowMore(); return; }
    /* 地址联想：↑↓ 选候选、回车填入、Esc 只收下拉不关弹窗 */
    if (e.target && e.target.matches && e.target.matches('[data-addr-input]')) {
      const box = addrSugBoxEl(e.target);
      const open = box && !box.hidden && addrSug.items.length > 0;
      if (e.key === 'Escape' && box && !box.hidden) { e.preventDefault(); addrSugClose(e.target); return; }
      if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); addrSugMove(e.key === 'ArrowDown' ? 1 : -1); return;
      }
      if (open && e.key === 'Enter' && addrSug.idx >= 0) { e.preventDefault(); addrSugPick(addrSug.idx); return; }
    }
    /* 搜索选择（项目 / 人员）：↓↑ 展开、Enter 选中第一条、Esc 只收起下拉不关弹窗 */
    /* 列表里就地加子任务的输入框：Esc 收起，不牵动别处 */
    const quickIn = e.target && e.target.closest ? e.target.closest('.st-quick-form input') : null;
    if (quickIn && e.key === 'Escape') { e.preventDefault(); closeQuickSubtask(); return; }
    /* 编辑弹窗里的子任务输入框：回车 = 点「添加」 */
    const subAddIn = e.target && e.target.closest ? e.target.closest('.subtask-add [data-subtask-title]') : null;
    if (subAddIn && e.key === 'Enter') {
      e.preventDefault();
      const btn = subAddIn.closest('.subtask-add').querySelector('[data-action="subtask-add"]');
      if (btn) btn.click();
      return;
    }
    const comboInput = e.target && e.target.matches
      ? e.target.closest('[data-proj-search],[data-person-search]') : null;
    if (comboInput) {
      const box = comboInput.closest('.combo-pick');
      const menu = box && box.querySelector('[data-proj-menu],[data-person-menu]');
      const isProj = box && box.hasAttribute('data-proj-picker');
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isProj) closeProjMenu(box); else openPersonMenu(box, false);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (isProj) openProjMenu(box, true); else openPersonMenu(box, true);
        return;
      }
      if (e.key === 'Enter' && menu && !menu.hidden) {
        if (isProj) {
          const first = menu.querySelector('[data-proj-pick]:not([hidden])');
          if (first) { e.preventDefault(); pickProject(box, first.dataset.projPick); return; }
        } else {
          const first = menu.querySelector('[data-person-row]:not([hidden])');
          if (first) { e.preventDefault(); mpickToggle(box, first.dataset.personRow, !mpickHas(box, first.dataset.personRow)); return; }
        }
      }
    }
    const cf = document.getElementById('confirmLayer');
    if (cf && !cf.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); settleConfirm(false); return; }
      if (e.key === 'Enter') { e.preventDefault(); settleConfirm(true); return; }
    }
    if (e.key === 'Escape' && !document.getElementById('modalLayer').hidden) { e.preventDefault(); requestCloseModal(); }
    if (e.altKey && String(e.key).toLowerCase() === 'z') {
      const mb = document.querySelector('#modal .modal-head [data-action="modal-max"]');
      if (mb) { e.preventDefault(); mb.click(); }
    }
    if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') { e.preventDefault(); openSearchModal(); }
    if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-person-quick-name]')) {
      e.preventDefault();
      const box = e.target.closest('[data-person-field]');
      const btn = box ? box.querySelector('[data-action="quick-add-person"]') : null;
      if (btn) quickAddPerson(btn);
    }
    /* 遗留问题的登记输入框：回车即登记，不必再点按钮（输入框不是 form，不会误触发提交） */
    if (e.key === 'Enter' && e.target && e.target.id === 'pfLeftNew') {
      e.preventDefault();
      const btn = document.querySelector('#modalLayer [data-action="pf-left-add"]');
      if (btn) addPlanLeftItem(btn);
    }
    /* 关联事项的快捷进展框：回车即记一笔跟进 */
    if (e.key === 'Enter' && e.target && e.target.matches && e.target.matches('[data-pf-quick-text]')) {
      e.preventDefault();
      const box = e.target.closest('.pf-quick');
      const btn = box ? box.querySelector('[data-action="pf-quick-add"]') : null;
      if (btn) pfQuickFeedback(btn.dataset.id, btn.dataset.log, 'add');
    }
  });
}

/* ============ 报告生成：工单 / 割接 / 验收 ============ */
function reportTime(at) {
  const d = new Date(at);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function issueReportCtx(l) {
  const p = projectById(l.projectId);
  const a = l.assetId ? assetById(l.assetId) : null;
  return {
    now: Date.now(),
    project: p ? {
      name: p.name, code: p.code, client: (p.client && p.client.company) || '',
      manager: managerLabel(p), managerPhone: p.managerPhone
    } : null,
    asset: a ? { sn: a.sn, model: a.model } : null,
    issue: {
      title: l.title, kindLabel: (LOG_KIND[l.kind] || {}).label || '',
      date: fmtCN(l.date), statusLabel: (LOG_STATUS[l.status] || {}).label || '',
      priorityLabel: PRIORITY[priorityOf(l)] ? PRIORITY[l.priority].label : '',
      ownerLabel: ownerLabel(l) || '未指派', detail: l.detail || '', solution: l.solution || '',
      nextAction: l.nextAction || '',
      updates: updatesOf(l).map(u => ({
        atText: reportTime(u.at),
        statusLabel: (LOG_STATUS[u.status] || {}).label || '',
        authorLabel: authorLabel(u),
        text: u.text || '', next: u.next || ''
      }))
    }
  };
}
function projectReportCtx(p) {
  const assetList = assetsOf(p.id);
  const people = participantsOf(p.id);
  return {
    now: Date.now(),
    project: {
      name: p.name, code: p.code, client: (p.client && p.client.company) || '',
      manager: managerLabel(p), managerPhone: p.managerPhone,
      statusLabel: (PROJ_STATUS[p.status] || {}).label || '',
      startDate: p.startDate || '', dueDate: p.dueDate || ''
    },
    clientContact: [p.client && p.client.contact, p.client && p.client.phone].filter(Boolean).join(' / '),
    acceptDate: todayKey(),
    engineers: people.filter(m => m.person && m.person.type === 'internal').map(m => m.person.name),
    assets: assetList.map(a => ({
      sn: a.sn, model: a.model, brand: a.brand, assetNo: a.assetNo,
      location: a.location, ip: a.ip, swVersion: a.swVersion, sigVersion: a.sigVersion,
      licType: a.licType, svcLevel: a.svcLevel,
      stageLabel: (ASSET_STAGE[stageOf(a)] || {}).label || '',
      acceptNo: a.acceptNo, acceptedAt: a.acceptedAt || '',
      warrantyStart: a.warrantyStart, warrantyEnd: a.warrantyEnd
    })),
    plans: plansOf(p.id).slice().sort((x, y) => x.date.localeCompare(y.date)).map(x => ({
      date: fmtCN(x.date), periodLabel: PLAN_PERIOD[periodOf(x)].label, title: x.title,
      staffLabel: staffLabel(x), statusLabel: (PLAN_STATUS[x.status] || {}).label || ''
    })),
    risks: logsOf(p.id).filter(logOpen).map(l => ({
      title: l.title, statusLabel: (LOG_STATUS[l.status] || {}).label || '', ownerLabel: ownerLabel(l)
    })),
    openLogs: logsOf(p.id).filter(logOpen).map(l => ({
      title: l.title, kindLabel: (LOG_KIND[l.kind] || {}).label || '',
      statusLabel: (LOG_STATUS[l.status] || {}).label || '', ownerLabel: ownerLabel(l)
    })),
    licenses: assetList.reduce((out, a) => out.concat(assetLicList(a).map(x => ({
      name: x.name, product: (x.parsed && x.parsed.product) || '',
      certId: (x.parsed && x.parsed.certId) || '', expireAt: x.expireAt || ''
    }))), [])
  };
}
function reportTextOf(scope, id, type) {
  if (scope === 'issue') {
    const l = DATA.logs.find(x => x.id === id);
    return l ? ReportGen.buildWorkOrder(issueReportCtx(l)) : null;
  }
  const p = projectById(id);
  if (!p) return null;
  const ctx = projectReportCtx(p);
  return type === 'acceptance' ? ReportGen.buildAcceptance(ctx) : ReportGen.buildCutover(ctx);
}
/* ============ 报告落地：预览 / Markdown / Word / PDF ============
 * 一份报告只渲染一次：预览 iframe 里那份 HTML 就是 Word 与 PDF 的排版依据，
 * 免得「预览一个样、导出来另一个样」。PDF 走系统打印（打印对话框里另存为 PDF），
 * 这样才能用上系统自带的 CJK 字体并正确分页，纯前端生成 PDF 得内置十几兆字体，不划算。 */
let reportDoc = null;
function reportDocSet(md, name, title) {
  reportDoc = {
    md: String(md == null ? '' : md),
    name: String(name || '报告').replace(/[\\/:*?"<>|]+/g, '_'),
    title: title || name || '报告'
  };
  return reportDoc;
}
function reportBodyHtml(toolbarHtml) {
  return '<div class="modal-body">' +
    '<div class="rpt-bar">' + (toolbarHtml || '<span class="rpt-note">A4 版式 · 预览即导出效果</span>') +
      '<div class="seg rpt-view">' +
        '<button type="button" class="active" data-action="report-tab" data-value="preview">预览</button>' +
        '<button type="button" data-action="report-tab" data-value="md">Markdown</button>' +
      '</div>' +
    '</div>' +
    '<div class="rpt-pane" data-pane="preview"><iframe class="rpt-frame" id="reportFrame" title="报告预览"></iframe></div>' +
    '<div class="rpt-pane" data-pane="md" hidden>' +
      '<textarea class="report-md" id="reportMd" readonly spellcheck="false"></textarea>' +
      '<div class="field-hint">源码可以整段复制到别的工具；Word 和 PDF 用的是「预览」里这版排版。</div>' +
    '</div>' +
  '</div>';
}
function reportFootHtml() {
  return '<button type="button" class="btn" data-action="close-modal">关闭</button>' +
    '<button type="button" class="btn" data-action="report-copy">' + icon('clipboard') + '复制 Markdown</button>' +
    '<button type="button" class="btn" data-action="report-download">' + icon('download') + '下载 .md</button>' +
    '<button type="button" class="btn" data-action="report-docx">' + icon('file') + '导出 Word</button>' +
    '<button type="button" class="btn btn-primary" data-action="report-pdf">' + icon('print') + '导出 PDF</button>';
}
function mountReportDoc() {
  if (!reportDoc) return;
  const ta = document.getElementById('reportMd');
  if (ta) ta.value = reportDoc.md;
  const f = document.getElementById('reportFrame');
  if (!f || typeof DocExport === 'undefined') return;
  try {
    f.srcdoc = DocExport.htmlDocument(reportDoc.md, {
      title: reportDoc.title, footLeft: '项目工作台 · ' + reportDoc.title
    });
  } catch (e) { console.warn('报告预览渲染失败', e); }
}
function switchReportPane(pane) {
  const root = document.getElementById('modal');
  if (!root) return;
  root.querySelectorAll('[data-action="report-tab"]').forEach(b =>
    b.classList.toggle('active', b.dataset.value === pane));
  root.querySelectorAll('.rpt-pane').forEach(el => { el.hidden = el.dataset.pane !== pane; });
}
function exportReportPdf() {
  if (!reportDoc) return;
  if (typeof DocExport === 'undefined') { toast('导出模块没加载，刷新页面再试'); return; }
  const html = DocExport.htmlDocument(reportDoc.md, {
    title: reportDoc.title, footLeft: '项目工作台 · ' + reportDoc.title
  });
  const w = window.open('', '_blank');
  if (w && w.document) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.document.title = reportDoc.name;          // 决定「另存为 PDF」里的默认文件名
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* 用户可能已经关掉 */ } }, 150);
    toast('在打印对话框里选「另存为 PDF」即可');
    return;
  }
  /* 弹窗被拦：退回用预览框打印（文件名会跟着页面走） */
  switchReportPane('preview');
  const f = document.getElementById('reportFrame');
  if (f && f.contentWindow) {
    try {
      f.contentWindow.focus();
      f.contentWindow.print();
      toast('在打印对话框里选「另存为 PDF」');
      return;
    } catch (e) { /* 落到下面的提示 */ }
  }
  toast('浏览器拦了新窗口，请允许弹窗后重试');
}
function exportReportWord() {
  if (!reportDoc) return;
  if (typeof DocExport === 'undefined') { toast('导出模块没加载，刷新页面再试'); return; }
  const bytes = DocExport.docx(reportDoc.md, { title: reportDoc.title });
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = reportDoc.name + '.docx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('已下载：' + reportDoc.name + '.docx');
}


function openReportModal(scope, id, type) {
  const text = reportTextOf(scope, id, type);
  if (text == null) { toast('数据已不存在，无法生成报告'); return; }
  const isProject = scope === 'project';
  const name = isProject ? (projectById(id) || {}).name : (DATA.logs.find(x => x.id === id) || {}).title;
  const typeSeg = isProject
    ? '<div class="seg">' + ['cutover', 'acceptance'].map(k =>
        '<button type="button" class="' + (type === k ? 'active' : '') + '" data-action="report-switch" data-id="' + esc(id) +
        '" data-value="' + k + '">' + ReportGen.TYPES[k] + '</button>').join('') + '</div>'
    : '<span class="rpt-note">数据取自当前记录，改动后重新打开即是最新版</span>';
  const fileBase = (ReportGen.TYPES[type] || '报告') + '_' +
    String(name || '未命名').replace(/[\\/:*?"<>|\s]+/g, '_') + '_' + todayKey();
  reportDocSet(text, fileBase, (ReportGen.TYPES[type] || '报告') + ' · ' + (name || ''));
  const html = modalHead((ReportGen.TYPES[type] || '报告') + ' · ' + esc(name || ''),
    '预览即导出效果：可直接下载 Word（.docx），或打印成 PDF；也可以导出 Markdown 源码') +
    reportBodyHtml(typeSeg) + modalFoot(reportFootHtml());
  openModal(html, 'xl');
  mountReportDoc();
}

async function copyReportText() {
  if (!reportDoc) return;
  copyText(reportDoc.md, '报告源码已复制');
}

function downloadReport() {
  if (!reportDoc) return;
  downloadBlob(reportDoc.md, reportDoc.name + '.md', 'text/markdown;charset=utf-8', false);
  toast('已下载：' + reportDoc.name + '.md');
}

/* ============ 初始化 ============ */
let serverBackupLastOkAt = 0;
function backupReminderHtml() {
  if (DB.status.mode === 'server') {
    /* 服务端模式看服务器最近一次成功备份；状态未读取前不妄报「没备份过」 */
    if (!serverBackupLastOkAt) return '';
    const days = Math.floor((Date.now() - serverBackupLastOkAt) / 86400000);
    if (days > 7) return '<br><b class="text-orange">服务端已 ' + days + ' 天未备份</b> · <a data-action="goto-data">去备份</a>';
    return '';
  }
  const days = BackupCenter.daysSince();
  if (days > 7) return '<br><b class="text-orange">已 ' + days + ' 天未备份</b> · <a data-action="goto-data">去备份</a>';
  if (days < 0 && DATA.projects.length) return '<br><b class="text-orange">还没有备份过</b> · <a data-action="goto-data">去备份</a>';
  return '';
}
function updateStorageHint() {
  const el = document.getElementById('storageHint');
  if (!el) return;
  if (DB.status.mode === 'memory') {
    el.innerHTML = '<b class="text-red">内存模式</b> · SQLite 文件无法落盘，刷新会丢失改动';
    return;
  }
  if (DB.status.mode === 'server') {
    el.innerHTML = '<b>服务端数据库</b> · ' + DATA.projects.length + ' 个项目 / ' + DATA.plans.length + ' 条安排' +
      (DB.status.size ? ' · ' + (DB.status.size / 1024).toFixed(0) + ' KB' : '') +
      (DB.status.savedAt ? '<br>最近写入 ' + fmtTime(DB.status.savedAt) : '') +
      (ACCOUNT.requireLogin === false ? '<br><b class="text-orange">登录保护已关闭</b> · 同一个网络下谁能打开地址谁就能用' : '') +
      backupReminderHtml();
    return;
  }
  el.innerHTML = 'SQLite 数据库 · ' + DATA.projects.length + ' 个项目 / ' + DATA.plans.length + ' 条安排' +
    (DB.status.size ? ' · ' + (DB.status.size / 1024).toFixed(0) + ' KB' : '') +
    (DB.status.savedAt ? '<br>最近写入 ' + fmtTime(DB.status.savedAt) : '') +
    backupReminderHtml();
}
async function boot() {
  applyTheme(storedThemeId(), false);   // 先套主题再渲染，避免首屏闪一下默认配色
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  loadLicRsaKeys();   // v2 加密授权用的设备公钥，刷新后要重新灌回解析器
  await BackupCenter.init();
  let legacyPending = false;
  const stored = await DB.load();
  if (!DB.status.ready) throw new Error(DB.status.error || '数据库尚未就绪');
  if (stored) {
    DATA = finalizeData(normalize(stored));
    DB.status.boot = 'restored';
  } else {
    // 1) 上一版（IndexedDB 行存储）的数据
    const oldRows = await DB.legacy();
    if (oldRows) {
      DATA = finalizeData(normalize(oldRows));
      DB.status.boot = 'legacy';
    } else {
    // 2) 更早的 localStorage 数据
    const legacy = readLegacy();
    if (legacy) {
      DATA = finalizeData(normalize(legacy));
      DB.status.boot = 'migrated';
      try {
        // 旧数据先留一份只读备份；确认写进数据库后再摘除原键，避免数据库不可用时丢数据
        if (!localStorage.getItem(STORAGE_KEY + '_backup')) localStorage.setItem(STORAGE_KEY + '_backup', JSON.stringify(legacy));
        legacyPending = true;
      } catch (e) { /* 隐私模式下写入受限，忽略 */ }
    } else {
      DATA = finalizeData(normalize(seed()));
      DB.status.boot = 'seeded';
    }
    }
  }
  // 老库升级：模板表刚建出来时补一次预置模板；删空过就不再自动加回
  if (!(DATA.templates || []).length && !DATA.templatesSeeded) DATA.templates = defaultTemplates();
  DATA.templatesSeeded = true;
  if (!state.selectedProjectId && DATA.projects.length) state.selectedProjectId = DATA.projects[0].id;
  if (state.selectedProjectId && !DATA.projects.some(p => p.id === state.selectedProjectId)) {
    state.selectedProjectId = (DATA.projects[0] || {}).id || null;
  }
  /* 有 Web 服务时，先把服务端抓到的节假日并进来，首次渲染就是准的 */
  if (DB.status.mode === 'server') {
    await pullServerHolidays();
    await pullAccount();          // 谁在登录：顶栏那个头像按钮要用
  }
  bindEvents();
  render();
  updateStorageHint();
  await DB.save(DATA);
  // 只有真正落到 IndexedDB 里，才把旧版 localStorage 数据摘掉；内存模式必须留着它
  if (legacyPending && DB.status.mode !== 'memory' && !DB.status.error) {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 忽略 */ }
  }
  document.body.dataset.db = DB.status.mode;
  document.body.dataset.boot = DB.status.boot;
  /* 服务端模式由服务器每日备份，浏览器侧不再自动跑本地目录定时备份 */
  if (DB.status.mode !== 'server') BackupCenter.start(createFullBackup);
  holidayAutoBoot();
}
/* ============ 账号（只在 Web 服务模式下存在） ============
 * file:// 直开时没有服务器，也就没有「登录」这回事，整块都跳过。
 *
 * 两条改密码的路，别混：
 *   ① 还记得旧密码 → 这里改（顶栏头像 → 修改密码）
 *   ② 已经登不进来 → 命令行 reset-password.bat，见下面提示
 */
const ACCOUNT = { me: null, users: [], requireLogin: true };

async function pullAccount() {
  if (typeof DB === 'undefined' || DB.status.mode !== 'server') return null;
  try {
    const r = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) {
      ACCOUNT.me = await r.json();
      ACCOUNT.requireLogin = ACCOUNT.me.requireLogin !== false;
    }
  } catch (e) { /* 连不上就当没登录，页面照常能用 */ }
  return ACCOUNT.me;
}

async function loadAccountUsers() {
  try {
    const r = await fetch('/api/users', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      ACCOUNT.users = Array.isArray(j.users) ? j.users : [];
    }
  } catch (e) { ACCOUNT.users = []; }
  return ACCOUNT.users;
}

/* 顶栏那个按钮：首字母头像 + 用户名，比一个笼统的「设置」更容易认。
   关掉登录保护时换成一把开锁 + 「免登录」，一眼能看出现在是敞着的。 */
function accountBtnHtml() {
  if (typeof DB === 'undefined' || DB.status.mode !== 'server' || !ACCOUNT.me) return '';
  const me = ACCOUNT.me;
  if (ACCOUNT.requireLogin === false) {
    return '<button class="btn btn-acct is-open" data-action="account-modal" title="登录保护已关闭，点击可重新打开">' +
      '<span class="acct-ava is-open">' + icon('unlock') + '</span>免登录</button>';
  }
  const initial = String(me.u || '?').slice(0, 1).toUpperCase();
  return '<button class="btn btn-acct" data-action="account-modal" title="账号设置（' +
    (me.role === 'admin' ? '管理员' : '普通用户') + '）">' +
    '<span class="acct-ava">' + esc(initial) + '</span>' + esc(me.u) + '</button>';
}

function accountUsersHtml() {
  const meU = (ACCOUNT.me || {}).u;
  const rows = ACCOUNT.users.map(u => {
    const adm = u.role === 'admin';
    return '<tr>' +
      '<td><b>' + esc(u.u) + '</b>' + (u.u === meU ? '<span class="acct-me">我</span>' : '') + '</td>' +
      '<td>' + (adm ? '<span class="acct-role is-admin">管理员</span>' : '<span class="acct-role">普通用户</span>') + '</td>' +
      '<td class="acct-dim">' + esc(fmtTime(u.createdAt)) + '</td>' +
      '<td class="acct-ops">' +
        '<button class="btn btn-sm btn-ghost" data-action="account-reset" data-u="' + esc(u.u) + '">重置密码</button>' +
        (u.u === meU ? '' : '<button class="btn btn-sm btn-ghost acct-del" data-action="account-del" data-u="' + esc(u.u) + '">删除</button>') +
      '</td></tr>';
  }).join('');
  return '<table class="acct-table"><thead><tr><th>用户名</th><th>角色</th><th>创建时间</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table>';
}

/* 登录保护开关：一个 checkbox 说了算，勾着 = 打开页面要登录。
 * 关掉要二次确认（等于把数据摊给同网段），打开则直接生效；
 * 打开后如果这个浏览器手上没有有效会话，就直接送去登录页，
 * 免得下一次保存才蹦出「请先登录」。 */
async function setLoginGuard(on) {
  if (!on) {
    const yes = await askConfirm('关闭登录保护？\n\n' +
      '关闭后，同一个网络下任何人打开这个地址，都能直接查看和修改全部数据，不需要密码。\n' +
      '只在自己一个人用、而且网络可信（比如家里的电脑）时这么做。\n\n' +
      '账号不会被删除，随时可以在同一个位置再打开。');
    if (!yes) return false;
  }
  try {
    const r = await fetch('/api/settings', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requireLogin: on })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast('设置失败：' + (j.error || ('HTTP ' + r.status)), 'warn'); return false; }
  } catch (e) { toast('设置失败：' + e.message, 'warn'); return false; }

  ACCOUNT.requireLogin = on;
  ACCOUNT.me = null;
  await pullAccount();
  render();
  if (on && !ACCOUNT.me) {
    /* 刚锁上门，而这个浏览器没有有效登录态 —— 直接去登录页，别让人乱点 */
    toast('已打开登录保护，请用账号密码登录');
    location.href = '/login?next=' + encodeURIComponent(location.pathname);
    return true;
  }
  toast(on ? '已打开登录保护：打开页面要输账号密码了'
           : '已关闭登录保护：打开地址就能直接用，不用输密码');
  if (ACCOUNT.me) openMyAccountModal();
  return true;
}

/* 免登录模式下点顶栏那个「免登录」看到的面板：
   不摆改密码 / 账号管理（这时候没有「当前登录的人」），只留一个重新上锁的入口 */
function openNoLoginModal() {
  const n = (ACCOUNT.me && ACCOUNT.me.users) || 0;
  const html = modalHead('账号', '登录保护已关闭 · 打开即用') +
    '<div class="modal-body">' +
      '<div class="acct-open-note">' +
        '<b>现在打开这个地址不需要密码</b>' +
        '<span>同一个网络下，任何人打开地址都能直接看和改全部数据。本机自用、或者只在可信的家里 / 办公室里用没问题；' +
        '连公共 Wi-Fi、或者别的同事也能碰到这个地址时，建议把登录保护打开。</span>' +
      '</div>' +
      '<div class="acct-sec">' +
        '<div class="acct-h"><b>登录保护</b><span>' +
          (n ? '现有 ' + n + ' 个账号，密码没动过，重新打开后照原样登录' : '还没有账号，先启动服务会自动建一个 admin') +
        '</span></div>' +
        '<label class="acct-switch">' +
          '<input type="checkbox" data-action="login-guard">' +
          '<span class="acct-switch-tx">' +
            '<b>打开页面需要登录</b>' +
            '<span class="acct-switch-sub">勾上就立刻生效。忘了密码的话，到服务那台电脑双击 <code>reset-password.bat</code> 重置。</span>' +
          '</span>' +
        '</label>' +
      '</div>' +
      '<div class="acct-recover">' +
        '<b>数据不会因为不登录就没保障</b>' +
        '<span>账号只是门锁，数据一直存在服务器磁盘的 <code>data/workbench.sqlite</code> 里。' +
          '就算把登录保护关掉、甚至把 <code>users.json</code> 删了，数据也一个字节都不会少；' +
          '重新打开登录保护时照常用账号密码进。</span>' +
      '</div>' +
    '</div>' +
    '<div class="modal-foot">' +
      '<button class="btn" data-action="close-modal">关闭</button>' +
    '</div>';
  openModal(html, true);
}

async function openMyAccountModal() {
  if (typeof DB === 'undefined' || DB.status.mode !== 'server') {
    toast('当前是本地文件模式（file:// 直开），没有登录账号', 'warn');
    return;
  }
  if (!ACCOUNT.me) await pullAccount();
  if (!ACCOUNT.me) { toast('取不到登录信息，刷新页面再试', 'warn'); return; }
  if (ACCOUNT.requireLogin === false) { openNoLoginModal(); return; }
  const me = ACCOUNT.me;
  const isAdmin = me.role === 'admin';
  if (isAdmin) await loadAccountUsers();

  const html = modalHead('账号', '当前登录：' + esc(me.u) + ' · ' + (isAdmin ? '管理员' : '普通用户')) +
    '<div class="modal-body">' +

      '<div class="acct-sec">' +
        '<div class="acct-h"><b>修改密码</b><span>改完当前会话仍然有效，不用重新登录</span></div>' +
        '<form id="formAccountPw">' +
          '<div class="form-grid">' +
            '<div class="field"><label>旧密码</label>' +
              '<input name="old" type="password" autocomplete="current-password" required placeholder="当前在用的密码"></div>' +
            '<div class="field"><label>新密码</label>' +
              '<input name="next" type="password" autocomplete="new-password" required placeholder="至少 6 位">' +
              '<div class="field-hint">建议字母 + 数字 + 符号混排；别和别的系统用同一个</div></div>' +
            '<div class="field"><label>确认新密码</label>' +
              '<input name="next2" type="password" autocomplete="new-password" required placeholder="再输一次"></div>' +
          '</div>' +
          '<div class="acct-actions">' +
            '<button type="submit" class="btn btn-primary">保存新密码</button>' +
          '</div>' +
        '</form>' +
      '</div>' +

      (isAdmin
        ? '<div class="acct-sec">' +
            '<div class="acct-h"><b>账号管理</b><span>团队共用同一份数据，账号只决定「谁能进、谁改了什么」</span></div>' +
            accountUsersHtml() +
            '<form id="formAccountAdd" class="acct-add">' +
              '<input name="u" placeholder="用户名 2–20 位" required autocomplete="off">' +
              '<input name="p" type="password" placeholder="初始密码 ≥6 位" required autocomplete="new-password">' +
              '<select name="role"><option value="member">普通用户</option><option value="admin">管理员</option></select>' +
              '<button type="submit" class="btn btn-sm">+ 新增账号</button>' +
            '</form>' +
          '</div>'
        : '') +

      (isAdmin
        ? '<div class="acct-sec">' +
            '<div class="acct-h"><b>登录保护</b><span>自己一个人用、不想每次输密码，可以关掉</span></div>' +
            '<label class="acct-switch">' +
              '<input type="checkbox" data-action="login-guard" checked>' +
              '<span class="acct-switch-tx">' +
                '<b>打开页面需要登录</b>' +
                '<span class="acct-switch-sub">关掉后，同一个网络下谁能打开这个地址，谁就能看和改全部数据。' +
                  '账号不会删，随时能再打开，密码也不变。数据始终在 <code>data/workbench.sqlite</code> 里，不受这个开关影响。</span>' +
              '</span>' +
            '</label>' +
          '</div>'
        : '') +

      '<div class="acct-recover">' +
        '<b>忘了密码、已经登不进来？</b>' +
        '<span>页面这条路走不通（要旧密码才行）。到服务所在的电脑上双击 <code>reset-password.bat</code>，' +
          '或在命令行跑 <code>node tools/reset-password.cjs 用户名</code>，会直接改掉密码并打印出来。' +
          '服务不用重启，改完立刻生效，原来登录的会话会被踢下线。' +
          '要是连账号都不想用了，双击 <code>登录保护.bat</code> 可以直接把登录关掉。</span>' +
      '</div>' +
    '</div>' +
    '<div class="modal-foot">' +
      '<button class="btn btn-ghost" data-action="account-logout">退出登录</button>' +
      '<button class="btn" data-action="close-modal">关闭</button>' +
    '</div>';

  openModal(html, true);
}

/* 管理员重置别人的密码：不要求旧密码，所以走 /api/users/reset */
async function accountResetPw(u) {
  if (!u) return;
  const np = window.prompt('给「' + u + '」设置新密码（至少 6 位）：\n留空取消', '');
  if (np == null) return;
  if (String(np).length < 6) { toast('新密码至少 6 位', 'warn'); return; }
  try {
    const r = await fetch('/api/users/reset', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: u, p: np })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast('重置失败：' + (j.error || ('HTTP ' + r.status)), 'warn'); return; }
    toast('已重置「' + u + '」的密码，请把新密码告诉他');
    openMyAccountModal();
  } catch (e) { toast('重置失败：' + e.message, 'warn'); }
}

async function accountDel(u) {
  if (!u) return;
  if (!window.confirm('删除账号「' + u + '」？\n\n他登录后产生的记录不会删，只是从此进不来了。')) return;
  try {
    const r = await fetch('/api/users/delete', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: u })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast('删除失败：' + (j.error || ('HTTP ' + r.status)), 'warn'); return; }
    toast('已删除账号「' + u + '」');
    openMyAccountModal();
  } catch (e) { toast('删除失败：' + e.message, 'warn'); }
}

async function accountLogout() {
  try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch (e) { /* 忽略 */ }
  /* 登录页由服务端出，直接跳过去比在页面里擦状态干净 */
  location.href = '/login';
}

document.addEventListener('db:conflict', e => {
  const v = (e.detail && e.detail.version) || 0;
  toast('数据刚被别人改过（服务端版本 ' + v + '），这次保存已拦下。刷新页面看到最新内容后再改', 'warn', 7000);
});
document.addEventListener('db:saved', () => {
  updateStorageHint();
});
document.addEventListener('backup:done', () => {
  updateStorageHint();
  const summary = document.getElementById('backupScheduleStatus');
  const st = BackupCenter.getState();
  if (summary) summary.textContent = '下次执行：' + fmtTime(BackupCenter.nextRunAt()) +
    '；上次定时成功日期：' + st.lastScheduledDay.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
});
document.addEventListener('backup:warning', e => {
  toast((e.detail && e.detail.warning) || '新备份成功，历史清理未完成', 'warn', 7000);
  if (state.view === 'data') render();
});
document.addEventListener('backup:error', e => {
  toast('定时备份失败：' + ((e.detail && e.detail.error) || '未知错误'));
  if (state.view === 'data') render();
  updateStorageHint();
});
boot().catch(error => {
  document.getElementById('storageHint').textContent = '数据库读取失败，已停止初始化和写入';
  const content = document.getElementById('content');
  content.textContent = '未载入示例数据，也未切换到本机存储。请检查服务与登录状态后重新打开：' + error.message;
  const rescue = document.createElement('button');
  rescue.className = 'btn'; rescue.textContent = '先导出本浏览器原件（不刷新）';
  rescue.addEventListener('click', exportBrowserOriginals); content.appendChild(rescue);
});
