#!/usr/bin/env node
/* ============================================================================
 * tools/reset-password.cjs —— 重置登录密码（登不进去时用）
 *
 * 「改密码」有两条完全不同的路，别混：
 *   1. 还记得旧密码 → 登录后在页面上改（顶栏「账号」→ 修改密码）。
 *   2. 已经登不进去了 → 用这个脚本，在本机命令行改，不需要登录。
 *
 * 它直接读写 data/users.json，用的是 server/auth.js 里同一套 scrypt 参数，
 * 所以生成的口令和页面改出来的完全等价。服务运行中也能改：auth.js 每次查
 * 账号前会比对文件 mtime，改完立刻生效，不用重启服务。
 *
 * 用法：
 *   node tools/reset-password.cjs                    # 列出账号
 *   node tools/reset-password.cjs admin              # 重置为随机 10 位密码
 *   node tools/reset-password.cjs admin wodesimima   # 设成指定密码（至少 6 位）
 *   node tools/reset-password.cjs --dir D:\data ...  # 指定其它数据目录
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { createAuth } = require('../server/auth.js');

const ROOT = path.join(__dirname, '..');

function usage() {
  console.log([
    '',
    '  重置项目工作台密码（不需要登录）',
    '',
    '    node tools/reset-password.cjs                  列出所有账号',
    '    node tools/reset-password.cjs <用户名>          重置为随机密码',
    '    node tools/reset-password.cjs <用户名> <新密码>  设成指定密码（≥6 位）',
    '',
    '    可选 --dir <目录>   数据目录，默认 project-workbench/data',
    ''
  ].join('\n'));
}

function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function main() {
  let dataDir = process.env.WB_DATA_DIR ? path.resolve(process.env.WB_DATA_DIR) : path.join(ROOT, 'data');
  const args = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { usage(); return 0; }
    if (a === '--dir') {
      if (!argv[i + 1]) { console.error('  --dir 后面要跟一个目录'); return 1; }
      dataDir = path.resolve(argv[++i]);
    } else args.push(a);
  }

  const usersFile = path.join(dataDir, 'users.json');
  if (!fs.existsSync(usersFile)) {
    console.error('');
    console.error('  没找到 ' + usersFile);
    console.error('  说明这个数据目录还没初始化过。直接启动一次服务（start.bat），');
    console.error('  它会自动建好 admin 账号并把初始密码写进 data/初始密码.txt。');
    console.error('');
    return 1;
  }

  const auth = createAuth(dataDir, msg => console.log('  ' + msg));
  const users = auth.list();

  if (!users.length) {
    console.error('');
    console.error('  账号文件里一个用户都没有。重新启动服务会自动补一个 admin。');
    console.error('');
    return 1;
  }

  /* 没带用户名：只列出来，顺便告诉怎么用 */
  if (!args.length) {
    console.log('');
    console.log('  项目工作台的账号（' + usersFile + '）');
    console.log('');
    const w = Math.max(8, ...users.map(u => u.u.length + 2));
    users.forEach(u => {
      const role = u.role === 'admin' ? '管理员' : '普通用户';
      console.log('    ' + u.u.padEnd(w) + role.padEnd(8) + fmtTime(u.createdAt));
    });
    console.log('');
    console.log('  重置某个账号的密码：');
    console.log('    node tools/reset-password.cjs ' + users[0].u + '            随机生成一个');
    console.log('    node tools/reset-password.cjs ' + users[0].u + ' 新密码123    自己指定');
    console.log('');
    console.log('  只想改自己的密码、而且还记得旧密码的，登录后在顶栏「账号」里改就行。');
    console.log('');
    return 0;
  }

  const name = args[0];
  const target = users.find(u => u.u.toLowerCase() === name.toLowerCase());
  if (!target) {
    console.error('');
    console.error('  没有这个账号：' + name);
    console.error('  现有账号：' + users.map(u => u.u).join('、'));
    console.error('');
    return 1;
  }

  /* 第二个参数是显式密码；没给就让 auth 自己生成随机的（保证字符集和页面一致） */
  const given = args[1];
  let newPw = given;
  if (!newPw) {
    newPw = randomPw(10);
  } else if (String(newPw).length < 6) {
    console.error('');
    console.error('  新密码至少 6 位。');
    console.error('');
    return 1;
  }

  try {
    auth.adminResetPassword(target.u, newPw);
  } catch (e) {
    console.error('');
    console.error('  重置失败：' + e.message);
    console.error('');
    return 1;
  }

  console.log('');
  console.log('  ✓ 已重置 ' + target.u + ' 的密码');
  console.log('');
  console.log('    用户名：' + target.u);
  console.log('    新密码：' + newPw);
  console.log('');
  console.log('  现在就能用新密码登录（http://localhost:8787/）。');
  console.log('  服务正在运行也不用重启 —— 改动已经写进 users.json，下次校验就用新密码。');
  console.log('  原来已登录的会话会被踢掉，需要重新登录。');
  console.log('');
  return 0;
}

/* 和 server/auth.js 的 randomPw 用同一套字符集（去掉 0/O/1/l/I 这类易混字符） */
function randomPw(len) {
  const crypto = require('crypto');
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = crypto.randomBytes(len * 2);
  let out = '';
  for (let i = 0; i < buf.length && out.length < len; i++) out += abc[buf[i] % abc.length];
  return out;
}

process.exitCode = main();
