/* 问题跟进列表 / 看板的版式回归：项目胶囊、跟进情况两行、底部提示条折叠。
 * 和待办清单（e2e-todolist-chips）对齐：项目名是胶囊而不是一片淡灰字；
 * 未关联项目在列表里是「去关联」入口，在看板上只是说明（卡片整体可拖，别多一个按钮）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8823, CDP = 9352;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-issuechips-'));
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
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = () => ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(async () => {
      const now = Date.now(), D = 86400000;
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '演示项目甲（华南区网络改造）', code: 'DEMO-001', status: 'active', color: '#2D7FF9' },
          { id: 'p2', name: '2026 演示项目乙（跨省多点位安全设备替换与策略迁移）', code: 'DEMO-002', status: 'active', color: '#19C083' }
        ],
        logs: [
          { id: 'i1', kind: 'issue', title: '核心交换机告警反复出现', projectId: 'p1', date: '2026-12-09',
            status: 'doing', detail: '夜间频繁出现 FAN 告警。', createdAt: now - D * 5,
            updates: [{ at: now - D * 1, text: '已取回日志，等客户确认上门时间。' }] },
          { id: 'i2', kind: 'issue', title: '专线偶发丢包，和运营商一起抓包', projectId: 'p2', date: '2026-12-04',
            status: 'open', detail: '每天 19:00 后丢包率升高。', createdAt: now - D * 10,
            updates: [{ at: now - D * 9, text: '已提交工单给运营商。' }] },
          { id: 'i3', kind: 'issue', title: '确认许可到期时间并补齐续费材料', projectId: '', date: '2026-12-11',
            status: 'waiting', detail: '授权还剩 21 天。', createdAt: now - D * 3, updates: [] }
        ]
      }));
      state.view = 'ops'; state.opsTab = 'list';
      state.issueProject = 'all'; state.issueKeyword = ''; state.issueStaleOnly = false;
      render();
      await new Promise(r => setTimeout(r, 250));
    })()`);
    await settle();

    /* ---------- 列表：项目列为胶囊 ---------- */
    const list = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.ops-table tbody tr'));
      const rowOf = t => rows.find(tr => (tr.querySelector('.issue-link') || {}).textContent === t);
      const r1 = rowOf('核心交换机告警反复出现');
      const r2 = rowOf('专线偶发丢包，和运营商一起抓包');
      const r3 = rowOf('确认许可到期时间并补齐续费材料');
      const pill1 = r1 && r1.querySelector('.td-proj');
      const pill2 = r2 && r2.querySelector('.td-proj');
      const none = r3 && r3.querySelector('.td-proj.is-none');
      const cs = pill1 ? getComputedStyle(pill1) : null;
      return {
        cols: document.querySelectorAll('.ops-table thead th').length,
        pill1: pill1 ? { tag: pill1.tagName, text: pill1.textContent.trim(), svg: !!pill1.querySelector('svg'),
          action: pill1.dataset.action, pid: pill1.dataset.project, cursor: cs.cursor,
          radius: cs.borderRadius, size: cs.fontSize, weight: cs.fontWeight } : null,
        /* 省略发生在里层 .td-proj-name 上（胶囊自己是 max-width:100%） */
        pill2Clipped: pill2 && pill2.querySelector('.td-proj-name')
          ? pill2.querySelector('.td-proj-name').scrollWidth > pill2.querySelector('.td-proj-name').clientWidth + 1 : false,
        pill2Width: pill2 ? Math.round(pill2.getBoundingClientRect().width) : 0,
        pill2Title: pill2 ? pill2.title : '',
        none: none ? { tag: none.tagName, action: none.dataset.action, text: none.textContent.trim() } : null,
        rowsOneLine: rows.length > 0 && rows.every(tr => tr.getBoundingClientRect().height < 130)
      };
    })()`);
    check(list.cols === 6, '先确认还在 6 列表格：' + list.cols);
    check(!!list.pill1 && list.pill1.tag === 'BUTTON' && list.pill1.svg && /演示项目甲/.test(list.pill1.text),
      '关联项目是带文件夹图标的胶囊按钮（可点）：' + JSON.stringify(list.pill1));
    check(list.pill1 && list.pill1.action === 'proj-peek' && list.pill1.pid === 'p1' && list.pill1.cursor === 'pointer',
      '胶囊挂着「看项目档案」的点击行为，光标明确可点：' + JSON.stringify([list.pill1 && list.pill1.action, list.pill1 && list.pill1.cursor]));
    check(list.pill1 && list.pill1.radius === '999px' && parseFloat(list.pill1.size) <= 12.5,
      '胶囊是圆角胶囊、字号小于标题一档：' + (list.pill1 && (list.pill1.radius + ' / ' + list.pill1.size)));
    check(list.pill2Clipped && /演示项目乙/.test(list.pill2Title),
      '超长项目名在列内自己省略（实际宽 ' + list.pill2Width + 'px），完整名留在 title：' + list.pill2Title);
    check(!!list.none && list.none.tag === 'BUTTON' && list.none.action === 'edit-log' && /未关联项目/.test(list.none.text),
      '未关联项目在列表里是「点开补上」的入口：' + JSON.stringify(list.none));

    /* 点它就是打开编辑表单，不是死按钮 */
    const opened = await ev(`(async () => {
      document.querySelector('.ops-table .td-proj.is-none').click();
      await new Promise(r => setTimeout(r, 200));
      const f = document.querySelector('#formLogEdit');
      const sel = f && f.querySelector('select[name="projectId"]');
      const modalTitle = (document.querySelector('#modal .modal-title') || {}).textContent || '';
      return { open: !!f, title: modalTitle.trim().slice(0, 20), hasProj: !!sel };
    })()`);
    check(opened.open && opened.hasProj, '点「未关联项目」直接进编辑表单，能选项目：' + JSON.stringify(opened));
    await ev(`closeModal()`);
    await settle(250);

    /* ---------- 点已关联的项目胶囊：叠一层只读档案弹窗，不离开列表 ---------- */
    const peek = await ev(`(async () => {
      const rows = Array.from(document.querySelectorAll('.ops-table tbody tr'));
      const tr = rows.find(r => ((r.querySelector('.issue-link') || {}).textContent || '') === '核心交换机告警反复出现');
      tr.querySelector('.td-proj').click();
      await new Promise(r => setTimeout(r, 350));
      const m = document.getElementById('modal');
      const body = m.querySelector('.modal-body');
      return {
        open: !document.getElementById('modalLayer').hidden && !!body,
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        sub: (m.querySelector('.modal-sub') || {}).textContent || '',
        body: body ? body.textContent : '',
        full: !!m.querySelector('[data-action="proj-peek-full"]'),
        layer: m.querySelectorAll('.modal-body').length,
        stillList: !!document.querySelector('.ops-table')
      };
    })()`);
    check(peek.open && /项目档案/.test(peek.title) && /演示项目甲/.test(peek.title),
      '点项目胶囊弹出只读项目档案（标题带项目名）：' + JSON.stringify(peek.title));
    check(/DEMO-001/.test(peek.sub) && /项目编号/.test(peek.body) && peek.full,
      '弹窗里有编号 / 档案字段，并留「打开完整档案」：' + JSON.stringify([peek.sub.slice(0, 60), /项目编号/.test(peek.body), peek.body.slice(0, 80)]));
    check(peek.stillList && peek.layer === 1,
      '档案是叠在列表上的一层，列表没被换掉：' + JSON.stringify([peek.stillList, peek.layer]));
    await ev(`closeModal()`);
    await settle(250);
    check(await ev(`document.getElementById('modalLayer').hidden && !!document.querySelector('.ops-table')`),
      '关掉档案弹窗原样回到问题列表');

    /* ---------- 列表：跟进情况两行 ---------- */
    const follow = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.ops-table tbody tr'));
      const rowOf = t => rows.find(tr => (tr.querySelector('.issue-link') || {}).textContent === t);
      const pick = t => {
        const tr = rowOf(t);
        const cell = tr && tr.children[4];
        if (!cell) return null;
        const c = cell.querySelector('.follow-count'), w = cell.querySelector('.follow-when');
        const cs = c ? getComputedStyle(c) : null;
        return { count: c ? c.textContent.trim() : '', radius: cs ? cs.borderRadius : '',
          when: w ? w.textContent.trim() : '', alert: !!cell.querySelector('.follow-count.is-alert'),
          tag: (cell.querySelector('.tag') || {}).textContent || '' };
      };
      return { fresh: pick('核心交换机告警反复出现'), stale: pick('专线偶发丢包，和运营商一起抓包') };
    })()`);
    check(follow.fresh && follow.fresh.count === '跟进 1 次' && follow.fresh.radius === '999px',
      '跟进次数是胶囊：' + JSON.stringify(follow.fresh));
    check(follow.fresh && /^1 天前更新/.test(follow.fresh.when) && !follow.fresh.alert,
      '更新时间降为副信息，正常状态不标红：' + JSON.stringify(follow.fresh));
    check(follow.stale && follow.stale.alert && follow.stale.tag === '待催办',
      '久未跟进才转红并挂「待催办」：' + JSON.stringify(follow.stale));

    /* ---------- 看板：项目胶囊 / 未关联只是说明 ---------- */
    const board = await ev(`(async () => {
      state.opsTab = 'board'; render();
      await new Promise(r => setTimeout(r, 250));
      const cards = Array.from(document.querySelectorAll('.ik-card'));
      const cardOf = t => cards.find(c => ((c.querySelector('.ik-title') || {}).textContent || '').includes(t));
      const c1 = cardOf('核心交换机告警反复出现');
      const c3 = cardOf('确认许可到期时间');
      const pill = c1 && c1.querySelector('.ik-proj');
      const none = c3 && c3.querySelector('.ik-proj.is-none');
      const cs = pill ? getComputedStyle(pill) : null;
      return {
        pill: pill ? { tag: pill.tagName, text: pill.textContent.trim(), radius: cs.borderRadius,
          action: pill.dataset.action, pid: pill.dataset.project, cursor: cs.cursor,
          dot: getComputedStyle(pill.querySelector('.dot')).backgroundColor, pc: pill.style.getPropertyValue('--pc').trim() } : null,
        none: none ? { tag: none.tagName, text: none.textContent.trim() } : null
      };
    })()`);
    check(board.pill && board.pill.tag === 'BUTTON' && board.pill.radius === '999px' && /演示项目甲/.test(board.pill.text),
      '看板卡上的项目也是胶囊（按钮）：' + JSON.stringify(board.pill));
    check(board.pill && board.pill.action === 'proj-peek' && board.pill.cursor === 'pointer',
      '看板胶囊点了也能看档案：' + JSON.stringify([board.pill && board.pill.action, board.pill && board.pill.cursor]));
    check(board.pill && board.pill.pc === '#2D7FF9' && board.pill.dot === 'rgb(45, 127, 249)',
      '色点跟着项目自己的颜色走：' + (board.pill && (board.pill.pc + ' / ' + board.pill.dot)));
    check(board.none && board.none.tag === 'SPAN' && /未关联项目/.test(board.none.text),
      '看板上的「未关联项目」只是说明，不做成按钮（卡片整体可拖拽）：' + JSON.stringify(board.none));

    /* ---------- 底部提示条：默认一句 + 折叠 ---------- */
    const hint = await ev(`(() => {
      const bar = document.querySelector('.hint-bar.hint-ops');
      if (!bar) return null;
      const d = bar.querySelector('details.hint-more');
      const first = (bar.firstChild && bar.firstChild.textContent || '').trim();
      const before = bar.getBoundingClientRect().height;
      if (d) d.open = true;
      const after = bar.getBoundingClientRect().height;
      if (d) d.open = false;
      return {
        short: first.length <= 90, first: first.slice(0, 40),
        hasDetails: !!d, summary: d ? d.querySelector('summary').textContent.trim() : '',
        grew: after > before + 20,
        rules: (d ? d.textContent : '')
      };
    })()`);
    check(hint && hint.short, '提示条默认只留一句「现在能做什么」：' + (hint && hint.first));
    check(hint && hint.hasDetails && /看板规则/.test(hint.summary), '细节收进「看板规则」折叠：' + (hint && hint.summary));
    check(hint && hint.grew && /不算解决/.test(hint.rules), '展开后规则仍然完整（待确认不算解决）：' + (hint && hint.grew));

    /* ---------- 窄屏：固定列宽会让标题列只剩 190，必须回退 auto ---------- */
    await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(`(async () => { state.opsTab = 'list'; render(); await new Promise(r => setTimeout(r, 250)); })()`);
    const narrow = await ev(`(() => {
      const t = document.querySelector('.ops-table');
      const th = Array.from(t.querySelectorAll('thead th')).map(x => Math.round(x.getBoundingClientRect().width));
      const pill = t.querySelector('.td-proj');
      return { layout: getComputedStyle(t).tableLayout, title: th[1], th: th,
        pill: pill ? Math.round(pill.getBoundingClientRect().width) : 0 };
    })()`);
    check(narrow.layout === 'auto', '窄屏（1024）表格回退 auto 布局：' + narrow.layout);
    check(narrow.title >= 240, '标题列不会被固定列宽压窄：' + narrow.title + 'px');
    check(narrow.pill <= 160, '长项目名胶囊在窄屏也自己限宽省略：' + narrow.pill + 'px');
    await send('Emulation.clearDeviceMetricsOverride');

    console.log('\n问题跟进列表 / 看板版式：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('测试异常：' + (e && e.message));
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
