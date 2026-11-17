/* ============================================================================
 * server/mdimg.js —— Markdown 截图落盘（真实文件，按项目分文件夹）
 *
 * data/uploads/
 *   ├─ index.json              引用表：id -> 文件位置 / 所属项目 / 时间
 *   ├─ 项目A/
 *   │   └─ <id>.jpg
 *   └─ 项目B/
 *       └─ <id>.jpg
 *
 * 前端 Markdown 里只写 ![截图](file:<id>)，渲染时走 /api/mdimg/file/<id>。
 * 这样 SQLite 和 Markdown 文本都不含图片字节；整个 data/ 目录拷走即带上全部图。
 * 只依赖 fs / path / node:crypto，零第三方。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_FILE = 8 * 1024 * 1024;

function createMdImgStore(dataDir, uploadDir) {
  /* 默认随数据目录走（data/uploads），也可用 WB_MDIMG_DIR 指到别的文件夹 */
  const root = uploadDir ? path.resolve(uploadDir) : path.join(dataDir, 'uploads');
  const indexFile = path.join(root, 'index.json');
  let index = null;

  function ensure() { fs.mkdirSync(root, { recursive: true }); }

  function load() {
    if (index) return index;
    ensure();
    try {
      const j = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
      index = (j && j.files && typeof j.files === 'object' && !Array.isArray(j.files)) ? j.files : {};
    } catch (e) { index = {}; }
    return index;
  }

  function save() {
    ensure();
    const tmp = indexFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ files: index }, null, 2), 'utf8');
    fs.renameSync(tmp, indexFile);
  }

  /* Windows 文件名不许出现这些字符；顺手压一下长度，避免超长路径 */
  function safeName(name) {
    const s = String(name == null ? '' : name)
      .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50);
    return s || '未分类项目';
  }

  function extOf(mime) {
    const m = String(mime || '').toLowerCase();
    if (/png/.test(m)) return '.png';
    if (/gif/.test(m)) return '.gif';
    if (/webp/.test(m)) return '.webp';
    if (/bmp/.test(m)) return '.bmp';
    return '.jpg';
  }

  /* 文件名里能读的部分：清掉路径 / 非法字符，压一下长度 */
  function safeLabel(s) {
    return String(s == null ? '' : s)
      .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
      || '';
  }

  /* 落一张图。projectId 决定归属，projectName 决定文件夹名，
     nameHint（时间 + 场景 + 内容项）决定文件名前缀。 */
  function put(projectId, projectName, mime, buf, nameHint) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('图片内容为空');
    if (buf.length > MAX_FILE) throw new Error('图片超过 ' + Math.round(MAX_FILE / 1024 / 1024) + 'MB');
    if (!/^image\//i.test(String(mime || ''))) throw new Error('不是图片文件');

    const files = load();
    const pid = String(projectId || '').slice(0, 80) || 'none';
    const projLabel = safeName(projectName);
    let folder = projLabel;
    /* 两个不同项目恰好叫同一个名字时，给后一个加短后缀，免得图片混在一个文件夹 */
    const clash = Object.keys(files).some(k =>
      files[k].projectId !== pid && files[k].folder === folder);
    if (clash) folder = folder + '-' + pid.replace(/[^A-Za-z0-9]/g, '').slice(-4);

    const id = crypto.randomBytes(8).toString('hex');
    const dir = path.join(root, folder);
    fs.mkdirSync(dir, { recursive: true });
    const name = safeLabel(nameHint) || '截图';
    const fileName = name + '_' + id.slice(0, 4) + extOf(mime);
    const target = path.join(dir, fileName);
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);

    const rec = {
      id: id, projectId: pid, projectName: projLabel, folder: folder,
      name: name, file: folder + '/' + fileName, mime: String(mime),
      size: buf.length, at: Date.now()
    };
    files[id] = rec;
    save();
    return rec;
  }

  function get(id) {
    const files = load();
    const rec = files[String(id || '')];
    if (!rec) return null;
    const file = path.join(root, rec.file);
    if (!file.startsWith(root) || !fs.existsSync(file)) return null;
    return { rec: rec, file: file };
  }

  function list() {
    const files = load();
    return Object.keys(files)
      .map(k => files[k])
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  }

  /* 按项目归类，给管理面板用 */
  function groups() {
    const out = {};
    list().forEach(r => {
      const key = r.projectId || 'none';
      if (!out[key]) out[key] = { projectId: key, projectName: r.projectName || '未分类项目', folder: r.folder, count: 0, bytes: 0, files: [] };
      out[key].count += 1;
      out[key].bytes += r.size || 0;
      out[key].files.push(r);
    });
    return Object.keys(out).map(k => out[k]);
  }

  function remove(id) {
    const key = String(id || '');
    const files = load();
    const rec = files[key];
    if (!rec) return false;
    const file = path.join(root, rec.file);
    try { if (file.startsWith(root) && fs.existsSync(file)) fs.unlinkSync(file); } catch (e) { /* 忽略 */ }
    delete files[key];
    save();
    return true;
  }

  return {
    put: put, get: get, list: list, groups: groups, remove: remove,
    root: root, maxFile: MAX_FILE
  };
}

module.exports = { createMdImgStore: createMdImgStore };
