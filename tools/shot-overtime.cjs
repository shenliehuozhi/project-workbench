/* 加班相关界面截图（开发自用）：排期表单加班区 / 复核四项 / 复核表加班列 / 考勤记录两个页签。
   用法：node tools/shot-overtime.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8961, CDP = 8962;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-ot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(150);
  }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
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
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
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
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', name);
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    /* 造两条加班：周六夜间割接（已申请）、工作日晚上巡检（未申请） */
    const seeded = await ev(`(async () => {
      const p = DATA.projects[0];
      const pid = p ? p.id : '';
      const sid = (DATA.people[0] || {}).id || '';
      const mk = (o) => {
        try { closeModal(); } catch (e) { /* 没有开着就忽略 */ }
        openPlanModal('', o.date);
        return new Promise(res => setTimeout(() => {
          const f = document.getElementById('formPlan');
          f.elements['projectId'].value = pid;
          f.elements['title'].value = o.title;
          f.elements['period'].value = o.period;
          const cb = f.querySelector('input[name="ot"]');
          cb.checked = true;
          refreshPlanOt(o.date);
          if (o.kind) f.elements['otKind'].value = o.kind;
          f.elements['otNo'].value = o.no || '';
          f.elements['otNote'].value = o.note || '';
          const picker = Array.from(f.querySelectorAll('[data-person-picker]')).find(x => /姓名|人员/.test(x.textContent));
          if (picker && typeof mpickToggle === 'function') mpickToggle(picker, sid, true);
          f.requestSubmit();
          setTimeout(res, 380);
        }, 200));
      };
      await mk({ date: '2026-11-28', period: 'evening', title: '客户网关割接（夜间窗口）', no: 'OA-20261128-01', note: '运营商窗口 22:00-02:00' });
      await mk({ date: '2026-11-24', period: 'evening', title: '核心库版本升级', no: '', note: '临时突发，次日补申请', kind: 'workday' });
      const q = DATA.plans.filter(x => x.ot);
      const a = q[0], b = q[1];
      if (a) applyReview(a.id, 'ot', 'yes');
      if (b) applyReview(b.id, 'ot', 'no');
      save(); render();
      await new Promise(r => setTimeout(r, 250));
      return q.map(x => ({ t: x.title, d: x.date, k: x.otKind, rv: x.otRv }));
    })()`);
    console.log('seeded', JSON.stringify(seeded));

    /* ① 排期表单：加班区展开的样子 */
    await ev(`(async () => {
      openPlanModal('', '2026-11-28');
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formPlan');
      const cb = f.querySelector('input[name="ot"]');
      cb.checked = true; refreshPlanOt('2026-11-28');
      await new Promise(r => setTimeout(r, 250));
      const blk = f.querySelector('[data-plan-ot-block]');
      if (blk) blk.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 250));
      return blk ? Math.round(blk.getBoundingClientRect().top) : -1;
    })()`);
    await sleep(400);
    await shot('ot-1-form');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 200)); return 1; })()`);

    /* ② 工作安排表格：加班小签 + 复核列多一枚「加」 */
    await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = fromKey('2026-11-23'); render();
      await new Promise(r => setTimeout(r, 300));
      return document.querySelectorAll('#weekTableWrap .ot-tag').length;
    })()`);
    await sleep(400);
    await shot('ot-2-week-table');

    /* ③ 复核表：多一列「加班」 */
    await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = '2026-11-28'; state.reviewFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 350));
      return document.querySelectorAll('.review-table [data-review-key="ot"]').length;
    })()`);
    await sleep(400);
    await shot('ot-3-review-table');

    /* ④ 复核详情弹窗：四项复核 + 加班结论 */
    await ev(`(async () => {
      const q = DATA.plans.find(x => x.title === '客户网关割接（夜间窗口）');
      if (q) openReviewModal(q.id);
      await new Promise(r => setTimeout(r, 400));
      return !!document.querySelector('.modal');
    })()`);
    await sleep(500);
    await shot('ot-4-review-modal');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 250)); return 1; })()`);

    /* ⑤⑥ 考勤记录：加班页签 + 请假页签 */
    await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'ot'; state.otKind = 'all'; state.otApplyFilter = 'all';
      render(); await new Promise(r => setTimeout(r, 350));
      return document.querySelectorAll('.att-tab').length;
    })()`);
    await sleep(450);
    await shot('ot-5-attendance-ot');
    await ev(`(async () => {
      state.leaveTab = 'leave'; render();
      await new Promise(r => setTimeout(r, 300));
      return document.querySelectorAll('.att-tab').length;
    })()`);
    await sleep(400);
    await shot('ot-6-attendance-leave');
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
