/* ============================================================================
 * server/auth.js —— 账号与会话（零依赖，只用 node:crypto）
 *
 * 工作台是「团队共用一份数据」的形态，所以账号只用于「谁能进、谁改了什么」，
 * 不按用户隔离数据。角色只有两个：
 *   admin  —— 管账号、恢复备份
 *   member —— 正常使用
 *
 * 密码用 scrypt 加盐存，校验走 timingSafeEqual，避免长度泄漏。
 * 会话放内存（进程重启失效）：这是内网工具，够用且省掉一张表；
 * 代价是服务重启后所有人要重新登录一次。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SESSION_TTL = 12 * 60 * 60 * 1000;    // 12 小时，每次访问续期
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64, SCRYPT).toString('hex');
}

function randomPw(len) {
  /* 去掉 0/O/1/l/I 这些看错的字符 */
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = crypto.randomBytes(len * 2);
  let out = '';
  for (let i = 0; i < buf.length && out.length < len; i++) out += abc[buf[i] % abc.length];
  return out;
}

function createAuth(dir, log) {
  const file = path.join(dir, 'users.json');
  const sessions = new Map();
  let db = { users: [] };
  let loadedMtime = 0;

  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (j && Array.isArray(j.users)) db = j;
      loadedMtime = fs.statSync(file).mtimeMs;
    } catch (e) { /* 首次启动 */ }
  }
  /* 账号列表平时常驻内存，但「忘了密码」要靠命令行改 users.json —— 如果一直用
     内存里的旧数据，管你改多少次都会被下一次 save() 覆盖回去。所以每次查账号前
     比一下文件 mtime，变过就重新加载。单进程内网工具，不用担心并发读。 */
  function loadIfChanged() {
    try {
      if (fs.statSync(file).mtimeMs !== loadedMtime) {
        load();
        /* 文件被服务之外的东西改过（典型场景：命令行重置密码）。会话还挂在
           旧口令上，安全上说不通，一律让所有人重新登录一次。 */
        if (sessions.size) {
          sessions.clear();
          if (log) log('账号文件有外部改动，已重新加载，现有会话全部失效');
        }
      }
    } catch (e) { /* 文件暂时不在，用内存里的 */ }
  }
  function save() {
    try {
      fs.writeFileSync(file, JSON.stringify(db, null, 2), 'utf8');
      loadedMtime = fs.statSync(file).mtimeMs;      // 自己写的，不算外部改动
    }
    catch (e) { if (log) log('账号文件写入失败：' + e.message); }
  }

  function find(u) {
    loadIfChanged();
    const key = String(u || '').trim().toLowerCase();
    return db.users.find(x => x.u.toLowerCase() === key) || null;
  }

  function addUser(u, pw, role) {
    const name = String(u || '').trim();
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,20}$/.test(name)) throw new Error('用户名 2–20 位，字母数字下划线或中文');
    if (String(pw || '').length < 6) throw new Error('密码至少 6 位');
    if (find(name)) throw new Error('用户名已存在');
    const salt = crypto.randomBytes(16).toString('hex');
    db.users.push({ u: name, salt: salt, hash: hashPw(pw, salt), role: role === 'admin' ? 'admin' : 'member', createdAt: Date.now() });
    save();
    return { u: name, role: role === 'admin' ? 'admin' : 'member' };
  }

  function removeUser(u) {
    loadIfChanged();
    const i = db.users.findIndex(x => x.u === u);
    if (i < 0) throw new Error('用户不存在');
    const admins = db.users.filter(x => x.role === 'admin');
    if (db.users[i].role === 'admin' && admins.length <= 1) throw new Error('至少要留一个管理员');
    db.users.splice(i, 1);
    save();
    /* 踢掉该用户所有会话 */
    for (const [t, s] of sessions) if (s.u === u) sessions.delete(t);
    return true;
  }

  function changePassword(u, oldPw, newPw) {
    const user = find(u);
    if (!user) throw new Error('用户不存在');
    if (oldPw != null && hashPw(oldPw, user.salt) !== user.hash) throw new Error('原密码不对');
    if (String(newPw || '').length < 6) throw new Error('新密码至少 6 位');
    user.salt = crypto.randomBytes(16).toString('hex');
    user.hash = hashPw(newPw, user.salt);
    save();
    return true;
  }

  function adminResetPassword(u, newPw) {
    const user = find(u);
    if (!user) throw new Error('用户不存在');
    if (String(newPw || '').length < 6) throw new Error('新密码至少 6 位');
    user.salt = crypto.randomBytes(16).toString('hex');
    user.hash = hashPw(newPw, user.salt);
    save();
    for (const [t, s] of sessions) if (s.u === user.u) sessions.delete(t);
    return true;
  }

  function login(u, pw) {
    const user = find(u);
    /* 用户不存在也走一次 hash，让耗时看起来一致，避免用户名枚举 */
    const salt = user ? user.salt : 'bootstrap-salt-0000';
    const calc = hashPw(pw, salt);
    if (!user) return null;
    const a = Buffer.from(calc, 'hex');
    const b = Buffer.from(user.hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const token = crypto.randomBytes(24).toString('base64url');
    sessions.set(token, { u: user.u, role: user.role, exp: Date.now() + SESSION_TTL });
    return { token: token, u: user.u, role: user.role };
  }

  function session(token) {
    if (!token) return null;
    /* 每次鉴权都先看一眼账号文件有没有被外部改过：命令行重置密码后，旧会话
       必须立刻失效，不能等到下一次调用 find() 才发现。 */
    loadIfChanged();
    const s = sessions.get(token);
    if (!s) return null;
    if (s.exp < Date.now()) { sessions.delete(token); return null; }
    s.exp = Date.now() + SESSION_TTL;      // 滑动续期
    return { u: s.u, role: s.role };
  }

  function logout(token) {
    if (token) sessions.delete(token);
  }

  function list() {
    loadIfChanged();
    return db.users.map(x => ({ u: x.u, role: x.role, createdAt: x.createdAt }));
  }

  /* 首次启动：没有账号就建一个 admin，密码随机生成并写进 data/初始密码.txt */
  function ensureAdmin() {
    load();
    if (db.users.length) return null;
    const pw = randomPw(10);
    addUser('admin', pw, 'admin');
    const note = [
      '项目工作台 · 初始账号',
      '',
      '用户名：admin',
      '密  码：' + pw,
      '',
      '登录后请立刻在「设置 → 账号」里改掉。',
      '这个文件只在首次初始化时生成，改完密码可以删掉。'
    ].join('\r\n');
    try { fs.writeFileSync(path.join(dir, '初始密码.txt'), note, 'utf8'); } catch (e) { /* 忽略 */ }
    return { u: 'admin', pw: pw };
  }

  return {
    ensureAdmin: ensureAdmin,
    login: login, logout: logout, session: session,
    list: list, addUser: addUser, removeUser: removeUser,
    changePassword: changePassword, adminResetPassword: adminResetPassword,
    find: find, count: () => { loadIfChanged(); return db.users.length; },
    reload: load
  };
}

module.exports = { createAuth: createAuth };
