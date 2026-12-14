/* ============================================================================
 * actions-issue.js —— 点击动作：问题与跟进
 *
 * 问题详情、跟进记录、遗留问题分诊（pf-*）、子任务、附件、时间线、知识与支持单联动
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  def(['log-follow-open'], async (__ctx) => {
    const { el } = __ctx;

    /* 详情底部的「追加一次跟进」：叠一层独立的填写窗，关掉就回到这一屏详情 */
    openLogFollowModal(el.dataset.id || '', { above: true });
    return;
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

  /* 项目档案里直接新建：默认就是当前项目，不用再选一次 */
  def(['knowledge-new'], async (__ctx) => {
    const { el } = __ctx;
    const pid = el.dataset.project || '';
    openKnowledgeForm(null, pid ? { projectId: pid, fromProject: pid } : null, false); return;
  });

  def(['knowledge-delete'], async (__ctx) => {
    const { id } = __ctx;
    knowledgeDelete(id); return;
  });

  /* 分类筛选：__trash 是「回收站」这个特殊分类，和普通分类互斥 */
  def(['knowledge-cat'], async (__ctx) => {
    const { el } = __ctx;
    const v = el.dataset.value || 'all';
    if (v === '__trash') { state.knowledgeTrash = true; state.knowledgeCat = 'all'; }
    else { state.knowledgeTrash = false; state.knowledgeCat = v; }
    state.knowledgeShown = 60;
    clearTimeout(knowledgeListTimer);
    render();
    return;
  });

  /* 回收站：还原 / 彻底删除 / 清空，三条都只动知识这一块 */
  def(['knowledge-restore'], async (__ctx) => {
    const { id } = __ctx;
    await knowledgeRestore(id); return;
  });

  def(['knowledge-purge'], async (__ctx) => {
    const { id } = __ctx;
    await knowledgePurge(id); return;
  });

  def(['knowledge-trash-empty'], async (__ctx) => {
    await knowledgeEmptyTrash(); return;
  });

  /* 历史版本：看一眼旧版，或直接回滚 */
  def(['knowledge-rev-open'], async (__ctx) => {
    const { id } = __ctx;
    openKnowledgeRevision(id); return;
  });

  def(['knowledge-rev-restore'], async (__ctx) => {
    const { id } = __ctx;
    await knowledgeRestoreRevision(id); return;
  });

  /* 列表「再显示 60 条」：只加长已展开的条数，不重新查库 */
  def(['kn-more'], async (__ctx) => {
    state.knowledgeShown = (Number(state.knowledgeShown) || 60) + 60;
    refreshKnowledgeList(); return;
  });

  /* 已有标签候选：点一下并入输入框，再点一下移除；输入框手输也同步高亮 */
  def(['kn-tag-pick'], async (__ctx) => {
    const { el } = __ctx;
    const tag = el.dataset.tag || '';
    const form = el.closest('#formKnowledge');
    const input = form && form.elements ? form.elements.tags : null;
    if (!tag || !input) return;
    const cur = splitKnTags(input.value);
    const i = cur.indexOf(tag);
    if (i >= 0) cur.splice(i, 1);
    else {
      if (cur.length >= 8) { toast('最多只能填 8 个标签'); return; }
      cur.push(tag);
    }
    input.value = cur.join('、');
    syncKnTagPicks(input);
    return;
  });

  /* 知识库 → .md 文件：手动补一次同步（保存 / 删除时已自动做，这里给迁移与排障用） */
  def(['knmd-sync'], async (__ctx) => {
    await syncKnowledgeMd(false); return;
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

  def(['issue-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.issueTab = ['memo', 'work', 'archive'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'todo';
    render(); return;
  });

  /* 备忘的「已处理」不在归档页签里，这里给一个展开 / 收起，别让第 13 条以后失联 */
  def(['memo-done-toggle'], async (__ctx) => {
    state.memoDoneFull = !state.memoDoneFull;
    render(); return;
  });

  def(['issue-stale'], async (__ctx) => {
    state.issueStaleOnly = !state.issueStaleOnly; render(); return;
  });

  def(['issue-status'], async (__ctx) => {
    const { el, id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) return;
    const st = el.dataset.status;
    /* 卡片上的状态点同样不能静默关闭问题：没有结论就先写结论，写完原地刷新 */
    if (logNeedsConclusion(l, st)) { openResolveModal(l.id, '', { stay: true }); return; }
    if (moveLogStatus(l, st)) commit('已移到「' + LOG_STATUS[st].label + '」');
    return;
  });

  /* 新建支持单 = 新建一条问题并预选「外部支持单」形态，不再开第二张实体单 */
  def(['new-ticket'], async (__ctx) => {
    const { el } = __ctx;
    openLogModal(null, '', 'issue', (el && el.dataset.project) || '', { external: true }); return;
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
  });

  def(['pf-to-issue'], async (__ctx) => {
    const { id } = __ctx;

    /* 部分完成 → 持续跟进问题：新建一条 issue 并挂回原安排，原安排的状态 / 工时 / 复核都不动 */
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

  def(['pf-person'], async (__ctx) => {
    const { el, id } = __ctx;
    togglePfPerson(id, el.dataset.value); return;
  });

  /* 遗留问题：登记类型只切按钮态，不重绘，免得把三块输入里写了一半的字冲掉 */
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
  });

  /* 标题 / 第 ② 块里的「关联 N 条」入口：滚回置顶区块并高亮一下 */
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
  });

  /* 关联事项就地反馈：把 CASE 带过来 / 追加一条跟进 / 连同进展一起标记已解决 */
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
    setPlanStatus(p, 'cancel');         // cancel + cause=handoff 仍算「已转待办」；统一入口会回退「排期即结案」的待办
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
    if (!await askConfirm('把这条改回「未开始」？反馈说明会保留，状态与顺延日期清掉（已生成的顺延 / 续做安排不会删）。')) return;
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
    /* 不默认带今天：待办的截止日期留空 = 以后再说，只有按钮明确给了 data-date
       （从某一天的视图里点进来）才预填那一天。 */
    openLogModal(null, el.dataset.date || null, el.dataset.kind || 'issue', el.dataset.project || '',
      { external: el.dataset.external === '1' }); return;
  });

  def(['open-issue'], async (__ctx) => {
    const { id, el } = __ctx;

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
    openIssueModal(id, { above: !!pfBox || !!roBox, follow: el.dataset.follow === '1',
      dailyDate: dailyOpen && l ? l.date : '' });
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
    /* 待办 / 备忘没有「待处理」这一态，重开就是回到未完成；只有问题才说复现 */
    const isProb = isIssue(l);
    if (await askConfirm(isProb
      ? '重新打开后问题回到「待处理」，重新计入未解决问题，确定吗？'
      : '重新打开后这条待办回到「未完成」，会重新出现在待办清单里，确定吗？')) {
      if (l.kind === 'todo') { l.archivedAt = 0; delete l.archivedAuto; }
      addLogUpdate(l, { status: 'open',
        text: isProb ? '问题复现 / 结论未通过验证，重新打开继续跟进' : '待办重新打开，回到未完成继续跟进',
        author: ownerLabel(l), authorId: l.ownerId || '' });
      save(); render(); openIssueModal(id);
      toast('已重新打开，累计 ' + (l.reopenCount || 0) + ' 次');
    }
    return;
  });

  def(['export-log-csv'], async (__ctx) => {
    const { el } = __ctx;
    exportLogCsv(el.dataset.kind || ''); return;
  });

  /* 子任务：新增 / 勾选 / 删除都即时存盘并重开编辑弹窗，进度立刻刷新。
     若当前不在编辑弹窗（如从列表就地打开），仍回列表，不强行弹详情。 */
  def(['subtask-quick'], async (__ctx) => {
    const { el } = __ctx;
    openQuickSubtask(el); return;
  });

  def(['subtask-quick-cancel'], async (__ctx) => {
    closeQuickSubtask(); return;
  });

  /* 列表操作列的快捷跟进：弹一个小窗写一句进展，不走详情页 */
  def(['follow-quick'], async (__ctx) => {
    const { el } = __ctx;
    openFollowModal(el.dataset.id || ''); return;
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
    save(); render(); reopenAfterSubtask(l.id);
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
      removeLogCleanup(id);   // 摘安排上的关联 / followIssueId / 附件链接，别留孤儿引用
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

  /* 待办归档：完成先留在「已完成」，点归档才进归档页；归档里的「移回」不改变完成状态。 */
  def(['archive-log'], async (__ctx) => {
    const { id } = __ctx;
    const l = DATA.logs.find(x => x.id === id);
    if (!l || l.kind !== 'todo' || logOpen(l) || isArchivedTodo(l)) return;
    l.archivedAt = Date.now();
    delete l.archivedAuto;   // 手动归档不标「自动」
    addLogUpdate(l, { status: 'resolved', text: '归档留档，从「已完成」移入「归档」', author: ownerLabel(l), authorId: l.ownerId || '' });
    logEvent('status', '「' + l.title + '」已归档',
      [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : []),
      { type: 'log', id: l.id });
    save(); render();
    toast('已归档，可在「归档」页签查看');
    return;
  });

  def(['unarchive-log'], async (__ctx) => {
    const { id } = __ctx;
    const l = DATA.logs.find(x => x.id === id);
    if (!l || l.kind !== 'todo' || !isArchivedTodo(l)) return;
    l.archivedAt = 0;
    delete l.archivedAuto;   // 移回「已完成」= 撤销自动归档，标记一并清掉
    addLogUpdate(l, { status: 'resolved', text: '从归档移回「已完成」', author: ownerLabel(l), authorId: l.ownerId || '' });
    logEvent('status', '「' + l.title + '」从归档移回已完成',
      [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : []),
      { type: 'log', id: l.id });
    save(); render();
    toast('已移回「已完成」');
    return;
  });

  def(['resolve-log'], async (__ctx) => {
    const { id } = __ctx;

    const l = DATA.logs.find(x => x.id === id);
    if (!l) return;
    /* 问题不能一键静默关闭，必须留一句能看懂的结论；待办 / 备忘仍旧一键完成 */
    if (isIssue(l)) { openResolveModal(id); return; }
    /* 待办完成先留在「已完成」，不直接归档；老数据的 archivedAt 仍原样保留 */
    if (l.kind === 'todo') l.archivedAt = 0;
    addLogUpdate(l, { status: 'resolved', text: '快速标记为已解决', author: ownerLabel(l), authorId: l.ownerId || '', solution: l.solution });
    logEvent('status', '「' + l.title + '」已完成',
      [{ type: 'log', id: l.id }].concat(l.projectId ? [{ type: 'project', id: l.projectId }] : [])
        .concat((typeof logAssetIds === 'function' ? logAssetIds(l) : (l.assetId ? [l.assetId] : []))
          .map(id => ({ type: 'asset', id }))),
      { type: 'log', id: l.id });
    const wasDaily = !document.getElementById('modalLayer').hidden && document.querySelector('#formLog');
    save();
    if (wasDaily && l) openDailyModal(l.date); else render();
    toast('已标记为解决，可在跟进里补充最终结论');
    return;
  });
})();
