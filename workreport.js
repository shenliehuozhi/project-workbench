/* ============================================================================
 * 工作总结（周报）
 *
 * 工作安排工具栏 →「工作总结」，按「当前正在看的那一周」打开一张周报：
 *   标题 / 汇报时间 / 汇报给 / 本周进展 / 本周未完成 / 下周工作计划 / 其他事项。
 * 一周一份，存在 DATA.workreports（db.js 的 workreports 表），刷新、备份、导入都保留。
 *
 * 正文沿用全站 Markdown 编辑器（md.js）：和问题跟进、工作安排一样可以贴截图、写表格。
 * 「从本周安排生成」只是草稿：按客户 / 项目归并本周安排，生成后仍然可以随便改。
 * ============================================================================ */
const WORKREPORT_TITLE = '广东代表处工程交付部周报';

function workReportWeekKey(key) {
  const d = key ? fromKey(String(key)) : state.weekStart;
  return toKey(mondayOf(d || new Date()));
}
function workReportOf(weekStart) {
  return (DATA.workreports || []).find(r => r.weekStart === weekStart) || null;
}
function workReportPeriodText(weekStart) {
  const ws = fromKey(weekStart);
  const end = toKey(addDays(ws, 6));
  return '周一 10:00 - 下周一 10:00（' + fmtCN(weekStart) + ' - ' + fmtCN(end) + '）';
}
function workReportRecipientNames(r) {
  const names = ((r && r.toIds) || []).map(personName).filter(Boolean);
  return names.length ? names.join('、') : String((r && r.toNames) || '');
}

/* 客户名带一堆「股份有限公司」，项目名还挂着年份和采购编号：
   周报里只要看得懂的主体，否则一行标题比正文还长。 */
function wrClientName(name) {
  return String(name || '')
    .replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '')
    .replace(/(?:股份)?有限公司$/, '').replace(/有限责任公司$/, '')
    .replace(/\s+/g, ' ').trim();
}
/* 项目名原样保留：周报要能对上项目档案，年份前缀和尾部采购编号都是名称的一部分，
   不再截断（截了就对不上档案，也没法在系统里搜到）。 */
function wrProjName(name) {
  return String(name || '').replace(/【[^】]*】/g, '').replace(/\s+/g, ' ').trim();
}
/* 周报分组标题：项目名称 + 项目编号。按项目归并（不再是按客户），
   同一个客户的多个项目才不会混成一段；项目名里已经带了编号就不重复写。 */
function wrProjectLabel(proj) {
  const name = wrProjName(proj && proj.name);
  const code = String((proj && proj.code) || '').trim();
  if (!name) return '';
  if (!code || name.indexOf(code) >= 0) return name;
  return name + '（' + code + '）';
}
/* 一条安排常写成「1. 2. 3.」多行，开头还可能挂着截图：
   剥掉 Markdown 图片 / 链接 / 序号，拆成可读的工作项。 */
function wrPlanLines(title) {
  const s = String(title || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ');
  return s.split(/\r?\n/).map(x => x
    .replace(/^\s*(?:\d+\s*[.、,)：)]|\d+\s+|[-*•·]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/, '')
    .replace(/[；;。\s]+$/, '').trim())
    .filter(Boolean);
}
/* 一条工作项：只压平空白，不截断——周报是要复制出去汇报的，
   句子被切在「/tmp/c…」会让读的人以为没写完。 */
function wrClause(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}
/* 现场情况 / 遗留问题 / 卡点说明都是编辑器的 Markdown：可能带截图、引用块、
   「2026-11-30 20:53 现场情况：」这种时间前缀，还常写成多行。
   周报里只要正文，一行一件事；多行压成一行，但不删字——内容完整才好转述。 */
function wrNoteText(text) {
  let s = String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*>\s?/gm, '');
  s = s.replace(/^\s*\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}\s*(?:现场情况)?\s*[：:]?\s*/, '');
  return s.split(/\r?\n/)
    .map(x => x
      .replace(/^\s*(?:\d+\s*[.、,)：)]|\d+\s+|[-*•·]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/, '')
      .replace(/[，,、；;。\s]+$/, '').trim())
    .filter(Boolean).join('；');
}
/* 一条安排的「现场情况」：新数据在 feedback.note（和 caseNote 同源），老数据只有 caseNote */
function wrSiteNoteOf(p) {
  return wrNoteText((p && p.caseNote) || (p && p.feedback && p.feedback.note) || '');
}
/* 安排标题自己常写「完成接口联调」「计划下周巡检」：
   句子里已经有动词了，再把标题原样接上去就变成「完成完成接口联调」。 */
function wrStripVerb(text, verb) {
  let s = String(text || '').trim().replace(/^已(?:经)?/, '');
  const v = String(verb || '');
  if (v && s.indexOf(v) === 0) s = s.slice(v.length).replace(/^[：:，,\s]+/, '').trim();
  return s || String(text || '').trim();
}
/* 周报里只标日期「12-07」：不带「上午 / 下午」，也不精确到时分——
   周报是给领导看进度用的，写到几点几分既没意义，又容易让人盯时间。
   日期取本地时区，跨天判断和日历一致。 */
function wrClock(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  const d = new Date(n);
  if (isNaN(d.getTime())) return '';
  const p2 = x => String(x).padStart(2, '0');
  return p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
/* 一条安排的时间：就用安排自己的日期。
   不再取反馈时刻——反馈常常是次日才补的，写上去反而误导。 */
function wrPlanAt(p) {
  const day = String((p && p.date) || '');
  return day ? day.slice(5) : '';
}
/* 分组标题：项目名称 + 编号优先；项目信息没拿到时退回客户名；
   都没挂就是「内部事务 / 未分类项目」 */
function wrLabelOf(x) {
  const proj = projectById(x && x.projectId);
  const label = wrProjectLabel(proj) || wrClientName(proj && proj.client && proj.client.company);
  if (label) return label;
  /* 内部事务（答辩 / 内部培训 / 部门会议）本来就不挂项目，单独归一组；
     项目信息还没拿到的项目工作归「未分类项目」，和内部事务分开，方便事后补挂 */
  return (x && x.kind === 'internal') ? '内部事务' : '未分类项目';
}
/* 安排 → 周报条目：一行标题拆成一条，带上各自的日期与现场交代。
   日期一律取安排自己的日期，本周 / 下周都只标日，不标时刻。 */
function wrPlanEntries(list, skipKeys, withDetail) {
  const out = [];
  (list || []).forEach(p => {
    const lines = wrPlanLines(p.title);
    if (!lines.length) return;
    const item = {
      label: wrLabelOf(p),
      /* 原来排了、后来取消的单照样是「本周没做完」，但措辞和待办不同：
         待办写「待完成」，取消的写「未完成」，别混成还在排期里。 */
      verb: p && p.status === 'cancel' ? '未完成' : '',
      at: wrPlanAt(p),
      note: withDetail ? wrSiteNoteOf(p) : '',
      cause: withDetail ? wrNoteText(p.feedback && p.feedback.causeNote) : '',
      left: withDetail ? wrNoteText(p.leftover) : ''
    };
    lines.forEach(t => {
      const key = t.replace(/\s+/g, '');
      if (!key || (skipKeys && skipKeys.has(key))) return;
      out.push(Object.assign({ t: t }, item));
    });
  });
  return out;
}
/* 「小事」（kind=work）和已处理的「备忘」（kind=note）不排进工作安排，
   只记在项目时间线里；不写进周报，这周干的零碎活就等于没发生。
   取标题第一行（明细常是多行规格说明），时间用解决时间。 */
function wrSmallEntries(weekStart, weekEnd) {
  const out = [];
  (DATA.logs || []).forEach(l => {
    if (!l || (l.kind !== 'work' && l.kind !== 'note')) return;
    if (l.status !== 'resolved') return;
    const when = Number(l.resolvedAt) || Number(l.updatedAt) || Number(l.createdAt) || 0;
    const day = when ? toKey(new Date(when)) : String(l.date || '');
    if (!day || day < weekStart || day > weekEnd) return;
    const title = String(l.title || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*•·]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/, '').trim())
      .filter(Boolean)[0] || '';
    if (!title) return;
    out.push({ t: title, label: wrLabelOf(l), at: wrClock(when) || day.slice(5),
      note: '', cause: '', left: '' });
  });
  return out;
}
/* 按「客户 / 项目」归并，生成模板句式：1、某某客户，完成XX工作（12-07）；
   下面再跟一行「现场情况 / 卡点 / 遗留问题」，把当周的实际交代一起带进周报。
   opts.detail=false 时不带这些回顾内容——「下周工作计划」是往前看的，
   把已发生的现场情况贴到计划里读起来像在汇报做过的事。 */
function workReportGroups(entries, verb, opts) {
  const withDetail = !(opts && opts.detail === false);
  const map = new Map();
  (entries || []).forEach(e => {
    /* 同一个项目里，待办和「已取消的原安排」分开成两段：一段叫「待完成」，
       一段叫「未完成」，免得把取消的事写成还在排期里。 */
    const v = e.verb || verb;
    const gk = (e.label || '未关联项目') + '\u0000' + v;
    if (!map.has(gk)) map.set(gk, []);
    const arr = map.get(gk);
    const key = String(e.t || '').replace(/\s+/g, '');
    if (!key || arr.some(x => String(x.t).replace(/\s+/g, '') === key)) return;
    arr.push(e);
  });
  return Array.from(map.entries())
    .filter(pair => pair[1].length)
    .map(([gk, items], i) => {
      const cut = gk.indexOf('\u0000');
      const label = gk.slice(0, cut);
      const useVerb = gk.slice(cut + 1);
      /* 每条都标自己的日期：以前精确到时分时才做「同日只标一次」，
         现在只写日期，同一天两条工作看起来也一样，省了这一处反而让人以为没日期。
         句子一律写全：周报要能直接复制给领导，不写「等 N 项」也不截断。 */
      const parts = items.map(it => {
        const text = wrClause(wrStripVerb(it.t, it.verb || useVerb));
        const stamp = it.at || '';
        return text + (stamp ? '（' + stamp + '）' : '');
      });
      const head = (i + 1) + '、' + label + '，' + useVerb + parts.join('；') + '；';
      /* 一行一条现场交代：同一条安排的多行标题共用一份现场情况，只写一次 */
      const seen = new Set();
      const detail = [];
      items.forEach(it => {
        if (!withDetail) return;
        const bits = [];
        if (it.note && !seen.has(it.note)) { bits.push('现场情况：' + it.note); seen.add(it.note); }
        if (it.cause) bits.push('卡点：' + it.cause);
        if (it.left) bits.push('遗留问题：' + it.left);
        if (bits.length) detail.push('　· ' + bits.join('；'));
      });
      return head + (detail.length ? '\n' + detail.join('\n') : '');
    })
    .join('\n');
}
/* 本周 / 下周的安排 → 三段草稿；没有安排时返回空串，不硬造内容 */
function workReportDraft(weekStart) {
  const ws = fromKey(weekStart);
  const we = toKey(addDays(ws, 6));
  const ns = toKey(addDays(ws, 7));
  const ne = toKey(addDays(ws, 13));
  const inWeek = (a, b, p) => String(p.date || '') >= a && String(p.date || '') <= b;
  const base = (DATA.plans || []).filter(p => inWeek(weekStart, we, p) && !isLeave(p));
  const all = base.filter(p => !isRetired(p));
  const next = (DATA.plans || []).filter(p => inWeek(ns, ne, p) && !isLeave(p) && !isRetired(p));
  const done = all.filter(p => p.status === 'done');
  const open = all.filter(p => p.status !== 'done');
  /* 原本排了、后来取消另作安排的，不算做过，得进「本周未完成」。
     isRetired 把 cancel / carry 都挡掉了，这里只把取消的捞回来；顺延仍不算本周未完成。 */
  const cancelled = base.filter(p => p.status === 'cancel');
  /* 同一条安排可能既有一行「已完成」又有一行「顺延」，别把做过的再算成未完成 */
  const doneKeys = new Set();
  done.forEach(p => wrPlanLines(p.title).forEach(t => doneKeys.add(t.replace(/\s+/g, ''))));
  /* 小事 / 备忘只进「本周进展」，排在安排的活后面 */
  const progress = wrPlanEntries(done.length ? done : all, null, true)
    .concat(wrSmallEntries(weekStart, we));
  return {
    progress: workReportGroups(progress, done.length ? '完成' : '推进'),
    unfinished: workReportGroups(wrPlanEntries(open.concat(cancelled), doneKeys, true), '待完成'),
    nextPlan: workReportGroups(wrPlanEntries(next, null, false), '计划', { detail: false })
  };
}

function workReportHtml(weekStart) {
  const r = workReportOf(weekStart);
  const last = (DATA.workreports || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  const toIds = r ? (r.toIds || []) : ((last && last.weekStart !== weekStart) ? (last.toIds || []) : []);
  const title = r ? r.title : ((last && last.title) || WORKREPORT_TITLE);
  const period = workReportPeriodText(weekStart);
  const stateText = r ? '已保存 · ' + fmtTime(r.updatedAt) : '尚未保存';
  const sec = (name, label, req, hint, value, h, placeholder) =>
    '<div class="wrs-sec">' +
      '<div class="wrs-sec-head"><span class="wrs-sec-title">' + (req ? '<i class="req">*</i>' : '') + esc(label) + '</span>' +
        (hint ? '<span class="wrs-sec-hint">' + hint + '</span>' : '') + '</div>' +
      '<textarea name="' + name + '" data-md data-md-preview-first data-md-kind="工作总结" data-md-title="' +
        esc((title || '周报').slice(0, 16)) + '" data-md-field="' + esc(label) + '"' +
        ' style="min-height:' + h + 'px" placeholder="' + esc(placeholder || '请输入') + '">' +
        esc(value || '') + '</textarea>' +
    '</div>';
  const html = modalHead('工作总结',
      esc(period) + ' · ' + esc(title || '未填写标题')) +
    '<form id="formWorkReport" data-week="' + esc(weekStart) + '" data-rid="' + esc(r ? r.id : '') + '">' +
      '<div class="modal-body wr-body"><div class="wr-sheet">' +
        '<div class="wr-top">' +
          '<input class="wr-title-input" name="title" value="' + esc(title) + '"' +
            ' placeholder="' + esc(WORKREPORT_TITLE) + '" aria-label="周报标题">' +
          '<span class="wr-state" data-wr-state>' + esc(stateText) + '</span>' +
          '<div class="wr-meta-row"><span class="wr-meta-label">汇报时间</span>' +
            '<span class="wr-meta-value">' + esc(period) + '</span></div>' +
          '<div class="wr-to-row"><span class="wr-meta-label">汇报给</span>' +
            '<div class="wr-to-picker">' + staffPickerHtml(toIds, { noDefault: true }) + '</div></div>' +
        '</div>' +
        sec('progress', '本周进展', true,
          '区分客户 / 项目描述工作总结，1、某某客户/项目，完成XX工作；2、某某客户/项目，完成XX工作。',
          r && r.progress, 160, '请输入') +
        sec('unfinished', '本周未完成', false,
          '区分客户 / 项目描述工作待办，1、某某客户/项目，XX工作待办；2、某某客户/项目，XX工作待办。',
          r && r.unfinished, 120, '请输入') +
        sec('nextPlan', '下周工作计划', true,
          '区分客户 / 项目描述工作规划，1、某某客户/项目，计划XX工作；2、某某客户/项目，计划XX工作。',
          r && r.nextPlan, 160, '请输入') +
        sec('other', '其他事项', false, '', r && r.other, 100, '请输入') +
      '</div></div>' +
      modalFoot(
        '<button type="button" class="btn btn-ghost" data-action="workreport-copy">' + icon('copy') + '复制文本</button>' +
        '<button type="button" class="btn btn-ghost" data-action="workreport-generate" title="按客户 / 项目重新归并本周安排（会覆盖下面三段）">' + icon('book') + '重新生成</button>' +
        '<button type="button" class="btn" data-action="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-action="workreport-save">保存周报</button>',
        r ? '<button type="button" class="btn btn-danger" data-action="workreport-del">' + icon('trash') + '删除</button>' : ''
      ) +
    '</form>';
  return html;
}

function openWorkReport(weekKey) {
  const ws = workReportWeekKey(weekKey);
  openModal(workReportHtml(ws), 'xl');
  modalMaximize();
  /* 打开就是一份写好的周报：这一周还没保存过，就按工作安排自动生成三段，
     人只需要改字；不想用这份草稿，点「重新生成」或直接清空重写。 */
  workReportAutoFill(ws);
}
/* 只在「这一周还没有周报」且字段为空时填：不覆盖已保存内容，
   也不覆盖弹窗草稿恢复出来的输入。 */
function workReportAutoFill(weekStart) {
  const form = document.getElementById('formWorkReport');
  if (!form || workReportOf(weekStart)) return false;
  const st = form.querySelector('[data-wr-state]');
  const d = workReportDraft(weekStart);
  if (!d.progress && !d.unfinished && !d.nextPlan) {
    if (st) st.textContent = '本周暂无工作安排，可手动填写';
    return false;
  }
  let n = 0;
  ['progress', 'unfinished', 'nextPlan'].forEach(k => {
    const ta = form.querySelector('textarea[name="' + k + '"]');
    if (!ta || String(ta.value || '').trim()) return;
    /* 下周还没排安排时也给一句占位说明：模板里这一栏必填，
       留空会卡在保存校验上，人还得自己想一句。 */
    const text = d[k] || (k === 'nextPlan' ? '（下周暂无已排安排）' : '');
    if (!text) return;
    workReportSetField(form, k, text);
    n++;
  });
  if (st && n) st.textContent = '已按本周安排自动生成 · 尚未保存';
  if (n) {
    workReportGrowFields(form);
    /* 自动填完的内容也按只读预览呈现，要改再点各段工具栏的「编辑」 */
    if (typeof markdownPreviewFilled === 'function') markdownPreviewFilled(form);
  }
  return n > 0;
}
/* 保存 / 删除后工具栏那枚小绿点立刻跟上，不用等整页重绘 */
function syncWorkReportBtn() {
  const btn = document.querySelector('.wk-report-btn');
  if (!btn) return;
  const has = (DATA.workreports || []).some(r => r.weekStart === btn.dataset.week);
  const dot = btn.querySelector('.wk-report-dot');
  if (has && !dot) {
    btn.insertAdjacentHTML('beforeend', '<i class="wk-report-dot" title="这一周已保存周报"></i>');
  } else if (!has && dot) dot.remove();
}

function workReportSetField(form, name, value) {
  const ta = form && form.querySelector('textarea[name="' + name + '"]');
  if (!ta) return;
  ta.value = value || '';
  try { if (typeof MD !== 'undefined' && MD.setMode) MD.setMode(ta, false); } catch (e) { /* 预览态回编辑态失败也不影响值 */ }
}
/* 自动生成的内容比手写的长，默认 160px 高的编辑器会把后半段藏进滚动条：
   按实际内容把编辑区撑开（上限 460px，再多还是给滚动）。 */
function workReportGrowFields(form) {
  if (!form) return;
  form.querySelectorAll('textarea[data-md]').forEach(ta => {
    try {
      if (!ta.offsetParent) return;                       // 预览态量不到高度，跳过
      const h = Math.min(Math.max(ta.scrollHeight + 4, 120), 460);
      if (h > 0) { ta.style.height = h + 'px'; ta.style.minHeight = h + 'px'; }
    } catch (e) { /* 尺寸算不出来就按原样 */ }
  });
}

async function workReportSave() {
  const form = document.getElementById('formWorkReport');
  if (!form) return;
  const weekStart = form.dataset.week || workReportWeekKey();
  const get = name => {
    const el = form.querySelector('[name="' + name + '"]');
    return el ? String(el.value || '').trim() : '';
  };
  const title = get('title');
  const progress = get('progress');
  const nextPlan = get('nextPlan');
  if (!title) { toast('周报标题不能为空', 'warn'); return; }
  if (!progress) { toast('「本周进展」是模板必填项', 'warn'); return; }
  if (!nextPlan) { toast('「下周工作计划」是模板必填项', 'warn'); return; }
  const toIds = Array.from(form.querySelectorAll('input[name="staffIds"]:checked'))
    .map(x => x.value).filter(personById);
  const toNames = toIds.map(personName).filter(Boolean).join('、');
  let r = DATA.workreports.find(x => x.weekStart === weekStart);
  if (!r) {
    r = { id: uid(), weekStart: weekStart, createdAt: Date.now() };
    DATA.workreports.push(r);
  }
  Object.assign(r, {
    weekEnd: toKey(addDays(fromKey(weekStart), 6)),
    title: title, reportAt: workReportPeriodText(weekStart),
    toIds: toIds, toNames: toNames,
    progress: progress, unfinished: get('unfinished'),
    nextPlan: nextPlan, other: get('other'),
    updatedAt: Date.now()
  });
  const ok = await save();
  form.dataset.rid = r.id;
  const st = form.querySelector('[data-wr-state]');
  if (st) st.textContent = '已保存 · ' + fmtTime(r.updatedAt);
  syncWorkReportBtn();
  if (ok !== false) toast('周报已保存');
  return r;
}

async function workReportGenerate() {
  const form = document.getElementById('formWorkReport');
  if (!form) return;
  const weekStart = form.dataset.week || workReportWeekKey();
  const d = workReportDraft(weekStart);
  if (!d.progress && !d.unfinished && !d.nextPlan) {
    toast('这一周还没有可用的工作安排，先排几条再来生成', 'warn');
    return;
  }
  const filled = ['progress', 'unfinished', 'nextPlan'].some(k => {
    const ta = form.querySelector('textarea[name="' + k + '"]');
    return ta && String(ta.value || '').trim();
  });
  if (filled && !(await askConfirm('从本周安排生成会覆盖已填写的三段内容，继续吗？'))) return;
  workReportSetField(form, 'progress', d.progress);
  workReportSetField(form, 'unfinished', d.unfinished);
  workReportSetField(form, 'nextPlan', d.nextPlan || '（下周暂无已排安排）');
  const st = form.querySelector('[data-wr-state]');
  if (st) st.textContent = '已按本周安排重新生成 · 尚未保存';
  workReportGrowFields(form);
  if (typeof markdownPreviewFilled === 'function') markdownPreviewFilled(form);
  toast('已按本周安排生成草稿，要看原文点各段「编辑」');
}

function workReportPlainText() {
  const form = document.getElementById('formWorkReport');
  if (!form) return '';
  const get = name => {
    const el = form.querySelector('[name="' + name + '"]');
    return el ? String(el.value || '').trim() : '';
  };
  const weekStart = form.dataset.week || workReportWeekKey();
  const toIds = Array.from(form.querySelectorAll('input[name="staffIds"]:checked'))
    .map(x => x.value).filter(personById);
  const to = toIds.map(personName).filter(Boolean).join('、');
  return [
    get('title') || WORKREPORT_TITLE,
    '汇报时间：' + workReportPeriodText(weekStart),
    '汇报给：' + (to || '—'),
    '',
    '【本周进展】', get('progress') || '—',
    '',
    '【本周未完成】', get('unfinished') || '—',
    '',
    '【下周工作计划】', get('nextPlan') || '—',
    '',
    '【其他事项】', get('other') || '—'
  ].join('\n');
}

async function workReportCopy() {
  const text = workReportPlainText();
  if (!text) return;
  await copyText(text, '周报文本已复制');
}

async function workReportDelete() {
  const form = document.getElementById('formWorkReport');
  if (!form) return;
  const weekStart = form.dataset.week || workReportWeekKey();
  if (!(await askConfirm('删除这一周的周报？删除后不可恢复。'))) return;
  DATA.workreports = (DATA.workreports || []).filter(r => r.weekStart !== weekStart);
  await save();
  closeModal();
  syncWorkReportBtn();
  toast('周报已删除');
}
