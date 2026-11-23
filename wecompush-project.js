/* ============================================================================
 * wecompush-project.js —— 把工作台「项目档案」转成企业微信「项目信息表」的记录
 *
 * 与 wecompush.js（任务安排）同一套思路：字段不写死 ID，从「接收外部数据」
 * 示例 JSON 的 schema 里按标题认字段；关联/附件/图片等企微写不了的类型跳过并回报。
 *
 * 每条记录带 projectId（与 records 严格一一对齐），供服务端按 projectId 把记录
 * 分流成「新增」或「更新」，避免重复行。
 * ========================================================================== */
'use strict';

var WecomProjectPush = (function () {
  /* 标题关键字 → 项目字段。顺序即优先级，先匹配到的算。 */
  var RULES = [
    { key: 'code', test: t => /项目编号|项目编码|编号/.test(t) },
    { key: 'client', test: t => /客户名称|客户单位|客户公司|客户/.test(t) },
    { key: 'contact', test: t => /联系人/.test(t) },
    { key: 'staff', test: t => /实施人员|实施工程师|现场人员|实施顾问/.test(t) },
    { key: 'name', test: t => /项目名称|项目名/.test(t) },
    { key: 'manager', test: t => /项目经理|项目负责人|实施负责人|负责人/.test(t) },
    { key: 'phone', test: t => /电话|手机/.test(t) },
    { key: 'email', test: t => /邮箱|邮件/.test(t) },
    { key: 'stage', test: t => /项目阶段|阶段|项目状态|状态/.test(t) },
    { key: 'serviceStart', test: t => /维保开始|服务开始|维保起始|服务起始/.test(t) },
    { key: 'serviceEnd', test: t => /维保到期|维保结束|服务到期|服务结束|维保截止/.test(t) },
    { key: 'startDate', test: t => /开始日期|起始日期|开工日期/.test(t) },
    { key: 'dueDate', test: t => /预计完成|截止日期|结束日期|交付日期|完成日期/.test(t) },
    { key: 'address', test: t => /地址/.test(t) },
    { key: 'note', test: t => /备注|说明|简介/.test(t) }
  ];
  var UNSUPPORTED = { two_way_link_records: '关联记录', attachment: '附件', image: '图片' };
  var STAGE_LABEL = { active: '进行中', paused: '暂停', done: '已结项' };
  /* 可映射的来源字段清单（配置页下拉 + map 白名单） */
  var SOURCE_KEYS = {
    code: '项目编号', name: '项目名称', client: '客户名称', contact: '联系人',
    manager: '项目经理', staff: '实施人员', phone: '电话', email: '邮箱',
    stage: '项目阶段', serviceStart: '维保开始', serviceEnd: '维保到期',
    startDate: '开始日期', dueDate: '预计完成', address: '项目地址', note: '备注'
  };

  function txt(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function plain(v) {
    if (typeof MD !== 'undefined' && MD && MD.plain) return txt(MD.plain(v));
    return txt(v).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s*#{1,6}\s*/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/[*_`~]/g, '');
  }
  /* 日期 "YYYY-MM-DD" → 当天 00:00 的毫秒时间戳（与企微示例、wecompush 口径一致） */
  function dayStamp(date) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!m) return '';
    return String(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }

  function mapFields(schema, override) {
    var out = {};
    if (!schema || typeof schema !== 'object') return out;
    var ov = (override && typeof override === 'object') ? override : {};
    Object.keys(schema).forEach(function (id) {
      var f = schema[id] || {};
      var title = String(f.title || '');
      var type = String(f.type || '');
      var key = '';
      for (var i = 0; i < RULES.length; i++) {
        if (RULES[i].test(title)) { key = RULES[i].key; break; }
      }
      if (Object.prototype.hasOwnProperty.call(ov, id)) {
        var m = ov[id];
        key = m == null ? '' : String(m);
        if (key && !SOURCE_KEYS[key]) key = '';
      }
      out[id] = { title: title, type: type, key: key };
    });
    return out;
  }

  /* 由 project + 环境函数生成一条记录的 values（原始值，稍后按字段类型转换） */
  function buildValues(p, ctx) {
    var c = ctx || {};
    var client = p.client || {};
    var addresses = Array.isArray(client.addresses) ? client.addresses : [];
    var addrText = addresses.map(function (a) { return (a && (a.text || a.full || a.name)) || ''; })
      .filter(Boolean).join('；');
    var pool = {
      code: txt(p.code),
      name: txt(p.name),
      client: txt(client.company) || txt(client.name),
      contact: txt(client.contact),
      manager: txt(p.manager) || (c.personName ? txt(c.personName(p.managerId)) : ''),
      /* 项目实施人员：项目档案本身不存人，由该项目下的工作安排自动汇总（可多人） */
      staff: (c.staffNamesOf ? (c.staffNamesOf(p) || []) : []).map(txt).filter(Boolean),
      phone: txt(client.phone) || txt(p.managerPhone),
      email: txt(client.email),
      stage: STAGE_LABEL[p.status] || txt(p.status),
      serviceStart: dayStamp(p.serviceStart),
      serviceEnd: dayStamp(p.serviceEnd),
      startDate: dayStamp(p.startDate),
      dueDate: dayStamp(p.dueDate),
      address: txt(addrText || client.address),
      note: plain(p.note)
    };

    var schema = c.schema || {};
    var mapped = mapFields(schema, c.map);
    var values = {}, skipped = [];
    Object.keys(mapped).forEach(function (id) {
      var m = mapped[id];
      if (UNSUPPORTED[m.type]) { skipped.push(m.title + '（' + UNSUPPORTED[m.type] + '，企微不支持写入）'); return; }
      if (!m.key) return;
      var v = pool[m.key];
      if (v === '' || v == null || (Array.isArray(v) && !v.length)) return;
      if (m.type === 'user') {
        /* 成员列直接写姓名数组：企微实测接受并显示姓名，无需 userid 映射 */
        var names = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
        if (names.length) values[id] = names;
        return;
      }
      if (m.type === 'date_time') values[id] = String(v);
      else if (m.type === 'single_select' || m.type === 'multi_select') values[id] = [{ text: String(v) }];
      else values[id] = String(v);
    });
    return { values: values, skipped: skipped, mapped: mapped };
  }

  /* 批量生成记录；projectIds 与 records 严格一一对齐 */
  function buildRecords(projects, ctx) {
    var list = [], projectIds = [], allSkipped = {}, lastMapped = {};
    (projects || []).forEach(function (p) {
      var r = buildValues(p, ctx);
      if (!Object.keys(r.values).length) return;
      list.push({ values: r.values });
      projectIds.push(p && p.id);
      r.skipped.forEach(function (s) { allSkipped[s] = true; });
      lastMapped = r.mapped;
    });
    return { records: list, projectIds: projectIds, skipped: Object.keys(allSkipped), mapped: lastMapped };
  }

  function describe(schema, override) {
    var mapped = mapFields(schema, override), out = [];
    Object.keys(mapped).forEach(function (id) {
      out.push({ id: id, title: mapped[id].title, type: mapped[id].type, key: mapped[id].key });
    });
    return out;
  }

  return {
    mapFields: mapFields, buildValues: buildValues, buildRecords: buildRecords,
    describe: describe, dayStamp: dayStamp,
    UNSUPPORTED: UNSUPPORTED, STAGE_LABEL: STAGE_LABEL, SOURCE_KEYS: SOURCE_KEYS
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = WecomProjectPush;
