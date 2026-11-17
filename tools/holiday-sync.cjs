#!/usr/bin/env node
/* ============================================================================
 * holiday-sync.cjs —— 一键把新一年的放假安排写进 holidays.js（真·自动化）
 *
 * 和 NateScarlet/holiday-cn 走同一条路，但只依赖国务院自己的站：
 *   1. 政府网检索接口（sousuo.www.gov.cn/search-gov/data）按「假期 YYYY +
 *      国办发明电 + 国务院办公厅 + 通知」搜出公告 URL；
 *   2. 抓公告网页，从 id="UCAP-CONTENT" 里剥出正文；
 *   3. 用 holidays.js 里的 parsePaper() 解析「X月X日放假 / X月X日上班」；
 *   4. 与内置数据比对，只在新年份（或 --force 覆盖）时改 holidays.js。
 *
 * 用法：
 *   node tools/holiday-sync.cjs                # 试明年 / 今年 / 后年，有新的就写
 *   node tools/holiday-sync.cjs --year 2028    # 只处理某一年
 *   node tools/holiday-sync.cjs --dry          # 只看结果，不改文件
 *   node tools/holiday-sync.cjs --force        # 该年已存在也覆盖（数据被更正时用）
 *   node tools/holiday-sync.cjs --auto         # 按「11 月起每天一次、拿到就停」的规则跑一次
 *
 * 注意：页面里的「自动获取」已经能做到全自动（见 holidays.js 的 auto 模块），
 * 这条命令只是给「不开页面也想更新内置数据」的场景用的；--auto 让它也遵守
 * 同一套窗口与节流规则，可以挂在任意调度器上反复调用而不会重复打政府网。
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HOL_FILE = path.join(ROOT, 'holidays.js');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SEARCH = 'https://sousuo.www.gov.cn/search-gov/data';

const HolidayCN = require(HOL_FILE);

const argv = process.argv.slice(2);
const has = f => argv.includes(f);
const optYear = (() => {
  const i = argv.indexOf('--year');
  return i >= 0 ? Number(argv[i + 1]) : 0;
})();
const DRY = has('--dry');
const FORCE = has('--force');
const AUTO = has('--auto');
const AUTO_STATE = path.join(ROOT, '.workbuddy', 'holiday-auto-node.json');

const pad2 = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
function readAutoState() {
  try { return JSON.parse(fs.readFileSync(AUTO_STATE, 'utf8')) || {}; } catch (e) { return {}; }
}
function markAuto(year, note, days) {
  if (!AUTO) return;
  const st = readAutoState();
  const prev = st[year] || {};
  st[year] = {
    last: todayStr(), note: note, days: days || 0,
    tries: (prev.tries || 0) + 1, at: new Date().toISOString()
  };
  try {
    fs.mkdirSync(path.dirname(AUTO_STATE), { recursive: true });
    fs.writeFileSync(AUTO_STATE, JSON.stringify(st, null, 2), 'utf8');
  } catch (e) { /* 状态文件写不了不影响主流程 */ }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const stripTags = s => String(s || '').replace(/<[^>]*>/g, '');

function log(...a) { console.log(...a); }

/* 检索公告 URL：t=zhengcelibrary_gw 是「国务院文件」库 */
async function searchPapers(year) {
  const qs = new URLSearchParams({
    t: 'zhengcelibrary_gw', p: '0', n: '5', q: '假期 ' + year,
    pcodeJiguan: '国办发明电', puborg: '国务院办公厅', filetype: '通知', sort: 'pubtime'
  });
  const r = await fetch(SEARCH + '?' + qs, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('检索接口 HTTP ' + r.status);
  const j = await r.json();
  if (j.code === 1001) return [];                     // 无匹配：该年公告还没发布
  if (j.code !== 200) throw new Error('检索接口返回 ' + j.code + '：' + j.msg);
  const list = (j.searchVO && j.searchVO.listVO) || [];
  return list
    .map(i => ({ title: stripTags(i.title), url: i.url, time: i.pubtimeStr || '' }))
    .filter(i => i.url && /部分节假日安排/.test(i.title) && i.title.includes(String(year)));
}

async function fetchPaperText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error('公告页 HTTP ' + r.status);
  const html = await r.text();
  const txt = HolidayCN.paperTextOf(html);
  if (!txt) throw new Error('公告页里没找到 UCAP-CONTENT 正文');
  return txt;
}

/* 生成与现有 DATA 同款排版的年份块：每行 3 条 */
function blockOf(year, paper, days) {
  const lines = [];
  for (let i = 0; i < days.length; i += 3) {
    lines.push('      ' + days.slice(i, i + 3).map(d =>
      "['" + d.date + "', '" + String(d.name).replace(/'/g, "\\'") + "', " + (d.isOffDay ? 1 : 0) + ']'
    ).join(', ') + ',');
  }
  /* 最后一行也保留逗号：和现有多行数组的排版一致，回写时 diff 才干净 */
  return '    ' + year + ': {\n' +
    "      paper: '" + paper + "',\n" +
    '      days: [\n' + lines.join('\n') + '\n      ]\n' +
    '    }';
}

function writeYear(year, paper, days) {
  let src = fs.readFileSync(HOL_FILE, 'utf8');
  /* 仓库文件是 CRLF，先统一成 LF 再改、写完还原，否则正则会被 \r 卡住 */
  const crlf = src.includes('\r\n');
  src = src.replace(/\r\n/g, '\n');
  const exists = new RegExp('\\n    ' + year + ': \\{').test(src);

  if (exists && !FORCE) {
    const have = currentCount(year);
    log('  · ' + year + ' 年已内置（' + have + ' 天），跳过。想用抓到的数据覆盖请加 --force');
    return false;
  }
  if (DRY) { log('  · --dry：不写文件'); return false; }

  const block = blockOf(year, paper, days);
  if (exists) {
    /* 整体替换该年块：从 "    YYYY: {" 到下一个 "    }"（后面紧跟逗号或对象结束） */
    const re = new RegExp('\\n    ' + year + ': \\{[\\s\\S]*?\\n    \\}(?=,|\\n  \\};)');
    if (!re.test(src)) throw new Error('找到了 ' + year + ' 年却没法定位它的块，请手工处理');
    src = src.replace(re, '\n' + block);
  } else {
    /* 追加到 DATA 末尾：最后一年的 "}" 补逗号，再插新块 */
    const anchor = '\n  };\n\n  const INDEX';
    const at = src.indexOf(anchor);
    if (at < 0) throw new Error('holidays.js 结构和预期不一样，没找到 DATA 结束标记');
    const head = src.slice(0, at).replace(/\n    \}$/, '\n    },');
    src = head + '\n' + block + src.slice(at);
  }
  if (crlf) src = src.replace(/\n/g, '\r\n');
  fs.writeFileSync(HOL_FILE, src, 'utf8');
  log('  · 已写入 holidays.js');
  return true;
}

function currentCount(year) {
  let n = 0;
  for (let m = 0; m < 12; m++) {
    const daysInMonth = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const i = HolidayCN.info(HolidayCN.keyOf(new Date(year, m, d)));
      if (i && (i.kind === 'holiday' || i.kind === 'makeup')) n++;
    }
  }
  return n;
}

function diffOf(year, days) {
  const want = new Set(days.map(d => d.date + (d.isOffDay ? 'R' : 'W')));
  const have = new Set();
  for (let m = 0; m < 12; m++) {
    const daysInMonth = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const k = HolidayCN.keyOf(new Date(year, m, d));
      const i = HolidayCN.info(k);
      if (i && i.kind === 'holiday') have.add(k + 'R');
      else if (i && i.kind === 'makeup') have.add(k + 'W');
    }
  }
  return {
    add: [...want].filter(x => !have.has(x)),
    del: [...have].filter(x => !want.has(x))
  };
}

(async () => {
  const now = new Date();
  const thisY = now.getFullYear();
  let targets = optYear ? [optYear] : [thisY + 1, thisY, thisY + 2];

  /* --auto：和页面里的自动获取同一套规则 —— 11 月起每天一次，拿到就停 */
  if (AUTO) {
    /* 显式指定 --year 时以它为准，只保留「每天一次」的节流 */
    const w = optYear ? { year: optYear, phase: 'manual' } : HolidayCN.auto.window(now);
    if (!w) {
      log('不在自动检查窗口（每年 11/1 – 次年 2 月底），跳过。');
      log('想现在强跑：去掉 --auto，或加 --year YYYY。');
      return;
    }
    if (HolidayCN.covers(w.year)) { log(w.year + ' 年数据已就绪，不用再抓（拿到就停）。'); return; }
    const st = readAutoState();
    const today = todayStr();
    if (st[w.year] && st[w.year].last === today) {
      log('今天（' + today + '）已经查过 ' + w.year + ' 年公告了，明天再试。');
      return;
    }
    targets = [w.year];
    log('自动模式：目标 ' + w.year + ' 年（累计尝试 ' + ((st[w.year] && st[w.year].tries) || 0) + ' 次）');
  }

  log('目标年份：' + targets.join('、') + (DRY ? '（--dry 试运行）' : '') + '\n');

  let wrote = 0;
  for (const year of targets) {
    log('== ' + year + ' 年');
    let list = [];
    try {
      list = await searchPapers(year);
    } catch (e) {
      log('  ✗ 检索失败：' + e.message);
      continue;
    }
    if (!list.length) {
      log('  · 未找到「' + year + ' 年部分节假日安排的通知」—— 公告还没发布（一般 11 月前后）');
      markAuto(year, 'notfound', 0);
      continue;
    }
    const hit = list[0];
    log('  · 公告：' + hit.title + (hit.time ? '（' + hit.time + '）' : ''));
    log('    ' + hit.url);

    let txt;
    try { txt = await fetchPaperText(hit.url); } catch (e) { log('  ✗ 抓正文失败：' + e.message); continue; }
    const doc = HolidayCN.parsePaper(txt, year);
    if (!doc.days.length) { log('  ✗ 正文里没解析出日期（页面结构可能变了）'); markAuto(year, 'parse', 0); continue; }
    const off = doc.days.filter(d => d.isOffDay).length;
    log('  · 解析：' + doc.sections + ' 个节日、' + doc.days.length + ' 个日期（休 ' + off + ' / 补班 ' + (doc.days.length - off) + '）');
    log('  · 月份分布：' + doc.days.map(d => d.date.slice(5)).join(' '));

    const cmp = diffOf(year, doc.days);
    if (cmp.add.length || cmp.del.length) {
      log('  · 与现有判断相比：' + (cmp.add.length ? '多出 ' + cmp.add.join('、') : '') +
        (cmp.del.length ? (cmp.add.length ? '；' : '') + '缺少 ' + cmp.del.join('、') : ''));
    } else if (currentCount(year)) {
      log('  · 与现有判断完全一致');
    }

    try {
      if (writeYear(year, hit.url, doc.days)) wrote++;
      markAuto(year, 'ok', doc.days.length);
    } catch (e) { log('  ✗ 写文件失败：' + e.message); }
    await sleep(300);
  }

  if (wrote) {
    log('\n校验 holidays.js 语法…');
    require('child_process').execFileSync(process.execPath, ['--check', HOL_FILE], { stdio: 'inherit' });
    delete require.cache[require.resolve(HOL_FILE)];
    const fresh = require(HOL_FILE);
    log('重新加载后：' + JSON.stringify(fresh.coverage()));
  }
  log('\n完成。' + (wrote ? '共写入 ' + wrote + ' 个年份。' : '没有需要写入的年份。'));
})().catch(e => { console.error('\n失败：', e); process.exit(1); });
