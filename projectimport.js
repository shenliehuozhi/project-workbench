/* 项目工作台 · Excel 导入项目档案的纯逻辑（可单测）
 * 界面只负责「选哪一列」，这里负责猜表头、去重、拼出合规的项目对象。
 * 刻意不复用新建项目表单的校验：Excel 里的项目经理 / 客户名称常常是空的，
 * 导入时要允许留空，不能因为表单必填就整批失败。
 */
'use strict';

const ProjectImport = (function () {
  const FIELD_DEFS = [
    { key: 'name',    label: '项目名称',       required: false, hints: ['项目名称', '项目名', 'name', 'project'] },
    { key: 'code',    label: '项目编号',       required: false, hints: ['项目编号', '编号', 'code', 'no'] },
    { key: 'client',  label: '客户名称',       required: false, hints: ['客户名称', '客户', 'client', 'company'] },
    { key: 'manager', label: '项目经理',       required: false, hints: ['项目经理', '经理', 'manager', 'pm'] },
    { key: 'staff',   label: '实施人员',       required: false, hints: ['实施人员', '实施人', '项目成员', 'staff'] },
    { key: 'note',    label: '任务记录 / 备注', required: false, hints: ['任务安排记录', '任务安排', '说明', '备注', 'note', 'remark'] }
  ];
  const NONE = '';

  const cellText = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
  /* 去重用的键：全角空格 / 括号 / 大小写都不该制造出两条重复项目 */
  const normKey = s => cellText(s).replace(/[\s\u3000]/g, '').replace(/[（）()·\-_]/g, '').toLowerCase();

  /* 表头自动匹配：先认完全相等，再认包含（「客户单位名称」也能落到客户名称） */
  function guessMapping(header) {
    const cells = (header || []).map(cellText);
    const map = {}, used = {};
    FIELD_DEFS.forEach(f => {
      map[f.key] = NONE;
      let best = -1, exact = false;
      cells.forEach((h, i) => {
        if (!h || used[i] || best >= 0 && exact) return;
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

  /* 一条记录的去重键。编号与名称同时登记：一行有编号、一行没编号的同名项目也要算重复。
     'both' 是给用户放宽用的：只有编号 + 名称完全一致才算同一条。 */
  function keysOf(rec, dupBy) {
    const c = normKey(rec.code), n = normKey(rec.name);
    if (dupBy === 'name') return n ? ['name:' + n] : [];
    if (dupBy === 'both') return (c && n) ? ['both:' + c + '|' + n] : [];
    const keys = [];
    if (c) keys.push('code:' + c);
    if (n) keys.push('name:' + n);
    return keys;
  }
  const keyOf = (rec, dupBy) => keysOf(rec, dupBy)[0] || '';
  function existingKeys(projects, dupBy) {
    const s = {};
    (projects || []).forEach(p => {
      keysOf({ code: p.code, name: p.name }, dupBy).forEach(k => { s[k] = 1; });
    });
    return s;
  }

  const take = (row, mapping, key) => {
    const i = mapping[key];
    return (i === NONE || i == null || !row) ? '' : cellText(row[Number(i)]);
  };

  /* 导入主逻辑：返回 { projects, added, skipped, blank, nameless, duplicates, preview, dupBy }
     skipped 只数「重复」；「名称和编号都没有」的行单列 nameless（不算有效数据）。
     名称或编号有一个就算有效：只有编号没名称时，用编号作为项目显示名。 */
  function buildProjects(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const dupBy = opts.dupBy === 'name' || opts.dupBy === 'both' ? opts.dupBy : 'code';
    const idFn = typeof opts.id === 'function' ? opts.id : () => 'imp-' + Math.random().toString(36).slice(2, 10);
    const colors = opts.colors || ['#3b63e8'];
    const people = opts.people || [];
    const seen = existingKeys(opts.existing, dupBy);
    const projects = [], duplicates = [], preview = [];
    let blank = 0, skipped = 0, nameless = 0;

    (rows || []).slice((headerRow || 0) + 1).forEach(row => {
      if (!row || !row.some(x => cellText(x))) { blank += 1; return; }
      const rec = {
        name: take(row, mapping, 'name'), code: take(row, mapping, 'code'),
        client: take(row, mapping, 'client'), manager: take(row, mapping, 'manager'),
        staff: take(row, mapping, 'staff'), note: take(row, mapping, 'note')
      };
      preview.push(rec);
      /* 名称或编号有一个就算有效；两个都没有才算无名数据，单列不混进重复 */
      if (!rec.name && !rec.code) { nameless += 1; return; }
      const keys = keysOf(rec, dupBy);
      if (keys.some(k => seen[k])) {
        skipped += 1;
        if (duplicates.length < 8) duplicates.push((rec.name || rec.code) + (rec.name && rec.code ? '（' + rec.code + '）' : ''));
        return;
      }
      keys.forEach(k => { seen[k] = 1; });

      const mp = rec.manager ? people.find(x => cellText(x.name) === rec.manager) : null;
      const note = [rec.staff ? '实施人员：' + rec.staff : '', rec.note].filter(Boolean).join('\n');
      projects.push({
        id: idFn(), name: rec.name || rec.code, code: rec.code, status: 'active',
        color: colors[(opts.existing ? opts.existing.length : 0) + projects.length] % colors.length,
        manager: rec.manager, managerId: mp ? mp.id : '', managerPhone: '',
        startDate: '', dueDate: '', note: note,
        client: { company: rec.client, contact: '', contactId: '', phone: '', email: '', address: '' }
      });
    });

    return {
      projects: projects, added: projects.length, skipped: skipped, blank: blank,
      nameless: nameless, duplicates: duplicates, preview: preview, dupBy: dupBy
    };
  }

  return { FIELD_DEFS: FIELD_DEFS, NONE: NONE, cellText: cellText, normKey: normKey,
    guessMapping: guessMapping, keysOf: keysOf, keyOf: keyOf,
    existingKeys: existingKeys, buildProjects: buildProjects };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ProjectImport;
