/* 看板拖到「已解决」必须写结论 回归
 * 覆盖：拖拽到「已解决」先弹结案窗、状态不变；
 *       结论太短被拦、写足后落状态并关窗（不再叠一层详情）；
 *       已有结论的直接拖动放行；点圆点改「已解决」同一道闸；
 *       取消 = 什么都没发生；拖到其它列不受影响。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8907, CDP = 8924;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kr-e2e-'));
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
    await ev(`window.__krErr = [];
      window.addEventListener('error', e => window.__krErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__krErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    /* ---------------- 0. 造两条问题：一条没结论、一条早有结论 ---------------- */
    const seeded = await ev(`(() => {
      const pid = (DATA.projects[0] || {}).id || '';
      DATA.logs = DATA.logs.filter(l => !/^kr_/.test(l.id));
      DATA.logs.push({ id: 'kr_a', kind: 'issue', status: 'open', title: '拖拽关单测试-没结论',
        date: todayKey(), projectId: pid, detail: '', solution: '', updates: [], planIds: [],
        createdAt: Date.now(), updatedAt: Date.now() });
      DATA.logs.push({ id: 'kr_b', kind: 'issue', status: 'doing', title: '拖拽关单测试-早有结论',
        date: todayKey(), projectId: pid, detail: '', solution: '两端 MTU 不一致，统一 9000 后恢复', updates: [], planIds: [],
        createdAt: Date.now(), updatedAt: Date.now() });
      DATA.logs.push({ id: 'kr_c', kind: 'issue', status: 'open', title: '圆点关单测试',
        date: todayKey(), projectId: pid, detail: '', solution: '', updates: [], planIds: [],
        createdAt: Date.now(), updatedAt: Date.now() });
      state.view = 'ops'; state.opsTab = 'board';
      save(); render();
      return { pid };
    })()`);
    await settle();

    /* 拖动模拟：dragstart 打在卡片上，dragover / drop 打在目标列上 */
    const dragTo = (id, st) => ev(`(() => {
      const card = document.querySelector('[data-issue-card="${id}"]');
      const col = document.querySelector('.ik-col[data-drop-status="${st}"]');
      if (!card || !col) return { ok: false };
      const dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return { ok: true };
    })()`).then(r => r);

    const colCount = () => ev(`(() => ({
      open: Array.prototype.filter.call(document.querySelectorAll('.ik-col[data-drop-status="open"] .ik-card'),
        c => /^kr_/.test(c.dataset.issueCard)).length,
      done: Array.prototype.filter.call(document.querySelectorAll('.ik-col[data-drop-status="resolved"] .ik-card'),
        c => /^kr_/.test(c.dataset.issueCard)).length,
      modal: !document.getElementById('modalLayer').hidden,
      resolveForm: !!document.querySelector('#formResolve'),
      title: (document.querySelector('#modal .modal-title') || {}).textContent || ''
    }))()`);

    /* ---------------- 1. 拖到「已解决」：先弹结案窗，状态不动 ---------------- */
    const before = await colCount();
    check(before.open === 2 && before.done === 0, '初始：造的两条问题都在「待处理」，已解决列没有它们：' + JSON.stringify(before));

    await dragTo('kr_a', 'resolved');
    await settle();
    const gate = await colCount();
    const gateData = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'kr_a');
      return { status: l.status, sol: l.solution || '', ups: (l.updates || []).length };
    })()`);
    check(gate.resolveForm, '拖到「已解决」弹出结案窗（不是直接改状态）');
    check(/关闭/.test(gate.title), '结案窗标题说明这是「关闭」动作：' + gate.title);
    check(gateData.status === 'open' && gateData.ups === 0, '拖动当下状态没变、也没写流水：' + JSON.stringify(gateData));
    check(gate.open === 2 && gate.done === 0, '看板仍然两条在待处理，没有提前跳列');

    /* ---------------- 2. 结论太短：拦住，不落状态 ---------------- */
    const short = await ev(`(async () => {
      const ta = document.querySelector('#formResolve textarea[name="solution"]');
      ta.value = '好了';
      document.querySelector('#formResolve').requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const l = DATA.logs.find(x => x.id === 'kr_a');
      return { status: l.status, stillOpen: !!document.querySelector('#formResolve'),
        toast: (document.querySelector('.toast, #toast, .toast-box') || {}).textContent || '' };
    })()`);
    check(short.stillOpen && short.status === 'open', '结论不足 8 个字被拦下，窗口留在原地：' + JSON.stringify(short));

    /* ---------------- 3. 结论写足：落状态、关窗、不叠详情 ---------------- */
    const filled = await ev(`(async () => {
      const ta = document.querySelector('#formResolve textarea[name="solution"]');
      ta.value = '主备心跳抖动是两端 MTU 不一致，统一 9000 后恢复，观察 3 天不再复发';
      document.querySelector('#formResolve').requestSubmit();
      await new Promise(r => setTimeout(r, 500));
      const l = DATA.logs.find(x => x.id === 'kr_a');
      const last = (l.updates || []).slice(-1)[0] || {};
      return {
        status: l.status, sol: l.solution || '', lastStatus: last.status, lastText: last.text || '',
        modal: !document.getElementById('modalLayer').hidden,
        detailOpen: !!document.querySelector('#formLogUpdate'),
        col: (Array.prototype.find.call(document.querySelectorAll('.ik-col[data-drop-status="resolved"] .ik-card'),
          c => c.dataset.issueCard === 'kr_a') || {}).dataset ? true : false
      };
    })()`);
    check(filled.status === 'resolved', '结案提交后状态落到「已解决」');
    check(filled.lastStatus === 'resolved' && /MTU/.test(filled.lastText), '结论同时进了跟进流水：' + filled.lastText.slice(0, 20));
    check(!filled.modal, '关窗后不再叠一层问题详情（拖拽入口回看板）');
    check(filled.col, '卡片已经在「已解决」列');

    /* ---------------- 4. 早有结论的：拖动直接放行，不再问一遍 ---------------- */
    await dragTo('kr_b', 'resolved');
    await settle();
    const direct = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'kr_b');
      return { status: l.status, form: !!document.querySelector('#formResolve'),
        modal: !document.getElementById('modalLayer').hidden };
    })()`);
    check(direct.status === 'resolved' && !direct.form, '已有合格结论的问题，拖过去直接关，不重复逼问');
    check(!direct.modal, '这条也没留下多余弹窗');

    /* ---------------- 5. 点圆点改「已解决」走同一道闸 ---------------- */
    const dot = await ev(`(async () => {
      const card = document.querySelector('[data-issue-card="kr_c"]');
      const b = card.querySelector('.ik-dot-resolved');
      b.click();
      await new Promise(r => setTimeout(r, 350));
      const l = DATA.logs.find(x => x.id === 'kr_c');
      return { status: l.status, form: !!document.querySelector('#formResolve') };
    })()`);
    check(dot.form && dot.status === 'open', '点圆点改「已解决」同样先要结论：' + JSON.stringify(dot));

    /* 取消 = 什么都没发生 */
    const cancel = await ev(`(async () => {
      const b = document.querySelector('#modal [data-action="close-modal"]');
      b.click();
      await new Promise(r => setTimeout(r, 350));
      const l = DATA.logs.find(x => x.id === 'kr_c');
      return { status: l.status, modal: !document.getElementById('modalLayer').hidden, ups: (l.updates || []).length };
    })()`);
    check(cancel.status === 'open' && !cancel.modal && cancel.ups === 0,
      '取消结案窗：状态、流水都没动：' + JSON.stringify(cancel));

    /* ---------------- 6. 拖到别的列不受影响 ---------------- */
    await dragTo('kr_c', 'doing');
    await settle();
    const other = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'kr_c');
      return { status: l.status, form: !!document.querySelector('#formResolve'),
        ups: (l.updates || []).length };
    })()`);
    check(other.status === 'doing' && !other.form && other.ups === 1,
      '拖到「处理中」照旧直接改状态并留一条流水：' + JSON.stringify(other));

    const errs = await ev(`window.__krErr || []`);
    check(!errs.length, '全程没有未捕获异常：' + JSON.stringify(errs));

    console.log('\n看板拖拽必须写结论：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
