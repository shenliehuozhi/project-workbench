/* ============================================================================
 * actions-project.js —— 点击动作：项目与客户
 *
 * 项目增删改与切换、人员档案、授权/服务单、模板、文档路径、地图与地址维护
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  /* 项目详情页 chips：不跳视图，就地弹窗看本项目的对应条目 */
  def(['project-chip'], async (__ctx) => {
    const { el } = __ctx;
    openProjectChipModal(el.dataset.kind, el.dataset.pid); return;
  });

  /* 详情页版块导航：滚到对应版块并高亮（不重绘页面，不跳视图） */
  def(['project-jump'], async (__ctx) => {
    const { el } = __ctx;
    const t = el.dataset.target;
    if (!t || !jumpToProjectSection(t)) return;
    /* 地址栏跟着记一下，方便刷新或复制给别人时落在同一块；用 replaceState 免得浏览器再跳一次。
       保留 history.state：项目详情里的锚点跳转不能把「视图后退」的记录清掉 */
    try { history.replaceState(history.state, '', '#' + t); } catch (e) {}
    updateProjectNavActive();
    return;
  });

  def(['new-person'], async (__ctx) => {
    /* 人员档案正按某个客户筛着：新增时把客户名称带上，省得再选一次 */
    const co = state.personCompany && state.personCompany !== 'all' ? state.personCompany : '';
    openPersonModal(null, { company: co, defaultType: co ? 'customer' : 'internal' });
    return;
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
    /* 从项目表单的客户人员名单点进来：叠一层，别把项目表单顶掉 */
    openPersonModal(id, { above: modalStacked() }); return;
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

  def(['copy-people-list'], async (__ctx) => {
    copyPeopleList(); return;
  });

  def(['copy-project-list'], async (__ctx) => {
    copyProjectList(); return;
  });

  def(['copy-info'], async (__ctx) => {
    const { el } = __ctx;
    copyEntityInfo(el.dataset.kind, el.dataset.id); return;
  });

  /* 今日现场：把「去哪 / 带什么 / 登什么」复制成一段纯文本发给自己或同事 */
  def(['copy-site'], async (__ctx) => {
    const { id } = __ctx;
    const t = siteInfoText(id);
    if (!t) { toast('这个项目没有可复制的现场信息', 'warn'); return; }
    copyText(t, '现场信息已复制', null, '复制失败');
    return;
  });

  def(['person-type'], async (__ctx) => {
    const { el } = __ctx;
    state.personType = el.dataset.value; render(); return;
  });

  /* 人员表里点客户名：只看这个客户的人员。类型筛选保持原样 —— 表里点的那一位可能是
     我方驻场人员，硬切到「客户方」会让他自己消失在结果里。 */
  def(['person-company-only'], async (__ctx) => {
    const { el } = __ctx;
    state.personCompany = String(el.dataset.company || 'all');
    state.personKeyword = '';
    render(); return;
  });

  def(['person-company-clear'], async (__ctx) => {
    state.personCompany = 'all'; render(); return;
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
    /* 从项目表单里点「新增客户联系人」时，把当前填的客户名称带进人员档案，
       保存后这个人就挂在该客户下，下次选这个客户能直接筛到。 */
    let company = el.dataset.company || '';
    if (!company) {
      const f = el.closest('form');
      if (f && f.elements['company']) company = f.elements['company'].value || '';
    }
    openPersonModal(null, { above: true, defaultType: el.dataset.defaultType || 'internal',
      returnField: el.dataset.returnField || '', company });
    return;
  });

  def(['quick-add-person'], async (__ctx) => {
    const { el } = __ctx;
    quickAddPerson(el); return;
  });

  def(['lic-preview'], async (__ctx) => {
    const { el } = __ctx;
    licPreview(el.dataset.lic); return;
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
  });

  /* 同客户多个项目：点候选就选中，并把下拉标成「人工选过」，后面补传证书不再改它 */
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

  def(['new-project'], async (__ctx) => {
    openProjectModal(); return;
  });

  def(['import-projects-xlsx'], async (__ctx) => {
    document.getElementById('projectXlsxFile').click(); return;
  });

  /* 导入模板：顶栏「更多」里给一个，导入弹窗里再给一个（表头对不上就地补） */
  def(['project-template'], async (__ctx) => {
    downloadProjectTemplate(); return;
  });

  def(['pimp-template'], async (__ctx) => {
    downloadProjectTemplate(); return;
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

  def(['export-project-csv'], async (__ctx) => {
    exportProjectCsv(); return;
  });

  def(['edit-project'], async (__ctx) => {
    const { id } = __ctx;
    openProjectModal(id); return;
  });

  def(['select-project'], async (__ctx) => {
    const { id } = __ctx;
    /* 从首页「今日现场」/客户页/搜索结果点进来：必须切到项目档案页，
     * 否则只改了 projectView，停在原视图重绘一次，看起来像「点了没反应」 */
    if (typeof pushNavHistory === 'function') pushNavHistory();
    state.view = 'projects'; state.projectView = 'detail';
    state.selectedProjectId = id; state.projectKeyword = '';
    render(); return;
  });

  def(['switch-project'], async (__ctx) => {
    openProjectSwitchModal(); return;
  });

  /* 设备与账号的状态 chips：点一个只看这一类（含「已停用」），点同一个（或「全部」）回到全部 */
  def(['pd-asset-filter'], async (__ctx) => {
    const { el } = __ctx;
    const v = el.dataset.value || '';
    state.pdAssetFilter = (v && state.pdAssetFilter === v) ? '' : v;
    refreshProjectAssetsBoard();
    return;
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
  });

  /* ---- 项目地址 · 地图选点 ---- */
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

  def(['guide-add'], async (__ctx) => {
    const { el } = __ctx;
    guideAddRow(el.closest('form')); return;
  });

  def(['guide-remove'], async (__ctx) => {
    const { el } = __ctx;
    const row = el.closest('[data-guide-row]');
    if (row && row.parentElement) row.parentElement.removeChild(row);
    return;
  });

  /* 一条须知可以挂多个链接：这里只管加减链接行，行的读写都在 app.js 里 */
  def(['guide-link-add'], async (__ctx) => {
    const { el } = __ctx;
    guideAddLinkRow(el); return;
  });
  def(['guide-link-remove'], async (__ctx) => {
    const { el } = __ctx;
    guideRemoveLinkRow(el); return;
  });

  /* 项目详情页就地增改：不用打开整个项目编辑弹窗 */
  def(['guide-quick-open'], async (__ctx) => {
    const { el } = __ctx;
    openGuideQuickModal(el.dataset.id, el.dataset.index);
    return;
  });
  def(['guide-quick-remove'], async (__ctx) => {
    const { el } = __ctx;
    removeGuideQuick(el.dataset.id, el.dataset.index);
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

  /* 维度切换、客户 / 经理筛选条、字段搜索语法的取消动作已拆到 actions-projfilter.js */

  def(['delete-project'], async (__ctx) => {
    const { id } = __ctx;
    if (await askConfirm('删除项目会保留其下已有关联记录（显示为未关联项目），确定删除吗？')) {
      DATA.projects = DATA.projects.filter(x => x.id !== id);
      if (state.selectedProjectId === id) state.selectedProjectId = (DATA.projects[0] || {}).id || null;
      closeModal(); commit('项目已删除');
    }
    return;
  });
})();
