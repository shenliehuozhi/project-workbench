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
})();
