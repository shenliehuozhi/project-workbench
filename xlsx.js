/* 项目工作台 · xlsx 读取适配层
 *
 * 只做一件事：把 .xlsx 读成二维数组 { sheets:[{name,rows}], activeSheet... }，交给界面做表头映射。
 *
 * 主路径用 SheetJS（xlsx.full.min.js，本地内置，零安装、双击即用、不联网）：
 * rels 成对/自闭合、命名空间前缀、共享字符串路径差异、长编号精度等脏活全交给成熟库。
 * 这里只做一层接口适配 + 保留 activeTab（SheetJS 0.20.x 不解析它）。
 *
 * 自写解析保留为回退：SheetJS 未加载或读失败时仍能工作；parseShared / parseSheet /
 * colIndex 等工具函数也供单测直接使用。
 */
'use strict';

const Xlsx = (function () {
  const SIG_EOCD = 0x06054b50, SIG_CD = 0x02014b50, SIG_LOCAL = 0x04034b50;
  const td = (typeof TextDecoder !== 'undefined') ? new TextDecoder('utf-8') : null;
  const u16 = (b, i) => b[i] | (b[i + 1] << 8);
  const u32 = (b, i) => (u16(b, i) | (u16(b, i + 2) << 16)) >>> 0;

  function eocdOf(u8) {
    const from = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= from; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) return i;
    }
    return -1;
  }

  async function inflateRaw(bytes) {
    if (!bytes.length) return bytes;
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前环境不支持解压 xlsx，请用新版 Chrome / Edge 打开');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /* 解出 { 'xl/workbook.xml': Uint8Array, ... } */
  async function unzip(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const eocd = eocdOf(u8);
    if (eocd < 0) throw new Error('不是有效的 xlsx / zip 文件');
    const count = u16(u8, eocd + 10);
    let p = u32(u8, eocd + 16);
    const out = {};
    for (let n = 0; n < count; n++) {
      if (u32(u8, p) !== SIG_CD) throw new Error('xlsx 目录损坏');
      const method = u16(u8, p + 10);
      const compSize = u32(u8, p + 20);
      const nameLen = u16(u8, p + 28), extraLen = u16(u8, p + 30), cmtLen = u16(u8, p + 32);
      const local = u32(u8, p + 42);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
      if (u32(u8, local) !== SIG_LOCAL) throw new Error('xlsx 文件头损坏：' + name);
      const lName = u16(u8, local + 26), lExtra = u16(u8, local + 28);
      const start = local + 30 + lName + lExtra;
      const raw = u8.subarray(start, start + compSize);
      if (u16(u8, p + 8) & 1) throw new Error('xlsx 带密码，无法读取');
      out[name] = method === 0 ? raw.slice() : method === 8 ? await inflateRaw(raw) : null;
      if (!out[name]) throw new Error('不支持的压缩方式：' + method);
      p += 46 + nameLen + extraLen + cmtLen;
    }
    return out;
  }

  /* zip 里路径的大小写 / 前后空格偶尔和约定不一致（WPS 尤甚），精确找不到就模糊找 */
  function findEntry(entries, name) {
    if (entries[name]) return entries[name];
    const keys = Object.keys(entries), low = String(name).toLowerCase();
    let hit = keys.find(k => k.toLowerCase() === low);
    if (!hit) {
      const base = low.split('/').pop();
      hit = keys.find(k => {
        const l = k.toLowerCase();
        return l === base || l.endsWith('/' + base);
      });
    }
    return hit ? entries[hit] : null;
  }
  const textOf = (entries, name) => {
    const b = findEntry(entries, name);
    return b ? td.decode(b) : '';
  };
  function decodeXml(s) {
    return String(s || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&amp;/g, '&');
  }
  /* 标签允许带命名空间前缀（WPS 会生成 <x:row>/<x:c>/<x:v>），否则整张表会读成空 */
  const TAG = '(?:[A-Za-z0-9_]+:)?';
  function stripTags(s) {
    return Array.from(String(s || '').matchAll(new RegExp('<' + TAG + 't\\b[^>]*>([\\s\\S]*?)</' + TAG + 't>', 'g')))
      .map(m => decodeXml(m[1])).join('');
  }

  function parseShared(xml) {
    if (!xml) return [];
    return Array.from(xml.matchAll(new RegExp('<' + TAG + 'si\\b[^>]*>([\\s\\S]*?)</' + TAG + 'si>', 'g')))
      .map(m => stripTags(m[1]));
  }
  function colIndex(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) {
      const c = ref.charCodeAt(i);
      if (c < 65 || c > 90) break;
      n = n * 26 + (c - 64);
    }
    return n - 1;
  }
  /* 工作表 → 行数组。按单元格的 r="B3" 定位列，空单元格也占位置，表头不会错位。 */
  function parseSheet(xml, shared) {
    const rows = [];
    const rowRe = new RegExp('<' + TAG + 'row\\b[^>]*>([\\s\\S]*?)</' + TAG + 'row>', 'g');
    let rm;
    while ((rm = rowRe.exec(xml || ''))) {
      const cells = [];
      const cellRe = new RegExp('<' + TAG + 'c\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)</' + TAG + 'c>)', 'g');
      let cm;
      while ((cm = cellRe.exec(rm[1]))) {
        const attrs = cm[1] || '', inner = cm[2] || '';
        const ref = (attrs.match(/\br="([A-Z]+)\d+"/i) || [])[1] || '';
        const idx = ref ? colIndex(ref.toUpperCase()) : cells.length;
        if (idx < 0) continue;
        const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
        let val = '';
        const vm = inner.match(new RegExp('<' + TAG + 'v\\b[^>]*>([\\s\\S]*?)</' + TAG + 'v>'));
        const raw = vm ? decodeXml(vm[1]) : '';
        if (t === 'inlineStr') val = stripTags(inner);
        else if (t === 's') {
          val = /^\d+$/.test(raw) ? (shared[Number(raw)] || '') : '';
          /* 标了 s 却取不到共享字符串（表少了 / 索引越界）时，试着直接读 <is> 内联文本 */
          if (!val) val = stripTags(inner);
        } else val = raw;
        cells[idx] = String(val);
      }
      for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = '';
      rows.push(cells);
    }
    return rows;
  }

  function normPath(target) {
    let p = decodeXml(target || '').replace(/^\/+/, '');
    if (p.indexOf('xl/') === 0) p = p.slice(3);
    return p;
  }
  function parseWorkbook(wbXml, relsXml) {
    const rel = {};
    /* Relationship 既可能是自闭合 <Relationship .../>，也可能是成对
       <Relationship ...></Relationship>（Excel 生成的就是后者）。只认自闭合会全解析失败，
       sheet 全靠序号兜底 → 名称与内容整体错位。 */
    const relRe = new RegExp('<' + TAG + 'Relationship\\b([^>]*?)(?:\\/>|>[\\s\\S]*?<\\/' + TAG + 'Relationship>)', 'g');
    Array.from(relsXml.matchAll(relRe)).forEach(m => {
      const id = (m[1].match(/\bId="([^"]+)"/) || [])[1];
      const target = (m[1].match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && target) rel[id] = normPath(target);
    });
    const sheets = [];
    const re = /<(?:[A-Za-z0-9_]+:)?sheet\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?sheet>)/g;
    let m, i = 0;
    while ((m = re.exec(wbXml || ''))) {
      /* 每轮都必须递增：写进 rel[rid] || 右边会被短路跳过，导致下一张表退回上一张的 sheetN.xml，
         表现为「工程师信息」读到「任务安排」的内容（两张表行数一模一样）。 */
      const idx = ++i;
      const name = decodeXml((m[1].match(/\bname="([^"]+)"/) || [])[1] || '');
      const rid = (m[1].match(/\br:id="([^"]+)"/) || [])[1] || '';
      sheets.push({ name: name, path: rel[rid] || 'worksheets/sheet' + idx + '.xml' });
    }
    return sheets;
  }

  /* Excel 上次停在哪张表：<bookViews><workbookView activeTab="2"/></bookViews>。
     用户截图里停在第 3 张「项目信息」，只读第 1 张就会误报「没有数据」。 */
  function activeTabOf(xml) {
    const m = new RegExp('<' + TAG + 'workbookView\\b([^>]*?)\\/?>').exec(xml || '');
    if (!m) return 0;
    const t = (m[1].match(/\bactiveTab="(\d+)"/) || [])[1];
    return t ? Number(t) : 0;
  }

  /* 取 SheetJS：浏览器是全局 XLSX，Node 是 require。取不到就返回 null 走自写回退。 */
  function sheetJs() {
    if (typeof XLSX !== 'undefined' && XLSX && XLSX.read) return XLSX;
    try { return require('./xlsx.full.min.js'); } catch (e) { return null; }
  }

  /* SheetJS 读取：成熟库一次到位，不操心 rels 成对/自闭合、命名空间、共享字符串路径、长编号。 */
  async function readBySheetJs(bytes, Lib) {
    /* SheetJS 很宽容，会把任意字节当 CSV 读。真正的 .xlsx 必须是 ZIP（PK\x03\x04），
       先卡一道，避免把坏文件当成只有一列的工作表静默导入。 */
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!(u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 3 || u8[2] === 5 || u8[2] === 7))) {
      throw new Error('不是有效的 xlsx / zip 文件');
    }
    const wb = Lib.read(bytes, { type: 'array', cellDates: false });
    const names = wb.SheetNames || [];
    const rowsOf = name => {
      const arr = Lib.utils.sheet_to_json(wb.Sheets[name], {
        header: 1, defval: '', raw: false, blankrows: true
      });
      return arr.map(r => (Array.isArray(r) ? r : []).map(v => v == null ? '' : String(v)));
    };
    const sheets = names.map(name => ({ name: name, rows: rowsOf(name) }));
    /* SheetJS 0.20.x 不解析 activeTab：先试 Workbook.Views，取不到再从原始
       workbook.xml 补一次解压提取（只取文本，不影响 SheetJS 读出来的内容）。 */
    let activeSheet = 0;
    try {
      const views = wb.Workbook && wb.Workbook.Views;
      if (views && views[0] && typeof views[0].activeTab === 'number') activeSheet = views[0].activeTab;
    } catch (e) { /* ignore */ }
    if (!activeSheet) {
      try {
        const entries = await unzip(bytes);
        activeSheet = activeTabOf(textOf(entries, 'xl/workbook.xml'));
      } catch (e) { activeSheet = 0; }
    }
    return { sheets: sheets, sheetNames: names, sharedStrings: -1, activeSheet: activeSheet, engine: 'sheetjs' };
  }

  /* 主入口：read(bytes) → { sheets:[{name, rows}], sheetNames, sharedStrings, activeSheet } */
  async function read(bytes) {
    const Lib = sheetJs();
    if (Lib) {
      try { return await readBySheetJs(bytes, Lib); }
      catch (e) { /* SheetJS 读不了（如精简 zip）就回退自写解析，不直接失败 */ }
    }
    /* ---- 回退：SheetJS 不可用或读失败时用自写解析（保留原有兼容补丁） ---- */
    const entries = await unzip(bytes);
    const shared = parseShared(textOf(entries, 'xl/sharedStrings.xml'));
    const wb = textOf(entries, 'xl/workbook.xml');
    const rels = textOf(entries, 'xl/_rels/workbook.xml.rels');
    let defs = parseWorkbook(wb, rels);
    if (!defs.length) {
      defs = Object.keys(entries).filter(k => /\/worksheets\/[^/]+\.xml$/i.test(k))
        .sort().map(k => ({ name: k.split('/').pop().replace(/\.xml$/i, ''), path: k.slice(3) }));
    }
    const fallbackFiles = Object.keys(entries).filter(k => /\/worksheets\/[^/]+\.xml$/i.test(k)).sort();
    const sheets = defs.map((d, i) => {
      let file = 'xl/' + d.path.replace(/^xl\//, '');
      if (!entries[file] && fallbackFiles[i]) file = fallbackFiles[i];
      return { name: d.name || '工作表', rows: parseSheet(textOf(entries, file), shared), file: file };
    });
    return { sheets: sheets, sheetNames: sheets.map(s => s.name),
      sharedStrings: shared.length, activeSheet: activeTabOf(wb), engine: 'native' };
  }

  return { read: read, unzip: unzip, parseShared: parseShared, parseSheet: parseSheet,
    parseWorkbook: parseWorkbook, activeTabOf: activeTabOf, decodeXml: decodeXml, colIndex: colIndex };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Xlsx;
