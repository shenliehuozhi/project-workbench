/* 报销 · 两张核对（金额 / 地理位置）回归
 *
 * ① 上传报销单后要核对金额：报销单上的数 ≠ 之前识别出来的发票合计，必须当场提醒，
 *    提单前还要再确认一次；对得上就不打扰。
 * ② 行程要能记住地理位置：地名换成坐标存进行程里，全部行程画在同一张地图上（点一行聚焦那一段）；
 *    没配高德 key 时不许空着，要给「在高德地图打开」的兜底链接。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据，也不联网。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8995, CDP = 8996;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-expverify-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文未就绪 */ }
    await sleep(150);
  }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const consoleErrors = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        consoleErrors.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    const seeded = await ev(`(() => {
      const inv = (n, amt) => ({ id: 'i' + n, no: 'INV' + n, date: '2026-12-01', amount: amt,
        seller: '', source: 'manual', fileName: '', attId: '', raw: '', createdAt: Date.now() });
      const mk = (id, extra) => Object.assign({
        id, title: '核对 · ' + id, date: '2026-12-01', amount: 150, category: 'travel',
        projectId: '', note: '', status: 'submit', invoiceNo: '', invoiceDate: '', invoiceAmount: 150,
        reportNo: '', submitDate: '', printDate: '', approveResult: '', paidDate: '', paidAmount: '', paidNote: '',
        approver: '', department: '', items: [],
        invoices: [inv(id + 'a', 100), inv(id + 'b', 50)],
        trips: [], createdAt: Date.now(), updatedAt: Date.now()
      }, extra || {});
      DATA.expenses = [
        /* 铁路票的行程挂在发票上（isTripDoc=false，不进 e.trips）：这是用户「票上有行程、地图却看不到」的场景 */
        mk('V_SUB', { invoices: [
          Object.assign(inv('V_SUBa', 65), { trip: { from: '广州南站', to: '明珠站', date: '2026-08-24',
            time: '08:46', code: 'C7619', codeType: 'train' } }),
          inv('V_SUBb', 85)
        ] }),
        mk('V_TRIP', { trips: [
          { id: 'T1', from: '广州南站', to: '深圳北站', date: '2026-08-24', time: '08:46',
            code: 'G1001', codeType: 'train', kind: 'train', seat: '二等座', passenger: '',
            amount: 0, asInvoice: false, source: 'ocr', fileName: '', attId: '', raw: '' },
          { id: 'T2', from: '金融高新区', to: '嘉禾望岗', date: '2026-04-30', time: '17:34',
            code: '', codeType: 'metro', kind: 'metro', seat: '', passenger: '',
            amount: 5.6, asInvoice: false, source: 'ocr', fileName: '', attId: '', raw: '' }
        ] })
      ];
      save();
      state.view = 'expense'; state.expenseStatus = 'all'; render();
      return DATA.expenses.length;
    })()`);
    check(seeded === 2, '两笔核对记录就位');

    /* ---------- ① 金额核对（纯函数） ---------- */
    const gaps = await ev(`(() => {
      const g = Expense.expAmountGap;
      const fmt = x => x ? { diff: x.diff, more: x.more, text: x.text } : null;
      return { same: fmt(g(150, 150)), docMore: fmt(g(150, 180)), invMore: fmt(g(150, 120)),
        noInv: fmt(g(0, 150)), near: fmt(g(150, 150.001)) };
    })()`);
    check(gaps.same === null && gaps.near === null, '金额一致（或差不到一分）时不提醒');
    check(gaps.docMore && gaps.docMore.more === 'doc' && /报销单多 ¥30\.00/.test(gaps.docMore.text),
      '报销单金额更大时说清「报销单多」：' + JSON.stringify(gaps.docMore));
    check(gaps.invMore && gaps.invMore.more === 'inv' && /发票多 ¥30\.00/.test(gaps.invMore.text),
      '发票合计更大时说清「发票多」：' + JSON.stringify(gaps.invMore));
    check(gaps.noInv === null, '一边没金额（还没识别发票）时不做比较，不吓人');

    /* ---------- ② 详情里摆出报销单金额 ---------- */
    const detail = await ev(`(() => {
      const e = Expense.expenseById('V_SUB');
      e.reportAmount = 120;
      Expense.openExpenseDetail('V_SUB');
      const rows = Array.from(document.querySelectorAll('.exp-detail-row')).map(r => ({
        k: (r.querySelector('span') || {}).textContent || '', v: (r.querySelector('b') || {}).textContent || '',
        bad: !!(r.querySelector('.exp-bad')), diff: (r.querySelector('.exp-detail-diff') || {}).textContent || ''
      }));
      const hit = rows.find(r => /报销单金额/.test(r.k));
      closeModal();
      return hit || null;
    })()`);
    check(detail && /¥120\.00/.test(detail.v) && detail.bad && /差 ¥30\.00/.test(detail.diff),
      '详情里报销单金额与发票合计不一致时标红并写出差额：' + JSON.stringify(detail));

    /* ---------- ③ 提单前金额对不上要再确认一次 ---------- */
    const guarded = await ev(`(async () => {
      const e = Expense.expenseById('V_SUB');
      Object.assign(e, { status: 'submit', submitDate: '', reportNo: '', reportAmount: '' });
      save(); render();
      document.querySelector('[data-action="expense-submit"][data-id="V_SUB"]').click();
      await new Promise(r => setTimeout(r, 200));
      /* 模拟「刚传了一份 120 元的报销单」：动作里会先清空，所以放在打开弹窗之后设 */
      window.__expSubPdf = { amount: 120, reportNo: 'BX-V1', at: Date.now() };
      document.getElementById('expReportNo').value = 'BX-V1';
      document.querySelector('[data-action="expense-do-submit"][data-id="V_SUB"]').click();
      await new Promise(r => setTimeout(r, 250));
      const layer = document.getElementById('confirmLayer');
      const asked = !layer.hidden && /金额/.test(layer.textContent || '');
      const before = Expense.expenseById('V_SUB').status;
      /* 先点取消：状态不能动 */
      document.querySelector('#confirmLayer [data-action="confirm-cancel"]').click();
      await new Promise(r => setTimeout(r, 150));
      const afterCancel = Expense.expenseById('V_SUB').status;
      /* 再来一次，这回确认：按报销单金额提单，并把这个数记下来 */
      document.querySelector('[data-action="expense-do-submit"][data-id="V_SUB"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#confirmLayer [data-action="confirm-ok"]').click();
      await new Promise(r => setTimeout(r, 350));
      const after = Expense.expenseById('V_SUB');
      return { asked, before: before, afterCancel: afterCancel, status: after.status,
        reportAmount: after.reportAmount, reportNo: after.reportNo };
    })()`);
    check(guarded.asked && guarded.before === 'submit' && guarded.afterCancel === 'submit',
      '金额不一致时提单前弹确认，取消就原地不动：' + JSON.stringify(guarded));
    check(guarded.status === 'submitted' && Number(guarded.reportAmount) === 120 && guarded.reportNo === 'BX-V1',
      '确认后按报销单金额提单，并把 120 记进 reportAmount：' + JSON.stringify(guarded));

    /* ---------- ④ 金额对得上就不打扰 ---------- */
    const aligned = await ev(`(async () => {
      const e = Expense.expenseById('V_TRIP');
      e.invoices = [{ id: 'x1', no: 'INV9', date: '', amount: 200, seller: '', source: 'manual',
        fileName: '', attId: '', raw: '', createdAt: Date.now() }];
      save(); render();
      document.querySelector('[data-action="expense-submit"][data-id="V_TRIP"]').click();
      await new Promise(r => setTimeout(r, 200));
      window.__expSubPdf = { amount: 200, reportNo: 'BX-V2', at: Date.now() };
      document.getElementById('expReportNo').value = 'BX-V2';
      document.querySelector('[data-action="expense-do-submit"][data-id="V_TRIP"]').click();
      await new Promise(r => setTimeout(r, 350));
      const layer = document.getElementById('confirmLayer');
      const asked = !layer.hidden;
      const e2 = Expense.expenseById('V_TRIP');
      return { asked: asked, status: e2.status, reportAmount: e2.reportAmount, trips: e2.trips.length };
    })()`);
    check(!aligned.asked && aligned.status === 'submitted' && Number(aligned.reportAmount) === 200,
      '金额对得上直接提单，不弹确认：' + JSON.stringify(aligned));

    /* ---------- ⑤ 从报销单导入：明细对不上 / 发票号记过 要确认 ---------- */
    const imp = await ev(`(async () => {
      const n0 = DATA.expenses.length;
      document.querySelector('[data-action="expense-import"]').click();
      await new Promise(r => setTimeout(r, 200));
      window.__expPdfFields = { reportNo: 'BX-IMP', amount: 300, title: '导入核对', date: '2026-11-01',
        items: [{ type: '交通', date: '2026-11-01', amount: 100, count: 1 }], invoiceNos: ['INV9'] };
      window.__expImportWarn = ['明细合计 ¥100.00 与报销单 ¥300.00 差 ¥200.00'];
      document.getElementById('impReportNo').value = 'BX-IMP';
      document.getElementById('impAmount').value = '300';
      /* 真实流程里这个按钮要等 PDF 解析完才解禁；这里直接放行，测的是保存时的核对 */
      document.getElementById('expPdfSave').disabled = false;
      document.querySelector('[data-action="expense-import-save"]').click();
      await new Promise(r => setTimeout(r, 250));
      const asked = !document.getElementById('confirmLayer').hidden;
      const text = document.getElementById('confirmBody').textContent || '';
      const n1 = DATA.expenses.length;
      document.querySelector('#confirmLayer [data-action="confirm-ok"]').click();
      await new Promise(r => setTimeout(r, 400));
      const made = DATA.expenses.find(x => x.reportNo === 'BX-IMP');
      return { asked: asked, text: text, n0: n0, n1: n1, n2: DATA.expenses.length,
        reportAmount: made && made.reportAmount, amount: made && made.amount };
    })()`);
    check(imp.asked && /明细合计/.test(imp.text) && imp.n1 === imp.n0,
      '导入前把「明细对不上」摊开说，没确认就不建记录：' + JSON.stringify(imp));
    check(imp.n2 === imp.n0 + 1 && Number(imp.reportAmount) === 300 && Number(imp.amount) === 300,
      '确认后建记录，报销单金额单独存在 reportAmount：' + JSON.stringify(imp));

    /* ---------- ⑥ 行程地图：全部行程一张图，不是一段开一张 ---------- */
    const listMap = await ev(`(async () => {
      closeModal();
      state.view = 'expense'; state.expenseStatus = 'all'; render();
      const btn = document.querySelector('[data-action="expense-trip-map"]');
      const badge = btn ? btn.textContent.replace(/\\s+/g, ' ').trim() : '';
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 160));
      const body = document.querySelector('.modal-body.exp-tmap');
      const rows = Array.from(document.querySelectorAll('[data-tmap-row]'));
      const tip = document.querySelector('[data-trip-mapstate]');
      const link = document.querySelector('.modal-foot a[href*="amap.com"]');
      return {
        badge: badge, rows: rows.length, keys: rows.map(r => r.dataset.tmapRow),
        paths: rows.map(r => (r.querySelector('.exp-tmap-path') || {}).textContent || ''),
        nokey: !!(body && body.classList.contains('is-nokey')),
        hasMap: !!document.getElementById('tripMap'),
        tip: tip ? tip.textContent : '', href: link ? link.getAttribute('href') : '',
        title: (document.querySelector('.modal-title') || {}).textContent || '',
        sub: (document.querySelector('.modal-sub') || {}).textContent || ''
      };
    })()`);
    check(/行程地图/.test(listMap.badge) && /3/.test(listMap.badge), '报销工具栏有「行程地图」入口并带段数：' + listMap.badge);
    check(listMap.rows === 3 && listMap.nokey && !listMap.hasMap && /3 段行程/.test(listMap.sub),
      '行程地图把全部行程列进同一张图；没 key 时不摆空画布：' + JSON.stringify(listMap));
    check(/深圳北站/.test(listMap.paths.join(' ')) && /嘉禾望岗/.test(listMap.paths.join(' ')),
      '清单跨报销、覆盖每一段：' + listMap.paths.join(' / '));
    check(/明珠站/.test(listMap.paths.join(' ')) && listMap.keys.some(k => /:inv:/.test(k)),
      '铁路票上写的行程也进了地图清单（不用重新识别）：' + JSON.stringify(listMap.paths));
    check(/没读到高德 key/.test(listMap.tip) && /amap\.com\/search\?query=/.test(listMap.href),
      '没 key 时说清原因，并给「在高德地图打开这段」的兜底链接：' + JSON.stringify(listMap));

    const route = await ev(`(async () => {
      closeModal();
      Expense.openExpenseDetail('V_TRIP');
      const btns = Array.from(document.querySelectorAll('.exp-tripv-route'));
      const info = { n: btns.length, text: btns[0] ? btns[0].textContent.replace(/\\s+/g, ' ').trim() : '' };
      if (btns[0]) btns[0].click();
      await new Promise(r => setTimeout(r, 160));
      const on = document.querySelector('[data-tmap-row].is-on');
      const link = document.querySelector('.modal-foot a[href*="amap.com"]');
      return Object.assign(info, { on: on ? on.dataset.tmapRow : '',
        rows: document.querySelectorAll('[data-tmap-row]').length,
        href: link ? link.getAttribute('href') : '' });
    })()`);
    check(route.n === 2 && /地图/.test(route.text), '每段行程都有「地图」入口：' + JSON.stringify(route));
    check(route.on === 'V_TRIP:T1' && route.rows === 3 && /广州南站/.test(decodeURIComponent(route.href)),
      '详情里点「地图」打开的仍是全量地图，并聚焦这一段：' + JSON.stringify(route));

    /* 铁路票：票面行程挂在发票上，详情的「地图」按钮要带 focus 打开同一张图 */
    const invMap = await ev(`(async () => {
      closeModal();
      Expense.openExpenseDetail('V_SUB');
      const btn = document.querySelector('.exp-invv-map[data-inv="iV_SUBa"]');
      const info = { btn: !!btn, text: btn ? btn.textContent.replace(/\\s+/g, ' ').trim() : '' };
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 180));
      const on = document.querySelector('[data-tmap-row].is-on');
      const rows = Array.from(document.querySelectorAll('[data-tmap-row]'));
      return Object.assign(info, { on: on ? on.dataset.tmapRow : '', rows: rows.length,
        paths: rows.map(r => (r.querySelector('.exp-tmap-path') || {}).textContent || '') });
    })()`);
    check(invMap.btn && /地图/.test(invMap.text), '铁路票明细上带「地图」按钮：' + JSON.stringify(invMap));
    check(invMap.on === 'V_SUB:inv:iV_SUBa' && invMap.rows === 3 &&
      /广州南站/.test(invMap.paths.join(' ')) && /明珠站/.test(invMap.paths.join(' ')),
      '点票面「地图」打开全量地图并聚焦这张票的行程：' + JSON.stringify(invMap));

    /* 发票行程的定位结果要能写回票面、刷新后仍在 */
    const invGeo = await ev(`(() => {
      const e = Expense.expenseById('V_SUB');
      const legs = Expense.expenseAllTrips().filter(x => x.t.source === 'invoice');
      const g = { from: { lng: 113.27, lat: 23.13 }, to: { lng: 113.38, lat: 23.04 }, distance: 15.4 };
      if (legs[0] && typeof legs[0].t.setGeo === 'function') legs[0].t.setGeo(g);
      save();
      const stored = (Expense.expenseById('V_SUB').invoices || []).find(v => v.trip && v.trip.from === '广州南站');
      const normalized = normalize({ expenses: [Expense.expenseById('V_SUB')] }).expenses[0];
      const nInv = (normalized.invoices || []).find(v => v.trip && v.trip.from === '广州南站');
      return { stored: stored && stored.trip.geo, kept: nInv && nInv.trip.geo };
    })()`);
    check(invGeo.stored && Number(invGeo.stored.distance) === 15.4 && invGeo.kept &&
      Number(invGeo.kept.distance) === 15.4,
      '票面行程坐标写回发票，刷新归一化后仍在：' + JSON.stringify(invGeo));
    /* 还原：后面假 SDK 测试要验证「现查现画」，别让这里写死的坐标改变它的定位次数 */
    await ev(`(() => { const v = Expense.expenseById('V_SUB').invoices.find(x => x.trip && x.trip.from === '广州南站');
      delete v.trip.geo; save(); return true; })()`);

    /* 配了 key（这里用假 SDK）时：所有段一起画、同一个地点只留一个点、视图自己收 */
    const stubMap = await ev(`(async () => {
      closeModal();
      localStorage.setItem('pwb_amap_key_v1', 'amap-test-key');
      localStorage.setItem('pwb_amap_security_v1', 'amap-test-sec');
      localStorage.removeItem('pwb_trip_geo_v1');
      amapLoading = null;
      window.__tmap = { maps: 0, lines: 0, dots: 0, pins: 0, arrows: 0, fit: 0, boundsFits: 0, geocodes: 0, cities: [], queries: [], lineOpts: [] };
      function FakeMap(el, o) { __tmap.maps++; this.o = o; this.added = []; }
      FakeMap.prototype = {
        add(x) { this.added.push(x); if (x && x.__kind === 'line') __tmap.lines++;
          if (x && x.__kind === 'dot') __tmap.dots++; if (x && x.__kind === 'pin') __tmap.pins++; },
        remove(x) { this.added = this.added.filter(y => y !== x); },
        setBounds() { __tmap.boundsFits++; },
        setFitView() { __tmap.fit++; }, destroy() {}, on() {}, setCenter() {}, setZoom() {}
      };
      function Line(o) { this.__kind = 'line'; this.opts = o; __tmap.lineOpts.push(o); }
      Line.prototype.setOptions = function (o) { Object.assign(this.opts, o); };
      function Marker(o) {
        this.__kind = (o && o.extData && o.extData.tripArrow) ? 'arrow'
          : (String(o.content).indexOf('trip-map-pin') >= 0 ? 'pin' : 'dot');
        if (this.__kind === 'arrow') __tmap.arrows++;
      }
      Marker.prototype.setContent = function () {};
      function Geocoder(o) { __tmap.cities.push(String((o && o.city) || '')); this.opts = o; }
      Geocoder.prototype.getLocation = function (q, cb) {
        __tmap.geocodes++;
        __tmap.queries.push(String(q) + ' @ ' + String((this.opts && this.opts.city) || ''));
        const gz = /广州南站|金融高新区|岭南|明珠站|广发金融中心/.test(q);
        const loc = /明珠站/.test(q) ? { lng: 113.38, lat: 23.04 } : gz
          ? { lng: 113.264385, lat: 23.129112 } : { lng: 114.057868, lat: 22.543099 };
        cb('complete', { geocodes: [{ location: loc,
          formattedAddress: (gz ? '广东省广州市' : '广东省深圳市') + q }] });
      };
      function Bounds(sw, ne) { this.sw = sw; this.ne = ne; }
      function LngLat(lng, lat) { this.lng = lng; this.lat = lat; }
      window.AMap = { Map: FakeMap, Polyline: Line, Marker: Marker, Geocoder: Geocoder, Bounds: Bounds, LngLat: LngLat,
        plugin: (l, cb) => { if (cb) cb(); } };
      document.querySelector('[data-action="expense-trip-map"]').click();
      await new Promise(r => setTimeout(r, 800));
      const rows = Array.from(document.querySelectorAll('[data-tmap-row]'));
      if (rows.length) rows[0].click();  /* 聚焦第一段（已定位）才能验到曲线范围视野 */
      await new Promise(r => setTimeout(r, 100));
      const bends = (__tmap.lineOpts || []).map(o => {
        const p = o.path || [];
        if (p.length < 3) return 0;
        const a = p[0], b = p[p.length - 1], m = p[Math.floor(p.length / 2)];
        return Math.round(Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2) * 1e4) / 1e4;
      });
      const out = { maps: __tmap.maps, lines: __tmap.lines, dots: __tmap.dots, arrows: __tmap.arrows, fit: __tmap.fit,
        geocodes: __tmap.geocodes, boundsFits: __tmap.boundsFits, bends: bends,
        caps: (__tmap.lineOpts || []).map(o => o.lineCap || ''),
        states: rows.map(r => (r.querySelector('[data-tmap-st]') || {}).textContent || ''),
        tip: (document.querySelector('[data-trip-mapstate]') || {}).textContent || '',
        geo: Expense.expenseById('V_TRIP').trips[0].geo || null };
      /* 行程单的 city 只是默认搜索城市：两端都先按它查，地名自己写了市才换 */
      localStorage.removeItem('pwb_trip_geo_v1');
      window.__tmap.cities = [];
      window.__tmap.queries = [];
      let dest = null;
      try { dest = await tripGeoResolve({ from:'新市 · 岭南新世界-5号门', to:'南海区 · 广发金融中心',
        city:'广州市', kind:'ride' }, '广州市'); } catch (e) {}
      out.destCities = window.__tmap.cities.slice();
      out.destQueries = window.__tmap.queries.slice();
      out.destBoth = !!(dest && dest.from && dest.to);

      /* 同一地点在别的行程里存过坐标：带门牌 / 括号备注的名字不再重复查高德 */
      localStorage.removeItem('pwb_trip_geo_v1');
      window.__tmap.queries = [];
      const reuse = await tripGeoResolve({ from:'新市 · 岭南新世界-5号门(利口福旁)',
        to:'南海区 · 广发金融中心-东门', city:'广州市', kind:'ride' }, '广州市', {
          '岭南新世界': { lng: 113.294217, lat: 23.23228 },
          '广发金融中心': { lng: 113.150321, lat: 23.06027 }
        });
      out.reuseQueries = window.__tmap.queries.slice();
      out.reuseGeo = reuse;

      /* 锁定：重新定位只清未锁定的段；手动锁过的坐标原样保留 */
      const ee = Expense.expenseById('V_TRIP');
      ee.trips[0].geo = { from:{ lng:120.111, lat:40.111 }, to:{ lng:120.222, lat:40.222 },
        distance:10, lock:true };
      ee.trips[1].geo = { from:{ lng:121.111, lat:41.111 }, to:{ lng:121.222, lat:41.222 }, distance:10 };
      save();
      openTripMapModal();
      await new Promise(r => setTimeout(r, 120));
      document.querySelector('[data-action="tripmap-refresh"]').click();
      await new Promise(r => setTimeout(r, 350));
      const after = Expense.expenseById('V_TRIP').trips;
      out.lockKept = Number((after[0].geo || {}).from && after[0].geo.from.lng) === 120.111 &&
        !!(after[0].geo || {}).lock;
      out.unlockReset = !after[1].geo || Number((after[1].geo.from || {}).lng) !== 121.111;
      const lockBtn = document.querySelector('[data-action="tripmap-lock"][data-key="V_TRIP:T1"]');
      if (lockBtn) lockBtn.click();
      await new Promise(r => setTimeout(r, 120));
      out.lockToggled = !(Expense.expenseById('V_TRIP').trips[0].geo || {}).lock;
      out.lockRows = document.querySelectorAll('[data-action="tripmap-lock"]').length;
      closeModal();
      delete window.AMap;
      localStorage.removeItem('pwb_amap_key_v1');
      localStorage.removeItem('pwb_amap_security_v1');
      return out;
    })()`);
    check(stubMap.maps === 1 && stubMap.lines === 2, '一段一条线，全部画在同一张地图上：' + JSON.stringify(stubMap));
    check(stubMap.bends.length === 2 && stubMap.bends.every(b => b > 0.002) && stubMap.caps.every(c => c === 'round'),
      '两段都画成平滑弧线（中点明显偏离直线、圆头收口）：' + JSON.stringify(stubMap.bends));
    check(stubMap.boundsFits >= 1, '聚焦时按曲线采样点的经纬度范围定视野，弧顶不会被裁掉：' + stubMap.boundsFits);
    check(stubMap.dots === 3, '同一坐标只留一个圆点（三个不同地点）：' + stubMap.dots);
    check(stubMap.arrows >= 4, '每条路线都带方向箭头（实线虚线都看得见）：' + stubMap.arrows);
    const destFrom = (stubMap.destQueries || []).find(s => s.indexOf('岭南新世界-5号门') === 0);
    const destTo = (stubMap.destQueries || []).find(s => s.indexOf('广发金融中心') === 0);
    check(destFrom === '岭南新世界-5号门 @ 广州市' && destTo === '广发金融中心 @ 广州市' && stubMap.destBoth,
      '默认用行程单城市搜两端，只有地名写了其他城市才换：' +
      JSON.stringify([destFrom, destTo]));
    check(stubMap.geocodes === 5 && /km/.test(stubMap.states.join(' ')),
      '地名逐段定位，清单里直接给出距离：' + JSON.stringify(stubMap.states));
    check(stubMap.geo && Number(stubMap.geo.distance) > 90, '定位结果回写进行程，下次不用再查：' + JSON.stringify(stubMap.geo));
    check(stubMap.reuseQueries.length === 0 && stubMap.reuseGeo &&
      Number(stubMap.reuseGeo.distance) > 20,
      '同地点已经有坐标就复用，门牌 / 括号备注不再重复查高德：' +
      JSON.stringify([stubMap.reuseQueries, stubMap.reuseGeo]));
    check(stubMap.lockKept && stubMap.unlockReset && stubMap.lockToggled && stubMap.lockRows === 3,
      '重新定位跳过锁定段，未锁定段重查；每行都有锁定按钮：' + JSON.stringify(stubMap));


    /* ---------- ⑦ 坐标换算与路线链接（纯函数） ---------- */
    const geoPure = await ev(`(() => {
      const gz = { lng: 113.264385, lat: 23.129112 };
      const sz = { lng: 114.057868, lat: 22.543099 };
      const d = tripDistanceKm(gz, sz);
      const withGeo = tripRouteUri({ from: '广州南站', to: '深圳北站', kind: 'train' }, { from: gz, to: sz });
      const noGeo = tripRouteUri({ from: '广州南站', to: '深圳北站', kind: 'train' }, null);
      const cp = tripCurvePath(gz, sz);
      const bend = cp.length ? Math.round(Math.hypot(
        cp[12][0] - (cp[0][0] + cp[24][0]) / 2, cp[12][1] - (cp[0][1] + cp[24][1]) / 2) * 1e4) / 1e4 : 0;
      return { km: Math.round(d), withGeo: withGeo, noGeo: noGeo, curveN: cp.length, curveBend: bend,
        badge: tripRouteDashed({ kind: 'train' }), solid: tripRouteDashed({ kind: 'ride' }) };
    })()`);
    check(geoPure.km > 90 && geoPure.km < 110, '两点直线距离算得对（广州—深圳约 100km）：' + geoPure.km);
    check(/^https:\/\/uri\.amap\.com\/navigation\?from=113\.264385,23\.129112/.test(geoPure.withGeo) &&
      /mode=bus/.test(geoPure.withGeo),
      '有坐标走高德导航 URI，火车用公交模式：' + geoPure.withGeo.slice(0, 96));
    check(/amap\.com\/search\?query=/.test(geoPure.noGeo), '没坐标退回地图搜索链接');
    check(geoPure.badge === true && geoPure.solid === false, '火车/飞机画虚线，打车画实线');
    check(geoPure.curveN === 25 && geoPure.curveBend > 0.02, '贝塞尔采样成 25 个点，长途中点明显拱起：' + JSON.stringify(geoPure));

    /* 地名清洗与可信度：竖线后面那段更具体；城市对不上或字对不上就当没查到，别画到外省 */
    const geoGuard = await ev(`(() => {
      const q1 = tripGeoQueryOf('新市|岭南新世界');
      const q2 = tripGeoQueryOf('广州南站');
      /* cleanPlace() 会把竖线换成「·」，入库后的真实写法必须也能拆出具体地点 */
      const q3 = tripGeoQueryOf('锦园路 · 广发金融中心-东门');
      const q4 = tripGeoQueryOf('新市 · 岭南新世界-5号门(利口福旁)');
      return {
        q1: q1, q2: q2, q3: q3, q4: q4,
        foreign: tripGeoPlausible('广西壮族自治区贵港市桂平市新世界(公交站)', '广州市', '岭南新世界'),
        wrongName: tripGeoPlausible('广东省佛山市南海区狮山工业园', '佛山市', '岭南新世界'),
        local: tripGeoPlausible('广东省广州市白云区岭南新世界', '广州市', '岭南新世界'),
        noCity: tripGeoPlausible('广东省广州市番禺区广州南站', '', '广州南站'),
        nonsense: tripGeoPlausible('海南省三沙市南海', '', '广发金融中心'),
        rideCity: tripCityOf({ kind: 'ride' }, '广州市'),
        trainCity: tripCityOf({ kind: 'train' }, '广州市'),
        dest1: tripPlaceCity('南海区 · 广发金融中心', '广州市'),
        dest2: tripPlaceCity('佛山市 · 全季酒店(千灯湖环宇城店)', '广州市')
      };
    })()`);
    check(geoGuard.q1.q === '岭南新世界' && /新市 岭南新世界/.test(geoGuard.q1.alt) && geoGuard.q2.q === '广州南站',
      '「片区|地点」取竖线后面那段去查：' + JSON.stringify(geoGuard.q1));
    check(geoGuard.q3.q === '广发金融中心-东门' && geoGuard.q4.q === '岭南新世界-5号门(利口福旁)' &&
      geoGuard.q4.short === '岭南新世界-5号门',
      '入库后「片区 · 地点」同样取后半段，括号备注另留退路：' +
      JSON.stringify(geoGuard.q3) + ' / ' + JSON.stringify(geoGuard.q4));
    check(geoGuard.foreign === false && geoGuard.wrongName === false && geoGuard.local === true &&
      geoGuard.noCity === true && geoGuard.nonsense === false,
      '城市 / 字对不上的结果直接丢掉，不画到外省也不在本地乱认：' + JSON.stringify(geoGuard));
    check(geoGuard.rideCity === '广州市' && geoGuard.trainCity === '',
      '只有本地出行（网约车 / 地铁）才用默认城市卡位，火车是跨城的：' + JSON.stringify(geoGuard));
    check(geoGuard.dest1 === '广州市' && geoGuard.dest2 === '佛山市',
      '默认按行程单城市搜，只有地名明确写了「XX市」才换城市：' + JSON.stringify(geoGuard));

    /* ---------- ⑧ 坐标存得住、脏坐标进不来 ---------- */
    const geoPersist = await ev(`(async () => {
      const e = Expense.expenseById('V_TRIP');
      e.trips[0].geo = { from: { lng: 113.264385, lat: 23.129112 }, to: { lng: 114.057868, lat: 22.543099 }, distance: 101.9 };
      e.trips[1].geo = { from: { lng: 0, lat: 0 }, to: { lng: 114.057868, lat: 22.543099 } };
      const of1 = Expense.expTripGeoOf(e.trips[0]);
      const of2 = Expense.expTripGeoOf(e.trips[1]);
      await save();
      return { of1: of1, bad: of2 };
    })()`);
    check(geoPersist.of1 && geoPersist.of1.distance === 101.9 && geoPersist.bad === null,
      '两头都有坐标才认，脏坐标当没有：' + JSON.stringify(geoPersist));

    await send('Page.reload');
    await sleep(900);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body.dataset.boot && document.body.dataset.db)`), '刷新后 boot', 60000);
    const afterReload = await ev(`(() => {
      const e = Expense.expenseById('V_TRIP');
      return { geo: e.trips[0].geo, bad: e.trips[1].geo, reportAmount: Expense.expenseById('V_SUB').reportAmount };
    })()`);
    check(afterReload.geo && Number(afterReload.geo.distance) === 101.9 &&
      afterReload.geo.from && Number(afterReload.geo.from.lng) === 113.264385,
      '刷新后行程坐标还在：' + JSON.stringify(afterReload.geo));
    check(afterReload.bad === null, '刷新时脏坐标被归一化掉');
    check(Number(afterReload.reportAmount) === 120, '刷新后报销单金额还在：' + JSON.stringify(afterReload.reportAmount));

    /* 手动修正位置：自动定位不准时，每行都能改起点 / 终点坐标 */
    await ev(`(() => { state.view='expense'; state.expenseStatus='all'; render(); return true; })()`);
    await sleep(200);
    await ev(`document.querySelector('[data-action="expense-trip-map"]').click(); true`);
    await sleep(250);
    const fixBtns = await ev(`document.querySelectorAll('[data-action="tripmap-fix"]').length`);
    check(fixBtns >= 1, '行程清单每行都有手动修正入口：' + fixBtns);
    await ev(`document.querySelector('[data-action="tripmap-fix"]').click(); true`);
    await sleep(200);
    const fixUi = await ev(`(() => { const d=document.querySelector('.trip-fix'); return d ? {
      ends: d.querySelectorAll('[data-action="tripmap-fix-end"]').length,
      coord: !!d.querySelector('[data-geo-coord]'),
      apply: !!document.querySelector('[data-action="tripmap-fix-apply"]') } : null; })()`);
    check(fixUi && fixUi.ends === 2 && fixUi.coord && fixUi.apply,
      '修正弹窗能切换起点 / 终点并填坐标：' + JSON.stringify(fixUi));
    await ev(`(() => { document.querySelector('[data-geo-coord]').value = '113.205, 23.108';
      document.querySelector('[data-action="tripmap-fix-apply"]').click(); return true; })()`);
    await sleep(350);
    const fixed = await ev(`(() => { const t=Expense.expenseAllTrips()[0].t; return t.geo || null; })()`);
    check(fixed && fixed.from && Math.abs(Number(fixed.from.lng) - 113.205) < 0.001 &&
      Math.abs(Number(fixed.from.lat) - 23.108) < 0.001 && fixed.lock === true,
      '手动修正的坐标写回该段行程并自动锁定：' + JSON.stringify(fixed));
    await ev(`try{closeModal()}catch(e){}; true`);

    check(consoleErrors.length === 0, '浏览器无运行时异常' + (consoleErrors.length ? '：' + consoleErrors[0].slice(0, 140) : ''));
    console.log('\n报销核对（金额 / 位置）E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('FAIL  测试中断：' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
