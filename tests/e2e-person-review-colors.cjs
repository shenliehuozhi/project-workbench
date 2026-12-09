/* 工作安排表 · 人员按人配色 + 别人的活只复核/派单/审批
 * 口径：项目经理是我、实施人员不是我 → 复核列不摆打卡 / 工时，只给三件事；
 *      我自己干的行仍保留原来「派 / 打 / 工」三项。
 * 覆盖：人员 chip 中性底 + 小色点按人区分、「我」加重、项目经理列同一套配色、
 *      非我行的复核列三态随派单 / 审批状态变化、我自己那行不受影响。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8891, CDP = 9443;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-personcolor-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__pcErr = [];
      window.addEventListener('error', e => window.__pcErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__pcErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    const made = await ev(`(() => {
      const person = (id, name) => ({ id, name, code: 'E-' + id, type: 'internal', status: 'active',
        department: '交付部', role: '工程师', phone: '', email: '', note: '' });
      localStorage.setItem('pwb_me_v1', 'pe1');
      DATA.people = [person('pe1', '梁景辉'), person('pe2', '郭锶桦')];
      DATA.projects = [{ id: 'pc_p1', name: '人员配色测试项目', code: 'PC-001', status: 'active',
        color: '#3b63e8', managerId: 'pe1', manager: '梁景辉',
        client: { company: '测试客户', contact: '', phone: '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: '' }];
      const mk = (id, title, staff) => ({ id, projectId: 'pc_p1', date: todayKey(), period: 'morning',
        title, status: 'todo', staffIds: staff, staff: staff.map(personName).join('、'), hours: 4,
        dispatchRv: '', checkin: 'yes', hoursRv: 'yes', approveRv: 'no', confirmedAt: null, createdAt: Date.now() });
      DATA.plans = [mk('pc_self', '我自己干的活', ['pe1']), mk('pc_other', '派给别人干的活', ['pe2'])];
      DATA.slots = []; DATA.batches = []; DATA.logs = [];
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.planColsHidden = defaultHiddenCols(); state.planColsHidden.manager = false;
      render();
      return { me: personName('pe1'), other: personName('pe2') };
    })()`);
    check(!!made.me && !!made.other, '测试数据就位：我=' + made.me + '，别人=' + made.other);
    await settle();

    /* ---------- 1. 人员 chip：中性胶囊 + 一点身份色 ---------- */
    const people = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr')).filter(tr => tr.querySelector('.wk-link'));
      const row = id => rows.find(tr => (tr.querySelector('.wk-link') || {}).dataset.id === id);
      const chips = tr => Array.from(tr.querySelectorAll('.wk-staff .ent-person'));
      const self = chips(row('pc_self'))[0], other = chips(row('pc_other'))[0];
      const mgr = (row('pc_self').querySelector('[data-col="manager"] .ent-person'));
      const cs = self ? getComputedStyle(self) : null;
      const dot = self ? self.querySelector('.ent-pdot') : null;
      const rgb = s => (String(s).match(/\\d+/g) || []).slice(0, 3).map(Number);
      /* 中性 = 饱和度低（浅灰底 / 深灰字都算），人色（绿 0.86、橙 0.86）一定过不了 */
      const sat = s => { const v = rgb(s); if (v.length !== 3) return 1;
        const mx = Math.max.apply(null, v), mn = Math.min.apply(null, v); return mx ? (mx - mn) / mx : 0; };
      const neutral = s => { const v = rgb(s); return sat(s) <= 0.35 || (v.length === 3 && Math.max.apply(null, v) <= 90); };
      return {
        selfPc: self && self.style.getPropertyValue('--pc').trim(),
        otherPc: other && other.style.getPropertyValue('--pc').trim(),
        selfMe: !!(self && self.classList.contains('is-me')),
        otherMe: !!(other && other.classList.contains('is-me')),
        mgrPc: mgr && mgr.style.getPropertyValue('--pc').trim(),
        mgrIsPerson: !!mgr,
        selfBg: cs && cs.backgroundColor, selfColor: cs && cs.color,
        neutralBg: !!(cs && neutral(cs.backgroundColor)), neutralInk: !!(cs && neutral(cs.color)),
        dotBg: dot ? getComputedStyle(dot).backgroundColor : '', dotPc: self && getComputedStyle(self).getPropertyValue('--pc').trim()
      };
    })()`);
    check(!!people.selfPc && !!people.otherPc && people.selfPc !== people.otherPc,
      '实施人员 chip 仍按人写入不同的 --pc：' + JSON.stringify(people));
    check(people.selfBg && people.neutralBg && people.neutralInk,
      '胶囊本身是中性底 + 中性字，不再是彩色药丸：' + JSON.stringify([people.selfBg, people.selfColor]));
    check(!!people.dotBg && people.dotBg !== 'rgba(0, 0, 0, 0)',
      '身份色只落在 6px 小圆点上：' + people.dotBg);
    check(people.selfMe && !people.otherMe, '「我」那枚 chip 带 is-me（名字加重 + 圆点光晕），别人的不带');
    check(people.mgrIsPerson && !!people.mgrPc, '项目经理列也走人员 chip 并带按人配色');

    /* ---------- 2. 别人的活只留「派 / 审」两枚单字签，排版与我的行同一套 ---------- */
    const cells = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr')).filter(tr => tr.querySelector('.wk-link'));
      const row = id => rows.find(tr => (tr.querySelector('.wk-link') || {}).dataset.id === id);
      const other = row('pc_other').querySelector('.wk-review'), self = row('pc_self').querySelector('.wk-review');
      const pills = el => Array.from(el.querySelectorAll('.rv-pill'));
      const sum = el => (el.querySelector('.cell-sub .rv-sum') || {}).textContent || '';
      const box = el => { const p = pills(el)[0]; if (!p) return null;
        const r = p.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
      return {
        otherLabels: pills(other).map(x => x.textContent.trim()),
        otherCls: pills(other).map(x => x.className),
        otherSum: sum(other), selfSum: sum(self),
        otherText: other.textContent.replace(/\\s+/g, ' ').trim(),
        otherList: other.querySelectorAll('.ro-line, .rv-only').length,
        selfLabels: pills(self).map(x => x.textContent.trim()),
        otherBox: box(other), selfBox: box(self)
      };
    })()`);
    check(cells.otherLabels.join('/') === '派/审',
      '别人的复核列只有「派 / 审」两枚单字签，不再单独做一枚复核签：' + JSON.stringify(cells.otherLabels));
    check(cells.otherList === 0, '不再用三行竖排文字（rv-only / ro-line），跟左侧同一套小签');
    check(/rv-no/.test(cells.otherCls[0]) && /rv-na/.test(cells.otherCls[1]),
      '未派单是红签，审批还没轮到用灰签：' + JSON.stringify(cells.otherCls));
    check(cells.otherSum === '未复核' && cells.selfSum === '未复核',
      '两边的复核结论写法一致（都是 rv-sum 的未复核）：' + JSON.stringify([cells.otherSum, cells.selfSum]));
    check(!cells.otherBox || (cells.otherBox.h === cells.selfBox.h && cells.otherBox.w === cells.selfBox.w),
      '两边的单字签同宽同高，不会一行高一行矮：' + JSON.stringify([cells.otherBox, cells.selfBox]));
    check(!/打卡|工时/.test(cells.otherText), '别人的复核列不再出现打卡 / 工时：' + cells.otherText);
    check(cells.selfLabels.join('/') === '派/打/工', '我自己那条仍是原来的派 / 打 / 工三项：' + cells.selfLabels);

    /* ---------- 3. 状态随派单 / 审批变化 ---------- */
    await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'pc_other');
      p.dispatchRv = 'yes'; p.confirmedAt = Date.now();
      render();
    })()`);
    await settle();
    const sent = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.week-table tbody tr')).find(x => {
        const a = x.querySelector('.wk-link'); return a && a.dataset.id === 'pc_other';
      });
      const cell = tr.querySelector('.wk-review');
      return { text: cell.textContent.replace(/\\s+/g, ' ').trim(),
        cls: Array.from(cell.querySelectorAll('.rv-pill')).map(x => x.className),
        sum: (cell.querySelector('.rv-sum') || {}).textContent || '',
        stage: dispatchStageOf(DATA.plans.find(p => p.id === 'pc_other')) };
    })()`);
    check(sent.stage === 'done' && /rv-yes/.test(sent.cls[0]) && /rv-pending/.test(sent.cls[1]) &&
      sent.sum === '已复核',
      '已派单且确认复核后：派转绿、审转待办橙，结论行变已复核：' + JSON.stringify(sent));

    await ev(`(() => {
      DATA.plans.find(x => x.id === 'pc_other').approveRv = 'yes';
      render();
    })()`);
    await settle();
    const approved = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.week-table tbody tr')).find(x => {
        const a = x.querySelector('.wk-link'); return a && a.dataset.id === 'pc_other';
      });
      const cell = tr.querySelector('.wk-review');
      return { text: cell.textContent.replace(/\\s+/g, ' ').trim(),
        cls: Array.from(cell.querySelectorAll('.rv-pill')).map(x => x.className),
        sum: (cell.querySelector('.rv-sum') || {}).textContent || '' };
    })()`);
    check(/rv-yes/.test(approved.cls[1]) && approved.sum === '已复核',
      '审批后「审」转绿签，结论行仍是已复核：' + JSON.stringify(approved));

    const errs = await ev(`window.__pcErr || []`);
    check(errs.length === 0, '整段没有 JS 报错：' + JSON.stringify(errs));

    console.log('\n人员配色 + 非我复核列回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
