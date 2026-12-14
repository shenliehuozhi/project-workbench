/* ============================================================================
 * server/knmd.js —— 知识库自动同步为 .md 文件
 *
 * 数据库仍是权威源（关联、索引、事务、整库备份都在那边）；这里只做单向派生：
 * 知识条目新增 / 修改 / 删除后，把 knowledge 表全量重建为普通 Markdown 文件，
 * 让 Obsidian / Typora / VS Code / grep 等工具能直接读，工作台仍是唯一修改入口。
 *
 * 目录结构（默认 data/knowledge-md/，可用 WB_KNMD_DIR 指到别处，比如知识库根目录）：
 *   ├── 防火墙割接-a1b2c3.md     frontmatter（标题/分类/标签/关联 ID/更新时间）+ 正文
 *   └── assets/<fileId>.png      正文里粘贴的图片，引用同步改成 assets/xxx
 *
 * 派生文件可以随时删掉再同步重建；同步失败只记状态，绝不影响知识条目的保存。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeAtomic, syncDir } = require('./store.js');
const { extract } = require('./migration.js');
const { planSync } = require('./knmdplan.js');

const DIR_NAME = 'knowledge-md';
const STATE_FILE = '.sync-state.json';
const DOCS_DIR = 'docs';
const CAT_LABEL = {
  case: '故障案例', scheme: '方案设计', ops: '运维手册',
  product: '产品资料', lesson: '经验复盘'
};

function createKnMdStore(options) {
  const opt = options || {};
  const dataDir = path.resolve(opt.dataDir);
  const root = opt.dir ? path.resolve(opt.dir)
    : (process.env.WB_KNMD_DIR ? path.resolve(process.env.WB_KNMD_DIR) : path.join(dataDir, DIR_NAME));
  const assetsDir = path.join(root, 'assets');
  const docsDir = path.join(assetsDir, DOCS_DIR);
  const stateFile = path.join(root, STATE_FILE);
  const { store, files, log } = opt;
  let engine;
  const sqlEngine = () => engine || (engine = require('../vendor/sql-asm.js')());
  let running = false;
  /* files: 上次同步写出去的 { 文件名: 内容摘要 }，用来判断磁盘上的内容是不是被人改过 */
  let state = { lastSyncAt: 0, lastCount: 0, lastError: '', images: 0, skippedImages: 0,
    docs: 0, files: {}, pending: [] };
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* 首次运行 */ }
  if (!state.files || typeof state.files !== 'object') state.files = {};
  if (!Array.isArray(state.pending)) state.pending = [];
  const digest = text => crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 32);

  function saveState() {
    try {
      fs.mkdirSync(root, { recursive: true });
      writeAtomic(stateFile, JSON.stringify(state));
    } catch (e) { if (log) log('知识 .md 同步状态写入失败：' + e.message); }
  }
  function note(msg) { if (log) log('[knmd] ' + msg); }

  /* 文件名：中文标题可用，去掉 Windows / POSIX 都不允许的字符，后缀带 id 防重名 */
  function fileNameOf(k, used) {
    let s = String(k.title || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.slice(0, 48).trim() || '未命名';
    const tail = String(k.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'md';
    let name = s + '-' + tail + '.md', n = 2;
    while (used.has(name)) name = s + '-' + tail + '-' + (n++) + '.md';
    used.add(name);
    return name;
  }
  /* YAML 里的字符串统一用 JSON 引号，中文与特殊字符都能安全落地 */
  const q = v => JSON.stringify(String(v == null ? '' : v));
  function extOf(mime, bytes) {
    const m = String(mime || '');
    if (/png/i.test(m)) return '.png';
    if (/jpe?g/i.test(m)) return '.jpg';
    if (/gif/i.test(m)) return '.gif';
    if (/webp/i.test(m)) return '.webp';
    if (/svg/i.test(m)) return '.svg';
    if (/bmp/i.test(m)) return '.bmp';
    if (bytes && bytes.length > 1) {
      if (bytes[0] === 0x89 && bytes[1] === 0x50) return '.png';
      if (bytes[0] === 0xff && bytes[1] === 0xd8) return '.jpg';
      if (bytes[0] === 0x47 && bytes[1] === 0x49) return '.gif';
    }
    return '.img';
  }
  /* 正文里的 file:<16位> 是工作台的图片引用；外部工具认不了，
     把原图取出来放 assets/，引用一并改写。老的 img:<id> 在 IndexedDB 里，服务端拿不到，保留原样。 */
  function bodyWithImages(body, counter) {
    return String(body || '').replace(/!\[([^\]]*)\]\(file:([a-f0-9]{16})\)/gi, (all, alt, id) => {
      let got = null;
      try { got = files && files.getByFileId ? files.getByFileId(id) : null; } catch (e) { got = null; }
      if (!got || !got.bytes) { counter.skipped++; return all; }
      const name = id + extOf(got.rec && got.rec.type, got.bytes);
      try {
        fs.mkdirSync(assetsDir, { recursive: true });
        writeAtomic(path.join(assetsDir, name), got.bytes);
        counter.images++;
        return '![' + alt + '](assets/' + name + ')';
      } catch (e) {
        counter.skipped++;
        note('图片 ' + id + ' 写出失败：' + e.message);
        return all;
      }
    });
  }
  function frontOf(k, names, docs) {
    const lines = ['---'];
    lines.push('wb_id: ' + q(k.id));
    lines.push('title: ' + q(k.title));
    lines.push('category: ' + q(k.category || ''));
    lines.push('category_label: ' + q(CAT_LABEL[k.category] || k.category || ''));
    if (k.source === 'issue') lines.push('source: issue');
    if (k.logId) lines.push('source_issue: ' + q(names.logs[k.logId] || k.logId));
    if (k.projectId) lines.push('project: ' + q(names.projects[k.projectId] || k.projectId));
    if ((k.assetIds || (k.assetId ? [k.assetId] : [])).length) {
      lines.push('assets:');
      (k.assetIds || [k.assetId]).filter(Boolean).forEach(id =>
        lines.push('  - ' + q(names.assets[id] || id)));
    }
    if ((k.tags || []).length) {
      lines.push('tags:');
      k.tags.forEach(t => lines.push('  - ' + q(t)));
    }
    /* 附件（pdf / docx / xlsx…）也复制到 assets/docs，外部工具才看得全 */
    if ((docs || []).length) {
      lines.push('documents:');
      docs.forEach(d => lines.push('  - ' + q(d)));
    }
    lines.push('updated: ' + q(new Date(Number(k.updatedAt) || Number(k.createdAt) || Date.now()).toISOString()));
    lines.push('---');
    return lines.join('\n') + '\n\n';
  }
  /* 附件文件名：去掉目录穿越与非法字符，前面缀上 id 尾段防同名覆盖 */
  function docNameOf(att) {
    const base = String(att.name || att.id || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
    const ext = (base.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const stem = (ext ? base.slice(0, -ext.length) : base).slice(0, 60) || 'file';
    const tail = String(att.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'att';
    return stem + '-' + tail + ext;
  }
  /* 把这条知识的上传附件复制进 assets/docs，返回可写进 frontmatter 的相对路径 */
  function docsFor(k, atts, counter) {
    const out = [];
    (atts || []).forEach(att => {
      if (!att || !att.id) return;
      let got = null;
      try { got = files && files.get ? files.get('attachment', att.id) : null; } catch (e) { got = null; }
      if (!got || !got.bytes) { counter.skipped++; return; }
      const name = docNameOf(att);
      try {
        fs.mkdirSync(docsDir, { recursive: true });
        const target = path.join(docsDir, name);
        let same = false;
        try { same = fs.statSync(target).size === got.bytes.length; } catch (e) { same = false; }
        if (!same) { writeAtomic(target, got.bytes); counter.docs++; }
        out.push('assets/' + DOCS_DIR + '/' + name);
      } catch (e) {
        counter.skipped++;
        note('附件 ' + att.id + ' 写出失败：' + e.message);
      }
    });
    return out;
  }

  /* 从当前数据库快照重建整个目录；返回统计，失败抛错由调用方记状态。
     外部（Obsidian / VS Code）改过的文件不覆盖，只记进 pending 让页面提示。 */
  async function sync() {
    if (running) return { skipped: true, count: state.lastCount };
    running = true;
    try {
      const snap = store.snapshot();
      if (!snap.bytes) throw new Error('数据库快照为空');
      const SQL = await sqlEngine();
      const db = new SQL.Database(snap.bytes);
      let data;
      try { data = extract(db).data; } finally { db.close(); }
      const names = { projects: {}, assets: {}, logs: {} };
      (data.projects || []).forEach(p => { names.projects[p.id] = p.name || ''; });
      (data.assets || []).forEach(a => { names.assets[a.id] = a.sn || a.model || a.id; });
      (data.logs || []).forEach(l => { names.logs[l.id] = l.title || ''; });

      /* 回收站里的条目不进导出目录：它已经「删了」，还原后下一次同步会再出现 */
      const attsOf = id => (data.attachments || []).filter(a =>
        (a.links || []).some(l => l && l.type === 'knowledge' && l.id === id));
      const list = (data.knowledge || []).filter(k => !(Number(k.trashAt) > 0)).slice()
        .sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'));
      const used = new Set(), counter = { images: 0, docs: 0, skipped: 0 };
      const items = list.map(k => {
        const name = fileNameOf(k, used);
        const body = bodyWithImages(k.body, counter);
        const docs = docsFor(k, attsOf(k.id), counter);
        const text = frontOf(k, names, docs) +
          (k.summary ? '> ' + String(k.summary).replace(/\n/g, '\n> ') + '\n\n' : '') +
          body + (body && !body.endsWith('\n') ? '\n' : '');
        return { name, text, hash: digest(text) };
      });

      fs.mkdirSync(root, { recursive: true });
      /* 现有文件的内容摘要：读不出来的按「不认识」处理，宁可不动它 */
      const existing = {};
      fs.readdirSync(root).forEach(f => {
        if (!f.endsWith('.md')) return;
        try { existing[f] = digest(fs.readFileSync(path.join(root, f), 'utf8')); } catch (e) { /* 跳过 */ }
      });

      const plan = planSync(items.map(it => ({ name: it.name, hash: it.hash })), existing, state.files);
      const byName = new Map(items.map(it => [it.name, it]));
      plan.write.forEach(name => {
        const it = byName.get(name);
        if (!it) return;
        writeAtomic(path.join(root, name), Buffer.from(it.text, 'utf8'));
      });
      /* 已删除 / 已改名的文件退出同步目录；沙箱可能拦删除，改名留档即可 */
      plan.remove.forEach(name => {
        try { fs.renameSync(path.join(root, name), path.join(root, name + '.done')); }
        catch (e) { note('退出同步目录失败：' + name + ' ' + e.message); }
      });

      const files = {};
      items.forEach(it => {
        if (plan.pending.indexOf(it.name) >= 0) {
          /* 外部改过：保留上次写入的摘要，下次同步仍然能识别出「还是被改过的状态」 */
          if (state.files[it.name]) files[it.name] = state.files[it.name];
        } else files[it.name] = it.hash;
      });
      /* 被外部改动、且条目本身已经删掉的文件：摘要一起留着，避免下次被当成我们自己的覆盖掉 */
      plan.pending.forEach(name => {
        if (!files[name] && state.files[name] && !byName.has(name)) files[name] = state.files[name];
      });

      syncDir(root);
      state = {
        lastSyncAt: Date.now(), lastCount: items.length, lastError: '',
        images: counter.images, docs: counter.docs, skippedImages: counter.skipped,
        files: files, pending: plan.pending.slice()
      };
      saveState();
      note('同步 ' + plan.write.length + ' 篇（未变 ' + plan.keep.length + '，外部改动未覆盖 ' +
        plan.pending.length + '，移出 ' + plan.remove.length + '），图片 ' + counter.images +
        ' 张，附件 ' + counter.docs + ' 份');
      return { ok: true, count: items.length, written: plan.write.length, kept: plan.keep.length,
        removed: plan.remove.length, pending: plan.pending.length, pendingFiles: plan.pending.slice(0, 6),
        images: counter.images, docs: counter.docs, skippedImages: counter.skipped, at: state.lastSyncAt };
    } catch (e) {
      state.lastError = e.message;
      saveState();
      note('同步失败：' + e.message);
      return { ok: false, error: e.message };
    } finally { running = false; }
  }

  function status() {
    let count = 0;
    try { count = fs.readdirSync(root).filter(f => f.endsWith('.md')).length; } catch (e) { /* 目录还没建 */ }
    return {
      root, count,
      lastSyncAt: state.lastSyncAt, lastError: state.lastError,
      images: state.images, skippedImages: state.skippedImages,
      docs: state.docs,
      pending: state.pending.length, pendingFiles: state.pending.slice(0, 6)
    };
  }

  return { sync, status, root };
}

module.exports = { createKnMdStore, CAT_LABEL };
