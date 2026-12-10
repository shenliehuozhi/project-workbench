/* 提交日志收尾不依赖 unlink：模拟沙箱拦截删除后，数据库仍应能恢复并继续读写。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../server/store');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-store-journal-'));
const seed = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(4096, 7)]);
const originalUnlink = fs.unlinkSync;
let pass = 0;
const check = (ok, msg) => { assert.ok(ok, msg); pass++; console.log('PASS  ' + msg); };

try {
  let store = createStore(dir);
  check(store.write(seed, { expectVersion: 0 }).version === 1, '首次写入成功');

  /* 模拟：写入意图落盘后、收尾时删除被沙箱拒绝 */
  fs.unlinkSync = function (file) {
    if (path.basename(String(file)) === 'db-intent.json') {
      const e = new Error('[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED]');
      e.code = 'EPERM';
      throw e;
    }
    return originalUnlink.apply(fs, arguments);
  };
  store = createStore(dir);
  check(store.info().version === 1, '删除被拒后重新打开仍读到正确版本');
  check(store.read().bytes.equals(seed), '数据库内容没有被日志覆盖');
  check(fs.existsSync(path.join(dir, 'db-intent.json.done')), '意图日志改名留档，而不是删除');
  check(fs.existsSync(path.join(dir, 'db-candidate.sqlite.done')), '候选快照改名留档');

  fs.unlinkSync = originalUnlink;
  const next = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(4096, 9)]);
  check(store.write(next, { expectVersion: 1 }).version === 2, '恢复后继续写入正常');
  check(createStore(dir).read().bytes.equals(next), '新一轮重启读到最新版本');
  console.log('提交日志免删除收尾：通过 ' + pass + ' 项');
} catch (e) {
  console.error('失败：' + e.message);
  process.exitCode = 1;
} finally {
  fs.unlinkSync = originalUnlink;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
}
