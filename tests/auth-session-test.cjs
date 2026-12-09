'use strict';
/* 会话重启保持：服务一重启就丢登录，会让还开着的页面里所有图片请求变 401，
 * 看起来像「图被删了」。这组测试锁住会话落盘/失效的各条路径。 */
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAuth } = require(path.join(__dirname, '..', 'server', 'auth.js'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-auth-'));
let pass = 0;
function ok(cond, name) { assert.ok(cond, name); console.log('  ok  ' + name); pass++; }

try {
  const a = createAuth(dir);
  a.addUser('admin', 'session-pass-123', 'admin');
  a.addUser('member', 'session-pass-456', 'member');

  const s1 = a.login('admin', 'session-pass-123');
  ok(!!s1.token, '登录拿到会话');
  ok(fs.existsSync(path.join(dir, 'sessions.json')), '会话已落盘');

  const b = createAuth(dir);   // 模拟服务重启
  ok(b.session(s1.token).u === 'admin', '重启后旧会话仍然有效');

  const s2 = b.login('member', 'session-pass-456');
  const c = createAuth(dir);
  ok(c.session(s2.token).role === 'member', '多个会话一起保持，角色正确');
  ok(c.session(s1.token).u === 'admin', '新登录不会挤掉别的会话');

  c.logout(s1.token);
  const d = createAuth(dir);
  ok(d.session(s1.token) === null, '退出登录跨重启仍然失效');
  ok(d.session(s2.token).u === 'member', '退出一个不影响其他会话');

  /* 过期会话启动时直接丢掉 */
  const sf = path.join(dir, 'sessions.json');
  const j = JSON.parse(fs.readFileSync(sf, 'utf8'));
  j.sessions.push({ t: 'expired-token', u: 'member', role: 'member', exp: Date.now() - 1000 });
  fs.writeFileSync(sf, JSON.stringify(j), 'utf8');
  const e = createAuth(dir);
  ok(e.session('expired-token') === null, '过期会话在加载时丢弃');
  ok(e.session(s2.token).u === 'member', '过期会话不影响有效会话');

  /* 改密码 / 删用户要踢掉落盘会话 */
  e.adminResetPassword('member', 'new-pass-789');
  const f = createAuth(dir);
  ok(f.session(s2.token) === null, '管理员重置密码后旧会话跨重启失效');
  const s3 = f.login('member', 'new-pass-789');
  f.removeUser('member');
  const g = createAuth(dir);
  ok(g.session(s3.token) === null, '删除用户后旧会话跨重启失效');

  /* 账号文件被命令行改动：会话必须全部失效 */
  const s4 = g.login('admin', 'session-pass-123');
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8'));
  users.users[0].salt = 'external-change-salt';
  users.users[0].hash = 'x'.repeat(128);
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users), 'utf8');
  ok(g.session(s4.token) === null, '账号文件外部改动立刻清掉会话');
  const h = createAuth(dir);
  ok(h.session(s4.token) === null, '外部改动导致的清退也落盘');

  /* 文件损坏不能让服务起不来 */
  fs.writeFileSync(sf, '{bad json', 'utf8');
  const i = createAuth(dir);
  ok(i.session('whatever') === null, '会话文件损坏时静默降级为空会话');

  console.log('通过 ' + pass + ' 项');
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
}
