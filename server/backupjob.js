/* ============================================================================
 * server/backupjob.js —— 服务端每日完整备份（页面关着也跑）
 *
 * 与浏览器 BackupCenter 同一套语义，但权威数据在服务端：
 *   · 每天到点跑一次（默认 18:00，可配），同日成功不重复；
 *   · 失败 30 分钟后重试，状态落盘，重启接着算；
 *   · 完整包 = 当前 SQLite 快照 + 全部被引用原文件（license/attachment/img/file），
 *     缺任何一份原件就整体失败，绝不产出「看起来完整」的缺件包；
 *   · 新包先内存校验、写临时文件、读回逐字节比对，确认后才替换同日旧包；
 *   · 保留份数可配（1–365，默认 7），只清理本任务命名空间
 *     workbench-full-YYYYMMDD.zip，且只在新包确认落盘后才动旧文件。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { sha256, writeAtomic, syncDir } = require('./store.js');
const { extract } = require('./migration.js');
const { safeMime } = require('./files.js');

const NAME = /^workbench-full-(\d{8})\.zip$/;
const RETRY_MS = 30 * 60 * 1000;
const TICK_MS = 30 * 1000;

function createBackupJob(options) {
  const { dataDir, store, files, mdimg, settings, log } = options;
  const now = options.now || (() => new Date());
  const FullBackup = options.FullBackup || require('../fullbackup.js');
  let engine;
  const sqlEngine = () => engine || (engine = require('../vendor/sql-asm.js')());
  const root = path.join(path.resolve(dataDir), 'full-backups');
  const stateFile = path.join(dataDir, 'backup-state.json');
  fs.mkdirSync(root, { recursive: true });
  let state = { lastDay: '', lastOkAt: 0, lastError: '', nextRetryAt: 0 };
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* 首次运行 */ }
  let running = false, timer = 0;

  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate());
  function saveState() {
    try { writeAtomic(stateFile, JSON.stringify(state)); }
    catch (e) { if (log) log('备份状态写入失败：' + e.message); }
  }
  function config() { return settings.get().backup; }
  function dueAt(d, time) {
    const [h, m] = time.split(':').map(Number);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0);
  }
  function nextRunAt() {
    const cfg = config();
    if (!cfg.enabled) return 0;
    const n = now();
    if (state.lastDay === dayKey(n)) { const t = new Date(n); t.setDate(t.getDate() + 1); return dueAt(t, cfg.time).getTime(); }
    const today = dueAt(n, cfg.time);
    if (n < today) return today.getTime();
    if (state.nextRetryAt && n.getTime() < state.nextRetryAt) return state.nextRetryAt;
    return n.getTime();
  }

  /* 收集当前快照引用的全部原件；缺件整体失败，不产缺件包 */
  async function build(snapshot) {
    const SQL = await sqlEngine();
    const db = new SQL.Database(snapshot.bytes);
    let refs;
    try { refs = FullBackup.references(extract(db).data); } finally { db.close(); }
    const out = [], missing = [];
    for (const ref of refs) {
      let bytes = null, type = '';
      if (ref.kind === 'file') {
        const legacy = mdimg.get(ref.id);
        if (legacy) bytes = fs.readFileSync(legacy.file);
        else { const got = files.getByFileId(ref.id); if (got) { bytes = got.bytes; type = got.rec.type; } }
      } else {
        const got = files.get(ref.kind, ref.id);
        if (got) { bytes = got.bytes; type = got.rec.type; }
      }
      if (!bytes) { missing.push((ref.name || ref.id) + '（' + ref.kind + ':' + ref.id + '）'); continue; }
      out.push({ kind: ref.kind, id: ref.id, name: ref.name || ref.id,
        type: type || safeMime(bytes), mime: type || safeMime(bytes), bytes: new Uint8Array(bytes) });
    }
    if (missing.length) throw new Error('缺少 ' + missing.length + ' 份原文件，未生成完整备份：' + missing.join('、'));
    return FullBackup.pack(new Uint8Array(snapshot.bytes), out);
  }

  /* 校验候选包：解包、引用覆盖、数据库字节与快照完全一致 */
  async function verify(bytes, snapshot) {
    const bundle = await FullBackup.unpack(bytes);
    if (sha256(bundle.database) !== sha256(snapshot.bytes)) throw new Error('备份读回与数据库快照不一致');
    const SQL = await sqlEngine();
    const db = new SQL.Database(bundle.database);
    try { FullBackup.assertReferences(extract(db).data, bundle.files); } finally { db.close(); }
  }

  function list() {
    return fs.readdirSync(root).filter(n => NAME.test(n)).sort().reverse().map(n => {
      const st = fs.statSync(path.join(root, n));
      return { name: n, size: st.size, at: Math.round(st.mtimeMs) };
    });
  }
  /* 只清理本任务命名空间；新包确认落盘后才调用 */
  function prune(keep) {
    const old = list().slice(keep);
    const failed = [];
    for (const f of old) {
      try { fs.unlinkSync(path.join(root, f.name)); } catch (e) { failed.push(f.name); }
    }
    if (failed.length && log) log('备份保留清理失败（保留旧文件）：' + failed.join('、'));
    return failed;
  }

  async function run(manual) {
    if (running) return { ok: false, busy: true };
    running = true;
    const n = now(), day = dayKey(n);
    try {
      const snapshot = store.snapshot();
      if (!snapshot.bytes) {
        state.lastError = ''; state.nextRetryAt = 0;
        state.lastDay = day; state.lastResult = 'empty';
        saveState();
        return { ok: true, skipped: 'empty' };
      }
      const bytes = await build(snapshot);
      await verify(bytes, snapshot);
      const name = 'workbench-full-' + day + '.zip';
      const tmp = path.join(root, '.' + name + '.tmp-' + process.pid);
      writeAtomic(tmp, bytes);
      try {
        const readBack = fs.readFileSync(tmp);
        if (sha256(readBack) !== sha256(bytes)) throw new Error('备份临时文件读回校验失败');
        await verify(new Uint8Array(readBack), snapshot);
        fs.renameSync(tmp, path.join(root, name));
        syncDir(root);
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch (_) { /* 临时文件残留不影响旧包 */ }
        throw e;
      }
      const pruneFailed = prune(config().keep);
      state.lastDay = day; state.lastOkAt = Date.now(); state.lastError = '';
      state.nextRetryAt = 0; state.lastResult = 'ok'; state.lastName = name;
      saveState();
      if (log) log('每日完整备份成功：' + name + '（' + bytes.length + ' 字节）' + (manual ? '［手动］' : ''));
      return { ok: true, name, size: bytes.length, warning: pruneFailed.length ? '部分旧备份清理失败：' + pruneFailed.join('、') : '' };
    } catch (e) {
      state.lastError = String((e && e.message) || e);
      state.nextRetryAt = now().getTime() + RETRY_MS;
      saveState();
      if (log) log('每日完整备份失败：' + state.lastError);
      return { ok: false, error: state.lastError };
    } finally { running = false; }
  }

  function tick() {
    const cfg = config();
    if (!cfg.enabled || running) return;
    const n = now();
    if (state.lastDay === dayKey(n)) return;
    if (n < dueAt(n, cfg.time)) return;
    if (state.nextRetryAt && n.getTime() < state.nextRetryAt) return;
    run(false).catch(() => {});
  }
  function start() {
    if (!timer) timer = setInterval(tick, TICK_MS);
    if (timer.unref) timer.unref();
  }
  function stop() { if (timer) { clearInterval(timer); timer = 0; } }

  function status() {
    const cfg = config();
    const rel = path.relative(path.join(path.resolve(dataDir), '..'), root);
    return {
      enabled: cfg.enabled, time: cfg.time, keep: cfg.keep,
      lastDay: state.lastDay, lastOkAt: state.lastOkAt, lastError: state.lastError,
      lastResult: state.lastResult || '', lastName: state.lastName || '',
      nextRunAt: nextRunAt(), running,
      dir: rel && !rel.startsWith('..') ? rel.replace(/\\/g, '/') : root,
      files: list()
    };
  }
  function file(name) {
    if (!NAME.test(String(name || ''))) return null;
    const file = path.join(root, name);
    return fs.existsSync(file) ? { file, name } : null;
  }

  /* 只读恢复演练：把包解开、逐字节验 SHA-256、验引用完整性、数一遍表和行数，
     全程不写当前数据库。用来回答「这份备份现在真能恢复吗」，
     而不是等到真的丢数据时才发现包是坏的。 */
  async function verifyFile(name) {
    const got = file(name);
    if (!got) throw Object.assign(new Error('备份不存在或文件名不合法'), { status: 404 });
    const bytes = new Uint8Array(fs.readFileSync(got.file));
    const bundle = await FullBackup.unpack(bytes);
    const SQL = await sqlEngine();
    const db = new SQL.Database(bundle.database);
    let tables = 0, rows = 0, names = [];
    try {
      const data = extract(db).data;
      FullBackup.assertReferences(data, bundle.files);
      names = Object.keys(data).filter(k => Array.isArray(data[k])).sort();
      for (const key of names) { tables++; rows += data[key].length; }
    } finally { db.close(); }
    const st = fs.statSync(got.file);
    return {
      ok: true, name: got.name, size: st.size, at: Math.round(st.mtimeMs),
      files: bundle.files.length, tables, rows, tablesList: names,
      databaseSize: bundle.database.length,
      databaseSha256: sha256(bundle.database),
      exportedAt: (bundle.manifest && bundle.manifest.exportedAt) || ''
    };
  }

  return { start, stop, tick, run, status, file, verifyFile, root, stateFile };
}

module.exports = { createBackupJob, NAME };