/* ============================================================================
 * server/dbpatch.js —— 服务端改「业务行里的一个字段」
 *
 * 企微推送返回的 record_id 要跟着业务数据走：写进 plans / projects 行的
 * wecomRecordId，这样它和项目、安排一起进数据库、一起备份、换机恢复也在，
 * 不必再单独维护一份映射文件。
 *
 * 只做一件事：按 id 找到行 → 改 JSON 里的一个字段 → 原子写回。
 * 写入用 store.write 的版本校验，撞上浏览器正在保存就重读重试，
 * 绝不覆盖别人刚写的数据；重试仍冲突就抛错，由调用方退回状态文件兜底。
 *
 * 零依赖：sql.js 用项目自带的 vendor/sql-asm.js。
 * ========================================================================== */
'use strict';

let engine;
function sqlEngine() { return engine || (engine = require('../vendor/sql-asm.js')()); }

const TABLES = { plans: true, projects: true };   // 只允许这两张业务表，防注入

function createDbPatch({ store, log }) {
  /* rows: [{ id, field, value }]，同表批量；返回 { ok, changed, version } */
  async function patchRows(table, rows) {
    if (!TABLES[table]) throw new Error('不支持的表：' + table);
    const list = (rows || []).filter(r => r && r.id && r.field);
    const versionOf = () => (store.info ? store.info().version : 0);
    if (!list.length) return { ok: true, changed: 0, version: versionOf() };
    const SQL = await sqlEngine();
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = store.read();
      if (!cur.bytes || !cur.bytes.length) throw new Error('数据库还没保存过，无法写入企微关联');
      const db = new SQL.Database(cur.bytes);
      let changed = 0;
      try {
        const sel = db.prepare('SELECT data FROM "' + table + '" WHERE id = ?');
        const upd = db.prepare('UPDATE "' + table + '" SET data = ? WHERE id = ?');
        try {
          for (const r of list) {
            let raw = null;
            sel.bind([String(r.id)]);
            if (sel.step()) raw = sel.getAsObject().data;
            sel.reset();
            if (raw == null) continue;                     // 行没了（被删）→ 跳过，不新建
            let obj;
            try { obj = JSON.parse(raw); } catch (e) { continue; }
            /* 值可能是字符串，也可能是对象（wecomLinks / wecomHashes 这种「按表 id 存」的映射），
               比较口径要跟着变，否则每次推送都会被判成「有变化」白写一遍 */
            const same = (r.value && typeof r.value === 'object')
              ? JSON.stringify(obj[r.field] || {}) === JSON.stringify(r.value)
              : String(obj[r.field] == null ? '' : obj[r.field]) === String(r.value == null ? '' : r.value);
            if (same) continue;
            obj[r.field] = r.value;
            upd.run([JSON.stringify(obj), String(r.id)]);
            changed++;
          }
        } finally { sel.free(); upd.free(); }
        if (!changed) return { ok: true, changed: 0, version: cur.version };
        /* 数据真的变了，顺手把库内的「上次保存」时间推进，免得界面显示的还是旧时间 */
        try { db.run("UPDATE meta SET value = ? WHERE key = 'saved_at'", [String(Date.now())]); }
        catch (e) { /* 老库没有 meta 表就跳过 */ }
        const bytes = Buffer.from(db.export());
        const out = store.write(bytes, { expectVersion: cur.version });
        if (out && out.conflict) { lastErr = new Error('数据库正在被保存，版本已变化'); continue; }
        if (out && out.ok === false) throw new Error(out.error || '数据库写入失败');
        if (log) log('企微关联已写入数据库：' + table + ' ' + changed + ' 行');
        return { ok: true, changed: changed, version: out.version };
      } finally {
        try { db.close(); } catch (e) { /* 已关闭 */ }
      }
    }
    throw lastErr || new Error('数据库写入冲突，稍后重试');
  }

  return { patchRows };
}

module.exports = { createDbPatch };
