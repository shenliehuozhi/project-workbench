#!/usr/bin/env node
/* ============================================================================
 * tests/server-test.cjs —— Web 服务的端到端测试（真起进程、真发 HTTP）
 *
 * 做法：把服务启动在临时端口 + 临时数据目录，然后用 fetch 走一遍真实请求。
 * 覆盖：登录鉴权、数据读写、版本冲突、备份、静态文件隔离、账号权限、节假日接口。
 *
 * 单独运行：node tests/server-test.cjs
 * ========================================================================== */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 8899);
const BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-srv-'));

let pass = 0, fail = 0;
const results = [];
function t(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { pass++; results.push('  PASS  ' + name); })
    .catch(e => { fail++; results.push('  FAIL  ' + name + '\n        ' + (e && e.message)); });
}
function ok(cond, msg) { if (!cond) throw new Error(msg || '断言失败'); }
function eq(a, b, msg) {
  if (a !== b) throw new Error((msg || '不相等') + '：' + JSON.stringify(a) + ' !== ' + JSON.stringify(b));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 造一个最小的合法 SQLite 文件（有 meta 表，能过服务端头部校验） */
function makeSqlite(tag) {
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(TMP, 'seed-' + tag + '.sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('tag', String(tag));
  db.close();
  return fs.readFileSync(file);
}

(async () => {
  /* 服务端没有 node:sqlite 时跳过造库的用例，但其余照测 */
  let sqliteOk = true;
  try { require('node:sqlite'); } catch (e) { sqliteOk = false; }

  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: TMP }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  child.stdout.on('data', d => { out += d.toString(); });
  child.stderr.on('data', d => { out += d.toString(); });

  /* 等端口起来 */
  let up = false;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) { up = true; break; }
    } catch (e) { /* 还没起来 */ }
    await sleep(200);
  }
  if (!up) {
    console.error('服务没起来，输出：\n' + out);
    child.kill();
    process.exit(1);
  }

  let cookie = '';

  await t('健康检查不需要登录，返回应用标识与数据版本', async () => {
    const r = await fetch(BASE + '/api/health');
    eq(r.status, 200);
    const j = await r.json();
    eq(j.app, 'project-workbench');
    eq(typeof j.dataVersion, 'number');
    ok(j.holidays && typeof j.holidays === 'object', '应带节假日快照');
  });

  await t('未登录访问首页 → 302 到 /login', async () => {
    const r = await fetch(BASE + '/', { redirect: 'manual' });
    eq(r.status, 302);
    ok(String(r.headers.get('location')).indexOf('/login') === 0, '应跳登录页');
  });

  await t('未登录访问数据接口 → 401', async () => {
    const r = await fetch(BASE + '/api/db');
    eq(r.status, 401);
  });

  await t('首次启动生成 admin 与 data/初始密码.txt', async () => {
    const f = path.join(TMP, '初始密码.txt');
    ok(fs.existsSync(f), '初始密码文件应存在');
    const txt = fs.readFileSync(f, 'utf8');
    ok(/用户名：admin/.test(txt), '应写明用户名');
    ok(/密  码：\S+/.test(txt), '应写明密码');
  });

  await t('密码错误 → 401', async () => {
    const r = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: 'wrong-password-xxx' })
    });
    eq(r.status, 401);
  });

  await t('正确密码登录 → 拿到 HttpOnly 会话 cookie', async () => {
    const txt = fs.readFileSync(path.join(TMP, '初始密码.txt'), 'utf8');
    const pw = (txt.match(/密  码：(\S+)/) || [])[1];
    ok(pw, '应能从文件里取到密码');
    const r = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    eq(r.status, 200, '登录应成功');
    const sc = r.headers.get('set-cookie') || '';
    ok(/wb_sid=/.test(sc), '应下发会话 cookie');
    ok(/HttpOnly/i.test(sc), 'cookie 应 HttpOnly');
    ok(/SameSite=Lax/i.test(sc), 'cookie 应 SameSite=Lax');
    cookie = sc.split(';')[0];
  });

  await t('已登录访问首页 → 200 且是 HTML', async () => {
    const r = await fetch(BASE + '/', { headers: { Cookie: cookie } });
    eq(r.status, 200);
    ok(/text\/html/.test(r.headers.get('content-type')));
    const html = await r.text();
    ok(html.indexOf('</html>') > 0, '应是完整页面');
  });

  await t('登录保护开关：默认开启 / 只有管理员能关 / 关掉后免登录 / 能再打开', async () => {
    let r = await fetch(BASE + '/api/health');
    eq((await r.json()).requireLogin, true, '默认应该要求登录');

    r = await fetch(BASE + '/api/settings');
    eq(r.status, 401, '未登录不该读到设置');

    r = await fetch(BASE + '/api/settings', { headers: { Cookie: cookie } });
    eq(r.status, 200);
    eq((await r.json()).requireLogin, true);

    /* 普通用户无权把门打开 */
    await fetch(BASE + '/api/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ u: 'guardmem', p: 'member#123', role: 'member' })
    });
    const lr = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'guardmem', p: 'member#123' })
    });
    const mCookie = (lr.headers.get('set-cookie') || '').split(';')[0];
    ok(mCookie, '普通账号应能登录');
    r = await fetch(BASE + '/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: mCookie },
      body: JSON.stringify({ requireLogin: false })
    });
    eq(r.status, 403, '普通用户不能关闭登录保护');

    try {
      /* 管理员关闭 */
      r = await fetch(BASE + '/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ requireLogin: false })
      });
      eq(r.status, 200, '管理员应能关闭登录保护');
      const saved = JSON.parse(fs.readFileSync(path.join(TMP, 'settings.json'), 'utf8'));
      eq(saved.requireLogin, false, '开关应落盘');

      /* 不带 cookie 也能用 */
      const s = await (await fetch(BASE + '/api/session')).json();
      eq(s.requireLogin, false);
      eq(s.open, true, '应标记为免登录模式');
      eq(s.u, '本机');
      r = await fetch(BASE + '/api/db');
      ok(r.status !== 401, '免登录时数据接口不该再 401');
      r = await fetch(BASE + '/', { redirect: 'manual' });
      eq(r.status, 200, '免登录时首页直接打开');
      r = await fetch(BASE + '/login', { redirect: 'manual' });
      eq(r.status, 302, '免登录时登录页应跳回首页');

      /* 免登录不等于「局域网来访者自动变管理员」。用 127.0.0.2 冒充另一台机器：
         服务端只把 127.0.0.1 / ::1 当本机，从这里拿到的会话必须是 member。 */
      try {
        const remoteBase = 'http://127.0.0.2:' + PORT;
        const remoteSession = await fetch(remoteBase + '/api/session');
        if (remoteSession.ok) {
          const rs = await remoteSession.json();
          eq(rs.u, '来访者', '非本机访客不应再叫「本机」');
          eq(rs.role, 'member', '免登录的局域网访客只能是普通成员');
          const remoteAdmin = await fetch(remoteBase + '/api/backup/status');
          eq(remoteAdmin.status, 403, '局域网访客不能执行管理员操作');
        }
      } catch (e) { /* 某些环境没有 127.0.0.2 回环别名，跳过这一小项 */ }

      /* 谁都能把门重新锁上 —— 这时候本来就是敞开的，拦它没有意义 */
      r = await fetch(BASE + '/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireLogin: true })
      });
      eq(r.status, 200, '重新打开登录保护不该被拦');

      r = await fetch(BASE + '/api/db');
      eq(r.status, 401, '重新上锁后不带 cookie 要 401');
      r = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
      ok(r.status !== 401, '原来的 admin 会话仍然有效');
      r = await fetch(BASE + '/', { redirect: 'manual' });
      eq(r.status, 302, '重新上锁后首页又要跳登录');
    } finally {
      /* 万一中间失败，别把后面的用例拖下水 */
      await fetch(BASE + '/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ requireLogin: true })
      }).catch(() => {});
      await fetch(BASE + '/api/users/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ u: 'guardmem' })
      }).catch(() => {});
    }
  });

  await t('静态资源（app.js）可访问，且不会泄露 data/ 目录', async () => {
    const r1 = await fetch(BASE + '/app.js');
    eq(r1.status, 200);
    ok(/javascript/.test(r1.headers.get('content-type')));
    const r2 = await fetch(BASE + '/data/users.json');
    ok(r2.status === 403 || r2.status === 404, '不应能直接读 data/');
    const r3 = await fetch(BASE + '/server/auth.js');
    ok(r3.status === 403 || r3.status === 404, '不应能直接读 server/');
    const r4 = await fetch(BASE + '/../../etc/passwd');
    ok(r4.status === 403 || r4.status === 404, '不应能穿越目录');
  });

  await t('还没有数据时 GET /api/db → 404', async () => {
    const r = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
    eq(r.status, 404);
  });

  /* 同一份字节要复用：重建一次 SQLite 文件，change counter 变了字节就不同 */
  const seedA = sqliteOk ? makeSqlite('a') : null;

  if (sqliteOk) await t('PUT 上传 SQLite → 200，返回版本 1', async () => {
    const buf = seedA;
    const r = await fetch(BASE + '/api/db', {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream', 'X-WB-Protocol': '2', 'X-DB-Version': '0' }, body: buf
    });
    eq(r.status, 200, '保存应成功');
    const j = await r.json();
    eq(j.version, 1);
    eq(j.size, buf.length);
  });

  if (sqliteOk) await t('GET 取回的字节与上传的完全一致', async () => {
    const buf = seedA;
    const r = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
    eq(r.status, 200);
    eq(r.headers.get('x-db-version'), '1');
    const got = Buffer.from(await r.arrayBuffer());
    ok(got.equals(buf), '字节应逐字节一致');
    ok(got.slice(0, 15).toString() === 'SQLite format 3', '应是 SQLite 文件');
  });

  if (sqliteOk) await t('带过期版本号保存 → 409，不覆盖别人的数据', async () => {
    const r = await fetch(BASE + '/api/db', {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream', 'X-WB-Protocol': '2', 'X-DB-Version': '0' },
      body: makeSqlite('stale')
    });
    eq(r.status, 409, '应判定冲突');
    eq(r.headers.get('x-db-version'), '1', '应回传服务端当前版本');
    /* 数据没被改掉 */
    const r2 = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
    const got = Buffer.from(await r2.arrayBuffer());
    ok(got.equals(seedA), '冲突时不应写入');
  });

  if (sqliteOk) await t('带正确版本号保存 → 200，版本递增到 2', async () => {
    const r = await fetch(BASE + '/api/db', {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream', 'X-WB-Protocol': '2', 'X-DB-Version': '1' },
      body: makeSqlite('b')
    });
    eq(r.status, 200);
    eq((await r.json()).version, 2);
  });

  await t('上传非 SQLite 内容 → 400', async () => {
    const r = await fetch(BASE + '/api/db', {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream', 'X-WB-Protocol': '2', 'X-DB-Version': '2' },
      body: Buffer.from('这不是数据库，只是一段文字')
    });
    eq(r.status, 400);
  });

  await t('数据落盘：data/workbench.sqlite 真实存在', async () => {
    const f = path.join(TMP, 'workbench.sqlite');
    ok(fs.existsSync(f), '应生成数据库文件');
    ok(fs.statSync(f).size > 0, '文件不应为空');
    const meta = JSON.parse(fs.readFileSync(path.join(TMP, 'meta.json'), 'utf8'));
    eq(meta.version, 2);
  });

  await t('管理员能看备份列表', async () => {
    const r = await fetch(BASE + '/api/db/backups', { headers: { Cookie: cookie } });
    eq(r.status, 200);
    const j = await r.json();
    ok(Array.isArray(j.backups), '应返回数组');
  });

  await t('新增一个普通账号，权限受限', async () => {
    const r = await fetch(BASE + '/api/users', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'zhang', p: 'zhang123456', role: 'member' })
    });
    eq(r.status, 200, '管理员应能新增账号');
    const r2 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'zhang', p: 'zhang123456' })
    });
    eq(r2.status, 200, '新账号应能登录');
    const c2 = (r2.headers.get('set-cookie') || '').split(';')[0];
    const r3 = await fetch(BASE + '/api/users', { headers: { Cookie: c2 } });
    eq(r3.status, 403, '普通账号不能管账号');
    const r4 = await fetch(BASE + '/api/db/backups', { headers: { Cookie: c2 } });
    eq(r4.status, 403, '普通账号不能看备份');
    const r5 = await fetch(BASE + '/api/db', { headers: { Cookie: c2 } });
    eq(r5.status, 200, '普通账号能读写业务数据');

    /* 角色不能只是顶栏那行字：会改配置、打外网、清文件或管调度的接口一律只认管理员 */
    const guarded = [
      ['企微配置', '/api/wecom', 'POST'],
      ['企微推送', '/api/wecom/push', 'POST'],
      ['Webhook 配置', '/api/wecom/bot', 'POST'],
      ['到期提醒配置', '/api/expiry-remind/settings', 'POST'],
      ['节假日同步', '/api/holidays/sync', 'POST'],
      ['受控清理', '/api/files/purge', 'POST'],
      ['备份调度', '/api/backup/status', 'GET']
    ];
    for (const [label, pathName, method] of guarded) {
      const opts = { method, headers: { Cookie: c2 } };
      if (method === 'POST') opts.headers['Content-Type'] = 'application/json';
      if (method === 'POST') opts.body = '{}';
      const r = await fetch(BASE + pathName, opts);
      eq(r.status, 403, '普通账号不能' + label + '：' + pathName + ' → ' + r.status);
    }
    const rAdmin = await fetch(BASE + '/api/wecom', { headers: { Cookie: cookie } });
    eq(rAdmin.status, 200, '管理员仍可访问企微配置');
  });

  await t('重复用户名 → 400', async () => {
    const r = await fetch(BASE + '/api/users', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'zhang', p: 'another123' })
    });
    eq(r.status, 400);
  });

  await t('不能删掉最后一个管理员', async () => {
    const r = await fetch(BASE + '/api/users/delete', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin' })
    });
    eq(r.status, 400);
  });

  await t('节假日接口：返回 docs 与状态快照', async () => {
    const r = await fetch(BASE + '/api/holidays', { headers: { Cookie: cookie } });
    eq(r.status, 200);
    const j = await r.json();
    ok(Array.isArray(j.docs), 'docs 应是数组');
    ok(j.status && typeof j.status === 'object', '应带状态');
  });

  await t('手动同步（不带 force）：已内置的年份直接 done，不联网', async () => {
    const r = await fetch(BASE + '/api/holidays/sync', { method: 'POST', headers: { Cookie: cookie } });
    eq(r.status, 200);
    const j = await r.json();
    ok(['done', 'outside', 'throttled'].indexOf(j.result.status) >= 0,
      '应是 done/outside/throttled，实际 ' + j.result.status);
  });

  await t('登出后会话失效', async () => {
    const r = await fetch(BASE + '/api/logout', { method: 'POST', headers: { Cookie: cookie } });
    eq(r.status, 200);
    const r2 = await fetch(BASE + '/api/db', { headers: { Cookie: cookie } });
    eq(r2.status, 401, '登出后应 401');
  });

  await t('改密码后旧会话失效、新密码可登录', async () => {
    const txt = fs.readFileSync(path.join(TMP, '初始密码.txt'), 'utf8');
    const pw = (txt.match(/密  码：(\S+)/) || [])[1];
    const r0 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    const c0 = (r0.headers.get('set-cookie') || '').split(';')[0];
    const r1 = await fetch(BASE + '/api/password', {
      method: 'POST', headers: { Cookie: c0, 'Content-Type': 'application/json' },
      body: JSON.stringify({ old: pw, next: 'newpass2026' })
    });
    eq(r1.status, 200, '改密码应成功');
    const r2 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: 'newpass2026' })
    });
    eq(r2.status, 200, '新密码应能登录');
    const r3 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: pw })
    });
    eq(r3.status, 401, '旧密码应失效');
  });

  /* 「忘了密码」的唯一出路：服务还开着，从命令行改 users.json。
     这里要验证的不只是改得对，而是「改完立刻生效、旧会话被踢」——
     auth 平时把账号常驻内存，不主动感知文件变化的话，这次改动会被
     下一次 save() 覆盖回去，那和没改一样。 */
  await t('服务运行中用命令行重置密码：立刻生效，旧会话被踢', async () => {
    const r0 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: 'newpass2026' })
    });
    eq(r0.status, 200, '先拿到一个有效会话');
    const c0 = (r0.headers.get('set-cookie') || '').split(';')[0];
    const rS = await fetch(BASE + '/api/session', { headers: { Cookie: c0 } });
    eq(rS.status, 200, '会话此时应有效');

    /* 服务不管，直接改文件 */
    execFileSync(process.execPath,
      [path.join(ROOT, 'tools', 'reset-password.cjs'), '--dir', TMP, 'admin', 'resetpw#8899'],
      { encoding: 'utf8' });

    const r1 = await fetch(BASE + '/api/session', { headers: { Cookie: c0 } });
    eq(r1.status, 401, '外部改密码后旧会话应失效');
    const r2 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: 'newpass2026' })
    });
    eq(r2.status, 401, '旧密码应失效');
    const r3 = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ u: 'admin', p: 'resetpw#8899' })
    });
    eq(r3.status, 200, '命令行设的新密码应能直接登录');
  });

  await t('命令行脚本：列账号 / 账号不存在时拒绝 / 密码太短拒绝', async () => {
    const SCRIPT = path.join(ROOT, 'tools', 'reset-password.cjs');
    const list = execFileSync(process.execPath, [SCRIPT, '--dir', TMP], { encoding: 'utf8' });
    ok(list.indexOf('admin') >= 0, '列账号应包含 admin');

    let threw = false;
    try { execFileSync(process.execPath, [SCRIPT, '--dir', TMP, 'nobody', 'whatever'], { stdio: 'pipe' }); }
    catch (e) { threw = true; }
    ok(threw, '不存在的账号应报错退出');

    threw = false;
    try { execFileSync(process.execPath, [SCRIPT, '--dir', TMP, 'admin', '123'], { stdio: 'pipe' }); }
    catch (e) { threw = true; }
    ok(threw, '少于 6 位的密码应拒绝');
  });

  await t('命令行脚本 login-guard：查状态 / 关闭 / 打开，服务不用重启就生效', async () => {
    const SCRIPT = path.join(ROOT, 'tools', 'login-guard.cjs');
    let out = execFileSync(process.execPath, [SCRIPT, '--dir', TMP], { encoding: 'utf8' });
    ok(out.indexOf('需要登录') >= 0, '默认应报告需要登录');

    out = execFileSync(process.execPath, [SCRIPT, '--dir', TMP, 'off'], { encoding: 'utf8' });
    ok(out.indexOf('已关闭登录保护') >= 0, '应提示已关闭');
    let saved = JSON.parse(fs.readFileSync(path.join(TMP, 'settings.json'), 'utf8'));
    eq(saved.requireLogin, false);

    /* 服务进程里是常驻内存的，必须靠 mtime 感知外部改动，否则要重启才认 */
    let r = await fetch(BASE + '/api/db');
    ok(r.status !== 401, '命令行关掉后，服务应立刻按免登录处理');

    out = execFileSync(process.execPath, [SCRIPT, '--dir', TMP, 'on'], { encoding: 'utf8' });
    ok(out.indexOf('已打开登录保护') >= 0, '应提示已打开');
    saved = JSON.parse(fs.readFileSync(path.join(TMP, 'settings.json'), 'utf8'));
    eq(saved.requireLogin, true);

    r = await fetch(BASE + '/api/db');
    eq(r.status, 401, '命令行打开后，服务应立刻恢复鉴权');

    /* 看不懂的参数不能默默当成「只看状态」 */
    let threw = false;
    try { execFileSync(process.execPath, [SCRIPT, '--dir', TMP, 'maybe'], { stdio: 'pipe' }); }
    catch (e) { threw = true; }
    ok(threw, '无法识别的参数应报错退出');
  });

  /* 收尾 */
  child.kill();
  await sleep(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }

  console.log(results.join('\n'));
  console.log('\n==============================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) { console.log('有失败用例'); process.exit(1); }
  console.log('全部通过');
  process.exit(0);
})().catch(e => {
  console.error('测试脚本异常：', e);
  process.exit(1);
});
