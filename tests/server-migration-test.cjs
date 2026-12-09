'use strict';

// node tests/server-migration-test.cjs — only OS-temp fixtures, no existing server/data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const { createStore, sha256, writeChecked } = require(path.join(ROOT, 'server/store.js'));
const { createFileStore, imageId, LIMITS } = require(path.join(ROOT, 'server/files.js'));
const { createMigration } = require(path.join(ROOT, 'server/migration.js'));
const { createMdImgStore } = require(path.join(ROOT, 'server/mdimg.js'));
const { createAuth } = require(path.join(ROOT, 'server/auth.js'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const LICENSE = Buffer.from([0, 255, 12, 65, 66, 0]);
const ATTACHMENT = Buffer.from('<script>not executable</script>\n');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-server-migration-'));
let SQL, passed = 0;
const children = new Set();
function fixture(name) { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; }
function options(bytes, name) { return { sha256: sha256(bytes), name }; }
function throwsStatus(fn, status) { assert.throws(fn, e => e.status === status); }
async function rejectsStatus(fn, status) { await assert.rejects(fn, e => e.status === status); }
async function test(name, fn) { await fn(); passed++; console.log('PASS ' + name); }
function data(tag = 'initial') {
  return {
    assets: [{ id: 'asset', licenses: [{ id: 'L1', name: 'original.lic', type: 'application/octet-stream' }, { id: 'Ldemo', kind: 'lic', demo: true }] }],
    attachments: [{ id: 'A1', name: 'notes.html', type: 'text/html' }, { id: 'Ademo', demo: true }],
    knowledge: [{ id: 'K1', body: '![pixel](img:I1) ![unavailable](img:I2) ![legacy](file:1234567890abcdef)',
      nested: ['![title](<img:I1> "caption")', { detail: '[image](img:I1)' }],
      literal: 'img:I1 is not a Markdown token; https://example.test/img:I1',
      projectId: '![entity-id](img:I1)', untouched: tag }],
    future_table: [{ id: 'future', note: '![future](img:I1)', counter: 42 }],
    accounts: [{ id: 'account', credential: 'opaque-ciphertext-unchanged', credEnc: 1 }]
  };
}
function sqlite(value = data()) {
  const db = new SQL.Database();
  try {
    for (const [table, records] of Object.entries(value)) {
      db.run('CREATE TABLE "' + table + '" (id TEXT PRIMARY KEY, mirror TEXT, data TEXT NOT NULL)');
      for (const row of records) db.run('INSERT INTO "' + table + '" VALUES (?,?,?)', [row.id, '![mirror](img:I1)', JSON.stringify(row)]);
    }
    db.run('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
    db.run('INSERT INTO meta VALUES (?,?)', ['cred_vault', '{"enabled":true,"salt":"unchanged"}']);
    db.run('INSERT INTO meta VALUES (?,?)', ['initialized', '1']);
    db.run('INSERT INTO meta VALUES (?,?)', ['custom', 'unchanged-meta']);
    return Buffer.from(db.export());
  } finally { db.close(); }
}
function inspect(bytes) {
  const db = new SQL.Database(bytes), out = {};
  try {
    for (const [name] of db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")[0].values) {
      const result = db.exec('SELECT * FROM "' + name + '"');
      out[name] = result.length ? result[0].values : [];
    }
    return out;
  } finally { db.close(); }
}
function assertRemapped(before, after) {
  const a = inspect(before), b = inspect(after);
  assert.deepEqual(a.meta, b.meta, 'meta is byte-for-byte unchanged');
  for (const name of Object.keys(a).filter(k => k !== 'meta')) {
    assert.equal(b[name].length, a[name].length);
    for (let i = 0; i < a[name].length; i++) {
      assert.equal(b[name][i][0], a[name][i][0], 'SQL entity id');
      assert.equal(b[name][i][1], a[name][i][1], 'all non-JSON columns');
      const expected = JSON.parse(a[name][i][2]);
      if (name === 'knowledge') {
        expected.body = expected.body.replace('(img:I1)', '(file:' + imageId('I1') + ')');
        expected.nested[0] = expected.nested[0].replace('<img:I1>', '<file:' + imageId('I1') + '>');
        expected.nested[1].detail = '[image](file:' + imageId('I1') + ')';
      }
      if (name === 'future_table') expected.note = '![future](file:' + imageId('I1') + ')';
      assert.deepEqual(JSON.parse(b[name][i][2]), expected, name + ' only verified tokens change');
    }
  }
}
function legacyFixture(dir) {
  const root = path.join(dir, 'uploads'); fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'legacy.png'), PNG);
  const records = {};
  for (const id of ['1234567890abcdef', imageId('collision')]) {
    records[id] = { id, file: 'legacy.png', size: PNG.length, mime: 'image/png', name: 'legacy', at: 1 };
  }
  fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({ files: records }));
  return root;
}
function components(name) {
  const dir = fixture(name), store = createStore(dir), legacy = createMdImgStore(dir, legacyFixture(dir));
  const files = createFileStore(dir, { legacyExists: id => !!legacy.get(id) || legacy.list().some(r => r.id === id) });
  const migration = createMigration(dir, store, files, legacy);
  return { dir, store, legacy, files, migration };
}
function injectRename(predicate) {
  const original = fs.renameSync;
  fs.renameSync = function (from, to) {
    if (predicate(String(to), String(from))) throw Object.assign(new Error('injected rename failure'), { code: 'EIO' });
    return original.call(fs, from, to);
  };
  return () => { fs.renameSync = original; };
}
async function startServer(dir) {
  const boot = String.raw`
    const http = require('node:http'), path = require('node:path'), root = process.argv[1];
    require('node:os').networkInterfaces = () => ({});
    const original = http.Server.prototype.listen;
    http.Server.prototype.listen = function (...args) {
      this.once('listening', () => process.send({ port: this.address().port }));
      return original.call(this, { host: '127.0.0.1', port: 0 }, args.find(v => typeof v === 'function'));
    };
    // Test-child only: no scheduler/network jobs, no modification of source/config.
    const jobs = require(path.join(root, 'server/jobs.js')), make = jobs.createHolidayJob;
    jobs.createHolidayJob = (...args) => { const job = make(...args); job.start = () => {}; return job; };
    require(path.join(root, 'server/server.js'));
  `;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PORT|WB_DATA_DIR|WB_MDIMG_DIR|NODE_OPTIONS)$/i.test(k)));
  Object.assign(env, { PORT: '0', WB_DATA_DIR: dir, WB_MDIMG_DIR: path.join(dir, 'uploads') });
  const child = spawn(process.execPath, ['-e', boot, ROOT], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  children.add(child);
  let output = '';
  child.stdout.on('data', c => { output += c; }); child.stderr.on('data', c => { output += c; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server startup timeout: ' + output)), 20000);
    child.once('message', msg => { clearTimeout(timer); resolve(msg.port); });
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('server exited ' + code + ': ' + output)); });
  });
  assert(port > 0 && port !== 8787, 'never connect to real service');
  const base = 'http://127.0.0.1:' + port;
  async function request(url, method = 'GET', body, headers = {}) {
    const response = await fetch(base + url, { method, headers, body, signal: AbortSignal.timeout(15000) });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers: response.headers, bytes,
      json: /application\/json/.test(response.headers.get('content-type') || '') ? JSON.parse(bytes.toString()) : null };
  }
  async function json(url, method, value, headers) {
    return request(url, method, JSON.stringify(value), { 'Content-Type': 'application/json', ...headers });
  }
  async function login(u, p) {
    const r = await json('/api/login', 'POST', { u, p }); assert.equal(r.status, 200);
    return r.headers.get('set-cookie').split(';')[0];
  }
  // Deliberately never send the announced body: proves preconditions precede reads.
  function headersOnly(url, headers = {}, method = 'PUT') {
    return new Promise((resolve, reject) => {
      const req = http.request(base + url, { method, headers: { 'Content-Length': '100000', ...headers } }, res => {
        res.resume(); res.on('end', () => { resolve(res.statusCode); req.destroy(); });
      });
      req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('server read body before rejecting')));
      req.flushHeaders();
    });
  }
  return { child, base, request, json, login, headersOnly };
}
async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) { children.delete(child); return; }
  await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  children.delete(child);
}

(async () => {
  try {
    SQL = await require(path.join(ROOT, 'vendor/sql-asm.js'))();
    const seed = sqlite();
    await test('immutable originals: IDs, SHA256, size, MIME, idempotency, collisions and restart', () => {
      const c = components('files');
      for (const kind of Object.keys(LIMITS)) {
        const bytes = kind === 'img' ? PNG : LICENSE;
        const rec = c.files.put(kind, 'Same_ID', bytes, options(bytes, 'original'));
        assert.equal(rec.sha256, sha256(bytes)); assert.equal(rec.size, bytes.length);
        assert.deepEqual(c.files.put(kind, 'Same_ID', bytes, options(bytes, 'changed-name')), rec);
        throwsStatus(() => c.files.put(kind, 'Same_ID', Buffer.from('different'), options(Buffer.from('different'))), 409);
        throwsStatus(() => c.files.put(kind, 'digest', bytes, { sha256: '0'.repeat(64) }), 400);
        throwsStatus(() => c.files.put(kind, 'digest', bytes, {}), 400);
        const tooBig = Buffer.alloc(LIMITS[kind] + 1);
        throwsStatus(() => c.files.put(kind, 'oversized', tooBig, options(tooBig)), 413);
        for (const id of ['../escape', 'a/b', 'a\\b', '', 'x'.repeat(101), '%2e%2e']) throwsStatus(() => c.files.get(kind, id), 400);
      }
      throwsStatus(() => c.files.put('file', 'id', PNG, options(PNG)), 400);
      throwsStatus(() => c.files.put('img', 'collision', PNG, options(PNG)), 409);
      c.files.put('attachment', 'CON', ATTACHMENT, options(ATTACHMENT)); // Safe even on Windows.
      c.files.put('attachment', 'con', PNG, options(PNG));
      assert(c.files.get('attachment', 'CON').bytes.equals(ATTACHMENT));
      assert(c.files.get('attachment', 'con').bytes.equals(PNG));
      assert.equal(c.files.get('attachment', 'CON').rec.type, 'application/octet-stream');
      const reopened = createFileStore(c.dir);
      assert(reopened.getByFileId(imageId('Same_ID')).bytes.equals(PNG));
      assert(fs.readFileSync(path.join(c.legacy.root, 'legacy.png')).equals(PNG));
    });
    await test('original directory publication recovers after crash; corrupt content fails closed', () => {
      const c = components('file-recovery');
      let undo = injectRename(to => path.basename(to) === 'img-' + sha256('img:pending'));
      try { assert.throws(() => c.files.put('img', 'pending', PNG, options(PNG)), /injected/); } finally { undo(); }
      const recovered = createFileStore(c.dir);
      assert(recovered.get('img', 'pending').bytes.equals(PNG));
      assert.deepEqual(recovered.put('img', 'pending', PNG, options(PNG)), recovered.get('img', 'pending').rec);
      const target = recovered.get('img', 'pending').file;
      fs.writeFileSync(target, Buffer.alloc(PNG.length));
      throwsStatus(() => recovered.get('img', 'pending'), 409);
      throwsStatus(() => createFileStore(c.dir), 409);
    });
    await test('DB mandatory CAS, restore CAS, journal recovery and stale-journal high-water protection', () => {
      const dir = fixture('db-recovery'); let store = createStore(dir);
      assert.equal(store.write(seed).status, 428);
      assert.equal(store.write(seed, { expectVersion: 0 }).version, 1);
      assert.equal(store.write(seed, { expectVersion: 0 }).conflict, true);
      const second = sqlite(data('second'));
      let undo = injectRename(to => to === path.join(dir, 'meta.json'));
      try { assert.throws(() => store.write(second, { expectVersion: 1 }), /injected/); } finally { undo(); }
      const staleIntent = fs.readFileSync(path.join(dir, 'db-intent.json'));
      store = createStore(dir);
      assert.equal(store.info().version, 2); assert(store.read().bytes.equals(second));
      assert.equal(store.receipt(2).sha256, sha256(second));
      const third = sqlite(data('third'));
      assert.equal(store.write(third, { expectVersion: 2 }).version, 3);
      fs.writeFileSync(path.join(dir, 'db-intent.json'), staleIntent);
      fs.writeFileSync(path.join(dir, 'db-candidate.sqlite'), second);
      store = createStore(dir);
      assert.equal(store.info().version, 3); assert(store.read().bytes.equals(third), 'stale journal cannot overwrite v3');
      // Reverted/missing metadata cannot regress an accepted version, even same bytes.
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ version: 1, sha256: sha256(third) }));
      store = createStore(dir); assert.equal(store.info().version, 3);
      fs.unlinkSync(path.join(dir, 'meta.json'));
      store = createStore(dir); assert.equal(store.info().version, 3);
      throwsStatus(() => store.restore('workbench-../../escape.sqlite', { expectVersion: 3 }), 400);
      const backup = store.backups()[0]; assert(backup);
      throwsStatus(() => store.restore(backup.name), 428);
      throwsStatus(() => store.restore(backup.name, { expectVersion: 0 }), 409);
      assert.equal(store.restore(backup.name, { expectVersion: 3 }).version, 4);
    });
    await test('DB candidate and intent checksum failures never overwrite accepted content', () => {
      for (const corrupt of ['candidate', 'intent']) {
        const dir = fixture('db-corrupt-' + corrupt), store = createStore(dir);
        store.write(seed, { expectVersion: 0 });
        const newer = sqlite(data('candidate'));
        const undo = injectRename(to => to === path.join(dir, 'workbench.sqlite'));
        try { assert.throws(() => store.write(newer, { expectVersion: 1 }), /injected/); } finally { undo(); }
        if (corrupt === 'candidate') fs.writeFileSync(path.join(dir, 'db-candidate.sqlite'), Buffer.from('broken'));
        else {
          const f = path.join(dir, 'db-intent.json'), j = JSON.parse(fs.readFileSync(f)); j.sha256 = '0'.repeat(64); fs.writeFileSync(f, JSON.stringify(j));
        }
        throwsStatus(() => createStore(dir), 409);
        assert(fs.readFileSync(path.join(dir, 'workbench.sqlite')).equals(seed));
      }
    });
    await test('migration inventory reads SQLite, partial batches preserve other fields and source', async () => {
      const c = components('migration'); c.store.write(seed, { expectVersion: 0 });
      const source = path.join(c.dir, 'browser-source.png'); fs.writeFileSync(source, PNG);
      const inventory = await c.migration.inventory();
      assert.deepEqual(inventory.counts, { ready: 1, missing: 4, demo: 2, conflict: 0 });
      assert.equal(inventory.version, 1); assert(c.store.read().bytes.equals(seed));
      const batch = c.migration.create('partial', 'browser-profile-original');
      assert.deepEqual(c.migration.create('partial', batch.source), batch);
      throwsStatus(() => c.migration.create('partial', 'other-source'), 409);
      c.migration.put('partial', 'img', 'I1', PNG, options(PNG));
      c.migration.put('partial', 'license', 'L1', LICENSE, options(LICENSE));
      assert.equal(c.migration.get('partial').files.length, 2);
      await rejectsStatus(() => c.migration.commit('partial', 0), 409);
      const result = await c.migration.commit('partial', 1);
      assert.deepEqual(result, { ok: true, state: 'committed', version: 2, changed: true });
      assertRemapped(seed, c.store.read().bytes);
      assert.deepEqual(await c.migration.commit('partial', 1), result, 'lost response retry');
      const inv = await c.migration.inventory();
      // projectId intentionally remains an img token; shared references still reports it.
      assert(inv.refs.some(r => r.kind === 'img' && r.id === 'I1' && r.status === 'ready'));
      assert(inv.refs.some(r => r.kind === 'img' && r.id === 'I2' && r.status === 'missing'));
      assert(inv.refs.some(r => r.kind === 'attachment' && r.id === 'A1' && r.status === 'missing'));
      assert(fs.readFileSync(source).equals(PNG));
      c.migration.create('attachments', 'same browser');
      c.migration.put('attachments', 'attachment', 'A1', ATTACHMENT, options(ATTACHMENT));
      const before = c.store.read().bytes;
      assert.deepEqual(await c.migration.commit('attachments', 2), { ok: true, state: 'committed', version: 2, changed: false });
      assert(c.store.read().bytes.equals(before), 'license/attachment never rewrite DB');
      throwsStatus(() => c.migration.put('partial', 'img', 'new-entry', PNG, options(PNG)), 409);
      assert(c.files.getByFileId(imageId('I1')).bytes.equals(PNG));
      const reopen = createMigration(c.dir, createStore(c.dir), createFileStore(c.dir), c.legacy);
      assert.equal(reopen.get('partial').state, 'committed');
      assert.equal(reopen.get('partial').source, batch.source);
    });
    await test('migration resumes prepared intent; lost completion reconciles even after newer edits', async () => {
      const c = components('intent-resume'); c.store.write(seed, { expectVersion: 0 });
      c.migration.create('resume', 'browser'); c.migration.put('resume', 'img', 'I1', PNG, options(PNG));
      const realWrite = c.store.write;
      c.store.write = () => { throw new Error('crash before CAS'); };
      try { await rejectsStatus(() => c.migration.commit('resume', 1), 409); } finally { c.store.write = realWrite; }
      assert.equal(c.migration.get('resume').state, 'prepared');
      let migration = createMigration(c.dir, c.store, c.files, c.legacy);
      let count = 0;
      const undo = injectRename(to => path.basename(to) === 'batch.json' && ++count === 2);
      // reconcile writes prepared (1), then completed state (2): DB write is already accepted.
      try { await rejectsStatus(() => migration.commit('resume', 1), 409); } finally { undo(); }
      assert.equal(c.store.info().version, 2);
      const newer = sqlite(data('newer-user-edit'));
      c.store.write(newer, { expectVersion: 2 });
      migration = createMigration(c.dir, c.store, c.files, c.legacy);
      assert.equal(migration.get('resume').state, 'committed');
      assert.equal(migration.get('resume').version, 2);
      assert.equal((await migration.commit('resume', 1)).version, 2);
      assert(c.store.read().bytes.equals(newer)); assert.equal(c.store.info().version, 3);
    });
    await test('migration uncertain intent cannot overwrite intervening edit; concurrent CAS submits once', async () => {
      const c = components('intent-uncertain'); c.store.write(seed, { expectVersion: 0 });
      c.migration.create('uncertain', 'browser'); c.migration.put('uncertain', 'img', 'I1', PNG, options(PNG));
      const realWrite = c.store.write; c.store.write = () => { throw new Error('crash before CAS'); };
      try { await rejectsStatus(() => c.migration.commit('uncertain', 1), 409); } finally { c.store.write = realWrite; }
      const newer = sqlite(data('intervening'));
      c.store.write(newer, { expectVersion: 1 });
      const migration = createMigration(c.dir, c.store, c.files, c.legacy);
      assert.equal(migration.get('uncertain').state, 'uncertain');
      await rejectsStatus(() => migration.commit('uncertain', 2), 409);
      assert(c.store.read().bytes.equals(newer));
      migration.create('parallel', 'browser'); migration.put('parallel', 'img', 'I1', PNG, options(PNG));
      const results = await Promise.all([migration.commit('parallel', 2), migration.commit('parallel', 2)]);
      assert.deepEqual(results[0], results[1]); assert.equal(c.store.info().version, 3);
    });

    await test('isolated HTTP: auth, CSRF, protocol pre-body rejection, originals and CAS migration', async () => {
      const dir = fixture('http'); legacyFixture(dir);
      fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ requireLogin: false }));
      const auth = createAuth(dir); auth.addUser('admin', 'test-admin-password', 'admin'); auth.addUser('member', 'test-member-password', 'member');
      let server = await startServer(dir);
      const { request, json, headersOnly } = server;
      const admin = await server.login('admin', 'test-admin-password'), member = await server.login('member', 'test-member-password');
      const A = { Cookie: admin }, M = { Cookie: member };
      const health = await request('/api/health'); assert.equal(health.json.protocol, 2); assert.equal(health.json.requireLogin, false);
      assert.equal(health.headers.get('access-control-allow-origin'), null);
      for (const [url, method] of [
        ['/api/migration/inventory', 'GET'], ['/api/migration/batches', 'POST'], ['/api/migration/batches/batch', 'GET'],
        ['/api/migration/batches/batch/files/img/I1', 'PUT'], ['/api/migration/batches/batch/commit', 'POST']
      ]) {
        assert.equal((await request(url, method)).status, 401, 'real session required in open mode: ' + url);
        assert.equal((await request(url, method, undefined, M)).status, 403, 'member rejected in open mode');
      }
      assert.equal((await request('/api/migration/inventory', 'GET', undefined, { Cookie: 'wb_sid=%invalid' })).status, 401);
      for (const headers of [{ Origin: 'https://attacker.test' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' },
        { Origin: 'http://localhost:' + new URL(server.base).port, 'Sec-Fetch-Site': 'same-site' }]) {
        assert.equal((await json('/api/migration/batches', 'POST', { id: 'csrf', source: 'x' }, { ...A, ...headers })).status, 403);
        assert.equal((await json('/api/login', 'POST', { u: 'admin', p: 'test-admin-password' }, headers)).status, 403);
      }
      assert.equal(await headersOnly('/api/db'), 428);
      assert.equal(await headersOnly('/api/db', { 'X-WB-Protocol': '1', 'X-DB-Version': '0' }), 428);
      for (const version of ['', '-1', '1.5', 'NaN', '9007199254740992', '1e0']) assert.equal(await headersOnly('/api/db', { 'X-WB-Protocol': '2', 'X-DB-Version': version }), 428);
      assert.equal(await headersOnly('/api/mdimg/upload', {}, 'POST'), 428);
      assert.equal(await headersOnly('/api/db/restore', {}, 'POST'), 428);
      assert.equal(await headersOnly('/api/files/img/I1'), 400, 'digest checked before body');
      const protocol = version => ({ 'X-WB-Protocol': '2', 'X-DB-Version': String(version) });
      assert.equal((await request('/api/db', 'POST', seed, protocol(0))).json.version, 1);
      assert.equal(await headersOnly('/api/db', protocol(0)), 409, 'stale version checked before body');
      const writes = await Promise.all([request('/api/db', 'PUT', seed, protocol(1)), request('/api/db', 'PUT', seed, protocol(1))]);
      assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
      assert.equal((await json('/api/migration/batches', 'POST', { id: 'batch', source: 'retained browser' }, { ...A, Origin: server.base })).status, 200);
      const uploadHeaders = (bytes, extra = {}) => ({ 'X-Content-SHA256': sha256(bytes), ...extra });
      assert.equal((await request('/api/files/license/L1', 'PUT', LICENSE, uploadHeaders(LICENSE))).status, 200, 'regular open writes remain open');
      assert.equal((await request('/api/files/attachment/A1', 'PUT', ATTACHMENT, uploadHeaders(ATTACHMENT, { 'Content-Type': 'text/html', 'X-File-Name': encodeURIComponent('原件.html') }))).status, 200);
      const attachment = await request('/api/files/attachment/A1');
      assert(attachment.bytes.equals(ATTACHMENT)); assert.equal(attachment.headers.get('content-type'), 'application/octet-stream');
      assert.match(attachment.headers.get('content-disposition'), /^attachment;/); assert.equal(attachment.headers.get('x-content-type-options'), 'nosniff');
      assert.equal((await request('/api/files/license/L1/info')).json.sha256, sha256(LICENSE));
      assert.equal((await request('/api/files/license/L1', 'PUT', PNG, uploadHeaders(PNG))).status, 409);
      assert.equal((await request('/api/files/license/L1', 'PUT', LICENSE, uploadHeaders(LICENSE))).status, 200);
      assert.equal((await request('/api/files/attachment/invalid%2Fid', 'PUT', PNG, uploadHeaders(PNG))).status, 400);
      assert.equal((await request('/api/files/img/' + 'x'.repeat(101), 'PUT', PNG, uploadHeaders(PNG))).status, 400);
      assert.equal((await request('/api/files/img/bad-digest', 'PUT', PNG, { 'X-Content-SHA256': '0'.repeat(64) })).status, 400);
      for (const [kind, limit] of Object.entries(LIMITS)) assert.equal(await headersOnly('/api/files/' + kind + '/oversized', uploadHeaders(PNG, { 'Content-Length': String(limit + 1) })), 413);
      const uploadPath = '/api/migration/batches/batch/files/img/I1';
      const staged = await request(uploadPath, 'PUT', PNG, uploadHeaders(PNG, A)); assert.equal(staged.status, 200);
      assert.equal(staged.json.fileId, imageId('I1'));
      assert.equal((await request(uploadPath, 'PUT', PNG, uploadHeaders(PNG, A))).status, 200);
      assert.equal((await request('/api/migration/batches/batch/files/img/collision', 'PUT', PNG, uploadHeaders(PNG, A))).status, 409);
      assert.equal((await request('/api/migration/batches/batch/files/file/nope', 'PUT', PNG, uploadHeaders(PNG, A))).status, 400);
      assert((await request('/api/mdimg/file/' + imageId('I1'))).bytes.equals(PNG));
      assert((await request('/api/files/img/I1')).bytes.equals(PNG));
      assert.equal((await json('/api/migration/batches/batch/commit', 'POST', { expectedVersion: 1 }, A)).status, 409);
      const committed = await json('/api/migration/batches/batch/commit', 'POST', { expectedVersion: 2 }, A);
      assert.deepEqual(committed.json, { ok: true, state: 'committed', version: 3, changed: true });
      assertRemapped(seed, (await request('/api/db')).bytes);
      assert.equal((await request('/api/migration/batches/batch', 'GET', undefined, A)).json.state, 'committed');
      assert.deepEqual((await json('/api/migration/batches/batch/commit', 'POST', { expectedVersion: 2 }, A)).json, committed.json);
      const inv = (await request('/api/migration/inventory', 'GET', undefined, A)).json;
      assert.equal(inv.counts.demo, 2); assert(inv.refs.some(r => r.id === 'I2' && r.status === 'missing'));
      const old = await request('/api/mdimg/file/1234567890abcdef'); assert(old.bytes.equals(PNG));
      const retained = await request('/api/mdimg/1234567890abcdef', 'DELETE'); assert.equal(retained.json.retained, true);
      assert((await request('/api/mdimg/file/1234567890abcdef')).bytes.equals(PNG));
      assert.equal((await request('/api/files/img/I1', 'DELETE')).status, 405);
      const upload = await request('/api/mdimg/upload', 'POST', PNG, { 'X-WB-Protocol': '2', 'Content-Type': 'image/png' });
      assert.equal(upload.status, 200); assert((await request('/api/mdimg/file/' + upload.json.id)).bytes.equals(PNG));
      const backups = (await request('/api/db/backups')).json.backups; assert(backups.length);
      assert.equal((await json('/api/db/restore', 'POST', { name: backups[0].name }, protocol(0))).status, 409);
      assert.equal((await json('/api/db/restore', 'POST', { name: backups[0].name, expectedVersion: 2 }, protocol(3))).status, 409);
      assert.equal((await json('/api/db/restore', 'POST', { name: backups[0].name }, protocol(3))).json.version, 4);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'))).requireLogin, false);
      await stopServer(server.child);
      server = await startServer(dir);
      assert.equal((await server.request('/api/health')).json.dataVersion, 4);
      assert.equal((await server.request('/api/migration/batches/batch', 'GET', undefined, A)).status, 200, 'old session survives restart (otherwise in-page images turn into broken placeholders)');
      const newAdmin = await server.login('admin', 'test-admin-password');
      const resumed = await server.request('/api/migration/batches/batch', 'GET', undefined, { Cookie: newAdmin });
      assert.equal(resumed.json.state, 'committed'); assert.equal(resumed.json.version, 3);
      assert.equal(resumed.json.source, 'retained browser'); assert.equal(resumed.json.files.length, 1);
      assert((await server.request('/api/mdimg/file/' + imageId('I1'))).bytes.equals(PNG));
      assert(fs.readFileSync(path.join(dir, 'uploads/legacy.png')).equals(PNG));
      await stopServer(server.child);
    });
    console.log('Passed ' + passed + ' isolated server migration test groups.');
  } catch (e) { process.exitCode = 1; console.error(e.stack || e); }
  finally {
    for (const child of children) await stopServer(child);
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
})();
