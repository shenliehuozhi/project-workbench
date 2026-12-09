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

  def(['wecom-project-auto-toggle'], async (__ctx) => {
    const { el } = __ctx;
    const on = !!(el && el.checked);
    fetch('/api/wecom/project/settings', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: on }) })
      .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '设置失败', 'warn'); } else { await loadWecomCfg(); render(); toast(on ? '已开启项目信息表自动同步' : '已关闭项目信息表自动同步'); } })
      .catch(e => toast('设置失败：' + e.message, 'warn'));
    return;
  });

  def(['wecom-project-auto-run'], async (__ctx) => {
    const { el } = __ctx;
    const btn = el && el.closest ? el.closest('button') : null;
    if (btn) btn.disabled = true;
    fetch('/api/wecom/project/auto', { method: 'POST', credentials: 'same-origin' })
      .then(async r => {
        const j = await r.json();
        if (btn) btn.disabled = false;
        await loadWecomCfg(); render();
        if (j.status === 'ok') toast('已同步 ' + (j.count || 0) + ' 条项目到企微', '', 5000);
        else if (j.status === 'skipped') toast('没有需要同步的改动');
        else if (j.status === 'busy') toast('正在同步中，稍等一下');
        else toast(j.error || j.detail || '同步失败', 'warn');
      })
      .catch(e => { if (btn) btn.disabled = false; toast('同步失败：' + e.message, 'warn'); });
    return;
  });

  def(['wecom-project-sync-save-time'], async (__ctx) => {
    const input = document.getElementById('wecomProjectSyncTime');
    const time = input && input.value;
    if (!/^\d{1,2}:\d{2}$/.test(time || '')) { toast('请先填写执行时间', 'warn'); return; }
    fetch('/api/wecom/project/settings', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ time: time }) })
      .then(async r => { const j = await r.json(); if (!r.ok) { toast(j.error || '保存失败', 'warn'); } else { await loadWecomCfg(); render(); toast('定时时间已保存：' + j.time); } })
      .catch(e => toast('保存失败：' + e.message, 'warn'));
    return;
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

  /* ---- 到期主动提醒（企业微信群机器人）---- */
  def(['expiry-bot-save'], async (__ctx) => {
    const urlEl = document.getElementById('expiryBotUrl');
    const mobEl = document.getElementById('expiryBotMobiles');
    const body = {};
    if (urlEl && urlEl.value.trim()) body.url = urlEl.value.trim();
    if (mobEl) body.atMobiles = mobEl.value;
    if (!body.url && !Object.prototype.hasOwnProperty.call(body, 'atMobiles')) {
      toast('先粘贴群机器人 Webhook 地址', 'warn'); return;
    }
    /* 只改 @手机号时没有 url，服务端要求已有配置；此时若未配置给出明确提示 */
    try {
      const r = await fetch('/api/wecom/bot', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) { toast(j.error || '保存失败', 'warn'); return; }
      await loadWecomCfg(); render(); toast('群机器人已保存：' + (j.url || '') + '（@手机号 ' + (j.atMobiles || []).length + ' 个）');
    } catch (e) { toast('保存失败：' + e.message, 'warn'); }
    return;
  });

  def(['expiry-bot-clear'], async (__ctx) => {
    if (!await askConfirm('清除群机器人 Webhook？清除后到期提醒将不再推送（提醒规则会保留）。')) return;
    try {
      await fetch('/api/wecom/bot/clear', { method: 'POST', credentials: 'same-origin' });
      await loadWecomCfg(); render(); toast('已清除群机器人配置');
    } catch (e) { toast('清除失败：' + e.message, 'warn'); }
    return;
  });

  def(['expiry-toggle'], async (__ctx) => {
    const { el } = __ctx;
    const on = !!(el && el.checked);
    try {
      const r = await fetch('/api/expiry-remind/settings', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: on }) });
      const j = await r.json();
      if (!r.ok) { toast(j.error || '设置失败', 'warn'); await loadWecomCfg(); render(); return; }
      await loadWecomCfg(); render(); toast(on ? '已开启每天到期提醒' : '已关闭到期提醒');
    } catch (e) { toast('设置失败：' + e.message, 'warn'); }
    return;
  });

  def(['expiry-settings-save'], async (__ctx) => {
    const timeEl = document.getElementById('expiryTime');
    const waitEl = document.getElementById('expiryWaitDays');
    const licEl = document.getElementById('expiryScopeLic');
    const waitScEl = document.getElementById('expiryScopeWait');
    const ndScEl = document.getElementById('expiryScopeNextDue');
    const body = {
      time: timeEl && timeEl.value ? timeEl.value : '09:00',
      waitDays: waitEl && waitEl.value ? waitEl.value : 3,
      scope: {
        license: !!(licEl && licEl.checked), waiting: !!(waitScEl && waitScEl.checked),
        nextDue: !!(ndScEl && ndScEl.checked)
      }
    };
    if (!body.scope.license && !body.scope.waiting && !body.scope.nextDue) { toast('至少勾选一类提醒', 'warn'); return; }
    try {
      const r = await fetch('/api/expiry-remind/settings', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) { toast(j.error || '保存失败', 'warn'); return; }
      await loadWecomCfg(); render(); toast('提醒规则已保存：每天 ' + j.time + '，待确认超 ' + j.waitDays + ' 天');
    } catch (e) { toast('保存失败：' + e.message, 'warn'); }
    return;
  });

  def(['expiry-preview'], async (__ctx) => {
    try {
      const r = await fetch('/api/expiry-remind/preview', { method: 'POST', credentials: 'same-origin' });
      const j = await r.json();
      if (!r.ok) { toast(j.error || '预览失败', 'warn'); return; }
      if (!j.total) { toast('当前没有到期或超时事项'); return; }
      const rows = (j.items || []).map(x => {
        const kind = x.kind === 'license' ? 'License' : x.kind === 'nextDue' ? '下一步截止' : '待确认';
        const when = x.kind === 'license'
          ? (x.days < 0 ? '已过期 ' + (-x.days) + ' 天' : '还剩 ' + x.days + ' 天') + ' · ' + esc(x.date)
          : x.kind === 'nextDue'
            ? (x.days < 0 ? '已逾期 ' + (-x.days) + ' 天' : x.days === 0 ? '今天截止' : '还剩 ' + x.days + ' 天') + ' · ' + esc(x.date)
            : '已 ' + x.days + ' 天未更新';
        return '<tr><td>' + esc(kind) + '</td><td>' + esc(x.title) +
          '</td><td>' + esc(x.subject || '') + '</td><td>' + esc(x.projectName || '') + '</td><td>' + when +
          '</td><td>' + (x.newTier ? '<span class="tag tag-orange">将推送</span>' : '<span class="tag">已提醒过</span>') + '</td></tr>';
      }).join('');
      const html = modalHead('当前到期项预览（共 ' + j.total + ' 项，其中 ' + j.pending + ' 项将推送）', '到期提醒 · 只推新档位，避免刷屏') +
        '<div class="modal-body"><table class="issue-table"><thead><tr><th>类型</th><th>事项</th><th>对象/责任人</th><th>项目</th><th>到期/超时</th><th>状态</th></tr></thead><tbody>' +
        rows + '</tbody></table></div>' +
        modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>');
      openModal(html, true);
    } catch (e) { toast('预览失败：' + e.message, 'warn'); }
    return;
  });

  def(['expiry-send'], async (__ctx) => {
    const { el } = __ctx;
    const btn = el && el.closest ? el.closest('button') : null;
    if (btn) btn.disabled = true;
    try {
      const r = await fetch('/api/expiry-remind/send', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: false }) });
      const j = await r.json();
      await loadWecomCfg(); render();
      if (!r.ok) toast(j.error || '推送失败', 'warn');
      else if (j.status === 'skipped') toast(j.detail || '没有新档位到期项');
      else toast(j.detail || '已推送到企业微信群');
    } catch (e) { toast('推送失败：' + e.message, 'warn'); if (btn) btn.disabled = false; }
    return;
  });

  def(['expiry-test'], async (__ctx) => {
    const { el } = __ctx;
    const btn = el && el.closest ? el.closest('button') : null;
    if (btn) btn.disabled = true;
    try {
      const r = await fetch('/api/expiry-remind/test', { method: 'POST', credentials: 'same-origin' });
      const j = await r.json();
      if (!r.ok || j.status === 'error') toast(j.error || j.detail || '测试消息推送失败', 'warn');
      else toast(j.detail || '测试消息已推送到企业微信群，请到群里确认');
    } catch (e) { toast('测试消息推送失败：' + e.message, 'warn'); }
    finally { if (btn && document.contains(btn)) btn.disabled = false; }
    return;
  });

  def(['expiry-clear'], async (__ctx) => {
    if (!await askConfirm('重置去重记录？重置后再次推送会把当前所有到期项重新发一遍（适合刚建群、想把清单重发一次）。')) return;
    try {
      await fetch('/api/expiry-remind/clear', { method: 'POST', credentials: 'same-origin' });
      await loadWecomCfg(); render(); toast('已重置去重，下次推送会重发当前全部到期项');
    } catch (e) { toast('重置失败：' + e.message, 'warn'); }
    return;
  });
})();
