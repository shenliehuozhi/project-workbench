/* ============================================================================
 * server/store.js —— 服务端数据文件读写（零依赖）
 *
 * 只干一件事：把浏览器里 sql.js 导出的那份 SQLite 文件字节，可靠地落到磁盘。
 *
 * 设计要点：
 *   1. 原子写：先写 .tmp 再 rename，进程被杀不会留下半个文件。
 *   2. 版本号：每次写入 +1，随 GET 返回、PUT 校验。两个标签页同时改时，
 *      后写的那次会拿到 409 而不是静默覆盖别人的数据。
 *   3. 备份轮转：写之前如果距上次备份超过 10 分钟，先把旧文件复制一份到
 *      data/backups/，只保留最近 20 份。数据库坏了能直接回滚。
 *   4. 读取带缓存：同一版本反复 GET（比如刷新页面）不再读盘。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const crypto = require('crypto');
const KEEP_BACKUPS = 20;
const BACKUP_GAP_MS = 10 * 60 * 1000;

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const safeVersion = v => Number.isSafeInteger(v) && v >= 0;
function fail(status, message) { return Object.assign(new Error(message), { status }); }

// Windows Node cannot open directory handles for fsync. File fsync and
// same-volume rename remain mandatory; never swallow file I/O errors.
function syncDir(dir) {
  let fd;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); }
  catch (e) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EINVAL', 'EISDIR', 'EBADF'].includes(e.code)) throw e;
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}
function writeAtomic(target, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  const tmp = target + '.tmp-' + crypto.randomBytes(8).toString('hex');
  const fd = fs.openSync(tmp, 'wx');
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(tmp, target);
  syncDir(path.dirname(target));
}
function writeChecked(target, value) {
  const payload = JSON.stringify(value);
  writeAtomic(target, JSON.stringify({ payload, sha256: sha256(payload) }));
}
function readChecked(target) {
  const doc = JSON.parse(fs.readFileSync(target, 'utf8'));
  if (typeof doc.payload !== 'string' || sha256(doc.payload) !== doc.sha256) throw fail(409, '持久记录校验失败');
  return JSON.parse(doc.payload);
}
/* 提交日志收尾不能依赖 unlink：沙箱 / 安全软件可能拦截删除（会连带把 /api/db 打成 500）。
   改成把日志改名成 .done 留在原地，既不丢审计痕迹，也不会触发删除保护。 */
function retireDurable(file) {
  if (!fs.existsSync(file)) return;
  fs.renameSync(file, file + '.done');
  syncDir(path.dirname(file));
}

function createStore(dir) {
  dir = path.resolve(dir);
  const file = path.join(dir, 'workbench.sqlite');
  const metaFile = path.join(dir, 'meta.json');
  const backupDir = path.join(dir, 'backups');
  const receiptDir = path.join(dir, 'db-receipts');
  const intentFile = path.join(dir, 'db-intent.json');
  const candidateFile = path.join(dir, 'db-candidate.sqlite');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(receiptDir, { recursive: true });
  syncDir(dir);
  let meta, cache = null, lastBackupAt = 0;
  const initial = () => ({ version: 0, savedAt: 0, size: 0, by: '', rows: 0, sha256: null });
  const diskHash = () => fs.existsSync(file) ? sha256(fs.readFileSync(file)) : null;
  const receiptPath = version => path.join(receiptDir, String(version) + '.json');

  function receipt(version) {
    if (!safeVersion(version)) throw fail(400, '版本号不合法');
    return fs.existsSync(receiptPath(version)) ? readChecked(receiptPath(version)) : null;
  }
  function saveReceipt(next) {
    const old = receipt(next.version);
    if (old) {
      if (JSON.stringify(old) !== JSON.stringify(next)) throw fail(409, '版本收据冲突，拒绝覆盖');
    } else writeChecked(receiptPath(next.version), next);
  }
  function loadMeta() {
    if (fs.existsSync(metaFile)) {
      meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (!meta || !safeVersion(meta.version)) throw fail(409, '数据库版本元信息损坏');
    } else {
      // Receipts prove accepted writes; never silently reset their version to 1.
      const versions = fs.readdirSync(receiptDir).filter(n => /^[0-9]+\.json$/.test(n)).map(n => Number(n.slice(0, -5)));
      meta = versions.length ? receipt(Math.max(...versions)) : initial();
    }
    const acceptedVersions = fs.readdirSync(receiptDir).filter(n => /^[0-9]+\.json$/.test(n)).map(n => Number(n.slice(0, -5)));
    const latest = acceptedVersions.reduce((max, n) => Math.max(max, n), 0);
    if (latest > meta.version) {
      const accepted = receipt(latest);
      if (accepted.sha256 !== diskHash()) throw fail(409, '已接受版本高于当前文件，拒绝回退');
      meta = accepted;
      writeAtomic(metaFile, JSON.stringify(meta));
    }
  }
  function recover() {
    loadMeta();
    if (fs.existsSync(intentFile)) {
      const intent = readChecked(intentFile), next = intent.next;
      if (!next || !safeVersion(intent.expectedVersion) || next.version !== intent.expectedVersion + 1 ||
          !/^[a-f0-9]{64}$/.test(next.sha256) || !safeVersion(next.size)) throw fail(409, '数据库提交意图损坏');
      const hash = diskHash();
      if (meta.version > next.version) {
        // A stale journal can never replace a later accepted database.
        const accepted = receipt(meta.version);
        if (!accepted || accepted.sha256 !== hash || meta.sha256 !== hash) throw fail(409, '数据库恢复状态不确定');
      } else {
        if (meta.version !== intent.expectedVersion && meta.version !== next.version) throw fail(409, '数据库恢复版本冲突');
        if (meta.version === next.version && (hash !== next.sha256 || meta.sha256 !== next.sha256)) throw fail(409, '数据库恢复校验冲突');
        if (meta.version === intent.expectedVersion && hash !== intent.baseSha256 && hash !== next.sha256) throw fail(409, '数据库恢复拒绝覆盖未知内容');
        const bytes = fs.readFileSync(candidateFile);
        if (bytes.length !== next.size || sha256(bytes) !== next.sha256) throw fail(409, '数据库候选快照校验失败');
        if (hash !== next.sha256) writeAtomic(file, bytes);
        writeAtomic(metaFile, JSON.stringify(next));
        saveReceipt(next);
        meta = next;
      }
      retireDurable(intentFile);
      retireDurable(candidateFile);
      cache = null;
    }
    const hash = diskHash();
    if (meta.sha256 !== undefined && meta.version > 0 && meta.sha256 !== hash) throw fail(409, '数据库内容与版本校验不一致');
    if (hash && (!meta.version || meta.sha256 === undefined)) {
      meta = Object.assign(initial(), meta, { version: meta.version || 1, size: fs.statSync(file).size, sha256: hash });
      writeAtomic(metaFile, JSON.stringify(meta));
      saveReceipt(meta);
    }
    if (!hash && meta.version) throw fail(409, '数据库文件缺失，拒绝重置版本');
    return meta;
  }
  function rotateBackup() {
    if (!fs.existsSync(file) || Date.now() - lastBackupAt < BACKUP_GAP_MS) return;
    lastBackupAt = Date.now();
    try {
      const name = 'workbench-' + new Date(lastBackupAt).toISOString().replace(/[^0-9]/g, '') + '.sqlite';
      fs.copyFileSync(file, path.join(backupDir, name));
      const list = fs.readdirSync(backupDir).filter(f => /^workbench-.*\.sqlite$/.test(f)).sort();
      while (list.length > KEEP_BACKUPS) fs.unlinkSync(path.join(backupDir, list.shift()));
    } catch (_) { /* Existing best-effort rotation, independent of commit durability. */ }
  }
  function read() {
    recover();
    if (!meta.version) return null;
    if (!cache || cache.version !== meta.version) cache = { version: meta.version, bytes: fs.readFileSync(file) };
    return { version: cache.version, bytes: Buffer.from(cache.bytes) };
  }
  function snapshot() {
    const cur = read();
    return { version: meta.version, sha256: meta.sha256, bytes: cur ? cur.bytes : null };
  }
  function write(bytes, opts = {}) {
    recover();
    if (!safeVersion(opts.expectVersion)) return { ok: false, error: '必须提供安全整数 expectVersion', status: 428 };
    if (opts.expectVersion !== meta.version) return { ok: false, conflict: true, version: meta.version };
    if (meta.version === Number.MAX_SAFE_INTEGER) throw fail(409, '数据库版本已达上限');
    if (!bytes || !bytes.length) return { ok: false, error: '数据为空' };
    bytes = Buffer.from(bytes);
    if (bytes.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') return { ok: false, error: '不是 SQLite 数据库文件' };
    const next = Object.assign({}, meta, { version: meta.version + 1, savedAt: Date.now(), size: bytes.length,
      by: opts.by || '', sha256: sha256(bytes), transaction: opts.transaction || null });
    if (opts.rows != null) next.rows = opts.rows;
    rotateBackup();
    writeAtomic(candidateFile, bytes);
    writeChecked(intentFile, { expectedVersion: meta.version, baseSha256: meta.sha256, next });
    recover();
    cache = { version: meta.version, bytes };
    return { ok: true, version: meta.version, size: meta.size };
  }
  function info() {
    recover();
    return { version: meta.version, savedAt: meta.savedAt, size: meta.size, rows: meta.rows,
      sha256: meta.sha256, exists: !!meta.version, file: path.basename(file) };
  }
  function backups() {
    return fs.readdirSync(backupDir).filter(f => /^workbench-[A-Za-z0-9_-]+\.sqlite$/.test(f)).sort().reverse().map(f => {
      const st = fs.statSync(path.join(backupDir, f));
      return { name: f, size: st.size, at: Math.round(st.mtimeMs) };
    });
  }
  function restore(name, opts = {}) {
    if (!safeVersion(opts.expectVersion)) throw fail(428, '恢复备份必须提供 expectVersion');
    if (!/^workbench-[A-Za-z0-9_-]+\.sqlite$/.test(String(name || ''))) throw fail(400, '备份文件名不合法');
    const target = path.join(backupDir, name);
    if (!fs.existsSync(target)) throw fail(404, '备份不存在');
    const result = write(fs.readFileSync(target), Object.assign({}, opts, { by: 'restore:' + name }));
    if (result.conflict) throw Object.assign(fail(409, '数据已被别人改过'), { version: result.version });
    if (!result.ok) throw fail(result.status || 400, result.error);
    return info();
  }
  recover();
  return { read, write, info, backups, restore, snapshot, receipt, recover, dir, file };
}

module.exports = { createStore, sha256, safeVersion, fail, syncDir, writeAtomic, writeChecked, readChecked };
