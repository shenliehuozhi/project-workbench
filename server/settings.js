/* ============================================================================
 * server/settings.js —— 服务级设置（登录保护开关 + 每日完整备份调度）
 *
 * 为什么要有这个开关：
 *   工作台主要是一个人自己用。密码忘了虽然有 reset-password.bat 能救，
 *   但人往往想的是「我压根不想每次输密码」。所以给一个明确的开关，而不是
 *   让人去删 users.json 或者改代码。
 *
 * 设计要点：
 *   · 默认值必须是 requireLogin: true —— 文件不存在、JSON 坏了、字段缺失，
 *     一律按「要登录」处理。宁可多输一次密码，也不要某次升级后门大开。
 *   · 关掉登录不等于删账号：users.json 原样留着，重新打开开关后原来那些
 *     账号密码照样能用。
 *   · 写入走 .tmp + rename，半截文件不会被读到。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = { requireLogin: true, backup: { enabled: true, time: '18:00', keep: 7 } };
const BACKUP_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/* 读档：损坏 / 缺字段一律回落安全默认，绝不让坏配置把服务卡死 */
function normalizeBackup(value) {
  const b = Object.assign({}, DEFAULTS.backup, value && typeof value === 'object' ? value : {});
  const keep = Math.floor(Number(b.keep));
  return {
    enabled: b.enabled !== false,
    time: typeof b.time === 'string' && BACKUP_TIME.test(b.time) ? b.time : DEFAULTS.backup.time,
    keep: Number.isSafeInteger(keep) && keep >= 1 && keep <= 365 ? keep : DEFAULTS.backup.keep
  };
}
/* 写入：管理接口传来的补丁必须严格合法，错了就拒绝而不是悄悄改默认 */
function validateBackupPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('backup 配置必须是对象');
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') throw new Error('backup.enabled 必须是布尔值');
  if (patch.time !== undefined && (typeof patch.time !== 'string' || !BACKUP_TIME.test(patch.time)))
    throw new Error('backup.time 必须是 24 小时制 HH:MM');
  if (patch.keep !== undefined && (!Number.isSafeInteger(patch.keep) || patch.keep < 1 || patch.keep > 365))
    throw new Error('backup.keep 必须是 1–365 的整数');
}

function createSettings(dir, log) {
  const file = path.join(dir, 'settings.json');
  let cache = null;
  let mtime = 0;

  function load() {
    try {
      const st = fs.statSync(file);
      /* 文件被外部改过（手工编辑 / 另开进程）就重读，和 auth.js 一个路子 */
      if (cache && st.mtimeMs === mtime) return cache;
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      cache = Object.assign({}, DEFAULTS, (j && typeof j === 'object') ? j : {});
      cache.requireLogin = cache.requireLogin !== false;   // 只认明确的 false
      cache.backup = normalizeBackup(cache.backup);
      mtime = st.mtimeMs;
    } catch (e) {
      if (!cache) cache = Object.assign({}, DEFAULTS, { backup: normalizeBackup(null) });
    }
    return cache;
  }

  function get() {
    const c = load();
    return { requireLogin: c.requireLogin !== false, backup: Object.assign({}, c.backup) };
  }

  function set(patch) {
    if (patch && patch.backup !== undefined) validateBackupPatch(patch.backup);
    const next = Object.assign({}, load(), patch || {});
    next.requireLogin = next.requireLogin !== false;
    next.backup = normalizeBackup(next.backup);
    try {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
      fs.renameSync(tmp, file);
      mtime = fs.statSync(file).mtimeMs;
      cache = next;
    } catch (e) {
      if (log) log('设置写入失败：' + e.message);
      throw new Error('设置写入失败：' + e.message);
    }
    return get();
  }

  return { get: get, set: set, file: file };
}

module.exports = { createSettings: createSettings };
