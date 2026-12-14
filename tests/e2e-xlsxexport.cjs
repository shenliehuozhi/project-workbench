/* 表格导出统一 xlsx · 浏览器端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 做法：把 downloadRawBlob 换成「截获器」，把每个导出按钮背后的 blob 抓住，
 * 再用页面里的 SheetJS 反解回来 —— 验证的是真 xlsx（ZIP 头 + 可解析 + 行列内容），
 * 不是「函数跑完没报错」这种假通过。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8815, CDP = 9350;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-xlsxexp-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

/* xlsx 本质是 zip：按本地文件头顺序扫，取出指定条目的原始 XML，用来看写进去的 <cols> / <autoFilter> */
function unzipEntry(buf, name) {
  let i = 0;
  while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const compSize = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const fname = buf.toString('utf8', i + 30, i + 30 + nameLen);
    const dataStart = i + 30 + nameLen + extraLen;
    const data = buf.slice(dataStart, dataStart + compSize);
    if (fname === name) return method === 8 ? zlib.inflateRawSync(data) : data;
    i = dataStart + compSize;
  }
  return null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

/* 页面里通用的「截获一次导出」：跑 fn，把最后一个 blob 反解成表 */
const GRAB = `(async (fn) => {
  window.__cap = [];
  if (!window.__origDl) window.__origDl = downloadRawBlob;
  downloadRawBlob = (blob, name) => { window.__cap.push({ blob, name, type: blob.type }); };
  try { await fn(); } finally { downloadRawBlob = window.__origDl; }
  const c = window.__cap[window.__cap.length - 1];
  if (!c) return { none: true };
  const buf = new Uint8Array(await c.blob.arrayBuffer());
  const out = { name: c.name, type: c.type, bytes: buf.length,
    sig: String.fromCharCode(buf[0] || 0, buf[1] || 0),
    b64: (() => { let t = ''; for (let i = 0; i < buf.length; i++) t += String.fromCharCode(buf[i]); return btoa(t); })() };
  if (typeof XLSX === 'undefined') return out;
  try {
    const wb = XLSX.read(buf, { type: 'array' });
    const sh = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '' });
    const cols = (sh['!cols'] || []).length;
    out.sheet = wb.SheetNames[0];
    out.headCount = (aoa[0] || []).length;
    out.head = (aoa[0] || []).slice(0, 3);
    out.rows = aoa.length - 1;
    out.first = aoa[1] || [];
    out.cols = cols;
    out.filter = !!(sh['!autofilter'] && sh['!autofilter'].ref);
    out.aoa = aoa;
  } catch (e) { out.parseError = String(e && e.message || e); }
  return out;
})`;

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* 自造一份最小数据：让每个导出都有内容，而不是空表 */
    const seeded = await ev(`(() => {
      const t = todayKey();
      const m = t.slice(0, 7);
      DATA.people = [{ id: 'me1', name: '刘洋', phone: '13800000000', type: 'staff', status: 'active',
        department: '交付一部', role: '实施工程师', code: 'E001', email: 'liu@test.cn', note: '' }];
      DATA.projects = [{ id: 'pj1', name: '星海供应链', code: 'XH-001', status: 'active',
        managerId: 'me1', managerPhone: '13800000000', startDate: t, dueDate: t,
        client: { company: '星海集团', contact: '王工', phone: '0571-1', email: 'a@b.cn', address: '杭州' },
        notes: [], note: '' }];
      DATA.assets = [{ id: 'sa1', projectId: 'pj1', sn: 'SN-001', model: 'F5000', brand: 'H3C',
        category: '安全设备', assetNo: 'ZC-001', stage: 'online', location: '机房A', ip: '10.0.0.9',
        hash: 'FP-001', acceptNo: 'YS-9', arrivedAt: t, acceptedAt: t,
        warrantyEnd: toKey(addDays(new Date(), 120)),
        licenses: [], stageLog: [], owner: 'me1', quantity: 1, note: '' }];
      DATA.accounts = [{ id: 'sc1', projectId: 'pj1', assetId: 'sa1', platform: 'WAF 控制台',
        accountType: '系统管理员', username: 'admin', credential: 'pwd', credEnc: 0, url: 'https://waf.test',
        role: '管理员', status: 'active', expireDate: toKey(addDays(new Date(), 60)), owner: 'me1', note: '' }];
      DATA.plans = [
        { id: 'pl1', projectId: 'pj1', date: t, period: 'am', title: '防火墙策略梳理',
          status: 'done', kind: 'work', staffIds: ['me1'], checkin: 'yes', dispatch: 'yes', hours: 4 },
        { id: 'pl2', projectId: 'pj1', date: t, period: 'pm', title: '刘洋 年假',
          status: 'done', kind: 'leave', leaveType: 'annual', staffIds: ['me1'] }
      ];
      DATA.logs = [{ id: 'lg1', kind: 'issue', title: 'WAF 误拦截', projectId: 'pj1', status: 'resolved',
        date: t, solution: '调整白名单', owner: 'me1', updates: [], resolvedAt: Date.now() }];
      state.view = 'assets'; state.assetTab = 'assets';
      state.planRange = 'week'; state.weekStart = mondayOf(new Date());
      state.reviewDim = 'manager'; state.settleMonth = m; state.settleIncludeFuture = true;
      state.leaveMonth = m; state.timelineFilter = 'all';
      render();
      return { plans: DATA.plans.length, assets: DATA.assets.length,
        xlsx: typeof XLSX !== 'undefined' };
    })()`);
    check(seeded && seeded.xlsx === true, '页面已加载本地 SheetJS（离线可用）');

    const grab = fnSrc => ev(`(${GRAB})(async () => { ${fnSrc} })`);

    /* ---- 资产台账：设备 ---- */
    const a1 = await grab(`state.assetTab = 'assets'; state.assetFilter = state.assetFilter || 'all'; exportAssetCsv();`);
    check(a1 && !a1.none, '资产台账（设备）导出有产出');
    check(a1 && /\.xlsx$/.test(a1.name || ''), '设备导出文件名以 .xlsx 结尾：' + (a1 && a1.name));
    check(a1 && a1.sig === 'PK' && a1.bytes > 300, '设备导出是合法 xlsx（PK 头，' + (a1 && a1.bytes) + ' 字节）');
    check(a1 && a1.sheet === '硬件设备', '工作表名按内容命名：' + (a1 && a1.sheet));
    check(a1 && a1.rows >= 1 && String(a1.first[0] || '').indexOf('SN-001') >= 0,
      '设备首行数据落表（SN-001）');
    check(a1 && a1.filter === true, '表头带筛选，Excel 里可直接筛列');
    const a1xml = a1 && a1.b64 ? unzipEntry(Buffer.from(a1.b64, 'base64'), 'xl/worksheets/sheet1.xml') : null;
    const a1str = a1xml ? a1xml.toString('utf8') : '';
    const colCount = (a1str.match(/<col /g) || []).length;
    check(colCount >= 20, 'xlsx 内部写了列宽（<col> ' + colCount + ' 条）');
    check(/<autoFilter ref="/.test(a1str), 'xlsx 内部写了表头筛选 autoFilter');

    /* ---- 资产台账：账号 ---- */
    const a2 = await grab(`state.assetTab = 'accounts'; exportAssetCsv();`);
    check(a2 && /\.xlsx$/.test(a2.name || '') && a2.sheet === '账号资产', '账号资产导出为 xlsx，工作表名「账号资产」');
    const credIdx = a2 && a2.aoa && a2.aoa[0] ? a2.aoa[0].indexOf('凭据') : -1;
    check(a2 && credIdx >= 0 && String(a2.first[credIdx] || '') === '******', '导出的凭据列仍是掩码，不落明文');

    /* ---- 到期与续期 ---- */
    const a3 = await grab(`exportExpiryCsv();`);
    check(a3 && /\.xlsx$/.test(a3.name || '') && a3.rows >= 1, '到期与续期导出为 xlsx，含 ' + (a3 && a3.rows) + ' 条');

    /* ---- 项目档案：数值列保持数值 ---- */
    const a4 = await grab(`exportProjectCsv();`);
    check(a4 && /\.xlsx$/.test(a4.name || '') && a4.sheet === '项目档案', '项目档案导出为 xlsx');
    const devIdx = a4 && a4.aoa && a4.aoa[0] ? a4.aoa[0].indexOf('设备数') : -1;
    check(a4 && devIdx >= 0 && typeof a4.first[devIdx] === 'number' && a4.first[devIdx] === 1,
      '「设备数」写成数字而不是文本，Excel 里能直接求和');

    /* ---- 问题明细 / 归档 ---- */
    const a5 = await grab(`exportLogCsv('issue');`);
    check(a5 && /\.xlsx$/.test(a5.name || '') && a5.rows >= 1, '问题明细导出为 xlsx（' + (a5 && a5.rows) + ' 行）');
    const a6 = await grab(`exportArchiveCsv();`);
    check(a6 && /\.xlsx$/.test(a6.name || '') && a6.rows >= 1, '问题归档导出为 xlsx（' + (a6 && a6.rows) + ' 行）');

    /* ---- 工作安排 / 复核 / 结算 ---- */
    const a7 = await grab(`exportWeekCsv();`);
    check(a7 && /\.xlsx$/.test(a7.name || '') && a7.rows >= 1, '工作计划导出为 xlsx（' + (a7 && a7.rows) + ' 行）');
    const a8 = await grab(`exportReviewCsv();`);
    check(a8 && /\.xlsx$/.test(a8.name || ''), '复核结算导出为 xlsx（' + (a8 && a8.name) + '）');
    const a9 = await grab(`exportSettlementCsv();`);
    check(a9 && /\.xlsx$/.test(a9.name || '') && a9.rows >= 1, '工时结算导出为 xlsx（' + (a9 && a9.rows) + ' 行）');

    /* ---- 人员 / 请假 / 时间线 ---- */
    const a10 = await grab(`exportPeopleCsv();`);
    check(a10 && /\.xlsx$/.test(a10.name || '') && a10.rows >= 1, '人员档案导出为 xlsx');
    const a11 = await grab(`exportLeaveCsv();`);
    check(a11 && /\.xlsx$/.test(a11.name || '') && a11.sheet === '请假记录', '请假记录导出为 xlsx（' + (a11 && a11.rows) + ' 行）');
    const a12 = await grab(`exportTimelineCsv('pj1');`);
    check(a12 && /\.xlsx$/.test(a12.name || ''), '项目时间线导出为 xlsx');

    /* ---- 工作簿不是空壳：至少一个表能反解出表头文字 ---- */
    check(a4 && a4.headCount >= 15 && /项目名称/.test(String(a4.head[0] || '')), '反解回首行表头是「项目名称」，说明单元格真实写入');

    /* ---- 真·回导：导出的文件原样喂回导入，HASH / 维保 / 关联设备都不能丢 ---- */
    const rt1 = await ev(`(async () => {
      window.__cap = [];
      const orig = downloadRawBlob;
      downloadRawBlob = (b, n) => { window.__cap.push({ blob: b, name: n }); };
      try { state.assetTab = 'assets'; exportAssetCsv(); } finally { downloadRawBlob = orig; }
      const b = window.__cap[0].blob;
      await onAssetXlsxChosen(new File([b], '回导设备.xlsx', { type: b.type }), 'asset');
      return { stat: (document.getElementById('aimpStat') || {}).textContent || '',
        map: JSON.parse(JSON.stringify(aimpState.mapping)) };
    })()`);
    check(rt1 && rt1.map.hash === 1, '设备回导：HASH 列表头自动对上（第 2 列）');
    /* 列号跟着导出表头走：设备表加了「CPU / 处理器」列后，验收日之后整体后移一位 */
    check(rt1 && rt1.map.warrantyStart === 18 && rt1.map.warrantyEnd === 19,
      '设备回导：维保开始 / 维保到期 自动对上');
    check(rt1 && rt1.map.acceptNo === 17 && rt1.map.owner === 24 && rt1.map.project === 23,
      '设备回导：验收单号 / 责任人 / 关联项目 自动对上');
    check(rt1 && /将新增 0 条/.test(rt1.stat) && /更新已有 1 条/.test(rt1.stat),
      '设备回导识别为更新而不是重复新增：' + (rt1 && rt1.stat.trim().slice(0, 40)));

    const rt2 = await ev(`(async () => {
      const before = DATA.assets.length;
      await confirmAssetImport();
      await new Promise(r => setTimeout(r, 200));
      const a = DATA.assets[0];
      return { before, after: DATA.assets.length, hash: a.hash, acceptNo: a.acceptNo,
        warrantyEnd: a.warrantyEnd, arrivedAt: a.arrivedAt, licenses: (a.licenses || []).length };
    })()`);
    check(rt2 && rt2.after === rt2.before, '回导后设备条数不变（按 SN 命中更新）');
    check(rt2 && rt2.hash === 'FP-001' && rt2.acceptNo === 'YS-9', '回导后 HASH / 验收单号 没有丢');
    check(rt2 && rt2.warrantyEnd && rt2.arrivedAt, '回导后维保到期 / 到货日 仍在');

    const rt3 = await ev(`(async () => {
      window.__cap = [];
      const orig = downloadRawBlob;
      downloadRawBlob = (b, n) => { window.__cap.push({ blob: b, name: n }); };
      try { state.assetTab = 'accounts'; exportAssetCsv(); } finally { downloadRawBlob = orig; }
      const b = window.__cap[0].blob;
      await onAssetXlsxChosen(new File([b], '回导账号.xlsx', { type: b.type }), 'account');
      const stat = (document.getElementById('aimpStat') || {}).textContent || '';
      const map = JSON.parse(JSON.stringify(aimpState.mapping));
      const before = DATA.accounts.length;
      await confirmAssetImport();
      await new Promise(r => setTimeout(r, 200));
      const c = DATA.accounts[0];
      return { stat, map, before, after: DATA.accounts.length,
        cred: c.credential, assetId: c.assetId, exp: c.expireDate };
    })()`);
    check(rt3 && rt3.map.asset === 9, '账号回导：「关联设备」列自动对上');
    check(rt3 && /将新增 0 条/.test(rt3.stat) && /更新已有 1 条/.test(rt3.stat),
      '账号回导按 平台+用户名 命中更新');
    check(rt3 && rt3.after === rt3.before && rt3.assetId === 'sa1', '账号回导后关联设备仍是原设备');
    check(rt3 && rt3.cred === 'pwd', '账号回导不会把 ****** 掩码写成密码');

    /* ---- SheetJS 缺失时退回 CSV，导出动作不失败 ---- */
    const a13 = await ev(`(async () => {
      const bak = window.XLSX;
      window.__cap = [];
      const orig = downloadRawBlob;
      downloadRawBlob = (blob, name) => { window.__cap.push({ blob, name, type: blob.type }); };
      try {
        window.XLSX = undefined;
        exportPeopleCsv();
      } finally { window.XLSX = bak; downloadRawBlob = orig; }
      const c = window.__cap[0];
      if (!c) return { none: true };
      const txt = await c.blob.text();
      return { name: c.name, type: c.type, head: txt.slice(0, 24) };
    })()`);
    check(a13 && /\.csv$/.test(a13.name || '') && /text\/csv/.test(a13.type || ''),
      '极端情况（SheetJS 未加载）退回 CSV：' + (a13 && a13.name));
    check(a13 && /"姓名"/.test(String(a13.head || '')), '兜底 CSV 仍带表头');

    console.log('\n导出统一 xlsx 回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：' + (e && e.message));
    cleanup();
    process.exit(1);
  }
})();
