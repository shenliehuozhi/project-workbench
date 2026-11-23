/* ============================================================
 * 外部支持单 · 纯逻辑
 * 关闭时长 / 月度统计 / 支持月报；不碰 DOM 和存储。
 * ============================================================ */
(function () {
  'use strict';

  const MIN = 60000;
  const DAY = 86400000;

  function duration(ms) {
    const m = Math.max(0, Math.round(Math.abs(Number(ms) || 0) / MIN));
    if (m < 60) return m + ' 分钟';
    const h = Math.floor(m / 60);
    const rm = m % 60;
    if (h < 24) return h + ' 小时' + (rm ? ' ' + rm + ' 分' : '');
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return d + ' 天' + (rh ? ' ' + rh + ' 小时' : '');
  }

  /* 从报单到关闭的处理时长（毫秒）；未关闭或时间缺失返回 0 */
  function closeMs(t) {
    const opened = Number(t && t.openedAt) || 0;
    const closed = Number(t && t.closedAt) || 0;
    return opened && closed && closed >= opened ? closed - opened : 0;
  }
  function closeDays(t) {
    const ms = closeMs(t);
    return ms ? Math.round(ms / DAY * 10) / 10 : 0;
  }

  const pad2 = n => (n < 10 ? '0' : '') + n;
  function monthKey(ts) {
    const d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  /* 月度口径：monthNew 按报单时间落在本月，monthClosed 按关闭时间落在本月；
     平均关闭时长只统计本月关闭且时间完整的支持单。 */
  function stats(cases, month, now) {
    const list = Array.isArray(cases) ? cases : [];
    const open = list.filter(t => t && t.status !== 'closed');
    const monthList = month ? list.filter(t => t && monthKey(t.openedAt) === month) : list;
    const closedList = month ? list.filter(t => t && t.status === 'closed' && monthKey(t.closedAt) === month)
      : list.filter(t => t && t.status === 'closed');
    const vendorSet = new Set();
    monthList.forEach(t => { if (t && String(t.vendor || '').trim()) vendorSet.add(String(t.vendor).trim()); });
    const closedMs = closedList.map(closeMs).filter(ms => ms > 0);
    const avgClose = closedMs.length
      ? Math.round(closedMs.reduce((s, ms) => s + ms, 0) / closedMs.length / DAY * 10) / 10 : 0;
    return {
      total: list.length,
      open: open.length,
      waiting: open.filter(t => t.status === 'waiting').length,
      monthNew: monthList.length,
      monthClosed: closedList.length,
      vendors: vendorSet.size,
      avgClose: avgClose
    };
  }

  const text = v => String(v == null ? '' : v).trim();
  function cell(v) {
    const s = text(v);
    return s ? s.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|') : '—';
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

  /* 月度支持报告：统计、支持单明细、巡检 / 故障 / 变更分项、下月关注 */
  function serviceReport(ctx) {
    ctx = ctx || {};
    const month = text(ctx.month);
    const [y, m] = month.split('-');
    const label = (y || '') + '年' + (Number(m) || '') + '月';
    const st = ctx.stats || stats(ctx.tickets, month, ctx.now);
    const list = (ctx.tickets || []).slice().sort((a, b) => (Number(b.openedAt) || 0) - (Number(a.openedAt) || 0));
    let md = '# 外部支持月报 · ' + label + '\n\n';
    md += bullets([
      '统计范围：' + (month || '未指定月份'),
      ctx.owner ? '服务负责人：' + ctx.owner : '',
      '报告生成时间：' + (ctx.generatedText || '')
    ]) + '\n\n';
    md += '## 一、支持概览\n\n' + table(['指标', '数值'], [
      ['本月报单', st.monthNew],
      ['本月关闭', st.monthClosed],
      ['当前未关闭', st.open],
      ['待厂商回复', st.waiting],
      ['涉及厂商', st.vendors],
      ['平均关闭时长', st.avgClose ? st.avgClose + ' 天' : '—']
    ]) + '\n\n';
    md += '## 二、支持单明细\n\n' + (list.length
      ? table(['单号', '厂商', '对接人', '群聊名称', '类型', '标题', '项目', '设备', '状态', '报单时间', '关闭时间'],
        list.map(t => [t.no, t.vendor, t.contact, t.chatName || '', t.type, t.title, t.project, t.asset, t.status, t.openedText, t.closedText]))
      : '本月没有支持单记录。') + '\n\n';
    const part = (title, types) => {
      const rows = list.filter(t => types.indexOf(t.typeKey) >= 0);
      return '### ' + title + '\n\n' + (rows.length
        ? table(['单号', '厂商', '标题', '状态', '处理结论'], rows.map(t => [t.no, t.vendor, t.title, t.status, t.resolution]))
        : '（无）') + '\n\n';
    };
    md += '## 三、巡检支持\n\n' + (list.some(t => t.typeKey === 'inspect')
      ? table(['单号', '厂商', '标题', '状态', '处理结论'], list.filter(t => t.typeKey === 'inspect').map(t => [t.no, t.vendor, t.title, t.status, t.resolution]))
      : '本月没有巡检支持单。') + '\n\n';
    md += '## 四、故障与变更\n\n' + part('故障报修', ['fault']) + part('变更支持', ['change']) +
      part('技术支持', ['tech']);
    const open = list.filter(t => t.statusKey !== 'closed');
    const focus = open.map(t => '[' + text(t.vendor) + '] ' + text(t.no) + ' ' + text(t.title) + ' · ' + text(t.status));
    md += '## 五、下月关注\n\n' + bullets(focus) + '\n';
    return md;
  }

  const OpsLogic = { duration, closeMs, closeDays, monthKey, stats, serviceReport };
  if (typeof module !== 'undefined' && module.exports) module.exports = OpsLogic;
  if (typeof window !== 'undefined') window.OpsLogic = OpsLogic;
})();
