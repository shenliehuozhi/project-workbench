/* 新增工作安排弹窗：两栏布局 + 加班开关回归
 * 断言：左列放项目与工作内容、右栏放日期/时段/人员/工时；工作内容在日期之前；
 *       编辑区足够高；加班是滑块开关并能点亮；请假切换后加班块收起。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8896, CDP = 9396;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planform-'));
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
      '--window-size=1584,1000',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => {
      const d = JSON.parse(m.data);
      if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = () => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, 800);
    })`);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · WAF 替换采购', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    await ev(`(async () => { openPlanModal(null, todayKey(), 'p1', 'morning', 'work');
      await new Promise(r => setTimeout(r, 400)); return true; })()`);
    await settle();

    /* ① 两栏结构就位 */
    const layout = await ev(`(() => {
      const body = document.querySelector('#modal .pf-cols-body');
      const cols = document.querySelector('#modal .pf-cols');
      const main = document.querySelector('#modal .pf-main');
      const side = document.querySelector('#modal .pf-side');
      if (!body || !cols || !main || !side) return null;
      const cs = getComputedStyle(cols);
      return {
        cols: cs.display === 'grid',
        colCount: cs.gridTemplateColumns.split(' ').length,
        mainW: Math.round(main.getBoundingClientRect().width),
        sideW: Math.round(side.getBoundingClientRect().width),
        sideBg: getComputedStyle(side).backgroundColor,
        bodyPad: getComputedStyle(body).padding,
        max: document.getElementById('modal').classList.contains('modal-max'),
        maxTitle: (document.querySelector('#modal .modal-head [data-action="modal-max"]') || {}).title || ''
      };
    })()`);
    check(!!layout && layout.cols && layout.colCount === 2, '表单是两栏网格：' + JSON.stringify(layout && { cols: layout.cols, colCount: layout.colCount }));
    check(!!layout && layout.max && /还原/.test(layout.maxTitle),
      '打开就是放大视图，右上角显示「还原」：' + JSON.stringify(layout && { max: layout.max, maxTitle: layout.maxTitle }));
    check(!!layout && layout.mainW > layout.sideW + 100, '左列明显宽于右栏：' + JSON.stringify(layout && { mainW: layout.mainW, sideW: layout.sideW }));
    check(!!layout && layout.bodyPad === '0px', '两栏自己控间距，外层 body 不再叠 padding：' + (layout && layout.bodyPad));

    /* ② 工作内容在左列、日期在右栏，且工作内容排在日期前面 */
    const place = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const main = document.querySelector('#modal .pf-main');
      const side = document.querySelector('#modal .pf-side');
      const ta = f.querySelector('textarea[name="title"]');
      const date = f.querySelector('input[name="date"]');
      const inMain = el => !!(main && main.contains(el));
      const inSide = el => !!(side && side.contains(el));
      const order = ta.compareDocumentPosition(date);
      return {
        titleInMain: inMain(ta), dateInSide: inSide(date),
        titleBeforeDate: !!(order & Node.DOCUMENT_POSITION_FOLLOWING),
        titleH: Math.round(ta.getBoundingClientRect().height),
        dateW: Math.round(date.getBoundingClientRect().width),
        head: (f.querySelector('[data-head-work]') || {}).textContent || ''
      };
    })()`);
    check(place.titleInMain && place.dateInSide, '工作内容在主列、日期在右栏：' + JSON.stringify(place));
    check(place.titleBeforeDate, '工作内容排在日期之前（不用滚过时间/人员才看到）');
    check(place.titleH >= 200, '工作内容编辑区至少 200px 高：' + place.titleH + 'px');
    check(/②/.test(place.head), '工作内容的小标题编号是 ②：' + place.head);

    /* ②b 日期提示要顺带说出星期：日期框只有 2026/12/11，不数日历也能看出是周五 */
    const dateHints = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const inp = f.querySelector('input[name="date"]');
      const el = document.getElementById('planDateHint');
      const read = k => {
        inp.value = k;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        return { k: k, text: el.textContent, cls: el.className };
      };
      const out = [read('2026-12-11'), read('2026-12-12')];
      inp.value = todayKey();
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return out;
    })()`);
    check(dateHints[0] && /周五/.test(dateHints[0].text) && /工作日/.test(dateHints[0].text),
      '工作日提示同时显示星期：' + (dateHints[0] && dateHints[0].text));
    check(dateHints[1] && /周六/.test(dateHints[1].text) && /周末休息/.test(dateHints[1].text),
      '周末提示同时显示星期：' + (dateHints[1] && dateHints[1].text));

    /* ③ 加班是滑块开关，能点亮也能熄灭 */
    const ot = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const chip = f.querySelector('.ot-toggle-chip');
      const track = chip && chip.querySelector('.ot-track');
      const dot = chip && chip.querySelector('.ot-dot');
      const rgb = s => (String(s).match(/[\\d.]+/g) || []).slice(0, 3).map(Number);
      const before = track ? rgb(getComputedStyle(track).backgroundColor) : [];
      chip.querySelector('input').click();
      await new Promise(r => setTimeout(r, 260));
      const after = rgb(getComputedStyle(track).backgroundColor);
      return {
        hasTrack: !!track, hasDot: !!dot,
        on: chip.classList.contains('is-on'),
        before, after,
        dotTransform: getComputedStyle(dot).transform
      };
    })()`);
    const isOrange = c => c.length === 3 && c[0] > 190 && c[1] > 90 && c[1] < 200 && c[2] < 110;
    check(ot.hasTrack && ot.hasDot, '加班是轨道 + 圆点的滑块开关：' + JSON.stringify(ot && { hasTrack: ot.hasTrack, hasDot: ot.hasDot }));
    check(ot.on && isOrange(ot.after) && !isOrange(ot.before), '点亮后轨道染成橙色：' + JSON.stringify({ before: ot.before, after: ot.after }));
    check(/matrix|translate/.test(ot.dotTransform) && ot.dotTransform !== 'none', '圆点滑到右侧：' + ot.dotTransform);

    /* ④ 切到请假：加班块收起、小标题换成请假说明 */
    const leave = await ev(`(async () => {
      const f = document.getElementById('formPlan');
      const radio = f.querySelector('input[name="planKind"][value="leave"]');
      radio.click();
      await new Promise(r => setTimeout(r, 260));
      const ob = f.querySelector('[data-plan-ot-block]');
      const hl = f.querySelector('[data-head-leave]');
      const hw = f.querySelector('[data-head-work]');
      return {
        otHidden: !!ob && ob.hidden,
        leaveHeadShown: !!hl && !hl.hidden,
        workHeadHidden: !!hw && hw.hidden,
        titleRequired: f.querySelector('[name="title"]').required
      };
    })()`);
    check(leave.otHidden && leave.leaveHeadShown && leave.workHeadHidden, '请假时加班块收起、小标题换「请假说明」：' + JSON.stringify(leave));
    check(leave.titleRequired === false, '请假时工作内容不再必填');

    /* ⑤ 弹窗不横向溢出 */
    const overflow = await ev(`(() => {
      const m = document.getElementById('modal');
      const cols = document.querySelector('#modal .pf-cols');
      return {
        modalOver: m.scrollWidth - m.clientWidth,
        colsOver: cols ? cols.scrollWidth - cols.clientWidth : 0
      };
    })()`);
    check(overflow.modalOver <= 2 && overflow.colsOver <= 2, '两栏没有横向溢出：' + JSON.stringify(overflow));

    /* ⑥ 排期表单只管排期 / 工作内容：CASE / 遗留 / 备注归工作反馈，编辑安排不展示、也不能清空 */
    const fbSplit = await ev(`(async () => {
      DATA.plans.push({ id: 'pl_fb', projectId: 'p1', date: todayKey(), period: 'morning', title: '原工作内容',
        status: 'todo', staffIds: ['pe1'], staff: '陈磊', hours: 0,
        caseNote: '现场情况原文', leftover: '遗留原文', note: '备注原文',
        feedback: { note: '现场情况原文', cause: '', causeNote: '', supportIds: [], at: null, by: '' },
        issueIds: [], ticketIds: [], createdAt: Date.now() });
      closeModal();
      openPlanModal('pl_fb');
      await new Promise(r => setTimeout(r, 320));
      const f = document.getElementById('formPlan');
      const hidden = ['caseNote', 'leftover', 'note'].filter(n => !!f.elements[n]);
      const hint = f.querySelector('[data-plan-head3] .sub-note');
      f.querySelector('textarea[name="title"]').value = '改后的工作内容';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 420));
      const p = DATA.plans.find(x => x.id === 'pl_fb');
      return { hidden: hidden, hint: hint ? hint.textContent : '',
        title: p.title, caseNote: p.caseNote, leftover: p.leftover, note: p.note, fbNote: p.feedback.note };
    })()`);
    check(fbSplit.hidden.length === 0, '编辑安排里没有 CASE / 遗留问题 / 备注 三个反馈字段：' + JSON.stringify(fbSplit.hidden));
    check(/工作反馈/.test(fbSplit.hint), '表单里明确指向工作反馈：' + fbSplit.hint);
    check(fbSplit.title === '改后的工作内容', '编辑工作安排本身仍能改工作内容');
    check(fbSplit.caseNote === '现场情况原文' && fbSplit.leftover === '遗留原文' &&
      fbSplit.note === '备注原文' && fbSplit.fbNote === '现场情况原文',
      '编辑安排不把已交代的反馈三列清空：' + JSON.stringify(fbSplit));

    const fbStill = await ev(`(async () => {
      openPlanFeedbackModal('pl_fb', { forceEdit: true });
      await new Promise(r => setTimeout(r, 300));
      const m = document.getElementById('modal');
      return { case: !!m.querySelector('#pfCase'), leftover: !!m.querySelector('#pfLeftover'),
        note: !!m.querySelector('#pfRemark'),
        caseValue: (m.querySelector('#pfCase') || {}).value || '',
        title: (m.querySelector('.modal-title') || {}).textContent || '' };
    })()`);
    check(fbStill.case && fbStill.leftover && fbStill.note && fbStill.caseValue === '现场情况原文',
      '反馈三列仍在工作反馈窗里可编辑，原值还在：' + JSON.stringify(fbStill));

    console.log('\n新增安排两栏布局回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
