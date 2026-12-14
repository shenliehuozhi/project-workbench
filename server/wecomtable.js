/* ============================================================================
 * server/wecomtable.js —— 自建企业微信表格的通用推送引擎
 *
 * 以前每加一张表都要改代码：任务安排表一套、项目信息表一套。现在「数据管理 →
 * 企业微信」点「+」就能开一张新表，只要选一个数据源（工作安排 / 项目档案），
 * 引擎自己按示例 JSON 认列、按标题规则映射字段，认不出来的列由用户在页面上下拉指定。
 *
 * 与内置两张表的关系：
 *   · task / project 两张内置表仍走 wecomsync.js / projectsync.js（周同步、实时推送、
 *     行上 wecomRecordId 这些老行为不能变）；
 *   · 其余表走这里：每张表一份独立的 record_id 与内容指纹，存在行上的
 *     wecomLinks / wecomHashes（{ 表id: 值 }）里，跟着数据库一起备份，换机也在。
 *
 * 增量规则与内置表一致：没关联 → 新增；有关联且指纹变了 → 更新原行；指纹没变 → 跳过。
 * 零依赖，只用 Node 内置模块 + 项目内纯逻辑。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./store.js');
const { extract, sqlEngine, hashOf, pushOrder } = require('./wecomsync.js');
const { createDbPatch } = require('./dbpatch.js');

/* 数据源 → 业务表 / 排序字段 */
const SOURCE_ENTITY = { task: 'plans', project: 'projects' };

function createWecomTable({ dataDir, store, wecom, log }) {
  const stateFile = path.join(dataDir, 'wecom-table-sync.json');
  const patcher = createDbPatch({ store, log });
  let state = { links: {}, hashes: {}, lastRun: {} };
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* 首次 */ }
  ['links', 'hashes', 'lastRun'].forEach(k => {
    if (!state[k] || typeof state[k] !== 'object') state[k] = {};
  });

  function save() {
    try { writeAtomic(stateFile, JSON.stringify(state, null, 2)); }
    catch (e) { if (log) log('自建企微表状态写入失败：' + e.message); }
  }
  function bucket(kind, table) {
    if (!state[kind][table] || typeof state[kind][table] !== 'object') state[kind][table] = {};
    return state[kind][table];
  }

  async function snapshotData() {
    const SQL = await sqlEngine();
    const cur = store.read();
    const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
    try { return extract(db); } finally { db.close(); }
  }

  /* ---------- 推送上下文：两个数据源各一套，字段口径与内置表完全一致 ---------- */
  function buildContext(data, cfg) {
    const MD = require('../md.js');
    const plain = v => (MD && MD.plain ? MD.plain(v) : String(v == null ? '' : v).replace(/[#*_`~]/g, '').trim());
    const people = data.people || [];
    const personName = id => { const p = people.find(x => x.id === id); return p ? (p.name || '') : ''; };

    if (cfg.source === 'project') {
      const plans = data.plans || [];
      const staffNamesOf = proj => {
        const pid = proj && proj.id;
        if (!pid) return [];
        const seen = Object.create(null), out = [];
        const add = n => { const s = String(n || '').trim(); if (s && !seen[s]) { seen[s] = 1; out.push(s); } };
        plans.filter(pl => pl && pl.projectId === pid).forEach(pl => {
          const ids = Array.isArray(pl.staffIds) ? pl.staffIds : [];
          if (ids.length) ids.forEach(id => add(personName(id)));
          else String(pl.staff || '').split(/[、,，]/).forEach(add);
        });
        return out;
      };
      return { schema: cfg.schema, map: cfg.map, personName, staffNamesOf };
    }

    const Settle = require('../settlelogic.js');
    const projects = data.projects || [], logs = data.logs || [];
    const projectById = id => projects.find(p => p.id === id) || null;
    const personById = id => people.find(p => p.id === id) || null;
    const staffLabel = p => {
      const names = (Array.isArray(p.staffIds) ? p.staffIds : []).map(id => personName(id)).filter(Boolean);
      return names.length ? names.join('、') : (p.staff || '');
    };
    return {
      schema: cfg.schema,
      map: cfg.map,
      periodOf: p => Settle.periodOf(p),
      planPeriod: { morning: { label: '上午' }, afternoon: { label: '下午' },
        evening: { label: '晚上' }, allday: { label: '全天' } },
      projectById,
      staffLabel,
      managerLabel: x => personName(x && x.managerId) || String((x && x.manager) || ''),
      feedbackOf: p => (p && p.feedback && typeof p.feedback === 'object') ? p.feedback : null,
      logTitlesOfPlan: p => (p && Array.isArray(p.issueIds) ? p.issueIds : []).map(id => {
        const l = logs.find(x => x.id === id);
        return l ? l.title : '';
      }).filter(Boolean).join('；'),
      reviewStateOf: (p, key) => Settle.reviewStateOf(data, p, key),
      todoTextOf: p => logs.filter(l => l.kind === 'todo' && (l.planIds || []).indexOf(p.id) >= 0)
        .map(l => l.title + (l.nextAction && l.status !== 'resolved' ? '（下一步：' + l.nextAction + '）' : ''))
        .filter(Boolean).join('；'),
      logs,
      plain
    };
  }

  /* 取行并排好序：任务按日期→时段→人员→内容，项目按编号→名称。
     企微只能把新行追加到表尾，提交顺序就是它们在表里的先后。 */
  function rowsOf(data, source, ctx) {
    if (source === 'project') {
      return ((data && data.projects) || []).map((p, i) => ({ p: p, i: i })).sort(function (a, b) {
        const cmp = (x, y) => String(x).localeCompare(String(y), 'zh-Hans-CN', { numeric: true });
        const ca = String((a.p && a.p.code) || ''), cb = String((b.p && b.p.code) || '');
        if (ca !== cb) return cmp(ca, cb);
        const na = String((a.p && a.p.name) || ''), nb = String((b.p && b.p.name) || '');
        if (na !== nb) return cmp(na, nb);
        return a.i - b.i;
      }).map(x => x.p);
    }
    const plans = ((data && data.plans) || []).filter(p => p && p.status !== 'cancel' && p.status !== 'carry');
    return pushOrder(plans, {
      periodOf: ctx.periodOf,
      labelOf: p => ctx.staffLabel(p) || '',
      titleOf: p => ctx.plain(p.title)
    });
  }

  /* ---------- 组装推送计划 ---------- */
  async function plan(table, opts) {
    const o = opts || {};
    const cfg = wecom.getTable(table);
    if (!cfg.configured) throw new Error('「' + cfg.label + '」还没填 Webhook 地址');
    if (!cfg.hasSchema) throw new Error('「' + cfg.label + '」还没识别字段：请先粘示例 JSON 并保存');
    const data = o.data || await snapshotData();
    const ctx = buildContext(data, cfg);
    const rows = rowsOf(data, cfg.source, ctx);
    const Push = cfg.source === 'project' ? require('../wecompush-project.js') : require('../wecompush.js');
    const built = Push.buildRecords(rows, ctx);
    const ids = built.planIds || built.projectIds || [];
    const links = bucket('links', table), hashes = bucket('hashes', table);

    const labelOf = Object.create(null);
    rows.forEach(r => {
      if (!r || !r.id) return;
      labelOf[r.id] = cfg.source === 'project'
        ? String(r.name || r.code || r.id)
        : [r.date, ctx.plain(r.title)].filter(Boolean).join(' ');
    });

    const records = [], rowIds = [], kinds = [], hashList = [], changed = [], same = [];
    built.records.forEach(function (rec, i) {
      const id = ids[i];
      const h = hashOf(rec.values);
      const row = rows.find(x => x && x.id === id) || {};
      const rowLink = (row.wecomLinks && row.wecomLinks[table]) || '';
      const rid = rowLink || links[id] || '';
      const rowHash = (row.wecomHashes && row.wecomHashes[table]) || hashes[id] || '';
      if (rid && !o.force && rowHash === h) {
        same.push({ id: id, label: labelOf[id] || String(id || '') });
        return;
      }
      records.push(rec); rowIds.push(id); kinds.push(rid ? 'update' : 'add'); hashList.push(h);
      changed.push({ id: id, label: labelOf[id] || String(id || ''), kind: rid ? 'update' : 'add' });
    });

    return {
      table: table, label: cfg.label, source: cfg.source,
      total: rows.length,
      records: records, rowIds: rowIds, kinds: kinds, hashes: hashList,
      changed: changed,
      unchanged: same.length, unchangedNames: same.map(x => x.label),
      added: kinds.filter(k => k === 'add').length,
      updated: kinds.filter(k => k === 'update').length,
      skipped: built.skipped || [],
      mapped: built.mapped || {},
      rows: rows
    };
  }

  /* ---------- 分流写入：有 record_id 的更新、没有的新增 ---------- */
  async function dispatch(table, p) {
    const cfg = wecom.getTable(table);
    const links = bucket('links', table), hashes = bucket('hashes', table);
    const adds = [], addIds = [], updates = [], updateIds = [];
    const linkOf = id => {
      const row = (p.rows || []).find(x => x && x.id === id) || {};
      return (row.wecomLinks && row.wecomLinks[table]) || links[id] || '';
    };
    p.records.forEach(function (rec, i) {
      const id = p.rowIds[i];
      const rid = linkOf(id);
      if (rid) { updates.push({ record_id: rid, values: rec.values }); updateIds.push(id); }
      else { adds.push(rec); addIds.push(id); }
    });

    const pairs = [];   // 要写回行的 { id, links, hash }
    let added = 0, updated = 0, newIds = [];
    if (adds.length) {
      const out = await wecom.push(adds, table);
      added = out.count || adds.length;
      newIds = out.ids || [];
      addIds.forEach(function (id, i) {
        if (!id || !newIds[i]) return;
        links[id] = newIds[i];
        pairs.push({ id: id, link: newIds[i], hash: hashOf(adds[i].values) });
        hashes[id] = hashOf(adds[i].values);
      });
    }
    if (updates.length) {
      const out = await wecom.update(updates, table);
      updated = out.count || updates.length;
      updateIds.forEach(function (id, i) {
        if (!id) return;
        const h = hashOf(updates[i].values);
        hashes[id] = h;
        pairs.push({ id: id, hash: h });
      });
    }
    /* 回写业务行：wecomLinks / wecomHashes 都按表 id 存，跟数据一起备份 */
    if (pairs.length) {
      const entity = SOURCE_ENTITY[cfg.source];
      const byId = Object.create(null);
      (p.rows || []).forEach(r => { if (r && r.id) byId[r.id] = r; });
      const rowsPatch = pairs.map(function (x) {
        const row = byId[x.id] || {};
        const linksObj = Object.assign({}, row.wecomLinks || {});
        const hashesObj = Object.assign({}, row.wecomHashes || {});
        if (x.link) linksObj[table] = x.link;
        if (x.hash) hashesObj[table] = x.hash;
        return { id: x.id, links: linksObj, hashes: hashesObj };
      });
      /* dbpatch 一次只改一个字段，这里把两个字段拆成两条 */
      const flat = [];
      rowsPatch.forEach(r => {
        flat.push({ id: r.id, field: 'wecomLinks', value: r.links });
        flat.push({ id: r.id, field: 'wecomHashes', value: r.hashes });
      });
      try { await patcher.patchRows(entity, flat); }
      catch (e) { if (log) log('「' + cfg.label + '」推送关联写入数据库失败，暂存状态文件：' + e.message); }
    }
    if (pairs.length) {
      state.lastRun[table] = { at: Date.now(), added: added, updated: updated };
      save();
    }
    return { ok: true, table: table, count: added + updated, added: added, updated: updated, ids: newIds };
  }

  async function preview(table, opts) {
    const p = await plan(table, opts);
    delete p.rows;                       // 行对象不下发，页面用不到
    return p;
  }
  async function push(table, opts) {
    const p = await plan(table, opts);
    return dispatch(table, p);
  }

  async function status(table) {
    const cfg = wecom.getTable(table);
    let dbLinked = 0;
    try {
      const data = await snapshotData();
      const rows = (SOURCE_ENTITY[cfg.source] === 'projects' ? data.projects : data.plans) || [];
      dbLinked = rows.filter(r => r && r.wecomLinks && r.wecomLinks[table]).length;
    } catch (e) { /* 数据库还没就绪就只看状态文件 */ }
    const links = state.links[table] || {};
    return {
      table: table, label: cfg.label, source: cfg.source,
      configured: cfg.configured, hasSchema: cfg.hasSchema,
      linkedCount: Math.max(dbLinked, Object.keys(links).length),
      lastRun: state.lastRun[table] || null
    };
  }

  /* 清除标记：关联与指纹一起清，下次推送重新建行（企微表里删过行、想整表重建时用） */
  async function clear(table) {
    const cfg = wecom.getTable(table);
    state.links[table] = {}; state.hashes[table] = {}; delete state.lastRun[table]; save();
    try {
      const data = await snapshotData();
      const entity = SOURCE_ENTITY[cfg.source];
      const rows = (entity === 'projects' ? data.projects : data.plans) || [];
      const patch = [];
      rows.forEach(function (r) {
        if (!r || !r.id) return;
        if (!(r.wecomLinks && r.wecomLinks[table]) && !(r.wecomHashes && r.wecomHashes[table])) return;
        const linksObj = Object.assign({}, r.wecomLinks || {});
        const hashesObj = Object.assign({}, r.wecomHashes || {});
        delete linksObj[table]; delete hashesObj[table];
        patch.push({ id: r.id, field: 'wecomLinks', value: linksObj });
        patch.push({ id: r.id, field: 'wecomHashes', value: hashesObj });
      });
      if (patch.length) await patcher.patchRows(entity, patch);
    } catch (e) { if (log) log('清除「' + cfg.label + '」的库内关联失败：' + e.message); }
    return { ok: true, linkedCount: 0 };
  }

  /* 删除表时把状态一起清掉，别留垃圾 */
  function forget(table) {
    delete state.links[table]; delete state.hashes[table]; delete state.lastRun[table];
    save();
  }

  return { preview, push, status, clear, forget, plan, state: () => state };
}

module.exports = { createWecomTable, SOURCE_ENTITY };
