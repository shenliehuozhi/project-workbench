/* 目录备份按天保留完整包；旧版仅数据库的导出不计入完整备份时间。 */
'use strict';

const BackupCenter = (function () {
  const IDB_NAME = 'project_workbench_backup';
  const IDB_STORE = 'handles';
  const IDB_KEY = 'dir';
  const LS_STATE = 'pwb_backup_state_v1';
  const RETRY_DELAY = 30 * 60 * 1000;

  let handle = null;
  let directoryId = '';
  let queue = Promise.resolve();
  let timer = null;
  let source = null;
  let paused = false;
  let draining = false;
  let retryAt = 0;
  const state = {
    enabled: false, dirName: '', lastBackupAt: 0, format: 'full-v1',
    scheduleTime: '18:00', retentionCount: 7, scheduleId: '', directoryId: '',
    lastScheduledDay: '', lastError: '', lastWarning: ''
  };

  function supported() {
    return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
  }

  function dispatch(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* 无 DOM */ }
  }

  /* ---------- 状态：上次备份时间 / 目录名存 localStorage ---------- */
  function loadState() {
    try {
      const raw = localStorage.getItem(LS_STATE);
      if (raw) {
        const o = JSON.parse(raw);
        state.lastBackupAt = o.format === 'full-v1' ? Number(o.lastBackupAt) || 0 : 0;
        state.dirName = String(o.dirName || '');
        state.enabled = !!o.enabled;
        state.scheduleTime = validTime(o.scheduleTime) ? o.scheduleTime : '18:00';
        state.retentionCount = Number.isInteger(o.retentionCount) && o.retentionCount >= 1 && o.retentionCount <= 365 ? o.retentionCount : 7;
        state.scheduleId = /^[a-f0-9]{24}$/.test(o.scheduleId || '') ? o.scheduleId : '';
        state.directoryId = String(o.directoryId || '');
        state.lastScheduledDay = /^\d{8}$/.test(o.lastScheduledDay || '') ? o.lastScheduledDay : '';
        state.lastError = String(o.lastError || '');
        state.lastWarning = String(o.lastWarning || '');
      }
    } catch (e) { /* 状态损坏就当从没备份过 */ }
    return state;
  }
  function saveState() {
    try { localStorage.setItem(LS_STATE, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
  }
  function markBackedUp(dirName) {
    state.lastBackupAt = Date.now();
    if (dirName !== undefined) state.dirName = dirName;
    saveState();
  }
  /* 距上次备份多少天；从未备份返回 -1 */
  function daysSince() {
    if (!state.lastBackupAt) return -1;
    return Math.max(0, Math.floor((Date.now() - state.lastBackupAt) / 86400000));
  }

  /* ---------- 目录句柄持久化：IndexedDB 存 FileSystemDirectoryHandle ---------- */
  function idb() {
    return new Promise(resolve => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  function idbGet() {
    return idb().then(d => {
      if (!d) return null;
      return new Promise(resolve => {
        try {
          const req = d.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    });
  }
  function idbPut(h) {
    return idb().then(d => {
      if (!d) return false;
      return new Promise(resolve => {
        try {
          const tx = d.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(h, IDB_KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    });
  }
  function idbDelete() {
    return idb().then(d => {
      if (!d) return;
      return new Promise(resolve => {
        try {
          const tx = d.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(IDB_KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    });
  }

  async function verifyPermission(ask, selected = handle) {
    if (!selected) return false;
    const opts = { mode: 'readwrite' };
    try {
      if ((await selected.queryPermission(opts)) === 'granted') return true;
      if (ask && (await selected.requestPermission(opts)) === 'granted') return true;
    } catch (e) { /* 句柄失效等，一律当没权限 */ }
    return false;
  }

  function newId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('');
  }
  function validTime(value) { return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
  function configure({ time, keep }) {
    if (!validTime(time)) throw new Error('请选择有效的每日备份时间');
    if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw new Error('备份保留份数须为 1～365 的整数');
    loadState();
    state.scheduleTime = time;
    state.retentionCount = keep;
    saveState();
    resetTimer(); schedule();
    return state;
  }

  async function enable() {
    if (!supported()) throw new Error('当前浏览器不支持文件系统访问 API，请用 Chrome / Edge');
    const h = await window.showDirectoryPicker({ id: 'pwb-backup', mode: 'readwrite' });
    await queue;
    loadState();
    const same = handle && await h.isSameEntry?.(handle);
    handle = h;
    await idbPut(h);
    state.scheduleId = state.scheduleId || newId();
    if (!same) { state.lastScheduledDay = ''; state.directoryId = newId(); }
    directoryId = state.directoryId;
    state.enabled = true;
    state.dirName = String(h.name || '');
    state.lastError = ''; retryAt = 0;
    saveState();
    resetTimer(); schedule();
    return state.dirName;
  }

  async function disable() {
    state.enabled = false;
    saveState(); resetTimer();
    await queue;
    handle = null;
    state.dirName = '';
    state.lastError = ''; state.lastWarning = '';
    saveState();
    await idbDelete();
  }

  async function reauthorize() {
    loadState();
    if (!handle || directoryId !== state.directoryId) handle = await idbGet();
    if (!handle) return false;
    const ok = await verifyPermission(true);
    if (ok) {
      directoryId = state.directoryId;
      state.scheduleId = state.scheduleId || newId();
      state.enabled = true; state.lastError = ''; retryAt = 0;
      saveState(); resetTimer(); schedule();
    }
    return ok;
  }

  async function init() {
    loadState();
    if (!supported()) return { supported: false, ok: false, needAuth: false };
    if (!state.enabled) return { supported: true, ok: false, needAuth: !!state.dirName };
    handle = await idbGet();
    if (!handle) { state.enabled = false; saveState(); return { supported: true, ok: false, needAuth: !!state.dirName }; }
    directoryId = state.directoryId;
    const ok = await verifyPermission(false);
    if (!ok) { state.enabled = false; state.lastError = '目录权限已被浏览器收回，需要重新授权'; }
    state.scheduleId = state.scheduleId || newId();
    saveState();
    return { supported: true, ok, needAuth: !ok };
  }

  function dayStamp(d = new Date(Date.now())) {
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }
  function nextRunAt() {
    if (!state.enabled || !handle || directoryId !== state.directoryId) return 0;
    const next = new Date(Date.now());
    const [hour, minute] = state.scheduleTime.split(':').map(Number);
    next.setHours(hour, minute, 0, 0);
    if (state.lastScheduledDay >= dayStamp()) next.setDate(next.getDate() + 1);
    return Math.max(next.getTime(), retryAt);
  }
  function resetTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function schedule() {
    if (timer !== null || paused || draining || !source) return;
    const next = nextRunAt();
    if (!next) return;
    timer = setTimeout(() => { timer = null; runDue(); }, Math.max(0, Math.min(60000, next - Date.now())));
  }
  function start(factory) {
    source = factory;
    schedule();
  }

  async function writeFile(selected, content, name, askPermission) {
    if (!selected) return { ok: false, error: '未选择备份目录' };
    if (!(await verifyPermission(askPermission, selected))) return { ok: false, auth: true, error: '目录权限已被浏览器收回，需要重新授权' };
    let writer;
    try {
      const bytes = typeof content === 'function' ? await content() : content;
      if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('备份包为空');
      const fh = await selected.getFileHandle(name, { create: true });
      writer = await fh.createWritable();
      await writer.write(bytes);
      await writer.close();
      writer = null;
      const saved = new Uint8Array(await (await fh.getFile()).arrayBuffer());
      if (saved.length !== bytes.length || saved.some((b, i) => b !== bytes[i])) throw new Error('备份包写后校验失败');
      return { ok: true, name };
    } catch (e) {
      if (writer) { try { await writer.abort(); } catch (_) {} }
      return { ok: false, error: (e && e.message) || '写入备份目录失败' };
    }
  }
  function writeNow(content, prefix, askPermission = true) {
    const job = async () => {
      const selected = handle;
      const result = await writeFile(selected, content, prefix + '_' + dayStamp() + '.pwb.zip', askPermission);
      if (result.ok) markBackedUp(selected === handle ? selected.name : undefined);
      return result;
    };
    queue = queue.then(job, job);
    return queue;
  }

  async function prune(selected, prefix, keep, current) {
    const names = [];
    const pattern = new RegExp('^' + prefix + '_(\\d{8})\\.pwb\\.zip$');
    for await (const [name, entry] of selected.entries()) {
      const match = pattern.exec(name);
      if (!match || entry.kind !== 'file') continue;
      const date = new Date(Number(match[1].slice(0, 4)), Number(match[1].slice(4, 6)) - 1, Number(match[1].slice(6, 8)));
      if (dayStamp(date) === match[1]) names.push(name);
    }
    const older = names.filter(name => name !== current).sort().reverse();
    for (const name of older.slice(keep - 1)) await selected.removeEntry(name);
  }
  function due() {
    return !paused && !!source && state.enabled && !!handle && directoryId === state.directoryId &&
      state.lastScheduledDay < dayStamp() && Date.now() >= nextRunAt();
  }
  async function runDue() {
    if (draining) return { skipped: true };
    loadState();
    if (!due()) { schedule(); return { skipped: true }; }
    draining = true; resetTimer();
    const job = async () => {
      const execute = async () => {
        loadState();
        if (!due()) return { skipped: true };
        const selected = handle, day = dayStamp(), selectedDirectoryId = directoryId;
        const prefix = 'pwb_daily_' + state.scheduleId;
        const keep = state.retentionCount;
        const result = await writeFile(selected, source, prefix + '_' + day + '.pwb.zip', false);
        loadState();
        if (state.directoryId !== selectedDirectoryId) return result;
        if (!result.ok) {
          retryAt = Date.now() + RETRY_DELAY;
          if (result.auth) state.enabled = false;
          state.lastError = result.error; saveState();
          dispatch('backup:error', result);
          return result;
        }
        state.lastScheduledDay = day;
        state.lastError = ''; state.lastWarning = ''; retryAt = 0;
        markBackedUp();
        try { await prune(selected, prefix, keep, result.name); }
        catch (e) {
          result.warning = '新备份已成功，旧备份清理未完成：' + (e.message || '目录清理失败');
          state.lastWarning = result.warning; saveState();
          dispatch('backup:warning', result);
        }
        dispatch('backup:done', result);
        return result;
      };
      if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request('pwb-daily-backup', { ifAvailable: true }, lock => {
          if (lock) return execute();
          retryAt = Date.now() + 60000;
          return { skipped: true };
        });
      }
      return execute();
    };
    queue = queue.then(job, job);
    try { return await queue; }
    catch (e) {
      retryAt = Date.now() + RETRY_DELAY;
      const result = { ok: false, error: e.message || '定时备份失败' };
      state.lastError = result.error; saveState(); dispatch('backup:error', result);
      return result;
    } finally { draining = false; schedule(); }
  }
  async function pause() {
    paused = true; resetTimer();
    await queue;
  }
  function resume() { paused = false; schedule(); }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus', () => { resetTimer(); runDue(); });
    window.addEventListener('storage', event => {
      if (event.key === LS_STATE) { loadState(); resetTimer(); schedule(); }
    });
  }

  return {
    supported, init, enable, disable, reauthorize, writeNow, start, configure, runDue, nextRunAt,
    markBackedUp, pause, resume, daysSince, isActive: () => state.enabled && !!handle,
    getState: () => state,
    getHandle: () => handle
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = BackupCenter;
