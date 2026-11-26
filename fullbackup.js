'use strict';

const FullBackup = (function () {
  const MAX_BYTES = 512 * 1024 * 1024;
  const MAX_FILES = 10000;
  const MAX_MANIFEST = 4 * 1024 * 1024;
  const FULL_FORMAT = 'project-workbench-backup';
  const FILES_FORMAT = 'project-workbench-files';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fail = message => { throw new Error('FullBackup: ' + message); };
  const check = (ok, message) => { if (!ok) fail(message); };
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const keyOf = file => file.kind + ':' + file.id;
  const blobPath = i => 'blobs/' + String(i).padStart(6, '0') + '.bin';

  function zipAPI() {
    const api = typeof DocExport !== 'undefined' ? DocExport :
      typeof require === 'function' ? require('./docexport.js') : null;
    check(api && typeof api.zipStore === 'function' && typeof api.crc32 === 'function', 'DocExport is required');
    return api;
  }

  function byteArray(value, label) {
    check(value instanceof Uint8Array, label + ' must be Uint8Array');
    check(value.byteLength <= MAX_BYTES, label + ' exceeds 512 MiB size limit');
    return value;
  }

  function identity(file, filesOnly) {
    check(object(file), 'invalid file descriptor');
    check(own(file, 'kind') && ['license', 'attachment', 'img', ...(filesOnly ? [] : ['file'])].includes(file.kind), 'invalid file kind');
    check(own(file, 'id') && typeof file.id === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(file.id), 'invalid file id');
  }

  function string(value, label, max) {
    check(typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value), 'invalid ' + label);
    return value;
  }

  function metadata(file, filesOnly) {
    identity(file, filesOnly);
    const out = { kind: file.kind, id: file.id };
    if (own(file, 'name')) out.name = string(file.name, 'file name', 4096);
    if (own(file, 'type')) out.type = string(file.type, 'file type', 256);
    out.mime = own(file, 'mime') ? string(file.mime, 'file mime', 256) : out.type || 'application/octet-stream';
    return out;
  }

  // Consume external destinations too, so embedded img:/file: text is never a stored reference.
  function tokens(text, replace) {
    const link = /!?\[(?:\\[^\r\n]|[^\[\]\\\r\n])*\]\(/g;
    const internal = /^([ \t]*<?)(img|file):([A-Za-z0-9_-]+)(>?(?:[ \t]+(?:"[^"\r\n]*"|'[^'\r\n]*'))?[ \t]*)$/;
    const chunks = [];
    let match, last = 0;
    while ((match = link.exec(text))) {
      const start = link.lastIndex;
      let end = start, depth = 1, quote = '', angle = false;
      for (; end < text.length; end++) {
        const c = text[end];
        if (c === '\r' || c === '\n') break;
        if (c === '\\') { end++; continue; }
        if (quote) { if (c === quote) quote = ''; continue; }
        if (angle) { if (c === '>') angle = false; continue; }
        if ((c === '"' || c === "'") && (end === start || /[ \t]/.test(text[end - 1]))) { quote = c; continue; }
        if (c === '<' && (end === start || /[ \t]/.test(text[end - 1]))) { angle = true; continue; }
        if (c === '(') depth++;
        if (c === ')' && --depth === 0) break;
      }
      link.lastIndex = end + 1;
      if (depth !== 0) continue;
      const ref = internal.exec(text.slice(start, end));
      if (!ref || ref[1].endsWith('<') !== ref[4].startsWith('>')) continue;
      const target = replace(ref[2], ref[3]);
      if (target) {
        chunks.push(text.slice(last, start), ref[1] + target.kind + ':' + target.id + ref[4]);
        last = end;
      }
    }
    return chunks.length ? chunks.join('') + text.slice(last) : text;
  }

  function visitStrings(data, fn) {
    const stack = [data], seen = new WeakSet();
    while (stack.length) {
      const value = stack.pop();
      if (typeof value === 'string') fn(value);
      else if (value && typeof value === 'object' && !seen.has(value)) {
        seen.add(value);
        for (const key of Object.keys(value)) stack.push(value[key]);
      }
    }
  }

  function references(data) {
    const refs = new Map();
    const add = (kind, item) => {
      identity({ kind, id: item.id }, false);
      const key = kind + ':' + item.id;
      if (refs.has(key)) return;
      const ref = { kind, id: item.id };
      if (own(item, 'name')) ref.name = item.name;
      if (own(item, 'type')) ref.type = item.type;
      refs.set(key, ref);
      check(refs.size <= MAX_FILES, 'too many referenced files');
    };
    if (object(data)) {
      for (const asset of own(data, 'assets') && Array.isArray(data.assets) ? data.assets : []) {
        for (const file of asset && own(asset, 'licenses') && Array.isArray(asset.licenses) ? asset.licenses : []) {
          if (file && file.demo !== true) add('license', file);
        }
      }
      for (const file of own(data, 'attachments') && Array.isArray(data.attachments) ? data.attachments : []) {
        if (file && file.demo !== true) add('attachment', file);
      }
    }
    visitStrings(data, text => tokens(text, (kind, id) => { add(kind, { id }); }));
    return Array.from(refs.values());
  }

  function remap(data, mapping) {
    check(mapping && typeof mapping.get === 'function', 'mapping must be a Map');
    const replace = text => tokens(text, (kind, id) => {
      const target = mapping.get(kind + ':' + id);
      if (target === undefined) return null;
      identity(target, false);
      check(target.kind === 'img' || target.kind === 'file', 'image mapping must target img/file');
      return target;
    });
    if (typeof data === 'string') return replace(data);
    if (!data || typeof data !== 'object') return data;
    const out = Array.isArray(data) ? new Array(data.length) : {};
    const seen = new WeakMap([[data, out]]), stack = [[data, out]];
    while (stack.length) {
      const [source, target] = stack.pop();
      for (const key of Object.keys(source)) {
        let value = source[key];
        if (typeof value === 'string') value = replace(value);
        else if (value && typeof value === 'object') {
          if (!seen.has(value)) {
            const copy = Array.isArray(value) ? new Array(value.length) : {};
            seen.set(value, copy); stack.push([value, copy]);
          }
          value = seen.get(value);
        }
        Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
      }
    }
    return out;
  }

  function assertReferences(data, files) {
    check(Array.isArray(files) && files.length <= MAX_FILES, 'invalid files count');
    const remaining = new Set(references(data).map(keyOf));
    const seen = new Set();
    for (const file of files) {
      identity(file, false);
      const key = keyOf(file);
      check(!seen.has(key), 'duplicate file: ' + key);
      seen.add(key);
      check(remaining.delete(key), 'unreferenced file: ' + key);
    }
    check(!remaining.size, 'missing referenced files: ' + Array.from(remaining).join(', '));
    return true;
  }

  async function sha256(bytes) {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
      return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
    }
    if (typeof require === 'function') return require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    if (typeof Sha256 !== 'undefined') return Sha256.hex(bytes);
    fail('SHA-256 requires WebCrypto (secure browser context)');
  }

  function shape(value, required, optional = []) {
    check(object(value), 'invalid manifest object');
    check(required.every(key => own(value, key)), 'missing manifest field');
    check(Object.keys(value).every(key => required.includes(key) || optional.includes(key)), 'unexpected manifest field');
  }

  function timestamp(value) {
    check((typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8640000000000000) ||
      (typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value))), 'invalid exportedAt');
    return value;
  }

  function sourceInfo(source) {
    shape(source, [], ['origin', 'exportedAt']);
    return {
      origin: own(source, 'origin') ? string(source.origin, 'source origin', 2048) : '',
      exportedAt: own(source, 'exportedAt') ? timestamp(source.exportedAt) : new Date().toISOString()
    };
  }

  function encodeManifest(manifest) {
    const bytes = encoder.encode(JSON.stringify(manifest));
    check(bytes.length <= MAX_MANIFEST, 'manifest exceeds 4 MiB size limit');
    return bytes;
  }

  async function build(database, files, source, filesOnly) {
    check(Array.isArray(files) && files.length <= MAX_FILES && (!filesOnly || files.length > 0), 'invalid files count');
    let total = filesOnly ? 0 : byteArray(database, 'database').byteLength;
    check(filesOnly || total > 0, 'empty database');
    const seen = new Set();
    const descriptors = files.map((file, i) => {
      const meta = metadata(file, filesOnly), key = keyOf(meta);
      check(!seen.has(key), 'duplicate file: ' + key); seen.add(key);
      total += byteArray(file.bytes, 'file').byteLength;
      check(total <= MAX_BYTES, 'backup exceeds 512 MiB size limit');
      return { ...meta, path: blobPath(i), size: file.bytes.byteLength, sha256: '0'.repeat(64) };
    });
    const manifest = filesOnly ? { format: FILES_FORMAT, version: 1, source: sourceInfo(source), files: descriptors } : {
      format: FULL_FORMAT, version: 1, exportedAt: new Date().toISOString(),
      database: { path: 'database.sqlite', size: database.byteLength, sha256: '0'.repeat(64) }, files: descriptors
    };
    const initial = encodeManifest(manifest);
    const paths = ['manifest.json', ...(!filesOnly ? ['database.sqlite'] : []), ...descriptors.map(f => f.path)];
    const size = total + initial.length + 22 + paths.reduce((sum, path) => sum + 76 + 2 * encoder.encode(path).length, 0);
    check(size <= MAX_BYTES, 'ZIP exceeds 512 MiB size limit');
    // Snapshot before the first await so caller mutations cannot invalidate the digests.
    const payloads = files.map(file => new Uint8Array(file.bytes));
    const entries = [];
    if (!filesOnly) {
      const bytes = new Uint8Array(database);
      entries.push({ name: 'database.sqlite', data: bytes });
      manifest.database.sha256 = await sha256(bytes);
    }
    for (let i = 0; i < payloads.length; i++) {
      descriptors[i].sha256 = await sha256(payloads[i]);
      entries.push({ name: descriptors[i].path, data: payloads[i] });
    }
    entries.unshift({ name: 'manifest.json', data: encodeManifest(manifest) });
    return zipAPI().zipStore(entries);
  }

  function readZip(input, filesOnly) {
    byteArray(input, 'ZIP');
    check(input.length >= 22, 'truncated ZIP');
    const bytes = new Uint8Array(input), view = new DataView(bytes.buffer);
    const u16 = n => view.getUint16(n, true), u32 = n => view.getUint32(n, true);
    const end = bytes.length - 22;
    check(u32(end) === 0x06054b50 && u16(end + 20) === 0, 'invalid ZIP EOCD or trailing data');
    check(u16(end + 4) === 0 && u16(end + 6) === 0 && u16(end + 8) === u16(end + 10), 'invalid ZIP disk/count');
    const count = u16(end + 10), centralSize = u32(end + 12), centralStart = u32(end + 16);
    check(count >= 2 && count <= MAX_FILES + (filesOnly ? 1 : 2), 'invalid ZIP entry count');
    check(centralStart + centralSize === end && centralSize >= count * 46, 'invalid ZIP central directory size');
    const entries = new Map(), crc32 = zipAPI().crc32;
    let central = centralStart, local = 0, total = 0;
    for (let i = 0; i < count; i++) {
      check(central + 46 <= end && u32(central) === 0x02014b50, 'truncated ZIP central entry');
      check(u16(central + 4) === 20 && u16(central + 6) === 20 && u16(central + 8) === 0x0800 && u16(central + 10) === 0,
        'ZIP requires UTF-8 STORE entries without encryption/descriptors');
      check(u16(central + 30) === 0 && u16(central + 32) === 0 && u16(central + 34) === 0 &&
        u16(central + 36) === 0 && u32(central + 38) === 0, 'unsupported ZIP extra/comment/disk/attributes');
      const length = u16(central + 28), size = u32(central + 24), crc = u32(central + 16);
      check(length > 0 && length <= 32 && central + 46 + length <= end, 'invalid ZIP path length');
      check(size <= MAX_BYTES && u32(central + 20) === size, 'invalid ZIP entry size');
      const name = decoder.decode(bytes.subarray(central + 46, central + 46 + length));
      check(name === 'manifest.json' || (!filesOnly && name === 'database.sqlite') || /^blobs\/\d{6}\.bin$/.test(name), 'unsafe or unexpected ZIP path: ' + name);
      check(!entries.has(name), 'duplicate ZIP path: ' + name);
      check(name !== 'manifest.json' || size <= MAX_MANIFEST, 'manifest exceeds 4 MiB size limit');
      total += size; check(total <= MAX_BYTES, 'ZIP contents exceed 512 MiB size limit');
      check(u32(central + 42) === local && local + 30 <= centralStart && u32(local) === 0x04034b50, 'invalid ZIP local offset/header');
      check(u16(local + 4) === u16(central + 6) && u16(local + 6) === u16(central + 8) &&
        u16(local + 8) === u16(central + 10) && u16(local + 10) === u16(central + 12) &&
        u16(local + 12) === u16(central + 14) && u32(local + 14) === crc &&
        u32(local + 18) === size && u32(local + 22) === size && u16(local + 26) === length && u16(local + 28) === 0,
      'ZIP local/central mismatch');
      const start = local + 30 + length;
      check(start + size <= centralStart, 'truncated or overlapping ZIP entry');
      for (let j = 0; j < length; j++) check(bytes[local + 30 + j] === bytes[central + 46 + j], 'ZIP local/central path mismatch');
      const data = bytes.subarray(start, start + size);
      check(crc32(data) === crc, 'ZIP CRC mismatch: ' + name);
      entries.set(name, data);
      local = start + size; central += 46 + length;
    }
    check(central === end && local === centralStart, 'ZIP contains unlisted entries or gaps');
    check(entries.has('manifest.json'), 'missing manifest.json');
    return entries;
  }

  function parseManifest(bytes) {
    const text = decoder.decode(bytes);
    let manifest;
    try { manifest = JSON.parse(text); } catch (_) { fail('invalid manifest JSON'); }
    // JSON.parse silently accepts duplicate keys; reject ambiguous metadata before using it.
    const stack = [], re = /"(?:[^"\\]|\\[\s\S])*"|[{}\[\]:,]/g;
    let match;
    while ((match = re.exec(text))) {
      const token = match[0], frame = stack[stack.length - 1];
      if (token === '{') stack.push({ keys: new Set(), key: true });
      else if (token === '[') stack.push({ keys: null });
      else if (token === '}' || token === ']') stack.pop();
      else if (frame && frame.keys) {
        if (token === ',') frame.key = true;
        else if (token[0] === '"' && frame.key) {
          const key = JSON.parse(token);
          check(!frame.keys.has(key), 'duplicate manifest key: ' + key);
          frame.keys.add(key); frame.key = false;
        }
      }
    }
    return manifest;
  }

  function entryInfo(info, path, entries) {
    check(info.path === path && entries.has(path), 'missing or invalid manifest path: ' + path);
    check(Number.isSafeInteger(info.size) && info.size >= 0 && info.size <= MAX_BYTES && info.size === entries.get(path).length, 'manifest size mismatch: ' + path);
    check(typeof info.sha256 === 'string' && /^[a-f0-9]{64}$/.test(info.sha256), 'invalid SHA-256: ' + path);
  }

  async function read(input, filesOnly) {
    const entries = readZip(input, filesOnly), manifest = parseManifest(entries.get('manifest.json'));
    shape(manifest, filesOnly ? ['format', 'version', 'source', 'files'] : ['format', 'version', 'exportedAt', 'database', 'files']);
    check(manifest.format === (filesOnly ? FILES_FORMAT : FULL_FORMAT) && manifest.version === 1, 'unsupported backup format/version');
    if (filesOnly) {
      shape(manifest.source, ['origin', 'exportedAt']); sourceInfo(manifest.source);
    } else {
      timestamp(manifest.exportedAt);
      shape(manifest.database, ['path', 'size', 'sha256']);
      entryInfo(manifest.database, 'database.sqlite', entries);
      check(manifest.database.size > 0, 'empty database');
    }
    check(Array.isArray(manifest.files) && manifest.files.length <= MAX_FILES && (!filesOnly || manifest.files.length > 0), 'invalid manifest files count');
    check(entries.size === manifest.files.length + (filesOnly ? 1 : 2), 'ZIP/manifest entry count mismatch');
    const seen = new Set();
    const files = manifest.files.map((file, i) => {
      shape(file, ['kind', 'id', 'path', 'size', 'sha256'], ['name', 'type', 'mime']);
      const meta = metadata(file, filesOnly), key = keyOf(meta);
      check(!seen.has(key), 'duplicate manifest file: ' + key); seen.add(key);
      entryInfo(file, blobPath(i), entries);
      return { ...meta, bytes: entries.get(file.path) };
    });
    const infos = filesOnly ? manifest.files : [manifest.database, ...manifest.files];
    for (const info of infos) check(await sha256(entries.get(info.path)) === info.sha256, 'SHA-256 mismatch: ' + info.path);
    return filesOnly ? { files, manifest } : { database: entries.get('database.sqlite'), files, manifest };
  }

  return {
    MAX_BYTES, references, remap, assertReferences,
    pack: async (database, files) => build(database, files, null, false),
    unpack: async bytes => read(bytes, false),
    packFiles: async (files, source = {}) => build(null, files, source, true),
    unpackFiles: async bytes => read(bytes, true)
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = FullBackup;
if (typeof window !== 'undefined') window.FullBackup = FullBackup;
