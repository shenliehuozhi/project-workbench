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
    const ticketsOf = p => (data.tickets || []).filter(t => t.projectId === p);
    const eventsOf = (type, id) => !id ? [] : (data.events || []).filter(e =>
      (e.subjectType === type && e.subjectId === id) ||
      (e.links || []).some(x => x.type === type && x.id === id)).sort((a, b) => b.at - a.at);
    const periodOf = p => L.planPeriod[p && p.period] ? p.period : 'allday';

    plansOf(pid).forEach(p => {
      items.push({
        at: dayStamp(p.date, 9) || Number(p.createdAt) || 0, kind: 'plan',
        title: '工作安排：' + p.title,
        sub: F.cn(p.date) + ' ' + L.planPeriod[periodOf(p)].label + ' · ' + (L.planStatus[p.status] || L.planStatus.todo).label +
          (p.completedAt ? ' · 完成于 ' + F.time(p.completedAt) : ''),
        refType: 'plan', refId: p.id
      });
    });
    logsOf(pid).forEach(l => {
      items.push({
        at: dayStamp(l.date, 10) || Number(l.createdAt) || 0, kind: 'log',
        title: '登记' + (L.logKind[l.kind] || L.logKind.issue).label + '：' + l.title,
        sub: (L.logStatus[l.status] || {}).label || '',
        refType: 'log', refId: l.id
      });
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
    (data.knowledge || []).filter(k => k.projectId === pid).forEach(k => {
      items.push({
        at: Number(k.updatedAt) || 0, kind: 'knowledge',
        title: '沉淀知识：' + k.title,
        sub: (L.knowledgeCat[k.category] || {}).label || '',
        refType: 'knowledge', refId: k.id
      });
    });
    ticketsOf(pid).forEach(t => {
      items.push({
        at: Number(t.openedAt) || 0, kind: 'ticket',
        title: '登记' + ((L.ticketType[t.type] || L.ticketType.fault).label) + '：' + t.title,
        sub: '#' + (t.no || '未编号') + ' · ' + (t.vendor || ''),
        refType: 'ticket', refId: t.id
      });
      (t.updates || []).forEach(u => {
        items.push({
          at: Number(u.at) || 0, kind: 'ticket',
          title: '支持单跟进：' + (tlClip(u.text, 42) || '追加跟进'),
          sub: (L.ticketStatus[u.status] || {}).label || '',
          refType: 'ticket', refId: t.id
        });
      });
    });
    eventsOf('project', pid).forEach(e => {
      items.push({ at: e.at, kind: 'event', title: e.text, sub: '关联变更', refType: '', refId: '' });
    });
    return Hub.mergeTimeline(items);
  }

  const TimelineLogic = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = TimelineLogic;
  if (typeof window !== 'undefined') window.TimelineLogic = TimelineLogic;
})();
