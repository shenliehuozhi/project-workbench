/* ============================================================
 * 项目关联中枢 · 纯逻辑（附件分类 / 时间线聚合 / 知识沉淀）
 * 只做数据变换，不碰 DOM 和存储；Node 单测可直接 require。
 * ============================================================ */
(function () {
  'use strict';

  const ATTACH_KIND = {
    image: { label: '图片' },
    pdf: { label: 'PDF' },
    doc: { label: '文档' },
    sheet: { label: '表格' },
    archive: { label: '压缩包' },
    config: { label: '配置 / 文本' },
    other: { label: '文件' }
  };

  /* 交付物类型按扩展名 / MIME 判断：图片、PDF、Office、压缩包、配置文本，
     其余归「文件」。只影响展示与图标，不拦截上传。 */
  function attachKindOf(name, mime) {
    const n = String(name || '').toLowerCase();
    const t = String(mime || '').toLowerCase();
    if (/^image\//.test(t) || /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/.test(n)) return 'image';
    if (t === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
    if (/\.(doc|docx|ppt|pptx|rtf|odt)$/.test(n) || /word|presentation/.test(t)) return 'doc';
    if (/\.(xls|xlsx|csv|ods)$/.test(n) || /spreadsheet|excel/.test(t)) return 'sheet';
    if (/\.(zip|rar|7z|tar|gz|tgz)$/.test(n) || /zip|compressed/.test(t)) return 'archive';
    if (/\.(txt|log|conf|cfg|xml|json|ya?ml|ini|bak|lic|license|md)$/.test(n) || /^text\//.test(t)) return 'config';
    return 'other';
  }
  const attachKindLabel = kind => (ATTACH_KIND[kind] || ATTACH_KIND.other).label;

  /* 时间线条目统一形状：
     { at: 毫秒时间戳, kind: plan|log|asset|license|attach|knowledge, title, sub, refType, refId }
     合并后按时间倒序；时间相同的按 kind 固定顺序，保证渲染稳定。 */
  const TIMELINE_ORDER = { attach: 0, knowledge: 1, license: 2, asset: 3, log: 4, work: 4.5, ticket: 5, plan: 6 };
  function mergeTimeline(items) {
    return (items || []).filter(x => x && Number(x.at) > 0).slice().sort((a, b) =>
      (b.at - a.at) || ((TIMELINE_ORDER[a.kind] || 9) - (TIMELINE_ORDER[b.kind] || 9)));
  }
  function filterTimeline(items, kind) {
    /* 「全部」默认不含关联变更：变更文本常是一整段工作安排，会把安排/问题淹掉。
       全量走 allFull（「全部（含关联变更）」），单独看变更走 event。 */
    if (!kind || kind === 'all') return (items || []).filter(x => x && x.kind !== 'event');
    if (kind === 'allFull') return (items || []).slice();
    return (items || []).filter(x => x && x.kind === kind);
  }
  /* 按自然日分组：时间线一长就要有日期锚点，不能只靠一串时间戳 */
  function groupTimeline(items) {
    const out = [];
    const map = {};
    (items || []).forEach(it => {
      const d = new Date(it.at);
      if (isNaN(d.getTime())) return;
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (!map[key]) { map[key] = { date: key, items: [] }; out.push(map[key]); }
      map[key].items.push(it);
    });
    return out;
  }

  const KNOWLEDGE_CAT = {
    case: '故障案例',
    scheme: '方案设计',
    ops: '运维手册',
    product: '产品资料',
    lesson: '经验复盘'
  };

  /* 问题 → 知识草稿：现象取问题描述，过程取全部跟进流水，结论优先用最终解决方式。
     只在内存里生成，保存前用户还能改。 */
  function knowledgeDraftFromLog(log, ctx) {
    ctx = ctx || {};
    const l = log || {};
    const ups = Array.isArray(l.updates) ? l.updates : [];
    const title = String(l.title || '').trim() || '未命名问题';
    const parts = [];
    if (String(l.detail || '').trim()) parts.push('## 现象\n' + String(l.detail).trim());
    if (ups.length) {
      const rows = ups.map((u, i) => {
        const text = String((u && u.text) || '').trim();
        const next = String((u && u.next) || '').trim();
        return (i + 1) + '. ' + text + (next ? '\n   下一步：' + next : '');
      }).filter(x => x.replace(/^\d+\.\s*$/, '').trim());
      if (rows.length) parts.push('## 排查过程\n' + rows.join('\n'));
    }
    const resolved = ups.slice().reverse().find(u => u && u.status === 'resolved' && String(u.text || '').trim());
    const conclusion = String(l.solution || '').trim() || (resolved ? String(resolved.text).trim() : '');
    if (conclusion) parts.push('## 根因与处理\n' + conclusion);
    const summary = String(l.detail || conclusion || title).replace(/\s+/g, ' ').trim().slice(0, 120);
    return {
      title,
      category: 'case',
      tags: [],
      summary,
      body: parts.join('\n\n'),
      projectId: l.projectId || ctx.projectId || '',
      /* 问题可以涉及多台设备：知识表单收 assetIds；assetId 留第一台兼容旧读取点 */
      assetId: l.assetId || ctx.assetId || '',
      assetIds: (Array.isArray(l.assetIds) && l.assetIds.length ? l.assetIds
        : (l.assetId ? [l.assetId] : (ctx.assetId ? [ctx.assetId] : []))),
      logId: l.id || '',
      source: 'issue'
    };
  }

  function knowledgeMatch(k, kw) {
    const q = String(kw || '').trim().toLowerCase();
    if (!q) return true;
    const text = [
      k && k.title, k && k.summary, k && k.body,
      Array.isArray(k && k.tags) ? k.tags.join(' ') : ''
    ].filter(Boolean).join(' ').toLowerCase();
    return text.indexOf(q) >= 0;
  }

  const HubLogic = {
    ATTACH_KIND, attachKindOf, attachKindLabel,
    TIMELINE_ORDER, mergeTimeline, filterTimeline, groupTimeline,
    KNOWLEDGE_CAT, knowledgeDraftFromLog, knowledgeMatch
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = HubLogic;
  if (typeof window !== 'undefined') window.HubLogic = HubLogic;
})();
