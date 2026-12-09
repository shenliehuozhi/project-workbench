/* 工作复核 · 已确认 / 未确认两种行底色
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：签过的行压灰 + 正文转次级墨色 + 标签降饱和；没签的行淡蓝底 + 左侧竖条；
 *      逾期行仍是淡红；复核确认那一格签过保持淡绿；深浅两套主题都成立。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8835, CDP = 9370;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-reviewtone-'));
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
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 700) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造三条：一条三项全齐（会自动签）、一条没签、一条逾期没签 */
    const made = await ev(`(async () => {
      const month = todayKey().slice(0, 7);
      const mk = (id, title, date, extra) => Object.assign({
        id: id, projectId: 'p1', title: title, date: date, period: 'morning', status: 'done',
        staff: '陈磊', createdAt: Date.now(), dispatchRv: 'yes', checkin: 'yes', hoursRv: 'yes'
      }, extra || {});
      DATA.plans.push(mk('tone_ok', '三条都齐的活', todayKey()));
      DATA.plans.push(mk('tone_open', '还欠着的活', todayKey(), { dispatchRv: '', checkin: '', hoursRv: '' }));
      const oldDate = toKey(new Date(Date.now() - 20 * 86400000));
      DATA.plans.push(mk('tone_late', '逾期没签的活', oldDate, { dispatchRv: '', checkin: '', hoursRv: '' }));
      render();
      const okPlan = DATA.plans.find(p => p.id === 'tone_ok');
      if (!isConfirmed(okPlan)) confirmPlan(okPlan, true);
      state.view = 'review'; state.reviewDim = 'manager';
      state.settleMonth = month; state.settleIncludeFuture = true; state.reviewFilter = 'all';
      render();
      await new Promise(r => setTimeout(r, 600));
      return { month: month, lateMonth: oldDate.slice(0, 7),
        ok: isConfirmed(okPlan), late: isReviewLate(DATA.plans.find(p => p.id === 'tone_late')) };
    })()`);
    check(made.ok && made.late, '测试数据就位：一条已签、一条逾期未签（' + made.month + ' / 逾期那条在 ' + made.lateMonth + '）');

    const read = () => ev(`(() => {
      const rowOf = id => {
        const link = document.querySelector('.settle-table .wk-link[data-id="' + id + '"]');
        return link ? link.closest('tr') : null;
      };
      const info = id => {
        const tr = rowOf(id);
        if (!tr) return null;
        const td = tr.querySelector('td');
        const title = tr.querySelector('.wk-link');
        const conf = tr.querySelector('td.wk-confirm');
        const tag = tr.querySelector('.fb-mini');
        const cs = getComputedStyle(td);
        return {
          cls: tr.className,
          bg: cs.backgroundColor,
          shadow: getComputedStyle(td).boxShadow,
          titleColor: getComputedStyle(title).color,
          confirmBg: conf ? getComputedStyle(conf).backgroundColor : '',
          tagOpacity: tag ? getComputedStyle(tag).opacity : ''
        };
      };
      return { ok: info('tone_ok'), open: info('tone_open'), late: info('tone_late') };
    })()`);
    const parse = s => {
      const m = String(s).match(/[\d.]+/g) || [];
      return m.slice(0, 3).map(Number).map(v => (v <= 1 ? Math.round(v * 255) : Math.round(v)));
    };
    const sum = c => c[0] + c[1] + c[2];

    const light = await read();
    check(!!light.ok && /row-ok/.test(light.ok.cls) && light.open && !/row-ok/.test(light.open.cls),
      '已签的行带 row-ok，没签的不带：' + JSON.stringify({ ok: light.ok && light.ok.cls, open: light.open && light.open.cls }));

    /* 逾期那条在 20 天前，可能落在上个月：单独切过去看它的底色 */
    await ev("(() => { state.settleMonth = '" + made.lateMonth + "'; render(); })()");
    await settle(500);
    const lateOnly = await ev(`(() => {
      const link = document.querySelector('.settle-table .wk-link[data-id="tone_late"]');
      if (!link) return null;
      const tr = link.closest('tr');
      const td = tr.querySelector('td');
      return { cls: tr.className, bg: getComputedStyle(td).backgroundColor };
    })()`);
    await ev("(() => { state.settleMonth = '" + made.month + "'; render(); })()");
    await settle(500);
    check(!!lateOnly && /row-late/.test(lateOnly.cls) && !/row-ok/.test(lateOnly.cls),
      '逾期未签的行仍是 row-late（淡红），不掺进蓝色');
    const lateBg = lateOnly ? parse(lateOnly.bg) : [0, 0, 0];

    const okBg = parse(light.ok.bg), openBg = parse(light.open.bg);
    check(Math.abs(okBg[2] - okBg[0]) <= 10 && Math.abs(okBg[1] - okBg[0]) <= 10,
      '已签的行底色是中性的浅灰，不带色相：rgb(' + okBg.join(',') + ')');
    check(openBg[2] - openBg[0] >= 15,
      '没签的行底色明显偏蓝（蓝通道比红通道高 ' + (openBg[2] - openBg[0]) + '）：rgb(' + openBg.join(',') + ')');
    check(lateBg[0] - lateBg[2] >= 6,
      '逾期行仍是偏红的底：rgb(' + lateBg.join(',') + ')');
    check(sum(okBg) !== sum(openBg), '两种行的底色确实不一样（浅色主题）');

    check(/inset/.test(light.open.shadow), '没签的行左侧有一条竖条（inset 阴影）');
    check(!/inset/.test(light.ok.shadow), '已签的行不再挂竖条');

    check(sum(parse(light.ok.titleColor)) > sum(parse(light.open.titleColor)),
      '已签行的标题更浅，视觉上退到后面：' + light.ok.titleColor + ' vs ' + light.open.titleColor);
    check(light.ok.tagOpacity !== '' && Number(light.ok.tagOpacity) < 1,
      '已签行的状态标签降饱和：opacity=' + light.ok.tagOpacity);
    const okConf = parse(light.ok.confirmBg);
    check(okConf[1] > okConf[0] && okConf[1] > okConf[2],
      '复核确认那一格签过仍是淡绿「章」，没跟着一起灰掉：rgb(' + okConf.join(',') + ')');

    /* 深色主题：同一套规则仍然成立 */
    await ev(`(() => { if (typeof applyTheme === 'function') applyTheme('midnight', true); })()`);
    await settle(400);
    const dark = await read();
    /* 深色下底是半透明叠色，computed 值带 alpha：只看色相够不够蓝 */
    const dOk = parse(dark.ok.bg), dOpen = parse(dark.open.bg);
    check(dOpen[2] - dOpen[0] >= 30 && Math.abs(dOk[2] - dOk[0]) <= 8,
      '深色下没签的行带蓝、签过的是中性白叠色：open ' + dark.open.bg + ' vs ok ' + dark.ok.bg);
    check(/inset/.test(dark.open.shadow), '深色下左侧竖条仍然在');

    console.log('\n复核行底色：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
