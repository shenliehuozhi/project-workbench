/* ============================================================
 * 本机数据库层 · SQLite（sql.js，编译到本地 vendor/，离线可用）
 *
 * 为什么是 SQLite：
 * 1. 存下来的就是标准 SQLite 文件（文件头 "SQLite format 3"），
 *    可以导出成 .sqlite 直接用 sqlite3 命令行 / DB Browser 打开。
 * 2. 浏览器不能静默写本地磁盘文件，所以文件字节存在 IndexedDB 里
 *    （一个键：db），页面启动时整体读进内存，改完再整体落盘。
 * 3. 每类实体一张真正的表，关键字段拆成独立列（date / project_id /
 *    status / batch_id …）并建索引，整行对象仍以 JSON 存在 data 列，
 *    既能用 SQL 查，也不用为了加字段改表结构。
 * 4. 写入先构建独立候选库，持久化成功才替换活动库；失败不会改变活动字节。
 * 5. HTTP 探测 / 读取失败必须停止启动；只有 file:// 或明确的 health 404 使用本地存储。
 * 6. inspectFile / encodeData 是同步纯候选操作；restoreFile 排队持久恢复并抛出失败。
 * ============================================================ */
const DB_SCHEMA_VERSION = 18;
const DB_FILE_NAME = 'project_workbench.sqlite';
const DB_FILE_DB = 'project_workbench_sqlite';   // 存文件字节的 IndexedDB
const DB_FILE_STORE = 'files';
const DB_FILE_KEY = 'db';
const DB_LEGACY_DB = 'project_workbench_db';     // 上一版（IndexedDB 行存储）

const DB = (function () {
  let SQL = null;
  let db = null;
  let opening = null;
  let activeBytes = null;        // 只在读取或确认持久化成功后替换
  let queue = Promise.resolve();
  let writeLock = null;          // 冲突 / 不确定提交后，只能重新加载页面解除

  const status = {
    engine: 'SQLite 3（sql.js 1.13）',
    mode: 'sqlite',              // sqlite | memory
    ready: false,
    local: null,                 // 服务端判定：true=本机打开，false=局域网同事打开，null=未知
    boot: 'seeded',              // seeded | restored | legacy | imported
    savedAt: 0,
    rows: 0,
    size: 0,
    tables: [],
    error: '',
    lastError: null,
    writeLocked: false,
    uncertain: false
  };

  /* ---------- 表结构：关键字段拆列，整行 JSON 存 data ---------- */
  const TABLES = {
    projects: { cols: ['name TEXT', 'code TEXT', 'client TEXT', 'manager_id TEXT', 'status TEXT'],
      pick: o => [o.name || '', o.code || '', (o.client && o.client.company) || '', o.managerId || '', o.status || ''] },
    plans: { cols: ['date TEXT', 'project_id TEXT', 'status TEXT', 'period TEXT', 'hours REAL', 'batch_id TEXT',
        'confirmed_at TEXT', 'slot TEXT', 'issue_ids TEXT'],
      pick: o => [o.date || '', o.projectId || '', o.status || '', o.period || 'allday',
        Number(o.hours) > 0 ? Number(o.hours) : 0, o.batchId || '',
        o.confirmedAt ? String(o.confirmedAt) : '',
        (o.date || '') + '@' + (o.period || 'allday'),
        (o.issueIds || []).join(',')] },
    logs: { cols: ['date TEXT', 'project_id TEXT', 'kind TEXT', 'status TEXT', 'owner_id TEXT', 'plan_ids TEXT'],
      pick: o => [o.date || '', o.projectId || '', o.kind || '', o.status || '', o.ownerId || '',
        (o.planIds || []).join(',')] },
    /* 时段工时：一个「日期 + 时段」一行，同段多条安排共用这份工时 */
    slots: { cols: ['date TEXT', 'period TEXT', 'hours REAL'],
      pick: o => [o.date || '', o.period || 'allday', Number(o.hours) > 0 ? Number(o.hours) : 0] },
    /* 设备以序列号 SN 为业务唯一键：sn 单独成列并建索引，方便按 SN 直接查、核对重复；
       软件版本 / 特征库版本 / 授权类型 / 服务等级也拆列，交付对账时可直接写 SQL 查 */
    assets: { cols: ['project_id TEXT', 'name TEXT', 'stage TEXT', 'stage_at TEXT', 'warranty_end TEXT',
        'sn TEXT', 'hash TEXT', 'license_n INTEGER', 'sw_version TEXT', 'sig_version TEXT',
        'lic_type TEXT', 'svc_level TEXT'],
      pick: o => [o.projectId || '', o.name || o.model || '', o.stage || '', o.stageAt || '',
        o.warrantyEnd || '', String(o.sn || '').trim(),
        String(o.hash || '').replace(/\s+/g, '').toUpperCase(),
        Array.isArray(o.licenses) ? o.licenses.length : 0,
        o.swVersion || '', o.sigVersion || '', o.licType || '', o.svcLevel || ''] },
    accounts: { cols: ['project_id TEXT', 'username TEXT'],
      pick: o => [o.projectId || '', o.username || ''] },
    people: { cols: ['name TEXT', 'dept TEXT', 'role TEXT'],
      pick: o => [o.name || '', o.dept || '', o.role || ''] },
    batches: { cols: ['month TEXT', 'manager_id TEXT', 'status TEXT', 'sent_at TEXT'],
      pick: o => [o.month || '', o.managerId || '', o.status || '', o.sentAt ? String(o.sentAt) : ''] },
    /* 派单申请复制记录：一个「月份 + 项目经理」一行，次数与最近一次时间单独成列，方便直接查发没发过 */
    copies: { cols: ['month TEXT', 'manager_key TEXT', 'count INTEGER', 'last_at TEXT'],
      pick: o => [o.month || '', o.key || '', Number(o.count) || 0, o.lastAt ? String(o.lastAt) : ''] },
    /* 关系变更日志：谁在什么时候把什么挂到了什么上，时间线直接查这张表 */
    events: { cols: ['at TEXT', 'kind TEXT', 'subject_type TEXT', 'subject_id TEXT', 'text TEXT'],
      pick: o => [o.at ? String(o.at) : '', o.kind || '', o.subjectType || '', o.subjectId || '', o.text || ''] },
    /* 通用附件：文件字节在独立 IndexedDB，这里只存清单与关联；
       project_id 取第一个项目关联，方便直接按项目查交付物 */
    attachments: { cols: ['name TEXT', 'kind TEXT', 'project_id TEXT', 'uploaded_at TEXT', 'link_n INTEGER'],
      pick: o => [o.name || '', o.kind || '',
        ((o.links || []).find(l => l && l.type === 'project') || {}).id || '',
        o.uploadedAt ? String(o.uploadedAt) : '',
        Array.isArray(o.links) ? o.links.length : 0] },
    /* 知识条目：从问题沉淀或手工编写，保留与项目 / 设备 / 问题的溯源关联。
       trash_at 是软删除时间戳：删除先进回收站 30 天，可还原；0 / 空表示正常。 */
    knowledge: { cols: ['title TEXT', 'category TEXT', 'project_id TEXT', 'asset_id TEXT', 'log_id TEXT',
        'updated_at TEXT', 'trash_at TEXT'],
      pick: o => [o.title || '', o.category || '', o.projectId || '', o.assetId || '', o.logId || '',
        o.updatedAt ? String(o.updatedAt) : '',
        Number(o.trashAt) > 0 ? String(o.trashAt) : ''] },
    /* 知识修订：每次实质修改前留一版快照，回滚时按 id 取回；每条知识最多 20 版 */
    krevisions: { cols: ['knowledge_id TEXT', 'at TEXT', 'title TEXT'],
      pick: o => [o.knowledgeId || '', o.at ? String(o.at) : '', o.title || ''] },
    /* 交付模板：工作安排行与检查清单整体存在 data 列，列表页只需要名称 / 分类 / 更新时间 */
    templates: { cols: ['name TEXT', 'category TEXT', 'updated_at TEXT'],
      pick: o => [o.name || '', o.category || '', o.updatedAt ? String(o.updatedAt) : ''] },
    /* 常用资源：链接 / 图片 / 文本收藏。group 是 SQL 关键字，列名退成 grp；
       列表页只按类型 / 分组 / 置顶 / 最近使用筛排，正文与图片引用留在 data 列 */
    resources: { cols: ['kind TEXT', 'title TEXT', 'grp TEXT', 'pinned INTEGER', 'url TEXT',
        'updated_at TEXT', 'last_used_at TEXT'],
      pick: o => [o.kind || 'link', o.title || '', o.group || '', o.pinned ? 1 : 0, o.url || '',
        o.updatedAt ? String(o.updatedAt) : '', Number(o.lastUsedAt) > 0 ? String(o.lastUsedAt) : ''] },
    /* 外部支持单：打原厂 400 报修 / 巡检 / 变更支持，凭厂商工单号与对接人跟进 */
    tickets: { cols: ['vendor TEXT', 'case_no TEXT', 'project_id TEXT', 'asset_id TEXT',
        'type TEXT', 'status TEXT', 'log_id TEXT', 'contact TEXT',
        'opened_at TEXT', 'closed_at TEXT'],
      pick: o => [o.vendor || '', o.no || '', o.projectId || '', o.assetId || '',
        o.type || '', o.status || '', o.logId || '', o.contact || '',
        o.openedAt ? String(o.openedAt) : '', o.closedAt ? String(o.closedAt) : ''] },
    /* 报销跟踪：只记自己的费用，跟踪到到账结束。状态/单号/日期拆列便于查。 */
    expenses: { cols: ['date TEXT', 'project_id TEXT', 'category TEXT', 'status TEXT',
        'amount REAL', 'report_no TEXT', 'paid_amount REAL'],
      pick: o => [o.date || '', o.projectId || '', o.category || '', o.status || '',
        Number(o.amount) > 0 ? Number(o.amount) : 0, o.reportNo || '',
        Number(o.paidAmount) > 0 ? Number(o.paidAmount) : 0] },
    /* 工作总结：一周一份，按周一起始日定位；正文四段存 data 列，列表/统计只取周与更新时间 */
    workreports: { cols: ['week_start TEXT', 'week_end TEXT', 'title TEXT', 'updated_at TEXT'],
      pick: o => [o.weekStart || '', o.weekEnd || '', o.title || '',
        o.updatedAt ? String(o.updatedAt) : ''] }
  };
  const TABLE_NAMES = Object.keys(TABLES);
  const INDEXES = [
    'CREATE INDEX IF NOT EXISTS idx_plans_date ON plans(date)',
    'CREATE INDEX IF NOT EXISTS idx_plans_project ON plans(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_plans_batch ON plans(batch_id)',
    'CREATE INDEX IF NOT EXISTS idx_plans_status ON plans(status)',
    'CREATE INDEX IF NOT EXISTS idx_plans_confirmed ON plans(confirmed_at)',
    'CREATE INDEX IF NOT EXISTS idx_plans_slot ON plans(slot)',
    'CREATE INDEX IF NOT EXISTS idx_logs_date ON logs(date)',
    'CREATE INDEX IF NOT EXISTS idx_logs_status ON logs(status)',
    'CREATE INDEX IF NOT EXISTS idx_batches_month ON batches(month, manager_id)',
    'CREATE INDEX IF NOT EXISTS idx_copies_month ON copies(month, manager_key)',
    'CREATE INDEX IF NOT EXISTS idx_slots_date ON slots(date)',
    'CREATE INDEX IF NOT EXISTS idx_events_at ON events(at)',
    'CREATE INDEX IF NOT EXISTS idx_events_subject ON events(subject_type, subject_id)',
    'CREATE INDEX IF NOT EXISTS idx_attachments_project ON attachments(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_attachments_kind ON attachments(kind)',
    'CREATE INDEX IF NOT EXISTS idx_attachments_uploaded ON attachments(uploaded_at)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge(category)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_project ON knowledge(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_knowledge_trash ON knowledge(trash_at)',
    'CREATE INDEX IF NOT EXISTS idx_krevisions_kn ON krevisions(knowledge_id, at)',
    'CREATE INDEX IF NOT EXISTS idx_templates_category ON templates(category)',
    'CREATE INDEX IF NOT EXISTS idx_resources_kind ON resources(kind)',
    'CREATE INDEX IF NOT EXISTS idx_resources_grp ON resources(grp)',
    'CREATE INDEX IF NOT EXISTS idx_tickets_project ON tickets(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status)',
    'CREATE INDEX IF NOT EXISTS idx_tickets_opened ON tickets(opened_at)',
    'CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date)',
    'CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(status)',
    'CREATE INDEX IF NOT EXISTS idx_expenses_project ON expenses(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_workreports_week ON workreports(week_start)',
    /* 只建普通索引：唯一性由上层校验（老库里可能已经有重复 SN，硬加 UNIQUE 会让整库打不开） */
    'CREATE INDEX IF NOT EXISTS idx_assets_sn ON assets(sn)',
    'CREATE INDEX IF NOT EXISTS idx_assets_hash ON assets(hash)',
    'CREATE INDEX IF NOT EXISTS idx_assets_stage ON assets(stage)'
  ];

  function ddl(name) {
    const t = TABLES[name];
    return 'CREATE TABLE IF NOT EXISTS ' + name + ' (id TEXT PRIMARY KEY, ' + t.cols.join(', ') + ', data TEXT NOT NULL)';
  }
  function createSchema(target) {
    TABLE_NAMES.forEach(n => target.run(ddl(n)));
    target.run('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
    INDEXES.forEach(sql => target.run(sql));
    target.run('PRAGMA user_version = ' + DB_SCHEMA_VERSION);
  }

  /* ---------- 存储后端：server（HTTP）还是 local（IndexedDB） ----------
   * 页面从 Web 服务打开时，数据落在服务端的 data/workbench.sqlite；
   * 直接用 file:// 打开（没有服务）时，退回原来的 IndexedDB，功能完全一样。
   * 上层只认 load/save/query，不需要知道数据到底存在哪。 */
  let MODE = typeof location !== 'undefined' && location.protocol === 'file:' ? 'local' : 'server';
  let SERVER_VERSION = 0;          // 只推进已确认读取 / 写入的版本，绝不接受冲突响应的版本
  let probeTask = null;

  /* 失败只写 status，不发事件：调用方按返回值处理，避免失败路径产生「成功事件」歧义。 */
  function rememberError(error) {
    status.error = error.message || String(error);
    status.lastError = error;
    status.uncertain = !!(error.uncertain || (writeLock && writeLock.uncertain));
    return error;
  }
  function lockWrites(error) {
    writeLock = error;
    status.writeLocked = true;
    return rememberError(error);
  }
  function emit(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* 无 DOM */ }
  }
  function versionNumber(value) {
    if (!/^(0|[1-9]\d*)$/.test(String(value)) || !Number.isSafeInteger(Number(value)))
      throw new Error('服务端缺少有效的 X-DB-Version / version');
    return Number(value);
  }

  /* 超时覆盖响应体读取；写请求超时同样必须先核对，不能盲目重试。 */
  async function http(url, options, consume, timeout) {
    if (typeof fetch !== 'function') throw new Error('HTTP 环境无法使用 fetch');
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (ctl) ctl.abort();
        reject(new Error('HTTP 请求超时'));
      }, timeout || 15000);
    });
    try {
      return await Promise.race([
        Promise.resolve().then(() => fetch(url, Object.assign({ cache: 'no-store', credentials: 'same-origin' },
          options, ctl ? { signal: ctl.signal } : {}))).then(consume), deadline
      ]);
    } finally { clearTimeout(timer); }
  }

  function probeServer() {
    if (probeTask) return probeTask;
    probeTask = (async () => {
      if (typeof location !== 'undefined' && location.protocol === 'file:') { MODE = 'local'; return false; }
      MODE = 'server';
      return http('/api/health', {}, async r => {
        if (r.redirected) throw new Error('服务探测被重定向，请确认登录状态');
        if (r.status === 404) { MODE = 'local'; return false; } // 明确的静态测试服务器
        if (!r.ok) throw new Error('服务探测失败：HTTP ' + r.status);
        const j = await r.json();
        if (!j || j.app !== 'project-workbench') throw new Error('服务探测返回了未知应用');
        status.local = j.local !== false;
        return true;
      }, 1500);
    })().catch(e => { status.mode = 'server'; throw rememberError(e); });
    return probeTask;
  }

  /* 核对写入也走这里，但读取本身不能推进当前期望版本。 */
  function readServerSnapshot() {
    return http('/api/db', {}, async r => {
      if (r.redirected) throw new Error('数据库读取被重定向，请重新登录');
      if (r.status === 404) return { bytes: null, version: 0 };
      if (!r.ok) throw new Error('读取服务端数据失败：HTTP ' + r.status);
      const version = versionNumber(r.headers.get('X-DB-Version'));
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (!bytes.length) throw new Error('服务端返回了空数据库文件');
      return { bytes: bytes, version: version };
    });
  }

  async function writeServerBytes(bytes, rows) {
    if (writeLock) throw writeLock;
    const expected = SERVER_VERSION;
    let response;
    try {
      response = await http('/api/db', {
        method: 'PUT', body: bytes,
        headers: { 'Content-Type': 'application/octet-stream', 'X-DB-Version': String(expected),
          'X-WB-Protocol': '2', 'X-DB-Rows': String(rows) }
      }, async r => {
        if (r.redirected) throw new Error('写入响应被重定向');
        if (!r.ok) return { status: r.status, version: r.headers.get('X-DB-Version') };
        const j = await r.json();
        const version = versionNumber(j && j.version);
        if (!j || j.ok === false || version <= expected) throw new Error('写入响应缺少有效的新版本');
        return { version: version };
      });
    } catch (cause) {
      /* 响应丢失可能已提交：只做一次 GET，字节完全一致才承认成功。 */
      try {
        const actual = await readServerSnapshot();
        if (actual.bytes && actual.version > expected && actual.bytes.length === bytes.length &&
            actual.bytes.every((b, i) => b === bytes[i])) {
          SERVER_VERSION = actual.version;
          return true;
        }
      } catch (e) { /* 不能核对时保留旧活动库与旧期望版本 */ }
      const error = new Error('保存提交结果不确定，请刷新页面核对，勿重复保存或恢复：' + cause.message);
      error.uncertain = true;
      throw lockWrites(error);
    }
    if (response.status === 401) {
      /* 会话过期 / 被踢下线：这是登录态问题，不是数据冲突，绝不锁写队列——
         用户重新登录回来还要接着保存。发事件让界面暂存未落盘的改动并引导登录。 */
      const error = new Error('登录已过期，请重新登录后再保存');
      error.auth = true;
      emit('db:unauth', { status: 401 });
      throw error;
    }
    if (response.status === 409) {
      const error = new Error('数据已被别人改过，请刷新页面后再修改（服务端版本 ' + response.version + '）');
      error.conflict = true;
      lockWrites(error);
      emit('db:conflict', { version: response.version });
      throw error;
    }
    if (response.status) throw new Error('保存失败：HTTP ' + response.status);
    SERVER_VERSION = response.version;
    return true;
  }

  /* ---------- IndexedDB：只用来存 SQLite 文件字节 ---------- */
  function hasIDB() {
    try { return typeof indexedDB !== 'undefined' && indexedDB !== null; } catch (e) { return false; }
  }
  function fileDb() {
    if (!hasIDB()) return Promise.resolve(null);
    return new Promise(resolve => {
      let done = false;
      let req;
      const finish = v => {
        if (!done) { done = true; clearTimeout(timer); resolve(v); }
        else if (v) v.close();
      };
      // open 被阻塞时报告失败，不能把不可读的旧库当成首次使用
      const timer = setTimeout(() => finish(null), 2500);
      try { req = indexedDB.open(DB_FILE_DB, 1); } catch (e) { return finish(null); }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(DB_FILE_STORE)) d.createObjectStore(DB_FILE_STORE);
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    });
  }
  async function readFileBytes() {
    if (MODE === 'server') return readServerSnapshot();
    const idb = await fileDb();
    if (!idb) {
      if (hasIDB()) throw new Error('无法打开本地数据库，已停止初始化以保护原数据');
      return { bytes: null };
    }
    return new Promise((resolve, reject) => {
      let bytes = null;
      try {
        const tx = idb.transaction(DB_FILE_STORE, 'readonly');
        const req = tx.objectStore(DB_FILE_STORE).get(DB_FILE_KEY);
        req.onsuccess = () => { bytes = req.result == null ? null : new Uint8Array(req.result); };
        tx.oncomplete = () => { idb.close(); resolve({ bytes: bytes }); };
        tx.onerror = tx.onabort = () => { idb.close(); reject(new Error('读取本地数据库失败')); };
      } catch (e) { idb.close(); reject(e); }
    });
  }
  async function writeFileBytes(bytes, rows) {
    if (MODE === 'server') return writeServerBytes(bytes, rows);
    const idb = await fileDb();
    if (!idb) throw new Error('无法持久保存：浏览器 IndexedDB 不可用');
    return new Promise((resolve, reject) => {
      try {
        const tx = idb.transaction(DB_FILE_STORE, 'readwrite');
        tx.objectStore(DB_FILE_STORE).put(bytes, DB_FILE_KEY);
        tx.oncomplete = () => { idb.close(); resolve(true); };
        tx.onerror = tx.onabort = () => { idb.close(); reject(new Error('本地数据库写入失败')); };
      } catch (e) { idb.close(); reject(e); }
    });
  }

  /* ---------- 旧版 IndexedDB（行存储）数据读取，仅用于迁移 ---------- */
  function readLegacyIdb() {
    if (!hasIDB()) return Promise.resolve(null);
    return new Promise(resolve => {
      let req;
      try { req = indexedDB.open(DB_LEGACY_DB); } catch (e) { return resolve(null); }
      req.onupgradeneeded = () => { /* 不存在就当成没有旧数据 */ };
      req.onsuccess = () => {
        const old = req.result;
        const names = ['projects', 'plans', 'logs', 'assets', 'accounts', 'people'].filter(n => old.objectStoreNames.contains(n));
        if (!names.length) { old.close(); return resolve(null); }
        const out = {};
        let left = names.length;
        let touched = false;
        names.forEach(n => {
          try {
            const r = old.transaction(n, 'readonly').objectStore(n).getAll();
            r.onsuccess = () => {
              out[n] = r.result || [];
              if (out[n].length) touched = true;
              if (--left === 0) { old.close(); resolve(touched ? out : null); }
            };
            r.onerror = () => { if (--left === 0) { old.close(); resolve(touched ? out : null); } };
          } catch (e) { if (--left === 0) { old.close(); resolve(touched ? out : null); } }
        });
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  }

  /* ---------- 独立候选库与严格校验（不接触活动库） ---------- */
  const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
  const object = o => !!o && typeof o === 'object' && !Array.isArray(o);
  function resultRows(target, sql) {
    const result = target.exec(sql);
    return result.length ? result[0].values : [];
  }
  function readMeta(target) {
    const meta = Object.create(null);
    resultRows(target, 'SELECT key, value FROM meta').forEach(([key, value]) => {
      if (typeof key !== 'string' || !key || typeof value !== 'string' || own(meta, key))
        throw new Error('meta 含无效或重复的键值');
      meta[key] = value;
    });
    return meta;
  }
  function validateVault(vault) {
    if (!object(vault) || vault.enabled !== true || typeof vault.salt !== 'string' ||
        !/^[A-Za-z0-9_-]+$/.test(vault.salt) || !Number.isSafeInteger(vault.iter) || vault.iter <= 0 ||
        typeof vault.check !== 'string' || !/^enc:v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/.test(vault.check))
      throw new Error('credVault / cred_vault 加密配置损坏，不能丢弃后继续恢复');
  }
  function validateMeta(meta) {
    if (!object(meta)) throw new Error('meta 必须是键值对象');
    Object.keys(meta).forEach(key => {
      if (!key || typeof meta[key] !== 'string') throw new Error('meta 键值必须是文本');
    });
    ['schema_version', 'demo_version', 'saved_at'].forEach(key => {
      if (own(meta, key) && (!/^(0|[1-9]\d*)$/.test(meta[key]) || !Number.isSafeInteger(Number(meta[key]))))
        throw new Error('meta.' + key + ' 无效');
    });
    if (Number(meta.schema_version) > DB_SCHEMA_VERSION) throw new Error('数据库版本较新，请升级工作台');
    ['initialized', 'templates_seeded'].forEach(key => {
      if (own(meta, key) && !/^[01]$/.test(meta[key])) throw new Error('meta.' + key + ' 无效');
    });
    let vault = null;
    if (own(meta, 'cred_vault')) {
      try { vault = JSON.parse(meta.cred_vault); } catch (e) { throw new Error('meta.cred_vault JSON 损坏'); }
      validateVault(vault);
    }
    return vault;
  }
  function validateRow(row, table) {
    if (!object(row) || !own(row, 'id') ||
        !(typeof row.id === 'string' || (typeof row.id === 'number' && Number.isFinite(row.id))) ||
        String(row.id).trim() === '') throw new Error(table + ' 含无效的 JSON 对象 / id');
  }
  function inspectDatabase(target) {
    const integrity = resultRows(target, 'PRAGMA integrity_check');
    if (integrity.length !== 1 || integrity[0][0] !== 'ok') throw new Error('SQLite integrity_check 失败');
    const version = resultRows(target, 'PRAGMA user_version')[0][0];
    if (version < 0 || version > DB_SCHEMA_VERSION) throw new Error('不支持的 SQLite schema 版本');
    const schema = Object.create(null);
    resultRows(target, 'SELECT name, type, sql FROM sqlite_master').forEach(([name, type, sql]) => {
      if (type === 'trigger') throw new Error('工作台备份不允许触发器');
      schema[name] = { type: type, sql: sql || '' };
    });
    function columns(name, primary, value) {
      if (!schema[name] || schema[name].type !== 'table' || /\bVIRTUAL\s+TABLE\b/i.test(schema[name].sql))
        throw new Error('缺少或无效的业务表：' + name);
      const cols = resultRows(target, 'PRAGMA table_info(' + name + ')');
      const pk = cols.filter(c => c[5]);
      const key = cols.find(c => c[1] === primary), data = cols.find(c => c[1] === value);
      if (!key || !data || pk.length !== 1 || pk[0] !== key ||
          String(key[2]).toUpperCase() !== 'TEXT' || String(data[2]).toUpperCase() !== 'TEXT' ||
          (value === 'data' && !data[3])) throw new Error(name + ' 表结构无效');
      return cols;
    }
    columns('meta', 'key', 'value');
    const meta = readMeta(target), vault = validateMeta(meta);
    if (own(meta, 'schema_version') && Number(meta.schema_version) !== version)
      throw new Error('meta.schema_version 与 SQLite user_version 不一致');
    const out = { meta: meta, demoVersion: Number(meta.demo_version || 1),
      templatesSeeded: meta.templates_seeded === '1', credVault: vault };
    /* 早期文件至少包含这六张原始业务表；新版本必须包含全部表和投影列。 */
    const core = ['projects', 'plans', 'logs', 'assets', 'accounts', 'people'];
    TABLE_NAMES.forEach(name => {
      out[name] = [];
      if (!schema[name] && version < DB_SCHEMA_VERSION && !core.includes(name)) return;
      const cols = columns(name, 'id', 'data');
      TABLES[name].cols.forEach(def => {
        const [field, type] = def.split(' '), col = cols.find(c => c[1] === field);
        if ((!col && version === DB_SCHEMA_VERSION) || (col && String(col[2]).toUpperCase() !== type))
          throw new Error(name + '.' + field + ' 列结构无效');
      });
      resultRows(target, 'SELECT id, data FROM ' + name + ' ORDER BY rowid').forEach(([id, json]) => {
        let row;
        try {
          if (typeof json !== 'string') throw new Error('非文本');
          row = JSON.parse(json);
        } catch (e) { throw new Error(name + ' 含损坏的 JSON 行'); }
        validateRow(row, name);
        if (typeof id !== 'string' || String(row.id) !== id) throw new Error(name + ' 的主键与 JSON id 不一致');
        out[name].push(row);
      });
    });
    return out;
  }
  function copyBytes(bytes) {
    if (!(bytes instanceof Uint8Array) && Object.prototype.toString.call(bytes) !== '[object Uint8Array]')
      throw new Error('需要 Uint8Array 数据库文件');
    return new Uint8Array(bytes);
  }
  function checkedDatabase(bytes) {
    if (!SQL) throw new Error('SQLite 引擎未初始化，请先调用 DB.load()');
    const header = 'SQLite format 3\0';
    if (bytes.length < 100 || !Array.from(header).every((c, i) => bytes[i] === c.charCodeAt(0)))
      throw new Error('不是完整的 SQLite 数据库文件');
    const next = new SQL.Database(bytes);
    try { return { db: next, data: inspectDatabase(next) }; }
    catch (e) { next.close(); throw e; }
  }
  function inspectFile(bytes) {
    const candidate = checkedDatabase(copyBytes(bytes));
    try { return candidate.data; } finally { candidate.db.close(); }
  }
  function snapshotData(data) {
    if (!object(data)) throw new Error('数据库数据必须是对象');
    return JSON.parse(JSON.stringify(data));
  }
  function encodeCandidate(data, baseMeta, savedAt) {
    if (!SQL) throw new Error('SQLite 引擎未初始化，请先调用 DB.load()');
    if (own(data, 'meta')) validateMeta(data.meta);
    const meta = Object.assign(Object.create(null), baseMeta || {}, data.meta || {});
    if (own(data, 'demoVersion')) meta.demo_version = String(data.demoVersion);
    if (!own(meta, 'demo_version')) meta.demo_version = '1';
    if (own(data, 'templatesSeeded')) {
      if (typeof data.templatesSeeded !== 'boolean') throw new Error('templatesSeeded 必须是布尔值');
      meta.templates_seeded = data.templatesSeeded ? '1' : '0';
    }
    if (!own(meta, 'templates_seeded')) meta.templates_seeded = '0';
    meta.schema_version = String(DB_SCHEMA_VERSION);
    if (savedAt != null || !own(meta, 'saved_at')) meta.saved_at = String(savedAt == null ? Date.now() : savedAt);
    if (savedAt != null || !own(meta, 'initialized')) meta.initialized = '1';
    if (own(data, 'credVault')) {
      if (data.credVault === null) delete meta.cred_vault; // 显式 null 才删除，不因字段缺失丢失加密配置
      else { validateVault(data.credVault); meta.cred_vault = JSON.stringify(data.credVault); }
    }
    validateMeta(meta);
    const candidate = new SQL.Database();
    try {
      createSchema(candidate);
      candidate.run('BEGIN');
      TABLE_NAMES.forEach(name => {
        const rows = own(data, name) ? data[name] : [];
        if (!Array.isArray(rows)) throw new Error(name + ' 必须是数组');
        const t = TABLES[name], ids = new Set();
        const cols = ['id'].concat(t.cols.map(c => c.split(' ')[0]), ['data']);
        const stmt = candidate.prepare('INSERT INTO ' + name + ' (' + cols.join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')');
        try {
          rows.forEach(row => {
            validateRow(row, name);
            const id = String(row.id);
            if (ids.has(id)) throw new Error(name + ' 含重复 id：' + id);
            ids.add(id);
            stmt.run([id].concat(t.pick(row), [JSON.stringify(row)]));
          });
        } finally { stmt.free(); }
      });
      Object.keys(meta).forEach(key => candidate.run('INSERT INTO meta (key, value) VALUES (?, ?)', [key, meta[key]]));
      candidate.run('COMMIT');
      return candidate.export();
    } finally { candidate.close(); }
  }
  /* 返回 data.meta 原始文本键值，未知元信息和凭据密文均原样往返。 */
  function encodeData(data) { return encodeCandidate(snapshotData(data)); }

  function summary(data, bytes) {
    const tables = TABLE_NAMES.map(name => [name, data[name].length]);
    return { rows: tables.reduce((n, entry) => n + entry[1], 0), tables: tables,
      size: bytes.length, savedAt: Number(data.meta.saved_at || 0) };
  }
  function install(next, bytes, info) {
    const old = db;
    db = next;
    activeBytes = bytes;
    Object.assign(status, info);
    if (old) { try { old.close(); } catch (e) { /* 新库已确认持久化 */ } }
  }

  /* ---------- 打开数据库：失败抛错，绝不能用 null 伪装成首次使用 ---------- */
  function open() {
    if (db) return Promise.resolve(db);
    if (opening) return opening;
    opening = (async () => {
      await probeServer();
      status.mode = MODE === 'server' ? 'server' : (hasIDB() ? 'sqlite' : 'memory');
      if (typeof initSqlJs !== 'function') throw new Error('SQLite 引擎未加载（vendor/sql-asm.js 缺失）');
      SQL = await initSqlJs();
      const stored = await readFileBytes();
      let bytes = stored.bytes;
      if (bytes === null) {
        const empty = new SQL.Database();
        try { createSchema(empty); bytes = empty.export(); } finally { empty.close(); }
      }
      const candidate = checkedDatabase(bytes);
      install(candidate.db, bytes, summary(candidate.data, bytes));
      if (MODE === 'server') SERVER_VERSION = stored.version;
      status.boot = stored.bytes === null ? 'seeded' : 'restored';
      status.ready = true;
      if (status.mode === 'memory') status.error = '浏览器未启用 IndexedDB，无法持久保存';
      return db;
    })().catch(e => { status.ready = false; throw rememberError(e); });
    return opening;
  }
  /* null 只代表可确认的全新空库；读取 / 校验失败会 reject。 */
  function load() {
    return open().then(target => {
      const data = inspectDatabase(target);
      return status.boot === 'seeded' && !status.rows && data.meta.initialized !== '1' ? null : data;
    }).catch(e => { throw rememberError(e); });
  }

  async function commitBytes(bytes, boot) {
    if (writeLock) throw writeLock;
    const candidate = checkedDatabase(bytes);
    let installed = false;
    try {
      const info = summary(candidate.data, bytes);
      await writeFileBytes(bytes, info.rows);
      install(candidate.db, bytes, info);
      installed = true;
      if (boot) status.boot = boot;
      status.error = ''; status.lastError = null; status.uncertain = false;
      emit('db:saved', { rows: status.rows, size: status.size });
      return true;
    } finally { if (!installed) candidate.db.close(); }
  }
  /* 拒绝的恢复不能毒化队列；flush 仍能报告最后一次操作失败。 */
  function enqueue(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => false);
    return result;
  }
  function save(data) {
    let snapshot, invalid;
    try { snapshot = snapshotData(data); } catch (e) { invalid = e; }
    return enqueue(async () => {
      try {
        if (invalid) throw invalid;
        await open();
        if (writeLock) throw writeLock;
        const bytes = encodeCandidate(snapshot, readMeta(db), Date.now());
        return await commitBytes(bytes);
      } catch (e) { rememberError(e); return false; }
    });
  }
  /* 清空也是候选写入，失败保留所有原业务行和元信息。 */
  function clear(data) { return save(data || { demoVersion: 1 }); }
  function exportFile() { return activeBytes ? new Uint8Array(activeBytes) : null; }

  function restoreFile(bytes) {
    let snapshot, invalid;
    try { snapshot = copyBytes(bytes); } catch (e) { invalid = e; }
    return enqueue(async () => {
      try {
        if (invalid) throw invalid;
        await open();
        return await commitBytes(snapshot, 'imported');
      } catch (e) { throw rememberError(e); }
    });
  }
  /* 保留旧异步导入接口，但不再允许未落盘的活动库替换。 */
  function importFile(bytes) { return restoreFile(bytes); }
  function flush() { return queue; }

  /* 重读后端已持久化的最新数据，是冲突 / 不确定锁定的唯一解除入口。
     排在写入队列之后，避免与未完成的提交交错；失败保留活动库与锁定状态。 */
  function reload() {
    return enqueue(async () => {
      try {
        await open();
        const stored = await readFileBytes();
        if (stored.bytes === null) throw new Error('没有已持久化的数据库可重载');
        const candidate = checkedDatabase(stored.bytes);
        install(candidate.db, stored.bytes, summary(candidate.data, stored.bytes));
        if (MODE === 'server') SERVER_VERSION = stored.version;
        writeLock = null;
        status.writeLocked = false;
        status.error = ''; status.lastError = null; status.uncertain = false;
        status.boot = 'restored';
        return inspectDatabase(db);
      } catch (e) { throw rememberError(e); }
    });
  }

  /* 查询在活动字节的副本上执行，WITH / PRAGMA / 多语句不能绕过持久化修改活动库。 */
  function query(sql) {
    if (!db) throw new Error('数据库未就绪');
    const text = String(sql || '').trim();
    if (!/^(select|with|pragma|explain)\b/i.test(text)) throw new Error('只允许 SELECT / WITH / PRAGMA 查询');
    const reader = new SQL.Database(activeBytes);
    try {
      reader.run('PRAGMA query_only = ON');
      const res = reader.exec(text);
      return res.length ? { columns: res[0].columns, values: res[0].values } : { columns: [], values: [] };
    } finally { reader.close(); }
  }

  return {
    load: load, save: save, clear: clear, flush: flush, legacy: readLegacyIdb, reload: reload,
    exportFile: exportFile, importFile: importFile, query: query,
    inspectFile: inspectFile, encodeData: encodeData, restoreFile: restoreFile,
    status: status, fileName: DB_FILE_NAME,
    name: DB_FILE_NAME, tables: TABLE_NAMES.slice(),
    probe: probeServer, mode: () => MODE, serverVersion: () => SERVER_VERSION,
    isLocal: () => status.local !== false, lanMode: () => status.local === false
  };
})();
