/* ============================================================================
 * server/auth.js —— 账号与会话（零依赖，只用 node:crypto）
 *
 * 工作台是「团队共用一份数据」的形态，所以账号只用于「谁能进、谁改了什么」，
 * 不按用户隔离数据。角色只有两个：
 *   admin  —— 管账号、恢复备份
 *   member —— 正常使用
 *
 * 密码用 scrypt 加盐存，校验走 timingSafeEqual，避免长度泄漏。
 * 会话落盘到 data/sessions.json（12 小时有效、滑动续期）：服务重启后不用重新登录。
 * 这条很重要——会话一丢，页面还开着但图片请求全变成 401，正文里的图会集体变碎图，
 * 看上去像「图片被删了」，其实原文件一张没少。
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
  const sessionFile = path.join(dir, 'sessions.json');
  const sessions = new Map();
  let db = { users: [] };
  let loadedMtime = 0;
  let sessionMtime = 0;
  let lastSessionSave = 0;

  /* 会话落盘：重启（包括改完代码重启服务）后浏览器手里的 cookie 仍然有效，
     否则页面停在旧状态、图片请求 401，看起来就是「图全没了」。 */
  function loadSessions() {
    sessions.clear();
    try {
      const j = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
      const now = Date.now();
      if (j && Array.isArray(j.sessions)) {
        for (const s of j.sessions) {
          if (!s || typeof s.t !== 'string' || !s.t || typeof s.u !== 'string' || !s.u) continue;
          if (!Number.isFinite(s.exp) || s.exp <= now) continue;
          sessions.set(s.t, { u: s.u, role: s.role === 'admin' ? 'admin' : 'member', exp: s.exp });
        }
      }
      sessionMtime = fs.statSync(sessionFile).mtimeMs;
    } catch (e) { sessionMtime = 0; }   // 首次启动 / 文件损坏：当作没有会话
  }
  function saveSessions() {
    try {
      const rows = Array.from(sessions, ([t, s]) => ({ t: t, u: s.u, role: s.role, exp: s.exp }));
      const tmp = sessionFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ sessions: rows }, null, 2), 'utf8');
      fs.renameSync(tmp, sessionFile);
      sessionMtime = fs.statSync(sessionFile).mtimeMs;
      lastSessionSave = Date.now();
    } catch (e) { if (log) log('会话落盘失败：' + e.message); }
  }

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
          saveSessions();
          if (log) log('账号文件有外部改动，已重新加载，现有会话全部失效');
        }
      }
    } catch (e) { /* 文件暂时不在，用内存里的 */ }
    /* 会话也可能被外部改动（另一个实例、命令行手工清理），同样按 mtime 跟随 */
    try {
      if (fs.statSync(sessionFile).mtimeMs !== sessionMtime) loadSessions();
    } catch (e) { /* 没有会话文件 */ }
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
    saveSessions();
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
    saveSessions();
    return true;
  }

  /* 登录失败限制：连续失败累计到阈值就临时锁定，按「IP」和「用户名」各记一份。
     内网工具没有验证码 / 双因子，这是最直接的兜底：挡脚本爆破和字典，同时
     不影响正常输错一两次。状态落盘，重启不清零；成功登录即清零。
     · 5 次 → 锁 5 分钟；10 次 → 15 分钟；15 次及以上 → 60 分钟。
     · 15 分钟没再失败就重新计数，避免「隔几天输错一次」被累计。 */
  const MAX_FAILS = 5;
  const FAIL_WINDOW_MS = 15 * 60 * 1000;
  const LOCK_STEPS = [
    { at: 5, ms: 5 * 60 * 1000 },
    { at: 10, ms: 15 * 60 * 1000 },
    { at: 15, ms: 60 * 60 * 1000 }
  ];
  const attempts = new Map();
  const attemptFile = path.join(dir, 'login-attempts.json');
  function loadAttempts() {
    try {
      const j = JSON.parse(fs.readFileSync(attemptFile, 'utf8'));
      const now = Date.now();
      if (j && Array.isArray(j.entries)) {
        for (const e of j.entries) {
          if (!e || typeof e.key !== 'string' || !Number.isFinite(e.firstAt) || !Number.isSafeInteger(e.fails)) continue;
          if (now - e.firstAt > FAIL_WINDOW_MS && !(e.until > now)) continue;
          attempts.set(e.key, { fails: e.fails, firstAt: e.firstAt, until: Number.isFinite(e.until) ? e.until : 0 });
        }
      }
    } catch (e) { /* 首次启动 */ }
  }
  function saveAttempts() {
    try {
      /* 有上限：异常流量灌不爆磁盘，超了丢最旧的 */
      if (attempts.size > 500) {
        const keep = Array.from(attempts, ([k, v]) => [k, v])
          .sort((a, b) => (a[1].firstAt || 0) - (b[1].firstAt || 0)).slice(-500);
        attempts.clear();
        for (const [k, v] of keep) attempts.set(k, v);
      }
      const entries = Array.from(attempts, ([key, v]) => ({ key: key, fails: v.fails, firstAt: v.firstAt, until: v.until || 0 }));
      const tmp = attemptFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ entries: entries }, null, 2), 'utf8');
      fs.renameSync(tmp, attemptFile);
    } catch (e) { if (log) log('登录限制状态落盘失败：' + e.message); }
  }
  function lockedFor(key) {
    const st = attempts.get(key);
    if (!st || !st.until) return 0;
    const left = st.until - Date.now();
    return left > 0 ? left : 0;
  }
  function noteFail(key) {
    const now = Date.now();
    let st = attempts.get(key);
    if (!st || now - st.firstAt > FAIL_WINDOW_MS) st = { fails: 0, firstAt: now, until: 0 };
    st.fails += 1;
    const step = LOCK_STEPS.slice().reverse().find(s => st.fails >= s.at);
    if (step) st.until = Math.max(st.until || 0, now + step.ms);
    attempts.set(key, st);
  }
  const userKeyOf = u => 'user:' + String(u || '').trim().toLowerCase();
  const ipKeyOf = ip => 'ip:' + String(ip || '');
  function blockedFor(u, ip) {
    return Math.max(lockedFor(userKeyOf(u)), lockedFor(ipKeyOf(ip)));
  }

  function login(u, pw, ip) {
    /* 还在锁定期：连密码都不校验，直接告诉对方等多久 */
    const wait = blockedFor(u, ip);
    if (wait > 0) return { blocked: true, retryAfter: wait };
    const user = find(u);
    /* 用户不存在也走一次 hash，让耗时看起来一致，避免用户名枚举 */
    const salt = user ? user.salt : 'bootstrap-salt-0000';
    const calc = hashPw(pw, salt);
    let pass = false;
    if (user) {
      const a = Buffer.from(calc, 'hex');
      const b = Buffer.from(user.hash, 'hex');
      pass = a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    if (!pass) {
      noteFail(userKeyOf(u));
      noteFail(ipKeyOf(ip));
      saveAttempts();
      return null;
    }
    /* 成功就把这个账号和这个来源的失败计数一起清零 */
    if (attempts.delete(userKeyOf(u)) | attempts.delete(ipKeyOf(ip))) saveAttempts();
    const token = crypto.randomBytes(24).toString('base64url');
    sessions.set(token, { u: user.u, role: user.role, exp: Date.now() + SESSION_TTL });
    saveSessions();
    return { token: token, u: user.u, role: user.role };
  }

  function session(token) {
    if (!token) return null;
    /* 每次鉴权都先看一眼账号文件有没有被外部改过：命令行重置密码后，旧会话
       必须立刻失效，不能等到下一次调用 find() 才发现。 */
    loadIfChanged();
    const s = sessions.get(token);
    if (!s) return null;
    if (s.exp < Date.now()) { sessions.delete(token); saveSessions(); return null; }
    const renewed = Date.now() + SESSION_TTL;
    if (renewed - s.exp > 60 * 1000) {    // 滑动续期，最多每分钟落一次盘，别把磁盘写爆
      s.exp = renewed;
      saveSessions();
    }
    return { u: s.u, role: s.role };
  }

  function logout(token) {
    if (token) { sessions.delete(token); saveSessions(); }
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

  load();          // 先记住 users.json 的 mtime，否则第一次鉴权会把刚载入的会话误判为「外部改动」清掉
  loadSessions();
  loadAttempts();
  return {
    ensureAdmin: ensureAdmin,
    login: login, logout: logout, session: session,
    list: list, addUser: addUser, removeUser: removeUser,
    changePassword: changePassword, adminResetPassword: adminResetPassword,
    find: find, count: () => { loadIfChanged(); return db.users.length; },
    blockedFor: blockedFor,
    reload: load
  };
}

module.exports = { createAuth: createAuth };
