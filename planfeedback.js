/* ============================================================================
 * planfeedback.js —— 工作安排反馈窗（分诊 / 遗留 / 挂接 / 顺延）
 *
 * 从 app.js 的「弹窗：工作反馈」整段搬出，函数体一字未改。
 * 经典脚本、全局作用域：这里的函数仍是全局的，app.js 的视图代码和
 * actions-plan.js / actions-issue.js 里的处理函数都直接调用。必须在 app.js 之前加载。
 *
 * 这一屏要同时回答三件事：这条安排最后做到哪一步（状态 + 说明）、
 * 剩下没做完的怎么走（登记遗留 / 转问题 / 顺延），
 * 以及它跟哪些跟进记录、支持单、待办有关联（挂上 / 摘掉）。
 * ============================================================================ */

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

/* 纯函数抛给 Node 单测（浏览器里没有 module，这段不生效）。
   parseLeftEntry 是「遗留说明」多行文本的解析口径：一条一行，可带 [问题]/[待办] 前缀，
   也容忍 Markdown 列表符号 —— 它决定登记进去的是待办还是问题，值得单独测。 */
if (typeof module !== 'undefined' && module.exports) module.exports = { parseLeftEntry };
