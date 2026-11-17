/* ============================================================
 * 交付模板 · 纯逻辑
 * 模板行解析、清单拼接、按开始日期生成安排；不碰 DOM 和存储。
 * ============================================================ */
(function () {
  'use strict';

  const PERIOD_LABEL = { morning: '上午', afternoon: '下午', evening: '晚上', allday: '全天' };
  const PERIOD_KEYS = Object.keys(PERIOD_LABEL);

  function parsePeriod(v) {
    const s = String(v || '').trim().toLowerCase();
    if (/上午|morning|am/.test(s)) return 'morning';
    if (/下午|afternoon|pm/.test(s)) return 'afternoon';
    if (/晚上|夜间|evening|night/.test(s)) return 'evening';
    return 'allday';
  }

  const clampOffset = n => Math.max(-365, Math.min(365, Math.round(n) || 0));
  const clampHours = n => Math.max(0, Math.min(24, Number(n) || 0));

  /* 每行一条：+0 | 全天 | 工作内容 | 8 | 交付要点
     也兼容「+0 | 工作内容」的简写（时段默认全天）。 */
  function parsePlans(text) {
    return String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const parts = line.split(/[|｜]/).map(s => s.trim());
      if (!parts.length) return null;
      const offset = clampOffset(Number(String(parts[0]).replace(/[^\d+-]/g, '')));
      let period = 'allday';
      let title = '';
      let hours = 0;
      let caseNote = '';
      if (parts.length === 2) {
        title = parts[1];
      } else {
        period = parsePeriod(parts[1]);
        title = parts[2] || '';
        hours = clampHours(parts[3]);
        caseNote = parts.slice(4).join(' | ').trim();
      }
      if (!title) return null;
      return { offset, period, title, hours, caseNote };
    }).filter(Boolean);
  }

  function serializePlans(plans) {
    return (plans || []).map(p => {
      const offset = clampOffset(p.offset);
      return (offset >= 0 ? '+' : '') + offset + ' | ' +
        (PERIOD_LABEL[p.period] || '全天') + ' | ' + String(p.title || '').trim() +
        (Number(p.hours) > 0 ? ' | ' + clampHours(p.hours) : ' |') +
        (p.caseNote ? ' | ' + String(p.caseNote).trim() : '');
    }).join('\n');
  }

  /* 检查清单写进项目备注：模板套用后先成为可执行的交付口径 */
  function noteWithChecklist(tpl) {
    const t = tpl || {};
    const note = String(t.note || '').trim();
    const list = (t.checklist || []).map(x => String(x || '').trim()).filter(Boolean);
    if (!list.length) return note;
    return (note ? note + '\n\n' : '') + '【交付检查清单】\n' + list.map(x => '- ' + x).join('\n');
  }

  const pad2 = n => (n < 10 ? '0' : '') + n;
  function addDaysKey(key, n) {
    const parts = String(key || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(x => !isFinite(x))) return '';
    const dt = new Date(parts[0], parts[1] - 1, parts[2] + (Number(n) || 0));
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
  }

  function plansForProject(tpl, startKey) {
    const list = (tpl && Array.isArray(tpl.plans)) ? tpl.plans : [];
    return list.map(p => ({
      date: addDaysKey(startKey, p.offset),
      period: PERIOD_KEYS.indexOf(p.period) >= 0 ? p.period : 'allday',
      title: String(p.title || '').trim(),
      hours: clampHours(p.hours),
      caseNote: String(p.caseNote || '').trim()
    })).filter(p => p.date && p.title);
  }

  const TemplateLogic = {
    PERIOD_LABEL, parsePeriod, parsePlans, serializePlans,
    noteWithChecklist, addDaysKey, plansForProject
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = TemplateLogic;
  if (typeof window !== 'undefined') window.TemplateLogic = TemplateLogic;
})();
