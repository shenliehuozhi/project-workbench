/* 硬件设备 / 账号信息 Excel 增量导入 · 浏览器端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 走完整链路：按钮 → File → Xlsx.read → 映射/统计 → 确认（新增 + 更新）→ 落盘 → 再次导入识别为更新。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8814, CDP = 9349;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetimp-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const escXml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function colLetter(i) { let s = ''; i = Number(i) || 0; do { s = String.fromCharCode(65 + i % 26) + s; i = Math.floor(i / 26) - 1; } while (i >= 0); return s; }
function zipEntries(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  entries.forEach(([name, text]) => {
    const nb = Buffer.from(name, 'utf8'), raw = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nb);
    offset += lh.length + nb.length + comp.length;
  });
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}
function makeXlsx(sheets, activeTab) {
  const entries = [];
  const wb = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView activeTab="' + (activeTab || 0) + '"/></bookViews><sheets>' +
    sheets.map((s, i) => '<sheet name="' + escXml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') +
    '</sheets></workbook>';
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) +
      '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
    '</Relationships>';
  entries.push(['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels]);
  sheets.forEach((s, si) => {
    const xml = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      (s.rows || []).map((row, ri) => '<row r="' + (ri + 1) + '">' + row.map((v, ci) =>
        v === '' || v == null ? '' : '<c r="' + colLetter(ci) + (ri + 1) + '" t="inlineStr"><is><t>' + escXml(v) + '</t></is></c>').join('') +
        '</row>').join('') + '</sheetData></worksheet>';
    entries.push(['xl/worksheets/sheet' + (si + 1) + '.xml', xml]);
  });
  return zipEntries(entries);
}

const AH = ['项目名称', '设备类别', '品牌', '型号', '序列号', '资产编号', '实施阶段', '安装位置', '管理IP', '软件版本', '维保到期', '负责人', '备注'];
const CH = ['所属项目', '平台名称', '账号类型', '用户名', '密码', '登录地址', '权限', '状态', '到期日', '负责人', '备注'];
const ASSET_ROWS = [
  AH,
  ['星海供应链', '安全设备', 'H3C', 'F5000-C', 'SN-001', 'ZC-001', '维保中', '新机房', '10.0.0.9', 'R9153', '2027-11-16', '刘洋', '新备注'],
  ['明远科技', '网络设备', '华为', 'S5700', 'SN-002', '', '实施中', '华东机房', '', '', '', '孙浩', '新设备'],
  ['', '', '', '', '', '', '', '', '', '', '', '', '无 SN 行']
];
const ACCOUNT_ROWS = [
  CH,
  ['', 'WAF 控制台', '', 'admin_my', 'PwdNew', '', '安全管理员', '停用', '', '', '新账号备注'],
  ['明远科技', 'VPN 网关', '运维账号', 'ops_vpn', 'Vpn@2026', 'vpn.test.cn', '运维', '启用', '2027-01-01', '周敏', '新账号']
];
const B64_ASSET = makeXlsx([
  { name: '汇总', rows: [['说明', '第一张没有数据的表']] },
  { name: '硬件设备清单', rows: ASSET_ROWS }
], 0).toString('base64');
const B64_ACCOUNT = makeXlsx([
  { name: '账号信息', rows: ACCOUNT_ROWS }
], 0).toString('base64');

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
const mkFile = (b64, name) => `(async () => {
  const bin = atob(${JSON.stringify(b64)});
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new File([u8], ${JSON.stringify(name)}, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
})()`;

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
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* 自造现有数据：一条设备 + 一条账号，用来验证「重复即更新」 */
    await ev(`(() => {
      DATA.projects = [
        { id: 'pj1', name: '星海供应链', code: 'XH-001', status: 'active', client: { company: '' } },
        { id: 'pj2', name: '明远科技', code: 'MY-001', status: 'active', client: { company: '' } }
      ];
      DATA.assets = [{
        id: 'sa-old', projectId: 'pj1', category: '安全设备', brand: 'H3C', model: '旧型号',
        sn: 'SN-001', assetNo: 'ZC-001', stage: 'toArrive', location: '旧机房', ip: '10.0.0.1',
        note: '老备注', licenses: ['lic1'], stageLog: [], owner: '老张', quantity: 1, warrantyEnd: ''
      }];
      DATA.accounts = [{
        id: 'sc-old', projectId: 'pj1', assetId: 'sa-old', platform: 'WAF 控制台',
        accountType: '系统管理员', username: 'admin_my', credential: 'PwdOld', credEnc: 0,
        role: '旧角色', status: 'active', note: '老备注', expireDate: ''
      }];
      state.view = 'assets'; state.assetTab = 'assets'; render();
    })()`);

    const entry = await ev(`(() => {
      document.querySelector('[data-action="asset-import-open"]').click();
      const out = {
        assetBtn: !!document.querySelector('#modal [data-action="asset-xlsx-pick"]'),
        accountBtn: !!document.querySelector('#modal [data-action="account-xlsx-pick"]'),
        cards: document.querySelectorAll('#modal .imp-card').length
      };
      closeModal({ hard: true });
      return out;
    })()`);
    check(entry && entry.assetBtn && entry.accountBtn && entry.cards === 2,
      '「导入 Excel」一个入口同时给出「导入设备」与「导入账号」两条路');

    /* ---- 设备导入 ---- */
    const r1 = await ev(`(async () => {
      await onAssetXlsxChosen(await ${mkFile(B64_ASSET, '设备清单.xlsx')}, 'asset');
      return {
        modal: !!document.getElementById('aimpConfirm'),
        sheet: document.getElementById('aimpSheet') && document.getElementById('aimpSheet').value,
        mapping: JSON.parse(JSON.stringify(aimpState.mapping)),
        dupBy: aimpState.dupBy,
        rows: document.querySelectorAll('#aimpPreview tbody tr').length,
        stat: (document.getElementById('aimpStat') || {}).textContent || ''
      };
    })()`);
    check(r1 && r1.modal, '上传设备文件后弹出增量导入窗口');
    check(r1 && r1.sheet === '1', '第一张无数据表被跳过，默认选中「硬件设备清单」');
    check(r1 && r1.mapping.sn === 4 && r1.mapping.model === 3 && r1.mapping.stage === 6 &&
      r1.mapping.warrantyEnd === 10, '设备中文表头自动映射（SN / 型号 / 阶段 / 维保到期）');
    check(r1 && r1.dupBy === 'sn', '设备默认按 SN 判定重复');
    check(r1 && r1.rows === 3, '预览渲染出 3 条数据行（含无效行）');
    check(r1 && /将新增 1 条/.test(r1.stat) && /更新已有 1 条/.test(r1.stat) &&
      /缺唯一键 1 条/.test(r1.stat), '统计：新增 1 / 更新 1 / 缺 SN 1');

    const r2 = await ev(`(async () => {
      const before = DATA.assets.length;
      await confirmAssetImport();
      await new Promise(r => setTimeout(r, 300));
      const old = DATA.assets.find(a => a.id === 'sa-old');
      const added = DATA.assets.slice(before).map(a => ({ id: a.id, sn: a.sn, projectId: a.projectId, stage: a.stage }));
      return {
        before, after: DATA.assets.length,
        old: old ? { id: old.id, model: old.model, location: old.location, note: old.note,
          stage: old.stage, warrantyEnd: old.warrantyEnd, projectId: old.projectId, licenses: old.licenses } : null,
        added, closed: document.getElementById('modalLayer').hidden === true
      };
    })()`);
    check(r2 && r2.after === r2.before + 1, '设备确认后新增 1 条，共 ' + (r2 ? r2.after : '?') + ' 条');
    check(r2 && r2.old && r2.old.model === 'F5000-C' && r2.old.location === '新机房' &&
      r2.old.note === '新备注' && r2.old.stage === 'warranty', '已有设备按填值列被更新（型号/位置/备注/阶段）');
    check(r2 && r2.old && r2.old.warrantyEnd === '2027-11-16', '维保到期日解析后写入已有设备');
    check(r2 && r2.old && r2.old.projectId === 'pj1' && r2.old.id === 'sa-old' &&
      JSON.stringify(r2.old.licenses) === JSON.stringify(['lic1']), '更新保留原 id / 项目关联 / License');
    check(r2 && r2.added.length === 1 && r2.added[0].sn === 'SN-002' &&
      r2.added[0].projectId === 'pj2' && r2.added[0].stage === 'installing', '新增设备 SN / 项目关联 / 阶段正确');
    check(r2 && r2.closed, '设备导入后弹窗关闭');

    let persisted = false;
    await waitFor(async () => {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/api/db');
        if (r.ok && (await r.arrayBuffer()).byteLength > 100) { persisted = true; return true; }
        return false;
      } catch (e) { return false; }
    }, '设备数据写回服务端');
    check(persisted, '设备导入结果已写回服务端数据库');

    const r3 = await ev(`(async () => {
      await onAssetXlsxChosen(await ${mkFile(B64_ASSET, '设备清单.xlsx')}, 'asset');
      const stat = (document.getElementById('aimpStat') || {}).textContent || '';
      return { stat, disabled: document.getElementById('aimpConfirm').disabled };
    })()`);
    check(r3 && /将新增 0 条/.test(r3.stat) && /更新已有 2 条/.test(r3.stat),
      '再次导入同一设备表：2 条命中更新，不再新增');
    check(r3 && !r3.disabled, '只有更新没有新增时，确认按钮仍可用（增量语义）');
    await ev(`closeModal()`);

    /* ---- 账号导入 ---- */
    const r4 = await ev(`(async () => {
      await onAssetXlsxChosen(await ${mkFile(B64_ACCOUNT, '账号清单.xlsx')}, 'account');
      return {
        modal: !!document.getElementById('aimpConfirm'),
        sheet: document.getElementById('aimpSheet') && document.getElementById('aimpSheet').value,
        mapping: JSON.parse(JSON.stringify(aimpState.mapping)),
        dupBy: aimpState.dupBy,
        stat: (document.getElementById('aimpStat') || {}).textContent || ''
      };
    })()`);
    check(r4 && r4.modal, '上传账号文件后弹出增量导入窗口');
    check(r4 && r4.mapping.platform === 1 && r4.mapping.username === 3 && r4.mapping.credential === 4,
      '账号中文表头自动映射（平台 / 用户名 / 密码）');
    check(r4 && r4.dupBy === 'platformUser', '账号默认按「平台 + 用户名」判定重复');
    check(r4 && /将新增 1 条/.test(r4.stat) && /更新已有 1 条/.test(r4.stat), '账号统计：新增 1 / 更新 1');

    const r5 = await ev(`(async () => {
      const before = DATA.accounts.length;
      await confirmAssetImport();
      await new Promise(r => setTimeout(r, 300));
      const old = DATA.accounts.find(a => a.id === 'sc-old');
      const added = DATA.accounts.slice(before).map(a => ({ id: a.id, platform: a.platform,
        username: a.username, projectId: a.projectId, credential: a.credential, status: a.status }));
      return {
        before, after: DATA.accounts.length,
        old: old ? { id: old.id, role: old.role, status: old.status, credential: old.credential,
          note: old.note, assetId: old.assetId, projectId: old.projectId, credEnc: old.credEnc } : null,
        added
      };
    })()`);
    check(r5 && r5.after === r5.before + 1, '账号确认后新增 1 条');
    check(r5 && r5.old && r5.old.role === '安全管理员' && r5.old.status === 'disabled' &&
      r5.old.credential === 'PwdNew' && r5.old.note === '新账号备注', '已有账号按填值列被更新（权限/状态/密码/备注）');
    check(r5 && r5.old && r5.old.assetId === 'sa-old' && r5.old.projectId === 'pj1' &&
      r5.old.id === 'sc-old' && r5.old.credEnc === 0, '账号更新保留 id / 关联设备 / 项目');
    check(r5 && r5.added.length === 1 && r5.added[0].username === 'ops_vpn' &&
      r5.added[0].projectId === 'pj2' && r5.added[0].credential === 'Vpn@2026' &&
      r5.added[0].status === 'active', '新增账号字段与状态正确');

    const r6 = await ev(`(async () => {
      await onAssetXlsxChosen(await ${mkFile(B64_ACCOUNT, '账号清单.xlsx')}, 'account');
      const stat = (document.getElementById('aimpStat') || {}).textContent || '';
      return { stat, disabled: document.getElementById('aimpConfirm').disabled };
    })()`);
    check(r6 && /将新增 0 条/.test(r6.stat) && /更新已有 2 条/.test(r6.stat),
      '再次导入同一账号表：2 条命中更新，不再新增');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n设备 / 账号增量导入端到端：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
