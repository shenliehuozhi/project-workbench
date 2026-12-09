/* Markdown 表格网格编辑 · 端到端回归
 *
 * 场景：从 Excel 粘进处置正文的表格列一多，手改竖线基本没法改。
 * 这个用例走一遍新做的表格编辑器：
 *   ① 预览里表格右上角有「编辑表格」，点开是网格，行列数与正文一致
 *   ② 改一格保存 → 只动那一格，别行别列不乱；预览立刻刷新
 *   ③ Enter / Tab 换格，末行回车自动长一行
 *   ④ 从 Excel 粘一片（Tab 分列、换行分行）→ 自动补行补列
 *   ⑤ 加减行列、列对齐写成 :---:
 *   ⑥ 工具栏表格按钮：光标不在表格里就新建一张；单元格里的竖线保存后不会拆坏表格
 *   ⑦ Esc 只关浮层，不把外层表单一起关掉
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8987, CDP = 9387;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mdtable-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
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

/* 一张 5 列的表：就是「列一多就难改」的那个样子 */
const TBL = [
  '| 区域 | 设备型号 | 端口 | 网关 | 备注 |',
  '| --- | --- | --- | --- | --- |',
  '| JD1 | K49+850左幅 | GE0/0/1 | 10.88.39.67 | 门架综合网关 |',
  '| 收费 | K52+650右幅 | GE0/0/2 | 10.88.39.68 | 24千兆口三层工业交换机 |',
  '| 收费 | K52+700左幅 | GE0/0/3 | 10.88.39.69 | 24千兆口三层工业交换机 |'
].join('\n');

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
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map(); const errs = [];
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errs.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    const settle = (ms = 300) => ev(`new Promise(r => setTimeout(r, ${ms}))`);
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    await waitFor(async () => await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    const seeded = await ev(`(() => {
      localStorage.clear();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '沿江高速 · 收费站网络改造', code: 'YJ-2026-NET', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '沿江高速管理处' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'morning', projectId: 'p1', staff: ['pe1'],
          title: ${JSON.stringify('现场核对端口：\n\n' + TBL + '\n\n按上表逐条销项。')},
          caseNote: '', status: 'part', hours: 4, feedback: { at: null, status: 'part', note: '' },
          issueIds: [], ticketIds: [] }],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return { plan: DATA.plans.length, pid: 'pl1' };
    })()`);
    check(seeded.plan === 1, '种子数据就位（一条带表格的现场安排）');

    await ev(`(() => { openPlanModal('pl1'); return true; })()`);
    await settle(250);

    /* 1. 预览里的表格带「编辑表格」入口 */
    const pv = await ev(`(() => {
      const wrap = document.querySelector('#formPlan [name="title"]').closest('.md-edit');
      const boxes = wrap.querySelectorAll('[data-md-tbl]');
      const box = boxes[0];
      const btn = box && box.querySelector('[data-md-tbl-edit]');
      return { boxes: boxes.length, hasBtn: !!btn, btnText: btn ? btn.textContent.trim() : '',
        cols: box ? box.querySelectorAll('thead th').length : 0,
        rows: box ? box.querySelectorAll('tbody tr').length : 0,
        inPreview: !!(wrap.querySelector('.md-preview') && !wrap.querySelector('.md-preview').hidden) };
    })()`);
    check(pv.inPreview && pv.boxes === 1 && pv.cols === 5 && pv.rows === 3,
      '预览里一屏能看到 5 列 × 3 行的表格：' + JSON.stringify(pv));
    check(pv.hasBtn && /编辑表格/.test(pv.btnText), '表格右上角有「编辑表格」入口：' + pv.btnText);

    /* 2. 点开网格：行列数与正文一致，首行当表头，落点在第 1 行第 1 列 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(220);
    const ed = await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      if (!l) return null;
      const a = document.activeElement;
      return { rows: l.querySelectorAll('tbody tr').length, cols: l.querySelectorAll('thead input').length,
        head: Array.prototype.map.call(l.querySelectorAll('thead input'), i => i.value),
        dim: l.querySelector('.md-tbl-dim').textContent.trim(),
        focus: a && a.dataset ? (a.dataset.tblR + ',' + a.dataset.tblC) : '',
        modalStillOpen: !document.getElementById('modalLayer').hidden,
        panelW: Math.round(l.querySelector('.md-tbl-panel').getBoundingClientRect().width) };
    })()`);
    check(!!ed && ed.rows === 3 && ed.cols === 5, '网格 5 列 × 3 数据行，与正文一致：' + JSON.stringify(ed && [ed.cols, ed.rows]));
    check(ed && ed.head.join('/') === '区域/设备型号/端口/网关/备注', '表头带原值：' + (ed && ed.head.join('/')));
    check(ed && ed.dim === '5 列 × 4 行（首行当表头）', '标题写明 5 列 × 4 行（含表头）：' + (ed && ed.dim));
    check(ed && ed.focus === '1,0', '打开就落在第一个数据格，可直接打字：' + (ed && ed.focus));
    check(ed && ed.modalStillOpen && ed.panelW <= 1440, '浮层盖在表单上，不把表单关掉（宽 ' + (ed && ed.panelW) + 'px）');

    /* 3. 改一格 → 保存：只动那一格 */
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const inp = l.querySelector('input[data-tbl-r="1"][data-tbl-c="1"]');
      inp.focus(); inp.value = 'K49+850右幅'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      l.querySelector('[data-tbl-act="save"]').click();
      return true;
    })()`);
    await settle(250);
    const after = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const wrap = ta.closest('.md-edit');
      return { gone: !document.querySelector('.md-tbl-layer'), value: ta.value,
        pvText: wrap.querySelector('.md-preview').textContent,
        cols: wrap.querySelectorAll('[data-md-tbl] thead th').length,
        rows: wrap.querySelectorAll('[data-md-tbl] tbody tr').length };
    })()`);
    check(after.gone, '保存后浮层收起');
    check(/K49\+850右幅/.test(after.value) && !/K49\+850左幅 \|/.test(after.value),
      '正文里那一格换成新值：' + after.value.split('\n')[3]);
    check(after.cols === 5 && after.rows === 3 && after.value.split('\n').filter(l => /^\s*\|/.test(l)).length === 5,
      '表格行列结构没被改坏（5 列 / 3 行 / 5 条竖线行）');
    check(/K49\+850右幅/.test(after.pvText), '预览同步刷新成新内容');

    /* 4. Enter 换格 + 末行回车自动长一行 + Tab 折行 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(200);
    const nav = await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const cell = (r, c) => l.querySelector('input[data-tbl-r="' + r + '"][data-tbl-c="' + c + '"]');
      const key = (el, k, shift) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: !!shift, bubbles: true, cancelable: true }));
      cell(1, 0).focus();
      key(cell(1, 0), 'Enter');
      const afterEnter = document.activeElement.dataset.tblR + ',' + document.activeElement.dataset.tblC;
      const lastRow = l.querySelectorAll('tbody tr').length;
      key(cell(lastRow, 0), 'Enter');                       // 末行回车：再长一行
      const grew = l.querySelectorAll('tbody tr').length;
      key(cell(grew, 4), 'Tab');                        // 末列 Tab：折到下一行行首
      const afterTab = document.activeElement.dataset.tblR + ',' + document.activeElement.dataset.tblC;
      const grew2 = l.querySelectorAll('tbody tr').length;
      return { afterEnter, lastRow, grew, afterTab, grew2 };
    })()`);
    check(nav.afterEnter === '2,0', 'Enter 往下走一格：' + nav.afterEnter);
    check(nav.grew === nav.lastRow + 1, '末行再按 Enter 自动长一行：' + nav.lastRow + ' → ' + nav.grew);
    check(nav.afterTab === nav.grew2 + ',0' && nav.grew2 === nav.grew + 1, '末列 Tab 折到新行行首：' + nav.afterTab);
    await ev(`(() => { document.querySelector('.md-tbl-layer [data-tbl-act="cancel"]').click(); return true; })()`);
    await settle(150);

    /* 5. 从 Excel 粘一片：Tab 分列、换行分行，不够的行列自动补 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(200);
    const paste = await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const cell = (r, c) => l.querySelector('input[data-tbl-r="' + r + '"][data-tbl-c="' + c + '"]');
      const inp = cell(2, 3);
      inp.focus();
      const dt = new DataTransfer();
      dt.setData('text/plain', '10.9.0.1\\t新网关 A\\n10.9.0.2\\t新网关 B\\n10.9.0.3\\t新网关 C');
      inp.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return { rows: l.querySelectorAll('tbody tr').length, cols: l.querySelectorAll('thead input').length,
        v1: cell(2, 3).value, v2: cell(3, 4).value, v3: cell(4, 4).value };
    })()`);
    check(paste.rows === 4 && paste.cols === 5, '粘贴 3 行 × 2 列：从第 2 行铺开、自动补 1 行，列数不变：' + JSON.stringify(paste));
    check(paste.v1 === '10.9.0.1' && paste.v2 === '新网关 B' && paste.v3 === '新网关 C',
      '粘贴按落点铺开、行列都对得上：' + JSON.stringify([paste.v1, paste.v2, paste.v3]));

    /* 6. 加列 / 删行 / 删列 / 对齐 */
    const struct = await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const cell = (r, c) => l.querySelector('input[data-tbl-r="' + r + '"][data-tbl-c="' + c + '"]');
      const act = a => l.querySelector('[data-tbl-act="' + a + '"]').click();
      cell(1, 4).focus(); act('col-right');
      const cols = l.querySelectorAll('thead input').length;
      l.querySelector('[data-tbl-act="align"][data-al="right"]').click();
      const rows0 = l.querySelectorAll('tbody tr').length;
      cell(2, 0).focus(); act('row-del');
      const rows = l.querySelectorAll('tbody tr').length;
      act('col-del');
      const cols2 = l.querySelectorAll('thead input').length;
      l.querySelector('[data-tbl-act="save"]').click();
      return { cols, rows0, rows, cols2 };
    })()`);
    check(struct.cols === 6 && struct.cols2 === 5, '右侧插列 / 删本列 都生效：' + JSON.stringify(struct));
    check(struct.rows === struct.rows0 - 1, '删本行生效：' + struct.rows0 + ' → ' + struct.rows);
    await settle(200);
    const mdText = await ev(`document.querySelector('#formPlan [name="title"]').value`);
    check(/---:/.test(mdText), '列对齐写成右对齐的分隔行：' + mdText.split('\n').find(l => /---/.test(l)));

    /* 7. 单元格里带竖线：保存后换成全角，不把表格拆坏 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(200);
    await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const inp = l.querySelector('input[data-tbl-r="1"][data-tbl-c="4"]');
      inp.focus(); inp.value = 'A|B 两路'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      l.querySelector('[data-tbl-act="save"]').click();
      return true;
    })()`);
    await settle(220);
    const pipe = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const wrap = ta.closest('.md-edit');
      const row = ta.value.split('\\n').find(l => /A｜B/.test(l));
      return { row: row || '', cols: wrap.querySelectorAll('[data-md-tbl] thead th').length,
        cells: row ? row.split('|').length : 0 };
    })()`);
    check(/A｜B/.test(pipe.row) && pipe.cells === 7,
      '格内竖线换全角，表格还是 6 列（7 段）：' + JSON.stringify(pipe));

    /* 8. 工具栏表格按钮：光标在表里 → 编辑这张；不在 → 新建一张 */
    const toolbar = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const line = ta.value.split('\\n').findIndex(l => /A｜B/.test(l));
      const pos = ta.value.split('\\n').slice(0, line).join('\\n').length + (line ? 1 : 0) + 2;
      ta.focus(); ta.setSelectionRange(pos, pos);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      const inTbl = !!document.querySelector('.md-tbl-layer');
      const idx = MD.tableAt(ta);
      return { inTbl, idx };
    })()`);
    check(toolbar.inTbl && toolbar.idx === 0, '光标在表格里点工具栏：直接编辑这张表：' + JSON.stringify(toolbar));
    await ev(`(() => { document.querySelector('.md-tbl-layer [data-tbl-act="cancel"]').click(); return true; })()`);
    await settle(150);

    const fresh = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      const l = document.querySelector('.md-tbl-new');
      const out = { open: !!l,
        tabs: l ? Array.prototype.map.call(l.querySelectorAll('[data-new-tab]'), b => b.textContent.trim()) : [],
        hasHead: !!(l && l.querySelector('[data-new-head]')),
        hasRows: !!(l && l.querySelector('[data-new-rows]')) };
      if (l) {
        const head = l.querySelector('[data-new-head]');
        head.value = '列 1, 列 2, 列 3';
        head.dispatchEvent(new Event('input', { bubbles: true }));
        const rows = l.querySelector('[data-new-rows]');
        rows.value = '1';
        rows.dispatchEvent(new Event('input', { bubbles: true }));
        out.dimAfter = l.querySelector('[data-new-dim]').textContent.trim();
        l.querySelector('[data-new-act="insert"]').click();
      }
      return out;
    })()`);
    check(fresh.open && fresh.tabs.join('/') === '空白表格/粘贴数据' && fresh.hasHead && fresh.hasRows,
      '光标不在表格里：打开新建面板（空白表格 / 粘贴数据）：' + JSON.stringify(fresh));
    check(fresh.dimAfter === '3 列 × 1 数据行', '面板实时显示 3 列 × 1 数据行：' + fresh.dimAfter);
    await settle(220);
    const inserted = await ev(`(() => {
      const v = document.querySelector('#formPlan [name="title"]').value;
      const lines = v.split('\\n');
      const at = lines.findIndex(l => /\\|\\s*列 1\\s*\\|/.test(l));
      return { at, around: lines.slice(Math.max(0, at - 2), at + 3), tail: lines.slice(-3) };
    })()`);
    check(inserted.at > 0 &&
      inserted.around.some(l => /\|\s*列 1\s*\|\s*列 2\s*\|\s*列 3\s*\|/.test(l)) &&
      inserted.around.some(l => /^\|\s*---/.test(l)),
      '新表插在光标处并生成分隔行：' + JSON.stringify(inserted.around));

    /* 9. Esc 只关浮层，不连坐外层表单 */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(200);
    const esc = await ev(`(() => {
      const l = document.querySelector('.md-tbl-layer');
      const inp = l.querySelector('input[data-tbl-r="1"]');
      inp.focus();
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return { layer: !!document.querySelector('.md-tbl-layer'),
        modal: !document.getElementById('modalLayer').hidden };
    })()`);
    check(!esc.layer && esc.modal, 'Esc 收掉网格，外层表单还开着：' + JSON.stringify(esc));

    /* 10. 关弹窗时浮层要跟着收（不然会留一层摘不掉的灰幕） */
    await ev(`(() => { document.querySelector('#formPlan [data-md-tbl-edit]').click(); return true; })()`);
    await settle(180);
    const onClose = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.closest('.md-edit').querySelector('[data-tbl-act]');
      MD.cancelZoom();
      return { layer: !!document.querySelector('.md-tbl-layer') };
    })()`);
    check(!onClose.layer, '关弹窗时表格浮层一并收掉，不留灰幕');
    await ev(`(() => { MD.cancelZoom(); closeModal(); return true; })()`);

    check(errs.length === 0, '页面无未捕获异常' + (errs.length ? '：' + errs[0].slice(0, 200) : ''));
    console.log('\nMarkdown 表格编辑 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
