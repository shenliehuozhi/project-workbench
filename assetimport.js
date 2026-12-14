/* 项目工作台 · 硬件设备 / 账号信息 Excel 增量导入的纯逻辑（可单测）
 *
 * 与项目导入同一套交互（选工作表 → 调表头行 → 选列 → 预览 → 确认），但语义是「增量」：
 *   - 按业务唯一键匹配现有记录：设备默认 SN（也可选资产编号），账号默认 平台+用户名；
 *   - 匹配到 → 用表格里「填了值的列」覆盖已有记录对应字段，空单元格不覆盖（避免误清空）；
 *   - 匹配不到 → 新建一条，id 由界面生成。
 * 内部字段（id、关联、阶段履历、License、凭据加密标记等）一律不由导入决定：
 * 更新只写明确的业务列，新记录给一套与手工新建一致的默认值。
 */
'use strict';

const AssetImport = (function () {
  const NONE = '';
  const cellText = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
  /* 去重归一化：全角空格、括号、中点、连字符、斜杠都不该制造出两条重复 */
  const normKey = s => cellText(s)
    .replace(/[\s\u3000]/g, '')
    .replace(/[（）()·\-_\/\\]/g, '')
    .toLowerCase();

  /* 日期：yyyy/m/d、yyyy-m-d、yyyy.m.d、yyyy年m月d日、yyyymmdd、Excel 序列号 */
  function parseDate(v) {
    const s = cellText(v);
    if (!s) return '';
    let m = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/.exec(s);
    if (!m) m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
    if (!m && /^\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n >= 20000 && n <= 80000) {
        const d = new Date(Math.round((n - 25569) * 86400000));
        m = [s, String(d.getUTCFullYear()), String(d.getUTCMonth() + 1), String(d.getUTCDate())];
      }
    }
    if (!m) return '';
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  /* 枚举：表格里写中文标签或英文 key 都认，手填的其它值原样保留给新记录 */
  const STAGE_ALIAS = {
    '待到货': 'toArrive', '未到货': 'toArrive', '到货': 'toArrive', 'toarrive': 'toArrive',
    '待上架': 'toMount', '已到货': 'toMount', 'tomount': 'toMount',
    '实施中': 'installing', '安装中': 'installing', '上架完成': 'installing', 'installing': 'installing',
    '待验收': 'toAccept', '联调中': 'toAccept', 'toaccept': 'toAccept',
    '维保中': 'warranty', '已验收': 'warranty', '保修中': 'warranty', 'warranty': 'warranty',
    '已停用': 'stopped', '停用': 'stopped', '报废': 'stopped', '退役': 'stopped', 'stopped': 'stopped'
  };
  const ACC_STATUS_ALIAS = {
    '启用': 'active', '正常': 'active', 'active': 'active',
    '停用': 'disabled', '禁用': 'disabled', 'disabled': 'disabled',
    '已回收': 'recycled', '回收': 'recycled', 'recycled': 'recycled'
  };
  /* 导出时凭据列是 ****** 掩码；回导不能把它当成真密码写回去 */
  const isMasked = v => /^[*＊·•]{3,}$/.test(cellText(v));
  const stageKey = v => {
    const s = cellText(v);
    return s ? (STAGE_ALIAS[s] || STAGE_ALIAS[s.toLowerCase()] || '') : '';
  };
  const accountStatusKey = v => {
    const s = cellText(v);
    return s ? (ACC_STATUS_ALIAS[s] || ACC_STATUS_ALIAS[s.toLowerCase()] || '') : '';
  };

  /* 字段顺序与「导出的表格」列序基本一致：导出 → 改几格 → 再导回来，列列都对得上。
   * 导出的「停留天数 / 维保状态 / License 数 / License 清单」是算出来的，不设字段；
   * 回导时这几列保持「不导入」，不会被误塞进别的字段。 */
  const ASSET_FIELDS = [
    { key: 'sn', label: '序列号 SN', hints: ['序列号sn（唯一）', '序列号sn', '序列号', 'sn', '机器序列号', 'serial'] },
    { key: 'hash', label: '设备指纹 HASH', hints: ['设备指纹hash', '设备指纹', '指纹', 'hash'] },
    { key: 'model', label: '设备型号', hints: ['设备型号', '型号', 'model'] },
    { key: 'cpu', label: 'CPU / 处理器', hints: ['cpu / 处理器', 'cpu处理器', 'cpu', '处理器'] },
    { key: 'assetNo', label: '资产编号', hints: ['资产编号', '资产号', '资产编码', 'assetno'] },
    { key: 'category', label: '设备类别', hints: ['产品类别', '设备类别', '类别', '分类', '品类', 'category'] },
    { key: 'brand', label: '品牌 / 厂商', hints: ['品牌', '厂商', '厂家', 'brand', 'vendor'] },
    { key: 'swVersion', label: '软件版本', hints: ['软件版本', 'sw版本', 'swversion'] },
    { key: 'sigVersion', label: '特征库版本', hints: ['特征库版本', '规则库版本', '特征库', 'sigversion'] },
    { key: 'licType', label: '授权类型', hints: ['授权类型', '许可类型', 'lictype'] },
    { key: 'svcLevel', label: '维保服务等级', hints: ['维保服务等级', '服务等级', '维保等级', 'svclevel'] },
    { key: 'stage', label: '实施阶段', hints: ['实施阶段', '阶段', '设备状态', 'stage'] },
    { key: 'arrivedAt', label: '到货日', hints: ['到货日', '到货日期', 'arrivedat'] },
    { key: 'mountedAt', label: '上架日', hints: ['上架日', '上架日期', 'mountedat'] },
    { key: 'liveAt', label: '上线日', hints: ['上线日', '上线日期', 'liveat'] },
    { key: 'acceptedAt', label: '验收日', hints: ['验收日', '验收日期', 'acceptedat'] },
    { key: 'acceptNo', label: '验收单号', hints: ['验收单号', '验收编号', 'acceptno'] },
    { key: 'warrantyStart', label: '维保开始', hints: ['维保开始', '维保起算', '保修开始', 'warrantystart'] },
    { key: 'warrantyEnd', label: '维保到期', hints: ['维保到期', '保修到期', '维保结束', 'warrantyend'] },
    { key: 'location', label: '安装位置', hints: ['安装位置', '位置', '机房', 'location'] },
    { key: 'ip', label: '管理 IP', hints: ['管理ip', 'ip地址', 'ip'] },
    { key: 'firmware', label: '固件版本', hints: ['固件版本', '固件', 'firmware'] },
    { key: 'project', label: '所属项目', hints: ['关联项目', '所属项目', '项目名称', '项目', 'project'] },
    { key: 'owner', label: '责任人 / 负责人', hints: ['责任人', '负责人', '实施人', 'owner'] },
    { key: 'note', label: '备注', hints: ['备注', '说明', 'note', 'remark'] }
  ];
  const ACCOUNT_FIELDS = [
    { key: 'platform', label: '平台 / 系统', hints: ['平台/系统', '平台名称', '平台', '系统名称', '系统', 'platform', 'system'] },
    { key: 'accountType', label: '账号类型', hints: ['账号类型', '类型', 'accounttype'] },
    { key: 'username', label: '用户名 / 账号', hints: ['用户名', '登录名', '账号', 'username', 'account'] },
    { key: 'credential', label: '密码 / 凭据', hints: ['密码', '口令', '凭据', 'password', 'credential'] },
    { key: 'url', label: '地址 URL', hints: ['登录地址', '地址', '网址', 'url'] },
    { key: 'role', label: '权限 / 角色', hints: ['权限角色', '权限', '角色', 'role'] },
    { key: 'status', label: '状态', hints: ['账号状态', '状态', 'status'] },
    { key: 'expireDate', label: '有效期至', hints: ['有效期至', '到期日', '有效期', 'expiredate'] },
    { key: 'project', label: '所属项目', hints: ['关联项目', '所属项目', '项目名称', '项目', 'project'] },
    { key: 'asset', label: '关联设备', hints: ['关联设备', '设备sn', '设备'] },
    { key: 'owner', label: '责任人 / 负责人', hints: ['责任人', '负责人', '实施人', 'owner'] },
    { key: 'note', label: '备注', hints: ['备注', '说明', 'note', 'remark'] }
  ];

  /* 表头自动匹配：先完全相等，再包含，一列只给一个字段 */
  function guessMapping(header, fields) {
    const cells = (header || []).map(cellText);
    const map = {}, used = {};
    (fields || []).forEach(f => {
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

  const take = (row, mapping, key) => {
    const i = mapping[key];
    return (i === NONE || i == null || !row) ? '' : cellText(row[Number(i)]);
  };

  function projectIndexOf(projects) {
    const idx = {};
    (projects || []).forEach(p => {
      const n = normKey(p.name), c = normKey(p.code);
      if (n) idx['name:' + n] = p.id;
      if (c) idx['code:' + c] = p.id;
    });
    return idx;
  }
  const projectIdOf = (text, idx) => {
    const k = normKey(text);
    return k ? (idx['name:' + k] || idx['code:' + k] || '') : '';
  };

  /* 设备唯一键；'both' 表示 SN 与资产编号都相同才算重复 */
  function assetKeys(rec, dupBy) {
    const sn = normKey(rec.sn), no = normKey(rec.assetNo);
    if (dupBy === 'assetNo') return no ? ['assetNo:' + no] : [];
    if (dupBy === 'both') return (sn && no) ? ['sn:' + sn + '|assetNo:' + no] : [];
    const keys = [];
    if (sn) keys.push('sn:' + sn);
    if (no) keys.push('assetNo:' + no);
    return keys;
  }
  function existingAssetKeys(x, dupBy) {
    return assetKeys({ sn: x.sn, assetNo: x.assetNo }, dupBy);
  }

  /* 账号唯一键：默认 平台+用户名；'user' 跨项目只看用户名；'project' 连同项目一起比 */
  function accountKeys(rec, dupBy, ctx) {
    const pid = projectIdOf(rec.project, ctx.projectIdx) || normKey(rec.project);
    const pf = normKey(rec.platform), u = normKey(rec.username);
    if (dupBy === 'user') return u ? ['u:' + u] : [];
    if (dupBy === 'project') return (pid && pf && u) ? ['p:' + pid + '|pf:' + pf + '|u:' + u] : [];
    return (pf && u) ? ['pf:' + pf + '|u:' + u] : [];
  }
  function existingAccountKeys(x, dupBy, ctx) {
    const project = ctx.idName[x.projectId] || '';
    return accountKeys({ project: project, platform: x.platform, username: x.username }, dupBy, ctx);
  }

  function existingIndex(existing, keyFn, dupBy, ctx) {
    const map = {};
    (existing || []).forEach(x => {
      keyFn(x, dupBy, ctx).forEach(k => { if (!map[k]) map[k] = x; });
    });
    return map;
  }

  /* 新增设备的默认值，与手工新建一致；内部字段留空由后续业务填充 */
  function newAsset(rec, pid) {
    return {
      id: '', projectId: pid, category: rec.category || '其他', brand: rec.brand, model: rec.model,
      cpu: rec.cpu || '', sn: rec.sn, assetNo: rec.assetNo, quantity: 1, stage: stageKey(rec.stage) || 'toArrive',
      stageAt: '', arrivedAt: parseDate(rec.arrivedAt), mountedAt: parseDate(rec.mountedAt),
      liveAt: parseDate(rec.liveAt), acceptedAt: parseDate(rec.acceptedAt),
      acceptNo: rec.acceptNo || '',
      warrantyMonths: 0, stopReason: '', stoppedAt: '', stageLog: [], hash: rec.hash || '',
      location: rec.location, firmware: rec.firmware, ip: rec.ip,
      swVersion: rec.swVersion, sigVersion: rec.sigVersion,
      licType: rec.licType, svcLevel: rec.svcLevel,
      warrantyStart: parseDate(rec.warrantyStart), warrantyEnd: parseDate(rec.warrantyEnd),
      owner: rec.owner, note: rec.note, licenses: []
    };
  }
  function newAccount(rec, pid, assetId) {
    return {
      id: '', projectId: pid, assetId: assetId || '', platform: rec.platform,
      accountType: rec.accountType || '其他', username: rec.username, credential: rec.credential,
      credEnc: 0, url: rec.url, role: rec.role,
      status: accountStatusKey(rec.status) || 'active', expireDate: parseDate(rec.expireDate),
      owner: rec.owner, note: rec.note
    };
  }
  /* 「关联设备」列里写的是 SN 或型号：按 SN 优先、型号兜底找回设备 id */
  function assetIndexOf(assets) {
    const idx = {};
    (assets || []).forEach(a => {
      const sn = normKey(a.sn), md = normKey(a.model);
      if (sn) idx['sn:' + sn] = a.id;
      if (md && !idx['md:' + md]) idx['md:' + md] = a.id;
    });
    return idx;
  }
  const assetIdOf = (text, idx) => {
    const k = normKey(text);
    return k ? (idx['sn:' + k] || idx['md:' + k] || '') : '';
  };

  /* 增量导入主逻辑。opts: { existing, projects, dupBy, id }
     返回 { assets|accounts, updates, added, updated, blank, invalid, unmatched, duplicates, preview, dupBy }
     preview 行带 _act（add / update / invalid）与 _target（被更新的记录名），供弹窗展示。 */
  function buildAssets(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const dupBy = ['sn', 'assetNo', 'both'].indexOf(opts.dupBy) >= 0 ? opts.dupBy : 'sn';
    const idFn = typeof opts.id === 'function' ? opts.id : () => 'imp-sa-' + Math.random().toString(36).slice(2, 10);
    const pidx = projectIndexOf(opts.projects);
    const idx = existingIndex(opts.existing, existingAssetKeys, dupBy, null);
    const assets = [], updates = [], preview = [], duplicates = [];
    let blank = 0, invalid = 0, unmatched = 0;

    (rows || []).slice((headerRow || 0) + 1).forEach(row => {
      if (!row || !row.some(x => cellText(x))) { blank += 1; return; }
      const rec = {
        project: take(row, mapping, 'project'), category: take(row, mapping, 'category'),
        brand: take(row, mapping, 'brand'), model: take(row, mapping, 'model'),
        cpu: take(row, mapping, 'cpu'),
        sn: take(row, mapping, 'sn'), assetNo: take(row, mapping, 'assetNo'),
        hash: take(row, mapping, 'hash'),
        stage: take(row, mapping, 'stage'), location: take(row, mapping, 'location'),
        firmware: take(row, mapping, 'firmware'), ip: take(row, mapping, 'ip'),
        arrivedAt: take(row, mapping, 'arrivedAt'), mountedAt: take(row, mapping, 'mountedAt'),
        liveAt: take(row, mapping, 'liveAt'), acceptedAt: take(row, mapping, 'acceptedAt'),
        acceptNo: take(row, mapping, 'acceptNo'),
        swVersion: take(row, mapping, 'swVersion'), sigVersion: take(row, mapping, 'sigVersion'),
        licType: take(row, mapping, 'licType'), svcLevel: take(row, mapping, 'svcLevel'),
        warrantyStart: take(row, mapping, 'warrantyStart'), warrantyEnd: take(row, mapping, 'warrantyEnd'),
        owner: take(row, mapping, 'owner'), note: take(row, mapping, 'note')
      };
      const keys = assetKeys(rec, dupBy);
      if (!keys.length) {
        invalid += 1;
        preview.push(Object.assign({ _act: 'invalid', _target: dupBy === 'assetNo' ? '缺资产编号' : '缺 SN' }, rec));
        return;
      }
      const hit = keys.map(k => idx[k]).find(Boolean);
      const pid = projectIdOf(rec.project, pidx);
      if (rec.project && !pid) unmatched += 1;
      let target = hit;
      if (hit) {
        const patch = {};
        const put = (k, v) => { if (v !== '') patch[k] = v; };
        put('category', rec.category); put('brand', rec.brand); put('model', rec.model);
        put('sn', rec.sn); put('assetNo', rec.assetNo); put('hash', rec.hash);
        put('acceptNo', rec.acceptNo);
        const sk = stageKey(rec.stage); if (sk) patch.stage = sk;
        put('cpu', rec.cpu); put('location', rec.location); put('firmware', rec.firmware); put('ip', rec.ip);
        put('swVersion', rec.swVersion); put('sigVersion', rec.sigVersion);
        put('licType', rec.licType); put('svcLevel', rec.svcLevel);
        ['arrivedAt', 'mountedAt', 'liveAt', 'acceptedAt', 'warrantyStart', 'warrantyEnd'].forEach(k => {
          const d = parseDate(rec[k]);
          if (d) patch[k] = d;
        });
        put('owner', rec.owner); put('note', rec.note);
        if (pid) patch.projectId = pid;
        updates.push({ id: hit.id, patch: patch, label: hit.sn || hit.model || '未命名设备' });
        if (duplicates.length < 8) duplicates.push(hit.sn || hit.model || '未命名设备');
        preview.push(Object.assign({ _act: 'update', _target: hit.sn || hit.model || '' }, rec));
      } else {
        const a = newAsset(rec, pid);
        a.id = idFn();
        assets.push(a);
        target = a;
        preview.push(Object.assign({ _act: 'add', _target: '' }, rec));
      }
      keys.forEach(k => { if (!idx[k]) idx[k] = target; });
    });

    return {
      assets: assets, updates: updates, added: assets.length, updated: updates.length,
      blank: blank, invalid: invalid, unmatched: unmatched, duplicates: duplicates,
      preview: preview, dupBy: dupBy
    };
  }

  function buildAccounts(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const dupBy = ['platformUser', 'user', 'project'].indexOf(opts.dupBy) >= 0 ? opts.dupBy : 'platformUser';
    const idFn = typeof opts.id === 'function' ? opts.id : () => 'imp-sc-' + Math.random().toString(36).slice(2, 10);
    const pidx = projectIndexOf(opts.projects);
    const idName = {};
    (opts.projects || []).forEach(p => { idName[p.id] = p.name || p.code || ''; });
    const ctx = { projectIdx: pidx, idName: idName, assetIdx: assetIndexOf(opts.assets) };
    const idx = existingIndex(opts.existing, existingAccountKeys, dupBy, ctx);
    const accounts = [], updates = [], preview = [], duplicates = [];
    let blank = 0, invalid = 0, unmatched = 0, unmatchedAsset = 0;

    (rows || []).slice((headerRow || 0) + 1).forEach(row => {
      if (!row || !row.some(x => cellText(x))) { blank += 1; return; }
      const rec = {
        project: take(row, mapping, 'project'), platform: take(row, mapping, 'platform'),
        accountType: take(row, mapping, 'accountType'), username: take(row, mapping, 'username'),
        credential: isMasked(take(row, mapping, 'credential')) ? '' : take(row, mapping, 'credential'),
        url: take(row, mapping, 'url'),
        role: take(row, mapping, 'role'), status: take(row, mapping, 'status'),
        expireDate: take(row, mapping, 'expireDate'), asset: take(row, mapping, 'asset'),
        owner: take(row, mapping, 'owner'), note: take(row, mapping, 'note')
      };
      const keys = accountKeys(rec, dupBy, ctx);
      if (!keys.length) {
        invalid += 1;
        preview.push(Object.assign({ _act: 'invalid', _target: dupBy === 'user' ? '缺用户名' : '缺平台或用户名' }, rec));
        return;
      }
      const hit = keys.map(k => idx[k]).find(Boolean);
      const pid = projectIdOf(rec.project, pidx);
      const aid = assetIdOf(rec.asset, ctx.assetIdx);
      if (rec.project && !pid) unmatched += 1;
      if (rec.asset && !aid) unmatchedAsset += 1;
      let target = hit;
      if (hit) {
        const patch = {};
        const put = (k, v) => { if (v !== '') patch[k] = v; };
        put('platform', rec.platform); put('username', rec.username);
        put('accountType', rec.accountType); put('credential', rec.credential);
        put('url', rec.url); put('role', rec.role); put('owner', rec.owner); put('note', rec.note);
        const sk = accountStatusKey(rec.status); if (sk) patch.status = sk;
        const ed = parseDate(rec.expireDate); if (ed) patch.expireDate = ed;
        if (pid) patch.projectId = pid;
        if (aid) patch.assetId = aid;
        updates.push({ id: hit.id, patch: patch, label: hit.platform || hit.username || '未命名账号' });
        if (duplicates.length < 8) duplicates.push(hit.platform || hit.username || '未命名账号');
        preview.push(Object.assign({ _act: 'update', _target: hit.platform || hit.username || '' }, rec));
      } else {
        const c = newAccount(rec, pid, aid);
        c.id = idFn();
        accounts.push(c);
        target = c;
        preview.push(Object.assign({ _act: 'add', _target: '' }, rec));
      }
      keys.forEach(k => { if (!idx[k]) idx[k] = target; });
    });

    return {
      accounts: accounts, updates: updates, added: accounts.length, updated: updates.length,
      blank: blank, invalid: invalid, unmatched: unmatched, unmatchedAsset: unmatchedAsset,
      duplicates: duplicates,
      preview: preview, dupBy: dupBy
    };
  }

  return {
    NONE: NONE, cellText: cellText, normKey: normKey, parseDate: parseDate, isMasked: isMasked,
    stageKey: stageKey, accountStatusKey: accountStatusKey,
    ASSET_FIELDS: ASSET_FIELDS, ACCOUNT_FIELDS: ACCOUNT_FIELDS,
    guessMapping: guessMapping, projectIndexOf: projectIndexOf,
    assetKeys: assetKeys, accountKeys: accountKeys,
    assetIndexOf: assetIndexOf, assetIdOf: assetIdOf,
    newAsset: newAsset, newAccount: newAccount,
    buildAssets: buildAssets, buildAccounts: buildAccounts
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AssetImport;
