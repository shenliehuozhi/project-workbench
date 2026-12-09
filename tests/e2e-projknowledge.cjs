/* 项目档案 → 「关联知识」：能就地新建（默认代入当前项目）、能就地编辑。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8895, CDP = 9401;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projkn-'));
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
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
    await ev(`window.__pkErr = [];
      window.addEventListener('error', e => window.__pkErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__pkErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    const made = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pk1', name: '知识项目甲', code: 'PK-001', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户甲' } },
          { id: 'pk2', name: '知识项目乙', code: 'PK-002', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户乙' } }
        ],
        people: [], plans: [], logs: [], tickets: [], accounts: [], batches: [], slots: [],
        assets: [], attachments: [], events: [], templates: [], templatesSeeded: true,
        knowledge: [
          { id: 'k1', title: '割接前先倒会话', category: 'ops', tags: ['割接'],
            summary: '双机切换前先看会话同步状态', body: '## 现象\\n切换后掉线', projectId: 'pk1',
            assetId: '', planIds: [], logId: '', source: 'manual', createdAt: Date.now() - 90000, updatedAt: Date.now() - 90000 }
        ]
      }));
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'pk1'; render();
      return { p: DATA.projects.length, k: DATA.knowledge.length };
    })()`);
    check(made.p === 2 && made.k === 1, '测试数据就位（2 个项目 / 1 条知识）');
    await settle(600);

    /* ---------- 1. 面板上多了「新建知识」，行上有编辑入口 ---------- */
    const panel = await ev(`(() => {
      const el = document.getElementById('pdKnowledge');
      if (!el) return { none: true };
      const add = el.querySelector('[data-action="knowledge-new"]');
      const row = el.querySelector('.kn-mini');
      const edit = row && row.querySelector('[data-action="knowledge-edit"]');
      const main = row && row.querySelector('.kn-mini-main');
      return {
        title: (el.querySelector('.mini-title') || {}).textContent || '',
        add: !!add, addProject: add ? add.dataset.project : '', addText: add ? add.textContent.trim() : '',
        rows: el.querySelectorAll('.kn-mini').length,
        main: !!main,
        edit: !!edit, editId: edit ? edit.dataset.id : '',
        aria: edit ? edit.getAttribute('aria-label') : '',
        tip: edit ? edit.getAttribute('data-tip') : '',
        opacity: edit ? getComputedStyle(edit).opacity : '',
        go: !!el.querySelector('[data-action="goto"]')
      };
    })()`);
    check(!panel.none, '项目档案里有「关联知识」面板');
    check(panel.title.indexOf('关联知识（1）') >= 0, '标题带条数：' + panel.title);
    check(panel.add && panel.addProject === 'pk1', '面板上有「新建知识」，且知道是哪个项目');
    check(panel.addText === '新建知识' || /新建知识/.test(panel.addText), '按钮文字是「新建知识」：' + panel.addText);
    check(panel.go, '「去知识库」入口保留');
    check(panel.rows === 1 && panel.main, '知识按行列出，点行本身仍是查看');
    check(panel.edit && panel.editId === 'k1', '每行右侧有编辑按钮，带这条知识的 id');
    check(/编辑/.test(panel.aria), '无文字图标按钮有 aria-label：' + panel.aria);
    check(/编辑这条知识/.test(panel.tip), '悬停提示说明作用：' + panel.tip);
    check(panel.opacity === '0', '铅笔平时淡出、不抢注意力（opacity ' + panel.opacity + '）');

    /* 悬停：铅笔从 0 显形（headless 里 focus 不算窗口激活，直接走真实鼠标移动） */
    const box = await ev(`(() => {
      const b = document.querySelector('#pdKnowledge [data-action="knowledge-edit"]');
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, buttons: 0 });
    await sleep(80);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, buttons: 0 });
    await sleep(220);
    const hoverShow = await ev(`(() => {
      const b = document.querySelector('#pdKnowledge [data-action="knowledge-edit"]');
      return { opacity: getComputedStyle(b).opacity, hovered: b.closest('.kn-mini').matches(':hover') };
    })()`);
    check(hoverShow.hovered && hoverShow.opacity === '1', '指到这一行铅笔才显形（opacity ' + hoverShow.opacity + '）');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, buttons: 0 });

    /* ---------- 2. 新建：默认代入当前项目 ---------- */
    const openNew = await ev(`(() => {
      document.querySelector('#pdKnowledge [data-action="knowledge-new"]').click();
      const f = document.getElementById('formKnowledge');
      if (!f) return { none: true };
      const head = document.querySelector('#modal .modal-title');
      const sub = document.querySelector('#modal .modal-sub');
      const sel = f.querySelector('select[name="projectId"]');
      const hint = Array.from(f.querySelectorAll('.field-hint')).map(x => x.textContent.trim()).join(' | ');
      return {
        title: head ? head.textContent.trim() : '',
        sub: sub ? sub.textContent.trim() : '',
        pid: sel ? sel.value : '',
        opts: sel ? Array.from(sel.options).map(o => o.value).join(',') : '',
        hint,
        category: (f.querySelector('select[name="category"]') || {}).value || '',
        titleEmpty: (f.querySelector('input[name="title"]') || {}).value === ''
      };
    })()`);
    check(!openNew.none && openNew.title === '新建知识', '点「新建知识」打开新建表单：' + openNew.title);
    check(openNew.pid === 'pk1', '关联项目已默认选中当前项目（pk1）');
    check(openNew.opts.indexOf('pk2') >= 0, '项目下拉仍能改成别的项目（不是写死）');
    check(/知识项目甲/.test(openNew.sub), '弹窗副标题写明会挂到哪个项目：' + openNew.sub);
    check(/默认代入当前项目/.test(openNew.hint), '项目字段下有说明：' + openNew.hint);
    check(openNew.titleEmpty, '标题不会被预填，留给用户自己写');
    check(openNew.category === 'product', '新建知识默认分类是「产品资料」：' + openNew.category);

    const saveNew = await ev(`(() => {
      const f = document.getElementById('formKnowledge');
      f.querySelector('input[name="title"]').value = '本项目新增的巡检清单';
      f.querySelector('input[name="summary"]').value = '每周巡检按这份清单走';
      f.querySelector('select[name="category"]').value = 'scheme';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const k = DATA.knowledge.find(x => x.title === '本项目新增的巡检清单');
      return {
        added: !!k, pid: k ? k.projectId : '', cat: k ? k.category : '',
        modalHidden: document.getElementById('modalLayer').hidden,
        view: state.view, pv: state.projectView, sel: state.selectedProjectId,
        panelTitle: (document.querySelector('#pdKnowledge .mini-title') || {}).textContent || '',
        rows: Array.from(document.querySelectorAll('#pdKnowledge .kn-mini b')).map(x => x.textContent.trim()),
        inOther: DATA.knowledge.filter(x => x.projectId === 'pk2').length
      };
    })()`);
    check(saveNew.added && saveNew.pid === 'pk1', '保存后知识挂到当前项目，不用手选');
    check(saveNew.cat === 'scheme', '分类按表单选择保存');
    check(saveNew.modalHidden, '保存后弹窗关闭，不叠一层详情挡着');
    check(saveNew.view === 'projects' && saveNew.pv === 'detail' && saveNew.sel === 'pk1', '还留在原来那个项目档案页');
    check(/关联知识（2）/.test(saveNew.panelTitle), '面板条数立刻变成 2：' + saveNew.panelTitle);
    check(saveNew.rows[0] === '本项目新增的巡检清单', '新写的知识排在最前：' + saveNew.rows.join(' / '));
    check(saveNew.inOther === 0, '另一项目里不会混进这条');

    /* ---------- 3. 就地编辑：打开就是这条，改完立刻反映 ---------- */
    const openEdit = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('#pdKnowledge .kn-mini'));
      const target = rows.find(r => /本项目新增的巡检清单/.test(r.textContent));
      target.querySelector('[data-action="knowledge-edit"]').click();
      const f = document.getElementById('formKnowledge');
      if (!f) return { none: true };
      return {
        title: (document.querySelector('#modal .modal-title') || {}).textContent.trim(),
        v: f.querySelector('input[name="title"]').value,
        pid: f.querySelector('select[name="projectId"]').value,
        summary: f.querySelector('input[name="summary"]').value,
        cat: f.querySelector('select[name="category"]').value,
        bodyHint: !!f.querySelector('textarea[name="body"]')
      };
    })()`);
    check(!openEdit.none && openEdit.title === '编辑知识', '点铅笔打开编辑表单：' + openEdit.title);
    check(openEdit.v === '本项目新增的巡检清单' && openEdit.summary === '每周巡检按这份清单走',
      '表单带出这条的标题与摘要');
    check(openEdit.pid === 'pk1' && openEdit.cat === 'scheme', '项目和分类也带出来了');
    check(openEdit.bodyHint, '正文编辑区在');

    const saveEdit = await ev(`(() => {
      const f = document.getElementById('formKnowledge');
      f.querySelector('input[name="title"]').value = '巡检清单（每周五）';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const k = knowledgeById('k1');
      const rows = Array.from(document.querySelectorAll('#pdKnowledge .kn-mini'));
      const hit = rows.find(r => /巡检清单（每周五）/.test(r.textContent));
      return {
        ok: !!hit,
        count: DATA.knowledge.length,
        oldGone: !DATA.knowledge.some(x => x.title === '本项目新增的巡检清单'),
        pid: hit ? DATA.knowledge.find(x => /巡检清单（每周五）/.test(x.title)).projectId : '',
        modalHidden: document.getElementById('modalLayer').hidden
      };
    })()`);
    check(saveEdit.ok && saveEdit.oldGone, '编辑保存后列表里显示新标题（不是又新增一条）');
    check(saveEdit.count === 2, '知识总数仍是 2：编辑没有重复插入');
    check(saveEdit.pid === 'pk1', '编辑后项目关联不变');
    check(saveEdit.modalHidden, '保存后关闭弹窗回到项目页');

    /* ---------- 4. 换到没有知识的项目：空态也能直接新建 ---------- */
    await ev(`(() => { state.selectedProjectId = 'pk2'; render(); return true; })()`);
    await settle(500);
    const empty = await ev(`(() => {
      const el = document.getElementById('pdKnowledge');
      const add = el.querySelector('[data-action="knowledge-new"]');
      return {
        title: (el.querySelector('.mini-title') || {}).textContent || '',
        empty: (el.querySelector('.att-empty') || {}).textContent || '',
        rows: el.querySelectorAll('.kn-mini').length,
        addProject: add ? add.dataset.project : ''
      };
    })()`);
    check(/关联知识（0）/.test(empty.title), '空项目显示 0 条：' + empty.title);
    check(empty.rows === 0 && /还没有沉淀知识/.test(empty.empty), '空态给出下一步提示：' + empty.empty.slice(0, 30));
    check(empty.addProject === 'pk2', '空态下「新建知识」带的是这个项目');

    const newForB = await ev(`(() => {
      document.querySelector('#pdKnowledge [data-action="knowledge-new"]').click();
      const f = document.getElementById('formKnowledge');
      const pid = f.querySelector('select[name="projectId"]').value;
      f.querySelector('input[name="title"]').value = '乙项目专属手册';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const k = DATA.knowledge.find(x => x.title === '乙项目专属手册');
      const back = { pid: k ? k.projectId : '', count: DATA.knowledge.length };
      state.selectedProjectId = 'pk1'; render();
      back.a = DATA.knowledge.filter(x => x.projectId === 'pk1').length;
      back.b = DATA.knowledge.filter(x => x.projectId === 'pk2').length;
      return { formPid: pid, back };
    })()`);
    check(newForB.formPid === 'pk2' && newForB.back.pid === 'pk2', '在乙项目里新建，默认就是乙项目');
    check(newForB.back.a === 2 && newForB.back.b === 1, '两个项目的知识各自归位（甲 2 / 乙 1）');

    /* ---------- 5. 知识库页原有入口不受影响 ---------- */
    const kbPage = await ev(`(() => {
      state.view = 'knowledge'; render();
      const add = document.querySelector('#topActions [data-action="knowledge-edit"]');
      return { hasTop: !!add, cards: document.querySelectorAll('.kn-card').length,
        panelGone: !document.getElementById('pdKnowledge') };
    })()`);
    check(kbPage.hasTop && kbPage.cards === 3, '知识库页仍是 3 张卡片、右上角照常能新建');
    check(kbPage.panelGone, '离开项目档案后不再渲染那个面板');

    const errs = await ev(`window.__pkErr || []`);
    check(!errs.length, '全程没有未捕获异常：' + JSON.stringify(errs));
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
