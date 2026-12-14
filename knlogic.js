/* ============================================================
 * 知识库治理 · 纯逻辑（回收站 / 版本 / 筛选分页）
 * 只做数据变换，不碰 DOM 和存储；Node 单测可直接 require。
 *
 * 三条规则集中在这里，避免散落在页面代码里各写一份：
 *   1. 删除是软删除：打 trashAt 时间戳，30 天内可还原，过期由 purgeTrash 清掉。
 *   2. 每次实质修改前留一版快照，每条知识最多留 20 版，全局最多 4000 条。
 *   3. 列表筛选同时认「是否回收站」「分类」「关键字」，并给出分页切片。
 * ============================================================ */
(function () {
  'use strict';

  const KN_REV_LIMIT = 20;
  const KN_REV_TOTAL = 1200;   // 全局上限（每条知识另受 KN_REV_LIMIT 约束），避免修订把整库撑大
  const KN_TRASH_DAYS = 30;
  const DAY = 24 * 60 * 60 * 1000;

  const isTrashed = k => Number(k && k.trashAt) > 0;

  /* 回收站里还剩几天：向上取整，最后一天显示 1，过期显示 0 */
  function trashDaysLeft(k, now) {
    if (!isTrashed(k)) return 0;
    const end = Number(k.trashAt) + KN_TRASH_DAYS * DAY;
    return Math.max(0, Math.ceil((end - (now || Date.now())) / DAY));
  }

  /* 交给 HubLogic 的关键字匹配（标题 / 摘要 / 正文 / 标签），保持和原来同一口径 */
  function matcher() {
    if (typeof HubLogic !== 'undefined' && HubLogic && HubLogic.knowledgeMatch) return HubLogic.knowledgeMatch;
    if (typeof require === 'function') {
      try { return require('./hublogic.js').knowledgeMatch; } catch (e) { /* 浏览器里不会走到 */ }
    }
    return () => true;
  }

  /* 列表筛选：wantTrash 决定看回收站还是正常条目，两者互斥 */
  function filterEntries(list, opt) {
    const o = opt || {};
    const cat = o.cat || 'all';
    const kw = String(o.keyword || '');
    const wantTrash = !!o.trash;
    const match = matcher();
    return (list || []).filter(k => {
      if (!k) return false;
      if (isTrashed(k) !== wantTrash) return false;
      if (cat !== 'all' && k.category !== cat) return false;
      return match(k, kw);
    });
  }

  /* 分页：只切前 shown 条，剩下的交给「再显示」按钮 */
  function pageOf(list, shown) {
    const all = list || [];
    const n = Math.max(1, Number(shown) || 60);
    return { items: all.slice(0, n), rest: Math.max(0, all.length - n), total: all.length };
  }

  /* 版本快照：只留可还原的字段，关联 id 也一起存，回滚不会把挂靠关系弄丢 */
  function snapshotOf(k, at, id) {
    return {
      id: id || ('r' + String(at || Date.now())),
      knowledgeId: k.id,
      at: Number(at) || Date.now(),
      title: k.title || '',
      category: k.category || 'case',
      tags: Array.isArray(k.tags) ? k.tags.slice() : [],
      summary: k.summary || '',
      body: k.body || '',
      projectId: k.projectId || '',
      assetIds: Array.isArray(k.assetIds) ? k.assetIds.slice() : [],
      planIds: Array.isArray(k.planIds) ? k.planIds.slice() : [],
      logId: k.logId || '',
      source: k.source === 'issue' ? 'issue' : 'manual'
    };
  }

  /* 追加一版并裁剪：每条知识留最近 limit 版，全局留 totalLimit 条（丢最旧的）。
     入参可以是知识条目本身，也可以已经是一份快照（带 knowledgeId）——
     后者用于「保存前先取好上一版」，避免字段被覆盖后才补历史。 */
  function pushRevision(list, k, opt) {
    const o = opt || {};
    const all = (list || []).slice();
    if (!k) return all;
    if (!k.id && !k.knowledgeId) return all;
    const snap = k.knowledgeId
      ? Object.assign({}, k, { id: o.id || k.id || ('r' + (o.at || Date.now())) })
      : snapshotOf(k, o.at, o.id);
    if (!snap.knowledgeId) return all;
    all.push(snap);
    const limit = Math.max(1, Number(o.limit) || KN_REV_LIMIT);
    const mine = all.filter(r => r.knowledgeId === snap.knowledgeId)
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    const drop = new Set(mine.slice(limit).map(r => r.id));
    let out = all.filter(r => !drop.has(r.id));
    const totalLimit = Math.max(limit, Number(o.totalLimit) || KN_REV_TOTAL);
    if (out.length > totalLimit) {
      const oldest = out.slice().sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0))
        .slice(0, out.length - totalLimit).map(r => r.id);
      const cut = new Set(oldest);
      out = out.filter(r => !cut.has(r.id));
    }
    return out;
  }

  /* 某条知识的历史：新的在前 */
  function revisionsOf(list, id) {
    return (list || []).filter(r => r && r.knowledgeId === id)
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  }

  /* 过期清理：返回要留下的内容与删掉的条数；只动超过 30 天的，不碰其余 */
  function purgeTrash(list, now, days) {
    const span = (Number(days) || KN_TRASH_DAYS) * DAY;
    const t = now || Date.now();
    const keep = [], removed = [];
    (list || []).forEach(k => {
      if (!k) return;
      if (isTrashed(k) && t - Number(k.trashAt) > span) removed.push(k);
      else keep.push(k);
    });
    return { keep, removed };
  }

  /* 彻底删除后把它的历史一起带走，避免孤儿修订越积越多 */
  function pruneRevisions(list, aliveIds) {
    const alive = aliveIds instanceof Set ? aliveIds : new Set(aliveIds || []);
    return (list || []).filter(r => r && alive.has(r.knowledgeId));
  }

  /* 判断「这次保存到底改了什么」：没变就不该占一版历史 */
  const REV_FIELDS = ['title', 'category', 'summary', 'body', 'projectId', 'logId'];
  function changed(a, b) {
    if (!a || !b) return true;
    for (const f of REV_FIELDS) if (String(a[f] || '') !== String(b[f] || '')) return true;
    const same = (x, y) => (x || []).join('\u0001') === (y || []).join('\u0001');
    return !(same(a.tags, b.tags) && same(a.assetIds, b.assetIds) && same(a.planIds, b.planIds));
  }

  const KnLogic = {
    KN_REV_LIMIT, KN_REV_TOTAL, KN_TRASH_DAYS,
    isTrashed, trashDaysLeft, filterEntries, pageOf,
    snapshotOf, pushRevision, revisionsOf, purgeTrash, pruneRevisions, changed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = KnLogic;
  if (typeof window !== 'undefined') window.KnLogic = KnLogic;
})();
