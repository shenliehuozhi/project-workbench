/* 待办清单「项目胶囊 + 标题」版式 回归
 * 覆盖：表头 5 列（关联项目列已并进标题）/ 有项目是胶囊标签、没项目是虚线可点胶囊（点开编辑去关联）/
 *       「以后再说」胶囊 / 标题层级高于项目名 / 超长项目名省略 / 「+ 加子任务」悬停才现身 /
 *       底部「已排期 N 条」加粗 + 说明降一档。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8917, CDP = 9417;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-todochips-e2e-'));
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
    const settle = (ms = 400) => sleep(ms);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* ---------------- 造数据：有项目 / 没项目 / 超长项目名 / 已排期各一条 ---------------- */
    const seeded = await ev(`(async () => {
      const now = Date.now();
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '演示项目甲', code: 'D-1', status: 'active' },
          { id: 'p2', name: '超长项目名称用于验证省略号是否正常工作并且不会把标题挤变形', code: 'D-2', status: 'active' }
        ],
        plans: [{ id: 'pl1', projectId: 'p1', date: todayKey(), title: '已排期事项', status: 'todo',
          period: 'morning', staff: '', staffIds: [] }],
        logs: [
          { id: 'a', kind: 'todo', title: '有项目的待办', projectId: 'p1', date: '', dueDate: '2026-12-18', status: 'open', createdAt: now - 4000, updates: [] },
          { id: 'b', kind: 'todo', title: '没项目的待办', projectId: '', date: '', dueDate: '', status: 'open', createdAt: now - 3000, updates: [] },
          { id: 'c', kind: 'todo', title: '超长项目名的待办', projectId: 'p2', date: '', dueDate: '', status: 'open', createdAt: now - 2000, updates: [] },
          { id: 'd', kind: 'todo', title: '已排期的待办', projectId: 'p1', date: '', dueDate: '', status: 'open', planIds: ['pl1'], createdAt: now - 1000, updates: [] }
        ]
      }));
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open';
      render();
      await new Promise(r => setTimeout(r, 300));
      return {
        cols: document.querySelectorAll('.issue-table thead th').length,
        heads: Array.from(document.querySelectorAll('.issue-table thead th')).map(t => t.textContent.trim()).join('|')
      };
    })()`);
    check(seeded.cols === 5 && !/关联项目/.test(seeded.heads),
      '表头 5 列且「关联项目」列已并入标题：' + JSON.stringify(seeded));

    /* ---------------- 1. 有项目：胶囊标签，不是按钮 ---------------- */
    const linked = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /有项目的待办/.test(r.textContent));
      const el = tr.querySelector('.td-proj');
      const name = el.querySelector('.td-proj-name');
      return { tag: el.tagName, text: el.textContent.trim(), hasName: !!name, isNone: el.classList.contains('is-none'),
        action: el.dataset.action, pid: el.dataset.project, cursor: getComputedStyle(el).cursor,
        font: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight,
        radius: getComputedStyle(el).borderTopLeftRadius, bg: getComputedStyle(el).backgroundColor };
    })()`);
    check(linked.tag === 'BUTTON' && linked.text === '演示项目甲' && linked.hasName && !linked.isNone,
      '有项目：胶囊显示项目名（可点按钮）：' + JSON.stringify(linked));
    check(linked.action === 'proj-peek' && linked.pid === 'p1' && linked.cursor === 'pointer',
      '胶囊点了能看项目档案，光标明确可点：' + JSON.stringify([linked.action, linked.cursor]));
    check(parseFloat(linked.radius) >= 10 && /color|rgb/.test(linked.bg),
      '有项目：胶囊是圆角 + 浅色底，不再是纯灰字：' + JSON.stringify([linked.radius, linked.bg]));

    /* ---------------- 2. 没项目：虚线橙胶囊本身就是「去关联」入口 ---------------- */
    const none = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /没项目的待办/.test(r.textContent));
      const el = tr.querySelector('.td-proj');
      return { tag: el.tagName, isNone: el.classList.contains('is-none'), action: el.dataset.action, id: el.dataset.id,
        text: el.textContent.trim(), plus: (el.querySelector('.td-proj-plus') || {}).textContent,
        border: getComputedStyle(el).borderTopStyle, title: el.title };
    })()`);
    check(none.tag === 'BUTTON' && none.isNone && none.action === 'edit-log' && none.id === 'b',
      '没项目：虚线胶囊就是「关联项目」入口，点了直接开编辑：' + JSON.stringify(none));
    check(/未关联项目/.test(none.text) && none.plus === '+' && none.border === 'dashed',
      '没项目：文案 + 加号 + 虚线一眼看出「待补关联」：' + JSON.stringify([none.text, none.plus, none.border]));

    /* ---------------- 3. 点胶囊能真的打开编辑（不是死标签） ---------------- */
    await ev(`document.querySelector('.td-proj.is-none').click()`);
    await settle();
    const opened = await ev(`(() => {
      const f = document.getElementById('formLogEdit');
      const layer = document.getElementById('modalLayer');
      return { open: !!f && !layer.hidden, editId: f ? f.dataset.editId : '' };
    })()`);
    check(opened.open && opened.editId === 'b', '点虚线胶囊打开编辑表单并能改项目：' + JSON.stringify(opened));
    /* 彻底关到底（hard）：不留 #modal 里的残内容，否则下一次 openModalAbove 会把它压栈，
       关档案弹窗时又「返回上一层」到这张旧表单 */
    await ev(`closeModal({ hard: true })`);
    await settle();
    check(await ev(`document.getElementById('modalLayer').hidden && !document.getElementById('modal').firstChild`),
      '编辑表单关到底，没有残层留给下一步');

    /* ---------------- 3b. 点已关联的项目胶囊：弹窗看项目档案，列表原地不动 ---------------- */
    const peek = await ev(`(async () => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /有项目的待办/.test(r.textContent));
      tr.querySelector('.td-proj').click();
      await new Promise(r => setTimeout(r, 350));
      const m = document.getElementById('modal');
      const body = m.querySelector('.modal-body');
      return {
        open: !document.getElementById('modalLayer').hidden && !!body,
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        hasName: body ? /演示项目甲/.test(body.textContent) : false,
        hasChips: body ? body.querySelectorAll('.detail-chips .chip').length : 0,
        full: !!m.querySelector('[data-action="proj-peek-full"]'),
        stillList: !!document.querySelector('.issue-table')
      };
    })()`);
    check(peek.open && /项目档案/.test(peek.title) && /演示项目甲/.test(peek.title),
      '点胶囊弹出「项目档案 · 项目名」只读弹窗：' + JSON.stringify(peek.title));
    check(peek.hasName && peek.hasChips >= 4 && peek.full,
      '弹窗里是档案正文（信息条 + 打开完整档案），不是空壳：' + JSON.stringify([peek.hasName, peek.hasChips, peek.full]));
    check(peek.stillList, '档案弹窗叠在待办列表上，列表没被切走：' + peek.stillList);

    /* ---------------- 3c. 档案里「最近的安排」点一行：叠一层只读详情，关掉回档案 ---------------- */
    const sched = await ev(`(async () => {
      const row = document.querySelector('#modal .peek-row[data-action="open-sched-plan"]');
      const before = (document.querySelector('#modal .modal-title') || {}).textContent || '';
      if (row) row.click();
      await new Promise(r => setTimeout(r, 450));
      const ro = document.querySelector('#modal .modal-body[data-ro-plan]');
      return { exists: !!row, tag: row ? row.tagName : '', before: before,
        ro: !!ro, roId: ro ? ro.dataset.roPlan : '',
        back: !!document.querySelector('#modal .modal-body[data-ro-plan]') };
    })()`);
    check(sched.exists && sched.tag === 'BUTTON', '「最近的安排」每行是可点按钮，不是纯文字：' + JSON.stringify([sched.exists, sched.tag]));
    check(sched.ro && sched.roId === 'pl1', '点一行打开那条安排的只读详情：' + JSON.stringify([sched.ro, sched.roId]));
    await ev(`closeModal()`);
    await settle(300);
    check(await ev(`!!document.querySelector('#modal [data-action="proj-peek-full"]')`),
      '关掉安排详情回到项目档案（不是一路退回列表）');

    await ev(`closeModal()`);
    await settle(250);
    check(await ev(`document.getElementById('modalLayer').hidden && !!document.querySelector('.issue-table')`),
      '再关一次才回到待办列表');

    /* ---------------- 4. 「以后再说」胶囊 + 标题层级 ---------------- */
    const look = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /没项目的待办/.test(r.textContent));
      const chip = tr.querySelector('.due-chip');
      const link = tr.querySelector('.issue-link');
      const proj = tr.querySelector('.td-proj');
      const cs = el => getComputedStyle(el);
      return {
        chipText: chip ? chip.textContent.trim() : '', chipRadius: chip ? cs(chip).borderTopLeftRadius : '',
        titleSize: parseFloat(cs(link).fontSize), titleWeight: cs(link).fontWeight,
        projSize: parseFloat(cs(proj).fontSize), projWeight: cs(proj).fontWeight
      };
    })()`);
    check(look.chipText === '以后再说' && parseFloat(look.chipRadius) >= 8,
      '没截止日期显示「以后再说」小胶囊，不和正文灰字混一起：' + JSON.stringify(look.chipText));
    check(look.titleSize > look.projSize && Number(look.titleWeight) >= 600 && Number(look.projWeight) <= 500,
      '标题仍是主体（更大更重），项目名服从：' + JSON.stringify([look.titleSize, look.titleWeight, look.projSize, look.projWeight]));

    /* ---------------- 5. 超长项目名省略，不挤标题 ---------------- */
    const clipped = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /超长项目名的待办/.test(r.textContent));
      const name = tr.querySelector('.td-proj-name');
      const link = tr.querySelector('.issue-link');
      const title = tr.querySelector('.td-title');
      return { clipped: name.scrollWidth > name.clientWidth + 1, ellipsis: getComputedStyle(name).textOverflow,
        titleWidth: Math.round(link.getBoundingClientRect().width),
        titleLines: Math.round(link.getBoundingClientRect().height / parseFloat(getComputedStyle(link).lineHeight || 19)),
        overflow: Math.round(title.scrollWidth - title.clientWidth) };
    })()`);
    check(clipped.clipped && clipped.ellipsis === 'ellipsis' && clipped.overflow <= 1 && clipped.titleLines <= 1,
      '超长项目名自己省略，不把标题挤换行、也不撑出界：' + JSON.stringify(clipped));

    /* ---------------- 6. 「+ 加子任务」默认隐藏，悬停行才现身 ---------------- */
    const restOpacity = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /有项目的待办/.test(r.textContent));
      const btn = tr.querySelector('.st-quick-btn');
      return { opacity: getComputedStyle(btn).opacity, title: btn.title };
    })()`);
    const box = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /有项目的待办/.test(r.textContent));
      const r = tr.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' });
    await sleep(350);
    const hoverOpacity = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('.issue-table tbody tr')).find(r => /有项目的待办/.test(r.textContent));
      return getComputedStyle(tr.querySelector('.st-quick-btn')).opacity;
    })()`);
    check(restOpacity.opacity === '0' && hoverOpacity === '1',
      '「+」默认不出现、行悬停才现身：' + JSON.stringify([restOpacity.opacity, hoverOpacity]));
    check(/子任务/.test(restOpacity.title), '「+」的 title 说明加的是子任务，不再含义不明：' + restOpacity.title);

    /* ---------------- 7. 底部「已排期」说明降噪 ---------------- */
    const foot = await ev(`(() => {
      const head = document.querySelector('.sched-head');
      if (!head) return { missing: true };
      const b = head.querySelector('b');
      const sub = head.querySelector('.sched-sub');
      return { text: head.textContent.replace(/\\s+/g, ' ').trim(), bold: b ? b.textContent.trim() : '',
        bSize: b ? parseFloat(getComputedStyle(b).fontSize) : 0,
        subSize: sub ? parseFloat(getComputedStyle(sub).fontSize) : 0,
        stillOld: /已交给工作安排/.test(head.textContent) };
    })()`);
    check(!foot.missing && foot.bold === '已排期 1 条', '底部保留加粗的「已排期 1 条」：' + JSON.stringify(foot.bold));
    check(foot.subSize > 0 && foot.subSize < foot.bSize && !foot.stillOld,
      '解释句降一档字号、不再和条数同权重：' + JSON.stringify([foot.subSize, foot.bSize]));

    /* ---------------- 7b. 「已排期」块：项目名也能点开档案（不做成大胶囊，保持紧凑） ---------------- */
    const schedProj = await ev(`(() => {
      const el = document.querySelector('.sched-row .sched-proj');
      if (!el) return { missing: true };
      const cs = getComputedStyle(el);
      return { tag: el.tagName, text: el.textContent.trim(), action: el.dataset.action,
        pid: el.dataset.project, cursor: cs.cursor, size: cs.fontSize, border: cs.borderTopWidth };
    })()`);
    check(!schedProj.missing && schedProj.tag === 'BUTTON' && schedProj.action === 'proj-peek' && schedProj.pid === 'p1',
      '「已排期」行里的项目名可点开档案：' + JSON.stringify(schedProj));
    check(parseFloat(schedProj.size) <= 12 && schedProj.border === '0px' && schedProj.cursor === 'pointer',
      '它仍是紧凑文字、不带边框（没被撑成大胶囊）：' + JSON.stringify([schedProj.size, schedProj.border]));

    /* ---------------- 8. 看板视图：项目也走同一套胶囊，点了能看档案 ---------------- */
    const board = await ev(`(async () => {
      state.todoView = 'board'; render();
      await new Promise(r => setTimeout(r, 300));
      const card = Array.from(document.querySelectorAll('.todo-board .ik-card'))
        .find(c => ((c.querySelector('.ik-title') || {}).textContent || '').includes('有项目的待办'));
      const pill = card && card.querySelector('.ik-proj');
      const name = pill && pill.querySelector('.ik-proj-name');
      const noneCard = Array.from(document.querySelectorAll('.todo-board .ik-card'))
        .find(c => ((c.querySelector('.ik-title') || {}).textContent || '').includes('没项目的待办'));
      const none = noneCard && noneCard.querySelector('.ik-proj.is-none');
      const cs = pill ? getComputedStyle(pill) : null;
      return {
        pill: pill ? { tag: pill.tagName, action: pill.dataset.action, pid: pill.dataset.project,
          pc: pill.style.getPropertyValue('--pc').trim(), radius: cs.borderRadius,
          text: pill.textContent.trim(), nameEl: !!name,
          dot: getComputedStyle(pill.querySelector('.dot')).backgroundColor, cursor: cs.cursor } : null,
        none: none ? { tag: none.tagName, text: none.textContent.trim() } : null
      };
    })()`);
    check(board.pill && board.pill.tag === 'BUTTON' && board.pill.action === 'proj-peek' && board.pill.pid === 'p1',
      '待办看板卡的项目胶囊可点开档案：' + JSON.stringify(board.pill));
    check(board.pill && board.pill.nameEl && board.pill.radius === '999px' && board.pill.cursor === 'pointer',
      '看板胶囊和列表同一套样式（省略包在内层、圆角、可点光标）：' + JSON.stringify([board.pill && board.pill.nameEl, board.pill && board.pill.radius]));
    /* seed 没给 color，由 normalize 分配；断言「色点跟着 --pc 走」而不是某个具体色值 */
    const pcHex = ((board.pill && board.pill.pc) || '').replace('#', '');
    const pcRgb = pcHex.length === 6
      ? 'rgb(' + [0, 2, 4].map(i => parseInt(pcHex.slice(i, i + 2), 16)).join(', ') + ')' : '';
    check(board.pill && /^#[0-9a-f]{6}$/i.test(board.pill.pc) && board.pill.dot === pcRgb,
      '看板胶囊用项目自己的颜色，不再一律主色：' + JSON.stringify([board.pill && board.pill.pc, board.pill && board.pill.dot, pcRgb]));
    check(board.none && board.none.tag === 'SPAN' && /未关联项目/.test(board.none.text),
      '看板上的「未关联项目」仍只是说明（卡片整体可拖拽）：' + JSON.stringify(board.none));

    const peekB = await ev(`(async () => {
      const card = Array.from(document.querySelectorAll('.todo-board .ik-card'))
        .find(c => ((c.querySelector('.ik-title') || {}).textContent || '').includes('有项目的待办'));
      card.querySelector('.ik-proj').click();
      await new Promise(r => setTimeout(r, 350));
      const m = document.getElementById('modal');
      return { open: !document.getElementById('modalLayer').hidden && !!m.querySelector('.modal-body'),
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        stillBoard: !!document.querySelector('.todo-board') };
    })()`);
    check(peekB.open && /项目档案/.test(peekB.title) && peekB.stillBoard,
      '点看板胶囊弹出的也是只读档案，看板原地不动：' + JSON.stringify([peekB.title, peekB.stillBoard]));
    await ev(`closeModal()`);
    await settle(250);
    await ev(`(() => { state.todoView = 'list'; render(); })()`);
    await settle(250);

    console.log('待办清单版式：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
