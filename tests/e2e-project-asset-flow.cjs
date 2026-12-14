/* 新建项目 → 接着登记资产：连贯录入
 * 覆盖：
 *   1) 新建项目表单里有「保存后接着登记资产」，默认勾上；编辑已有项目不出现
 *   2) 勾着保存 → 直接打开资产登记，关联项目已选好（不用去资产台账再选）
 *   3) 取消勾选保存 → 不弹资产表单
 *   4) 资产表单「保存并再登记一台」：存完再开一张，项目不变、SN 清空
 *   5) 编辑已有资产时没有「再登记一台」按钮
 *   6) 从「新增安排」跳去建档的老流程不受影响（回安排弹窗，不弹资产）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8857, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projasset-'));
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
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = async (ms = 450) => ev(`new Promise(r => setTimeout(r, ${ms}))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    await ev(`window.__paErr = []; window.addEventListener('error', e => window.__paErr.push(String(e.message || e)));`);

    const seed = await ev(`(() => {
      const me = DATA.people.filter(p => p.type === 'internal')[0].id;
      localStorage.setItem('pwb_me_v1', me);
      DATA.plans = []; DATA.projects = []; DATA.assets = []; DATA.batches = []; DATA.slots = [];
      state.view = 'projects';
      render();
      return { me: me, name: personName(me) };
    })()`);
    check(!!seed.me, '种子就位：经理=' + seed.name);
    await settle();

    /* 1. 新建项目表单：有勾选框且默认勾上；编辑态不出现 */
    const formNew = await ev(`(() => {
      openProjectModal();
      const box = document.querySelector('#formProject [name="afterAsset"]');
      return { has: !!box, checked: box ? box.checked : null,
        label: box ? box.closest('label').textContent.trim() : '' };
    })()`);
    check(formNew.has && formNew.checked, '新建项目默认勾上「保存后接着登记资产」：' + JSON.stringify(formNew));
    check(/接着登记资产/.test(formNew.label), '勾选框文案说明清楚：' + formNew.label);

    await ev(`closeModal({hard:true});`);
    await ev(`(() => { DATA.projects.push({ id: 'pa_p0', name: '已有项目', code: 'PA-000', managerId: DATA.people[0].id,
      color: '#2D7FF9', status: 'doing', createdAt: Date.now(), client: { company: '', contact: '', phone: '', email: '', addresses: [] } }); save(); render(); })()`);
    const formEdit = await ev(`(() => {
      openProjectModal('pa_p0');
      return { has: !!document.querySelector('#formProject [name="afterAsset"]'),
        del: !!document.querySelector('#formProject [data-action="delete-project"]') };
    })()`);
    check(!formEdit.has && formEdit.del, '编辑已有项目：没有这个勾选框，删除按钮还在：' + JSON.stringify(formEdit));
    await ev(`closeModal({hard:true});`);

    /* 2. 勾着保存 → 直接进资产登记，项目已选好 */
    const flow = await ev(`(async () => {
      openProjectModal();
      const f = document.getElementById('formProject');
      f.elements.code.value = 'PA-001';
      f.elements.name.value = '连贯录入自测项目';
      f.elements.managerId.value = localStorage.getItem('pwb_me_v1');
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 700));
      const box = document.querySelector('#formAsset');
      const sel = box ? box.querySelector('[name="projectId"]') : null;
      const created = DATA.projects.find(p => p.code === 'PA-001');
      return {
        assetOpen: !!box, projectId: sel ? sel.value : '',
        createdId: created ? created.id : '',
        selText: sel ? (sel.selectedOptions[0] || {}).textContent || '' : '',
        projectOpen: !!document.getElementById('formProject'),
        toast: (document.querySelector('.toast, .tip, .toast-box') || {}).textContent || ''
      };
    })()`);
    check(flow.assetOpen && !flow.projectOpen, '保存新项目后直接打开资产登记（项目表单已关）：' + JSON.stringify(flow));
    check(flow.projectId === flow.createdId && !!flow.createdId, '资产表单里关联项目已自动选中：' + JSON.stringify(flow));
    check(/连贯录入自测项目/.test(flow.selText), '下拉显示的就是刚建的项目：' + flow.selText);

    /* 3. 资产表单一台一台接着录：保存并再登记一台 */
    const again = await ev(`(async () => {
      const f = document.getElementById('formAsset');
      f.elements.sn.value = 'SN-NEXT-001';
      f.elements.model.value = 'USG6000E';
      f.elements.cpu.value = 'Intel Xeon Gold 6330';
      const btn = document.getElementById('assetSaveNext');
      const hasBtn = !!btn;
      btn.click();
      await new Promise(r => setTimeout(r, 800));
      const f2 = document.getElementById('formAsset');
      const sel2 = f2 ? f2.querySelector('[name="projectId"]') : null;
      return {
        hasBtn: hasBtn,
        count: DATA.assets.length,
        saved: (DATA.assets[0] || {}).sn || '',
        savedCpu: (DATA.assets[0] || {}).cpu || '',
        reopened: !!f2,
        projectId: sel2 ? sel2.value : '',
        snNow: f2 && f2.elements.sn ? f2.elements.sn.value : '',
        modelNow: f2 && f2.elements.model ? f2.elements.model.value : '',
        cpuNow: f2 && f2.elements.cpu ? f2.elements.cpu.value : ''
      };
    })()`);
    check(again.hasBtn, '新资产表单有「保存并再登记一台」按钮');
    check(again.count === 1 && again.saved === 'SN-NEXT-001', '第一台已保存：' + JSON.stringify(again));
    check(again.reopened && again.projectId === flow.createdId, '存完自动再开一张，项目保持不变：' + JSON.stringify(again));
    check(again.snNow === '' && again.modelNow === '' && again.cpuNow === '',
      '新一张是干净的：SN / 型号 / CPU 已清空：' + JSON.stringify(again));
    check(again.savedCpu === 'Intel Xeon Gold 6330', 'CPU 信息随设备一起落库：' + again.savedCpu);

    /* 4. 普通「保存设备」不再续开；编辑态没有「再登记一台」 */
    const normal = await ev(`(async () => {
      const f = document.getElementById('formAsset');
      f.elements.sn.value = 'SN-NEXT-002';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 700));
      const closed = !document.getElementById('formAsset');
      openAssetModal(DATA.assets[0].id);
      const editHasNext = !!document.getElementById('assetSaveNext');
      closeModal({ hard: true });
      return { closed: closed, count: DATA.assets.length, editHasNext: editHasNext };
    })()`);
    check(normal.closed && normal.count === 2, '普通保存只存一台、不再续开：' + JSON.stringify(normal));
    check(!normal.editHasNext, '编辑已有资产时没有「再登记一台」：' + JSON.stringify(normal));

    /* 5. 取消勾选 → 只建档案，不弹资产 */
    const skip = await ev(`(async () => {
      openProjectModal();
      const f = document.getElementById('formProject');
      f.elements.code.value = 'PA-002';
      f.elements.managerId.value = localStorage.getItem('pwb_me_v1');
      f.elements.afterAsset.checked = false;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 700));
      return { assetOpen: !!document.getElementById('formAsset'),
        created: !!DATA.projects.find(p => p.code === 'PA-002') };
    })()`);
    check(!skip.assetOpen && skip.created, '取消勾选时只建档案、不开资产表单：' + JSON.stringify(skip));

    /* 6. 从「新增安排」跳去建档：仍回安排弹窗，不该弹资产 */
    const fromPlan = await ev(`(async () => {
      openProjectModalFromPlan(todayKey());
      const f = document.getElementById('formProject');
      f.elements.code.value = 'PA-003';
      f.elements.managerId.value = localStorage.getItem('pwb_me_v1');
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 700));
      return { planOpen: !!document.getElementById('formPlan'),
        assetOpen: !!document.getElementById('formAsset'),
        created: !!DATA.projects.find(p => p.code === 'PA-003') };
    })()`);
    check(fromPlan.planOpen && !fromPlan.assetOpen && fromPlan.created,
      '从安排里建档：回到安排弹窗，不抢流程：' + JSON.stringify(fromPlan));

    const errs = await ev(`window.__paErr`);
    check(!errs.length, '无 JS 异常：' + JSON.stringify(errs));
  } catch (e) {
    fail++;
    console.log('ERROR ' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n新建项目 → 登记资产：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exit(fail ? 1 : 0);
  }
})();
