/* 证书导入 → 产品类别 / 关联项目 / 实施阶段 · 回归
 * 三件事：
 *   1. <product type> 优先当「产品类别」（ICEYE 统一记 NIDPS），没有才退回产品系列串
 *   2. 证书客户对应多个项目时，下拉按客户过滤 + 要求再选；只有一个时直接选中
 *   3. 登记设备时「实施阶段」默认不选，选了就按所选阶段建档
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8813, CDP = 9347;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-licproj-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const CUSTOMER = '广州期货交易所股份有限公司';
const CERT = [
  '<license id="C-2026-0101" type="subscription">',
  '  <user name="' + CUSTOMER + '"/>',
  '  <product type="NSFocus"/>',
  '  <serial value="GZQH-SN-0001"/>',
  '  <hash value="7F2A-9C04-BB81-3D6F"/>',
  '  <expiration begin="20260101" end="20270101"/>',
  '  <product_detail><type value="UTS-NDR"/></product_detail>',
  '</license>'
].join('\n');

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

    /* ---------------- 两个项目挂在同一个客户名下 ---------------- */
    const seeded = await ev(`(() => {
      const base = JSON.parse(JSON.stringify(DATA.projects[0]));
      const mk = (id, name, code) => {
        const p = JSON.parse(JSON.stringify(base));
        p.id = id; p.name = name; p.code = code; p.createdAt = Date.now();
        p.client = Object.assign({}, p.client, { company: '${CUSTOMER}' });
        return p;
      };
      DATA.projects = [mk('pc-1', '广州期货一期安全建设', 'GZQH-1'), mk('pc-2', '广州期货二期安全建设', 'GZQH-2')];
      DATA.assets = [];
      state.view = 'assets';
      state.selectedProjectId = 'pc-1';
      render();
      openAssetModal();
      return { n: DATA.projects.length };
    })()`);
    check(seeded.n === 2, '准备两个同客户的项目');

    /* 阶段默认不选 */
    const beforeUpload = await ev(`(() => {
      const f = document.getElementById('formAsset');
      const sel = f.elements.stage;
      return { has: !!sel, value: sel ? sel.value : 'missing',
        labels: sel ? Array.from(sel.options).map(o => o.textContent.trim()) : [],
        project: f.elements.projectId.value,
        opts: Array.from(f.elements.projectId.options).map(o => o.textContent.trim()) };
    })()`);
    check(beforeUpload.has, '「实施阶段」是一个可选项，不再是只读标签');
    check(beforeUpload.value === '', '登记设备时实施阶段默认不选（' + beforeUpload.value + '）');
    check(beforeUpload.labels.length === 7 && /待到货/.test(beforeUpload.labels[1]) && /已停用/.test(beforeUpload.labels[6]),
      '阶段选项按活动顺序排列：' + beforeUpload.labels.slice(1).join(' → '));

    /* ---------------- 上传证书 ---------------- */
    const uploaded = await ev(`(async () => {
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], 'gzqihuo.xml', { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const f = document.getElementById('formAsset');
      const box = document.getElementById('licCustomerHint');
      return {
        category: f.elements.category.value,
        stage: f.elements.stage.value,
        project: f.elements.projectId.value,
        opts: Array.from(f.elements.projectId.options).map(o => o.textContent.trim()),
        hint: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '',
        chips: Array.from(document.querySelectorAll('#licCustomerHint [data-action="lic-pick-project"]'))
          .map(b => b.textContent.trim()),
        tag: box && box.querySelector('.lic-customer-alert') ? box.querySelector('.lic-customer-alert').className : ''
      };
    })()`);
    check(uploaded.category === 'NSFocus', '产品类别取 <product type>：' + uploaded.category);
    check(uploaded.stage === '', '导入证书不会替人预选实施阶段');
    check(uploaded.opts.length === 3 && uploaded.opts[0].indexOf('该客户 2 个') >= 0,
      '项目下拉按客户过滤：只剩这家的 2 个项目 + 1 个空项');
    check(uploaded.project === '', '同一客户多个项目时不替人选中任何一个');
    check(/有 2 个项目，请选一个/.test(uploaded.hint), '提示「这家客户有 2 个项目，请选一个」');
    check(uploaded.chips.length === 2 && uploaded.chips.some(c => /一期/.test(c)) && uploaded.chips.some(c => /二期/.test(c)),
      '候选项目直接摆成按钮：' + uploaded.chips.join(' | '));
    check(/is-pick/.test(uploaded.tag), '多项目提示用的是「请选择」样式，不是「没建档」警告');

    /* ---------------- 点候选项目 ---------------- */
    const picked = await ev(`(async () => {
      Array.from(document.querySelectorAll('#licCustomerHint [data-action="lic-pick-project"]')).find(b => /一期/.test(b.textContent)).click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formAsset');
      return { project: f.elements.projectId.value,
        touched: f.elements.projectId.dataset.touched,
        hint: document.getElementById('licCustomerHint').textContent.replace(/\\s+/g, ' ').trim() };
    })()`);
    check(picked.project === 'pc-1', '点候选就把项目选中：' + picked.project);
    check(picked.touched === '1', '点过之后标记为人工选择，补传证书不再改它');
    check(/已选中项目「广州期货一期安全建设」/.test(picked.hint), '确认文案写明选中的是哪个项目');

    /* ---------------- 选定阶段后保存 ---------------- */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formAsset');
      f.elements.sn.value = 'GZQH-SN-0001';
      f.elements.stage.value = 'installing';
      f.querySelector('button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 500));
      const a = DATA.assets[DATA.assets.length - 1] || {};
      return { n: DATA.assets.length, sn: a.sn, stage: a.stage, project: a.projectId,
        log: (a.stageLog || []).length, note: (a.stageLog || [])[0] ? a.stageLog[0].note : '',
        category: a.category, closed: document.getElementById('modalLayer').hidden };
    })()`);
    check(saved.n === 1 && saved.closed, '设备保存成功');
    check(saved.stage === 'installing', '按所选阶段建档：' + saved.stage);
    check(saved.log === 1 && /登记时直接指定/.test(saved.note), '阶段变更留一条履历');
    check(saved.project === 'pc-1', '设备挂到用户选的项目上');
    check(saved.category === 'NSFocus', '产品类别随设备一起落库：' + saved.category);

    /* ---------------- 只有 1 个项目时直接选中 ---------------- */
    const single = await ev(`(async () => {
      DATA.projects[1].client.company = '另一家客户有限公司';
      state.selectedProjectId = '';
      render();
      openAssetModal();
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], 'gzqihuo2.xml', { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const f = document.getElementById('formAsset');
      return { project: f.elements.projectId.value,
        opts: Array.from(f.elements.projectId.options).map(o => o.textContent.trim()),
        hint: document.getElementById('licCustomerHint').textContent.replace(/\\s+/g, ' ').trim() };
    })()`);
    check(single.project === 'pc-1', '客户只有一个项目时自动选中：' + single.project);
    check(/已选中项目「广州期货一期安全建设」/.test(single.hint), '自动选中时给出确认文案');
    check(single.opts.every(o => o.indexOf('二期') < 0), '自动命中时不把别的客户项目混进来');

    /* ---------------- 设备详情：多项目不等于没建档 ---------------- */
    const detail = await ev(`(() => {
      DATA.projects[1].client.company = '${CUSTOMER}';
      const a = { id: 'ax1', projectId: '',
        licenses: [{ id: 'l1', name: 'a.xml', beginAt: '2026-01-01', expireAt: '2027-01-01',
          parsed: { customer: '${CUSTOMER}', subject: '${CUSTOMER}', beginAt: '2026-01-01', expireAt: '2027-01-01' } }] };
      const html = licCustomerAlertOfAsset(a);
      return { pick: /改选项目/.test(html), warn: /请先创建项目档案/.test(html), n: DATA.projects.length };
    })()`);
    check(detail.pick && !detail.warn, '设备详情里同客户多项目提示「改选项目」，不再误报「先建档」');

    console.log('\n证书导入关联项目回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
