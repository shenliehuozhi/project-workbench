/* ============================================================
 * assetview.js —— 从 app.js 拆出：资产台账视图
 * 经典脚本、全局作用域；必须在 app.js 之前加载。
 * 本文件所有函数 / const 仍是全局的，供 app.js 的事件分发与视图直接调用。
 * ============================================================ */

/* ============ 视图：资产台账 ============ */
function filteredAssets() {
  /* board（实施进度）页展示的也是硬件设备，导出 / 计数必须跟它同口径；
     只有账号资产页才走账号表。原来写 === 'assets'，看板页导出会错出账号表。 */
  const isAsset = state.assetTab !== 'accounts';
  const kw = state.assetKeyword.trim().toLowerCase();
  return (isAsset ? DATA.assets : DATA.accounts).filter(x => {
    if (state.assetProject !== 'all' && x.projectId !== state.assetProject) return false;
    if (state.assetCustomer !== 'all' && assetCompanyOf(x) !== state.assetCustomer) return false;
    const sk = isAsset ? stageOf(x) : x.status;
    if (state.assetStatus !== 'all' && sk !== state.assetStatus) return false;
    if (!kw) return true;
    /* 项目名称与项目编号一一对应，搜哪个都能定位；客户名称同样算命中 */
    const pj = x.projectId ? projectById(x.projectId) : null;
    const pjText = pj ? [pj.name, pj.code, (pj.client && pj.client.company) || ''].join(' ') : '';
    const hay = isAsset
      ? [x.category, x.brand, x.model, x.cpu, x.sn, x.hash, x.assetNo, x.location, x.firmware,
         x.swVersion, x.sigVersion, x.licType, x.svcLevel, x.ip, x.owner, x.note, pjText, licSearchText(x)]
      : [x.platform, x.accountType, x.username, x.url, x.role, x.owner, x.note, pjText];
    return hay.join(' ').toLowerCase().indexOf(kw) >= 0;
  }).sort((a, b) => (a.projectId || '').localeCompare(b.projectId || '') ||
    (a.model || a.platform || '').localeCompare(b.model || b.platform || ''));
}
/* ---- License：上传 / 预览 / 下载 / 删除 ---- */
let pendingLic = [];      // 新登记设备时先选文件，保存设备后再一并挂上
function licBadgeHtml(a, expiredN) {
  const n = assetLicCount(a);
  return '<span class="lic-badge' + (expiredN ? ' lic-badge-warn' : '') + '" title="已关联 ' + n + ' 个 License 文件">' +
    icon('clipboard') + '<span>授权 ' + n + (expiredN ? ' · 过期 ' + expiredN : '') + '</span></span>';
}
/* 搜索要能按授权找到设备：文件名、证书号、产品线、证书里绑的 SN 都算命中 */
function licSearchText(a) {
  return assetLicList(a).map(x => {
    const p = x.parsed || {};
    return [x.name, x.note, p.certId, p.product, p.mode, p.serial, p.subject, p.fingerprint]
      .filter(Boolean).join(' ');
  }).join(' ');
}
function findLicById(licId) {
  let hit = null;
  DATA.assets.some(a => {
    const x = assetLicList(a).find(l => l.id === licId);
    if (x) { hit = x; return true; }
    return false;
  });
  return hit || pendingLic.find(l => l.id === licId) || null;
}
/* ---- 证书与设备的「身份核对」----
   证书里有两个身份位：<serial>（SN）和 <hash>（设备指纹 HASH）。
   规矩只有一条：同类比同类——设备 SN ↔ 证书 SN、设备 HASH ↔ 证书 HASH，绝不拿 SN 去比 HASH。
   试用证书会把机器指纹写进 serial 位（甚至两个字段对调），所以先按「值」把每个证书字段
   归到它真正对应的设备字段上，再比较：对得上同类 = 通过；对上异类 = 按值归位；都对不起 = 不一致。 */
function licIdBucket(base, key, v) {
  if ((base[key] || []).some(x => idSame(x, v))) return 'own';
  const other = key === 'sn' ? 'hash' : 'sn';
  if ((base[other] || []).some(x => idSame(x, v))) return 'cross';
  return 'none';
}
/* 这台设备认的 SN / HASH：设备档案 > 表单里刚填的 > 已挂授权里最新的一份（第一份证书定基准） */
function licIdentityBase(a, pool) {
  const form = document.getElementById('formAsset');
  const fv = n => { const el = form && form.querySelector('[name="' + n + '"]'); return el ? String(el.value || '').trim() : ''; };
  const base = { sn: [], hash: [] };
  const put = (k, v) => { if (v && !base[k].some(x => idSame(x, v))) base[k].push(v); };
  put('sn', a && a.sn); put('hash', a && a.hash);
  if (!a) { put('sn', fv('sn')); put('hash', fv('hash')); }
  const top = licNewestOf((pool || []).filter(x => x && x.parsed));
  const p = top && top.parsed;
  if (p) {
    const s = String(p.serial || ''), h = String(p.fingerprint || '');
    if (!base.sn.length && !base.hash.length) {
      /* 设备两个字段都空：第一份证书自己定基准。serial 长得像指纹、hash 位不像，
         说明厂商把两个字段写反了，先按形状把它们各归各位，别把指纹学成 SN */
      if (looksFingerprint(s) && !looksFingerprint(h)) { put('hash', s); if (h) put('sn', h); }
      else { if (s) put('sn', s); if (h) put('hash', h); }
    } else {
      [[s, 'sn'], [h, 'hash']].forEach(([v, k]) => {
        if (!v) return;
        const b = licIdBucket(base, k, v);
        if (b === 'cross') put(k === 'sn' ? 'hash' : 'sn', v);  // 值写反了，按值归位
        else if (!base[k].length) put(k, v);                    // 档案里这条线还空着，用它补基准
      });
    }
  }
  return base;
}
/* 逐项核对一份证书；基准里某条线还没值时，这份证书的值把它补上 */
function licCheckAgainst(p, base) {
  const res = { ok: true, rejects: [], notes: [], learn: [], lines: [], identified: false, cross: false };
  if (!p) return res;
  /* 基准全空（第一份证书自己定规矩）时，若 serial 长得像指纹而 hash 位不像，
     说明厂商把两个字段写反了：先按形状各归各位，再学进基准，绝不把指纹记成设备 SN */
  let snVal = String(p.serial || ''), fpVal = String(p.fingerprint || '');
  if (!base.sn.length && !base.hash.length && looksFingerprint(snVal) && !looksFingerprint(fpVal)) {
    const t = snVal; snVal = fpVal; fpVal = t;
    res.cross = true;
    res.notes.push('证书把设备指纹写在了 SN 位，已按值归位核对');
  }
  [['sn', snVal, 'SN'], ['hash', fpVal, 'HASH']].forEach(([k, v, label]) => {
    if (!v) return;
    res.identified = true;
    const dev = (base[k] || [])[0] || '';
    const b = licIdBucket(base, k, v);
    if (b === 'own') res.lines.push({ field: label, cert: v, dev: dev, state: 'ok' });
    else if (b === 'cross') {
      const other = k === 'sn' ? 'hash' : 'sn';
      const ov = (base[other] || [])[0] || '';
      res.notes.push('证书 ' + label + ' 位写的是设备 ' + (other === 'hash' ? 'HASH' : 'SN') + '（' + v + '），已按值归位核对');
      res.lines.push({ field: label, cert: v, dev: ov, state: 'cross' });
    } else if (!dev) {
      res.learn.push({ k: k, v: v });
      res.lines.push({ field: label, cert: v, dev: '', state: 'learn' });
    } else {
      /* 两个同类值都对不上，但「另一条线」还空着且这个值形状符合那条线：
         说明证书只带了一个身份位、还写在了另一个字段里，收下并把那条线补上。
         设备 SN / HASH 都齐时不会走这里——那时任何对不上的值一律拒收。 */
      const other = k === 'sn' ? 'hash' : 'sn';
      const otherEmpty = !(base[other] || []).length;
      const fitsOther = k === 'sn' ? looksFingerprint(v) : !looksFingerprint(v);
      if (otherEmpty && fitsOther) {
        res.learn.push({ k: other, v: v });
        res.notes.push('证书 ' + label + ' 位的 ' + v + ' 按值归到设备 ' + (other === 'sn' ? 'SN' : 'HASH') + ' 上');
        res.lines.push({ field: label, cert: v, dev: '', state: 'learn' });
        return;
      }
      res.ok = false;
      res.rejects.push({ field: label, k: k, cert: v, dev: dev });
      res.lines.push({ field: label, cert: v, dev: dev, state: 'bad' });
    }
  });
  return res;
}
function licLearn(base, res) {
  (res.learn || []).forEach(x => { if (!base[x.k].some(y => idSame(y, x.v))) base[x.k].push(x.v); });
}
/* 已经在清单里的证书：算一遍它和设备是不是对得上，供标签、详情、自检共用 */
function licIdentityIssue(meta, aOrId) {
  const a = aOrId && typeof aOrId === 'object' ? aOrId : (aOrId ? assetById(aOrId) : null);
  const p = meta && meta.parsed;
  if (!a || !p) return null;
  return licCheckAgainst(p, licIdentityBase(a, assetLicList(a)));
}
/* 拒收明细：留在弹窗里，不随 toast 消失 */
let licRejects = [];
function licRejectHtml() {
  if (!licRejects.length) return '';
  const rows = licRejects.map(r =>
    '<li><b>' + esc(r.name) + '</b>' +
      r.reasons.map(x => '<div class="lic-reject-line">证书 ' + esc(x.field) + ' <code>' + esc(x.cert) +
        '</code> ↔ 设备 ' + esc(x.field) + ' <code>' + esc(x.dev) + '</code> 不一致</div>').join('') +
    '</li>').join('');
  return '<div class="lic-reject" id="licReject">' +
    '<div class="lic-reject-head">' + icon('alert') +
      '<b>' + licRejects.length + ' 份证书与这台设备不一致，未录入</b>' +
      '<button type="button" class="btn btn-sm" data-action="lic-reject-dismiss">知道了</button></div>' +
    '<ul>' + rows + '</ul>' +
    '<div class="lic-reject-tip">SN 只与设备 SN 比、HASH 只与设备 HASH 比；确属别的机器请换文件，' +
      '设备档案抄错请点「编辑设备」更正 SN / HASH 后重传。</div></div>';
}
/* 解析出来的东西压成几个小标签：产品线、授权类型、证书号、绑定 SN、验签结果 */
function licChips(m, assetId) {
  const p = m && m.parsed;
  if (!p) return '';
  const out = [];
  if (p.product) out.push(p.product + (p.mode ? ' / ' + p.mode : ''));
  if (p.licType) out.push(LIC_TYPE_LABEL[p.licType] || p.licType);
  if (p.certId) out.push('#' + p.certId);
  if (p.customer) out.push('客户 ' + p.customer);
  /* 这里写的是证书里的原始字段名，不暗示它一定是设备 SN：试用证书的 serial 位常放机器指纹 */
  if (p.serial) out.push((p.serialFrom === 'name' ? '文件名 SN ' : '证书 serial ') + p.serial);
  if (p.fingerprint) out.push('证书 hash ' + p.fingerprint);
  if (p.sign === 'verified') out.push('已验签');
  /* 标签只看「同类比同类」的结果：证书把指纹写在 SN 位时给一条归位说明，不再误报 SN 不符 */
  const issue = licIdentityIssue(m, assetId);
  if (issue && issue.notes.length) {
    const crossSn = issue.lines.some(l => l.state === 'cross' && l.field === 'SN');
    const crossFp = issue.lines.some(l => l.state === 'cross' && l.field === 'HASH');
    out.push('~' + (crossSn && crossFp ? 'SN / HASH 位写反，已归位'
      : crossSn ? 'SN 位=设备HASH' : crossFp ? 'HASH 位=设备SN' : '按值归位核对'));
  }
  if (issue && issue.rejects.some(r => r.field === 'SN')) out.push('!SN 与设备不符');
  if (issue && issue.rejects.some(r => r.field === 'HASH')) out.push('!HASH 与设备不符');
  return out.length ? '<div class="lic-chips">' +
    out.map(t => {
      const cls = t.charAt(0) === '!' ? ' chip-warn' : t.charAt(0) === '~' ? ' chip-note' : '';
      const title = t.charAt(0) === '~' && issue ? ' title="' + esc(issue.notes.join('；')) + '"' : '';
      return '<span class="lic-chip' + cls + '"' + title + '>' + esc(t.replace(/^[!~]/, '')) + '</span>';
    }).join('') + '</div>' : '';
}
function licRowHtml(meta, assetId, newestId) {
  const expired = meta.expireAt && meta.expireAt < todayKey();
  const soon = meta.expireAt && !expired && meta.expireAt <= toKey(addDays(new Date(), 60));
  /* 多份授权时标出哪份是「当前有效」：续期后旧的那份只作留档，到期不再提醒。
     解析失败的文件没有生效日，不参与先后排序，也就不能冒充「历史」 */
  const rankTag = (meta.parseError || !newestId) ? '' : (meta.id === newestId
    ? '<span class="tag tag-green" title="生效日最晚的一份，到期提醒与维保推算都以它为准">当前有效</span>'
    : '<span class="tag tag-gray" title="更早的授权，只作留档">历史</span>');
  const detailBtn = meta.parsed
    ? '<button type="button" class="link-btn" data-action="lic-detail" data-id="' + esc(assetId || '') +
      '" data-lic="' + esc(meta.id) + '">详情</button>' : '';
  const acts = (meta.demo
    ? detailBtn + '<span class="tag tag-gray" title="演示数据只有清单，没有真实文件">示例条目</span>'
    : detailBtn +
      '<button type="button" class="link-btn" data-action="lic-preview" data-lic="' + esc(meta.id) + '">预览</button>' +
      '<button type="button" class="link-btn" data-action="lic-download" data-lic="' + esc(meta.id) + '">下载</button>') +
    '<button type="button" class="icon-btn" data-action="lic-delete" data-id="' + esc(assetId || '') + '" data-lic="' + esc(meta.id) + '" title="删除">' + icon('trash') + '</button>';
  const start = meta.startAt || (meta.parsed && meta.parsed.beginAt) || '';
  /* 证书里给的是一段区间：生效日也要能改，否则只看到期日就丢掉「什么时候开始生效」
     两个日期单独占一行，跟标签挤在一行会把文件名和标签都压断 */
  const dates = '<div class="lic-dates">' +
    '<span class="lic-dl">生效</span>' +
    '<input class="lic-expire" type="date" data-lic-start="' + esc(meta.id) + '" data-asset="' + esc(assetId || '') +
      '" value="' + esc(start) + '" title="License 生效日，留空表示不限">' +
    '<span class="lic-arrow">→</span>' +
    '<span class="lic-dl">到期</span>' +
    '<input class="lic-expire" type="date" data-lic-expire="' + esc(meta.id) + '" data-asset="' + esc(assetId || '') +
      '" value="' + esc(meta.expireAt || '') + '" title="License 到期日，留空表示长期">' +
    (expired ? '<span class="tag tag-red">已过期</span>' : soon ? '<span class="tag tag-orange">即将到期</span>' : '') +
    '</div>';
  return '<div class="lic-row">' +
    '<span class="lic-kind lic-' + esc(meta.kind || 'file') + '">' + esc(LIC_KIND_LABEL[meta.kind] || '文件') + '</span>' +
    '<div class="lic-main">' +
      '<div class="lic-name" title="' + esc(meta.name) + '">' + esc(meta.name) + '</div>' +
      '<div class="lic-meta">' + rankTag + fmtBytes(meta.size) +
        (meta.uploadedAt ? ' · ' + fmtTime(meta.uploadedAt) + ' 上传' : '') +
        (meta.pending ? ' · <span class="tag tag-blue">待保存</span>' : '') +
        (meta.parseError ? ' · <span class="tag tag-red">解析失败</span>' : '') +
      '</div>' + licChips(meta, assetId) +
      (meta.parseError
        ? '<div class="lic-fail">' + icon('alert') + '<span>自动解析失败：' + esc(meta.parseError) +
          '；文件已保留，' + (meta.startAt || meta.expireAt ? '日期以手动填写为准' : '请手动填写下方的生效 / 到期日') +
          '</span></div>'
        : '') + dates +
    '</div>' +
    '<span class="lic-acts">' + acts + '</span></div>';
}
function setLicDate(assetId, licId, field, val) {
  const a = assetId ? assetById(assetId) : null;
  const meta = a ? assetLicList(a).find(x => x.id === licId) : pendingLic.find(x => x.id === licId);
  if (!meta) return;
  if (field === 'startAt') meta.startAt = val || '';
  else meta.expireAt = val || '';
  if (a) save();
  licRefreshUi();
}
function setLicExpire(assetId, licId, val) {
  setLicDate(assetId, licId, 'expireAt', val);
}
function licListHtml(a) {
  const list = assetLicList(a);
  if (!list.length) return '<div class="lic-empty">还没有上传 License。授权书、保修函、证书扫描件都可以放这里，排查或验收时不用再翻邮件。</div>';
  /* 最新的一份排最上面；有多份时才标「当前有效 / 历史」 */
  const sorted = licSortDesc(list);
  const newestId = sorted.length > 1 ? sorted[0].id : '';
  return sorted.map(x => licRowHtml(x, a.id, newestId)).join('');
}
function licPendingHtml() {
  if (!pendingLic.length) return '<div class="lic-empty">还没有选择文件。保存设备后会自动挂上。</div>';
  const sorted = licSortDesc(pendingLic);
  const newestId = sorted.length > 1 ? sorted[0].id : '';
  return sorted.map(x => licRowHtml(Object.assign({}, x, { pending: true }), '', newestId)).join('');
}
function licRefreshUi() {
  const box = document.getElementById('licBox');
  if (!box) return;
  const a = box.dataset.assetId ? assetById(box.dataset.assetId) : null;
  box.innerHTML = a ? licListHtml(a) : licPendingHtml();
  const cnt = document.getElementById('licCount');
  if (cnt) cnt.textContent = a ? assetLicCount(a) : pendingLic.length;
  const route = document.getElementById('licRoute');
  if (route) route.innerHTML = a ? '' : licRouteHtml();
  const reject = document.getElementById('licRejectZone');
  if (reject) reject.innerHTML = licRejectHtml();
  refreshLicCustomerZone();
  /* 文件中心把 License 也算归档文件：这里增删后要同步刷新，免得切回去看到旧清单 */
  if (typeof fcRefreshList === 'function' && typeof state !== 'undefined' && state.view === 'files') fcRefreshList();
}
/* 证书绑定的 SN 已经在台账里：不用重新建档，直接把这批文件挂到那台设备上。
   但如果证书里的指纹和那台设备对不上，就不能顺着 SN 直接挂过去——SN 抄错时，
   拿别人的机器编号去匹配是最容易出事的一种 */
function licRouteHtml() {
  /* 证书里的两个值都可能写的是这台设备的 SN 或 HASH，按值去找设备，别只认 serial */
  const vals = [];
  pendingLic.forEach(x => { if (x.parsed) { if (x.parsed.serial) vals.push(x.parsed.serial); if (x.parsed.fingerprint) vals.push(x.parsed.fingerprint); } });
  if (!vals.length) return '';
  const hit = DATA.assets.find(a => vals.some(v => idSame(v, a.sn) || idSame(v, a.hash))) || null;
  if (!hit) return '';
  const p = projectById(hit.projectId);
  const base = licIdentityBase(hit, assetLicList(hit));
  const bad = [];
  pendingLic.forEach(x => {
    if (!x.parsed) return;
    const r = licCheckAgainst(x.parsed, base);
    if (r.rejects.length) bad.push({ name: x.name, reasons: r.rejects });
  });
  if (bad.length) {
    const lines = bad.map(b => b.reasons.map(r =>
      '<div>· ' + esc(b.name) + '：证书 ' + esc(r.field) + ' <b>' + esc(r.cert) + '</b> ↔ 设备 ' +
      esc(r.field) + ' <b>' + esc(r.dev) + '</b> 不一致</div>').join('')).join('');
    return '<div class="lic-route lic-route-warn">' +
      '<div class="lic-route-text">' + icon('alert') +
        '<span><b>不能直接导入到「' + esc(hit.sn || hit.hash || '这台设备') + '」</b>：' +
        'SN 只能与设备 SN 比、HASH 只能与设备 HASH 比，以下证书有标识对不上，已拦下。' + lines +
        '确认设备档案抄错时，请先编辑设备更正 SN / HASH。</span></div></div>';
  }
  return '<div class="lic-route">' +
    '<div class="lic-route-text">' + icon('info') +
      '<span>证书里的 SN / HASH 与已登记设备 <b>' + esc(hit.sn || hit.hash) + '</b> 一致：' +
      esc(hit.model || '未填型号') + (p ? ' · ' + esc(p.name) : '') + '。不需要重复建档。</span></div>' +
    '<button type="button" class="btn btn-sm btn-primary" data-action="lic-route" data-id="' + esc(hit.id) + '">' +
      '导入到这台设备</button></div>';
}
/* 把待上传清单收成设备上正式存储的元数据：解析结果要留着，否则重新打开就丢了 */
function licMetaOf(x) {
  return {
    id: x.id, name: x.name, size: x.size, type: x.type, kind: x.kind,
    startAt: x.startAt || (x.parsed && x.parsed.beginAt) || '',
    expireAt: x.expireAt || '', note: x.note || '', uploadedAt: x.uploadedAt,
    parsed: x.parsed || null, parseError: x.parseError || ''
  };
}
function attachPendingTo(assetId) {
  const a = assetById(assetId);
  if (!a || !pendingLic.length) return;
  /* 走「SN 已登记」这条捷径时两道核对照样要过：SN↔SN、HASH↔HASH，任一不一致都不许挂上去 */
  const base = licIdentityBase(a, assetLicList(a));
  const list = [];
  const bad = [];
  pendingLic.forEach(x => {
    const r = x.parsed ? licCheckAgainst(x.parsed, base) : { rejects: [], learn: [] };
    if (r.rejects.length) { bad.push({ name: x.name, reasons: r.rejects }); return; }
    licLearn(base, r);
    list.push(x);
  });
  if (bad.length) {
    licRejects = bad;
    licRefreshUi();
    const f = bad[0].reasons[0];
    toast('已拒绝 ' + bad.length + ' 份：证书 ' + f.field + ' ' + f.cert + ' ↔ 设备 ' + f.field + ' ' + f.dev + ' 不一致，未录入');
    return;
  }
  if (!list.length) return;
  a.licenses = assetLicList(a).concat(list.map(licMetaOf));
  pendingLic = [];
  /* 顺着 SN 导入的多半是续期件：按最新一份把维保区间往前推，别让设备还挂着旧期限 */
  const top = licNewestOf(a.licenses);
  const topBegin = top && top.parsed && top.parsed.beginAt;
  const topEnd = (top && top.expireAt) || '';
  let renewed = '';
  if (topBegin && (!a.warrantyStart || topBegin > a.warrantyStart)) {
    renewed = (a.warrantyStart || '未填') + ' → ' + topBegin;
    a.warrantyStart = topBegin;
  }
  /* 到期日跟着最新一份证书走：证书里的 end 就是这段维保的终点 */
  if (topEnd && (!a.warrantyEnd || topEnd > a.warrantyEnd)) a.warrantyEnd = topEnd;
  logEvent('license', '导入 License 到「' + (a.model || a.sn) + '」：' + list.map(x => x.name).join('、') +
    (renewed ? '（续期，维保起算日 ' + renewed + '）' : ''),
    [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
    { type: 'asset', id: a.id });
  save();
  closeModal();
  state.view = 'assets'; state.assetTab = 'assets'; render();
  const ex = list.filter(x => x.expireAt).map(x => x.expireAt).sort()[0];
  toast('已导入 ' + list.length + ' 份授权到「' + (a.model || a.sn) + '」' + (ex ? '，有效期至 ' + ex : '') +
    (renewed ? '；维保起算日推后到 ' + a.warrantyStart : ''));
}
/* 解析结果压成一句人能读的话，写进 License 备注：列表、详情、导出表格都能看到 */
function licNoteOf(p) {
  if (!p) return '';
  const bits = [];
  if (p.customer || p.subject) bits.push('客户：' + (p.customer || p.subject));
  if (p.product) bits.push(p.product + (p.mode ? ' / ' + p.mode : ''));
  if (p.certId) bits.push('证书 ' + p.certId);
  return bits.join(' · ');
}
/* 只有本来就该是文本的授权文件，解析不出来才算「失败」；
   PDF / 扫描件 / 压缩包本来就读不出字段，不冒称失败，也别报红吓人 */
const LIC_TEXT_EXT = /\.(lic|license|txt|xml)$/i;
const licParseExpected = (name, kind) => kind === 'lic' || LIC_TEXT_EXT.test(String(name || ''));
/* 公司名归一化：全角半角、分隔符、空格一律不算差异 */
const customerNorm = t => String(t || '').replace(/[\s·・.。,，()（）\-—_/]/g, '').toUpperCase();
/* 两个客户名是不是同一家：证书写全称、档案里写简称，只要互相包含就算 */
function customerLike(x, y) {
  const a = customerNorm(x), b = customerNorm(y);
  if (!a || !b) return false;
  return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
}
/* 证书上的客户名称 → 台账里的项目：按客户公司名互相比对
   证书上常写「星海供应链 · 边界防护」这种「公司 + 子系统」的写法，所以除了互相包含，
   再给一条共同前缀的兜底（>=4 个字且占到较短一方一半以上），比纯字符串相等实用得多。
   注意返回的是**候选列表**：同一个客户往往有多个项目（分期 / 分场地 / 续签），
   这里不能替用户拍板，交给调用方按「1 个直接选中、多个让人再选」处理 */
function projectsByCustomer(name) {
  const c = String(name || '').trim();
  if (!c) return [];
  const norm = customerNorm;
  const n = norm(c);
  if (n.length < 2) return [];
  const prefixLen = (x, y) => {
    let i = 0;
    while (i < x.length && i < y.length && x.charAt(i) === y.charAt(i)) i++;
    return i;
  };
  const list = DATA.projects.filter(p => {
    const co = norm(p.client && p.client.company);
    if (!co) return false;
    if (co === n || co.indexOf(n) >= 0 || n.indexOf(co) >= 0) return true;
    const k = prefixLen(co, n);
    return k >= 4 && k / Math.min(co.length, n.length) >= 0.5;
  });
  return sortProjectsByActivity(list);
}
/* 只认唯一命中：需要「客户到底对应哪个项目」的场合（详情页提示等）用它 */
function projectByCustomer(name) {
  const list = projectsByCustomer(name);
  return list.length === 1 ? list[0] : null;
}
/* 最新一份授权里的客户名称：只有解析成功的证书才有 */
function licCustomerOfAsset(a) {
  if (!a) return '';
  const top = licNewestOf(assetLicList(a).filter(x => x && x.parsed));
  const p = top && top.parsed;
  return p ? (p.customer || p.subject || '') : '';
}
/* 客户没匹配上项目时的引导卡：说清楚是哪位客户、现在挂在哪个项目、下一步该做什么，
   并给一个直接建档的按钮（会把客户名预填进项目表单） */
function licCustomerAlertHtml(customer, assetId, inForm) {
  const cur = assetId ? projectById((assetById(assetId) || {}).projectId) : null;
  const detail = '证书上的客户 <b>' + esc(customer) + '</b> 在现有项目档案里没有对应项目' +
    (cur ? '，这台设备目前归档在「' + esc(cur.name) + '」' : '') +
    '。先建档' + (inForm ? '再保存这台设备' : '后会把设备改挂过去') + '，避免归错项目。';
  return '<div class="lic-customer-alert">' +
    '<span class="lca-ico">' + icon('alert') + '</span>' +
    '<div class="lca-text"><b>请先创建项目档案</b><span>' + detail + '</span></div>' +
    '<button type="button" class="btn btn-sm btn-primary" data-action="new-project-for-customer" ' +
      'data-customer="' + esc(customer) + '" data-asset="' + esc(assetId || '') + '" data-form="' + (inForm ? '1' : '') + '">' +
      icon('plus') + '新建项目档案</button></div>';
}
/* 客户命中多个项目：不是「没建档」，而是「建了不止一个」。下拉已经过滤成这家客户，
   再把候选项目摆成一排按钮，点一下就选中，别让人去翻整张项目表 */
function licCustomerPickHtml(customer, list, inForm) {
  const chips = list.map(p => '<button type="button" class="lic-pick-chip" data-action="lic-pick-project" data-id="' +
    esc(p.id) + '" title="' + esc((p.code ? p.code + ' · ' : '') + (p.client && p.client.company ? p.client.company : '')) + '">' +
    esc(p.name) + '</button>').join('');
  return '<div class="lic-customer-alert is-pick">' +
    '<span class="lca-ico">' + icon('info') + '</span>' +
    '<div class="lca-text"><b>这家客户有 ' + list.length + ' 个项目，请选一个</b>' +
      '<span>证书上的客户 <b>' + esc(customer) + '</b> 在档案里有 ' + list.length +
      ' 个项目，下拉已按客户过滤；设备要挂到哪一个' + (inForm ? '，选好再保存' : '') + '？</span>' +
      '<div class="lic-pick-list">' + chips + '</div>' +
      '<button type="button" class="link-btn" data-action="lic-all-projects">改从全部项目里选</button>' +
    '</div></div>';
}
/* 下拉按证书客户过滤：只留这家客户的项目。
   keep 为 false 时连原来的选中值也清掉 —— 同一客户多个项目时，初始那个「第一个项目」
   只是列表默认值，不是用户的选择，留着会让人以为已经选好了 */
function licFilterProjects(sel, list, customer, keep) {
  if (!sel) return '';
  const old = keep === false ? '' : sel.value;
  sel.innerHTML = '<option value="">— 请选择项目（该客户 ' + list.length + ' 个）—</option>' +
    list.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) +
      (p.code ? '　' + esc(p.code) : '') + '</option>').join('');
  const still = list.some(p => p.id === old) ? old : '';
  sel.value = still;
  sel.dataset.filtered = '1';
  sel.classList.toggle('field-filled', !!still);
  uiSyncAll();
  return still;
}
/* 反过来：过滤后想选别的客户的项目，一键恢复整张项目表 */
function licAllProjects(sel) {
  if (!sel) return;
  const keep = sel.value;
  sel.innerHTML = '<option value="">— 请选择项目 —</option>' + projectOptions('', false);
  sel.value = keep;
  delete sel.dataset.filtered;
  sel.classList.toggle('field-filled', !!keep);
  uiSyncAll();
}
/* 设备详情里判断该不该提醒：项目客户名与证书客户名对得上就不打扰，对不上才提示。
   注意「多个项目」不等于「没建档」——那是同一客户有多个项目，得让人去改选一个 */
function licCustomerAlertOfAsset(a) {
  if (!a) return '';
  const customer = licCustomerOfAsset(a);
  if (!customer) return '';
  const cur = projectById(a.projectId);
  const curCo = cur && cur.client && cur.client.company;
  if (curCo && customerLike(customer, curCo)) return '';
  const hits = projectsByCustomer(customer);
  if (hits.length === 1 && cur && hits[0].id === cur.id) return '';
  if (hits.length > 1) {
    return '<div class="lic-customer-alert is-pick">' +
      '<span class="lca-ico">' + icon('info') + '</span>' +
      '<div class="lca-text"><b>证书客户有 ' + hits.length + ' 个项目，这台设备还没挑定</b>' +
        '<span>证书上的客户 <b>' + esc(customer) + '</b> 在档案里有 ' + hits.length + ' 个项目' +
        (cur ? '，当前挂在「' + esc(cur.name) + '」' : '，这台设备现在没有关联项目') +
        '。进编辑里选对的那一个，避免归错项目。</span>' +
        '<div class="lic-pick-list">' + hits.map(p =>
          '<span class="lic-pick-chip is-static">' + esc(p.name) + (p.code ? '　' + esc(p.code) : '') + '</span>').join('') + '</div>' +
      '</div>' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="edit-asset" data-id="' + esc(a.id) + '">' +
        icon('edit') + ' 改选项目</button></div>';
  }
  return licCustomerAlertHtml(customer, a.id, false);
}
function refreshLicCustomerZone() {
  const zone = document.getElementById('licCustomerZone');
  if (!zone) return;
  const a = zone.dataset.assetId ? assetById(zone.dataset.assetId) : null;
  zone.innerHTML = a ? licCustomerAlertOfAsset(a) : '';
}
/* 项目下拉先置空：证书客户没有对应档案时，绝不能让设备静默挂到第一个项目上 */
function licBlankProject(sel) {
  if (!sel) return;
  if (!sel.querySelector('option[value=""]')) {
    const o = document.createElement('option');
    o.value = ''; o.textContent = '— 请先为证书客户新建项目档案 —';
    sel.insertBefore(o, sel.firstChild);
  }
  sel.value = '';
  sel.classList.remove('field-filled');
  uiSyncAll();
}
/* 回填表单时把证书里写反的两个身份位调换回来：
   设备已有 SN / HASH 时按值归位；两个都还没有时，靠「4-4-4-4 十六进制」形状认出机器指纹。
   否则会出现「设备 SN 填了一串指纹、设备 HASH 填了一串序列号」的交叉错填。 */
function licPairForForm(p, asset) {
  const base = licIdentityBase(asset, asset ? assetLicList(asset) : pendingLic.slice());
  let serial = String(p.serial || ''), fingerprint = String(p.fingerprint || '');
  const snCross = serial && licIdBucket(base, 'sn', serial) === 'cross';
  const fpCross = fingerprint && licIdBucket(base, 'hash', fingerprint) === 'cross';
  let cross = !!(snCross || fpCross);
  if (snCross && fpCross) { const t = serial; serial = fingerprint; fingerprint = t; }
  else if (snCross && !fingerprint) { fingerprint = serial; serial = ''; }
  else if (fpCross && !serial) { serial = fingerprint; fingerprint = ''; }
  if (!cross && looksFingerprint(serial) && (!fingerprint || !looksFingerprint(fingerprint))) {
    const t = serial; serial = looksFingerprint(fingerprint) ? '' : fingerprint; fingerprint = t;
    cross = true;
  }
  return { serial: serial, fingerprint: fingerprint, cross: cross };
}
/* 用解析结果补全设备表单：只填空字段，已经填了的（人填的）一律不动。
   同一台设备可能压着多份授权（首次 + 续期），一律拿「最新的那份」说话 */
function licFillForm(got, asset) {
  const out = { sn: '', note: '', category: '', hash: '', project: null, customer: '', projectMissing: '', warrantyStart: '', warrantyEnd: '', renewFrom: '', cross: false };
  const form = document.getElementById('formAsset');
  if (!form || !got || !got.length) return out;
  const snIn = form.querySelector('[name="sn"]');
  const noteIn = form.querySelector('[name="note"]');
  const catIn = form.querySelector('[name="category"]');
  const hashIn = form.querySelector('[name="hash"]');
  const projSel = form.querySelector('[name="projectId"]');
  const all = (asset ? assetLicList(asset) : pendingLic).filter(x => x && x.parsed);
  const fresh = got.map(x => x.meta).filter(Boolean);
  const first = licNewestOf(all.length ? all : fresh);
  if (!first) return out;
  const p = first.parsed;
  /* 只有「刚上传的这份」正好是最新的，续期才成立；补传一张旧证书不该把维保区间改回去 */
  const isFresh = fresh.some(x => x.id === first.id);
  const pair = licPairForForm(p, asset);
  out.cross = pair.cross;
  if (snIn && !snIn.value.trim() && pair.serial && !(asset && asset.sn)) {
    snIn.value = pair.serial;
    snIn.classList.add('field-filled');
    snIn.dispatchEvent(new Event('input', { bubbles: true }));
    out.sn = pair.serial;
  }
  /* 产品类别主要按 model 来（ips → NIPS、ids → NIDS，跟设备 lic_object 一致）；
     model 没收录的型号才取证书的 <product type>（COLLAPSAR / ADS / ICEYE→NIDPS），
     连 product type 都没有才退回 <config model> 的产品系列串。
     设备型号是具体机型（PowerEdge R750 这种），证书里没有，留给人手填 */
  const catSrc = String(p.modelType || '').trim() || String(p.productType || '').trim() || String(p.model || '').trim();
  if (catIn && !String(catIn.value || '').trim() && catSrc && !(asset && asset.category)) {
    const m = (p.modelType || p.productType) ? catSrc : (/[a-z]/.test(catSrc) && catSrc === catSrc.toLowerCase() ? catSrc.toUpperCase() : catSrc);
    catIn.value = m;
    catIn.classList.add('field-filled');
    out.category = m;
  }
  /* 设备指纹：证书里的 hash 就是这台机器的指纹，和 SN 一起构成「授权绑给谁」的凭据 */
  if (hashIn && !hashIn.value.trim() && pair.fingerprint && !(asset && asset.hash)) {
    hashIn.value = pair.fingerprint;
    hashIn.classList.add('field-filled');
    hashIn.dispatchEvent(new Event('input', { bubbles: true }));
    out.hash = pair.fingerprint;
  }
  /* 证书的 begin / end 就是这段维保的起止：空着就一并带入，续期时整段往前推。
     合同月数已删除，到期日不再推算，人也能直接在表单里改 */
  const wsIn = form.querySelector('[name="warrantyStart"]');
  const weIn = form.querySelector('[name="warrantyEnd"]');
  /* 项目服务期只是「先替你填着」：证书带来更具体的日期时可以覆盖，不算把人填的值改掉 */
  const autoStart = !!(wsIn && wsIn.dataset.svcAuto === '1');
  const autoEnd = !!(weIn && weIn.dataset.svcAuto === '1');
  const curStart = wsIn && !autoStart ? String(wsIn.value || '').trim() : '';
  const curEnd = weIn && !autoEnd ? String(weIn.value || '').trim() : '';
  if (wsIn && p.beginAt) {
    if (!curStart && !(asset && asset.warrantyStart)) {
      wsIn.value = p.beginAt;
      wsIn.classList.add('field-filled');
      delete wsIn.dataset.svcAuto;
      out.warrantyStart = p.beginAt;
    } else if (isFresh && curStart && p.beginAt > curStart) {
      /* 续保：新证书从更晚的日期起算，旧区间作废 */
      wsIn.value = p.beginAt;
      wsIn.classList.add('field-filled');
      out.renewFrom = curStart;
      out.warrantyStart = p.beginAt;
    }
  }
  /* 到期日只在「空着」或「证书更晚」时覆盖：人工顺延到更晚的日期优先，别被旧证书改回去 */
  if (weIn && p.expireAt && (!curEnd || p.expireAt > curEnd)) {
    weIn.value = p.expireAt;
    weIn.classList.add('field-filled');
    delete weIn.dataset.svcAuto;
    out.warrantyEnd = p.expireAt;
  }
  /* 客户名称落在项目上：
     1 个命中 → 直接选中；多个命中 → 下拉过滤成这家客户的项目，并明确要求再选一个；
     一个都没有 → 才提示先建项目档案。
     无论哪种，都不能让「默认第一个项目」把设备静默归到错误客户名下 */
  out.customer = p.customer || p.subject || '';
  const hint = document.getElementById('licCustomerHint');
  if (out.customer && hint) {
    const hits = projectsByCustomer(out.customer);
    const only = hits.length === 1 ? hits[0] : null;
    const cur = projSel && projSel.value ? projectById(projSel.value) : null;
    const touched = !!(projSel && projSel.dataset.touched === '1');
    const curCo = cur && cur.client && cur.client.company;
    const same = !!(curCo && customerLike(out.customer, curCo));
    const curHit = !!(cur && hits.some(h => h.id === cur.id));
    /* 唯一命中：下拉先过滤成这家客户，再把它填上 —— 过滤是为了不被别的客户项目带偏，
       填上是省事；想选别的客户的项目，提示区里留了「改从全部项目里选」 */
    if (!asset && only && projSel && !touched) {
      licFilterProjects(projSel, hits, out.customer, true);
      projSel.value = only.id;
      projSel.classList.add('field-filled');
      uiSyncAll();
      svcFillFromProject(projSel);
      out.project = only;
    }
    const filteredLink = () => (projSel && projSel.dataset.filtered === '1'
      ? ' <button type="button" class="link-btn" data-action="lic-all-projects">改从全部项目里选</button>' : '');
    const okLine = cust => '<span class="lca-ok">' + icon('check') +
      '证书授权给：<b>' + esc(cust) + '</b>　→ 已选中项目「' + esc((out.project || only || cur || {}).name || '') + '」</span>' +
      filteredLink();
    if (!asset) {
      /* 顺序要紧：没被人工动过时，「下拉里默认第一个项目」绝不等于「已经选好」 */
      if (touched && curHit) {
        hint.innerHTML = okLine(out.customer);
      } else if (touched && cur && same) {
        hint.innerHTML = '<span class="lca-ok">' + icon('check') +
          '证书授权给：<b>' + esc(out.customer) + '</b>　→ 与手动选择的项目「' + esc(cur.name) + '」一致</span>';
      } else if (!touched && hits.length > 1) {
        /* 同一客户多个项目：下拉只留这家客户的项目并清空，等人在里面点一个 —— 自动挑哪个都是猜 */
        licFilterProjects(projSel, hits, out.customer, false);
        out.projectPick = out.customer;
        out.projectChoices = hits.length;
        hint.innerHTML = licCustomerPickHtml(out.customer, hits, true);
      } else if (!touched && only && projSel && projSel.value === only.id) {
        hint.innerHTML = okLine(out.customer);
      } else if (touched && cur) {
        /* 人自己选过项目：不拦着，但把「可能是新客户」这条明确摆出来 */
        hint.innerHTML = '<span class="lca-plain">证书授权给：<b>' + esc(out.customer) +
          '</b>，当前选的是「' + esc(cur.name) + '」。若这是新客户，</span>' +
          '<button type="button" class="link-btn" data-action="new-project-for-customer" data-customer="' +
          esc(out.customer) + '" data-form="1">先新建项目档案</button>';
      } else {
        licBlankProject(projSel);
        out.projectMissing = out.customer;
        hint.innerHTML = licCustomerAlertHtml(out.customer, '', true);
      }
    } else if (cur && (same || curHit)) {
      hint.innerHTML = '<span class="lca-ok">' + icon('check') +
        '证书授权给：<b>' + esc(out.customer) + '</b>　→ 与当前项目「' + esc(cur.name) + '」一致</span>';
    } else {
      hint.innerHTML = licCustomerAlertHtml(out.customer, '', true);
    }
  }
  if (noteIn && !noteIn.value.trim() && p.subject && !asset) {
    noteIn.value = licNoteOf(p);
    noteIn.classList.add('field-filled');
    out.note = p.subject;
  }
  return out;
}
async function handleLicUpload(input) {
  const files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  const box = document.getElementById('licBox');
  const a = box && box.dataset.assetId ? assetById(box.dataset.assetId) : null;
  const previousAsset = a && JSON.parse(JSON.stringify(a));
  const okNames = [], storageFailures = [];
  const got = [];          // 解析出内容并收下的条目
  const bare = [];         // 身份不一致，拒收（连文件字节都不写）
  const failed = [];       // 文本类授权文件解析失败：保留文件，转人工填日期
  const unverified = [];   // 解析了但没读到 SN / HASH，无法核对（扫描件 / 压缩包）
  let offline = false;
  licRejects = [];
  /* 基准：设备档案 > 表单里刚填的 > 已挂授权里最新的一份。
     已有授权时后续每一份都必须过这一关：SN 只与设备 SN 比、HASH 只与设备 HASH 比，
     两条线任一不一致就拒收；设备两个值都空时，本批第一份证书负责把基准定下来。 */
  const base = licIdentityBase(a, a ? assetLicList(a) : pendingLic.slice());
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > LIC_MAX_BYTES) { toast('「' + f.name + '」超过 ' + fmtBytes(LIC_MAX_BYTES) + '，未上传'); continue; }
    const meta = {
      id: uid(), name: f.name, size: f.size, type: f.type || '',
      kind: licKindOf(f.name, f.type), startAt: '', expireAt: '', note: '',
      uploadedAt: Date.now(), parsed: null
    };
    /* 先解析再落库：证书里写着的生效/到期日、绑定 SN、设备指纹、客户名称直接变成元数据 */
    let r = null, learnedCheck = null;
    const countsBefore = [got.length, failed.length, unverified.length];
    try { r = await LicParse.parseFile(f); } catch (e) { r = { ok: false, error: (e && e.message) || '解析失败' }; }
    const pm = LicParse.toMeta(r);
    if (pm) {
      const check = licCheckAgainst(pm, base);
      if (check.rejects.length) {
        bare.push({ name: f.name, reasons: check.rejects });
        continue;              // 标识不是这台机器的：拒收，连文件字节都不进 IndexedDB
      }
      if (!check.identified) unverified.push(f.name);
      meta.parsed = pm;
      if (pm.beginAt) meta.startAt = pm.beginAt;
      if (pm.expireAt) meta.expireAt = pm.expireAt;
      meta.note = licNoteOf(pm);
      got.push({ meta: meta, r: r });
      learnedCheck = check;
    } else if (licParseExpected(f.name, meta.kind)) {
      /* 该是文本的授权文件却读不出内容：把原因留在条目上，文件照收，日期转手工 */
      meta.parseError = (r && r.error) || '文件内容无法识别';
      failed.push({ name: f.name, error: meta.parseError });
    } else {
      unverified.push(f.name); // 图片 / PDF / 压缩包：没有可核对的身份位，收下但不冒称核对过
    }
    try {
      if (!await licPut(meta.id, f)) offline = true;
    } catch (e) {
      got.length = countsBefore[0]; failed.length = countsBefore[1]; unverified.length = countsBefore[2];
      storageFailures.push(f.name + '：' + e.message);
      continue;
    }
    if (learnedCheck) licLearn(base, learnedCheck);
    if (a) a.licenses = assetLicList(a).concat([meta]);
    else pendingLic.push(Object.assign({}, meta, { blob: f }));
    okNames.push(f.name);
  }
  licRejects = bare;          // 拒收明细留在弹窗里的红色提示卡，不随 toast 消失
  if (!okNames.length) {
    licRefreshUi();
    if (bare.length) {
      const f = bare[0].reasons[0];
      toast('已拒绝 ' + bare.length + ' 份：证书 ' + f.field + ' ' + f.cert + ' ↔ 设备 ' +
        f.field + ' ' + f.dev + ' 不一致，未录入；详见下方提示卡');
    } else {
      toast(storageFailures.length ? '原文件未录入：' + storageFailures.join('；') : '没有文件被录入');
    }
    return;
  }
  const previousEvents = DATA.events.slice();
  const filled = licFillForm(got, a);
  if (a) {
    logEvent('license', '上传 License：' + okNames.join('、') +
      (got.length ? '（解析成功 ' + got.length + ' 份' + (failed.length ? '，失败 ' + failed.length + ' 份' : '') + '）' : ''),
      [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
      { type: 'asset', id: a.id });
    if (!await save() && DB.mode() === 'server') {
      Object.keys(a).forEach(key => delete a[key]); Object.assign(a, previousAsset);
      DATA.events = previousEvents;
      licRefreshUi();
      toast('原文件已保留，但设备关联提交未确认：' + DB.status.error + '；请核对后再操作');
      return;
    }
  }
  licRefreshUi();
  /* 证书刚带来的维保期可能与项目服务期不同：把不一致提示同步刷出来，让人决定按哪边 */
  svcRefreshHint(document.getElementById('formAsset') ? null : a);
  /* 证书客户名同理：与项目不一致时给回填入口 */
  custRefreshHint(document.getElementById('formAsset') ? null : a);
  const msg = storageFailures.length ? ['未录入：' + storageFailures.join('；')] : [];
  const filledBits = [];
  if (filled.sn) filledBits.push('SN ' + filled.sn);
  if (filled.hash) filledBits.push('HASH ' + filled.hash);
  if (filled.category) filledBits.push('产品类别 ' + filled.category);
  if (filled.warrantyStart) filledBits.push('维保开始 ' + filled.warrantyStart);
  if (filled.warrantyEnd) filledBits.push('维保到期 ' + filled.warrantyEnd);
  if (filled.project) filledBits.push('项目「' + filled.project.name + '」');
  if (filled.renewFrom) msg.push('按最新证书续期：维保起算日 ' + filled.renewFrom + ' → ' + filled.warrantyStart);
  if (filledBits.length) msg.push('已按证书填好 ' + filledBits.join('、'));
  if (got.length) {
    const p = got[0].meta.parsed;
    const span = (p.beginAt || p.expireAt) ? '，有效期 ' + (p.beginAt || '不限') + ' → ' + (p.expireAt || '长期') : '';
    msg.push('解析 ' + got.length + ' 份授权' + span);
  } else {
    msg.push('已添加 ' + okNames.length + ' 个文件');
  }
  if (filled.cross) msg.push('证书把设备指纹写在 SN 位，已按值归位，不算 SN 不符');
  const snElNow = document.querySelector('#formAsset [name="sn"]');
  if (!a && filled.cross && !filled.sn && !(snElNow && String(snElNow.value || '').trim()))
    msg.push('这份证书只带设备指纹、没有可用 SN，请手动填写序列号 SN 再保存');
  if (filled.projectMissing) msg.push('证书客户「' + filled.projectMissing + '」没有对应项目档案，请先新建项目档案再保存设备');
  if (filled.projectPick) msg.push('证书客户「' + filled.projectPick + '」名下有 ' + filled.projectChoices + ' 个项目，请在「关联项目」里选一个再保存');
  if (bare.length) {
    const f = bare[0].reasons[0];
    msg.push('已拒绝 ' + bare.length + ' 份标识不一致的证书：' + bare[0].name +
      '（证书 ' + f.field + ' ' + f.cert + ' ↔ 设备 ' + f.field + ' ' + f.dev + '），详见提示卡');
  }
  const needKey = got.some(x => x.r && x.r.needKey);
  if (failed.length) msg.push(failed.length + ' 份解析失败（' + failed[0].error +
    '），文件已保留，请手动填写生效 / 到期日');
  if (needKey) msg.push('v2 加密授权未能解出字段：常用 coll.pub 已内置，其他型号可到「数据管理 → 设备公钥」追加导入后重新上传');
  if (unverified.length) msg.push(unverified.length + ' 份文件没读到 SN / HASH，已收下但未做身份核对');
  if (a && licCustomerAlertOfAsset(a)) msg.push('证书客户与当前项目对不上，请先新建项目档案再调整设备归属');
  if (offline) msg.push('浏览器未允许本地存储，刷新后会丢');
  toast(msg.join('；'));
}
function licBlobOf(licId) {
  return licGet(licId).then(blob => {
    if (blob) return blob;
    const meta = findLicById(licId);
    toast((DB.mode() === 'server' ? '服务端缺少「' : '本机找不到「') + ((meta && meta.name) || '该文件') + '」原件；请在数据管理中从保存原件的浏览器补齐');
    return null;
  }).catch(e => { toast(e.message); return null; });
}
function licPreview(licId) {
  licBlobOf(licId).then(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank');
    if (!w) {
      const a = document.createElement('a');
      a.href = url; a.download = (findLicById(licId) || {}).name || 'license';
      document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}
function licDownload(licId) {
  licBlobOf(licId).then(blob => {
    if (!blob) return;
    const meta = findLicById(licId) || {};
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = meta.name || 'license';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('已下载「' + (meta.name || 'License') + '」');
  });
}
async function licDelete(assetId, licId) {
  const a = assetId ? assetById(assetId) : null;
  const meta = a ? assetLicList(a).find(x => x.id === licId) : pendingLic.find(x => x.id === licId);
  if (!meta) return;
  if (!await askConfirm('删除 License「' + meta.name + '」？\n' + (DB.mode() === 'server' ? '只移除清单与关联，服务端及浏览器原件保留。' : '保存清单成功后删除本机文件，无法恢复。'))) return;
  if (a) {
    const previousLicenses = assetLicList(a).slice(), previousEvents = DATA.events.slice();
    a.licenses = assetLicList(a).filter(x => x.id !== licId);
    logEvent('license', '删除 License「' + meta.name + '」',
      [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
      { type: 'asset', id: a.id });
    if (!await save()) {
      a.licenses = previousLicenses; DATA.events = previousEvents;
      toast('清单变更未确认，原件保留：' + DB.status.error); return;
    }
  } else {
    pendingLic = pendingLic.filter(x => x.id !== licId);
  }
  licDrop(licId);
  licRefreshUi();
  toast('已删除「' + meta.name + '」');
}
function dropPendingLic() {
  pendingLic.forEach(x => licDrop(x.id));
  pendingLic = [];
}
/* ---- 弹窗：授权详情 ----
   证书里读到的东西全部摊开，顺手和当前设备核对一遍：
   SN 对不对、有效期有没有被改过、签名是否匹配已知签发公钥。 */
/* ---- 特性模块（NGFW）----
   证书里只写英文代码（appid / ips / av / url / fw …），中文名在 LicParse 的对照表里补。
   特征库类（带 expiration）单独标到期日 —— 证书本身没过期、特征库先过期是最常见的坑。 */
function licFeatureName(f) {
  return String(f.cn || f.key || f.label || '');
}
function licFeaturesHtml(features) {
  const list = (features || []).filter(f => f && (f.key || f.label || f.cn));
  if (!list.length) return '';
  /* 有独立到期日的（特征库订阅）排前面；其次启用在前，停用沉底 */
  const rank = f => (f.expiration ? 0 : 10) + (f.enabled === 'off' ? 1 : 0);
  const sorted = list.slice().sort((a, b) => rank(a) - rank(b));
  const subs = list.filter(f => f.expiration).length;
  const today = typeof todayKey === 'function' ? todayKey() : '';
  const rows = sorted.map(f => {
    const off = f.enabled === 'off';
    const expired = !!(today && f.expiration && f.expiration < today);
    return '<div class="lic-feat-row' + (off ? ' is-off' : '') + '">' +
      '<div class="lic-feat-main"><b>' + esc(licFeatureName(f)) + '</b>' +
        (f.cn ? '<code>' + esc(f.key) + '</code>' : '<span class="lic-feat-todo" title="证书里只有代码，中文名还没收录">中文名待补</span>') +
        (f.capacity ? '<span class="lic-feat-cap">规格 ' + esc(f.capacity) + '</span>' : '') +
      '</div>' +
      '<div class="lic-feat-side">' +
        (off ? '<span class="lic-feat-state">未授权</span>' : '') +
        (f.expiration ? '<span class="lic-feat-end' + (expired ? ' is-exp' : '') + '">' +
          (expired ? '已过期 ' : '到期 ') + esc(f.expiration) + '</span>' : '') +
      '</div>' +
    '</div>';
  }).join('');
  return '<div class="sub-head lic-feat-head"><span>特性模块' +
      '<span class="lic-feat-cnt">' + list.length + ' 项' +
        (subs ? ' · ' + subs + ' 项带独立到期日' : '') + '</span></span></div>' +
    '<div class="lic-feat" id="licFeat">' + rows + '</div>';
}
function licDetailRows(p) {
  const rows = [];
  const add = (k, v) => { if (v) rows.push([k, v]); };
  add('容器格式', p.fmt === 'NSFL' ? 'NSFL v1（签名 + AES-128-CBC 加密）'
    : p.fmt === 'V2' ? '加密容器 v2（RSA 头 + AES-256-CBC，公钥 ' + (p.keyBy || '设备') + '）'
      : p.fmt === 'XML' ? '明文 XML' : '文本授权');
  add('证书编号', p.certId);
  add('授权类型', LIC_TYPE_LABEL[p.licType] || p.licType);
  add('类型描述', p.typeDesc);
  add('产品线', p.product ? p.product + (p.mode ? ' / ' + p.mode : '') : '');
  add('产品版本', p.productVersion || p.certVersion);
  /* 产品类别那一格按 model 显示（ips → NIPS / ids → NIDS，全大写）；
     model 没收录的型号才退回 <product type>（ICEYE 记 NIDPS） */
  add('产品类别', String(p.modelType || p.productType || '').toUpperCase());
  /* 型号：<product model> 优先，老证书在 <private><config model>；ICEYE 的 ips/ids 就是 NIPS/NIDS */
  add('产品系列 / 型号', p.model ? p.model + (p.modelLabel ? ' · ' + p.modelLabel : '') +
    (p.productType ? '' : '（导入时填到「产品类别」）') : '');
  add('客户名称', p.customer || p.subject);
  add('绑定 SN', p.serial ? p.serial + (p.serialFrom === 'name' ? '（正文未写序列号，取自文件名）' : '') : '');
  add('设备指纹', p.fingerprint);
  add('全部指纹', (p.fingerprints || []).length > 1
    ? p.fingerprints.join(' / ') + (p.hashCount ? '（共 ' + p.hashCount + ' 条）' : '') : '');
  add('生效日期', p.beginAt);
  add('证书到期', p.expireAt);
  add('授权规格', (p.seats || []).map(s => s.label + ' ' + s.value).join(' / '));
  add('授权细节', (p.details || []).map(d => d.label + ' ' + d.value).join('；'));
  /* 服务 / 应用：已经并进「特性模块」的（ICEYE 的 <service><function>）不再重复列一遍 */
  const svcExtra = (p.services || []).filter(s => {
    const nm = String(s.name || s.label || '').toLowerCase();
    return nm && !(p.features || []).some(f => String(f.key || '').toLowerCase() === nm);
  });
  add('服务 / 应用', svcExtra.map(s => {
    const nm = s.name || s.label || '';
    return nm + (s.enabled === 'false' ? '（未授权）' : '') + (s.end ? ' 至 ' + s.end : '');
  }).join('；'));
  add('其它开关', (p.flags || []).join(' · '));
  add('授权说明', p.desc);
  return rows;
}
function licDetailChecks(meta, a) {
  const p = meta.parsed;
  const out = [];
  /* 与设备核对：SN↔SN、HASH↔HASH 两条线分开写清楚；证书把值写反了会注明「按值归位」 */
  const issue = licIdentityIssue(meta, a);
  const lines = issue ? issue.lines : [];
  const sn = lines.find(l => l.field === 'SN');
  const fp = lines.find(l => l.field === 'HASH');
  if (sn) {
    if (sn.state === 'ok')
      out.push({ ok: true, title: 'SN 一致', text: '设备 SN ' + sn.dev + ' ↔ 证书 SN ' + sn.cert });
    else if (sn.state === 'cross')
      out.push({ ok: true, title: 'SN 位写的是设备 HASH', text: '证书 serial ' + sn.cert +
        ' 与设备 HASH ' + sn.dev + ' 一致；这份证书按指纹绑定，不参与 SN 比较' });
    else if (sn.state === 'learn')
      out.push({ ok: null, title: '设备 SN 还没登记', text: '证书 SN 是 ' + sn.cert + '，补到设备档案后会自动核对' });
    else
      out.push({ ok: false, title: 'SN 不一致', text: '设备 SN ' + sn.dev + ' ↔ 证书 SN ' + sn.cert +
        '：这份授权不是发给这台机器的，或者档案里的 SN 抄错了' });
  } else if (p.serial) {
    out.push({ ok: null, title: '设备 SN 还没登记', text: '证书 SN 是 ' + p.serial + '，补到设备档案后会自动核对' });
  } else {
    out.push({ ok: null, title: '证书里没有绑定 SN', text: '只能按授权对象或文件名人工确认归属' });
  }
  if (fp) {
    if (fp.state === 'ok')
      out.push({ ok: true, title: 'HASH 一致', text: '设备 HASH ' + fp.dev + ' ↔ 证书 HASH ' + fp.cert });
    else if (fp.state === 'cross')
      out.push({ ok: true, title: 'HASH 位写的是设备 SN', text: '证书 hash ' + fp.cert +
        ' 与设备 SN ' + fp.dev + ' 一致；已按值归位，不算指纹不符' });
    else if (fp.state === 'learn')
      out.push({ ok: null, title: '设备档案还没登记 HASH', text: '证书 HASH 是 ' + fp.cert + '，补到设备上就能自动核对' });
    else
      out.push({ ok: false, title: 'HASH 不一致', text: '设备 HASH ' + fp.dev + ' ↔ 证书 HASH ' + fp.cert +
        '：证书不是给这台机器签的，或换过主板需要重新出证' });
  } else if (p.fingerprint) {
    out.push({ ok: null, title: '设备档案还没登记 HASH', text: '证书 HASH 是 ' + p.fingerprint + '，补到设备上就能自动核对' });
  }
  if (issue && issue.notes.length)
    out.push({ ok: null, title: '字段按值归位', text: issue.notes.join('；') });
  if (p.beginAt) {
    const cur = meta.startAt || p.beginAt;
    out.push({
      ok: cur === p.beginAt, title: '生效日期 ' + p.beginAt,
      text: cur === p.beginAt ? '与证书一致' : '档案记为 ' + cur + '，证书原文 ' + p.beginAt
    });
  }
  if (p.expireAt) {
    const cur = meta.expireAt || '';
    if (!cur) out.push({ ok: false, title: '有效期还是空的', text: '可以一键按证书填报 ' + p.expireAt });
    else if (cur === p.expireAt) out.push({ ok: true, title: '有效期与证书一致', text: cur });
    else out.push({
      ok: cur > p.expireAt, title: cur > p.expireAt ? '证书原文已过，档案记的是续期后的日期' : '档案日期比证书原文早',
      text: '证书原文 ' + p.expireAt + '，当前记为 ' + cur
    });
  }
  return out;
}
function openLicDetail(assetId, licId) {
  const a = assetId ? assetById(assetId) : null;
  const meta = a ? assetLicList(a).find(x => x.id === licId) : pendingLic.find(x => x.id === licId);
  if (!meta || !meta.parsed) { toast('这份文件还没解析出授权信息'); return; }
  const p = meta.parsed;
  const kv = licDetailRows(p).map(([k, v]) =>
    '<div class="kv-row"><span class="kv-k">' + esc(k) + '</span><span class="kv-v">' + esc(v) + '</span></div>').join('');
  const checks = licDetailChecks(meta, a).map(c =>
    '<div class="chk' + (c.ok === true ? ' ok' : c.ok === false ? ' warn' : '') + '">' +
      '<b>' + esc(c.title) + '</b><span>' + esc(c.text) + '</span></div>').join('');
  const signCls = p.sign === 'verified' ? 'ok' : 'dim';
  const signText = p.sign === 'verified'
    ? '签名验证通过 · ' + (p.signBy || '已知公钥')
    : '未匹配到已知签发公钥';
  const signNote = p.sign === 'verified'
    ? '文件自签发后没有被改动过'
    : '各产品线各用自己的公钥签发，未匹配不代表内容有问题，只是无法确认来源';
  /* 多份授权时说明这份是第几份、是不是当前有效的那份 */
  const sibs = a ? assetLicList(a) : pendingLic;
  const order = licSortDesc(sibs);
  const idx = order.findIndex(x => x.id === meta.id);
  const rankText = sibs.length > 1
    ? ' · 第 ' + (idx + 1) + '/' + sibs.length + ' 份' + (idx === 0 ? '（当前有效）' : '（历史留档）')
    : '';
  const html = modalHead(esc(meta.name), '从文件里读到的授权信息' +
      (meta.expireAt ? ' · 有效期 ' + meta.expireAt : '') + rankText + (a ? ' · ' + esc(a.model || '设备') : '')) +
    '<div class="modal-body">' +
      '<div class="lic-sign ' + signCls + '"><b>' + esc(signText) + '</b><span>' + esc(signNote) + '</span></div>' +
      '<div class="kv-grid">' + kv + '</div>' +
      licFeaturesHtml(p.features) +
      (checks ? '<div class="sub-head" style="margin-top:14px">与设备的核对</div><div class="chk-list">' + checks + '</div>' : '') +
      '<details class="lic-raw-wrap"><summary>原始内容</summary><pre class="lic-raw" id="licRaw">读取中…</pre></details>' +
    '</div>' + modalFoot(
      '<button type="button" class="btn" data-action="close-modal">返回</button>' +
      (p.expireAt && meta.expireAt !== p.expireAt
        ? '<button type="button" class="btn btn-primary" data-action="lic-apply-expire" data-id="' + esc(assetId || '') +
          '" data-lic="' + esc(licId) + '">按证书填报 ' + esc(p.expireAt) + '</button>'
        : '')
    );
  /* 盖在上一层之上：点「返回」/ 右上角 X / 蒙版，都回到刚才的表单或设备抽屉，不是整个关掉 */
  openModalAbove(html);
  const rawBox = document.getElementById('licRaw');
  if (!rawBox) return;
  licGet(licId).then(blob => {
    if (!blob) { rawBox.textContent = '（本机找不到文件内容，可能是在别的电脑或浏览器录入的）'; return null; }
    return blob.arrayBuffer().then(buf => LicParse.parseBytes(new Uint8Array(buf), blob.name || meta.name));
  }).then(r => {
    if (!r || !rawBox.isConnected) return;
    rawBox.textContent = r.ok ? r.plain : ('未能读取内容：' + (r.error || '未知原因'));
    /* 旧记录（这次改版之前解析入账的）没有 features：既然文件就在手边，顺手补进档案，
       下次打开、导出都不用再算一遍。只补不清，读不到就保持原样。 */
    const fresh = (r.ok && r.fields && Array.isArray(r.fields.features)) ? r.fields.features : [];
    if (!fresh.length || (p.features && p.features.length)) return;
    const pm = LicParse.toMeta(r);
    if (!pm || !pm.features.length) return;
    p.features = pm.features;
    if (a) save();
    const grid = document.querySelector('.modal .kv-grid');
    if (grid && !document.getElementById('licFeat')) grid.insertAdjacentHTML('afterend', licFeaturesHtml(p.features));
  }).catch(() => { if (rawBox.isConnected) rawBox.textContent = '内容读取失败'; });
}
function licApplyExpire(assetId, licId) {
  const a = assetId ? assetById(assetId) : null;
  const meta = a ? assetLicList(a).find(x => x.id === licId) : pendingLic.find(x => x.id === licId);
  if (!meta || !meta.parsed || !meta.parsed.expireAt) return;
  const old = meta.expireAt || '空';
  meta.expireAt = meta.parsed.expireAt;
  if (a) {
    logEvent('license', '按证书填报有效期：' + old + ' → ' + meta.expireAt,
      [{ type: 'asset', id: a.id }].concat(a.projectId ? [{ type: 'project', id: a.projectId }] : []),
      { type: 'asset', id: a.id });
    save();
  }
  closeModal();
  licRefreshUi();
  toast('有效期已按证书填为 ' + meta.expireAt);
}

/* ---- 视图：到期与续期（跨设备保修 / License / 账号的有效期总表） ---- */
function filteredExpiry() {
  const kw = state.assetKeyword.trim().toLowerCase();
  /* 默认只看 90 天内要动的；一旦输入了关键字，就把全部到期项拉进来查，
     否则「搜不到」会被误当成「没登记」 */
  return expiryItems({ all: !!kw || state.expiryLevel === 'ok' }).filter(x => {
    if (state.expiryKind !== 'all' && x.kind !== state.expiryKind) return false;
    if (state.expiryLevel !== 'all' && x.level !== state.expiryLevel) return false;
    if (state.assetProject !== 'all' && x.projectId !== state.assetProject) return false;
    if (state.assetCustomer !== 'all' && assetCompanyOf(x) !== state.assetCustomer) return false;
    if (!kw) return true;
    return [x.title, x.subject, x.sub, x.date, x.projectName, EXPIRY_KIND[x.kind].full]
      .join(' ').toLowerCase().indexOf(kw) >= 0;
  });
}
function expiryTableHtml() {
  const list = filteredExpiry();
  const rows = list.length ? list.map(x => {
    const p = projectById(x.projectId);
    const lv = EXPIRY_LEVEL[x.level];
    const mk = EXPIRY_KIND[x.kind];
    return '<tr>' +
      '<td><span class="ek-chip ' + mk.cls + '">' + icon(mk.ico) + mk.label + '</span></td>' +
      '<td class="cell-one"><button class="ref-title" data-action="open-entity" data-type="' + x.target.type + '" data-id="' + esc(x.target.id) + '" title="' + esc(x.title) + '">' + esc(x.title) + '</button>' +
        '<span class="cell-inline-sub">' + esc(x.sub || mk.full) + '</span></td>' +
      '<td class="mono">' + esc(x.subject) + '</td>' +
      '<td>' + (p ? entityChip('project', p.id, { short: true }) : '<span class="muted">未关联项目</span>') + '</td>' +
      '<td class="mono">' + esc(x.date) + '</td>' +
      '<td class="' + (x.level === 'expired' ? 'text-red mono' : 'mono') + '">' + esc(expiryLabel(x)) + '</td>' +
      '<td><span class="tag ' + lv.tag + '">' + lv.label + '</span></td>' +
      '<td class="nowrap"><button class="btn btn-sm" data-action="renew" data-key="' + esc(x.key) + '">' + icon('clock') + '续期</button>' +
        '<button class="icon-btn" data-action="open-entity" data-type="' + x.target.type + '" data-id="' + esc(x.target.id) + '" title="打开详情">' + icon('right') + '</button></td></tr>';
  }).join('') : '';
  return '<table class="issue-table expiry-table"><thead><tr>' +
    '<th>类型</th><th>到期对象</th><th>设备 SN / 账号</th><th>关联项目</th><th>到期日</th><th>剩余</th><th>状态</th><th>操作</th>' +
    '</tr></thead><tbody>' + (rows || '<tr><td colspan="8">' +
      emptyBox('没有符合条件的到期项', '这张表默认只列 90 天内要处理的；想查全部到期项，直接在上面搜索设备 SN、License 文件名或账号') + '</td></tr>') +
    '</tbody></table>';
}
