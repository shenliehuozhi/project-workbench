/* 项目工作台 · 结算纯逻辑模块
 *
 * 从 app.js 抽出的结算 / 时段工时 / 复核状态机：不碰 DOM、不写日志、不依赖
 * 页面全局量，所有数据都从参数传入，因此可以在 Node 里直接跑单测
 * （tests/run-tests.cjs）。
 *
 * 约定：
 *   - 纯函数不改入参；会改 data 的（setSlotHours / dropEmptySlots /
 *     syncHoursMirror）只改 data，事件留痕由 app.js 的包装层负责。
 *   - 常量（REVIEW_KEYS / HOURS_BY_PERIOD 等）与 app.js 里的同名常量保持
 *     一致：app.js 那份用于界面渲染，这里这份只用于计算。
 */
'use strict';

const SettleCore = (function () {
  const SLOT_SEP = '@';
  /* 三项的先后就是复核的顺序：先派单，再确认打卡，最后填工时 —— 没派单、没打卡的工时不算有效工时 */
  const REVIEW_KEYS = ['dispatch', 'checkin', 'hours'];
  /* 三项各自的人工结论存在哪个字段：
     打卡沿用 checkin；工时 / 派单的结论单独存（hoursRv / dispatchRv），
     和「工时数值」「批次状态」互不覆盖 —— 有结论就按结论，没结论才用自动推断。
     老数据里派单的「不派单」记在 dispatch，取值时兜底读它。 */
  const REVIEW_FIELD = { checkin: 'checkin', hours: 'hoursRv', dispatch: 'dispatchRv', ot: 'otRv', leaveSlip: 'leaveRv' };
  const HOURS_BY_PERIOD = { morning: 4, afternoon: 4, evening: 4, allday: 8 };
  const PERIOD_KEYS = Object.keys(HOURS_BY_PERIOD);

  const periodOf = p => (p && PERIOD_KEYS.indexOf(p.period) >= 0) ? p.period : 'allday';

  /* ---- 三项复核的基础取值 ----
   * 状态是互斥单选，只有 yes「已…」算通过；其余都是未满足，界面一律标红：
   *   dispatch: yes 已派单 / no 未派单 / unapplied 未申请（还没走派单流程的初始态）
   *   checkin : yes 已打卡 / makeup 已补卡（当天漏打、事后补录，也算通过）/
   *             no 未打卡 / pending 待确认（还没核对考勤的初始态）
   *   hours   : yes 已填写 / no 未填写
   * 'auto' 不是状态，只表示「还没人表态」，读的时候按事实推断；没事实就落回初始态。
   * 老数据兼容：'na'（不适用 / 不派单）并入 yes；'' / 非法值交回自动推断。 */
  const RV_INITIAL = { dispatch: 'unapplied', checkin: 'pending', hours: 'no', ot: 'pending', leaveSlip: 'pending' };
  const reviewInitialOf = key => RV_INITIAL[key] || 'no';
  const reviewFieldOf = key => REVIEW_FIELD[key] || key;
  const reviewOf = (p, key) => {
    if (!p) return 'auto';
    const f = reviewFieldOf(key);
    const v = p[f];
    if (v === 'yes' || v === 'na') return 'yes';
    if (v === 'no') return 'no';
    if (v === 'none') return 'none';              // 「无需申请 / 无需提交」专用：由人显式选，不当缺省值
    if (v === 'makeup' && key === 'checkin') return 'makeup';   // 已补卡：只对打卡这一项有效
    if (v === RV_INITIAL[key]) return v;          // 额外状态只在自己那一项有效
    const legacy = f !== key ? p[key] : undefined;
    if (legacy === 'yes' || legacy === 'na') return 'yes';
    if (legacy === 'no') return 'no';
    if (legacy === RV_INITIAL[key]) return legacy;
    return 'auto';
  };
  /* 加班申领结论：没表过态一律显示「待确认」，不预设「已申请」也不预设「未申请」 */
  const otApplyStateOf = p => {
    const v = reviewOf(p, 'ot');
    return OT_APPLY[v] ? v : 'pending';
  };
  /* 请假条结论：和加班申请同构，也在考勤记录里确认，不预设已提交。
     它不进复核、不进结算，纯粹是「别忘了打请假条」的提醒与留痕。 */
  const leaveSlipStateOf = p => {
    const v = reviewOf(p, 'leaveSlip');
    return LEAVE_SLIP[v] ? v : 'pending';
  };
  /* 派单一律要过：不再有「不派单」这种免检状态，真不需要派单的走「手动确认 + 已处置」 */
  const dispatchNeeded = () => true;

  /* ---- 时段工时槽：一个「日期 + 时段」只有一份工时，同段多条安排共用 ---- */
  const slotKeyOf = (date, period) => String(date || '') + SLOT_SEP + String(period || 'allday');
  const slotKey = p => slotKeyOf(p && p.date, periodOf(p));
  function slotOf(data, p) {
    if (!p) return null;
    const k = slotKey(p);
    return (data.slots || []).find(s => s && s.id === k) || null;
  }
  function slotHours(data, p) {
    const s = slotOf(data, p);
    if (s) return Number(s.hours) > 0 ? Number(s.hours) : 0;
    return Number(p && p.hours) > 0 ? Number(p.hours) : 0;   // 尚未迁移的旧数据兜底
  }
  function slotPlans(data, p) {
    if (!p) return [];
    const k = slotKey(p);
    return (data.plans || []).filter(x => slotKey(x) === k);
  }
  /* 同段里第一条作为工时填写位，其余行只读展示 */
  function isSlotLeader(list, p) {
    const k = slotKey(p);
    const first = (list || []).find(x => slotKey(x) === k);
    return !first || first.id === p.id;
  }
  /* 写工时核心：落到时段槽 + 同步同段所有安排的镜像值 + 作废这些条的复核确认。
     返回变化信息，事件留痕由调用方做。 */
  function setSlotHours(data, p, h) {
    if (!p) return { v: 0, prev: 0, key: '', peerCount: 0, changed: false };
    const key = slotKey(p);
    const v = Number(h) > 0 ? Math.min(24, Number(h)) : 0;
    const peers = slotPlans(data, p);
    const prev = slotHours(data, p);
    if (v > 0) {
      const ex = (data.slots || []).find(s => s && s.id === key);
      if (ex) ex.hours = v;
      else {
        data.slots = data.slots || [];
        data.slots.push({ id: key, date: p.date, period: periodOf(p), hours: v });
      }
    } else {
      data.slots = (data.slots || []).filter(s => s && s.id !== key);
    }
    peers.forEach(x => {
      if (Number(x.hours) !== v) { x.hours = v; x.confirmedAt = null; }
    });
    return { v: v, prev: prev, key: key, peerCount: peers.length, changed: prev !== v };
  }
  /* 时段工时填报情况：分子已填时段数，分母总时段数（不是安排条数） */
  function slotFillStats(data, plans) {
    const map = {};
    plans.forEach(p => { const k = slotKey(p); if (!map[k]) map[k] = slotHours(data, p); });
    const keys = Object.keys(map);
    return { total: keys.length, filled: keys.filter(k => map[k] > 0).length };
  }
  /* 清理已经没有安排引用的时段槽 */
  function dropEmptySlots(data) {
    const used = {};
    (data.plans || []).forEach(p => { used[slotKey(p)] = 1; });
    data.slots = (data.slots || []).filter(x => x && used[x.id]);
  }
  /* 落盘前把镜像补正：槽位是权威，plan.hours 跟着走 */
  function syncHoursMirror(data) {
    const map = {};
    (data.slots || []).forEach(s => { if (s && s.id) map[s.id] = s; });
    (data.plans || []).forEach(p => {
      const k = slotKey(p);
      let s = map[k];
      if (!s && Number(p.hours) > 0) {
        s = { id: k, date: p.date, period: periodOf(p), hours: Math.min(24, Number(p.hours)) };
        data.slots = data.slots || [];
        data.slots.push(s); map[k] = s;
      }
      p.hours = s ? (Number(s.hours) || 0) : 0;
    });
  }
  const hoursOf = (data, p) => {
    const h = slotHours(data, p);
    if (h > 0) return h;
    return HOURS_BY_PERIOD[periodOf(p)] || 8;
  };
  const hoursFilled = (data, p) => slotHours(data, p) > 0;
  /* 打卡通过 = 已打卡 或 已补卡（当天确实在岗，只是漏打后补录）。
     补卡要留痕、但不该拦住结算，也不该算成缺打卡。 */
  const CHECKIN_OK = ['yes', 'makeup'];
  const checkinOk = p => CHECKIN_OK.indexOf(reviewOf(p, 'checkin')) >= 0;

  /* ---- 请假 ----
   * 请假也是「某天某个时段这个人不在」，所以照样占一条安排、照样占一个时段槽
   * （不然那天就是空的，月底会显示「没填工时」）。但它不是项目工作：
   *   · 不挂项目 → 不参与派单批次、不进项目工时结算
   *   · 不需要派单 / 打卡 / 复核 → 不计入复核进度，否则月底永远差几条
   *   · 不计入完成率
   * 老数据没有 kind 字段，一律按正常工作处理。 */
  const LEAVE_TYPES = { personal: '事假', sick: '病假', annual: '年假', comp: '调休', other: '其他' };
  const isLeave = p => !!(p && p.kind === 'leave');
  const leaveTypeOf = p => (p && LEAVE_TYPES[p.leaveType]) ? p.leaveType : 'personal';
  const leaveLabel = p => LEAVE_TYPES[leaveTypeOf(p)];
  const workOnly = plans => (plans || []).filter(p => !isLeave(p));

  /* ---- 加班 ----
   * 和请假同构：也是 plan 上的一个标记，但不是「不在岗」，而是「在正常工时之外还在干」。
   * 所以加班照样挂项目、照样要派单 / 打卡 / 工时，只是复核时多一道：
   *   「这次加班是否走过申请」。加班本身不改工时口径（工时还是那个时段槽），
   *   改的是复核结论 —— 没申请也要能签，但必须显式确认「已处置」。
   * 三档分类跟着日期走：法定节假日（3 倍）/ 休息日（2 倍）/ 工作日（1.5 倍），
   * 与考勤口径一致，导出时能直接分档统计。 */
  const OT_KINDS = { workday: '工作日加班', restday: '休息日加班', holiday: '法定节假日加班' };
  const isOt = p => !!(p && p.ot);
  const otKindOf = p => (p && OT_KINDS[p.otKind]) ? p.otKind : 'workday';
  const otLabel = p => OT_KINDS[otKindOf(p)];
  /* 加班申请这一项的四种结论：已申请 / 未申请 / 无需申请 / 待确认（还没核对）。
   * 「无需申请」也算满足 —— 内部调班、客户现场突发这类本来就没有申请单，
   * 但它必须是人显式选的，不能靠默认值蒙过去。 */
  const OT_APPLY = {
    yes: '已申请', no: '未申请', none: '无需申请', pending: '待确认'
  };
  /* 请假条四种结论：已提交 / 未提交 / 无需提交 / 待确认（还没核对）。
     「无需提交」必须人显式选，不能靠默认值蒙过去 —— 默认一律待确认。 */
  const LEAVE_SLIP = {
    yes: '已提交', no: '未提交', none: '无需提交', pending: '待确认'
  };


  /* ---- 退场：取消 / 顺延 ----
   * 一条安排标了「取消」或「顺延」，当天就不再是一条待办：
   *   · 取消 = 这事不做了（或转成了待办），当天没有投入
   *   · 顺延 = 这条活已经挪到别的日期，目标日另有新安排（carryFrom 指回来），
   *            原条若还留在当天算，同一件事会被数两次
   * 但记录本身要留：月底对账要看「原本排在哪天、挪去了哪」，连续顺延次数也要
   * 顺着 carryFrom 往上数。所以数据留痕、视图退场、统计剔除，三件事分开。
   */
  const RETIRE_STATUS = ['cancel', 'carry'];
  const isRetired = p => RETIRE_STATUS.indexOf(statusOf(p)) >= 0;
  /* 真正要干的活：排除请假、取消、顺延。
   * 顺延链天然只算链尾 —— 原条是 carry 被剔除，一次活顺延三次也只在分母里出现一次。 */
  const effectivePlans = plans => (plans || []).filter(p => !isLeave(p) && !isRetired(p));
  /* 退场了多少条、按什么原因：复核页那条说明用它 */
  function retiredStats(plans) {
    const list = workOnly(plans).filter(isRetired);
    const st = { total: list.length, cancel: 0, carry: 0, handoff: 0, items: list };
    list.forEach(p => {
      const r = resultOf(p);
      if (r === 'carry') st.carry += 1;
      else {
        st.cancel += 1;
        if (p && p.feedback && p.feedback.cause === 'handoff') st.handoff += 1;
      }
    });
    return st;
  }
  /* 请假汇总：条数按类型 / 按人，工时按「日期 + 时段」去重；
     同时按请假条结论分四档，给考勤记录页的待补提醒与筛选计数用。 */
  function leaveStats(data, plans) {
    const list = (plans || []).filter(isLeave);
    const st = { total: list.length, byType: {}, byPerson: {}, slots: 0, hours: 0, days: {},
      bySlip: { yes: 0, no: 0, none: 0, pending: 0 },
      slipDone: 0, slipMissing: 0, slipPending: 0, slipTodo: 0 };
    const seen = {};
    list.forEach(p => {
      const t = leaveTypeOf(p);
      st.byType[t] = (st.byType[t] || 0) + 1;
      (p.staffIds || []).forEach(id => { st.byPerson[id] = (st.byPerson[id] || 0) + 1; });
      if (p.date) st.days[p.date] = 1;
      const k = slotKey(p);
      if (!seen[k]) { seen[k] = 1; st.slots += 1; }
      const slip = leaveSlipStateOf(p);
      st.bySlip[slip] = (st.bySlip[slip] || 0) + 1;
      if (slip === 'yes' || slip === 'none') st.slipDone += 1;
      if (slip === 'no') st.slipMissing += 1;
      if (slip === 'pending') st.slipPending += 1;
    });
    st.slipTodo = st.slipMissing + st.slipPending;
    Object.keys(seen).forEach(k => {
      const at = k.lastIndexOf(SLOT_SEP);
      st.hours += hoursOf(data, { date: k.slice(0, at), period: k.slice(at + 1) });
    });
    st.dayCount = Object.keys(st.days).length;
    return st;
  }
  /* 加班汇总：条数按档 / 按人，工时按「日期 + 时段」去重（同段多条只算一份），
     并按申请结论分成 已申请 / 未申请 / 无需申请 / 待确认 四档，供台账与复核 KPI 用。 */
  function otStats(data, plans) {
    const list = (plans || []).filter(isOt);
    const st = { total: list.length, hours: 0, slots: 0, days: {}, dayCount: 0,
      byKind: {}, byPerson: {}, byApply: { yes: 0, no: 0, none: 0, pending: 0 },
      appliedTotal: 0, unapplied: 0, needConfirm: 0, noStaff: 0 };
    const seen = {};
    list.forEach(p => {
      const k = otKindOf(p);
      st.byKind[k] = (st.byKind[k] || 0) + 1;
      const staff = p.staffIds || [];
      if (!staff.length) st.noStaff += 1;
      staff.forEach(id => { st.byPerson[id] = (st.byPerson[id] || 0) + 1; });
      if (p.date) st.days[p.date] = 1;
      const sk = slotKey(p);
      if (!seen[sk]) { seen[sk] = 1; st.slots += 1; }
      const ap = otApplyStateOf(p);
      st.byApply[ap] = (st.byApply[ap] || 0) + 1;
      if (ap === 'yes') st.appliedTotal += 1;
      if (ap === 'no') st.unapplied += 1;
      if (ap === 'pending') st.needConfirm += 1;
    });
    Object.keys(seen).forEach(k => {
      const at = k.lastIndexOf(SLOT_SEP);
      st.hours += hoursOf(data, { date: k.slice(0, at), period: k.slice(at + 1) });
    });
    st.dayCount = Object.keys(st.days).length;
    return st;
  }

  /* ---- 派单批次：一次申请 = 一个批次，按「月份 + 项目经理」归集 ---- */
  const batchesOf = data => (data.batches || []);
  const batchById = (data, id) => batchesOf(data).find(b => b && b.id === id) || null;
  const batchOfPlan = (data, p) => (p && p.batchId) ? batchById(data, p.batchId) : null;
  function planStage(data, p) {
    const b = batchOfPlan(data, p);
    if (!b) return 'none';
    if (b.status === 'dispatched') return 'dispatched';
    if (b.status === 'sent') return 'applied';
    return 'draft';
  }
  function dispatchOk(data, p) {
    if (!dispatchNeeded(p)) return true;
    // 以「派单」这一项的结论为准：人工标了已派单就算数，没标才看批次走到哪一步
    return reviewStateOf(data, p, 'dispatch') === 'yes';
  }
  function managerKeyOfPlan(data, p) {
    const proj = (data.projects || []).find(x => x.id === p.projectId);
    const mid = proj && proj.managerId && (data.people || []).some(x => x.id === proj.managerId)
      ? proj.managerId : '';
    return mid || (proj && proj.manager ? 'n:' + proj.manager : '__none');
  }
  function batchesFor(data, month, managerId) {
    return batchesOf(data).filter(b => b && b.month === month && (b.managerId || '') === (managerId || ''))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  function activeBatchOf(data, month, managerId) {
    return batchesFor(data, month, managerId).filter(b => b.status !== 'dispatched')[0] || null;
  }

  /* ---- 复核状态机 ----
   * 表过态就以人选的为准（三项互斥，只能占一个）；没表态时按事实推断
   * （工时填了 / 批次已申请），没有事实就显示这一项的初始态（未申请 / 待确认）。 */
  function reviewStateOf(data, p, key) {
    const manual = reviewOf(p, key);
    if (manual !== 'auto') return manual;
    if (key === 'checkin') return reviewInitialOf('checkin');           // 打卡没有可推断的事实 → 待确认
    /* 工时这一项是人工结论：填了「预计耗时」不等于已经核对，数字只是预估值，
       不能自动把结论改成「已填写」——那会在复核里制造一个没核实过的签字。 */
    if (key === 'hours') return reviewInitialOf('hours');
    if (key === 'ot') return reviewInitialOf('ot');                     // 加班申请只能人填，不推断
    const s = planStage(data, p);
    return (s === 'applied' || s === 'dispatched') ? 'yes' : reviewInitialOf('dispatch');
  }
  /* 只有「已…」才算这一项过了；「未…」「未申请」「待确认」都算没满足。
   * 加班的「无需申请」也算过 —— 它本身是明确的结论，不是缺省值。
   * 打卡的「已补卡」也算过 —— 当天在岗，只是事后补录。
   * 注意：rvOk('ot', ...) 现在只给提醒筛选和台账统计用，不再进签字门槛
   * （签字门槛固定三项，见 REVIEW_GATE_KEYS）。 */
  const RV_OK = { ot: ['yes', 'none'], checkin: CHECKIN_OK };
  const rvOk = (key, s) => {
    if (typeof key !== 'string' || s === undefined) { s = key; key = ''; }   // 兼容旧的单参调用
    return (RV_OK[key] || ['yes']).indexOf(s) >= 0;
  };
  /* 复核固定三项：派单 / 打卡 / 工时。加班申请不进工作复核，
   * 它在「考勤记录 → 加班」里确认，所以不能塞进 REVIEW_KEYS（否则统计分母全错）。
   * 保留 reviewKeysOf 这个入口供界面与旧调用方使用，但不再按加班加项。 */
  const reviewKeysOf = p => REVIEW_KEYS;
  const REVIEW_GATE_KEYS = REVIEW_KEYS;
  const reviewComplete = (data, p) => REVIEW_GATE_KEYS.every(k => rvOk(k, reviewStateOf(data, p, k)));
  /* 「三项全初始」= 派单未申请 / 打卡待确认 / 工时未填写，且没走过批次。
   * 这表示这条安排还一次都没核对过，可以直接一键三项全设为「已」。
   * 工时数值是「预计耗时」，填了它不代表核对过，所以不再把「填过数字」当成分界线；
   * 只要动过任一项结论（切到别的结论、进了批次），就说明已进入处理流程，
   * 未齐必须走「手动确认」，不能再用一键代填。 */
  const reviewInitial = (data, p) => !!p &&
    REVIEW_GATE_KEYS.every(k => reviewStateOf(data, p, k) === reviewInitialOf(k)) &&
    planStage(data, p) === 'none';
  const isConfirmed = p => !!p.confirmedAt;
  /* 复核确认之后，派单 / 打卡 / 工时的结论就是签过字的结果，一律冻结；
   * 只有把复核状态改回「未确认」（撤销确认）才能再动。纯函数，UI 与批量路径都读它。 */
  const reviewLocked = p => !!(p && p.confirmedAt);
  const confirmMissing = (data, p) => REVIEW_GATE_KEYS.filter(k => !rvOk(k, reviewStateOf(data, p, k)));
  const canConfirm = (data, p) => reviewComplete(data, p);
  function reviewStats(data, plans) {
    const retired = retiredStats(plans).total;
    plans = effectivePlans(plans);        // 请假不进复核；取消 / 顺延当天已退场，也不进
    const st = { total: plans.length, retired: retired };
    REVIEW_KEYS.forEach(k => {
      /* yes 是「这一项过了」的条数（打卡把已补卡一起算进去），不是只看字面的「已」 */
      const yes = plans.filter(p => rvOk(k, reviewStateOf(data, p, k))).length;
      const no = plans.length - yes;
      st[k] = { yes: yes, no: no, rate: plans.length ? Math.round(yes / plans.length * 100) : 0 };
    });
    /* 打卡里有多少条是补的：不算缺口，但月底对账要看得见 */
    st.checkin.makeup = plans.filter(p => reviewStateOf(data, p, 'checkin') === 'makeup').length;
    /* 加班单独一档：分母只算打了加班标记的安排，不能混进总条数，
       否则「已申请率」会被一堆没加班的安排稀释成好看的数字。 */
    const otPlans = plans.filter(isOt);
    const otOk = otPlans.filter(p => rvOk('ot', reviewStateOf(data, p, 'ot'))).length;
    st.ot = {
      total: otPlans.length, yes: otOk, no: otPlans.length - otOk,
      unapplied: otPlans.filter(p => reviewStateOf(data, p, 'ot') === 'no').length,
      pending: otPlans.filter(p => reviewStateOf(data, p, 'ot') === 'pending').length,
      rate: otPlans.length ? Math.round(otOk / otPlans.length * 100) : 0
    };
    st.complete = plans.filter(p => reviewComplete(data, p)).length;
    st.confirmed = plans.filter(p => isConfirmed(p)).length;
    st.ready = plans.filter(p => !isConfirmed(p) && canConfirm(data, p)).length;  // 各项齐了，等确认
    st.pending = plans.length - st.confirmed;                                    // 口径：确认了才算复核完成
    st.bad = plans.filter(p => REVIEW_GATE_KEYS.some(k => !rvOk(k, reviewStateOf(data, p, k)))).length;
    st.manual = plans.filter(p => isConfirmed(p) && p.confirmMode === 'manual').length;
    st.done = st.confirmed;
    st.rate = st.total ? Math.round(st.done / st.total * 100) : 0;
    return st;
  }

  /* ---- 结算状态 ---- */
  function settleOf(data, p) {
    const miss = [];
    if (!dispatchOk(data, p)) miss.push('dispatch');
    if (!checkinOk(p)) miss.push('checkin');
    if (!rvOk(reviewStateOf(data, p, 'hours'))) miss.push('hours');
    const stage = planStage(data, p);
    let key;
    if (!miss.length) key = stage === 'dispatched' ? 'settled' : stage === 'applied' ? 'applied' : 'ready';
    else if (miss.length > 1) key = 'multi';
    else key = miss[0] === 'dispatch' ? 'noDispatch' : miss[0] === 'hours' ? 'noHours' : 'noCheckin';
    return { key: key, miss: miss, stage: stage };
  }
  function settleStats(data, plans) {
    const retired = retiredStats(plans).total;
    plans = effectivePlans(plans);         // 请假 / 取消 / 顺延都不进项目工时结算
    const st = { total: plans.length, retired: retired, ready: 0, applied: 0, settled: 0, miss: { dispatch: 0, hours: 0, checkin: 0 },
      multi: 0, hoursFilled: 0, hoursShould: 0, hoursAtRisk: 0, hoursReady: 0, hoursSettled: 0, dispatchApplied: 0 };
    // 工时按「日期 + 时段」去重：同段多条安排只计一次，否则月底结算会重复
    const counted = {};
    plans.forEach(p => {
      const s = settleOf(data, p);
      if (s.key === 'ready') st.ready += 1;
      else if (s.key === 'applied') st.applied += 1;
      else if (s.key === 'settled') st.settled += 1;
      else if (s.miss.length > 1) st.multi += 1;
      s.miss.forEach(k => { st.miss[k] += 1; });
      const k = slotKey(p);
      const h = slotHours(data, p);
      if (!counted[k]) {
        counted[k] = 1;
        if (h > 0) st.hoursFilled += h;
        st.hoursShould += hoursOf(data, p);
        if (h > 0 && !checkinOk(p)) st.hoursAtRisk += h;
        if (['ready', 'applied', 'settled'].indexOf(s.key) >= 0) st.hoursReady += h;
        if (s.key === 'settled') st.hoursSettled += h;
      }
      if (dispatchNeeded(p) && dispatchOk(data, p)) st.dispatchApplied += 1;
    });
    st.slots = Object.keys(counted).length;
    st.done = st.settled;
    st.rate = st.total ? Math.round((st.ready + st.applied + st.settled) / st.total * 100) : 0;
    return st;
  }

  /* ================= 工作反馈：状态即结果，挂在每条安排上 =================
   * 一条安排只有一份状态（未开始 / 已完成 / 部分 / 顺延 / 取消），
   * 说明、原因、支持人存在 plan.feedback 上；不再有「一天一条日报」那一层。 */
  const RESULTS = ['done', 'part', 'carry', 'cancel'];
  function statusOf(p) {
    if (!p) return 'todo';
    return p.status === 'todo' || RESULTS.indexOf(p.status) >= 0 ? p.status : 'todo';
  }
  /* 有结果的四种状态算「交代过」，未开始算没交代 */
  function resultOf(p) {
    const s = statusOf(p);
    return RESULTS.indexOf(s) >= 0 ? s : '';
  }
  function resultFilled(p) { return !!resultOf(p); }
  /* 顺延和取消这两种结果，当天基本没有投入，工时不该按计划时长算 */
  function resultNoHours(p) {
    const r = resultOf(p);
    return r === 'carry' || r === 'cancel';
  }
  function feedbackOf(p) {
    return p && p.feedback && typeof p.feedback === 'object' ? p.feedback : null;
  }
  /* 交代过没有：改过状态，或者写过反馈说明 */
  function feedbackFilled(p) {
    if (resultFilled(p)) return true;
    const f = feedbackOf(p);
    return !!(f && String(f.note || '').trim());
  }
  /* ---- 续做链：一项工作分几天做，用 continueFrom 串起来 ----
   * 顺延链天然只算链尾（原条 carry 退场）；续做不一样：父段是「部分」，有真实产出，
   * 不能像顺延那样直接退场，但也不能让一条活被算成两三条。
   * 所以统计时按根把整条链并成一组，只看链尾的结果：
   *   链尾完成 → 整条算完成（把之前部分扣的 0.5 补回来）
   *   链尾部分 → 算 0.5；链尾顺延 / 取消 → 退场
   *   链尾不在本次统计范围内（跨周 / 跨月）→ 按范围内的最后一段算，别把下周的活算进本周。 */
  function chainIndexOf(p, data) {
    let n = 0, cur = p, seen = {}, guard = 0;
    const all = (data && data.plans) || [];
    while (cur && cur.continueFrom && !seen[cur.id] && guard < 30) {
      seen[cur.id] = 1; guard += 1; n += 1;
      cur = all.find(x => x.id === cur.continueFrom) || null;
    }
    return n;
  }
  function chainRootOf(p, data) {
    let cur = p, seen = {}, guard = 0;
    const all = (data && data.plans) || [];
    while (cur && cur.continueFrom && !seen[cur.id] && guard < 30) {
      seen[cur.id] = 1; guard += 1;
      cur = all.find(x => x.id === cur.continueFrom) || null;
    }
    return cur || p;
  }
  function chainTailOf(p, data) {
    let cur = p, seen = {}, guard = 0;
    const all = (data && data.plans) || [];
    while (guard < 30) {
      const next = all.find(x => x.continueFrom === cur.id && !seen[x.id]);
      if (!next) break;
      seen[next.id] = 1; guard += 1;
      cur = next;
    }
    return cur;
  }
  /* 结果分布：全量条数照实统计（顺延 / 取消是会发生的事实），
   * 但完成率的分母只算「真正要干的活」—— 请假、取消、顺延都不进，
   * 否则请一天假、取消一条活、顺延三次，都会把完成率往下拉。 */
  function resultStats(plans, data) {
    const all = workOnly(plans);
    const st = { total: all.length, done: 0, part: 0, carry: 0, cancel: 0, none: 0, filled: 0,
      rate: 0, basis: 0, basisDone: 0, basisPart: 0, retired: 0 };
    all.forEach(p => {
      const r = resultOf(p);
      if (!r) { st.none += 1; return; }
      st.filled += 1;
      st[r] += 1;
    });
    const src = data || (typeof DATA !== 'undefined' && DATA) || { plans: plans };
    const groups = new Map();
    all.forEach(p => {
      const root = chainRootOf(p, src);
      /* 纯逻辑测试里会传没有 id 的裸对象，这时按对象本身分组，别把它们并成一条链 */
      const k = root.id || root;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    });
    let basis = 0, basisDone = 0, basisPart = 0;
    groups.forEach(list => {
      const ordered = list.slice().sort((a, b) => chainIndexOf(a, src) - chainIndexOf(b, src));
      const tail = chainTailOf(ordered[0], src);
      const inTail = ordered.find(x => x.id === tail.id);
      const rep = inTail || ordered[ordered.length - 1];
      const r = statusOf(rep);
      if (r === 'carry' || r === 'cancel') return;
      basis += 1;
      if (r === 'done') basisDone += 1;
      else if (r === 'part') basisPart += 1;
    });
    st.basis = basis;
    st.basisDone = basisDone;
    st.basisPart = basisPart;
    st.retired = all.filter(isRetired).length;
    st.rate = basis ? Math.round((basisDone + basisPart * 0.5) / basis * 100) : 0;
    return st;
  }
  /* ---- 问题结案：结论是唯一的把关 ----
   * 单人用没有审批流，关闭问题时如果不写结论，三个月后只剩一个「已解决」，
   * 翻遍时间线也不知道当初怎么修好的。所有关闭路径（快捷键 / 反馈窗 /
   * 编辑弹窗 / 跟进弹窗）共用这一条规则，避免各弹窗口径不一。 */
  const RESOLVE_MIN = 8;
  const resolveConclusionOk = text =>
    String(text == null ? '' : text).replace(/\s/g, '').length >= RESOLVE_MIN;

  /* 连续顺延次数：顺着 carryFrom 往上数，判断一条活是不是卡住了 */
  function carryDepthOf(data, plan) {
    let n = 0, cur = plan, guard = 0;
    const seen = {};
    while (cur && cur.carryFrom && !seen[cur.id] && guard < 30) {
      seen[cur.id] = 1;
      n += 1;
      guard += 1;
      cur = ((data && data.plans) || []).find(x => x.id === cur.carryFrom) || null;
    }
    return n;
  }

  return {
    periodOf: periodOf,
    statusOf: statusOf, resultOf: resultOf, resultFilled: resultFilled, resultNoHours: resultNoHours,
    feedbackOf: feedbackOf, feedbackFilled: feedbackFilled,
    resultStats: resultStats, carryDepthOf: carryDepthOf, RESULTS: RESULTS,
    reviewOf: reviewOf, reviewFieldOf: reviewFieldOf, reviewInitialOf: reviewInitialOf,
    RV_INITIAL: RV_INITIAL, dispatchNeeded: dispatchNeeded,
    slotKeyOf: slotKeyOf, slotKey: slotKey,
    slotOf: slotOf, slotHours: slotHours, slotPlans: slotPlans,
    isSlotLeader: isSlotLeader, setSlotHours: setSlotHours, slotFillStats: slotFillStats,
    dropEmptySlots: dropEmptySlots, syncHoursMirror: syncHoursMirror,
    hoursOf: hoursOf, hoursFilled: hoursFilled, checkinOk: checkinOk,
    isLeave: isLeave, leaveTypeOf: leaveTypeOf, leaveLabel: leaveLabel,
    LEAVE_TYPES: LEAVE_TYPES, workOnly: workOnly, leaveStats: leaveStats,
    LEAVE_SLIP: LEAVE_SLIP, leaveSlipStateOf: leaveSlipStateOf,
    isOt: isOt, otKindOf: otKindOf, otLabel: otLabel, otApplyStateOf: otApplyStateOf,
    otStats: otStats, OT_KINDS: OT_KINDS, OT_APPLY: OT_APPLY,
    RETIRE_STATUS: RETIRE_STATUS, isRetired: isRetired, effectivePlans: effectivePlans,
    retiredStats: retiredStats,
    RESOLVE_MIN: RESOLVE_MIN, resolveConclusionOk: resolveConclusionOk,
    batchesOf: batchesOf, batchById: batchById, batchOfPlan: batchOfPlan,
    planStage: planStage, dispatchOk: dispatchOk, managerKeyOfPlan: managerKeyOfPlan,
    batchesFor: batchesFor, activeBatchOf: activeBatchOf,
    reviewStateOf: reviewStateOf, reviewComplete: reviewComplete, reviewInitial: reviewInitial, rvOk: rvOk,
    reviewKeysOf: reviewKeysOf,
    isConfirmed: isConfirmed, reviewLocked: reviewLocked,
    confirmMissing: confirmMissing, canConfirm: canConfirm,
    reviewStats: reviewStats, settleOf: settleOf, settleStats: settleStats
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SettleCore;
