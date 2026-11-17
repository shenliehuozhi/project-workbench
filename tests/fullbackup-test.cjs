'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const FullBackup = require('../fullbackup.js');
const DocExport = require('../docexport.js');
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = text => encoder.encode(text);
const database = bytes('SQLite format 3\0opaque database snapshot');
const originals = () => [
  { kind: 'license', id: 'license-1', name: '授权.lic', type: 'application/octet-stream', bytes: Uint8Array.of(0, 255, 13, 10) },
  { kind: 'attachment', id: 'attachment-1', name: '交付.txt', type: 'text/plain', bytes: bytes('交付原文\n') },
  { kind: 'img', id: 'mi_local-1', name: '截图.png', mime: 'image/png', bytes: Uint8Array.of(137, 80, 78, 71) },
  { kind: 'file', id: '0123456789abcdef', type: 'image/jpeg', bytes: Uint8Array.of(255, 216, 255, 0) }
];
const business = () => ({
  assets: [{ licenses: [{ id: 'license-1', name: '授权.lic', type: 'application/octet-stream' }] }],
  attachments: [{ id: 'attachment-1', name: '交付.txt', type: 'text/plain' }],
  logs: [{ detail: '![local](img:mi_local-1)', updates: [{ detail: '![remote](file:0123456789abcdef)' }] }]
});

function entries(zip) {
  const b = Buffer.from(zip), result = [];
  let c = b.readUInt32LE(b.length - 6);
  const count = b.readUInt16LE(b.length - 12);
  for (let i = 0; i < count; i++) {
    const n = b.readUInt16LE(c + 28), l = b.readUInt32LE(c + 42);
    const start = l + 30 + b.readUInt16LE(l + 26) + b.readUInt16LE(l + 28);
    result.push({ name: b.toString('utf8', c + 46, c + 46 + n), data: new Uint8Array(b.subarray(start, start + b.readUInt32LE(c + 24))) });
    c += 46 + n + b.readUInt16LE(c + 30) + b.readUInt16LE(c + 32);
  }
  return result;
}

function rewrite(zip, fn) {
  const files = entries(zip);
  fn(files);
  return DocExport.zipStore(files);
}

function changeManifest(zip, fn) {
  return rewrite(zip, files => {
    const entry = files.find(f => f.name === 'manifest.json');
    const manifest = JSON.parse(decoder.decode(entry.data));
    fn(manifest);
    entry.data = bytes(JSON.stringify(manifest));
  });
}

function mutateHeaders(zip, fn, index = 0) {
  const b = Buffer.from(zip), end = b.length - 22;
  let central = b.readUInt32LE(end + 16);
  for (let i = 0; i < index; i++) central += 46 + b.readUInt16LE(central + 28);
  fn(b, b.readUInt32LE(central + 42), central, end);
  return b;
}

async function rejected(value, pattern, filesOnly = false) {
  await assert.rejects(filesOnly ? FullBackup.unpackFiles(value) : FullBackup.unpack(value), pattern);
}

function compareFiles(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) {
    for (const key of ['kind', 'id', 'name', 'type']) assert.equal(actual[i][key], expected[i][key]);
    assert.equal(actual[i].mime, expected[i].mime || expected[i].type || 'application/octet-stream');
    assert.deepEqual(actual[i].bytes, expected[i].bytes);
  }
}

test('full roundtrip preserves opaque DB, original IDs, Unicode metadata, bytes, and MIME alias', async () => {
  assert.equal(FullBackup.MAX_BYTES, 512 * 1024 * 1024);
  const files = originals(), zip = await FullBackup.pack(database, files);
  assert(zip instanceof Uint8Array);
  const result = await FullBackup.unpack(zip);
  assert.deepEqual(result.database, database);
  compareFiles(result.files, files);
  assert.equal(result.manifest.format, 'project-workbench-backup');
  assert.equal(result.manifest.version, 1);
  assert.deepEqual(entries(zip).map(f => f.name), ['manifest.json', 'database.sqlite', ...files.map((_, i) => 'blobs/' + String(i).padStart(6, '0') + '.bin')]);
  for (const info of [result.manifest.database, ...result.manifest.files]) {
    const data = entries(zip).find(f => f.name === info.path).data;
    assert.equal(info.sha256, crypto.createHash('sha256').update(data).digest('hex'));
    assert.equal(info.size, data.length);
  }
  assert.equal(FullBackup.assertReferences(business(), result.files), true);
});

test('empty originals, empty original bytes, Buffer/subarray inputs, and opaque SQLite contract', async () => {
  const storage = Buffer.concat([Buffer.of(88), Buffer.from(database), Buffer.of(99)]);
  const db = storage.subarray(1, -1);
  assert.deepEqual((await FullBackup.unpack(await FullBackup.pack(db, []))).database, database);
  const file = { kind: 'attachment', id: 'empty', bytes: new Uint8Array() };
  const result = await FullBackup.unpack(await FullBackup.pack(db, [file]));
  assert.equal(result.files[0].bytes.length, 0);
  const offsetZip = Buffer.concat([Buffer.of(1), Buffer.from(await FullBackup.pack(db, [])), Buffer.of(2)]).subarray(1, -1);
  assert.deepEqual((await FullBackup.unpack(offsetZip)).database, database);
  await assert.rejects(FullBackup.pack(new Uint8Array(), []), /empty database/);
  await assert.rejects(FullBackup.pack([1], []), /Uint8Array/);
  await assert.rejects(FullBackup.pack(database, [{ kind: 'img', id: 'x', bytes: [1] }]), /Uint8Array/);
});

test('references deduplicate across assets and every nested JSON string, skipping only explicit demos', () => {
  const data = business();
  data.assets.push({ licenses: [{ id: 'license-1' }, { id: 'example', demo: true }] });
  data.attachments.push({ id: 'demo', demo: true }, { id: 'real-demo-name', demo: false }, { id: 'truthy', demo: 'true' });
  data.unknown = [{ arbitrary: ['![again](img:mi_local-1)', { deeper: '[new](img:nested_2)' }] }];
  data.external = '![external](https://site.test/img:outside) ![data](data:image/png;base64,img:outside) file:///C:/file:outside';
  const refs = FullBackup.references(data);
  assert.equal(new Set(refs.map(f => f.kind + ':' + f.id)).size, 7);
  assert.deepEqual(refs[0], { kind: 'license', id: 'license-1', name: '授权.lic', type: 'application/octet-stream' });
  assert(refs.some(f => f.id === 'nested_2'));
  assert(!refs.some(f => ['outside', 'demo', 'example'].includes(f.id)));
  assert(refs.some(f => f.id === 'real-demo-name'));
  assert(refs.some(f => f.id === 'truthy'));
});

test('remap changes whole internal Markdown destinations only, preserving punctuation and unrelated text', () => {
  const mapping = new Map([
    ['img:a', { kind: 'file', id: '0123456789abcdef' }],
    ['file:0123456789abcdef', { kind: 'img', id: 'restored_image' }],
    ['license:license-1', { kind: 'license', id: 'not-owned-here' }],
    ['attachment:attachment-1', { kind: 'attachment', id: 'not-owned-here' }]
  ]);
  const untouched = [
    'img:a file:0123456789abcdef prefiximg:a',
    '![x](img:aa) ![x](img:a-more) ![x](img:a_more)',
    '![x](img:a.png) ![x](img:a/path) ![x](img:a?query) ![x](img:a#part)',
    '![x](https://example.test/img:a) ![x](data:image/png,img:a)',
    '![x](https://example.test/[nested](img:a)) ![x](data:text/plain,[nested](img:a))',
    '![x](https://example.test "title ![nested](img:a)") ![x](img:a"not a title")',
    '![x](file:///C:/img:a) ![img:a](https://example.test)',
    '![x](<img:a) ![x](img:a>) ![x](ximg:a)'
  ];
  const data = { ...business(), strings: untouched, text: 'before ![A](img:a), [B](file:0123456789abcdef). ![C]( <img:a> "title" ) after' };
  const copy = structuredClone(data), out = FullBackup.remap(data, mapping);
  assert.notEqual(out, data);
  assert.notEqual(out.assets, data.assets);
  assert.deepEqual(data, copy);
  assert.deepEqual(out.strings, untouched);
  assert.equal(out.assets[0].licenses[0].id, 'license-1');
  assert.equal(out.attachments[0].id, 'attachment-1');
  assert.equal(out.text, 'before ![A](file:0123456789abcdef), [B](img:restored_image). ![C]( <file:0123456789abcdef> "title" ) after');
  assert.deepEqual(FullBackup.references({ text: untouched.join('\n') }).map(f => f.id).sort(), ['a-more', 'a_more', 'aa']);
  assert.throws(() => FullBackup.remap('![x](img:a)', new Map([['img:a', { kind: 'license', id: 'x' }]])), /img\/file/);
  assert.throws(() => FullBackup.remap('![x](img:a)', new Map([['img:a', { kind: 'img', id: '../bad' }]])), /invalid file id/);
});

test('JSON cloning and maps cannot pollute prototypes; arbitrary nesting is handled iteratively', () => {
  const input = JSON.parse('{"__proto__":{"polluted":"![x](img:a)"},"constructor":{"prototype":{"ok":true}}}');
  const copy = FullBackup.remap(input, new Map([['img:a', { kind: 'img', id: 'b' }]]));
  assert.equal(Object.getPrototypeOf(copy), Object.prototype);
  assert.equal(copy.__proto__.polluted, '![x](img:b)');
  assert.equal({}.polluted, undefined);
  assert.equal(FullBackup.references(copy)[0].id, 'b');
  let deep = '![x](img:deep)';
  for (let i = 0; i < 12000; i++) deep = { child: deep };
  const cloned = FullBackup.remap(deep, new Map([['img:deep', { kind: 'img', id: 'new' }]]));
  assert.equal(FullBackup.references(cloned)[0].id, 'new');
  assert.equal(FullBackup.assertReferences({ attachments: [{ id: '__proto__' }] }, [{ kind: 'attachment', id: '__proto__' }]), true);
});

test('assertReferences enforces exact kind/id coverage without inspecting opaque database bytes', async () => {
  const data = business(), files = originals();
  assert.throws(() => FullBackup.assertReferences(data, files.slice(1)), /missing referenced/);
  assert.throws(() => FullBackup.assertReferences(data, [...files, files[0]]), /duplicate/);
  assert.throws(() => FullBackup.assertReferences(data, [...files, { kind: 'img', id: 'orphan' }]), /unreferenced/);
  assert.throws(() => FullBackup.assertReferences(data, files.map(f => f.kind === 'img' ? { ...f, kind: 'file' } : f)), /unreferenced/);
  assert.equal(FullBackup.assertReferences({}, []), true);
  const bundle = await FullBackup.unpack(await FullBackup.pack(database, files.slice(1)));
  assert.throws(() => FullBackup.assertReferences(data, bundle.files), /missing referenced/);
  await assert.rejects(FullBackup.pack(database, [files[0], files[0]]), /duplicate/);
});

test('input snapshots prevent asynchronous pack/unpack mutation races', async () => {
  const db = new Uint8Array(database), files = originals(), original = originals();
  const pending = FullBackup.pack(db, files);
  db.fill(0); files[0].bytes.fill(0); files[1].id = 'changed';
  const zip = await pending, pendingRead = FullBackup.unpack(zip);
  zip.fill(0);
  const bundle = await pendingRead;
  assert.deepEqual(bundle.database, database);
  compareFiles(bundle.files, original);
});

test('files-only roundtrip allows partial originals, preserves IDs, and exposes no database/business metadata', async () => {
  const files = originals().slice(0, 3), source = { origin: 'http://127.0.0.1:1234', exportedAt: 1735689600000 };
  const zip = await FullBackup.packFiles(files, source), result = await FullBackup.unpackFiles(zip);
  compareFiles(result.files, files);
  assert.deepEqual(result.manifest.source, source);
  assert.equal(result.manifest.format, 'project-workbench-files');
  assert.equal(result.manifest.version, 1);
  assert.equal('database' in result, false);
  assert.equal('database' in result.manifest, false);
  assert.deepEqual(entries(zip).map(f => f.name), ['manifest.json', 'blobs/000000.bin', 'blobs/000001.bin', 'blobs/000002.bin']);
  const partial = await FullBackup.unpackFiles(await FullBackup.packFiles([files[0]]));
  assert.equal(partial.files[0].id, files[0].id);
  assert.equal(partial.manifest.source.origin, '');
  assert(Number.isFinite(Date.parse(partial.manifest.source.exportedAt)));
  await assert.rejects(FullBackup.packFiles([]), /files count/);
  await assert.rejects(FullBackup.packFiles([originals()[3]]), /kind/);
  await assert.rejects(FullBackup.packFiles([files[0], files[0]]), /duplicate/);
  await rejected(zip, /manifest field|format/);
  await rejected(await FullBackup.pack(database, files), /path|format/, true);
});

test('files-only forbids inserted database entries, manifest business records, and server file kind', async () => {
  const zip = await FullBackup.packFiles(originals().slice(0, 1));
  await rejected(rewrite(zip, files => files.push({ name: 'database.sqlite', data: database })), /path/, true);
  for (const property of ['database', 'projects', 'assets', '__proto__', 'constructor', 'prototype']) {
    await rejected(changeManifest(zip, m => Object.defineProperty(m, property, { value: {}, enumerable: true })), /manifest field/, true);
  }
  await rejected(changeManifest(zip, m => { m.files[0].kind = 'file'; }), /kind/, true);
  await rejected(changeManifest(zip, m => { m.source.database = {}; }), /manifest field/, true);
  await rejected(changeManifest(zip, m => { m.files[0].projects = []; }), /manifest field/, true);
  await assert.rejects(FullBackup.packFiles(originals().slice(0, 1), { origin: '', database }), /manifest field/);
  const clean = await FullBackup.unpackFiles(await FullBackup.packFiles([{ ...originals()[0], database, projects: [{ secret: true }] }]));
  assert.equal('projects' in clean.files[0], false);
  assert.equal('database' in clean.files[0], false);
});

test('corrupted CRC and SHA-256 are independently rejected for database and originals', async () => {
  const zip = await FullBackup.pack(database, originals());
  await rejected(mutateHeaders(zip, (b, l, c) => {
    const bad = (b.readUInt32LE(c + 16) ^ 1) >>> 0;
    b.writeUInt32LE(bad, c + 16); b.writeUInt32LE(bad, l + 14);
  }), /CRC/);
  for (const name of ['database.sqlite', 'blobs/000000.bin']) {
    await rejected(rewrite(zip, files => { files.find(f => f.name === name).data[0] ^= 1; }), /SHA-256 mismatch/);
  }
  await rejected(changeManifest(zip, m => { m.database.sha256 = '0'.repeat(64); }), /SHA-256 mismatch/);
  const fileZip = await FullBackup.packFiles(originals().slice(0, 1));
  await rejected(rewrite(fileZip, files => { files[1].data[0] ^= 1; }), /SHA-256 mismatch/, true);
});

test('every truncation and appended bytes are rejected', async () => {
  const zip = await FullBackup.pack(database, []);
  for (let i = 0; i < zip.length; i++) await rejected(zip.subarray(0, i));
  await rejected(Buffer.concat([Buffer.from(zip), Buffer.of(0)]), /EOCD|trailing/);
  await rejected(Buffer.of(80, 75), /truncated/);
});

test('duplicate ZIP paths, unsafe paths, unexpected entries and missing manifest are rejected', async () => {
  const zip = await FullBackup.pack(database, originals().slice(0, 1));
  await rejected(rewrite(zip, files => files.push(files[2])), /duplicate ZIP/);
  for (const name of ['../evil', '/manifest.json', 'blobs/../x.bin', 'blobs\\000000.bin', 'blobs/000000.bin/',
    'blobs/%2e%2e.bin', 'C:/evil', 'blobs/00000.bin', 'blobs/000000.bin\0', 'blobs/文件.bin', 'unknown.json']) {
    await rejected(rewrite(zip, files => { files[2].name = name; }), /path/);
  }
  await rejected(rewrite(zip, files => files.shift()), /manifest/);
  await rejected(rewrite(zip, files => files.push({ name: 'blobs/009999.bin', data: bytes('unlisted') })), /count mismatch/);
});

test('ZIP local/central names, CRC, sizes, timestamps, and offsets must agree exactly', async () => {
  const zip = await FullBackup.pack(database, originals());
  for (const offset of [4, 6, 8, 10, 12, 14, 18, 22, 26, 28]) {
    await rejected(mutateHeaders(zip, (b, l) => { b[l + offset] ^= 1; }), /mismatch/);
  }
  await rejected(mutateHeaders(zip, (b, l) => { b[l + 30] ^= 1; }), /path mismatch/);
  await rejected(mutateHeaders(zip, (b, l, c) => { b.writeUInt32LE(1, c + 42); }), /offset/);
  await rejected(mutateHeaders(zip, (b, l, c) => { b.writeUInt32LE(0, c + 42); }, 1), /offset/);
  await rejected(mutateHeaders(zip, (b, l, c, e) => { b.writeUInt32LE(b.readUInt32LE(e + 12) + 1, e + 12); }), /directory size/);
});

test('ZIP rejects compression, encryption, descriptors, non-UTF8, comments, attributes and multidisk/ZIP64', async () => {
  const zip = await FullBackup.pack(database, []);
  const cases = [
    (b, l, c) => { b.writeUInt16LE(8, l + 8); b.writeUInt16LE(8, c + 10); },
    ...[0, 0x0801, 0x0808].map(flags => (b, l, c) => { b.writeUInt16LE(flags, l + 6); b.writeUInt16LE(flags, c + 8); }),
    ...[30, 32, 34, 36, 38].map(offset => (b, l, c) => { b[c + offset] = 1; }),
    (b, l, c) => { b.writeUInt16LE(45, c + 6); b.writeUInt16LE(45, l + 4); },
    (b, l, c, e) => { b.writeUInt16LE(1, e + 4); },
    (b, l, c, e) => { b.writeUInt16LE(1, e + 6); },
    (b, l, c, e) => { b.writeUInt16LE(1, e + 20); },
    (b, l, c, e) => { b.writeUInt16LE(0xffff, e + 8); b.writeUInt16LE(0xffff, e + 10); }
  ];
  for (const fn of cases) await rejected(mutateHeaders(zip, fn));
  await rejected(mutateHeaders(zip, (b, l, c) => { b[l + 30] = 255; b[c + 46] = 255; }), /encoded data|UTF-8/);
});

test('ZIP advertised oversized/truncated payloads and manifest limits fail before data allocation', async () => {
  const zip = await FullBackup.pack(database, originals().slice(0, 1));
  for (const size of [FullBackup.MAX_BYTES + 1, 0xffffffff]) {
    await rejected(mutateHeaders(zip, (b, l, c) => {
      b.writeUInt32LE(size, l + 18); b.writeUInt32LE(size, l + 22);
      b.writeUInt32LE(size, c + 20); b.writeUInt32LE(size, c + 24);
    }, 2), /entry size/);
  }
  await rejected(mutateHeaders(zip, (b, l, c) => {
    const size = 4 * 1024 * 1024 + 1;
    b.writeUInt32LE(size, l + 18); b.writeUInt32LE(size, l + 22);
    b.writeUInt32LE(size, c + 20); b.writeUInt32LE(size, c + 24);
  }), /manifest exceeds/);
  await rejected(mutateHeaders(zip, (b, l, c) => {
    const size = 123456;
    b.writeUInt32LE(size, l + 18); b.writeUInt32LE(size, l + 22);
    b.writeUInt32LE(size, c + 20); b.writeUInt32LE(size, c + 24);
  }, 2), /truncated|overlapping/);
  await rejected(rewrite(zip, files => { files[0].data = new Uint8Array(4 * 1024 * 1024 + 1); }), /manifest exceeds/);
  const manyNames = Array.from({ length: 1100 }, (_, i) => ({ kind: 'img', id: 'x' + i, name: 'x'.repeat(4096), bytes: new Uint8Array() }));
  await assert.rejects(FullBackup.packFiles(manyNames), /manifest exceeds/);
});

test('aggregate payload and ZIP overhead limits reject before copying shared source buffers', async () => {
  const data = new Uint8Array(1024 * 1024);
  const files = Array.from({ length: 513 }, (_, i) => ({ kind: 'img', id: 'size-' + i, bytes: data }));
  await assert.rejects(FullBackup.packFiles(files), /backup exceeds 512 MiB/);
  await assert.rejects(FullBackup.packFiles(files.slice(0, 512)), /ZIP exceeds 512 MiB/);
  await assert.rejects(FullBackup.pack(database, files.slice(0, 512)), /backup exceeds 512 MiB/);
  assert.deepEqual(FullBackup.references({ text: '['.repeat(100000) }), []);
});

test('manifest format/version, schema, duplicate IDs/keys, sizes, hashes, and path assignments are strict', async () => {
  const zip = await FullBackup.pack(database, originals());
  const changes = [
    m => { m.format = 'project-workbench-files'; }, m => { m.version = 2; },
    m => { m.database.size++; }, m => { m.database.path = '../database.sqlite'; },
    m => { m.files[0].sha256 = 'z'.repeat(64); }, m => { m.files[0].size = -1; },
    m => { m.files[0].size = 0.5; }, m => { m.files[0].size = '4'; },
    m => { m.files[0].id = '../unsafe'; }, m => { m.files[0].kind = 'database'; },
    m => { m.files[1].kind = m.files[0].kind; m.files[1].id = m.files[0].id; },
    m => { m.files[1].path = m.files[0].path; }, m => { m.files[0].path = 'database.sqlite'; },
    m => { m.files[0].name = {}; }, m => { m.files[0].mime = 7; },
    m => { m.files.pop(); }, m => { m.files = {}; }, m => { m.database = null; },
    m => { m.exportedAt = 'invalid'; }, m => { delete m.format; }
  ];
  for (const fn of changes) await rejected(changeManifest(zip, fn));
  for (const content of ['{broken', 'null', '[]', '{}']) {
    await rejected(rewrite(zip, files => { files[0].data = bytes(content); }));
  }
  for (const key of ['version', 'format', 'files']) {
    await rejected(rewrite(zip, files => {
      const text = decoder.decode(files[0].data), value = JSON.parse(text)[key];
      files[0].data = bytes('{"' + key + '":' + JSON.stringify(value) + ',' + text.slice(1));
    }), /duplicate manifest key/);
  }
  await rejected(rewrite(zip, files => {
    const text = decoder.decode(files[0].data);
    files[0].data = bytes(text.replace('"version":1', '"version":1,"versi\\u006fn":1'));
  }), /duplicate manifest key/);
});

test('10,000-original limit permits the boundary and rejects excess at both API and ZIP layers', async () => {
  const files = Array.from({ length: 10000 }, (_, i) => ({ kind: 'img', id: 'image-' + i, bytes: new Uint8Array() }));
  const zip = await FullBackup.packFiles(files), result = await FullBackup.unpackFiles(zip);
  assert.equal(result.files.length, 10000);
  await assert.rejects(FullBackup.packFiles([...files, { ...files[0], id: 'extra' }]), /files count/);
  await rejected(mutateHeaders(zip, (b, l, c, e) => {
    b.writeUInt16LE(10002, e + 8); b.writeUInt16LE(10002, e + 10);
  }), /entry count/, true);
});

test('browser global uses lexical DocExport/WebCrypto; Node export falls back to built-in crypto', async () => {
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'fullbackup.js'), 'utf8');
  const browser = vm.createContext({ window: {}, crypto: crypto.webcrypto, TextEncoder, TextDecoder, Uint8Array, DataView });
  vm.runInContext(fs.readFileSync(path.join(root, 'docexport.js'), 'utf8'), browser);
  vm.runInContext(code, browser);
  assert.equal(typeof browser.window.FullBackup.packFiles, 'function');
  const browserZip = await browser.window.FullBackup.pack(database, originals());
  compareFiles((await FullBackup.unpack(browserZip)).files, originals());
  let fallbackCalls = 0;
  const node = vm.createContext({ module: { exports: {} }, TextEncoder, TextDecoder, Uint8Array, DataView,
    require: name => {
      if (name === './docexport.js') return DocExport;
      assert.equal(name, 'node:crypto'); fallbackCalls++; return crypto;
    }
  });
  vm.runInContext(code, node);
  const localZip = await node.module.exports.packFiles(originals().slice(0, 3));
  assert(fallbackCalls > 0);
  compareFiles((await browser.window.FullBackup.unpackFiles(localZip)).files, originals().slice(0, 3));
  compareFiles((await node.module.exports.unpackFiles(localZip)).files, originals().slice(0, 3));
});
