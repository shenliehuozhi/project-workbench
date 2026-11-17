/* 项目工作台 · Excel 导入工作安排（plan）的纯逻辑（可单测）
 * 沿用 projectimport.js 的思路：界面只负责选列，这里负责猜表头、解析日期 / 时段、
 * 关联项目与人员、去重、拼出合规的 plan 对象。
 * 不依赖 SheetJS / DOM，Node 里可直接 require 做单测。
 */
'use strict';

const PlanImport = (function () {
  /* 列顺序贴近用户那张「工作安排」sheet：日期 / 星期 / 时段 / 客户 / 编号 / 项目 /
   * 项目经理 / 实施人员 / 工作内容 / 工作反馈 / CASE / 影响范围 / 备注。 */
  const FIELD_DEFS = [
    { key: 'date',     label: '日期',              required: true,  hints: ['日期', '工作日期', '安排日期', 'date'] },
    { key: 'weekday',  label: '星期',              required: false, hints: ['星期', '周几', '星期几', 'weekday'] },
    { key: 'period',   label: '时段',              required: false, hints: ['时段', '上午下午', '时间段', 'period'] },
    { key: 'client',   label: '客户名称',          required: false, hints: ['客户名称', '客户', 'client', 'company'] },
    { key: 'code',     label: '项目编号',          required: false, hints: ['项目编号', '编号', 'code'] },
    { key: 'project',  label: '项目名称',          required: false, hints: ['项目名称', '项目名', 'project'] },
    { key: 'manager',  label: '项目经理',          required: false, hints: ['项目经理', '经理', 'manager', 'pm'] },
    { key: 'staff',    label: '实施人员',          required: false, hints: ['实施人员', '实施人', '参与人员', 'staff'] },
    { key: 'title',    label: '工作内容',          required: true,  hints: ['工作内容', '工作安排', '工作事项', '内容', '标题', '事项', 'title', 'content'] },
    { key: 'feedback', label: '工作反馈',          required: false, hints: ['工作反馈', '反馈', 'feedback', 'result'] },
    { key: 'caseNote', label: 'CASE / 现场情况',   required: false, hints: ['case', '现场情况', '现场'] },
    { key: 'leftover', label: '影响范围 / 遗留',   required: false, hints: ['影响范围', '遗留问题', '遗留', '影响', 'leftover', 'scope'] },
    { key: 'note',     label: '备注',              required: false, hints: ['备注', '说明', 'note', 'remark'] }
  ];
  const NONE = '';

  const cellText = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
  /* 归一：空格、全角空格、括号、连接线、斜杠都不该造成匹配不上或重复 */
  const normKey = s => cellText(s).replace(/[\s\u3000]/g, '').replace(/[（）()·\-_\/]/g, '').toLowerCase();
  const pad = n => String(n).padStart(2, '0');

  /* 日期解析：yyyy/m/d、yyyy-m-d、yyyy.m.d、yyyy年m月d日、yyyymmdd、Excel 序列号 */
  function parseDate(v) {
    const s = cellText(v);
    if (!s) return '';
    if (/^\d{4,6}(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n >= 1 && n <= 80000) {
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
        return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
      }
    }
    let m = s.match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/);
    if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return y + '-' + pad(mo) + '-' + pad(d);
      }
    }
    return '';
  }

  /* 时段：只认上午 / 下午 / 晚上，没写就按全天（全天 = 上午 + 下午） */
  function parsePeriod(v) {
    const s = cellText(v);
    if (/晚上|晚班|夜班|evening|night|晚/i.test(s)) return 'evening';
    if (/下午|午后|afternoon|pm/i.test(s)) return 'afternoon';
    if (/上午|早上|早班|morning|am/i.test(s)) return 'morning';
    return 'allday';
  }

  /* 人员姓名：支持「徐子涵(Mangmang)」这类带括号备注的写法 */
  const splitNames = v => String(v == null ? '' : v).split(/[、,，;；\/|]+/).map(x => x.trim()).filter(Boolean);
  const personKey = s => normKey(String(s || '').replace(/[（(][^）)]*[）)]/g, ''));

  /* 表头自动匹配：先精确相等，再包含；一列只被一个字段占用 */
  function guessMapping(header) {
    const cells = (header || []).map(cellText);
    const map = {}, used = {};
    FIELD_DEFS.forEach(f => {
      map[f.key] = NONE;
      let best = -1, exact = false;
      cells.forEach((h, i) => {
        if (!h || used[i] || (best >= 0 && exact)) return;
        const low = h.toLowerCase();
        for (let j = 0; j < f.hints.length; j++) {
          const hint = f.hints[j].toLowerCase();
          if (low === hint) { best = i; exact = true; return; }
          if (best < 0 && low.indexOf(hint) >= 0) best = i;
        }
      });
      if (best >= 0) { map[f.key] = best; used[best] = 1; }
    });
    return map;
  }

  const take = (row, mapping, key) => {
    const i = mapping[key];
    return (i === NONE || i == null || !row) ? '' : cellText(row[Number(i)]);
  };

  /* 一条安排的去重键。exact 把时段也算进去；loose 只看日期 + 项目 + 内容 */
  function planKeys(p, dupBy) {
    const d = p.date || '', proj = p.projectId || '', title = normKey(p.title);
    if (!d || !title) return [];
    if (dupBy === 'loose') return [d + '|' + proj + '|' + title];
    return [d + '|' + proj + '|' + (p.period || 'allday') + '|' + title];
  }
  function existingKeys(plans, dupBy) {
    const s = {};
    (plans || []).forEach(p => planKeys(p, dupBy).forEach(k => { s[k] = 1; }));
    return s;
  }

  /* 关联项目：编号优先，其次名称；匹配不到时按用户选择决定是否新建 */
  function matchProject(rec, projects, createMissing, colors, startIndex, idFn) {
    const c = normKey(rec.code), n = normKey(rec.project);
    let hit = null;
    if (c) hit = (projects || []).find(p => normKey(p.code) === c) || null;
    if (!hit && n) hit = (projects || []).find(p => normKey(p.name) === n) || null;
    if (hit) return { project: hit, created: false };
    if (!createMissing || (!rec.project && !rec.code)) return { project: null, created: false };
    const name = rec.project || rec.code;
    const mp = rec.manager ? (projects || []).find(p => normKey(p.manager) === normKey(rec.manager)) : null;
    return {
      project: {
        id: idFn(), name: name, code: rec.code, status: 'active',
        color: colors[startIndex % colors.length],
        manager: rec.manager, managerId: mp ? mp.managerId || mp.id : '', managerPhone: '',
        startDate: '', dueDate: '', note: '',
        client: { company: rec.client, contact: '', contactId: '', phone: '', email: '', address: '' }
      },
      created: true
    };
  }

  function buildPlans(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const dupBy = opts.dupBy === 'loose' ? 'loose' : 'exact';
    const idFn = typeof opts.id === 'function' ? opts.id : () => 'imp-' + Math.random().toString(36).slice(2, 10);
    const projects = opts.projects || [], people = opts.people || [];
    const colors = opts.colors || ['#3b63e8'];
    const createMissing = opts.createMissing !== false;
    const statusMode = opts.statusMode === 'todo' ? 'todo' : 'auto';
    const seen = existingKeys(opts.existing, dupBy);
    const plans = [], newProjects = [], duplicates = [], preview = [];
    let blank = 0, invalid = 0, skipped = 0;

    (rows || []).slice((headerRow || 0) + 1).forEach(row => {
      if (!row || !row.some(x => cellText(x))) { blank += 1; return; }
      const rec = {
        date: take(row, mapping, 'date'), weekday: take(row, mapping, 'weekday'),
        period: take(row, mapping, 'period'), client: take(row, mapping, 'client'),
        code: take(row, mapping, 'code'), project: take(row, mapping, 'project'),
        manager: take(row, mapping, 'manager'), staff: take(row, mapping, 'staff'),
        title: take(row, mapping, 'title'), feedback: take(row, mapping, 'feedback'),
        caseNote: take(row, mapping, 'caseNote'), leftover: take(row, mapping, 'leftover'),
        note: take(row, mapping, 'note')
      };
      preview.push(rec);
      const date = parseDate(rec.date);
      const title = rec.title || rec.project || rec.code;
      if (!date || !title) { invalid += 1; return; }

      /* 把本次刚新建的项目也放进匹配池，否则同表后续行会重复建项目、也躲过去重 */
      const pm = matchProject(rec, projects.concat(newProjects), createMissing, colors,
        projects.length + newProjects.length, idFn);
      if (pm.created) newProjects.push(pm.project);
      const project = pm.project;
      /* 选择「留空」时也要保住项目信息，别让排期变成无主安排 */
      const noteParts = [];
      if (!project && (rec.project || rec.code)) noteParts.push('项目：' + (rec.project || rec.code));
      if (rec.note) noteParts.push(rec.note);
      const keys = planKeys({ date: date, projectId: project ? project.id : '', period: parsePeriod(rec.period), title: title }, dupBy);
      if (keys.some(k => seen[k])) {
        skipped += 1;
        if (duplicates.length < 8) duplicates.push(date + ' ' + (rec.project || rec.code || '') + ' ' + title);
        return;
      }
      keys.forEach(k => { seen[k] = 1; });

      const staffIds = splitNames(rec.staff).map(n => {
        const key = personKey(n);
        const hit = key ? (people || []).find(p => personKey(p.name) === key) : null;
        return hit ? hit.id : '';
      }).filter(Boolean);
      const mp = rec.manager ? (people || []).find(p => personKey(p.name) === personKey(rec.manager)) : null;
      const done = statusMode === 'auto' && !!rec.feedback;
      const at = done ? Date.parse(date + 'T12:00:00') : null;

      plans.push({
        id: idFn(), projectId: project ? project.id : '', date: date, title: title,
        period: parsePeriod(rec.period),
        staff: rec.staff, staffIds: staffIds,
        caseNote: rec.caseNote, leftover: rec.leftover,
        kind: '', leaveType: '', status: done ? 'done' : 'todo',
        feedback: { note: rec.feedback, cause: '', causeNote: '', supportIds: [], at: isNaN(at) ? null : at, by: '' },
        carryTo: '', carryFrom: '',
        checkin: 'auto', hoursRv: 'auto', dispatch: '', dispatchRv: 'auto', ticket: '',
        reviewNote: '', reviewedAt: null, reviewerId: '',
        confirmedAt: null, confirmedBy: '', confirmMode: '', confirmMiss: [],
        hours: 0, issueIds: [], batchId: '', dispatchedAt: null,
        ticketNo: '', submittedAt: null,
        note: noteParts.join('\n'), createdAt: Date.now()
      });
    });

    return {
      plans: plans, newProjects: newProjects, added: plans.length,
      skipped: skipped, blank: blank, invalid: invalid,
      duplicates: duplicates, preview: preview, dupBy: dupBy
    };
  }

  return {
    FIELD_DEFS: FIELD_DEFS, NONE: NONE, cellText: cellText, normKey: normKey,
    parseDate: parseDate, parsePeriod: parsePeriod, splitNames: splitNames, personKey: personKey,
    guessMapping: guessMapping, take: take, planKeys: planKeys, existingKeys: existingKeys,
    matchProject: matchProject, buildPlans: buildPlans
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PlanImport;
