/* ============================================================================
 * server/knmdplan.js —— 知识 .md 同步的「写不写」判定（纯函数，可单测）
 *
 * 同步是全量重建，但文件可能已经被人用 Obsidian / VS Code 改过。
 * 规则只有一条：**只要磁盘上的内容和上次同步时写的不一样，就不覆盖**，
 * 把它记进 pending 交给页面提示，人确认后再处理（当前版本只提示，不回写）。
 *
 * 入参：
 *   items      [{ name, hash }]   这次要落盘的文件与内容摘要
 *   existing   { name: hash }     目录里现有 .md 的内容摘要
 *   lastHashes { name: hash }     上次同步我们写出去的内容摘要
 * 返回：
 *   write  要写的文件名（新增 / 内容已变且没人动过 / 内容没变也照写一次）
 *   keep   内容完全一致，跳过
 *   remove 条目已删除或改名，要退出同步目录的文件
 *   pending 磁盘内容被外部改过：不覆盖、不删除，交给页面提示
 * ========================================================================== */
'use strict';

function planSync(items, existing, lastHashes) {
  const want = items || [];
  const disk = existing || {};
  const last = lastHashes || {};
  const out = { write: [], keep: [], remove: [], pending: [] };
  const wanted = new Set();

  want.forEach(it => {
    if (!it || !it.name) return;
    wanted.add(it.name);
    const onDisk = disk[it.name];
    if (onDisk == null) { out.write.push(it.name); return; }
    if (onDisk === it.hash) { out.keep.push(it.name); return; }
    /* 磁盘上这份和上次写的对不上 → 人有改过，先别动 */
    if (last[it.name] && last[it.name] !== onDisk) { out.pending.push(it.name); return; }
    out.write.push(it.name);
  });

  Object.keys(disk).forEach(name => {
    if (wanted.has(name)) return;
    const h = disk[name];
    if (last[name] && last[name] !== h) { out.pending.push(name); return; }
    out.remove.push(name);
  });

  return out;
}

module.exports = { planSync };
