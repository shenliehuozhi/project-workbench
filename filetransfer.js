'use strict';
const FileTransfer = (function () {
  const KEY = 'pwb_file_migration_v1';
  const validId = id => /^[A-Za-z0-9_-]{1,100}$/.test(id);
  function filePath(kind, id) {
    if (!['license', 'attachment', 'img'].includes(kind) || !validId(id)) throw new Error('原文件类型或编号不合法');
    return '/api/files/' + kind + '/' + id;
  }
  async function digest(bytes) {
    /* 优先 WebCrypto（快）；局域网 http://内网IP 不算安全上下文，crypto.subtle 不存在，
       退到纯 JS 实现。两条路径算出的十六进制完全一致，服务端不区分来源。 */
    if (globalThis.crypto && crypto.subtle) {
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    }
    if (typeof Sha256 !== 'undefined') return Sha256.hex(bytes);
    throw new Error('这个浏览器算不了文件校验，请换 Chrome / Edge 打开');
  }
  async function json(url, options) {
    const response = await fetch(url, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options));
    const body = await response.json();
    if (!response.ok) {
      const error = new Error(body.error || '服务端请求失败（HTTP ' + response.status + '）');
      error.status = response.status;
      throw error;
    }
    return body;
  }
  function post(url, body) {
    return json(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WB-Protocol': '2' }, body: JSON.stringify(body) });
  }
  async function get(kind, id) {
    const response = await fetch(filePath(kind, id), { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('读取服务端原文件失败（HTTP ' + response.status + '）');
    return response.blob();
  }
  async function verify(kind, id, sha256, size) {
    const meta = await json(filePath(kind, id) + '/info');
    if (meta.sha256 !== sha256 || meta.size !== size) throw new Error('服务端已存在同编号不同内容，未覆盖原文件');
    const blob = await get(kind, id);
    if (!blob || blob.size !== size || await digest(await blob.arrayBuffer()) !== sha256) throw new Error('服务端原文件读回校验失败');
    return meta;
  }
  async function put(kind, id, blob, url) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha256 = await digest(bytes);
    let result;
    try {
      result = await json(url || filePath(kind, id), {
        method: 'PUT', headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-WB-Protocol': '2',
          'X-Content-SHA256': sha256, 'X-File-Name': encodeURIComponent(blob.name || id) }, body: bytes
      });
    } catch (error) {
      if (error.status) throw error;
      await verify(kind, id, sha256, bytes.length);
      if (url) throw new Error('原件已落盘，但批次登记结果未知；请点“继续上次批次”核对，不要新建批次');
    }
    const meta = await verify(kind, id, sha256, bytes.length);
    return Object.assign({}, result, meta);
  }
  async function collect(stores, refs) {
    const names = new Map((refs || []).map(ref => [ref.kind + ':' + ref.id, ref]));
    const files = [];
    let size = 0, memoryCount = 0;
    for (const store of stores) {
      const found = new Map();
      if (store.db) await new Promise((resolve, reject) => {
        try {
          const request = store.db.transaction('files', 'readonly').objectStore('files').openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return resolve();
            found.set(String(cursor.key), cursor.value);
            cursor.continue();
          };
          request.onerror = () => reject(new Error('读取浏览器原文件清单失败，未假定为空'));
        } catch (e) { reject(e); }
      });
      for (const [id, blob] of Object.entries(store.memory || {})) { found.set(id, blob); memoryCount++; }
      for (const [id, blob] of found) {
        filePath(store.kind, id);
        if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('浏览器原文件格式异常：' + id);
        size += blob.size;
        if (size > FullBackup.MAX_BYTES - 4 * 1024 * 1024) throw new Error('原文件总量超过单包 512 MB 上限，未生成截断包');
        const ref = names.get(store.kind + ':' + id) || {};
        files.push({ kind: store.kind, id, name: ref.name || blob.name || id,
          mime: blob.type || ref.mime || 'application/octet-stream', bytes: new Uint8Array(await blob.arrayBuffer()) });
      }
    }
    return { files, memoryCount, size };
  }
  function pending() {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || !validId(value.id)) throw new Error('迁移批次记录损坏，请先导出原文件并核对服务端批次');
    return value;
  }
  function remember(value) { localStorage.setItem(KEY, JSON.stringify(value)); }
  async function migrate(files, expectedVersion, progress, resume) {
    let batch = pending();
    if (!resume && batch) throw new Error('存在未完成批次，请先点“继续上次批次”核对');
    if (resume && !batch) throw new Error('本浏览器没有待继续的批次');
    if (!batch) {
      batch = { id: 'mb' + crypto.randomUUID().replace(/-/g, ''), source: location.origin, state: 'uploading',
        files: await Promise.all(files.map(async f => ({ kind: f.kind, id: f.id, sha256: await digest(f.bytes), size: f.bytes.length }))) };
      remember(batch);
    }
    let remote;
    try { remote = await json('/api/migration/batches/' + batch.id); }
    catch (error) {
      if (error.status !== 404) throw error;
      remote = await post('/api/migration/batches', { id: batch.id, source: batch.source });
    }
    if (remote.state === 'committed') { localStorage.removeItem(KEY); return remote; }
    const available = new Map(files.map(file => [file.kind + ':' + file.id, file]));
    for (let i = 0; i < batch.files.length; i++) {
      const ref = batch.files[i];
      if (progress) progress('正在校验并补齐原文件 ' + (i + 1) + ' / ' + batch.files.length);
      const f = available.get(ref.kind + ':' + ref.id);
      if (!f) {
        const entries = Array.isArray(remote.files) ? remote.files : Object.values(remote.files || {});
        if (!entries.some(entry => entry.kind === ref.kind && entry.id === ref.id)) throw new Error('批次仍缺少原件：' + ref.id + '；请回原浏览器继续，或重新选择同一迁移包');
        await verify(ref.kind, ref.id, ref.sha256, ref.size);
        continue;
      }
      if (await digest(f.bytes) !== ref.sha256) throw new Error('本地原件与批次登记不一致：' + ref.id);
      await put(f.kind, f.id, new File([f.bytes], f.name, { type: f.mime }),
        '/api/migration/batches/' + batch.id + '/files/' + f.kind + '/' + f.id);
    }
    batch.state = 'committing'; remember(batch);
    if (progress) progress('正在按数据库版本提交截图引用，浏览器原件保持不变');
    try {
      const result = await post('/api/migration/batches/' + batch.id + '/commit', { expectedVersion });
      if (result.state !== 'committed') throw new Error('服务端未确认批次完成');
      localStorage.removeItem(KEY);
      return result;
    } catch (error) {
      const state = await json('/api/migration/batches/' + batch.id).catch(() => null);
      if (state && state.state === 'committed') { localStorage.removeItem(KEY); return state; }
      throw new Error(error.message + '；批次编号 ' + batch.id + '，已上传原件保留，请先核对批次再继续');
    }
  }
  return { get, put, digest, collect, pending, migrate, inventory: () => json('/api/migration/inventory') };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FileTransfer;
