/* 新增安排：日期框下的「本周日历」与选到上周/更早的「可能选错时间」提示 回归
 * 起因：原生 date 弹窗只能看一个月，「本周五」很容易被点成上一周的周五（12-11 vs 12-18），
 *       排完到工作安排那一周又看不到，才会以为「转安排丢了」。
 * 覆盖：
 *   1) 新增安排弹窗日期框下有一条本周日历：周一到周日 7 格、今天高亮、当前周区间可见；
 *   2) 选中的那天描边（is-sel），点日历某天直接改日期且周几 / 本周提示跟着刷新；
 *   3) 选到上周 / 更早：日期提示写「可能选错时间」并标 is-wrongweek（橙色加粗底）；
 *   4) 选到本周 / 下周：本周中性、下周中性提示（不误报为错误）；
 *   5) 已复核锁定的日期框：本周日历整条不渲染，无从绕过锁定改工时口径；
 *   6) 全程无脚本错误。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8923, CDP = 8936;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planweek-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = evm => {
      const m = JSON.parse(evm.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 900) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__pwErr = [];
      window.addEventListener('error', e => window.__pwErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__pwErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------------- 0. 造数据：本周一 / 上周同一星期 / 两周一前 / 下周一 ---------------- */
    const seeded = await ev(`(() => {
      const today = todayKey(), d0 = fromKey(today);
      const mon = mondayOf(d0), idx = (d0.getDay() + 6) % 7;
      return {
        today,
        mon: toKey(mon),
        sun: toKey(addDays(mon, 6)),
        lastSameDay: toKey(addDays(mon, -7 + idx)),
        twoWeeksAgo: toKey(addDays(mon, -14 + idx)),
        thisDay: toKey(addDays(mon, idx)),
        nextMon: toKey(addDays(mon, 7)),
        weekdayName: WEEK_NAMES[idx]
      };
    })()`);

    /* ---------------- 1. 打开新增安排：本周日历条结构 ---------------- */
    const strip = await ev(`(async () => {
      state.view = 'calendar'; render();
      openPlanModal(null, ${JSON.stringify(seeded.today)});
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formPlan');
      const box = f && f.querySelector('[data-plan-weekstrip]');
      const days = box ? Array.from(box.querySelectorAll('.pw-day')) : [];
      return {
        open: !!f,
        hasStrip: !!box,
        count: days.length,
        labels: days.map(d => d.querySelector('.pw-dow').textContent),
        nums: days.map(d => Number(d.querySelector('.pw-num').textContent)),
        todayCount: days.filter(d => d.classList.contains('is-today')).length,
        selCount: days.filter(d => d.classList.contains('is-sel')).length,
        head: box ? box.querySelector('.pw-head').textContent : '',
        dateVal: f && f.querySelector('input[name="date"]').value,
        hint: f && f.querySelector('#planDateHint').textContent,
        wrongweek: f && f.querySelector('#planDateHint').classList.contains('is-wrongweek')
      };
    })()`);
    check(strip.open && strip.hasStrip, '新增安排弹窗里有「本周日历」条');
    check(strip.count === 7, '本周日历正好 7 格（周一到周日）：' + strip.count);
    check(JSON.stringify(strip.labels) === JSON.stringify(['一', '二', '三', '四', '五', '六', '日']),
      '7 格依次标 一~日：' + JSON.stringify(strip.labels));
    check(strip.todayCount === 1, '今天恰好高亮 1 格：' + strip.todayCount);
    check(/本周/.test(strip.head) && /–|-/.test(strip.head), '日历条头显示「本周 + 区间」：' + strip.head);
    check(strip.dateVal === seeded.today, '日期框默认今天：' + strip.dateVal);
    check(strip.selCount === 1, '选中的今天描边 1 格：' + strip.selCount);
    check(!strip.wrongweek && /本周/.test(strip.hint || ''),
      '选本周时提示写「本周」且不报「可能选错时间」：' + JSON.stringify([strip.hint, strip.wrongweek]));

    /* ---------------- 2. 点日历条上的上周同一星期：日期改掉 + 提示报「可能选错时间」 ---------------- */
    const last = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const day = Array.from(f.querySelectorAll('.pw-day')).find(b => b.dataset.date === ${JSON.stringify(seeded.lastSameDay)});
      /* 上周那天不在当前周条上，先把日期框直接改到那天，验证提示 */
      const inp = f.querySelector('input[name="date"]');
      inp.value = ${JSON.stringify(seeded.lastSameDay)};
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const hint = f.querySelector('#planDateHint');
      return {
        hasBtn: !!day,
        val: inp.value,
        hint: hint.textContent,
        wrongweek: hint.classList.contains('is-wrongweek'),
        color: getComputedStyle(hint).color,
        weight: getComputedStyle(hint).fontWeight,
        selInStrip: f.querySelectorAll('.pw-day.is-sel').length
      };
    })()`);
    check(/上周/.test(last.hint) && /可能选错时间/.test(last.hint),
      '选到上周同一星期：提示写「上周 / 可能选错时间」：' + last.hint);
    check(last.wrongweek, '提示带 is-wrongweek 类（橙色加粗底）');
    check(Number(last.weight) >= 700, '警示态字重加粗：' + last.weight);
    check(last.val === seeded.lastSameDay, '日期按选中的上周那天保留，不擅自改写数据');
    check(last.selInStrip === 0, '选到上周时本周条上没有描边格（直观看出不在本周）');

    /* ---------------- 3. 选到两周前：也报「可能选错时间」 ---------------- */
    const older = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      inp.value = ${JSON.stringify(seeded.twoWeeksAgo)};
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const hint = f.querySelector('#planDateHint');
      return { hint: hint.textContent, wrongweek: hint.classList.contains('is-wrongweek') };
    })()`);
    check(/周前/.test(older.hint) && /可能选错时间/.test(older.hint) && older.wrongweek,
      '选到两周前：提示写「N 周前 / 可能选错时间」并标橙：' + older.hint);

    /* ---------------- 4. 点日历条上的某天：直接改日期 + 提示回到本周 ---------------- */
    /* 警示态在浅色 / 深色两套主题下都要有足够对比度（沿用语义令牌，随主题换肤） */
    const contrast = await ev(`(() => {
      const lum = c => {
        const s = String(c);
        /* getComputedStyle 可能给 color(srgb 0..1) 或 rgb(0..255)，用拆词兼容两种，不用正则（模板字符串里反斜杠会被吃掉） */
        const nums = s.replace(/[^0-9. ]/g, ' ').trim().split(/ +/).filter(Boolean).map(Number).filter(n => !isNaN(n));
        if (nums.length < 3) return null;
        const isSrgb = s.indexOf('srgb') >= 0;
        const [r, g, b] = nums.slice(0, 3).map(v => isSrgb ? v : v / 255)
          .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return x == null || y == null ? 0 : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const hint = document.querySelector('#formPlan #planDateHint');
      const read = () => ({ fg: getComputedStyle(hint).color, bg: getComputedStyle(hint).backgroundColor, r: ratio(getComputedStyle(hint).color, getComputedStyle(hint).backgroundColor) });
      const root = document.documentElement;
      const prevTone = root.dataset.tone || 'light', prevTheme = root.dataset.theme || 'daylight';
      const light = read();
      /* 深色基调要和深色主题一起设（真实切换由 applyTheme 同时写 theme + tone），
         只改 tone 会拿到浅色主题的 surface，不是用户实际会看到的组合 */
      root.dataset.theme = 'midnight'; root.dataset.tone = 'dark';
      const dark = read();
      root.dataset.tone = prevTone; root.dataset.theme = prevTheme;
      return { light: light.r, dark: dark.r };
    })()`);
    check(contrast.light >= 4.5 && contrast.dark >= 4.5,
      '「可能选错时间」两套主题对比度都 ≥4.5：' + JSON.stringify([contrast.light.toFixed(2), contrast.dark.toFixed(2)]));

    const click = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const target = ${JSON.stringify(seeded.thisDay)};
      const day = Array.from(f.querySelectorAll('.pw-day')).find(b => b.dataset.date === target);
      day.click();
      const inp = f.querySelector('input[name="date"]');
      const hint = f.querySelector('#planDateHint');
      return {
        val: inp.value,
        hint: hint.textContent,
        wrongweek: hint.classList.contains('is-wrongweek'),
        sel: day.classList.contains('is-sel'),
        dows: hint.textContent
      };
    })()`);
    check(click.val === seeded.thisDay, '点日历某天直接把日期框改成那天：' + click.val);
    check(/本周/.test(click.hint) && !click.wrongweek && click.sel,
      '点本周某天后提示回到「本周」、取消橙色、该格描边：' + JSON.stringify([click.hint, click.wrongweek, click.sel]));
    check(new RegExp(seeded.weekdayName).test(click.hint), '提示同步写出周几：' + click.hint);

    /* ---------------- 4b. 本周日历条 ‹ / › 翻周 + 今天复位 ---------------- */
    const shift = await ev(`(() => {
      const read = () => {
        const box = document.querySelector('#formPlan [data-plan-weekstrip]');
        return { label: box.querySelector('.pw-label').textContent,
          anchor: box.dataset.anchor,
          first: box.querySelector('.pw-day').dataset.date,
          range: box.querySelector('.pw-range').textContent };
      };
      const base = read();
      document.querySelector('#formPlan [data-action="plan-week-shift"][data-delta="-1"]').click();
      const prev = read();
      document.querySelector('#formPlan [data-action="plan-week-shift"][data-delta="1"]').click();
      document.querySelector('#formPlan [data-action="plan-week-shift"][data-delta="1"]').click();
      const next = read();
      document.querySelector('#formPlan [data-action="plan-week-today"]').click();
      const back = read();
      const inp = document.querySelector('#formPlan input[name="date"]');
      return { base, prev, next, back, val: inp.value };
    })()`);
    check(/本周/.test(shift.base.label) && shift.base.anchor === seeded.mon,
      '日历条默认本周、锚点是本周一：' + JSON.stringify([shift.base.label, shift.base.anchor]));
    check(/上周/.test(shift.prev.label) && shift.prev.first < seeded.mon,
      '点 ‹ 翻到上一周，标题变「上周」、日期前移：' + JSON.stringify([shift.prev.label, shift.prev.first]));
    check(/下周/.test(shift.next.label) && shift.next.first > seeded.mon,
      '点 › 两次翻到下一周，标题变「下周」、日期后移：' + JSON.stringify([shift.next.label, shift.next.first]));
    check(/本周/.test(shift.back.label) && shift.back.anchor === seeded.mon,
      '点「本周」一键回到当前周：' + shift.back.anchor);
    check(shift.val === seeded.thisDay, '翻周只移动日历条，不改日期框：' + shift.val);

    /* ---------------- 4c. 自绘月历：开合 / 整周高亮 / 翻月 / 今天 / 点日期 ---------------- */
    const cal = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const slot = f.querySelector('.plan-cal-slot');
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const pop = slot.querySelector('[data-plan-calpop]');
      const cells = Array.from(slot.querySelectorAll('.pc-cell'));
      return {
        opened: !slot.hidden,
        month: pop && pop.dataset.month,
        title: slot.querySelector('.pc-title').textContent,
        cells: cells.length,
        thisWeek: cells.filter(c => c.classList.contains('is-thisweek')).length,
        today: cells.filter(c => c.classList.contains('is-today')).length,
        sel: cells.filter(c => c.classList.contains('is-sel')).length,
        hasFoot: !!slot.querySelector('.pc-foot')
      };
    })()`);
    check(cal.opened && cal.cells === 42, '点日历按钮弹出自绘月历、6 行 42 格：' + JSON.stringify([cal.opened, cal.cells]));
    check(cal.thisWeek === 7, '弹出的日历里本周整周高亮（7 格）：' + cal.thisWeek);
    check(cal.today === 1 && cal.sel === 1, '今天实心、已选描边各 1 格：' + JSON.stringify([cal.today, cal.sel]));
    check(cal.hasFoot && /本周/.test(cal.title || '') === false && /\d{4}年\d{1,2}月/.test(cal.title),
      '顶部显示年月标题、底部有图例：' + cal.title);

    const calNav = await ev(`(() => {
      const slot = document.querySelector('#formPlan .plan-cal-slot');
      const before = slot.querySelector('.pc-title').textContent;
      slot.querySelector('[data-action="plan-cal-month"][data-delta="1"]').click();
      const after = slot.querySelector('.pc-title').textContent;
      const monthKey = slot.querySelector('[data-plan-calpop]').dataset.month;
      slot.querySelector('[data-action="plan-cal-today"]').click();
      const inp = document.querySelector('#formPlan input[name="date"]');
      return { before, after, monthKey, closed: slot.hidden, val: inp.value, hint: document.querySelector('#formPlan #planDateHint').textContent };
    })()`);
    check(calNav.before !== calNav.after, '点 › 翻到下个月，标题变化：' + JSON.stringify([calNav.before, calNav.after]));
    check(calNav.closed && calNav.val === seeded.today && /本周/.test(calNav.hint),
      '点「今天」填今天、关弹窗、提示回本周：' + JSON.stringify([calNav.closed, calNav.val, calNav.hint]));

    const calPick = await ev(`(() => {
      const f = document.getElementById('formPlan');
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const slot = f.querySelector('.plan-cal-slot');
      const target = ${JSON.stringify(seeded.lastSameDay)};
      /* 上个月的格子先翻回去找（lastSameDay 与今天相邻月时可见）；找不到就用本月某天 */
      let cell = Array.from(slot.querySelectorAll('.pc-cell')).find(c => c.dataset.date === target);
      if (!cell) {
        const first = slot.querySelector('[data-plan-calpop]').dataset.month;
        const d = fromKey(first);
        const prevMonth = toKey(new Date(d.getFullYear(), d.getMonth() - 1, 1));
        slot.innerHTML = planCalendarHtml(target, prevMonth);
        cell = Array.from(slot.querySelectorAll('.pc-cell')).find(c => c.dataset.date === target);
      }
      cell.click();
      const inp = f.querySelector('input[name="date"]');
      const hint = f.querySelector('#planDateHint');
      return { val: inp.value, closed: slot.hidden, hint: hint.textContent, wrong: hint.classList.contains('is-wrongweek') };
    })()`);
    check(calPick.val === seeded.lastSameDay && calPick.closed,
      '点月历里某天填入日期并关闭弹窗：' + JSON.stringify([calPick.val, calPick.closed]));
    check(/可能选错时间/.test(calPick.hint) && calPick.wrong,
      '月历选到上周同一天同样触发警示：' + calPick.hint);

    /* ---------------- 4d. 周条与月历联动：翻周条 / 翻月 / 点日共用同一焦点周 ---------------- */
    await ev(`closeModal({ hard: true })`);
    await settle(200);
    const linked = await ev(`(async () => {
      openPlanModal(null, ${JSON.stringify(seeded.today)});
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formPlan');
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const slot = f.querySelector('.plan-cal-slot');
      const read = () => {
        const box = f.querySelector('[data-plan-weekstrip]');
        const pop = slot.querySelector('[data-plan-calpop]');
        return {
          stripAnchor: box.dataset.anchor,
          stripLabel: box.querySelector('.pw-label').textContent,
          calMonth: pop && pop.dataset.month,
          calFocus: pop && pop.dataset.focus,
          band: pop ? Array.from(pop.querySelectorAll('.pc-cell.is-thisweek')).map(c => c.dataset.date) : [],
          legend: slot.querySelector('.pc-foot').textContent,
          val: f.querySelector('input[name="date"]').value
        };
      };
      const base = read();
      /* 周条 ‹ 翻到上周：月历跟着翻月、整周高亮跟到上周，日期框不动 */
      f.querySelector('[data-action="plan-week-shift"][data-delta="-1"]').click();
      const afterStrip = read();
      /* 月历 › 翻月：周条跟着跳到那个月第一周 */
      slot.querySelector('[data-action="plan-cal-month"][data-delta="1"]').click();
      const afterMonth = read();
      /* 月历点某天：日期框与周条都落到那天所在周，弹窗关闭 */
      const md = fromKey(afterMonth.calMonth);
      const target = toKey(new Date(md.getFullYear(), md.getMonth(), 15));
      const cell = Array.from(slot.querySelectorAll('.pc-cell')).find(c => c.dataset.date === target);
      cell.click();
      const afterPick = {
        val: f.querySelector('input[name="date"]').value,
        stripAnchor: f.querySelector('[data-plan-weekstrip]').dataset.anchor,
        stripLabel: f.querySelector('.pw-label').textContent,
        closed: slot.hidden
      };
      return { base, afterStrip, afterMonth, afterPick };
    })()`);
    check(linked.base.stripAnchor === seeded.mon && linked.base.calFocus === seeded.mon,
      '打开时周条与月历同一焦点周：' + JSON.stringify([linked.base.stripAnchor, linked.base.calFocus]));
    check(linked.afterStrip.stripAnchor < linked.base.stripAnchor &&
      linked.afterStrip.calFocus === linked.afterStrip.stripAnchor &&
      linked.afterStrip.band.length === 7 && linked.afterStrip.band[0] === linked.afterStrip.stripAnchor,
      '翻周条 ‹：月历焦点周 / 整周高亮跟着走，日期框不动：' +
      JSON.stringify([linked.afterStrip.stripAnchor, linked.afterStrip.calFocus, linked.afterStrip.band.length, linked.afterStrip.val]));
    check(/上周/.test(linked.afterStrip.stripLabel) && /上周/.test(linked.afterStrip.legend),
      '两处周次文案同步为「上周」：' + JSON.stringify([linked.afterStrip.stripLabel, linked.afterStrip.legend]));
    const monthWeekEnd = (() => {
      const d = new Date(linked.afterMonth.stripAnchor + 'T00:00:00');
      d.setDate(d.getDate() + 6);
      return d.toISOString().slice(0, 10);
    })();
    check(linked.afterMonth.calMonth !== linked.afterStrip.calMonth &&
      linked.afterMonth.stripAnchor <= linked.afterMonth.calMonth && monthWeekEnd >= linked.afterMonth.calMonth,
      '月历翻月：周条跟到包含该月 1 号的那一周：' + JSON.stringify([linked.afterStrip.calMonth, linked.afterMonth.calMonth, linked.afterMonth.stripAnchor]));
    const expectPick = linked.afterMonth.calMonth.slice(0, 7) + '-15';
    const pickEnd = (() => {
      const d = new Date(linked.afterPick.stripAnchor + 'T12:00:00');
      d.setDate(d.getDate() + 6);
      return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    })();
    check(linked.afterPick.val === expectPick && linked.afterPick.closed &&
      linked.afterPick.stripAnchor <= expectPick && pickEnd >= expectPick,
      '点月历某天：日期填入、弹窗关闭、周条落在那天所在周：' + JSON.stringify(linked.afterPick));

    /* ---------------- 4e. 已有安排的日子：两个日历都打点，取消/顺延不标 ---------------- */
    const marked = await ev(`(async () => {
      const pid = (DATA.projects[0] || {}).id || '';
      const mk = (id, date, status) => ({ id, projectId: pid, date, title: id, note: '', status,
        period: 'morning', staff: '', staffIds: [], caseNote: '', leftover: '', kind: '' });
      const t = ${JSON.stringify(seeded.today)}, s = ${JSON.stringify(seeded.sun)}, n = ${JSON.stringify(seeded.nextMon)};
      DATA.plans = []; /* 清掉演示数据，只留本用例造的，断言才稳定 */
      [mk('pw_m1', t, 'todo'), mk('pw_m2', t, 'done'), mk('pw_m3', s, 'todo'),
       mk('pw_cancel', n, 'cancel'), mk('pw_carry', n, 'carry')].forEach(p => {
        DATA.plans = DATA.plans.filter(x => x.id !== p.id); DATA.plans.push(p);
      });
      closeModal({ hard: true });
      await new Promise(r => setTimeout(r, 120));
      openPlanModal(null, t);
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formPlan');
      const stripDots = Array.from(f.querySelectorAll('.pw-day.has-plan'));
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const slot = f.querySelector('.plan-cal-slot');
      const popDots = Array.from(slot.querySelectorAll('.pc-cell.has-plan'));
      const cellOf = date => Array.from(slot.querySelectorAll('.pc-cell')).find(c => c.dataset.date === date);
      return {
        strip: stripDots.map(d => ({ date: d.dataset.date, title: d.title, dot: !!d.querySelector('.pw-plan-dot') })),
        cal: popDots.map(d => ({ date: d.dataset.date, title: d.title, dot: !!d.querySelector('.pc-plan-dot') })),
        todayCell: cellOf(t) ? { cls: cellOf(t).className, title: cellOf(t).title } : null,
        cancelCell: cellOf(n) ? { cls: cellOf(n).className, title: cellOf(n).title } : null,
        legend: slot.querySelector('.pc-foot').textContent,
        keyColor: getComputedStyle(slot.querySelector('.pc-k-plan')).backgroundColor
      };
    })()`);
    const expectedMarks = await ev(`(() => {
      const mon = ${JSON.stringify(seeded.mon)};
      const m = new Map();
      DATA.plans.forEach(p => {
        if (!p || !p.date || p.date < mon || p.date > ${JSON.stringify(seeded.sun)} ||
            ['cancel','carry'].indexOf(p.status) >= 0) return;
        m.set(p.date, (m.get(p.date) || 0) + 1);
      });
      return Array.from(m.entries());
    })()`);
    check(marked.strip.every(x => x.dot) &&
      marked.strip.map(x => x.date).sort().join(',') === expectedMarks.map(x => x[0]).sort().join(','),
      '周条：有安排的每天一个绿点，与数据一致：' + JSON.stringify([marked.strip.map(x => x.date), expectedMarks]));
    check(marked.strip.some(x => new RegExp('当天已有 ' + expectedMarks.find(m => m[0] === x.date)[1] + ' 项安排').test(x.title)),
      '同一天多条安排：tooltip 写明条数：' + JSON.stringify(marked.strip.map(x => x.title)));
    check(marked.cal.some(x => x.date === seeded.today && x.dot) &&
      /当天已有 2 项安排/.test(marked.todayCell.title) && /has-plan/.test(marked.todayCell.cls),
      '月历：今天打点、样式带 has-plan、标题带条数：' + JSON.stringify(marked.todayCell));
    check(!/has-plan/.test(marked.cancelCell.cls) && !/当天已有/.test(marked.cancelCell.title),
      '取消 / 顺延的安排不算「有安排」，不打点：' + JSON.stringify(marked.cancelCell));
    check(/有安排/.test(marked.legend) && /rgb\(/.test(marked.keyColor),
      '月历图例含「有安排」且色块有实际颜色：' + JSON.stringify([marked.legend, marked.keyColor]));

    /* ---------------- 4f. 显式翻周后再开月历：尊重焦点周，不被日期框拽回去 ---------------- */
    const focusKeep = await ev(`(async () => {
      closeModal({ hard: true }); await new Promise(r => setTimeout(r, 120));
      openPlanModal(null, ${JSON.stringify(seeded.today)});
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      /* 手动把日期改到上周（不翻周条）：打开月历时应按日期所在周对齐 */
      inp.value = ${JSON.stringify(seeded.lastSameDay)};
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const aligned = f.querySelector('[data-plan-weekstrip]').dataset.anchor;
      /* 显式翻到再下一周后关掉月历：再打开时应留在那一周 */
      f.querySelector('[data-action="plan-week-shift"][data-delta="1"]').click();
      const shifted = f.querySelector('[data-plan-weekstrip]').dataset.anchor;
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      f.querySelector('[data-action="plan-cal-toggle"]').click();
      const reopened = f.querySelector('[data-plan-weekstrip]').dataset.anchor;
      const calFocus = f.querySelector('[data-plan-calpop]').dataset.focus;
      return { aligned, shifted, reopened, calFocus, val: inp.value };
    })()`);
    const lastMonday = (() => {
      const d = new Date(seeded.lastSameDay + 'T12:00:00');
      d.setDate(d.getDate() - (d.getDay() + 6) % 7);
      return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    })();
    check(focusKeep.aligned === lastMonday,
      '手动改日期到上周：开月历先按那天所在周对齐：' + JSON.stringify([focusKeep.aligned, lastMonday]));
    check(focusKeep.reopened === focusKeep.shifted && focusKeep.calFocus === focusKeep.shifted,
      '显式翻周后重开月历：焦点周保持在翻到的那一周：' + JSON.stringify(focusKeep));

    /* ---------------- 5. 选到下周：中性提示，不误报「可能选错时间」 ---------------- */
    const next = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      inp.value = ${JSON.stringify(seeded.nextMon)};
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const hint = f.querySelector('#planDateHint');
      return { hint: hint.textContent, wrongweek: hint.classList.contains('is-wrongweek') };
    })()`);
    check(/下周/.test(next.hint) && !/可能选错时间/.test(next.hint) && !next.wrongweek,
      '选到下周：提示写「下周」但不误报错误：' + JSON.stringify([next.hint, next.wrongweek]));

    /* ---------------- 6. 锁定的编辑态：不渲染本周日历，日期框不可改 ---------------- */
    await ev(`closeModal({ hard: true })`);
    await settle(200);
    const locked = await ev(`(async () => {
      /* 造一条已完成复核确认的安排：日期 / 时段 / 工时锁定 */
      const pid = (DATA.projects[0] || {}).id || '';
      const p = {
        id: 'pw_locked', projectId: pid, date: todayKey(), title: '锁定测试的安排',
        note: '', status: 'todo', period: 'morning', staff: '', staffIds: [],
        caseNote: '', leftover: '', kind: '', leaveType: 'personal',
        confirmedAt: Date.now()
      };
      DATA.plans = DATA.plans.filter(x => x.id !== p.id); DATA.plans.push(p);
      openPlanModal('pw_locked');
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formPlan');
      const inp = f && f.querySelector('input[name="date"]');
      const box = f && f.querySelector('[data-plan-weekstrip]');
      return { open: !!f, disabled: !!(inp && inp.disabled), hasStrip: !!box };
    })()`);
    check(locked.open && locked.disabled, '已复核确认的安排：日期框禁用');
    check(!locked.hasStrip, '锁定时不渲染本周日历条，无法绕过锁定改日期');

    const errs = await ev(`window.__pwErr`);
    check(Array.isArray(errs) && errs.length === 0, '全程没有脚本错误：' + JSON.stringify(errs));

    console.log('\n新增安排本周日历 + 跨周警示：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
