/* ============================================================================
 * server/projectsync.js —— 把工作台「项目档案」同步到企业微信「项目信息表」
 *
 * 与 wecomsync（任务安排）平行：共用 wecom.js 的 project 表 Webhook 配置，
 * 但数据来自 SQLite 的 projects 表，记录生成用 wecompush-project.js。
 *
 * 每台项目一行，按 projectId 记 record_id（data/wecom-project-sync.json）：
 *   首次 → add_records 新建并回填 record_id；再次 → update_records 更新原行，不重复。
 * 纯 Node 内置模块 + 项目内纯逻辑，零依赖。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./store.js');
/* hashOf 与任务安排表共用一份实现（在 wecomsync.js 里），口径必须一致 */
const { extract, sqlEngine, linkIdsOf, hashOf } = require('./wecomsync.js');
const { createDbPatch } = require('./dbpatch.js');

const TABLE = 'project';

function createProjectSync({ dataDir, store, wecom, log }) {
  const stateFile = path.join(dataDir, 'wecom-project-sync.json');
  const patcher = createDbPatch({ store, log });
  let state = { recordIds: {}, hashes: {}, lastRun: null, lastAuto: null,
    settings: { auto: false, mode: 'save' } };
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile, 'utf8'))); } catch (e) { /* 首次 */ }
  if (!state.recordIds || typeof state.recordIds !== 'object') state.recordIds = {};
  /* projectId → 上次推送时的内容指纹：数据库行上的 wecomHash 为主，这里做兜底 */
  if (!state.hashes || typeof state.hashes !== 'object') state.hashes = {};
  /* 自动同步设置：auto 开关 + mode = save 保存后 | daily 每天 | weekly 每周日。
     与 wecomsync（任务表）分开存，互不影响。 */
  if (!state.settings || typeof state.settings !== 'object') state.settings = { auto: false, mode: 'save' };
  if (typeof state.settings.auto !== 'boolean') state.settings.auto = false;
  if (['save', 'daily', 'weekly'].indexOf(state.settings.mode) < 0) state.settings.mode = 'save';
  if (typeof state.settings.time !== 'string' || !/^\d{1,2}:\d{2}$/.test(state.settings.time)) state.settings.time = '23:30';

  function save() {
    try { writeAtomic(stateFile, JSON.stringify(state, null, 2)); }
    catch (e) { if (log) log('企微项目同步状态写入失败：' + e.message); }
  }

  function getSettings() { return Object.assign({}, state.settings); }
  function setSettings(patch) {
    const p = patch || {};
    if (typeof p.auto === 'boolean') state.settings.auto = p.auto;
    if (['save', 'daily', 'weekly'].indexOf(p.mode) >= 0) state.settings.mode = p.mode;
    if (typeof p.time === 'string' && /^\d{1,2}:\d{2}$/.test(p.time)) state.settings.time = p.time;
    save();
    /* 刚打开「保存后自动同步」就先补推一次当前改动，不用等下一次保存 */
    if (state.settings.auto && state.settings.mode === 'save') onDataSaved(true);
    return getSettings();
  }
  /* 下一次定时检查时间：save 模式靠保存触发，没有固定时刻；daily 每天；weekly 每周日 */
  function nextRunAt() {
    const s = state.settings;
    if (!s.auto || s.mode === 'save') return new Date(0);
    const [h, m] = s.time.split(':').map(Number);
    const n = new Date();
    const due = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m, 0, 0);
    if (s.mode === 'daily') return n < due ? due : new Date(due.getTime() + 86400000);
    if (n < due && n.getDay() === 0) return due;
    const d = new Date(n); d.setDate(d.getDate() + 1);
    while (d.getDay() !== 0) { d.setDate(d.getDate() + 1); }
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0);
  }
  async function status() {
    const cfg = wecom.getTable(TABLE);
    let dbLinked = 0;
    try { dbLinked = Object.keys(linkIdsOf((await snapshotData()).projects)).length; }
    catch (e) { /* 数据库还没就绪就只看状态文件 */ }
    return { configured: cfg.configured, hasSchema: cfg.hasSchema,
      linkedCount: Math.max(dbLinked, Object.keys(state.recordIds).length),
      lastRun: state.lastRun || null, lastAuto: state.lastAuto || null,
      settings: getSettings(), nextRun: nextRunAt().getTime() || 0 };
  }

  async function snapshotData() {
    const SQL = await sqlEngine();
    const cur = store.read();
    const db = cur.bytes ? new SQL.Database(cur.bytes) : new SQL.Database();
    try { return extract(db); } finally { db.close(); }
  }

  function buildContext(data, schema, map) {
    const people = data.people || [];
    const plans = data.plans || [];
    const personName = id => { const p = people.find(x => x.id === id); return p ? (p.name || '') : ''; };
    /* 项目实施人员：项目档案里没有这个字段，从该项目的安排里汇总实施人员姓名（去重保序）。
       新数据用 staffIds，老数据只有 staff 文本（姓名以「、」分隔），两种都认。 */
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
    return { schema: schema, map: map || {}, personName: personName, staffNamesOf: staffNamesOf };
  }

  /* 组装推送计划：只有「新建 / 内容变了」的项目才进推送列表，没变的直接跳过。
   * opts.force = true 时忽略指纹，全部按更新推送（用于企微表被手动改脏后强制覆盖）。
   * data 可注入供单测。 */
  function planProjects(data, schema, opts) {
    const o = opts || {};
    const force = !!o.force;
    const WPP = require('../wecompush-project.js');
    const ctx = buildContext(data || {}, schema, o.map);
    /* 按「项目编号 → 项目名称」排好再提交：企微 add_records 只能把新行追加到表尾，
       提交顺序就是新行在表里的先后，全部相同则保持原顺序（稳定）。 */
    const projects = ((data && data.projects) || []).map((p, i) => ({ p: p, i: i })).sort(function (a, b) {
      const cmp = (x, y) => String(x).localeCompare(String(y), 'zh-Hans-CN', { numeric: true });
      const ca = String((a.p && a.p.code) || ''), cb = String((b.p && b.p.code) || '');
      if (ca !== cb) return cmp(ca, cb);
      const na = String((a.p && a.p.name) || ''), nb = String((b.p && b.p.name) || '');
      if (na !== nb) return cmp(na, nb);
      return a.i - b.i;
    }).map(x => x.p);
    const built = WPP.buildRecords(projects, ctx);
    const builtIds = built.projectIds || [];
    const rowIds = linkIdsOf(projects);
    const rowHashes = linkIdsOf(projects, 'wecomHash');
    const nameOf = Object.create(null);
    projects.forEach(p => { if (p && p.id) nameOf[p.id] = String(p.name || p.code || p.id); });
    const rid = pid => (pid && rowIds[pid]) || (pid && state.recordIds[pid]) || '';
    const hashInDb = pid => (pid && rowHashes[pid]) || (pid && state.hashes[pid]) || '';

    const records = [], projectIds = [], kinds = [], hashes = [], changed = [], same = [];
    built.records.forEach(function (rec, i) {
      const pid = builtIds[i];
      const h = hashOf(rec.values);
      const linked = !!rid(pid);
      /* 有关联 + 指纹没变 → 这次不用写；没有指纹（老数据/库写失败）按更新处理，宁可多写一次也不漏 */
      if (linked && !force && hashInDb(pid) === h) {
        same.push({ id: pid, name: nameOf[pid] || String(pid || '') });
        return;
      }
      const kind = linked ? 'update' : 'add';
      records.push(rec); projectIds.push(pid); kinds.push(kind); hashes.push(h);
      changed.push({ id: pid, name: nameOf[pid] || String(pid || ''), kind: kind });
    });

    return {
      total: projects.length,
      records: records,
      projectIds: projectIds,
      kinds: kinds,
      hashes: hashes,
      rowIds: rowIds,
      changed: changed,
      unchanged: same.length,
      unchangedNames: same.map(x => x.name),
      added: kinds.filter(k => k === 'add').length,
      updated: kinds.filter(k => k === 'update').length,
      skipped: built.skipped,
      mapped: built.mapped
    };
  }

  /* 预览：返回需要写入的项目记录与新建/更新分组，不推送 */
  async function preview(opts) {
    const cfg = wecom.getTable(TABLE);
    if (!cfg.configured || !cfg.hasSchema) throw new Error('还没配置「项目信息表」：请到数据管理 → 企业微信 → 项目信息表，填 Webhook 和示例 JSON');
    const o = opts || {};
    const data = o.data || await snapshotData();
    return planProjects(data, cfg.schema, { force: !!o.force, map: cfg.map || {} });
  }

  /* 分流写入：有关联的更新、没有的新增；新增后把 record_id 写回项目行，再存一份状态。
   * 无论新增还是更新，成功后都把这次写入内容的指纹记到行上（wecomHash），
   * 下次预览就能据此跳过没变的项目，只推真正改过的。 */
  async function dispatchPush(records, projectIds, rowIds) {
    if (!Array.isArray(records) || !records.length) throw new Error('没有要写入的项目记录');
    const ids = Array.isArray(projectIds) ? projectIds : [];
    const linked = rowIds || Object.create(null);
    const ridOf = pid => (pid && linked[pid]) || (pid && state.recordIds[pid]) || '';
    const addRecords = [], addIds = [], updates = [], updateIds = [];
    records.forEach(function (rec, i) {
      const pid = ids[i];
      const rid = ridOf(pid);
      if (rid) { updates.push({ record_id: rid, values: rec.values }); updateIds.push(pid); }
      else { addRecords.push(rec); addIds.push(pid); }
    });
    /* 本次成功写入的行 → 指纹（新增拿到 record_id 的、以及所有更新的） */
    const hashPairs = [];
    let added = 0, updated = 0, newIds = [];
    if (addRecords.length) {
      const out = await wecom.push(addRecords, TABLE);
      added = out.count || addRecords.length;
      newIds = out.ids || [];
      const pairs = addIds.map(function (pid, i) { return { id: pid, field: 'wecomRecordId', value: newIds[i] || '' }; })
        .filter(function (x) { return x.id && x.value; });
      if (pairs.length) {
        try { await patcher.patchRows('projects', pairs); }
        catch (e) { if (log) log('项目企微关联写入数据库失败，暂存状态文件：' + e.message); }
      }
      pairs.forEach(function (x) { state.recordIds[x.id] = x.value; });
      /* 只有真正拿到 record_id 的行才记指纹；没关联上的下次仍会新增 */
      addIds.forEach(function (pid, i) {
        if (pid && newIds[i]) hashPairs.push({ id: pid, field: 'wecomHash', value: hashOf(addRecords[i].values) });
      });
      if (log && addIds.some(function (pid, i) { return pid && !newIds[i]; })) {
        log('企微返回的项目 record_id 有缺失：提交 ' + addRecords.length + ' 条，拿到 ' +
          newIds.filter(Boolean).length + ' 个 ID，未关联的项目下次会再新增一行');
      }
    }
    if (updates.length) {
      const out = await wecom.update(updates, TABLE);
      updated = out.count || updates.length;
      updateIds.forEach(function (pid, i) {
        if (pid) hashPairs.push({ id: pid, field: 'wecomHash', value: hashOf(updates[i].values) });
      });
    }
    if (hashPairs.length) {
      /* 库写失败不影响本次推送结果：指纹存在状态文件里也能用，最坏是下次多更新一次 */
      hashPairs.forEach(function (x) { state.hashes[x.id] = x.value; });
      try { await patcher.patchRows('projects', hashPairs); }
      catch (e) { if (log) log('项目推送指纹写入数据库失败，暂存状态文件（下次不会重复新建行）：' + e.message); }
    }
    if (addRecords.length || updates.length) {
      state.lastRun = { at: Date.now(), added: added, updated: updated };
      save();
    }
    return { ok: true, count: added + updated, added: added, updated: updated, ids: newIds };
  }

  async function pushRecords(records, projectIds) {
    let rowIds = null;
    try { rowIds = linkIdsOf((await snapshotData()).projects); }
    catch (e) { if (log) log('读取项目的企微关联失败，改用状态文件：' + e.message); }
    return dispatchPush(records, projectIds, rowIds);
  }

  /* 清除标记：关联和指纹一起清，下次推送重新建行（用于企微表里删过行、想整表重建的场景） */
  async function clear() {
    state.recordIds = {}; state.hashes = {}; state.lastRun = null; save();
    try {
      const data = await snapshotData();
      const rows = [];
      (data.projects || []).forEach(p => {
        if (!p || !p.id) return;
        if (p.wecomRecordId) rows.push({ id: p.id, field: 'wecomRecordId', value: '' });
        if (p.wecomHash) rows.push({ id: p.id, field: 'wecomHash', value: '' });
      });
      if (rows.length) await patcher.patchRows('projects', rows);
    } catch (e) { if (log) log('清除项目数据库里的企微关联失败：' + e.message); }
    return { ok: true, linkedCount: 0 };
  }

  /* ---- 自动同步：只写「新建 / 内容变了」的项目，没变的跳过 ---- */
  const AUTO_GAP = 15000;
  let autoTimer = 0, autoRunning = false, autoPending = false, lastAutoAt = 0;

  async function runAuto(opts) {
    const cfg = wecom.getTable(TABLE);
    if (!cfg.configured || !cfg.hasSchema) return { ok: false, status: 'error', error: '项目信息表未配置' };
    if (autoRunning) { autoPending = true; return { ok: true, status: 'busy' }; }
    autoRunning = true;
    const result = { at: Date.now(), status: '', count: 0, detail: '' };
    try {
      /* data 可注入供单测；线上不传则从 SQLite 快照读 */
      const plan = await preview({ data: opts && opts.data });
      if (!plan.records || !plan.records.length) {
        result.status = 'skipped';
        result.detail = '没有改动，未写入';
      } else {
        const out = await dispatchPush(plan.records, plan.projectIds, plan.rowIds);
        result.status = 'ok';
        result.count = out.count;
        result.detail = '自动同步 ' + out.count + ' 条（新建 ' + out.added + ' / 更新 ' + out.updated + '）';
      }
    } catch (e) {
      result.status = 'error';
      result.detail = e.message;
    } finally {
      autoRunning = false;
      lastAutoAt = Date.now();
    }
    state.lastAuto = result;
    save();
    if (log && result.status !== 'skipped') log('企微项目自动同步：' + result.detail);
    if (autoPending) { autoPending = false; onDataSaved(true); }
    return { ok: result.status !== 'error', status: result.status, count: result.count,
      detail: result.detail, error: result.status === 'error' ? result.detail : '' };
  }
  /* 数据保存后调用（force 跳过节流，用于刚开启开关/手动立即同步） */
  function onDataSaved(force) {
    if (!state.settings.auto || state.settings.mode !== 'save') return;
    if (autoRunning) { autoPending = true; return; }
    if (autoTimer && !force) return;
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = 0; }
    const wait = force ? 0 : Math.max(0, AUTO_GAP - (Date.now() - lastAutoAt));
    autoTimer = setTimeout(function () {
      autoTimer = 0;
      runAuto().catch(function (e) { if (log) log('企微项目实时同步异常：' + e.message); });
    }, wait);
  }
  /* 定时调度：每天 / 每周日到点执行一次，每 60 秒检查（save 模式不靠这里） */
  let timer = 0, lastFireKey = '';
  function tick() {
    const s = state.settings;
    if (!s.auto || s.mode === 'save') return;
    const n = new Date();
    const [h, m] = s.time.split(':').map(Number);
    if (s.mode === 'weekly' && n.getDay() !== 0) return;
    if (n.getHours() !== h || n.getMinutes() < m) return;
    const key = n.getFullYear() + '-' + (n.getMonth() + 1) + '-' + n.getDate();
    if (lastFireKey === key) return;
    lastFireKey = key;
    runAuto().catch(e => { if (log) log('企微项目定时同步异常：' + e.message); });
  }
  function start() { if (!timer) timer = setInterval(tick, 60 * 1000); }
  function stop() {
    if (timer) { clearInterval(timer); timer = 0; }
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = 0; }
  }

  return { status, preview, pushRecords, clear, planProjects, hashOf,
    getSettings, setSettings, nextRunAt, onDataSaved, runAuto, start, stop, tick,
    state: () => state };
}

module.exports = { createProjectSync, hashOf };
