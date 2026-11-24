/* 项目维保服务期 ↔ 设备维保期 · 回归
 *   1. 项目档案可设维保服务开始 / 到期，保存到档案并在详情展示
 *   2. 项目设了服务期 → 登记设备选项目后自动带入；不一致时明确提示
 *   3. 证书带来的维保期 → 一键更新项目档案；刷新后仍在
 *   4. 实施阶段在编辑已有设备时也可直接选，改动留履历
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8817, CDP = 9351;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-svcrange-'));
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

const CUSTOMER = '华南测试客户有限公司';
const CERT = [
  '<license id="C-2026-0201" type="subscription">',
  '  <user name="' + CUSTOMER + '"/>',
  '  <product type="NSFocus"/>',
  '  <serial value="SVCSN-0001"/>',
  '  <hash value="AA11-BB22-CC33-DD44"/>',
  '  <expiration begin="20260301" end="20290301"/>',
  '  <product_detail><type value="UTS-NDR"/></product_detail>',
  '</license>'
].join('\n');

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

    /* ---------------- 项目档案上的维保服务期字段 ---------------- */
    const form = await ev(`(() => {
      DATA.projects = []; DATA.assets = [];
      openProjectModal();
      const f = document.getElementById('formProject');
      return { has: !!(f && f.elements.serviceStart && f.elements.serviceEnd),
        start: f ? f.elements.serviceStart.value : '', end: f ? f.elements.serviceEnd.value : '' };
    })()`);
    check(form.has, '项目表单有「维保服务开始 / 维保服务到期」两个日期字段');
    check(form.start === '' && form.end === '', '新项目默认不预填维保服务期');

    const savedProj = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.elements.name.value = '${CUSTOMER}安全建设';
      f.elements.code.value = 'SV-2026-01';
      f.elements.company.value = '${CUSTOMER}';
      f.elements.managerId.value = DATA.people[0].id;
      f.elements.serviceStart.value = '2026-01-01';
      f.elements.serviceEnd.value = '2028-12-31';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      const p = DATA.projects[0] || {};
      return { start: p.serviceStart, end: p.serviceEnd, id: p.id, n: DATA.projects.length };
    })()`);
    check(savedProj.start === '2026-01-01' && savedProj.end === '2028-12-31',
      '维保服务期随项目一起落库：' + savedProj.start + ' → ' + savedProj.end);

    const detail = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ${JSON.stringify(savedProj.id)};
      render();
      return (document.querySelector('.project-layout') || document.body).textContent.replace(/\\s+/g, ' ');
    })()`);
    check(/维保服务期/.test(detail) && /2026-01-01 → 2028-12-31/.test(detail), '项目档案详情展示维保服务期：');

    /* ---------------- 选项目 → 自动带入设备 ---------------- */
    /* 新建资产表单按规范不预选项目（见 e2e-project-preselect），所以这里模拟真人：
       打开登记弹窗 → 在「关联项目」里选这个项目 → 服务期应当自动带进两个日期 */
    const autoFill = await ev(`(() => {
      state.view = 'assets'; state.selectedProjectId = ${JSON.stringify(savedProj.id)};
      render(); openAssetModal();
      const f = document.getElementById('formAsset');
      const sel = f.elements.projectId;
      sel.value = ${JSON.stringify(savedProj.id)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return { start: f.elements.warrantyStart.value, end: f.elements.warrantyEnd.value,
        project: sel.value,
        hint: (document.getElementById('svcRangeHint') || {}).textContent || '' };
    })()`);
    check(autoFill.project === savedProj.id, '登记设备时能选中项目：' + autoFill.project);
    check(autoFill.start === '2026-01-01' && autoFill.end === '2028-12-31',
      '登记设备选项目后自动带入项目服务期：' + autoFill.start + ' → ' + autoFill.end);
    check(/维保服务期一致/.test(autoFill.hint), '一致时给出绿色确认提示：' + autoFill.hint.replace(/\s+/g, ' ').trim());

    /* ---------------- 证书维保期不同 → 提示不一致 ---------------- */
    const uploaded = await ev(`(async () => {
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], 'svc.xml', { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const f = document.getElementById('formAsset');
      const box = document.getElementById('svcRangeHint');
      return { start: f.elements.warrantyStart.value, end: f.elements.warrantyEnd.value,
        hint: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '',
        warn: box ? !!box.querySelector('.svc-hint-warn') : false,
        actions: box ? Array.from(box.querySelectorAll('[data-action]')).map(b => b.dataset.action) : [] };
    })()`);
    check(uploaded.start === '2026-03-01' && uploaded.end === '2029-03-01',
      '证书维保期覆盖「项目先带入」的日期：' + uploaded.start + ' → ' + uploaded.end);
    check(uploaded.warn && /维保期不一致/.test(uploaded.hint), '证书与项目服务期不一致时明确提示：' + uploaded.hint);
    check(uploaded.actions.indexOf('svc-update-project') >= 0 && uploaded.actions.indexOf('svc-apply-project') >= 0,
      '提示里给出「覆盖设备 / 更新项目」两个按钮');

    /* ---------------- 一键把证书维保期写回项目 ---------------- */
    const synced = await ev(`(async () => {
      document.querySelector('#svcRangeHint [data-action="svc-update-project"]').click();
      /* 写回项目是异步保存 + 重绘：等「一致」那版提示出来，别赌 350ms */
      for (let i = 0; i < 100; i++) {
        if (document.querySelector('#svcRangeHint .svc-hint-ok')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const p = DATA.projects[0];
      const box = document.getElementById('svcRangeHint');
      return { start: p.serviceStart, end: p.serviceEnd,
        hint: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '', ok: box ? !!box.querySelector('.svc-hint-ok') : false };
    })()`);
    check(synced.start === '2026-03-01' && synced.end === '2029-03-01',
      '点一下就把证书维保期同步进项目档案：' + synced.start + ' → ' + synced.end);
    check(synced.ok && /维保服务期一致/.test(synced.hint), '同步后提示变为一致');

    /* ---------------- 保存设备后刷新，项目范围仍在 ---------------- */
    const savedAsset = await ev(`(async () => {
      const f = document.getElementById('formAsset');
      f.elements.sn.value = 'SVCSN-0001';
      f.querySelector('button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 500));
      return { n: DATA.assets.length, stage: (DATA.assets[0] || {}).stage, open: !!document.getElementById('formAsset') };
    })()`);
    check(savedAsset.n === 1, '设备保存成功：');

    await send('Page.reload', { ignoreCache: true });
    await waitFor(async () => {
      try { return await ev(`!!(document.body && document.body.dataset.boot && document.body.dataset.db && DATA.projects.length)`); }
      catch (e) { return false; }
    }, '刷新后 boot 完成', 60000);
    const afterReload = await ev(`(() => {
      const p = DATA.projects[0] || {};
      return { start: p.serviceStart, end: p.serviceEnd, assets: DATA.assets.length };
    })()`);
    check(afterReload.start === '2026-03-01' && afterReload.end === '2029-03-01',
      '刷新后项目维保服务期仍在（已真正落库）');
    check(afterReload.assets === 1, '刷新后设备也在');

    /* ---------------- 编辑设备时实施阶段可选、留履历 ---------------- */
    const editStage = await ev(`(async () => {
      openAssetModal(DATA.assets[0].id);
      const f = document.getElementById('formAsset');
      const sel = f.elements.stage;
      const disabled = sel.disabled;
      const before = sel.value;
      sel.value = 'installing';
      f.querySelector('button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 450));
      const a = DATA.assets[0];
      return { disabled, before, after: a.stage, logs: (a.stageLog || []).length,
        note: ((a.stageLog || []).slice(-1)[0] || {}).note };
    })()`);
    check(editStage.disabled === false, '编辑设备时「实施阶段」可直接选择，不再禁用');
    check(editStage.after === 'installing', '编辑时改阶段生效：' + editStage.after);
    check(editStage.logs >= 1 && /编辑时调整/.test(editStage.note || ''), '改阶段留下「编辑时调整」履历');

    /* ---------------- 项目覆盖设备按钮 ---------------- */
    const apply = await ev(`(async () => {
      const p = DATA.projects[0];
      p.serviceStart = '2024-01-01'; p.serviceEnd = '2025-12-31';
      state.view = 'assets'; render(); openAssetModal(DATA.assets[0].id);
      const f = document.getElementById('formAsset');
      const box = document.getElementById('svcRangeHint');
      if (!box || !box.querySelector('[data-action="svc-apply-project"]')) return { skip: true, hint: box?box.textContent:'' , start:f.elements.warrantyStart.value, end:f.elements.warrantyEnd.value };
      box.querySelector('[data-action="svc-apply-project"]').click();
      await new Promise(r => setTimeout(r, 100));
      return { start: f.elements.warrantyStart.value, end: f.elements.warrantyEnd.value };
    })()`);
    check(!apply.skip && apply.start === '2024-01-01' && apply.end === '2025-12-31',
      '点「用项目服务期覆盖设备」后两个日期按项目填入：' + JSON.stringify(apply));

    console.log('\n项目维保服务期回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('测试异常：', e && e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
