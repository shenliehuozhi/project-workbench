/* ============================================================================
 * actions-asset.js —— 点击动作：资产与账号
 *
 * 资产台账、到期预警、阶段流转、账号与凭证、批量录入与 Excel 导入
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  def(['asset-xlsx-pick'], async (__ctx) => {
    document.getElementById('assetXlsxFile').click(); return;
  });

  def(['asset-batch-hub'], async (__ctx) => {
    openAssetEntryHub(); return;
  });

  def(['asset-batch-open'], async (__ctx) => {
    /* 录入入口弹窗里两张卡各带 data-kind：设备 / 账号都直接点得到，不用先切页签。
       没带 kind 的老入口（脚本、旧按钮）按当前页签兜底 */
    const { el } = __ctx;
    const kind = (el && el.dataset && el.dataset.kind) ||
      (state.assetTab === 'accounts' ? 'account' : 'asset');
    if (kind === 'account') openAccountBatchModal();
    else openAssetBatchModal();
    return;
  });

  def(['asset-import-open'], async (__ctx) => {
    openAssetImportHub(); return;
  });

  /* 批量编辑：跟批量录入同一套动作 —— 挑字段、刷全部行、逐行核对 */
  def(['abulk-apply-fill'], async (__ctx) => {
    abulkApplyFill(); return;
  });

  def(['abulk-reset'], async (__ctx) => {
    abulkReset(); return;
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
    if (accBatchState) {
      accBatchSyncRowsFromDom();
      accBatchState.rows.push(accBatchNewRow());
      accBatchState.touched = true;
      accBatchDraftSave(true);
      accBatchRefresh();
    }
    return;
  });

  def(['accbatch-add-same'], async (__ctx) => {
    const { el } = __ctx;
    accBatchAddSameRow(el.dataset.eid); return;
  });

  def(['accbatch-add-each'], async (__ctx) => {
    accBatchAddEachDevice(); return;
  });

  def(['accbatch-apply-fill'], async (__ctx) => {
    accBatchApplyFill(); return;
  });

  def(['accbatch-del-row'], async (__ctx) => {
    const { el } = __ctx;
    if (accBatchState) {
      accBatchSyncRowsFromDom();
      accBatchState.rows = accBatchState.rows.filter(r => r.eid !== el.dataset.eid);
      accBatchState.touched = true;
      accBatchDraftSave(true);
      accBatchRefresh();
    }
    return;
  });

  def(['accbatch-drop-draft'], async (__ctx) => {
    accBatchDropDraft(); return;
  });

  def(['account-xlsx-pick'], async (__ctx) => {
    document.getElementById('accountXlsxFile').click(); return;
  });

  def(['aimp-confirm'], async (__ctx) => {
    confirmAssetImport(); return;
  });

  /* 导入模板：菜单里按当前页签给（设备 / 账号），导入弹窗里按这次导入的类型给 */
  def(['asset-template'], async (__ctx) => {
    downloadAssetTemplate(state.assetTab === 'accounts' ? 'account' : 'asset');
    return;
  });

  def(['aimp-template'], async (__ctx) => {
    const { el } = __ctx;
    /* 导入弹窗里没有 data-kind，按这次导入的类型给；导入入口的两张卡各带自己的 kind */
    const kind = (el && el.dataset && el.dataset.kind) ||
      (aimpState && aimpState.kind === 'account' ? 'account' : 'asset');
    downloadAssetTemplate(kind);
    return;
  });

  def(['asset-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.assetTab = el.dataset.value; state.assetStatus = 'all'; state.assetCustomer = 'all'; state.assetKeyword = '';
    state.stagePick = {};
    state.assetPick = {}; state.assetBulkMode = false;   // 换 tab 不留上一张表的勾选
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

  /* 到期页的「清除筛选」：只复位本地筛选，不碰服务端的推送去重记录。
     名字必须和企微设置里的「重置去重」（expiry-clear）分开，两者语义完全不同。 */
  def(['expiry-filter-clear'], async (__ctx) => {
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

  def(['copy-asset-list'], async (__ctx) => {
    copyAssetList(); return;
  });

  /* 卡面上的两枚复制：SN+HASH 一起抄、账号+密码一起抄 */
  def(['copy-sn-hash'], async (__ctx) => {
    copyAssetSnHash(__ctx.id); return;
  });

  def(['copy-account-cred'], async (__ctx) => {
    copyAccountCred(__ctx.id); return;
  });

  def(['new-asset'], async (__ctx) => {
    const { el } = __ctx;
    openAssetModal(null, el.dataset.project); return;
  });

  def(['edit-asset'], async (__ctx) => {
    const { id } = __ctx;
    openAssetModal(id); return;
  });

  def(['asset-bulk-toggle'], async (__ctx) => {
    state.assetBulkMode = !state.assetBulkMode;
    if (!state.assetBulkMode) state.assetPick = {};
    render();
    return;
  });

  def(['asset-bulk-exit'], async (__ctx) => {
    state.assetBulkMode = false; state.assetPick = {};
    render();
    return;
  });

  def(['asset-bulk-edit'], async (__ctx) => {
    openAssetBulkModal(); return;
  });

  def(['asset-pick-clear'], async (__ctx) => {
    state.assetPick = {};
    refreshAssetTable();
    return;
  });

  def(['asset-project-menu'], async (__ctx) => {
    const { el } = __ctx;
    openAssetProjectMenu(el); return;
  });

  def(['asset-project-open'], async (__ctx) => {
    const { id } = __ctx;
    closeAssetProjectMenu();
    openEntity('project', id);
    return;
  });

  def(['asset-project-filter'], async (__ctx) => {
    const { id } = __ctx;
    closeAssetProjectMenu();
    if (!projectById(id)) { toast('项目档案已不存在', 'warn'); return; }
    state.assetProject = id;
    state.assetCustomer = 'all'; state.assetStatus = 'all'; state.assetKeyword = '';
    state.assetPick = {};
    render();
    toast('已按「' + (projectById(id).name || '该项目') + '」筛选台账');
    return;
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
      /* 等文件真正删完再落库 / 重绘：以前 forEach 不 await，弹窗关掉后
         IndexedDB 还在删，刷新时偶尔能看到已经不属于任何设备的残留 License。 */
      const licIds = gone ? assetLicList(gone).map(x => x.id) : [];
      const dropped = await Promise.all(licIds.map(x => licDrop(x)));
      DATA.assets = DATA.assets.filter(x => x.id !== id);
      closeModal(); commit('设备已删除');
      const failed = dropped.filter(ok => !ok).length;
      if (failed) toast('设备已删除，但有 ' + failed + ' 份 License 文件没删掉，可到数据管理里检查', 'warn', 5000);
    }
    return;
  });

  def(['new-account'], async (__ctx) => {
    const { el } = __ctx;
    /* 设备详情里点的：记下设备 id，好让表单叠在抽屉上、存完回到抽屉刷账号面板 */
    accountReturnAsset = (el.dataset.asset && modalStacked()) ? el.dataset.asset : '';
    openAccountModal(null, el.dataset.project, el.dataset.asset); return;
  });

  def(['edit-account'], async (__ctx) => {
    const { id } = __ctx;
    openAccountModal(id); return;
  });

  /* 列表 / 详情里凭据为空时的「补凭据」：直接开编辑表单，光标落到凭据框（锁定时落到解锁按钮） */
  def(['add-credential'], async (__ctx) => {
    const { id } = __ctx;
    if (!accountById(id)) return;
    openAccountModal(id);
    setTimeout(() => {
      const inp = document.querySelector('#formAccount [name="credential"]');
      if (inp && !inp.disabled) { inp.focus(); if (inp.select) inp.select(); return; }
      const unlock = document.querySelector('#formAccount [data-action="cred-unlock-from"]');
      if (unlock) unlock.focus();
    }, 40);
    return;
  });

  def(['open-account-url'], async (__ctx) => {
    const { el } = __ctx;

    /* 项目档案里账号行直接点登录地址就能开登录页：省掉「先看详情再复制」那一步 */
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
    if (acct && acct.credEnc === 1 && credLocked()) {
      openCredUnlockModal({ onDone: () => { render(); refreshSearchResults(); refreshProjectAssetResults(); } }); return;
    }
    state.credentialShown[id] = !state.credentialShown[id];
    refreshAssetTable();
    refreshSearchResults();          // 搜索结果里也有同一条凭据，显示 / 隐藏要同步
    refreshProjectAssetResults();    // 项目资产弹窗同理
    refreshAccountCredCell(id);      // 账号详情弹窗开着时，凭据那一格就地重画
    return;
  });

  def(['cred-enable'], async (__ctx) => {
    openCredEnableModal(); return;
  });

  def(['cred-unlock'], async (__ctx) => {
    openCredUnlockModal({ onDone: () => {
      render(); refreshSearchResults(); refreshProjectAssetResults(); toast('已解锁，凭据可查看');
    } });
    return;
  });

  def(['cred-lock'], async (__ctx) => {
    cred.unlocked = false; cred.key = null; cred.plain = {};
    state.credentialShown = {};
    render(); refreshSearchResults(); refreshProjectAssetResults(); toast('已锁定：凭据需重新解锁才能查看');
    return;
  });

  def(['cred-change'], async (__ctx) => {
    openCredChangeModal(); return;
  });

  /* 备份里只有密文，这份明文清单是「手里能直接看」的副本：锁定态会先弹解锁 */
  def(['cred-export'], async (__ctx) => {
    await exportCredentialList(); return;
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
        refreshSearchResults();
        refreshProjectAssetResults();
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
        } else if (document.getElementById('projectAssetSearch')) {
          /* 从项目资产弹窗点「解锁查看」：留在原弹窗里刷新那一行 */
          toast('已解锁，凭据可查看');
        } else if (document.getElementById('globalSearchInput')) {
          /* 从搜索结果点「解锁查看」：留在搜索弹窗里直接刷新那一行 */
          toast('已解锁，凭据可查看');
        } else if (above && id) {
          render(); openAccountDetail(id);
        } else {
          render(); toast('已解锁，凭据可查看');
        }
      }
    });
    return;
  });
})();
