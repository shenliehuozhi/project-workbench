/* xlsx 项目导入 · 浏览器端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 走完整链路：File → Xlsx.read → 表头映射弹窗 → 预览/统计 → 确认导入写库。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8799, CDP = 9333;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pimp-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const escXml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function colLetter(i) { let s = ''; i = Number(i) || 0; do { s = String.fromCharCode(65 + i % 26) + s; i = Math.floor(i / 26) - 1; } while (i >= 0); return s; }
function makeXlsx(sheets) {
  const entries = [];
  const wb = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets.map((s, i) => '<sheet name="' + escXml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') +
    '</sheets></workbook>';
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) +
      '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
    '</Relationships>';
  entries.push(['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels]);
  sheets.forEach((s, si) => {
    const xml = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      (s.rows || []).map((row, ri) => '<row r="' + (ri + 1) + '">' + row.map((v, ci) =>
        v === '' || v == null ? '' : '<c r="' + colLetter(ci) + (ri + 1) + '" t="inlineStr"><is><t>' + escXml(v) + '</t></is></c>').join('') +
        '</row>').join('') + '</sheetData></worksheet>';
    entries.push(['xl/worksheets/sheet' + (si + 1) + '.xml', xml]);
  });
  return zipEntries(entries);
}

function zipEntries(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  entries.forEach(([name, text]) => {
    const nb = Buffer.from(name, 'utf8'), raw = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nb);
    offset += lh.length + nb.length + comp.length;
  });
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

/* 贴近用户截图的真实结构：多工作表 + 第一张空 + activeTab=2 + sharedStrings + 样式/维度节点 */
function makeRealisticXlsx(sheets, activeTab, omitRelFor, sstPath, opts) {
  opts = opts || {};
  const pairedRel = !!opts.pairedRel;   // Excel 真实产物：<Relationship ...></Relationship>
  const idBase = opts.idBase || 0;      // sheet 编号可从非 1 开始（真实文件 sheetId=2 起）
  const ridBase = opts.ridBase || 0;
  const entries = [], shared = [], sid = {};
  const sidOf = v => { const k = String(v); if (!(k in sid)) { sid[k] = shared.length; shared.push(k); } return sid[k]; };
  sheets.forEach(s => (s.rows || []).forEach(r => r.forEach(v => { if (v !== '' && v != null) sidOf(v); })));
  entries.push([sstPath || 'xl/sharedStrings.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + shared.length + '" uniqueCount="' + shared.length + '">' +
    shared.map(t => '<si><t>' + escXml(t) + '</t></si>').join('') + '</sst>']);
  entries.push(['xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<fileVersion appName="xl"/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="20000" windowHeight="12000" activeTab="' + (activeTab || 0) + '"/></bookViews>' +
    '<sheets>' + sheets.map((s, i) => '<sheet name="' + escXml(s.name) + '" sheetId="' + (i + 1 + idBase) + '" state="visible" r:id="rId' + (i + 1 + ridBase) + '"/>').join('') + '</sheets>' +
    '<calcPr calcId="0"/></workbook>']);
  const relTag = (id, target, type) => {
    const attrs = ' Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + type + '" Target="' + target + '"';
    return pairedRel ? '<Relationship' + attrs + '></Relationship>' : '<Relationship' + attrs + '/>';
  };
  entries.push(['xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    relTag('rId0', 'sharedStrings.xml', 'sharedStrings') +
    sheets.map((s, i) => (omitRelFor && omitRelFor.indexOf(i) >= 0) ? '' :
      relTag('rId' + (i + 1 + ridBase), '/xl/worksheets/sheet' + (i + 1 + idBase) + '.xml', 'worksheet')).join('') +
    '</Relationships>']);
  sheets.forEach((s, si) => {
    entries.push(['xl/worksheets/sheet' + (si + 1 + idBase) + '.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:F' + Math.max(1, (s.rows || []).length) + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
      '<sheetData>' + (s.rows || []).map((row, ri) => '<row r="' + (ri + 1) + '" spans="1:6">' + row.map((v, ci) =>
        v === '' || v == null ? '' : '<c r="' + colLetter(ci) + (ri + 1) + '" s="1" t="s"><v>' + sidOf(v) + '</v></c>').join('') + '</row>').join('') +
      '</sheetData></worksheet>']);
  });
  return zipEntries(entries);
}

/* 贴合用户截图的列顺序与样例值；补一条重复行和一条只有编号的行 */
const ROWS = [
  ['项目名称', '项目编号', '客户名称', '项目经理', '任务安排记录', '实施人员'],
  ['2024年广东农商银行网络安全管理体系建设项目', '2024033034330', '', '', '广州农商银行 NDR POC', '徐子涵(Mangmang)'],
  ['2026年迁移项目', '2024033043319', '广州农村商业银行股份有限公司', '梁景辉', '', ''],
  ['2026年迁移项目', '2024033043319', '广州农村商业银行股份有限公司', '梁景辉', '', ''],
  ['', 'NO-NAME-001', '', '', '没有项目名的一行', '']
];
const B64 = makeXlsx([{ name: '项目清单', rows: ROWS }]).toString('base64');

/* 完全按用户截图：7 张表，当前停在第 3 张「项目信息」，前两张分别是空表和工程师信息 */
const REAL_ROWS = [
  ['项目名称', '项目编号', '客户名称', '项目经理', '任务安排记录', '实施人员'],
  ['2024年广东农商银行安全建设V2', 'V2-001', '', '', 'V2 任务记录', '徐子涵(Mangmang)'],
  ['2026年迁移项目V2', 'V2-002', '某银行股份有限公司', '梁景辉', '', ''],
  ['2026年迁移项目V2', 'V2-002', '某银行股份有限公司', '梁景辉', '', ''],
  ['', 'V2-NONAME', '', '', '没有项目名的一行', '']
];
const REAL_B64 = makeRealisticXlsx([
  { name: '任务安排', rows: [] },
  { name: '工程师信息', rows: [['姓名', '岗位'], ['徐子涵', '工程师']] },
  { name: '项目信息', rows: REAL_ROWS },
  { name: '华兴银行', rows: [] },
  { name: '广州期货', rows: [] },
  { name: '广州农商银行', rows: [] },
  { name: '莞银数据', rows: [] }
], 2).toString('base64');

/* rels 故意漏掉「工程师信息」那条：旧代码 ++i 被短路会让它读到上一张表的 XML（行数撞车） */
const PARTIAL_B64 = makeRealisticXlsx([
  { name: '任务安排', rows: [['标题'], ['a'], ['b'], ['c'], ['d']] },
  { name: '工程师信息', rows: [['姓名'], ['甲'], ['乙'], ['丙']] },
  { name: '项目信息', rows: [['项目名称'], ['p1'], ['p2']] }
], 0, [1]).toString('base64');

/* sharedStrings 路径大小写与约定不一致：旧代码精确查找失败 → 所有 t="s" 单元格读成空串 */
const UPPER_B64 = makeRealisticXlsx([
  { name: '项目信息', rows: REAL_ROWS }
], 0, null, 'XL/SHAREDSTRINGS.XML').toString('base64');

/* 最贴近真实文件：Relationship 成对标签 + sheet 从 2 起 + rId 从 4 起 + Target 带 /xl/ 前缀 */
const PAIRED_B64 = makeRealisticXlsx([
  { name: '任务安排', rows: [['日期', '星期'], ['2024-12-2', '一']] },
  { name: '工程师信息', rows: [['姓名', '身份证'], ['徐子君', '']] },
  { name: '项目信息', rows: REAL_ROWS },
  { name: '华兴银行', rows: [['项目名称', '项目编号'], ['某项目', '001']] }
], 2, null, null, { pairedRel: true, idBase: 1, ridBase: 3 }).toString('base64');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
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
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.db && document.body.dataset.boot)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const r1 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const f = new File([u8], '项目清单.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      await onProjectXlsxChosen(f);
      return {
        modal: !!document.getElementById('modal'),
        mapping: JSON.parse(JSON.stringify(pimpState.mapping)),
        stat: (document.getElementById('pimpStat') || {}).textContent || '',
        rows: document.querySelectorAll('#pimpPreview tbody tr').length,
        dupBy: pimpState.dupBy
      };
    })()`);
    check(r1 && r1.modal, '上传后弹出表头映射窗口');
    check(r1 && r1.mapping.name === 0 && r1.mapping.code === 1 && r1.mapping.client === 2 &&
      r1.mapping.manager === 3 && r1.mapping.note === 4 && r1.mapping.staff === 5,
      '截图式中文表头自动映射全部六列');
    check(r1 && r1.rows === 4, '预览渲染出 4 条数据行');
    check(r1 && /将新增 3 个项目/.test(r1.stat) && /跳过重复 1 条/.test(r1.stat) && !/都空/.test(r1.stat),
      '统计：新增 3 / 重复 1 / 无名 0（只有编号的行也算有效）');

    const r2 = await ev(`(async () => {
      const before = DATA.projects.length;
      confirmProjectImport();
      await new Promise(r => setTimeout(r, 400));
      return {
        before, after: DATA.projects.length,
        added: DATA.projects.slice(before).map(p => ({ id: p.id, name: p.name, code: p.code, manager: p.manager,
          client: p.client && p.client.company, note: p.note })),
        closed: document.getElementById('modalLayer').hidden === true && !document.getElementById('modal').innerHTML
      };
    })()`);
    check(r2 && r2.after === r2.before + 3, '确认后项目档案新增 3 条（含只有编号的行）');
    const a1 = r2 && r2.added[0], a2 = r2 && r2.added[1], a3 = r2 && r2.added[2];
    check(!!a3 && a3.name === 'NO-NAME-001' && a3.code === 'NO-NAME-001', '只有编号没名称的行用编号作为项目名');
    check(!!a1 && !!a2 && !!a1.id && !!a2.id && a1.id !== a2.id, '导入项目获得唯一 id（不再是空串）');
    check(!!a1 && a1.code === '2024033034330', '长项目编号按字符串保留，未丢精度');
    check(!!a1 && a1.manager === '' && a1.client === '' , '项目经理 / 客户名称留空可导入');
    check(!!a1 && /徐子涵\(Mangmang\)/.test(a1.note) && /广州农商银行 NDR POC/.test(a1.note), '实施人员与任务记录进备注');
    check(!!a2 && a2.manager === '梁景辉' && a2.client === '广州农村商业银行股份有限公司', '第二行经理 / 客户写入正确');
    check(r2 && r2.closed, '导入后弹窗关闭');

    const persisted = await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/db'); return r.ok && (await r.arrayBuffer()).byteLength > 100; }
      catch (e) { return false; }
    }, '数据落盘', 10000).then(() => true).catch(() => false);
    check(persisted, '数据已写回服务端数据库');

    /* ---- 阶段 2：完全按用户截图的多工作表结构，默认必须选中激活的「项目信息」 ---- */
    const r3 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(REAL_B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const f = new File([u8], '多表项目清单.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      await onProjectXlsxChosen(f);
      const sel = document.getElementById('pimpSheet');
      return {
        modal: !!sel,
        sheetIndex: pimpState.sheetIndex,
        activeSheet: pimpState.activeSheet,
        selectedText: sel ? sel.options[sel.selectedIndex].text : '',
        sheetCount: pimpState.sheets.length,
        mapping: JSON.parse(JSON.stringify(pimpState.mapping)),
        stat: (document.getElementById('pimpStat') || {}).textContent || '',
        rows: document.querySelectorAll('#pimpPreview tbody tr').length
      };
    })()`);
    check(r3 && r3.modal, '多工作表文件正常打开导入窗口（不再误报没有数据）');
    check(r3 && r3.sheetCount === 7 && r3.activeSheet === 2 && r3.sheetIndex === 2,
      '默认选中 Excel 打开时的第 3 张「项目信息」，而非空的第一张');
    check(r3 && /项目信息/.test(r3.selectedText) && /打开时选中/.test(r3.selectedText),
      '工作表下拉标注了「打开时选中」');
    check(r3 && r3.mapping.name === 0 && r3.mapping.code === 1 && r3.mapping.note === 4 && r3.mapping.staff === 5,
      'sharedStrings 结构下表头映射依然正确');
    check(r3 && /将新增 3 个项目/.test(r3.stat) && /跳过重复 1 条/.test(r3.stat) && !/都空/.test(r3.stat),
      '多表场景下统计正确（只有编号的行有效）');
    const r4 = await ev(`(async () => {
      const before = DATA.projects.length;
      confirmProjectImport();
      return { before, after: DATA.projects.length,
        added: DATA.projects.slice(before).map(p => ({ id: p.id, name: p.name })) };
    })()`);
    check(r4 && r4.after === r4.before + 3, '多表场景确认后同样新增 3 条');
    check(!!r4 && !!r4.added[0] && !!r4.added[1] && r4.added[0].id !== r4.added[1].id,
      '多表场景导入项目同样有唯一 id');

    /* ---- 阶段 3：rels 部分缺失时，每张表必须读到自己那张 XML，不能撞车 ---- */
    const r5 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(PARTIAL_B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const wb = await Xlsx.read(u8);
      return wb.sheets.map(s => ({ name: s.name, rows: s.rows.length, head: (s.rows[0] || [])[0] }));
    })()`);
    check(r5 && r5.length === 3 && r5[0].rows === 5 && r5[1].rows === 4 && r5[2].rows === 3,
      'rels 缺一条时各表仍读自己的 XML（任务5行/工程师4行/项目3行，不再撞车）');
    check(r5 && r5[0].head === '标题' && r5[1].head === '姓名' && r5[2].head === '项目名称',
      '工作表名称与表头内容一一对应');

    /* ---- 阶段 4：sharedStrings 路径大小写不一致时，表头仍能读出 ---- */
    const r6 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(UPPER_B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const wb = await Xlsx.read(u8);
      return { shared: wb.sharedStrings, head: wb.sheets[0].rows[0], rows: wb.sheets[0].rows.length };
    })()`);
    check(r6 && r6.shared > 0 && r6.head && r6.head[0] === '项目名称' && r6.head[1] === '项目编号',
      'sharedStrings 路径大小写不一致时表头仍正确读出');
    check(r6 && r6.rows === 5, '该场景下数据行数量正确');

    /* ---- 阶段 5：Excel 真实结构（成对 rel + sheet/rId 偏移），表名与内容必须对应 ---- */
    const r7 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(PAIRED_B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const wb = await Xlsx.read(u8);
      return {
        active: wb.activeSheet,
        sheets: wb.sheets.map(s => ({ name: s.name, head: (s.rows[0] || [])[0], rows: s.rows.length }))
      };
    })()`);
    check(r7 && r7.active === 2, '偏移 rId 下 activeTab 仍解析正确');
    check(r7 && r7.sheets.length === 4 &&
      r7.sheets[0].name === '任务安排' && r7.sheets[0].head === '日期' &&
      r7.sheets[1].name === '工程师信息' && r7.sheets[1].head === '姓名' &&
      r7.sheets[2].name === '项目信息' && r7.sheets[2].head === '项目名称' &&
      r7.sheets[3].name === '华兴银行' && r7.sheets[3].head === '项目名称',
      '成对 rel + 偏移 sheet 编号下，表名与表头一一对应（不再整体错位）');

    console.log('\n端到端结果：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('端到端脚本异常：' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
