/* 工作复核 · 打卡「已补卡」
 * 口径：当天确实到了现场、只是漏打卡事后补录 → 选「已补卡」。
 *      它和「已打卡」一样算通过（不拦结算、三项齐了照样自动确认），
 *      但用蓝色单独标出来，月底对账能看出这几天是补的。
 * 覆盖：下拉四态与顺序、写入字段、状态类名与配色、算通过（自动确认 / 不缺打卡）、
 *      KPI 脚注、详情弹窗按钮组、未打卡仍然算缺、文本导出、深色主题、无异常。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8851, CDP = 9386;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-makeup-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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
    /* color-mix 算出来的背景色是 color(srgb 0.9 0.95 1) / rgb(...) 两种形态都有，
       统一拿一个解析器换算成 0-255 三元组再比较 */
    const parseColor = c => {
      const str = String(c == null ? '' : c);
      let m = str.match(/rgba?\(([^)]+)\)/);
      if (m) return m[1].split(/[\s,\/]+/).map(Number).slice(0, 3);
      m = str.match(/color\(srgb\s+([^)]+)\)/);
      if (m) return m[1].split(/[\s\/]+/).map(Number).slice(0, 3).map(v => Math.round(v * 255));
      m = str.match(/#([0-9a-f]{6})/i);
      if (m) return [0, 2, 4].map(i => parseInt(m[1].substr(i, 2), 16));
      return [];
    };
    const settle = (fallback = 500) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__mkErr = [];
      window.addEventListener('error', e => window.__mkErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__mkErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------- 造两条：一条要标补卡、一条留着当「未打卡」对照 ---------- */
    const made = await ev(`(() => {
      const ppl = DATA.people.filter(p => p.type === 'internal');
      const me = ppl[0].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.slots = []; DATA.batches = [];
      DATA.projects.push({ id: 'mk_p1', name: '补卡口径测试项目', code: 'MK-001', managerId: me,
        client: { company: '测试客户公司' }, color: '#2D7FF9', status: 'doing', createdAt: Date.now() });
      const mk = (id, title, checkin) => ({
        id: id, projectId: 'mk_p1', title: title, date: todayKey(), period: 'morning',
        status: 'done', staffIds: [me], staff: personName(me), createdAt: Date.now(),
        dispatchRv: 'yes', hoursRv: 'yes', checkin: checkin
      });
      DATA.plans.push(mk('mk_makeup', '现场漏打卡、事后补录的活', 'pending'));
      DATA.plans.push(mk('mk_nocheck', '确实没去的活', 'no'));
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'day';
      state.reviewDate = todayKey(); state.reviewFilter = 'all';
      render();
      return { me: personName(me) };
    })()`);
    check(!!made.me, '测试数据就位（我=' + made.me + '，两条安排）');
    await settle(600);

    const rowSel = id => `.review-table tbody tr:has(.wk-link[data-id="${id}"])`;

    /* ---------- 1. 下拉里出现了「已补卡」，四态顺序对 ---------- */
    const opts = await ev(`(() => {
      const s = document.querySelector('.review-table select[data-review-key="checkin"][data-review="mk_makeup"]');
      return s ? Array.from(s.options).map(o => ({ v: o.value, t: o.textContent.trim() })) : null;
    })()`);
    check(!!opts && opts.length === 4, '打卡下拉是四态：' + JSON.stringify(opts && opts.map(o => o.t)));
    check(!!opts && opts.map(o => o.t).join('|') === '已打卡|已补卡|未打卡|待确认',
      '顺序为 已打卡 / 已补卡 / 未打卡 / 待确认：' + (opts ? opts.map(o => o.t).join(' / ') : '没找到'));
    check(!!opts && opts[1].v === 'makeup', '「已补卡」的值是 makeup');

    /* ---------- 2. 选「已补卡」→ 写入字段、状态类、按钮文字 ---------- */
    const picked = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'mk_makeup');
      applyReview('mk_makeup', 'checkin', 'makeup');
      render();
      const s = document.querySelector('.review-table select[data-review-key="checkin"][data-review="mk_makeup"]');
      /* 页面上看见的是 .ui-select-btn，原生 select 被 opacity:0 藏着 */
      const btn = s.closest('.ui-select').querySelector('.ui-select-btn');
      const css = getComputedStyle(btn);
      return {
        field: p.checkin,
        sel: s.value,
        cls: btn.className,
        bg: css.backgroundColor, fg: css.color,
        label: s.options[s.selectedIndex].textContent.trim(),
        tag: (s.closest('tr').querySelector('.tag') || {}).textContent || '',
        confirmed: !!p.confirmedAt,
        confirmMode: p.confirmMode || ''
      };
    })()`);
    check(picked.field === 'makeup', '落库字段 checkin=makeup：' + picked.field);
    check(picked.sel === 'makeup' && picked.label === '已补卡', '下拉显示「已补卡」');
    check(/rv-makeup/.test(picked.cls), '可见下拉按钮带上 rv-makeup 类：' + picked.cls);
    const mk = parseColor(picked.bg);
    check(mk.length >= 3 && mk[2] - mk[0] >= 10, '补卡底色偏蓝：rgb(' + mk.join(',') + ')');

    /* ---------- 3. 补卡也算通过：三项齐 → 自动确认 ---------- */
    check(picked.confirmed === true && picked.confirmMode === 'auto',
      '派单/工时已是「已」，打卡选补卡后自动确认：' + JSON.stringify({ c: picked.confirmed, m: picked.confirmMode }));

    const state3 = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'mk_makeup');
      const st = reviewStats([p]);
      const sst = settleStats([p]);
      const link = document.querySelector('.review-table .wk-link[data-id="mk_makeup"]');
      const tr = link && link.closest('tr');
      const cellEl = tr && tr.querySelector('.wk-confirm');
      const cell = cellEl ? cellEl.textContent.replace(/\\s+/g, ' ') : '(没有确认格)';
      return { checkinOk: checkinOk(p), miss: confirmMissing(p), bad: st.bad, ready: st.ready,
        makeup: st.checkin.makeup, yes: st.checkin.yes, missCheckin: sst.miss.checkin,
        atRisk: sst.hoursAtRisk, cell: cell.trim(), rvOk: SettleCore.rvOk('checkin', 'makeup') };
    })()`);
    check(state3.rvOk === true && state3.checkinOk === true, 'rvOk / checkinOk 都认「已补卡」为通过');
    check(state3.miss.length === 0 && state3.bad === 0, '补卡不算缺口：' + JSON.stringify(state3.miss));
    check(state3.missCheckin === 0 && state3.atRisk === 0, '结算侧缺打卡 0 条、工时不打风险标记');
    check(state3.makeup === 1 && state3.yes === 1, 'reviewStats 里打卡过了 1 条、其中补卡 1 条');
    check(/已确认/.test(state3.cell), '复核确认格显示「已确认」：' + state3.cell);

    /* ---------- 4. 「未打卡」那条仍算缺口、仍是红色 ---------- */
    const noState = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'mk_nocheck');
      const s = document.querySelector('.review-table select[data-review-key="checkin"][data-review="mk_nocheck"]');
      const btn = s.closest('.ui-select').querySelector('.ui-select-btn');
      const bg = getComputedStyle(btn).backgroundColor;
      const st = reviewStats([p]), sst = settleStats([p]);
      return { cls: btn.className, bg: bg, bad: st.bad, missCheckin: sst.miss.checkin, label: s.options[s.selectedIndex].textContent.trim() };
    })()`);
    check(/rv-no/.test(noState.cls) && noState.label === '未打卡', '「未打卡」还是红的：' + noState.cls);
    check(noState.bad === 1 && noState.missCheckin === 1, '「未打卡」仍算缺口（缺打卡 1 条）');
    const noBg = parseColor(noState.bg);
    check(noBg.length >= 3 && noBg[0] - noBg[2] >= 6, '未打卡底色偏红：' + noState.bg);

    /* ---------- 5. KPI 卡：缺打卡 0 条，脚注写出补卡 1 条 ---------- */
    const kpi = await ev(`(() => {
      state.reviewFilter = 'all'; render();
      const cards = Array.from(document.querySelectorAll('.stat-card')).map(c => c.textContent.replace(/\\s+/g, ' ').trim());
      return cards;
    })()`);
    const missCard = (kpi || []).find(t => /^缺打卡/.test(t)) || '';
    /* 这一屏里还有一条真没打卡的：缺打卡 1 条 = 它，补卡的那条不能算进去 */
    check(/缺打卡\s*1\s*条/.test(missCard), 'KPI「缺打卡」只数真正没打卡的 1 条：' + missCard);
    check(/补卡 1 条/.test(missCard), 'KPI 脚注写明「补卡 1 条」：' + missCard);

    /* ---------- 6. 详情弹窗的打卡按钮组也是四态，选中项高亮为蓝 ---------- */
    const modal = await ev(`(async () => {
      openReviewModal('mk_makeup');
      await new Promise(r => setTimeout(r, 250));
      const btns = Array.from(document.querySelectorAll('#modalLayer .seg-review button[data-key="checkin"]'));
      const act = btns.find(b => b.classList.contains('active'));
      const out = { n: btns.length, texts: btns.map(b => b.textContent.trim()),
        active: act ? act.textContent.trim() : '', cls: act ? act.className : '',
        locked: btns.every(b => b.disabled) };
      closeModal({ hard: true });
      return out;
    })()`);
    check(modal.n === 4 && modal.texts.join('|') === '已打卡|已补卡|未打卡|待确认',
      '详情弹窗四态齐全：' + (modal.texts || []).join(' / '));
    check(modal.active === '已补卡' && /rv-makeup/.test(modal.cls), '详情弹窗里选中的是「已补卡」（蓝色高亮）');
    check(modal.locked === true, '已确认的行在详情里锁定，不能改');

    /* ---------- 7. 对外展示：文本导出写「已补卡」，不再是两本账 ---------- */
    const text = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'mk_makeup');
      return { rv: reviewStateText(p, 'checkin'), label: rvLabel('checkin', 'makeup') };
    })()`);
    check(text.rv === '已补卡' && text.label === '已补卡', '导出 / 展示取到「已补卡」：' + text.rv);

    /* ---------- 8. 深色主题下补卡签仍然看得清（字色不糊进底色） ---------- */
    const dark = await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme('midnight', true);
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.plans.find(x => x.id === 'mk_makeup');
      p.confirmedAt = null; p.confirmMode = '';   // 解锁后才能再渲染成可编辑下拉
      render();
      await new Promise(r => setTimeout(r, 300));
      const s = document.querySelector('.review-table select[data-review-key="checkin"][data-review="mk_makeup"]');
      const btn = s.closest('.ui-select').querySelector('.ui-select-btn');
      const cs = getComputedStyle(btn);
      return { cls: btn.className, bg: cs.backgroundColor, fg: cs.color, val: s.value };
    })()`);
    check(/rv-makeup/.test(dark.cls) && dark.val === 'makeup', '深色主题下仍是「已补卡」，类名与取值不变');
    check(!!dark.fg && dark.fg !== dark.bg, '深色下字色与底色不同（可读）：' + dark.fg + ' on ' + dark.bg);

    /* ---------- 9. 其它露脸的地方：周表小圆点写「补」、编辑安排的复核条写「打卡 已补卡」 ---------- */
    const others = await ev(`(async () => {
      const p = DATA.plans.find(x => x.id === 'mk_makeup');
      const strip = reviewStripOfPlan(p);
      state.view = 'calendar'; render();
      await new Promise(r => setTimeout(r, 500));
      const pill = document.querySelector('.week-table .rv-pill.rv-makeup');
      return { stripText: (strip.match(/打卡\\s*已补卡/) || [''])[0], stripCls: /rv-makeup/.test(strip),
        pill: pill ? pill.textContent.trim() : '(周表里没找到)', pillTitle: pill ? pill.getAttribute('title') : '' };
    })()`);
    check(others.stripCls && others.stripText === '打卡 已补卡', '编辑安排的复核条写「打卡 已补卡」：' + others.stripText);
    check(others.pill === '补' && /已补卡/.test(others.pillTitle),
      '工作安排周表的小圆点显示「补」并标注已补卡：' + others.pill + ' / ' + others.pillTitle);

    const errors = await ev(`window.__mkErr || []`);
    check(!errors.length, '全程没有未捕获异常：' + JSON.stringify(errors));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message ? e.message : e));
  } finally {
    console.log('\n==============================');
    console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  }
})();
