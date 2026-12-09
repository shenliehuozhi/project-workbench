/* 导入模板 + 增量合并口径 · 端到端回归（设备 / 账号 / 工作安排）
 *
 * 用户的两个问题都要在界面上说清楚、并且真的对：
 *   ① 「这些导入没有模板可以下载吗」→ 更多操作 / 导入弹窗都能下模板；
 *      模板表头取导入字段的规范列名，回导时列映射 100% 自动对上
 *   ② 「这些导入会覆盖原有记录吗」→ 不会：按唯一键增量合并，命中的更新、没命中的新增，
 *      不删记录；空单元格不清空原值（只覆盖填了值的列）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8967, CDP = 8968;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-attpl-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文尚未就绪 */ }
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
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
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

    /* 1. 工具栏只剩四个按钮；导入单独一个入口，点开两张卡，模板就在卡里 */
    const menu = await ev(`(async () => {
      state.view = 'assets'; state.assetTab = 'assets'; render();
      await new Promise(r => setTimeout(r, 250));
      const btns = Array.from(document.querySelectorAll('.asset-actions .btn')).map(x => x.textContent.trim());
      const more = Array.from(document.querySelectorAll('.asset-more-menu .act-menu-item')).map(x => x.dataset.action);
      document.querySelector('[data-action="asset-import-open"]').click();
      await new Promise(r => setTimeout(r, 350));
      const cards = Array.from(document.querySelectorAll('#modal .imp-card')).map(c => ({
        title: (c.querySelector('b') || {}).textContent || '',
        tpl: (c.querySelector('[data-action]') || {}).dataset.kind || '',
        acts: Array.from(c.querySelectorAll('[data-action]')).map(x => x.dataset.action)
      }));
      const sub = (document.querySelector('#modal .modal-sub') || {}).textContent || '';
      closeModal({ hard: true });
      return { btns: btns, more: more, cards: cards, sub: sub };
    })()`);
    check(menu.btns.length === 4 && menu.btns.join('|') === '批量录入|批量操作|导入 Excel|更多',
      '工具栏收敛成四个按钮：' + menu.btns.join(' / '));
    const entryHub = await ev(`(async () => {
      document.querySelector('[data-action="asset-batch-hub"]').click();
      await new Promise(r => setTimeout(r, 300));
      const kinds = Array.from(document.querySelectorAll('#modal .imp-card [data-action="asset-batch-open"]'))
        .map(x => x.dataset.kind);
      const cards = document.querySelectorAll('#modal .imp-card').length;
      closeModal({ hard: true });
      return { kinds: kinds, cards: cards };
    })()`);
    check(entryHub.cards === 2 && entryHub.kinds.join(',') === 'asset,account',
      '「批量录入」和「导入 Excel」操作逻辑一致：都是两张卡（设备 / 账号）');
    check(menu.more.join(',') === 'copy-asset-list,export-csv,export-csv-all',
      '「更多」里只剩复制与导出，不再塞导入：' + menu.more.join(','));
    check(menu.cards.length === 2 && /设备/.test(menu.cards[0].title) && /账号/.test(menu.cards[1].title),
      '导入弹窗并排给出设备 / 账号两条路：' + menu.cards.map(c => c.title).join(' / '));
    check(menu.cards[0].tpl === 'asset' && menu.cards[1].tpl === 'account',
      '两张卡各带自己的模板类型，账号模板不用先切页签：' + menu.cards.map(c => c.tpl).join(','));
    check(menu.cards.every(c => c.acts.indexOf('aimp-template') >= 0 &&
      (c.acts.indexOf('asset-xlsx-pick') >= 0 || c.acts.indexOf('account-xlsx-pick') >= 0)),
      '每张卡都是「下模板 + 选文件」两个动作');
    check(/不会删除/.test(menu.sub), '弹窗副标题先讲清不删记录：' + menu.sub.slice(0, 24) + '…');

    /* 2. 模板表头 = 导入字段的规范列名：回导时列映射 100% 自动对上 */
    const spec = await ev(`(() => {
      const out = {};
      ['asset', 'account'].forEach(k => {
        const sp = assetTemplateSpec(k);
        const fields = k === 'account' ? AssetImport.ACCOUNT_FIELDS : AssetImport.ASSET_FIELDS;
        const map = AssetImport.guessMapping(sp.heads, fields);
        const unmapped = fields.filter(f => map[f.key] === '' || map[f.key] == null).map(f => f.label);
        out[k] = { heads: sp.heads, sheet: sp.sheetName, file: sp.fileName,
          notes: sp.notes.length, unmapped: unmapped, dupHead: sp.heads.length !== new Set(sp.heads).size };
      });
      return out;
    })()`);
    check(spec.asset.unmapped.length === 0, '设备模板每一列都能自动映射：' + (spec.asset.unmapped.length ? '漏了 ' + spec.asset.unmapped.join('、') : '无漏列'));
    check(spec.account.unmapped.length === 0, '账号模板每一列都能自动映射：' + (spec.account.unmapped.length ? '漏了 ' + spec.account.unmapped.join('、') : '无漏列'));
    check(!spec.asset.dupHead && !spec.account.dupHead, '模板没有重复列名');
    check(spec.asset.notes > 6 && spec.account.notes > 6, '两张模板都带「填写说明」：' +
      spec.asset.notes + ' / ' + spec.account.notes + ' 行');
    check(/^设备导入模板_/.test(spec.asset.file) && /^账号导入模板_/.test(spec.account.file),
      '下载文件名带日期，便于留档：' + spec.asset.file + ' / ' + spec.account.file);

    /* 3. 真点一下：xlsx 里是「设备 + 填写说明」两张表，表头与 spec 一致 */
    const dl = await ev(`(async () => {
      const cap = [];
      const oldRaw = downloadRawBlob;
      downloadRawBlob = (blob, name) => cap.push({ blob: blob, name: name, size: blob.size, type: blob.type });
      try {
        state.view = 'assets'; state.assetTab = 'assets'; render();
        await new Promise(r => setTimeout(r, 200));
        document.querySelector('[data-action="asset-import-open"]').click();
        await new Promise(r => setTimeout(r, 300));
        document.querySelector('#modal [data-action="aimp-template"][data-kind="account"]').click();
        await new Promise(r => setTimeout(r, 400));
      } finally { downloadRawBlob = oldRaw; }
      if (!cap.length) return { err: '没有触发下载' };
      const buf = new Uint8Array(await cap[0].blob.arrayBuffer());
      const wb = XLSX.read(buf, { type: 'array' });
      const head = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0] || [];
      return { name: cap[0].name, type: cap[0].type, size: cap[0].size, sheets: wb.SheetNames,
        head: head, specHeads: assetTemplateSpec('account').heads };
    })()`);
    check(!dl.err && /\.xlsx$/.test(dl.name), '点菜单就下到一个 xlsx：' + (dl.name || dl.err));
    check(/spreadsheetml/.test(dl.type) && dl.size > 4000, 'MIME 与体积正常（' + dl.size + ' 字节）');
    check(JSON.stringify(dl.sheets) === JSON.stringify(['账号', '填写说明']),
      '工作簿里是「账号 + 填写说明」两张表：' + JSON.stringify(dl.sheets));
    check(JSON.stringify(dl.head) === JSON.stringify(dl.specHeads),
      '下载到的表头与规范列名逐列一致：' + dl.head.slice(0, 4).join(' / ') + ' …');

    /* 4. 覆盖口径：增量合并，不删记录，空格不清空原值 */
    const merge = await ev(`(() => {
      DATA.assets = [
        { id: 'a1', sn: 'SN-KEEP-1', model: 'USG6000', brand: '华为', note: '原有备注', stage: 'warranty',
          arrivedAt: '2026-03-01', projectId: '', history: [{ stage: 'warranty', at: 1 }] },
        { id: 'a2', sn: 'SN-KEEP-2', model: 'AF-1000', brand: '深信服', note: '别动我', stage: 'installing' }
      ];
      const sp = assetTemplateSpec('asset');
      const rows = [sp.heads,
        /* 命中 a1：填了型号、没填备注 / 品牌（要保住原值） */
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-KEEP-1' : (h === '设备型号' ? 'USG6500' : '')),
        /* 没命中：新增一台 */
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-NEW-9' : (h === '设备型号' ? 'AF-2000' : ''))
      ];
      const map = AssetImport.guessMapping(sp.heads, AssetImport.ASSET_FIELDS);
      const r = AssetImport.buildAssets(rows, 0, map, { existing: DATA.assets, projects: DATA.projects, dupBy: 'sn', id: () => 'newid' });
      const patch = (r.updates[0] || {}).patch || {};
      return { added: r.added, updated: r.updated, blank: r.blank, invalid: r.invalid,
        patchKeys: Object.keys(patch).sort(), model: patch.model, noteInPatch: 'note' in patch, brandInPatch: 'brand' in patch,
        targetId: (r.updates[0] || {}).id, liveLen: DATA.assets.length,
        newAssetSn: (r.assets[0] || {}).sn, newAssetId: (r.assets[0] || {}).id };
    })()`);
    check(merge.added === 1 && merge.updated === 1 && merge.invalid === 0,
      '两行数据：1 条更新 + 1 条新增（不是整表覆盖）：' + JSON.stringify(merge));
    check(merge.targetId === 'a1' && merge.model === 'USG6500', '按 SN 命中已有设备，只改填了的列');
    check(!merge.noteInPatch && !merge.brandInPatch,
      '空单元格不进 patch —— 原备注 / 品牌不会被清空：' + merge.patchKeys.join(','));
    check(merge.liveLen === 2, '解析阶段不动库里的记录（还是原来 2 条）');

    /* 5. 真走一遍「确认导入」：库里 2 条变 3 条，另一条原封不动 */
    const apply = await ev(`(async () => {
      const sp = assetTemplateSpec('asset');
      const rows = [sp.heads,
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-KEEP-1' : (h === '设备型号' ? 'USG6500' : '')),
        sp.heads.map(h => h === '序列号SN（唯一）' ? 'SN-NEW-9' : (h === '设备型号' ? 'AF-2000' : ''))
      ];
      aimpState = { kind: 'asset', fileName: 'tpl-test.xlsx', sheets: [{ name: '设备', rows: rows }],
        sheetIndex: 0, headerRow: 0, activeSheet: 0,
        mapping: AssetImport.guessMapping(sp.heads, AssetImport.ASSET_FIELDS), dupBy: 'sn' };
      openAssetImportModal();
      await new Promise(r => setTimeout(r, 200));
      const link = document.querySelector('#modal [data-action="aimp-template"]');
      const note = document.querySelector('#modal .aimp-merge-note');
      await confirmAssetImport();
      await new Promise(r => setTimeout(r, 400));
      const a1 = DATA.assets.find(x => x.id === 'a1') || {};
      const a2 = DATA.assets.find(x => x.id === 'a2') || {};
      const nu = DATA.assets.find(x => x.sn === 'SN-NEW-9') || {};
      return { len: DATA.assets.length, hasLink: !!link, note: note ? note.textContent.replace(/\\s+/g, '') : '',
        a1model: a1.model, a1note: a1.note, a1hist: (a1.history || []).length,
        a2model: a2.model, a2note: a2.note, newModel: nu.model, modalOpen: !!document.getElementById('modal') };
    })()`);
    check(apply.hasLink, '导入弹窗里也有「下载导入模板」入口（表头对不上就地补）');
    check(/不会删除任何已有记录/.test(apply.note), '弹窗写明「不会删除任何已有记录」：' + apply.note.slice(0, 40));
    check(apply.len === 3, '确认导入后 2 条变 3 条（只多不少）：' + apply.len);
    check(apply.a1model === 'USG6500' && apply.a1note === '原有备注' && apply.a1hist === 1,
      '命中的那条只更新型号，备注与阶段履历都留着：' + JSON.stringify([apply.a1model, apply.a1note, apply.a1hist]));
    check(apply.a2model === 'AF-1000' && apply.a2note === '别动我',
      '没出现在表里的那条完全没被动过：' + JSON.stringify([apply.a2model, apply.a2note]));
    check(apply.newModel === 'AF-2000', '新 SN 正常新增：' + apply.newModel);

    /* 6. 工作安排：同一个套路，菜单与导入弹窗里都有模板 */
    const planTpl = await ev(`(async () => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = fromKey('2026-11-23'); render();
      await new Promise(r => setTimeout(r, 300));
      const btn = document.querySelector('.wk-col-pick.act-menu-panel [data-action="plan-template"]')
        || document.querySelector('[data-action="plan-template"]');
      const sp = planTemplateSpec();
      const map = PlanImport.guessMapping(sp.heads, PlanImport.FIELD_DEFS);
      const unmapped = PlanImport.FIELD_DEFS.filter(f => map[f.key] === '' || map[f.key] == null).map(f => f.label);
      const cap = [];
      const oldRaw = downloadRawBlob;
      downloadRawBlob = (blob, name) => cap.push({ blob: blob, name: name });
      try { if (btn) btn.click(); await new Promise(r => setTimeout(r, 400)); }
      finally { downloadRawBlob = oldRaw; }
      let sheets = [], head = [];
      if (cap.length) {
        const wb = XLSX.read(new Uint8Array(await cap[0].blob.arrayBuffer()), { type: 'array' });
        sheets = wb.SheetNames;
        head = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0] || [];
      }
      return { hasBtn: !!btn, unmapped: unmapped, heads: sp.heads, name: (cap[0] || {}).name || '',
        sheets: sheets, head: head, file: sp.fileName };
    })()`);
    check(planTpl.hasBtn, '工作安排的「更多」里也有下载导入模板');
    check(planTpl.unmapped.length === 0, '工作安排模板每一列都能自动映射：' + (planTpl.unmapped.length ? '漏了 ' + planTpl.unmapped.join('、') : '无漏列'));
    check(/^工作安排导入模板_/.test(planTpl.file) && /\.xlsx$/.test(planTpl.name),
      '文件名与格式正常：' + planTpl.name);
    check(JSON.stringify(planTpl.sheets) === JSON.stringify(['工作安排', '填写说明']),
      '工作安排模板也是「数据表 + 填写说明」：' + JSON.stringify(planTpl.sheets));
    check(JSON.stringify(planTpl.head) === JSON.stringify(planTpl.heads),
      '工作安排模板表头逐列一致：' + planTpl.head.slice(0, 4).join(' / ') + ' …');

    /* 7. 项目档案：同一个套路，顶栏「更多」里也有模板 */
    const projTpl = await ev(`(async () => {
      state.view = 'projects'; state.projectView = 'table'; render();
      await new Promise(r => setTimeout(r, 300));
      const btn = document.querySelector('[data-action="project-template"]');
      const sp = projectTemplateSpec();
      const map = ProjectImport.guessMapping(sp.heads);
      const unmapped = ProjectImport.FIELD_DEFS.filter(f => map[f.key] === '' || map[f.key] == null).map(f => f.label);
      const cap = [];
      const oldRaw = downloadRawBlob;
      downloadRawBlob = (blob, name) => cap.push({ blob: blob, name: name });
      try { if (btn) btn.click(); await new Promise(r => setTimeout(r, 400)); }
      finally { downloadRawBlob = oldRaw; }
      let sheets = [], head = [];
      if (cap.length) {
        const wb = XLSX.read(new Uint8Array(await cap[0].blob.arrayBuffer()), { type: 'array' });
        sheets = wb.SheetNames;
        head = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0] || [];
      }
      return { hasBtn: !!btn, unmapped: unmapped, heads: sp.heads, name: (cap[0] || {}).name || '',
        sheets: sheets, head: head };
    })()`);
    check(projTpl.hasBtn, '项目档案的「更多」里有下载导入模板');
    check(projTpl.unmapped.length === 0, '项目模板每一列都能自动映射：' + (projTpl.unmapped.length ? '漏了 ' + projTpl.unmapped.join('、') : '无漏列'));
    check(/\.xlsx$/.test(projTpl.name), '项目模板也能下到 xlsx：' + projTpl.name);
    check(JSON.stringify(projTpl.sheets) === JSON.stringify(['项目档案', '填写说明']),
      '项目模板也是「数据表 + 填写说明」：' + JSON.stringify(projTpl.sheets));
    check(JSON.stringify(projTpl.head) === JSON.stringify(projTpl.heads),
      '项目模板表头逐列一致：' + projTpl.head.join(' / '));

    /* 8. 账号模板同理：枚举说明里带上状态与类型 */
    const accNotes = await ev(`(() => {
      const notes = assetTemplateSpec('account').notes.map(r => r.join('|')).join('\\n');
      const devNotes = assetTemplateSpec('asset').notes.map(r => r.join('|')).join('\\n');
      return { acc: notes, dev: devNotes };
    })()`);
    check(/启用 \/ 停用 \/ 已回收/.test(accNotes.acc), '账号说明里带上了状态枚举');
    check(/待到货 \/ 待上架/.test(accNotes.dev), '设备说明里带上了阶段枚举');
    check(/空单元格/.test(accNotes.acc) && /空单元格/.test(accNotes.dev), '两张模板都说明了「空单元格不清空原值」');

    await ev(`DB.flush()`);
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n导入模板 / 合并口径 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
