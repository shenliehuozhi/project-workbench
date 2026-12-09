/* 问题跟进 / 待办登记弹窗：两栏布局回归
 * 断言：主列写内容（标题 / 下一步动作 / 描述 / 结论 / 关联安排 / 子任务），
 *       右栏定归属与排期（类型 / 状态 / 日期 / 截止日期 / 项目 / 优先级 / 责任人 / 设备）；
 *       打开即放大、描述区足够高、待办才有截止日期、无横向溢出。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-logform-'));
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
      const t = todayKey();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · WAF 替换采购', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: t, dueDate: t, client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true,
        logs: [
          { id: 'L_ISSUE', kind: 'issue', projectId: 'p1', title: '割接后部分业务访问超时', status: 'doing',
            date: t, detail: '切换后财务系统与 OA 回包不通', solution: '调整策略顺序', priority: 'q2',
            ownerId: 'pe1', subtasks: [{ id: 's1', title: '抓包对比', done: true }, { id: 's2', title: '核对策略', done: false }] },
          { id: 'L_TODO', kind: 'todo', projectId: 'p1', title: '补齐 NAT 例外规则', status: 'open',
            date: t, detail: '', priority: '', ownerId: 'pe1' }
        ]
      }));
      render();
      return true;
    })()`);

    /* ① 编辑问题：两栏骨架 */
    await ev(`(async () => { openLogModal('L_ISSUE'); await new Promise(r => setTimeout(r, 500)); return true; })()`);
    await settle();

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
        bodyPad: getComputedStyle(body).padding,
        max: document.getElementById('modal').classList.contains('modal-max'),
        maxTitle: (document.querySelector('#modal .modal-head [data-action="modal-max"]') || {}).title || ''
      };
    })()`);
    check(!!layout && layout.cols && layout.colCount === 2,
      '问题表单是两栏网格：' + JSON.stringify(layout && { cols: layout.cols, colCount: layout.colCount }));
    check(!!layout && layout.max && /还原/.test(layout.maxTitle),
      '打开就是放大视图，右上角显示「还原」：' + JSON.stringify(layout && { max: layout.max, maxTitle: layout.maxTitle }));
    check(!!layout && layout.mainW > layout.sideW + 100,
      '主列明显宽于右栏：' + JSON.stringify(layout && { mainW: layout.mainW, sideW: layout.sideW }));
    check(!!layout && layout.bodyPad === '0px', '两栏自己控间距，外层 body 不再叠 padding：' + (layout && layout.bodyPad));

    /* ② 内容在主列、属性在右栏，标题排最前 */
    const place = await ev(`(() => {
      const f = document.getElementById('formLogEdit');
      const main = document.querySelector('#modal .pf-main');
      const side = document.querySelector('#modal .pf-side');
      const inMain = el => !!(el && main && main.contains(el));
      const inSide = el => !!(el && side && side.contains(el));
      const title = f.querySelector('input[name="title"]');
      const next = f.querySelector('input[name="nextAction"]');
      const detail = f.querySelector('textarea[name="detail"]');
      const sol = f.querySelector('textarea[name="solution"]');
      const firstLabel = main && main.querySelector('.field label');
      return {
        titleInMain: inMain(title), nextInMain: inMain(next), detailInMain: inMain(detail),
        solInMain: inMain(sol),
        kindInSide: inSide(f.querySelector('select[name="kind"]')),
        statusInSide: inSide(f.querySelector('select[name="status"]')),
        dateInSide: inSide(f.querySelector('input[name="date"]')),
        projInSide: inSide(f.querySelector('select[name="projectId"]')),
        prioInSide: inSide(f.querySelector('select[name="priority"]')),
        ownerInSide: inSide(f.querySelector('select[name="ownerId"]')),
        assetInSide: inSide(f.querySelector('select[name="assetIds"]')),
        titleFirst: firstLabel ? firstLabel.textContent.trim() : '',
        order: {
          titleBeforeNext: !!(title.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING),
          nextBeforeDetail: !!(next.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING),
          detailBeforeSol: !!(detail.compareDocumentPosition(sol) & Node.DOCUMENT_POSITION_FOLLOWING)
        },
        detailH: Math.round(detail.getBoundingClientRect().height)
      };
    })()`);
    check(place.titleInMain && place.nextInMain && place.detailInMain && place.solInMain,
      '标题 / 下一步动作 / 描述 / 结论都在主列：' + JSON.stringify(place && {
        t: place.titleInMain, n: place.nextInMain, d: place.detailInMain, s: place.solInMain }));
    check(place.kindInSide && place.statusInSide && place.dateInSide && place.projInSide &&
          place.prioInSide && place.ownerInSide && place.assetInSide,
      '类型 / 状态 / 日期 / 项目 / 优先级 / 责任人 / 设备都在右栏：' + JSON.stringify(place && {
        k: place.kindInSide, st: place.statusInSide, dt: place.dateInSide, pj: place.projInSide,
        pr: place.prioInSide, ow: place.ownerInSide, as: place.assetInSide }));
    check(/^标题/.test(place.titleFirst), '主列第一个字段是「标题」：' + place.titleFirst);
    check(place.order.titleBeforeNext && place.order.nextBeforeDetail && place.order.detailBeforeSol,
      '主列顺序：标题 → 下一步动作 → 描述 → 结论：' + JSON.stringify(place.order));
    check(place.detailH >= 140, '描述编辑区至少 140px 高：' + place.detailH + 'px');

    /* ③ 子任务在右栏底部（编辑态才有） */
    const sub = await ev(`(() => {
      const f = document.getElementById('formLogEdit');
      const side = document.querySelector('#modal .pf-side');
      const box = f.querySelector('.subtask-box');
      return { has: !!box, inSide: !!(box && side && side.contains(box)),
        items: box ? box.querySelectorAll('.subtask-item').length : 0 };
    })()`);
    check(sub.has && sub.inSide && sub.items === 2, '子任务清单在右栏、条目齐全：' + JSON.stringify(sub));

    /* ④ 新增待办：截止日期出现在右栏；切成备忘就收起 */
    const todo = await ev(`(async () => {
      closeModal(); await new Promise(r => setTimeout(r, 200));
      openLogModal(null, null, 'todo', 'p1');
      await new Promise(r => setTimeout(r, 500));
      const f = document.getElementById('formLogEdit');
      const side = document.querySelector('#modal .pf-side');
      const due = f.querySelector('[data-log-due]');
      const r = { dueShown: !!due && !due.hidden, dueInSide: !!(due && side.contains(due)),
        subCount: f.querySelectorAll('.subtask-item').length,
        label: (f.querySelector('[data-log-date-label]') || {}).textContent || '' };
      const k = f.querySelector('select[name="kind"]');
      k.value = 'note'; k.dispatchEvent(new Event('change'));
      r.noteDueHidden = due.hidden;
      return r;
    })()`);
    check(todo.dueShown && todo.dueInSide, '待办的截止日期在右栏：' + JSON.stringify(todo));
    check(todo.subCount === 0, '新增态不显示子任务清单');
    check(todo.noteDueHidden, '切成备忘后截止日期收起：' + todo.noteDueHidden);

    /* ⑤ 不横向溢出 */
    const overflow = await ev(`(() => {
      const m = document.getElementById('modal');
      const cols = document.querySelector('#modal .pf-cols');
      return { modalOver: m.scrollWidth - m.clientWidth, colsOver: cols ? cols.scrollWidth - cols.clientWidth : 0 };
    })()`);
    check(overflow.modalOver <= 2 && overflow.colsOver <= 2, '两栏没有横向溢出：' + JSON.stringify(overflow));

    console.log('\n问题 / 待办两栏布局回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
