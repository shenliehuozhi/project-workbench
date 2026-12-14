'use strict';
/* ============================================================================
 * md.js —— 问题 / 工单「处置类文本框」用的轻量 Markdown
 *
 *   1. MD.render(src)        源码 → 安全 HTML（不支持 HTML 透传，先转义再套语法）
 *   2. MD.enhance(root)      把 root 里所有 textarea[data-md] 升级成编辑器
 *                            （工具栏 + 编辑 / 预览切换 + 粘贴或拖入图片）
 *   3. MD.compressImage(f)   图片压成 dataURL（兼容旧调用；长边 ≤ 1400，JPEG）
 *
 *   图片不再以 base64 塞进 Markdown：
 *   - Web 服务模式：压缩后经 FileTransfer 写服务端原文件仓库（写后读回校验），
 *     Markdown 只留 ![图片](file:<fileId>)。
 *   - 本地 file:// 直开（没有服务）：退回独立 IndexedDB，Markdown 留 img:<id>。
 *   - 渲染时输出 <img data-mdfile> 或 <img data-mdimg>，由 MutationObserver 补 src；
 *   - 老的 ![](data:image/...;base64,...) 仍然照常显示，兼容历史内容。
 *   依赖：无。浏览器挂 window.MD，Node 里 module.exports 供单测直接 require。
 * ========================================================================== */
const MD = (function () {
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC_MAP[c]);
  const PH = '\u0000';                       // 行内代码占位符

  /* 链接只放行 http(s) / mailto / 站内相对路径；data: 只给图片用 */
  function safeHref(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    if (/^(javascript|vbscript|file):/i.test(s)) return '';
    if (/^data:/i.test(s)) return '';
    return s;
  }
  function safeImgSrc(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    if (/^(javascript|vbscript|file):/i.test(s)) return '';
    /* 老内容里的 base64 图片照常放行，保证历史数据还能看；新图片不会再用这种格式 */
    if (/^data:/i.test(s)) return /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(s) ? s : '';
    return s;
  }

  /* 浏览器原件按来源隔离，服务端迁移只读取，不删除这些历史图片。 */
  const IMG_DB_NAME = 'project_workbench_mdimgs';
  const IMG_STORE = 'files';
  const imgMem = {};                 // IndexedDB 不可用时的内存兜底（刷新会丢）
  const imgUrl = {};                 // id -> objectURL 缓存，避免每渲染一次就新建一个 URL
  let imgDbPromise = null;

  function imgDb() {
    if (imgDbPromise) return imgDbPromise;
    imgDbPromise = new Promise(resolve => {
      let settled = false;
      const done = v => { if (!settled) { settled = true; resolve(v); } };
      if (typeof indexedDB === 'undefined' || !indexedDB) return done(null);
      let req;
      try { req = indexedDB.open(IMG_DB_NAME, 1); } catch (e) { return done(null); }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(IMG_STORE)) d.createObjectStore(IMG_STORE);
      };
      req.onsuccess = () => done(req.result);
      req.onerror = () => done(null);
      req.onblocked = () => done(null);
      setTimeout(() => done(null), 2500);
    });
    return imgDbPromise;
  }
  function imgPut(id, blob) {
    if (!id || !blob) return Promise.resolve(false);
    return imgDb().then(db => {
      if (!db) { imgMem[id] = blob; return false; }
      return new Promise(resolve => {
        try {
          const tx = db.transaction(IMG_STORE, 'readwrite');
          tx.objectStore(IMG_STORE).put(blob, id);
          tx.oncomplete = () => { delete imgMem[id]; resolve(true); };
          tx.onerror = () => { imgMem[id] = blob; resolve(false); };
          tx.onabort = () => { imgMem[id] = blob; resolve(false); };
        } catch (e) { imgMem[id] = blob; resolve(false); }
      });
    });
  }
  function imgGet(id) {
    if (!id) return Promise.resolve(null);
    if (imgMem[id]) return Promise.resolve(imgMem[id]);
    return imgDb().then(db => {
      if (!db) return null;
      return new Promise(resolve => {
        try {
          const req = db.transaction(IMG_STORE, 'readonly').objectStore(IMG_STORE).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    });
  }
  async function imgDrop(id) {
    delete imgMem[id];
    if (imgUrl[id]) { URL.revokeObjectURL(imgUrl[id]); delete imgUrl[id]; }
    const db = await imgDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IMG_STORE, 'readwrite');
        tx.objectStore(IMG_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  function newImgId() {
    return 'mi' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }
  /* 渲染时同步取缓存 URL：已经 hydration 过的图不再闪一下空框 */
  function peekImgUrl(id) { return imgUrl[id] || ''; }

  /* ---------- 服务端文件模式 ----------
   * Web 服务下截图经 FileTransfer 写原文件仓库并读回校验，Markdown 只留 file:<fileId>；
   * file:// 直开没有服务，退回上面的 IndexedDB。 */
  function projectList() {
    try { if (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.projects)) return DATA.projects; } catch (e) {}
    try { if (typeof window !== 'undefined' && window.DATA && Array.isArray(window.DATA.projects)) return window.DATA.projects; } catch (e) {}
    return [];
  }
  function serverMode() {
    try {
      if (typeof DB !== 'undefined' && DB && typeof DB.mode === 'function') return DB.mode() === 'server';
      if (typeof window !== 'undefined' && window.DB && typeof window.DB.mode === 'function') return window.DB.mode() === 'server';
    } catch (e) {}
    return false;
  }
  /* 「截图存到项目」下拉的候选顺序：和工作台别处保持一致，按最近有活动倒序，
     最近在推进的项目排在最前面；拿不到排序函数时退回原顺序，不至于乱。 */
  function orderedProjects() {
    const list = projectList().slice();
    try {
      if (typeof sortProjectsByActivity === 'function') return sortProjectsByActivity(list);
    } catch (e) { /* 忽略，退回原序 */ }
    return list;
  }
  /* 编辑器里「截图存到项目」下拉的当前值 */
  function projectOf(ta) {
    let sel = null;
    try { if (ta && ta.closest) sel = ta.closest('.md-edit').querySelector('[data-md-proj]'); } catch (e) {}
    if (sel) {
      const name = sel.selectedOptions && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : '';
      return { id: sel.value || '', name: name || '' };
    }
    const hint = projectHint(ta);
    const p = projectList().filter(x => x.id === hint)[0];
    return { id: hint, name: p ? (p.name || p.code || '') : '' };
  }
  function projectHint(ta) {
    if (ta && ta.dataset && ta.dataset.mdProject) return ta.dataset.mdProject;
    try { if (typeof state !== 'undefined' && state && state.selectedProjectId) return state.selectedProjectId; } catch (e) {}
    const ps = projectList();
    return ps.length ? ps[0].id : '';
  }
  /* 文件名 = 当前时间 + 场景（工作安排 / 待办 / 问题…）+ 可选标题 + 内容项。
     场景与内容项由各 textarea 的 data-md-kind / data-md-title / data-md-field 提供。 */
  function imageLabelOf(ta) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const ts = String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate()) +
      '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    const ds = (ta && ta.dataset) || {};
    const kind = ds.mdKind || '记录';
    const title = ds.mdTitle || '';
    const field = ds.mdField || '截图';
    return [ts, kind, title.slice(0, 16), field].filter(Boolean).join('_');
  }
  async function uploadImageBlob(blob, pid, pname, label) {
    try {
      const file = new File([blob], label || '截图', { type: blob.type || 'image/jpeg' });
      const saved = await FileTransfer.put('img', newImgId(), file);
      return { ok: true, j: { id: saved.fileId, name: label || '截图', projectName: pname || '',
        folder: 'files/img', size: saved.size } };
    } catch (e) { return { ok: false, j: { error: e.message } }; }
  }

  /* ---------- 行内 ---------- */
  function inline(src) {
    const codes = [];
    let s = String(src == null ? '' : src);
    // 行内代码先摘出来，避免里面的 * _ [ ] 被当成语法
    s = s.replace(/`([^`\n]+)`/g, (m, code) => {
      codes.push('<code>' + escapeHtml(code) + '</code>');
      return PH + (codes.length - 1) + PH;
    });
    s = escapeHtml(s);
    // 图片：新格式 img:<id> 引用 IndexedDB 里的 blob；旧格式 dataURL / http / 相对路径照常显示。
    // URL 里允许一层括号，避免 javascript:alert(1) 被截断。alt 在前面的 escapeHtml 里已转义。
    s = s.replace(/!\[([^\]]*)\]\(([^()\s]*(?:\([^()]*\))?[^()\s]*)\)/g, (m, alt, src2) => {
      const u = String(src2 || '').trim();
      if (/^img:/i.test(u)) {
        const ref = /^img:([A-Za-z0-9_-]+)$/.exec(u);
        if (!ref) return alt || '';                         // 引用格式不合法，别当普通相对路径放行
        const id = ref[1];
        const cached = peekImgUrl(id);
        return '<img class="md-img" data-mdimg="' + id + '" alt="' + alt + '"' +
          (cached ? ' src="' + cached + '"' : '') + ' loading="lazy">';
      }
      if (/^file:/i.test(u)) {
        const ref = /^file:([a-f0-9]{16})$/i.exec(u);
        if (!ref) return alt || '';
        return '<img class="md-img" data-mdfile="' + ref[1] + '" alt="' + alt + '" loading="lazy">';
      }
      const safe = safeImgSrc(u);
      if (!safe) return alt || '';
      return '<img src="' + safe + '" alt="' + alt + '" loading="lazy">';
    });
    // 链接
    s = s.replace(/\[([^\]]+)\]\(([^()\s]*(?:\([^()]*\))?[^()\s]*)\)/g, (m, text, href) => {
      const u = safeHref(href);
      if (!u) return text;
      return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
    });
    // 裸链接（http/https）
    s = s.replace(/(^|[\s(（])(https?:\/\/[^\s<)）]+)/g, (m, lead, url) =>
      lead + '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    return s.replace(new RegExp(PH + '(\\d+)' + PH, 'g'), (m, i) => codes[+i] || '');
  }

  /* ---------- 块级 ---------- */
  const RE_FENCE = /^\s*```([\w+-]*)\s*$/;
  const RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
  const RE_HEAD = /^\s*(#{1,6})\s+(.*)$/;
  const RE_QUOTE = /^\s*>\s?/;
  const RE_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const RE_TABLE = /^\s*\|.*\|\s*$/;

  function isBlockStart(line) {
    return RE_FENCE.test(line) || RE_HR.test(line) || RE_HEAD.test(line) ||
      RE_QUOTE.test(line) || RE_ITEM.test(line) || RE_TABLE.test(line);
  }

  function splitCells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  }

  function parseTable(lines, start) {
    const aligns = splitCells(lines[start + 1]).map(c => {
      const l = c.startsWith(':'), r = c.endsWith(':');
      return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
    });
    const head = splitCells(lines[start]);
    let i = start + 2;
    const rows = [];
    while (i < lines.length && RE_TABLE.test(lines[i])) { rows.push(splitCells(lines[i])); i += 1; }
    return { head: head, aligns: aligns, rows: rows, next: i };
  }

  function tableBlock(lines, start, idx) {
    const t = parseTable(lines, start);
    const aligns = t.aligns, head = t.head, rows = t.rows;
    const th = head.map((c, k) => '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</th>').join('');
    const tb = rows.map(r => '<tr>' + head.map((_, k) =>
      '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(r[k] || '') + '</td>').join('') + '</tr>').join('');
    /* 外面多套一层定位壳：表格本身要横向滚动，编辑按钮得钉在壳的右上角，
       挂在滚动容器里会被一起滚走，列一多就看不见了 */
    return {
      html: '<div class="md-table-box" data-md-tbl="' + (idx || 0) + '">' +
        '<div class="md-table-wrap"><table><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div></div>',
      next: t.next
    };
  }

  function listBlock(lines, start) {
    const first = lines[start].match(RE_ITEM);
    const indent = first[1].length;
    const ordered = /\d/.test(first[2]);
    const items = [];
    let i = start;
    while (i < lines.length) {
      const m = lines[i].match(RE_ITEM);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) {                       // 缩进更深 → 子列表
        const sub = listBlock(lines, i);
        if (items.length) items[items.length - 1].sub += sub.html;
        i = sub.next;
        continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;            // 有序 / 无序混写就断开
      items.push({ text: m[3], sub: '' });
      i += 1;
      // 缩进的续行并进当前项
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !RE_ITEM.test(lines[i])) {
        items[items.length - 1].text += '\n' + lines[i].trim();
        i += 1;
      }
    }
    const tag = ordered ? 'ol' : 'ul';
    const html = '<' + tag + '>' + items.map(it => {
      const task = it.text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
      const body = task
        ? '<input type="checkbox" disabled' + (task[1] === ' ' ? '' : ' checked') + '> ' + inline(task[2])
        : inline(it.text);
      return '<li>' + body + (it.sub || '') + '</li>';
    }).join('') + '</' + tag + '>';
    return { html: html, next: i };
  }

  /* ============ 表格网格编辑 ============
   * 正文里的 Markdown 表格，列一多就得跟一长串竖线较劲，改一格要数半天下标。
   * 这里把整张表摊成一个网格：一格一个输入框，Tab / Enter 挪格，
   * 从 Excel 复制一片直接粘（自动补行补列），行列随手加减，对齐点一下。
   * 「保存」时把整块表格重新生成成 Markdown 写回正文里原来的位置。 */
  function tableBlocks(src) {
    const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      if (RE_TABLE.test(lines[i]) && i + 1 < lines.length && RE_TABLE.test(lines[i + 1]) && /-/.test(lines[i + 1])) {
        const t = parseTable(lines, i);
        out.push({ start: i, end: t.next, head: t.head, aligns: t.aligns, rows: t.rows });
        i = t.next;
      } else i += 1;
    }
    return out;
  }
  /* 光标落在哪张表里；不在任何表里返回 -1（工具栏那个按钮据此决定是「编辑」还是「新建」） */
  function tableAt(ta) {
    if (!ta) return -1;
    const pos = ta.selectionStart == null ? String(ta.value || '').length : ta.selectionStart;
    const line = String(ta.value || '').slice(0, pos).split('\n').length - 1;
    const blocks = tableBlocks(ta.value);
    for (let k = 0; k < blocks.length; k += 1) {
      if (line >= blocks[k].start && line < blocks[k].end) return k;
    }
    return -1;
  }
  /* 单元格里不能有竖线和换行，否则整张表会被拆坏：竖线换全角，换行压成空格 */
  function cellText(s) {
    return String(s == null ? '' : s).replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();
  }
  function tableToMd(grid, aligns) {
    const cols = grid[0] ? grid[0].length : 0;
    const lineOf = cells => '| ' + Array.from({ length: cols }, (_, k) => cellText(cells[k])) .join(' | ') + ' |';
    const sep = '| ' + Array.from({ length: cols }, (_, k) => {
      const a = aligns[k] || '';
      return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
    }).join(' | ') + ' |';
    return [lineOf(grid[0] || []), sep].concat(grid.slice(1).map(lineOf)).join('\n');
  }
  /* 写回正文：改已有的就替换那几行；新建就从光标所在行前面插进去，前后各留一个空行 */
  function writeTable(ta, info, text) {
    const v = String(ta.value || '');
    const lines = v.replace(/\r\n?/g, '\n').split('\n');
    const pos = ta.selectionStart == null ? v.length : ta.selectionStart;
    const startLine = info ? info.start : v.slice(0, pos).split('\n').length - 1;
    const endLine = info ? info.end : startLine;
    const pre = lines.slice(0, startLine);
    const post = lines.slice(endLine);
    const block = text.split('\n');
    if (!info) {
      if (pre.length && pre[pre.length - 1].trim()) pre.push('');
      block.push('');
    }
    const next = pre.concat(block, post).join('\n');
    const caret = pre.concat(block).join('\n').length;
    setRange(ta, next, caret, caret);
  }

  /* ---------- 新建表格：从剪贴板 / 表头快速起一张 ----------
   * 正文里直接粘 Excel（Tab 分列）时先认一认，是表格就转成 Markdown；
   * 不是就放行走浏览器默认粘贴。新建面板复用同一套解析，两边结果一致。 */
  function clipGrid(text) {
    const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!raw.trim()) return null;
    const lines = raw.split('\n');
    const useTab = lines.some(l => l.indexOf('\t') >= 0);
    const rows = lines.map(l => l.split(useTab ? '\t' : ',').map(s => s.replace(/\u00a0/g, ' ').trim()));
    const cols = rows.reduce((n, r) => Math.max(n, r.length), 1);
    if (!cols) return null;
    return rows.map(r => {
      const out = r.slice();
      while (out.length < cols) out.push('');
      return out;
    });
  }
  /* ---------- 选中内容转表格：列表 / CSV / JSON ----------
   * 粘贴解决「从 Excel 拿一块」，这里解决「正文里已经有一段结构化文字」：
   * 选中几行列表、CSV 或 JSON 对象数组，点工具栏一键换成表格。
   * 纯解析不碰 DOM，既能单测，也能让确认面板预览和最终写入用同一份结果。 */
  function splitDelim(line, sep) {
    const out = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (c === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; }
        else quoted = !quoted;
      } else if (c === sep && !quoted) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function cellValue(v) {
    if (v == null) return '';
    if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
    return String(v);
  }
  function selectionGrid(text) {
    const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    if (!raw.trim() || tableBlocks(raw).length) return null;  // 空、已经是表格都不转
    const lines = raw.split('\n').filter(l => l.trim());
    /* JSON：对象数组最好用（字段名天然是表头），其次二维数组；常写在一行，先试 */
    try {
      const j = JSON.parse(raw);
      if (Array.isArray(j) && j.length) {
        if (j.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
          const keys = [];
          j.forEach(o => Object.keys(o).forEach(k => { if (keys.indexOf(k) < 0) keys.push(k); }));
          const grid = [keys.slice()].concat(j.map(o => keys.map(k => cellValue(o[k]))));
          return { grid: grid, kind: 'JSON', hasHead: true };
        }
        if (j.every(x => Array.isArray(x))) {
          const cols = j.reduce((n, r) => Math.max(n, r.length), 0);
          if (cols >= 2) {
            const grid = j.map(r => {
              const out = r.map(cellValue);
              while (out.length < cols) out.push('');
              return out.slice(0, cols);
            });
            return { grid: grid, kind: 'JSON', hasHead: true };
          }
        }
      }
    } catch (e) { /* 不是 JSON，往下试 */ }
    if (lines.length < 2) return null;
    /* Markdown 列表：去掉项目符号 / 复选框，一项一行；项里带 Tab 或竖线就拆列 */
    const items = [];
    let allList = true;
    lines.forEach(l => {
      const m = l.match(RE_ITEM);
      if (!m) { allList = false; return; }
      items.push(m[3].replace(/^\[[ xX]\]\s*/, ''));
    });
    if (allList && items.length >= 2) {
      const grid = items.map(t => {
        if (t.indexOf('\t') >= 0) return t.split('\t').map(x => x.trim());
        if (/\s\|\s/.test(t)) return t.split(/\s\|\s/).map(x => x.trim());
        return [t.trim()];
      });
      return { grid: grid, kind: '列表', hasHead: false };
    }
    /* TSV / CSV：Tab 优先；逗号要每行同样列数才认，免得把普通句子切碎 */
    const tabLines = lines.filter(l => l.indexOf('\t') >= 0).length;
    const sep = tabLines >= 2 ? '\t' : ',';
    const g = lines.map(l => splitDelim(l, sep));
    const cols = g.reduce((n, r) => Math.max(n, r.length), 0);
    const even = g.every(r => r.length === cols || r.length === cols - 1);
    if (cols >= 2 && even) {
      const grid = g.map(r => {
        const out = r.slice();
        while (out.length < cols) out.push('');
        return out.slice(0, cols);
      });
      return { grid: grid, kind: sep === '\t' ? 'Excel' : 'CSV', hasHead: true };
    }
    return null;
  }
  /* 自动转表只认「至少两行 + 至少两行带 Tab + 至少两列」。
     单行、普通多行文字、已经是 Markdown 表格的内容都不碰。 */
  function looksLikeClipTable(text) {
    const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!raw || tableBlocks(raw).length) return false;
    const lines = raw.split('\n');
    if (lines.length < 2) return false;
    let tabLines = 0, cols = 1;
    lines.forEach(l => {
      if (l.indexOf('\t') >= 0) tabLines += 1;
      cols = Math.max(cols, l.split('\t').length);
    });
    return tabLines >= 2 && cols >= 2;
  }
  /* 插到光标处，前后各留空行；execCommand 能保留 Ctrl+Z 的撤销栈 */
  function insertPlain(ta, text) {
    if (!ta) return;
    ta.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (ok) return;
    const v = String(ta.value || '');
    const s = ta.selectionStart == null ? v.length : ta.selectionStart;
    const e = ta.selectionEnd == null ? s : ta.selectionEnd;
    setRange(ta, v.slice(0, s) + text + v.slice(e), s + text.length, s + text.length);
  }
  function insertTableMd(ta, md) {
    const v = String(ta.value || '');
    const s = ta.selectionStart == null ? v.length : ta.selectionStart;
    const e = ta.selectionEnd == null ? s : ta.selectionEnd;
    const before = v.slice(0, s), after = v.slice(e);
    let lead = '';
    if (before && !/\n$/.test(before)) lead = '\n\n';
    else if (before && !/\n\n$/.test(before)) lead = '\n';
    let tail = '';
    if (after && !/^\n/.test(after)) tail = '\n\n';
    else if (after && !/^\n\n/.test(after)) tail = '\n';
    insertPlain(ta, lead + md + tail);
    const wrap = ta.closest && ta.closest('.md-edit');
    if (wrap && wrap.classList.contains('is-preview')) setMode(ta, true);   // 预览态插入后立刻能看到表
  }
  /* 选中转表格：把选区整段换掉，前后同样各留一个空行。
     execCommand 保留撤销栈，Ctrl+Z 能一次退回原文。 */
  function replaceSelectionWithTable(ta, s, e, md) {
    const v = String(ta.value || '');
    const before = v.slice(0, s), after = v.slice(e);
    let lead = '';
    if (before && !/\n$/.test(before)) lead = '\n\n';
    else if (before && !/\n\n$/.test(before)) lead = '\n';
    let tail = '';
    if (after && !/^\n/.test(after)) tail = '\n\n';
    else if (after && !/^\n\n/.test(after)) tail = '\n';
    ta.focus();
    try { ta.setSelectionRange(s, e); } catch (err) { /* ignore */ }
    insertPlain(ta, lead + md + tail);
    const wrap = ta.closest && ta.closest('.md-edit');
    if (wrap && wrap.classList.contains('is-preview')) setMode(ta, true);
  }

  let tblLayer = null;
  function closeTableEditor() {
    if (!tblLayer) return;
    document.removeEventListener('keydown', tblEsc, true);
    tblLayer.remove();
    tblLayer = null;
  }
  /* Esc 先关表格编辑器，别让它冒到弹窗那边把整个表单关掉（弹窗自己是 document 冒泡监听） */
  function tblEsc(e) {
    if (!tblLayer || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closeTableEditor();
  }

  function openTableEditor(ta, index) {
    if (typeof document === 'undefined' || !ta) return;
    closeTableEditor();
    const blocks = tableBlocks(ta.value);
    const exists = Number.isInteger(index) && index >= 0 && index < blocks.length;
    const info = exists ? blocks[index] : null;
    const cols0 = exists ? Math.max(1, info.head.length) : 3;
    const pad = arr => Array.from({ length: cols0 }, (_, k) => String((arr || [])[k] == null ? '' : arr[k]));
    const grid = exists
      ? [pad(info.head)].concat(info.rows.map(pad))
      : [['列 1', '列 2', '列 3'], ['', '', '']];
    const st = { grid: grid, aligns: exists ? info.aligns.slice() : [], cur: { r: grid.length > 1 ? 1 : 0, c: 0 } };

    const layer = document.createElement('div');
    layer.className = 'md-tbl-layer';
    layer.innerHTML =
      '<div class="md-tbl-panel" role="dialog" aria-label="编辑表格">' +
        '<div class="md-tbl-head"><b>编辑表格</b><span class="md-tbl-dim" data-tbl-dim></span>' +
          '<button type="button" class="md-tbl-x" data-tbl-act="cancel" title="取消（Esc）">' + ICONS.close + '</button></div>' +
        '<div class="md-tbl-tools">' +
          '<span class="md-tbl-grp"><button type="button" data-tbl-act="row-down">下方插行</button>' +
            '<button type="button" data-tbl-act="row-up">上方插行</button>' +
            '<button type="button" data-tbl-act="row-del">删本行</button></span>' +
          '<span class="md-tbl-grp"><button type="button" data-tbl-act="col-right">右侧插列</button>' +
            '<button type="button" data-tbl-act="col-left">左侧插列</button>' +
            '<button type="button" data-tbl-act="col-del">删本列</button></span>' +
          '<span class="md-tbl-grp md-tbl-align">对齐' +
            '<button type="button" data-tbl-act="align" data-al="" title="不特殊对齐">—</button>' +
            '<button type="button" data-tbl-act="align" data-al="left" title="左对齐">左</button>' +
            '<button type="button" data-tbl-act="align" data-al="center" title="居中">中</button>' +
            '<button type="button" data-tbl-act="align" data-al="right" title="右对齐">右</button></span>' +
        '</div>' +
        '<div class="md-tbl-scroll"><table class="md-tbl-grid"><thead></thead><tbody></tbody></table></div>' +
        '<div class="md-tbl-foot"><span class="md-tbl-tip">Tab / Enter 换格 · 从 Excel 复制一片直接粘进来</span>' +
          '<button type="button" class="btn btn-ghost" data-tbl-act="cancel">取消</button>' +
          '<button type="button" class="btn btn-primary" data-tbl-act="save">保存到正文</button></div>' +
      '</div>';
    document.body.appendChild(layer);
    tblLayer = layer;

    const thead = layer.querySelector('thead'), tbody = layer.querySelector('tbody');
    const dim = layer.querySelector('[data-tbl-dim]');
    const cellOf = (r, c) => layer.querySelector('input[data-tbl-r="' + r + '"][data-tbl-c="' + c + '"]');

    function renderGrid() {
      const cols = st.grid[0] ? st.grid[0].length : 0;
      let h = '<tr><th class="md-tbl-rn">#</th>';
      for (let c = 0; c < cols; c += 1) {
        h += '<th' + (st.aligns[c] ? ' style="text-align:' + st.aligns[c] + '"' : '') + '>' +
          '<input data-tbl-r="0" data-tbl-c="' + c + '" value="' + escapeHtml(st.grid[0][c]) +
          '" placeholder="列 ' + (c + 1) + '"></th>';
      }
      thead.innerHTML = h + '</tr>';
      let b = '';
      for (let r = 1; r < st.grid.length; r += 1) {
        b += '<tr><th class="md-tbl-rn">' + r + '</th>';
        for (let c = 0; c < cols; c += 1) {
          b += '<td><input data-tbl-r="' + r + '" data-tbl-c="' + c + '" value="' + escapeHtml(st.grid[r][c]) + '"></td>';
        }
        b += '</tr>';
      }
      tbody.innerHTML = b;
      dim.textContent = cols + ' 列 × ' + st.grid.length + ' 行（首行当表头）';
    }
    function focusCell(r, c) {
      const cols = st.grid[0].length;
      st.cur = { r: Math.max(0, Math.min(r, st.grid.length - 1)), c: Math.max(0, Math.min(c, cols - 1)) };
      const inp = cellOf(st.cur.r, st.cur.c);
      if (inp) { inp.focus(); inp.select(); }
    }
    function setCols(n) {
      st.grid.forEach(row => {
        while (row.length < n) row.push('');
        if (row.length > n) row.length = n;
      });
    }
    function blankRow() { return new Array(st.grid[0].length).fill(''); }
    /* 粘一片：按 Tab 切列、按行切行，从落点往右下铺，不够就自动补行补列 */
    function fillBlock(r0, c0, block) {
      const need = c0 + Math.max.apply(null, block.map(r => r.length));
      if (need > st.grid[0].length) setCols(need);
      while (st.grid.length < r0 + block.length) st.grid.push(blankRow());
      block.forEach((row, i) => row.forEach((cell, j) => {
        if (st.grid[r0 + i] && st.grid[r0 + i][c0 + j] != null) st.grid[r0 + i][c0 + j] = String(cell).trim();
      }));
      renderGrid();
      focusCell(r0, c0);
    }

    renderGrid();
    focusCell(st.cur.r, st.cur.c);
    document.addEventListener('keydown', tblEsc, true);

    layer.addEventListener('input', e => {
      const inp = e.target.closest && e.target.closest('input[data-tbl-r]');
      if (!inp) return;
      st.grid[+inp.dataset.tblR][+inp.dataset.tblC] = inp.value;
    });
    layer.addEventListener('focusin', e => {
      const inp = e.target.closest && e.target.closest('input[data-tbl-r]');
      if (inp) st.cur = { r: +inp.dataset.tblR, c: +inp.dataset.tblC };
    });
    layer.addEventListener('keydown', e => {
      const inp = e.target.closest && e.target.closest('input[data-tbl-r]');
      if (!inp) return;
      const r = +inp.dataset.tblR, c = +inp.dataset.tblC;
      const cols = st.grid[0].length;
      const key = e.key;
      if (key === 'Enter') {                       // 回车往下走，最后一行就再长一行
        e.preventDefault();
        if (r + 1 >= st.grid.length) { st.grid.push(blankRow()); renderGrid(); }
        focusCell(r + 1, c);
        return;
      }
      if (key === 'Tab') {                         // Tab 往右走，行末折到下一行行首
        if (e.shiftKey) {
          e.preventDefault();
          if (c > 0) focusCell(r, c - 1);
          else if (r > 0) focusCell(r - 1, cols - 1);
          return;
        }
        e.preventDefault();
        if (c + 1 < cols) focusCell(r, c + 1);
        else if (r + 1 < st.grid.length) focusCell(r + 1, 0);
        else { st.grid.push(blankRow()); renderGrid(); focusCell(r + 1, 0); }
        return;
      }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        focusCell(r + (key === 'ArrowDown' ? 1 : -1), c);
      }
    });
    layer.addEventListener('paste', e => {
      const inp = e.target.closest && e.target.closest('input[data-tbl-r]');
      if (!inp) return;
      const txt = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      if (!/[\t\n]/.test(txt)) return;             // 普通单格粘贴交给浏览器
      e.preventDefault();
      const block = txt.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(l => l.split('\t'));
      fillBlock(+inp.dataset.tblR, +inp.dataset.tblC, block);
    });
    layer.addEventListener('mousedown', e => {
      if (e.target === layer) { e.preventDefault(); closeTableEditor(); }
    });
    layer.addEventListener('click', e => {
      const btn = e.target.closest('[data-tbl-act]');
      if (!btn) return;
      const what = btn.dataset.tblAct;
      const cols = st.grid[0].length;
      if (what === 'cancel') { closeTableEditor(); return; }
      if (what === 'save') {
        const text = tableToMd(st.grid, st.aligns);
        const wrap = ta.closest && ta.closest('.md-edit');
        const wasPreview = !!(wrap && wrap.classList.contains('is-preview'));
        closeTableEditor();
        writeTable(ta, info, text);
        if (wasPreview) setMode(ta, true);          // 预览态保存后立刻看到新表格
        return;
      }
      if (what === 'align') { st.aligns[st.cur.c] = btn.dataset.al || ''; renderGrid(); focusCell(st.cur.r, st.cur.c); return; }
      if (what === 'row-down') { st.grid.splice(st.cur.r + 1, 0, blankRow()); }
      else if (what === 'row-up') { st.grid.splice(Math.max(1, st.cur.r), 0, blankRow()); }
      else if (what === 'row-del') {
        if (st.grid.length <= 2) { st.cur = st.cur; return; }   // 只留表头 + 至少一行
        st.grid.splice(Math.max(1, st.cur.r), 1);
      } else if (what === 'col-right') {
        st.grid.forEach(row => row.splice(st.cur.c + 1, 0, ''));
        st.aligns.splice(st.cur.c + 1, 0, '');
      } else if (what === 'col-left') {
        st.grid.forEach(row => row.splice(st.cur.c, 0, ''));
        st.aligns.splice(st.cur.c, 0, '');
      } else if (what === 'col-del') {
        if (cols <= 1) return;
        st.grid.forEach(row => row.splice(st.cur.c, 1));
        st.aligns.splice(st.cur.c, 1);
      }
      renderGrid();
      focusCell(st.cur.r, what === 'col-del' ? Math.min(st.cur.c, st.grid[0].length - 1) : st.cur.c);
    });
  }

  function previewTable(grid, maxRows) {
    if (!grid || !grid.length) return '<div class="md-tbl-new-empty">粘贴后在这里预览</div>';
    const data = grid.slice(1);
    const body = data.slice(0, maxRows).map(r =>
      '<tr>' + r.map(c => '<td>' + escapeHtml(c) + '</td>').join('') + '</tr>').join('');
    const more = data.length > maxRows
      ? '<div class="md-tbl-new-more">还有 ' + (data.length - maxRows) + ' 行…</div>' : '';
    return '<table><thead><tr>' + grid[0].map(c => '<th>' + escapeHtml(c) + '</th>').join('') +
      '</tr></thead><tbody>' + body + '</tbody></table>' + more;
  }

  /* ---------- 新建面板：先定结构，再一次插入 ----------
   * 以前点工具栏直接给一张 3×2 空表，表头固定是「列 1 / 列 2 / 列 3」；
   * 现在先问一句：从 Excel 粘贴，还是自己定表头和行数。
   * 确认后直接写回正文，不再强迫先进网格；插完仍可点表格右上角继续微调。 */
  function openTableCreate(ta) {
    if (typeof document === 'undefined' || !ta) return;
    closeTableEditor();
    const v = String(ta.value || '');
    const caret = {
      s: ta.selectionStart == null ? v.length : ta.selectionStart,
      e: ta.selectionEnd == null ? (ta.selectionStart == null ? v.length : ta.selectionStart) : ta.selectionEnd
    };

    const layer = document.createElement('div');
    layer.className = 'md-tbl-layer md-tbl-new-layer';
    layer.innerHTML =
      '<div class="md-tbl-panel md-tbl-new" role="dialog" aria-label="添加表格">' +
        '<div class="md-tbl-head"><b>添加表格</b><span class="md-tbl-dim" data-new-dim></span>' +
          '<button type="button" class="md-tbl-x" data-new-act="cancel" title="取消（Esc）">' + ICONS.close + '</button></div>' +
        '<div class="md-tbl-new-tabs">' +
          '<button type="button" class="is-on" data-new-tab="blank">空白表格</button>' +
          '<button type="button" data-new-tab="paste">粘贴数据</button>' +
        '</div>' +
        '<div class="md-tbl-new-body">' +
          '<div data-new-pane="blank">' +
            '<div class="md-tbl-new-fields">' +
              '<label class="md-tbl-new-field"><span>表头</span>' +
                '<input type="text" data-new-head placeholder="项目, 负责人, 截止日期, 状态"></label>' +
              '<label class="md-tbl-new-field md-tbl-new-num"><span>数据行数</span>' +
                '<input type="number" min="1" max="200" step="1" value="3" data-new-rows></label>' +
            '</div>' +
            '<div class="md-tbl-new-hint">表头用逗号或 Tab 分隔；留空就用「列 1 / 列 2 / 列 3」</div>' +
            '<div class="md-tbl-new-preview" data-new-preview-blank></div>' +
          '</div>' +
          '<div data-new-pane="paste" hidden>' +
            '<textarea class="md-tbl-new-paste" data-new-paste ' +
              'placeholder="从 Excel / WPS 复制一块区域，点这里后按 Ctrl+V"></textarea>' +
            '<div class="md-tbl-new-preview" data-new-preview-paste></div>' +
          '</div>' +
        '</div>' +
        '<div class="md-tbl-foot"><span class="md-tbl-tip" data-new-tip>确认后插入到光标位置</span>' +
          '<button type="button" class="btn btn-ghost" data-new-act="cancel">取消</button>' +
          '<button type="button" class="btn btn-primary" data-new-act="insert">插入表格</button></div>' +
      '</div>';
    document.body.appendChild(layer);
    tblLayer = layer;
    document.addEventListener('keydown', tblEsc, true);

    const el = sel => layer.querySelector(sel);
    const headEl = el('[data-new-head]'), rowsEl = el('[data-new-rows]');
    const pasteEl = el('[data-new-paste]'), dimEl = el('[data-new-dim]');
    const tipEl = el('[data-new-tip]'), insertBtn = el('[data-new-act="insert"]');
    const pvBlank = el('[data-new-preview-blank]'), pvPaste = el('[data-new-preview-paste]');
    const panes = { blank: el('[data-new-pane="blank"]'), paste: el('[data-new-pane="paste"]') };
    let mode = 'blank';

    function blankGridNow() {
      const parsed = clipGrid(headEl.value);
      const head = parsed && parsed[0] && parsed[0].length ? parsed[0] : ['列 1', '列 2', '列 3'];
      const n = Math.max(1, Math.min(200, parseInt(rowsEl.value, 10) || 3));
      const grid = [head.slice()];
      for (let i = 0; i < n; i += 1) grid.push(new Array(head.length).fill(''));
      return grid;
    }
    function refresh() {
      tipEl.classList.remove('is-bad');
      if (mode === 'paste') {
        const g = clipGrid(pasteEl.value);
        pvPaste.innerHTML = previewTable(g, 6);
        dimEl.textContent = g ? g[0].length + ' 列 × ' + Math.max(0, g.length - 1) + ' 数据行（首行作表头）' : '等待粘贴';
        insertBtn.disabled = !g;
      } else {
        const g = blankGridNow();
        pvBlank.innerHTML = previewTable(g, 8);
        dimEl.textContent = g[0].length + ' 列 × ' + (g.length - 1) + ' 数据行';
        insertBtn.disabled = false;
      }
    }
    function setMode(next) {
      mode = next === 'paste' ? 'paste' : 'blank';
      layer.querySelectorAll('[data-new-tab]').forEach(b =>
        b.classList.toggle('is-on', b.getAttribute('data-new-tab') === mode));
      panes.blank.hidden = mode !== 'blank';
      panes.paste.hidden = mode !== 'paste';
      refresh();
      setTimeout(() => { (mode === 'paste' ? pasteEl : headEl).focus(); }, 30);
    }

    layer.addEventListener('click', e => {
      const tab = e.target.closest && e.target.closest('[data-new-tab]');
      if (tab) { setMode(tab.getAttribute('data-new-tab')); return; }
      const act = e.target.closest && e.target.closest('[data-new-act]');
      if (!act) return;
      const what = act.getAttribute('data-new-act');
      if (what === 'cancel') { closeTableEditor(); return; }
      if (what !== 'insert') return;
      const grid = mode === 'paste' ? clipGrid(pasteEl.value) : blankGridNow();
      if (!grid || !grid[0] || !grid[0].length) {
        tipEl.textContent = '先粘贴一块数据，或填写表头';
        tipEl.classList.add('is-bad');
        return;
      }
      const text = tableToMd(grid, []);
      closeTableEditor();
      ta.focus();
      try { ta.setSelectionRange(caret.s, caret.e); } catch (err) { /* ignore */ }
      insertTableMd(ta, text);
      if (typeof toast === 'function') {
        toast('已插入表格：' + grid[0].length + ' 列 × ' + Math.max(0, grid.length - 1) + ' 数据行');
      }
    });
    layer.addEventListener('input', e => {
      if (e.target === headEl || e.target === rowsEl || e.target === pasteEl) refresh();
    });
    layer.addEventListener('mousedown', e => {
      if (e.target === layer) { e.preventDefault(); closeTableEditor(); }
    });

    refresh();
    setTimeout(() => headEl.focus(), 30);
  }
  /* ---------- 选中内容转表格：确认面板 ----------
   * 选中文字 → 工具栏「转表格」→ 认出列表 / CSV / JSON 后给个预览，
   * 表头可改、首行作表头可切；确认后整段替换，不是往光标后面追加。 */
  function openTableConvert(ta, s, e, parsed, info) {
    if (typeof document === 'undefined' || !ta) return;
    closeTableEditor();
    const layer = document.createElement('div');
    layer.className = 'md-tbl-layer md-tbl-new-layer';
    layer.innerHTML =
      '<div class="md-tbl-panel md-tbl-new md-tbl-convert" role="dialog" aria-label="选中内容转成表格">' +
        '<div class="md-tbl-head"><b>转成表格</b><span class="md-tbl-dim" data-conv-dim></span>' +
          '<button type="button" class="md-tbl-x" data-conv-act="cancel" title="取消（Esc）">' + ICONS.close + '</button></div>' +
        '<div class="md-tbl-new-body">' +
          '<div class="md-tbl-new-fields">' +
            '<label class="md-tbl-new-field"><span>表头（可改）</span>' +
              '<input type="text" data-conv-head></label>' +
            '<label class="md-tbl-new-check"><input type="checkbox" data-conv-usehead> 首行作表头</label>' +
          '</div>' +
          '<div class="md-tbl-new-hint">识别为 <b data-conv-kind></b> · 确认后替换选中的那段文字；Ctrl+Z 可撤销</div>' +
          '<div class="md-tbl-new-preview" data-conv-preview></div>' +
        '</div>' +
        '<div class="md-tbl-foot"><span class="md-tbl-tip" data-conv-tip>表头用逗号或 Tab 分隔</span>' +
          '<button type="button" class="btn btn-ghost" data-conv-act="cancel">取消</button>' +
          '<button type="button" class="btn btn-primary" data-conv-act="insert">替换成表格</button></div>' +
      '</div>';
    document.body.appendChild(layer);
    tblLayer = layer;
    document.addEventListener('keydown', tblEsc, true);

    const el = sel => layer.querySelector(sel);
    const headEl = el('[data-conv-head]'), useEl = el('[data-conv-usehead]');
    const dimEl = el('[data-conv-dim]'), kindEl = el('[data-conv-kind]');
    const pv = el('[data-conv-preview]'), tipEl = el('[data-conv-tip]');
    const src = parsed.grid, cols = src[0] ? src[0].length : 0;
    const headFromRow = row => (row || []).map(cellText).join(', ');
    const genHead = () => Array.from({ length: cols }, (_, k) => '列 ' + (k + 1)).join(', ');
    kindEl.textContent = parsed.kind;
    useEl.checked = !!parsed.hasHead;
    headEl.value = parsed.hasHead ? headFromRow(src[0]) : genHead();

    function gridNow() {
      const head = clipGrid(headEl.value);
      const h = head && head[0] ? head[0].slice() : [];
      while (h.length < cols) h.push('');
      const data = useEl.checked ? src.slice(1) : src;
      return [h.slice(0, cols)].concat(data);
    }
    function refresh() {
      const g = gridNow();
      pv.innerHTML = previewTable(g, 8);
      dimEl.textContent = cols + ' 列 × ' + (useEl.checked ? Math.max(0, src.length - 1) : src.length) + ' 数据行';
    }
    layer.addEventListener('input', e => { if (e.target === headEl) refresh(); });
    layer.addEventListener('change', e => {
      if (e.target === useEl) { headEl.value = useEl.checked ? headFromRow(src[0]) : genHead(); refresh(); }
    });
    layer.addEventListener('click', evt => {
      const act = evt.target.closest && evt.target.closest('[data-conv-act]');
      if (!act) return;
      if (act.getAttribute('data-conv-act') === 'cancel') { closeTableEditor(); return; }
      const grid = gridNow();
      if (!grid[0] || !grid[0].some(c => String(c).trim())) {
        tipEl.textContent = '表头不能全空';
        tipEl.classList.add('is-bad');
        return;
      }
      const text = tableToMd(grid, []);
      closeTableEditor();
      replaceSelectionWithTable(ta, s, e, text);
      if (typeof toast === 'function') {
        toast('已换成表格：' + cols + ' 列 × ' + (grid.length - 1) + ' 数据行（Ctrl+Z 可撤销）');
      }
    });
    layer.addEventListener('mousedown', e => {
      if (e.target === layer) { e.preventDefault(); closeTableEditor(); }
    });
    refresh();
    setTimeout(() => headEl.focus(), 30);
  }

  /* 预览里每张表右上角挂一个「编辑表格」：不点就跟普通表格一样。
     引用块里的表格不给按钮 —— 它的正文带着「> 」前缀，按序号回不到源码那一段。 */
  function decorateTables(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-md-tbl]').forEach(box => {
      if (box.querySelector('[data-md-tbl-edit]')) return;
      if (box.closest && box.closest('blockquote, li')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'md-tbl-edit';
      b.setAttribute('data-md-tbl-edit', box.getAttribute('data-md-tbl') || '0');
      b.title = '用网格编辑这张表格';
      b.innerHTML = ICONS.table + '编辑表格';
      box.classList.add('has-tbl-edit');       // 顶上让出 20px 窄带，按钮不压表头
      box.appendChild(b);
    });
  }

  function render(src) {
    const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0, tblN = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i += 1; continue; }

      const fence = line.match(RE_FENCE);
      if (fence) {
        const lang = fence[1] || '';
        const buf = [];
        i += 1;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i]); i += 1; }
        i += 1;                                          // 跳过结束围栏
        out.push('<pre class="md-pre"' + (lang ? ' data-lang="' + escapeHtml(lang) + '"' : '') +
          '><code>' + escapeHtml(buf.join('\n')) + '</code></pre>');
        continue;
      }

      if (RE_HR.test(line)) { out.push('<hr>'); i += 1; continue; }

      const head = line.match(RE_HEAD);
      if (head) {
        const lv = head[1].length;
        out.push('<h' + lv + '>' + inline(head[2].trim()) + '</h' + lv + '>');
        i += 1;
        continue;
      }

      if (RE_QUOTE.test(line)) {
        const buf = [];
        while (i < lines.length && RE_QUOTE.test(lines[i])) { buf.push(lines[i].replace(RE_QUOTE, '')); i += 1; }
        out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
        continue;
      }

      if (RE_TABLE.test(line) && i + 1 < lines.length && RE_TABLE.test(lines[i + 1]) && /-/.test(lines[i + 1])) {
        const tbl = tableBlock(lines, i, tblN++);
        out.push(tbl.html);
        i = tbl.next;
        continue;
      }

      if (RE_ITEM.test(line)) {
        const lst = listBlock(lines, i);
        out.push(lst.html);
        i = lst.next;
        continue;
      }

      // 段落：连续非空、非块起始的行
      const buf = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && (buf.length === 0 || !isBlockStart(lines[i]))) {
        buf.push(lines[i].trim());
        i += 1;
      }
      out.push('<p>' + inline(buf.join('\n')).replace(/\n/g, '<br>') + '</p>');
    }
    return out.join('\n');
  }

  /* 富文本容器：给已有 nl()（纯文本 + 换行）的地方用，仍保留原来的换行感 */
  function toHtml(src) {
    const raw = String(src == null ? '' : src);
    if (!raw) return '';
    const html = render(raw);
    return '<div class="md-body">' + html + '</div>';
  }

  /* 列表摘要用：把 Markdown 压成一行纯文本（图片折成「［图］」），不带任何标签 */
  function plain(src) {
    return String(src == null ? '' : src)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '［图］')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s{0,3}>\s?/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/`{1,3}|[*_~]{1,3}/g, '')
      .replace(/\n{2,}/g, ' ')
      .replace(/\n/g, ' ')
      .trim();
  }

  /* ---------- 图片：压缩成 dataURL ---------- */
  const MAX_SIDE = 1400;
  const MAX_BYTES = 360 * 1024;

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('不是图片文件')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          let w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
          let h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
          let data = '';
          let quality = 0.82;
          for (let round = 0; round < 3; round += 1) {
            const cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            const ctx = cv.getContext('2d');
            ctx.fillStyle = '#ffffff';                     // PNG 透明区域转 JPEG 会变黑，先铺白
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            data = cv.toDataURL('image/jpeg', quality);
            if (data.length * 0.75 <= MAX_BYTES) break;
            quality = Math.max(0.55, quality - 0.12);
            w = Math.round(w * 0.85); h = Math.round(h * 0.85);
          }
          URL.revokeObjectURL(url);
          resolve({ dataUrl: data, width: w, height: h, bytes: Math.round(data.length * 0.75) });
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
      img.src = url;
    });
  }

  /* 新图片走这里：压成 Blob 存 IndexedDB，Markdown 里只写 img:<id>，不再有 base64。
     复用 compressImage 的缩放 / 画质策略，只是把 toDataURL 换成 toBlob。 */
  function compressImageBlob(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('不是图片文件')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let w = Math.max(1, Math.round((img.naturalWidth || 1) * Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))));
        let h = Math.max(1, Math.round((img.naturalHeight || 1) * Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))));
        let quality = 0.82;
        function attempt(round) {
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';                       // PNG 透明区域转 JPEG 会变黑，先铺白
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          cv.toBlob(blob => {
            if (!blob) { URL.revokeObjectURL(url); reject(new Error('图片压缩失败')); return; }
            if (blob.size <= MAX_BYTES || round >= 2) {
              URL.revokeObjectURL(url);
              resolve({ blob: blob, width: w, height: h, bytes: blob.size });
              return;
            }
            quality = Math.max(0.55, quality - 0.12);
            w = Math.round(w * 0.85); h = Math.round(h * 0.85);
            attempt(round + 1);
          }, 'image/jpeg', quality);
        }
        try { attempt(0); }
        catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
      img.src = url;
    });
  }

  /* ---------- 编辑器 ---------- */

  /* 实时预览：保留原生 textarea，只把渲染结果画到旁边的预览区。
   * 140ms 防抖，中文输入法组字期间不重绘；超过 50KB 的长文不跟着每个字重排，
   * 改由工具栏的「刷新预览」按钮手动触发，避免越写越卡。 */
  const LIVE_DELAY = 140;
  const LIVE_LIMIT = 50 * 1024;

  function paintPreview(ta, preview) {
    if (!ta || !preview) return;
    preview.innerHTML = ta.value.trim() ? render(ta.value) : '<p class="muted">还没有内容</p>';
    hydrate(preview);                // 预览里的截图引用补上 blob / 服务端地址
    decorateTables(preview);         // 表格右上角给一个「编辑表格」
    const wrap = preview.closest('.md-edit');
    if (wrap) {
      const btn = wrap.querySelector('[data-md-refresh]');
      if (btn) btn.hidden = !(wrap.classList.contains('is-split') && String(ta.value || '').length > LIVE_LIMIT);
    }
  }
  function schedulePreview(ta, preview) {
    if (!ta || !preview) return;
    const wrap = preview.closest('.md-edit');
    if (!wrap || !wrap.classList.contains('is-split')) return;
    if (String(ta.value || '').length > LIVE_LIMIT) {          // 长文交给手动刷新
      const btn = wrap.querySelector('[data-md-refresh]');
      if (btn) btn.hidden = false;
      return;
    }
    clearTimeout(ta._mdLiveTimer);
    ta._mdLiveTimer = setTimeout(() => {
      ta._mdLiveTimer = null;
      paintPreview(ta, preview);
    }, LIVE_DELAY);
  }

  /* 把一个已挂载的编辑器切到「编辑」「双栏」或「预览」。
   * 供外部（app.js）在打开弹窗后把「已有内容」的字段默认设为只读预览：
   * 先看渲染结果，要改再点「编辑」。内部 tab 点击也复用这一套，状态一致。
   * 兼容旧调用：setMode(ta, true)=预览，setMode(ta, false)=编辑。 */
  function setMode(ta, to) {
    if (!ta || ta.dataset.mdMounted !== '1') return;
    const wrap = ta.closest('.md-edit');
    if (!wrap) return;
    const bar = wrap.querySelector('.md-bar');
    const preview = wrap.querySelector('.md-preview');
    if (!bar || !preview) return;
    const mode = to === 'split' || to === 'edit' || to === 'preview'
      ? to
      : (typeof to === 'string' ? 'edit' : (to ? 'preview' : 'edit'));
    bar.querySelectorAll('[data-md-tab]').forEach(b =>
      b.classList.toggle('is-on', b.dataset.mdTab === mode));
    ta.hidden = mode === 'preview';
    preview.hidden = mode === 'edit';
    wrap.classList.toggle('is-preview', mode === 'preview');
    wrap.classList.toggle('is-split', mode === 'split');
    clearTimeout(ta._mdLiveTimer);
    ta._mdLiveTimer = null;
    if (mode !== 'edit') paintPreview(ta, preview);
  }

  const ICONS = {
    bold: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5h6a4 4 0 0 1 0 8H7z"/><path d="M7 13h7a4 4 0 0 1 0 8H7z"/></svg>',
    italic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 5h-5M14 19H9M14.5 5 9.5 19"/></svg>',
    head: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5v14M18 5v14M6 12h12"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>',
    quote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7v10M11 7h8M11 12h6M11 17h8"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 8-4 4 4 4M16 8l4 4-4 4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg>',
    zoom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>',
    shrink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>',
    table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 9.5h18M9.5 9.5V19.5M15 9.5V19.5"/></svg>',
    convert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h9M4 11h9M4 16h6"/><path d="m14 15 3 3 4-6"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
  };
  const TOOLS = [
    { cmd: 'bold', title: '粗体（Ctrl+B）', before: '**', after: '**', sample: '粗体' },
    { cmd: 'italic', title: '斜体（Ctrl+I）', before: '*', after: '*', sample: '斜体' },
    { cmd: 'head', title: '小标题', line: '## ', sample: '小标题' },
    { cmd: 'list', title: '无序列表', line: '- ', sample: '条目' },
    { cmd: 'quote', title: '引用', line: '> ', sample: '引用' },
    { cmd: 'code', title: '行内代码', before: '`', after: '`', sample: 'code' },
    { cmd: 'link', title: '链接', link: true },
    { cmd: 'table', title: '表格：光标在表格里就编辑这张表，否则插一张新表', table: true },
    { cmd: 'convert', title: '选中文字转表格：选中列表 / CSV / JSON 后点这里，一键换成表格', convert: true }
  ];

  function setRange(ta, value, start, end) {
    ta.value = value;
    ta.focus();
    const a = start == null ? value.length : start;
    ta.setSelectionRange(a, end == null ? a : end);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function insertAt(ta, text, caretBack) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    const v = ta.value;
    const next = v.slice(0, s) + text + v.slice(e);
    const pos = s + text.length - (caretBack || 0);
    setRange(ta, next, pos, pos);
  }
  function wrapSel(ta, before, after, sample) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = ta.value.slice(s, e) || sample || '';
    insertAt(ta, before + sel + after, after.length + (sel ? 0 : 0));
    // 没选中时选中占位词，方便直接改
    if (s === e) ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  }
  function prefixLine(ta, prefix, sample) {
    const v = ta.value, s = ta.selectionStart;
    const start = v.lastIndexOf('\n', Math.max(0, s - 1)) + 1;
    const end = v.indexOf('\n', s) === -1 ? v.length : v.indexOf('\n', s);
    const line = v.slice(start, end);
    if (line.startsWith(prefix)) {                        // 再点一次取消
      setRange(ta, v.slice(0, start) + line.slice(prefix.length) + v.slice(end),
        s - prefix.length, s - prefix.length);
      return;
    }
    const text = line || sample || '';
    setRange(ta, v.slice(0, start) + prefix + text + v.slice(end),
      start + prefix.length, start + prefix.length + text.length);
  }

  async function addImages(ta, files, onInfo) {
    let n = 0, bytes = 0, off = 0, toServer = 0;
    const mode = serverMode();
    const proj = projectOf(ta);
    for (const f of files) {
      try {
        const r = await compressImageBlob(f);
        if (mode) {
          const up = await uploadImageBlob(r.blob, proj.id, proj.name, imageLabelOf(ta));
          if (!up.ok || !up.j || !up.j.id) throw new Error((up.j && up.j.error) || '上传到服务端失败');
          insertAt(ta, '\n![图片 ' + (n + 1) + '](file:' + up.j.id + ')\n');
          toServer += 1;
        } else {
          const id = newImgId();
          const ok = await imgPut(id, r.blob);
          if (!ok) off += 1;                                // 存不进 IndexedDB，本次会话还能看
          imgUrl[id] = URL.createObjectURL(r.blob);         // 立刻能给预览用，不闪空框
          insertAt(ta, '\n![图片 ' + (n + 1) + '](img:' + id + ')\n');
        }
        n += 1;
        bytes += r.bytes;
      } catch (e) {
        if (onInfo) onInfo('图片处理失败：' + ((e && e.message) || '未知原因'), true);
      }
    }
    if (n && onInfo) {
      const where = mode
        ? '图片已存到服务端截图文件夹（按项目分目录），Markdown 只留引用'
        : '图片存本机浏览器，导出 .sqlite 不带图';
      onInfo('已插入 ' + n + ' 张图片（' + Math.round(bytes / 1024) + ' KB；' + where +
        (off ? '；本地存储不可用，刷新后图片会丢' : '') +
        (toServer ? '；请用完整备份同时保全自定义目录中的截图' : ''));
    }
    return n;
  }

  function mount(ta, opts) {
    if (!ta || ta.dataset.mdMounted === '1') return;
    ta.dataset.mdMounted = '1';
    const wrap = document.createElement('div');
    wrap.className = 'md-edit';
    ta.parentNode.insertBefore(wrap, ta);
    wrap.appendChild(ta);
    ta.classList.add('md-input');
    ta.setAttribute('spellcheck', 'false');

    const bar = document.createElement('div');
    bar.className = 'md-bar';
    bar.innerHTML = '<span class="md-tools">' + TOOLS.map(t =>
      '<button type="button" class="md-tool" data-md-cmd="' + t.cmd + '" title="' + t.title + '" tabindex="-1">' + ICONS[t.cmd] + '</button>'
    ).join('') +
      '<button type="button" class="md-tool" data-md-cmd="image" title="插入图片（也可以直接粘贴 / 拖进来）" tabindex="-1">' + ICONS.image + '</button>' +
      '</span>' +
      '<span class="md-tabs"><button type="button" class="md-tab is-on" data-md-tab="edit">编辑</button>' +
      '<button type="button" class="md-tab" data-md-tab="split">双栏</button>' +
      '<button type="button" class="md-tab" data-md-tab="preview">预览</button></span>' +
      '<button type="button" class="md-tool md-refresh" data-md-refresh hidden tabindex="-1" ' +
        'title="正文较长，点这里刷新预览">' + ICONS.refresh + '</button>' +
      '<button type="button" class="md-tool md-zoom" data-md-zoom="1" tabindex="-1" title="放大编辑（Ctrl+Shift+Enter）">' + ICONS.zoom + '</button>';
    wrap.insertBefore(bar, ta);        // 工具栏必须在编辑区上方

    /* Web 服务模式：截图落到服务端文件，这里选归属项目（决定 data/uploads 下的文件夹）。
       默认跟随这条记录自己的项目（data-md-project）：在哪个记录的编辑器里粘图，
       图就存到那个项目的文件夹，和表单上方的项目选择保持一致；
       候选顺序按最近活动倒序，要换项目时下拉一眼能看到最近在推的那几个。 */
    if (serverMode()) {
      const pick = projectHint(ta);
      const ps = orderedProjects();
      const projBar = document.createElement('div');
      projBar.className = 'md-proj-bar';
      projBar.innerHTML = '<label>截图存到项目</label>' +
        '<select data-md-proj title="本编辑器粘贴 / 上传的截图存到哪个项目文件夹；展开后按最近活动排序">' +
          '<option value=""' + (pick ? '' : ' selected') + '>未分类项目</option>' +
          ps.map(p => '<option value="' + escapeHtml(p.id) + '"' + (p.id === pick ? ' selected' : '') + '>' +
            escapeHtml(p.name || p.code || '未命名项目') + '</option>').join('') +
        '</select><span class="md-proj-tip">图存服务端，按项目分文件夹</span>';
      wrap.insertBefore(projBar, ta);
    }

    const preview = document.createElement('div');
    preview.className = 'md-preview md-body';
    preview.hidden = true;
    wrap.appendChild(preview);

    /* 预览里点表格右上角的「编辑表格」→ 按表格序号回到正文那一段去摊成网格 */
    preview.addEventListener('click', e => {
      const b = e.target.closest('[data-md-tbl-edit]');
      if (!b) return;
      openTableEditor(ta, Number(b.getAttribute('data-md-tbl-edit')));
    });

    const hint = document.createElement('div');
    hint.className = 'md-hint';
    const hintHtml = '支持 Markdown：<b>#</b> 标题 · <b>加粗</b> · <b>-</b> 列表 · <b>代码</b> · ' +
      '<b>表格</b>（从 Excel 复制直接 <b>Ctrl+V</b>；选中列表 / CSV / JSON 点工具栏 <b>转表格</b>） · 链接；截图可直接粘贴或拖进来 · ' +
      '<b>双栏</b>边写边看（长文点工具栏刷新）';
    hint.innerHTML = hintHtml;
    wrap.appendChild(hint);

    const resetHint = () => { hint.classList.remove('is-bad'); hint.innerHTML = hintHtml; };
    const info = (msg, bad) => {
      hint.textContent = msg;
      hint.classList.toggle('is-bad', !!bad);
      clearTimeout(hint._t);
      hint._t = setTimeout(resetHint, 4000);
    };

    bar.addEventListener('click', async e => {
      const tab = e.target.closest('[data-md-tab]');
      if (tab) {
        const mode = tab.dataset.mdTab;
        setMode(ta, mode);
        if (mode !== 'preview') ta.focus();
        return;
      }
      if (e.target.closest('[data-md-refresh]')) {
        e.preventDefault();
        paintPreview(ta, preview);
        info('预览已刷新');
        return;
      }
      const btn = e.target.closest('[data-md-cmd]');
      if (!btn) return;
      const t = TOOLS.find(x => x.cmd === btn.dataset.mdCmd);
      if (!t) return;
      if (t.cmd === 'image') { pickImage(); return; }
      if (t.convert) {
        const s = ta.selectionStart == null ? 0 : ta.selectionStart;
        const e = ta.selectionEnd == null ? s : ta.selectionEnd;
        if (e <= s) { info('先在正文里选中几行列表 / CSV / JSON，再点「转表格」', true); return; }
        const parsed = selectionGrid(String(ta.value || '').slice(s, e));
        if (!parsed) { info('没认出表格数据：支持 Markdown 列表、CSV、Tab 分隔或 JSON 数组', true); return; }
        openTableConvert(ta, s, e, parsed, info);
        return;
      }
      if (t.table) {
        const at = tableAt(ta);
        if (at >= 0) openTableEditor(ta, at);
        else openTableCreate(ta);         // 光标不在表里：新建面板，不再直接塞一张空表
        return;
      }
      if (t.line) prefixLine(ta, t.line, t.sample);
      else if (t.before) wrapSel(ta, t.before, t.after, t.sample);
      else if (t.link) {
        const url = window.prompt('链接地址', 'https://');
        if (url) wrapSel(ta, '[', '](' + url + ')', '链接文字');
      }
    });

    /* 放大编辑：把整个编辑器提成一层浮层，写长文 / 贴大图时不用在小框里挤。
     * 压暗不用另加蒙版节点 —— 弹窗自己是个层叠上下文，蒙版挂到 body 上会盖住编辑器本身。
     * 改成给编辑器一圈超大扩散阴影，天然垫在它下面；点外面那点边距落到弹窗遮罩上，
     * 由 app 那边的「关闭」流程先收浮层（见 requestCloseModal）。
     * 原位置留一个等高占位，收起后页面不跳；Esc 先收浮层，不会顺手把弹窗关掉。 */
    const zoomBtn = bar.querySelector('[data-md-zoom]');
    let zoomHold = null;
    const zoomEsc = e => {
      if (e.key !== 'Escape' || !wrap.classList.contains('is-zoom')) return;
      e.preventDefault();
      e.stopPropagation();          // 别让 Esc 冒到弹窗那边把它关了
      setZoom(false);
    };
    function setZoom(on) {
      if (on === wrap.classList.contains('is-zoom')) return;
      if (on) {
        zoomHold = document.createElement('div');
        zoomHold.className = 'md-zoom-hold';
        zoomHold.style.height = Math.max(64, wrap.offsetHeight) + 'px';
        wrap.parentNode.insertBefore(zoomHold, wrap);
        wrap.classList.add('is-zoom');
        document.addEventListener('keydown', zoomEsc, true);
        hint.textContent = '正在放大编辑 · 按 Esc 或点右上角收起';
        zoomBtn.innerHTML = ICONS.shrink;
        zoomBtn.title = '收起放大编辑（Esc）';
        zoomBtn.classList.add('is-on');
        ta.focus();
      } else {
        wrap.classList.remove('is-zoom');
        document.removeEventListener('keydown', zoomEsc, true);
        if (zoomHold) { zoomHold.remove(); zoomHold = null; }
        resetHint();
        zoomBtn.innerHTML = ICONS.zoom;
        zoomBtn.title = '放大编辑（Ctrl+Shift+Enter）';
        zoomBtn.classList.remove('is-on');
        ta.focus();
      }
    }
    bar.addEventListener('click', e => {
      if (e.target.closest('[data-md-zoom]')) { e.preventDefault(); setZoom(!wrap.classList.contains('is-zoom')); }
    });
    wrap._mdCancelZoom = () => setZoom(false);

    let fileInput = null;
    function pickImage() {
      if (!fileInput) {
        fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*';
        fileInput.multiple = true;
        fileInput.style.display = 'none';
        wrap.appendChild(fileInput);
        fileInput.addEventListener('change', async () => {
          const files = Array.prototype.slice.call(fileInput.files || []);
          fileInput.value = '';
          if (files.length) await addImages(ta, files, info);
        });
      }
      fileInput.click();
    }

    ta.addEventListener('paste', async e => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      const files = [];
      for (const it of items) {
        if (it.kind === 'file' && /^image\//.test(it.type)) {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        e.preventDefault();
        await addImages(ta, files, info);
        return;
      }
      /* 没有图片，再看是不是从 Excel / WPS 复制来的一片：
         是就转成 Markdown 表格，不是就放行走浏览器默认粘贴。 */
      const txt = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (!looksLikeClipTable(txt)) return;
      e.preventDefault();
      const grid = clipGrid(txt);
      if (!grid) return;
      insertTableMd(ta, tableToMd(grid, []));
      info('已识别为表格：' + grid[0].length + ' 列 × ' + Math.max(0, grid.length - 1) + ' 数据行（首行作表头）；Ctrl+Z 可撤销');
    });

    ['dragenter', 'dragover'].forEach(ev => wrap.addEventListener(ev, e => {
      if (!(e.dataTransfer && Array.prototype.some.call(e.dataTransfer.types || [], t => t === 'Files'))) return;
      e.preventDefault();
      wrap.classList.add('is-drag');
    }));
    ['dragleave', 'dragend'].forEach(ev => wrap.addEventListener(ev, e => {
      if (e.target === wrap) wrap.classList.remove('is-drag');
    }));
    wrap.addEventListener('drop', async e => {
      if (!e.dataTransfer) return;
      const files = Array.prototype.slice.call(e.dataTransfer.files || []).filter(f => /^image\//.test(f.type));
      if (!files.length) return;
      e.preventDefault();
      wrap.classList.remove('is-drag');
      await addImages(ta, files, info);
    });

    /* 双栏实时预览：输入法组字期间不动预览，组字结束 / 普通输入统一走 140ms 防抖。
       工具栏插入、图片上传、表格编辑都通过 input 事件回来，所以这里一个入口就够。 */
    ta.addEventListener('compositionstart', () => {
      ta._mdComposing = true;
      clearTimeout(ta._mdLiveTimer);
      ta._mdLiveTimer = null;
    });
    ta.addEventListener('compositionend', () => {
      ta._mdComposing = false;
      schedulePreview(ta, preview);
    });
    ta.addEventListener('input', e => {
      if (ta._mdComposing || (e && e.isComposing)) return;
      schedulePreview(ta, preview);
    });

    ta.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); wrapSel(ta, '**', '**', '粗体'); }
      else if (k === 'i') { e.preventDefault(); wrapSel(ta, '*', '*', '斜体'); }
      else if (k === 'enter' && e.shiftKey) { e.preventDefault(); setZoom(!wrap.classList.contains('is-zoom')); }
    });

    if (opts && opts.autofocus) setTimeout(() => ta.focus(), 30);
  }

  /* 弹窗被关掉或换内容时，浮层还挂在 body 上会变成一层摘不掉的灰幕 */
  function cancelZoom() {
    if (typeof document === 'undefined') return;
    closeTableEditor();                 // 表格编辑器也挂在 body 上，一并收掉，否则会留一层灰幕
    document.querySelectorAll('.md-edit.is-zoom').forEach(w => {
      if (typeof w._mdCancelZoom === 'function') w._mdCancelZoom();
      else w.classList.remove('is-zoom');
    });
    document.querySelectorAll('.md-zoom-mask, .md-zoom-hold').forEach(x => x.remove());
  }

  function enhance(root) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('textarea[data-md]').forEach(ta => mount(ta));
  }

  /* ---------- 引用图：data-mdimg -> blob URL ----------
   * render() 是同步的，而且 Node 单测里不能碰 DOM，所以引用图只输出标记，
   * 真正取 blob 放到 src 上交给浏览器的 MutationObserver 完成。
   * 这样 app.js 里几十处 innerHTML 渲染代码一行都不用改。 */
  function hydrateImg(el) {
    if (!el || el.nodeType !== 1 || !el.getAttribute) return;
    if (el.dataset && el.dataset.mdimgDone) return;
    if (el.src && /^blob:/.test(el.src)) {                  // 已经有 URL（缓存命中），别重复取
      if (el.dataset) el.dataset.mdimgDone = '1';
      return;
    }
    /* 服务端文件引用：URL 直接可得，不用异步取 blob */
    const fid = el.getAttribute('data-mdfile');
    if (fid) {
      if (!/^[a-f0-9]{16}$/i.test(fid)) return;
      if (el.dataset) el.dataset.mdimgDone = '1';
      el.addEventListener('error', () => { if (el.classList) el.classList.add('md-img-missing'); }, { once: true });
      el.src = '/api/mdimg/file/' + fid;
      return;
    }
    const id = el.getAttribute('data-mdimg');
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return;
    if (el.dataset) el.dataset.mdimgDone = '1';
    imgGet(id).then(blob => {
      if (!blob) {
        if (el.classList) el.classList.add('md-img-missing');
        el.title = '图片不在本机浏览器里（换过设备或清理过网站数据），原图无法恢复';
        return;
      }
      let url = imgUrl[id];
      if (!url) { url = URL.createObjectURL(blob); imgUrl[id] = url; }
      el.src = url;
    }).catch(() => {
      if (el.classList) el.classList.add('md-img-missing');
    });
  }

  function hydrate(root) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    const imgs = scope.querySelectorAll('img[data-mdimg]:not([data-mdimg-done]), img[data-mdfile]:not([data-mdimg-done])');
    for (let i = 0; i < imgs.length; i += 1) hydrateImg(imgs[i]);
  }

  let imgObserver = null;
  function startImageObserver() {
    if (imgObserver || typeof MutationObserver === 'undefined') return;
    if (typeof document === 'undefined' || !document.body) return;
    imgObserver = new MutationObserver(muts => {
      for (let i = 0; i < muts.length; i += 1) {
        const nodes = muts[i].addedNodes;
        if (!nodes) continue;
        for (let j = 0; j < nodes.length; j += 1) {
          const n = nodes[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.getAttribute && (n.getAttribute('data-mdimg') != null || n.getAttribute('data-mdfile') != null)) hydrateImg(n);
          if (n.querySelectorAll) hydrate(n);
        }
      }
    });
    imgObserver.observe(document.body, { childList: true, subtree: true });
  }
  if (typeof document !== 'undefined') {
    if (document.body) startImageObserver();
    else document.addEventListener('DOMContentLoaded', startImageObserver);
  }

  return {
    render: render, toHtml: toHtml, plain: plain, escapeHtml: escapeHtml, inline: inline,
    compressImage: compressImage, compressImageBlob: compressImageBlob,
    enhance: enhance, mount: mount, setMode: setMode, addImages: addImages, cancelZoom: cancelZoom,
    openTableEditor: openTableEditor, openTableCreate: openTableCreate,
    tableAt: tableAt, tableBlocks: tableBlocks, tableToMd: tableToMd, clipGrid: clipGrid,
    selectionGrid: selectionGrid, openTableConvert: openTableConvert,
    cancelTableEditor: closeTableEditor,
    hydrate: hydrate, hydrateImg: hydrateImg, startImageObserver: startImageObserver,
    imgPut: imgPut, imgGet: imgGet, imgDrop: imgDrop, uploadImageBlob: uploadImageBlob,
    localFiles: async () => ({ kind: 'img', db: await imgDb(), memory: Object.assign({}, imgMem) }),
    memoryFileCount: () => Object.keys(imgMem).length,
    newImgId: newImgId, peekImgUrl: peekImgUrl,
    serverMode: serverMode, projectList: projectList, projectOf: projectOf, imageLabelOf: imageLabelOf
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MD;
