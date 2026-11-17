#!/usr/bin/env node
/* ============================================================================
 * tools/login-guard.cjs —— 开关「打开页面要不要登录」
 *
 * 两种用法：
 *   页面里：右上角账号面板 → 登录保护（推荐，改完立刻生效）
 *   命令行：忘了密码 / 页面进不去时，用这个在服务所在电脑上直接改
 *
 * 关掉登录不等于删账号：users.json 原样保留，重新打开后原来的账号密码照样能用。
 *
 * 用法：
 *   node tools/login-guard.cjs            看当前状态
 *   node tools/login-guard.cjs on         打开登录保护（要密码）
 *   node tools/login-guard.cjs off        关闭登录保护（不要密码）
 *   node tools/login-guard.cjs --dir D:\data ...
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { createSettings } = require('../server/settings.js');

const ROOT = path.join(__dirname, '..');

function usage() {
  console.log([
    '',
    '  登录保护开关（改动立刻生效，服务不用重启）',
    '',
    '    node tools/login-guard.cjs         看当前状态',
    '    node tools/login-guard.cjs on      打开：打开页面要输账号密码',
    '    node tools/login-guard.cjs off     关闭：打开页面直接用，不要密码',
    '',
    '    可选 --dir <目录>   数据目录，默认 project-workbench/data',
    ''
  ].join('\n'));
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

  if (!fs.existsSync(dataDir)) {
    console.error('');
    console.error('  没有这个数据目录：' + dataDir);
    console.error('');
    return 1;
  }

  const settings = createSettings(dataDir, msg => console.log('  ' + msg));
  const cur = settings.get().requireLogin;
  const word = args[0] ? String(args[0]).trim().toLowerCase() : '';
  const want = (word === 'on' || word === '开' || word === '1' || word === 'true') ? true
    : (word === 'off' || word === '关' || word === '0' || word === 'false') ? false
    : null;

  /* 只看状态 */
  if (!args.length) {
    console.log('');
    console.log('  当前状态：' + (cur ? '需要登录（打开页面要输账号密码）' : '免登录（打开页面直接用）'));
    console.log('  配置文件：' + settings.file);
    console.log('');
    console.log('  切换：node tools/login-guard.cjs ' + (cur ? 'off' : 'on'));
    console.log('');
    return 0;
  }

  if (want === null) {
    console.error('');
    console.error('  看不懂这个参数：' + args[0]);
    console.error('  只认 on / off（也可以是 开 / 关）。');
    console.error('');
    return 1;
  }

  if (want === cur) {
    console.log('');
    console.log('  已经是这个状态了，没改动：' + (cur ? '需要登录' : '免登录'));
    console.log('');
    return 0;
  }

  /* 打开登录保护前确认真的有账号，否则开完谁都进不去 */
  if (want) {
    let users = [];
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dataDir, 'users.json'), 'utf8'));
      users = (j && j.users) || [];
    } catch (e) { users = []; }
    if (!users.length) {
      console.error('');
      console.error('  账号文件里一个账号都没有，先打开登录保护会把自己关在门外。');
      console.error('  先启动一次服务（start.bat）让它自动建 admin，再回来设置。');
      console.error('');
      return 1;
    }
  }

  settings.set({ requireLogin: want });

  console.log('');
  console.log('  ✓ 已' + (want ? '打开' : '关闭') + '登录保护');
  console.log('');
  if (want) {
    console.log('    现在打开页面要输账号密码了。忘了密码就双击 reset-password.bat。');
  } else {
    console.log('    现在打开地址就能直接用，不用登。');
    console.log('    注意：关掉登录后，同一个网络下谁能打开这个地址，谁就能看和改全部数据。');
    console.log('    账号没删，随时用 on 重新锁上，原来的密码照样有效。');
  }
  console.log('');
  return 0;
}

process.exitCode = main();
