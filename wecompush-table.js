/* ============================================================
 * wecompush-table.js —— 从 app.js 拆出：企业微信智能表格推送
 * 经典脚本、全局作用域；必须在 app.js 之前加载。
 * 本文件所有函数 / const 仍是全局的，供 app.js 的事件分发与视图直接调用。
 * ============================================================ */

/* ============ 企业微信智能表格推送 ============
 * Webhook 地址只在服务端（data/wecom.json），前端拿到的永远是掩码；
 * 这里只负责：读配置、展示字段映射、把安排转成 add_records、调用服务端推送。 */
let wecomCfg = null;
let wecomLoadTried = false;
let wecomSyncState = null;
let wecomTables = [];          // 所有表的配置状态（来自 /api/wecom?table=all）
let wecomActiveTable = 'task'; // 配置卡当前选中的表
let wecomProjectState = null;  // 项目信息表同步状态
let wecomBotCfg = null;        // 群机器人（主动提醒通道）配置
let expiryRemindState = null;  // 到期提醒状态
let wecomCustomState = null;   // 自建表状态（关联行数 / 上次推送）
let wecomCustomMeta = null;    // 自建表本次预览结果
function wecomTableCfg(name) {
  return (wecomTables || []).find(t => t.table === name) || null;
}
async function loadWecomCfg() {
  if (DB.mode() !== 'server') return null;
  try {
    const r = await fetch('/api/wecom?table=all', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      wecomTables = j.tables || [];
      wecomCfg = wecomTableCfg(wecomActiveTable) || (wecomTables[0] || null);
    }
    const s = await fetch('/api/wecom/sync', { credentials: 'same-origin', cache: 'no-store' });
    if (s.ok) wecomSyncState = await s.json();
    const p = await fetch('/api/wecom/project', { credentials: 'same-origin', cache: 'no-store' });
    if (p.ok) wecomProjectState = await p.json();
    const bot = await fetch('/api/wecom/bot', { credentials: 'same-origin', cache: 'no-store' });
    if (bot.ok) wecomBotCfg = await bot.json();
    const er = await fetch('/api/expiry-remind', { credentials: 'same-origin', cache: 'no-store' });
    if (er.ok) expiryRemindState = await er.json();
    await loadWecomCustomState();
    return wecomCfg;
  } catch (e) { return null; }
}
/* 每周日自动同步设置 + 上次同步结果/失败提示 */
function wecomSyncCardHtml() {
  const s = wecomSyncState || {};
  const st = s.settings || { enabled: false, time: '23:30', weekday: 0 };
  const last = s.lastRun || null;
  const days = { 0: '周日', 6: '周六' };
  const enabled = !!st.enabled;
  let statusHtml = '';
  if (last) {
    const when = new Date(last.at).toLocaleString('zh-CN');
    const map = { ok: ['已同步', 'wecom-sync-ok'], failed: ['未推送 · 状态未更新', 'wecom-sync-fail'],
      skipped: ['无需推送', 'wecom-sync-idle'], error: ['失败', 'wecom-sync-fail'] };
    const m = map[last.status] || [last.status, 'wecom-sync-idle'];
    statusHtml = '<div class="wecom-sync-status ' + m[1] + '"><b>' + esc(m[0]) + '</b>' +
      '<span>' + esc(when) + ' · ' + esc(last.detail || '') + '</span></div>';
    if (last.status === 'failed' && (last.pendingTodo || []).length) {
      statusHtml += '<div class="wecom-sync-pending"><div class="wecom-sync-pending-h">这些安排状态还是「未开始」，周六日同步被跳过，请更新后手动推送：</div>' +
        last.pendingTodo.map(p => '<div class="wecom-sync-pending-row">' +
          esc(p.date) + ' · ' + esc(p.title || '（无内容）') + '</div>').join('') + '</div>';
    }
  }
  const autoOn = !!st.auto;
  const lastAuto = s.lastAuto || null;
  let autoStatus = '';
  if (lastAuto) {
    const at = new Date(lastAuto.at).toLocaleString('zh-CN');
    const amap = { ok: ['已自动推送', 'wecom-sync-ok'], skipped: ['无改动', 'wecom-sync-idle'], error: ['失败', 'wecom-sync-fail'] };
    const am = amap[lastAuto.status] || [lastAuto.status, 'wecom-sync-idle'];
    autoStatus = '<div class="wecom-sync-status ' + am[1] + '"><b>' + esc(am[0]) + '</b>' +
      '<span>' + esc(at) + ' · ' + esc(lastAuto.detail || '') + '</span></div>';
  }
  const html = '<div class="wecom-sync-block">' +
    '<div class="wecom-sync-head">' + icon('clock') + ' 每周日自动同步刚结束的本周' +
      '<label class="wecom-switch"><input type="checkbox" data-action="wecom-sync-toggle"' + (enabled ? ' checked' : '') + '><span></span></label>' +
    '</div>' +
    '<p class="wecom-sync-desc">服务端到点读取已保存的安排：全部更新过状态就自动写企微；只要有一条仍是「未开始」就整批不推、在这里标出来，等你更新后手动推送。不需要开着浏览器。重复推送已关联的安排会<b>更新原行、不产生重复行</b>。</p>' +
    (enabled ? '<div class="wecom-sync-when">每' + esc(days[st.weekday] || '周日') + ' ' + esc(st.time) +
      ' 自动检查' + (s.nextRun ? ' · 下次约 ' + esc(new Date(s.nextRun).toLocaleString('zh-CN')) : '') + '</div>' : '') +
    (s.linkedCount ? '<div class="wecom-sync-when">已关联企微行：<b>' + Number(s.linkedCount) + '</b> 条（再次推送会更新这些行）</div>' : '') +
    '<div class="wecom-hint">写入顺序：按 <b>日期 → 时段（全天/上午/下午/夜晚）→ 实施人员</b> 排好再提交。' +
      '企微 Webhook 只能把新行追加到表尾，已存在的行更新内容不会挪位置；要让整张表按日期重排，' +
      '需要在企微里给视图设一次排序，或删掉旧行后「清除标记并重建」。</div>' +
    '<div class="wecom-sync-actions">' +
      '<button class="btn btn-sm" data-action="wecom-sync-run">' + icon('clock') + '立即检查一次</button>' +
      (s.pushedCount ? '<button class="btn btn-sm btn-ghost" data-action="wecom-sync-clear">清除标记并重建（' + Number(s.pushedCount) + '）</button>' : '') +
    '</div>' +
    statusHtml +
    /* ---- 实时推送：保存后自动补写有改动的安排 ---- */
    '<div class="wecom-sync-sep"></div>' +
    '<div class="wecom-sync-head">' + icon('upload') + ' 保存后自动推送改动' +
      '<label class="wecom-switch"><input type="checkbox" data-action="wecom-auto-toggle"' + (autoOn ? ' checked' : '') + '><span></span></label>' +
    '</div>' +
    '<p class="wecom-sync-desc">每次保存后（连续保存会合并，最多 15 秒一次）自动把<b>新建的、内容改过的</b>安排写进企微；' +
      '状态仍是「未开始」的不推，等你更新状态后再推。只写有变化的行，不会重复刷整周。</p>' +
    '<div class="wecom-sync-actions">' +
      '<button class="btn btn-sm" data-action="wecom-sync-auto-run">' + icon('upload') + '立即推送改动</button>' +
    '</div>' +
    autoStatus +
    '</div>';
  return wecomPushGapHtml() + html;
}

function wecomCardHtml() {
  if (DB.mode() !== 'server') {
    return '<div class="card data-card"><h3>企业微信 · 智能表格同步</h3>' +
      '<p>这个推送走本地服务端（Webhook 密钥只存服务端）。当前是本机直开模式，' +
      '用 <code>start.bat</code> 启动服务后就能配置。</p></div>';
  }
  const c = wecomCfg || {};
  const tbl = wecomActiveTable;
  const source = c.source === 'project' ? 'project' : 'task';
  const isProj = source === 'project';
  const cfgMap = c.map || {};
  /* 字段识别：带上配置里手动改过的映射，界面上看到的才是真正会写的那一套 */
  const desc = c.schema
    ? ((isProj ? WecomProjectPush : WecomPush).describe(c.schema, cfgMap))
    : [];
  const fields = desc;
  const sourceKeys = (isProj ? WecomProjectPush : WecomPush).SOURCE_KEYS;
  const tabs = (wecomTables || []).map(t =>
    '<button type="button" class="wecom-tab' + (t.table === tbl ? ' active' : '') +
    (t.builtin ? '' : ' is-custom') + '" data-action="wecom-tab" data-table="' + esc(t.table) + '" title="' +
    esc((t.sourceLabel || '') + (t.builtin ? '' : ' · 自建表')) + '">' +
    esc(t.label || t.table) + (t.configured ? ' <span class="wecom-tab-dot"></span>' : '') + '</button>').join('') +
    '<button type="button" class="wecom-tab wecom-tab-add" data-action="wecom-table-add" title="新建一张智能表格">＋ 新建表格</button>';
  const title = c.label || (isProj ? '项目信息表' : '任务安排表');
  const userFields = fields.filter(f => f.type === 'user');
  /* 成员列直接写姓名就能用，不需要再维护账号映射；只在表里确实有成员列时提示一句 */
  const userRow = userFields.length
    ? '<div class="wecom-hint wecom-hint-block">成员列（' + esc(userFields.map(f => f.title).join('、')) +
      '）直接写入姓名，企微会按通讯录里的成员姓名匹配，不用另外配账号。</div>'
    : '';
  /* 列映射：自动识别认错的列，可以在下拉里改成别的来源字段，或干脆「不写」。
     下拉里第一项是「自动」，表示继续用标题关键字识别。 */
  const mapRow = fields.length
    ? '<div class="wecom-map"><div class="wecom-map-head">列映射 <span class="wecom-sub">自动认不出来或认错时，在这里手动指定（保存后生效）</span></div>' +
      '<div class="wecom-map-list">' + fields.map(f => {
        const cur = Object.prototype.hasOwnProperty.call(cfgMap, f.id) ? String(cfgMap[f.id] == null ? '' : cfgMap[f.id]) : null;
        const auto = f.key ? (sourceKeys[f.key] || f.key) : '未识别';
        const opts = ['<option value="__auto"' + (cur == null ? ' selected' : '') + '>自动（' + esc(auto) + '）</option>',
          '<option value=""' + (cur === '' ? ' selected' : '') + '>不写这列</option>'].concat(
          Object.keys(sourceKeys).map(k => '<option value="' + esc(k) + '"' + (cur === k ? ' selected' : '') + '>' +
            esc(sourceKeys[k]) + '</option>')).join('');
        return '<label class="wecom-map-row' + (cur == null && !f.key ? ' is-idle' : '') + '">' +
          '<span class="wecom-map-title">' + esc(f.title) + '<em>' + esc(f.type || '') + '</em></span>' +
          '<select data-wecom-map="' + esc(f.id) + '">' + opts + '</select></label>';
      }).join('') + '</div></div>'
    : '';
  return '<div class="card data-card is-full"><h3>' + icon('chat') + ' 企业微信 · 智能表格同步' +
      '<span class="wecom-tab-count">' + (wecomTables || []).length + ' 张表</span></h3>' +
    '<div class="wecom-tabs">' + tabs + '</div>' +
    '<p>为「<b>' + esc(title) + '</b>」配置一张智能表格：右上角<b>「接收外部数据」</b>拿到 Webhook 地址粘到下面，' +
    '<b>不需要管理员建自建应用</b>。密钥只存服务端 <code>data/wecom.json</code>，页面只显示掩码，导出与备份都不含它。' +
    '想再接一张表（巡检记录、资产台账……）直接点上面的 <b>＋ 新建表格</b>，选好取数来源即可，不用改代码。</p>' +
    '<div class="wecom-form">' +
      '<div class="wecom-row wecom-row-split">' +
        '<div class="wecom-cell"><label>表名 <span class="wecom-sub">标签页上显示的名字</span></label>' +
          '<input id="wecomLabelInput" type="text" maxlength="30" spellcheck="false" value="' + esc(title) + '"></div>' +
        '<div class="wecom-cell"><label>取数来源 <span class="wecom-sub">这张表写哪些行</span></label>' +
          '<select id="wecomSourceSelect"' + (c.builtin ? ' disabled' : '') + '>' +
            ['task', 'project'].map(k => '<option value="' + k + '"' + (source === k ? ' selected' : '') + '>' +
              (k === 'task' ? '工作安排（按周 / 按状态推送）' : '项目档案（每条项目一行）') + '</option>').join('') +
          '</select>' +
          (c.builtin ? '<div class="wecom-sub" style="margin-top:4px">内置表的取数范围固定；想换来源就新建一张表。</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="wecom-row"><label>Webhook 地址 <span class="wecom-sub">' + esc(title) + ' → 「接收外部数据」→ 复制地址</span></label>' +
        '<input id="wecomUrlInput" type="password" autocomplete="off" spellcheck="false" placeholder="https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=...">' +
        (c.configured ? '<div class="wecom-mask">' + icon('check') + ' 已配置：' + esc(c.url || '') + '</div>' : '') +
      '</div>' +
      '<div class="wecom-row"><label>示例 JSON <span class="wecom-sub">「接收外部数据」→ 示例数据 → 整段复制</span></label>' +
        '<textarea id="wecomSchemaInput" rows="6" spellcheck="false" placeholder="把「接收外部数据 → 示例数据」整段 JSON 粘进来（形如 { &quot;schema&quot;: {...}, &quot;add_records&quot;: [...] }）"></textarea>' +
        (c.hasSchema ? '<div class="wecom-mask">' + icon('check') + ' 已识别 ' + fields.length + ' 个字段</div>' : '') +
        '<div class="wecom-sub" style="margin-top:4px">企微表里新增了列（比如「项目经理」），要重新粘贴一次示例 JSON，工作台才会写这一列。</div>' +
      '</div>' +
    '</div>' +
    userRow +
    (fields.length
      ? '<div class="wecom-fields">' + fields.map(f =>
          '<span class="wecom-field' + (f.key ? '' : ' is-idle') + '">' + esc(f.title) +
          '<b>' + (f.type === 'user'
            ? (f.key ? '成员·按姓名写入' : '未使用')
            : (f.key ? esc(sourceKeys[f.key] || f.key) : '未使用')) + '</b></span>').join('') + '</div>'
      : '') +
    mapRow +
    (c.builtin && isProj ? wecomProjectCardHtml() : c.builtin ? wecomSyncCardHtml() : wecomCustomCardHtml()) +
    '<div class="data-actions">' +
      '<button class="btn btn-primary" data-action="wecom-save">' + icon('save') + '保存配置</button>' +
      (c.configured && c.hasSchema ? '<button class="btn" data-action="wecom-test">' + icon('check') + '测试连接</button>' : '') +
      (c.configured ? '<button class="btn btn-ghost" data-action="wecom-clear">清除配置</button>' : '') +
      (!c.builtin ? '<button class="btn btn-ghost btn-danger-text" data-action="wecom-table-remove">' + icon('trash') + '删除这张表</button>' : '') +
      '<button class="btn" data-action="wecom-refresh">刷新</button></div>' +
    (c.updatedAt ? '<div class="hint-bar" style="margin-top:10px">上次配置：' + esc(new Date(c.updatedAt).toLocaleString('zh-CN')) + '</div>' : '') +
    '</div>';
}

/* 自建表：手动预览 + 推送，规则与内置表一致（新建 / 更新原行 / 没变就跳过） */
function wecomCustomCardHtml() {
  const c = wecomCfg || {};
  const s = wecomCustomState && wecomCustomState.table === wecomActiveTable ? wecomCustomState : null;
  const last = s && s.lastRun ? s.lastRun : null;
  const statusHtml = last
    ? '<div class="wecom-sync-status wecom-sync-ok"><b>上次推送</b><span>' +
      esc(new Date(last.at).toLocaleString('zh-CN')) + ' · 新建 ' + Number(last.added || 0) + ' / 更新 ' + Number(last.updated || 0) + '</span></div>'
    : '';
  return '<div class="wecom-sync-block">' +
    '<div class="wecom-sync-head">' + icon('upload') + ' 推送到「' + esc(c.label || '这张表') + '」</div>' +
    '<p class="wecom-sync-desc">取数来源：<b>' + esc(c.sourceLabel || (c.source === 'project' ? '项目档案' : '工作安排')) + '</b>。' +
    '点下面的按钮先看这次要写哪些行：没有关联的新建、内容改过的更新原行、没变的直接跳过，' +
    '所以随时点都不会产生重复行。</p>' +
    (s && s.linkedCount ? '<div class="wecom-sync-when">已关联企微行：<b>' + Number(s.linkedCount) + '</b> 条（再次推送会更新这些行）</div>' : '') +
    '<div class="wecom-sync-actions">' +
      '<button class="btn btn-sm btn-primary" data-action="wecom-table-preview">' + icon('upload') + '预览并推送</button>' +
      (s && s.linkedCount ? '<button class="btn btn-sm btn-ghost" data-action="wecom-table-clear">清除标记并重建（' + Number(s.linkedCount) + '）</button>' : '') +
    '</div>' + statusHtml + '</div>';
}

/* 项目信息表同步状态小块（自动同步开关 + 已关联行数 + 清标记重建）
 * 与「工作安排表」的两套自动推送平行：保存后增量 / 每天 / 每周日定时。 */
function wecomProjectCardHtml() {
  const s = wecomProjectState || {};
  const st = s.settings || { auto: false, mode: 'save', time: '23:30' };
  const mode = st.mode === 'daily' || st.mode === 'weekly' ? st.mode : 'save';
  const autoOn = !!st.auto;
  const last = s.lastRun || null;
  let statusHtml = '';
  if (last) statusHtml = '<div class="wecom-sync-status wecom-sync-ok"><b>上次同步</b><span>' +
    esc(new Date(last.at).toLocaleString('zh-CN')) + ' · 新建 ' + Number(last.added || 0) + ' / 更新 ' + Number(last.updated || 0) + '</span></div>';
  const lastAuto = s.lastAuto || null;
  if (lastAuto) {
    const amap = { ok: ['已自动同步', 'wecom-sync-ok'], skipped: ['无改动', 'wecom-sync-idle'], error: ['失败', 'wecom-sync-fail'] };
    const am = amap[lastAuto.status] || [lastAuto.status, 'wecom-sync-idle'];
    statusHtml += '<div class="wecom-sync-status ' + am[1] + '"><b>' + esc(am[0]) + '</b>' +
      '<span>' + esc(new Date(lastAuto.at).toLocaleString('zh-CN')) + ' · ' + esc(lastAuto.detail || '') + '</span></div>';
  }
  return '<div class="wecom-sync-block">' +
    '<div class="wecom-sync-head">' + icon('folder') + ' 项目信息表同步' +
      '<label class="wecom-switch"><input type="checkbox" data-action="wecom-project-auto-toggle"' + (autoOn ? ' checked' : '') + '><span></span></label>' +
    '</div>' +
    '<p class="wecom-sync-desc">在项目档案里改过的项目，可以自动写进这张表：项目编号 / 名称 / 客户 / 负责人 / 阶段 / 维保期 / 地址等按列名自动认。' +
    '已关联的项目再次同步会<b>更新原行、不产生重复行</b>，没改的直接跳过。不需要开着浏览器。</p>' +
    (autoOn ? '<div class="wecom-sync-when">' + (mode === 'save'
      ? '保存项目后自动同步改动（连续保存合并，最多 15 秒一次）'
      : (mode === 'daily' ? '每天 ' + esc(st.time || '23:30') : '每周日 ' + esc(st.time || '23:30')) + ' 自动检查' +
        (s.nextRun ? ' · 下次约 ' + esc(new Date(s.nextRun).toLocaleString('zh-CN')) : '')) + '</div>' : '') +
    (s.linkedCount ? '<div class="wecom-sync-when">已关联企微行：<b>' + Number(s.linkedCount) + '</b> 条（再次推送会更新这些行）</div>' : '') +
    (autoOn && mode !== 'save' ? '<div class="wecom-sync-actions" style="margin-top:6px">' +
      '<label class="field-hint" style="display:flex;align-items:center;gap:6px">执行时间 <input type="time" id="wecomProjectSyncTime" value="' + esc(st.time || '23:30') + '"></label>' +
      '<button class="btn btn-sm" data-action="wecom-project-sync-save-time">保存时间</button></div>' : '') +
    '<div class="wecom-sync-actions">' +
      '<button class="btn btn-sm btn-primary" data-action="wecom-project-auto-run">' + icon('upload') + '立即同步一次</button>' +
      (s.linkedCount ? '<button class="btn btn-sm btn-ghost" data-action="wecom-project-clear">清除标记并重建（' + Number(s.linkedCount) + '）</button>' : '') +
    '</div>' +
    '<div class="wecom-sync-actions" style="margin-top:6px">' +
      '<label class="field-hint" style="display:flex;align-items:center">自动方式</label>' +
      '<select class="filter-select" id="wecomProjectSyncMode"' + (autoOn ? '' : ' disabled') + '>' +
        '<option value="save"' + (mode === 'save' ? ' selected' : '') + '>保存后自动同步改动</option>' +
        '<option value="daily"' + (mode === 'daily' ? ' selected' : '') + '>每天定时同步</option>' +
        '<option value="weekly"' + (mode === 'weekly' ? ' selected' : '') + '>每周日定时同步</option>' +
      '</select>' +
    '</div>' +
    statusHtml + '</div>';
}

/* 到期主动提醒卡：企业微信群机器人把 License 到期 / 待确认超时推到群里。
 * 与智能表格写行是两条独立通道（bot 配置单独存），这里集中配置与手动触发。 */
function expiryRemindCardHtml() {
  const bot = wecomBotCfg || { configured: false, url: '', atMobiles: [] };
  const s = expiryRemindState || {};
  const st = s.settings || { enabled: false, time: '09:00', waitDays: 3, scope: { license: true, waiting: true, nextDue: true } };
  const scope = st.scope || {};
  const on = !!st.enabled;
  let statusHtml = '';
  const last = s.lastAuto || null;
  if (last) {
    const amap = { ok: ['已推送', 'wecom-sync-ok'], skipped: ['无新档位', 'wecom-sync-idle'], error: ['推送失败', 'wecom-sync-fail'] };
    const am = amap[last.status] || [last.status, 'wecom-sync-idle'];
    statusHtml += '<div class="wecom-sync-status ' + am[1] + '"><b>' + esc(am[0]) + '</b>' +
      '<span>' + esc(new Date(last.at).toLocaleString('zh-CN')) + ' · ' + esc(last.detail || '') + '</span></div>';
  }
  if (on && s.nextRun) statusHtml += '<div class="wecom-sync-when">下次检查约 ' + esc(new Date(s.nextRun).toLocaleString('zh-CN')) +
    ' · 已记住 ' + Number(s.sentCount || 0) + ' 个去重档位</div>';
  return '<div class="card data-card is-full"><h3>' + icon('chat') + ' 到期主动提醒 · 企业微信群机器人</h3>' +
    '<p>License 授权到期、待确认事项超时、问题「下一步截止日」到期与逾期，每天定时把清单推到群里，<b>不用再自己翻到期页</b>。' +
    '下一步截止按到期前 1 个月 / 7 天 / 3 天，以及逾期 3 / 7 / 30 天分档提醒。' +
    '同一档位只提醒一次，升级到更紧急的档位才会再提醒，不会天天刷屏。' +
    '智能表格通道只能写行、做不到主动推人，所以这里用独立的群机器人 Webhook。</p>' +
    /* 群机器人 Webhook */
    '<div class="wecom-sync-block">' +
      '<div class="wecom-sync-head">' + icon('link') + ' 群机器人 Webhook ' +
        (bot.configured ? '<span class="tag tag-green">已配置 ' + esc(bot.url || '') + '</span>' : '<span class="tag tag-orange">未配置</span>') + '</div>' +
      '<p class="wecom-sync-desc">在企微群 → 右上角「…」→ 群机器人 → 添加，复制 Webhook 地址贴进来。地址只存服务端，页面只显示掩码。</p>' +
      '<div class="wecom-sync-actions">' +
        '<input type="text" id="expiryBotUrl" class="filter-input" style="flex:1;min-width:220px" placeholder="' +
          (bot.configured ? '已配置，粘贴新地址可替换；留空不改' : 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...') + '" autocomplete="off">' +
        '<button class="btn btn-sm btn-primary" data-action="expiry-bot-save">保存机器人</button>' +
        (bot.configured ? '<button class="btn btn-sm btn-ghost" data-action="expiry-bot-clear">清除</button>' : '') +
      '</div>' +
      '<div class="wecom-sync-actions" style="margin-top:6px">' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px">@手机号（可选，逗号分隔；填了才会在群里 @ 到人）</label>' +
        '<input type="text" id="expiryBotMobiles" class="filter-input" style="flex:1;min-width:220px" value="' +
          esc((bot.atMobiles || []).join(',')) + '" placeholder="13800138000,13900139000">' +
      '</div>' +
    '</div>' +
    /* 提醒规则 */
    '<div class="wecom-sync-block" style="margin-top:10px">' +
      '<div class="wecom-sync-head">' + icon('clock') + ' 提醒规则' +
        '<label class="wecom-switch"><input type="checkbox" data-action="expiry-toggle"' + (on ? ' checked' : '') + '><span></span></label>' +
      '</div>' +
      '<div class="wecom-sync-actions">' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px">每天检查时间</label>' +
        '<input type="time" id="expiryTime" class="filter-input" value="' + esc(st.time || '09:00') + '">' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px;margin-left:12px">待确认超时阈值</label>' +
        '<input type="number" id="expiryWaitDays" class="filter-input" style="width:70px" min="1" max="365" value="' + Number(st.waitDays || 3) + '">' +
        '<span class="field-hint">天未更新即提醒</span>' +
      '</div>' +
      '<div class="wecom-sync-actions" style="margin-top:6px">' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="expiryScopeLic"' +
          (scope.license !== false ? ' checked' : '') + '> License 授权到期</label>' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px;margin-left:12px"><input type="checkbox" id="expiryScopeWait"' +
          (scope.waiting !== false ? ' checked' : '') + '> 待确认事项超时</label>' +
        '<label class="field-hint" style="display:flex;align-items:center;gap:6px;margin-left:12px"><input type="checkbox" id="expiryScopeNextDue"' +
          (scope.nextDue !== false ? ' checked' : '') + '> 下一步截止 / 逾期</label>' +
        '<button class="btn btn-sm" data-action="expiry-settings-save" style="margin-left:auto">保存规则</button>' +
      '</div>' +
      (on ? '<div class="wecom-sync-when">已开启：每天到点自动检查并推送新档位' +
        (s.nextRun ? ' · 下次约 ' + esc(new Date(s.nextRun).toLocaleString('zh-CN')) : '') + '</div>' : '') +
      '<div class="wecom-sync-actions" style="margin-top:6px">' +
        '<button class="btn btn-sm" data-action="expiry-preview">' + icon('search') + '预览当前到期项</button>' +
        '<button class="btn btn-sm btn-primary" data-action="expiry-send">' + icon('upload') + '立即推送一次</button>' +
        '<button class="btn btn-sm" data-action="expiry-test">' + icon('chat') + '发送测试消息</button>' +
        (Number(s.sentCount || 0) ? '<button class="btn btn-sm btn-ghost" data-action="expiry-clear">重置去重（' + Number(s.sentCount) + '）</button>' : '') +
      '</div>' +
      statusHtml +
    '</div>' +
  '</div>';
}

async function wecomSave() {
  const urlEl = document.getElementById('wecomUrlInput');
  const schemaEl = document.getElementById('wecomSchemaInput');
  const labelEl = document.getElementById('wecomLabelInput');
  const srcEl = document.getElementById('wecomSourceSelect');
  const body = {};
  if (urlEl && urlEl.value.trim()) body.url = urlEl.value.trim();
  if (schemaEl && schemaEl.value.trim()) body.schema = schemaEl.value.trim();
  if (labelEl && labelEl.value.trim() && labelEl.value.trim() !== ((wecomCfg || {}).label || '')) body.label = labelEl.value.trim();
  if (srcEl && !srcEl.disabled && (wecomCfg || {}).builtin === false && srcEl.value !== (wecomCfg || {}).source) body.source = srcEl.value;
  /* 列映射：页面上的每个下拉都读一遍，和「自动」不同才写进 map */
  const mapEls = Array.from(document.querySelectorAll('[data-wecom-map]'));
  if (mapEls.length) {
    const map = {};
    mapEls.forEach(el => {
      const v = el.value;
      if (v === '__auto') return;
      map[el.getAttribute('data-wecom-map')] = v;
    });
    body.map = map;
  }
  if (!Object.keys(body).length) { toast('先填 Webhook 地址或示例 JSON', 'warn'); return; }
  try {
    const r = await fetch('/api/wecom?table=' + encodeURIComponent(wecomActiveTable), {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '保存失败', 'warn'); return; }
    wecomCfg = j; wecomLoadTried = true;
    await loadWecomCfg();
    render();
    toast('企业微信「' + (j.label || '') + '」配置已保存：' + (j.url || '') + (j.hasSchema ? '，字段已识别' : ''));
  } catch (e) { toast('保存失败：' + e.message, 'warn'); }
}
async function wecomClear() {
  const label = (wecomCfg && wecomCfg.label) || (wecomActiveTable === 'project' ? '项目信息表' : '任务安排表');
  if (!await askConfirm('清除「' + label + '」的配置？清掉后这张表就无法推送了，但企业微信表里的数据不受影响。其他表不受影响。')) return;
  try {
    const r = await fetch('/api/wecom?table=' + encodeURIComponent(wecomActiveTable), { method: 'DELETE', credentials: 'same-origin' });
    wecomCfg = await r.json();
    await loadWecomCfg();
    render();
    toast('企业微信「' + label + '」配置已清除');
  } catch (e) { toast('清除失败：' + e.message, 'warn'); }
}
/* ---- 新建 / 删除表格：点 + 号就能多接一张智能表格，不用改代码 ---- */
function openWecomTableAdd() {
  const html = modalHead('新建智能表格', '选一个取数来源，再填 Webhook 与示例 JSON') +
    '<form id="formWecomTableAdd"><div class="modal-body">' +
    '<div class="hint-bar" style="margin-top:0">一张表 = 一个 Webhook + 一份示例 JSON + 一个取数来源。' +
    '建好之后在标签页上就能看到，配置方式与内置两张表完全一样。</div>' +
    '<div class="form-grid">' +
      '<div class="field"><label>表名 <span class="req">*</span></label>' +
        '<input name="label" required maxlength="30" placeholder="例如：巡检记录表 / 资产台账" autofocus></div>' +
      '<div class="field"><label>取数来源</label>' +
        '<select name="source">' +
          '<option value="task">工作安排（日期 / 时段 / 人员 / 工作内容）</option>' +
          '<option value="project">项目档案（编号 / 名称 / 客户 / 阶段 / 维保期）</option>' +
        '</select></div>' +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary">' + icon('plus') + '创建表格</button>') + '</form>';
  openModal(html);
}
async function wecomTableAdd(form) {
  const label = (form.querySelector('[name="label"]').value || '').trim();
  const source = form.querySelector('[name="source"]').value;
  if (!label) { toast('给这张表起个名字', 'warn'); return; }
  try {
    const r = await fetch('/api/wecom/tables', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: label, source: source })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '创建失败', 'warn'); return; }
    wecomActiveTable = j.table;
    await loadWecomCfg();
    closeModal(); render();
    toast('已新建「' + j.label + '」：接着粘 Webhook 地址和示例 JSON 就能推了');
  } catch (e) { toast('创建失败：' + e.message, 'warn'); }
}
async function wecomTableRemove() {
  const c = wecomCfg || {};
  if (c.builtin) return;
  if (!await askConfirm('删除「' + (c.label || '') + '」这张表的配置？\n企业微信里的表本身不受影响，但工作台不再往它推送；' +
    '已经推过的行关联（record_id / 指纹）会一起清掉。')) return;
  try {
    const r = await fetch('/api/wecom/tables/remove', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: wecomActiveTable })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '删除失败', 'warn'); return; }
    wecomActiveTable = 'task';
    wecomCustomState = null;
    await loadWecomCfg();
    render();
    toast('已删除「' + (c.label || '') + '」');
  } catch (e) { toast('删除失败：' + e.message, 'warn'); }
}
/* 自建表的状态：关联行数 / 上次推送 */
async function loadWecomCustomState() {
  const c = wecomCfg || {};
  if (DB.mode() !== 'server' || c.builtin !== false) { wecomCustomState = null; return; }
  try {
    const r = await fetch('/api/wecom/table/status?table=' + encodeURIComponent(wecomActiveTable), { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) wecomCustomState = await r.json();
  } catch (e) { wecomCustomState = null; }
}
/* 自建表推送：先预览（哪些新建、哪些更新、哪些跳过），确认后写 */
async function wecomTablePreview(force) {
  if (DB.mode() !== 'server') { toast('推送需要服务端模式，请用 start.bat 启动服务', 'warn'); return; }
  const c = wecomCfg || {};
  try {
    const r = await fetch('/api/wecom/table/preview', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: wecomActiveTable, force: !!force })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '预览失败', 'warn'); return; }
    wecomCustomMeta = j;
    const CAP = 12;
    const list = (j.changed || []).slice(0, CAP).map(x =>
      '<div class="wecom-sync-pending-row"><b>' + (x.kind === 'add' ? '新建' : '更新') + '</b> · ' + esc(x.label || '') + '</div>').join('');
    const head = '推送到「' + esc(j.label || c.label || '') + '」· ' + esc(j.source === 'project' ? '项目档案' : '工作安排') + ' 共 ' + j.total + ' 条';
    if (!j.records.length) {
      const html = modalHead('无需推送 · 没有变化', head) +
        '<div class="modal-body"><div class="hint-bar" style="margin-top:0">' +
        (j.total ? '这 ' + j.total + ' 条和上次推送的内容一致，没有要写的。' : '取数来源里还没有数据。') +
        '</div>' + (j.skipped && j.skipped.length ? '<div class="hint-bar">这些字段一直没写：' + esc(j.skipped.join('、')) + '</div>' : '') +
        '</div>' + modalFoot('<button type="button" class="btn" data-action="close-modal">知道了</button>' +
          (j.total ? '<button type="button" class="btn btn-ghost" data-action="wecom-table-force">重写全部 ' + j.total + ' 条</button>' : ''));
      openModal(html);
      return;
    }
    const html = modalHead('推送到「' + esc(j.label || '') + '」', head) +
      '<div class="modal-body">' +
        '<div class="hint-bar" style="margin-top:0">本次写 <b>' + j.records.length + '</b> 条：' +
          '<b>' + j.added + '</b> 条新建、<b>' + j.updated + '</b> 条更新已有行' +
          (j.unchanged ? '，<b>' + j.unchanged + '</b> 条没有变化已跳过' : '') +
          (j.updated ? '（更新走原行，不会产生重复行）' : '') + '。</div>' +
        (list ? '<div class="wecom-sync-pending"><div class="wecom-sync-pending-h is-info">本次要写的行：</div>' + list +
          ((j.changed || []).length > CAP ? '<div class="wecom-preview-row muted">… 还有 ' + ((j.changed || []).length - CAP) + ' 条</div>' : '') +
          '</div>' : '') +
        (j.skipped && j.skipped.length ? '<div class="hint-bar">这些字段没写：' + esc(j.skipped.join('、')) + '</div>' : '') +
      '</div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-action="wecom-table-push">确认推送这 ' + j.records.length + ' 条</button>');
    openModal(html);
  } catch (e) { toast('预览失败：' + e.message, 'warn'); }
}
async function wecomTablePush() {
  const btn = document.querySelector('[data-action="wecom-table-push"]');
  if (btn) { btn.disabled = true; btn.textContent = '正在推送…'; }
  try {
    const r = await fetch('/api/wecom/table/push', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: wecomActiveTable })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '推送失败', 'warn'); if (btn) { btn.disabled = false; btn.textContent = '确认推送'; } return; }
    closeModal();
    await wecomReloadAfterPush();
    await loadWecomCfg();
    await loadWecomCustomState();
    render();
    toast('已推送到「' + (wecomCfg && wecomCfg.label || '') + '」：新建 ' + (j.added || 0) + ' 条 / 更新 ' + (j.updated || 0) + ' 条', '', 6000);
  } catch (e) {
    toast('推送失败：' + e.message, 'warn');
    if (btn) { btn.disabled = false; btn.textContent = '确认推送'; }
  }
}
async function wecomTest() {
  if (DB.mode() !== 'server') { toast('测试需要服务端模式，请用 start.bat 启动服务', 'warn'); return; }
  const btn = document.querySelector('[data-action="wecom-test"]');
  if (btn) { btn.disabled = true; btn.textContent = '正在测试…'; }
  try {
    const r = await fetch('/api/wecom/test', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: wecomActiveTable })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '测试失败', 'warn'); return; }
    const tip = j.recordId ? '；测试记录 ' + j.recordId + ' 请到企业微信表里删除' : '；请到表里删掉那条带【连接测试】的记录';
    toast('连接成功，已写入 1 条测试记录' + tip);
  } catch (e) {
    toast('测试失败：' + e.message, 'warn');
  } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = icon('check') + '测试连接'; }
  }
}

/* 生成推送预览：本周安排 → add_records，展示每条会写什么 */
function wecomRecordsFor(days) {
  const ctx = {
    schema: (wecomCfg && wecomCfg.schema) || null,
    periodOf: periodOf, planPeriod: PLAN_PERIOD,
    projectById: projectById, staffLabel: staffLabel,
    /* 项目经理按工作台统一口径：managerId 优先取人员档案姓名，再回落项目上手填的经理 */
    managerLabel: managerLabel,
    feedbackOf: feedbackOf, logTitlesOfPlan: logTitlesOfPlan,
    reviewStateOf: reviewStateOf,
    logs: DATA.logs || [],
    todoTextOf: p => (DATA.logs || []).filter(l => l.kind === 'todo' && (l.planIds || []).indexOf(p.id) >= 0)
      .map(l => l.title).filter(Boolean).join('；')
  };
  const plans = [];
  /* 与日历 / 复制本周同口径：取消、顺延的原记录已经退场（不占行），也不能推到企微。
   * 顺延的新安排落在目标日那条上，会照常推送，不会丢。 */
  (days || []).forEach(k => plansOnSorted(k).forEach(p => { if (!isRetired(p)) plans.push(p); }));
  return { plans: plans, result: WecomPush.buildRecords(plans, ctx) };
}
/* 手动推送：默认推当前查看周，可选推刚结束的上一周（周日定时失败后下周补推用）。
   * 走服务端预览：与定时同步共用同一套"状态校验 / 记录生成 / 内容指纹"逻辑，
   * 只返回新建和有改动的安排，没变的不再重复写。 */
let wecomPushWeek = null;      // 本次要推的一周（周一~周日 的 key 数组）
let wecomPushMeta = null;      // 服务端预览结果
function wecomPushPreview(weekKeysArg, force) {
  if (DB.mode() !== 'server') { toast('推送需要服务端模式，请用 start.bat 启动服务', 'warn'); return; }
  const keys = weekKeysArg || weekKeys();
  const start = keys[0], end = keys[keys.length - 1];
  /* 这一周离本周有多远：用来在预览里明说「推的是上上周」，而不是只给一串日期 */
  const weeksOff = Math.round((fromKey(start) - mondayOf(new Date())) / 604800000);
  const relLabel = weeksOff === 0 ? '本周' : weeksOff === -1 ? '上周' : weeksOff === -2 ? '上上周'
    : weeksOff < 0 ? (-weeksOff) + ' 周前' : weeksOff === 1 ? '下周' : weeksOff + ' 周后';
  fetch('/api/wecom/sync/preview', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week: keys, force: !!force })
  }).then(async r => {
    const j = await r.json();
    if (!r.ok) { toast(j.error || '预览失败', 'warn'); return; }
    wecomPushWeek = keys;
    wecomPushMeta = j;
    const title = '推送到企业微信 · ' + esc(start) + ' ~ ' + esc(end);
    const nameOf = id => {
      const f = ((wecomCfg && wecomCfg.schema) || {})[id] || {};
      return f.title || id;
    };
    const sample = (j.records || []).slice(0, 3).map((rec, i) => {
      const cells = Object.keys(rec.values).map(id => {
        let v = rec.values[id];
        if (Array.isArray(v)) v = v.map(x => (typeof x === 'string' ? x : ((x && x.text) || (x && x.user_id) || '')))
          .filter(Boolean).join('/');
        return nameOf(id) + '：' + String(v).slice(0, 40);
      }).join('　');
      return '<div class="wecom-preview-row"><b>' + (i + 1) + '.</b> ' + esc(cells) + '</div>';
    }).join('');

    /* 有未更新状态 → 整批不推，明确列出是哪几条 */
    const pending = j.pendingTodo || [];
    if (pending.length) {
      const list = pending.map(p => '<div class="wecom-sync-pending-row">' + esc(p.date) + ' · ' + esc(p.title || '（无内容）') + '</div>').join('');
      const html = modalHead('还不能推送 · 有安排未更新状态',
        relLabel + '（' + esc(start) + ' ~ ' + esc(end) + '）共 ' + j.total + ' 条安排，其中 ' + pending.length + ' 条仍是「未开始」') +
        '<div class="modal-body">' +
          '<div class="hint-bar" style="margin-top:0">按要求，每条安排都要先更新工作状态（已完成 / 部分 / 顺延 / 取消）才能推送。' +
          '把这 ' + pending.length + ' 条更新后，再回来点推送即可。</div>' +
          '<div class="wecom-sync-pending"><div class="wecom-sync-pending-h">这些还没更新：</div>' + list + '</div>' +
        '</div>' +
        modalFoot('<button type="button" class="btn" data-action="close-modal">知道了</button>' +
          '<button type="button" class="btn" data-action="wecom-push-week-prev">改推上一周</button>');
      openModal(html);
      return;
    }

    const addCount = typeof j.added === 'number' ? j.added : (j.fresh || 0);
    const updCount = typeof j.updated === 'number' ? j.updated : 0;
    const sameCount = j.unchanged || 0;

    /* 这一周有安排，但内容和上次推送完全一致 → 不写，留一个强制重写的口子 */
    if (!j.records.length) {
      if (!j.total) { toast('这一周没有可推送的安排', 'warn'); return; }
      const html = modalHead('无需推送 · ' + relLabel + '没有变化',
        relLabel + '（' + esc(start) + ' ~ ' + esc(end) + '）共 ' + j.total + ' 条安排，' + sameCount + ' 条和上次推送一致') +
        '<div class="modal-body">' +
          '<div class="hint-bar" style="margin-top:0">推送是按内容比对的：时间、人员、工作内容、总结、问题、待办没改就不会再写一遍。' +
            '状态已更新的安排会在下次有改动时自动更新原行。</div>' +
          (j.skipped && j.skipped.length
            ? '<div class="hint-bar">这些字段一直没写：' + esc(j.skipped.join('、')) + '</div>' : '') +
        '</div>' +
        modalFoot('<button type="button" class="btn" data-action="close-modal">知道了</button>' +
          '<button type="button" class="btn btn-ghost" data-action="wecom-push-force">仍然重写这 ' + j.total + ' 条</button>');
      openModal(html);
      return;
    }

    const CAP = 12;
    const changedList = (j.changed || []).slice(0, CAP).map(x =>
      '<div class="wecom-sync-pending-row"><b>' + (x.kind === 'add' ? '新建' : '更新') + '</b> · ' +
      esc(x.date || '') + ' · ' + esc(x.title || '（无内容）') + '</div>').join('');
    const html = modalHead(title, '把' + relLabel + '（' + start + ' ~ ' + end + '）的安排写进智能表格，' + j.records.length + ' 条 · 每条占一行') +
      '<div class="modal-body">' +
        (weeksOff !== 0
          ? '<div class="hint-bar" style="margin-top:0">注意：这次推的是 <b>' + relLabel + '</b>（' + esc(start) + ' ~ ' + esc(end) +
            '），不是本周。按这一周的安排新建 / 更新，不会动到本周的行。</div>'
          : '') +
        '<div class="hint-bar" style="margin-top:0">本次写 <b>' + j.records.length + '</b> 条：' +
        '<b>' + addCount + '</b> 条新建、<b>' + updCount + '</b> 条更新已有行' +
        (sameCount ? '，<b>' + sameCount + '</b> 条没有变化已跳过' : '') +
        (updCount ? '（更新走原行，<b>不会产生重复行</b>）' : '') + '。</div>' +
        '<div class="hint-bar">写入顺序：按 <b>日期 → 时段（全天 / 上午 / 下午 / 夜晚）→ 实施人员</b> 排好再提交，' +
          '新建的行会按这个顺序追加到表尾；已存在的行（更新）位置由企微保留，改内容不会挪位置。</div>' +
        (changedList
          ? '<div class="wecom-sync-pending"><div class="wecom-sync-pending-h is-info">本次要写的安排：</div>' + changedList +
            ((j.changed || []).length > CAP
              ? '<div class="wecom-preview-row muted">… 还有 ' + ((j.changed || []).length - CAP) + ' 条</div>' : '') +
            '</div>'
          : '') +
        sample +
        (j.records.length > 3 ? '<div class="wecom-preview-row muted">… 还有 ' + (j.records.length - 3) + ' 条</div>' : '') +
        (j.skipped.length
          ? '<div class="hint-bar" style="margin-top:10px">这些字段没写：' + esc(j.skipped.join('、')) + '（企微 Webhook 不支持，已跳过）</div>'
          : '') +
        '<div class="wecom-push-weekbar">推送范围：<b>' + relLabel + '</b> · ' + esc(start) + ' ~ ' + esc(end) +
          ' <button type="button" class="btn btn-sm btn-ghost" data-action="wecom-push-week-prev">← 上一周</button>' +
          ' <button type="button" class="btn btn-sm btn-ghost" data-action="wecom-push-week-next">下一周 →</button></div>' +
      '</div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        (sameCount ? '<button type="button" class="btn btn-ghost" data-action="wecom-push-force">重写全部 ' + j.total + ' 条</button>' : '') +
        '<button type="button" class="btn btn-primary" data-action="wecom-push-go">确认推送这 ' + j.records.length + ' 条</button>');
    openModal(html);
  }).catch(e => toast('预览失败：' + e.message, 'warn'));
}
let wecomPending = null;
/* 推送成功后服务端会把 record_id 写回数据库行（plans/projects 的 wecomRecordId），
   顺带把版本号推进了；本地必须重读一次，否则下次保存会被判成「别人改过」。
   重读失败不影响推送结果，只是关联要等下次刷新才可见。 */
async function wecomReloadAfterPush() {
  try {
    const latest = await DB.reload();
    DATA = finalizeData(normalize(latest));
    return true;
  } catch (e) { return false; }
}

async function wecomPushGo() {
  const meta = wecomPushMeta;
  if (!meta || !meta.records || !meta.records.length) { toast('没有待推送的记录', 'warn'); return; }
  const btn = document.querySelector('[data-action="wecom-push-go"]');
  if (btn) { btn.disabled = true; btn.textContent = '正在推送…'; }
  try {
    const r = await fetch('/api/wecom/sync/push', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: meta.records, planIds: meta.planIds || [] })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '推送失败', 'warn'); if (btn) { btn.disabled = false; btn.textContent = '确认推送'; } return; }
    const sameCount = meta.unchanged || 0;
    wecomPending = null; wecomPushMeta = null;
    closeModal();
    await wecomReloadAfterPush();
    loadWecomCfg().then(() => render());
    toast('已同步到企业微信：新建 ' + (j.added || 0) + ' 条 / 更新 ' + (j.updated || 0) + ' 条' +
      (sameCount ? ' / 未变 ' + sameCount + ' 条已跳过' : ''), '', 6000);
  } catch (e) {
    toast('推送失败：' + e.message, 'warn');
    if (btn) { btn.disabled = false; btn.textContent = '确认推送'; }
  }
}

/* ---- 项目信息表推送 ---- */
/* 增量推送：服务端按「本次要写的 values」算出内容指纹，与上次推送时记在项目行上的
   wecomHash 比对 —— 没变的项目直接跳过，只推新建和真正改过的，避免每次全量刷 80 行。 */
let wecomProjectMeta = null;
async function wecomProjectPushPreview(force) {
  if (DB.mode() !== 'server') { toast('推送需要服务端模式，请用 start.bat 启动服务', 'warn'); return; }
  try {
    const r = await fetch('/api/wecom/project/preview' + (force ? '?force=1' : ''),
      { method: 'POST', credentials: 'same-origin' });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '预览失败', 'warn'); return; }
    const records = j.records || [];
    const addCount = j.added || 0, updCount = j.updated || 0, sameCount = j.unchanged || 0;

    /* 全部没变化：不推，但留一个「强制全量」的口子（企微里被手动改脏时用） */
    if (!records.length) {
      wecomProjectMeta = null;
      const html = modalHead('无需推送 · 项目没有变化',
        '共 ' + j.total + ' 个项目，' + sameCount + ' 条内容和上次推送完全一致') +
        '<div class="modal-body">' +
          '<div class="hint-bar" style="margin-top:0">推送是按内容比对的：项目名、编号、客户、项目经理、' +
            '实施人员、阶段、地址等只要没改，就不会再写一遍。</div>' +
          '<div class="hint-bar">如果你在企微表格里手动改过数据、想用工作台的内容覆盖回去，' +
            '可以点下面的「仍然全量推送」。</div>' +
        '</div>' +
        modalFoot('<button type="button" class="btn" data-action="close-modal">知道了</button>' +
          '<button type="button" class="btn btn-ghost" data-action="wecom-project-push-force">仍然全量推送</button>');
      openModal(html);
      return;
    }

    wecomProjectMeta = j;
    const nameOf = id => ((wecomCfg && wecomCfg.schema) || {})[id] ?
      (((wecomCfg && wecomCfg.schema) || {})[id].title || id) : id;
    const TITLE_CAP = 12;
    const changedList = (j.changed || []).slice(0, TITLE_CAP).map(x =>
      '<div class="wecom-sync-pending-row"><b>' + (x.kind === 'add' ? '新建' : '更新') + '</b> · ' + esc(x.name) + '</div>'
    ).join('');
    const sample = records.slice(0, 4).map((rec, i) => {
      const cells = Object.keys(rec.values).map(id => {
        let v = rec.values[id];
        if (Array.isArray(v)) v = v.map(x => (typeof x === 'string' ? x : ((x && x.text) || (x && x.user_id) || '')))
          .filter(Boolean).join('/');
        return nameOf(id) + '：' + String(v).slice(0, 30);
      }).join('　');
      return '<div class="wecom-preview-row"><b>' + (i + 1) + '.</b> ' + esc(cells) + '</div>';
    }).join('');

    const html = modalHead('推送项目到企业微信 · 项目信息表',
      '共 ' + j.total + ' 个项目 · 本次只写 ' + records.length + ' 条') +
      '<div class="modal-body">' +
        '<div class="hint-bar" style="margin-top:0">' +
          '<b>' + addCount + '</b> 条新建、<b>' + updCount + '</b> 条更新已有行' +
          (sameCount ? '，<b>' + sameCount + '</b> 条没有变化已跳过' : '') +
          (updCount ? '（更新走原行，<b>不会产生重复行</b>）' : '') + '。</div>' +
        '<div class="hint-bar">写入顺序：按 <b>项目编号 → 项目名称</b> 排好再提交，新建的行按这个顺序追加到表尾；' +
          '已存在的行（更新）位置由企微保留，改内容不会挪位置。</div>' +
        (changedList
          ? '<div class="wecom-sync-pending"><div class="wecom-sync-pending-h is-info">本次要写的项目：</div>' + changedList +
            ((j.changed || []).length > TITLE_CAP
              ? '<div class="wecom-preview-row muted">… 还有 ' + ((j.changed || []).length - TITLE_CAP) + ' 个</div>' : '') +
            '</div>'
          : '') +
        sample +
        (records.length > 4 ? '<div class="wecom-preview-row muted">… 还有 ' + (records.length - 4) + ' 个</div>' : '') +
        (j.skipped && j.skipped.length
          ? '<div class="hint-bar" style="margin-top:10px">这些字段没写：' + esc(j.skipped.join('、')) + '（企微 Webhook 不支持，已跳过）</div>'
          : '') +
      '</div>' +
      modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
        (sameCount ? '<button type="button" class="btn btn-ghost" data-action="wecom-project-push-force">仍然全量推送</button>' : '') +
        '<button type="button" class="btn btn-primary" data-action="wecom-project-push-go">确认推送这 ' + records.length + ' 条</button>');
    openModal(html);
  } catch (e) { toast('预览失败：' + e.message, 'warn'); }
}
async function wecomProjectPushGo() {
  const meta = wecomProjectMeta;
  if (!meta || !meta.records || !meta.records.length) { toast('没有待推送的项目', 'warn'); return; }
  const btn = document.querySelector('[data-action="wecom-project-push-go"]');
  if (btn) { btn.disabled = true; btn.textContent = '正在推送…'; }
  try {
    const r = await fetch('/api/wecom/project/push', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: meta.records, projectIds: meta.projectIds || [] })
    });
    const j = await r.json();
    if (!r.ok) { toast(j.error || '推送失败', 'warn'); if (btn) { btn.disabled = false; btn.textContent = '确认推送'; } return; }
    const sameCount = meta.unchanged || 0;
    wecomProjectMeta = null;
    closeModal();
    await wecomReloadAfterPush();
    loadWecomCfg().then(() => render());
    toast('项目已同步到企业微信：新建 ' + (j.added || 0) + ' / 更新 ' + (j.updated || 0) +
      (sameCount ? ' / 未变 ' + sameCount + ' 条已跳过' : ''), '', 6000);
  } catch (e) {
    toast('推送失败：' + e.message, 'warn');
    if (btn) { btn.disabled = false; btn.textContent = '确认推送'; }
  }
}

