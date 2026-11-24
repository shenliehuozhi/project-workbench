/* 工作安排 Excel 导入 · 浏览器端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 走完整链路：File → Xlsx.read → 表头映射弹窗 → 预览/统计 → 确认写入 → 去重。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8804, CDP = 9338;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plimp-'));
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

/* 完全按用户截图：第一张「项目信息」是激活表，真正的数据在第二张「工作安排」 */
const PLAN_ROWS = [
  ['日期', '星期', '客户', '编号', '项目名称', '项目经理', '实施人员', '工作内容', '工作反馈', 'CASE', '影响范围'],
  ['2024/12/2', '周一', '广发', 'ED202013031770', '莲湾医院安全建设', '黄瑞松', '徐子涵(Mangmang)', 'NDR POC 部署', '已完成', '现场正常', '无'],
  ['2024/12/2', '周一', '广发', 'ED202013031770', '莲湾医院安全建设', '黄瑞松', '徐子涵(Mangmang)', 'NDR POC 部署', '', '', ''],
  ['2024/12/3', '周二', '广发', 'ED202013031770', '莲湾医院安全建设', '黄瑞松', '李工', '防火墙策略调整', '', '', ''],
  ['', '', '', '', '', '', '', '没有日期的行', '', '', '']
];
const B64 = makeXlsx([
  { name: '项目信息', rows: [['项目名称', '项目编号'], ['别的表', 'X001']] },
  { name: '工作安排', rows: PLAN_ROWS }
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

    await ev(`(() => {
      state.view = 'calendar';
      DATA.people = [
        { id: 'u1', name: '徐子涵', type: 'internal', status: 'active', color: '#3b63e8' },
        { id: 'u2', name: '黄瑞松', type: 'internal', status: 'active', color: '#169c63' }
      ];
      render();
    })()`);

    const r1 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const f = new File([u8], '工作安排记录.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      await onPlanXlsxChosen(f);
      return {
        modal: !!document.getElementById('modal'),
        sheet: document.getElementById('plimpSheet') && document.getElementById('plimpSheet').value,
        mapping: JSON.parse(JSON.stringify(plimpState.mapping)),
        rows: document.querySelectorAll('#plimpPreview tbody tr').length,
        stat: (document.getElementById('plimpStat') || {}).textContent || ''
      };
    })()`);
    check(r1 && r1.modal, '上传后弹出表头映射窗口');
    check(r1 && r1.sheet === '1', '激活表是「项目信息」，但默认选中带数据的「工作安排」表');
    check(r1 && r1.mapping.date === 0 && r1.mapping.code === 3 && r1.mapping.project === 4 &&
      r1.mapping.staff === 6 && r1.mapping.title === 7 && r1.mapping.feedback === 8,
      '截图式中文表头自动映射（日期 / 编号 / 项目 / 实施人员 / 工作内容 / 反馈）');
    check(r1 && r1.rows === 4, '预览渲染出 4 条非空数据行');
    check(r1 && /将新增 2 条安排/.test(r1.stat) && /跳过重复 1 条/.test(r1.stat) &&
      /新建项目档案 1 个/.test(r1.stat) && /日期或内容无效 1 条/.test(r1.stat),
      '统计：新增 2 / 重复 1 / 新建项目 1 / 无效 1');

    const r2 = await ev(`(() => {
      plimpState.createMissing = false;
      refreshPlanImport(false);
      const noCreate = (document.getElementById('plimpStat') || {}).textContent || '';
      plimpState.createMissing = true;
      refreshPlanImport(false);
      return { noCreate };
    })()`);
    check(r2 && !/新建项目档案/.test(r2.noCreate), '切到「留空」后统计不再新建项目');

    const r3 = await ev(`(async () => {
      const beforePlans = DATA.plans.length, beforeProjects = DATA.projects.length;
      confirmPlanImport();
      await new Promise(r => setTimeout(r, 400));
      return {
        beforePlans, beforeProjects,
        plans: DATA.plans.length, projects: DATA.projects.length,
        added: DATA.plans.slice(beforePlans).map(p => ({ id: p.id, date: p.date, title: p.title,
          status: p.status, feedback: p.feedback.note, projectId: p.projectId, staffIds: p.staffIds })),
        newProj: DATA.projects.slice(beforeProjects).map(p => ({ id: p.id, name: p.name, code: p.code })),
        closed: document.getElementById('modalLayer').hidden === true && !document.getElementById('modal').innerHTML
      };
    })()`);
    check(r3 && r3.plans === r3.beforePlans + 2 && r3.projects === r3.beforeProjects + 1,
      '确认后新增 2 条安排 + 1 个项目档案');
    const a1 = r3 && r3.added[0], a2 = r3 && r3.added[1];
    check(!!a1 && a1.date === '2024-12-02' && a1.title === 'NDR POC 部署' && a1.status === 'done' &&
      a1.feedback === '已完成', '第一条日期 / 内容 / 状态 / 工作反馈正确');
    check(!!a2 && a2.date === '2024-12-03' && a2.status === 'todo', '第二条无反馈按未开始导入');
    check(!!a1 && !!a2 && !!a1.id && a1.id !== a2.id, '导入安排获得唯一 id');
    check(!!a1 && r3.newProj.length === 1 && a1.projectId === r3.newProj[0].id && a1.projectId !== '',
      '两条安排关联到同一个新建项目');
    check(!!a1 && a1.staffIds.length === 1 && a1.staffIds[0] === 'u1', '实施人员按姓名关联到人员档案');
    check(r3 && r3.closed, '导入后弹窗关闭');

    let persisted = false;
    await waitFor(async () => {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/api/db');
        if (r.ok && (await r.arrayBuffer()).byteLength > 100) { persisted = true; return true; }
        return false;
      } catch (e) { return false; }
    }, '数据写回服务端');
    check(persisted, '数据已写回服务端数据库');

    /* 再导一次同样的文件：两条都应被识别为重复 */
    const r4 = await ev(`(async () => {
      const bin = atob(${JSON.stringify(B64)});
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const f = new File([u8], '工作安排记录.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      await onPlanXlsxChosen(f);
      const stat = (document.getElementById('plimpStat') || {}).textContent || '';
      return { stat, disabled: document.getElementById('plimpConfirm').disabled };
    })()`);
    check(r4 && /将新增 0 条安排/.test(r4.stat) && /跳过重复 3 条/.test(r4.stat),
      '再次导入同文件：3 条有效数据全部识别为重复');
    check(r4 && r4.disabled, '没有新数据时确认按钮禁用');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n工作安排导入端到端：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
