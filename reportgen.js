/* ============================================================
 * 报告模板 · 工单 / 割接 / 验收
 *
 * 纯函数：输入普通对象，输出 Markdown 字符串，不碰 DOM。
 * 状态名、阶段名等业务字典由调用方转成 label 再传进来，
 * 模块里不再维护第二份字典，避免两处文案对不上。
 * 上层拿到字符串后负责展示、复制、下载。
 * ============================================================ */
const ReportGen = (function () {
  const TYPES = {
    workorder: '工单报告',
    cutover: '割接报告',
    acceptance: '验收报告'
  };

  const pad = n => (n < 10 ? '0' : '') + n;
  function fmtDate(at) {
    const d = new Date(at);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtDateTime(at) {
    const d = new Date(at);
    return fmtDate(at) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const text = v => String(v == null ? '' : v).trim();
  /* 表格单元格：竖线会破坏 Markdown 表结构，换行转 <br> */
  function cell(v) {
    const s = text(v);
    return (s ? s.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|') : '—');
  }
  function table(heads, rows) {
    return '| ' + heads.map(cell).join(' | ') + ' |\n' +
      '| ' + heads.map(() => '---').join(' | ') + ' |\n' +
      (rows.length ? rows.map(r => '| ' + r.map(cell).join(' | ') + ' |').join('\n') : '| ' + heads.map(() => '—').join(' | ') + ' |');
  }
  function bullets(items) {
    const list = items.map(text).filter(Boolean);
    return list.length ? list.map(x => '- ' + x).join('\n') : '- （无）';
  }
  function head(title, bulletsOrLines, now) {
    return '# ' + title + '\n\n' + bullets(bulletsOrLines) + '\n\n' +
      '> 生成时间：' + fmtDateTime(now == null ? Date.now() : now) + ' · 项目工作台\n';
  }
  function projectLines(p) {
    if (!p) return ['所属项目：未关联'];
    return [
      p.name ? '所属项目：' + p.name + (p.code ? '（' + p.code + '）' : '') : '',
      p.client ? '客户单位：' + p.client : '',
      p.manager ? '项目经理：' + p.manager + (p.managerPhone ? ' / ' + p.managerPhone : '') : ''
    ];
  }
  function nowOf(ctx) { return ctx && ctx.now != null ? ctx.now : Date.now(); }

  /* ---------- 工单报告：一次问题的完整处理留痕 ---------- */
  function buildWorkOrder(ctx) {
    ctx = ctx || {};
    const l = ctx.issue || {};
    const a = ctx.asset || null;
    const assets = (Array.isArray(ctx.assets) && ctx.assets.length) ? ctx.assets : (a ? [a] : []);
    const ups = Array.isArray(l.updates) ? l.updates : [];
    const lines = [].concat(projectLines(ctx.project), [
      '记录类型：' + text(l.kindLabel || '问题'),
      '登记日期：' + text(l.date || ''),
      '当前状态：' + text(l.statusLabel || ''),
      '责任人：' + text(l.ownerLabel || '未指派'),
      assets.length ? '关联设备：' + assets.map(x => [x.sn, x.model].map(text).filter(Boolean).join(' / ')).filter(Boolean).join('、') : ''
    ]);
    let md = head('工单报告 · ' + text(l.title || '未命名问题'), lines, nowOf(ctx));
    md += '\n## 一、问题描述\n\n' + (text(l.detail) || '（未填写问题描述）') + '\n';
    md += '\n## 二、处理过程\n\n' + (ups.length
      ? table(['#', '处理时间', '状态', '记录人', '进展 / 排查结论', '下一步'],
        ups.map((u, i) => [i + 1, u.atText || '', u.statusLabel || '', u.authorLabel || '', u.text || '', u.next || '']))
      : '暂无跟进记录。') + '\n';
    md += '\n## 三、处理结论\n\n' + (text(l.solution) || '（尚未给出最终结论，当前状态：' + text(l.statusLabel || '未填写') + '）') + '\n';
    const next = ups.length ? text(ups[ups.length - 1].next) : '';
    md += '\n## 四、后续计划\n\n' + bullets(next ? [next] : []) + '\n';
    return md;
  }

  /* ---------- 割接报告：交付前把设备版本和窗口一次说清 ---------- */
  function buildCutover(ctx) {
    ctx = ctx || {};
    const p = ctx.project || null;
    const assets = Array.isArray(ctx.assets) ? ctx.assets : [];
    const plans = Array.isArray(ctx.plans) ? ctx.plans : [];
    const risks = Array.isArray(ctx.risks) ? ctx.risks : [];
    const lines = [].concat(projectLines(p), [
      '割接窗口：' + (text(ctx.windowText) || '待确认'),
      '设备数量：' + assets.length + ' 台',
      '实施人员：' + (Array.isArray(ctx.engineers) && ctx.engineers.length ? ctx.engineers.map(text).join('、') : '待确认')
    ]);
    let md = head('割接报告 · ' + text(ctx.title || (p && p.name) || '未命名项目'), lines, nowOf(ctx));
    md += '\n## 一、项目概况\n\n' + table(['项目名称', '项目编号', '客户单位', '客户联系人', '项目经理', '项目状态'], [[
      p ? p.name : '', p ? p.code : '', p ? p.client : (ctx.clientContact || ''),
      p ? (ctx.clientContact || '') : '', p ? p.manager : '', p ? p.statusLabel : ''
    ]]) + '\n';
    md += '\n## 二、割接设备与版本清单\n\n' + (assets.length
      ? table(['序列号 SN', '设备型号', '品牌', '安装位置', 'IP', '软件版本', '特征库版本', '授权类型', '服务等级', '实施阶段'],
        assets.map(x => [x.sn, x.model, x.brand, x.location, x.ip, x.swVersion, x.sigVersion, x.licType, x.svcLevel, x.stageLabel]))
      : '（该项目下还没有登记设备）') + '\n';
    md += '\n## 三、割接安排\n\n' + (plans.length
      ? table(['日期', '时段', '工作内容', '实施人员', '状态'],
        plans.map(x => [x.date, x.periodLabel, x.title, x.staffLabel, x.statusLabel]))
      : '（未关联工作安排，可先在工作安排里排好割接窗口）') + '\n';
    md += '\n## 四、风险与回退\n\n### 已知风险 / 待处理问题\n\n' + (risks.length
      ? table(['问题', '当前状态', '责任人'], risks.map(x => [x.title, x.statusLabel, x.ownerLabel]))
      : bullets(['暂无登记的风险项'])) + '\n';
    md += '\n### 回退检查清单\n\n' +
      bullets([
        '[ ] 割接前配置已完整备份（含许可证与证书）',
        '[ ] 回退版本与回退步骤已经客户确认',
        '[ ] 业务侧已确认低峰窗口与通知范围',
        '[ ] 回退责任人、联系方式与决策时限已明确'
      ]) + '\n';
    md += '\n## 五、验证与签收\n\n' + table(['#', '验证项', '结果', '备注'], [
      [1, '设备上电、指示灯与面板状态正常', '', ''],
      [2, '管理面可登录，软件版本与合同一致', '', ''],
      [3, '特征库 / 规则库已更新到目标版本', '', ''],
      [4, '业务流量按策略转发，关键业务连通', '', ''],
      [5, 'License 授权已激活并与设备 SN 匹配', '', ''],
      [6, '日志与告警可正常上报', '', '']
    ]) + '\n';
    return md;
  }

  /* ---------- 验收报告：交付物、授权、遗留问题一次交接 ---------- */
  function buildAcceptance(ctx) {
    ctx = ctx || {};
    const p = ctx.project || null;
    const assets = Array.isArray(ctx.assets) ? ctx.assets : [];
    const licenses = Array.isArray(ctx.licenses) ? ctx.licenses : [];
    const openLogs = Array.isArray(ctx.openLogs) ? ctx.openLogs : [];
    const lines = [].concat(projectLines(p), [
      '交付设备：' + assets.length + ' 台',
      '验收日期：' + (text(ctx.acceptDate) || fmtDate(nowOf(ctx)))
    ]);
    let md = head('验收报告 · ' + text(ctx.title || (p && p.name) || '未命名项目'), lines, nowOf(ctx));
    md += '\n## 一、项目概况\n\n' + table(['项目名称', '项目编号', '客户单位', '客户联系人', '项目经理', '开始日期', '预计完成'], [[
      p ? p.name : '', p ? p.code : '', p ? p.client : '',
      p ? (ctx.clientContact || '') : '', p ? p.manager : '',
      p ? p.startDate : '', p ? p.dueDate : ''
    ]]) + '\n';
    md += '\n## 二、交付设备清单\n\n' + (assets.length
      ? table(['序列号 SN', '设备型号', '品牌', '资产编号', '实施阶段', '验收单号', '验收日期', '维保起止', '服务等级'],
        assets.map(x => [x.sn, x.model, x.brand, x.assetNo, x.stageLabel, x.acceptNo, x.acceptedAt,
          [x.warrantyStart, x.warrantyEnd].map(text).filter(Boolean).join(' → '), x.svcLevel]))
      : '（该项目下还没有登记设备）') + '\n';
    md += '\n## 三、License / 授权清单\n\n' + (licenses.length
      ? table(['授权文件', '产品', '证书号', '到期日'], licenses.map(x => [x.name, x.product, x.certId, x.expireAt]))
      : '（未关联授权文件）') + '\n';
    md += '\n## 四、遗留问题\n\n' + (openLogs.length
      ? table(['问题', '类型', '状态', '责任人'], openLogs.map(x => [x.title, x.kindLabel, x.statusLabel, x.ownerLabel]))
      : '无遗留问题。') + '\n';
    md += '\n## 五、验收结论\n\n' + bullets([
      '[ ] 设备型号、数量与合同一致，到货验收完成',
      '[ ] 安装、配置与联调完成，功能验证通过',
      '[ ] License 授权已激活，与设备 SN / HASH 匹配',
      '[ ] 维保起止日期与服务等级与合同一致',
      '[ ] 操作手册、配置备份与账号清单已移交'
    ]) + '\n';
    md += '\n## 六、签字确认\n\n' + table(['甲方（客户）', '乙方（交付方）', '日期'], [['', '', '']]) + '\n';
    return md;
  }

  function build(type, ctx) {
    if (type === 'workorder') return buildWorkOrder(ctx);
    if (type === 'cutover') return buildCutover(ctx);
    if (type === 'acceptance') return buildAcceptance(ctx);
    throw new Error('未知报告类型：' + type);
  }

  return { TYPES: TYPES, build: build, buildWorkOrder: buildWorkOrder, buildCutover: buildCutover, buildAcceptance: buildAcceptance };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ReportGen;
