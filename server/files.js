'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sha256, fail, syncDir, writeAtomic, writeChecked, readChecked } = require('./store.js');
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const LIMITS = Object.freeze({ license: 10 * 1024 * 1024, attachment: 20 * 1024 * 1024, img: 32 * 1024 * 1024 });
const imageId = id => sha256('img:' + id).slice(0, 16);
function validate(kind, id) {
  if (!Object.hasOwn(LIMITS, kind) || typeof id !== 'string' || !ID.test(id)) throw fail(400, '文件种类或编号不合法');
}
function digestHeader(value) {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{64}$/.test(value)) throw fail(400, '必须提供 X-Content-SHA256');
  return value.toLowerCase();
}
// Only inert raster formats are served inline. Never trust a supplied MIME/extension.
function safeMime(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 14 && bytes.toString('ascii', 0, 2) === 'BM') return 'image/bmp';
  return 'application/octet-stream';
}
function responseHeaders(rec) {
  const headers = { 'X-Content-Type-Options': 'nosniff', 'X-Content-SHA256': rec.sha256,
    'Content-Security-Policy': "default-src 'none'; sandbox" };
  if (!rec.type.startsWith('image/')) {
    const name = String(rec.name || rec.id).replace(/[\r\n\x00-\x1f\x7f/\\]/g, '_');
    headers['Content-Disposition'] = "attachment; filename=\"download\"; filename*=UTF-8''" +
      encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16));
  }
  return headers;
}

function createFileStore(dataDir, options = {}) {
  const root = path.join(path.resolve(dataDir), 'files');
  fs.mkdirSync(root, { recursive: true });
  syncDir(path.dirname(root));
  const byFileId = new Map();
  const images = new Map(); // id -> 轻量元信息，管理面板列图用，不重复读文件字节
  const location = (kind, id) => path.join(root, kind + '-' + sha256(kind + ':' + id));
  function verify(dir) {
    const rec = readChecked(path.join(dir, 'record.json'));
    validate(rec.kind, rec.id);
    if (!Number.isSafeInteger(rec.size) || rec.size < 0 || rec.size > LIMITS[rec.kind] ||
        !/^[a-f0-9]{64}$/.test(rec.sha256) || (rec.kind === 'img' && rec.fileId !== imageId(rec.id))) throw fail(409, '原文件元信息校验失败');
    const file = path.join(dir, 'content');
    if (fs.statSync(file).size !== rec.size) throw fail(409, '原文件大小校验失败');
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) !== rec.sha256 || safeMime(bytes) !== rec.type) throw fail(409, '原文件摘要校验失败');
    return { rec, bytes, file };
  }
  function index(rec) {
    if (rec.kind !== 'img') return;
    const old = byFileId.get(rec.fileId);
    if (old && old !== rec.id) throw fail(409, '图片 fileId 碰撞');
    byFileId.set(rec.fileId, rec.id);
    images.set(rec.id, { id: rec.id, fileId: rec.fileId, name: rec.name, type: rec.type,
      size: rec.size, at: rec.at });
  }
  function checkCollision(id) {
    const fileId = imageId(id), other = byFileId.get(fileId);
    if ((other && other !== id) || (options.legacyExists && options.legacyExists(fileId))) throw fail(409, '图片 fileId 与已有图片碰撞');
    return fileId;
  }
  function install(stage) {
    const got = verify(stage), target = location(got.rec.kind, got.rec.id);
    index(got.rec);
    if (fs.existsSync(target)) {
      const old = verify(target);
      if (old.rec.sha256 !== got.rec.sha256 || old.rec.size !== got.rec.size) throw fail(409, '原文件恢复冲突，保留两份内容');
      return; // Retain redundant staging evidence; never auto-GC originals.
    }
    fs.renameSync(stage, target);
    syncDir(root);
  }
  // Publish only directories whose content AND checked metadata have been fsynced.
  // Incomplete staging directories are retained, not exposed and not deleted.
  for (const name of fs.readdirSync(root)) {
    if (/^(license|attachment|img)-[a-f0-9]{64}$/.test(name)) {
      const dir = path.join(root, name), got = verify(dir);
      if (dir !== location(got.rec.kind, got.rec.id)) throw fail(409, '原文件路径与编号不符');
      index(got.rec);
    }
  }
  function recoverPending() {
    for (const name of fs.readdirSync(root)) {
      if (/^\.pending-[a-f0-9]{32}$/.test(name)) {
        const stage = path.join(root, name);
        if (fs.existsSync(path.join(stage, 'record.json'))) install(stage);
      }
    }
  }
  recoverPending();
  function get(kind, id) {
    validate(kind, id);
    const dir = location(kind, id);
    return fs.existsSync(dir) ? verify(dir) : null;
  }
  function getByFileId(id) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw fail(400, '图片 fileId 不合法');
    const original = byFileId.get(id);
    return original ? get('img', original) : null;
  }
  /* 列出本机原文件里的所有图片（常用资源 / 图片资源上传的），给管理面板统一展示 */
  function listImages() {
    return Array.from(images.values()).sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  }
  function put(kind, id, bytes, options = {}) {
    validate(kind, id);
    const digest = digestHeader(options.sha256);
    if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes);
    if (bytes.length > LIMITS[kind]) throw fail(413, '原文件超过大小上限');
    if (sha256(bytes) !== digest) throw fail(400, '原文件 SHA256 不匹配');
    recoverPending();
    const fileId = kind === 'img' ? checkCollision(id) : undefined;
    const old = get(kind, id);
    if (old) {
      if (old.rec.size !== bytes.length || old.rec.sha256 !== digest || !old.bytes.equals(bytes)) throw fail(409, '同一编号内容不同，原文件不可覆盖');
      return old.rec;
    }
    const rec = { kind, id, name: String(options.name || id).replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 255),
      type: safeMime(bytes), size: bytes.length, sha256: digest, at: Date.now() };
    if (fileId) rec.fileId = fileId;
    const stage = path.join(root, '.pending-' + crypto.randomBytes(16).toString('hex'));
    fs.mkdirSync(stage);
    syncDir(root);
    writeAtomic(path.join(stage, 'content'), bytes);
    writeChecked(path.join(stage, 'record.json'), rec);
    install(stage);
    return get(kind, id).rec;
  }
  /* 物理删除一份原件。只给「确认没有任何引用」的受控清理用（见 /api/files/purge）：
     先按 verify 校验目录完整，避免把异常目录当成待删文件。 */
  function remove(kind, id) {
    validate(kind, id);
    const dir = location(kind, id);
    if (!fs.existsSync(dir)) return false;
    const got = verify(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    syncDir(root);
    if (got.rec.kind === 'img') {
      if (byFileId.get(got.rec.fileId) === got.rec.id) byFileId.delete(got.rec.fileId);
      images.delete(got.rec.id);
    }
    return true;
  }
  return { root, get, getByFileId, listImages, put, remove, checkCollision, limits: LIMITS };
}

module.exports = { createFileStore, ID, LIMITS, validate, digestHeader, imageId, safeMime, responseHeaders };
