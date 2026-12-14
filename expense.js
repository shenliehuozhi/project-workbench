/* 项目工作台 · 报销跟踪（只记自己的费用，核心是不遗漏该报的钱）
 *
 * 状态流：draft 初记 → submit 待提单 → submitted 待打印（已提单）
 *         → printed 已打印 → approved 通过待到账 / rejected 不通过（回 submit 重提） → paid 已到账
 *         旁支：noneed 无需报销（可以恢复跟踪）
 * 「识别发票」是一步，不是一个可以随时忽略的按钮：初记这一格只给「识别发票」，
 * 认了票（初记 → 待提单）或者点「跳过识别」（同样进待提单），才轮得到「标记已提单」。
 * 这样界面上的按钮永远只有「当前这一步 + 纠错动作」，不会一次把整条流程都摆出来。
 * 不做审批流：审批结果只是回填的外部事实。到账才算结束。
 * 初记只要一句话 + 大概金额；发票到位后用本地 OCR 提取字段人工核对回填。
 *
 * 「什么阶段能做什么」只在 EXP_STAGES 里定义一次，列表行按钮、详情按钮、
 * 动作守卫都读这张表 —— 界面上看得到的按钮，动作层一定放行；看不到的，
 * 就算被别处调用也会被拦下并说明该先做什么。
 */
'use strict';

const EXPENSE_STATUS = {
  draft:     { label: '初记',       cls: 'es-draft',     hint: '这一步先识别发票：金额、票号、日期和行程都自动填；这张真没票，就在识别弹窗里「跳过识别」' },
  submit:    { label: '待提单',     cls: 'es-submit',    hint: '可以提单了：填单号把单交上去；交上去后发票就锁定了' },
  /* 「已提单」是动作，落到的状态是待打印：单子在系统里了，纸还没打印贴票 */
  submitted: { label: '待打印',     cls: 'es-submitted', hint: '单已提，把报销单打印出来贴票交财务，交完标记已打印' },
  printed:   { label: '已打印',     cls: 'es-printed',   hint: '纸单交了，等审批结果回来回填' },
  approved:  { label: '通过待到账', cls: 'es-approved',  hint: '审批过了，钱到账后登记' },
  rejected:  { label: '不通过',     cls: 'es-rejected',  hint: '没通过：看原因，改完重新提单' },
  paid:      { label: '已到账',     cls: 'es-paid',      hint: '已结清，这笔结束' },
  noneed:    { label: '无需报销',   cls: 'es-noneed',    hint: '已归档，不报销了' }
};

/* 动作清单：row 表示「可以出现在列表行上」，但行上最终只留当前这一步的 step + 编辑，
   其余（补票、纠错）都收进详情，免得一行摆一排按钮还让人猜哪个是下一步。 */
const EXP_OPS = {
  invoice:  { label: '识别发票', row: true,  icon: 'receipt',
              title: '识别发票：上传发票 / 行程单，自动更新金额、发票号和日期' },
  /* 跳过识别不是行上的动作：点了「识别发票」，在识别弹窗里才给这个出口 ——
     先看到「这里能扫票」，扫不了 / 没有票，再从弹窗里往下走「跳过」。 */
  skipinv:  { label: '跳过识别', ocr: true,
              title: '这张没有发票：跳过识别这一步，进入待提单（之后补票要撤回提单）' },
  submit:   { label: '标记已提单', row: true,  primary: true },
  printed:  { label: '标记已打印', row: true,  primary: true },
  resubmit: { label: '重新提单',   row: true,  primary: true },
  approve:  { label: '记审批结果', row: true,  primary: true },
  paid:     { label: '登记到账',   row: true,  primary: true },
  edit:     { label: '编辑',       row: true,  icon: 'edit' },
  unprint:  { label: '撤销打印' },
  withdraw: { label: '撤回提单' },
  unpay:    { label: '撤销到账' },
  noneed:   { label: '无需报销' },
  restore:  { label: '恢复跟踪' },
  del:      { label: '删除', danger: true, row: true, icon: 'trash',
              title: '删除这笔费用：发票明细和上传的原件会一起删除，不可恢复' }
};

/* 每个阶段：能做什么（ops）、这一步要做的动作（step）、这一步的目标（goal）、做完进入哪一步（to）。
   step 决定谁是主按钮，ops 的顺序就是按钮顺序：主操作放前面，纠错类放最后。 */
const EXP_STAGES = {
  draft:     { ops: ['invoice', 'skipinv', 'edit', 'noneed', 'del'], step: 'invoice', to: 'submit',
               goal: '先「识别发票」：金额、票号、日期、行程都会自动填上，认完自动进待提单；这张真没票，就在识别弹窗里点「跳过识别」' },
  submit:    { ops: ['submit', 'invoice', 'edit', 'noneed', 'del'], step: 'submit', to: 'submitted',
               goal: '把单交上去，回填单号和提单日期（还有票要补，先点「识别发票」）' },
  /* 单提上去只是进了系统，还要打印出来贴票交财务，纸单交出去了才算「已打印」 */
  submitted: { ops: ['printed', 'edit', 'withdraw'], step: 'printed', to: 'printed',
               goal: '打印报销单、贴票交给财务，交完标记已打印' },
  printed:   { ops: ['approve', 'unprint', 'edit', 'withdraw'], step: 'approve', to: 'approved',
               goal: '纸单交了，等审批结果回来回填「通过 / 不通过」' },
  approved:  { ops: ['paid', 'withdraw', 'edit'], step: 'paid', to: 'paid',
               goal: '等报销款到账，到账后登记日期与金额' },
  rejected:  { ops: ['resubmit', 'invoice', 'edit', 'noneed', 'del'], step: 'resubmit',
               goal: '按驳回原因改完，重新提单（不新建记录）' },
  paid:      { ops: ['unpay', 'edit'], step: '',
               goal: '已结清。金额记错了先「撤销到账」再改' },
  noneed:    { ops: ['restore', 'del'], step: '',
               goal: '已归档。想继续报就「恢复跟踪」' }
};

/* 越级操作的具体说明：比「此阶段不可用」有用得多，直接告诉人先点哪儿 */
const EXP_BLOCK = {
  submit: {
    draft: '这一步先点「识别发票」；这张没票，就在识别弹窗里点「跳过识别」，进到待提单再提单',
    submitted: '这笔已经提过单了，正在等审批；要改单号先「撤回提单」',
    approved: '审批已通过，不用再提单；等钱到账后登记即可',
    paid: '这笔已到账结束，不需要提单',
    noneed: '这笔已归档为无需报销，想继续报先「恢复跟踪」'
  },
  /* 跳过识别只对「初记」有意义：跳过就进待提单，别的阶段没这一步可跳 */
  skipinv: {
    submit: '已经跳过识别、进到待提单了，接着填单号提单',
    submitted: '单已经提上去了，发票也随单交了，没有可跳的步骤',
    printed: '单已经打印、发票也随单交了，没有可跳的步骤',
    approved: '审批已通过，没有可跳的步骤',
    rejected: '这笔没通过，改完重新提单；要补票直接「识别发票」',
    paid: '已到账，这笔结束了',
    noneed: '这笔已归档为无需报销'
  },
  approve: {
    draft: '还没提单，先「标记已提单」',
    submit: '还没提单，先「标记已提单」',
    submitted: '单还没打印，先「标记已打印」再等审批',
    rejected: '这笔上次没通过，改完「重新提单」再等审批',
    approved: '审批结果已经记过了',
    paid: '已到账，这笔结束了',
    noneed: '这笔已归档为无需报销'
  },
  /* 打印这一步只有「单已提、还没打印」时有意义 */
  printed: {
    draft: '还没提单，先「标记已提单」',
    submit: '还没提单，先「标记已提单」',
    printed: '已经标记过「已打印」了，接下来等审批结果',
    approved: '审批已经出结果了，不用再标打印',
    rejected: '这笔没通过，改完重新提单后再打印',
    paid: '已到账，这笔结束了',
    noneed: '这笔已归档为无需报销'
  },
  unprint: {
    draft: '还没打印过', submit: '还没打印过', rejected: '还没打印过',
    paid: '已到账，不能改打印状态', noneed: '这笔已归档为无需报销'
  },
  paid: {
    draft: '还没提单，等审批通过后才能登记到账',
    submit: '还没提单，先「标记已提单」',
    submitted: '还没打印、也还没审批，先「标记已打印」',
    printed: '审批还没出结果，先「记审批结果」',
    rejected: '这笔没通过，先重新提单',
    paid: '已经登记过到账了',
    noneed: '这笔已归档为无需报销'
  },
  /* 发票是随单一起交上去的凭证：提单之后单子已经出去了，卡面再改就对不上纸面，
     所以要补票 / 换票只能先「撤回提单」把单收回来，回到待提单再改。 */
  invoice: {
    submitted: '发票随单交上去了，已锁定；要补票 / 换票先「撤回提单」',
    printed: '单已打印、发票也随单交了，已锁定；要补票 / 换票先「撤回提单」',
    approved: '发票随单交上去了，审批也过了；要补票 / 换票先「撤回提单」再重走',
    paid: '已到账，金额已结清；要补票先「撤销到账」',
    noneed: '这笔已归档为无需报销'
  },
  withdraw: { draft: '还没提单，没有可撤回的', submit: '还没提单，没有可撤回的',
              paid: '已到账，不能撤回提单' },
  unpay:    { draft: '还没到账', submit: '还没到账', submitted: '还没到账', printed: '还没到账',
              approved: '还没登记到账', rejected: '还没到账', noneed: '这笔没报销过' },
  restore:  { draft: '本来就在跟踪中', submit: '本来就在跟踪中', submitted: '本来就在跟踪中',
              printed: '本来就在跟踪中', approved: '本来就在跟踪中', rejected: '本来就在跟踪中',
              paid: '已到账结束，不能恢复' },
  del:      {} /* 全部阶段都放行；删除入口由 expenseOps() 统一挂上 */
};

/* 需要盯着的「未结束」状态：默认视图，确保不遗漏 */
const EXPENSE_OPEN = ['draft', 'submit', 'submitted', 'printed', 'approved', 'rejected'];
const EXPENSE_CAT = {
  travel:  { label: '交通' },
  hotel:   { label: '住宿' },
  meal:    { label: '餐饮' },
  local:   { label: '市内交通' },
  toll:    { label: '过路停车' },
  other:   { label: '其他' }
};
/* 识别来源：告诉人这张票的数字是从哪来的，核对时心里有数 */
const EXP_INV_SRC = {
  text:   '文本层直读', pdf: '文本层直读', qr: '二维码直读',
  ofd:    'OFD 文字直读', ocr: '本地 OCR', manual: '手工填写',
  file:   '文件名兜底', import: '报销单导入'
};
/* 行程单按交通工具分类，详情里用它在「从哪到哪」前面点一下是什么车 */
const EXP_TRIP_KIND = {
  flight: { label: '航班',   cls: 'is-flight' },
  train:  { label: '火车',   cls: 'is-train' },
  ride:   { label: '网约车', cls: 'is-ride' },
  metro:  { label: '地铁',   cls: 'is-metro' },
  toll:   { label: '通行费', cls: 'is-toll' },
  other:  { label: '行程',   cls: '' }
};
const expRound = n => Math.round((Number(n) || 0) * 100) / 100;
const expFileSize = n => {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
  if (v >= 1024) return Math.round(v / 1024) + ' KB';
  return v + ' B';
};

/* 一张报销单经常含多张发票（高铁 + 打车 + 住宿），金额按发票合计。
   老记录只有单张发票字段，这里兼容成一条虚拟发票，不用改历史数据。 */
function expenseInvoices(e) {
  if (!e) return [];
  if (Array.isArray(e.invoices) && e.invoices.length) return e.invoices;
  if (e.invoiceNo || e.invoiceDate || Number(e.invoiceAmount) > 0) {
    return [{
      id: 'legacy', no: e.invoiceNo || '', date: e.invoiceDate || '',
      amount: Number(e.invoiceAmount) > 0 ? Number(e.invoiceAmount) : 0,
      seller: '', source: 'manual', fileName: '', attId: '', raw: '', legacy: true
    }];
  }
  return [];
}
/* 跨费用发票查重：同一张票被记进两笔费用，月底对账才发现就晚了。
   发票号是票的唯一标识，拿它当主键；金额和日期只用来标「完全同一张」和给人核对，
   不参与命中判断 —— 同一张票在两笔里金额录得不一样，恰恰最该报出来。
   只看别的费用：本笔费用内的号码重复由清单编辑器自己拦。 */
function expenseInvDupOf(no, amount, date, excludeId) {
  const code = String(no || '').trim();
  if (!code || typeof DATA === 'undefined' || !Array.isArray(DATA.expenses)) return null;
  for (const x of DATA.expenses) {
    if (!x || x.id === excludeId) continue;
    const v = expenseInvoices(x).find(z => String(z.no || '').trim() === code);
    if (!v) continue;
    return {
      expenseId: x.id,
      title: x.title || x.reportNo || '未命名费用',
      reportNo: String(x.reportNo || ''),
      amount: expRound(v.amount),
      date: String(v.date || ''),
      exact: expRound(v.amount) === expRound(amount) && String(v.date || '') === String(date || '')
    };
  }
  return null;
}
/* 红条在识别清单和费用详情里长得一样，文案也只维护这一处 */
function expInvDupHtml(dup) {
  if (!dup) return '';
  return '<div class="exp-inv-dup' + (dup.exact ? ' is-exact' : '') + '">' + icon('alert') +
    '<span>发票号已在费用「' + esc(dup.title) + '」里（' + expenseMoney(dup.amount) +
    (dup.date ? ' · ' + esc(dup.date) : '') + (dup.reportNo ? ' · ' + esc(dup.reportNo) : '') + '）' +
    (dup.exact ? '，金额日期都一致' : '，号码相同但金额 / 日期有出入，请核对') + '</span></div>';
}
/* 发票合计：只算填了金额的；一张都没填（还在初记）就回落大概金额。
   行程单默认不进合计——滴滴/地铁的发票会另开一张，算两遍就重复报销了；
   只有标了 asInvoice 的（航空电子客票行程单这类唯一凭证）才计入。 */
function expenseTrips(e) {
  return (e && Array.isArray(e.trips)) ? e.trips : [];
}
function expenseTripMoney(e) {
  return expRound(expenseTrips(e).reduce((n, t) =>
    n + (t.asInvoice && Number(t.amount) > 0 ? Number(t.amount) : 0), 0));
}
/* 乘车时间：票面写的是发车时刻，和「开票日期」常常不是同一天（8/24 的车 9/1 才开票），
   所以日期必须一起显示，只给个 08:46 会让人以为是开票当天。 */
function expTripWhen(t) {
  if (!t) return '';
  const d = String(t.date || '');
  const time = String(t.time || '');
  const md = /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日' : '';
  if (!md && !time) return '';
  return (md + (time ? ' ' + time + ' 开' : '')).trim();
}
function expenseInvoiceTotal(e) {
  const inv = expenseInvoices(e).reduce((n, v) => n + (Number(v.amount) > 0 ? Number(v.amount) : 0), 0);
  return expRound(inv + expenseTripMoney(e));
}
function expenseInvoiceCount(e) {
  return expenseInvoices(e).length;
}
/* 行程坐标：{from:{lng,lat},to:{lng,lat},distance}。
   两头都定位成功（且落在国内）才存——只存一头，地图上就是一条断线，不如老实说「没路线」。 */
function expTripGeoOf(t) {
  const ok = g => g && isFinite(Number(g.lng)) && isFinite(Number(g.lat)) &&
    Number(g.lng) >= 73 && Number(g.lng) <= 136 && Number(g.lat) >= 3 && Number(g.lat) <= 54;
  if (!t || !t.geo || !ok(t.geo.from) || !ok(t.geo.to)) return null;
  return {
    from: { lng: Number(t.geo.from.lng), lat: Number(t.geo.from.lat) },
    to: { lng: Number(t.geo.to.lng), lat: Number(t.geo.to.lat) },
    distance: Number(t.geo.distance) > 0 ? Math.round(Number(t.geo.distance) * 10) / 10 : 0
  };
}
/* 报销单金额 vs 已识别发票合计：差一分钱也要说清楚。
   发票是「票面」、报销单是「报上去的数」，两者本来就该相等；
   不相等多半是漏票、多票、或者金额录错，提单前必须让人看见。
   返回 null 表示没得比（一边没数）或本来就一致。 */
function expAmountGap(invTotal, docAmount) {
  const inv = Number(invTotal) || 0;
  const doc = Number(docAmount) || 0;
  if (!(inv > 0) || !(doc > 0)) return null;
  const diff = expRound(inv - doc);
  if (Math.abs(diff) < 0.01) return null;
  return {
    inv: inv, doc: doc, diff: diff,
    more: diff > 0 ? 'inv' : 'doc',
    text: '发票合计 ' + expenseMoney(inv) + '，报销单 ' + expenseMoney(doc) +
      '，' + (diff > 0 ? '发票多 ' : '报销单多 ') + expenseMoney(Math.abs(diff))
  };
}

const expenseById = id => (DATA.expenses || []).find(x => x.id === id) || null;

/* ---------- 阶段规则：唯一的判断入口 ---------- */
function expenseStage(e) {
  const key = (e && EXP_STAGES[e.status]) ? e.status : 'draft';
  return { key, label: EXPENSE_STATUS[key].label, cls: EXPENSE_STATUS[key].cls,
    goal: EXP_STAGES[key].goal, ops: EXP_STAGES[key].ops, step: EXP_STAGES[key].step };
}
/* 全部行程（跨所有报销）：行程地图要一张图看全部，所以这里给一份统一的清单。
   排序和列表一致（新的在前）；key 用「费用 id + 行程 id」，没有 id 的老记录用下标兜底。 */
function expenseAllTrips() {
  const out = [];
  const seen = {};
  const add = (e, t, key) => {
    if (!t || (!t.from && !t.to)) return;
    /* 同一段可能既在行程单里、又挂在铁路票 / 通行费发票上：只画一遍 */
    const sig = [t.from, t.to, t.date || '', t.time || '', t.code || ''].join('|');
    if (seen[sig]) return;
    seen[sig] = 1;
    out.push({ e: e, t: t, key: key });
  };
  (DATA.expenses || []).forEach(e => {
    (Array.isArray(e.trips) ? e.trips : []).forEach((t, i) => {
      add(e, t, String(e.id || 'E') + ':' + String(t.id || ('#' + i)));
    });
    /* 发票自带的行程（铁路票「广州南站→明珠站」、通行费入口→出口）：
       它们挂在各张发票的 trip 字段上，没有单独进 e.trips。
       用户看到票面上写着行程，就该能在「行程地图」上找到它，不然等于白记。 */
    (Array.isArray(e.invoices) ? e.invoices : []).forEach((v, i) => {
      const t = v && v.trip;
      if (!t || (!t.from && !t.to)) return;
      const invId = String(v.id || ('#' + i));
      add(e, {
        from: t.from || '', to: t.to || '', date: t.date || '', time: t.time || '',
        code: t.code || '', codeType: t.codeType || 'train', kind: 'train',
        source: 'invoice', invId: invId, amount: 0, geo: t.geo || null,
        /* 地图定位完要把坐标写回发票，否则下次打开又得现查一遍 */
        setGeo: geo => { if (v.trip) v.trip.geo = geo; }
      }, String(e.id || 'E') + ':inv:' + invId);
    });
  });
  out.sort((a, b) => String(b.t.date || b.e.date || '').localeCompare(String(a.t.date || a.e.date || '')));
  return out;
}
/* 当前这一步本身要做的动作：只有它是主按钮，其余都是配角。
   初记里已经有票（导入 / 恢复跟踪带过来的历史记录）就算发票这一步走完了，
   主按钮直接换成「标记已提单」，别让人再点一次识别。 */
function expenseStepOp(e) {
  const st = expenseStage(e);
  if (st.key === 'draft' && expenseInvoiceCount(e)) return 'submit';
  return st.step;
}
/* 初记里有票（导入 / 恢复跟踪带过来的历史记录）就算这一步已经做完，
   直接把「标记已提单」顶上来；没票就只给「识别发票」（跳过的出口在识别弹窗里）。 */
function expenseOps(e) {
  const ops = expenseStage(e).ops.slice();
  /* 删除不受阶段限制：已提单 / 已到账的记录也能删，列表行给垃圾桶图标、详情底部给红色按钮，
     两处都走同一条二次确认 + 附件清理逻辑。 */
  if (ops.indexOf('del') < 0) ops.push('del');
  if (!e || e.status !== 'draft' || !expenseInvoiceCount(e)) return ops;
  return ['submit', 'invoice'].concat(ops.filter(k => k !== 'invoice' && k !== 'skipinv'));
}
/* 这个阶段能做吗？不能的话 why 直接给下一步该点哪儿 */
function expenseCanDo(e, op) {
  if (!e) return { ok: false, why: '找不到这笔费用' };
  if (expenseOps(e).indexOf(op) >= 0) return { ok: true, why: '' };
  const st = expenseStage(e);
  const map = EXP_BLOCK[op] || {};
  const why = map[e.status] || ('「' + st.label + '」阶段没有这个操作。' + st.goal);
  return { ok: false, why };
}
/* 列表行只放「当前这一步」的动作 + 编辑：
   识别发票只在初记（它就是这一步）时上行；到了待提单 / 不通过，
   补票走详情里的发票区，行上不再多挂一个认不出来的图标。 */
function expenseRowOps(e) {
  const step = expenseStepOp(e);
  return expenseOps(e).filter(k => EXP_OPS[k] && EXP_OPS[k].row && (k !== 'invoice' || k === step));
}

/* 默认看未结束的；已到账 / 无需报销要显式切换状态才看得到 */
function expenseFiltered() {
  const all = (DATA.expenses || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const f = state.expenseStatus;
  let list = (!f || f === 'open') ? all.filter(e => EXPENSE_OPEN.indexOf(e.status) >= 0)
    : f === 'all' ? all : all.filter(e => e.status === f);
  const kw = String(state.expenseKeyword || '').trim().toLowerCase();
  if (kw) list = list.filter(e => [e.title, e.note, e.reportNo, e.invoiceNo, (EXPENSE_CAT[e.category] || {}).label]
    .concat(expenseInvoices(e).map(v => v.no))
    .some(v => String(v || '').toLowerCase().indexOf(kw) >= 0));
  return list;
}

function expenseAmount(e) {
  const total = expenseInvoiceTotal(e);
  if (total > 0) return total;
  const n = Number((e.invoiceAmount != null && e.invoiceAmount !== '') ? e.invoiceAmount : e.amount);
  return Number.isFinite(n) && n > 0 ? expRound(n) : 0;
}
const expenseMoney = n => '¥' + (Number(n) || 0).toFixed(2);

/* 顶部统计：各未结束状态的笔数与金额 */
function expenseStats() {
  const all = DATA.expenses || [];
  const by = k => all.filter(e => e.status === k);
  const sum = arr => arr.reduce((n, e) => n + expenseAmount(e), 0);
  return {
    draft:     { n: by('draft').length,     money: sum(by('draft')) },
    submit:    { n: by('submit').length,    money: sum(by('submit')) },
    rejected:  { n: by('rejected').length,  money: sum(by('rejected')) },
    submitted: { n: by('submitted').length, money: sum(by('submitted')) },
    printed:   { n: by('printed').length,   money: sum(by('printed')) },
    approved:  { n: by('approved').length,  money: sum(by('approved')) },
    paid:      { n: by('paid').length,      money: sum(by('paid')) },
    open:      { n: all.filter(e => EXPENSE_OPEN.indexOf(e.status) >= 0).length,
                 money: sum(all.filter(e => EXPENSE_OPEN.indexOf(e.status) >= 0)) }
  };
}

function expenseChipsHtml() {
  const st = expenseStats();
  const item = (k, label, n, money) => '<button type="button" class="exp-chip' +
    ((state.expenseStatus || 'open') === k ? ' is-on' : '') + (n ? '' : ' is-zero') +
    '" data-action="expense-filter" data-value="' + k + '">' + label +
    (n != null ? '<b>' + n + '</b>' : '') +
    (money ? '<i>' + expenseMoney(money) + '</i>' : '') + '</button>';
  return '<div class="exp-chips">' +
    item('open', '未结束', st.open.n, st.open.money) +
    item('draft', '初记', st.draft.n, st.draft.money) +
    item('submit', '待提单', st.submit.n, st.submit.money) +
    item('rejected', '不通过', st.rejected.n, st.rejected.money) +
    item('submitted', '待打印', st.submitted.n, st.submitted.money) +
    item('printed', '待审批', st.printed.n, st.printed.money) +
    item('approved', '待到账', st.approved.n, st.approved.money) +
    item('paid', '已到账', st.paid.n, st.paid.money) +
    item('all', '全部') +
    '</div>';
}

/* 动作 → data-action：同一个「编辑」在列表行和详情里入口不同 */
const EXP_OP_ACTION = {
  invoice: 'expense-ocr', skipinv: 'expense-skip-invoice', submit: 'expense-submit', resubmit: 'expense-submit',
  printed: 'expense-printed', unprint: 'expense-unprint',
  approve: 'expense-approve', paid: 'expense-paid', edit: 'expense-edit',
  withdraw: 'expense-withdraw', unpay: 'expense-unpay', noneed: 'expense-noneed',
  restore: 'expense-restore', del: 'expense-del'
};
/* where：row 列表行（只用常用动作）/ detail 详情（含纠错动作）
   isStep：是不是「当前这一步」自己的动作 —— 只有它用主按钮的样子 */
function expenseOpBtnHtml(e, op, where, isStep) {
  const o = EXP_OPS[op];
  if (!o) return '';
  const act = op === 'edit' && where === 'detail' ? 'expense-edit-from-detail' : EXP_OP_ACTION[op];
  const id = ' data-id="' + e.id + '"';
  /* 非主步骤的动作用图标收起来；这一步的主按钮必须带文字，图标认不出「识别发票」 */
  if (o.icon && where === 'row' && !isStep) {
    return '<button type="button" class="icon-btn exp-row-icon exp-row-' + op + '" data-action="' + act + '"' + id +
      ' title="' + esc(o.title || o.label) + '">' + icon(o.icon) + '</button>';
  }
  const hot = !!(isStep || o.primary);
  const cls = o.danger ? 'btn btn-sm btn-danger' : hot ? 'btn btn-sm btn-primary' : 'btn btn-sm';
  const lead = o.icon ? icon(o.icon)
    : (hot && ['submit', 'resubmit', 'approve', 'paid', 'printed'].indexOf(op) < 0 ? icon('check') : '');
  return '<button type="button" class="' + cls +
    '" data-action="' + act + '"' + id + (o.title ? ' title="' + esc(o.title) + '"' : '') + '>' +
    lead + esc(o.label) + '</button>';
}

/* 列表用表格平铺：一行一笔费用，扫一眼就能看出「哪笔还没提单 / 还没到账」。
   卡片一屏放不下几笔，金额和状态还要来回看，不如按列对齐。 */
function expenseRowHtml(e) {
  const m = EXPENSE_STATUS[e.status] || EXPENSE_STATUS.draft;
  const p = e.projectId ? (typeof projectById === 'function' ? projectById(e.projectId) : null) : null;
  const amt = expenseAmount(e);
  const inv = expenseInvoices(e);
  const diff = e.paidAmount != null && e.paidAmount !== '' ? (Number(e.paidAmount) - amt) : null;
  const meta = [];
  meta.push(esc((EXPENSE_CAT[e.category] || {}).label || e.category || '其他'));
  if (p) meta.push(esc(p.name));
  if (e.note) meta.push(esc(e.note));
  /* 按钮完全由阶段规则生成：这个阶段不该有的动作，这里根本不会出现。
     顺序固定成「跳过 / 次要动作 → 当前这一步的主操作 → 铅笔」：
     主操作压在最右（鼠标最顺手），图标类工具动作放最后。 */
  const ops = expenseRowOps(e);
  const step = expenseStepOp(e);
  const rank = k => (k === step ? 1 : (EXP_OPS[k] || {}).icon ? 2 : 0);
  const acts = ops.slice().sort((a, b) => rank(a) - rank(b))
    .map(k => expenseOpBtnHtml(e, k, 'row', k === step));
  /* 已结束的行没有动作按钮，给个「已结束」占位，别让操作列空着像坏了 */
  if (!acts.some(h => h && h.indexOf('btn-primary') >= 0) && (e.status === 'paid' || e.status === 'noneed'))
    acts.unshift('<span class="exp-row-end" title="这笔已结束，纠错动作在详情里">已结束</span>');
  return '<tr class="exp-row exp-row-' + e.status + '" data-action="expense-detail" data-id="' + e.id + '">' +
    '<td class="c-date">' + esc(e.date || '—') + '</td>' +
    '<td class="c-title"><div class="exp-t">' + esc(e.title || '（未填写说明）') + '</div>' +
      '<div class="exp-t-sub">' + meta.join('<i>·</i>') + '</div></td>' +
    '<td class="c-inv">' + (inv.length
      ? '<span class="exp-inv-n">' + inv.length + ' 张</span>' +
        (inv.length === 1 && inv[0].no ? '<span class="exp-inv-no" title="' + esc(inv[0].no) + '">' + esc(inv[0].no) + '</span>' : '')
      : '<span class="exp-inv-none">—</span>') + '</td>' +
    '<td class="c-amt"><b>' + expenseMoney(amt) + '</b>' +
      (diff !== null && Math.abs(diff) > 0.01
        ? '<i class="exp-amt-diff is-gap">到账 ' + expenseMoney(e.paidAmount) + ' · 差 ' + expenseMoney(diff) + '</i>' : '') + '</td>' +
    '<td class="c-status"><span class="exp-status ' + m.cls + '">' + m.label + '</span>' +
      expenseRowFlowHtml(e) + '</td>' +
    '<td class="c-no">' + (e.reportNo ? esc(e.reportNo) : '<span class="exp-inv-none">—</span>') +
      (e.submitDate ? '<i>' + esc(e.submitDate) + '</i>' : '') + '</td>' +
    '<td class="c-acts"><div class="exp-row-acts">' + acts.join('') + '</div></td>' +
    '</tr>';
}

function expenseTableHtml(list) {
  return '<div class="exp-table-wrap"><table class="exp-table"><thead><tr>' +
      '<th class="c-date">日期</th><th class="c-title">费用说明</th><th class="c-inv">发票</th>' +
      '<th class="c-amt">金额</th><th class="c-status">状态</th><th class="c-no">报销单号</th>' +
      '<th class="c-acts">操作</th>' +
    '</tr></thead><tbody>' + list.map(expenseRowHtml).join('') + '</tbody></table></div>' +
    '<div class="exp-table-tip">点任意一行看详情：发票原件、报销单、审批与到账都在这笔费用里</div>';
}

function expenseBody() {
  const list = expenseFiltered();
  const st = expenseStats();
  const kw = state.expenseKeyword || '';
  const head = '<div class="exp-kpis">' +
    '<div class="exp-kpi"><span>初记</span><b>' + st.draft.n + '</b><i>' + expenseMoney(st.draft.money) + '</i></div>' +
    '<div class="exp-kpi"><span>待提单</span><b>' + st.submit.n + '</b><i>' + expenseMoney(st.submit.money) + '</i></div>' +
    '<div class="exp-kpi"><span>不通过待重提</span><b>' + st.rejected.n + '</b><i>' + expenseMoney(st.rejected.money) + '</i></div>' +
    '<div class="exp-kpi"><span>待打印</span><b>' + st.submitted.n + '</b><i>' + expenseMoney(st.submitted.money) + '</i></div>' +
    '<div class="exp-kpi"><span>已打印待批</span><b>' + st.printed.n + '</b><i>' + expenseMoney(st.printed.money) + '</i></div>' +
    '<div class="exp-kpi"><span>通过待到账</span><b>' + st.approved.n + '</b><i>' + expenseMoney(st.approved.money) + '</i></div>' +
    '<div class="exp-kpi is-done"><span>已到账</span><b>' + st.paid.n + '</b><i>' + expenseMoney(st.paid.money) + '</i></div>' +
    '</div>';
  const tripN = expenseAllTrips().length;
  const bar = '<div class="exp-toolbar">' + expenseChipsHtml() +
    '<div class="exp-tools-right">' +
      /* 行程地图是「所有行程一张图」的入口：不在每笔详情里各开一张小地图 */
      '<button class="btn btn-sm exp-tmap-btn' + (tripN ? '' : ' is-zero') + '" data-action="expense-trip-map"' +
        ' title="把每笔报销里的行程都画在同一张高德地图上">' + icon('map') + '行程地图' +
        (tripN ? '<i>' + tripN + '</i>' : '') + '</button>' +
      '<button class="btn btn-sm" data-action="expense-import" title="在本机解析公司报销单 PDF：提取单号 / 金额 / 日期 / 发票号，核对后建一条报销跟踪记录（不上传、不提交公司系统）">' + icon('upload') + '从报销单导入</button>' +
      '<div class="exp-search"><input type="search" id="expKeyword" value="' + esc(kw) +
        '" placeholder="搜说明 / 单号 / 项目" data-exp-search></div></div></div>';
  const cards = list.length
    ? expenseTableHtml(list)
    : '<div class="exp-empty">这里没有费用。花了一笔就先记下来；记完这一步是「识别发票」，扫票会自动带出金额、票号和行程。</div>';
  return '<div class="exp-page" id="expPage">' + head + bar + cards + '</div>';
}

/* 局部刷新：只换列表与 chips，不整页 render，免得滚动和搜索框焦点跑掉 */
function refreshExpense() {
  const page = document.getElementById('expPage');
  if (!page || state.view !== 'expense') { render(); return; }
  const sc = document.getElementById('content');
  const y = sc ? sc.scrollTop : 0;
  const kwInput = document.getElementById('expKeyword');
  const kw = kwInput ? kwInput.value : state.expenseKeyword;
  state.expenseKeyword = kw;
  page.innerHTML = expenseBody().replace(/^<div class="exp-page" id="expPage">/, '').replace(/<\/div>$/, '');
  if (sc) sc.scrollTop = y;
}

/* ---------- 表单 ---------- */
function expenseFormHtml(d) {
  d = d || {};
  /* 单交上去以后金额也是单子上的数：不能再在编辑里改，改票 / 改金额都得先撤回 */
  const amtLocked = !!(d.id && ['submitted', 'printed', 'approved', 'paid'].indexOf(d.status) >= 0);
  const projOpts = ['<option value="">不关联项目</option>'].concat((DATA.projects || []).map(p =>
    '<option value="' + esc(p.id) + '"' + (p.id === d.projectId ? ' selected' : '') + '>' + esc(p.name) + '</option>')).join('');
  return '<form id="formExpense" onsubmit="return false">' +
    '<input type="hidden" name="id" value="' + esc(d.id || '') + '">' +
    '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label>费用说明 <span class="req">*</span></label>' +
        '<input name="title" required value="' + esc(d.title || '') + '" placeholder="一句话说清这笔钱花在哪，比如「杭州客户现场高铁票」"></div>' +
      '<div class="field"><label>费用日期</label><input type="date" name="date" value="' + esc(d.date || todayKey()) + '"></div>' +
      '<div class="field"><label>大概金额</label><input type="number" step="0.01" min="0" name="amount"' +
        (amtLocked ? ' readonly title="已提单，金额随单锁定；要改用「撤回提单」"' : '') +
        ' class="' + (amtLocked ? 'is-locked' : '') + '" value="' + esc(d.amount != null ? d.amount : '') +
        '" placeholder="可以先填大概，发票到了再核对"></div>' +
      '<div class="field"><label>费用类型</label><select name="category">' + optionList(EXPENSE_CAT, d.category || 'travel') + '</select></div>' +
      '<div class="field"><label>关联项目</label><select name="projectId">' + projOpts + '</select></div>' +
      '<div class="field full"><label>备注</label><textarea name="note" rows="2" placeholder="选填，比如同行人、事由">' + esc(d.note || '') + '</textarea></div>' +
      (d.id ? '<div class="field full"><label>当前阶段</label>' +
        '<div class="exp-form-stage"><span class="exp-status ' + (EXPENSE_STATUS[d.status] || EXPENSE_STATUS.draft).cls + '">' +
          (EXPENSE_STATUS[d.status] || EXPENSE_STATUS.draft).label + '</span>' +
          '<i>' + esc((EXP_STAGES[d.status] || EXP_STAGES.draft).goal) + '</i></div>' +
        '<div class="field-hint">阶段只能靠动作推进，不能在这里直接改：发票锁没锁、单号清不清，都跟着动作一起变，免得出现「已提单却还是待提单的字段」。</div></div>' : '') +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary" data-action="expense-save">' + icon('check') + (d.id ? '保存修改' : '记下来') + '</button>') +
    '</form>';
}

function openExpenseForm(id, above) {
  const d = id ? expenseById(id) : null;
  const html = modalHead(d ? '编辑费用' : '记一笔费用',
    d ? '发票到了可点「识别发票」用本地 OCR 核对' : '先记一句话 + 大概金额就行，别遗漏');
  const full = html + expenseFormHtml(d);
  if (above) openModalAbove(full, true); else openModal(full, true);
}

/* 标记已提单弹窗：报销单号必填，顺手把报销单原件传上来（选 PDF 会自动读单号）；
 * 不通过重提时保留原金额，不新建费用。 */
function expenseSubmitHtml(e) {
  const again = e.status === 'rejected';
  const inv = expenseInvoices(e);
  const exclude = inv.map(v => v.attId).filter(Boolean);
  const atts = (typeof attBoxHtml === 'function')
    ? attBoxHtml('expense', e.id, {
        exclude: exclude,
        label: '上传报销单',
        hint: '报销单 PDF / 截图都能放这里；选 PDF 会顺手把单号读出来填到上面。本地解析，文件不外传',
        empty: '还没传报销单。传上来以后详情里能直接打开核对，不用再去翻文件夹。'
      })
    : '';
  const attN = typeof attachmentsOf === 'function'
    ? attachmentsOf('expense', e.id).filter(a => exclude.indexOf(a.id) < 0).length : 0;
  return '<div class="exp-step exp-sub">' +
    '<div class="exp-step-sum">费用：' + esc(e.title || '') + ' · ' + expenseMoney(expenseAmount(e)) +
      (inv.length ? ' · 发票 ' + inv.length + ' 张，合计 ' + expenseMoney(expenseInvoiceTotal(e)) : '') + '</div>' +
    '<div class="form-grid">' +
      '<div class="field"><label>报销单号 <span class="req">*</span></label>' +
        '<input id="expReportNo" value="' + esc(again ? '' : (e.reportNo || '')) + '" placeholder="内部报销系统的单号"></div>' +
      '<div class="field"><label>提单日期</label><input type="date" id="expSubmitDate" value="' + todayKey() + '"></div>' +
    '</div>' +
    (again ? '<div class="hint-bar">上一次没通过' + (e.reportNo ? '（原单号 ' + esc(e.reportNo) + '）' : '') +
      '，这次重提不会新建记录，原费用继续跟踪。</div>' : '') +
    '<div class="hint-bar">交上去以后进入「待打印」：把报销单打印出来、贴好发票交给财务，交完再点「标记已打印」，然后才等审批结果。</div>' +
    (inv.length ? '' : '<div class="hint-bar">还没有识别发票：金额只能按大概值报（建议先退出去点「识别发票」，票号、日期、行程会一起补齐）。' +
      '直接提单也行，但交上去以后发票就锁定了，要补票得先「撤回提单」。</div>') +
    '<div class="exp-sub-sec"><div class="exp-sub-sec-head">报销单原件' +
      '<span>' + (attN ? '点文件行上的「预览」可以直接核对' : '选 PDF 会自动读单号，并核对金额和发票合计') + '</span></div>' +
      '<div class="exp-sub-atts" id="expSubAtts">' + atts + '</div>' +
      '<div class="exp-sub-msg" id="expSubMsg" hidden></div>' +
    '</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary" data-action="expense-do-submit" data-id="' + e.id + '">' +
      (again ? '重新提单' : '标记已提单') + '</button>');
}

function expenseApproveHtml(e) {
  return '<div class="exp-step">' +
    '<div class="exp-step-sum">费用：' + esc(e.title || '') + ' · ' + expenseMoney(expenseAmount(e)) + '</div>' +
    '<div class="exp-approve-btns">' +
      '<button type="button" class="btn btn-primary" data-action="expense-do-approve" data-id="' + e.id + '" data-result="approved">' + icon('check') + '通过</button>' +
      '<button type="button" class="btn btn-danger" data-action="expense-do-approve" data-id="' + e.id + '" data-result="rejected">' + icon('x') + '不通过</button>' +
    '</div><div class="hint-bar">只记录结果，不走审批流。不通过会回到「待提单」，原费用继续，重新填单号再提。</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>');
}

function expensePaidHtml(e) {
  return '<div class="exp-step">' +
    '<div class="exp-step-sum">费用：' + esc(e.title || '') + ' · 申请 ' + expenseMoney(expenseAmount(e)) + '</div>' +
    '<div class="form-grid">' +
      '<div class="field"><label>到账日期</label><input type="date" id="expPaidDate" value="' + todayKey() + '"></div>' +
      '<div class="field"><label>到账金额</label><input type="number" step="0.01" min="0" id="expPaidAmount" value="' + esc(expenseAmount(e)) + '"></div>' +
      '<div class="field full"><label>备注</label><input id="expPaidNote" placeholder="选填，比如分次到账说明"></div>' +
    '</div><div class="hint-bar">金额不一致会记下差额；分次到账可在备注里说明。登记到账后这笔结束。</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary" data-action="expense-do-paid" data-id="' + e.id + '">' + icon('check') + '确认到账</button>');
}

/* ---------- 发票清单编辑器：一次可选多张，多次识别累加 ----------
 * 一张报销单常含多张发票（高铁 + 打车 + 住宿），所以这里不是「识别一次填一次」，
 * 而是一个可增删的清单：已入账的发票先铺进来，新识别的往后追加，保存时统一提交。
 * 原文件在保存时挂到附件表（attId），详情里能直接打开核对。 */
function expenseInvDraft(e) {
  if (!window.__expInvDraft || window.__expInvDraftOwner !== e.id) {
    window.__expInvDraft = expenseInvoices(e).map((v, i) => ({
      key: v.id || ('k' + i), id: v.legacy ? '' : (v.id || ''),
      no: v.no || '', date: v.date || '',
      amount: Number(v.amount) > 0 ? Number(v.amount) : '',
      seller: v.seller || '', source: v.source || 'manual',
      fileName: v.fileName || '', attId: v.attId || '', raw: v.raw || '',
      trip: v.trip || null, legacy: !!v.legacy, file: null
    }));
    window.__expInvDraftOwner = e.id;
    window.__expInvDraftRemoved = [];
    window.__expInvSeq = 0;
  }
  return window.__expInvDraft;
}
function expDraftSync() {
  const list = window.__expInvDraft || [];
  document.querySelectorAll('[data-inv-row]').forEach(row => {
    const it = list.find(x => x.key === row.dataset.invRow);
    if (!it) return;
    ['amount', 'date', 'no'].forEach(f => {
      const el = row.querySelector('[data-inv-field="' + f + '"]');
      if (!el) return;
      it[f] = f === 'amount' ? (String(el.value).trim() === '' ? '' : Number(el.value)) : String(el.value).trim();
    });
  });
  return list;
}
/* 草稿合计：发票 + 标了「计入」的行程（航空行程单是唯一凭证） */
const expDraftTotal = () => expRound((window.__expInvDraft || [])
  .reduce((n, it) => n + (Number(it.amount) > 0 ? Number(it.amount) : 0), 0) +
  (window.__expTripDraft || [])
    .reduce((n, it) => n + (it.asInvoice && Number(it.amount) > 0 ? Number(it.amount) : 0), 0));
const expDraftTripTotal = () => expRound((window.__expTripDraft || [])
  .reduce((n, it) => n + (it.asInvoice && Number(it.amount) > 0 ? Number(it.amount) : 0), 0));

function expenseInvEditorRowHtml(it, i) {
  const first = i === 0;
  const src = EXP_INV_SRC[it.source] || '手工填写';
  const dup = expenseInvDupOf(it.no, it.amount, it.date, window.__expInvDraftOwner);
  const idf = first ? ' id="ocrAmount"' : '';
  const idd = first ? ' id="ocrDate"' : '';
  const idn = first ? ' id="ocrNo"' : '';
  return '<div class="exp-inv-edit' + (dup ? ' is-dup' : '') + '" data-inv-row="' + esc(it.key) + '">' +
    '<div class="exp-inv-edit-top">' +
      '<span class="exp-inv-idx">' + (i + 1) + '</span>' +
      '<span class="exp-inv-cur">¥</span>' +
      '<input class="exp-inv-amt" type="number" step="0.01" min="0" data-inv-field="amount"' + idf +
        ' value="' + esc(it.amount) + '" placeholder="金额（必填）">' +
      '<span class="exp-inv-src">' + esc(src) + '</span>' +
      '<button type="button" class="icon-btn exp-inv-del" data-action="expense-ocr-del" data-key="' + esc(it.key) +
        '" title="从清单里移出">' + icon('x') + '</button>' +
    '</div>' +
    '<div class="exp-inv-edit-fields">' +
      '<label><span>开票日期</span><input type="date" data-inv-field="date"' + idd + ' value="' + esc(it.date) + '"></label>' +
      '<label><span>发票号码</span><input data-inv-field="no"' + idn + ' value="' + esc(it.no) +
        '" placeholder="20 位全电发票号 / 旧版 8 位"></label>' +
    '</div>' +
    expInvDupHtml(dup) +
    '<div class="exp-inv-edit-meta">' +
      (it.fileName ? icon('clipboard') + '<span class="exp-inv-file" title="' + esc(it.fileName) + '">' + esc(it.fileName) + '</span>'
        : '<span class="exp-inv-file is-missing">未附原文件</span>') +
    '</div>' +
    (it.trip && (it.trip.from || it.trip.to)
      ? '<div class="exp-invv-trip">' + icon('pin') +
        '<span>' + esc(it.trip.from || '—') + '<i>→</i>' + esc(it.trip.to || '—') + '</span>' +
        (it.trip.code ? '<b>' + esc(it.trip.code) + '</b>' : '') +
        (expTripWhen(it.trip) ? '<span class="exp-invv-time">' + esc(expTripWhen(it.trip)) + '</span>' : '') +
      '</div>' : '') +
    (it.raw ? '<details class="exp-inv-raw"><summary>识别原文</summary><pre>' + esc(it.raw) + '</pre></details>' : '') +
  '</div>';
}

function expenseInvSummaryHtml(e) {
  const list = window.__expInvDraft || [];
  const total = expDraftTotal();
  const apply = Number(e.amount) > 0 ? Number(e.amount) : 0;
  /* 一张都还没有时别摆「差额 -¥580」，那是吓人不是提醒 */
  if (!list.length) {
    return '<div class="exp-inv-sum is-empty">' +
      '<div class="exp-inv-sum-main"><span>还没有发票</span><i>选文件识别，或直接填金额</i></div>' +
      (apply > 0 ? '<div class="exp-inv-sum-apply">申请金额 ' + expenseMoney(apply) + '（大概）</div>' : '') +
    '</div>';
  }
  const gap = apply > 0 ? expRound(total - apply) : 0;
  return '<div class="exp-inv-sum">' +
    '<div class="exp-inv-sum-main"><span>已识别</span><b>' + list.length + '</b><span>张</span>' +
      '<i>合计 ' + expenseMoney(total) +
        (expDraftTripTotal() > 0 ? '（含行程 ' + expenseMoney(expDraftTripTotal()) + '）' : '') + '</i></div>' +
    (apply > 0 && Math.abs(gap) > 0.01
      ? '<div class="exp-inv-sum-gap">申请金额 ' + expenseMoney(apply) + ' · 差 ' + expenseMoney(gap) + '</div>'
      : (apply > 0 ? '<div class="exp-inv-sum-ok">与申请金额一致</div>' : '')) +
  '</div>';
}

/* 能不能保存：发票有金额，或者有「计入金额」的行程（航空行程单是唯一凭证） */
function expCanSaveOcr() {
  return (window.__expInvDraft || []).some(it => Number(it.amount) > 0)
    || (window.__expTripDraft || []).some(t => t.asInvoice && Number(t.amount) > 0);
}

function expenseOcrHtml(e) {
  expenseInvDraft(e);
  expenseTripDraft(e);
  const list = window.__expInvDraft;
  const trips = window.__expTripDraft;
  const avail = typeof InvoiceOCR !== 'undefined' &&
    (InvoiceOCR.available() || InvoiceOCR.pdfAvailable() || InvoiceOCR.ofdAvailable());
  /* 「跳过识别」只在点了识别发票、进到这个弹窗之后才给：先让人看到这里能扫票，
     扫不出来 / 这张本来就没票，再从这里往下走。行上和详情底部都不再摆这个出口。 */
  const canSkip = expenseCanDo(e, 'skipinv').ok;
  return '<div class="exp-ocr" id="expOcr">' +
    '<div class="exp-inv-sum-wrap" id="expOcrSummary">' + expenseInvSummaryHtml(e) + '</div>' +
    '<div class="exp-ocr-pick">' +
      '<label class="lic-upload exp-ocr-upload">' + icon('upload') + '<span>选择发票 / 行程单（可多选）</span>' +
        '<input type="file" multiple accept="application/pdf,.pdf,.ofd,image/png,image/jpeg,image/webp" id="expOcrFile" hidden></label>' +
      '<span class="exp-ocr-tip">PDF / OFD / 图片都行；滴滴、地铁、航空的行程单会自动补上「从哪到哪」</span>' +
    '</div>' +
    '<div class="exp-ocr-status" id="expOcrStatus">' +
      (avail ? '选文件开始识别，发票进金额清单，行程单进下面的行程' : '识别组件没加载，可在下面手动填金额') +
      (canSkip ? '；这张真没票，点「跳过识别」进待提单' : '') +
    '</div>' +
    '<div class="exp-ocr-fields" id="expOcrFields"' + ((list.length || trips.length) ? '' : ' hidden') + '>' +
      '<div class="exp-inv-edit-list" id="expOcrList">' + list.map(expenseInvEditorRowHtml).join('') + '</div>' +
      expTripBoxHtml() +
      '<div class="hint-bar">金额和日期请对照发票核对；原文件会随发票一起存进详情，随时能打开核对。</div>' +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      (canSkip ? '<button type="button" class="btn exp-ocr-skip" data-action="expense-skip-invoice" data-id="' + e.id +
        '" title="' + esc(EXP_OPS.skipinv.title) + '">跳过识别</button>' : '') +
      '<button type="button" class="btn btn-primary" data-action="expense-ocr-save" data-id="' + e.id +
      '" id="expOcrSave"' + (expCanSaveOcr() ? '' : ' disabled') + '>' +
      icon('check') + '保存发票清单</button>');
}

/* ---------- 行程草稿：和发票草稿同寿命，保存时一起落盘 ---------- */
function expenseTripDraft(e) {
  if (!window.__expTripDraft || window.__expTripDraftOwner !== e.id) {
    window.__expTripDraft = expenseTrips(e).map((t, i) => Object.assign({}, t, {
      key: t.id || ('t' + i), file: null
    }));
    window.__expTripDraftOwner = e.id;
    window.__expTripDraftRemoved = [];
    window.__expTripSeq = 0;
  }
  return window.__expTripDraft;
}
function expTripSync() {
  const list = window.__expTripDraft || [];
  document.querySelectorAll('[data-trip-row]').forEach(row => {
    const it = list.find(x => x.key === row.dataset.tripRow);
    if (!it) return;
    ['from', 'to', 'date'].forEach(f => {
      const el = row.querySelector('[data-trip-field="' + f + '"]');
      if (!el) return;
      const v = String(el.value).trim();
      /* 出发/到达地一改，之前那张路线就作废了：不清掉会在地图上画出「A→B」却写着 C→D */
      if ((f === 'from' || f === 'to') && String(it[f] || '') !== v) it.geo = null;
      it[f] = v;
    });
  });
  return list;
}
const expTripTotal = () => (window.__expTripDraft || [])
  .reduce((n, it) => n + (Number(it.amount) > 0 ? Number(it.amount) : 0), 0);

function expTripBoxHtml() {
  const trips = window.__expTripDraft || [];
  return '<div class="exp-trip-box" id="expTripBox"' + (trips.length ? '' : ' hidden') + '>' +
    '<div class="exp-trip-head"><span>行程</span><i id="expTripNote">' + expTripNoteText() + '</i></div>' +
    '<div class="exp-trip-list" id="expTripList">' + trips.map(expTripRowHtml).join('') + '</div>' +
  '</div>';
}
function expTripNoteText() {
  const trips = window.__expTripDraft || [];
  if (!trips.length) return '';
  const sum = expRound(expTripTotal());
  const counted = expRound(trips.reduce((n, t) =>
    n + (t.asInvoice && Number(t.amount) > 0 ? Number(t.amount) : 0), 0));
  return trips.length + ' 段' + (sum > 0 ? ' · 票面合计 ' + expenseMoney(sum) : '') +
    (counted > 0 ? ' · 其中 ' + expenseMoney(counted) + ' 计入金额' : ' · 不计入金额（对应的发票另附）');
}

/* 一段行程：出发地 → 到达地可改（识别偶尔会串行），时间/车次/座位只读展示 */
function expTripRowHtml(it, i) {
  const k = EXP_TRIP_KIND[it.kind] || EXP_TRIP_KIND.other;
  const bits = [it.time, it.code, it.seat, it.passenger].filter(Boolean);
  const amt = Number(it.amount) > 0;
  return '<div class="exp-trip-row" data-trip-row="' + esc(it.key) + '">' +
    '<span class="exp-trip-idx">' + (i + 1) + '</span>' +
    '<span class="exp-trip-kind ' + k.cls + '">' + esc(k.label) + '</span>' +
    '<div class="exp-trip-body">' +
      '<div class="exp-trip-path">' +
        '<input data-trip-field="from" value="' + esc(it.from || '') + '" placeholder="出发地">' +
        '<span class="exp-trip-arrow">→</span>' +
        '<input data-trip-field="to" value="' + esc(it.to || '') + '" placeholder="到达地">' +
      '</div>' +
      '<div class="exp-trip-meta">' +
        '<input type="date" data-trip-field="date" value="' + esc(it.date || '') + '">' +
        (bits.length ? '<span>' + esc(bits.join(' · ')) + '</span>' : '') +
      '</div>' +
    '</div>' +
    (amt
      ? '<button type="button" class="exp-trip-amt' + (it.asInvoice ? ' is-counted' : '') +
          '" data-action="expense-trip-count" data-key="' + esc(it.key) + '" title="' +
          (it.asInvoice ? '已计入发票金额，点一下改为仅参考' : '仅作参考，点一下计入发票金额') + '">' +
          expenseMoney(it.amount) + '<i>' + (it.asInvoice ? '计入' : '仅参考') + '</i></button>'
      : '') +
    '<button type="button" class="icon-btn exp-trip-del" data-action="expense-trip-del" data-key="' +
      esc(it.key) + '" title="从清单里移出">' + icon('x') + '</button>' +
  '</div>';
}

/* 重新渲染清单（删除 / 识别完成后）：先同步输入框，避免刚改的数字被覆盖 */
function refreshInvoiceEditor(e) {
  const box = document.getElementById('expOcrList');
  const list = window.__expInvDraft || [];
  if (box) box.innerHTML = list.map(expenseInvEditorRowHtml).join('');
  const trips = window.__expTripDraft || [];
  const tripList = document.getElementById('expTripList');
  if (tripList) tripList.innerHTML = trips.map(expTripRowHtml).join('');
  const tripBox = document.getElementById('expTripBox');
  if (tripBox) tripBox.hidden = !trips.length;
  const tripNote = document.getElementById('expTripNote');
  if (tripNote) tripNote.textContent = expTripNoteText();
  const fields = document.getElementById('expOcrFields');
  if (fields) fields.hidden = !(list.length || trips.length);
  const sum = document.getElementById('expOcrSummary');
  if (sum && e) sum.innerHTML = expenseInvSummaryHtml(e);
  const save = document.getElementById('expOcrSave');
  if (save) save.disabled = !expCanSaveOcr();
}

/* 选文件 → 逐张识别 → 追加进草稿清单。多选时串行跑，进度按「第 x/y 张」显示 */
function bindInvoicePicker(e) {
  const input = document.getElementById('expOcrFile');
  if (!input) return;
  input.addEventListener('change', async () => {
    const files = Array.prototype.slice.call(input.files || []);
    input.value = '';                        /* 先清空：再选同一个文件也能触发 change */
    if (!files.length) return;
    if (typeof InvoiceOCR === 'undefined') { toast('识别组件没加载，可以手动填金额'); return; }
    const status = document.getElementById('expOcrStatus');
    const list = window.__expInvDraft || [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const tag = files.length > 1 ? '（' + (i + 1) + '/' + files.length + '）' : '';
      if (status) status.textContent = '正在识别' + tag + '…' + (i === 0 ? '首次会加载识别模型，稍等' : '');
      const lower = String(file.name || '').toLowerCase();
      if (status && /\.ofd$/.test(lower)) status.textContent = '正在解析 OFD 发票' + tag + '…';
      else if (status && (/\.pdf$/.test(lower) || file.type === 'application/pdf')) status.textContent = '正在读取 PDF' + tag + '…';
      try {
        const r = await InvoiceOCR.recognize(file, m => {
          if (!status || !m) return;
          if (m.message) status.textContent = m.message + tag;
          else if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            status.textContent = '正在本地识别' + tag + '… ' + Math.round(m.progress * 100) + '%';
          }
        });
        expDraftSync();                     /* 先把已改的金额/号码收回草稿，别被重绘覆盖 */
        expTripSync();

        /* 行程单：不进金额清单（同一趟的发票会另开一张），只把「从哪到哪」补上 */
        if (r.kind === 'trip') {
          const legs = Array.isArray(r.trips) ? r.trips : [];
          const tripList = window.__expTripDraft || [];
          if (!legs.length) {
            if (status) status.textContent = '这份行程单没读出行程' + tag + '，可以换一份或手动补' + tag;
            continue;
          }
          let added = 0;
          legs.forEach(leg => {
            const dup = tripList.some(x => String(x.date) === String(leg.date || '') &&
              String(x.from) === String(leg.from || '') && String(x.to) === String(leg.to || '') &&
              String(x.time) === String(leg.time || ''));
            if (dup) return;
            tripList.push({
              key: 'n' + (++window.__expTripSeq), id: '',
              from: leg.from || '', to: leg.to || '', date: leg.date || '', time: leg.time || '',
              code: leg.code || r.tripCode || '', codeType: leg.codeType || r.tripKind || 'other',
              kind: r.tripKind || 'other', seat: r.tripSeat || '', passenger: r.tripPassenger || '',
              city: leg.city || r.tripCity || '',
              amount: Number(leg.amount) > 0 ? Number(leg.amount) : 0,
              asInvoice: !!r.tripAsInvoice, source: r.source || 'ocr',
              fileName: file.name || '', attId: '', raw: String(r.raw || '').slice(0, 1200),
              file: file                    /* 多段共用一份原件，保存时按文件去重只传一次 */
            });
            added++;
          });
          refreshInvoiceEditor(e);
          const k = EXP_TRIP_KIND[r.tripKind] || EXP_TRIP_KIND.other;
          if (status) status.textContent = added
            ? '已补 ' + added + ' 段' + k.label + '行程' + tag + '（票面合计 ' +
              expenseMoney(r.tripTotal || legs.reduce((n, l) => n + (Number(l.amount) || 0), 0)) +
              (r.tripAsInvoice ? '，计入金额' : '，不计入金额') + '）'
            : '这几段行程清单里已经有了' + tag;
          continue;
        }

        /* 同一张票重复导入会把这笔钱算两遍，本笔清单内按发票号拦掉 */
        if (r.no && list.some(x => String(x.no) === String(r.no))) {
          if (status) status.textContent = '发票号 ' + r.no + ' 已在清单里，跳过重复的这张' + tag;
          continue;
        }
        const tripLeg = Array.isArray(r.trips) && r.trips.length ? r.trips[0] : null;
        list.push({
          key: 'n' + (++window.__expInvSeq), id: '', no: r.no || '', date: r.date || '',
          amount: r.amount ? Number(r.amount) : '', seller: r.seller || '',
          source: r.fromFileName ? 'file' : (r.source || 'ocr'),
          fileName: file.name || '', attId: '', raw: String(r.raw || '').slice(0, 1200), file: file,
          /* 通行费发票的进出口、铁路票的「广州南-明珠」都直接写在这张票上 */
          trip: tripLeg ? { from: tripLeg.from || '', to: tripLeg.to || '', date: tripLeg.date || '',
            time: tripLeg.time || '', code: r.tripCode || '', codeType: tripLeg.codeType || '' } : null
        });
        /* 跨费用重复不静默跳过：号码识别错的时候跳掉就是丢票，标红让人自己判断 */
        const crossDup = expenseInvDupOf(r.no, r.amount, r.date, e.id);
        refreshInvoiceEditor(e);
        const src = EXP_INV_SRC[r.source] || '本地 OCR';
        if (status) status.textContent = crossDup
          ? '⚠ 发票号 ' + r.no + ' 已在费用「' + crossDup.title + '」里' + tag +
            '，清单里已标红；确认重复就移出，是识别错了就改号码'
          : (r.fromFileName
            ? src + '没读出清晰文字，金额取自文件名' + tag + '，请重点核对'
            : src + '完成' + tag + '，已加到清单；可以继续选文件累加');
      } catch (err) {
        if (status) status.textContent = '识别失败' + tag + '：' + (err && err.message ? err.message : '未知错误');
        toast('第 ' + (i + 1) + ' 个文件识别失败，可以手动补', 'warn');
      }
    }
  });
}

/* 删除草稿里的一张发票：已挂的原文件先记下，保存时才真删，取消就还原 */
function invoiceDraftDel(key) {
  expDraftSync();
  const list = window.__expInvDraft || [];
  const i = list.findIndex(x => x.key === key);
  if (i < 0) return;
  const [it] = list.splice(i, 1);
  if (it.attId) (window.__expInvDraftRemoved = window.__expInvDraftRemoved || []).push(it.attId);
  refreshInvoiceEditor(expenseById(window.__expInvDraftOwner));
}

/* 保存发票清单：上传新原件 → 写 invoices → 金额按合计回填 */
async function saveInvoiceEditor(id) {
  const e = expenseById(id);
  if (!e) return;
  const can = expenseCanDo(e, 'invoice');
  if (!can.ok) { toast(can.why, 'warn'); return; }
  const list = expDraftSync();
  const trips = expTripSync();
  const keep = list.filter(it => Number(it.amount) > 0);
  if (!keep.length && !trips.length) { toast('至少填一张发票的金额'); return; }
  /* 保存前最后一道：跨费用重复要人明确点过头，别等月底财务退单才发现。
     不静默拦掉——号码识别错的时候那其实是一张新票，让人看清楚再定。 */
  const dupRows = [];
  keep.forEach(it => {
    const d = expenseInvDupOf(it.no, it.amount, it.date, e.id);
    if (d) dupRows.push({ it: it, dup: d });
  });
  if (dupRows.length) {
    const lines = dupRows.map(x =>
      '· ' + (x.it.no || '（未填号码）') + ' → 「' + x.dup.title + '」' +
      (x.dup.reportNo ? ' / ' + x.dup.reportNo : '') + ' ' + expenseMoney(x.dup.amount) +
      (x.dup.date ? ' · ' + x.dup.date : ''));
    if (typeof askConfirm === 'function' &&
        !await askConfirm('有 ' + dupRows.length + ' 张发票的号码已在其它费用里：\n' + lines.join('\n') +
          '\n\n同一张票报两次会被财务退单。仍要保存到这笔费用吗？')) return;
  }
  const removed = (window.__expInvDraftRemoved || []).concat(window.__expTripDraftRemoved || []);
  const ctx = (typeof attContextOf === 'function') ? attContextOf('expense', e.id) : null;
  let uploaded = 0, failed = 0;
  /* 一张行程单拆成多段时共用同一个文件，按「文件名+大小」只传一次 */
  const uploadedIds = {};
  const uploadOne = async (file, note) => {
    const k = (file.name || '') + '|' + file.size;
    if (uploadedIds[k]) return uploadedIds[k];
    if (file.size > ATT_MAX_BYTES) { failed++; return ''; }
    const meta = {
      id: uid(), name: file.name, size: file.size, type: file.type || '',
      kind: attKindOf(file.name, file.type), note: note, uploadedAt: Date.now(),
      demo: false, links: ctx ? ctx.links.slice() : [{ type: 'expense', id: e.id }]
    };
    try {
      await attPut(meta.id, file);
      DATA.attachments.push(meta);
      uploadedIds[k] = meta.id;
      uploaded++;
      return meta.id;
    } catch (err) { failed++; return ''; }
  };
  for (const it of keep) {
    if (it.attId || !it.file) continue;
    it.attId = await uploadOne(it.file, '发票原件');
  }
  for (const it of trips) {
    if (it.attId || !it.file) continue;
    it.attId = await uploadOne(it.file, '行程单');
  }
  e.invoices = keep.map(it => ({
    id: it.id || uid(), no: String(it.no || ''), date: String(it.date || ''),
    amount: expRound(it.amount), seller: String(it.seller || ''),
    source: it.source || 'manual', fileName: String(it.fileName || ''),
    attId: it.attId || '', raw: String(it.raw || '').slice(0, 1200),
    trip: it.trip && (it.trip.from || it.trip.to || it.trip.code) ? it.trip : null,
    createdAt: it.createdAt || Date.now()
  }));
  e.trips = trips.map(it => ({
    id: it.id || uid(), from: String(it.from || ''), to: String(it.to || ''),
    date: String(it.date || ''), time: String(it.time || ''),
    code: String(it.code || ''), codeType: it.codeType || 'other',
    seat: String(it.seat || ''), passenger: String(it.passenger || ''),
    /* 城市不是必填：识别网约车 / 地铁明细时常带出来，有它地理编码才不容易跑到外省 */
    city: String(it.city || ''),
    amount: Number(it.amount) > 0 ? expRound(it.amount) : 0,
    asInvoice: !!it.asInvoice, source: it.source || 'ocr',
    fileName: String(it.fileName || ''), attId: it.attId || '',
    kind: it.kind || 'other', raw: String(it.raw || '').slice(0, 1200),
    /* 地点坐标：高德地理编码的结果，两段都有才有意义；只存坐标不存整条地址 */
    geo: expTripGeoOf(it),
    createdAt: it.createdAt || Date.now()
  }));
  const total = expenseInvoiceTotal(e);
  if (total > 0) { e.invoiceAmount = total; e.amount = total; }
  e.invoiceNo = keep.length === 1 ? String(keep[0].no || '') : '';
  e.invoiceDate = keep.length === 1 ? String(keep[0].date || '') : '';
  /* 认完票这一步就走完了：初记 → 待提单，行上的按钮随即从「识别发票」换成「标记已提单」 */
  const movedOn = e.status === 'draft';
  if (movedOn) e.status = 'submit';
  e.updatedAt = Date.now();
  if (removed.length) DATA.attachments = (DATA.attachments || []).filter(a => removed.indexOf(a.id) < 0);
  logEvent('expense', '发票清单 ' + keep.length + ' 张' +
      (trips.length ? ' + 行程 ' + trips.length + ' 段' : '') +
      ' ' + (total > 0 ? expenseMoney(total) : '') + '：' + (e.title || ''),
    [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
  save();
  removed.forEach(a => { if (typeof attDrop === 'function') attDrop(a); });
  window.__expInvDraft = null; window.__expInvDraftOwner = null; window.__expInvDraftRemoved = [];
  window.__expTripDraft = null; window.__expTripDraftOwner = null; window.__expTripDraftRemoved = [];
  closeModal(); render();
  toast('已存 ' + keep.length + ' 张发票' + (trips.length ? '、' + trips.length + ' 段行程' : '') +
    (total > 0 ? '，合计 ' + expenseMoney(total) : '') +
    (uploaded ? '，原件已保存' : '') + (failed ? '，' + failed + ' 个原件未保存（超过 ' + expFileSize(ATT_MAX_BYTES) + ' 或写入失败）' : '') +
    (movedOn ? '；识别完，进到待提单' : ''));
  /* 坐标在后台补，保存不等地图：没配高德 key 时这个函数自己会退出 */
  expTripGeoBackfill(e.id);
}

/* 保存后顺手补坐标：不挡保存、不弹提示，没配 key / 没网 / 地名太糊就安静跳过。
   结果是「打开地图秒出」，而不是每次都等地理编码。 */
async function expTripGeoBackfill(id) {
  if (typeof tripGeoResolve !== 'function' || typeof amapKey !== 'function' || !amapKey()) return 0;
  const e = expenseById(id);
  if (!e || !Array.isArray(e.trips)) return 0;
  let filled = 0;
  for (const t of e.trips) {
    if (filled >= 6) break;                       /* 一张单子几十段的极端情况别把浏览器拖住 */
    if (t.geo && t.geo.from && t.geo.to) continue;
    if (!t.from || !t.to) continue;
    let g = null;
    try { g = await tripGeoResolve(t, tripExpenseCity(e)); } catch (err) { g = null; }
    if (!g || !g.from || !g.to) continue;
    t.geo = { from: g.from, to: g.to, distance: g.distance };
    filled++;
  }
  if (filled) { e.updatedAt = Date.now(); await save(); }
  return filled;
}

/* 移出行程草稿里的一段：原文件保存时才真删，取消就还原 */
function tripDraftDel(key) {
  expTripSync();
  const list = window.__expTripDraft || [];
  const i = list.findIndex(x => x.key === key);
  if (i < 0) return;
  const [it] = list.splice(i, 1);
  /* 同一份原件可能拆成多段，还有别的段在用时不能删 */
  if (it.attId && !list.some(x => x.attId === it.attId)) {
    (window.__expTripDraftRemoved = window.__expTripDraftRemoved || []).push(it.attId);
  }
  refreshInvoiceEditor(expenseById(window.__expTripDraftOwner));
}
/* 这一段行程的票面金额算不算进这笔费用的合计（航空行程单是唯一凭证，滴滴不是） */
function tripToggleCount(key) {
  const it = (window.__expTripDraft || []).find(x => x.key === key);
  if (!it || !(Number(it.amount) > 0)) return;
  it.asInvoice = !it.asInvoice;
  refreshInvoiceEditor(expenseById(window.__expTripDraftOwner));
}

function openInvoiceEditor(e) {
  /* 每次打开都从已入账的发票重建草稿：上次取消/关掉的未保存内容不再续上，
     免得新识别的结果被旧草稿顶到第二行、看着像没识别。 */
  window.__expInvDraft = null;
  window.__expInvDraftOwner = null;
  window.__expInvDraftRemoved = [];
  window.__expTripDraft = null;
  window.__expTripDraftOwner = null;
  window.__expTripDraftRemoved = [];
  openModal(modalHead('识别发票 · 本地识别',
    '识别完直接更新这笔的金额、发票号、开票日期和行程；一张报销单可以有多张票、多段行程') + expenseOcrHtml(e), true);
  bindInvoicePicker(e);
}


/* 报销单 PDF 导入弹窗：提取后可逐项核对 */
function expenseImportHtml() {
  return '<div class="exp-import" id="expImport">' +
    '<div class="exp-ocr-pick">' +
      '<label class="lic-upload exp-ocr-upload">' + icon('upload') + '<span>选择报销单 PDF</span>' +
        '<input type="file" accept="application/pdf,.pdf" id="expPdfFile" hidden></label>' +
      '<span class="exp-ocr-tip">公司报销单（ER 单号）可直接提取；本地解析，文件不外传</span>' +
    '</div>' +
    '<div class="exp-ocr-status" id="expPdfStatus">选择一份报销单 PDF 开始提取</div>' +
    '<div class="exp-import-fields" id="expPdfFields" hidden>' +
      '<div class="form-grid">' +
        '<div class="field"><label>报销单号 <span class="req">*</span></label><input id="impReportNo" placeholder="ER36141088"></div>' +
        '<div class="field"><label>费用说明</label><input id="impTitle" placeholder="火车票"></div>' +
        '<div class="field"><label>金额 <span class="req">*</span></label><input id="impAmount" type="number" step="0.01" min="0" placeholder="报销单总金额"></div>' +
        '<div class="field"><label>费用日期</label><input id="impDate" type="date"></div>' +
        '<div class="field"><label>提单日期</label><input id="impSubmitDate" type="date"></div>' +
        '<div class="field"><label>审批结果</label><select id="impApprove">' +
          '<option value="submitted">刚提单，还没打印（落到待打印）</option>' +
          '<option value="printed">已打印，还没审批（落到已打印）</option>' +
          '<option value="approved">审批通过（落到待到账）</option>' +
          '<option value="rejected">不通过（落到待重提）</option>' +
        '</select></div>' +
        '<div class="field full"><label>最终审批人 / 部门</label><input id="impMeta" placeholder="从报销单带出，仅作备注"></div>' +
      '</div>' +
      '<div class="exp-import-items" id="impItems"></div>' +
      '<div class="exp-ocr-raw"><div>提取到的原文（供核对）</div><pre id="impRaw"></pre></div>' +
      '<div class="hint-bar" id="impHint">字段是自动提取的，金额和单号请对照报销单核对后再保存。</div>' +
    '</div></div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary" data-action="expense-import-save" id="expPdfSave" disabled>' + icon('check') + '核对无误，建记录</button>');
}

/* 七步进度：一眼看出这笔钱走到哪一步，比一行行表格好读。
   环节和状态机同一套说法：初记 → 识别发票（可跳过）→ 待提单 → 待打印 → 已打印
   → 审批（通过 / 不通过）→ 已到账。
   「识别发票」不是状态，跳过它不会卡住流程：没票就在提示里写「已跳过」，
   光标照常走到提单；打勾只表示票已经进系统了。
   详情和列表行共用这一份 steps，免得两处说法不一样。 */
function expenseFlowSteps(e) {
  const invN = expenseInvoiceCount(e);
  return [
    { label: '初记', done: true },
    { label: '识别发票', hint: invN ? invN + ' 张' : (e.status === 'draft' ? '可跳过' : '已跳过'),
      done: invN > 0, opt: invN === 0, skip: !invN && e.status !== 'draft' },
    /* 待提单 / 待打印 这两步看日期：撤回提单、撤销打印会把日期清掉，光标自然退回来 */
    { label: '待提单', hint: e.reportNo || '', done: !!e.submitDate },
    { label: '待打印', hint: '', done: !!e.printDate },
    /* 这一步打勾 = 已经过了「已打印」：审批结果回来了，纸单阶段就翻篇了 */
    { label: '已打印', hint: e.printDate ? fmtCN(e.printDate) : '', done: !!e.approveResult },
    { label: '审批', hint: e.approveResult === 'approved' ? '通过' : e.approveResult === 'rejected' ? '不通过' : '',
      done: e.approveResult === 'approved', bad: e.approveResult === 'rejected' },
    { label: '已到账', hint: e.status === 'paid' ? fmtCN(e.paidDate || '') : '', done: e.status === 'paid' }
  ];
}
/* 高亮「当前该做的那步」按状态定，不按「第一个没打勾的」——
   没留发票的记录，发票那步永远不打勾，按 findIndex 会把光标停在发票上，
   可实际早就到待打印了。初记里有票就别再停在发票上，直接指向待提单。 */
function expenseFlowNow(e, steps) {
  const invN = expenseInvoiceCount(e);
  const NOW_STEP = { draft: invN > 0 ? 2 : 1, submit: 2, submitted: 3, printed: 4, approved: 6, rejected: 5, paid: 6 };
  return NOW_STEP[e.status] != null ? NOW_STEP[e.status] : steps.findIndex(s => !s.done && !s.bad);
}
function expenseFlowHtml(e) {
  if (e.status === 'noneed') return '<div class="exp-archived">已标记无需报销，归档了；想继续报可以「恢复跟踪」。</div>';
  const steps = expenseFlowSteps(e);
  const now = expenseFlowNow(e, steps);
  return '<div class="exp-flow">' + steps.map((s, i) =>
    '<div class="exp-flow-step' + (s.done ? ' is-done' : '') + (s.bad ? ' is-bad' : '') +
      (s.opt ? ' is-opt' : '') + (s.skip ? ' is-skip' : '') + (i === now ? ' is-now' : '') + '">' +
      '<span class="exp-flow-dot">' + (s.done ? icon('check') : s.bad ? icon('x') : (i + 1)) + '</span>' +
      '<span class="exp-flow-label">' + s.label + (s.hint ? '<i>' + esc(s.hint) + '</i>' : '') + '</span>' +
    '</div>').join('') + '</div>';
}

/* 列表行里的迷你进度：七个小点，扫一眼就知道这笔走到第几步，不用逐行去详情里看。
   详情里是同一条流程的完整版（带文字和日期），两边用的是同一份 steps。 */
function expenseRowFlowHtml(e) {
  if (e.status === 'noneed') return '';
  const steps = expenseFlowSteps(e);
  const now = expenseFlowNow(e, steps);
  const tip = (now >= 0 ? '第 ' + (now + 1) + ' 步 / 共 7 步 · ' + steps[now].label : '已结束') +
    '：' + steps.map((s, i) => (i === now ? '【' + s.label + '】' : s.label)).join(' → ');
  return '<div class="exp-rflow" title="' + esc(tip) + '">' + steps.map((s, i) =>
    '<span class="exp-rf' + (s.done ? ' is-done' : '') + (s.bad ? ' is-bad' : '') +
      (i === now ? ' is-now' : '') + (s.opt ? ' is-opt' : '') + (s.skip ? ' is-skip' : '') +
      (i > 0 && steps[i - 1].done ? ' is-through' : '') + '"><i></i></span>').join('') + '</div>';
}

/* 详情里的一张发票：金额、号码、日期、来源、原文件（可直接打开） */
function expenseInvoiceCardHtml(e, inv) {
  const att = inv.attId ? (DATA.attachments || []).find(a => a.id === inv.attId) : null;
  const src = EXP_INV_SRC[inv.source] || '手工填写';
  const dup = expenseInvDupOf(inv.no, inv.amount, inv.date, e.id);
  /* 提单之后发票锁定：卡片上不再给「移出」，免得点了才发现被拦 */
  const canInv = expenseCanDo(e, 'invoice').ok;
  return '<div class="exp-invv">' +
    '<div class="exp-invv-head">' +
      '<div class="exp-invv-amt">' + expenseMoney(inv.amount) + '</div>' +
      '<div class="exp-invv-tags"><span class="exp-invv-src">' + esc(src) + '</span>' +
        (inv.legacy ? '<span class="exp-invv-src is-legacy">早期记录</span>' : '') +
        (canInv ? '<button type="button" class="link-btn exp-invv-del" data-action="expense-inv-del" data-id="' + e.id +
          '" data-inv="' + esc(inv.id) + '">移出</button>' : '') + '</div>' +
    '</div>' +
    '<div class="exp-invv-meta">' +
      '<span class="exp-invv-no">' + esc(inv.no || '未填发票号') + '</span>' +
      '<span>' + esc(inv.date ? fmtCN(inv.date) : '未填开票日期') + '</span>' +
      (inv.seller ? '<span>' + esc(inv.seller) + '</span>' : '') +
    '</div>' +
    expInvDupHtml(dup) +
    /* 票面自己写明的行程（通行费的进出口、铁路票的「广州南-明珠」） */
    (inv.trip && (inv.trip.from || inv.trip.to)
      ? '<div class="exp-invv-trip">' + icon('pin') +
        '<span>' + esc(inv.trip.from || '—') + '<i>→</i>' + esc(inv.trip.to || '—') + '</span>' +
        (inv.trip.code ? '<b>' + esc(inv.trip.code) + '</b>' : '') +
        (expTripWhen(inv.trip) ? '<span class="exp-invv-time">' + esc(expTripWhen(inv.trip)) + '</span>' : '') +
        /* 票面行程也在全量地图里：点这里带 focus 打开同一张图并聚焦这一段 */
        '<button type="button" class="link-btn exp-invv-map" data-action="expense-inv-map"' +
          ' data-id="' + esc(e.id) + '" data-inv="' + esc(inv.id) + '"' +
          ' title="在行程地图上标出这一段">' + icon('map') + '地图</button>' +
      '</div>' : '') +
    '<div class="exp-invv-file">' +
      (att
        ? icon('clipboard') + '<span class="exp-invv-name" title="' + esc(att.name) + '">' + esc(att.name) + '</span>' +
          '<span class="exp-invv-size">' + expFileSize(att.size) + '</span>' +
          '<button class="link-btn" data-action="att-preview" data-id="' + esc(att.id) + '">查看</button>' +
          '<button class="link-btn" data-action="att-download" data-id="' + esc(att.id) + '">下载</button>'
        : '<span class="exp-invv-missing">原文件未保存（早期记录，或在「其他凭证」里补传）</span>') +
    '</div>' +
    (inv.raw ? '<details class="exp-inv-raw"><summary>识别原文</summary><pre>' + esc(inv.raw) + '</pre></details>' : '') +
  '</div>';
}

/* 详情顶部的阶段说明：这一步该干什么，一眼看到，不用去猜按钮 */
function expenseStageBarHtml(e) {
  const st = expenseStage(e);
  const done = st.key === 'paid' || st.key === 'noneed';
  return '<div class="exp-stage' + (done ? ' is-done' : '') + '">' +
    '<b>' + st.label + '</b><span>' + esc(st.goal) + '</span></div>';
}

/* 行程区：独立行程单补的「从哪到哪」，一眼看出这趟跑了哪些路 */
function expTripCardHtml(t, e, i) {
  const k = EXP_TRIP_KIND[t.kind] || EXP_TRIP_KIND.other;
  const bits = [t.date ? fmtCN(t.date) : '', t.time, t.code, t.seat, t.passenger].filter(Boolean);
  const amt = Number(t.amount) > 0;
  /* 两头都有地名才谈得上画路线；存过坐标的直接把直线距离带出来，不用点开才知道 */
  const dist = t.geo && Number(t.geo.distance) > 0 ? Number(t.geo.distance) : 0;
  return '<div class="exp-tripv">' +
    '<span class="exp-trip-kind ' + k.cls + '">' + esc(k.label) + '</span>' +
    '<div class="exp-tripv-main">' +
      '<div class="exp-tripv-path">' + esc(t.from || '—') + '<i>→</i>' + esc(t.to || '—') + '</div>' +
      (bits.length || (t.from && t.to)
        ? '<div class="exp-tripv-meta">' +
            (bits.length ? esc(bits.join(' · ')) : '') +
            (t.from && t.to && e
              ? '<button type="button" class="link-btn exp-tripv-route" data-action="expense-trip-route"' +
                ' data-id="' + esc(e.id) + '" data-key="' + esc(t.id || ('#' + (i || 0))) + '"' +
                ' title="在「行程地图」里看这一段（同一张图上还有全部行程）">' +
                icon('map') + '地图' + (dist ? '<i>' + dist + ' km</i>' : '') + '</button>'
              : '') +
          '</div>'
        : '') +
    '</div>' +
    (amt ? '<div class="exp-tripv-amt' + (t.asInvoice ? ' is-counted' : '') + '">' +
      expenseMoney(t.amount) + '<i>' + (t.asInvoice ? '计入' : '仅参考') + '</i></div>' : '') +
    '</div>';
}
function expTripSectionHtml(e, trips) {
  const counted = expenseTripMoney(e);
  return '<div class="exp-sec-head is-sub">' +
      '<div class="exp-sec-title">行程<span class="exp-sec-sub">' + trips.length + ' 段 · ' +
        (counted > 0 ? '计入 ' + expenseMoney(counted) : '不计入金额') + '</span></div>' +
    '</div>' +
    '<div class="exp-trip-cards">' + trips.map((t, i) => expTripCardHtml(t, e, i)).join('') + '</div>';
}

/* 详情弹窗 */
function expenseDetailHtml(e) {
  const m = EXPENSE_STATUS[e.status] || EXPENSE_STATUS.draft;
  const p = e.projectId && typeof projectById === 'function' ? projectById(e.projectId) : null;
  const inv = expenseInvoices(e);
  const invTotal = expenseInvoiceTotal(e);
  const apply = Number(e.amount) > 0 ? Number(e.amount) : 0;
  const gap = inv.length && apply > 0 ? expRound(invTotal - apply) : 0;
  const paid = e.paidAmount != null && e.paidAmount !== '';
  const tripCounted = expenseTripMoney(e);
  const canInv = expenseCanDo(e, 'invoice');
  /* 报销单上印的金额（提单时从 PDF 读到的）：和发票合计对不上就标出来，
     别等财务退单才发现少报了一张票 */
  const reportAmount = Number(e.reportAmount) > 0 ? Number(e.reportAmount) : 0;
  const reportGap = reportAmount > 0 ? expAmountGap(invTotal, reportAmount) : null;
  const rows = [
    ['费用日期', esc(e.date ? fmtCN(e.date) : '—')],
    ['费用类型', esc((EXPENSE_CAT[e.category] || {}).label || e.category || '—')],
    ['关联项目', p ? esc(p.name) : '—'],
    ['报销单号', esc(e.reportNo || '—')],
    ...(reportAmount > 0 ? [['报销单金额', (invTotal > 0
      ? '<span class="' + (reportGap ? 'exp-bad' : 'exp-ok') + '">' + expenseMoney(reportAmount) + '</span>'
      : expenseMoney(reportAmount)) + (reportGap
        ? '<span class="exp-detail-diff">发票合计 ' + expenseMoney(reportGap.inv) + '，差 ' + expenseMoney(Math.abs(reportGap.diff)) + '</span>'
        : '')]] : []),
    ['提单日期', esc(e.submitDate || '—')],
    ['打印日期', esc(e.printDate || '—')],
    ['审批结果', e.approveResult === 'approved' ? '<span class="exp-ok">通过</span>'
      : e.approveResult === 'rejected' ? '<span class="exp-bad">不通过</span>' : '—'],
    ['最终审批', esc(e.approver || '—')],
    ['费用承担部门', esc(e.department || '—')],
    ['到账日期', esc(e.paidDate || '—')],
    ['到账金额', paid ? '<span class="' + (Math.abs(Number(e.paidAmount) - expenseAmount(e)) > 0.01 ? 'exp-bad' : 'exp-ok') + '">' +
      expenseMoney(e.paidAmount) + '</span>' : '—']
  ];
  const info = '<div class="exp-detail-grid">' + rows.map(r =>
    '<div class="exp-detail-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('') + '</div>';
  const items = (e.items && e.items.length) ? '<div class="exp-detail-items">' +
    '<div class="exp-detail-items-title">报销单明细（' + e.items.length + ' 笔）</div>' +
    e.items.map(it => '<div class="exp-detail-item"><span>' + esc(it.type || '费用') + '</span>' +
      '<span>' + esc(it.date || '') + (it.count ? ' · ' + it.count + ' 张' : '') + '</span>' +
      '<b>' + expenseMoney(it.amount) + '</b></div>').join('') + '</div>' : '';
  const bound = inv.map(v => v.attId).filter(Boolean);
  return '<div class="exp-detail">' +
    '<div class="exp-detail-top">' +
      '<div class="exp-detail-main">' +
        '<div class="exp-detail-title">' + esc(e.title || '（未填写说明）') + '</div>' +
        '<div class="exp-detail-meta"><span class="exp-status ' + m.cls + '">' + m.label + '</span>' +
          (e.note ? '<span class="exp-detail-notetext">' + esc(e.note) + '</span>' : '') + '</div>' +
      '</div>' +
      '<div class="exp-detail-money"><b>' + expenseMoney(expenseAmount(e)) + '</b>' +
        '<span>' + (inv.length ? inv.length + ' 张发票' + (expenseTripMoney(e) > 0 ? ' + 行程' : '') + '合计'
          : '大概金额') + '</span></div>' +
    '</div>' +
    expenseFlowHtml(e) +
    expenseStageBarHtml(e) +
    info +
    items +
    '<div class="exp-sec-head">' +
      '<div class="exp-sec-title">发票明细' +
        (inv.length ? '<span class="exp-sec-sub">' + inv.length + ' 张 · 合计 ' + expenseMoney(invTotal) +
          (tripCounted > 0 ? '（含行程 ' + expenseMoney(tripCounted) + '）' : '') + '</span>' : '') +
      '</div>' +
      (canInv.ok && expenseStepOp(e) !== 'invoice'
        ? '<button type="button" class="btn btn-sm" data-action="expense-ocr" data-id="' + e.id +
          '" title="' + esc(EXP_OPS.invoice.title) + '">' +
          icon('receipt') + '识别发票</button>'
        : canInv.ok ? '' : '<span class="exp-sec-lock">' + esc(canInv.why) + '</span>') +
    '</div>' +
    (inv.length
      ? '<div class="exp-inv-cards">' + inv.map(v => expenseInvoiceCardHtml(e, v)).join('') + '</div>' +
        (apply > 0
          ? '<div class="exp-inv-total' + (Math.abs(gap) > 0.01 ? ' is-gap' : '') + '">' +
              '发票合计 <b>' + expenseMoney(invTotal) + '</b>' +
              (Math.abs(gap) > 0.01 ? ' · 申请 ' + expenseMoney(apply) + '，差 ' + expenseMoney(gap) : ' · 与申请金额一致') +
            '</div>' : '')
      : '<div class="exp-inv-empty">' + (canInv.ok
          ? (expenseStepOp(e) === 'invoice'
              /* 初记这一步的主按钮在底部（「识别发票」），这里只说清楚点哪儿，不再放第二个一样的按钮 */
              ? '还没有发票。点底部的「识别发票」上传发票 / 行程单，金额、票号、日期和行程会自动填上；'
                + '这张真没票，就在识别弹窗里点「跳过识别」，进到待提单。'
              : '还没有发票。一张报销单可以放多张票，识别后自动累加金额；之后补票要先撤回提单。')
          : '这笔没有留存发票；' + esc(canInv.why)) + '</div>') +
    (expenseTrips(e).length ? expTripSectionHtml(e, expenseTrips(e)) : '') +
    '<div class="exp-sec-head is-sub">' +
      '<div class="exp-sec-title">其他凭证 <span class="exp-sec-sub">报销单 / 行程单原件 / 付款截图</span></div>' +
    '</div>' +
    (typeof attBoxHtml === 'function' ? attBoxHtml('expense', e.id, { exclude: bound }) : '') +
    '</div>' +
    expenseDetailFootHtml(e);
}

/* 详情底部：纠错类动作放前面、当前这一步的主操作压右下角（最顺手），全部按阶段规则生成 */
function expenseDetailFootHtml(e) {
  const ops = expenseOps(e);
  const step = expenseStepOp(e);
  const primary = step ? ops.filter(k => k === step)
    : ops.filter(k => EXP_OPS[k] && EXP_OPS[k].primary);
  /* ocr 类动作（跳过识别）只在识别弹窗里出，不占详情底部的按钮位 */
  const others = ops.filter(k => primary.indexOf(k) < 0 && k !== 'edit' && k !== 'invoice'
    && !(EXP_OPS[k] && EXP_OPS[k].ocr));
  const edit = ops.indexOf('edit') >= 0 ? expenseOpBtnHtml(e, 'edit', 'detail') : '';
  return modalFoot('<button type="button" class="btn" data-action="close-modal">关闭</button>' +
    others.map(k => expenseOpBtnHtml(e, k, 'detail')).join('') + edit +
    primary.map(k => expenseOpBtnHtml(e, k, 'detail', true)).join(''));
}

function openExpenseDetail(id) {
  const e = expenseById(id);
  if (!e) return;
  openModal(modalHead('费用详情', '发票、报销单、审批与到账都在这笔费用里') + expenseDetailHtml(e), true);
}

/* 暴露给动作层 */
window.Expense = {
  EXPENSE_STATUS, EXPENSE_CAT, EXPENSE_OPEN, EXP_INV_SRC, EXP_TRIP_KIND,
  expenseById, expenseFiltered, expenseAmount, expenseMoney, expenseStats,
  expenseInvoices, expenseInvoiceTotal, expenseInvoiceCount, expAmountGap,
  expenseTrips, expenseAllTrips, expenseTripMoney, expTripCardHtml, expTripGeoOf, expTripGeoBackfill,
  expenseBody, refreshExpense, openExpenseForm, expenseSubmitHtml, expenseApproveHtml,
  expensePaidHtml, expenseOcrHtml, expenseImportHtml, expenseDetailHtml,
  openInvoiceEditor, saveInvoiceEditor, invoiceDraftDel, openExpenseDetail,
  tripDraftDel, tripToggleCount,
  EXP_OPS, EXP_STAGES, EXP_BLOCK, expenseStage, expenseStepOp, expenseCanDo, expenseOps, expenseRowOps
};
