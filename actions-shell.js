/* ============================================================================
 * actions-shell.js —— 点击动作：全局外壳
 *
 * 确认框、弹窗开合与草稿、全局搜索与跳转、主题、行内 ⋯ 菜单、开发者工具入口
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  def(['confirm-ok'], async (__ctx) => {
    settleConfirm(true); return;
  });

  def(['confirm-cancel'], async (__ctx) => {
    settleConfirm(false); return;
  });

  def(['confirm-third'], async (__ctx) => {
    settleConfirm(confirmThirdValue == null ? 'third' : confirmThirdValue); return;
  });

  /* 属性行 / 表格格悬停露出的复制按钮：复制这一项的纯文本，不改任何业务数据 */
  def(['field-copy'], async (__ctx) => {
    const { el } = __ctx;
    const text = el && el.dataset ? String(el.dataset.copy || '') : '';
    if (!text.trim()) { toast('这一项没有可复制的内容', 'warn'); return; }
    copyText(text, '已复制：' + (text.length > 24 ? text.slice(0, 24) + '…' : text));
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
  });

  /* 用户主动关：改过内容会先问一句（避免误点遮罩把写的字全丢掉） */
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

  def(['open-entity'], async (__ctx) => {
    const { el } = __ctx;
    openEntity(el.dataset.type, el.dataset.id); return;
  });

  def(['global-search'], async (__ctx) => {
    openSearchModal(); return;
  });

  /* 最近搜索 chip：点一下填回输入框并立即搜 */
  def(['search-recent'], async (__ctx) => {
    const { el } = __ctx;
    const input = document.getElementById('globalSearchInput');
    const box = document.getElementById('searchResults');
    if (!input || !box) return;
    input.value = el.dataset.value || '';
    box.innerHTML = searchResultsHtml(input.value);
    input.focus();
    return;
  });

  def(['search-recent-clear'], async (__ctx) => {
    try { localStorage.removeItem(SEARCH_RECENT_KEY); } catch (e) { /* ignore */ }
    const box = document.getElementById('searchResults');
    if (box) box.innerHTML = searchResultsHtml('');
    return;
  });

  /* 底部「记住这个词」：把当前输入词存进最近搜索，下次空输入就能一键回填 */
  def(['search-remember'], async (__ctx) => {
    const input = document.getElementById('globalSearchInput');
    const q = input ? String(input.value || '').trim() : '';
    if (q.length < 2) { toast('先输入至少两个字再记住', 'warn'); return; }
    searchRecentPush(q);
    toast('已记住「' + q + '」，下次打开搜索可一键回填');
    return;
  });

  def(['follow-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.followTab = el.dataset.value || 'all';
    render();
    return;
  });

  def(['goto'], async (__ctx) => {
    const { el } = __ctx;
    /* 先记下「从哪来」：浏览器左上角 ← 要能退回这一页（工作复核 / 考勤记录 → 工作安排） */
    if (typeof pushNavHistory === 'function') pushNavHistory();
    state.view = el.dataset.view;
    // 进入「项目档案」：带具体项目就展开其详情，否则回到表格总览（含从左侧导航/概览卡片跳入）
    if (state.view === 'projects') {
      state.projectView = el.dataset.selectProject ? 'detail' : 'table';
      /* 从导航 / 概览重新进来，按「全部项目」看：上次的客户 / 没下一步筛选不带过来，免得只剩一两个项目还以为丢了 */
      if (!el.dataset.selectProject) { state.projectClient = null; state.projectNext = false; }
    }
    /* 周回顾「项目没下一步」点进来：直接筛出这几条，不再让人自己在 82 个项目里找 */
    if (el.dataset.next) {
      state.projectNext = el.dataset.next === 'idle';
      state.projectStatus = 'all';
    }
    if (el.dataset.filter) {
      state.issueFilter = el.dataset.filter;
      if (state.view === 'ops') state.opsTab = 'list';
    }
    if (el.dataset.tab) state.issueTab = ['memo', 'work', 'archive'].indexOf(el.dataset.tab) >= 0 ? el.dataset.tab : 'todo';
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
    /* 概览「去派单（N 条）」直接落到「未派单」那一格，别让人再自己找 */
    if (el.dataset.reviewFilter) state.reviewFilter = el.dataset.reviewFilter;
    if (el.dataset.settleMonth) state.settleMonth = el.dataset.settleMonth;
    if (el.dataset.leaveTab) state.leaveTab = el.dataset.leaveTab === 'ot' ? 'ot' : 'leave';
    if (el.dataset.otApplyFilter) {
      const f = el.dataset.otApplyFilter;
      state.otApplyFilter = f === 'todo' ? 'todo' : (OT_APPLY[f] ? f : 'all');
    }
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
    /* 跳页时把弹窗连同叠在上面的层一起关掉：只 pop 一层会留下半开的弹窗压在新页面上 */
    closeModal({ hard: true });
    render();
    return;
  });

  /* 行内「更多」：菜单挂在 body 上做定位，按钮再点一次即收起（见 openRowMore） */
  def(['row-more'], async (__ctx) => {
    const { el } = __ctx;
    /* 详情标题栏那枚⋯只列底部没有的动作，避免两处重复 */
    openRowMore(el, el.dataset.more === 'extra' ? { skip: MODAL_FOOT_ACTS } : null);
    return;
  });

  def(['open-theme'], async (__ctx) => {
    openThemeModal(); return;
  });

  def(['theme-pick'], async (__ctx) => {
    const { el } = __ctx;

    /* 外观主题：切换即落盘，卡片就地刷新选中态，不重开弹窗 */
    const tid = el.dataset.id || '';
    applyTheme(tid);
    const grid = document.querySelector('.theme-grid');
    if (grid) grid.innerHTML = themeCardsHtml(themeById(tid).id);
    toast('已切换到「' + themeById(tid).name + '」');
    return;
  });

  def(['filter'], async (__ctx) => {
    const { el } = __ctx;
    state.issueFilter = el.dataset.value; render(); return;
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
      state.personType = 'all'; state.personStatus = 'all'; state.personKeyword = ''; state.personCompany = 'all';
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
      state.personType = 'all'; state.personStatus = 'all'; state.personKeyword = ''; state.personCompany = 'all';
      commit('数据已清空');
    }
    return;
  });

  /* ---- 文件中心：本地文件夹与已归档附件合到一处 ---- */
  def(['files-filter'], async (__ctx) => {
    const v = __ctx.el.dataset.value || 'all';
    state.filesFilter = ['all', 'local', 'att', 'empty'].indexOf(v) >= 0 ? v : 'all';
    render();
    return;
  });

  def(['files-toggle'], async (__ctx) => {
    const el = __ctx.el;
    const id = el.dataset.id;
    if (!id) return;
    const part = ['att', 'lic'].indexOf(el.dataset.part) >= 0 ? el.dataset.part : 'local';
    /* 按钮上带着当前实际状态：默认展开是按数量推出来的，不能直接取反一个没存过的值 */
    state.filesOpen[id + ':' + part] = el.dataset.open !== '1';
    fcRefreshList();
    return;
  });

  def(['files-rescan'], async (__ctx) => {
    fcEnsureScan(true);
    toast('正在重新读本地文件夹…');
    return;
  });

  /* 路径 / 看文件共用同一个弹窗：文件中心点路径，或项目档案里点资料文件夹，都进这里。
     从项目档案进来时还没进过文件中心，先确保扫过一次，弹窗会随扫描结果自动刷新。 */
  def(['files-local-modal'], async (__ctx) => {
    fcEnsureScan();
    openLocalFilesModal(__ctx.el.dataset.id);
    return;
  });

  /* 文件中心里点子文件夹：就地深入，不打开新的资源管理器窗口 */
  def(['files-browse'], async (__ctx) => {
    const d = __ctx.el.dataset;
    fcBrowseInto(d.id, d.path);
    return;
  });

  def(['files-browse-root'], async (__ctx) => {
    fcBrowseRoot(__ctx.el.dataset.id);
    return;
  });

  def(['files-open-here'], async (__ctx) => {
    const d = __ctx.el.dataset;
    openLocalFolder(d.path, '没有可打开的文件夹', d.id);
    return;
  });

  /* 文件中心里点某个文件：用系统默认程序打开原件（失败退成复制路径） */
  def(['files-open-file'], async (__ctx) => {
    const d = __ctx.el.dataset;
    openLocalFile(d.id, d.path, d.name);
    return;
  });

  def(['files-copy-here'], async (__ctx) => {
    const p = __ctx.el.dataset.path || '';
    if (p) copyText(p, '已复制当前文件夹路径', null, '复制失败，可手动选中路径复制');
    return;
  });

  def(['files-copy-file'], async (__ctx) => {
    const p = __ctx.el.dataset.path || '';
    if (p) copyText(p, '文件在服务那台电脑上，路径已复制', null, '复制失败，可手动选中路径复制');
    return;
  });

  def(['files-set-path'], async (__ctx) => {
    fcSetProjectPath(__ctx.el.dataset.id);
    return;
  });

  def(['files-lic-upload'], async (__ctx) => {
    fcOpenLicUpload(__ctx.el.dataset.id);
    return;
  });

  def(['files-lic-pick'], async (__ctx) => {
    const id = __ctx.el.dataset.id || '';
    if (!assetById(id)) { toast('设备不存在'); return; }
    openAssetDetail(id);
    return;
  });

  /* 当日小结：从任何页面一键看「这一天做了什么」，并逐日翻 */
  def(['daily-today'], async (__ctx) => {
    openDailyModal(todayKey());
    return;
  });

  def(['daily-shift'], async (__ctx) => {
    const base = currentDailyDate() || todayKey();
    openDailyModal(toKey(addDays(fromKey(base), Number(__ctx.el.dataset.delta) || 0)));
    return;
  });

  def(['daily-worklog'], async (__ctx) => {
    openWorkLogModal('', __ctx.el.dataset.date || todayKey());
    return;
  });

  /* 时间线超过 60 条时给展开 / 收起入口，按日期记住展开状态 */
  def(['daily-activity-toggle'], async (__ctx) => {
    const date = __ctx.el.dataset.date || currentDailyDate() || todayKey();
    state.dayActivityFull = state.dayActivityFull || {};
    state.dayActivityFull[date] = !state.dayActivityFull[date];
    openDailyModal(date);
    return;
  });

  def(['worklog-new'], async (__ctx) => {
    openWorkLogModal(__ctx.el.dataset.project || '');
    return;
  });

  /* 编辑小事：走专用轻表单，不进问题的状态 / 排期 / 跟进那一套 */
  def(['worklog-edit'], async (__ctx) => {
    openWorkLogModal('', '', __ctx.el.dataset.id || '');
    return;
  });

  /* 从「看今天」进全部小事：定位到这一天所在的月份，省得再翻一次 */
  def(['work-list-all'], async (__ctx) => {
    const date = __ctx.el.dataset.date || todayKey();
    state.issueTab = 'work';
    state.workMonth = String(date).slice(0, 7) || 'all';
    state.workProject = 'all';
    state.workKeyword = '';
    state.view = 'issues';
    render();
    return;
  });

  def(['export-work-csv'], async (__ctx) => {
    exportWorkCsv();
    return;
  });

  /* 行程地图：修正弹窗里切换起点 / 终点 */
  def(['tripmap-fix-end'], async (__ctx) => {
    const end = __ctx.el.dataset.end || 'from';
    const key = tripFixKey;
    closeModal();
    if (typeof openTripFixModal === 'function') openTripFixModal(key, end);
    return;
  });

  /* 位置确认后锁定：重新定位不再清这一段，手动修正也会自动锁上 */
  def(['tripmap-lock'], async (__ctx) => {
    const key = __ctx.el.dataset.key || '';
    if (!key || typeof tripMapLegByKey !== 'function') return;
    const leg = tripMapLegByKey(key);
    const g = leg && typeof expTripGeoOf === 'function' ? expTripGeoOf(leg.t) : null;
    if (!leg || !g) { toast('这段还没定位，先用 ⌖ 修正位置再锁定', 'warn'); return; }
    const want = !(leg.t.geo && leg.t.geo.lock);
    tripMapStoreGeo(leg, g, want);
    if (leg.e) leg.e.updatedAt = Date.now();
    try { await save(); } catch (e) { /* 画上了就行，存不下下次再改 */ }
    document.querySelectorAll('[data-action="tripmap-lock"]').forEach(b => {
      if (b.dataset.key !== key) return;
      b.classList.toggle('is-on', want);
      b.innerHTML = icon(want ? 'lock' : 'unlock');
      b.title = want ? '位置已锁定，重新定位会跳过；点这里解锁' : '锁定当前位置，重新定位不会清掉';
      b.setAttribute('aria-label', want ? '解锁位置' : '锁定位置');
    });
    document.querySelectorAll('[data-tmap-row]').forEach(r => {
      if (r.dataset.tmapRow !== key) return;
      const meta = r.querySelector('.exp-tmap-meta');
      if (!meta) return;
      let tag = meta.querySelector('.exp-tmap-lock-tag');
      if (want && !tag) {
        tag = document.createElement('span');
        tag.className = 'exp-tmap-lock-tag';
        tag.textContent = '已锁定';
        meta.appendChild(tag);
      } else if (!want && tag) tag.remove();
    });
    toast(want ? '位置已锁定，重新定位会跳过这一段' : '已解锁，重新定位时可以重查这一段');
    return;
  });
})();
