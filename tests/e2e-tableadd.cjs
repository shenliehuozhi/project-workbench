/* 快捷添加表格 · 端到端回归
 *
 * A. 正文里直接粘 Excel 区（Tab 分列）→ 自动变成 Markdown 表格；
 *    普通文本、单行 TSV、已经是 Markdown 表格的内容都不碰。
 * B. 光标不在表格里点工具栏 → 新建面板：
 *    空白表格（表头 + 行数）/ 粘贴数据两种模式，确认后直接插入正文；
 *    光标在表格里仍走原来的网格编辑。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8988, CDP = 9388;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-tableadd-'));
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
    const settle = (ms = 250) => ev(`new Promise(r => setTimeout(r, ${ms}))`);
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
          title: '现场记录：', caseNote: '', status: 'todo', hours: 4, feedback: { at: null, status: '', note: '' },
          issueIds: [], ticketIds: [] }],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return { plan: DATA.plans.length, pid: 'pl1' };
    })()`);
    check(seeded.plan === 1, '种子数据就位（一条简单安排）');

    await ev(`(() => { openPlanModal('pl1'); return true; })()`);
    await settle(300);
    const ready = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const wrap = ta && ta.closest('.md-edit');
      if (!wrap) return { ok: false };
      wrap.querySelector('[data-md-tab="edit"]').click();
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      return { ok: true, value: ta.value, mounted: ta.dataset.mdMounted };
    })()`);
    check(ready.ok && ready.mounted === '1' && ready.value === '现场记录：', 'Markdown 编辑器已挂载并切到编辑态：' + JSON.stringify(ready));

    /* ---------------- A. 正文直接粘 Excel 区 ---------------- */
    const pasteTs = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      const dt = new DataTransfer();
      dt.setData('text/plain', '设备\\tIP\\t位置\\t备注\\n防火墙\\t10.0.0.1\\t机房 A\\t主用\\n交换机\\t10.0.0.2\\t机房 B\\t备用');
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      ta.dispatchEvent(e);
      return { prevented: e.defaultPrevented, value: ta.value,
        hint: ta.closest('.md-edit').querySelector('.md-hint').textContent,
        blocks: MD.tableBlocks(ta.value).length };
    })()`);
    check(pasteTs.prevented, 'Excel 区粘贴被接管，不再落成一段带 Tab 的纯文本');
    check(/\| 设备 \| IP \| 位置 \| 备注 \|/.test(pasteTs.value) &&
      /\| --- \| --- \| --- \| --- \|/.test(pasteTs.value) &&
      /\| 防火墙 \| 10\.0\.0\.1 \| 机房 A \| 主用 \|/.test(pasteTs.value) &&
      /\| 交换机 \| 10\.0\.0\.2 \| 机房 B \| 备用 \|/.test(pasteTs.value),
      '4 列 × 2 数据行原样转成 Markdown：' + pasteTs.value.split('\n').slice(0, 4).join(' / '));
    check(pasteTs.blocks === 1, '正文里只生成一张表，没有重复：' + pasteTs.blocks);
    check(/已识别为表格：4 列 × 2 数据行/.test(pasteTs.hint), '提示写明识别出的行列与撤销方式：' + pasteTs.hint);

    const plainPaste = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const before = ta.value;
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      const dt = new DataTransfer();
      dt.setData('text/plain', '这是一段普通文字\\n第二行还是普通文字');
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      ta.dispatchEvent(e);
      return { prevented: e.defaultPrevented, same: ta.value === before };
    })()`);
    check(!plainPaste.prevented && plainPaste.same, '普通多行文字不被误认成表格，照常走默认粘贴');

    const oneLine = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const dt = new DataTransfer();
      dt.setData('text/plain', '甲\\t乙\\t丙');
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      ta.dispatchEvent(e);
      return { prevented: e.defaultPrevented };
    })()`);
    check(!oneLine.prevented, '单行 TSV 不自动转表（留给新建面板确认）');

    const mdPaste = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const dt = new DataTransfer();
      dt.setData('text/plain', '| A | B |\\n| --- | --- |\\n| 1 | 2 |');
      const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      ta.dispatchEvent(e);
      return { prevented: e.defaultPrevented };
    })()`);
    check(!mdPaste.prevented, '已经是 Markdown 表格的内容不重复转换');

    /* ---------------- B. 新建面板：空白表格 ---------------- */
    const blank = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const p = ta.value.indexOf('\\n');
      ta.focus(); ta.setSelectionRange(p < 0 ? ta.value.length : p, p < 0 ? ta.value.length : p);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      const l = document.querySelector('.md-tbl-new');
      const out = { open: !!l,
        tabs: l ? Array.prototype.map.call(l.querySelectorAll('[data-new-tab]'), b => b.textContent.trim()) : [],
        active: l ? (l.querySelector('[data-new-tab].is-on') || {}).textContent : '',
        dim0: l ? l.querySelector('[data-new-dim]').textContent.trim() : '',
        previewCols: l ? l.querySelectorAll('[data-new-preview-blank] th').length : 0,
        previewRows: l ? l.querySelectorAll('[data-new-preview-blank] tbody tr').length : 0 };
      if (!l) return out;
      const head = l.querySelector('[data-new-head]');
      head.value = '项目, 负责人, 状态, 截止';
      head.dispatchEvent(new Event('input', { bubbles: true }));
      const rows = l.querySelector('[data-new-rows]');
      rows.value = '2';
      rows.dispatchEvent(new Event('input', { bubbles: true }));
      out.dim1 = l.querySelector('[data-new-dim]').textContent.trim();
      out.previewCols1 = l.querySelectorAll('[data-new-preview-blank] th').length;
      out.previewRows1 = l.querySelectorAll('[data-new-preview-blank] tbody tr').length;
      l.querySelector('[data-new-act="insert"]').click();
      return out;
    })()`);
    check(blank.open && blank.tabs.join('/') === '空白表格/粘贴数据' && blank.active === '空白表格',
      '工具栏新建面板默认落在空白表格：' + JSON.stringify(blank));
    check(blank.dim0 === '3 列 × 3 数据行' && blank.previewCols === 3 && blank.previewRows === 3,
      '默认给 3 列 × 3 数据行，并实时预览：' + JSON.stringify([blank.dim0, blank.previewCols, blank.previewRows]));
    check(blank.dim1 === '4 列 × 2 数据行' && blank.previewCols1 === 4 && blank.previewRows1 === 2,
      '改表头 / 行数后预览同步：' + JSON.stringify([blank.dim1, blank.previewCols1, blank.previewRows1]));
    await settle(260);

    const blankOut = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const v = ta.value;
      const lines = v.split('\\n');
      const at = lines.findIndex(l => /\\| 项目 \\| 负责人 \\| 状态 \\| 截止 \\|/.test(l));
      const around = lines.slice(Math.max(0, at - 1), at + 4);
      return { panelGone: !document.querySelector('.md-tbl-new'), at,
        rows: around.filter(l => /^\\|/.test(l)).length,
        around: around,
        blocks: MD.tableBlocks(v).length };
    })()`);
    check(blankOut.panelGone, '插入后新建面板收起');
    check(blankOut.at > 0 && blankOut.rows === 4,
      '4 列 × 2 数据行 + 表头 + 分隔行，共 4 条竖线行：' + JSON.stringify(blankOut.around));
    check(blankOut.blocks === 2, '原有表格保留，新表追加成第二张：' + blankOut.blocks);

    /* ---------------- B. 新建面板：粘贴数据 ---------------- */
    const pastePane = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const p = ta.value.indexOf('\\n');
      ta.focus(); ta.setSelectionRange(p < 0 ? ta.value.length : p, p < 0 ? ta.value.length : p);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      const l = document.querySelector('.md-tbl-new');
      l.querySelector('[data-new-tab="paste"]').click();
      const out = { pane: !!(l.querySelector('[data-new-pane="paste"]') && !l.querySelector('[data-new-pane="paste"]').hidden),
        blankHidden: !!l.querySelector('[data-new-pane="blank"]').hidden,
        disabled: l.querySelector('[data-new-act="insert"]').disabled };
      const box = l.querySelector('[data-new-paste]');
      box.value = '平台\\t账号\\t状态\\n防火墙\\tadmin\\t正常\\nVPN\\tops\\t停用';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      out.dim = l.querySelector('[data-new-dim]').textContent.trim();
      out.rows = l.querySelectorAll('[data-new-preview-paste] tbody tr').length;
      out.cols = l.querySelectorAll('[data-new-preview-paste] th').length;
      out.disabled2 = l.querySelector('[data-new-act="insert"]').disabled;
      l.querySelector('[data-new-act="insert"]').click();
      return out;
    })()`);
    check(pastePane.pane && pastePane.blankHidden, '切到「粘贴数据」后只显示粘贴框');
    check(pastePane.disabled && !pastePane.disabled2, '没数据时插入按钮禁用，粘上后可点');
    check(pastePane.dim === '3 列 × 2 数据行（首行作表头）' && pastePane.cols === 3 && pastePane.rows === 2,
      '粘贴后实时预览 3 列 × 2 数据行：' + JSON.stringify(pastePane));
    await settle(260);

    const pasteOut = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const v = ta.value;
      return { gone: !document.querySelector('.md-tbl-new'), ok: /\\| 平台 \\| 账号 \\| 状态 \\|/.test(v) &&
        /\\| 防火墙 \\| admin \\| 正常 \\|/.test(v) && /\\| VPN \\| ops \\| 停用 \\|/.test(v),
        blocks: MD.tableBlocks(v).length };
    })()`);
    check(pasteOut.gone && pasteOut.ok, '粘贴模式确认后直接插入正文，内容正确');
    check(pasteOut.blocks === 3, '三张表各自独立，不粘连：' + pasteOut.blocks);

    /* ---------------- B. 光标在表里仍走网格编辑 ---------------- */
    const inTable = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const p = ta.value.indexOf('| 设备 |') + 3;
      ta.focus(); ta.setSelectionRange(p, p);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      return { grid: !!document.querySelector('.md-tbl-grid'), fresh: !!document.querySelector('.md-tbl-new'),
        idx: MD.tableAt(ta) };
    })()`);
    check(inTable.grid && !inTable.fresh && inTable.idx >= 0,
      '光标在表格里点工具栏：仍打开网格编辑器，不弹新建面板：' + JSON.stringify(inTable));
    await ev(`(() => { document.querySelector('.md-tbl-layer [data-tbl-act="cancel"]').click(); return true; })()`);
    await settle(150);

    /* ---------------- Esc 只关面板，不关表单 ---------------- */
    const esc = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const p = ta.value.indexOf('\\n');
      ta.focus(); ta.setSelectionRange(p < 0 ? ta.value.length : p, p < 0 ? ta.value.length : p);
      ta.closest('.md-edit').querySelector('[data-md-cmd="table"]').click();
      const l = document.querySelector('.md-tbl-new');
      const head = l.querySelector('[data-new-head]');
      head.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return { panel: !!document.querySelector('.md-tbl-new'),
        modal: !document.getElementById('modalLayer').hidden };
    })()`);
    check(!esc.panel && esc.modal, 'Esc 收掉新建面板，外层表单还开着：' + JSON.stringify(esc));

    /* ---------------- C. 选中列表 / CSV / JSON 转表格 ---------------- */
    const noSel = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      ta.focus(); ta.setSelectionRange(0, 0);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      return { panel: !!document.querySelector('.md-tbl-convert'),
        hint: ta.closest('.md-edit').querySelector('.md-hint').textContent };
    })()`);
    check(!noSel.panel && /先.*选中/.test(noSel.hint), '没选中内容点转表格：只给提示，不弹面板：' + noSel.hint);

    /* 选中一段列表 → 面板预览 → 确认整段替换，原来那几行消失 */
    const convList = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const base = '现场记录：\\n- 防火墙：10.0.0.1\\n- 交换机：10.0.0.2\\n结尾';
      const s = base.indexOf('- 防火墙'), e = base.indexOf('结尾');
      ta.value = base; ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus(); ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      const l = document.querySelector('.md-tbl-convert');
      const out = { open: !!l, s, e,
        kind: l ? l.querySelector('[data-conv-kind]').textContent : '',
        dim: l ? l.querySelector('[data-conv-dim]').textContent : '',
        head: l ? l.querySelector('[data-conv-head]').value : '',
        checked: l ? l.querySelector('[data-conv-usehead]').checked : null,
        rows: l ? l.querySelectorAll('[data-conv-preview] tbody tr').length : 0 };
      if (l) l.querySelector('[data-conv-act="insert"]').click();
      return out;
    })()`);
    check(convList.open && convList.kind === '列表' && convList.checked === false,
      '选中列表识别出来源与默认表头策略：' + JSON.stringify(convList));
    check(convList.dim === '1 列 × 2 数据行' && convList.rows === 2 && convList.head === '列 1',
      '面板给出 1 列 2 行预览与默认表头：' + JSON.stringify([convList.dim, convList.head, convList.rows]));
    await settle(260);
    const convListOut = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const v = ta.value;
      return { gone: !document.querySelector('.md-tbl-convert'), v,
        hasTable: /\\| 列 1 \\|/.test(v) && /防火墙：10/.test(v) && /交换机：10/.test(v),
        bulletsLeft: /- 防火墙/.test(v), blocks: MD.tableBlocks(v).length };
    })()`);
    check(convListOut.gone && convListOut.hasTable && !convListOut.bulletsLeft,
      '确认后选中的列表被整段替换成表格，原列表行消失：' + convListOut.v.replace(/\n/g, ' / '));
    check(convListOut.blocks === 1, '这段单独设了正文，只生成转出来的那一张表：' + convListOut.blocks);

    /* CSV：首行作表头可关掉，关掉后原首行变数据行、表头换成「列 N」 */
    const convCsv = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const base = 'CSV 区：\\n设备,位置\\n防火墙,机房 A\\n交换机,机房 B';
      const s = base.indexOf('设备,位置'), e = base.length;
      ta.value = base; ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus(); ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      const l = document.querySelector('.md-tbl-convert');
      const out = { kind: l.querySelector('[data-conv-kind]').textContent,
        checked: l.querySelector('[data-conv-usehead]').checked,
        head0: l.querySelector('[data-conv-head]').value };
      const box = l.querySelector('[data-conv-usehead]');
      box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true }));
      out.head1 = l.querySelector('[data-conv-head]').value;
      out.dim1 = l.querySelector('[data-conv-dim]').textContent;
      const h = l.querySelector('[data-conv-head]');
      h.value = '资产,位置'; h.dispatchEvent(new Event('input', { bubbles: true }));
      out.head2 = h.value;
      l.querySelector('[data-conv-act="insert"]').click();
      return out;
    })()`);
    check(convCsv.kind === 'CSV' && convCsv.checked === true && convCsv.head0 === '设备, 位置',
      'CSV 默认首行作表头：' + JSON.stringify(convCsv));
    check(convCsv.head1 === '列 1, 列 2' && convCsv.dim1 === '2 列 × 3 数据行',
      '关掉首行表头后原首行变数据，表头换成列 N：' + JSON.stringify([convCsv.head1, convCsv.dim1]));
    await settle(260);
    const convCsvOut = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      return { v: ta.value, ok: /\\| 资产 \\| 位置 \\|/.test(ta.value) &&
        /\\| 设备 \\| 位置 \\|/.test(ta.value) && /\\| 防火墙 \\| 机房 A \\|/.test(ta.value) };
    })()`);
    check(convCsvOut.ok, '自定义表头写入，原首行保留为数据：' + convCsvOut.v.replace(/\n/g, ' / '));

    /* JSON 数组：字段名作表头，一行写法也能认 */
    const convJson = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const base = 'JSON：\\n[{"name":"防火墙","ip":"10.0.0.1"},{"name":"VPN","user":"ops"}]';
      const s = base.indexOf('[{'), e = base.length;
      ta.value = base; ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus(); ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      const l = document.querySelector('.md-tbl-convert');
      const out = { kind: l.querySelector('[data-conv-kind]').textContent,
        head: l.querySelector('[data-conv-head]').value,
        rows: l.querySelectorAll('[data-conv-preview] tbody tr').length };
      l.querySelector('[data-conv-act="insert"]').click();
      return out;
    })()`);
    check(convJson.kind === 'JSON' && convJson.head === 'name, ip, user' && convJson.rows === 2,
      '单行 JSON 对象数组：字段并集作表头、两条数据：' + JSON.stringify(convJson));
    await settle(260);
    const convJsonOut = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      return { ok: /\\| name \\| ip \\| user \\|/.test(ta.value) && /\\| VPN \\|  \\| ops \\|/.test(ta.value) };
    })()`);
    check(convJsonOut.ok, 'JSON 缺字段补空后正确写入表格');

    /* 认不出的内容：给提示，不弹面板 */
    const convBad = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const base = '普通一句话\\n另一句话';
      ta.value = base; ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus(); ta.setSelectionRange(0, base.length);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      return { panel: !!document.querySelector('.md-tbl-convert'),
        hint: ta.closest('.md-edit').querySelector('.md-hint').textContent };
    })()`);
    check(!convBad.panel && /没认出/.test(convBad.hint), '普通文字不给转、只提示：' + convBad.hint);

    /* 替换选区后 Ctrl+Z 能一次退回原文 */
    const convUndo = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const before = '现场记录：\\n- 甲：1\\n- 乙：2\\n结尾';
      ta.value = before; ta.dispatchEvent(new Event('input', { bubbles: true }));
      const s = before.indexOf('- 甲'), e = before.indexOf('结尾');
      ta.focus(); ta.setSelectionRange(s, e);
      ta.closest('.md-edit').querySelector('[data-md-cmd="convert"]').click();
      document.querySelector('.md-tbl-convert [data-conv-act="insert"]').click();
      const inserted = ta.value !== before;
      const ok = document.execCommand('undo');
      return { inserted, ok, restored: ta.value === before, v: ta.value };
    })()`);
    check(convUndo.inserted && convUndo.ok && convUndo.restored,
      '选中转表格后 Ctrl+Z 可撤销回原文：' + JSON.stringify(convUndo));

    /* ---------------- 插入后可撤销 ---------------- */
    const undo = await ev(`(() => {
      const ta = document.querySelector('#formPlan [name="title"]');
      const before = ta.value;
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      const dt = new DataTransfer();
      dt.setData('text/plain', '甲\\t乙\\n1\\t2');
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      const inserted = ta.value !== before;
      const ok = document.execCommand('undo');
      const restored = ta.value === before;
      if (!restored) { ta.value = before; ta.dispatchEvent(new Event('input', { bubbles: true })); }
      return { inserted, ok, restored };
    })()`);
    check(undo.inserted && undo.restored, '插入表格后 Ctrl+Z 可撤销回原文：' + JSON.stringify(undo));

    await ev(`(() => { closeModal(); return true; })()`);
    check(errs.length === 0, '页面无未捕获异常' + (errs.length ? '：' + errs[0].slice(0, 200) : ''));
    console.log('\n快捷添加表格 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
