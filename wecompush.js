/* ============================================================================
 * wecompush.js —— 把工作台的安排转成企业微信智能表格的 add_records
 *
 * 字段不写死 ID：从「接收外部数据」示例 JSON 的 schema 里按标题认字段，
 * 这样用户改了表结构、重新粘一次示例就能用。
 *
 * 两类字段 Webhook 写不进去（官方限制）：关联记录(two_way_link_records)、
 * 附件(attachment)。图片能写但要 base64，先跳过并明确告诉用户，不静默丢弃。
 * ========================================================================== */
'use strict';

var WecomPush = (function () {
  /* 标题关键字 → 工作台字段的识别规则。顺序即优先级，先匹配到的算。 */
  var RULES = [
    { key: 'period', test: t => t === '单选' || /时段|上午下午/.test(t) },
    { key: 'date', test: t => /日期/.test(t) && !/结束/.test(t) },
    { key: 'endTime', test: t => /结束时间|结束日期/.test(t) },
    { key: 'staff', test: t => /实施人员|执行人|负责人|人员/.test(t) },
    { key: 'work', test: t => /工作内容|工作内容|任务内容/.test(t) },
    { key: 'summary', test: t => /工作总结|工作总结|完成总结/.test(t) },
    { key: 'case', test: t => /^case$/i.test(t) || /case/i.test(t) },
    { key: 'issues', test: t => /问题|异常/.test(t) },
    { key: 'todo', test: t => /待办/.test(t) },
    { key: 'checkin', test: t => /打卡/.test(t) },
    { key: 'dispatch', test: t => /派单/.test(t) },
    { key: 'hours', test: t => /工时/.test(t) },
    { key: 'projectCode', test: t => /项目编号|编号/.test(t) },
    { key: 'client', test: t => /客户名称|客户单位|客户/.test(t) },
    { key: 'projectAddr', test: t => /项目地址|地址/.test(t) },
    { key: 'projectName', test: t => /项目名称/.test(t) },
    /* 兜底：只写「项目」两个字的列，放「编号 + 名称」便于一眼认出 */
    { key: 'project', test: t => /项目/.test(t) }
  ];

  var UNSUPPORTED = { two_way_link_records: '关联记录', attachment: '附件' };

  /* 可映射的来源字段清单（配置页下拉用，也是 map 覆盖时的白名单）。
     顺序就是下拉里的展示顺序，按「表里最常出现的列」排。 */
  var SOURCE_KEYS = {
    date: '日期', period: '时段', endTime: '结束时间', staff: '实施人员', work: '工作内容',
    project: '项目（编号 + 名称）', projectCode: '项目编号', projectName: '项目名称',
    client: '客户名称', projectAddr: '项目地址', summary: '工作总结',
    issues: '问题', todo: '待办', case: 'CASE（关联原厂工单号）', dispatch: '派单', checkin: '打卡', hours: '工时'
  };
  /* 从 schema 建映射：{ fieldId: { title, type, key } }
   * override 是用户在配置里手动指定的列→来源字段（{ fieldId: key }），优先级高于自动识别；
   * 传空串表示「这列不写」，用于自动识别认错的列。 */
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

  /* 日期 "YYYY-MM-DD" → 当天 00:00 的毫秒时间戳（和企微示例口径一致，UTC 零点） */
  function dayStamp(date) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!m) return '';
    return String(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }
  /* 结束时间：按时段给当天一个收工时刻（北京时区 → 换成 UTC 毫秒） */
  function endStamp(date, period) {
    var base = Number(dayStamp(date));
    if (!base) return '';
    var hour = { morning: 12, afternoon: 18, evening: 22, allday: 18 }[period] || 18;
    return String(base + (hour - 8) * 3600000);
  }

  function txt(v) { var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s; }
  function plain(v) {
    if (typeof MD !== 'undefined' && MD && MD.plain) return txt(MD.plain(v));
    /* Node / 单测里没有 MD，至少要剥掉基本记号，免得把 "## " 写进表格 */
    return txt(v).replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s*#{1,6}\s*/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/[*_`~]/g, '');
  }
  function yes(v) { return [{ text: v ? '是' : '否' }]; }

  /* 一条安排关联的外部支持单原厂工单号。两条关联路径都算：
   * ① 直接关联：plan.ticketIds → ticket.no（在安排里直接勾选支持单）；
   * ② 间接关联：安排 issueIds → 问题 / 待办 log.id → 支持单 ticket.logId → ticket.no。
   * 没有任何关联工单号时返回空串，buildValues 会跳过这一列，不再把现场情况重复写进 CASE。 */
  function ticketNosOfPlan(p, logs, tickets) {
    var pid = p && p.id;
    var ids = (p && Array.isArray(p.issueIds)) ? p.issueIds : [];
    var directIds = (p && Array.isArray(p.ticketIds)) ? p.ticketIds : [];
    var logIds = Object.create(null);
    (logs || []).forEach(function (l) {
      if (!l) return;
      /* 两条关联路径都认：plan.issueIds（镜像）与 log.planIds（权威），
         历史数据两边不一致时也不漏掉工单号。 */
      if (ids.indexOf(l.id) >= 0 || (pid && Array.isArray(l.planIds) && l.planIds.indexOf(pid) >= 0)) {
        logIds[l.id] = 1;
      }
    });
    if (!directIds.length && !Object.keys(logIds).length) return '';
    var out = [], seen = Object.create(null);
    (tickets || []).forEach(function (t) {
      if (!t) return;
      var no = txt(t.no);
      if (!no || seen[no]) return;
      if (directIds.indexOf(t.id) < 0 && !(t.logId && logIds[t.logId])) return;
      seen[no] = 1;
      out.push(no);
    });
    return out.join('、');
  }

  /* 由 plan + 环境函数生成一条记录的 values */
  function buildValues(p, ctx) {
    var c = ctx || {};
    var period = c.periodOf ? c.periodOf(p) : (p && p.period) || 'allday';
    var proj = c.projectById ? c.projectById(p.projectId) : null;
    var staff = c.staffLabel ? c.staffLabel(p) : ((p && p.staff) || '');
    var f = c.feedbackOf ? c.feedbackOf(p) : (p && p.feedback);
    var issue = c.logTitlesOfPlan ? c.logTitlesOfPlan(p) : '';
    /* 复核状态真实返回 'yes'/'no'，也兼容布尔（测试或部分旧封装） */
    var review = function (k) {
      if (!c.reviewStateOf) return false;
      var v = c.reviewStateOf(p, k);
      return v === true || v === 'yes';
    };
    var periodLabel = (c.planPeriod && c.planPeriod[period] && c.planPeriod[period].label) ||
      { morning: '上午', afternoon: '下午', evening: '晚上', allday: '全天' }[period] || '全天';
    /* 企微枚举里写的是「夜晚」，工作台是「晚上」，写入时对齐 */
    if (periodLabel === '晚上') periodLabel = '夜晚';

    var pool = {
      period: [{ text: periodLabel }],
      date: dayStamp(p.date),
      endTime: endStamp(p.date, period),
      staff: staff ? String(staff).split(/[、,，]/).map(txt).filter(Boolean) : [],
      work: plain(p.title),
      summary: plain(f && f.note),
      /* CASE 列不再写现场情况（已在「工作总结」里），只放这条安排关联外部支持单的原厂工单号；
         没有关联工单号就留空，buildValues 后面的空值判断会跳过这一列。 */
      case: ticketNosOfPlan(p, c.logs, c.tickets),
      issues: plain(issue),
      todo: plain(c.todoTextOf ? c.todoTextOf(p) : ''),
      checkin: yes(review('checkin')),
      dispatch: yes(review('dispatch')),
      hours: yes(review('hours')),
      project: proj ? txt((proj.code ? proj.code + ' ' : '') + (proj.name || '')) : '',
      projectCode: proj ? txt(proj.code) : '',
      projectName: proj ? txt(proj.name) : '',
      client: proj && proj.client ? txt(proj.client.company || proj.client.name || '') : txt(p.clientName),
      /* 项目地址：多处地址取第一条（client.addresses[0].text），老数据只有 client.address */
      projectAddr: proj
        ? txt((proj.client && Array.isArray(proj.client.addresses) && proj.client.addresses[0] && proj.client.addresses[0].text)
          || (proj.client && proj.client.address) || proj.addr || '')
        : ''
    };

    var schema = c.schema || {};
    var mapped = mapFields(schema, c.map);
    var values = {}, skipped = [];
    Object.keys(mapped).forEach(function (id) {
      var m = mapped[id];
      if (UNSUPPORTED[m.type]) { skipped.push(m.title + '（' + UNSUPPORTED[m.type] + '，企微不支持写入）'); return; }
      if (m.type === 'image') { skipped.push(m.title + '（图片需 base64，未自动写入）'); return; }
      if (!m.key) return;
      var v = pool[m.key];
      if (v === '' || v == null || (Array.isArray(v) && !v.length)) return;
      if (m.type === 'user') {
        /* 成员列直接写姓名数组：企微实测接受并正常显示姓名，不需要 userid，
           也就不需要额外维护「姓名 → 账号」的映射。 */
        var names = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
        if (names.length) values[id] = names;
        return;
      }
      if (m.type === 'text') values[id] = String(v);                 // 简单模式：直接给字符串
      else values[id] = v;
    });
    return { values: values, skipped: skipped, mapped: mapped };
  }

  /* 批量生成 add_records；跳过不写的字段去重后一并回报。
   * planIds 与 records 严格一一对齐（被跳过的空记录不会留下 planId），
   * 供服务端按 planId 把记录分流成「新增」或「更新」。 */
  function buildRecords(plans, ctx) {
    var list = [], planIds = [], allSkipped = {}, lastMapped = {};
    (plans || []).forEach(function (p) {
      var r = buildValues(p, ctx);
      if (!Object.keys(r.values).length) return;
      list.push({ values: r.values });
      planIds.push(p && p.id);
      r.skipped.forEach(function (s) { allSkipped[s] = true; });
      lastMapped = r.mapped;
    });
    return { records: list, planIds: planIds, skipped: Object.keys(allSkipped), mapped: lastMapped };
  }

  /* 给设置页看：每个字段识别成什么用途，没认出来的留给用户自己判断 */
  function describe(schema, override) {
    var mapped = mapFields(schema, override), out = [];
    Object.keys(mapped).forEach(function (id) {
      out.push({ id: id, title: mapped[id].title, type: mapped[id].type, key: mapped[id].key });
    });
    return out;
  }

  return {
    mapFields: mapFields, buildValues: buildValues, buildRecords: buildRecords,
    describe: describe, dayStamp: dayStamp, endStamp: endStamp,
    UNSUPPORTED: UNSUPPORTED, SOURCE_KEYS: SOURCE_KEYS
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = WecomPush;
