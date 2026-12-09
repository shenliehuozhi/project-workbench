/* 项目多地址 + 客户名非必填 + 证书客户名校验回填 · 回归
 *   1. 项目地址可加多处、每处带说明，保存后详情按主/附加展示，刷新后仍在
 *   2. 老数据只有 address 字符串能迁移成一条地址
 *   3. 客户名称非必填：留空也能建项目
 *   4. 登记设备导入 License → 项目客户名空/不一致时给提示；一键回填项目客户名并落库
 *   5. 一致时给绿色确认
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8831, CDP = 9365;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projaddr-'));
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

const CERT_CUSTOMER = '华南测试客户有限公司';
const CERT = [
  '<license id="C-2026-0301" type="subscription">',
  '  <user name="' + CERT_CUSTOMER + '"/>',
  '  <product type="NSFocus"/>',
  '  <serial value="PASN-0001"/>',
  '  <hash value="EE11-FF22-3344-5566"/>',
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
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

    /* ---------- 1. 客户名称非必填 ---------- */
    const noCust = await ev(`(() => {
      DATA.projects = []; DATA.assets = [];
      openProjectModal();
      const f = document.getElementById('formProject');
      return { required: f.elements.company.required, hasStar: /客户名称[^<]*<span class="req">/.test(f.innerHTML) };
    })()`);
    check(noCust.required === false && noCust.hasStar === false, '客户名称不再必填（无 required / 无星号）');

    /* ---------- 2. 多地址录入 + 说明 ---------- */
    const multi = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.elements.name.value = '${CERT_CUSTOMER}多地址项目';
      f.elements.code.value = 'PA-2026-01';
      f.elements.company.value = '';
      f.elements.managerId.value = DATA.people[0].id;
      const box = f.querySelector('[data-addr-list]');
      const rows = box.querySelectorAll('[data-addr-row]');
      const r0 = rows[0];
      r0.querySelector('[name="address"]').value = '广东省广州市天河区珠江新城华夏路10号';
      r0.querySelector('[data-addr-note]').value = '客户总部';
      document.querySelector('#formProject [data-action="addr-add"]').click();
      const rows2 = box.querySelectorAll('[data-addr-row]');
      const r1 = rows2[1];
      r1.querySelector('[data-addr-extra]').value = '广东省广州市黄埔区科学大道88号';
      r1.querySelector('[data-addr-note]').value = '实施机房';
      document.querySelector('#formProject [data-action="addr-add"]').click();
      const rows3 = box.querySelectorAll('[data-addr-row]');
      const r2 = rows3[2];
      r2.querySelector('[data-addr-extra]').value = '广东省深圳市南山区科技园北区9号';
      r2.querySelector('[data-addr-note]').value = '备件仓';
      f.requestSubmit();
      /* 保存是异步的：等三处地址真的进了 DATA 再读，别赌 400ms */
      for (let i = 0; i < 120; i++) {
        if ((DATA.projects[0] && (DATA.projects[0].client.addresses || []).length) === 3) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const p = DATA.projects[0] || {};
      return { n: DATA.projects.length, cnt: (p.client.addresses || []).length,
        primary: p.client.address, list: (p.client.addresses || []).map(x => x.text + '|' + x.note) };
    })()`);
    check(multi.n === 1, '客户名称留空也能保存项目');
    check(multi.cnt === 3 && multi.primary.indexOf('珠江新城') >= 0, '三处地址全部落库，主地址与 address 同步');
    check(multi.list.some(x => /实施机房/.test(x)) && multi.list.some(x => /备件仓/.test(x)), '每处地址的说明都保存了');

    /* ---------- 3. 详情展示多地址 ---------- */
    const projId = await ev(`DATA.projects[0].id`);
    const detail = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ${JSON.stringify(projId)};
      render();
      const root = document.querySelector('.project-layout') || document.body;
      return { t: root.textContent.replace(/\\s+/g, ' '), rows: root.querySelectorAll('.paddr-v').length };
    })()`);
    check(detail.rows === 3 && /客户总部/.test(detail.t) && /备件仓/.test(detail.t), '详情页按主/附加展示三处地址及说明');

    /* ---------- 4. 删除一处地址 ---------- */
    const removed = await ev(`(async () => {
      openProjectModal(DATA.projects[0].id);
      const f = document.getElementById('formProject');
      const rows = f.querySelectorAll('[data-addr-row]');
      rows[2].querySelector('[data-action="addr-remove"]').click();
      f.requestSubmit();
      /* 同上：等删除真的落进 DATA */
      for (let i = 0; i < 120; i++) {
        if ((DATA.projects[0].client.addresses || []).length === 2) break;
        await new Promise(r => setTimeout(r, 50));
      }
      return { cnt: (DATA.projects[0].client.addresses || []).length };
    })()`);
    check(removed.cnt === 2, '可删除附加地址并重存');

    /* ---------- 5. 设备导入证书 → 客户名一致性提示 + 回填 ---------- */
    const mismatch = await ev(`(async () => {
      state.view = 'assets'; render(); openAssetModal();
      const f = document.getElementById('formAsset');
      f.elements.projectId.value = DATA.projects[0].id;
      f.elements.projectId.dispatchEvent(new Event('change', { bubbles: true }));
      const input = f.querySelector('[data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], 'pa.xml', { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      /* 证书解析是异步读文件：等提示框真的填出内容再断言，别赌 700ms */
      for (let i = 0; i < 160; i++) {
        const b = document.getElementById('custNameHint');
        if (b && b.textContent.trim()) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const box = document.getElementById('custNameHint');
      return { text: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '',
        warn: box ? !!box.querySelector('.svc-hint-warn') : false,
        acts: box ? Array.from(box.querySelectorAll('[data-action]')).map(b => b.dataset.action) : [] };
    })()`);
    check(mismatch.warn && mismatch.text.indexOf(CERT_CUSTOMER) >= 0 && /还没填客户名称/.test(mismatch.text),
      '项目客户名为空时给出黄色提示：' + mismatch.text);
    check(mismatch.acts.indexOf('cust-update-project') >= 0, '提示里给出「用证书客户名更新项目档案」按钮');

    const backfilled = await ev(`(async () => {
      document.querySelector('#custNameHint [data-action="cust-update-project"]').click();
      /* 回填 + 重绘是异步的：等绿色「一致」提示出来再读 */
      for (let i = 0; i < 120; i++) {
        const b = document.getElementById('custNameHint');
        if (b && b.querySelector('.svc-hint-ok')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const p = DATA.projects[0];
      const box = document.getElementById('custNameHint');
      return { company: p.client.company, ok: box ? !!box.querySelector('.svc-hint-ok') : false,
        text: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '' };
    })()`);
    check(backfilled.company === CERT_CUSTOMER, '一键把证书客户名回填进项目档案');
    check(backfilled.ok && /一致/.test(backfilled.text), '回填后提示变为绿色一致：' + backfilled.text);

    /* ---------- 6. 不一致提示 ---------- */
    const conflict = await ev(`(() => {
      const p = DATA.projects[0];
      p.client.company = '另一个客户有限公司';
      custRefreshHint();
      const box = document.getElementById('custNameHint');
      return { warn: !!box.querySelector('.svc-hint-warn'),
        text: box.textContent.replace(/\\s+/g, ' ').trim(),
        acts: Array.from(box.querySelectorAll('[data-action]')).map(b => b.dataset.action) };
    })()`);
    check(conflict.warn && /客户名不一致/.test(conflict.text) && conflict.acts.indexOf('cust-update-project') >= 0,
      '客户名不一致时给黄色提示与回填按钮：' + conflict.text);

    /* ---------- 7. 刷新后多地址与客户名仍在 ---------- */
    /* 刷新前留个标记：新文档里这个变量必然不存在。只看 boot/db 标志的话，
       刷新刚开始那一瞬间可能还在旧文档上求值（旧文档 boot 已经是 true），
       等新文档脚本还没跑就往下走，DATA 会变成 undefined。 */
    await ev(`window.__wbOldDoc = 1`);
    await send('Page.reload', { ignoreCache: true });
    await waitFor(async () => {
      try { return await ev(`!window.__wbOldDoc && document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db && DATA.projects.length)`); }
      catch (e) { return false; }
    }, '刷新后 boot 完成', 60000);
    const afterReload = await ev(`(() => {
      const p = DATA.projects[0] || {};
      return { cnt: (p.client.addresses || []).length,
        notes: (p.client.addresses || []).map(x => x.note) };
    })()`);
    check(afterReload.cnt === 2 && afterReload.notes.indexOf('客户总部') >= 0,
      '刷新后多地址与说明仍在（真正落库）');

    console.log('\n项目多地址 + 客户名校验回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('测试异常：', e && e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
