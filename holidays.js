/* ============================================================================
 * holidays.js —— 中国法定节假日 / 调休判断（离线可用）
 *
 * 权威源：国务院办公厅《关于××年部分节假日安排的通知》。数据结构参考了
 *         NateScarlet/holiday-cn（MIT）整理好的 JSON，但**不依赖它运行**：
 *
 *   第一层：内置。2023–2027 共 176 个特殊日期直接写在下面 DATA 里，
 *           页面打开不需要任何网络请求，file:// 直开也正常。
 *   第二层：auto 模块（本文件末尾）。每年 11 月起，页面打开时自动去国务院
 *           检索公告 → 抓正文 → parsePaper() → 写入 localStorage，**拿到就停**，
 *           第二年 11 月再继续；也能手动「立即检查」。全程只访问 gov.cn 自己。
 *   第三层：parsePaper() 读公告原文。手上有正文（或只粘一个链接）时能直接
 *           解析出放假 / 补班日期（2024–2026 三年原文与内置数据逐日一致）。
 *   第四层：fetchYear() 抓 holiday-cn 的 JSON（5 个镜像轮流试，单个 4.5s
 *           超时），纯备用；抓不到还可以 merge() 手工粘 JSON。EXTRA 存 localStorage。
 *
 *   四层都是「补充」，任何一层失效都不影响已有数据的判断；某一年的公告
 *   还没发布时按下面第 2 条计算，并在 tip 里注明「尚未公布」。
 *
 * 判断口径（与 holiday-cn 一致）：
 *   1. 日期出现在公告里就按公告走：isOffDay = true 是假期，
 *      isOffDay = false 是调休上班（多为周六 / 周日补班）。
 *   2. 公告里没写的日期：周六 / 周日休息，周一到周五上班。
 *   3. 公告按「文件标题年份」归档，12/31 这类跨年日期会落在上一年的文件里，
 *      所以这里统一按完整日期建索引，不按文件年份查。
 *   4. 某年公告还没发布时按第 2 条计算，并在 tip 里注明「尚未公布」。
 *
 * 说明：调休是行政决定，没有任何算法能从日历推出来，所以「离了公告也能算」
 *      这件事本身不成立；能做的是把公告原文解析这一环做到不依赖第三方。
 * ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HolidayCN = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WEEK_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const LS_KEY = 'pwb_holiday_extra_v1';

  /* 每年一份：paper 是国务院原文，days 是 [日期, 节日名, 是否休息日] */
  const DATA = {
    2023: {
      paper: 'http://www.gov.cn/zhengce/zhengceku/2022-12/08/content_5730844.htm',
      days: [
      ['2022-12-31', '元旦', 1], ['2023-01-01', '元旦', 1], ['2023-01-02', '元旦', 1],
      ['2023-01-21', '春节', 1], ['2023-01-22', '春节', 1], ['2023-01-23', '春节', 1],
      ['2023-01-24', '春节', 1], ['2023-01-25', '春节', 1], ['2023-01-26', '春节', 1],
      ['2023-01-27', '春节', 1], ['2023-01-28', '春节', 0], ['2023-01-29', '春节', 0],
      ['2023-04-05', '清明节', 1], ['2023-04-23', '劳动节', 0], ['2023-04-29', '劳动节', 1],
      ['2023-04-30', '劳动节', 1], ['2023-05-01', '劳动节', 1], ['2023-05-02', '劳动节', 1],
      ['2023-05-03', '劳动节', 1], ['2023-05-06', '劳动节', 0], ['2023-06-22', '端午节', 1],
      ['2023-06-23', '端午节', 1], ['2023-06-24', '端午节', 1], ['2023-06-25', '端午节', 0],
      ['2023-09-29', '中秋节、国庆节', 1], ['2023-09-30', '中秋节、国庆节', 1], ['2023-10-01', '中秋节、国庆节', 1],
      ['2023-10-02', '中秋节、国庆节', 1], ['2023-10-03', '中秋节、国庆节', 1], ['2023-10-04', '中秋节、国庆节', 1],
      ['2023-10-05', '中秋节、国庆节', 1], ['2023-10-06', '中秋节、国庆节', 1], ['2023-10-07', '中秋节、国庆节', 0],
      ['2023-10-08', '中秋节、国庆节', 0],
      ]
    },
    2024: {
      paper: 'https://www.gov.cn/zhengce/zhengceku/202310/content_6911528.htm',
      days: [
      ['2024-01-01', '元旦', 1], ['2024-02-04', '春节', 0], ['2024-02-10', '春节', 1],
      ['2024-02-11', '春节', 1], ['2024-02-12', '春节', 1], ['2024-02-13', '春节', 1],
      ['2024-02-14', '春节', 1], ['2024-02-15', '春节', 1], ['2024-02-16', '春节', 1],
      ['2024-02-17', '春节', 1], ['2024-02-18', '春节', 0], ['2024-04-04', '清明节', 1],
      ['2024-04-05', '清明节', 1], ['2024-04-06', '清明节', 1], ['2024-04-07', '清明节', 0],
      ['2024-04-28', '劳动节', 0], ['2024-05-01', '劳动节', 1], ['2024-05-02', '劳动节', 1],
      ['2024-05-03', '劳动节', 1], ['2024-05-04', '劳动节', 1], ['2024-05-05', '劳动节', 1],
      ['2024-05-11', '劳动节', 0], ['2024-06-10', '端午节', 1], ['2024-09-14', '中秋节', 0],
      ['2024-09-15', '中秋节', 1], ['2024-09-16', '中秋节', 1], ['2024-09-17', '中秋节', 1],
      ['2024-09-29', '国庆节', 0], ['2024-10-01', '国庆节', 1], ['2024-10-02', '国庆节', 1],
      ['2024-10-03', '国庆节', 1], ['2024-10-04', '国庆节', 1], ['2024-10-05', '国庆节', 1],
      ['2024-10-06', '国庆节', 1], ['2024-10-07', '国庆节', 1], ['2024-10-12', '国庆节', 0],
      ]
    },
    2025: {
      paper: 'https://www.gov.cn/zhengce/zhengceku/202411/content_6986383.htm',
      days: [
      ['2025-01-01', '元旦', 1], ['2025-01-26', '春节', 0], ['2025-01-28', '春节', 1],
      ['2025-01-29', '春节', 1], ['2025-01-30', '春节', 1], ['2025-01-31', '春节', 1],
      ['2025-02-01', '春节', 1], ['2025-02-02', '春节', 1], ['2025-02-03', '春节', 1],
      ['2025-02-04', '春节', 1], ['2025-02-08', '春节', 0], ['2025-04-04', '清明节', 1],
      ['2025-04-05', '清明节', 1], ['2025-04-06', '清明节', 1], ['2025-04-27', '劳动节', 0],
      ['2025-05-01', '劳动节', 1], ['2025-05-02', '劳动节', 1], ['2025-05-03', '劳动节', 1],
      ['2025-05-04', '劳动节', 1], ['2025-05-05', '劳动节', 1], ['2025-05-31', '端午节', 1],
      ['2025-06-01', '端午节', 1], ['2025-06-02', '端午节', 1], ['2025-09-28', '国庆节、中秋节', 0],
      ['2025-10-01', '国庆节、中秋节', 1], ['2025-10-02', '国庆节、中秋节', 1], ['2025-10-03', '国庆节、中秋节', 1],
      ['2025-10-04', '国庆节、中秋节', 1], ['2025-10-05', '国庆节、中秋节', 1], ['2025-10-06', '国庆节、中秋节', 1],
      ['2025-10-07', '国庆节、中秋节', 1], ['2025-10-08', '国庆节、中秋节', 1], ['2025-10-11', '国庆节、中秋节', 0],
      ]
    },
    2026: {
      paper: 'https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm',
      days: [
      ['2026-01-01', '元旦', 1], ['2026-01-02', '元旦', 1], ['2026-01-03', '元旦', 1],
      ['2026-01-04', '元旦', 0], ['2026-02-14', '春节', 0], ['2026-02-15', '春节', 1],
      ['2026-02-16', '春节', 1], ['2026-02-17', '春节', 1], ['2026-02-18', '春节', 1],
      ['2026-02-19', '春节', 1], ['2026-02-20', '春节', 1], ['2026-02-21', '春节', 1],
      ['2026-02-22', '春节', 1], ['2026-02-23', '春节', 1], ['2026-02-28', '春节', 0],
      ['2026-04-04', '清明节', 1], ['2026-04-05', '清明节', 1], ['2026-04-06', '清明节', 1],
      ['2026-05-01', '劳动节', 1], ['2026-05-02', '劳动节', 1], ['2026-05-03', '劳动节', 1],
      ['2026-05-04', '劳动节', 1], ['2026-05-05', '劳动节', 1], ['2026-05-09', '劳动节', 0],
      ['2026-06-19', '端午节', 1], ['2026-06-20', '端午节', 1], ['2026-06-21', '端午节', 1],
      ['2026-09-20', '国庆节', 0], ['2026-09-25', '中秋节', 1], ['2026-09-26', '中秋节', 1],
      ['2026-09-27', '中秋节', 1], ['2026-10-01', '国庆节', 1], ['2026-10-02', '国庆节', 1],
      ['2026-10-03', '国庆节', 1], ['2026-10-04', '国庆节', 1], ['2026-10-05', '国庆节', 1],
      ['2026-10-06', '国庆节', 1], ['2026-10-07', '国庆节', 1], ['2026-10-10', '国庆节', 0],
      ]
    },
    2027: {
      paper: 'https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm',
      days: [
      ['2027-01-01', '元旦', 1], ['2027-01-02', '元旦', 1], ['2027-01-03', '元旦', 1],
      ['2027-01-31', '春节', 0], ['2027-02-05', '春节', 1], ['2027-02-06', '春节', 1],
      ['2027-02-07', '春节', 1], ['2027-02-08', '春节', 1], ['2027-02-09', '春节', 1],
      ['2027-02-10', '春节', 1], ['2027-02-11', '春节', 1], ['2027-02-12', '春节', 1],
      ['2027-02-13', '春节', 1], ['2027-02-14', '春节', 0], ['2027-04-03', '清明节', 1],
      ['2027-04-04', '清明节', 1], ['2027-04-05', '清明节', 1], ['2027-05-01', '劳动节', 1],
      ['2027-05-02', '劳动节', 1], ['2027-05-03', '劳动节', 1], ['2027-05-04', '劳动节', 1],
      ['2027-05-05', '劳动节', 1], ['2027-05-08', '劳动节', 0], ['2027-06-09', '端午节', 1],
      ['2027-09-15', '中秋节', 1], ['2027-09-26', '国庆节', 0], ['2027-10-01', '国庆节', 1],
      ['2027-10-02', '国庆节', 1], ['2027-10-03', '国庆节', 1], ['2027-10-04', '国庆节', 1],
      ['2027-10-05', '国庆节', 1], ['2027-10-06', '国庆节', 1], ['2027-10-07', '国庆节', 1],
      ['2027-10-09', '国庆节', 0],
      ]
    }
  };

  const INDEX = Object.create(null);      // 'YYYY-MM-DD' -> { name, off, year, extra }
  const EXTRA = Object.create(null);      // 联网 / 手动补充的日期，存 localStorage
  let EXTRA_AT = 0;
  let COVERED = Object.create(null);      // 有官方数据的年份

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function keyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function dateOf(k) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k == null ? '' : k));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    const d = new Date(y, mo - 1, da);
    if (isNaN(d.getTime())) return null;
    /* 2026-13-40 会被 Date 悄悄滚成 2027-02-09，这里回读一遍，越界就当无效 */
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }
  function addDays(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }
  function md(k) { const d = dateOf(k); return d ? (d.getMonth() + 1) + '/' + d.getDate() : k; }
  function dayGap(a, b) {
    const x = dateOf(a), y = dateOf(b);
    if (!x || !y) return 0;
    return Math.round((y - x) / 86400000);
  }

  function rebuild() {
    Object.keys(INDEX).forEach(k => { delete INDEX[k]; });
    COVERED = Object.create(null);
    Object.keys(DATA).forEach(y => {
      COVERED[y] = 'builtin';
      DATA[y].days.forEach(row => {
        INDEX[row[0]] = { name: row[1], off: !!row[2], year: Number(y) };
      });
    });
    Object.keys(EXTRA).forEach(k => {
      const row = EXTRA[k];
      INDEX[k] = { name: row[0], off: !!row[1], year: Number(k.slice(0, 4)), extra: true };
      COVERED[k.slice(0, 4)] = COVERED[k.slice(0, 4)] || 'extra';
    });
  }

  /* ---- 补充数据：先读本机，再允许运行时覆盖 ---- */
  function loadExtra() {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw) || {};
      EXTRA_AT = Number(o.at) || 0;
      const days = o.days || {};
      Object.keys(days).forEach(k => {
        const row = days[k];
        if (dateOf(k) && Array.isArray(row) && row.length >= 2) EXTRA[k] = [String(row[0] || ''), row[1] ? 1 : 0];
      });
    } catch (e) { /* 存坏了就当没有，不影响内置数据 */ }
  }
  function saveExtra() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(LS_KEY, JSON.stringify({ at: EXTRA_AT, days: EXTRA }));
    } catch (e) { /* 容量满了也不影响本次会话 */ }
  }

  /* ---- 假期段：把连续同名休息日合成一段，用于「第 3/7 天」 ---- */
  function spanOf(key, entry) {
    let start = key, end = key, guard = 0;
    while (guard++ < 60) {
      const prev = keyOf(addDays(dateOf(start), -1));
      const e = INDEX[prev];
      if (!e || !e.off || e.name !== entry.name) break;
      start = prev;
    }
    guard = 0;
    while (guard++ < 60) {
      const next = keyOf(addDays(dateOf(end), 1));
      const e = INDEX[next];
      if (!e || !e.off || e.name !== entry.name) break;
      end = next;
    }
    const days = dayGap(start, end) + 1;
    return { start: start, end: end, days: days, index: dayGap(start, key) + 1 };
  }

  function shortName(name) {
    if (!name) return '';
    const first = String(name).split(/[、,，]/)[0].trim();
    /* 「国庆节」→「国庆」，「春节」保持「春节」：去掉「节」只剩一个字就不去 */
    if (first.length >= 3 && first.slice(-1) === '节') return first.slice(0, -1);
    return first;
  }

  /* 核心：一天到底算不算上班 */
  function info(key) {
    const d = dateOf(key);
    if (!d) return null;
    const k = keyOf(d);
    const dow = (d.getDay() + 6) % 7;             // 0 = 周一，和 app.js 一致
    const weekend = dow >= 5;
    const e = INDEX[k];
    let kind, rest, work;
    if (e && e.off) { kind = 'holiday'; rest = true; work = false; }
    else if (e && !e.off) { kind = 'makeup'; rest = false; work = true; }
    else if (weekend) { kind = 'weekend'; rest = true; work = false; }
    else { kind = 'workday'; rest = false; work = true; }

    const span = kind === 'holiday' ? spanOf(k, e) : null;
    const covered = !!COVERED[k.slice(0, 4)] || !!e;
    const name = e ? e.name : '';

    let text;
    if (kind === 'holiday') {
      text = name + ' 假期' + (span && span.days > 1
        ? '（' + md(span.start) + '–' + md(span.end) + ' · 第 ' + span.index + '/' + span.days + ' 天）'
        : '');
    } else if (kind === 'makeup') {
      text = name + ' 调休补班（' + WEEK_CN[dow] + '上班）';
    } else if (kind === 'weekend') {
      text = '周末休息';
    } else {
      text = '工作日';
    }

    return {
      key: k, date: d, dow: dow, dowName: WEEK_CN[dow], weekend: weekend,
      kind: kind, rest: rest, work: work, name: name, short: shortName(name),
      span: span, covered: covered,
      /* 日历角标：假期写节日名，补班写「补班」，其余不写 */
      tag: kind === 'holiday' ? shortName(name) : kind === 'makeup' ? '补班' : '',
      text: text,
      tip: text + (covered ? '' : ' · ' + k.slice(0, 4) + ' 年放假安排尚未公布，暂时按周一至周五计')
    };
  }

  function isRest(key) { const i = info(key); return i ? i.rest : false; }
  function isWork(key) { const i = info(key); return i ? i.work : false; }
  function nameOf(key) { const i = info(key); return i ? i.name : ''; }

  /* 前后找工作日：step 为正往后、为负往前，返回 0 个结果时给 null */
  function nextWorkday(key, step) {
    step = step && step !== 0 ? step : 1;
    const dir = step > 0 ? 1 : -1;
    const want = Math.abs(step);
    let d = dateOf(key);
    if (!d) return null;
    let got = 0;
    for (let i = 0; i < 400; i++) {
      d = addDays(d, dir);
      const inf = info(keyOf(d));
      if (!inf.rest) {
        got++;
        if (got >= want) return inf.key;
      }
    }
    return null;
  }
  function prevWorkday(key, step) { return nextWorkday(key, -(step && step !== 0 ? step : 1)); }

  /* 从 key 起顺延 n 个工作日；n = 0 表示「最近的一个工作日（含当天）」 */
  function shiftWorkdays(key, n) {
    n = Number(n) || 0;
    if (n === 0) {
      const inf = info(key);
      if (!inf) return null;
      return inf.rest ? nextWorkday(key, 1) : inf.key;
    }
    if (n > 0) return nextWorkday(key, n);
    return prevWorkday(info(key) ? info(key).key : key, -n);
  }

  /* 一段日期里有多少个工作日 */
  function workdaysOf(keys) {
    return (keys || []).filter(k => isWork(k)).length;
  }
  function workdaysBetween(a, b) {
    const from = dateOf(a), to = dateOf(b);
    if (!from || !to || to < from) return 0;
    let n = 0;
    for (let i = 0; i <= 4000; i++) {
      const d = addDays(from, i);
      if (d > to) break;
      if (isWork(keyOf(d))) n++;
    }
    return n;
  }
  /* 一段日期里的假期 / 补班日，给「本周有 2 天假期」这种提示用 */
  function restInfo(keys) {
    const out = { total: (keys || []).length, work: 0, rest: 0, holidays: [], makeups: [] };
    (keys || []).forEach(k => {
      const inf = info(k);
      if (!inf) return;
      if (inf.rest) out.rest++; else out.work++;
      if (inf.kind === 'holiday' && !out.holidays.some(x => x.name === inf.name && x.start === inf.span.start)) {
        out.holidays.push({ name: inf.name, short: inf.short, start: inf.span.start, end: inf.span.end, days: inf.span.days });
      }
      if (inf.kind === 'makeup') out.makeups.push(inf.key);
    });
    return out;
  }

  /* 往后最近的几个假期（同一次假期只算一条） */
  function upcoming(fromKey, limit) {
    limit = limit || 3;
    const start = dateOf(fromKey) || new Date();
    const out = [];
    let d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    let lastName = '';
    for (let i = 0; i < 500 && out.length < limit; i++) {
      const k = keyOf(d);
      const e = INDEX[k];
      if (e && e.off && e.name !== lastName) {
        const sp = spanOf(k, e);
        out.push({
          name: e.name, short: shortName(e.name), start: sp.start, end: sp.end,
          days: sp.days, daysLeft: dayGap(keyOf(start), k), ongoing: i === 0
        });
        lastName = e.name;
      }
      d = addDays(d, 1);
    }
    return out;
  }

  /* 覆盖范围：给「数据管理」与提示文案用 */
  function coverage() {
    const ys = {};
    Object.keys(DATA).forEach(y => { ys[y] = 'builtin'; });
    Object.keys(EXTRA).forEach(k => { const y = k.slice(0, 4); if (!ys[y]) ys[y] = 'extra'; });
    const years = Object.keys(ys).map(Number).sort((a, b) => a - b);
    return {
      years: years, min: years[0] || 0, max: years[years.length - 1] || 0,
      count: Object.keys(INDEX).length, extraAt: EXTRA_AT, source: 'holiday-cn'
    };
  }
  function covers(year) { return !!COVERED[String(year)]; }

  /* ==========================================================================
   * 公告原文解析 —— 不依赖任何第三方仓库
   *
   * holiday-cn 只是把国务院通知「二手整理」成 JSON。仓库哪天没了、被墙了、
   * 停更了，也不影响这条路：把 gov.cn 的通知正文整段复制进来，这里直接读原文。
   * 常见两种句式都认：
   *   一、元旦：1月1日（周三）放假1天，不调休。
   *   二、春节：2月15日（农历腊月二十八、周日）至23日（农历正月初七、周一）
   *       放假调休，共9天。2月14日（周六）、2月28日（周六）上班。
   * 规则：同一编号段内，第一个出现「放假 / 连休 / 休息」的句子里的日期算休息，
   *      出现「上班」的句子里的日期算调休补班；「鼓励…安排职工休息」这类
   *      不带「放假」的补充说明不会误判（2024 年除夕就是靠这条排除的）。
   * ======================================================================== */

  /* 从 gov.cn 网页 HTML 里剥出正文纯文本（浏览器 / Node 通用，不依赖 DOMParser）。
     gov.cn 政策页正文容器是 id="UCAP-CONTENT"，正文段落是 <p>，段内换行是 <br/>。 */
  function paperTextOf(html) {
    let s = String(html == null ? '' : html);
    if (!s) return '';
    const at = /id\s*=\s*["']?UCAP-CONTENT["']?/i.exec(s);
    if (at) s = s.slice(at.index + at[0].length).replace(/^[^>]*>/, '');
    s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<br\s*\/?>/gi, '\n')
         .replace(/<\/(p|div|h[1-6]|li|tr|section)>/gi, '\n')
         .replace(/<[^>]*>/g, '');
    s = s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
         .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    return s.replace(/[ \t\u3000]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* 段内取日期：支持「X月X日至（Y月）Y日」，也支持跨年与显式年份 */
  function paperDates(s, year) {
    const out = [];
    const re = /(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(?:至|到|—|－|-|~|～)\s*(?:(\d{4})\s*年\s*)?(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*日)?/g;
    let m;
    while ((m = re.exec(s))) {
      const y1 = m[1] ? +m[1] : year;
      const mo1 = +m[2], d1 = +m[3];
      let cur = new Date(y1, mo1 - 1, d1);
      if (isNaN(cur.getTime()) || cur.getMonth() !== mo1 - 1 || cur.getDate() !== d1) continue;
      if (!m[6]) { out.push(keyOf(cur)); continue; }
      const y2 = m[4] ? +m[4] : y1;
      const mo2 = m[5] ? +m[5] : mo1;
      let end = new Date(y2, mo2 - 1, +m[6]);
      if (isNaN(end.getTime())) { out.push(keyOf(cur)); continue; }
      if (end < cur) end = new Date(y2 + 1, mo2 - 1, +m[6]);   // 「12月30日至1月1日」
      let guard = 0;
      while (cur <= end && guard++ < 60) { out.push(keyOf(cur)); cur = addDays(cur, 1); }
    }
    return out;
  }

  /* 把通知正文拆成 [{name, dates:[{key, off}]}]；拆不出来就返回空数组 */
  function parsePaper(text, year) {
    const y = Number(year);
    const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    if (!y || y < 1900 || y > 2200 || !src.trim()) return { year: y || 0, days: [], sections: 0 };
    /* 定位「一、元旦：」「六、国庆节、中秋节：」：不看换行，网页复制出来的经常没换行 */
    const heads = [];
    const hr = /[一二三四五六七八九十]{1,3}\s*[、.．]\s*([\u4e00-\u9fa5]{2,8}(?:、[\u4e00-\u9fa5]{2,8})*)\s*[：:]/g;
    let m;
    while ((m = hr.exec(src))) heads.push({ name: m[1].trim(), at: hr.lastIndex, from: m.index });

    const days = Object.create(null);                 // 'YYYY-MM-DD' -> { off, name }
    let sections = 0;
    heads.forEach((h, i) => {
      const body = src.slice(h.at, i + 1 < heads.length ? heads[i + 1].from : src.length);
      if (!/放假|连休|休息|上班/.test(body)) return;    // 「一、…」不是放假条目就跳过
      sections++;
      /* 括号里是星期 / 农历，先摘掉，免得「（农历腊月二十八）」打乱日期切分 */
      const clean = body.replace(/[（(][^（()）]{0,40}[）)]/g, '');
      let tookOff = false;
      clean.split(/[。；;！!]/).forEach(s => {
        const pts = paperDates(s, y);
        if (!pts.length) return;
        if (/上班/.test(s)) { pts.forEach(k => { days[k] = { off: 0, name: h.name }; }); return; }
        if (!tookOff && /放假|连休|休息/.test(s)) { tookOff = true; pts.forEach(k => { days[k] = { off: 1, name: h.name }; }); }
      });
    });

    const list = Object.keys(days).sort().map(k => ({
      name: days[k].name, date: k, isOffDay: days[k].off === 1
    }));
    return { year: y, days: list, sections: sections };
  }

  /* 合并一份或多份 holiday-cn JSON：{year, papers, days:[{name,date,isOffDay}]} */
  function merge(raw) {
    const list = Array.isArray(raw) ? raw : [raw];
    let n = 0;
    const years = [];
    list.forEach(doc => {
      if (!doc || !Array.isArray(doc.days)) return;
      years.push(doc.year);
      doc.days.forEach(x => {
        if (!x || !dateOf(x.date)) return;
        EXTRA[x.date] = [String(x.name || ''), x.isOffDay ? 1 : 0];
        n++;
      });
    });
    if (n) {
      EXTRA_AT = Date.now();
      rebuild();
      saveExtra();
    }
    return { days: n, years: years };
  }

  /* 联网补抓：同一份数据挂多个镜像，任一可用即可；每个源单独超时，
     免得某个源挂在那边把整个「更新」按钮拖死（仓库删了 / 被墙也是这个路径失败） */
  const MIRRORS = [
    'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{y}.json',
    'https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{y}.json',
    'https://fastly.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{y}.json',
    'https://gcore.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{y}.json',
    'https://cdn.statically.io/gh/NateScarlet/holiday-cn/master/{y}.json'
  ];
  function fetchOne(url, ms) {
    return new Promise(resolve => {
      let done = false;
      const fin = v => { if (!done) { done = true; resolve(v); } };
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => { if (ctl) ctl.abort(); fin(null); }, ms || 6000);
      fetch(url, ctl ? { cache: 'no-store', signal: ctl.signal } : { cache: 'no-store' })
        .then(r => (r && r.ok ? r.json() : null))
        .then(j => { clearTimeout(timer); fin(j && Array.isArray(j.days) ? j : null); })
        .catch(() => { clearTimeout(timer); fin(null); });
    });
  }
  async function fetchYear(year) {
    if (typeof fetch !== 'function') return null;
    for (let i = 0; i < MIRRORS.length; i++) {
      const j = await fetchOne(MIRRORS[i].replace('{y}', year), 4500);
      if (j && Array.isArray(j.days) && j.days.length) return j;
    }
    return null;
  }

  /* 清空补充数据（单测用；不影响内置） */
  function reset() {
    Object.keys(EXTRA).forEach(k => { delete EXTRA[k]; });
    EXTRA_AT = 0;
    rebuild();
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_KEY); } catch (e) { /* 忽略 */ }
  }

  function paperOf(year) {
    const d = DATA[year];
    return d ? d.paper : '';
  }

  /* ==========================================================================
   * 自动获取：每年 11–12 月每天试一次，拿到就停，第二年再开始
   * --------------------------------------------------------------------------
   * 为什么是 11 月起：国务院每年 11 月前后发下一年的通知（2024 年通知 11/12 发、
   * 2025 年通知 11/4 发、2023 年通知 10/25 发）。11/1 起每天查一次，拿到就永久
   * 停手；次年 1–2 月还没拿到，说明上一年没抓成，继续补，3 月起不再自动打扰。
   *
   * 全流程只访问 gov.cn 自己（检索接口 + 公告正文页），不经过任何第三方仓库：
   *   GET sousuo.www.gov.cn/search-gov/data?t=zhengcelibrary_gw&q=假期 2028…
   *     → listVO[].url = www.gov.cn/zhengce/zhengceku/202611/content_xxxxxxx.htm
   *     → paperTextOf(html) → parsePaper(正文, 年份) → merge() 写 localStorage
   * 实测这两个域名都回 Access-Control-Allow-Origin: *，浏览器可直接跨域读，
   * 所以不需要后端、不需要计划任务，页面自己就能跑完整条链路。
   * ========================================================================== */
  const AUTO_KEY = 'pwb_holiday_auto_v1';
  let AUTO_MEM = { on: true, log: {} };      // localStorage 不可用时的内存兜底（Node / 单测）

  function autoState() {
    try {
      if (typeof localStorage === 'undefined') return AUTO_MEM;
      const raw = localStorage.getItem(AUTO_KEY);
      const s = raw ? JSON.parse(raw) : null;
      if (!s || typeof s !== 'object') return { on: true, log: {} };
      if (typeof s.on !== 'boolean') s.on = true;
      if (!s.log || typeof s.log !== 'object') s.log = {};
      return s;
    } catch (e) { return AUTO_MEM; }
  }
  function autoSave(s) {
    AUTO_MEM = s;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(AUTO_KEY, JSON.stringify(s)); } catch (e) { /* 忽略 */ }
  }
  function autoSetOn(on) {
    const s = autoState();
    s.on = !!on;
    autoSave(s);
    return s.on;
  }

  /* 当前该抓哪一年 / 在不在检查窗口里 */
  function autoWindow(now) {
    const d = now || new Date();
    const y = d.getFullYear(), m = d.getMonth() + 1;
    if (m === 11 || m === 12) return { year: y + 1, phase: 'main' };   // 主窗口：抓明年
    if (m <= 2) return { year: y, phase: 'catchup' };                  // 补漏：当年还没拿到
    return null;                                                       // 3–10 月不打扰
  }
  /* 下一次窗口开启的日期（给 UI 显示「还有 N 天」） */
  function autoNextOpen(now) {
    const d = now || new Date();
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    if (m === 11 || m === 12 || m <= 2) return null;                   // 已经在窗口里
    return y + '-11-01';
  }

  function autoLog(year) {
    const s = autoState();
    return Object.assign({ last: '', tries: 0, okAt: 0, note: '', url: '', days: 0 },
      (s.log && s.log[String(year)]) || {});
  }

  /* 给界面用的完整状态（纯读，不改数据） */
  function autoStatus(now) {
    const d = now || new Date();
    const s = autoState();
    const w = autoWindow(d);
    const year = w ? w.year : null;
    const log = year ? autoLog(year) : null;
    const today = keyOf(d);
    return {
      on: s.on,
      year: year,
      phase: w ? w.phase : null,
      covered: year ? covers(year) : false,
      triedToday: !!(log && log.last === today),
      last: log ? log.last : '',
      tries: log ? log.tries : 0,
      okAt: log ? log.okAt : 0,
      note: log ? log.note : '',
      days: log ? log.days : 0,
      nextOpen: year ? null : autoNextOpen(d)
    };
  }

  /* 检索当前年的公告 URL —— 参数与 holiday-cn 的 fetch.py 一致 */
  function autoSearchUrl(year) {
    const p = new URLSearchParams({
      t: 'zhengcelibrary_gw', p: '0', n: '10', q: '假期 ' + year,
      pcodeJiguan: '国办发明电', puborg: '国务院办公厅', filetype: '通知', sort: 'pubtime'
    });
    return 'https://sousuo.www.gov.cn/search-gov/data?' + p.toString();
  }

  function timedJson(url, ms) {
    return new Promise(resolve => {
      if (typeof fetch !== 'function') { resolve(null); return; }
      let done = false;
      const fin = v => { if (!done) { done = true; resolve(v); } };
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => { if (ctl) ctl.abort(); fin(null); }, ms || 8000);
      fetch(url, ctl ? { cache: 'no-store', signal: ctl.signal } : { cache: 'no-store' })
        .then(r => (r && r.ok ? r.json() : null))
        .then(j => { clearTimeout(timer); fin(j); })
        .catch(() => { clearTimeout(timer); fin(null); });
    });
  }

  /* 找出「国务院办公厅关于 XXXX 年部分节假日安排的通知」的正文地址 */
  async function autoFind(year, ms) {
    const j = await timedJson(autoSearchUrl(year), ms);
    const list = (j && j.searchVO && Array.isArray(j.searchVO.listVO)) ? j.searchVO.listVO : [];
    const re = new RegExp('关于\\s*' + year + '\\s*年部分节假日安排的通知');
    for (let i = 0; i < list.length; i++) {
      const it = list[i] || {};
      const title = String(it.title || '').replace(/<[^>]*>/g, '');
      const url = String(it.url || '');
      if (re.test(title) && /^https?:\/\//.test(url)) return { url: url, title: title };
    }
    return null;   // 公告还没发布（searchVO 为 null）或没匹配上
  }

  function timedText(url, ms) {
    return new Promise(resolve => {
      if (typeof fetch !== 'function') { resolve(null); return; }
      let done = false;
      const fin = v => { if (!done) { done = true; resolve(v); } };
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => { if (ctl) ctl.abort(); fin(null); }, ms || 10000);
      fetch(url, ctl ? { cache: 'no-store', signal: ctl.signal } : { cache: 'no-store' })
        .then(r => (r && r.ok ? r.text() : null))
        .then(t => { clearTimeout(timer); fin(t); })
        .catch(() => { clearTimeout(timer); fin(null); });
    });
  }

  /* 基本合理性校验：一年至少 15 个特殊日期，且元旦、国庆必须在内，
     否则说明抓到的页面结构变了（改版 / 抓到别的通知），宁可不写 */
  function autoSane(doc, year) {
    if (!doc || !Array.isArray(doc.days) || doc.days.length < 15) return false;
    const off = Object.create(null);
    doc.days.forEach(d => { if (d.isOffDay) off[d.date] = 1; });
    return !!off[year + '-01-01'] && !!off[year + '-10-01'];
  }

  /* 跑一次。opts: {now, force, year, quiet}
     force=true 用于手动「立即检查」：不看节流、不看 covers */
  async function autoRun(opts) {
    opts = opts || {};
    const now = opts.now || new Date();
    const s = autoState();
    const w = autoWindow(now);
    /* 手动触发时窗口外也给个目标（明年），这样「立即检查」任何月份都有意义 */
    const year = opts.year || (w && w.year) || (opts.force ? now.getFullYear() + 1 : null);
    const force = !!opts.force;

    if (!year) return { status: 'outside', nextOpen: autoNextOpen(now) };
    if (!force && !s.on) return { status: 'off', year: year };
    if (!force && covers(year)) return { status: 'done', year: year };

    const today = keyOf(now);
    const log = autoLog(year);
    if (!force && log.last === today) return { status: 'throttled', year: year, log: log };
    if (force && covers(year) && !opts.year) return { status: 'done', year: year };

    log.tries = (log.tries || 0) + 1;
    log.last = today;
    s.log[String(year)] = log;
    autoSave(s);

    const hit = await autoFind(year, opts.searchMs || 8000);
    if (!hit) { log.note = 'notfound'; autoSave(s); return { status: 'pending', year: year, tries: log.tries }; }

    const html = await timedText(hit.url, opts.textMs || 12000);
    if (!html) { log.note = 'notext'; log.url = hit.url; autoSave(s); return { status: 'fail', year: year, why: 'notext', url: hit.url }; }

    const txt = paperTextOf(html);
    const doc = parsePaper(txt, year);
    if (!autoSane(doc, year)) {
      log.note = 'parse'; log.url = hit.url;
      autoSave(s);
      return { status: 'fail', year: year, why: 'parse', url: hit.url, days: doc && doc.days ? doc.days.length : 0 };
    }

    const r = merge([{ year: year, days: doc.days }]);
    log.okAt = Date.now(); log.note = 'ok'; log.url = hit.url; log.days = doc.days.length;
    s.log[String(year)] = log;
    autoSave(s);
    return {
      status: 'ok', year: year, days: doc.days.length, sections: doc.sections,
      url: hit.url, list: doc.days, merged: r
    };
  }

  function autoReset(year) {
    const s = autoState();
    if (year) delete s.log[String(year)];
    else s.log = {};
    autoSave(s);
  }

  loadExtra();
  rebuild();

  return {
    WEEK_CN: WEEK_CN,
    info: info, isRest: isRest, isWork: isWork, nameOf: nameOf,
    shortName: shortName,
    nextWorkday: nextWorkday, prevWorkday: prevWorkday, shiftWorkdays: shiftWorkdays,
    workdaysOf: workdaysOf, workdaysBetween: workdaysBetween, restInfo: restInfo,
    upcoming: upcoming, coverage: coverage, covers: covers, paperOf: paperOf,
    fetchYear: fetchYear, merge: merge, reset: reset,
    parsePaper: parsePaper, paperDates: paperDates, paperTextOf: paperTextOf,
    keyOf: keyOf, dateOf: dateOf,
    /* 自动获取（每年 11–12 月每天试一次，拿到即停） */
    auto: {
      state: autoState, setOn: autoSetOn, status: autoStatus, run: autoRun,
      window: autoWindow, nextOpen: autoNextOpen, searchUrl: autoSearchUrl,
      find: autoFind, sane: autoSane, reset: autoReset
    }
  };
});
