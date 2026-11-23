/* ============================================================================
 * actions-wecom.js —— 点击动作：企业微信
 *
 * 智能表格绑定与推送、周计划/项目表同步、自动同步开关
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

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
})();
