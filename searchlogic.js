/* ============================================================
 * 全局搜索匹配 · 纯逻辑
 * 输入规范化数据 + 关键词，输出按实体分桶的命中列表。
 * 标签表、格式化与跨实体取名全部由调用方注入（env），
 * 模块本身不碰 DOM、不读全局 DATA；Node 单测可直接 require。
 * ============================================================ */
(function () {
  'use strict';

  function hits(data, kw, env) {
    const q = String(kw || '').trim().toLowerCase();
    const out = { project: [], plan: [], issue: [], todo: [], memo: [], work: [], person: [], asset: [], account: [], batch: [], knowledge: [], attach: [], ticket: [], resource: [] };
    if (!q) return out;
    const has = t => String(t == null ? '' : t).toLowerCase().indexOf(q) >= 0;
    const L = env.labels, F = env.fmt;
    data.projects.forEach(p => {
      /* docPath 也进搜索：隔着几天回来只记得「那批东西放在哪个盘的项目目录里」是常事 */
      if (has(p.name) || has(p.code) || has(p.client.company) || has(p.client.contact) || has(p.manager) || has(p.docPath))
        out.project.push({ id: p.id, sub: [p.code, p.client.company].filter(Boolean).join(' · ') });
    });
    data.plans.forEach(p => {
      if (has(p.title) || has(p.staff) || has(p.note) || has(p.caseNote)) {
        const pr = env.find.projectById(p.projectId);
        out.plan.push({ id: p.id, sub: F.cn(p.date) + ' ' + L.planPeriod[env.periodOf(p)].label + ' · ' + (pr ? pr.name : '未关联项目') });
      }
    });
    data.logs.forEach(l => {
      if (!(has(l.title) || has(l.detail) || has(l.nextAction) || has(l.solution) || has(l.owner))) return;
      /* 小事是做完即记的流水，不是「问题」：单独成桶，否则搜出来挂在问题里，
         点开还带着「重新打开 / 追加跟进」这一套，语义就错了。 */
      const key = l.kind === 'todo' ? 'todo' : l.kind === 'note' ? 'memo' : l.kind === 'work' ? 'work' : 'issue';
      out[key].push({ id: l.id, sub: (L.logKind[l.kind] || {}).label + ' · ' + (L.logStatus[l.status] || {}).label + ' · ' + F.cn(l.date) });
    });
    data.people.forEach(x => {
      if (has(x.name) || has(x.code) || has(x.department) || has(x.role) || has(x.phone))
        out.person.push({ id: x.id, sub: [x.department, x.role].filter(Boolean).join(' · ') });
    });
    data.assets.forEach(a => {
      if (has(a.model) || has(a.sn) || has(a.hash) || has(a.assetNo) || has(a.location) || has(a.ip) || has(a.brand) ||
          has(a.swVersion) || has(a.sigVersion) || has(a.licType) || has(a.svcLevel) || has(env.text.lic(a)))
        out.asset.push({ id: a.id, sub: [a.sn, a.assetNo].filter(Boolean).join(' · ') });
    });
    data.accounts.forEach(c => {
      if (has(c.platform) || has(c.username) || has(c.role) || has(c.url))
        out.account.push({ id: c.id, sub: [c.accountType, c.username].filter(Boolean).join(' · ') });
    });
    (data.batches || []).forEach(b => {
      if (has(b.month) || has(b.managerName))
        out.batch.push({ id: b.id, sub: (b.planIds || []).length + ' 条 · ' + (L.batchStatus[b.status] || {}).label });
    });
    (data.knowledge || []).forEach(k => {
      if (has(k.title) || has(k.summary) || has(k.body) || has((k.tags || []).join(' ')))
        out.knowledge.push({ id: k.id, sub: (L.knowledgeCat[k.category] || {}).label + ' · ' + F.time(k.updatedAt).split(' ')[0] });
    });
    (data.attachments || []).forEach(x => {
      if (has(x.name) || has(x.note) || has((x.links || []).map(l => env.text.linkLabels(l.type, l.id)).join(' ')))
        out.attach.push({ id: x.id, sub: (L.attachKind[x.kind] || L.attachKind.other).label + ' · ' + F.bytes(x.size) });
    });
    (data.tickets || []).forEach(t => {
      const p = env.find.projectById(t.projectId), a = env.find.assetById(t.assetId);
      const upText = (t.updates || []).map(u => u.text).join(' ');
      if (has(t.no) || has(t.vendor) || has(t.contact) || has(t.chatName) || has(t.title) || has(t.detail) || has(t.resolution) || has(upText) ||
          has(p && p.name) || has(p && p.code) || has(a && a.sn) || has(a && a.model))
        out.ticket.push({ id: t.id, sub: (L.ticketStatus[t.status] || {}).label + ' · ' +
          (t.vendor ? t.vendor + ' · ' : '') + (p ? p.name : '未关联项目') });
    });
    /* 常用资源：地址、命令、账号说明都收在这里，找「那个系统地址」时应该搜得到 */
    (data.resources || []).forEach(r => {
      if (!r) return;
      if (has(r.title) || has(r.url) || has(r.body) || has(r.note) || has(r.group))
        out.resource.push({ id: r.id, sub: [r.group, ((L.resKind || {})[r.kind] || {}).label].filter(Boolean).join(' · ') });
    });
    return out;
  }

  const SearchLogic = { hits };
  if (typeof module !== 'undefined' && module.exports) module.exports = SearchLogic;
  if (typeof window !== 'undefined') window.SearchLogic = SearchLogic;
})();
