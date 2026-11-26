/* ============================================================================
 * server/wecom.js —— 企业微信智能表格 Webhook 通道
 *
 * 背景：
 *   企业内部建「自建应用」要管理员审批，门槛高。智能表格工作表的「接收外部数据」
 *   只需要一个 Webhook 地址，POST JSON 就能写记录，用户自己就能开。
 *
 * 为什么放在服务端：
 *   Webhook 地址里那段 key 等于这张表的写入密钥。放进前端代码 = 谁打开页面都能看见。
 *   所以前端只传「要写什么记录」，浏览器永远不知道 key；地址存在 data/wecom.json。
 *
 * 安全要点：
 *   · URL 只认 qyapi.weixin.qq.com 的 /cgi-bin/wedoc/smartsheet/webhook，
 *     否则这就是一个任何人都能用的外网转发代理（SSRF）。
 *   · 配置回显一律掩码，完整 key 不下发到浏览器。
 *   · 写入 .tmp + rename，避免半截文件被读到。
 *   · 全程只用 Node 内置模块，保持零依赖。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');

const HOST = 'qyapi.weixin.qq.com';
const PATH = '/cgi-bin/wedoc/smartsheet/webhook';
/* 群机器人（主动提醒）：与智能表格同一域名，但路径不同，且 key 形如 xxxxxxxx-xxxx-...。
 * 智能表格 Webhook 只能写行，做不到把消息主动推给人；群机器人可以发 text/markdown 并 @手机号。 */
const BOT_PATH = '/cgi-bin/webhook/send';
const MAX_SCHEMA = 200 * 1024;

function validateUrl(raw) {
  const u = String(raw == null ? '' : raw).trim();
  if (!u) throw new Error('Webhook 地址不能为空');
  let p;
  try { p = new URL(u); } catch (e) { throw new Error('Webhook 地址格式不对'); }
  if (p.protocol !== 'https:') throw new Error('Webhook 必须用 https');
  if (p.hostname.toLowerCase() !== HOST) throw new Error('只接受企业微信官方地址 ' + HOST);
  if (p.pathname !== PATH) throw new Error('Webhook 路径必须是 ' + PATH);
  const key = p.searchParams.get('key');
  if (!key || key.length < 16) throw new Error('Webhook 缺少有效的 key');
  return u;
}

function maskUrl(u) {
  const key = String(u || '').match(/[?&]key=([^&]+)/);
  if (!key) return '';
  const k = key[1];
  const head = k.slice(0, 4), tail = k.slice(-4);
  let path = PATH;
  try { const p = new URL(u); if (p.pathname.indexOf('/webhook/send') >= 0) path = BOT_PATH; } catch (e) { /* 保留默认 */ }
  return 'https://' + HOST + path + '?key=' + head + '…' + tail;
}

/* 群机器人地址校验：同域名 + 固定 /cgi-bin/webhook/send 路径 + 有效 key。
 * 智能表格的 key 通常 ≥16 位十六进制，群机器人是带连字符的 UUID，两者都收。 */
function validateBotUrl(raw) {
  const u = String(raw == null ? '' : raw).trim();
  if (!u) throw new Error('群机器人 Webhook 地址不能为空');
  let p;
  try { p = new URL(u); } catch (e) { throw new Error('群机器人地址格式不对'); }
  if (p.protocol !== 'https:') throw new Error('Webhook 必须用 https');
  if (p.hostname.toLowerCase() !== HOST) throw new Error('只接受企业微信官方地址 ' + HOST);
  if (p.pathname !== BOT_PATH) throw new Error('群机器人 Webhook 路径必须是 ' + BOT_PATH);
  const key = p.searchParams.get('key');
  if (!key || key.length < 16) throw new Error('群机器人 Webhook 缺少有效的 key');
  return u;
}

/* 解析「姓名 → 企微账号」多行文本：每行「张三=zhangsan」或「张三,zhangsan」或「张三 zhangsan」 */
function parseUserMapText(text) {
  const out = {};
  String(text || '').split(/\r?\n/).forEach(line => {
    const s = line.trim();
    if (!s || s.charAt(0) === '#') return;
    const m = s.split(/[=,，\t]|\s{2,}|\s+(?=[A-Za-z0-9_.@-]+$)/);
    if (m.length < 2) return;
    const name = m[0].trim(), uid = m[m.length - 1].trim();
    if (name && uid) out[name] = uid;
  });
  return out;
}

function postJson(url, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body), 'utf8');
    const req = https.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length },
      timeout: timeoutMs || 15000
    }, res => {
      const parts = [];
      let size = 0;
      res.on('data', c => {
        size += c.length;
        if (size > 1024 * 1024) { req.destroy(new Error('企微响应过大')); return; }
        parts.push(c);
      });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(parts).toString('utf8')) }); }
        catch (e) { reject(new Error('企微返回的不是 JSON（HTTP ' + res.statusCode + '）')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('调用企微超时')));
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

/* 支持任意多张智能表格：每张表独立保存 Webhook + 示例 JSON + 数据源 + 列映射。
 * 磁盘结构：
 *   { tables: { task: {label,source,url,schema,map,updatedAt}, project: {...}, tbl_xxx: {...} },
 *     updatedAt }
 * 内置两张表（task / project）始终存在；其余是用户点「+」自己加的，配置里带 label 与 source。
 * 兼容旧的单表文件 {url,schema,updatedAt}：load 时自动看成 task 表。 */
const DEFAULT_TABLE = 'task';
const KNOWN_TABLES = { task: '任务安排表', project: '项目信息表' };
/* 数据源：决定这张表从工作台哪份数据取行 */
const SOURCES = { task: '工作安排', project: '项目档案' };
/* 表格 id：内置的两个固定，自建的用 t + 时间戳，避免和内置撞名 */
const CUSTOM_ID = /^t[a-z0-9]{4,24}$/;

function createWecom(dir, log) {
  const file = path.join(dir, 'wecom.json');
  let cache = null, mtime = 0;

  function load() {
    try {
      const st = fs.statSync(file);
      if (cache && st.mtimeMs === mtime) return cache;
      cache = JSON.parse(fs.readFileSync(file, 'utf8'));
      mtime = st.mtimeMs;
    } catch (e) {
      if (!cache) cache = { tables: {}, updatedAt: 0 };
    }
    return cache;
  }

  /* 把磁盘对象归一成多表结构（旧单表文件视作 task 表） */
  function normalize(raw) {
    if (raw && raw.tables && typeof raw.tables === 'object') return raw;
    if (raw && (raw.url || raw.schema)) return { tables: { task: { url: raw.url || '', schema: raw.schema || null, updatedAt: raw.updatedAt || 0 } }, updatedAt: raw.updatedAt || 0 };
    return { tables: {}, updatedAt: 0 };
  }

  function save(next) {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
    mtime = fs.statSync(file).mtimeMs;
    cache = next;
  }

  function tableCfg(name) {
    const root = normalize(load());
    const c = root.tables[name] || {};
    return {
      url: c.url || '', schema: c.schema || null,
      label: c.label || KNOWN_TABLES[name] || '',
      source: c.source === 'project' || c.source === 'task' ? c.source : (name === 'project' ? 'project' : 'task'),
      map: (c.map && typeof c.map === 'object' && !Array.isArray(c.map)) ? c.map : {},
      userMap: (c.userMap && typeof c.userMap === 'object') ? c.userMap : {},
      createdAt: c.createdAt || 0,
      updatedAt: c.updatedAt || 0
    };
  }

  function getTable(name) {
    const c = tableCfg(name);
    const schema = c.schema && typeof c.schema === 'object' ? c.schema : null;
    return {
      table: name,
      label: c.label || KNOWN_TABLES[name] || name,
      source: c.source,
      sourceLabel: SOURCES[c.source] || c.source,
      builtin: !!KNOWN_TABLES[name],
      configured: !!c.url,
      url: maskUrl(c.url),
      hasSchema: !!schema,
      schema: schema && schema.schema ? schema.schema : null,
      /* 只回「手动指定过的列」，没指定的走自动识别；页面上的下拉据此显示当前选择 */
      map: c.map,
      userMap: (c.userMap && typeof c.userMap === 'object') ? c.userMap : {},
      createdAt: c.createdAt || 0,
      updatedAt: c.updatedAt || 0
    };
  }
  /* 一次拿到所有表状态，供配置卡标签与总览用：内置两张在前，自建的按创建时间排 */
  function list() {
    const root = normalize(load());
    const names = Object.keys(KNOWN_TABLES);
    Object.keys(root.tables).forEach(n => { if (names.indexOf(n) < 0) names.push(n); });
    return names.map(getTable).sort((a, b) => {
      if (a.builtin !== b.builtin) return a.builtin ? -1 : 1;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  /* 新建一张表：先只落 label / source，Webhook 与示例 JSON 再单独保存。
   * 这样「点 + 号」就能开一张新表，不用改代码。 */
  function addTable(input) {
    const p = input && typeof input === 'object' ? input : {};
    const label = String(p.label || '').trim();
    if (!label) throw new Error('给这张表起个名字');
    if (label.length > 30) throw new Error('表名最多 30 个字');
    const source = p.source === 'project' ? 'project' : 'task';
    const root = normalize(load());
    const exists = Object.keys(root.tables).some(n => (root.tables[n].label || KNOWN_TABLES[n] || '') === label);
    if (exists) throw new Error('已经有同名表格了');
    let id = 't' + Date.now().toString(36);
    let guard = 0;
    while (root.tables[id] && guard++ < 10) id = 't' + (Date.now() + guard).toString(36);
    const next = Object.assign({}, root);
    next.tables = Object.assign({}, root.tables);
    next.tables[id] = { label, source, url: '', schema: null, map: {}, createdAt: Date.now(), updatedAt: Date.now() };
    next.updatedAt = Date.now();
    save(next);
    if (log) log('新增企业微信表格「' + label + '」（数据源：' + (SOURCES[source] || source) + '）');
    return getTable(id);
  }

  /* 删除一张自建表；内置表只清配置、保留标签页（它们和内置推送逻辑绑定） */
  function removeTable(name) {
    if (!CUSTOM_ID.test(String(name || ''))) {
      clearTable(name);
      return { removed: false, cleared: true };
    }
    const root = normalize(load());
    const next = Object.assign({}, root);
    next.tables = Object.assign({}, root.tables);
    const label = (root.tables[name] && root.tables[name].label) || name;
    delete next.tables[name];
    next.updatedAt = Date.now();
    save(next);
    if (log) log('删除企业微信表格「' + label + '」');
    return { removed: true, cleared: false };
  }

  function setTable(name, patch) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const root = normalize(load());
    const next = Object.assign({}, root);
    next.tables = Object.assign({}, root.tables);
    const cur = Object.assign({ url: '', schema: null, userMap: {}, updatedAt: 0 }, root.tables[name]);
    if (Object.prototype.hasOwnProperty.call(p, 'url')) {
      cur.url = p.url === '' || p.url == null ? '' : validateUrl(p.url);
    }
    if (Object.prototype.hasOwnProperty.call(p, 'schema')) {
      if (p.schema == null || p.schema === '') cur.schema = null;
      else {
        const text = typeof p.schema === 'string' ? p.schema : JSON.stringify(p.schema);
        if (text.length > MAX_SCHEMA) throw new Error('示例 JSON 太大');
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { throw new Error('示例 JSON 不是合法 JSON'); }
        if (!parsed || typeof parsed.schema !== 'object' || !parsed.schema) throw new Error('示例 JSON 里没有 schema 字段');
        cur.schema = parsed;
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'userMap')) {
      /* 历史字段：早期按「姓名 → 企微账号(userid)」做过精确关联，界面已不再提供。
         现在成员列直接写姓名即可（企微实测接受），这里只保留读写以兼容旧配置文件。 */
      if (p.userMap == null || p.userMap === '') cur.userMap = {};
      else {
        const src = typeof p.userMap === 'string' ? p.userMap : JSON.stringify(p.userMap);
        let obj;
        if (typeof p.userMap === 'string') obj = parseUserMapText(p.userMap);
        else obj = p.userMap;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('人员映射格式不对');
        const out = {};
        let n = 0;
        Object.keys(obj).forEach(k => {
          const name = String(k || '').trim();
          const uid = String(obj[k] == null ? '' : obj[k]).trim();
          if (!name || !uid) return;
          if (n++ >= 300) return;
          out[name] = uid;
        });
        if (src.length > 20000) throw new Error('人员映射太大');
        cur.userMap = out;
      }
    }
    /* 表名与数据源：自建表由用户自己定，内置表允许改名但数据源固定 */
    if (Object.prototype.hasOwnProperty.call(p, 'label')) {
      const label = String(p.label || '').trim();
      if (!label) throw new Error('表名不能为空');
      if (label.length > 30) throw new Error('表名最多 30 个字');
      cur.label = label;
    }
    if (Object.prototype.hasOwnProperty.call(p, 'source')) {
      if (KNOWN_TABLES[name] && p.source && p.source !== (name === 'project' ? 'project' : 'task')) {
        throw new Error('内置表的取数范围是固定的，想换数据源请用「+」新建一张表');
      }
      cur.source = p.source === 'project' ? 'project' : 'task';
    }
    /* 列映射覆盖：{ 字段id: 来源字段 } 或 { 字段id: '' }（这列不写） */
    if (Object.prototype.hasOwnProperty.call(p, 'map')) {
      if (p.map == null || p.map === '') cur.map = {};
      else {
        if (typeof p.map !== 'object' || Array.isArray(p.map)) throw new Error('列映射格式不对');
        const out = {};
        let n = 0;
        Object.keys(p.map).forEach(k => {
          if (n++ >= 200) return;
          const key = String(k || '').trim();
          if (!key) return;
          const v = p.map[k];
          out[key] = v == null ? '' : String(v).trim();
        });
        cur.map = out;
      }
    }
    if (!cur.url) throw new Error('请先填写 Webhook 地址');
    cur.updatedAt = Date.now();
    next.tables[name] = cur;
    next.updatedAt = Date.now();
    save(next);
    if (log) log('企业微信「' + (cur.label || KNOWN_TABLES[name] || name) + '」配置已更新：' + maskUrl(cur.url));
    return getTable(name);
  }

  function clearTable(name) {
    const root = normalize(load());
    const next = Object.assign({}, root);
    next.tables = Object.assign({}, root.tables);
    const keep = root.tables[name] || {};
    /* 清掉的是「能不能推」这件事；表名、数据源这些身份信息留着，标签页不会莫名消失 */
    next.tables[name] = { label: keep.label || KNOWN_TABLES[name] || name,
      source: keep.source || (name === 'project' ? 'project' : 'task'),
      url: '', schema: null, map: {}, userMap: {}, createdAt: keep.createdAt || 0, updatedAt: 0 };
    next.updatedAt = Date.now();
    save(next);
    if (log) log('企业微信「' + (next.tables[name].label || name) + '」配置已清空');
    return getTable(name);
  }

  /* get/set/clear/push/update/test 的默认实现都操作 task 表，保持向后兼容 */
  function get() { return getTable(DEFAULT_TABLE); }
  function set(patch) { return setTable(DEFAULT_TABLE, patch); }
  function clear() { return clearTable(DEFAULT_TABLE); }

  async function push(records, name) {
    const c = tableCfg(name || DEFAULT_TABLE);
    if (!c.url) throw new Error('还没配置企业微信 Webhook，请到「数据管理 → 企业微信」填写');
    if (!Array.isArray(records) || !records.length) throw new Error('没有要写入的记录');
    if (records.length > 1000) throw new Error('一次最多推送 1000 条');
    let out;
    try { out = await postJson(c.url, { add_records: records }, 20000); }
    catch (e) { throw new Error('连不上企业微信：' + e.message); }
    const j = out.json || {};
    if (j.errcode !== 0) throw new Error('企微写入失败（' + j.errcode + '）：' + (j.errmsg || '未知错误'));
    const added = Array.isArray(j.add_records) ? j.add_records : [];
    if (log) log('企业微信写入成功：' + added.length + ' 条');
    /* ids 与提交顺序严格一一对应：某个位置没返回 record_id 就留空串，
       千万不能 filter 掉，否则后面的 id 会整体前移，回填到错的行上。 */
    return { ok: true, count: added.length, ids: added.map(x => (x && x.record_id) || '') };
  }

  /* 更新已有行：与新增共用同一个 Webhook 地址，只是包体换成 update_records。
   * 每条必须带企微返回的 record_id（只能更新由 Webhook 自己写入的行）。
   * updates: [{ record_id, values }] */
  async function update(updates, name) {
    const c = tableCfg(name || DEFAULT_TABLE);
    if (!c.url) throw new Error('还没配置企业微信 Webhook，请到「数据管理 → 企业微信」填写');
    if (!Array.isArray(updates) || !updates.length) throw new Error('没有要更新的记录');
    if (updates.length > 1000) throw new Error('一次最多更新 1000 条');
    const clean = updates.filter(u => u && u.record_id && u.values);
    if (!clean.length) throw new Error('更新记录缺少 record_id，无法更新');
    let out;
    try { out = await postJson(c.url, { update_records: clean }, 20000); }
    catch (e) { throw new Error('连不上企业微信：' + e.message); }
    const j = out.json || {};
    if (j.errcode !== 0) throw new Error('企微更新失败（' + j.errcode + '）：' + (j.errmsg || '未知错误'));
    const updated = Array.isArray(j.update_records) ? j.update_records : [];
    if (log) log('企业微信更新成功：' + clean.length + ' 条');
    return { ok: true, count: clean.length, ids: clean.map(u => u.record_id) };
  }

  /* 连接测试：企业微信 Webhook 没有独立的 ping 接口，唯一可靠的验证就是真写一条。
   * 用 schema 里的字段造一条明显标记的测试记录，返回 record_id 让用户去表里删除。
   * 写入类型只挑能安全直写的：日期、单选、多选、文本等；关联/附件/图片/成员跳过。 */
  function testValues(schema) {
    const values = {};
    const stamp = String(Date.now());
    const MARK = '【连接测试】工作台推送测试，确认后请删除此行';
    Object.keys(schema || {}).forEach(id => {
      const f = schema[id] || {};
      const type = String(f.type || '');
      if (type === 'two_way_link_records' || type === 'attachment' || type === 'image' || type === 'user') return;
      if (type === 'date_time') { values[id] = stamp; return; }
      if (type === 'single_select' || type === 'multi_select') {
        const en = Array.isArray(f.enum) ? f.enum : [];
        if (en.length) values[id] = [].concat(en[0]).map(v => ({ text: String((v && v.text) || v) }));
        return;
      }
      if (type === 'checkbox') { values[id] = false; return; }
      if (type === 'number' || type === 'currency' || type === 'progress' || type === 'rating') { values[id] = 0; return; }
      values[id] = MARK;
    });
    return values;
  }

  async function test(name) {
    const c = tableCfg(name || DEFAULT_TABLE);
    if (!c.url) throw new Error('还没配置企业微信 Webhook，请到「数据管理 → 企业微信」填写');
    const schema = c.schema && c.schema.schema ? c.schema.schema : null;
    if (!schema) throw new Error('还没识别字段：请先粘贴示例 JSON 并保存');
    const values = testValues(schema);
    if (!Object.keys(values).length) throw new Error('示例 JSON 里没有可写入的字段，无法测试');
    let out;
    try { out = await postJson(c.url, { add_records: [{ values: values }] }, 20000); }
    catch (e) { throw new Error('连不上企业微信：' + e.message); }
    const j = out.json || {};
    if (j.errcode !== 0) throw new Error('企微写入失败（' + j.errcode + '）：' + (j.errmsg || '未知错误'));
    const added = Array.isArray(j.add_records) ? j.add_records : [];
    const recordId = (added[0] && added[0].record_id) || '';
    if (log) log('企业微信连接测试成功，测试记录：' + (recordId || '（无 ID）'));
    return { ok: true, recordId: recordId, count: added.length, fields: Object.keys(values).length };
  }

  /* ---- 群机器人（主动提醒通道）----
   * 与智能表格分开存 data/wecom-bot.json：地址只落服务端，回显一律掩码。
   * 只允许官方域名 + 固定路径 + 有效 key，避免变成外网转发代理（SSRF）。 */
  const botFile = path.join(dir, 'wecom-bot.json');
  function readBot() {
    try { return JSON.parse(fs.readFileSync(botFile, 'utf8')) || {}; }
    catch (e) { return {}; }
  }
  function writeBot(obj) {
    const tmp = botFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, botFile);
  }
  function getBot() {
    const b = readBot();
    const url = b.url || '';
    return {
      configured: !!url,
      url: url ? maskUrl(url) : '',
      atMobiles: Array.isArray(b.atMobiles) ? b.atMobiles.slice(0, 20) : [],
      updatedAt: b.updatedAt || 0
    };
  }
  function setBot(patch) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const b = readBot();
    if (Object.prototype.hasOwnProperty.call(p, 'url')) {
      b.url = (p.url === '' || p.url == null) ? '' : validateBotUrl(p.url);
    }
    if (Object.prototype.hasOwnProperty.call(p, 'atMobiles')) {
      const raw = Array.isArray(p.atMobiles) ? p.atMobiles : String(p.atMobiles || '').split(/[\s,，;；]+/);
      b.atMobiles = raw.map(function (x) { return String(x == null ? '' : x).trim(); })
        .filter(function (x) { return /^1\d{10}$/.test(x); }).slice(0, 20);
    }
    if (!b.url) throw new Error('请先填写群机器人 Webhook 地址');
    b.updatedAt = Date.now();
    writeBot(b);
    if (log) log('企业微信群机器人配置已更新：' + maskUrl(b.url));
    return getBot();
  }
  function clearBot() {
    try { fs.unlinkSync(botFile); } catch (e) { /* 本来就没有 */ }
    if (log) log('企业微信群机器人配置已清空');
    return getBot();
  }
  /* 发送群机器人消息。msg 支持：
   *   { msgtype:'text', text:{ content, mentioned_list?, mentioned_mobile_list? } }
   *   { msgtype:'markdown', markdown:{ content } }
   * 直接透传 msg（交给调用方组装 content），只做类型白名单，杜绝乱塞字段。 */
  async function sendBot(msg) {
    const b = readBot();
    if (!b.url) throw new Error('还没配置企业微信群机器人：请到数据管理 → 企业微信 → 到期提醒填写 Webhook');
    const m = msg && typeof msg === 'object' ? msg : {};
    const type = String(m.msgtype || '');
    if (type !== 'text' && type !== 'markdown') throw new Error('群机器人消息类型只支持 text / markdown');
    const body = {};
    if (type === 'text') {
      if (!m.text || typeof m.text !== 'object' || !m.text.content) throw new Error('text 消息缺少 content');
      body.text = { content: String(m.text.content).slice(0, 4096) };
      if (Array.isArray(m.text.mentioned_list)) body.text.mentioned_list = m.text.mentioned_list.slice(0, 30);
      if (Array.isArray(m.text.mentioned_mobile_list)) body.text.mentioned_mobile_list = m.text.mentioned_mobile_list.slice(0, 30);
    } else {
      if (!m.markdown || typeof m.markdown !== 'object' || !m.markdown.content) throw new Error('markdown 消息缺少 content');
      body.markdown = { content: String(m.markdown.content).slice(0, 4096) };
    }
    body.msgtype = type;
    let out;
    try { out = await postJson(b.url, body, 20000); }
    catch (e) { throw new Error('连不上企业微信群机器人：' + e.message); }
    const j = out.json || {};
    if (j.errcode !== 0) throw new Error('群机器人推送失败（' + j.errcode + '）：' + (j.errmsg || '未知错误'));
    if (log) log('企业微信群机器人推送成功：' + type);
    return { ok: true, msgtype: type };
  }

  return {
    get: get, set: set, clear: clear, push: push, update: update, test: test,
    /* 多表接口 */
    list: list, getTable: getTable, setTable: setTable, clearTable: clearTable,
    addTable: addTable, removeTable: removeTable, tableCfg: tableCfg,
    /* 群机器人（主动提醒） */
    getBot: getBot, setBot: setBot, clearBot: clearBot, sendBot: sendBot,
    maskUrl: maskUrl, file: file, botFile: botFile
  };
}

module.exports = { createWecom: createWecom, validateUrl: validateUrl, validateBotUrl: validateBotUrl,
  maskUrl: maskUrl, KNOWN_TABLES: KNOWN_TABLES, SOURCES: SOURCES };
