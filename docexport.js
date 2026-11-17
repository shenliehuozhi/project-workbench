'use strict';
/* ============================================================================
 * docexport.js —— 报告落地：Markdown → 预览页 / Word(.docx) / 打印(PDF)
 *
 *   1. DocExport.parseBlocks(md)         Markdown → 块数组（标题/段落/列表/表格/引用/代码）
 *   2. DocExport.toHtml(md)              块 → HTML 片段（预览与打印共用这一份）
 *   3. DocExport.htmlDocument(md, opts)  整页 HTML（A4 版式 + 打印样式），给预览 iframe / 打印窗口
 *   4. DocExport.docx(md, opts)          Word 文档字节（自带极简 ZIP 打包，不引第三方库）
 *
 * 为什么自己写 docx：项目是纯静态、离线可用的单页应用，不引 CDN 也不装 npm 包。
 * .docx 就是一个 ZIP 里装几份 OOXML，用「存储」方式（不压缩）打包即可，
 * Word / WPS / 石墨 / 腾讯文档都能正常打开；中文用 UTF-8 直出，不需要嵌字体。
 *
 * PDF 走浏览器自己的打印通道（在打印对话框里选「另存为 PDF」）：
 * 只有这样才能拿到系统级的中文字体和正确分页，任何纯前端「生成 PDF」库都得内置
 * 一套 CJK 字体（动辄十几兆），对这个工作台不划算。
 *
 * 依赖：无。浏览器挂 window.DocExport，Node 里 module.exports 供单测直接 require。
 * ========================================================================== */
const DocExport = (function () {
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const ESC_RE = /[&<>"']/g;
  const esc = s => String(s == null ? '' : s).replace(ESC_RE, c => ESC_MAP[c]);

  /* 链接只放行 http(s) / mailto；报告里出现的 a 标签只可能来自 Markdown 本身 */
  function safeHref(url) {
    const s = String(url || '').trim();
    if (!s || /^(javascript|vbscript|file|data):/i.test(s)) return '';
    return s;
  }

  /* ---------- 行内 ---------- */
  /* 一次扫描出所有行内片段：**粗** / *斜* / `码` / [文字](链接) / <br>
     顺序很关键：** 必须排在 * 前面，否则 **粗体** 会被当成两个斜体。 */
  const INLINE_RE = /(\*\*([^*]+)\*\*)|(`([^`\n]+)`)|(\*([^*\n]+)\*)|(\[([^\]]+)\]\(([^()\s]*)\))|(<br\s*\/?>)/gi;

  function inlineTokens(src) {
    const s = String(src == null ? '' : src);
    const out = [];
    let last = 0;
    let m;
    INLINE_RE.lastIndex = 0;
    while ((m = INLINE_RE.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index) });
      if (m[1] != null) out.push({ text: m[2], bold: true });
      else if (m[3] != null) out.push({ text: m[4], code: true });
      else if (m[5] != null) out.push({ text: m[6], italic: true });
      else if (m[7] != null) out.push({ text: m[8], link: safeHref(m[9]) });
      else out.push({ br: true });
      last = INLINE_RE.lastIndex;
    }
    if (last < s.length) out.push({ text: s.slice(last) });
    return out.filter(x => x.br || x.text);
  }

  function inlineHtml(src) {
    return inlineTokens(src).map(tk => {
      if (tk.br) return '<br>';
      if (tk.code) return '<code>' + esc(tk.text) + '</code>';
      if (tk.bold) return '<strong>' + esc(tk.text) + '</strong>';
      if (tk.italic) return '<em>' + esc(tk.text) + '</em>';
      if (tk.link) return '<a href="' + esc(tk.link) + '" target="_blank" rel="noopener noreferrer">' + esc(tk.text) + '</a>';
      return esc(tk.text);
    }).join('');
  }

  /* ---------- 块级 ---------- */
  const TABLE_SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
  const H_RE = /^\s*(#{1,6})\s+(.*?)\s*$/;
  const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
  const UL_RE = /^\s*[-*+]\s+(.*)$/;
  const OL_RE = /^\s*\d+[.)]\s+(.*)$/;
  const QUOTE_RE = /^\s*>/;
  const FENCE_RE = /^\s*(```|~~~)/;
  const TASK_RE = /^\[([ xX])\]\s*(.*)$/;

  /* 表格行拆单元格：认得转义竖线 \| （reportgen 的 cell() 会转义） */
  function splitRow(line) {
    let s = String(line).trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|' && s.charAt(s.length - 2) !== '\\') s = s.slice(0, -1);
    const out = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i);
      if (c === '\\' && s.charAt(i + 1) === '|') { cur += '|'; i++; continue; }
      if (c === '|') { out.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    out.push(cur.trim());
    return out;
  }

  function startsBlock(line) {
    return H_RE.test(line) || QUOTE_RE.test(line) || UL_RE.test(line) || OL_RE.test(line) || FENCE_RE.test(line) || HR_RE.test(line);
  }

  function parseBlocks(md) {
    const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    const blank = s => !String(s).trim();
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (blank(line)) { i++; continue; }

      /* 代码块 */
      const fence = FENCE_RE.exec(line);
      if (fence) {
        const mark = fence[1];
        const buf = [];
        i++;
        while (i < lines.length && lines[i].trim().slice(0, mark.length) !== mark) { buf.push(lines[i]); i++; }
        i++;                                    // 跳过收尾围栏（没有也不报错）
        blocks.push({ type: 'code', text: buf.join('\n') });
        continue;
      }

      /* 标题 */
      const h = H_RE.exec(line);
      if (h) { blocks.push({ type: 'h', level: h[1].length, text: h[2] }); i++; continue; }

      /* 分隔线：必须早于表格判定，否则 --- 会被当成只有一列的表格 */
      if (HR_RE.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }

      /* 表格：本行有竖线 + 下一行是对齐分隔行 */
      if (line.indexOf('|') >= 0 && i + 1 < lines.length &&
          lines[i + 1].indexOf('-') >= 0 && TABLE_SEP.test(lines[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && !blank(lines[i]) && lines[i].indexOf('|') >= 0) {
          const cells = splitRow(lines[i]);
          /* 补齐 / 截断到表头列数，避免错位的表格把下面撑歪 */
          const row = [];
          for (let k = 0; k < head.length; k++) row.push(cells[k] == null ? '' : cells[k]);
          rows.push(row);
          i++;
        }
        blocks.push({ type: 'table', head: head, rows: rows });
        continue;
      }

      /* 引用 */
      if (QUOTE_RE.test(line)) {
        const buf = [];
        while (i < lines.length && QUOTE_RE.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        blocks.push({ type: 'quote', text: buf.join(' ').trim() });
        continue;
      }

      /* 列表（含 [ ] 勾选项） */
      const ordered = OL_RE.test(line);
      if (ordered || UL_RE.test(line)) {
        const re = ordered ? OL_RE : UL_RE;
        const items = [];
        while (i < lines.length && re.test(lines[i])) {
          let raw = re.exec(lines[i])[1];
          let checked = null;
          const task = TASK_RE.exec(raw.trim());
          if (task) { checked = task[1] !== ' '; raw = task[2]; }
          items.push({ text: raw, checked: checked });
          i++;
        }
        blocks.push({ type: ordered ? 'ol' : 'ul', items: items });
        continue;
      }

      /* 段落：连续非空行合成一段 */
      const buf = [];
      while (i < lines.length && !blank(lines[i]) && !startsBlock(lines[i])) {
        buf.push(lines[i].trim());
        i++;
      }
      if (buf.length) blocks.push({ type: 'p', text: buf.join(' ') });
      else i++;                                  // 兜底，绝不允许原地打转
    }
    return blocks;
  }

  /* ---------- HTML（预览 + 打印共用） ---------- */
  function toHtml(md) {
    return parseBlocks(md).map(b => {
      if (b.type === 'h') return '<h' + b.level + '>' + inlineHtml(b.text) + '</h' + b.level + '>';
      if (b.type === 'p') return '<p>' + inlineHtml(b.text) + '</p>';
      if (b.type === 'hr') return '<hr>';
      if (b.type === 'quote') return '<blockquote>' + inlineHtml(b.text) + '</blockquote>';
      if (b.type === 'code') return '<pre><code>' + esc(b.text) + '</code></pre>';
      if (b.type === 'ul' || b.type === 'ol') {
        const tag = b.type;
        return '<' + tag + '>' + b.items.map(it => {
          const cls = it.checked === null ? '' : ' class="task' + (it.checked ? ' done' : '') + '"';
          const box = it.checked === null ? '' : '<i class="bx">' + (it.checked ? '✓' : '') + '</i>';
          return '<li' + cls + '>' + box + inlineHtml(it.text) + '</li>';
        }).join('') + '</' + tag + '>';
      }
      if (b.type === 'table') {
        /* 预览里的列宽按同一套算法算，跟导出的 Word 版式对得上 */
        const cols = b.head.length;
        const size = cols > 9 ? 8 : 9;
        const need = new Array(cols).fill(0);
        const weigh = cells => cells.forEach((c, k) => {
          if (k < cols) need[k] = Math.max(need[k], needTwips(c, size) + 240);
        });
        weigh(b.head);
        b.rows.forEach(weigh);
        const widths = colWidths(need, 1000);
        const colgroup = '<colgroup>' + widths.map(w => '<col style="width:' + (w / 10).toFixed(1) + '%">').join('') + '</colgroup>';
        const head = '<thead><tr>' + b.head.map(c => '<th>' + inlineHtml(c) + '</th>').join('') + '</tr></thead>';
        const body = '<tbody>' + (b.rows.length
          ? b.rows.map(r => '<tr>' + r.map(c => '<td>' + inlineHtml(c) + '</td>').join('') + '</tr>').join('')
          : '<tr>' + b.head.map(() => '<td class="empty-cell">—</td>').join('') + '</tr>') + '</tbody>';
        return '<table' + (cols > 9 ? ' class="cols-many"' : '') + '>' + colgroup + head + body + '</table>';
      }
      return '';
    }).join('\n');
  }

  /* 屏幕预览与打印共用一套版式：屏幕上是一张 A4 纸，打印时纸张本身由 @page 提供 */
  const CSS = [
    '*{box-sizing:border-box}',
    'html,body{margin:0;padding:0}',
    'body{background:#eef1f6;color:#1b2537;',
    'font:11pt/1.72 "Microsoft YaHei","PingFang SC","Hiragino Sans GB",-apple-system,"Segoe UI",sans-serif;',
    '-webkit-font-smoothing:antialiased}',
    '.paper{width:210mm;min-height:297mm;margin:14px auto;padding:18mm 16mm;background:#fff;',
    'box-shadow:0 10px 30px rgba(24,39,75,.13);border-radius:2px}',
    '.paper>*:first-child{margin-top:0}',
    'h1{font-size:19pt;line-height:1.4;letter-spacing:.2px;margin:0 0 4mm;padding-bottom:3mm;',
    'border-bottom:1.6pt solid #1b2537}',
    'h2{font-size:13.5pt;margin:7mm 0 2.5mm;padding-left:3mm;border-left:3pt solid #3b63e8;line-height:1.5}',
    'h3{font-size:11.5pt;margin:5mm 0 2mm;color:#3c4a61}',
    'h4,h5,h6{font-size:11pt;margin:4mm 0 2mm;color:#3c4a61}',
    'p{margin:0 0 2.4mm}',
    'ul,ol{margin:0 0 2.8mm;padding-left:6mm}',
    'li{margin:0 0 1mm}',
    'li.task{list-style:none;margin-left:-4mm}',
    'li.task .bx{display:inline-block;width:3.8mm;height:3.8mm;line-height:3.6mm;margin-right:1.6mm;',
    'border:.8pt solid #9aa6bb;border-radius:.8mm;font-size:7.5pt;text-align:center;color:#169c63;font-style:normal;vertical-align:.2mm}',
    'li.task.done{color:#5b6779}',
    'strong{font-weight:700}',
    'em{font-style:italic}',
    'code{font-family:"Cascadia Mono",Consolas,Menlo,monospace;font-size:9.5pt;background:#f3f5f9;',
    'border:.5pt solid #e5e9f0;border-radius:1mm;padding:0 1mm}',
    'pre{margin:0 0 3mm;padding:3mm;background:#f7f9fc;border:.6pt solid #e5e9f0;border-radius:1.4mm;overflow:auto}',
    'pre code{background:none;border:0;padding:0;font-size:9pt}',
    'blockquote{margin:0 0 3.2mm;padding:2mm 3mm 2mm 4mm;border-left:2.4pt solid #cfd8e6;',
    'background:#fafbfe;color:#5b6779;font-size:9.5pt}',
    'hr{border:0;border-top:.6pt solid #d6dce7;margin:5mm 0}',
    'table{width:100%;border-collapse:collapse;margin:0 0 3.6mm;font-size:9pt;table-layout:fixed}',
    'table.cols-many{font-size:8pt}',
    'th,td{border:.6pt solid #c9d2e0;padding:1.6mm 2mm;text-align:left;vertical-align:top;overflow-wrap:break-word;word-break:normal}',
    'th{background:#f1f4fa;font-weight:700;color:#3c4a61;white-space:nowrap}',
    'tbody tr:nth-child(even) td{background:#fafbfe}',
    'a{color:#3b63e8;text-decoration:none}',
    '.doc-foot{margin-top:8mm;padding-top:2.5mm;border-top:.6pt solid #e5e9f0;color:#8792a6;',
    'font-size:8.5pt;display:flex;justify-content:space-between;gap:6mm}',
    '@page{size:A4;margin:18mm 16mm}',
    '@media screen and (max-width:800px){.paper{width:auto;min-height:0;margin:0;padding:14mm 12mm;box-shadow:none}}',
    '@media print{body{background:#fff}.paper{width:auto;min-height:0;margin:0;padding:0;box-shadow:none;border-radius:0}',
    '.doc-foot{margin-top:10mm}table{page-break-inside:auto}tr{page-break-inside:avoid}',
    'h1,h2,h3{page-break-after:avoid}}'
  ].join('');

  function htmlDocument(md, opts) {
    opts = opts || {};
    const title = opts.title || '报告';
    const foot = '<div class="doc-foot"><span>' + esc(opts.footLeft || '项目工作台 · 自动生成') + '</span>' +
      '<span>' + esc(opts.footRight || '') + '</span></div>';
    return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + esc(title) + '</title><style>' + CSS + '</style></head>' +
      '<body><div class="paper">' + toHtml(md) + foot + '</div></body></html>';
  }

  /* ---------- ZIP（存储方式，够用且没有第三方依赖） ---------- */
  let CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Int32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c;
      }
    }
    let crc = -1;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ -1) >>> 0;
  }

  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    return Uint8Array.from(Buffer.from(s, 'utf8'));      // 极老的运行时兜底
  }

  /* DOS 时间戳：ZIP 头里的时间字段（1980 起算） */
  function dosStamp(d) {
    const t = d || new Date();
    const time = ((t.getHours() & 31) << 11) | ((t.getMinutes() & 63) << 5) | ((t.getSeconds() / 2) & 31);
    const date = (((t.getFullYear() - 1980) & 127) << 9) | (((t.getMonth() + 1) & 15) << 5) | (t.getDate() & 31);
    return { time: time, date: date };
  }

  function zipStore(files, when) {
    const stamp = dosStamp(when);
    const chunks = [];
    const central = [];
    let offset = 0;
    files.forEach(f => {
      const name = utf8(f.name);
      const data = f.data;
      const crc = crc32(data);
      const size = data.length;

      const lh = new Uint8Array(30 + name.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);          // version needed
      lv.setUint16(6, 0x0800, true);      // bit 11：文件名按 UTF-8
      lv.setUint16(8, 0, true);           // 0 = 存储，不压缩
      lv.setUint16(10, stamp.time, true);
      lv.setUint16(12, stamp.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      lh.set(name, 30);
      chunks.push(lh, data);

      const ch = new Uint8Array(46 + name.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);          // version made by
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);          // extra
      cv.setUint16(32, 0, true);          // comment
      cv.setUint16(34, 0, true);          // disk
      cv.setUint16(36, 0, true);          // internal attrs
      cv.setUint32(38, 0, true);          // external attrs
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);

      offset += lh.length + size;
    });

    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const all = chunks.concat(central, [end]);
    const total = all.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    all.forEach(b => { out.set(b, at); at += b.length; });
    return out;
  }

  /* ---------- Word ---------- */
  const PAGE_W = 11906;                    // A4 纵向，单位 twip（1/20 pt）
  const PAGE_H = 16838;
  const MARGIN = 1134;                     // 页边距 2cm
  const CONTENT_W = PAGE_W - MARGIN * 2;

  function rFonts(mono) {
    return mono
      ? '<w:rFonts w:ascii="Consolas" w:eastAsia="微软雅黑" w:hAnsi="Consolas" w:cs="Consolas"/>'
      : '<w:rFonts w:ascii="Segoe UI" w:eastAsia="微软雅黑" w:hAnsi="Segoe UI" w:cs="Segoe UI"/>';
  }

  function run(text, o) {
    o = o || {};
    const sz = Math.round((o.size || 11) * 2);
    const props = [rFonts(o.mono)];
    if (o.bold) props.push('<w:b/><w:bCs/>');
    if (o.italic) props.push('<w:i/><w:iCs/>');
    if (o.color) props.push('<w:color w:val="' + o.color + '"/>');
    props.push('<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/>');
    return '<w:r><w:rPr>' + props.join('') + '</w:rPr>' +
      '<w:t xml:space="preserve">' + esc(text) + '</w:t></w:r>';
  }

  function inlineRuns(src, base) {
    const out = inlineTokens(src).map(tk => {
      if (tk.br) return '<w:r><w:br/></w:r>';
      const o = Object.assign({}, base || {});
      if (tk.bold) o.bold = true;
      if (tk.italic) o.italic = true;
      if (tk.code) { o.mono = true; o.color = o.color || '1F4E79'; }
      return run(tk.text, o);
    }).join('');
    return out || run('', base || {});
  }

  /* pPr 里各元素的顺序由 OOXML schema 定死，写反了 Word 会报「内容有问题」 */
  function para(runs, o) {
    o = o || {};
    const bits = [];
    if (o.style) bits.push('<w:pStyle w:val="' + o.style + '"/>');
    if (o.keepNext) bits.push('<w:keepNext/>');
    if (o.leftBar) bits.push('<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="3B63E8"/></w:pBdr>');
    else if (o.border) bits.push('<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="6" w:color="1B2537"/></w:pBdr>');
    if (o.shd) bits.push('<w:shd w:val="clear" w:color="auto" w:fill="' + o.shd + '"/>');
    bits.push('<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after == null ? 120 : o.after) +
      '" w:line="' + (o.line || 360) + '" w:lineRule="auto"/>');
    if (o.ind != null) bits.push('<w:ind w:left="' + o.ind + '"' + (o.hanging ? ' w:hanging="' + o.hanging + '"' : '') + '/>');
    if (o.align) bits.push('<w:jc w:val="' + o.align + '"/>');
    return '<w:p><w:pPr>' + bits.join('') + '</w:pPr>' + (runs || '') + '</w:p>';
  }

  const spacer = () => '<w:p><w:pPr><w:spacing w:after="0" w:line="200" w:lineRule="auto"/></w:pPr></w:p>';

  /* 列宽：先按「每列最长不可断词」估一个理想宽度（twip），再等比压回版心宽度。
   * 固定布局下 Word 严格照 tblGrid 走，所以必须按字符实测，不然 SN / IP 这种
   * 不能断的行内会被硬切成两截。 */
  function colWidths(needs, total) {
    const src = needs && needs.length ? needs : [1];
    const n = src.length;
    /* 下限跟着列数走：列一多，任何列都不可能真的占很宽 */
    const minW = Math.min(340, Math.max(24, Math.floor(total / n * 0.55)));
    const raw = src.map(x => Math.max(1, Number(x) || 1));
    const sum = raw.reduce((a, b) => a + b, 0) || 1;
    const out = raw.map(x => Math.round(x * total / sum));

    /* 太窄的列抬到下限，多占的宽度从最宽的列里扣回来，保证总和不变 */
    let over = 0;
    for (let k = 0; k < n; k++) if (out[k] < minW) { over += minW - out[k]; out[k] = minW; }
    while (over > 0) {
      let k = -1;
      let best = 0;
      for (let i = 0; i < n; i++) if (out[i] > best) { best = out[i]; k = i; }
      if (k < 0 || out[k] <= minW) break;
      const cut = Math.min(over, out[k] - minW);
      out[k] -= cut;
      over -= cut;
    }
    /* 取整余数：gridCol 之和必须严格等于 tblW，否则固定布局会算歪 */
    let diff = total - out.reduce((a, b) => a + b, 0);
    for (let i = 0; diff !== 0 && i < 20000; i++) {
      const k = i % n;
      if (diff > 0) { out[k] += 1; diff -= 1; }
      else if (out[k] > 1) { out[k] -= 1; diff += 1; }
    }
    return out;
  }

  /* 一段文字的排版宽度（twip）。浏览器里用 canvas 量真字宽（1px = 15twip），
   * Node 单测里退回「ASCII 0.6em / 中日韩 1em」的估算，两边都不依赖外部字体文件。 */
  let MEASURE_CTX = null;
  function measureTwips(s, size) {
    const pt = size || 9;
    if (typeof document !== 'undefined' && document.createElement) {
      try {
        if (!MEASURE_CTX) MEASURE_CTX = document.createElement('canvas').getContext('2d');
        if (MEASURE_CTX) {
          MEASURE_CTX.font = pt + 'pt "Microsoft YaHei","PingFang SC","Hiragino Sans GB",sans-serif';
          return MEASURE_CTX.measureText(String(s)).width * 15;
        }
      } catch (e) { /* 拿不到 canvas 就走估算 */ }
    }
    let w = 0;
    for (let i = 0; i < s.length; i++) w += s.charCodeAt(i) > 0x2E80 ? pt * 20 : pt * 12;
    return w;
  }

  /* 单元格里最长的一串「不会断行的字符」决定它至少要多宽 */
  function needTwips(text, size) {
    const s = String(text == null ? '' : text)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/[`*]/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    let max = 0;
    s.split(/[\s\n]+/).forEach(tk => { if (tk) max = Math.max(max, measureTwips(tk, size)); });
    return Math.min(max, 3200);              // 长句列封顶，别把整张表挤成一列
  }

  function tableXml(block) {
    const cols = block.head.length;
    /* 列多的时候字号收一档，不然 12 列的明细表每格只剩一两个字就换行 */
    const cellSize = cols > 9 ? 8 : 9;
    const pad = 240;                          // 左右单元格边距（2mm 内边距 + 边框）
    const need = new Array(cols).fill(0);
    const weigh = cells => cells.forEach((c, k) => {
      if (k < cols) need[k] = Math.max(need[k], needTwips(c, cellSize) + pad);
    });
    weigh(block.head);
    block.rows.forEach(weigh);

    const widths = colWidths(need, CONTENT_W);
    const grid = widths.map(w => '<w:gridCol w:w="' + w + '"/>').join('');

    const cell = (text, w, isHead) => {
      const body = String(text == null ? '' : text);
      const runs = inlineRuns(body, { size: cellSize, bold: !!isHead, color: isHead ? '3C4A61' : '' });
      return '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' +
        (isHead ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F4FA"/>' : '') +
        '<w:vAlign w:val="top"/></w:tcPr>' +
        para(runs, { after: 0, before: 0, line: 264 }) + '</w:tc>';
    };

    const headRow = '<w:tr><w:trPr><w:tblHeader/></w:trPr>' +
      block.head.map((c, k) => cell(c, widths[k], true)).join('') + '</w:tr>';
    const rows = block.rows.length
      ? block.rows.map(r => '<w:tr>' + r.map((c, k) => cell(c, widths[Math.min(k, cols - 1)], false)).join('') + '</w:tr>').join('')
      : '<w:tr>' + block.head.map((_, k) => cell('—', widths[k], false)).join('') + '</w:tr>';

    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map(side => '<w:' + side + ' w:val="single" w:sz="4" w:space="0" w:color="C9D2E0"/>').join('');

    return '<w:tbl><w:tblPr><w:tblW w:w="' + CONTENT_W + '" w:type="dxa"/>' +
      '<w:tblBorders>' + borders + '</w:tblBorders>' +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:top w:w="56" w:type="dxa"/><w:left w:w="85" w:type="dxa"/>' +
      '<w:bottom w:w="56" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar>' +
      '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>' +
      '</w:tblPr><w:tblGrid>' + grid + '</w:tblGrid>' + headRow + rows + '</w:tbl>' + spacer();
  }

  function bodyXml(blocks) {
    return blocks.map(b => {
      if (b.type === 'h') {
        const lv = Math.min(6, Math.max(1, b.level));
        if (lv === 1) {
          return para(inlineRuns(b.text, { size: 17, bold: true, color: '1B2537' }),
            { style: 'Heading1', align: 'center', before: 0, after: 200, line: 320, border: true });
        }
        if (lv === 2) {
          return para(inlineRuns(b.text, { size: 13.5, bold: true, color: '1F2A44' }),
            { style: 'Heading2', before: 300, after: 140, line: 320, leftBar: true, ind: 160, keepNext: true });
        }
        if (lv === 3) {
          return para(inlineRuns(b.text, { size: 11.5, bold: true, color: '3C4A61' }),
            { style: 'Heading3', before: 240, after: 110, line: 320, keepNext: true });
        }
        return para(inlineRuns(b.text, { size: 11, bold: true, color: '3C4A61' }), { before: 200, after: 90 });
      }
      if (b.type === 'p') return para(inlineRuns(b.text, { size: 11 }), { after: 120, line: 360 });
      if (b.type === 'quote') {
        return para(inlineRuns(b.text, { size: 9.5, color: '5B6779' }),
          { before: 0, after: 200, line: 320, leftBar: true, ind: 240 });
      }
      if (b.type === 'hr') return para('', { before: 120, after: 200, line: 240, border: true });
      if (b.type === 'code') {
        const lines = String(b.text).split('\n');
        const runs = lines.map((l, k) => run(l, { size: 9, mono: true, color: '3C4A61' }) +
          (k < lines.length - 1 ? '<w:r><w:br/></w:r>' : '')).join('');
        return para(runs, { after: 200, line: 280, ind: 200, shd: 'F7F9FC' });
      }
      if (b.type === 'ul' || b.type === 'ol') {
        return b.items.map((it, k) => {
          let mark = b.type === 'ol' ? (k + 1) + '. ' : '· ';
          if (it.checked !== null) mark = it.checked ? '☑ ' : '☐ ';
          return para(run(mark, { size: 11, color: '5B6779' }) + inlineRuns(it.text, { size: 11 }),
            { before: 0, after: 60, line: 320, ind: 420, hanging: 220 });
        }).join('');
      }
      if (b.type === 'table') return tableXml(b);
      return '';
    }).join('');
  }

  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

  function documentXml(blocks) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document ' + W_NS + '><w:body>' + bodyXml(blocks) +
      '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/>' +
      '<w:pgSz w:w="' + PAGE_W + '" w:h="' + PAGE_H + '"/>' +
      '<w:pgMar w:top="' + MARGIN + '" w:right="' + MARGIN + '" w:bottom="' + MARGIN + '" w:left="' + MARGIN +
      '" w:header="851" w:footer="850" w:gutter="0"/>' +
      '<w:cols w:space="425"/><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>' +
      '</w:body></w:document>';
  }

  /* 标题用真样式（Heading1/2/3）+ 直接格式兜底：
   * 有真样式，Word 的导航窗格和自动目录才认得出章节；万一对方模板覆盖了样式，
   * 段落上的直接格式仍然保证看起来是对的。 */
  const headingStyle = (id, name, lvl, size, color) =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120" w:line="320" w:lineRule="auto"/>' +
    '<w:outlineLvl w:val="' + lvl + '"/></w:pPr>' +
    '<w:rPr><w:b/><w:bCs/><w:color w:val="' + color + '"/>' +
    '<w:sz w:val="' + size * 2 + '"/><w:szCs w:val="' + size * 2 + '"/></w:rPr></w:style>';

  const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles ' + W_NS + '>' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' + rFonts(false) +
    '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    headingStyle('Heading1', 'heading 1', 0, 17, '1B2537') +
    headingStyle('Heading2', 'heading 2', 1, 13, '1F2A44') +
    headingStyle('Heading3', 'heading 3', 2, 11, '3C4A61') +
    '</w:styles>';

  /* 页脚「第 X 页」：PAGE 域，Word / WPS 打开后会自己算 */
  function footerXml() {
    const r = pr => '<w:r><w:rPr>' + rFonts(false) + pr + '<w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>';
    const gray = '<w:color w:val="8792A6"/>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr ' + W_NS + '><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>' +
      r(gray) + '<w:t xml:space="preserve">第 </w:t></w:r>' +
      r(gray) + '<w:fldChar w:fldCharType="begin"/></w:r>' +
      r(gray) + '<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
      r(gray) + '<w:fldChar w:fldCharType="separate"/></w:r>' +
      r(gray) + '<w:t>1</w:t></w:r>' +
      r(gray) + '<w:fldChar w:fldCharType="end"/></w:r>' +
      r(gray) + '<w:t xml:space="preserve"> 页</w:t></w:r>' +
      '</w:p></w:ftr>';
  }

  function contentTypesXml() {
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">';
    const def = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>';
    const over = [
      ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
      ['/word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
      ['/word/footer1.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml'],
      ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
      ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml']
    ].map(x => '<Override PartName="' + x[0] + '" ContentType="' + x[1] + '"/>').join('');
    return head + def + over + '</Types>';
  }

  const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>';

  const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    '</Relationships>';

  function coreXml(opts) {
    const when = new Date(opts && opts.when != null ? opts.when : Date.now()).toISOString().replace(/\.\d+Z$/, 'Z');
    const title = esc((opts && opts.title) || '报告');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + title + '</dc:title><dc:creator>项目工作台</dc:creator>' +
      '<cp:lastModifiedBy>项目工作台</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + when + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + when + '</dcterms:modified>' +
      '</cp:coreProperties>';
  }

  const APP_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    '<Application>项目工作台</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>' +
    '<Company></Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc>' +
    '<HyperlinksChanged>false</HyperlinksChanged><AppVersion>1.0</AppVersion></Properties>';

  /* Markdown → .docx 字节 */
  function docx(md, opts) {
    opts = opts || {};
    const blocks = parseBlocks(md);
    const files = [
      { name: '[Content_Types].xml', data: utf8(contentTypesXml()) },
      { name: '_rels/.rels', data: utf8(ROOT_RELS) },
      { name: 'docProps/core.xml', data: utf8(coreXml(opts)) },
      { name: 'docProps/app.xml', data: utf8(APP_XML) },
      { name: 'word/document.xml', data: utf8(documentXml(blocks)) },
      { name: 'word/styles.xml', data: utf8(STYLES_XML) },
      { name: 'word/footer1.xml', data: utf8(footerXml()) },
      { name: 'word/_rels/document.xml.rels', data: utf8(DOC_RELS) }
    ];
    return zipStore(files, opts.when != null ? new Date(opts.when) : new Date());
  }

  return {
    parseBlocks: parseBlocks, toHtml: toHtml, htmlDocument: htmlDocument,
    docx: docx, crc32: crc32, zipStore: zipStore, colWidths: colWidths,
    inlineTokens: inlineTokens, splitRow: splitRow, CSS: CSS,
    needTwips: needTwips, measureTwips: measureTwips
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = DocExport;
