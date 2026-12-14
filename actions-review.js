/* ============================================================================
 * actions-review.js —— 点击动作：评审与结算
 *
 * 周评审勾选与批量确认、工时结算、请假、派单、节假日解析与同步
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  def(['open-review'], async (__ctx) => {
    const { el } = __ctx;

    const m = parseInt(el.dataset.month, 10) - 1;
    state.reviewScope = 'month';
    state.reviewDate = toKey(new Date(state.planYear, m, 1));
    state.reviewFilter = 'all';
    state.view = 'review';
    render();
    return;
  });

  def(['review-plan'], async (__ctx) => {
    const { id } = __ctx;
    openReviewModal(id); return;
  });

  /* 复核日历：点格子开当天清单 */
  def(['review-day'], async (__ctx) => {
    const { el } = __ctx;
    openReviewDayModal(el.dataset.date); return;
  });

  def(['review-day-confirm'], async (__ctx) => {
    const { el, id } = __ctx;
    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    const date = p.date;
    if (el.dataset.value === 'off') {
      if (!await askConfirm('撤销「' + mdText(p.title) + '」的复核确认？撤销后才能改派单 / 打卡 / 工时。')) return;
      confirmPlan(p, false);
      commit('已撤销复核确认');
    } else {
      if (isConfirmed(p)) { toast('这条已经确认过了'); openReviewDayModal(date); return; }
      const manual = !canConfirm(p);
      if (manual && !await askManualConfirm(p)) return;
      confirmPlan(p, true, manual ? 'manual' : 'auto');
      commit(manual ? '已手动确认（含未满足项）：' + mdText(p.title) : '已确认复核：' + mdText(p.title));
    }
    openReviewDayModal(date);
    return;
  });

  def(['review-day-all-yes'], async (__ctx) => {
    const { id } = __ctx;
    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    const date = p.date;
    if (isConfirmed(p)) { toast('这条已经确认过了'); openReviewDayModal(date); return; }
    if (slotReviewLocked(p)) { toast(HOURS_LOCK_TIP); openReviewDayModal(date); return; }
    if (!reviewInitial(p)) {
      toast('这条已开始核对，请逐项处理后再确认');
      openReviewDayModal(date); return;
    }
    const peers = slotPlans(p);
    const now = Date.now();
    p.dispatchRv = 'yes';
    p.dispatch = 'yes';
    p.checkin = 'yes';
    p.hoursRv = 'yes';
    p.reviewedAt = now;
    const hours = hoursFilled(p) ? slotHours(p) : hoursOf(p);
    if (!hoursFilled(p)) setSlotHours(p, hours);
    peers.forEach(syncHoursReview);
    clearConfirm(p);
    autoConfirm(p);
    logEvent('review', '复核日历一键复核「' + mdText(p.title) + '」' + fmtCN(p.date) + '：派单 / 打卡 / 工时全设为已',
      [{ type: 'plan', id: p.id }].concat(p.projectId ? [{ type: 'project', id: p.projectId }] : []),
      { type: 'plan', id: p.id });
    commit('已一键设为已并自动复核确认' + (hours ? '，补工时 ' + hours + 'h' : ''));
    openReviewDayModal(date);
    return;
  });

  def(['review-day-leave'], async (__ctx) => {
    const { el, id } = __ctx;
    const p = DATA.plans.find(x => x.id === id);
    if (!p || !isLeave(p)) return;
    applyLeaveSlip(p.id, el.dataset.value);
    commit('请假条已记为「' + (LEAVE_SLIP[el.dataset.value] || LEAVE_SLIP.pending).label + '」');
    openReviewDayModal(p.date);
    return;
  });

  def(['review-day-list'], async (__ctx) => {
    const { el } = __ctx;
    /* 当天清单可能盖在二次确认 / 详情弹窗之上，跳页要整叠关掉，别留一层在新页面 */
    closeModal({ hard: true });
    state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
    state.reviewDate = el.dataset.date; state.reviewFilter = 'all';
    render(); return;
  });

  def(['review-row-all-yes'], async (__ctx) => {
    const { el, id } = __ctx;

    /* 三项全初始 = 还没开始核对：一键把派单 / 打卡 / 工时 全设为「已」，
     * 补上本时段预估工时、自动复核确认并锁定。同段共用一格工时，结论一起对齐。 */
    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    if (isConfirmed(p)) { toast('这条已经确认过了'); return; }
    if (slotReviewLocked(p)) { toast(HOURS_LOCK_TIP); return; }
    if (!reviewInitial(p)) {
      toast('这条已开始核对，请逐项处理；仍有未满足项需手动确认并二次确认处置情况');
      render(); return;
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
    return;
  });

  def(['review-confirm'], async (__ctx) => {
    const { el, id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    const inModal = !!el.closest('.modal');
    if (el.dataset.value === 'off') {
      if (!await askConfirm('撤销「' + p.title + '」的复核确认？\n\n撤销后派单 / 打卡 / 工时 才能重新修改；这条也会回到「未复核完」的提醒里。')) return;
      confirmPlan(p, false);
      if (inModal) closeModal();
      commit('已撤销复核确认');
      return;
    }
    if (isConfirmed(p)) { toast('这条已经确认过了'); return; }
    // 有未满足项：必须先二次确认「是否已处置」，不能一点就签
    if (!canConfirm(p) && !await askManualConfirm(p)) return;
    confirmPlan(p, true, canConfirm(p) ? 'auto' : 'manual');
    if (inModal) closeModal();
    commit(canConfirm(p) ? '已确认复核：' + p.title : '已手动确认（含未满足项）：' + p.title);
    return;
  });

  def(['review-confirm-group'], async (__ctx) => {
    const { el } = __ctx;

    const g = settleGroupByKey(el.dataset.key, state.settleMonth);
    if (!g) { toast('这组工作已不存在'); return; }
    /* 整组确认只签复核里看得见的：我当经理、别人在干的活归「我要派单」，不替我签 */
    confirmPlans(g.plans.filter(p => !dispatchOnlyOf(p)), g.name || '未指定项目经理');
    return;
  });

  /* 我要派单：把这一栏里还没派的条一次标成「已派单」。
     按人员拆出来的行只写这个人自己的 dispatchPeople，不碰原安排的复核签字 */
  def(['dispatch-queue-all'], async (__ctx) => {
    /* 组头按钮只管所选月份、且只在派单页签出现；提醒条上的按钮带 data-all=1，
       四个页签都能看到，所以这条从任何页签点进来都得放行 */
    const allMonths = !!(__ctx.el && __ctx.el.dataset.all === '1');
    if (!allMonths && state.reviewDim !== 'dispatch') return;
    const scope = allMonths ? dispatchUndonePlans()
      : dispatchQueuePlans(state.settleMonth).filter(p => !dispatchOk(p));
    /* 虚拟派单行读的是原安排的复核结论：reviewLocked() 对 __personTask 一律放行，
       直接拿它过滤会把「已复核确认」原安排的派单行也标成已派单，提示却说已跳过。 */
    const batchLocked = p => p && p.__personTask
      ? SettleCore.reviewLocked(DATA.plans.find(x => x.id === p.pid) || p)
      : reviewLocked(p);
    const list = scope.filter(p => !batchLocked(p));
    const lockedN = scope.filter(batchLocked).length;
    if (!list.length) { toast(lockedN ? '这 ' + lockedN + ' 条已复核确认，派单已锁定；请先撤销复核确认' : '这一栏没有「未派单」的了'); return; }
    if (!await askConfirm('把这 ' + list.length + ' 条标成「已派单」？\n\n' +
      '只改这些人的派单状态：打卡 / 工时由各自核对，不会替他们签，也不会动我自己的复核。' +
      (lockedN ? '\n另有 ' + lockedN + ' 条已复核确认、派单已锁定，本次跳过。' : ''))) return;
    list.forEach(p => {
      if (p.__personTask) setPersonDispatch(p, 'yes');
      else applyReview(p.id, 'dispatch', 'yes');
    });
    commit('已把 ' + list.length + ' 条标成「已派单」' + (lockedN ? '；' + lockedN + ' 条已复核确认的跳过' : ''));
  });

  /* 未派单提醒条里点某一条：切到那条所在的月份并打开它，别停在 12 月改 11 月的单 */
  def(['dispatch-undone-open'], async (__ctx) => {
    const { el, id } = __ctx;
    const p = resolvePlanRef(id);
    if (!p) { toast('这条安排已经不在了，刷新后再看'); return; }
    const month = el.dataset.month || String(p.date).slice(0, 7);
    state.view = 'review';
    state.reviewDim = 'dispatch';
    state.settleMonth = month;
    state.reviewFilter = 'undone';
    render();
    openReviewModal(planRefIdOf(p));
    return;
  });

  /* 待我审批提醒条里点某一条：切到那条所在的月份、落到「待我审批」一格，
     再把这一行标出来，让用户一眼看到要批的是哪条（审批按钮就在状态格里）。 */
  def(['dispatch-approve-goto'], async (__ctx) => {
    const { el, id } = __ctx;
    const p = resolvePlanRef(id);
    if (!p) { toast('这条安排已经不在了，刷新后再看'); return; }
    const month = el.dataset.month || String(p.date).slice(0, 7);
    state.view = 'review';
    state.reviewDim = 'dispatch';
    state.settleMonth = month;
    state.reviewFilter = 'done';
    render();
    await new Promise(r => setTimeout(r, 120));
    const row = Array.from(document.querySelectorAll('.dispatch-table tbody tr'))
      .find(tr => {
        const sel = tr.querySelector('[data-review]');
        return sel && sel.dataset.review === p.id;
      });
    if (row) {
      row.classList.add('approve-focus');
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => row.classList.remove('approve-focus'), 2600);
    }
    return;
  });

  /* 我要派单的审批：我这边派出去、点一下就批，不需要对方先填打卡 / 工时。
     不复用「复核确认」：那条路三项齐了会自动签，跳过了这一步。 */
  def(['dispatch-approve'], async (__ctx) => {
    const { el } = __ctx;
    /* 按人员拆出来的虚拟行 id 形如 原id~人员id，统一解析；只改这个人的审批 */
    const p = resolvePlanRef(el.dataset.id);
    if (!p || !dispatchQueueOf(p)) return;
    const on = el.dataset.value !== 'off';
    if (on && !approveReady(p)) { toast('先把这条标成「已派单」，才能审批'); return; }
    if (!on && approveStateOf(p) !== 'yes') { toast('这条还没审批'); return; }
    await setDispatchApprove(p, on);
  });

  def(['review-dim'], async (__ctx) => {
    const { el } = __ctx;
    const v = el.dataset.value;
    const prev = state.reviewDim;
    state.reviewDim = ['manager', 'calendar', 'dispatch'].indexOf(v) >= 0 ? v : 'time';
    /* 日历与「按项目经理 / 我要派单」共用 settleMonth；从「按时间」切进来则沿用当前看的那个月 */
    if (state.reviewDim === 'calendar') {
      const month = prev === 'time' ? state.reviewDate.slice(0, 7) : state.settleMonth;
      state.settleMonth = month;
      state.reviewDate = month + '-01';
    } else if (prev === 'calendar' && state.reviewDim === 'time') {
      state.reviewDate = state.settleMonth + '-01';
      state.reviewScope = 'month';
    }
    state.reviewFilter = 'all'; render(); return;
  });

  def(['review-scope'], async (__ctx) => {
    const { el } = __ctx;
    state.reviewScope = el.dataset.value; render(); return;
  });

  def(['review-filter'], async (__ctx) => {
    const { el } = __ctx;
    state.reviewFilter = el.dataset.value; render(); return;
  });

  def(['review-prev'], async (__ctx) => {
    state.reviewDate = stepReviewDate(-1); render(); return;
  });

  def(['review-next'], async (__ctx) => {
    state.reviewDate = stepReviewDate(1); render(); return;
  });

  def(['review-today'], async (__ctx) => {
    state.reviewDate = todayKey(); render(); return;
  });

  def(['review-pick'], async (__ctx) => {
    const { el } = __ctx;

    const key = el.dataset.key;
    const target = DATA.plans.find(x => x.id === el.dataset.id);
    if (reviewLocked(target)) { toast(REVIEW_LOCK_TIP); return; }
    const p = applyReview(el.dataset.id, key, el.dataset.value);
    if (!p) { toast(slotReviewLocked(target) ? HOURS_LOCK_TIP : REVIEW_LOCK_TIP); return; }
    save();
    render();
    // 弹窗里的三项结论会互相影响（标已填写会补工时、三项齐了会自动确认），整块重画最稳
    openReviewModal(p.id);
    toast('已记录' + (REVIEW_ITEMS.find(x => x.key === key) || {}).label + '：' + rvLabel(key, reviewStateOf(p, key)) +
      (isConfirmed(p) ? '，三项已齐，已自动确认' : ''));
    return;
  });

  def(['export-review-csv'], async (__ctx) => {
    exportReviewCsv(); return;
  });

  def(['settle-prev'], async (__ctx) => {
    state.settleMonth = shiftMonth(state.settleMonth, -1); render(); return;
  });

  def(['settle-next'], async (__ctx) => {
    state.settleMonth = shiftMonth(state.settleMonth, 1); render(); return;
  });

  def(['settle-now'], async (__ctx) => {
    state.settleMonth = todayKey().slice(0, 7); render(); return;
  });

  def(['settle-help'], async (__ctx) => {
    openSettleHelpModal(); return;
  });

  /* 请假记录视图 */
  def(['leave-prev'], async (__ctx) => {
    state.leaveMonth = shiftMonth(state.leaveMonth, -1); render(); return;
  });

  def(['leave-next'], async (__ctx) => {
    state.leaveMonth = shiftMonth(state.leaveMonth, 1); render(); return;
  });

  def(['leave-now'], async (__ctx) => {
    state.leaveMonth = todayKey().slice(0, 7); render(); return;
  });

  def(['leave-dim'], async (__ctx) => {
    const { el } = __ctx;
    state.leaveDim = el.dataset.value === 'list' ? 'list' : 'person'; render(); return;
  });

  def(['leave-type'], async (__ctx) => {
    const { el } = __ctx;
    state.leaveType = el.dataset.value || 'all'; render(); return;
  });

  def(['leave-slip-filter'], async (__ctx) => {
    const { el } = __ctx;
    const v = el.dataset.value || 'all';
    state.leaveSlipFilter = (v === 'todo' || LEAVE_SLIP[v]) ? v : 'all'; render(); return;
  });

  /* 锁定展示的「已提交 / 已申请」解锁分两步，专门防手滑：
     第一下点徽标 = 只解锁（锁扣打开、变琥珀色），下拉不出来，数据一个字不动；
     第二下点同一枚徽标 = 才把下拉放出来（复核日历里是四个结论按钮）。
     改完任意一个值都会触发重绘，结论若仍是「已…」会立刻重新锁上；
     改回「未提交 / 无需 / 待确认」则保留下拉，方便继续点错就改。 */
  def(['slip-unlock'], async (__ctx) => {
    const { el } = __ctx;
    const cell = el.closest('[data-slip-cell]');
    if (!cell) return;
    if (!cell.classList.contains('is-unlocked')) {
      cell.classList.add('is-unlocked');
      el.title = '已解锁 · 再点一下才放出下拉';
      el.setAttribute('aria-label', '已解锁，再点一下可改结论');
      /* 解锁是瞬时态：点到别处就自己锁回去，免得「以为解锁了、过一会儿点一下就改掉」 */
      const disarm = e => {
        if (cell.contains(e.target)) return;
        lockBack();
      };
      const lockBack = () => {
        cell.classList.remove('is-unlocked');
        el.title = '已确认，锁定展示 · 点一下解锁';
        el.setAttribute('aria-label', '已锁定，点一下解锁');
        document.removeEventListener('pointerdown', disarm, true);
        el.__slipDisarm = null;
      };
      el.__slipDisarm = disarm;
      setTimeout(() => { if (el.__slipDisarm === disarm) document.addEventListener('pointerdown', disarm, true); }, 0);
      return;
    }
    if (el.__slipDisarm) {
      document.removeEventListener('pointerdown', el.__slipDisarm, true);
      el.__slipDisarm = null;
    }
    cell.classList.add('is-open');
    const sel = cell.querySelector('select');
    if (sel) {
      try { sel.focus(); if (typeof sel.showPicker === 'function') sel.showPicker(); } catch (e) { /* 有的浏览器不给焦点，忽略 */ }
      return;
    }
    const first = cell.querySelector('.rv-day-slip .btn');
    if (first) try { first.focus(); } catch (e) { /* ignore */ }
    return;
  });

  /* 待补提醒上的按钮：直接切到明细，只留还没确认请假条的那几条 */
  def(['leave-slip-goto'], async (__ctx) => {
    const { el } = __ctx;
    if (/^\d{4}-\d{2}$/.test(el.dataset.leaveMonth || '')) state.leaveMonth = el.dataset.leaveMonth;
    state.view = 'leave'; state.leaveTab = 'leave'; state.leaveDim = 'list';
    state.leaveType = 'all'; state.leaveSlipFilter = 'todo'; state.leaveKeyword = '';
    render(); return;
  });

  def(['leave-person'], async (__ctx) => {
    const { el } = __ctx;

    /* 从按人汇总跳明细：把这个人填进搜索框，正好能在明细里只看到他的记录 */
    state.leaveDim = 'list';
    state.leaveType = 'all';
    state.leaveKeyword = el.dataset.name || '';
    render();
    return;
  });

  def(['leave-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.leaveTab = el.dataset.value === 'ot' ? 'ot' : 'leave';
    /* 两个页签各自一套筛选：切过去时把关键词清掉，免得搜「病假」却在加班列表里看到空 */
    state.leaveKeyword = '';
    render(); return;
  });

  def(['ot-kind'], async (__ctx) => {
    const { el } = __ctx;
    state.otKind = OT_KIND[el.dataset.value] ? el.dataset.value : 'all'; render(); return;
  });

  def(['ot-apply-filter'], async (__ctx) => {
    const { el } = __ctx;
    state.otApplyFilter = el.dataset.value === 'todo' ? 'todo' : (OT_APPLY[el.dataset.value] ? el.dataset.value : 'all'); render(); return;
  });

  /* 往月待申请清单：超过几条时展开 / 收起 */
  def(['ot-pending-more'], async (__ctx) => {
    state.otPendingMore = !state.otPendingMore; render(); return;
  });

  /* 从往月清单跳到那个月：留在加班页签，筛选清零，免得跳过去还是空的 */
  def(['ot-goto-month'], async (__ctx) => {
    const { el } = __ctx;
    const m = el.dataset.month || '';
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    state.view = 'leave'; state.leaveTab = 'ot';
    state.leaveMonth = m; state.otPendingMore = false;
    state.otApplyFilter = 'all'; state.otKind = 'all'; state.leaveKeyword = '';
    render();
    toast('已切到 ' + settleMonthLabel(m) + ' 的加班台账');
    return;
  });

  def(['export-leave-csv'], async (__ctx) => {
    exportLeaveCsv(); return;
  });

  def(['export-ot-csv'], async (__ctx) => {
    exportOtCsv(); return;
  });

  def(['dispatch-modal'], async (__ctx) => {
    const { el } = __ctx;
    openDispatchModal(el.dataset.key, el.dataset.month, el.dataset.plan || ''); return;
  });

  def(['dispatch-apply'], async (__ctx) => {
    const { el } = __ctx;
    applyDispatch(el.dataset.key, el.dataset.month || state.settleMonth, el.dataset.plan || ''); return;
  });

  def(['batch-revoke'], async (__ctx) => {
    const { el } = __ctx;
    revokeBatch(el.dataset.id); return;
  });

  def(['export-settle-group'], async (__ctx) => {
    const { el } = __ctx;
    exportSettlementCsv(el.dataset.key, el.dataset.month); return;
  });

  def(['export-settle-csv'], async (__ctx) => {
    exportSettlementCsv(); return;
  });

  def(['export-settle-current'], async (__ctx) => {
    exportSettlementCsv(null, todayKey().slice(0, 7)); return;
  });

  def(['download-dispatch'], async (__ctx) => {
    const { el } = __ctx;
    downloadDispatchTxt(el.dataset.key, el.dataset.month); return;
  });

  def(['copy-dispatch'], async (__ctx) => {
    const { el } = __ctx;

    const month = el.dataset.month || state.settleMonth;
    const g = settleGroupByKey(el.dataset.key, month, true);
    if (!g) return;
    copyText(dispatchText(g, month), '复制成功', () => {
      // 复制过就留痕：次数 + 每次时间，按钮当场变绿，下次进来还是绿的
      const r = markCopied(month, g.key, g.managerId);
      save();
      render();                       // 背后列表里的「申请派单」按钮跟着变绿
      paintCopyBtns(month, g.key);    // 弹窗里这个按钮原地换样式，不重开弹窗
      toast('已复制第 ' + r.count + ' 次，可直接粘贴发给' + managerHonorific(g.name));
    });
    return;
  });

  def(['settle-fill-hours'], async (__ctx) => {
    const { el } = __ctx;

    const g = settleGroupByKey(el.dataset.key, state.settleMonth);
    if (!g) return;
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
      return;
    }
    const sum = target.reduce((n, p) => n + hoursOf(p), 0);
    if (!await askConfirm('按「上午 / 下午 / 晚上 4h、全天 8h」给 ' + target.length + ' 个时段补录工时，合计 ' + sum + ' 小时？\n' +
      '同一时段的多条安排共用一份工时，不会被重复计算。' +
      (lockedSlots ? '\n另有 ' + lockedSlots + ' 个时段已复核确认，本次跳过。' : '') +
      (noHourSlots ? '\n另有 ' + noHourSlots + ' 个时段的状态为顺延 / 取消，没有实际投入，已跳过。' : ''))) return;
    target.forEach(p => { setSlotHours(p, hoursOf(p)); });
    commit('已补录 ' + target.length + ' 个时段的工时，共 ' + sum + ' 小时' +
      (lockedSlots ? '；' + lockedSlots + ' 个已确认时段已跳过' : ''));
    return;
  });

  def(['export-archive-csv'], async (__ctx) => {
    exportArchiveCsv(); return;
  });

  def(['export-todo-archive-csv'], async (__ctx) => {
    exportTodoArchiveCsv(); return;
  });

  def(['export-week-csv'], async (__ctx) => {
    exportWeekCsv(); return;
  });

  def(['holiday-auto-run'], async (__ctx) => {
    await holidayAutoRun(true); return;
  });

  def(['holiday-auto-toggle'], async (__ctx) => {
    const { el } = __ctx;

    const on = !!(el.checked === undefined ? el.querySelector('input') : el.checked);
    if (typeof HolidayCN !== 'undefined' && HolidayCN.auto) HolidayCN.auto.setOn(on);
    render();
    toast(on ? '已开启自动获取：每年 11 月起每天查一次，拿到就停'
             : '已关闭自动获取，随时可点「立即检查」手动补');
    return;
  });

  def(['holiday-update'], async (__ctx) => {
    await updateHolidayData(); return;
  });

  def(['holiday-apply-json'], async (__ctx) => {
    applyHolidayJson(); return;
  });

  def(['holiday-parse-paper'], async (__ctx) => {
    await parseHolidayPaper(); return;
  });

  def(['holiday-commit-paper'], async (__ctx) => {
    commitHolidayPaper(); return;
  });

  def(['holiday-reset'], async (__ctx) => {
    if (typeof HolidayCN !== 'undefined') { HolidayCN.reset(); render(); toast('已还原为内置节假日数据'); }
    return;
  });
})();
