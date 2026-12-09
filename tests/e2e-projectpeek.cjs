/* 项目速览（就地查看）· 端到端回归
 *
 * 以前任何地方点到项目 chip 都会 closeModal + 跳到项目档案：
 * 复核到一半、写安排写到一半都会被打断，回来还得重新找位置。
 * 现在改成叠一层「项目速览」，关掉就回到原处，只有点「打开完整档案」才真的跳页。
 *
 *   ① 工作复核表里点项目 chip：弹速览、停在当前页
 *   ② 速览里有客户 / 经理 / 进度 / 最近安排 / 未结事项
 *   ③ 从别的弹窗里点进来：叠在上面，关掉回到原表单且内容还在
 *   ④ 点「打开完整档案」才跳页，并且弹窗层要关干净
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8985, CDP = 8986;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-peek-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文切换中，继续等 */ }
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
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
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

    /* 备一条项目 + 一条安排，模拟「复核时遇到项目 chip」 */
    const seeded = await ev(`(async () => {
      let sid = (DATA.people[0] || {}).id || '';
      if (!sid) { sid = 'pk-person'; DATA.people.push({ id: sid, name: '速览测试员', status: 'active' }); }
      const pid = 'pk-proj';
      DATA.projects.push({ id: pid, name: '速览测试项目', code: 'PEEK-1', status: 'active',
        color: '#2D7FF9', client: { company: '速览客户', contact: '张工', phone: '13800000000' },
        startDate: '2026-11-01', dueDate: '2026-12-31', managerId: sid, stage: 'impl' });
      DATA.plans.push({ id: 'pk-plan', projectId: pid, date: '2026-11-24', period: 'allday',
        title: '速览测试安排', status: 'todo', staffIds: [sid] });
      DATA.logs.push({ id: 'pk-todo', projectId: pid, kind: 'todo', title: '速览未结待办', status: 'todo', date: '2026-11-20' });
      save(); render();
      await new Promise(r => setTimeout(r, 200));
      return { pid: pid, sid: sid };
    })()`);

    /* 1. 复核表里点项目 chip：弹速览、不离开当前页 */
    const peek = await ev(`(async () => {
      state.view = 'review'; state.reviewDim = 'time'; state.reviewScope = 'month';
      state.reviewDate = '2026-11-24'; render();
      await new Promise(r => setTimeout(r, 250));
      /* 复核表里可能还有示例数据，按项目名找我们自己那条 */
      const chip = Array.from(document.querySelectorAll('.wk-proj .ent-chip'))
        .find(x => x.textContent.indexOf('速览测试项目') >= 0 || (x.getAttribute('title') || '').indexOf('速览测试项目') >= 0);
      if (!chip) return { err: 'no chip', html: (document.querySelector('.review-table') || {}).className || '' };
      chip.click();
      await new Promise(r => setTimeout(r, 300));
      const m = document.getElementById('modal');
      const layer = document.getElementById('modalLayer');
      return {
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        body: m.textContent.replace(/\\s+/g, ' ').trim(),
        view: state.view,
        layerOpen: !layer.hidden,
        hasOpenBtn: !!m.querySelector('[data-action="goto"][data-select-project="pk-proj"]')
      };
    })()`);
    check(!peek.err && /速览测试项目/.test(peek.title || ''), '点项目 chip 弹出项目速览：' + (peek.title || peek.err));
    check(peek.view === 'review', '速览不会把当前页面换掉（仍是工作复核）：' + peek.view);
    check(/速览客户/.test(peek.body) && /项目经理/.test(peek.body) && /项目进度/.test(peek.body),
      '速览里带客户 / 项目经理 / 进度');
    check(/最近安排/.test(peek.body) && /速览测试安排/.test(peek.body), '速览里能看到最近安排');
    check(/未结事项/.test(peek.body) && /速览未结待办/.test(peek.body), '速览里能看到未结事项');
    check(peek.hasOpenBtn, '速览里有明确的「打开完整档案」按钮');

    /* 2. 从另一个弹窗里点项目：叠在上面，关掉回到原表单且内容还在 */
    const stack = await ev(`(async () => {
      closeModal();
      openPlanModal('pk-plan');
      await new Promise(r => setTimeout(r, 300));
      const ta = document.querySelector('#modal textarea[name="note"]') || document.querySelector('#modal textarea');
      if (ta) { ta.value = '写了一半的备注'; ta.dispatchEvent(new Event('input', { bubbles: true })); }
      openEntity('project', 'pk-proj');
      await new Promise(r => setTimeout(r, 300));
      const m = document.getElementById('modal');
      const peekTitle = (m.querySelector('.modal-title') || {}).textContent || '';
      closeModal();
      await new Promise(r => setTimeout(r, 250));
      const back = document.querySelector('#modal .modal-title');
      const ta2 = document.querySelector('#modal textarea[name="note"]') || document.querySelector('#modal textarea');
      return { peekTitle: peekTitle, backTitle: back ? back.textContent : '',
        formBack: !!document.getElementById('formPlan'),
        kept: ta2 ? ta2.value : '(no textarea)' };
    })()`);
    check(/速览测试项目/.test(stack.peekTitle), '从弹窗里点项目也是叠一层速览：' + stack.peekTitle);
    check(stack.formBack && !/速览测试项目/.test(stack.backTitle), '关掉速览回到原来的安排表单：' + stack.backTitle);
    check(stack.kept === '写了一半的备注', '原表单里写了一半的内容还在：' + stack.kept);

    /* 3. 只有「打开完整档案」才跳页，并且弹窗层要关干净 */
    const jump = await ev(`(async () => {
      closeModal();
      openEntity('project', 'pk-proj');
      await new Promise(r => setTimeout(r, 300));
      const btn = document.querySelector('#modal [data-action="goto"][data-select-project]');
      btn.click();
      await new Promise(r => setTimeout(r, 350));
      return { view: state.view, sel: state.selectedProjectId,
        layerHidden: document.getElementById('modalLayer').hidden,
        head: (document.querySelector('.pd-title, .page-title, h1') || {}).textContent || '' };
    })()`);
    check(jump.view === 'projects' && jump.sel === 'pk-proj', '点「打开完整档案」才跳到项目档案：' + JSON.stringify(jump));
    check(jump.layerHidden, '跳页后弹窗层已关干净（不会压在新页面上）');

    /* 4. 编号要能点一下复制：副标题里的小编号 + 完整档案头部那行 */
    const codeCopy = await ev(`(async () => {
      closeModal();
      state.view = 'dashboard'; render();
      openEntity('project', 'pk-proj');
      await new Promise(r => setTimeout(r, 300));
      const el = document.querySelector('#modal .modal-sub .cp-inline');
      const orig = window.copyText;
      let got = '';
      window.copyText = t => { got = t; };
      if (el) el.click();
      await new Promise(r => setTimeout(r, 120));
      window.copyText = orig;
      const sub = (document.querySelector('#modal .modal-sub') || {}).textContent || '';
      closeModal();
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'pk-proj'; render();
      await new Promise(r => setTimeout(r, 300));
      const headEl = document.querySelector('.detail-code .cp-inline');
      let got2 = '';
      window.copyText = t => { got2 = t; };
      if (headEl) headEl.click();
      await new Promise(r => setTimeout(r, 120));
      window.copyText = orig;
      return { sub: sub, got: got, hasIcon: !!(el && el.querySelector('svg')),
        headHit: !!headEl, got2: got2,
        headText: ((document.querySelector('.detail-code') || {}).textContent || '').slice(0, 40) };
    })()`);
    check(codeCopy.got === 'PEEK-1' && /PEEK-1/.test(codeCopy.sub),
      '速览副标题里的项目编号可点击复制：' + JSON.stringify({ sub: codeCopy.sub, got: codeCopy.got }));
    check(codeCopy.hasIcon, '编号后面带一个小复制图标，看得出可以点');
    check(codeCopy.headHit && codeCopy.got2 === 'PEEK-1',
      '完整档案头部那行编号同样可点击复制：' + codeCopy.headText);

    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n项目速览 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
