'use strict';

const fs = require('fs');
const path = require('path');
const { sha256, safeVersion, fail, syncDir, writeAtomic, writeChecked, readChecked } = require('./store.js');
const { ID, validate, imageId, safeMime } = require('./files.js');
let engine;
function sqlEngine() { return engine || (engine = require('../vendor/sql-asm.js')()); }
function fullBackup() {
  try {
    const api = require('../fullbackup.js');
    if (typeof api.references !== 'function' || typeof api.remap !== 'function') throw new Error('incomplete');
    return api;
  } catch (e) { throw fail(503, 'FullBackup references/remap 尚未就绪：' + e.message); }
}
const quote = name => '"' + name.replace(/"/g, '""') + '"';
const rows = (db, sql) => { const r = db.exec(sql); return r.length ? r[0].values : []; };

// No schema creation/upgrades, defaults, skipped bad rows, or import from the client.
function extract(db) {
  const data = Object.create(null), tables = [];
  for (const [name] of rows(db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")) {
    const columns = rows(db, 'PRAGMA table_info(' + quote(name) + ')').map(r => r[1]);
    if (name === 'meta') {
      data.meta = Object.create(null);
      if (!columns.includes('key') || !columns.includes('value')) throw fail(409, 'meta 表结构不支持');
      for (const [key, value] of rows(db, 'SELECT key,value FROM meta')) {
        try { data.meta[key] = JSON.parse(value); } catch (_) { data.meta[key] = value; }
      }
      data.credVault = data.meta.cred_vault;
      data.demoVersion = data.meta.demo_version;
      data.templatesSeeded = data.meta.templates_seeded === 1;
    } else if (columns.includes('data')) {
      if (!columns.includes('id')) throw fail(409, '业务表缺少 id：' + name);
      const records = rows(db, 'SELECT id,data FROM ' + quote(name)).map(([id, raw]) => {
        let value;
        try { value = JSON.parse(raw); } catch (_) { throw fail(409, '业务 JSON 损坏：' + name); }
        return { id, raw, value };
      });
      data[name] = records.map(r => r.value);
      tables.push({ name, records });
    }
  }
  return { data, tables };
}

function createMigration(dataDir, store, files, mdimg) {
  const root = path.join(path.resolve(dataDir), 'migration');
  fs.mkdirSync(root, { recursive: true });
  syncDir(path.dirname(root));
  function batchDir(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw fail(400, '批次编号不合法');
    return path.join(root, sha256('batch:' + id));
  }
  const stateFile = id => path.join(batchDir(id), 'batch.json');
  const intentFile = id => path.join(batchDir(id), 'intent.json');
  const candidateFile = id => path.join(batchDir(id), 'candidate.sqlite');
  function load(id) {
    if (!fs.existsSync(stateFile(id))) throw fail(404, '迁移批次不存在');
    const batch = readChecked(stateFile(id));
    if (batch.id !== id || !Array.isArray(batch.files)) throw fail(409, '批次记录损坏');
    return batch;
  }
  function save(batch) { writeChecked(stateFile(batch.id), batch); return batch; }
  function done(batch, intent) {
    batch.state = 'committed'; batch.version = intent.targetVersion; batch.changed = intent.changed;
    delete batch.error;
    return save(batch);
  }
  function uncertain(batch, message) {
    batch.state = 'uncertain'; batch.error = message;
    return save(batch);
  }
  function reconcile(batch) {
    if (batch.state === 'committed' || !fs.existsSync(intentFile(batch.id))) return batch;
    const intent = readChecked(intentFile(batch.id));
    if (intent.id !== batch.id || !safeVersion(intent.expectedVersion) ||
        intent.mappingHash !== sha256(JSON.stringify(batch.files)) ||
        intent.targetVersion !== intent.expectedVersion + (intent.changed ? 1 : 0)) throw fail(409, '迁移提交意图损坏');
    const cur = store.snapshot(); // Also resolves an interrupted DB journal before examining it.
    if (intent.changed) {
      const receipt = store.receipt(intent.targetVersion);
      if (receipt && receipt.transaction === intent.transaction && receipt.sha256 === intent.sha256) return done(batch, intent);
    } else if (cur.version === intent.expectedVersion && cur.sha256 === intent.baseSha256) return done(batch, intent);
    if (cur.version === intent.targetVersion && cur.sha256 === intent.sha256 && intent.changed) return done(batch, intent);
    if (cur.version !== intent.expectedVersion || cur.sha256 !== intent.baseSha256) {
      return uncertain(batch, '当前数据库不是迁移基础版本，不能确认提交；未重放或覆盖新编辑');
    }
    batch.state = 'prepared'; delete batch.error;
    return save(batch);
  }
  function get(id) { return reconcile(load(id)); }
  function create(id, source) {
    const dir = batchDir(id);
    if (typeof source !== 'string' || source.length > 4096) throw fail(400, 'source 必须是字符串（最多 4096 字符）');
    if (fs.existsSync(stateFile(id))) {
      const old = get(id);
      if (old.source !== source) throw fail(409, '批次编号已用于另一来源');
      return old;
    }
    fs.mkdirSync(dir, { recursive: true }); syncDir(root);
    return save({ id, source, state: 'staged', files: [], createdAt: Date.now() });
  }
  function put(batchId, kind, id, bytes, options) {
    validate(kind, id);
    const batch = get(batchId), old = batch.files.find(r => r.kind === kind && r.id === id);
    if (batch.state !== 'staged' && !old) throw fail(409, '批次已进入提交阶段，不能再添加文件');
    const rec = files.put(kind, id, bytes, options);
    if (old) {
      if (old.sha256 !== rec.sha256 || old.size !== rec.size || old.fileId !== rec.fileId) throw fail(409, '批次映射冲突');
      return rec;
    }
    batch.files.push(rec);
    save(batch);
    return rec;
  }
  function verifiedMapping(batch) {
    const mapping = new Map();
    for (const ref of batch.files) {
      const got = files.get(ref.kind, ref.id);
      if (!got || got.rec.sha256 !== ref.sha256 || got.rec.size !== ref.size || got.rec.fileId !== ref.fileId) throw fail(409, '批次原文件未通过校验');
      if (ref.kind === 'img') {
        files.checkCollision(ref.id);
        mapping.set('img:' + ref.id, { kind: 'file', id: ref.fileId });
      }
    }
    return mapping;
  }
  async function inventory() {
    const SQL = await sqlEngine(), api = fullBackup(), cur = store.snapshot();
    const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
    try {
      const { data } = extract(db), refs = api.references(data);
      const demos = [];
      for (const asset of data.assets || []) for (const r of (asset && asset.licenses) || []) if (r && r.demo === true) demos.push({ ...r, kind: 'license' });
      for (const r of data.attachments || []) if (r && r.demo === true) demos.push({ ...r, kind: 'attachment' });
      const counts = { ready: 0, missing: 0, demo: 0, conflict: 0 };
      const out = refs.map(ref => {
        const item = { kind: ref.kind, id: ref.id, name: ref.name || ref.id, type: ref.type || 'application/octet-stream', status: 'missing' };
        try {
          let rec;
          if (ref.kind === 'file') {
            if (!/^[a-f0-9]{16}$/.test(ref.id)) throw fail(409, '无效 file 引用');
            const legacy = mdimg.get(ref.id), original = files.getByFileId(ref.id);
            if (legacy) {
              const bytes = fs.readFileSync(legacy.file);
              if (bytes.length !== legacy.rec.size) throw fail(409, '旧图片大小不匹配');
              if (original) throw fail(409, '旧图片与新原文件编号碰撞');
              rec = { size: bytes.length, sha256: sha256(bytes), fileId: ref.id, type: safeMime(bytes) };
            } else rec = original && original.rec;
          } else {
            validate(ref.kind, ref.id);
            if (ref.kind === 'img') { item.fileId = imageId(ref.id); files.checkCollision(ref.id); }
            const got = files.get(ref.kind, ref.id);
            rec = got && got.rec;
          }
          if (rec) Object.assign(item, { status: 'ready', size: rec.size, sha256: rec.sha256, type: rec.type }, rec.fileId ? { fileId: rec.fileId } : {});
        } catch (_) { item.status = 'conflict'; }
        counts[item.status]++;
        return item;
      });
      const seen = new Set();
      for (const ref of demos) {
        const key = ref.kind + ':' + ref.id;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: ref.kind, id: ref.id, name: ref.name || ref.id, type: ref.type || 'application/octet-stream', status: 'demo' });
        counts.demo++;
      }
      return { version: cur.version, refs: out, counts };
    } finally { db.close(); }
  }
  // Use the shared exact Markdown token parser, but explicitly protect entity IDs.
  function remapValue(value, mapping, api) {
    if (typeof value === 'string') return api.remap(value, mapping);
    if (!value || typeof value !== 'object') return value;
    for (const key of Object.keys(value)) {
      if (key === 'id' || /(?:Id|Ids|_id|_ids)$/.test(key)) continue;
      value[key] = remapValue(value[key], mapping, api);
    }
    return value;
  }
  async function commit(id, expectedVersion) {
    if (!safeVersion(expectedVersion)) throw fail(400, 'expectedVersion 必须是非负安全整数');
    // Await engine before reading mutable state: simultaneous submissions then serialize
    // in this synchronous section, including the filesystem CAS and completed marker.
    const SQL = await sqlEngine(), api = fullBackup();
    let batch = get(id);
    if (batch.state === 'committed') return { ok: true, state: batch.state, version: batch.version, changed: batch.changed };
    if (batch.state === 'uncertain') throw fail(409, batch.error);
    let intent;
    if (fs.existsSync(intentFile(id))) {
      intent = readChecked(intentFile(id));
      if (intent.expectedVersion !== expectedVersion) throw fail(409, '已准备提交的版本不可更改');
    } else {
      const cur = store.snapshot();
      if (cur.version !== expectedVersion) throw Object.assign(fail(409, '数据库版本已变化'), { version: cur.version });
      const mapping = verifiedMapping(batch);
      const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
      let changed = false, candidate;
      try {
        const { tables } = extract(db);
        const edits = [];
        for (const table of tables) for (const row of table.records) {
          const before = JSON.stringify(row.value);
          const after = JSON.stringify(remapValue(row.value, mapping, api));
          if (after !== before) edits.push({ table: table.name, row, after });
        }
        if (edits.length && rows(db, "SELECT name FROM sqlite_master WHERE type='trigger'").length) throw fail(409, '数据库含触发器，无法保证只修改图片引用');
        db.run('BEGIN');
        for (const edit of edits) db.run('UPDATE ' + quote(edit.table) + ' SET data=? WHERE id=? AND data=?', [edit.after, edit.row.id, edit.row.raw]);
        db.run('COMMIT');
        changed = edits.length > 0;
        candidate = changed ? Buffer.from(db.export()) : cur.bytes;
      } finally { db.close(); }
      intent = { id, expectedVersion, baseSha256: cur.sha256, targetVersion: expectedVersion + (changed ? 1 : 0),
        changed, sha256: candidate ? sha256(candidate) : null, size: candidate ? candidate.length : 0,
        transaction: 'migration:' + id, mappingHash: sha256(JSON.stringify(batch.files)), files: batch.files };
      if (!safeVersion(intent.targetVersion)) throw fail(409, '数据库版本已达上限');
      if (candidate) writeAtomic(candidateFile(id), candidate);
      writeChecked(intentFile(id), intent);
      batch.state = 'prepared'; save(batch);
    }
    verifiedMapping(batch);
    const cur = store.snapshot();
    if (cur.version !== intent.expectedVersion || cur.sha256 !== intent.baseSha256) throw fail(409, '迁移 CAS 冲突');
    if (intent.changed) {
      const bytes = fs.readFileSync(candidateFile(id));
      if (bytes.length !== intent.size || sha256(bytes) !== intent.sha256) throw fail(409, '迁移候选快照校验失败');
      const result = store.write(bytes, { expectVersion: expectedVersion, by: 'migration', transaction: intent.transaction });
      if (!result.ok) throw fail(409, result.error || '迁移 CAS 冲突');
    }
    batch = done(batch, intent);
    return { ok: true, state: 'committed', version: batch.version, changed: batch.changed };
  }
  // Reconcile explicit past intents only; never discover/import browser originals on boot.
  for (const name of fs.readdirSync(root)) if (/^[a-f0-9]{64}$/.test(name)) {
    const file = path.join(root, name, 'batch.json');
    if (fs.existsSync(file)) {
      const batch = readChecked(file);
      if (batchDir(batch.id) !== path.dirname(file)) throw fail(409, '批次路径不符');
      reconcile(batch);
    }
  }
  async function submit(id, expectedVersion) {
    try { return await commit(id, expectedVersion); }
    catch (e) {
      if (e.status) throw e;
      throw fail(409, '迁移提交状态不确定，请查询批次后重试：' + e.message);
    }
  }
  return { create, get, put, commit: submit, inventory, root };
}

module.exports = { createMigration, extract };
