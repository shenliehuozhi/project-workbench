/* 设备详情「关联账号」就地新建 · 回归
   ① 面板头有「新建账号」入口，设备 / 项目自动带入 ② 表单叠在抽屉上，取消回到抽屉
   ③ 保存后回到抽屉，账号面板就地刷新成 1 条，账号确实挂在这台设备上
   临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8896, CDP = 9396;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetacct-'));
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
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广东顺德农商行 · ADS 采购', code: 'ADS-2026',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广东顺德农村商业银行股份有限公司' } }],
        people: [], plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      DATA.assets.push({ id: 'a1', projectId: 'p1', sn: 'SN-A1', category: 'NIDPS', model: 'ICEYE',
        ip: '10.1.2.3', status: 'online', stage: 'warranty', quantity: 1, note: '' });
      DATA.assets = finalizeData(normalize(DATA)).assets;
      state.view = 'assets'; state.selectedProjectId = 'p1';
      render();
      return true;
    })()`);
    await settle();

    /* ① 打开设备详情：关联账号面板带头部入口 */
    const t1 = await ev(`(() => {
      openAssetDetail('a1');
      const panel = document.getElementById('assetAccPanel');
      const btn = panel && panel.querySelector('[data-action="new-account"]');
      return {
        hasPanel: !!panel,
        count: panel ? panel.querySelector('.ref-head b').textContent : '',
        empty: panel ? (panel.querySelector('.ref-empty') || {}).textContent : '',
        btnLabel: btn ? btn.textContent.trim() : '',
        btnAsset: btn ? btn.dataset.asset : '',
        btnProject: btn ? btn.dataset.project : ''
      };
    })()`);
    await settle();
    check(t1.hasPanel, '设备详情有关联账号面板');
    check(t1.count === '0', '初始计数为 0：' + t1.count);
    check(/没有账号跑在这台设备上/.test(t1.empty || ''), '空态文案保留：' + t1.empty);
    check(/新建账号/.test(t1.btnLabel), '面板头有「新建账号」入口：' + t1.btnLabel);
    check(t1.btnAsset === 'a1' && t1.btnProject === 'p1', '入口带出设备与项目：' + t1.btnAsset + ' / ' + t1.btnProject);

    /* ② 点新建：表单叠在抽屉上，设备 / 项目 / 平台 / 地址自动带入 */
    const t2 = await ev(`(() => {
      document.querySelector('#assetAccPanel [data-action="new-account"]').click();
      const f = document.getElementById('formAccount');
      return {
        form: !!f,
        stacked: document.querySelectorAll('#modal > *').length,
        detailAlive: !!document.querySelector('#modal .ref-panel'),
        asset: f ? f.elements.assetId.value : '',
        project: f ? f.elements.projectId.value : '',
        platform: f ? f.elements.platform.value : '',
        url: f ? f.elements.url.value : '',
        returnAsset: f ? (f.dataset.returnAsset || '') : ''
      };
    })()`);
    await settle();
    check(t2.form, '弹出账号表单');
    check(t2.asset === 'a1', '关联设备自动带入：' + t2.asset);
    check(t2.project === 'p1', '关联项目自动带入：' + t2.project);
    check(t2.platform === 'NIDPS', '平台取设备类别：' + t2.platform);
    check(/10\.1\.2\.3/.test(t2.url), '登录地址按设备 IP 带出：' + t2.url);
    check(t2.returnAsset === 'a1', '表单记住回哪台设备：' + t2.returnAsset);

    /* ③ 取消：回到抽屉，账号仍为 0 */
    const t3 = await ev(`(() => {
      document.querySelector('#modal [data-action="close-modal"]').click();
      const panel = document.getElementById('assetAccPanel');
      return { backToDetail: !!panel, count: panel ? panel.querySelector('.ref-head b').textContent : '',
        accounts: DATA.accounts.length };
    })()`);
    await settle();
    check(t3.backToDetail, '取消后回到设备抽屉');
    check(t3.count === '0' && t3.accounts === 0, '取消没有写库：' + t3.count + ' / ' + t3.accounts);

    /* ④ 再点新建并保存：回到抽屉，面板就地变成 1 条 */
    const t4 = await ev(`(async () => {
      document.querySelector('#assetAccPanel [data-action="new-account"]').click();
      const f = document.getElementById('formAccount');
      f.elements.username.value = 'admin';
      f.elements.credential.value = 'P@ss-2026';
      f.elements.role.value = '超级管理员';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 600));
      const panel = document.getElementById('assetAccPanel');
      const acc = DATA.accounts[0] || {};
      return {
        backToDetail: !!panel,
        count: panel ? panel.querySelector('.ref-head b').textContent : '',
        rows: panel ? panel.querySelectorAll('.ref-row').length : 0,
        rowText: panel ? (panel.querySelector('.ref-row') || {}).textContent.trim() : '',
        asset: acc.assetId, project: acc.projectId, user: acc.username, platform: acc.platform,
        formGone: !document.getElementById('formAccount'),
        credText: panel ? (panel.querySelector('.ref-cred') || {}).textContent : '',
        hasToggle: panel ? !!panel.querySelector('[data-action="toggle-credential"]') : false,
        hasCopyBtn: panel ? !!panel.querySelector('[data-action="copy-account-cred"]') : false
      };
    })()`);
    await settle();
    check(t4.backToDetail && t4.formGone, '保存后回到抽屉，表单已关');
    check(t4.count === '1' && t4.rows === 1, '账号面板就地刷新为 1 条：' + t4.count + ' / ' + t4.rows);
    check(/admin/.test(t4.rowText || ''), '列表里能看到新账号：' + t4.rowText);
    check(t4.asset === 'a1' && t4.project === 'p1', '账号已挂到设备与项目：' + t4.asset + ' / ' + t4.project);
    check(t4.user === 'admin' && t4.platform === 'NIDPS', '账号字段落库正确：' + t4.platform + ' ' + t4.user);
    check(t4.credText === 'P@ss-2026', '面板这一行直接把密码摆出来：' + t4.credText);
    check(!t4.hasToggle, '不用再点「显示」才看得到密码');
    check(t4.hasCopyBtn, '行尾留了一键复制账号 / 密码');

    /* ⑤ 从列表页（没有抽屉）点新建：不叠层，照旧整窗打开表单 */
    const t5 = await ev(`(() => {
      closeModal({ hard: true });
      openAccountModal(null, 'p1', 'a1');
      return { form: !!document.getElementById('formAccount'),
        returnAsset: (document.getElementById('formAccount') || { dataset: {} }).dataset.returnAsset || '' };
    })()`);
    await settle();
    check(t5.form && t5.returnAsset === '', '直接打开表单时不带返回目标（不会误关抽屉）');

    /* ⑥ 凭据加密且本次会话锁着：没有明文可给，那一格退回「已加密」标签 */
    const t6 = await ev(`(() => {
      closeModal({ hard: true });
      DATA.credVault = { enabled: true, salt: 'x', iter: 1 };
      cred.unlocked = false; cred.key = null; cred.plain = {};
      DATA.accounts[0].credEnc = 1; DATA.accounts[0].credential = 'enc:v1:fake';
      state.view = 'assets'; state.selectedProjectId = 'p1'; render();
      openAssetDetail('a1');
      const panel = document.getElementById('assetAccPanel');
      return {
        text: panel ? panel.querySelector('.ref-row').textContent.trim() : '',
        hasCred: panel ? !!panel.querySelector('.ref-cred') : false,
        hasLockTag: panel ? !!panel.querySelector('.tag-orange') : false
      };
    })()`);
    await settle();
    check(t6.hasLockTag && !t6.hasCred, '加密锁定时不给明文，改为「已加密」标签：' + t6.text);

    console.log('\n' + (fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR ' + (e && e.message || e));
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
