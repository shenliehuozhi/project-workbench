/* ============================================================
 * 全局搜索匹配 · 纯逻辑
 * 输入规范化数据 + 关键词，输出按实体分桶的命中列表。
 * 标签表、格式化与跨实体取名全部由调用方注入（env），
 * 模块本身不碰 DOM、不读全局 DATA；Node 单测可直接 require。
 * ============================================================ */
(function () {
  'use strict';

  /* 每条命中带一组「字段: 值」，给全局搜索与项目资产弹窗共用。
     只放可安全展示的业务字段；账号凭据绝不进这里（掩码/加密交给 UI 层）。 */
  /* 拼音检索：浏览器里用全局 Pinyin（pinyin.js 要先加载），Node 单测里 require。
     全局搜索里打「xzj」「xuzijun」也能找到「徐子君」，和表单里的选人搜索一致。 */
  const PY = (typeof Pinyin !== 'undefined' && Pinyin) ? Pinyin
    : (typeof require === 'function'
      ? (function () { try { return require('./pinyin.js'); } catch (e) { return null; } })()
      : null);
  const D = (k, v) => ({ k: k, v: v == null ? '' : String(v) });
  const label = (map, key) => ((map || {})[key] || {}).label || key || '';
  const short = v => String(v == null ? '' : v).replace(/\s+/g, ' ').slice(0, 90);
  /* 搜索结果里把 Markdown 压平：截图地址、引用符号、加粗标记都是噪音，
     一行里只留读得懂的字（匹配仍用原始文本，不受影响）。 */
  const plain = v => String(v == null ? '' : v)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  /* 总结 / 现场情况动辄几行，90 字常把关键词截在省略号后面；
     这类「命中原因」字段给到 220 字，命中才看得见上下文。 */
  const long = v => plain(v).slice(0, 220);
  /* 项目一律写成「名称 · 编号」：搜索里只给名称，同名 / 近似项目分不清；
     编号同时进 detail.v，按编号搜时高亮才落在这一行上。 */
  const projLabel = pr => pr ? [pr.name, pr.code].filter(Boolean).join(' · ') : '';
  function detailOf(kind, item, env) {
    const L = env.labels;
    if (kind === 'asset') {
      const pr = env.find.projectById(item.projectId);
      return [D('序列号 SN', item.sn), D('硬件 HASH', item.hash),
        D('型号 / 类别', [item.model, item.category, item.brand].filter(Boolean).join(' · ')),
        D('CPU / 处理器', item.cpu), D('关联项目', projLabel(pr)), D('位置 / IP', [item.location, item.ip].filter(Boolean).join(' · ')),
        D('实施阶段', label(L.assetStage, item.stage)), D('维保到期', item.warrantyEnd)];
    }
    if (kind === 'account') {
      const pr = env.find.projectById(item.projectId), dev = env.find.assetById(item.assetId);
      return [D('平台 / 系统', item.platform), D('账号', item.username), D('类型', item.accountType),
        D('关联项目', projLabel(pr)), D('关联设备', dev ? (dev.sn || dev.model) : ''),
        D('权限', item.role), D('状态', label(L.accountStatus, item.status)),
        D('有效期', item.expireDate), D('登录地址', item.url)];
    }
    return [];
  }

  function hits(data, kw, env) {
    const q = String(kw || '').trim().toLowerCase();
    const out = { project: [], plan: [], issue: [], todo: [], memo: [], work: [], person: [], asset: [], account: [], batch: [], knowledge: [], attach: [], ticket: [], resource: [] };
    if (!q) return out;
    const has = t => {
      const s = String(t == null ? '' : t).toLowerCase();
      if (s.indexOf(q) >= 0) return true;
      return PY ? PY.index(s).indexOf(q) >= 0 : false;
    };
    const L = env.labels, F = env.fmt;
    data.projects.forEach(p => {
      /* docPath 也进搜索：隔着几天回来只记得「那批东西放在哪个盘的项目目录里」是常事 */
      if (has(p.name) || has(p.code) || has(p.client.company) || has(p.client.contact) || has(p.manager) || has(p.docPath))
        out.project.push({ id: p.id, sub: [p.code, p.client.company].filter(Boolean).join(' · '),
          detail: [D('客户', p.client.company), D('编号', p.code), D('项目经理', p.manager || p.managerName), D('目录', p.docPath)] });
    });
    data.plans.forEach(p => {
      /* 工作总结就是「CASE / 现场情况」：新数据在 caseNote，老数据只有 feedback.note。
         以前命中后只显示「备注」（备注有值时还会把总结顶掉），搜到也看不出为什么命中，
         所以这里把总结单独列为一行、并加大截断长度，按现场情况里的那句话能直接搜。 */
      const fb = p.feedback || {};
      const summary = String(p.caseNote || fb.note || p.resultNote || '');
      const leftover = String(p.leftover || '');
      if (has(p.title) || has(p.staff) || has(p.note) || has(summary) || has(leftover)) {
        const pr = env.find.projectById(p.projectId);
        out.plan.push({ id: p.id, sub: F.cn(p.date) + ' ' + L.planPeriod[env.periodOf(p)].label + ' · ' + (pr ? pr.name : '未关联项目'),
          detail: [D('日期时段', F.cn(p.date) + ' ' + L.planPeriod[env.periodOf(p)].label), D('项目', projLabel(pr)),
            D('实施', p.staff), D('工作内容', short(p.title)),
            D('工作总结 / 现场情况', long(summary)), D('遗留问题', long(leftover)), D('备注', long(p.note))] });
      }
    });
    data.logs.forEach(l => {
      /* 涉及设备改成多台后，按 SN / 型号搜也要能把问题 / 待办捞出来 */
      const devIds = (Array.isArray(l.assetIds) && l.assetIds.length ? l.assetIds : (l.assetId ? [l.assetId] : []));
      const devs = devIds.map(id => env.find.assetById(id)).filter(Boolean);
      const devText = devs.map(a => [a.sn, a.model].filter(Boolean).join(' ')).join(' ');
      if (!(has(l.title) || has(l.detail) || has(l.nextAction) || has(l.solution) || has(l.owner) || has(devText))) return;
      /* 小事是做完即记的流水，不是「问题」：单独成桶，否则搜出来挂在问题里，
         点开还带着「重新打开 / 追加跟进」这一套，语义就错了。 */
      const key = l.kind === 'todo' ? 'todo' : l.kind === 'note' ? 'memo' : l.kind === 'work' ? 'work' : 'issue';
      out[key].push({ id: l.id, sub: (L.logKind[l.kind] || {}).label + ' · ' + (L.logStatus[l.status] || {}).label + ' · ' + F.cn(l.date),
        detail: [D('日期', F.cn(l.date)), D('类型', label(L.logKind, l.kind)), D('状态', label(L.logStatus, l.status)),
          D('负责人', l.owner), D('内容', short(l.title)), D('下一步', short(l.nextAction)),
          D('涉及设备', devs.map(a => a.sn || a.model).join(' · ')), D('结论', short(l.solution))] });
    });
    data.people.forEach(x => {
      if (has(x.name) || has(x.code) || has(x.department) || has(x.role) || has(x.phone))
        out.person.push({ id: x.id, sub: [x.department, x.role].filter(Boolean).join(' · '),
          detail: [D('工号', x.code), D('部门', x.department), D('岗位', x.role), D('电话', x.phone), D('邮箱', x.email)] });
    });
    data.assets.forEach(a => {
      if (has(a.model) || has(a.cpu) || has(a.sn) || has(a.hash) || has(a.assetNo) || has(a.location) || has(a.ip) || has(a.brand) ||
          has(a.swVersion) || has(a.sigVersion) || has(a.licType) || has(a.svcLevel) || has(env.text.lic(a))) {
        out.asset.push({ id: a.id, sub: [a.sn, a.assetNo].filter(Boolean).join(' · '),
          detail: detailOf('asset', a, env) });
      }
    });
    data.accounts.forEach(c => {
      if (has(c.platform) || has(c.username) || has(c.role) || has(c.url)) {
        out.account.push({ id: c.id, sub: [c.accountType, c.username].filter(Boolean).join(' · '),
          detail: detailOf('account', c, env) });
      }
    });
    (data.batches || []).forEach(b => {
      if (has(b.month) || has(b.managerName))
        out.batch.push({ id: b.id, sub: (b.planIds || []).length + ' 条 · ' + (L.batchStatus[b.status] || {}).label,
          detail: [D('月份', b.month), D('项目经理', b.managerName), D('安排数', (b.planIds || []).length),
            D('状态', label(L.batchStatus, b.status))] });
    });
    (data.knowledge || []).forEach(k => {
      /* 回收站里的条目不参与全局搜索：它已经「删了」，搜出来只会让人以为还在用 */
      if (Number(k.trashAt) > 0) return;
      /* 涉及设备改成多台后，按 SN / 型号搜也要能把知识捞出来 */
      const devs = (Array.isArray(k.assetIds) && k.assetIds.length ? k.assetIds : (k.assetId ? [k.assetId] : []))
        .map(id => env.find.assetById(id)).filter(Boolean);
      if (has(k.title) || has(k.summary) || has(k.body) || has((k.tags || []).join(' ')) ||
          devs.some(a => has(a.sn) || has(a.model)))
        out.knowledge.push({ id: k.id, sub: (L.knowledgeCat[k.category] || {}).label + ' · ' + F.time(k.updatedAt).split(' ')[0],
          detail: [D('分类', label(L.knowledgeCat, k.category)), D('更新', F.time(k.updatedAt)),
            D('涉及设备', devs.map(a => a.sn || a.model).join(' · ')),
            D('摘要', short(k.summary)), D('标签', (k.tags || []).join(' · '))] });
    });
    (data.attachments || []).forEach(x => {
      if (has(x.name) || has(x.note) || has((x.links || []).map(l => env.text.linkLabels(l.type, l.id)).join(' ')))
        out.attach.push({ id: x.id, sub: (L.attachKind[x.kind] || L.attachKind.other).label + ' · ' + F.bytes(x.size),
          detail: [D('类型', label(L.attachKind, x.kind || 'other')), D('大小', F.bytes(x.size)), D('说明', short(x.note))] });
    });
    /* 外部支持单已并入问题：带 ticket 的 log 同时进 issue 桶与 ticket 桶，
       按工单号 / 厂商 / 群聊名也能找到，点开仍是同一条问题的详情。 */
    (data.logs || []).filter(l => l && l.ticket).forEach(l => {
      const t = l.ticket;
      const p = env.find.projectById(l.projectId), a = env.find.assetById(l.assetId);
      const upText = (l.updates || []).map(u => u.text).join(' ');
      if (has(t.no) || has(t.vendor) || has(t.contact) || has(t.chatName) || has(l.title) || has(l.detail) || has(l.solution) || has(upText) ||
          has(p && p.name) || has(p && p.code) || has(a && a.sn) || has(a && a.model))
        out.ticket.push({ id: l.id, sub: (L.logStatus[l.status] || {}).label + ' · ' +
          (t.vendor ? t.vendor + ' · ' : '') + (p ? p.name : '未关联项目'),
          detail: [D('工单号', t.no), D('厂商', t.vendor), D('项目', p ? p.name : ''),
            D('关联设备', a ? (a.sn || a.model) : ''), D('联系人', t.contact), D('状态', label(L.logStatus, l.status)),
            D('标题', short(l.title))] });
    });
    /* 常用资源：地址、命令、账号说明都收在这里，找「那个系统地址」时应该搜得到 */
    (data.resources || []).forEach(r => {
      if (!r) return;
      if (has(r.title) || has(r.url) || has(r.body) || has(r.note) || has(r.group))
        out.resource.push({ id: r.id, sub: [r.group, ((L.resKind || {})[r.kind] || {}).label].filter(Boolean).join(' · '),
          detail: [D('分组', r.group), D('类型', label(L.resKind, r.kind)), D('地址', r.url),
            D('说明', short(r.body || r.note))] });
    });
    return out;
  }

  const SearchLogic = { hits, detailOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = SearchLogic;
  if (typeof window !== 'undefined') window.SearchLogic = SearchLogic;
})();
