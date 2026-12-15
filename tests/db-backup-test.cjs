'use strict';
// Standalone: node tests/db-backup-test.cjs. Only temporary files and mocked HTTP/IDB are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const initSqlJs = require(path.resolve(__dirname, '../vendor/sql-asm.js'));
const CredVault = require(path.resolve(__dirname, '../credvault.js'));
const source = fs.readFileSync(path.resolve(__dirname, '../db.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const equalBytes = (actual, expected) => assert.deepEqual(Buffer.from(actual), Buffer.from(expected));
const tests = [];
const test = (name, run) => tests.push({ name, run });
let SQL, root, seedBytes, seedData, sequence = 0;

function response(status, body, headers = {}) {
  return {
    status, ok: status >= 200 && status < 300, redirected: false,
    headers: { get: name => Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null },
    json: async () => plain(body),
    arrayBuffer: async () => Uint8Array.from(body).buffer
  };
}
function environment({ server, protocol = 'http:', indexedDB, fastTimeout = false, noFetch = false } = {}) {
  const events = [];
  const context = vm.createContext({
    Uint8Array, ArrayBuffer, AbortController, console, clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, fastTimeout ? Math.min(ms, 15) : ms),
    location: { protocol }, indexedDB,
    initSqlJs: async () => SQL,
    fetch: noFetch ? undefined : server ? server.fetch : async () => { throw new Error('Unexpected HTTP request'); },
    document: { dispatchEvent: event => events.push(event) },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } }
  });
  vm.runInContext(source + '\nthis.database = DB;', context, { filename: 'db.js' });
  return { db: context.database, events };
}
function serverFixture(initial = seedBytes, version = 7) {
  const file = path.join(root, 'http-' + (++sequence) + '.sqlite');
  if (initial !== null) fs.writeFileSync(file, initial);
  const state = {
    file, version: initial === null ? 0 : version, calls: [], health: null, onGet: null, onPut: null,
    commit(bytes) { fs.writeFileSync(file, bytes); this.version++; },
    current() { return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : null; },
    ok() { return response(200, { ok: true, version: this.version }, { 'X-DB-Version': String(this.version) }); }
  };
  state.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    state.calls.push({ url, method, headers: options.headers, body: options.body && new Uint8Array(options.body) });
    if (url === '/api/health') return state.health ? state.health() : response(200, { app: 'project-workbench' });
    assert.equal(url, '/api/db');
    if (method === 'GET') {
      if (state.onGet) return state.onGet();
      const bytes = state.current();
      return bytes ? response(200, bytes, { 'X-DB-Version': String(state.version) }) : response(404, { error: 'missing' });
    }
    assert.equal(method, 'PUT');
    assert.equal(options.headers['X-WB-Protocol'], '2');
    assert.match(options.headers['X-DB-Version'], /^\d+$/);
    if (state.onPut) return state.onPut(options);
    assert.equal(Number(options.headers['X-DB-Version']), state.version);
    state.commit(options.body);
    return state.ok();
  };
  state.puts = () => state.calls.filter(call => call.method === 'PUT');
  state.gets = () => state.calls.filter(call => call.url === '/api/db' && call.method === 'GET');
  return state;
}
function idbFixture(initial = seedBytes) {
  const file = path.join(root, 'idb-' + (++sequence) + '.sqlite');
  if (initial !== null) fs.writeFileSync(file, initial);
  const state = { abort: false, readError: false, openError: false, writes: 0, file };
  state.api = {
    open() {
      if (state.openError) throw new Error('IDB open failure');
      const request = {};
      queueMicrotask(() => {
        request.result = {
          objectStoreNames: { contains: () => true }, close() {},
          transaction() {
            const tx = {
              objectStore: () => ({
                get() {
                  const req = {};
                  queueMicrotask(() => {
                    if (state.readError) { tx.onerror(); return; }
                    req.result = fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : undefined;
                    req.onsuccess(); tx.oncomplete();
                  });
                  return req;
                },
                put(bytes) {
                  state.writes++;
                  queueMicrotask(() => {
                    if (state.abort) { tx.onabort(); return; }
                    fs.writeFileSync(file, bytes); tx.oncomplete();
                  });
                }
              })
            };
            return tx;
          }
        };
        request.onsuccess();
      });
      return request;
    }
  };
  return state;
}
function mutate(bytes, sql, params) {
  const candidate = new SQL.Database(bytes);
  try { candidate.run(sql, params); return candidate.export(); } finally { candidate.close(); }
}
function stateOf(db) {
  return { bytes: db.exportFile(), savedAt: db.status.savedAt, rows: db.status.rows,
    size: db.status.size, tables: plain(db.status.tables), boot: db.status.boot };
}
function unchanged(db, before) {
  equalBytes(db.exportFile(), before.bytes);
  for (const key of ['savedAt', 'rows', 'size', 'boot']) assert.equal(db.status[key], before[key], key);
  assert.deepEqual(plain(db.status.tables), before.tables);
}
function edited(name = 'candidate') {
  const data = plain(seedData);
  data.projects[0].name = name;
  return data;
}
async function active(options = {}) {
  const server = serverFixture();
  const env = environment({ server, ...options });
  await env.db.load();
  return { ...env, server };
}

// Synchronous candidate operations and format validation.
test('inspect/encode are synchronous, isolated and preserve metadata and encrypted credentials', async () => {
  const { db, events, server } = await active();
  const before = stateOf(db), data = db.inspectFile(seedBytes);
  assert.equal(typeof data.then, 'undefined');
  assert.equal(data.meta.custom_backup_note, 'keep exact metadata');
  assert.deepEqual(plain(data.credVault), seedData.credVault);
  data.projects[0].name = 'inspected copy only';
  const encoded = db.encodeData(data);
  assert.ok(encoded instanceof Uint8Array);
  const decoded = db.inspectFile(encoded);
  assert.deepEqual(plain(decoded.meta), plain(data.meta));
  assert.equal(decoded.accounts[0].secret, seedData.accounts[0].secret);
  const key = await CredVault.unlock('backup-test-passphrase', decoded.credVault);
  assert.ok(key);
  assert.equal(await CredVault.decrypt(key, decoded.accounts[0].secret), 'not plaintext in SQLite');
  assert.equal(Buffer.from(encoded).includes(Buffer.from('not plaintext in SQLite')), false);
  unchanged(db, before);
  assert.equal(server.puts().length, 0);
  assert.equal(events.length, 0);
  const exported = db.exportFile(); exported.fill(0);
  unchanged(db, before);
});

test('candidate APIs require SQL initialization and reject non-byte files', async () => {
  const { db } = environment({ protocol: 'file:' });
  assert.throws(() => db.inspectFile(seedBytes), /初始化/);
  assert.throws(() => db.encodeData(seedData), /初始化/);
  await db.load();
  for (const bytes of [null, [], new ArrayBuffer(8), new Uint8Array(), new Uint8Array(100)])
    assert.throws(() => db.inspectFile(bytes));
});

test('corrupt headers, integrity, JSON, row IDs, metadata and schemas are rejected without mutation', async () => {
  const { db, events } = await active();
  const before = stateOf(db);
  const cases = [
    ['truncated', seedBytes.slice(0, 100)],
    ['NUL header', (() => { const bytes = seedBytes.slice(); bytes[15] = 1; return bytes; })()],
    ['broken btree', (() => { const bytes = seedBytes.slice(); bytes[100] = 0; return bytes; })()],
    ['bad JSON', mutate(seedBytes, "UPDATE projects SET data = '{' WHERE id = 'p1'")],
    ['JSON array', mutate(seedBytes, "UPDATE projects SET data = '[]'")],
    ['JSON null', mutate(seedBytes, "UPDATE projects SET data = 'null'")],
    ['missing id', mutate(seedBytes, 'UPDATE projects SET data = ?', [JSON.stringify({ name: 'no ID' })])],
    ['mismatched id', mutate(seedBytes, 'UPDATE projects SET data = ?', [JSON.stringify({ id: 'other' })])],
    ['vault JSON', mutate(seedBytes, "UPDATE meta SET value = '{' WHERE key = 'cred_vault'")],
    ['vault shape', mutate(seedBytes, "UPDATE meta SET value = '{}' WHERE key = 'cred_vault'")],
    ['vault null', mutate(seedBytes, "UPDATE meta SET value = 'null' WHERE key = 'cred_vault'")],
    ['bad savedAt', mutate(seedBytes, "UPDATE meta SET value = 'NaN' WHERE key = 'saved_at'")],
    ['bad flag', mutate(seedBytes, "UPDATE meta SET value = 'true' WHERE key = 'initialized'")],
    ['null meta', mutate(seedBytes, "INSERT INTO meta VALUES ('unknown', NULL)")],
    ['future schema', mutate(seedBytes, 'PRAGMA user_version = 99')],
    ['mismatched schema', mutate(seedBytes, "UPDATE meta SET value = '12' WHERE key = 'schema_version'")],
    ['missing meta', mutate(seedBytes, 'DROP TABLE meta')],
    ['missing core', mutate(seedBytes, 'DROP TABLE projects')],
    ['missing current table', mutate(seedBytes, 'DROP TABLE tickets')],
    ['missing data column', mutate(seedBytes, 'ALTER TABLE accounts RENAME COLUMN data TO broken')],
    ['missing projected column', mutate(seedBytes, 'ALTER TABLE accounts RENAME COLUMN username TO broken')],
    ['view instead of table', mutate(seedBytes, 'DROP TABLE accounts; CREATE VIEW accounts AS SELECT id, data FROM people')],
    ['trigger', mutate(seedBytes, 'CREATE TRIGGER bad AFTER INSERT ON projects BEGIN DELETE FROM accounts; END')],
    ['nonprimary ID', mutate(seedBytes, 'DROP TABLE people; CREATE TABLE people (id TEXT, name TEXT, dept TEXT, role TEXT, data TEXT NOT NULL)')]
  ];
  for (const [name, bytes] of cases) {
    assert.throws(() => db.inspectFile(bytes), undefined, name);
    unchanged(db, before);
  }
  assert.equal(events.length, 0);
});

test('legacy six-table schema is inspected without mutation and upgraded only by encoding', async () => {
  const { db } = await active();
  const optional = db.tables.filter(name => !['projects', 'plans', 'logs', 'assets', 'accounts', 'people'].includes(name));
  const legacy = mutate(seedBytes, optional.map(name => 'DROP TABLE ' + name).join(';') +
    "; PRAGMA user_version=1; UPDATE meta SET value='1' WHERE key='schema_version'");
  const data = db.inspectFile(legacy);
  assert.deepEqual(plain(data.tickets), []);
  const encoded = db.encodeData(data);
  assert.equal(db.inspectFile(encoded).meta.schema_version, '18');
  assert.throws(() => db.inspectFile(mutate(legacy, 'DROP TABLE accounts')));
});

test('v13 ticket table is read as legacy and re-encoded with the current support-case columns', async () => {
  const { db } = await active();
  const row = { id: 't-old', no: 'WO-1', projectId: 'p1', type: 'fault', status: 'open', priority: 'P2',
    title: '旧工单', slaHours: 8, openedAt: 1, responseAt: 2, closedAt: 0, updates: [] };
  const legacy = mutate(seedBytes,
    'DROP TABLE tickets; CREATE TABLE tickets (id TEXT PRIMARY KEY, project_id TEXT, asset_id TEXT, ' +
    'type TEXT, status TEXT, priority TEXT, assignee_id TEXT, opened_at TEXT, response_at TEXT, ' +
    'closed_at TEXT, sla_hours REAL, data TEXT NOT NULL); ' +
    "INSERT INTO tickets VALUES ('t-old','p1','','fault','open','P2','','1','2','0',8,'" +
    JSON.stringify(row).replace(/'/g, "''") + "')");
  const v13 = mutate(legacy, "PRAGMA user_version=13; UPDATE meta SET value='13' WHERE key='schema_version'");
  const data = db.inspectFile(v13);
  assert.equal(data.tickets.length, 1);
  assert.equal(data.tickets[0].no, 'WO-1');
  const encoded = db.encodeData(data);
  assert.equal(db.inspectFile(encoded).meta.schema_version, '18');
  const checked = new SQL.Database(encoded);
  try {
    const stmt = checked.prepare('PRAGMA table_info(tickets)'), cols = [];
    while (stmt.step()) cols.push(stmt.get()[1]);
    stmt.free();
    assert.ok(cols.includes('case_no') && cols.includes('vendor') && !cols.includes('priority'));
    assert.equal(JSON.parse(checked.exec('SELECT data FROM tickets')[0].values[0][0]).no, 'WO-1');
  } finally { checked.close(); }
});

test('v14 database without the resources table opens, and the table appears on the next save', async () => {
  const { db } = await active();
  /* 真实场景：老库（v14）里根本没有 resources 表 —— 打开不能报错，存一次要自动补表 */
  const v14 = mutate(seedBytes,
    "DROP TABLE resources; PRAGMA user_version=14; UPDATE meta SET value='14' WHERE key='schema_version'");
  const data = db.inspectFile(v14);
  assert.deepEqual(plain(data.resources), []);
  data.resources = [{ id: 'r1', kind: 'link', title: '堡垒机', url: 'https://10.0.0.8/', group: '内网',
    pinned: true, useCount: 2, updatedAt: 1 }];
  const encoded = db.encodeData(data);
  const back = db.inspectFile(encoded);
  assert.equal(back.meta.schema_version, '18');
  assert.equal(back.resources.length, 1);
  assert.equal(back.resources[0].title, '堡垒机');
  assert.equal(back.resources[0].group, '内网');
  const checked = new SQL.Database(encoded);
  try {
    const row = checked.exec("SELECT kind, title, grp, pinned, url FROM resources")[0].values[0];
    assert.deepEqual(row, ['link', '堡垒机', '内网', 1, 'https://10.0.0.8/']);
  } finally { checked.close(); }
});

test('invalid encoding is atomic, including duplicate IDs and projection errors', async () => {
  const { db, server } = await active();
  const before = stateOf(db);
  const inputs = [null, [], { projects: {} }, { projects: [null] }, { projects: [{ id: '' }] },
    { projects: [{ id: 'dup' }, { id: 'dup' }] }, { meta: { saved_at: 1 } }, { meta: { saved_at: 'bad' } },
    { credVault: {} }, { plans: [{ id: 'p', issueIds: {} }] }];
  for (const data of inputs) {
    assert.throws(() => db.encodeData(data));
    assert.equal(await db.save(data), false);
    unchanged(db, before);
  }
  const circular = {}; circular.self = circular;
  assert.equal(await db.save(circular), false);
  assert.equal(server.puts().length, 0);
  assert.equal(await db.save(edited()), true);
});

test('successful first save sends version 0 and protocol 2; restore/import install exact durable bytes', async () => {
  const server = serverFixture(null);
  const { db, events } = environment({ server });
  assert.equal(await db.load(), null);
  assert.equal(db.serverVersion(), 0);
  assert.equal(await db.save(seedData), true);
  assert.equal(server.puts()[0].headers['X-DB-Version'], '0');
  assert.equal(server.puts()[0].headers['X-WB-Protocol'], '2');
  assert.equal(db.serverVersion(), 1);
  assert.ok(db.status.savedAt > 42);
  equalBytes(db.exportFile(), server.current());
  assert.equal(db.status.rows, 3);
  const restore = db.encodeData(edited('restored'));
  assert.equal(await db.restoreFile(restore), true);
  equalBytes(db.exportFile(), restore);
  equalBytes(server.current(), restore);
  assert.equal(db.status.boot, 'imported');
  assert.equal((await db.load()).projects[0].name, 'restored');
  assert.equal(db.serverVersion(), 2);
  assert.equal(await db.importFile(seedBytes), true);
  equalBytes(server.current(), seedBytes);
  assert.equal(events.filter(event => event.type === 'db:saved').length, 3);
  assert.equal(await db.flush(), true);
});

test('failed save, clear and restore leave active bytes, metadata, timestamps and success events unchanged', async () => {
  const { db, server, events } = await active();
  const before = stateOf(db);
  server.onPut = () => response(500, { error: 'disk full' });
  assert.equal(await db.save(edited()), false);
  unchanged(db, before);
  assert.equal(await db.clear(), false);
  unchanged(db, before);
  await assert.rejects(db.restoreFile(db.encodeData(edited('restore fails'))), /HTTP 500/);
  unchanged(db, before);
  equalBytes(server.current(), before.bytes);
  assert.equal(db.status.mode, 'server');
  assert.equal(db.serverVersion(), 7);
  assert.equal(db.status.writeLocked, false);
  assert.equal(await db.flush(), false);
  assert.equal(server.puts().length, 3);
  assert.equal(server.gets().length, 1); // no blind retries or fallback reads on known rejection
  assert.equal(events.length, 0);
  server.onPut = null;
  assert.equal(await db.save(edited('after rejected restore')), true);
  assert.equal(db.status.error, '');
  assert.equal((await db.load()).projects[0].name, 'after rejected restore');
  assert.equal(await db.clear(), true);
  const cleared = await db.load();
  assert.ok(cleared); assert.equal(cleared.projects.length, 0);
  assert.equal(cleared.meta.custom_backup_note, seedData.meta.custom_backup_note);
  assert.deepEqual(plain(cleared.credVault), seedData.credVault);
});

test('save retains omitted metadata/vault and explicit null alone removes vault configuration', async () => {
  const { db } = await active();
  const data = edited('metadata omitted');
  delete data.meta; delete data.credVault;
  assert.equal(await db.save(data), true);
  let loaded = await db.load();
  assert.equal(loaded.meta.custom_backup_note, seedData.meta.custom_backup_note);
  assert.deepEqual(plain(loaded.credVault), seedData.credVault);
  assert.equal(loaded.accounts[0].secret, seedData.accounts[0].secret);
  loaded.credVault = null;
  assert.equal(await db.save(loaded), true);
  loaded = await db.load();
  assert.equal(loaded.credVault, null);
  assert.equal(Object.hasOwn(loaded.meta, 'cred_vault'), false);
});

test('existing or restored empty SQLite files are not mistaken for missing data and reseeded', async () => {
  const encoder = environment({ protocol: 'file:' }).db;
  await encoder.load();
  const empty = mutate(encoder.encodeData({}), 'DELETE FROM meta');
  const server = serverFixture(empty);
  const { db } = environment({ server });
  const loaded = await db.load();
  assert.ok(loaded);
  assert.equal(loaded.projects.length, 0);
  assert.equal(await db.restoreFile(empty), true);
  assert.ok(await db.load());
  equalBytes(db.exportFile(), empty);
});

test('409 freezes the original expected version and blocks save/clear/restore until page reload', async () => {
  const { db, server, events } = await active();
  const before = stateOf(db);
  server.onPut = () => response(409, { version: 8 }, { 'X-DB-Version': '8' });
  assert.equal(await db.save(edited('first')), false);
  assert.equal(await db.save(edited('second')), false);
  assert.equal(await db.clear(), false);
  await assert.rejects(db.restoreFile(seedBytes), error => error.conflict === true && !error.uncertain);
  await db.load();
  assert.equal(await db.save(edited('load is not reload')), false);
  assert.equal(server.puts().length, 1);
  assert.equal(server.puts()[0].headers['X-DB-Version'], '7');
  assert.equal(db.serverVersion(), 7);
  assert.equal(db.status.writeLocked, true);
  unchanged(db, before);
  assert.equal(events.filter(event => event.type === 'db:saved').length, 0);
  assert.equal(events.filter(event => event.type === 'db:conflict').length, 1);
});

test('401 flags auth, emits db:unauth and does NOT lock writes (re-login can save again)', async () => {
  const { db, server, events } = await active();
  const before = stateOf(db);
  const getsBefore = server.gets().length;   // load() 自己会用一次 GET
  server.onPut = () => response(401, { error: '请先登录' });
  assert.equal(await db.save(edited('unsaved edit')), false);
  assert.equal(db.status.lastError.auth, true);
  assert.equal(db.status.lastError.uncertain, undefined);
  assert.equal(db.status.writeLocked, false);
  assert.equal(db.serverVersion(), 7);
  unchanged(db, before);
  assert.equal(events.filter(event => event.type === 'db:unauth').length, 1);
  assert.equal(events.filter(event => event.type === 'db:saved').length, 0);
  assert.equal(server.gets().length, getsBefore);   // 401 不走「核对是否误提交」的 GET
  /* 会话恢复后（onPut 清空）同一页面能继续保存，不会被 401 卡死 */
  server.onPut = null;
  assert.equal(await db.save(edited('after re-login')), true);
  assert.equal(db.serverVersion(), 8);
  assert.equal(server.puts().length, 2);
});

test('reload re-reads durable bytes, advances version and clears conflict/uncertain locks', async () => {
  const { db, server } = await active();
  server.onPut = () => response(409, { version: 8 }, { 'X-DB-Version': '8' });
  assert.equal(await db.save(edited()), false);
  assert.equal(db.status.writeLocked, true);
  server.commit(db.encodeData(edited('other editor')));
  server.onPut = null;
  const data = await db.reload();
  assert.equal(data.projects[0].name, 'other editor');
  assert.equal(db.serverVersion(), 8);
  assert.equal(db.status.writeLocked, false);
  assert.equal(await db.save(edited('after reload')), true);
  assert.equal(db.serverVersion(), 9);
});

test('reload failure keeps active bytes, version and write lock', async () => {
  const { db, server } = await active();
  const before = stateOf(db);
  server.onPut = () => response(409, { version: 8 }, { 'X-DB-Version': '8' });
  assert.equal(await db.save(edited()), false);
  server.onGet = () => { throw new Error('offline'); };
  await assert.rejects(db.reload(), /offline/);
  unchanged(db, before);
  assert.equal(db.serverVersion(), 7);
  assert.equal(db.status.writeLocked, true);
  assert.equal(await db.save(edited('still blocked')), false);
});

test('lost response with exact GET readback is accepted once, without retrying PUT', async () => {
  const { db, server, events } = await active();
  server.onPut = options => { server.commit(options.body); throw new Error('connection lost after commit'); };
  const bytes = db.encodeData(edited('readback confirmed'));
  assert.equal(await db.restoreFile(bytes), true);
  equalBytes(db.exportFile(), bytes);
  assert.equal(db.serverVersion(), 8);
  assert.equal(server.puts().length, 1);
  assert.equal(server.gets().length, 2);
  assert.equal(db.status.writeLocked, false);
  assert.equal(events.filter(event => event.type === 'db:saved').length, 1);
  server.onPut = null;
  assert.equal(await db.save(edited('next save')), true);
  assert.equal(server.puts()[1].headers['X-DB-Version'], '8');
});

test('successful response with unreadable acknowledgement is reconciled using exact bytes', async () => {
  const { db, server } = await active();
  server.onPut = options => {
    server.commit(options.body);
    const ack = server.ok(); ack.json = async () => { throw new Error('truncated response body'); };
    return ack;
  };
  assert.equal(await db.save(edited()), true);
  equalBytes(db.exportFile(), server.current());
  assert.equal(server.puts().length, 1);
  assert.equal(server.gets().length, 2);
});

for (const mode of ['different bytes', 'readback offline', 'readback 404', 'readback missing version', 'same bytes stale version']) {
  test('uncertain response: ' + mode + ' locks writes and preserves active state', async () => {
    const { db, server, events } = await active();
    const before = stateOf(db);
    server.onPut = options => {
      if (mode !== 'different bytes') server.commit(options.body);
      if (mode === 'readback offline') server.onGet = () => { throw new Error('offline'); };
      if (mode === 'readback 404') server.onGet = () => response(404, {});
      if (mode === 'readback missing version') server.onGet = () => response(200, server.current());
      if (mode === 'same bytes stale version') server.onGet = () => response(200, server.current(), { 'X-DB-Version': '7' });
      throw new Error('response lost');
    };
    await assert.rejects(db.restoreFile(db.encodeData(edited())), error => error.uncertain === true);
    assert.equal(db.status.uncertain, true);
    assert.equal(db.status.lastError.uncertain, true);
    assert.equal(db.status.writeLocked, true);
    assert.equal(await db.save(edited('blocked')), false);
    await assert.rejects(db.restoreFile(seedBytes), error => error.uncertain === true);
    assert.equal(await db.flush(), false);
    assert.equal(db.serverVersion(), 7);
    assert.equal(server.puts().length, 1);
    assert.equal(server.gets().length, 2);
    unchanged(db, before);
    assert.equal(events.length, 0);
  });
}

test('save exposes uncertain failures as false plus status.lastError.uncertain', async () => {
  const { db, server } = await active();
  server.onPut = () => { throw new Error('offline'); };
  assert.equal(await db.save(edited()), false);
  assert.equal(db.status.lastError.uncertain, true);
  assert.equal(db.status.writeLocked, true);
});

test('save/restore/clear are serialized and queued arguments are immutable snapshots', async () => {
  const { db, server } = await active();
  const before = stateOf(db);
  let release, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  server.onPut = async options => {
    if (server.puts().length === 1) { entered(); await gate; }
    assert.equal(Number(options.headers['X-DB-Version']), server.version);
    server.commit(options.body); return server.ok();
  };
  const firstData = edited('first snapshot');
  const first = db.save(firstData);
  firstData.projects[0].name = 'caller changed it';
  await ready;
  unchanged(db, before);
  const bytes = db.encodeData(edited('second snapshot'));
  const second = db.restoreFile(bytes); bytes.fill(0);
  const invalid = db.restoreFile(new Uint8Array(100));
  const rejected = assert.rejects(invalid);
  const clear = db.clear();
  release();
  assert.equal(await first, true); assert.equal(await second, true); await rejected;
  assert.equal(await clear, true);
  assert.equal(db.inspectFile(server.puts()[0].body).projects[0].name, 'first snapshot');
  assert.equal(db.inspectFile(server.puts()[1].body).projects[0].name, 'second snapshot');
  assert.equal(server.puts().length, 3);
  assert.equal((await db.load()).projects.length, 0);
});

for (const mode of ['401', '500', 'offline', 'timeout', 'bad JSON', 'wrong app', 'redirect', 'no fetch']) {
  test('HTTP health ' + mode + ' fails closed without GET, local fallback, seeding or PUT', async () => {
    const server = serverFixture();
    server.health = () => {
      if (mode === 'offline') throw new Error('offline');
      if (mode === 'timeout') return new Promise(() => {});
      if (mode === 'bad JSON') { const r = response(200, {}); r.json = async () => { throw new Error('bad JSON'); }; return r; }
      if (mode === 'wrong app') return response(200, { app: 'another-app' });
      if (mode === 'redirect') { const r = response(200, { app: 'project-workbench' }); r.redirected = true; return r; }
      return response(Number(mode), {});
    };
    const local = idbFixture(); local.api.open = () => { throw new Error('must not access local data'); };
    const { db, events } = environment({ server, indexedDB: local.api, fastTimeout: true, noFetch: mode === 'no fetch' });
    await assert.rejects(db.load());
    assert.equal(db.exportFile(), null);
    assert.equal(db.status.ready, false);
    assert.equal(db.mode(), 'server');
    assert.equal(db.status.mode, 'server');
    assert.equal(await db.save(seedData), false);
    await assert.rejects(db.restoreFile(seedBytes));
    assert.equal(server.gets().length, 0);
    assert.equal(server.puts().length, 0);
    assert.equal(events.length, 0);
  });
}

for (const mode of ['401', '500', 'offline', 'empty', 'HTML', 'missing version', 'invalid version', 'corrupt JSON']) {
  test('HTTP DB read ' + mode + ' rejects rather than treating read failure as a new database', async () => {
    const server = serverFixture();
    server.onGet = () => {
      if (mode === 'offline') throw new Error('offline');
      if (mode === 'empty') return response(200, new Uint8Array(), { 'X-DB-Version': '7' });
      if (mode === 'HTML') return response(200, Buffer.from('<html>login</html>'), { 'X-DB-Version': '7' });
      if (mode === 'missing version') return response(200, seedBytes);
      if (mode === 'invalid version') return response(200, seedBytes, { 'X-DB-Version': '-1' });
      if (mode === 'corrupt JSON') return response(200, mutate(seedBytes, "UPDATE accounts SET data = '{'"), { 'X-DB-Version': '7' });
      return response(Number(mode), {});
    };
    const { db } = environment({ server });
    await assert.rejects(db.load());
    assert.equal(db.exportFile(), null);
    assert.equal(db.status.ready, false);
    assert.equal(await db.save(seedData), false);
    assert.equal(server.puts().length, 0);
    assert.equal(db.serverVersion(), 0);
  });
}

test('file:// and explicit health 404 are the only local fallback paths', async () => {
  for (const protocol of ['file:', 'http:']) {
    const local = idbFixture();
    const server = serverFixture(); server.health = () => response(404, {});
    const { db, events } = environment({ server, protocol, indexedDB: local.api });
    assert.equal((await db.load()).projects[0].id, 'p1');
    assert.equal(db.mode(), 'local');
    assert.equal(server.calls.length, protocol === 'file:' ? 0 : 1);
    const before = stateOf(db);
    local.abort = true;
    assert.equal(await db.save(edited()), false);
    assert.equal(await db.clear(), false);
    await assert.rejects(db.restoreFile(db.encodeData(edited())), /写入失败/);
    unchanged(db, before);
    equalBytes(fs.readFileSync(local.file), before.bytes);
    assert.equal(events.length, 0);
    local.abort = false;
    assert.equal(await db.save(edited('local persisted')), true);
    equalBytes(db.exportFile(), fs.readFileSync(local.file));
    assert.equal(await db.restoreFile(seedBytes), true);
    equalBytes(db.exportFile(), seedBytes);
    assert.equal(events.filter(event => event.type === 'db:saved').length, 2);
  }
});

test('unavailable local durability never reports success or mutates active bytes', async () => {
  const { db, events } = environment({ protocol: 'file:' });
  assert.equal(await db.load(), null);
  const before = stateOf(db);
  assert.equal(await db.save(seedData), false);
  await assert.rejects(db.restoreFile(seedBytes), /IndexedDB/);
  unchanged(db, before);
  assert.equal(events.length, 0);
});

test('local open/read failures also preserve existing data and reject initialization', async () => {
  for (const mode of ['openError', 'readError']) {
    const local = idbFixture(); local[mode] = true;
    const { db } = environment({ protocol: 'file:', indexedDB: local.api });
    await assert.rejects(db.load());
    assert.equal(db.status.ready, false);
    assert.equal(await db.save(seedData), false);
    assert.equal(local.writes, 0);
    equalBytes(fs.readFileSync(local.file), seedBytes);
  }
});

test('read-only query interface cannot mutate active SQLite through WITH/PRAGMA or multiple statements', async () => {
  const { db } = await active();
  const before = stateOf(db);
  assert.equal(db.query('SELECT count(*) FROM projects').values[0][0], 1);
  assert.throws(() => db.query('DELETE FROM projects'), /SELECT/);
  assert.throws(() => db.query('WITH c AS (SELECT 1) DELETE FROM projects'));
  db.query('PRAGMA query_only=OFF; DELETE FROM projects'); // only a disposable query copy
  assert.equal(db.query('SELECT count(*) FROM projects').values[0][0], 1);
  unchanged(db, before);
});

(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-db-backup-test-'));
  try {
    SQL = await initSqlJs();
    const { db } = environment({ protocol: 'file:' });
    await db.load();
    const vault = await CredVault.newVault('backup-test-passphrase', 1000);
    const key = await CredVault.unlock('backup-test-passphrase', vault);
    seedData = {
      projects: [{ id: 'p1', name: 'original project' }], plans: [{ id: 'plan1', projectId: 'p1', issueIds: [] }],
      accounts: [{ id: 'a1', projectId: 'p1', secret: await CredVault.encrypt(key, 'not plaintext in SQLite') }],
      demoVersion: 3, templatesSeeded: true, credVault: vault,
      meta: { custom_backup_note: 'keep exact metadata', saved_at: '42' }
    };
    seedBytes = db.encodeData(seedData);
    let failures = 0;
    for (const entry of tests) {
      try { await entry.run(); console.log('PASS ' + entry.name); }
      catch (error) { failures++; console.error('FAIL ' + entry.name + '\n' + error.stack); }
    }
    console.log('\n' + (tests.length - failures) + '/' + tests.length + ' database backup tests passed');
    if (failures) process.exitCode = 1;
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
