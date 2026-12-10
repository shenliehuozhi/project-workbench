/* 报销跟踪 · 点击动作 */
(function () {
  'use strict';
  const def = window.defClickAction;
  const E = () => window.Expense;

  /* 阶段守卫：动作层和界面读同一张规则表，越级操作直接拦下并说明先做什么 */
  const allow = (e, op) => {
    const g = E().expenseCanDo(e, op);
    if (!g.ok) toast(g.why, 'warn');
    return g.ok;
  };
  const submitOp = e => (e && e.status === 'rejected' ? 'resubmit' : 'submit');

  def(['expense-filter'], async (__ctx) => {
    const v = __ctx.el.dataset.value || 'open';
    state.expenseStatus = (!v || v === (state.expenseStatus || 'open')) ? 'open' : v;
    E().refreshExpense(); return;
  });

  def(['expense-new'], async (__ctx) => { E().openExpenseForm(''); return; });
  def(['expense-edit'], async (__ctx) => { E().openExpenseForm(__ctx.id); return; });
  def(['expense-edit-from-detail'], async (__ctx) => {
    closeModal(); E().openExpenseForm(__ctx.id); return;
  });

  /* 表单保存：抽取到独立动作，避免动 app.js 庞大的 handleSubmit */
  def(['expense-save'], async (__ctx) => {
    const f = document.getElementById('formExpense');
    if (!f) return;
    const val = n => { const el = f.elements[n]; return el ? String(el.value).trim() : ''; };
    const id = val('id');
    const title = val('title');
    if (!title) { toast('请填费用说明'); const el = f.elements['title']; if (el) el.focus(); return; }
    const amount = Number(val('amount')) || 0;
    const patch = {
      title, date: val('date') || todayKey(), amount,
      category: val('category') || 'travel', projectId: val('projectId'), note: val('note')
    };
    let e = id ? E().expenseById(id) : null;
    if (e) {
      /* 阶段不再跟着表单一起改：提单 / 审批 / 到账各有自己的动作，字段与状态一起走 */
      Object.assign(e, patch); e.updatedAt = Date.now();
    } else {
      e = Object.assign({ id: uid(), createdAt: Date.now(), updatedAt: Date.now(),
        status: 'draft', reportNo: '', invoiceNo: '', invoiceDate: '', invoiceAmount: '',
        approveResult: '', submitDate: '', printDate: '', paidDate: '', paidAmount: '', paidNote: '' }, patch);
      DATA.expenses.push(e);
    }
    const links = [{ type: 'expense', id: e.id }];
    logEvent('expense', (id ? '编辑费用 ' : '记费用 ') + title, links, { type: 'expense', id: e.id });
    save(); closeModal(); render();
    toast(id ? '已保存：' + title : '记下了：' + title); return;
  });

  /* 标记已提单：填单号 + 传报销单原件（选 PDF 自动读单号） */
  def(['expense-submit'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, submitOp(e))) return;
    window.__expSubPdf = null;          /* 上一次传的 PDF 不许拿来这次核对 */
    openModal(modalHead(e.status === 'rejected' ? '重新提单' : '标记已提单',
      '报销单号必填；报销单原件顺手传上来，以后不用翻文件夹') + E().expenseSubmitHtml(e), true);
    /* 附件框走通用上传（挂到这笔费用下），这里只补一步：PDF 顺手把单号读出来。
       监听挂在容器上：上传成功后 attRefreshUi 会重建附件框，直接绑 input 会随重建丢掉。 */
    const box = document.getElementById('expSubAtts');
    if (!box) return;
    box.addEventListener('change', async (ev) => {
      const input = ev.target;
      if (!input || !input.matches || !input.matches('input[data-att-upload]')) return;
      const all = Array.prototype.slice.call(input.files || []);
      if (!all.length) return;
      const msg = document.getElementById('expSubMsg');
      const show = (t, warn) => {
        if (!msg) return;
        msg.hidden = false;
        msg.textContent = t;
        msg.classList.toggle('is-warn', !!warn);
      };
      const pdf = all.find(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      if (!pdf) { show('已附上「' + all.map(f => f.name).join('、') + '」，保存后可在详情里打开核对'); return; }
      if (typeof ExpensePdf === 'undefined') return;
      show('正在读报销单里的单号和金额…');
      try {
        const buf = await pdf.arrayBuffer();
        const r = await ExpensePdf.parse(buf);
        const f = (r && r.fields) || {};
        const noEl = document.getElementById('expReportNo');
        const dEl = document.getElementById('expSubmitDate');
        const hit = [];
        if (f.reportNo && noEl && !String(noEl.value).trim()) { noEl.value = f.reportNo; hit.push('单号 ' + f.reportNo); }
        if (f.submitDate && dEl) { dEl.value = f.submitDate; hit.push('提报日期 ' + f.submitDate); }
        /* 金额核对：报销单上的数 vs 之前识别出来的发票合计。对不上就当场说清楚，
           别等交上去、票也锁了才发现少报一张。 */
        const docAmount = Number(f.amount) || 0;
        const invTotal = E().expenseInvoiceTotal(e);
        window.__expSubPdf = docAmount > 0 ? { amount: docAmount, reportNo: f.reportNo || '', at: Date.now() } : null;
        const gap = docAmount > 0 ? E().expAmountGap(invTotal, docAmount) : null;
        if (gap) {
          show('⚠ 金额对不上：' + gap.text + '。先核对是漏票、多票还是金额录错；改完再提单，仍要按这个金额提也会再确认一次。', true);
        } else if (docAmount > 0) {
          hit.push('金额 ' + expenseMoneySafe(docAmount) + ' 与发票合计一致');
          show(hit.length ? '已从这份 PDF 读出：' + hit.join('、') + '，核对后保存'
            : '报销单已附上，但没读出单号，手动填一下就行');
        } else if (invTotal > 0) {
          show('报销单已附上，但没读出金额（' + ((hit.length ? hit.join('、') + '；' : '')) +
            '发票合计 ' + expenseMoneySafe(invTotal) + '），请人工核对一下。', true);
        } else {
          show(hit.length ? '已从这份 PDF 读出：' + hit.join('、') + '，核对后保存'
            : '报销单已附上，但没读出单号，手动填一下就行');
        }
      } catch (err) {
        show('报销单已附上，但没读出单号（' + ((err && err.message) || '解析失败') + '），手动填一下', true);
      }
    });
    return;
  });

  def(['expense-do-submit'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, submitOp(e))) return;
    if (E().expenseAmount(e) <= 0) { toast('金额还是 0：先填大概金额或识别发票，再提单'); return; }
    const noEl = document.getElementById('expReportNo');
    const dateEl = document.getElementById('expSubmitDate');
    const no = noEl ? String(noEl.value).trim() : '';
    if (!no) { toast('请填报销单号'); if (noEl) noEl.focus(); return; }
    /* 上传报销单时如果就发现金额对不上，这里再拦一次：
       交上去以后发票就锁了，错在这一步最贵 */
    const doc = window.__expSubPdf;
    if (doc && doc.amount > 0) {
      const gap = E().expAmountGap(E().expenseInvoiceTotal(e), doc.amount);
      if (gap && !await askConfirm('报销单金额和发票合计不一致\n' + gap.text +
        '\n\n仍按报销单金额 ' + expenseMoneySafe(doc.amount) + ' 提单？（交上去以后要补票得先撤回提单）')) return;
      e.reportAmount = doc.amount;
    }
    const again = e.status === 'rejected';
    e.reportNo = no;
    e.submitDate = (dateEl && dateEl.value) || todayKey();
    e.status = 'submitted'; e.approveResult = ''; e.printDate = ''; e.updatedAt = Date.now();
    const attN = typeof attachmentsOf === 'function' ? attachmentsOf('expense', e.id).length : 0;
    logEvent('expense', (again ? '重新提单 ' : '标记已提单 ') + no + '：' + (e.title || '') + (attN ? '（附 ' + attN + ' 个文件）' : ''),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已提单，接下来打印报销单贴票，交完标记已打印'); return;
  });

  /* 跳过识别：这张本来就没票（或者票丢了），跳过这一步直接进待提单。
     和「识别发票」保存后自动进待提单是对称的两条路，都只走一步。 */
  def(['expense-skip-invoice'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'skipinv')) return;
    e.status = 'submit'; e.updatedAt = Date.now();
    logEvent('expense', '跳过识别发票：' + (e.title || ''),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render();
    toast('已跳过识别，进到待提单：填单号就能把单交上去'); return;
  });

  /* 打印：单子打印出来贴好票交给财务，这一步才真正到财务手上 */
  def(['expense-printed'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'printed')) return;
    e.status = 'printed'; e.printDate = todayKey(); e.updatedAt = Date.now();
    logEvent('expense', '标记已打印：' + (e.title || '') + (e.reportNo ? '（' + e.reportNo + '）' : ''),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已打印，等审批结果'); return;
  });

  def(['expense-unprint'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'unprint')) return;
    if (!await askConfirm('撤销「已打印」？\n' + (e.title || '') +
      '\n会回到「待打印」，打印日期清空；审批结果还没回填，不受影响。')) return;
    e.status = 'submitted'; e.printDate = ''; e.updatedAt = Date.now();
    logEvent('expense', '撤销打印：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已回到待打印'); return;
  });

  /* 撤回提单：单号填错 / 还没真交上去时的回退，不新建记录 */
  def(['expense-withdraw'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'withdraw')) return;
    if (!await askConfirm('撤回这笔的提单？\n' + (e.title || '') + (e.reportNo ? '\n原单号 ' + e.reportNo + ' 会保留，重新提单时自动带出来。' : '') +
      '\n撤回后回到「待提单」，打印记录和审批结果清空。')) return;
    e.status = 'submit'; e.submitDate = ''; e.printDate = ''; e.approveResult = ''; e.updatedAt = Date.now();
    logEvent('expense', '撤回提单：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已撤回，回到待提单'); return;
  });

  /* 审批结果：通过 / 不通过 */
  def(['expense-approve'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'approve')) return;
    openModal(modalHead('记审批结果', e.title || '') + E().expenseApproveHtml(e), true);
    return;
  });

  def(['expense-do-approve'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'approve')) return;
    const pass = __ctx.el.dataset.result === 'approved';
    e.approveResult = pass ? 'approved' : 'rejected';
    e.status = pass ? 'approved' : 'rejected';
    e.updatedAt = Date.now();
    logEvent('expense', (pass ? '审批通过' : '审批不通过') + '：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render();
    toast(pass ? '已记为通过，等到账' : '已记为不通过，回到待提单重新提交'); return;
  });

  /* 无需报销，直接归档 */
  def(['expense-noneed'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'noneed')) return;
    e.status = 'noneed'; e.updatedAt = Date.now();
    logEvent('expense', '标记无需报销：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已归档为无需报销'); return;
  });

  /* 到账 */
  def(['expense-paid'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'paid')) return;
    openModal(modalHead('登记到账', '到账才算这笔结束') + E().expensePaidHtml(e), true);
    return;
  });

  def(['expense-do-paid'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'paid')) return;
    const dEl = document.getElementById('expPaidDate');
    const aEl = document.getElementById('expPaidAmount');
    const nEl = document.getElementById('expPaidNote');
    const amt = aEl && aEl.value !== '' ? Number(aEl.value) : E().expenseAmount(e);
    if (!Number.isFinite(amt) || amt < 0) { toast('到账金额不正确'); return; }
    e.paidDate = (dEl && dEl.value) || todayKey();
    e.paidAmount = amt;
    e.paidNote = nEl ? String(nEl.value).trim() : '';
    e.status = 'paid'; e.updatedAt = Date.now();
    const diff = amt - E().expenseAmount(e);
    logEvent('expense', '到账 ' + e.paidAmount + '：' + (e.title || '') + (Math.abs(diff) > 0.01 ? '（差额 ' + diff.toFixed(2) + '）' : ''),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已到账，这笔报销结束'); return;
  });

  /* 撤销到账：金额记错 / 点错时的回退，回到「通过待到账」 */
  def(['expense-unpay'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'unpay')) return;
    if (!await askConfirm('撤销这笔的到账登记？\n' + (e.title || '') +
      '\n到账日期 ' + (e.paidDate || '—') + '、金额 ' + E().expenseMoney(e.paidAmount || 0) +
      ' 会清空，回到「通过待到账」，改完可以重新登记。')) return;
    e.status = 'approved';
    e.paidDate = ''; e.paidAmount = ''; e.paidNote = '';
    e.updatedAt = Date.now();
    logEvent('expense', '撤销到账：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render(); toast('已撤销到账，回到「通过待到账」'); return;
  });

  /* 恢复跟踪：标记「无需报销」后想再报 */
  def(['expense-restore'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'restore')) return;
    const hasInv = E().expenseInvoiceCount(e) > 0;
    e.status = hasInv ? 'submit' : 'draft';
    e.updatedAt = Date.now();
    logEvent('expense', '恢复跟踪：' + (e.title || ''), [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render();
    toast(hasInv ? '已恢复跟踪，当前「待提单」' : '已恢复跟踪，当前「初记」'); return;
  });

  /* 删除：任何阶段都能从详情底部删，先弹确认，并把发票明细 / 原件一起删的事说清楚 */
  def(['expense-del'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'del')) return;
    const atts = typeof attachmentsOf === 'function' ? attachmentsOf('expense', e.id) : [];
    const invN = Array.isArray(e.invoices) ? e.invoices.length : 0;
    if (!await askConfirm('删除这笔费用？\n' + (e.title || '（未填写说明）') + ' · ' + E().expenseMoney(E().expenseAmount(e)) +
      '\n这笔下的发票明细' + (invN ? '（' + invN + ' 张）' : '') + '和上传的原件' +
      (atts.length ? '（' + atts.length + ' 个：发票 / 报销单 / 凭证）' : '') + '会一起删除，删除后不能恢复。' +
      '\n只是这笔不用报了，可以改用「无需报销」归档。')) return;
    const ids = atts.map(a => a.id);
    DATA.attachments = (DATA.attachments || []).filter(a => ids.indexOf(a.id) < 0);
    DATA.expenses = (DATA.expenses || []).filter(x => x.id !== e.id);
    ids.forEach(id => { if (typeof attDrop === 'function') attDrop(id); });
    logEvent('expense', '删除费用：' + (e.title || ''), [], null);
    save(); closeModal(); render(); toast('已删除这笔费用'); return;
  });

  /* 详情 */
  def(['expense-detail'], async (__ctx) => {
    E().openExpenseDetail(__ctx.id); return;
  });

  /* ---------- 发票清单（多张累加） ---------- */
  def(['expense-ocr'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'invoice')) return;
    E().openInvoiceEditor(e); return;
  });

  def(['expense-ocr-save'], async (__ctx) => {
    await E().saveInvoiceEditor(__ctx.id); return;
  });

  /* 编辑器里移出一张（还没保存，取消就还原） */
  def(['expense-ocr-del'], async (__ctx) => {
    E().invoiceDraftDel(__ctx.el.dataset.key || ''); return;
  });

  /* 行程草稿：移出一段 / 切换这段票面金额算不算进合计 */
  def(['expense-trip-del'], async (__ctx) => {
    E().tripDraftDel(__ctx.el.dataset.key || ''); return;
  });
  def(['expense-trip-count'], async (__ctx) => {
    E().tripToggleCount(__ctx.el.dataset.key || ''); return;
  });

  /* 在地图上标出这一段行程：坐标用「数据管理」里配的高德 key 换，
     定位成功就回写到这条行程，下次打开秒出 */
  /* 全部行程一张图：入口在报销工具栏，详情里的「地图」也只是带聚焦参数打开同一张 */
  def(['expense-trip-map'], async (__ctx) => {
    if (typeof openTripMapModal !== 'function') { toast('地图组件没加载，检查 geo.js'); return; }
    openTripMapModal();
    return;
  });

  def(['tripmap-focus'], async (__ctx) => {
    const key = __ctx.el.dataset.key || '';
    if (typeof tripMapFocus !== 'function' || !key) return;
    tripMapFocus(key);
    return;
  });

  def(['tripmap-fit'], async (__ctx) => {
    if (typeof tripMapFitAll !== 'function') return;
    tripMapFitAll();
    return;
  });

  /* 自动定位不准时手动改：地图点选 / 搜地址 / 直接粘坐标，改完立刻重画并落盘 */
  def(['tripmap-fix'], async (__ctx) => {
    const key = __ctx.el.dataset.key || '';
    const end = __ctx.el.dataset.end || 'from';
    if (typeof openTripFixModal === 'function') openTripFixModal(key, end);
    return;
  });

  def(['tripmap-fix-apply'], async (__ctx) => {
    const st = (typeof geoPickState === 'function') ? geoPickState() : null;
    if (!st || !st.geo) { toast('坐标没看懂：需要「经度, 纬度」，例如 113.264385, 23.129112', 'warn'); return; }
    const leg = (typeof tripMapLegByKey === 'function') ? tripMapLegByKey(tripFixKey) : null;
    if (!leg) { toast('这段行程已经不在了，刷新后再试'); return; }
    const old = (typeof expTripGeoOf === 'function') ? expTripGeoOf(leg.t) : null;
    const geo = { from: old && old.from ? old.from : null, to: old && old.to ? old.to : null, distance: 0 };
    geo[tripFixEnd] = st.geo;
    if (geo.from && geo.to) geo.distance = Math.round(tripDistanceKm(geo.from, geo.to) * 10) / 10;
    /* 手动改过的位置视为人工确认，自动锁定，免得下次「重新定位」又冲掉 */
    tripMapStoreGeo(leg, geo, true);
    if (leg.e) leg.e.updatedAt = Date.now();
    if (geoMapCtx && geoMapCtx.map) { try { geoMapCtx.map.destroy(); } catch (e) { /* 忽略 */ } }
    geoMapCtx = null;
    closeModal();                                  // 关修正弹窗，回到行程地图
    if (typeof tripMapCtx !== 'undefined' && tripMapCtx) {
      tripMapCtx.dirty = true;
      tripMapAddLeg(leg, geo);
      tripMapCtx.km = Object.keys(tripMapCtx.legs).reduce((n, k) =>
        n + (Number(tripMapCtx.legs[k].geo && tripMapCtx.legs[k].geo.distance) || 0), 0);
      tripMapSetTip(tripMapStateText());
    }
    try { await save(); } catch (e) { /* 画上了就行，存不下下次再改 */ }
    toast('位置已修正并保存');
    return;
  });

  /* 早期版本把「岭南新世界」查到过外省：坐标一旦存下就不会再查，给一个显式的重定位出口。
     已经确认并锁定的段跳过，别把人工校准过的位置又冲掉。 */
  def(['tripmap-refresh'], async (__ctx) => {
    const legs = E().expenseAllTrips();
    let n = 0, kept = 0;
    legs.forEach(l => {
      if (!l.t || !l.t.geo) return;
      if (l.t.geo.lock) { kept++; return; }
      l.t.geo = null; n++;
    });
    try { localStorage.removeItem('pwb_trip_geo_v1'); } catch (e) { /* 清不掉也能重新查 */ }
    if (n) { legs.forEach(l => { if (l.e) l.e.updatedAt = Date.now(); }); await save(); }
    closeModal();
    if (typeof openTripMapModal === 'function') openTripMapModal();
    toast('已清掉 ' + n + ' 段旧坐标' + (kept ? '，保留 ' + kept + ' 段锁定位置' : '') + '，按现在的地名重新定位');
    return;
  });

  def(['expense-trip-route'], async (__ctx) => {
    const key = __ctx.el.dataset.key || '';
    const eid = __ctx.id || '';
    /* 找到这一段在「全部行程」里的 key：和行程地图清单用同一套 key，点开就是聚焦状态 */
    const legs = E().expenseAllTrips();
    const leg = legs.find(x => x.key === String(eid) + ':' + key) || legs.filter(x => x.e.id === eid)[0];
    if (!leg) { toast('这段行程已经不在了，刷新后再看'); return; }
    if (typeof openTripMapModal !== 'function') { toast('地图组件没加载，检查 geo.js'); return; }
    if (!leg.t.from || !leg.t.to) { toast('这段还缺出发地或到达地，先补全再画路线', 'warn'); return; }
    openTripMapModal({ focus: leg.key });
    return;
  });

  /* 发票自带的行程（铁路票 / 通行费）：票面写着起终点，就去全量行程地图里聚焦这一段 */
  def(['expense-inv-map'], async (__ctx) => {
    const eid = __ctx.id || '';
    const invId = __ctx.el.dataset.inv || '';
    const leg = E().expenseAllTrips().find(x => x.key === String(eid) + ':inv:' + invId);
    if (!leg) { toast('这张票上没有可定位的行程，先补全起终点', 'warn'); return; }
    if (typeof openTripMapModal !== 'function') { toast('地图组件没加载，检查 geo.js'); return; }
    openTripMapModal({ focus: leg.key });
    return;
  });

  /* 详情里删掉一张已入账的发票：金额重算，原文件一并移除 */
  def(['expense-inv-del'], async (__ctx) => {
    const e = E().expenseById(__ctx.id);
    if (!e) return;
    if (!allow(e, 'invoice')) return;
    const invId = __ctx.el.dataset.inv || '';
    const inv = E().expenseInvoices(e).find(v => v.id === invId);
    if (!inv) return;
    if (!await askConfirm('把这张发票（' + E().expenseMoney(inv.amount) + '）从这笔费用里移出？' +
      (inv.attId ? '\n原文件也会一起移除。' : '') + '\n金额会按剩下的发票重算。')) return;
    if (Array.isArray(e.invoices) && e.invoices.length) {
      e.invoices = e.invoices.filter(v => v.id !== invId);
    } else {
      /* 老记录只有单个发票字段：清掉就回到初记 */
      e.invoiceNo = ''; e.invoiceDate = ''; e.invoiceAmount = '';
    }
    if (inv.attId) {
      DATA.attachments = (DATA.attachments || []).filter(a => a.id !== inv.attId);
      if (typeof attDrop === 'function') attDrop(inv.attId);
    }
    const total = E().expenseInvoiceTotal(e);
    e.invoiceAmount = total || '';
    e.amount = total;
    /* 发票被移空就退回初记，别停在「待提单」却没金额 */
    if (!total && e.status === 'submit') e.status = 'draft';
    e.updatedAt = Date.now();
    logEvent('expense', '移出 1 张发票，剩 ' + E().expenseInvoiceCount(e) + ' 张：' + (e.title || ''),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); E().openExpenseDetail(e.id);
    toast('已移出，发票合计 ' + E().expenseMoney(total)); return;
  });

  /* ---------- 从报销单 PDF 导入 ---------- */
  def(['expense-import'], async (__ctx) => {
    if (typeof ExpensePdf === 'undefined' || !ExpensePdf.available()) { toast('PDF 组件没加载，检查 vendor/pdf 目录'); return; }
    openModal(modalHead('从报销单导入', '本地提取文本层字段，逐项核对后再入账') + E().expenseImportHtml(), true);
    window.__expImportWarn = [];
    const input = document.getElementById('expPdfFile');
    if (!input) return;
    window.__expPdfFields = null;
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const status = document.getElementById('expPdfStatus');
      const fields = document.getElementById('expPdfFields');
      const saveBtn = document.getElementById('expPdfSave');
      if (status) status.textContent = '正在本地解析 PDF…';
      if (fields) fields.hidden = true;
      if (saveBtn) saveBtn.disabled = true;
      window.__expPdfFields = null;
      try {
        const r = await ExpensePdf.parse(file);
        const f = r.fields;
        window.__expPdfFields = f;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v != null ? v : ''; };
        set('impReportNo', f.reportNo);
        set('impTitle', f.title);
        set('impAmount', f.amount);
        set('impDate', f.date);
        set('impSubmitDate', f.submitDate || todayKey());
        set('impApprove', f.approveResult || 'submitted');
        set('impMeta', [f.finalApprover, f.department, f.employee].filter(Boolean).join(' · '));
        const itemsBox = document.getElementById('impItems');
        if (itemsBox && f.items && f.items.length) {
          const total = f.items.reduce((n, it) => n + (Number(it.amount) || 0), 0);
          itemsBox.innerHTML = '<div class="exp-import-items-title">报销明细（' + f.items.length + ' 笔，合计 ¥' + total.toFixed(2) + '）</div>' +
            f.items.map((it, i) => '<div class="exp-import-item">' + (i + 1) + '. ' +
              esc(it.type || '费用') + ' · ' + esc(it.date || '') + ' · ' +
              expenseMoneySafe(it.amount) + (it.count ? ' · ' + it.count + ' 张' : '') +
              (it.invoiceType ? ' · ' + esc(it.invoiceType) : '') + '</div>').join('');
        } else if (itemsBox) itemsBox.innerHTML = '';
        if (document.getElementById('impRaw')) document.getElementById('impRaw').textContent = r.text || '（没提取到文字）';
        const missing = !f.reportNo || !f.amount;
        /* 贴票页以前读不出文字，只能提示「手动填发票号」；补齐 CMap 之后
           扫描/文字混合的贴票页也能读出号码，提示就改成报个数 */
        const invN = (f.invoiceNos || []).length;
        const img = r.imageOnlyPages || [];
        if (status) status.textContent = missing
          ? '提取完成，但没找到单号或金额，请手动补填后保存'
          : '提取完成，共 ' + r.pages + ' 页' +
            (invN ? '（贴票页读到 ' + invN + ' 个发票号）'
              : img.length ? '（第 ' + img.join('、') + ' 页是发票影像，无文字层，发票号请手动填）' : '') +
            '，请核对下面字段';
        if (fields) fields.hidden = false;
        if (saveBtn) saveBtn.disabled = false;
        const hint = document.getElementById('impHint');
        /* 金额核对：报销明细加起来要等于报销单合计；贴票页的发票号如果之前已经记过，
           金额还得对得上那笔 —— 这两处最爱出错，导入前先摊开说。 */
        const itemsSum = (f.items || []).reduce((n, it) => n + (Number(it.amount) || 0), 0);
        const docAmount = Number(f.amount) || 0;
        const warns = [];
        if (itemsSum > 0 && docAmount > 0 && Math.abs(Math.round((itemsSum - docAmount) * 100) / 100) >= 0.01) {
          warns.push('明细合计 ' + expenseMoneySafe(itemsSum) + ' 与报销单 ' + expenseMoneySafe(docAmount) +
            ' 差 ' + expenseMoneySafe(Math.abs(itemsSum - docAmount)));
        }
        const dupInv = [];
        (f.invoiceNos || []).forEach(code0 => {
          const code = String(code0 || '').trim();
          if (!code) return;
          const owner = (DATA.expenses || []).find(x =>
            E().expenseInvoices(x).some(y => String(y.no || '').trim() === code));
          if (!owner) return;
          const v = E().expenseInvoices(owner).find(y => String(y.no || '').trim() === code) || {};
          dupInv.push({ no: code, amount: Number(v.amount) || 0, title: owner.title || '', date: owner.date || '' });
        });
        if (dupInv.length) {
          warns.push('有 ' + dupInv.length + ' 张发票的号码以前已经记过：' +
            dupInv.slice(0, 3).map(d => d.no + '（' + expenseMoneySafe(d.amount) + (d.title ? ' · ' + d.title : '') + '）').join('、') +
            (dupInv.length > 3 ? ' 等' : ''));
        }
        window.__expImportWarn = warns;
        if (hint) {
          const base = invN
            ? '贴票页读到的发票号：' + f.invoiceNos.slice(0, 6).join('、') +
              (invN > 6 ? ' 等 ' + invN + ' 个' : '') + '；保存后可点「识别发票」逐张核对原件。'
            : img.length ? '提示：贴票页是扫描影像，发票号码无法从文字里提取，可在保存后点「识别发票」补。'
            : '字段是自动提取的，金额和单号请对照报销单核对后再保存。';
          hint.textContent = (warns.length ? '⚠ ' + warns.join('；') + '。' : '') + base;
          hint.classList.toggle('is-warn', !!warns.length);
        }
      } catch (err) {
        if (status) status.textContent = '解析失败：' + (err && err.message ? err.message : '未知错误');
        toast('解析失败，可以手动记一笔', 'warn');
      }
    });
    return;
  });

  def(['expense-import-save'], async (__ctx) => {
    const g = id => document.getElementById(id);
    const val = id => g(id) ? String(g(id).value).trim() : '';
    const no = val('impReportNo');
    const amount = Number(val('impAmount'));
    if (!no) { toast('请填报销单号'); if (g('impReportNo')) g('impReportNo').focus(); return; }
    if (!Number.isFinite(amount) || amount <= 0) { toast('请核对金额'); if (g('impAmount')) g('impAmount').focus(); return; }
    const dup = (DATA.expenses || []).find(x => x.reportNo === no);
    if (dup) { toast('单号 ' + no + ' 已有一笔记录，不重复导入'); return; }
    /* 明细对不上、发票号以前记过：不硬拦，但要人点一下确认 */
    const warns = Array.isArray(window.__expImportWarn) ? window.__expImportWarn : [];
    if (warns.length && !await askConfirm('导入前请确认这几处\n' + warns.join('\n') +
      '\n\n仍按报销单金额 ' + expenseMoneySafe(amount) + ' 建记录？')) return;
    const f = window.__expPdfFields || {};
    const appr = val('impApprove') || (f.approveResult === 'approved' ? 'approved' : 'submitted');
    /* 报销单里常有多张发票：把发票号铺成清单，金额按报销明细（含张数）平摊，
       最后一张补掉四舍五入的差，保证发票合计 = 报销单金额。 */
    const invList = [];
    const nos = (f.invoiceNos || []).slice();
    const its = (f.items || []).slice();
    if (nos.length && its.length) {
      let idx = 0;
      its.forEach(it => {
        const cnt = Math.max(1, Number(it.count) || 1);
        const per = Math.round(((Number(it.amount) || 0) / cnt) * 100) / 100;
        for (let k = 0; k < cnt && idx < nos.length; k++, idx++) {
          invList.push({ id: uid(), no: nos[idx], date: it.date || '', amount: per,
            source: 'import', fileName: '', attId: '', createdAt: Date.now() });
        }
      });
      while (idx < nos.length) invList.push({ id: uid(), no: nos[idx++], date: '', amount: 0,
        source: 'import', fileName: '', attId: '', createdAt: Date.now() });
    } else if (nos.length === 1) {
      invList.push({ id: uid(), no: nos[0], date: '', amount, source: 'import',
        fileName: '', attId: '', createdAt: Date.now() });
    }
    if (invList.length) {
      const sum = invList.reduce((n, v) => n + (Number(v.amount) || 0), 0);
      invList[invList.length - 1].amount =
        Math.round((invList[invList.length - 1].amount + (amount - sum)) * 100) / 100;
    }
    const e = Object.assign({
      id: uid(), createdAt: Date.now(), updatedAt: Date.now(),
      title: val('impTitle') || no, date: val('impDate') || todayKey(),
      amount, invoiceAmount: amount, category: 'travel', projectId: '',
      status: appr === 'approved' ? 'approved' : appr === 'rejected' ? 'rejected'
        : appr === 'printed' ? 'printed' : 'submitted',
      reportNo: no, submitDate: val('impSubmitDate') || todayKey(),
      printDate: appr === 'submitted' ? '' : (val('impSubmitDate') || todayKey()),
      approveResult: (appr === 'submitted' || appr === 'printed') ? '' : appr,
      invoiceNo: invList.length === 1 ? invList[0].no : '', invoiceDate: '',
      invoices: invList,
      /* 报销单上印的那个数：和发票合计分开存，详情里能一眼对照 */
      reportAmount: amount,
      paidDate: '', paidAmount: '', paidNote: '',
      note: '', approver: f.finalApprover || '', department: f.department || '',
      items: (f.items || []).map(it => ({ type: it.type, date: it.date, amount: it.amount, count: it.count, invoiceType: it.invoiceType }))
    });
    DATA.expenses.push(e);
    logEvent('expense', '导入报销单 ' + no + '：' + (e.title || '') + ' ' + expenseMoneySafe(amount),
      [{ type: 'expense', id: e.id }], { type: 'expense', id: e.id });
    save(); closeModal(); render();
    toast('已导入 ' + no + '，' + (e.status === 'approved' ? '现在只差等到账' : '继续跟踪审批'));
    return;
  });

  /* 导出全部费用流水 */
  def(['expense-export'], async (__ctx) => {
    const heads = ['费用日期', '费用说明', '类型', '金额', '报销单金额', '关联项目', '状态', '发票号', '开票日期', '报销单号', '提单日期', '打印日期', '审批结果', '到账日期', '到账金额', '差额', '备注'];
    const rows = (DATA.expenses || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(e => {
      const p = e.projectId && typeof projectById === 'function' ? projectById(e.projectId) : null;
      const amt = E().expenseAmount(e);
      const diff = e.paidAmount != null && e.paidAmount !== '' ? Number(e.paidAmount) - amt : '';
      return [e.date || '', e.title || '', (E().EXPENSE_CAT[e.category] || {}).label || '', amt,
        Number(e.reportAmount) > 0 ? Number(e.reportAmount) : '',
        p ? p.name : '', (E().EXPENSE_STATUS[e.status] || {}).label || '',
        E().expenseInvoices(e).map(v => v.no).filter(Boolean).join('、'),
        E().expenseInvoices(e).map(v => v.date).filter(Boolean).join('、'),
        e.reportNo || '', e.submitDate || '', e.printDate || '',
        e.approveResult === 'approved' ? '通过' : e.approveResult === 'rejected' ? '不通过' : '',
        e.paidDate || '', e.paidAmount != null ? e.paidAmount : '', diff, e.note || ''];
    });
    if (!rows.length) { toast('还没有费用记录'); return; }
    exportTableXlsx('报销跟踪_' + todayKey(), '费用流水', heads, rows);
    toast('已导出 ' + rows.length + ' 笔费用'); return;
  });

  function expenseMoneySafe(n) { return '¥' + (Number(n) || 0).toFixed(2); }
})();
