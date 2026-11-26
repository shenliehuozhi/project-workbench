/* ============================================================
 * assetentry.js —— 从 app.js 拆出：资产台账批量录入（证书 + 账号）
 * 经典脚本、全局作用域；必须在 app.js 之前加载。
 * 本文件所有函数 / const 仍是全局的，供 app.js 的事件分发与视图直接调用。
 * ============================================================ */

/* ============ 资产台账：批量录入（证书生成 + 手动加行） ============
 * 一个批次只归一个项目：多份 License 按 SN 归并成设备行，也可以直接加空行手填。
 * 预览里的行都是草稿，确认前不碰 DATA；文件也在确认时才写存储，取消不留垃圾。
 */
const ABATCH_ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.cer,.crt,.pem,.key,.pfx,.p12,.lic,.txt,.xml,.doc,.docx,.xls,.xlsx,.zip,.rar,.7z';
const ABATCH_ACT = {
  add: ['新增', 'tag-green'],
  update: ['补充', 'tag-blue'],
  skip: ['已存在', 'tag-gray'],
  invalid: ['待补', 'tag-red'],
  mismatch: ['客户不符', 'tag-orange'],
  conflict: ['跨项目', 'tag-orange']
};
let abatchState = null;

function abatchProject() { return abatchState ? projectById(abatchState.projectId) : null; }
function abatchPlan() {
  const p = abatchProject();
  return AssetBatch.plan(abatchState ? abatchState.entries : [], {
    projectId: abatchState ? abatchState.projectId : '',
    projectCompany: p && p.client ? p.client.company : '',
    existing: DATA.assets,
    projectLabel: id => (projectById(id) || {}).name || ''
  });
}
function abatchManualOf(row) {
  if (!abatchState) return null;
  const ids = row.entryIds || [];
  for (let i = 0; i < ids.length; i++) {
    const e = abatchState.entries.find(x => x.eid === ids[i]);
    if (e && e.batchKind === 'manual') return e;
  }
  return null;
}
function openAssetBatchModal() {
  if (!DATA.projects.length) { toast('请先新建一个项目'); openProjectModal(); return; }
  /* 批次归属由用户自己选，不跟当前筛选 / 上次选中的项目走 */
  abatchState = { projectId: '', entries: [], pending: [], busy: false, msg: '' };
  openModal(abatchModalHtml());
  /* 表格字段多，默认按放大态打开，少滚一点 */
  const m = document.getElementById('modal');
  if (m) m.classList.add('modal-max');
  abatchBindDrop();
  abatchRefresh();
}
function abatchModalHtml() {
  return modalHead('批量录入资产', '一个批次只归一个项目：可多选 License 自动生成设备行，也可以手动加行') +
    '<form id="formAssetBatch"><div class="modal-body">' +
      '<div class="form-grid">' +
        '<div class="field"><label>关联项目 <span class="req">*</span></label>' +
          '<select id="abatchProject" data-no-draft>' + projectOptions(abatchState.projectId, true, '— 请选择项目 —') + '</select>' +
          '<div class="field-hint" id="abatchCustomerHint"></div></div>' +
        '<div class="field"><label>本批来源</label>' +
          '<div class="abatch-drop" id="abatchDrop">' +
            '<button type="button" class="btn btn-sm btn-primary" data-action="abatch-pick-lic">' + icon('upload') + '选择 License 文件</button>' +
            '<button type="button" class="btn btn-sm" data-action="abatch-add-row">' + icon('plus') + '添加空行</button>' +
            '<span class="abatch-drop-hint">也可以把证书文件拖到这里</span>' +
            '<input type="file" id="abatchLicFile" data-abatch-upload multiple hidden accept="' + ABATCH_ACCEPT + '">' +
          '</div>' +
          '<div class="field-hint">同一 SN 的多份证书会合并到一台设备；扫描件 / 压缩包解析不出字段，会在下方单独列出，可挂到已有行归档。</div>' +
        '</div>' +
      '</div>' +
      '<div id="abatchBanner"></div>' +
      '<div class="sub-head">待录入 <span class="section-desc" id="abatchStats"></span></div>' +
      '<div class="abatch-fill">' +
        '<span class="abatch-fill-title">批量填写</span>' +
        abatchFillFieldHtml() +
        '<span id="abatchFillValueWrap">' + abatchFillValueHtml('stage') + '</span>' +
        '<button type="button" class="btn btn-sm" data-action="abatch-apply-fill">' + icon('check') + '应用到全部行</button>' +
        '<span class="abatch-drop-hint">统一刷到所有待录入行，逐行还可以再改</span>' +
      '</div>' +
      '<div id="abatchTableWrap" class="abatch-wrap"></div>' +
      '<div id="abatchPending"></div>' +
      '<div id="abatchMsg" class="hint-bar" style="margin-top:10px"></div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary" id="abatchConfirm">' + icon('check') + '确认录入</button>'
    ) + '</form>';
}
function abatchBindDrop() {
  const drop = document.getElementById('abatchDrop');
  if (!drop) return;
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', e => {
    if (!drop.contains(e.relatedTarget)) drop.classList.remove('is-over');
  });
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('is-over');
    abatchHandleFiles(e.dataTransfer && e.dataTransfer.files);
  });
}
function abatchRefresh() {
  if (!abatchState) return;
  const r = abatchPlan();
  const p = abatchProject();
  const hint = document.getElementById('abatchCustomerHint');
  if (hint) {
    hint.innerHTML = p && p.client && p.client.company
      ? '本项目客户：<b>' + esc(p.client.company) + '</b>；证书上的客户对不上时，该行不会录入'
      : '项目未填客户名称：本批不做客户校验；建议先在项目档案补上客户，避免归错。';
  }
  const banner = document.getElementById('abatchBanner');
  if (banner) banner.innerHTML = abatchBannerHtml(r);
  const wrap = document.getElementById('abatchTableWrap');
  if (wrap) {
    /* 表格宽且每次修改都整块重绘：保留滚动位置和当前编辑框，避免横向跳回最左 */
    const oldScroll = wrap.querySelector('.abatch-scroll');
    const scrollLeft = oldScroll ? oldScroll.scrollLeft : 0;
    const scrollTop = oldScroll ? oldScroll.scrollTop : 0;
    const active = document.activeElement;
    const af = active && active.dataset ? active.dataset.abatchField : '';
    const ae = active && active.dataset ? active.dataset.eid : '';
    const ak = active && active.dataset ? active.dataset.key : '';
    wrap.innerHTML = abatchTableHtml(r);
    const newScroll = wrap.querySelector('.abatch-scroll');
    if (newScroll) { newScroll.scrollLeft = scrollLeft; newScroll.scrollTop = scrollTop; }
    let target = null;
    if (af && ae) target = wrap.querySelector('[data-abatch-field="' + af + '"][data-eid="' + ae + '"]');
    else if (af === 'sn' && ak) target = wrap.querySelector('[data-abatch-field="sn"][data-key="' + ak + '"]');
    if (target && typeof target.focus === 'function') {
      target.focus();
      if (target.setSelectionRange && (target.type === 'text' || target.tagName === 'TEXTAREA')) {
        target.setSelectionRange(target.value.length, target.value.length);
      }
      if (newScroll) { newScroll.scrollLeft = scrollLeft; newScroll.scrollTop = scrollTop; }
    }
  }
  const pend = document.getElementById('abatchPending');
  if (pend) pend.innerHTML = abatchPendingHtml(r);
  const stat = document.getElementById('abatchStats');
  if (stat) {
    const s = r.stats, bits = [];
    if (s.add) bits.push('新增 ' + s.add + ' 台');
    if (s.update) bits.push('补充 ' + s.update + ' 台');
    if (s.skip) bits.push('已存在 ' + s.skip + ' 台');
    if (s.invalid) bits.push('待处理 ' + s.invalid + ' 行');
    if (s.mismatch) bits.push('客户不符 ' + s.mismatch + ' 行');
    if (s.conflict) bits.push('跨项目 ' + s.conflict + ' 行');
    if (s.licenses) bits.push('将挂证书 ' + s.licenses + ' 份');
    stat.textContent = bits.join(' · ') || '还没有待录入的数据';
  }
  const btn = document.getElementById('abatchConfirm');
  if (btn) {
    const n = r.stats.add + r.stats.update;
    btn.disabled = abatchState.busy || n === 0;
    btn.innerHTML = icon('check') + (abatchState.busy ? ' 正在保存…' : ' 确认录入' + (n ? ' ' + n + ' 台' : ''));
  }
  const msg = document.getElementById('abatchMsg');
  if (msg) msg.textContent = abatchState.msg || '';
}
function abatchBannerHtml(r) {
  const bad = r.rows.filter(x => x.act === 'mismatch');
  if (!bad.length) return '';
  const customers = [];
  bad.forEach(row => (row.customers || []).forEach(c => { if (customers.indexOf(c) < 0) customers.push(c); }));
  const parts = customers.map(c => {
    const hits = projectsByCustomer(c);
    const action = hits.length === 1
      ? '<button type="button" class="btn btn-sm" data-action="abatch-switch-project" data-id="' + esc(hits[0].id) + '">改用「' + esc(hits[0].name) + '」</button>'
      : (hits.length > 1
        ? '<span class="cell-sub">该客户有 ' + hits.length + ' 个项目，请直接在上方切换项目</span>'
        : '<span class="cell-sub">档案里没有该客户的项目，先建项目档案</span>');
    return '<div class="abatch-banner-row"><b>证书客户：' + esc(c) + '</b>' + action + '</div>';
  }).join('');
  return '<div class="abatch-banner"><span class="abatch-banner-ico">' + icon('alert') + '</span>' +
    '<div><b>' + bad.length + ' 行证书客户与所选项目不符，默认不录入</b>' + parts + '</div></div>';
}
const abatchCellInput = (field, type, val, eid) =>
  '<input class="abatch-in' + (type === 'date' ? ' abatch-date' : '') + (type === 'number' ? ' abatch-num' : '') + '"' +
  ' type="' + type + '"' + (type === 'number' ? ' min="1" step="1"' : '') +
  ' data-abatch-field="' + field + '" data-eid="' + esc(eid || '') + '" data-no-draft value="' + esc(val || '') + '">';
function abatchStageSelect(sel, eid) {
  return '<select class="abatch-in" data-abatch-field="stage" data-eid="' + esc(eid || '') + '" data-no-draft>' +
    '<option value=""' + (!sel ? ' selected' : '') + '>—</option>' +
    Object.keys(ASSET_STAGE).map(k =>
      '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(ASSET_STAGE[k].label) + '</option>').join('') +
    '</select>';
}
/* 批量填写：把同一个值刷到所有可录入的行（逐行仍可再改） */
const ABATCH_FILL_FIELDS = [
  ['stage', '实施阶段'], ['category', '产品类别'], ['brand', '品牌 / 厂商'], ['model', '设备型号'],
  ['quantity', '数量'], ['location', '安装位置'], ['ip', 'IP / 网络标识'],
  ['firmware', '固件 / 系统版本'], ['swVersion', '软件版本'], ['sigVersion', '特征库 / 规则库版本'],
  ['warrantyStart', '维保开始'], ['warrantyEnd', '维保到期']
];
function abatchFillFieldHtml() {
  return '<select id="abatchFillField" data-no-draft>' +
    ABATCH_FILL_FIELDS.map(f => '<option value="' + f[0] + '">' + esc(f[1]) + '</option>').join('') + '</select>';
}
function abatchFillValueHtml(field) {
  const meta = ABATCH_FILL_FIELDS.find(f => f[0] === field) || ABATCH_FILL_FIELDS[0];
  if (field === 'stage') {
    return '<select id="abatchFillValue" data-no-draft>' +
      '<option value="">— 不指定 —</option>' +
      Object.keys(ASSET_STAGE).map(k =>
        '<option value="' + k + '">' + esc(ASSET_STAGE[k].label) + '</option>').join('') + '</select>';
  }
  const type = field === 'warrantyStart' || field === 'warrantyEnd' ? 'date'
    : field === 'quantity' ? 'number' : 'text';
  return '<input id="abatchFillValue" class="abatch-fill-in" type="' + type + '"' +
    (type === 'number' ? ' min="1" step="1"' : '') + ' placeholder="' + esc(meta[1]) + '">';
}
function abatchApplyFill() {
  if (!abatchState) return;
  const fsel = document.getElementById('abatchFillField');
  const vel = document.getElementById('abatchFillValue');
  const field = fsel ? fsel.value : '';
  const meta = ABATCH_FILL_FIELDS.find(f => f[0] === field);
  if (!meta) return;
  let value = AssetBatch.txt(vel ? vel.value : '');
  if (!value) { toast('先填写要批量应用的内容', 'warn'); return; }
  if (field === 'quantity') value = String(Math.max(1, parseInt(value, 10) || 1));
  const r = abatchPlan();
  let n = 0;
  r.rows.forEach(row => {
    if (row.act === 'mismatch' || row.act === 'conflict') return;
    (row.entryIds || []).forEach(eid => {
      const e = abatchState.entries.find(x => x.eid === eid);
      if (!e) return;
      if (e.batchKind === 'manual') e[field] = value;
      else { e.over = e.over || {}; e.over[field] = value; }
    });
    n += 1;
  });
  abatchState.msg = n
    ? '已把「' + meta[1] + '」应用到 ' + n + ' 行（已填过的会被覆盖，可再单独修改）'
    : '当前没有可应用的行';
  abatchRefresh();
  toast(abatchState.msg);
}
function abatchTableHtml(r) {
  if (!r.rows.length) {
    return emptyBox('还没有待录入的设备', '选择 License 文件自动生成，或点「添加空行」手工填');
  }
  const head = '<tr><th>来源</th><th>SN <span class="req">*</span></th><th>实施阶段</th>' +
    '<th>类别</th><th>品牌</th><th>型号</th><th>数量</th><th>IP</th>' +
    '<th>固件 / 系统</th><th>软件版本</th><th>特征库 / 规则库</th>' +
    '<th>位置</th><th>维保开始</th><th>维保到期</th><th>HASH</th><th>备注</th><th>状态</th><th>操作</th></tr>';
  const rows = r.rows.map(row => {
    const act = ABATCH_ACT[row.act] || ['—', 'tag-gray'];
    const manual = abatchManualOf(row);
    /* 证书行也可以改这些字段：覆盖值写回证书条目的 over，确认时才落库 */
    const editEid = manual ? manual.eid : ((row.sources[0] && row.sources[0].id) || '');
    const cell = (field, type, val) =>
      '<td>' + abatchCellInput(field, type || 'text', val, editEid) + '</td>';
    const sources = row.sources.map(s =>
      '<span class="abatch-src-chip">' + esc(s.name) +
        '<button type="button" class="abatch-chip-x" data-action="abatch-del-lic" data-eid="' + esc(s.id) + '" title="移除这份证书">×</button></span>'
    ).join('') + (row.manual ? '<span class="tag tag-gray">手工</span>' : '');
    return '<tr class="abatch-row is-' + row.act + '">' +
      '<td class="abatch-src-cell">' + sources + '</td>' +
      '<td><input class="abatch-in mono" data-abatch-field="sn" data-key="' + esc(row.key) + '"' +
        ' data-no-draft value="' + esc(row.sn) + '" placeholder="必填"></td>' +
      '<td>' + abatchStageSelect(row.stage, editEid) + '</td>' +
      cell('category', 'text', row.category) + cell('brand', 'text', row.brand) +
      cell('model', 'text', row.model) + cell('quantity', 'number', row.quantity) +
      cell('ip', 'text', row.ip) +
      cell('firmware', 'text', row.firmware) + cell('swVersion', 'text', row.swVersion) +
      cell('sigVersion', 'text', row.sigVersion) +
      cell('location', 'text', row.location) +
      cell('warrantyStart', 'date', row.warrantyStart) + cell('warrantyEnd', 'date', row.warrantyEnd) +
      (manual
        ? '<td>' + abatchCellInput('hash', 'text', row.hash, manual.eid) + '</td>'
        : '<td class="abatch-ro mono">' + (row.hash ? esc(row.hash) : '<span class="muted">—</span>') + '</td>') +
      '<td>' + abatchCellInput('note', 'text', row.note, editEid) + '</td>' +
      '<td><span class="tag ' + act[1] + '">' + act[0] + '</span>' +
        (row.reasons.length ? '<div class="abatch-reason">' + row.reasons.map(x => esc(x)).join('<br>') + '</div>' : '') + '</td>' +
      '<td><button class="icon-btn" data-action="abatch-del-row" data-key="' + esc(row.key) + '" title="删除这一行">' +
        icon('trash') + '</button></td>' +
    '</tr>';
  }).join('');
  return '<div class="abatch-scroll"><table class="abatch-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>';
}
function abatchPendingHtml(r) {
  const list = abatchState ? (abatchState.pending || []) : [];
  if (!list.length) return '';
  const opts = r.rows.filter(x => x.sn).map(x =>
    '<option value="' + esc(x.sn) + '">' + esc(x.sn + (x.model ? ' · ' + x.model : '')) + '</option>').join('');
  return '<div class="abatch-pending"><div class="sub-head">未识别文件' +
      '<span class="section-desc">扫描件 / 压缩包 / 解析失败：不会生成设备，可挂到已有行归档</span></div>' +
    list.map(f => '<div class="abatch-pending-row">' +
      '<span class="abatch-pending-name">' + esc(f.name) + '</span>' +
      '<span class="cell-sub">' + esc(f.parseError || '没有可解析字段') + '</span>' +
      (opts
        ? '<select data-abatch-assign data-eid="' + esc(f.eid) + '" data-no-draft>' +
          '<option value="">挂到设备…</option>' + opts + '</select>'
        : '<span class="muted">先添加设备行再挂</span>') +
      '<button type="button" class="link-btn" data-action="abatch-drop-pending" data-eid="' + esc(f.eid) + '">移除</button>' +
    '</div>').join('') + '</div>';
}
async function abatchHandleFiles(fileList) {
  if (!abatchState) return;
  const files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return;
  if (abatchState.busy) { toast('上一批文件还在解析，请稍候'); return; }
  abatchState.busy = true;
  abatchState.msg = '正在解析 ' + files.length + ' 份文件…';
  abatchRefresh();
  let okN = 0, failN = 0, dupN = 0, bigN = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > LIC_MAX_BYTES) { bigN += 1; continue; }
    const dup = abatchState.entries.some(x => x.name === f.name && x.size === f.size) ||
      abatchState.pending.some(x => x.name === f.name && x.size === f.size);
    if (dup) { dupN += 1; continue; }
    const staged = {
      eid: uid(), id: uid(), batchKind: 'lic', kind: licKindOf(f.name, f.type),
      name: f.name, size: f.size, type: f.type || '', uploadedAt: Date.now(),
      parsed: null, parseError: '', startAt: '', expireAt: '', note: '', sn: '', file: f
    };
    let res = null;
    try { res = await LicParse.parseFile(f); }
    catch (e) { res = { ok: false, error: (e && e.message) || '解析失败' }; }
    const pm = LicParse.toMeta(res);
    if (pm) {
      staged.parsed = pm;
      staged.startAt = pm.beginAt || '';
      staged.expireAt = pm.expireAt || '';
      staged.note = licNoteOf(pm);
      abatchState.entries.push(staged);
      okN += 1;
    } else {
      staged.parseError = (res && res.error) || (licParseExpected(f.name, staged.kind) ? '文件内容无法识别' : '');
      abatchState.pending.push(staged);
      failN += 1;
    }
  }
  abatchState.busy = false;
  const bits = [];
  if (okN) bits.push('解析成功 ' + okN + ' 份');
  if (failN) bits.push('未识别 ' + failN + ' 份');
  if (dupN) bits.push('重复跳过 ' + dupN + ' 份');
  if (bigN) bits.push('超过 ' + fmtBytes(LIC_MAX_BYTES) + ' 跳过 ' + bigN + ' 份');
  abatchState.msg = bits.join(' · ') || '没有可用的文件';
  abatchRefresh();
  toast('License：' + abatchState.msg);
}
function abatchAddRow() {
  if (!abatchState) return;
  abatchState.entries.push({
    eid: uid(), batchKind: 'manual', sn: '', hash: '', stage: '', category: '', brand: '', model: '',
    quantity: '', firmware: '', swVersion: '', sigVersion: '',
    location: '', ip: '', warrantyStart: '', warrantyEnd: '', note: ''
  });
  abatchState.msg = '已添加一行，填 SN 即可；其余字段选填';
  abatchRefresh();
  const inputs = document.querySelectorAll('#abatchTableWrap [data-abatch-field="sn"]');
  if (inputs.length) inputs[inputs.length - 1].focus();
}
function abatchDeleteRow(key) {
  if (!abatchState) return;
  const row = abatchPlan().rows.find(x => x.key === key);
  if (!row) return;
  const ids = row.entryIds || [];
  abatchState.entries = abatchState.entries.filter(e => ids.indexOf(e.eid) < 0);
  abatchState.msg = '已移除这一行';
  abatchRefresh();
}
function abatchDeleteEntry(eid) {
  if (!abatchState || !eid) return;
  abatchState.entries = abatchState.entries.filter(e => e.eid !== eid);
  abatchState.msg = '已移除这份文件';
  abatchRefresh();
}
function abatchDropPending(eid) {
  if (!abatchState) return;
  abatchState.pending = abatchState.pending.filter(e => e.eid !== eid);
  abatchState.msg = '已移除未识别文件';
  abatchRefresh();
}
function abatchSwitchProject(pid) {
  if (!abatchState || !projectById(pid)) return;
  abatchState.projectId = pid;
  const sel = document.getElementById('abatchProject');
  if (sel) sel.value = pid;
  abatchRefresh();
  toast('已切换批次项目，客户校验按新项目重新计算');
}
function abatchAssignPending(eid, sn) {
  if (!abatchState || !sn) return;
  const idx = abatchState.pending.findIndex(x => x.eid === eid);
  if (idx < 0) return;
  const entry = abatchState.pending[idx];
  entry.sn = AssetBatch.txt(sn);
  entry.batchKind = 'lic';
  abatchState.pending.splice(idx, 1);
  abatchState.entries.push(entry);
  abatchState.msg = '已把「' + entry.name + '」挂到 ' + entry.sn;
  abatchRefresh();
}
function abatchFieldChanged(t) {
  if (!abatchState) return;
  const field = t.dataset.abatchField;
  if (field === 'sn') {
    const row = abatchPlan().rows.find(x => x.key === t.dataset.key);
    if (!row) return;
    const v = AssetBatch.txt(t.value);
    (row.entryIds || []).forEach(eid => {
      const e = abatchState.entries.find(x => x.eid === eid);
      if (e) e.sn = v;
    });
  } else if (t.dataset.eid) {
    const e = abatchState.entries.find(x => x.eid === t.dataset.eid);
    if (e) {
      const v = AssetBatch.txt(t.value);
      if (e.batchKind === 'manual') e[field] = v;
      else {
        e.over = e.over || {};
        if (v) e.over[field] = v;
        else delete e.over[field];
      }
    }
  }
  abatchRefresh();
}
function abatchNewAsset(row, pid) {
  const stage = ASSET_STAGE[row.stage] ? row.stage : 'toArrive';
  return {
    id: uid(), projectId: pid, category: row.category || '其他', brand: row.brand || '',
    model: row.model || '', sn: row.sn, assetNo: '', hash: row.hash || '',
    quantity: Math.max(1, parseInt(row.quantity, 10) || 1),
    stage: stage, stageAt: todayKey(), arrivedAt: '', mountedAt: '', liveAt: '', acceptedAt: '',
    acceptNo: '', warrantyMonths: 0, stopReason: stage === 'stopped' ? 'idle' : '',
    stoppedAt: stage === 'stopped' ? todayKey() : '', stageLog: stage !== 'toArrive'
      ? [{ from: '', to: stage, at: Date.now(), date: todayKey(), note: '批量录入时直接指定', by: '' }]
      : [],
    location: row.location || '', firmware: row.firmware || '', ip: row.ip || '',
    swVersion: row.swVersion || '', sigVersion: row.sigVersion || '',
    licType: '', svcLevel: '', warrantyStart: row.warrantyStart || '',
    warrantyEnd: row.warrantyEnd || '', ownerId: '', owner: '', note: row.note || '',
    licenses: (row.newLics || []).map(licMetaOf)
  };
}
async function confirmAssetBatch() {
  if (!abatchState || abatchState.busy) return;
  if (!projectById(abatchState.projectId)) { toast('请先选择这批资产归属的项目'); return; }
  const r = abatchPlan();
  const invalid = r.rows.filter(x => x.act === 'invalid');
  if (invalid.length) {
    abatchState.msg = '还有 ' + invalid.length + ' 行待处理：先补 SN / 解决 HASH 冲突，或删除这些行';
    abatchRefresh();
    toast(abatchState.msg, 'warn');
    const first = document.querySelector('#abatchTableWrap .abatch-row.is-invalid [data-abatch-field="sn"]');
    if (first) { first.focus(); if (first.select) first.select(); }
    return;
  }
  const todo = r.rows.filter(x => x.act === 'add' || x.act === 'update');
  if (!todo.length) {
    abatchState.msg = '没有可录入的数据：先导入证书或添加设备行';
    abatchRefresh();
    toast(abatchState.msg, 'warn');
    return;
  }
  abatchState.busy = true;
  abatchState.msg = '正在保存授权文件…';
  abatchRefresh();
  const stored = [];
  try {
    for (let i = 0; i < todo.length; i++) {
      const lics = todo[i].newLics || [];
      for (let j = 0; j < lics.length; j++) {
        const lic = lics[j];
        if (!lic.file) continue;
        await licPut(lic.id, lic.file);
        stored.push(lic.id);
      }
    }
  } catch (e) {
    stored.forEach(id => { try { licDrop(id); } catch (err) { /* 忽略清理失败 */ } });
    abatchState.busy = false;
    abatchState.msg = '授权文件保存失败：' + ((e && e.message) || e) + '；本批未录入';
    abatchRefresh();
    toast(abatchState.msg, 'warn', 8000);
    return;
  }
  const snapshot = JSON.parse(JSON.stringify(DATA));
  const pid = abatchState.projectId;
  const p = projectById(pid);
  let added = 0, updated = 0;
  const links = [];
  todo.forEach(row => {
    if (row.act === 'add') {
      const a = abatchNewAsset(row, pid);
      DATA.assets.push(a);
      added += 1;
      links.push({ type: 'asset', id: a.id });
    } else {
      const a = DATA.assets.find(x => x.id === row.existingId);
      if (!a) return;
      const stageBefore = stageOf(a);
      const patch = row.patch || {};
      if (patch.stage && !ASSET_STAGE[patch.stage]) delete patch.stage;
      Object.assign(a, patch);
      if (row.stageChanged && patch.stage && a.stage !== stageBefore) {
        a.stageAt = todayKey();
        if (a.stage === 'stopped') {
          a.stoppedAt = todayKey();
          if (!a.stopReason) a.stopReason = 'idle';
        }
        a.stageLog = (a.stageLog || []).concat([{
          from: stageBefore, to: a.stage, at: Date.now(), date: todayKey(),
          note: '批量录入时调整', by: ''
        }]);
      }
      const lics = (row.newLics || []).map(licMetaOf);
      if (lics.length) a.licenses = (a.licenses || []).concat(lics);
      updated += 1;
      links.push({ type: 'asset', id: a.id });
    }
  });
  logEvent('asset', '批量录入资产：新增 ' + added + ' 台、补充 ' + updated + ' 台' +
    (r.stats.licenses ? '，挂入 ' + r.stats.licenses + ' 份 License' : '') +
    (p ? '（' + p.name + '）' : ''),
    links.slice(0, 5).concat(pid ? [{ type: 'project', id: pid }] : []),
    pid ? { type: 'project', id: pid } : (links[0] || null));
  const ok = await save();
  if (!ok) {
    DATA = snapshot;
    stored.forEach(id => { try { licDrop(id); } catch (err) { /* 忽略清理失败 */ } });
    abatchState.busy = false;
    abatchState.msg = '本批未保存，已回滚：' + (DB.status.error || '请检查存储状态');
    abatchRefresh();
    toast(abatchState.msg, 'warn', 8000);
    return;
  }
  const left = r.stats.mismatch + r.stats.conflict;
  abatchState = null;
  closeModal();
  state.view = 'assets'; state.assetTab = 'assets'; render();
  toast('已批量录入：新增 ' + added + ' 台、补充 ' + updated + ' 台' +
    (r.stats.licenses ? '，挂入 ' + r.stats.licenses + ' 份 License' : '') +
    (left ? '；另有 ' + left + ' 行未录入（客户不符 / 跨项目冲突）' : ''));
}

/* ============ 资产台账：批量录入账号（表格式一次录多条） ============
 * 一个批次归一个项目（默认带出当前筛选的项目），像填表一样加多行；
 * 「平台 / 系统」默认取该项目设备的产品类别，与该项目的产品类型保持一致，可逐行改。
 */
let accBatchState = null;
function accBatchProject() { return accBatchState ? projectById(accBatchState.projectId) : null; }
/* 项目下设备的产品类别（去重）→ 作为「平台 / 系统」默认值，跟产品类型一致 */
function accBatchPlatformDefault(pid) {
  const seen = [];
  assetsOf(pid).forEach(a => {
    const c = String(a.category || '').trim();
    if (c && seen.indexOf(c) < 0) seen.push(c);
  });
  return seen.join('、');
}
function accBatchRowOf(assetId, platform) {
  const a = assetId ? assetById(assetId) : null;
  const autoUrl = assetLoginUrl(a);
  return {
    eid: uid(), assetId: assetId || '',
    platform: platform != null ? platform
      : (a ? (a.category || a.model || '') : (accBatchState ? accBatchState.platform : '')),
    accountType: '系统管理员', username: '', credential: '', url: autoUrl, urlAuto: !!autoUrl, role: '',
    status: 'active', expireDate: '', note: ''
  };
}
function accBatchNewRow(assetId) { return accBatchRowOf(assetId, null); }
/* 选项目后：把该项目所有设备都铺成行，用户直接在对应 SN 后面补账号；
 * 没有设备的项目退回一行空白，仍然可以手填 */
function accBatchSeedRows(pid) {
  const list = assetsOf(pid);
  if (!list.length) return [accBatchRowOf('', accBatchState ? accBatchState.platform : '')];
  return list.map(a => accBatchRowOf(a.id, a.category || a.model || ''));
}
function openAccountBatchModal(presetProject) {
  if (!DATA.projects.length) { toast('请先新建一个项目'); openProjectModal(); return; }
  /* 直接带出当前筛选的项目（用户先过滤项目再批量录入），没有筛选则留空自己选 */
  const pid = presetProject || (state.assetProject && state.assetProject !== 'all' ? state.assetProject : '');
  accBatchState = { projectId: pid, platform: accBatchPlatformDefault(pid), rows: [], msg: '' };
  accBatchState.rows = accBatchSeedRows(pid);   // 先建 state 再造行，行才能读到平台默认值
  openModal(accBatchModalHtml());
  const m = document.getElementById('modal');
  if (m) m.classList.add('modal-max', 'modal-xxl');
  accBatchRefresh();
}
function accBatchModalHtml() {
  const p = accBatchProject();
  const n = assetsOf(accBatchState.projectId).length;
  return modalHead('批量录入账号',
    n ? '已按项目 ' + n + ' 台设备自动铺好行，直接在对应序列号后填账号即可；同一台设备可点「+」再加一个账号'
      : '先定项目，再像填表一样加多行；平台 / 系统默认跟设备产品类别一致') +
    '<form id="formAccountBatch"><div class="modal-body">' +
      '<div class="form-grid">' +
        '<div class="field"><label>关联项目 <span class="req">*</span></label>' +
          '<select id="accBatchProject" data-no-draft>' + projectOptions(accBatchState.projectId, true, '— 请选择项目 —') + '</select>' +
          '<div class="field-hint" id="accBatchCustomerHint">' + (p && p.client && p.client.company ? '客户：' + esc(p.client.company) : '') + '</div></div>' +
        '<div class="field"><label>平台 / 系统（新行默认值）</label>' +
          '<input id="accBatchPlatform" data-no-draft value="' + esc(accBatchState.platform) + '" placeholder="默认取项目产品类别，可自行修改">' +
          '<div class="field-hint">新增行自动带出；也可在下方「批量填写」把某个字段刷到全部行</div></div>' +
      '</div>' +
      '<div class="abatch-fill">' +
        '<span class="abatch-fill-title">批量填写</span>' +
        accBatchFillFieldHtml() +
        '<span id="accBatchFillValueWrap">' + accBatchFillValueHtml('platform') + '</span>' +
        '<button type="button" class="btn btn-sm" data-action="accbatch-apply-fill">' + icon('check') + '应用到全部行</button>' +
        '<button type="button" class="btn btn-sm" data-action="accbatch-add-row">' + icon('plus') + '添加一行</button>' +
        '<span class="abatch-drop-hint">账号 / 用户名为必填；相同平台 + 账号已存在的行会跳过，避免重复录入</span>' +
      '</div>' +
      '<div id="accBatchTableWrap" class="abatch-wrap accbatch-wrap"></div>' +
      '<div id="accBatchMsg" class="hint-bar" style="margin-top:10px"></div>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="submit" class="btn btn-primary" id="accBatchConfirm">' + icon('check') + '确认录入</button>'
    ) + '</form>';
}
/* 批量填写：把同一个值刷到全部行（逐行仍可再改），和批量录入设备的用法一致 */
const ACCBATCH_FILL_FIELDS = [
  ['platform', '平台 / 系统'], ['accountType', '账号类型'], ['credential', '凭据 / 口令'],
  ['url', '登录地址'], ['role', '权限角色'], ['status', '状态'],
  ['expireDate', '有效期至'], ['note', '备注']
];
function accBatchFillFieldHtml() {
  return '<select id="accBatchFillField" data-no-draft>' +
    ACCBATCH_FILL_FIELDS.map(f => '<option value="' + f[0] + '">' + esc(f[1]) + '</option>').join('') + '</select>';
}
function accBatchFillValueHtml(field) {
  if (field === 'accountType') {
    return '<select id="accBatchFillValue" data-no-draft>' +
      ACCOUNT_TYPES.map(t => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('') + '</select>';
  }
  if (field === 'status') {
    return '<select id="accBatchFillValue" data-no-draft>' +
      Object.keys(ACCOUNT_STATUS).map(k =>
        '<option value="' + k + '"' + (k === 'active' ? ' selected' : '') + '>' + esc(ACCOUNT_STATUS[k].label) + '</option>').join('') + '</select>';
  }
  const type = field === 'expireDate' ? 'date' : 'text';
  const ph = field === 'credential' ? '口令或密码库条目' : field === 'url' ? 'https://…' : '统一应用的内容';
  return '<input id="accBatchFillValue" class="abatch-fill-in" type="' + type + '" placeholder="' + esc(ph) + '">';
}
function accBatchApplyFill() {
  if (!accBatchState) return;
  accBatchSyncRowsFromDom();
  const fsel = document.getElementById('accBatchFillField');
  const vel = document.getElementById('accBatchFillValue');
  const field = fsel ? fsel.value : '';
  const meta = ACCBATCH_FILL_FIELDS.find(f => f[0] === field);
  if (!meta) return;
  if (field === 'credential' && credVaultOn() && !cred.unlocked) {
    toast('凭据已加密锁定，先解锁再批量填写', 'warn');
    return;
  }
  const value = String(vel ? vel.value : '').trim();
  if (!value) { toast('先填写要批量应用的内容', 'warn'); return; }
  accBatchState.rows.forEach(r => {
    r[field] = value;
    /* 全局刷进去的地址算用户指定的，之后换设备别再被自动带出覆盖 */
    if (field === 'url') r.urlAuto = false;
  });
  accBatchState.msg = '已把「' + meta[1] + '」应用到全部 ' + accBatchState.rows.length + ' 行（逐行仍可再改）';
  accBatchRefresh();
  toast(accBatchState.msg);
}
function accBatchDeviceOptions(sel, pid) {
  let h = '<option value="">不关联设备</option>';
  assetsOf(pid).forEach(a => {
    const label = (a.sn || '无 SN') + ' · ' + (a.model || '未命名设备');
    h += '<option value="' + esc(a.id) + '"' + (a.id === sel ? ' selected' : '') + '>' + esc(label) + '</option>';
  });
  return h;
}
function accBatchTableHtml() {
  if (!accBatchState.rows.length) return emptyBox('还没有账号行', '点「添加一行」开始录入');
  const credLockedNow = credVaultOn() && !cred.unlocked;
  const head = '<tr><th>关联设备 / 序列号</th><th>平台 / 系统 <span class="req">*</span></th><th>账号类型</th>' +
    '<th>账号 / 用户名 <span class="req">*</span></th><th>凭据 / 口令</th><th>登录地址</th><th>权限角色</th>' +
    '<th>状态</th><th>有效期至</th><th>备注</th><th>操作</th></tr>';
  const body = accBatchState.rows.map(r =>
    '<tr class="abatch-row">' +
      '<td class="accb-dev-cell"><div class="accb-dev">' +
        '<select class="abatch-in" data-accbatch-field="assetId" data-eid="' + esc(r.eid) + '" data-no-draft>' +
          accBatchDeviceOptions(r.assetId, accBatchState.projectId) + '</select>' +
        '<button type="button" class="icon-btn accb-plus" data-action="accbatch-add-same" data-eid="' + esc(r.eid) + '"' +
          ' title="同一台设备再加一个账号">' + icon('plus') + '</button>' +
      '</div></td>' +
      '<td><input class="abatch-in" data-accbatch-field="platform" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.platform) + '" placeholder="必填"></td>' +
      '<td><select class="abatch-in" data-accbatch-field="accountType" data-eid="' + esc(r.eid) + '" data-no-draft>' +
        ACCOUNT_TYPES.map(t => '<option value="' + esc(t) + '"' + (t === r.accountType ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></td>' +
      '<td><input class="abatch-in mono" data-accbatch-field="username" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.username) + '" placeholder="必填"></td>' +
      '<td><input class="abatch-in mono" type="' + (credLockedNow ? 'password' : 'text') + '"' + (credLockedNow ? ' disabled' : '') +
        ' data-accbatch-field="credential" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(credLockedNow ? '' : r.credential) + '"' +
        ' placeholder="' + (credLockedNow ? '已锁定' : '口令 / 密码库编号') + '"></td>' +
      '<td><input class="abatch-in" data-accbatch-field="url" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.url) + '" placeholder="https://…"></td>' +
      '<td><input class="abatch-in" data-accbatch-field="role" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.role) + '" placeholder="超级管理员 / 只读"></td>' +
      '<td><select class="abatch-in" data-accbatch-field="status" data-eid="' + esc(r.eid) + '" data-no-draft>' +
        Object.keys(ACCOUNT_STATUS).map(k => '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + esc(ACCOUNT_STATUS[k].label) + '</option>').join('') + '</select></td>' +
      '<td><input class="abatch-in" type="date" data-accbatch-field="expireDate" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.expireDate) + '"></td>' +
      '<td><input class="abatch-in" data-accbatch-field="note" data-eid="' + esc(r.eid) + '" data-no-draft value="' + esc(r.note) + '" placeholder="用途"></td>' +
      '<td class="nowrap"><button type="button" class="icon-btn" data-action="accbatch-del-row" data-eid="' + esc(r.eid) + '" title="删除这一行">' + icon('trash') + '</button></td></tr>'
  ).join('');
  return '<table class="abatch-table accbatch-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
}
function accBatchRefresh() {
  if (!accBatchState) return;
  const wrap = document.getElementById('accBatchTableWrap');
  if (wrap) wrap.innerHTML = accBatchTableHtml();
  const hint = document.getElementById('accBatchCustomerHint');
  if (hint) {
    const p = accBatchProject();
    hint.textContent = p && p.client && p.client.company ? '客户：' + p.client.company : '';
  }
  const msg = document.getElementById('accBatchMsg');
  if (msg) msg.innerHTML = accBatchState.msg ? esc(accBatchState.msg) : '';
}
function accBatchSyncRowsFromDom() {
  if (!accBatchState) return;
  document.querySelectorAll('[data-accbatch-field]').forEach(el => {
    const row = accBatchState.rows.find(r => r.eid === el.dataset.eid);
    if (!row) return;
    const field = el.dataset.accbatchField;
    if (field === 'url' && el.value !== row.url) row.urlAuto = false;
    row[field] = el.value;
  });
}
/* 同一台设备再加一个账号：在当前行下方插一条同设备、同平台的新行，并把光标放到账号输入框 */
function accBatchAddSameRow(eid) {
  if (!accBatchState) return;
  accBatchSyncRowsFromDom();
  const i = accBatchState.rows.findIndex(r => r.eid === eid);
  if (i < 0) return;
  const src = accBatchState.rows[i];
  const nr = accBatchRowOf(src.assetId, src.platform);
  nr.accountType = src.accountType; nr.status = src.status;
  nr.role = src.role; nr.expireDate = src.expireDate;
  /* 同一台设备再加一个账号：登录地址沿用上一行（自动带出的地址本来就是同一台设备） */
  nr.url = src.url; nr.urlAuto = src.urlAuto !== false && !!src.url;
  accBatchState.rows.splice(i + 1, 0, nr);
  accBatchState.msg = '已在同一台设备下新增一行账号';
  accBatchRefresh();
  const inp = document.querySelector('[data-accbatch-field="username"][data-eid="' + nr.eid + '"]');
  if (inp) inp.focus();
}
async function confirmAccountBatch() {
  if (!accBatchState) return;
  accBatchSyncRowsFromDom();
  const pid = accBatchState.projectId;
  if (!projectById(pid)) { toast('请选择关联项目'); return; }
  const snapshot = JSON.parse(JSON.stringify(DATA));
  const vaultEnc = credVaultOn() && cred.unlocked;      // 只有解锁状态才接受新凭据
  let added = 0, skipped = 0, encFailed = 0;
  const links = [];
  for (const r of accBatchState.rows) {
    const platform = String(r.platform || '').trim();
    const username = String(r.username || '').trim();
    if (!platform || !username) continue;   // 没填完的行直接忽略（预铺的设备行允许留空）
    const dup = DATA.accounts.some(c => c.projectId === pid && c.platform === platform && c.username === username);
    if (dup) { skipped += 1; continue; }
    const a = r.assetId ? assetById(r.assetId) : null;
    const plainCred = vaultEnc ? String(r.credential || '').trim() : '';
    let credential = '', credEnc = 0;
    if (plainCred) {
      try { credential = await CredVault.encrypt(cred.key, plainCred); credEnc = 1; }
      catch (e) { encFailed += 1; continue; }   // 加密失败这一行不落库，避免存明文
    }
    const acct = {
      id: uid(), projectId: pid, assetId: a ? a.id : null,
      platform, accountType: r.accountType || '系统管理员', username,
      credential, credEnc, url: String(r.url || '').trim(), role: r.role || '',
      status: r.status || 'active', expireDate: r.expireDate || '',
      ownerId: '', owner: '', note: r.note || ''
    };
    DATA.accounts.push(acct);
    if (credEnc === 1) cred.plain[acct.id] = plainCred;
    added += 1;
    links.push({ type: 'account', id: acct.id });
  }
  if (!added && !skipped) {
    toast(encFailed ? '凭据加密失败，未录入任何账号' : '没有可录入的行：请至少填写平台 / 系统与账号', 'warn');
    return;
  }
  logEvent('account', '批量录入账号：新增 ' + added + ' 条' + (skipped ? '、跳过重复 ' + skipped + ' 条' : ''),
    links.slice(0, 5).concat([{ type: 'project', id: pid }]), { type: 'project', id: pid });
  const ok = await save();
  if (!ok) {
    DATA = snapshot;
    accBatchState.msg = '本批未保存，已回滚：' + (DB.status.error || '请检查存储状态');
    accBatchRefresh();
    toast(accBatchState.msg, 'warn', 8000);
    return;
  }
  accBatchState = null;
  closeModal();
  state.view = 'assets'; state.assetTab = 'accounts'; render();
  toast('已批量录入账号 ' + added + ' 条' + (skipped ? '，跳过重复 ' + skipped + ' 条' : '') +
    (encFailed ? '，' + encFailed + ' 条因凭据加密失败未录入' : ''));
}

function exportLogCsv(kind) {
  const heads = ['标题', '类型', '关联项目', '当前状态', '优先级四象限', '责任人', '登记日期', '当前下一步（GTD）', '最终结论',
    '跟进序号', '跟进时间', '跟进后状态', '进展 / 排查结论', '下一步动作', '记录人'];
  const rows = [];
  /* 不指定 kind 的「导出明细」是问题/待办台账，不能把做完即闭环的小事混进去；
     显式导出 work 时才包含（目前界面没有这个入口，留给排查用）。 */
  const source = LOG_KIND[kind] ? DATA.logs.filter(l => l.kind === kind)
    : DATA.logs.filter(l => l.kind !== 'work');
  source.forEach(l => {
    const p = projectById(l.projectId);
    const base = [l.title, (LOG_KIND[l.kind] || {}).label, p ? p.name : '未关联项目',
      (LOG_STATUS[l.status] || {}).label,
      PRIORITY[priorityOf(l)] ? PRIORITY[l.priority].label : '',
      ownerLabel(l), l.date, mdText(l.nextAction), mdText(l.solution)];
    const ups = updatesOf(l);
    if (!ups.length) rows.push(base.concat(['', '', '', '（尚无跟进记录）', '', '']));
    else ups.forEach((u, i) => rows.push(base.concat([
      i + 1, fmtTime(u.at),
      (LOG_STATUS[u.status] || {}).label, mdText(u.text), u.next, authorLabel(u)
    ])));
  });
  exportTableXlsx((LOG_KIND[kind] ? LOG_KIND[kind].label : '事项') + '明细_' + todayKey(),
    LOG_KIND[kind] ? LOG_KIND[kind].label : '事项', heads, rows);
  toast('已导出 ' + rows.length + ' 条跟进流水');
}
/* 导出表格里的节假日一列：假期写名字，补班写「调休补班」，普通周末留空（星期那列已经写清楚了） */
function holCsvCell(k) {
  const h = HOL(k);
  if (!h) return '';
  if (h.kind === 'holiday') return h.name + ' 假期';
  if (h.kind === 'makeup') return h.name + ' 调休补班';
  return '';
}
function exportWeekCsv() {
  const heads = ['日期', '星期', '时段', '客户名称', '项目编号', '项目名称', '项目经理', '实施人员',
    '工作内容', '状态', '工作反馈', 'CASE / 现场情况', '遗留问题', '备注', '关联问题', '打卡', '时段工时(h)', '同段',
    '派单', '结算状态', '复核备注', '节假日 / 调休'];
  const rows = [];
  const slotSeq = {};      // 同一时段第几条：工时只在第 1 条写一次，财务合计不会重复
  const pushPlan = (k, p) => {
    const proj = projectById(p.projectId);
    const sk = slotKey(p);
    const n = slotPlans(p).length;
    const nth = (slotSeq[sk] = (slotSeq[sk] || 0) + 1);
    rows.push([fmtFullCN(k), WEEK_FULL_NAMES[dowOf(k)], PLAN_PERIOD[periodOf(p)].label,
      proj ? proj.client.company : '', proj ? proj.code : '', proj ? proj.name : '',
      proj ? managerLabel(proj) : '', staffLabel(p), mdText(p.title),
      (PLAN_STATUS[p.status] || PLAN_STATUS.todo).label,
      feedbackOf(p).note ? tlClip(mdText(feedbackOf(p).note), 120) : '未交代',
      p.caseNote, leftoverOf(p), p.note,
      logTitlesOfPlan(p),
      rvLabel('checkin', reviewStateOf(p, 'checkin')),
      nth === 1 && slotHours(p) > 0 ? slotHours(p) : '',
      n > 1 ? nth + '/' + n : '',
      reviewStateText(p, 'dispatch'),
      (SETTLE_STATE[settleOf(p).key] || {}).label,
      p.reviewNote || '', holCsvCell(k)]);
  };
  if (state.planRange === 'year') {
    for (let m = 0; m < 12; m++) {
      const keys = monthKeysOf(new Date(state.planYear, m, 1));
      const set = {};
      keys.forEach(k => { set[k] = 1; });
      const ps = DATA.plans.filter(p => set[p.date]);
      const st = reviewStats(ps);
      rows.push([state.planYear + '-' + pad(m + 1), '', '', '', '', '', '', '',
        ps.length + ' 条安排', '', '', '', '', '',
        st.checkin.yes + ' / ' + ps.length, '', '',
        st.dispatch.yes + ' / ' + ps.length, '', '未复核 ' + st.pending + ' 条，异常 ' + st.bad + ' 条', '']);
    }
  } else {
    rangeKeys().forEach(k => {
      const ps = plansOnSorted(k);
      if (!ps.length) rows.push([fmtFullCN(k), WEEK_FULL_NAMES[dowOf(k)], '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', holCsvCell(k)]);
      else ps.forEach(p => pushPlan(k, p));
    });
  }
  const suffix = state.planRange === 'year' ? state.planYear + '年'
    : state.planRange === 'month' ? toKey(state.monthStart).slice(0, 7)
    : toKey(state.weekStart) + '_' + toKey(addDays(state.weekStart, 6));
  exportTableXlsx('工作计划_' + suffix, '工作计划', heads, rows);
  toast('已导出' + (state.planRange === 'year' ? '本年 12 个月汇总' : state.planRange === 'month' ? '本月' : '本周') +
    ' ' + plansInRange().length + ' 条安排（含空白日期行）');
}
function exportReviewCsv() {
  const heads = ['日期', '星期', '时段', '项目编号', '项目名称', '项目经理', '实施人员', '工作内容',
    '关联问题', '安排状态', '打卡', '时段工时(h)', '同段', '派单', '加班档位', '加班申请', '加班单号',
    '结算状态', '复核确认', '确认时间', '申请批次', '批次状态', '复核备注', '复核时间'];
  const slotSeq = {};
  const lines = reviewScopeList().map(p => {
    const proj = projectById(p.projectId);
    const b = batchOfPlan(p);
    const sk = slotKey(p);
    const n = slotPlans(p).length;
    const nth = (slotSeq[sk] = (slotSeq[sk] || 0) + 1);
    return [fmtFullCN(p.date), WEEK_FULL_NAMES[dowOf(p.date)], PLAN_PERIOD[periodOf(p)].label,
      proj ? proj.code : '', proj ? proj.name : '', proj ? managerLabel(proj) : '', staffLabel(p), mdText(p.title),
      logTitlesOfPlan(p),
      (PLAN_STATUS[p.status] || PLAN_STATUS.todo).label,
      rvLabel('checkin', reviewStateOf(p, 'checkin')),
      nth === 1 && slotHours(p) > 0 ? slotHours(p) : '', n > 1 ? nth + '/' + n : '',
      reviewStateText(p, 'dispatch'),
      isOt(p) ? otKindLabel(p) : '',
      isOt(p) ? (OT_APPLY[otApplyOf(p)] || OT_APPLY.pending).label : '',
      isOt(p) ? (p.otNo || '') : '',
      (SETTLE_STATE[settleOf(p).key] || {}).label,
      isConfirmed(p) ? '已确认' : (canConfirm(p) ? '待确认' : '未齐'),
      isConfirmed(p) ? fmtTime(p.confirmedAt) : '',
      b ? settleMonthLabel(b.month) + ' 批次' : '', b ? (BATCH_STATUS[b.status] || {}).label : '',
      p.reviewNote || '', p.reviewedAt ? fmtTime(p.reviewedAt) : ''];
  });
  const name = state.reviewDim === 'manager' ? state.settleMonth : state.reviewDate;
  exportTableXlsx('复核结算_' + name, '复核结算', heads, lines);
  toast('已导出复核记录 ' + lines.length + ' 条');
}
function exportArchiveCsv() {
  const heads = ['标题', '类型', '关联项目', '项目编号', '优先级四象限', '责任人', '登记日期', '解决日期', '历时（天）',
    '跟进次数', '重开次数', '当前下一步（GTD）', '最终结论', '完整跟进流水'];
  const lines = archivedLogs().map(l => {
    const p = projectById(l.projectId);
    const flow = updatesOf(l).map((u, i) => '#' + (i + 1) + ' ' + fmtTime(u.at) + ' [' +
      (LOG_STATUS[u.status] || LOG_STATUS.open).label + '] ' + mdText(u.text) +
      (u.next ? '（下一步：' + u.next + '）' : '') + (authorLabel(u) ? ' - ' + authorLabel(u) : '')).join(' | ');
    return [l.title, (LOG_KIND[l.kind] || {}).label, p ? p.name : '未关联项目', p ? p.code : '',
      PRIORITY[priorityOf(l)] ? PRIORITY[l.priority].label : '',
      ownerLabel(l), l.date, l.resolvedAt ? toKey(new Date(l.resolvedAt)) : '', logDurationDays(l),
      followCount(l), l.reopenCount || 0, mdText(l.nextAction), mdText(l.solution), flow];
  });
  exportTableXlsx('问题归档_' + todayKey(), '问题归档', heads, lines);
  toast('已导出归档留档 ' + lines.length + ' 条');
}
function exportTodoArchiveCsv() {
  const heads = ['标题', '关联项目', '项目编号', '优先级四象限', '责任人', '截止日期', '完成日期', '历时（天）',
    '子任务进度', '跟进次数', '重开次数', '当前下一步（GTD）', '事项说明', '完整跟进流水'];
  const lines = archivedTodos().map(l => {
    const p = projectById(l.projectId);
    const subAll = subtasksOf(l);
    const flow = updatesOf(l).map((u, i) => '#' + (i + 1) + ' ' + fmtTime(u.at) + ' [' +
      (LOG_STATUS[u.status] || LOG_STATUS.open).label + '] ' + mdText(u.text) +
      (u.next ? '（下一步：' + u.next + '）' : '') + (authorLabel(u) ? ' - ' + authorLabel(u) : '')).join(' | ');
    return [l.title, p ? p.name : '未关联项目', p ? p.code : '',
      PRIORITY[priorityOf(l)] ? PRIORITY[l.priority].label : '',
      ownerLabel(l), l.date, l.resolvedAt ? toKey(new Date(l.resolvedAt)) : '', logDurationDays(l),
      subAll.length ? subAll.filter(s => s.done).length + '/' + subAll.length : '',
      followCount(l), l.reopenCount || 0, mdText(l.nextAction), mdText(l.detail), flow];
  });
  exportTableXlsx('待办归档_' + todayKey(), '待办归档', heads, lines);
  toast('已导出待办归档留档 ' + lines.length + ' 条');
}
/* 表格数据组装：导出 Excel 与「复制当前列表」共用同一份字段，避免两边漂移。
   都取当前筛选后的结果——列表看到什么，导出 / 复制就是什么。 */
function peopleTableData() {
  const heads = ['姓名', '工号 / 编号', '类型', '部门 / 团队', '岗位 / 角色', '联系电话', '电子邮箱', '状态',
    '参与项目数', '参与项目', '计划安排数', '问题数', '备注'];
  const lines = filteredPeople().map(p => {
    const links = personProjectsOf(p.id);
    return [p.name, p.code, (PERSON_TYPE[p.type] || {}).label, p.department, p.role, p.phone, p.email,
      (PERSON_STATUS[p.status] || {}).label, links.length,
      links.map(x => x.project.name).join('、'), personPlansOf(p.id).length, personLogsOf(p.id).length, p.note];
  });
  return { heads, lines };
}
function exportPeopleCsv() {
  const { heads, lines } = peopleTableData();
  exportTableXlsx('人员档案_' + todayKey(), '人员档案', heads, lines);
  toast('已导出 ' + lines.length + ' 位人员');
}
/* 把整张表按 TSV（制表符分列、换行分行）复制到剪贴板：粘到 Excel / WPS / 表格里会自动分列。
   引号、换行、制表符按 TSV 规则转义，避免一个电话里的空格把列撑歪。 */
function copyTableTsv(heads, lines, what) {
  const cell = v => String(v == null ? '' : v)
    .replace(/\t/g, ' ').replace(/\r?\n/g, ' ').trim();
  const tsv = [heads].concat(lines || []).map(r => r.map(cell).join('\t')).join('\r\n');
  if (!lines || !lines.length) { toast('当前列表没有可复制的记录'); return; }
  copyText(tsv, '已复制 ' + lines.length + ' 条' + (what || '记录') + '，粘贴到表格会自动分列');
}
function copyPeopleList() {
  const { heads, lines } = peopleTableData();
  copyTableTsv(heads, lines, '位人员');
}

/* ============ 复制单条记录：整理成可直接发给同事的可读文本 ============
 * 与「复制当前列表」不同——那条是整表 TSV 进 Excel；这里是某一个人的名片、
 * 某一个项目的概要，纯文本分行分栏，粘到微信/钉钉就能看。
 * 账号凭据一律不进文本（和导出、TSV 同一脱敏口径）。 */
function shareLines(title, pairs) {
  const out = ['【' + title + '】'];
  pairs.forEach(([k, v]) => {
    const s = String(v == null ? '' : v).replace(/\s*\n\s*/g, ' ').trim();
    if (s) out.push(k + '：' + s);
  });
  return out.join('\n');
}
function personShareText(p) {
  if (!p) return '';
  return shareLines((PERSON_TYPE[p.type] || {}).label || '人员' + ' · ' + p.name, [
    ['姓名', p.name], ['工号 / 编号', p.code],
    ['类型', (PERSON_TYPE[p.type] || {}).label],
    ['部门 / 团队', p.department], ['岗位 / 角色', p.role],
    ['联系电话', p.phone], ['电子邮箱', p.email],
    ['状态', (PERSON_STATUS[p.status] || {}).label], ['备注', p.note]
  ]);
}
function projectShareText(p) {
  if (!p) return '';
  /* 只留对外沟通要用的档案信息：状态 / 进度 / 安排 / 参与人员 / 备注是内部管理口径，
     发同事时用不上（参与人员名单和「备注：实施人员…」重复），已从复制文本里去掉。 */
  return shareLines('项目 · ' + p.name, [
    ['项目名称', p.name], ['项目编号', p.code],
    ['项目经理', managerLabel(p)], ['经理电话', p.managerPhone],
    ['客户名称', p.client.company], ['客户联系人', p.client.contact],
    ['客户电话', p.client.phone], ['客户邮箱', p.client.email],
    ['项目地址', projectAddressesText(p)]
  ]);
}
function accountShareText(c) {
  if (!c) return '';
  const p = projectById(c.projectId);
  const a = c.assetId ? assetById(c.assetId) : null;
  return shareLines('账号 · ' + (c.platform || c.username || '未命名'), [
    ['平台 / 系统', c.platform], ['账号类型', c.accountType],
    ['账号', c.username],
    ['权限 / 角色', c.role],
    ['登录地址', c.url], ['状态', (ACCOUNT_STATUS[c.status] || {}).label],
    ['有效期至', c.expireDate],
    ['关联项目', p ? p.name : ''], ['关联设备', a ? (a.sn || a.model) : ''],
    ['责任人', ownerLabel(c)], ['备注', c.note]
  ]);
}
function assetShareText(a) {
  if (!a) return '';
  const p = projectById(a.projectId);
  const lics = assetLicList(a);
  /* 产品类别 / 品牌 / 实施阶段 / 维保状态是内部管理字段，发同事用不上，已去掉；
     保留 SN、HASH、型号、维保起止、关联项目、License、备注。 */
  const lines = [
    ['序列号 SN', a.sn], ['设备指纹 HASH', a.hash],
    ['设备型号', a.model], ['资产编号', a.assetNo],
    ['软件版本', a.swVersion], ['特征库版本', a.sigVersion], ['授权类型', a.licType],
    ['维保服务等级', a.svcLevel],
    ['维保开始', a.warrantyStart || a.acceptedAt || ''],
    ['维保到期', a.warrantyEnd], ['安装位置', a.location], ['IP', a.ip],
    ['关联项目', p ? p.name : ''], ['责任人', ownerLabel(a)],
    ['License', lics.map(l => l.name).join('、')], ['备注', a.note]
  ];
  const text = shareLines('设备 · ' + (a.sn || a.model || '未命名'), lines);
  /* 附上这台设备上已有的账号 + 明文密码（用户要连账号密码一起发给工程师）。
     credDisplayOf 在未解锁时 text 为空——那种情况由 copyEntityInfo 先引导解锁，
     这里只拼能拿到的明文，避免发出一串空密码。 */
  const accts = DATA.accounts.filter(x => x.assetId === a.id);
  if (!accts.length) return text;
  const acctBlocks = accts.map(c => {
    const cd = credDisplayOf(c);
    return shareLines('账号 · ' + (c.platform || c.username || '未命名'), [
      ['平台 / 系统', c.platform], ['账号', c.username],
      ['密码', cd.text], ['登录地址', c.url], ['权限 / 角色', c.role]
    ]);
  });
  return text + '\n\n' + acctBlocks.join('\n\n');
}
/* 设备上有加密且本次会话未解锁的账号：先引导解锁，解锁后再复制，
   否则会粘出去一串空密码。返回 true 表示已接管（弹了框），调用方不要再复制。 */
function assetNeedsUnlock(a) {
  if (!a || !credVaultOn() || cred.unlocked) return false;
  return DATA.accounts.some(x => x.assetId === a.id && x.credEnc === 1 && x.credential);
}
function copyEntityInfo(kind, id) {
  if (kind === 'asset') {
    const a = assetById(id);
    if (assetNeedsUnlock(a)) {
      toast('这台设备有加密账号，先解锁口令才能带上密码');
      openCredUnlockModal({ onDone: () => copyEntityInfo('asset', id) });
      return;
    }
  }
  let text = '';
  if (kind === 'person') text = personShareText(personById(id));
  else if (kind === 'project') text = projectShareText(projectById(id));
  else if (kind === 'asset') text = assetShareText(assetById(id));
  else if (kind === 'account') text = accountShareText(accountById(id));
  if (text) copyText(text, '已复制这一条信息，可直接发给同事');
  else toast('没找到这条记录');
}
/* failMsg：失败提示按场景给。派单那种是弹窗，说「请手动选择文本复制」合适；
   项目资料路径在页面上是一行 code，同样的话就不贴切了。 */
function copyText(text, okMsg, onDone, failMsg) {
  // onDone 只在真的复制成功后才跑（失败提示走另一条路），用来记次数、刷按钮状态
  const done = () => {
    toast(okMsg || '已复制到剪贴板');
    if (typeof onDone === 'function') { try { onDone(); } catch (e) { /* 留痕失败不影响复制 */ } }
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (ok) done(); else toast(failMsg || '复制失败，请在弹窗里手动选择文本复制');
  };
  /* 局域网 http://内网IP 访问时页面不是「安全上下文」，剪贴板 API 要么不存在、
     要么异步失败；异步失败后再补同步方案已经错过了用户点击，浏览器会拒绝。
     所以非安全上下文直接用同步兜底，保住这次点击的手势。 */
  if (typeof window !== 'undefined' && window.isSecureContext === false) { fallback(); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else fallback();
}
/* 某天安排转成复制用的格子：每条 = [编号, 客户+内容, 项目经理, 现场]。
 * 请假也占位（用户要照常抄进内部表）：编号列写「请假」，内容列写假别+事由，
 * 人员列写请假人，现场列当天有项目活就写「现场」、只有请假就写「请假」。
 * 取消 / 顺延不算真实工作，仍不进表；工作内容是 Markdown，压成单行免得戳破表格。 */
function weekPlanDayCells(k) {
  const flat = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return plansOnSorted(k).filter(p => !isRetired(p)).map(p => {
    if (isLeave(p)) {
      const title = mdText(p.title);
      const why = title && title !== leaveLabel(p) ? ' · ' + title : '';
      return [flat('请假'), flat(leaveLabel(p) + why), flat(staffLabel(p)), '请假'];
    }
    const proj = projectById(p.projectId);
    return [
      flat((proj && proj.code) || ''),
      flat(((proj && proj.client && proj.client.company) || '') + mdText(p.title)),
      flat(proj ? managerLabel(proj) : ''),
      '现场'
    ];
  });
}
/* 一键复制本周安排：周一到周五横向排成一行，每天 4 格
 *   [项目编号] [客户+内容] [项目经理/接口人] [现场]
 * 共 20 格用 Tab 分隔；同一天多条按字段用 / 合并（一格一条对应）。 */
function weekPlanCopyText() {
  const cells = [];
  weekKeys().slice(0, 5).forEach(k => {           // 周一到周五
    const items = weekPlanDayCells(k);
    const site = items.some(x => x[3] === '现场') ? '现场' : (items.length ? '请假' : '');
    cells.push(items.map(x => x[0]).join('/'), items.map(x => x[1]).join('/'),
      items.map(x => x[2]).join('/'), site);
  });
  return cells.join('\t');
}
/* 备选：内部表把一整行合并成一格时，20 格横排没法拆列，只能整串塞进一格。
 * 这种表改用「每条安排一行」：Tab 分 5 列（日期 / 编号 / 客户+内容 / 项目经理 / 现场），
 * 换行分行，粘到合并格里就是一格一条，不会挤成一坨。请假同样占一行。 */
function weekPlanCopyTextLines() {
  const lines = [];
  weekKeys().slice(0, 5).forEach(k => {
    weekPlanDayCells(k).forEach(x => lines.push([fmtCN(k)].concat(x).join('\t')));
  });
  return lines.join('\n');
}
/* 工时结算：一个人一个月一张表，按经理分组导出，交给财务 / 人事核对 */
function exportSettlementCsv(onlyKey, monthArg) {
  const month = monthArg || state.settleMonth;
  const groups = settleGroupsOf(settleScopedPlans(month, state.settleIncludeFuture))
    .filter(g => !onlyKey || g.key === onlyKey);
  if (!groups.length) { toast('当前月份没有可导出的工作记录'); return; }
  const heads = ['归属月份', '项目经理', '经理电话', '项目编号', '项目名称', '工作日期', '时段', '时段工时(h)', '同段', '工作内容',
    '关联问题', '实施人员', '安排状态', '打卡', '派单状态', '复核确认', '申请批次', '批次发出时间', '结算状态', '缺口'];
  const rows = [];
  const slotSeq = {};
  groups.forEach(g => {
    g.plans.forEach(p => {
      const sk = slotKey(p);
      const sn = slotPlans(p).length;
      const sNth = (slotSeq[sk] = (slotSeq[sk] || 0) + 1);
      const proj = projectById(p.projectId);
      const s = settleOf(p);
      const b = batchOfPlan(p);
      rows.push([month, g.name || '未指定', g.phone, proj ? proj.code : '', proj ? proj.name : '',
        fmtFullCN(p.date), PLAN_PERIOD[periodOf(p)].label,
        sNth === 1 && slotHours(p) > 0 ? slotHours(p) : '', sn > 1 ? sNth + '/' + sn : '',
        mdText(p.title), logTitlesOfPlan(p), staffLabel(p),
        (PLAN_STATUS[p.status] || PLAN_STATUS.todo).label,
        reviewStateText(p, 'checkin'),
        reviewStateText(p, 'dispatch'),
        isConfirmed(p) ? '已确认 ' + fmtTime(p.confirmedAt) : '未确认',
        b ? settleMonthLabel(b.month) + ' 批次' : '', b && b.sentAt ? fmtTime(b.sentAt) : '',
        (SETTLE_STATE[s.key] || {}).label, s.miss.map(k => SETTLE_MISS[k]).join(' / ')]);
    });
  });
  const who = onlyKey ? (groups[0].name || '未指定经理') : '';
  exportTableXlsx('工时结算_' + month + (who ? '_' + who : ''), '工时结算', heads, rows);
  toast('已导出 ' + rows.length + ' 条工时结算记录');
}
function downloadDispatchTxt(key, monthArg) {
  const month = monthArg || state.settleMonth;
  const g = settleGroupByKey(key, month);
  if (!g) return;
  downloadBlob(dispatchText(g, month),
    '派单申请_' + month + '_' + (g.name || '未指定经理') + '.txt', 'text/plain;charset=utf-8', false);
  toast('派单申请已下载，可直接发给项目经理');
}
function importData(file) {
  return backupOperation('正在检查 JSON 记录', async () => {
    if (file.size > FullBackup.MAX_BYTES) throw new Error('记录文件超过 512 MB 上限');
    let data;
    try { data = JSON.parse(await file.text()); }
    catch (e) { throw new Error('不是合法 JSON 文件：' + (e && e.message ? e.message : '解析失败')); }
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        !Array.isArray(data.projects) || !Array.isArray(data.plans) || !Array.isArray(data.logs)) {
      throw new Error('不是工作台 JSON 记录文件：缺少项目 / 安排 / 记录这三张表');
    }
    const restored = finalizeData(normalize(data));
    const bytes = DB.encodeData(restored);
    document.getElementById('backupProgress').hidden = true;
    if (!await askConfirm('JSON 导入只恢复记录，不含外置原文件；会覆盖' +
      (DB.mode() === 'server' ? '服务端全部业务数据，影响所有使用者' : '本机全部业务数据') +
      '。请先做完整备份，确定继续吗？')) return false;
    document.getElementById('backupProgress').hidden = false;
    /* 落盘成功后才切换内存数据；万一切换/重绘出错，把内存退回旧数据，
       别让页面上显示的和磁盘里存的变成两份。 */
    const prevData = DATA;
    const prevState = {
      selectedProjectId: state.selectedProjectId,
      assetProject: state.assetProject, assetCustomer: state.assetCustomer,
      assetStatus: state.assetStatus, assetKeyword: state.assetKeyword,
      credentialShown: state.credentialShown, projectKeyword: state.projectKeyword,
      issueFilter: state.issueFilter, personType: state.personType,
      personStatus: state.personStatus, personKeyword: state.personKeyword,
      reviewFilter: state.reviewFilter, reviewDim: state.reviewDim
    };
    try {
      await DB.restoreFile(bytes);
      DATA = restored;
      cred.unlocked = false; cred.key = null; cred.plain = {}; cred.onDone = null;
      state.selectedProjectId = (DATA.projects[0] || {}).id || null;
      state.assetProject = 'all'; state.assetCustomer = 'all'; state.assetStatus = 'all'; state.assetKeyword = ''; state.credentialShown = {};
      state.projectKeyword = ''; state.issueFilter = 'all';
      state.personType = 'all'; state.personStatus = 'all'; state.personKeyword = '';
      state.reviewFilter = 'all'; state.reviewDim = 'time';
      closeModal(); render();
    } catch (e) {
      DATA = prevData;
      Object.assign(state, prevState);
      throw e;
    }
    toast('JSON 记录已校验落盘；外置文件需另行恢复，加密凭据仍需原口令解锁', '', 7000);
    return true;
  });
}

