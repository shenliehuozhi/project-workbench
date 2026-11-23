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

  function tableBlock(lines, start) {
    const aligns = splitCells(lines[start + 1]).map(c => {
      const l = c.startsWith(':'), r = c.endsWith(':');
      return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
    });
    const head = splitCells(lines[start]);
    let i = start + 2;
    const rows = [];
    while (i < lines.length && RE_TABLE.test(lines[i])) { rows.push(splitCells(lines[i])); i += 1; }
    const th = head.map((c, k) => '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</th>').join('');
    const tb = rows.map(r => '<tr>' + head.map((_, k) =>
      '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(r[k] || '') + '</td>').join('') + '</tr>').join('');
    return { html: '<div class="md-table-wrap"><table><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div>', next: i };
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

  function render(src) {
    const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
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
        const tbl = tableBlock(lines, i);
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

  /* 把一个已挂载的编辑器切到「编辑」或「预览」。
   * 供外部（app.js）在打开弹窗后把「已有内容」的字段默认设为只读预览：
   * 先看渲染结果，要改再点「编辑」。内部 tab 点击也复用这一套，状态一致。 */
  function setMode(ta, toPreview) {
    if (!ta || ta.dataset.mdMounted !== '1') return;
    const wrap = ta.closest('.md-edit');
    if (!wrap) return;
    const bar = wrap.querySelector('.md-bar');
    const preview = wrap.querySelector('.md-preview');
    if (!bar || !preview) return;
    bar.querySelectorAll('[data-md-tab]').forEach(b =>
      b.classList.toggle('is-on', (b.dataset.mdTab === 'preview') === !!toPreview));
    ta.hidden = !!toPreview;
    preview.hidden = !toPreview;
    if (toPreview) {
      preview.innerHTML = ta.value.trim() ? render(ta.value) : '<p class="muted">还没有内容</p>';
      wrap.classList.add('is-preview');
      hydrate(preview);              // 预览里的截图引用补上 blob / 服务端地址
    } else {
      wrap.classList.remove('is-preview');
    }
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
    shrink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>'
  };
  const TOOLS = [
    { cmd: 'bold', title: '粗体（Ctrl+B）', before: '**', after: '**', sample: '粗体' },
    { cmd: 'italic', title: '斜体（Ctrl+I）', before: '*', after: '*', sample: '斜体' },
    { cmd: 'head', title: '小标题', line: '## ', sample: '小标题' },
    { cmd: 'list', title: '无序列表', line: '- ', sample: '条目' },
    { cmd: 'quote', title: '引用', line: '> ', sample: '引用' },
    { cmd: 'code', title: '行内代码', before: '`', after: '`', sample: 'code' },
    { cmd: 'link', title: '链接', link: true }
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
      '<button type="button" class="md-tab" data-md-tab="preview">预览</button></span>' +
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

    const hint = document.createElement('div');
    hint.className = 'md-hint';
    const hintHtml = '支持 Markdown：<b>#</b> 标题 · <b>加粗</b> · <b>-</b> 列表 · <b>代码</b> · 表格 · 链接；截图可直接 <b>Ctrl+V</b> 粘贴或拖进来';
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
        const toPreview = tab.dataset.mdTab === 'preview';
        setMode(ta, toPreview);
        if (!toPreview) ta.focus();
        return;
      }
      const btn = e.target.closest('[data-md-cmd]');
      if (!btn) return;
      const t = TOOLS.find(x => x.cmd === btn.dataset.mdCmd);
      if (!t) return;
      if (t.cmd === 'image') { pickImage(); return; }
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
      if (!files.length) return;                          // 纯文本走浏览器默认粘贴
      e.preventDefault();
      await addImages(ta, files, info);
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
    hydrate: hydrate, hydrateImg: hydrateImg, startImageObserver: startImageObserver,
    imgPut: imgPut, imgGet: imgGet, imgDrop: imgDrop, uploadImageBlob: uploadImageBlob,
    localFiles: async () => ({ kind: 'img', db: await imgDb(), memory: Object.assign({}, imgMem) }),
    memoryFileCount: () => Object.keys(imgMem).length,
    newImgId: newImgId, peekImgUrl: peekImgUrl,
    serverMode: serverMode, projectList: projectList, projectOf: projectOf, imageLabelOf: imageLabelOf
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MD;
