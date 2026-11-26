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
    confirmPlans(g.plans, g.name || '未指定项目经理');
    return;
  });

  def(['review-confirm-bulk'], async (__ctx) => {

    confirmPlans(reviewScopeList(), state.reviewDim === 'manager'
      ? settleMonthLabel(state.settleMonth) : reviewLabel());
    return;
  });

  def(['review-dim'], async (__ctx) => {
    const { el } = __ctx;
    state.reviewDim = el.dataset.value === 'manager' ? 'manager' : 'time'; state.reviewFilter = 'all'; render(); return;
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

  def(['review-all-yes'], async (__ctx) => {
    const { id } = __ctx;

    /* 一键确认：当前范围里没签字、且所在时段没被锁的行，三项一次全设为「已」。
     * 工时空缺按时段预估补一份（同段多条共用），三项齐后自动签字并锁定。 */
    const scoped = reviewScopeList();
    const lockedN = scoped.filter(p => reviewLocked(p) || slotReviewLocked(p)).length;
    const list = scoped.filter(p => !reviewLocked(p) && !slotReviewLocked(p));
    if (!list.length) {
      toast(lockedN ? '这 ' + lockedN + ' 条已复核确认（或同段已锁定），请先撤销复核确认'
        : '当前范围没有可确认的安排');
      return;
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
      { title: '一键确认 · 三项全设为「已」', okText: '全部设为「已」并确认', cancelText: '先不处理', danger: false })) return;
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
    return;
  });

  def(['review-bulk'], async (__ctx) => {

    // 一键补齐：打卡补成「已打卡」，未填工时按时段预估（派单不动）
    // 已复核确认的、以及同段有已确认安排的，一律跳过 —— 补齐会改掉签字时的结论
    const lockedN = reviewScopeList().filter(p => reviewLocked(p) || slotReviewLocked(p)).length;
    const list = reviewScopeList().filter(p => !reviewLocked(p) && !slotReviewLocked(p))
      .filter(p => reviewStateOf(p, 'checkin') !== 'yes' || !hoursFilled(p));
    if (!list.length) {
      toast(lockedN ? '这 ' + lockedN + ' 条已复核确认（或同段已锁定），请先撤销复核确认' : '当前范围的打卡与工时都已齐全');
      return;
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
      (lockedN ? '\n另有 ' + lockedN + ' 条已复核确认（或同段已锁定），本次跳过。' : ''))) return;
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
    state.otApplyFilter = OT_APPLY[el.dataset.value] ? el.dataset.value : 'all'; render(); return;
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
    const g = settleGroupByKey(el.dataset.key, month);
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
