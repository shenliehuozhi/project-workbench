/* ============================================================================
 * clickactions.js —— 点击动作注册表
 *
 * 原来 bindEvents 里有一个 1561 行 / 328 个 case 的 switch (a)，所有按钮、菜单项、
 * 表格行内操作都挤在那里：加一个动作要滚到中间找空位，改一个动作要避开周围几十个
 * 不相干的 case，冲突几乎必然。
 *
 * 现在每个动作就是一个具名处理函数，按动作名字母序排列，靠 def([...], fn) 注册。
 * 分发在 app.js 的点击监听里：取 data-action → 查注册表 → await 执行。
 *
 * 约定：
 *   - 处理函数收到 ctx = { el, id, a, e }：el 是带 data-action 的元素、id 是
 *     el.dataset.id、a 是动作名、e 是原始点击事件；
 *   - 原来 case 里的 break 已等价改写为 return（跳出处理函数）；
 *   - 处理函数只依赖模块级全局（DATA / state / render / toast …），不依赖调用现场；
 *   - 新增动作：在这里加一条 def([...], async (ctx) => { ... })，不要在 app.js 里写分支。
 * ============================================================================ */
(function () {
  'use strict';

  const A = Object.create(null);
  function def(names, fn) {
    names.forEach(n => { A[n] = fn; });
    return fn;
  }

  def(['confirm-ok'], async (__ctx) => {
    settleConfirm(true); return;
  });

  def(['confirm-cancel'], async (__ctx) => {
    settleConfirm(false); return;
  });

  def(['confirm-third'], async (__ctx) => {
    settleConfirm(confirmThirdValue == null ? 'third' : confirmThirdValue); return;
  });

  def(['toggle-log-form'], async (__ctx) => {
    const { el } = __ctx;

    /* 详情里的跟进填写栏默认收起，点标题右侧的按钮才展开 / 收起 */
    const f = document.getElementById('formLogUpdate');
    if (!f) return;
    f.hidden = !f.hidden;
    el.innerHTML = icon(f.hidden ? 'plus' : 'x') + (f.hidden ? '展开填写栏' : '收起填写栏');
    if (!f.hidden) {
      const first = f.querySelector('textarea[name="text"]');
      if (first) first.focus();
    }
    return;
  });

  def(['list-pick'], async (__ctx) => {
    const { el, e } = __ctx;

    /* 手填框的候选箭头：优先原生 showPicker 展开 datalist，老浏览器退回聚焦后手输 */
    const wrap = el.closest('.list-input');
    const inp = wrap && wrap.querySelector('input[list]');
    if (inp) {
      if (typeof inp.showPicker === 'function') {
        try { inp.showPicker(); } catch (e) { inp.focus(); }
      } else inp.focus();
    }
    return;

    // 用户主动关：改过内容会先问一句（避免误点遮罩把写的字全丢掉）
  });

  def(['close-modal'], async (__ctx) => {
    const { el } = __ctx;
    await requestCloseModal({ outside: el.classList.contains('modal-backdrop') }); return;
  });

  def(['draft-drop'], async (__ctx) => {

    const mm = document.getElementById('modal');
    draftDrop(modalDraftKey(mm));
    const bar = mm.querySelector('.draft-bar');
    if (bar) bar.remove();
    toast('草稿已清掉，当前内容不变');
    return;
  });

  def(['modal-max'], async (__ctx) => {
    const { el } = __ctx;

    const mm = document.getElementById('modal');
    const on = mm.classList.toggle('modal-max');
    el.innerHTML = icon(on ? 'shrink' : 'expand');
    el.title = on ? '还原弹窗（Alt+Z）' : '放大弹窗（Alt+Z）';
    return;
  });

  def(['new-person'], async (__ctx) => {
    openPersonModal(); return;
  });

  def(['set-me'], async (__ctx) => {
    const { id } = __ctx;

    const p = personById(id);
    if (!p) return;
    const on = meId() === id;
    setMe(on ? '' : id);
    render();
    toast(on ? '已取消「我」，首页恢复显示全部项目' : '已设「' + p.name + '」为我：首页项目只看你当项目经理的');
    return;
  });

  def(['edit-person'], async (__ctx) => {
    const { id } = __ctx;
    openPersonModal(id); return;
  });

  def(['delete-person'], async (__ctx) => {
    const { id } = __ctx;

    const p = personById(id);
    if (!p) return;
    const n = personRefCount(id);
    if (!await askConfirm('确定删除人员「' + p.name + '」吗？' +
      (n ? '\n该人员已被 ' + n + ' 处记录引用；删除后历史记录仍保留姓名，但需重新选择人员。' : ''))) return;
    DATA.people = DATA.people.filter(x => x.id !== id);
    if (meId() === id) setMe('');
    closeModal(); commit('人员已从档案移除，历史姓名保留');
    return;
  });

  def(['export-people-csv'], async (__ctx) => {
    exportPeopleCsv(); return;
  });

  def(['person-type'], async (__ctx) => {
    const { el } = __ctx;
    state.personType = el.dataset.value; render(); return;
  });

  def(['open-person-projects'], async (__ctx) => {
    const { id } = __ctx;
    openPersonProjectsModal(id); return;
  });

  def(['toggle-person-quick'], async (__ctx) => {
    const { el } = __ctx;

    const box = el.closest('[data-person-field]');
    const quick = box ? box.querySelector('.person-quick') : null;
    if (quick) { quick.hidden = !quick.hidden; if (!quick.hidden) { const i = quick.querySelector('input'); if (i) i.focus(); } }
    return;
  });

  def(['person-add-full'], async (__ctx) => {
    const { el } = __ctx;
    openPersonModal(null, { above: true, defaultType: el.dataset.defaultType || 'internal',
      returnField: el.dataset.returnField || '' });
    return;
  });

  def(['quick-add-person'], async (__ctx) => {
    const { el } = __ctx;
    quickAddPerson(el); return;
  });

  def(['open-entity'], async (__ctx) => {
    const { el } = __ctx;
    openEntity(el.dataset.type, el.dataset.id); return;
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

  def(['lic-preview'], async (__ctx) => {
    const { el } = __ctx;
    licPreview(el.dataset.lic); return;
  });

  def(['att-preview'], async (__ctx) => {
    const { id } = __ctx;
    attPreview(id); return;
  });

  def(['att-download'], async (__ctx) => {
    const { id } = __ctx;
    attDownload(id); return;
  });

  def(['att-delete'], async (__ctx) => {
    const { id } = __ctx;
    attDelete(id); return;
  });

  def(['att-all'], async (__ctx) => {
    const { el } = __ctx;
    openAttachModal(el.dataset.attType || 'project', el.dataset.attId || ''); return;
  });

  def(['project-timeline'], async (__ctx) => {
    const { el } = __ctx;
    openProjectTimeline(el.dataset.id || state.selectedProjectId); return;
  });

  def(['knowledge-open'], async (__ctx) => {
    const { id } = __ctx;
    openKnowledgeModal(id); return;
  });

  def(['knowledge-edit'], async (__ctx) => {
    const { id } = __ctx;
    openKnowledgeForm(id || null, null, !document.getElementById('modalLayer').hidden); return;
  });

  def(['knowledge-delete'], async (__ctx) => {
    const { id } = __ctx;
    knowledgeDelete(id); return;
  });

  def(['knowledge-cat'], async (__ctx) => {
    const { el } = __ctx;
    state.knowledgeCat = el.dataset.value || 'all'; render(); return;
  });

  def(['log-to-knowledge'], async (__ctx) => {
    const { id } = __ctx;
    openKnowledgeFromLog(id); return;
  });

  def(['log-to-ticket'], async (__ctx) => {
    const { id } = __ctx;
    openTicketFromLog(id); return;
  });

  def(['timeline-export'], async (__ctx) => {
    const { el } = __ctx;
    exportTimelineCsv(el.dataset.id); return;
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

  def(['timeline-filter'], async (__ctx) => {
    const { el } = __ctx;

    state.timelineFilter = el.dataset.value || 'all';
    const tlp = document.querySelector('[data-tl-project]');
    const f = document.getElementById('tlFilter');
    const full = document.getElementById('tlFull');
    if (f) f.innerHTML = tlFilterHtml();
    if (full) full.innerHTML = timelineListHtml(tlp ? tlp.dataset.tlProject : state.selectedProjectId, 0);
    return;
  });

  def(['lic-detail'], async (__ctx) => {
    const { el } = __ctx;
    openLicDetail(el.dataset.id || '', el.dataset.lic); return;
  });

  def(['lic-route'], async (__ctx) => {
    const { el } = __ctx;
    attachPendingTo(el.dataset.id || ''); return;
  });

  def(['lic-reject-dismiss'], async (__ctx) => {
    licRejects = []; licRefreshUi(); return;
  });

  def(['new-project-for-customer'], async (__ctx) => {
    const { el } = __ctx;
    openProjectForCustomer(el.dataset.customer || '', el.dataset.asset || '', el.dataset.form === '1');
    return;
    /* 同客户多个项目：点候选就选中，并把下拉标成「人工选过」，后面补传证书不再改它 */
  });

  def(['lic-pick-project'], async (__ctx) => {
    const { el } = __ctx;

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
    return;
  });

  def(['lic-all-projects'], async (__ctx) => {

    const sel2 = document.querySelector('#formAsset [name="projectId"]');
    if (sel2) {
      licAllProjects(sel2);
      svcRefreshHint();
      custRefreshHint();
      const box = document.getElementById('licCustomerHint');
      if (box) box.innerHTML = '<span class="lca-plain">已改为从全部项目里选；证书客户与所选项目的客户名不一致时会提示。</span>';
    }
    return;
  });

  def(['svc-apply-project'], async (__ctx) => {
    svcApplyProjectToForm(); return;
  });

  def(['svc-update-project'], async (__ctx) => {
    const { el } = __ctx;
    await svcUpdateProject(el.dataset.id ? assetById(el.dataset.id) : null); return;
  });

  def(['cust-update-project'], async (__ctx) => {
    const { el } = __ctx;
    await custUpdateProject(el.dataset.id ? assetById(el.dataset.id) : null); return;
  });

  def(['lic-apply-expire'], async (__ctx) => {
    const { el } = __ctx;
    licApplyExpire(el.dataset.id || '', el.dataset.lic); return;
  });

  def(['lic-download'], async (__ctx) => {
    const { el } = __ctx;
    licDownload(el.dataset.lic); return;
  });

  def(['lic-delete'], async (__ctx) => {
    const { el } = __ctx;
    licDelete(el.dataset.id || '', el.dataset.lic); return;
  });

  def(['global-search'], async (__ctx) => {
    openSearchModal(); return;
  });

  def(['goto'], async (__ctx) => {
    const { el } = __ctx;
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
    /* 行内「更多」：菜单挂在 body 上做定位，按钮再点一次即收起（见 openRowMore） */
  });

  def(['row-more'], async (__ctx) => {
    const { el } = __ctx;
    /* 详情标题栏那枚⋯只列底部没有的动作，避免两处重复 */
    openRowMore(el, el.dataset.more === 'extra' ? { skip: MODAL_FOOT_ACTS } : null);
    return;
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

  def(['issue-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.issueTab = el.dataset.value === 'memo' ? 'memo' : 'todo'; render(); return;
  });

  def(['ops-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.opsTab = ['list', 'tickets', 'archive'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'board'; render(); return;
  });

  def(['todo-filter'], async (__ctx) => {
    const { el } = __ctx;
    state.todoFilter = ['done', 'all'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'open'; render(); return;
  });

  def(['todo-view'], async (__ctx) => {
    const { el } = __ctx;
    state.todoView = el.dataset.value === 'board' ? 'board' : 'list'; render(); return;
  });

  def(['issue-stale'], async (__ctx) => {
    state.issueStaleOnly = !state.issueStaleOnly; render(); return;
  });

  def(['issue-status'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) return;
    if (moveLogStatus(l, el.dataset.status)) commit('已移到「' + LOG_STATUS[el.dataset.status].label + '」');
    return;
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
    /* 工作安排右侧待办栏 */
  });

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
    /* 请假记录视图 */
  });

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

  def(['export-leave-csv'], async (__ctx) => {
    exportLeaveCsv(); return;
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
    /* ---- 账号 ---- */
  });

  def(['account-modal'], async (__ctx) => {
    await openMyAccountModal(); return;
  });

  def(['login-guard'], async (__ctx) => {
    const { el } = __ctx;

    const guard = el.tagName === 'INPUT' ? el : el.querySelector('input');
    const want = !!(guard && guard.checked);
    const applied = await setLoginGuard(want);
    if (!applied && guard) guard.checked = !want;   // 取消了就把勾恢复原样
    return;
  });

  def(['account-logout'], async (__ctx) => {
    await accountLogout(); return;
  });

  def(['account-reset'], async (__ctx) => {
    const { el } = __ctx;
    await accountResetPw(el.dataset.u); return;
  });

  def(['account-del'], async (__ctx) => {
    const { el } = __ctx;
    await accountDel(el.dataset.u); return;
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

  def(['new-project'], async (__ctx) => {
    openProjectModal(); return;
  });

  def(['import-projects-xlsx'], async (__ctx) => {
    document.getElementById('projectXlsxFile').click(); return;
  });

  def(['plan-xlsx-pick'], async (__ctx) => {
    document.getElementById('planXlsxFile').click(); return;
  });

  def(['copy-week-plan'], async (__ctx) => {

    const txt = weekPlanCopyText();
    if (!txt.replace(/[\t\s]/g, '')) { toast('本周（周一到周五）还没有工作安排可复制', 'warn'); return; }
    copyText(txt, '已复制本周安排：周一到周五 20 格。若粘出来挤在一个格子里，说明目标行是合并单元格，请用「逐条复制」');
    return;
  });

  def(['copy-week-plan-lines'], async (__ctx) => {

    const txt = weekPlanCopyTextLines();
    if (!txt) { toast('本周（周一到周五）还没有工作安排可复制', 'warn'); return; }
    copyText(txt, '已复制：每条安排一行，适合粘贴到合并单元格的内部表');
    return;
  });

  def(['copy-docpath'], async (__ctx) => {
    const { id } = __ctx;

    const p = projectById(id);
    const path = normDocPath(p && p.docPath);
    if (!path) { toast('这个项目还没填资料文件夹', 'warn'); return; }
    copyText(path, '已复制：粘到资源管理器地址栏回车即可打开', null, '复制失败，可手动选中路径复制');
    return;
  });

  def(['open-docpath'], async (__ctx) => {
    const { id } = __ctx;
    openDocPath(id); return;
  });

  def(['docpath-browse'], async (__ctx) => {
    openDocPathBrowser(); return;
  });

  def(['asset-xlsx-pick'], async (__ctx) => {
    document.getElementById('assetXlsxFile').click(); return;
  });

  def(['asset-batch-open'], async (__ctx) => {
    openAssetBatchModal(); return;
  });

  def(['abatch-pick-lic'], async (__ctx) => {

    const inp = document.getElementById('abatchLicFile');
    if (inp) inp.click();
    return;
  });

  def(['abatch-add-row'], async (__ctx) => {
    abatchAddRow(); return;
  });

  def(['abatch-apply-fill'], async (__ctx) => {
    abatchApplyFill(); return;
  });

  def(['abatch-del-row'], async (__ctx) => {
    const { el } = __ctx;
    abatchDeleteRow(el.dataset.key); return;
  });

  def(['abatch-del-lic'], async (__ctx) => {
    const { el } = __ctx;
    abatchDeleteEntry(el.dataset.eid); return;
  });

  def(['abatch-drop-pending'], async (__ctx) => {
    const { el } = __ctx;
    abatchDropPending(el.dataset.eid); return;
  });

  def(['abatch-switch-project'], async (__ctx) => {
    const { el } = __ctx;
    abatchSwitchProject(el.dataset.id); return;
  });

  def(['account-batch-open'], async (__ctx) => {
    openAccountBatchModal(); return;
  });

  def(['accbatch-add-row'], async (__ctx) => {
    if (accBatchState) { accBatchSyncRowsFromDom(); accBatchState.rows.push(accBatchNewRow()); accBatchRefresh(); }
    return;
  });

  def(['accbatch-add-same'], async (__ctx) => {
    const { el } = __ctx;
    accBatchAddSameRow(el.dataset.eid); return;
  });

  def(['accbatch-apply-fill'], async (__ctx) => {
    accBatchApplyFill(); return;
  });

  def(['accbatch-del-row'], async (__ctx) => {
    const { el } = __ctx;
    if (accBatchState) {
      accBatchSyncRowsFromDom();
      accBatchState.rows = accBatchState.rows.filter(r => r.eid !== el.dataset.eid);
      accBatchRefresh();
    }
    return;
  });

  def(['account-xlsx-pick'], async (__ctx) => {
    document.getElementById('accountXlsxFile').click(); return;
  });

  def(['aimp-confirm'], async (__ctx) => {
    confirmAssetImport(); return;
  });

  def(['plimp-confirm'], async (__ctx) => {
    confirmPlanImport(); return;
  });

  def(['pimp-confirm'], async (__ctx) => {
    confirmProjectImport(); return;
  });

  def(['new-project-from-picker'], async (__ctx) => {

    if (await askConfirm('新建项目档案会离开当前正在编辑的安排，确定继续吗？')) {
      const pf = document.getElementById('formPlan');
      const date = pf && pf.elements['date'] ? pf.elements['date'].value : '';
      openProjectModalFromPlan(date || todayKey());
    }
    return;
  });

  def(['proj-peek'], async (__ctx) => {
    const { el } = __ctx;
    openProjectPeekModal(el.dataset.project); return;
  });

  def(['proj-peek-full'], async (__ctx) => {
    const { el } = __ctx;

    if (await askConfirm('将离开当前编辑并打开该项目的完整档案，已填但未保存的内容会丢，确定吗？')) {
      state.selectedProjectId = el.dataset.project;
      state.view = 'projects'; state.projectKeyword = ''; state.projectView = 'detail';
      modalFrames = [];                 // 叠起来的几层一起关掉，别留残影
      closeModal();
      render();
    }
    return;
  });

  def(['open-project-archive'], async (__ctx) => {
    const { el } = __ctx;

    if (!el.dataset.project) { toast('请先选择一个项目档案'); return; }
    if (await askConfirm('将离开当前编辑并打开该项目档案，确定吗？')) {
      state.selectedProjectId = el.dataset.project;
      state.view = 'projects'; state.projectKeyword = ''; state.projectView = 'detail';
      closeModal(); render();
    }
    return;
  });

  def(['template-picker'], async (__ctx) => {
    openTemplatePicker(); return;
  });

  def(['new-template'], async (__ctx) => {
    openTemplateForm(); return;
  });

  def(['edit-template'], async (__ctx) => {
    const { el } = __ctx;
    openTemplateForm(el.dataset.id); return;
  });

  def(['delete-template'], async (__ctx) => {
    const { el } = __ctx;
    deleteTemplate(el.dataset.id); return;
  });

  def(['use-template'], async (__ctx) => {
    const { el } = __ctx;
    useTemplate(el.dataset.id); return;
  });

  def(['clear-template'], async (__ctx) => {
    clearProjectTemplate(); return;
  });

  def(['new-ticket'], async (__ctx) => {
    const { el } = __ctx;
    openTicketModal(null, { above: !!el.closest('.modal') }); return;
  });

  def(['open-ticket'], async (__ctx) => {
    const { id } = __ctx;
    openTicketDetail(id); return;
    /* 从工作反馈的关联区点开支持单：先把反馈窗里写了一半的内容收住，
     再叠一层详情，关掉就回到反馈窗（与 open-issue 同一套路）。 */
  });

  def(['open-ticket-linked'], async (__ctx) => {
    const { id } = __ctx;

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
    return;

    /* 把直接关联的支持单从这条安排上摘掉 */
  });

  def(['ticket-unlink-plan'], async (__ctx) => {
    const { el, id } = __ctx;

    const t = (DATA.tickets || []).find(x => x.id === id);
    const pid = el.dataset.plan || '';
    const tp = DATA.plans.find(x => x.id === pid);
    if (!t || !tp) return;
    const pfBox = document.querySelector('#modalLayer .pf-body[data-pf]');
    if (pfBox) pfCollect(tp);
    tp.ticketIds = (tp.ticketIds || []).filter(x => x !== id);
    save();
    if (pfBox) pfReopen(pid); else renderKeepWeekScroll();
    toast('已从这条安排摘掉支持单 #' + (t.no || ''));
    return;
  });

  def(['edit-ticket'], async (__ctx) => {
    const { el, id } = __ctx;
    openTicketModal(id, { above: !!el.closest('.modal'), returnDetail: true }); return;
  });

  def(['delete-ticket'], async (__ctx) => {
    const { id } = __ctx;
    await deleteTicket(id); return;
  });

  def(['ticket-close'], async (__ctx) => {
    const { id } = __ctx;
    openCloseTicketModal(id); return;
  });

  def(['ticket-reopen'], async (__ctx) => {
    const { id } = __ctx;
    reopenTicket(id); return;
  });

  def(['ops-report'], async (__ctx) => {
    openOpsReport(state.opsMonth, state.opsProject); return;
  });

  def(['report-tab'], async (__ctx) => {
    const { el } = __ctx;
    switchReportPane(el.dataset.value === 'md' ? 'md' : 'preview'); return;
  });

  def(['report-copy'], async (__ctx) => {
    await copyReportText(); return;
  });

  def(['report-download'], async (__ctx) => {
    downloadReport(); return;
  });

  def(['report-docx'], async (__ctx) => {
    exportReportWord(); return;
  });

  def(['report-pdf'], async (__ctx) => {
    exportReportPdf(); return;
  });

  def(['export-project-csv'], async (__ctx) => {
    exportProjectCsv(); return;
  });

  def(['edit-project'], async (__ctx) => {
    const { id } = __ctx;
    openProjectModal(id); return;
  });

  def(['select-project'], async (__ctx) => {
    const { id } = __ctx;
    state.selectedProjectId = id; state.projectView = 'detail'; render(); return;
  });

  def(['switch-project'], async (__ctx) => {
    openProjectSwitchModal(); return;
  });

  def(['switch-project-pick'], async (__ctx) => {
    const { id } = __ctx;
    pickProjectSwitch(id); return;
  });

  def(['save-map-key'], async (__ctx) => {

    const inp = document.getElementById('mapKeyInput');
    const v = inp ? inp.value.trim() : '';
    if (!v) { toast('先粘贴 key'); return; }
    setMapKey(v);
    tmapLoading = null;
    render();
    toast('已保存腾讯地图 key：只有这台设备生效');
    return;
  });

  def(['clear-map-key'], async (__ctx) => {
    setMapKey('');
    tmapLoading = null;
    render();
    toast('已清除腾讯地图 key');
    return;
  });

  def(['save-amap-key'], async (__ctx) => {

    const inp = document.getElementById('amapKeyInput');
    const v = inp ? inp.value.trim() : '';
    if (!v) { toast('先粘贴 key'); return; }
    setAmapKey(v);
    amapLoading = null;
    if (!mapProviderPref()) setMapProvider('amap');   // 只有高德有 key 时，默认就用它
    render();
    toast('已保存高德地图 key：只有这台设备生效');
    return;
  });

  def(['clear-amap-key'], async (__ctx) => {
    setAmapKey('');
    amapLoading = null;
    render();
    toast('已清除高德地图 key');
    return;
  });

  def(['save-amap-sec'], async (__ctx) => {

    const inp = document.getElementById('amapSecInput');
    const v = inp ? inp.value.trim() : '';
    if (!v) { toast('先粘贴安全密钥'); return; }
    setAmapSecurity(v);
    amapLoading = null;
    render();
    toast('已保存高德安全密钥');
    return;
  });

  def(['clear-amap-sec'], async (__ctx) => {
    setAmapSecurity('');
    amapLoading = null;
    render();
    toast('已清除高德安全密钥');
    return;
  });

  def(['use-map-provider'], async (__ctx) => {
    const { el } = __ctx;
    setMapProvider(el.dataset.which);
    render();
    toast('内嵌地图改用' + mapNameOf(el.dataset.which));
    return;
    /* ---- 项目地址 · 地图选点 ---- */
  });

  def(['geo-pick'], async (__ctx) => {
    const { el } = __ctx;
    openGeoPickerModal(el.closest('form'), el.closest('[data-addr-row]')); return;
  });

  def(['addr-sug-pick'], async (__ctx) => {
    const { el } = __ctx;
    addrSugPick(Number(el.dataset.i)); return;
  });

  def(['geo-prov'], async (__ctx) => {
    const { el, e } = __ctx;

    /* 弹窗里切换内嵌地图：两家 key 都配了才出现，点了就换图商重挂地图，已选的坐标不丢 */
    const w = el.dataset.which === 'amap' ? 'amap' : 'tencent';
    if (!mapKeyOf(w)) { toast(mapNameOf(w) + '还没配 key', 'warn'); return; }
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
    return;
  });

  def(['geo-clear'], async (__ctx) => {
    const { el } = __ctx;
    writeFormGeo(el.closest('form'), { geo: null }); toast('已清除项目坐标，地址文字不变'); return;
  });

  def(['addr-add'], async (__ctx) => {
    const { el } = __ctx;
    addrAddRow(el.closest('form')); return;
  });

  def(['addr-remove'], async (__ctx) => {
    const { el } = __ctx;

    const row = el.closest('[data-addr-row]');
    if (row && row.parentElement) row.parentElement.removeChild(row);
    return;
  });

  def(['fix-addr'], async (__ctx) => {
    const { el } = __ctx;
    fixProjectAddr(el.dataset.id); return;
  });

  def(['geo-open'], async (__ctx) => {
    const { el } = __ctx;

    const kwEl = document.querySelector('[data-geo-kw]');
    window.open(geoSearchUrl(el.dataset.which, kwEl ? kwEl.value : ''), '_blank', 'noopener');
    return;
  });

  def(['geo-res-pick'], async (__ctx) => {
    const { el } = __ctx;
    geoSetPick(Number(el.dataset.lat), Number(el.dataset.lng), el.dataset.addr || ''); return;
  });

  def(['geo-clear-pick'], async (__ctx) => {
    const { e } = __ctx;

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
    return;
  });

  def(['geo-apply'], async (__ctx) => {
    const { e } = __ctx;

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
    return;
  });

  def(['project-back-table'], async (__ctx) => {
    state.projectView = 'table'; render(); return;
  });

  def(['project-status'], async (__ctx) => {
    const { el } = __ctx;
    state.projectStatus = el.dataset.value; render(); return;
  });

  def(['plan-date-workday'], async (__ctx) => {

    /* 跳到下个工作日：跳过周末、法定假期与调休补班，用户仍然可以手动改 */
    const inp = document.querySelector('#formPlan input[name="date"]');
    if (!inp) return;
    inp.value = nextWorkdayKey(inp.value || todayKey());
    refreshPlanDateHint();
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
    return;
  });

  def(['delete-project'], async (__ctx) => {
    const { id } = __ctx;
    if (await askConfirm('删除项目会保留其下已有关联记录（显示为未关联项目），确定删除吗？')) {
      DATA.projects = DATA.projects.filter(x => x.id !== id);
      if (state.selectedProjectId === id) state.selectedProjectId = (DATA.projects[0] || {}).id || null;
      closeModal(); commit('项目已删除');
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
    /* ---- 工作反馈：挂在单条安排上 ---- */
    /* 只读详情 → 明确进入编辑态（已交代过的安排默认只陈述，不摊开表单） */
  });

  def(['plan-ro-edit-plan'], async (__ctx) => {
    const { id } = __ctx;
    openPlanModal(id, null, null, null, null, { forceEdit: true }); return;
  });

  def(['plan-ro-edit-feedback'], async (__ctx) => {
    const { id } = __ctx;
    openPlanFeedbackModal(id, { backDate: pfBackDate, forceEdit: true }); return;
  });

  def(['plan-feedback'], async (__ctx) => {
    const { id } = __ctx;
    openPlanFeedbackModal(id, { backDate: currentDailyDate() }); return;
  });

  def(['pf-status'], async (__ctx) => {
    const { el, id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    pfCollect(p);
    if (p.status === el.dataset.value) return;
    setPlanStatus(p, el.dataset.value);
    save();
    openPlanFeedbackModal(p.id, { backDate: pfBackDate, forceEdit: true });
    return;

    /* 部分完成 → 持续跟进问题：新建一条 issue 并挂回原安排，原安排的状态 / 工时 / 复核都不动 */
  });

  def(['pf-to-issue'], async (__ctx) => {
    const { id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    pfCollect(p);                       // 先把写了一半的反馈收进数据，别转问题把反馈丢了
    const existed = pfFollowIssueOf(p);
    if (existed) { openIssueModal(existed.id); return; }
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
    return;
  });

  def(['ticket-contact-add'], async (__ctx) => {
    const { el } = __ctx;

    const f = el.closest('form') || document.getElementById('formTicket');
    const box = f && f.querySelector('.ticket-contacts');
    if (box) {
      box.insertAdjacentHTML('beforeend', ticketContactRowsHtml([{ name: '', phone: '' }]));
      const row = box.lastElementChild;
      if (row) row.querySelector('.tc-name').focus();
    }
    return;
  });

  def(['ticket-contact-del'], async (__ctx) => {
    const { el } = __ctx;

    const row = el.closest('.ticket-contact-row');
    const box = row && row.parentElement;
    if (box) {
      if (box.querySelectorAll('.ticket-contact-row').length > 1) row.remove();
      else { row.querySelector('.tc-name').value = ''; row.querySelector('.tc-phone').value = ''; }
    }
    return;
  });

  def(['pf-cause'], async (__ctx) => {
    const { el, id } = __ctx;
    togglePfCause(id, el.dataset.value); return;
  });

  def(['pf-person'], async (__ctx) => {
    const { el, id } = __ctx;
    togglePfPerson(id, el.dataset.value); return;
    /* 遗留问题 ↔ 这条安排：挂上 / 摘掉。挂上后反馈窗、复核、问题详情三处口径一致 */
  });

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

    /* 遗留问题：登记类型只切按钮态，不重绘，免得把三块输入里写了一半的字冲掉 */
  });

  def(['pf-add-kind'], async (__ctx) => {
    const { el } = __ctx;

    const row = el.closest('.pf-left-add');
    if (!row) return;
    const v = el.dataset.value === 'issue' ? 'issue' : 'todo';
    row.dataset.pfAddKind = v;
    Array.prototype.forEach.call(row.querySelectorAll('[data-action="pf-add-kind"]'), b => {
      b.classList.toggle('is-on', b.dataset.value === v);
    });
    return;
  });

  def(['pf-left-add'], async (__ctx) => {
    const { el } = __ctx;
    addPlanLeftItem(el); return;
    /* 标题 / 第 ② 块里的「关联 N 条」入口：滚回置顶区块并高亮一下 */
  });

  def(['pf-focus-linked'], async (__ctx) => {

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
    return;

    /* 关联事项就地反馈：把 CASE 带过来 / 追加一条跟进 / 连同进展一起标记已解决 */
  });

  def(['pf-quick-fill'], async (__ctx) => {
    const { el } = __ctx;

    const inp = pfQuickInput(el.dataset.log || '');
    const cs = document.getElementById('pfCase');
    const v = cs ? String(cs.value).trim() : '';
    if (!inp) return;
    if (!v) { toast('「CASE / 现场情况」还是空的，先写点现场情况', 'warn'); return; }
    inp.value = (String(inp.value).trim() ? String(inp.value).replace(/\s+$/, '') + '\n' : '') + v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
    toast('已把 CASE 带进这条事项的进展，可再补一句结论');
    return;
  });

  def(['pf-quick-add'], async (__ctx) => {
    const { el, id } = __ctx;
    pfQuickFeedback(id, el.dataset.log, 'add'); return;
  });

  def(['pf-quick-done'], async (__ctx) => {
    const { el, id } = __ctx;
    pfQuickFeedback(id, el.dataset.log, 'done'); return;
  });

  def(['pf-save'], async (__ctx) => {
    const { id } = __ctx;
    savePlanFeedback(id); return;
    /* 第三条出路：这条还得做、但说不清哪天 → 转成待办，安排退场。
     待办带 projectId / planIds，在待办里点「排到工作安排」就能重新排期；
     原安排那天的记录留着对账，但不再算待办、不进复核。 */
  });

  def(['pf-handoff'], async (__ctx) => {
    const { id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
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
    return;
  });

  def(['pf-reset'], async (__ctx) => {
    const { id } = __ctx;

    const p = DATA.plans.find(x => x.id === id);
    if (!p) return;
    if (!await askConfirm('把这条改回「未开始」？反馈说明会保留，状态与顺延日期清掉（已生成的顺延安排不会删）。')) return;
    pfCollect(p);
    setPlanStatus(p, 'todo');
    p.carryTo = '';
    save(); render(); closeModal();
    const back = pfBackDate; pfBackDate = '';
    if (back) openDailyModal(back);
    toast('已撤销交代，改回未开始');
    return;
  });

  def(['new-log'], async (__ctx) => {
    const { el } = __ctx;
    openLogModal(null, todayKey(), el.dataset.kind || 'issue', el.dataset.project || ''); return;
  });

  def(['open-issue'], async (__ctx) => {
    const { id } = __ctx;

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
    return;
  });

  def(['edit-log-from-issue'], async (__ctx) => {
    const { id } = __ctx;

    openLogModal(id);
    const f = document.getElementById('formLogEdit');
    if (f) { f.dataset.editId = id; f.dataset.backIssue = id; }
    return;
  });

  def(['reopen-log'], async (__ctx) => {
    const { id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) return;
    if (await askConfirm('重新打开后问题回到「待处理」，重新计入未解决问题，确定吗？')) {
      addLogUpdate(l, { status: 'open', text: '问题复现 / 结论未通过验证，重新打开继续跟进', author: ownerLabel(l), authorId: l.ownerId || '' });
      save(); render(); openIssueModal(id);
      toast('已重新打开，累计 ' + (l.reopenCount || 0) + ' 次');
    }
    return;
  });

  def(['export-log-csv'], async (__ctx) => {
    const { el } = __ctx;
    exportLogCsv(el.dataset.kind || ''); return;
    /* 外观主题：切换即落盘，卡片就地刷新选中态，不重开弹窗 */
  });

  def(['open-theme'], async (__ctx) => {
    openThemeModal(); return;
  });

  def(['theme-pick'], async (__ctx) => {
    const { el } = __ctx;
    {
    const tid = el.dataset.id || '';
    applyTheme(tid);
    const grid = document.querySelector('.theme-grid');
    if (grid) grid.innerHTML = themeCardsHtml(themeById(tid).id);
    toast('已切换到「' + themeById(tid).name + '」');
    return;
    }
    /* 子任务：新增 / 勾选 / 删除都即时存盘并重开编辑弹窗，进度立刻刷新。
     若当前不在编辑弹窗（如从列表就地打开），仍回列表，不强行弹详情。 */
  });

  def(['subtask-quick'], async (__ctx) => {
    const { el } = __ctx;
    openQuickSubtask(el); return;
  });

  def(['subtask-quick-cancel'], async (__ctx) => {
    closeQuickSubtask(); return;
  });

  def(['subtask-add'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) { toast('这条记录已不存在'); return; }
    const box = el.closest('.subtask-add');
    const input = box && box.querySelector('[data-subtask-title]');
    const title = input ? String(input.value || '').trim() : '';
    if (!title) { toast('先写下这条子任务要做什么'); if (input) input.focus(); return; }
    if (!Array.isArray(l.subtasks)) l.subtasks = [];
    l.subtasks.push({ id: uid(), title, done: false });
    save(); render(); reopenLogModalKeepingDraft(l.id);
    toast('子任务已添加');
    return;
  });

  def(['subtask-toggle'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    const s = l && subtasksOf(l).find(x => x.id === el.dataset.sid);
    if (!s) return;
    s.done = !s.done;
    save(); render(); reopenAfterSubtask(id);
    return;
  });

  def(['subtask-del'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l || !Array.isArray(l.subtasks)) return;
    l.subtasks = l.subtasks.filter(x => x.id !== el.dataset.sid);
    save(); render(); reopenAfterSubtask(id);
    toast('子任务已删除');
    return;
  });

  def(['edit-log'], async (__ctx) => {
    const { id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    const dailyOpen = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
    openLogModal(id);
    const f = document.getElementById('formLogEdit');
    if (f) { f.dataset.editId = id; if (dailyOpen && l) f.dataset.dailyDate = l.date; }
    return;
  });

  def(['delete-log'], async (__ctx) => {
    const { id } = __ctx;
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
    return;
  });

  def(['resolve-fill'], async (__ctx) => {
    const { id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    const ta = document.querySelector('#formResolve textarea[name="solution"]');
    if (!l || !ta) return;
    const last = updatesOf(l).slice().reverse().find(u => String(u.text || '').trim());
    if (!last) return;
    const v = String(last.text || '').trim();
    ta.value = String(ta.value || '').trim()
      ? String(ta.value).replace(/\s+$/, '') + '\n' + v : v;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    toast('已带入最后一条跟进，补一句根因 / 处理方式就能关闭');
    return;
  });

  def(['resolve-log'], async (__ctx) => {
    const { id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) return;
    /* 问题不能一键静默关闭，必须留一句能看懂的结论；待办 / 备忘仍旧一键完成 */
    if (isIssue(l)) { openResolveModal(id); return; }
    addLogUpdate(l, { status: 'resolved', text: '快速标记为已解决', author: ownerLabel(l), authorId: l.ownerId || '', solution: l.solution });
    logEvent('status', '「' + l.title + '」已完成',
      [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
        .concat(l.assetId ? [{ type: 'asset', id: l.assetId }] : []),
      { type: 'log', id: l.id });
    const wasDaily = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
    save();
    if (wasDaily && l) openDailyModal(l.date); else render();
    toast('已标记为解决，可在跟进里补充最终结论');
    return;
  });

  def(['filter'], async (__ctx) => {
    const { el } = __ctx;
    state.issueFilter = el.dataset.value; render(); return;
  });

  def(['asset-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.assetTab = el.dataset.value; state.assetStatus = 'all'; state.assetCustomer = 'all'; state.assetKeyword = '';
    state.stagePick = {};
    state.expiryKind = 'all'; state.expiryLevel = 'all';
    render();
    return;
  });

  def(['expiry-level'], async (__ctx) => {
    const { el } = __ctx;
    state.expiryLevel = el.dataset.value; render(); return;
  });

  def(['expiry-kind'], async (__ctx) => {
    const { el } = __ctx;
    state.expiryKind = el.dataset.value; render(); return;
  });

  def(['expiry-clear'], async (__ctx) => {
    state.expiryKind = 'all'; state.expiryLevel = 'all'; state.assetProject = 'all';
    state.assetCustomer = 'all'; state.assetKeyword = '';
    render();
    return;
  });

  def(['renew'], async (__ctx) => {
    const { el } = __ctx;
    openRenewModal(el.dataset.key); return;
  });

  def(['export-expiry-csv'], async (__ctx) => {
    exportExpiryCsv(); return;
  });

  def(['new-asset'], async (__ctx) => {
    const { el } = __ctx;
    openAssetModal(null, el.dataset.project); return;
  });

  def(['edit-asset'], async (__ctx) => {
    const { id } = __ctx;
    openAssetModal(id); return;
  });

  def(['stage-advance'], async (__ctx) => {
    const { id } = __ctx;
    openStageModal(id); return;
  });

  def(['stage-pick'], async (__ctx) => {
    const { id } = __ctx;

    if (state.stagePick[id]) delete state.stagePick[id]; else state.stagePick[id] = 1;
    render();
    return;
  });

  def(['stage-pick-clear'], async (__ctx) => {
    state.stagePick = {}; render(); return;
  });

  def(['stage-batch'], async (__ctx) => {

    const ids = Object.keys(state.stagePick).filter(x => state.stagePick[x]);
    let ok = 0, skip = 0;
    ids.forEach(x => {
      const a = assetById(x);
      if (!a || !stageStep(a)) { skip++; return; }
      if (advanceStage(a, todayKey())) ok++;
    });
    state.stagePick = {};
    commit('已推进 ' + ok + ' 台设备' + (skip ? '，' + skip + ' 台已在最后阶段跳过' : ''));
    return;
  });

  def(['stage-stop'], async (__ctx) => {
    const { id } = __ctx;
    openStopModal(id); return;
  });

  def(['stage-resume'], async (__ctx) => {
    const { id } = __ctx;

    const a = assetById(id);
    if (!a) return;
    resumeAsset(a);
    commit('已恢复关注，回到' + ASSET_STAGE[stageOf(a)].label);
    openAssetDetail(id);
    return;
  });

  def(['delete-asset'], async (__ctx) => {
    const { id } = __ctx;
    if (await askConfirm('确定删除这台设备吗？关联的账号与问题记录会保留，已上传的 License 文件也会一并删除。')) {
      const gone = assetById(id);
      if (gone) assetLicList(gone).forEach(x => licDrop(x.id));
      DATA.assets = DATA.assets.filter(x => x.id !== id);
      closeModal(); commit('设备已删除');
    }
    return;
  });

  def(['new-account'], async (__ctx) => {
    const { el } = __ctx;
    openAccountModal(null, el.dataset.project, el.dataset.asset); return;
  });

  def(['edit-account'], async (__ctx) => {
    const { id } = __ctx;
    openAccountModal(id); return;
    /* 项目档案里账号行直接点登录地址就能开登录页：省掉「先看详情再复制」那一步 */
  });

  def(['open-account-url'], async (__ctx) => {
    const { el } = __ctx;

    const href = resHref(el.dataset.url);
    if (!href) { toast('这个账号还没填登录地址', 'warn'); return; }
    window.open(href, '_blank', 'noopener');
    return;
  });

  def(['delete-account'], async (__ctx) => {
    const { id } = __ctx;
    if (await askConfirm('确定删除这个账号记录吗？')) {
      DATA.accounts = DATA.accounts.filter(x => x.id !== id);
      closeModal(); commit('账号已删除');
    }
    return;
  });

  def(['toggle-credential'], async (__ctx) => {
    const { id } = __ctx;

    /* 加密且锁定时不渲染这个按钮；万一状态漂移，转去解锁而不是傻傻地显示空串 */
    const acct = accountById(id);
    if (acct && acct.credEnc === 1 && credLocked()) { openCredUnlockModal({ onDone: () => render() }); return; }
    state.credentialShown[id] = !state.credentialShown[id];
    refreshAssetTable();
    return;
  });

  def(['cred-enable'], async (__ctx) => {
    openCredEnableModal(); return;
  });

  def(['cred-unlock'], async (__ctx) => {
    openCredUnlockModal({ onDone: () => { render(); toast('已解锁，凭据可查看'); } });
    return;
  });

  def(['cred-lock'], async (__ctx) => {
    cred.unlocked = false; cred.key = null; cred.plain = {};
    state.credentialShown = {};
    render(); toast('已锁定：凭据需重新解锁才能查看');
    return;
  });

  def(['cred-change'], async (__ctx) => {
    openCredChangeModal(); return;
  });

  def(['cred-disable'], async (__ctx) => {
    openCredDisableModal(); return;
  });

  def(['cred-unlock-from'], async (__ctx) => {
    const { el, id } = __ctx;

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
    return;
  });

  def(['backup-now'], async (__ctx) => {
    backupNow(); return;
  });

  def(['backup-write-now'], async (__ctx) => {
    backupWriteNow(); return;
  });

  def(['backup-enable'], async (__ctx) => {
    backupEnable(); return;
  });

  def(['backup-disable'], async (__ctx) => {
    backupDisable(); return;
  });

  def(['backup-reauth'], async (__ctx) => {
    backupReauth(); return;
  });

  def(['server-backup-run'], async (__ctx) => {
    serverBackupRun(); return;
  });

  def(['server-backup-refresh'], async (__ctx) => {
    loadServerBackup(); return;
  });

  def(['goto-data'], async (__ctx) => {
    state.view = 'data'; render(); return;
  });

  def(['export'], async (__ctx) => {
    exportData(false); return;
  });

  def(['export-safe'], async (__ctx) => {
    exportData(true); return;
  });

  def(['export-csv'], async (__ctx) => {
    exportAssetCsv(); return;
  });

  def(['project-report'], async (__ctx) => {
    const { el, id } = __ctx;
    openReportModal('project', id, el.dataset.value || 'cutover'); return;
  });

  def(['issue-report'], async (__ctx) => {
    const { id } = __ctx;
    openReportModal('issue', id, 'workorder'); return;
  });

  def(['report-switch'], async (__ctx) => {
    const { el, id } = __ctx;
    openReportModal('project', id, el.dataset.value === 'acceptance' ? 'acceptance' : 'cutover'); return;
  });

  def(['export-sqlite'], async (__ctx) => {
    exportSqlite(); return;
  });

  def(['import-sqlite'], async (__ctx) => {
    document.getElementById('importSqlite').click(); return;
  });

  def(['import-full-backup'], async (__ctx) => {
    document.getElementById('importFullBackup').click(); return;
  });

  def(['lic-rsa-import'], async (__ctx) => {
    document.getElementById('importLicRsa').click(); return;
  });

  def(['lic-rsa-clear'], async (__ctx) => {
    if (await askConfirm('清空额外导入的设备公钥？内置的 coll.pub 会保留，仍可直接解 v2 加密授权。')) {
      clearLicRsaKeys();
      toast('已清空额外导入的设备公钥，内置公钥仍可用');
      render();
    }
    return;
  });

  def(['wecom-save'], async (__ctx) => {
    wecomSave(); return;
  });

  def(['wecom-test'], async (__ctx) => {
    wecomTest(); return;
  });

  def(['wecom-clear'], async (__ctx) => {
    wecomClear(); return;
  });

  def(['wecom-refresh'], async (__ctx) => {
    wecomCfg = null; wecomLoadTried = true; loadWecomCfg().then(() => render()); return;
  });

  def(['wecom-tab'], async (__ctx) => {
    const { el } = __ctx;

    const name = el && el.dataset ? el.dataset.table : '';
    if (name && name !== wecomActiveTable) {
      wecomActiveTable = name;
      wecomCfg = wecomTableCfg(name) || null;
      wecomCustomState = null;
      render();
      loadWecomCustomState().then(() => { if (wecomActiveTable === name && state.view === 'data') render(); });
    }
    return;
  });

  def(['wecom-table-add'], async (__ctx) => {
    openWecomTableAdd(); return;
  });

  def(['wecom-table-remove'], async (__ctx) => {
    wecomTableRemove(); return;
  });

  def(['wecom-table-preview'], async (__ctx) => {
    wecomTablePreview(); return;
  });

  def(['wecom-table-force'], async (__ctx) => {
    wecomTablePreview(true); return;
  });

  def(['wecom-table-push'], async (__ctx) => {
    wecomTablePush(); return;
  });

  def(['wecom-table-clear'], async (__ctx) => {

    const label = (wecomCfg && wecomCfg.label) || '这张表';
    if (!await askConfirm('清除「' + label + '」的推送标记与行关联？\n清除后再次推送会新建行（适合你在企微表里删过行、想重建的情况）。正常改内容不用清，直接推送即可更新原行。')) return;
    fetch('/api/wecom/table/clear', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: wecomActiveTable })
    }).then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除标记与关联，下次推送将新建行'); });
    return;
  });

  def(['wecom-push'], async (__ctx) => {
    wecomPushPreview(); return;
  });

  def(['wecom-push-force'], async (__ctx) => {
    wecomPushPreview(wecomPushWeek || weekKeys(), true); return;
  });

  def(['wecom-push-go'], async (__ctx) => {
    wecomPushGo(); return;
  });

  def(['wecom-project-push'], async (__ctx) => {
    wecomProjectPushPreview(); return;
  });

  def(['wecom-project-push-force'], async (__ctx) => {
    wecomProjectPushPreview(true); return;
  });

  def(['wecom-project-push-go'], async (__ctx) => {
    wecomProjectPushGo(); return;
  });

  def(['wecom-project-clear'], async (__ctx) => {

    if (!await askConfirm('清除项目信息表的推送标记与行关联？清除后再次推送会新建项目行（适合你在企微表里删过行、想重建的情况）。正常改项目内容不用清，直接推送即可更新原行。')) return;
    fetch('/api/wecom/project/clear', { method: 'POST', credentials: 'same-origin' })
      .then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除项目标记与关联，下次推送将新建行'); });
    return;
  });

  def(['wecom-push-week-prev'], async (__ctx) => {

    const base = fromKey((wecomPushWeek || weekKeys())[0]);
    wecomPushPreview(weekKeysOf(toKey(addDays(base, -7))));
    return;
  });

  def(['wecom-push-week-next'], async (__ctx) => {

    const base = fromKey((wecomPushWeek || weekKeys())[0]);
    wecomPushPreview(weekKeysOf(toKey(addDays(base, 7))));
    return;
  });

  def(['wecom-sync-toggle'], async (__ctx) => {
    const { el, e } = __ctx;

    const on = el && el.checked;
    fetch('/api/wecom/sync/settings', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !!on }) })
      .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '设置失败', 'warn'); } else { await loadWecomCfg(); render(); toast(on ? '已开启每周日自动同步' : '已关闭自动同步'); } })
      .catch(e => toast('设置失败：' + e.message, 'warn'));
    return;
  });

  def(['wecom-auto-toggle'], async (__ctx) => {
    const { el, e } = __ctx;

    const on = el && el.checked;
    fetch('/api/wecom/sync/settings', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: !!on }) })
      .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '设置失败', 'warn'); } else { await loadWecomCfg(); render(); toast(on ? '已开启：保存后自动推送改动' : '已关闭实时推送'); } })
      .catch(e => toast('设置失败：' + e.message, 'warn'));
    return;
  });

  def(['wecom-sync-auto-run'], async (__ctx) => {
    const { el, e } = __ctx;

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
    return;
  });

  def(['wecom-sync-run'], async (__ctx) => {
    const { el, e } = __ctx;

    const btn = el.closest ? el.closest('button') : null;
    if (btn) btn.disabled = true;
    fetch('/api/wecom/sync/run', { method: 'POST', credentials: 'same-origin' })
      .then(async r => { const j = await r.json(); await loadWecomCfg(); render();
        if (j.status === 'failed') toast('检查完成：有 ' + (j.pendingTodo || []).length + ' 条未更新状态，未推送', 'warn');
        else if (j.status === 'ok') toast('已自动同步 ' + j.count + ' 条到企业微信');
        else toast(j.detail || '检查完成：无需推送'); })
      .catch(e => toast('检查失败：' + e.message, 'warn'));
    return;
  });

  def(['wecom-sync-clear'], async (__ctx) => {

    if (!await askConfirm('清除所有「已推送」标记和与企微行的关联？清除后再次推送会新建行（适合你在企微表里删过行、想重建的情况）。正常改内容不用清，直接推送即可更新原行。')) return;
    fetch('/api/wecom/sync/clear', { method: 'POST', credentials: 'same-origin' })
      .then(async () => { await wecomReloadAfterPush(); await loadWecomCfg(); render(); toast('已清除标记与关联，下次推送将新建行'); });
    return;
  });

  def(['open-mdimgs'], async (__ctx) => {
    openMdImgModal(); return;
  });

  def(['run-sql'], async (__ctx) => {
    runSqlQuery(); return;
  });

  def(['sql-sample'], async (__ctx) => {

    const input = document.getElementById('sqlInput');
    const demo = 'SELECT s.date, s.period, s.hours, count(p.id) AS plans FROM slots s ' +
      'LEFT JOIN plans p ON p.slot = s.id GROUP BY s.id ORDER BY s.date DESC LIMIT 20';
    if (input) input.value = demo;
    runSqlQuery(demo);
    return;
  });

  def(['reseed'], async (__ctx) => {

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
    return;
  });

  def(['clear'], async (__ctx) => {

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
    return;
  });
  window.CLICK_ACTIONS = A;
})();
