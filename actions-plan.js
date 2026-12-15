/* ============================================================================
 * actions-plan.js —— 点击动作：工作安排
 *
 * 周视图与范围切换、排期增删改、待办侧栏、资源清单、按周复制、Excel 排期导入
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  /* 待办清单底部「已排期」那块：点「查看安排」直接跳到那条安排，不用先去日历翻 */
  def(['open-sched-plan'], async (__ctx) => {
    const { el } = __ctx;
    const lp = (DATA.plans || []).find(x => x.id === el.dataset.id);
    if (!lp) { toast('这条工作安排已经删掉了，待办会自动回到未完成'); return; }
    /* 从项目档案弹窗里点进来时叠一层：关掉只读详情还回档案，不用重新找项目 */
    const stacked = !!document.querySelector('#modal .modal-body');
    openPlanReadOnly(lp.id, 'todo-sched', { above: stacked });
    return;
  });

  def(['open-leftover-plan'], async (__ctx) => {
    const { el } = __ctx;

    const lp = (DATA.plans || []).find(x => x.id === el.dataset.id);
    if (!lp) { toast('这条工作安排已不存在'); return; }
    /* 从工作反馈窗点进来时叠一层，关掉只读详情还回到反馈窗，草稿不丢 */
    const stacked = !!document.querySelector('#modal .pf-body[data-pf]');
    openPlanReadOnly(lp.id, 'log-leftover', { above: stacked });
    return;
  });

  def(['project-plan-export'], async (__ctx) => {
    const { el } = __ctx;
    exportProjectPlanProgress(el.dataset.id); return;
  });

  def(['goto-plan-progress'], async (__ctx) => {
    const { el } = __ctx;

    const ppid = el.dataset.id || state.selectedProjectId;
    closeModal();
    state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ppid; state.projectKeyword = '';
    render();
    const card = document.getElementById('projectProgressCard');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  });

  def(['week-prev'], async (__ctx) => {
    state.weekStart = addDays(state.weekStart, -7); render(); return;
  });

  def(['week-next'], async (__ctx) => {
    state.weekStart = addDays(state.weekStart, 7); render(); return;
  });

  def(['week-today'], async (__ctx) => {
    state.weekStart = mondayOf(new Date()); render(); return;
  });

  def(['week-view'], async (__ctx) => {
    const { el } = __ctx;
    state.weekView = el.dataset.value === 'calendar' ? 'calendar' : 'table'; render(); return;
  });

  def(['plan-cols-reset'], async (__ctx) => {
    resetPlanCols('default'); return;
  });

  def(['plan-cols-all'], async (__ctx) => {
    resetPlanCols('all'); return;
  });

  def(['plan-range'], async (__ctx) => {
    const { el } = __ctx;

    const v = el.dataset.value;
    state.planRange = (v === 'month' || v === 'year') ? v : 'week';
    if (state.planRange === 'month') state.monthStart = monthStartOf(mondayOf(new Date()));
    if (state.planRange === 'year') state.planYear = new Date().getFullYear();
    render();
    return;
  });

  def(['range-prev'], async (__ctx) => {
    if (state.planRange === 'week') state.weekStart = addDays(state.weekStart, -7);
    else if (state.planRange === 'month') state.monthStart = new Date(state.monthStart.getFullYear(), state.monthStart.getMonth() - 1, 1);
    else state.planYear -= 1;
    render();
    return;
  });

  def(['range-next'], async (__ctx) => {
    if (state.planRange === 'week') state.weekStart = addDays(state.weekStart, 7);
    else if (state.planRange === 'month') state.monthStart = new Date(state.monthStart.getFullYear(), state.monthStart.getMonth() + 1, 1);
    else state.planYear += 1;
    render();
    return;
  });

  def(['range-today'], async (__ctx) => {
    state.weekStart = mondayOf(new Date());
    state.monthStart = monthStartOf(new Date());
    state.planYear = new Date().getFullYear();
    render();
    return;
  });

  def(['open-month'], async (__ctx) => {
    const { el } = __ctx;

    const m = parseInt(el.dataset.month, 10) - 1;
    state.planRange = 'month';
    state.monthStart = new Date(state.planYear, m, 1);
    render();
    return;
  });

  def(['todo-filter'], async (__ctx) => {
    const { el } = __ctx;
    state.todoFilter = ['done', 'all'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'open'; render(); return;
  });

  def(['todo-view'], async (__ctx) => {
    const { el } = __ctx;
    state.todoView = el.dataset.value === 'board' ? 'board' : 'list'; render(); return;
  });

  def(['gap-add'], async (__ctx) => {
    const { el } = __ctx;

    const d = el.dataset.date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) openPlanModal(null, d);
    return;
  });

  def(['quick-capture'], async (__ctx) => {
    const { el } = __ctx;
    openCaptureModal(el.dataset.date || '', el.dataset.kind || ''); return;
  });

  def(['schedule-log'], async (__ctx) => {
    const { id } = __ctx;
    openScheduleModal(id); return;
  });

  /* 排期弹窗的日期快捷：今天 / 明天 / 本周五；填进日期框后触发 input，让「周几 · 上周/本周」提示跟着刷新 */
  def(['sched-date'], async (__ctx) => {
    const { el } = __ctx;
    const form = document.getElementById('formScheduleLog');
    const inp = form && form.querySelector('input[name="date"]');
    if (!inp) return;
    inp.value = el.dataset.date || todayKey();
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  });

  /* 工作安排右侧待办栏 */
  def(['todo-side-toggle'], async (__ctx) => {
    setTodoSide(!todoSideOpen()); return;
  });

  def(['todo-side-tab'], async (__ctx) => {
    const { el } = __ctx;
    setTodoSideTab(el.dataset.tab || 'todo'); return;
  });

  def(['resource-new'], async (__ctx) => {
    openResourceForm(''); return;
  });

  def(['res-edit'], async (__ctx) => {
    const { id } = __ctx;
    openResourceForm(id); return;
  });

  def(['res-open'], async (__ctx) => {
    const { id } = __ctx;
    openResourcePreview(resourceById(id)); return;
  });

  def(['res-del'], async (__ctx) => {
    const { id } = __ctx;

    const rr = resourceById(id);
    if (!rr) return;
    askConfirm('删除资源「' + rr.title + '」？\n' +
      (rr.kind === 'image' ? '只从清单里移除，原图仍留在本机 / 服务端存储里，之后可以用完整备份找回。' : '删除后无法恢复。'))
      .then(ok => {
        if (!ok) return;
        DATA.resources = (DATA.resources || []).filter(x => x.id !== id);
        save(); render();
        toast('已删除：' + rr.title);
      });
    return;
  });

  def(['res-pin'], async (__ctx) => {
    const { id } = __ctx;

    const rp = resourceById(id);
    if (!rp) return;
    rp.pinned = !rp.pinned;
    rp.updatedAt = Date.now();
    save(); render();
    toast(rp.pinned ? '已置顶：' + rp.title : '已取消置顶：' + rp.title);
    return;
  });

  def(['res-copy'], async (__ctx) => {
    const { id } = __ctx;

    const rc = resourceById(id);
    if (!rc) return;
    const text = rc.kind === 'note' ? String(rc.body || '') : resHref(rc.url);
    if (!text) { toast('这条资源还没有可复制的内容', 'warn'); return; }
    copyText(text, rc.kind === 'note' ? '内容已复制' : '链接已复制', () => resUseUp(rc));
    return;
  });

  def(['res-download'], async (__ctx) => {
    const { id } = __ctx;
    resDownload(resourceById(id)); return;
  });

  def(['res-kind'], async (__ctx) => {
    const { el } = __ctx;

    state.resKind = el.dataset.value || 'all';
    /* 换了类型后，原分组若在该类型下没有资源（含未分组），退回全部分组，别停在空结果上 */
    if (state.resGroup !== 'all') {
      const groups = resGroupList(state.resKind);
      const noneN = (DATA.resources || []).some(r =>
        (state.resKind === 'all' || r.kind === state.resKind) && !String(r.group || '').trim());
      const ok = state.resGroup === '__none' ? noneN : groups.indexOf(state.resGroup) >= 0;
      if (!ok) state.resGroup = 'all';
    }
    render(); return;
  });

  def(['res-group'], async (__ctx) => {
    const { el } = __ctx;
    state.resGroup = el.dataset.value || 'all'; render(); return;
  });

  def(['res-form-kind'], async (__ctx) => {
    const { el } = __ctx;
    resFormSyncKind(el.closest('form'), el.dataset.kind); return;
  });

  def(['todo-side-done'], async (__ctx) => {
    const { id } = __ctx;

    const tl = DATA.logs.find(x => x.id === id);
    if (!tl) return;
    const sideTop = (document.querySelector('.ts-body') || {}).scrollTop || 0;   // 勾完别把列表弹回顶部
    moveLogStatus(tl, 'resolved');        // 走统一状态入口，跟进流水里会留下这条完成记录
    save(); render();
    const box = document.querySelector('.ts-body');
    if (box) box.scrollTop = sideTop;
    toast('已完成：' + tl.title);
    return;
  });

  def(['convert-kind'], async (__ctx) => {
    const { el, id } = __ctx;
    convertLogKind(id, el.dataset.kind); return;
  });

  def(['plan-xlsx-pick'], async (__ctx) => {
    document.getElementById('planXlsxFile').click(); return;
  });

  /* 导入模板：菜单里给一个，导入弹窗里再给一个（表头对不上就地补） */
  def(['plan-template'], async (__ctx) => {
    downloadPlanTemplate(); return;
  });

  def(['plimp-template'], async (__ctx) => {
    downloadPlanTemplate(); return;
  });

  def(['copy-week-plan'], async (__ctx) => {

    const txt = weekPlanCopyText();
    if (!txt.replace(/[\t\s]/g, '')) { toast('本周（周一到周五）还没有工作安排可复制', 'warn'); return; }
    copyText(txt, '已复制本周安排：上午 / 下午 / 晚上 三行，每行周一到周五 20 格，全天工作已拆进上午和下午');
    return;
  });

  def(['copy-day-plan'], async (__ctx) => {

    const { el } = __ctx;
    const date = el.dataset.date || todayKey();
    const txt = dayPlanCopyText(date);
    if (!txt) { toast(fmtCN(date) + ' 还没有安排可复制', 'warn'); return; }
    copyText(txt, '已复制 ' + fmtCN(date) + ' 的安排：每条一行，适合粘贴到合并单元格的内部表');
    return;
  });

  def(['plimp-confirm'], async (__ctx) => {
    confirmPlanImport(); return;
  });

  def(['plan-date-workday'], async (__ctx) => {

    /* 跳到下个工作日：跳过周末、法定假期与调休补班，用户仍然可以手动改 */
    const inp = document.querySelector('#formPlan input[name="date"]');
    if (!inp) return;
    inp.value = nextWorkdayKey(inp.value || todayKey());
    refreshPlanDateHint();
    autoPickPlanPeriod();
    return;
  });

  /* 新增安排：日期框下那行「本周日历」点某天就把日期填成那天。
     和原生 date 输入一样走 input 事件，周几 / 本周·上周提示与时段时间跟着一起刷新；
     已复核锁定时日期框 disabled，这条入口也一并拦掉，避免绕过锁定改了工时口径。 */
  def(['plan-week-day'], async (__ctx) => {
    const { el } = __ctx;
    const inp = document.querySelector('#formPlan input[name="date"]');
    if (!inp || inp.disabled || !el.dataset.date) return;
    inp.value = el.dataset.date;
    /* 表单的日期联动挂在 change（见 app.js 的委托），这里也发 change，提示与时段时间才会跟着刷新 */
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  });

  /* 周条翻周 / 回本周：焦点周一变，月历（若开着）也翻到那一周并一起高亮；日期框仍不动。
     日期框只在用户明确选日时改，翻周只是移动「在看哪一周」的刻度。 */
  def(['plan-week-shift'], async (__ctx) => {
    const { el } = __ctx;
    const box = document.querySelector('#formPlan [data-plan-weekstrip]');
    if (!box || !box.dataset.anchor) return;
    const inp = document.querySelector('#formPlan input[name="date"]');
    const next = toKey(addDays(fromKey(box.dataset.anchor), (Number(el.dataset.delta) || 0) * 7));
    rerenderPlanDateViews(inp ? inp.value : '', next);
    return;
  });
  def(['plan-week-today'], async (__ctx) => {
    const inp = document.querySelector('#formPlan input[name="date"]');
    rerenderPlanDateViews(inp ? inp.value : '', todayKey());
    return;
  });

  /* 自定义月历：点日历按钮开合；点某天 / 「今天」填入日期框，并把下面的周条一起带到那天所在周；
     翻月也把周条带到那个月的第一周，两边始终说的是同一周（数据仍走原生 input）。 */
  const calSlot = () => document.querySelector('#formPlan .plan-cal-slot');
  const fillPlanDate = (k) => {
    const inp = document.querySelector('#formPlan input[name="date"]');
    if (!inp || inp.disabled || !/^\d{4}-\d{2}-\d{2}$/.test(String(k || ''))) return;
    inp.value = k;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  def(['plan-cal-toggle'], async (__ctx) => {
    const slot = calSlot();
    if (!slot) return;
    if (slot.hidden) {
      /* 打开时按当前日期重画：日期框改过就把焦点周带到那天所在周，两边永远说的是同一周 */
      const inp = document.querySelector('#formPlan input[name="date"]');
      const sel = inp ? inp.value : '';
      const f = document.getElementById('formPlan');
      const touched = f && f.dataset.focusTouched === '1';
      const anchor = (!touched && sel && toKey(mondayOf(fromKey(sel))) !== planFocusWeek()) ? sel : planFocusWeek();
      setPlanFocusWeek(anchor, false);
      rerenderPlanWeekStrip(anchor, sel);
      slot.innerHTML = planCalendarHtml(sel, anchor, anchor);
    }
    slot.hidden = !slot.hidden;
    return;
  });
  def(['plan-cal-month'], async (__ctx) => {
    const { el } = __ctx;
    const slot = calSlot();
    if (!slot || slot.hidden) return;
    const pop = slot.querySelector('[data-plan-calpop]');
    if (!pop || !pop.dataset.month) return;
    const d = fromKey(pop.dataset.month);
    const next = new Date(d.getFullYear(), d.getMonth() + (Number(el.dataset.delta) || 0), 1);
    const inp = document.querySelector('#formPlan input[name="date"]');
    /* 翻月时把周条带到该月第一周，焦点周随月历一起走 */
    rerenderPlanDateViews(inp ? inp.value : '', toKey(next), toKey(next));
    return;
  });
  def(['plan-cal-today'], async (__ctx) => {
    const slot = calSlot();
    if (!slot) return;
    const k = todayKey();
    fillPlanDate(k);
    rerenderPlanDateViews(k, k);
    slot.hidden = true;
    return;
  });
  def(['plan-cal-day'], async (__ctx) => {
    const { el } = __ctx;
    const slot = calSlot();
    const k = el.dataset.date;
    fillPlanDate(k);
    rerenderPlanDateViews(k, k);
    if (slot) slot.hidden = true;
    return;
  });

  /* 时段的「具体几点」平时收着，点一下才展开两个下拉；改完不影响排期 */
  def(['plan-span-toggle'], async (__ctx) => {
    const f = document.getElementById('formPlan');
    if (!f) return;
    const edit = f.querySelector('[data-plan-span-edit]');
    if (!edit) return;
    edit.hidden = !edit.hidden;
    refreshPlanSpan();
    return;
  });

  def(['plan-span-reset'], async (__ctx) => {
    refreshPlanSpan({ defaults: true });
    toast('已改回该时段的默认时间');
    return;
  });

  def(['new-plan'], async (__ctx) => {
    const { el } = __ctx;

    const kind = el.dataset.kind || '';
    /* 请假不硬塞今天：交给 openPlanModal 落到下一个工作日（周末 / 假期默认跳过去） */
    const date = el.dataset.date || (kind === 'leave' ? '' : todayKey());
    // 从当天安排弹窗里新增安排时，记住收尾日期
    const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
    openPlanModal(null, date, el.dataset.project, el.dataset.period, kind);
    const f = document.getElementById('formPlan');
    if (f && dailyOpen) { f.dataset.daily = '1'; f.dataset.originDate = date || todayKey(); }
    return;
  });

  def(['guide-tip-toggle'], async (__ctx) => {
    const { el } = __ctx;
    const box = el.closest('[data-plan-guide-tip]');
    if (!box) return;
    const body = box.querySelector('.pgt-body');
    if (body) body.hidden = !body.hidden;
    const more = box.querySelector('.pgt-more');
    if (more) more.textContent = body && !body.hidden ? '收起 ↑' : '展开看 →';
    return;
  });

  def(['edit-plan'], async (__ctx) => {
    const { id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
    openPlanModal(id);
    const f = document.getElementById('formPlan');
    if (f) { f.dataset.editId = id; if (dailyOpen && p) { f.dataset.daily = '1'; f.dataset.originDate = p.date; } }
    return;
  });

  def(['delete-plan'], async (__ctx) => {
    const { id } = __ctx;
    if (await askConfirm('确定删除这条工作安排吗？')) {
      const pf = document.getElementById('formPlan');
      const backDate = pf && pf.dataset.daily === '1' ? pf.dataset.originDate : null;
      removePlanCleanup(id);   // 摘双向关联 + 批次计数 + 因转排结案的待办回退
      closeModal(); commit('安排已删除');
      if (backDate) openDailyModal(backDate);
    }
    return;
  });

  def(['pick-color'], async (__ctx) => {
    const { el } = __ctx;

    const input = document.getElementById('projectColor');
    if (input) input.value = el.dataset.color;
    document.querySelectorAll('.color-pick').forEach(b => b.classList.toggle('active', b === el));
    return;
  });

  def(['daily'], async (__ctx) => {
    const { el } = __ctx;
    openDailyModal(el.dataset.date); return;
  });

  /* 只读详情 → 明确进入编辑态（已交代过的安排默认只陈述，不摊开表单） */
  def(['plan-ro-edit-plan'], async (__ctx) => {
    const { id } = __ctx;
    openPlanModal(id, null, null, null, null, { forceEdit: true }); return;
  });

  def(['plan-ro-edit-feedback'], async (__ctx) => {
    const { id } = __ctx;
    openPlanFeedbackModal(id, { backDate: pfBackDate, forceEdit: true }); return;
  });

  /* ---- 工作反馈：挂在单条安排上 ---- */
  def(['plan-feedback'], async (__ctx) => {
    const { id } = __ctx;
    openPlanFeedbackModal(id, { backDate: currentDailyDate() }); return;
  });

  /* 遗留问题 ↔ 这条安排：挂上 / 摘掉。挂上后反馈窗、复核、问题详情三处口径一致 */
  def(['leftover-link'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    const pid = el.dataset.plan || '';
    const tp = DATA.plans.find(x => x.id === pid);
    if (!l || !tp) return;
    const on = (l.planIds || []).indexOf(pid) >= 0;
    const pfBox = document.querySelector('#modalLayer .pf-body[data-pf]');
    if (pfBox) pfCollect(tp);        // 弹窗里还没保存的反馈草稿先收住，重开不丢字
    applyPlanIssueLinks(l.id, on ? (l.planIds || []).filter(x => x !== pid) : (l.planIds || []).concat(pid));
    save();
    if (pfBox) pfReopen(pid);
    else renderKeepWeekScroll();
    toast(on ? '已从这条安排摘掉「' + tlClip(l.title, 14) + '」' : '已挂到这条安排，工作反馈里能直接看到');
    return;
  });

  /* 工作总结（周报）：入口在工作安排工具栏，按当前查看的周打开 */
  def(['workreport-open'], async (__ctx) => {
    const { el } = __ctx;
    if (typeof openWorkReport !== 'function') { toast('周报模块没加载，刷新后再试', 'warn'); return; }
    openWorkReport(el.dataset.week || toKey(state.weekStart));
    return;
  });

  def(['workreport-save'], async (__ctx) => {
    if (typeof workReportSave === 'function') await workReportSave();
    return;
  });

  def(['workreport-generate'], async (__ctx) => {
    if (typeof workReportGenerate === 'function') await workReportGenerate();
    return;
  });

  def(['workreport-copy'], async (__ctx) => {
    if (typeof workReportCopy === 'function') await workReportCopy();
    return;
  });

  def(['workreport-del'], async (__ctx) => {
    if (typeof workReportDelete === 'function') await workReportDelete();
    return;
  });
})();
