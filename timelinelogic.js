/* ============================================================
 * 项目时间线聚合 · 纯逻辑
 * 把安排、问题跟进、设备履历、授权、交付物、知识、外部支持单、
 * 关联动态合成一条时间轴。只做聚合与排序，数据仍留在各自实体上。
 * 标签表与格式化由调用方注入（env），不碰 DOM、不读全局 DATA。
 * ============================================================ */
(function () {
  'use strict';

  const Hub = (typeof module !== 'undefined' && module.exports)
    ? require('./hublogic.js')
    : window.HubLogic;

  const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const dayStamp = (key, hour) => key ? fromKey(key).getTime() + (hour || 9) * 3600000 : 0;
  const tlClip = (s, n) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  };
  /* 安排的「工作总结 / 现场情况」是 Markdown（截图、引用块、列表、加粗都用得上）。
     时间线条目只留一行纯文本：图片与链接地址整段去掉，只保留读得懂的字。 */
  const plainNote = s => String(s || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  function build(data, pid, env) {
    if (!pid) return [];
    const L = env.labels, F = env.fmt;
    const items = [];
    const plansOf = p => data.plans.filter(x => x.projectId === p).sort((a, b) => a.date.localeCompare(b.date));
    const logsOf = p => data.logs.filter(x => x.projectId === p).sort((a, b) => b.date.localeCompare(a.date));
    const updatesOf = l => l.updates || [];
    const assetsOf = p => data.assets.filter(x => x.projectId === p);
    const licList = a => Array.isArray(a && a.licenses) ? a.licenses : [];
    const attachmentsOf = (type, id) => !id ? [] : (data.attachments || []).filter(a =>
      (a.links || []).some(x => x.type === type && x.id === id)
    ).sort((a, b) => (Number(b.uploadedAt) || 0) - (Number(a.uploadedAt) || 0));
    /* 外部支持单已并入问题：带 ticket 的 log 仍占独立的时间线类型（可按「外部支持单」筛选），
       但载体只有一条问题，refType 指回 log，点开是同一条记录。 */
    const ticketsOf = p => (data.logs || []).filter(l => l && l.ticket && l.projectId === p);
    /* 关联变更仍作为一类条目保留（标签与筛选都在），但默认「全部」不含它：
       一条变更会带出一整段工作安排文本，容易把真正要盯的安排/问题淹掉。
       想看全量走「全部（含关联变更）」或单独的「关联变更」筛选。 */
    const eventsOf = (type, id) => !id ? [] : (data.events || []).filter(e =>
      (e.subjectType === type && e.subjectId === id) ||
      (e.links || []).some(x => x.type === type && x.id === id)).sort((a, b) => b.at - a.at);
    const periodOf = p => L.planPeriod[p && p.period] ? p.period : 'allday';

    plansOf(pid).forEach(p => {
      /* 时间线以前只给「标题 + 日期」，翻项目时看不出这条活最后干出了什么结果。
         把工作总结（CASE / 现场情况）一并带上，和问题、知识的条目一样能直接读到产出。
         老数据可能只填了 feedback.note，取第一次非空的那份。 */
      const summary = plainNote(p.caseNote || (p.feedback && p.feedback.note) || p.resultNote || '');
      items.push({
        at: dayStamp(p.date, 9) || Number(p.createdAt) || 0, kind: 'plan',
        title: '工作安排：' + p.title,
        sub: F.cn(p.date) + ' ' + L.planPeriod[periodOf(p)].label + ' · ' + (L.planStatus[p.status] || L.planStatus.todo).label +
          (p.completedAt ? ' · 完成于 ' + F.time(p.completedAt) : ''),
        note: summary ? tlClip(summary, 180) : '',
        refType: 'plan', refId: p.id
      });
    });
    logsOf(pid).forEach(l => {
      /* 外部支持单在时间线里只以 ticket 类型出现（见 ticketsOf），
         这里跳过，免得同一条问题既渲染成「登记问题」又渲染成「登记报修」 */
      if (l.ticket) return;
      /* 小事是做完即记的流水，不是待处理的问题：单独占一个时间线类型，
         既跟着项目走，又不会混进「问题 / 待办」里被当成还要推进的事。 */
      const isWork = l.kind === 'work';
      items.push({
        at: dayStamp(l.date, isWork ? 11 : 10) || Number(l.createdAt) || 0,
        kind: isWork ? 'work' : 'log',
        title: isWork ? '小事：' + l.title
          : '登记' + (L.logKind[l.kind] || L.logKind.issue).label + '：' + l.title,
        sub: isWork ? (tlClip(l.detail, 42) || (L.logStatus[l.status] || {}).label || '')
          : (L.logStatus[l.status] || {}).label || '',
        refType: 'log', refId: l.id
      });
      if (isWork) return;
      updatesOf(l).forEach(u => {
        items.push({
          at: Number(u.at) || dayStamp(u.date, 10), kind: 'log',
          title: '跟进：' + (tlClip(u.text, 42) || '追加跟进'),
          sub: (L.logStatus[u.status] || {}).label || '',
          refType: 'log', refId: l.id
        });
      });
    });
    assetsOf(pid).forEach(a => {
      (a.stageLog || []).forEach(x => {
        items.push({
          at: dayStamp(x.date, 12) || Number(x.at) || 0, kind: 'asset',
          title: '设备阶段：' + ((L.assetStage[x.from] || {}).label || x.from || '—') + ' → ' +
            ((L.assetStage[x.to] || {}).label || x.to),
          sub: a.sn || a.model || '',
          refType: 'asset', refId: a.id
        });
      });
      licList(a).forEach(x => {
        items.push({
          at: Number(x.uploadedAt) || 0, kind: 'license',
          title: '上传 License：' + x.name,
          sub: (a.sn || a.model || '') + (x.expireAt ? ' · 至 ' + x.expireAt : ''),
          refType: 'asset', refId: a.id
        });
      });
    });
    attachmentsOf('project', pid).forEach(x => {
      items.push({
        at: Number(x.uploadedAt) || 0, kind: 'attach',
        title: '上传交付物：' + x.name,
        sub: ((L.attachKind[x.kind] || L.attachKind.other).label) + ' · ' + F.bytes(x.size),
        refType: 'attach', refId: x.id
      });
    });
    (data.knowledge || []).filter(k => k.projectId === pid && !(Number(k.trashAt) > 0)).forEach(k => {
      items.push({
        at: Number(k.updatedAt) || 0, kind: 'knowledge',
        title: '沉淀知识：' + k.title,
        sub: (L.knowledgeCat[k.category] || {}).label || '',
        refType: 'knowledge', refId: k.id
      });
    });
    ticketsOf(pid).forEach(l => {
      const tk = l.ticket || {};
      /* 工单号前置：外部支持单是按工单号认单的，放在标题末尾的灰色小字里，
         跟进文本一长就把它淹掉。登记与跟进都带上，筛「外部支持单」时每条都能认出是哪张单。 */
      const no = '#' + (tk.no || '未编号') + ' · ';
      items.push({
        at: Number(tk.openedAt) || dayStamp(l.date, 10) || Number(l.createdAt) || 0,
        kind: 'ticket',
        title: no + '登记' + ((L.ticketType[tk.type] || L.ticketType.fault).label) + '：' + l.title,
        sub: tk.vendor || '',
        refType: 'log', refId: l.id
      });
      /* 跟进流水就这一份（存在问题的 updates 上），上面 logsOf 已跳过带 ticket 的 log，
         所以在这里按 ticket 类型补出，保证「按外部支持单筛选」能看到完整时间线。 */
      updatesOf(l).forEach(u => {
        items.push({
          at: Number(u.at) || dayStamp(u.date, 10), kind: 'ticket',
          title: no + '支持单跟进：' + (tlClip(u.text, 42) || '追加跟进'),
          sub: (L.logStatus[u.status] || L.ticketStatus[u.status] || {}).label || '',
          refType: 'log', refId: l.id
        });
      });
    });
    eventsOf('project', pid).forEach(e => {
      items.push({ at: e.at, kind: 'event', title: e.text, sub: '关联变更', refType: '', refId: '' });
    });
    return Hub.mergeTimeline(items);
  }

  /* 项目页预览：按「自然日」取最近 days 天，而不是硬截前 N 条。
   * 安排的锚点时间固定是当天 09:00，同一天的状态变更/关联变更却发生在 21:00 之后；
   * 直接 slice(0,N) 会整天看不到安排（11/20 的两条就排在第 23/24 位）。
   * 这里保留最近 days 个有记录的日期的全部条目，同一天不再被拆散。 */
  function previewByDays(items, days) {
    const kept = [];
    let lastDay = '', seen = 0;
    for (const it of (items || [])) {
      const d = new Date(it.at);
      const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
      if (!lastDay) lastDay = key;
      if (key !== lastDay) {
        if (++seen >= days) break;
        lastDay = key;
      }
      kept.push(it);
    }
    return kept;
  }

  const TimelineLogic = { build, previewByDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = TimelineLogic;
  if (typeof window !== 'undefined') window.TimelineLogic = TimelineLogic;
})();
