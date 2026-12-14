/* 项目工作台 · 资产批量录入的纯逻辑（可单测）
 *
 * 一次批量只面向一个项目，输入两类草稿行：
 *   - 证书行：LicParse.toMeta 的解析结果（serial / fingerprint / productType / beginAt / expireAt / customer）；
 *   - 手工行：直接填的 SN 与选填字段。
 * 输出按 SN 归并后的预览行：动作（新增 / 补充 / 跳过 / 缺 SN / 客户不符 / 已在其他项目）与统计。
 *
 * 规则和单台登记、Excel 增量导入保持一致：
 *   - SN 是全库唯一键，同 SN 的多份证书合并成一台设备；
 *   - 已存在的设备只补空字段，不覆盖人工已填内容；行内人工改写的值（含批量填写）则直接生效；
 *   - 证书客户和所选项目不一致的行默认不录入，交给界面提示换项目或剔除。
 */
'use strict';

const AssetBatch = (function () {
  const txt = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
  const snNorm = v => txt(v).toUpperCase();
  const hashNorm = v => txt(v).replace(/\s+/g, '').toUpperCase();
  const customerNorm = t => String(t || '').replace(/[\s·・.。,，()（）\-—_/]/g, '').toUpperCase();
  const customerLike = (x, y) => {
    const a = customerNorm(x), b = customerNorm(y);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
  };
  /* 与 app.js 的 looksFingerprint 同一形状：4 组 4 位十六进制 */
  const looksFingerprint = v => /^[0-9A-F]{4}(?:[-\s]?[0-9A-F]{4}){3}$/i.test(txt(v));

  /* 证书里的 serial / fingerprint 偶尔写反：serial 位是 4-4-4-4 指纹形状时先归位 */
  function serialOf(meta) {
    if (!meta) return '';
    const serial = txt(meta.serial), fingerprint = txt(meta.fingerprint);
    if (looksFingerprint(serial) && !looksFingerprint(fingerprint)) return fingerprint || '';
    return serial;
  }
  function fingerprintOf(meta) {
    if (!meta) return '';
    const serial = txt(meta.serial), fingerprint = txt(meta.fingerprint);
    if (looksFingerprint(serial) && !looksFingerprint(fingerprint)) return serial;
    return fingerprint;
  }
  /* 产品类别：model 有映射就按 model 显示（ips → NIPS / ids → NIDS，全大写）；
     否则取证书里的 productType（<product type>，ICEYE 映射为 NIDPS），再退回产品系列串 */
  function categoryOf(meta) {
    if (!meta) return '';
    const src = txt(meta.modelType) || txt(meta.productType) || txt(meta.model);
    if (!src) return '';
    if (!meta.productType && !meta.modelType && /[a-z]/.test(src) && src === src.toLowerCase()) return src.toUpperCase();
    return src;
  }

  /* 证书去重用的业务键：优先证书编号，没有编号退回「文件名 + 大小」 */
  function licenseKey(lic) {
    if (!lic) return '';
    const certId = lic.parsed && txt(lic.parsed.certId);
    if (certId) return 'cert:' + certId.toUpperCase();
    return 'file:' + txt(lic.name).toLowerCase() + '|' + (Number(lic.size) || 0);
  }
  function dedupeLicenses(list) {
    const seen = {}, out = [];
    (list || []).forEach(l => {
      const k = licenseKey(l);
      if (!k) { out.push(l); return; }
      if (seen[k]) return;
      seen[k] = 1;
      out.push(l);
    });
    return out;
  }
  /* 日期字符串都是 yyyy-mm-dd，直接按字典序取最晚即可 */
  const latestDate = list => (list || []).filter(Boolean).sort().pop() || '';
  const uniq = list => list.filter((v, i, arr) => v && arr.indexOf(v) === i);
  /* 界面里的证书条目自带 kind = 文件类型（pdf / image / lic），
     所以用 batchKind 区分「证书行 / 手工行」；单测里也接受 kind='manual' */
  const isManual = e => !!e && (e.batchKind === 'manual' || e.kind === 'manual');

  function analyze(group, ctx) {
    const lics = group.entries.filter(e => !isManual(e));
    const manuals = group.entries.filter(e => isManual(e));
    const parsedLics = lics.filter(e => e.parsed);
    const customers = uniq(parsedLics.map(e => txt(e.parsed.customer || e.parsed.subject)));
    const matching = customers.filter(c => customerLike(c, ctx.projectCompany));
    const mismatch = !!ctx.projectCompany && customers.length > 0 && matching.length === 0;
    const customerWarn = !!ctx.projectCompany && matching.length > 0 && matching.length < customers.length;
    const hashes = uniq(parsedLics.map(e => fingerprintOf(e.parsed)).filter(Boolean)
      .concat(manuals.map(m => hashNorm(m.hash)).filter(Boolean)));
    const hashConflict = hashes.length > 1;
    /* 证书里的 SN 和行上的 SN 不一致，只可能是人手工改了 SN；按人工值归并但要留提示 */
    const snMismatch = !!group.sn && parsedLics.some(e => {
      const s = snNorm(serialOf(e.parsed));
      return s && s !== group.sn;
    });

    /* 同一台设备压多张证书时，拿生效 / 到期最晚的那张说话 */
    const newest = parsedLics.slice().sort((a, b) => {
      const ka = txt(a.parsed.expireAt) + '|' + txt(a.parsed.beginAt);
      const kb = txt(b.parsed.expireAt) + '|' + txt(b.parsed.beginAt);
      return ka < kb ? 1 : ka > kb ? -1 : 0;
    })[0] || null;
    const manualVal = key => {
      for (let i = 0; i < manuals.length; i++) {
        const v = txt(manuals[i][key]);
        if (v) return v;
      }
      return '';
    };
    /* 证书行上的界面覆盖值存在 entry.over，用来支持批量填写 / 逐行修改 */
    const overVal = key => {
      for (let i = 0; i < lics.length; i++) {
        const o = lics[i].over;
        if (o && txt(o[key])) return txt(o[key]);
      }
      return '';
    };
    const fieldVal = key => manualVal(key) || overVal(key);
    /* 人工填的（含覆盖）优先于证书带出的值；更新已有设备时人工值直接改，证书值只补空 */
    const explicit = key => !!manualVal(key) || !!overVal(key);
    const licenses = dedupeLicenses(lics);
    const row = {
      key: group.key,
      sn: group.sn,
      customer: customers.join(' / '),
      customers: customers,
      sources: lics.map(e => ({ id: e.eid || e.id, name: e.name, parsed: !!e.parsed })),
      entryIds: group.entries.map(e => e.eid),
      manual: manuals.length > 0,
      licCount: lics.length,
      licenses: licenses,
      dupLicenseCount: Math.max(0, lics.length - licenses.length),
      stage: fieldVal('stage'),
      category: fieldVal('category') || categoryOf(newest && newest.parsed),
      brand: fieldVal('brand'),
      model: fieldVal('model'),
      cpu: fieldVal('cpu'),
      quantity: fieldVal('quantity'),
      hash: hashNorm(manualVal('hash') || overVal('hash') || fingerprintOf(newest && newest.parsed)),
      location: fieldVal('location'),
      ip: fieldVal('ip'),
      firmware: fieldVal('firmware'),
      swVersion: fieldVal('swVersion'),
      sigVersion: fieldVal('sigVersion'),
      warrantyStart: fieldVal('warrantyStart') ||
        latestDate(parsedLics.map(e => txt(e.parsed.beginAt))),
      warrantyEnd: fieldVal('warrantyEnd') ||
        latestDate(parsedLics.map(e => txt(e.parsed.expireAt))),
      note: fieldVal('note') || txt(newest && newest.note)
    };
    const warn = [];
    if (snMismatch) warn.push('证书 SN 与手填 SN 不一致，按手填 SN 归并');
    if (customerWarn) warn.push('部分证书客户与项目不一致');
    if (row.dupLicenseCount) warn.push('批内重复证书已忽略 ' + row.dupLicenseCount + ' 份');

    if (!group.sn) {
      return Object.assign(row, {
        act: 'invalid', reasons: warn.concat(['缺 SN：证书里没有序列号，请在行内补填'])
      });
    }
    if (hashConflict) {
      return Object.assign(row, {
        act: 'invalid',
        reasons: warn.concat(['HASH 冲突：同一 SN 的证书指纹不一致（' + hashes.join(' / ') + '）'])
      });
    }
    if (mismatch) {
      return Object.assign(row, {
        act: 'mismatch',
        reasons: warn.concat(['证书客户 ' + customers.join(' / ') + ' 与所选项目不符'])
      });
    }

    const ex = ctx.bySn[group.sn];
    if (ex) {
      if (ex.projectId && ctx.projectId && ex.projectId !== ctx.projectId) {
        return Object.assign(row, {
          act: 'conflict', existingId: ex.id,
          reasons: warn.concat(['SN 已存在，且归属其他项目' +
            (ctx.projectLabel ? '「' + ctx.projectLabel(ex.projectId) + '」' : '')])
        });
      }
      const existingKeys = {};
      (ex.licenses || []).forEach(l => { existingKeys[licenseKey(l)] = 1; });
      const newLics = licenses.filter(l => !existingKeys[licenseKey(l)]);
      const patch = {};
      /* 人工值（含批量填写）直接改；证书带出的值只补空，不覆盖人工维护过的内容 */
      ['stage', 'category', 'brand', 'model', 'cpu', 'quantity', 'hash', 'location', 'ip',
        'firmware', 'swVersion', 'sigVersion', 'note'].forEach(k => {
        const v = row[k];
        if (!v) return;
        if (!txt(ex[k])) patch[k] = v;
        else if (explicit(k) && txt(ex[k]) !== v) patch[k] = v;
      });
      if (row.warrantyStart) {
        const exStart = txt(ex.warrantyStart);
        if (explicit('warrantyStart')
          ? exStart !== row.warrantyStart
          : (!exStart || row.warrantyStart > exStart)) patch.warrantyStart = row.warrantyStart;
      }
      if (row.warrantyEnd) {
        const exEnd = txt(ex.warrantyEnd);
        if (explicit('warrantyEnd')
          ? exEnd !== row.warrantyEnd
          : (!exEnd || row.warrantyEnd > exEnd)) patch.warrantyEnd = row.warrantyEnd;
      }
      const changed = Object.keys(patch).length > 0 || newLics.length > 0;
      return Object.assign(row, {
        act: changed ? 'update' : 'skip',
        patch: patch,
        stageChanged: !!patch.stage,
        newLics: newLics,
        existingId: ex.id,
        existingLabel: [ex.sn, ex.model].filter(Boolean).join(' · '),
        reasons: warn.concat(changed ? [] : ['已存在，且没有可补充的字段或新证书'])
      });
    }
    return Object.assign(row, {
      act: 'add', newLics: licenses, reasons: warn
    });
  }

  /* entries: [{ kind: 'lic' | 'manual', parsed?, name, size, ... }]
     opts: { projectId, projectCompany, existing, projectLabel(id) }
     返回 { rows, stats }；stats.licenses 是确认后会新挂的证书份数。 */
  function plan(entries, opts) {
    opts = opts || {};
    const ctx = {
      projectId: opts.projectId || '',
      projectCompany: txt(opts.projectCompany),
      projectLabel: typeof opts.projectLabel === 'function' ? opts.projectLabel : null,
      bySn: {}
    };
    (opts.existing || []).forEach(a => {
      const k = snNorm(a.sn);
      if (k && !ctx.bySn[k]) ctx.bySn[k] = a;
    });
    const groups = [], byKey = {};
    (entries || []).forEach((e, i) => {
      if (!e) return;
      const sn = snNorm(e.sn) || (isManual(e) ? '' : snNorm(serialOf(e.parsed)));
      const key = sn ? 'sn:' + sn : 'e:' + (e.eid || i);
      let g = byKey[key];
      if (!g) { g = byKey[key] = { key: key, sn: sn, entries: [] }; groups.push(g); }
      g.entries.push(e);
    });
    const rows = groups.map(g => analyze(g, ctx));
    const stats = { add: 0, update: 0, skip: 0, invalid: 0, mismatch: 0, conflict: 0, licenses: 0 };
    rows.forEach(r => {
      stats[r.act] = (stats[r.act] || 0) + 1;
      if (r.act === 'add' || r.act === 'update') stats.licenses += (r.newLics || []).length;
    });
    return { rows: rows, stats: stats };
  }

  return {
    txt: txt, snNorm: snNorm, hashNorm: hashNorm, customerNorm: customerNorm,
    customerLike: customerLike, looksFingerprint: looksFingerprint,
    serialOf: serialOf, fingerprintOf: fingerprintOf, categoryOf: categoryOf,
    licenseKey: licenseKey, dedupeLicenses: dedupeLicenses,
    plan: plan
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AssetBatch;
