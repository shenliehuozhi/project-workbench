/* 资产导出按筛选 + 批量编辑回归
 * 1) 筛选后导出只含当前结果，「导出全部」忽略筛选；旧 board 状态兜底后导出仍是设备不是账号
 * 2) 勾选 / 全选 / 取消选择；批量编辑只改勾选字段，不勾的保持原样
 * 3) 阶段改动写 stageLog，账号批量改项目与状态，事件留痕
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8829, CDP = 9364;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetbulk-'));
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

const GRAB = `(async (fn) => {
  window.__cap = [];
  if (!window.__origDl) window.__origDl = downloadRawBlob;
  downloadRawBlob = (blob, name) => { window.__cap.push({ blob, name }); };
  try { await fn(); } finally { downloadRawBlob = window.__origDl; }
  const c = window.__cap[window.__cap.length - 1];
  if (!c) return { none: true };
  const buf = new Uint8Array(await c.blob.arrayBuffer());
  const out = { name: c.name, bytes: buf.length };
  if (typeof XLSX !== 'undefined') {
    const wb = XLSX.read(buf, { type: 'array' });
    const sh = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '' });
    out.sheet = wb.SheetNames[0]; out.head = aoa[0] || []; out.rows = aoa.length - 1;
    out.aoa = aoa;
  }
  return out;
})`;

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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1000));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = () => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, 1000);
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const seeded = await ev(`(() => {
      const t = todayKey();
      DATA.people = [
        { id: 'me1', name: '刘洋', type: 'staff', status: 'active', phone: '13800000000' },
        { id: 'me2', name: '陈工', type: 'staff', status: 'active', phone: '13900000000' }
      ];
      DATA.projects = [
        { id: 'pj1', name: '星海供应链', code: 'XH-001', status: 'active', managerId: 'me1',
          client: { company: '星海集团' }, note: '' },
        { id: 'pj2', name: '云岭数据中心', code: 'YL-002', status: 'active', managerId: 'me1',
          client: { company: '云岭科技' }, note: '' }
      ];
      DATA.assets = [
        { id: 'sa1', projectId: 'pj1', sn: 'SN-001', hash: 'FP-001', model: 'F5000', brand: '绿盟',
          category: '安全设备', stage: 'toArrive', location: '机房A', ip: '10.0.0.9',
          swVersion: 'V6.0', warrantyEnd: '2027-01-01', licenses: [], stageLog: [], ownerId: 'me1', owner: '刘洋', note: '' },
        { id: 'sa2', projectId: 'pj1', sn: 'SN-002', hash: 'FP-002', model: 'WAF', brand: '绿盟',
          category: '安全设备', stage: 'online', location: '机房B', ip: '10.0.0.10',
          swVersion: 'V6.1', warrantyEnd: '2027-02-01', licenses: [], stageLog: [], ownerId: 'me1', owner: '刘洋', note: '' },
        { id: 'sa3', projectId: 'pj2', sn: 'SN-003', hash: 'FP-003', model: 'ADS', brand: '绿盟',
          category: '安全设备', stage: 'toArrive', location: '机房C', ip: '10.0.0.11',
          swVersion: 'V6.2', warrantyEnd: '2027-03-01', licenses: [], stageLog: [], ownerId: 'me2', owner: '陈工', note: '' }
      ];
      DATA.accounts = [
        { id: 'ac1', projectId: 'pj1', assetId: 'sa1', platform: 'WAF 控制台', accountType: '管理员',
          username: 'admin', credential: '', url: 'https://waf.test', role: '管理员', status: 'active',
          expireDate: '2027-05-01', ownerId: 'me1', owner: '刘洋', note: '' },
        { id: 'ac2', projectId: 'pj2', assetId: 'sa3', platform: 'ADS 控制台', accountType: '操作员',
          username: 'ops', credential: '', url: 'https://ads.test', role: '只读', status: 'active',
          expireDate: '2027-06-01', ownerId: 'me2', owner: '陈工', note: '' }
      ];
      DATA.events = [];
      state.view = 'assets'; state.assetTab = 'assets';
      state.assetProject = 'all'; state.assetCustomer = 'all'; state.assetStatus = 'all';
      state.assetKeyword = ''; state.assetPick = {}; state.assetBulkMode = false;
      render();
      return { assets: DATA.assets.length, accounts: DATA.accounts.length };
    })()`);
    check(seeded && seeded.assets === 3 && seeded.accounts === 2, '隔离数据注入：3 台设备 / 2 个账号');

    const grab = fnSrc => ev(`(${GRAB})(async () => { ${fnSrc} })`);

    /* ---------------- 1. 导出按筛选 ---------------- */
    const menu = await ev(`(() => {
      const box = document.querySelector('.asset-more-menu .wk-col-panel');
      return { acts: box ? Array.from(box.querySelectorAll('[data-action]')).map(x => x.dataset.action) : [],
        labels: box ? Array.from(box.querySelectorAll('[data-action]')).map(x => x.textContent.trim()) : [] };
    })()`);
    check(menu.acts.indexOf('export-csv') >= 0 && menu.acts.indexOf('export-csv-all') >= 0,
      '更多操作同时提供「导出筛选结果」与「导出全部」：' + menu.acts.join(','));
    check(menu.labels.some(x => /导出筛选结果/.test(x)) && menu.labels.some(x => /导出全部/.test(x)),
      '两个导出入口文案可区分');

    await ev(`(() => { state.assetProject = 'pj2'; state.assetKeyword = ''; render(); })()`);
    const f1 = await grab(`exportAssetCsv('filtered');`);
    check(f1.rows === 1 && /SN-003/.test(f1.aoa[1].join(' ')),
      '筛选到 pj2 后导出只有 1 条 SN-003：' + JSON.stringify({ rows: f1.rows, first: f1.aoa[1] && f1.aoa[1][0] }));
    check(/筛选/.test(f1.name) && /云岭/.test(f1.name), '导出文件名带筛选摘要：' + f1.name);

    const f2 = await grab(`exportAssetCsv('all');`);
    check(f2.rows === 3, '「导出全部」忽略项目筛选，导出 3 台：' + f2.rows);
    check(/全部/.test(f2.name), '全部导出文件名标注「全部」：' + f2.name);

    await ev(`(() => { state.assetProject = 'all'; state.assetKeyword = 'SN-002'; render(); })()`);
    const f3 = await grab(`exportAssetCsv();`);
    check(f3.rows === 1 && /SN-002/.test(f3.aoa[1].join(' ')), '关键词筛选也生效，导出仅 SN-002');

    /* 实施进度已挪到项目档案：旧的 board 状态兜底回硬件设备页，导出仍是设备表 */
    await ev(`(() => { state.assetKeyword = ''; state.assetProject = 'pj1'; state.assetTab = 'board'; render(); })()`);
    const b1 = await grab(`exportAssetCsv('filtered');`);
    check(b1.sheet === '硬件设备' && /序列号SN/.test(b1.head.join('')),
      '旧 board 状态兜底后导出的仍是硬件设备表头：' + b1.sheet);
    check(b1.rows === 2, '按项目筛选导出 2 台：' + b1.rows);

    /* 到期页导出按筛选 */
    await ev(`(() => { state.assetTab = 'expiry'; state.assetProject = 'all'; state.expiryKind = 'all';
      state.expiryLevel = 'all'; render(); })()`);
    const e1 = await grab(`exportExpiryCsv();`);
    check(e1.sheet === '到期与续期' && e1.rows >= 1, '到期页导出仍可用：' + e1.rows + ' 条');

    /* ---------------- 2. 勾选与批量编辑 ---------------- */
    await ev(`(() => { state.assetTab = 'assets'; state.assetProject = 'all'; state.assetKeyword = '';
      state.assetPick = {}; state.assetBulkMode = false; render(); })()`);
    const init = await ev(`(() => ({
      boxes: document.querySelectorAll('.asset-table [data-asset-pick]').length,
      all: document.querySelectorAll('.asset-table [data-asset-pick-all]').length,
      bar: !!document.getElementById('assetBulkBar'),
      toggle: !!document.querySelector('[data-action="asset-bulk-toggle"]')
    }))()`);
    check(init.boxes === 0 && init.all === 0 && !init.bar && init.toggle,
      '平时不显示勾选框，只留「批量操作」入口：' + JSON.stringify(init));

    await ev(`document.querySelector('[data-action="asset-bulk-toggle"]').click()`);
    await settle();
    const entered = await ev(`(() => ({
      boxes: document.querySelectorAll('.asset-table [data-asset-pick]').length,
      all: document.querySelectorAll('.asset-table [data-asset-pick-all]').length,
      bar: !!document.getElementById('assetBulkBar'),
      text: (document.getElementById('assetBulkBar') || {}).textContent || ''
    }))()`);
    check(entered.boxes === 3 && entered.all === 1 && entered.bar && /批量模式/.test(entered.text),
      '点「批量操作」后才出现勾选框与操作条：' + entered.text.slice(0, 40));

    await ev(`(() => { const b = document.querySelector('[data-asset-pick="sa1"]'); b.checked = true;
      b.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle();
    const one = await ev(`(() => ({ bar: !!document.getElementById('assetBulkBar'),
      text: (document.getElementById('assetBulkBar') || {}).textContent || '',
      checked: document.querySelector('[data-asset-pick="sa1"]').checked }))()`);
    check(one.bar && /已选 1 台设备/.test(one.text) && one.checked, '勾选一台后出现操作条并保留勾选：' + one.text.slice(0, 30));

    await ev(`(() => { const b = document.querySelector('[data-asset-pick-all]'); b.checked = true;
      b.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle();
    const all = await ev(`(() => ({ n: pickedAssetIds().length,
      boxes: Array.from(document.querySelectorAll('[data-asset-pick]')).filter(x => x.checked).length,
      text: (document.getElementById('assetBulkBar') || {}).textContent || '' }))()`);
    check(all.n === 3 && all.boxes === 3 && /已选 3 台设备/.test(all.text), '表头全选把当前筛选的 3 台都勾上');

    /* 勾两台 + 打开批量编辑：选中的记录直接铺成一张表，每一格都能改 */
    await ev(`(() => { state.assetBulkMode = true; state.assetPick = { sa1: 1, sa2: 1 }; render();
      document.querySelector('[data-action="asset-bulk-edit"]').click(); })()`);
    await settle();
    const form = await ev(`(() => {
      const f = document.getElementById('formAssetBulk');
      return { has: !!f, rows: f ? f.querySelectorAll('.abulk-table tbody tr').length : 0,
        fields: f ? Array.from(document.querySelectorAll('#abulkField option')).map(x => x.value) : [],
        cols: Array.from(document.querySelectorAll('.abulk-table thead th')).map(x => x.textContent.trim()),
        inputs: document.querySelectorAll('.abulk-table [data-abulk-cell]').length,
        title: (document.querySelector('#modal .modal-title') || {}).textContent || '',
        apply: (document.getElementById('abulkApply') || {}).textContent || '' };
    })()`);
    check(form.has && form.rows === 2 && /已选 2 台设备/.test(form.title),
      '批量编辑弹出表格，两行就是要改的两台：' + form.title);
    check(form.fields.length === 16 && form.fields.indexOf('stage') >= 0 &&
      form.fields.indexOf('projectId') >= 0 && form.fields.indexOf('credential') < 0,
      '字段清单 16 项，含阶段 / 项目，不含凭据');
    check(form.fields.indexOf('assetNo') < 0,
      '资产编号逐台不同，不进「整列套用」，只在表格里逐格改：' + form.fields.join(','));
    check(form.cols.length === 18 && form.cols[0] === '序列号 SN' && form.cols[1] === '资产编号' &&
      form.cols.indexOf('安装位置') >= 0 && form.cols.indexOf('维保到期') >= 0,
      '所有字段都成列（16 个 + SN / 资产编号），不是只列设置过的：' + form.cols.length + ' 列');
    check(form.inputs === 2 * 17, '每一格都是可编辑控件（含资产编号）：' + form.inputs + ' 个');
    check(/^保存修改$/.test(form.apply.trim()), '还没改格子时按钮就是「保存修改」：' + form.apply.trim());

    /* 直接改两格：一台改安装位置、一台改备注，改过的格子立刻标色 */
    const typed = await ev(`(async () => {
      const cell = (id, key) => document.querySelector('[data-abulk-cell="' + id + '"][data-key="' + key + '"]');
      const a = cell('sa1', 'location');
      a.value = '新机房'; a.dispatchEvent(new Event('input', { bubbles: true }));
      const b = cell('sa2', 'note');
      b.value = '走线已整理'; b.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
      return { dirty: document.querySelectorAll('.abulk-table td.is-dirty').length,
        apply: (document.getElementById('abulkApply') || {}).textContent || '',
        firstCell: (cell('sa1', 'location') || {}).value };
    })()`);
    check(typed.dirty === 2, '改过的两格标色，其余不标：' + typed.dirty);
    check(/保存修改（2 行 · 2 格）/.test(typed.apply), '底部实时说清改了几行几格：' + typed.apply);
    check(typed.firstCell === '新机房', '格子是真输入框，值就在里面');

    /* 回车往下一行同一列 —— 99 行一路敲下去不用摸鼠标 */
    const enter = await ev(`(() => {
      const a = document.querySelector('[data-abulk-cell="sa1"][data-key="location"]');
      a.focus();
      a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const act = document.activeElement;
      return { id: act && act.dataset ? act.dataset.abulkCell : '', key: act && act.dataset ? act.dataset.key : '',
        modal: !document.getElementById('modalLayer').hidden };
    })()`);
    check(enter.id === 'sa2' && enter.key === 'location' && enter.modal,
      '回车跳到同一列的下一行，不会把表单提交掉：' + enter.id + ' / ' + enter.key);

    /* 改回原值 = 等于没改，草稿自动撤掉 */
    const back = await ev(`(async () => {
      const a = document.querySelector('[data-abulk-cell="sa1"][data-key="location"]');
      a.value = '机房A'; a.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 100));
      return { dirty: document.querySelectorAll('.abulk-table td.is-dirty').length,
        apply: (document.getElementById('abulkApply') || {}).textContent || '' };
    })()`);
    check(back.dirty === 1 && /1 行 · 1 格/.test(back.apply), '改回原值就当没改过：' + back.apply);

    /* 整列套用：两行都要同一个值时不用一个个敲 */
    await ev(`(async () => {
      const sel = document.getElementById('abulkField');
      sel.value = 'ownerId'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 90));
      const box = document.getElementById('abulkValue');
      box.value = 'me2'; box.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="abulk-apply-fill"]').click();
    })()`);
    await settle();
    const filled = await ev(`(() => ({
      owners: Array.from(document.querySelectorAll('.abulk-table tbody tr')).map(tr =>
        (tr.querySelector('[data-key="ownerId"]') || {}).value),
      apply: (document.getElementById('abulkApply') || {}).textContent || '' }))()`);
    check(filled.owners.join(',') === 'me2,me2', '整列套用把责任人刷到两行：' + filled.owners.join(','));
    check(/3 格/.test(filled.apply), '套用也按格子记数（备注 1 + 责任人 2）：' + filled.apply);

    /* 还原改动：草稿全清，库里没动过 */
    const reset = await ev(`(async () => {
      document.querySelector('[data-action="abulk-reset"]').click();
      await new Promise(r => setTimeout(r, 150));
      return { dirty: document.querySelectorAll('.abulk-table td.is-dirty').length,
        apply: (document.getElementById('abulkApply') || {}).textContent || '',
        loc: document.querySelector('[data-abulk-cell="sa1"][data-key="location"]').value };
    })()`);
    check(reset.dirty === 0 && /^保存修改$/.test(reset.apply.trim()), '「还原改动」把标色和计数一起清掉');
    check(reset.loc === '机房A', '还原后格子回到原值：' + reset.loc);

    /* 改一格 + 套一列，保存落地 */
    await ev(`(async () => {
      const cell = (id, key) => document.querySelector('[data-abulk-cell="' + id + '"][data-key="' + key + '"]');
      const a = cell('sa1', 'location');
      a.value = '新机房'; a.dispatchEvent(new Event('input', { bubbles: true }));
      const st = cell('sa1', 'stage');
      st.value = 'toMount'; st.dispatchEvent(new Event('change', { bubbles: true }));
      const no = cell('sa1', 'assetNo');
      no.value = 'XH-HW-001'; no.dispatchEvent(new Event('input', { bubbles: true }));
      const sel = document.getElementById('abulkField');
      sel.value = 'ownerId'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 90));
      const box = document.getElementById('abulkValue');
      box.value = 'me2'; box.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="abulk-apply-fill"]').click();
      await new Promise(r => setTimeout(r, 120));
      document.getElementById('formAssetBulk').requestSubmit();
    })()`);
    await settle();
    const applied = await ev(`(() => {
      const a1 = DATA.assets.find(x => x.id === 'sa1'), a2 = DATA.assets.find(x => x.id === 'sa2');
      const a3 = DATA.assets.find(x => x.id === 'sa3');
      return { a1: { loc: a1.location, owner: a1.ownerId, stage: a1.stage, ip: a1.ip, assetNo: a1.assetNo,
          log: (a1.stageLog || []).slice(-1)[0] || null },
        a2: { loc: a2.location, owner: a2.ownerId, note: a2.note, assetNo: a2.assetNo || '' },
        a3: { loc: a3.location },
        pick: Object.keys(state.assetPick).length,
        modal: !document.getElementById('modalLayer').hidden,
        events: DATA.events.filter(e => /批量编辑/.test(e.text)).length };
    })()`);
    check(applied.a1.loc === '新机房' && applied.a1.owner === 'me2' && applied.a1.stage === 'toMount',
      '改过的格子都写进库：' + JSON.stringify(applied.a1));
    check(applied.a1.log && applied.a1.log.from === 'toArrive' && applied.a1.log.to === 'toMount' &&
      /批量编辑/.test(applied.a1.log.note), '格子里改阶段也走 stageLog：' + JSON.stringify(applied.a1.log));
    check(applied.a2.loc === '机房B' && applied.a2.owner === 'me2' && applied.a2.note === '',
      '只套了一列的两行：只有责任人变，别的保持原样：' + JSON.stringify(applied.a2));
    check(applied.a1.assetNo === 'XH-HW-001', '资产编号能在格子里直接改并落库：' + applied.a1.assetNo);
    check(applied.a2.assetNo === '', '同一列里没改的那台资产编号保持空着，不被一起刷：' + JSON.stringify(applied.a2.assetNo));
    check(applied.a1.ip === '10.0.0.9' && applied.a3.loc === '机房C', '没碰的格子和没选中的第三条一条都不动');
    check(applied.pick === 0 && !applied.modal, '保存后清空勾选并关弹窗');
    check(applied.events === 2, '两条各留一条批量编辑事件：' + applied.events);

    /* 空格子保存 = 清空该字段 */
    await ev(`(() => { state.assetBulkMode = true; state.assetPick = { sa2: 1 }; render();
      document.querySelector('[data-action="asset-bulk-edit"]').click(); })()`);
    await settle();
    const clearCell = await ev(`(async () => {
      const box = document.querySelector('[data-abulk-cell="sa2"][data-key="location"]');
      box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 80));
      const dirty = document.querySelectorAll('.abulk-table td.is-dirty').length;
      const apply = (document.getElementById('abulkApply') || {}).textContent || '';
      document.getElementById('formAssetBulk').requestSubmit();
      return { dirty: dirty, apply: apply };
    })()`);
    await settle();
    const clearedCell = await ev(`(() => {
      const a = DATA.assets.find(x => x.id === 'sa2');
      return { loc: a.location, note: a.note };
    })()`);
    check(clearCell.dirty === 1 && /1 格/.test(clearCell.apply), '清空格子也算一处改动：' + clearCell.apply);
    check(clearedCell.loc === '' && clearedCell.note === '', '把格子清空再保存 = 清空该字段：' + JSON.stringify(clearedCell));

    /* ---------------- 3. 账号批量编辑 ---------------- */
    await ev(`(() => { state.assetTab = 'accounts'; state.assetBulkMode = true; state.assetPick = { ac2: 1 }; render();
      document.querySelector('[data-action="asset-bulk-edit"]').click(); })()`);
    await settle();
    const af = await ev(`(() => { const f = document.getElementById('formAssetBulk');
      const heads = f ? Array.from(document.querySelectorAll('#abulkField option')).map(x => x.value) : [];
      return { has: !!f, heads, count: heads.length,
        cols: Array.from(document.querySelectorAll('.abulk-table thead th')).map(x => x.textContent.trim()) }; })()`);
    check(af.has && af.count === 8 && af.heads.indexOf('status') >= 0 && af.heads.indexOf('credential') < 0 &&
      af.heads.indexOf('username') >= 0,
      '账号批量字段 8 个，含状态与账号 / 用户名、不含凭据：' + af.heads.join(','));
    check(af.cols.indexOf('平台 / 系统') >= 0 &&
      af.cols.filter(c => c === '账号 / 用户名').length === 1,
      '账号表格按平台 + 账号认人，且账号列只出现一次（可编辑，不再重复只读列）：' + af.cols.join(' / '));
    await ev(`(async () => {
      const pick = async (key, value) => {
        const sel = document.getElementById('abulkField');
        sel.value = key; sel.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 90));
        const box = document.getElementById('abulkValue');
        box.value = value; box.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('[data-action="abulk-apply-fill"]').click();
        await new Promise(r => setTimeout(r, 130));
      };
      await pick('projectId', 'pj1');
      await pick('status', 'disabled');
      document.getElementById('formAssetBulk').requestSubmit();
    })()`);
    await settle();
    const ac = await ev(`(() => { const a = DATA.accounts.find(x => x.id === 'ac2');
      return { project: a.projectId, status: a.status, platform: a.platform,
        modal: !document.getElementById('modalLayer').hidden }; })()`);
    check(ac.project === 'pj1' && ac.status === 'disabled' && ac.platform === 'ADS 控制台' && !ac.modal,
      '账号批量改项目与状态生效，平台未动：' + JSON.stringify(ac));

    /* 取消选择 */
    await ev(`(() => { state.assetBulkMode = true; state.assetPick = { ac1: 1 }; render();
      document.querySelector('[data-action="asset-pick-clear"]').click(); })()`);
    await settle();
    const cleared = await ev(`(() => ({ n: pickedAssetIds().length,
      bar: !!document.getElementById('assetBulkBar'),
      text: (document.getElementById('assetBulkBar') || {}).textContent || '',
      boxes: document.querySelectorAll('.asset-table [data-asset-pick]').length }))()`);
    check(cleared.n === 0 && cleared.bar && !/已选/.test(cleared.text) && cleared.boxes === 2,
      '「取消选择」清空勾选但留在批量模式，操作条变成提示：' + cleared.text.slice(0, 30));

    await ev(`document.querySelector('[data-action="asset-bulk-exit"]').click()`);
    await settle();
    const exited = await ev(`(() => ({ mode: state.assetBulkMode,
      boxes: document.querySelectorAll('.asset-table [data-asset-pick]').length,
      bar: !!document.getElementById('assetBulkBar') }))()`);
    check(!exited.mode && exited.boxes === 0 && !exited.bar, '「退出批量」收起勾选列与操作条');

    /* ---------------- 4. 勾选不跨筛选残留 ---------------- */
    await ev(`(() => { state.assetTab = 'assets'; state.assetBulkMode = true; state.assetProject = 'pj2';
      state.assetPick = { sa3: 1 }; render(); })()`);
    const stale = await ev(`(() => ({ before: pickedAssetIds().length,
      text: (document.getElementById('assetBulkBar') || {}).textContent || '' }))()`);
    check(stale.before === 1 && /已选 1 台设备/.test(stale.text), 'pj2 下勾选 1 台，操作条显示 1');
    await ev(`(() => { const s = document.querySelector('[data-asset-filter="project"]');
      s.value = 'pj1'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle();
    const pruned = await ev(`(() => ({ picked: pickedAssetIds().length,
      raw: Object.keys(state.assetPick).length,
      text: (document.getElementById('assetBulkBar') || {}).textContent || '' }))()`);
    check(pruned.picked === 0 && pruned.raw === 0 && !/已选/.test(pruned.text),
      '切到 pj1 后旧勾选被清掉，不再出现「已选 N 台」却看不到勾的情况：' + pruned.text.slice(0, 30));

    /* 直接 render()（例如从别的视图切回来）也要先清理，否则操作条先按旧勾选闪一下 */
    await ev(`(() => { state.assetProject = 'pj2'; state.assetPick = { sa3: 1 }; render();
      state.assetProject = 'pj1'; render(); })()`);
    const pruned2 = await ev(`(() => ({ raw: Object.keys(state.assetPick).length,
      text: (document.getElementById('assetBulkBar') || {}).textContent || '' }))()`);
    check(pruned2.raw === 0 && !/已选/.test(pruned2.text), '整页重绘时也先清掉不可见的旧勾选');

    /* ---------------- 5. 关联项目：打开 / 按项目筛选 ---------------- */
    await ev(`(() => { state.assetBulkMode = false; state.assetProject = 'all'; state.assetCustomer = 'all';
      state.assetStatus = 'all'; state.assetKeyword = ''; render(); })()`);
    const projBtn = await ev(`(() => ({
      n: document.querySelectorAll('[data-action="asset-project-menu"]').length,
      title: (document.querySelector('[data-action="asset-project-menu"]') || {}).title || ''
    }))()`);
    check(projBtn.n === 3 && /打开项目|筛选/.test(projBtn.title),
      '每条有项目的记录都有项目小菜单：' + projBtn.n + ' 个');
    await ev(`(() => { state.assetKeyword = 'SN-002'; render(); })()`);   // 带一个原关键词，验证筛选时会清掉
    await ev(`document.querySelector('[data-action="asset-project-menu"]').click()`);
    await settle();
    const menu2 = await ev(`(() => { const b = document.getElementById('assetProjectMenu');
      return { open: !!b && !b.hidden,
        acts: b ? Array.from(b.querySelectorAll('[data-action]')).map(x => x.dataset.action) : [],
        title: b ? b.textContent.trim() : '' }; })()`);
    check(menu2.open && menu2.acts.indexOf('asset-project-open') >= 0 &&
      menu2.acts.indexOf('asset-project-filter') >= 0 && /星海供应链/.test(menu2.title),
      '菜单同时给出「打开项目档案」与「按此项目筛选」：' + menu2.acts.join(','));

    await ev(`document.querySelector('[data-action="asset-project-filter"]').click()`);
    await settle();
    const filtered = await ev(`(() => ({ pid: state.assetProject, kw: state.assetKeyword,
      rows: document.querySelectorAll('.asset-table tbody tr').length,
      menu: !document.getElementById('assetProjectMenu').hidden }))()`);
    check(filtered.pid === 'pj1' && filtered.kw === '' && filtered.rows === 2 && !filtered.menu,
      '按项目筛选清掉原关键词，只剩该项目的 2 台并关掉菜单：' + JSON.stringify(filtered));

    await ev(`document.querySelector('[data-action="asset-project-menu"]').click()`);
    await settle();
    await ev(`document.querySelector('[data-action="asset-project-open"]').click()`);
    await settle();
    const opened = await ev(`(() => ({
      peek: !document.getElementById('modalLayer').hidden,
      body: document.getElementById('modal').textContent || ''
    }))()`);
    check(opened.peek && /星海供应链/.test(opened.body),
      '「打开项目档案」打开项目速览，标题带项目名');

    console.log('\n资产导出 + 批量编辑回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
