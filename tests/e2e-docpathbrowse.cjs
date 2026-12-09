/* 项目档案「资料文件夹」支持浏览本机目录、选中自动回填 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8931, CDP = 8938;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-docbrowse-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
const PICK_DIR = path.join(DATA_DIR, '项目资料A');
fs.mkdirSync(PICK_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const base = 'http://127.0.0.1:' + PORT;
    const post = async (url, body) => {
      const r = await fetch(base + url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };

    /* ---------------- 服务端：列盘符 / 列子目录 / 拒绝相对路径 ---------------- */
    const drives = await post('/api/docpath/list', { path: '' });
    check(drives.status === 200 && drives.json.dirs.length > 0, '空路径返回本机盘符列表');
    check(drives.json.dirs.some(d => /^[a-zA-Z]:[\\/]$/.test(d)), '盘符是绝对路径格式：' + JSON.stringify(drives.json.dirs));
    const listed = await post('/api/docpath/list', { path: DATA_DIR });
    check(listed.status === 200 && listed.json.dirs.some(d => d === '项目资料A'),
      '传入目录时只返回子目录：' + JSON.stringify(listed.json.dirs));
    check(listed.json.path === path.resolve(DATA_DIR) && listed.json.parent === path.dirname(path.resolve(DATA_DIR)),
      '返回规范化路径与上级路径：' + listed.json.path);
    const bad = await post('/api/docpath/list', { path: 'relative\\path' });
    check(bad.status === 400 && /绝对路径/.test(bad.json.error || ''), '相对路径被拒绝：' + JSON.stringify(bad.json));

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + base + '/', { method: 'PUT' })).json();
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

    /* ---------------- 界面：从项目表单点浏览 → 进子目录 → 选定回填 ---------------- */
    await ev(`openProjectModal(null); true`);
    await settle();

    /* 根目录的盘符是服务端返回的完整路径，点它必须能进下一层（不能被拼成 \C:\） */
    await ev(`document.querySelector('[data-action="docpath-browse"]').click(); true`);
    await waitFor(async () => {
      try { return await ev(`!!document.querySelector('.doc-browse-dir[data-path]')`); }
      catch (e) { return false; }
    }, '根目录盘符列表出现');
    const roots = await ev(`Array.prototype.map.call(document.querySelectorAll('.doc-browse-dir'), b => b.dataset.path)`);
    const wantDrive = ((process.env.SystemDrive || 'C:').replace(/[\\/]+$/, '') + '\\').toUpperCase();
    const rootDrive = (roots.find(p => String(p).toUpperCase() === wantDrive) || roots.find(p => /^[a-zA-Z]:[\\/]$/.test(p)) || roots[0] || '').toUpperCase();
    check(rootDrive && /^[a-zA-Z]:[\\/]$/.test(rootDrive), '根目录盘符是可直接进入的绝对路径：' + JSON.stringify(roots));
    await ev(`(() => {
      const b = Array.prototype.find.call(document.querySelectorAll('.doc-browse-dir'), x => x.dataset.path.toUpperCase() === ${JSON.stringify(rootDrive)});
      if (b) b.click(); return !!b;
    })()`);
    await waitFor(async () => {
      try { return await ev(`!/正在读取目录/.test((document.querySelector('.doc-browse-list') || {}).textContent || '')`); }
      catch (e) { return false; }
    }, '盘符目录读取完成');
    const rootEntered = await ev(`(() => ({
      path: ((document.getElementById('docBrowsePath') || {}).value || '').toUpperCase(),
      err: (document.querySelector('.doc-browse-err') || {}).textContent || '',
      upEnabled: !!(document.getElementById('docBrowseUp') && !document.getElementById('docBrowseUp').disabled),
      upTitle: (document.getElementById('docBrowseUp') || {}).title || ''
    }))()`);
    check(rootEntered.path === rootDrive && !/不是绝对路径/.test(rootEntered.err),
      '点盘符进入下一层，不再被当成相对路径拒绝：' + JSON.stringify(rootEntered));
    check(rootEntered.upEnabled && /磁盘列表/.test(rootEntered.upTitle),
      '盘符根目录的「上一级」不再灰掉，提示可以回到磁盘列表：' + rootEntered.upTitle);
    await ev(`document.getElementById('docBrowseUp').click(); true`);
    await waitFor(async () => {
      try { return await ev(`/^[a-zA-Z]:[\\\\/]$/.test((document.querySelector('.doc-browse-dir') || {}).dataset.path || '')`); }
      catch (e) { return false; }
    }, '点上一级回到磁盘列表');
    const backToRoots = await ev(`(() => ({
      path: (document.getElementById('docBrowsePath') || {}).value || '',
      upDisabled: !!(document.getElementById('docBrowseUp') && document.getElementById('docBrowseUp').disabled)
    }))()`);
    check(backToRoots.path === '' && backToRoots.upDisabled,
      '点上一级回到磁盘列表，这时才没有更上一层可以退：' + JSON.stringify(backToRoots));
    await ev(`document.getElementById('docBrowseCancel').click(); true`);
    await settle();
    await ev(`closeModal(); true`);
    await settle();

    await ev(`openProjectModal(null); true`);
    await settle();
    const btn = await ev(`(() => {
      const input = document.querySelector('#formProject [name="docPath"]');
      const b = document.querySelector('[data-action="docpath-browse"]');
      if (input) input.value = ${JSON.stringify(DATA_DIR)};
      return { form: !!document.querySelector('#formProject'), input: !!input, btn: !!b };
    })()`);
    check(btn.form && btn.input && btn.btn, '项目表单里出现「浏览本地」按钮');
    await ev(`document.querySelector('[data-action="docpath-browse"]').click(); true`);
    await waitFor(async () => {
      try { return await ev(`!!document.querySelector('.doc-browse-dir[data-path]')`); }
      catch (e) { return false; }
    }, '目录列表出现');
    const first = await ev(`(() => ({
      path: (document.getElementById('docBrowsePath') || {}).value || '',
      dirs: Array.prototype.map.call(document.querySelectorAll('.doc-browse-dir'), b => b.dataset.path),
      stacked: modalFrames.length
    }))()`);
    check(first.stacked === 1 && first.path === path.resolve(DATA_DIR), '浏览弹层叠在项目表单上，并带入已填路径：' + first.path);
    check(first.dirs.some(d => /项目资料A/.test(d)), '界面列出了服务端返回的子目录');

    await ev(`(() => {
      const b = Array.prototype.find.call(document.querySelectorAll('.doc-browse-dir'), x => /项目资料A/.test(x.dataset.path));
      b.click(); return true;
    })()`);
    await waitFor(async () => {
      try { return await ev(`/项目资料A$/.test((document.getElementById('docBrowsePath') || {}).value || '')`); }
      catch (e) { return false; }
    }, '进入子目录');
    const entered = await ev(`(() => ({
      path: (document.getElementById('docBrowsePath') || {}).value || '',
      backDisabled: !!(document.getElementById('docBrowseUp') && document.getElementById('docBrowseUp').disabled),
      pickEnabled: !!(document.getElementById('docBrowsePick') && !document.getElementById('docBrowsePick').disabled)
    }))()`);
    check(entered.path === path.resolve(PICK_DIR) && entered.backDisabled === false && entered.pickEnabled,
      '点目录进入后路径更新，「上一级 / 选定」可用：' + entered.path);

    await ev(`document.getElementById('docBrowsePick').click(); true`);
    await settle();
    const filled = await ev(`(() => ({
      form: !!document.querySelector('#formProject'),
      value: (document.querySelector('#formProject [name="docPath"]') || {}).value || '',
      frames: modalFrames.length
    }))()`);
    check(filled.form && filled.frames === 0, '选定后回到原项目表单，没有多余弹层');
    check(filled.value === path.resolve(PICK_DIR), '选中的本机路径自动回填到资料文件夹：' + filled.value);

    /* 取消路径：不该改动原值 */
    await ev(`document.querySelector('[data-action="docpath-browse"]').click(); true`);
    await settle();
    await ev(`(() => {
      document.getElementById('docBrowseCancel').click(); return true;
    })()`);
    await settle();
    const afterCancel = await ev(`(document.querySelector('#formProject [name="docPath"]') || {}).value || ''`);
    check(afterCancel === path.resolve(PICK_DIR), '取消浏览不改动原来的路径');

    /* 只读浏览不该触发「暂存并关闭 / 继续编辑」那套表单提示（即使底层表单刚改过） */
    await ev(`(() => {
      const input = document.querySelector('#formProject [name="docPath"]');
      if (input) input.value = 'D:\\改过的路径';
      document.querySelector('[data-action="docpath-browse"]').click();
      return true;
    })()`);
    await settle();
    await ev(`(() => {
      const btn = document.querySelector('#modal .modal-head-btns [data-action="close-modal"]');
      if (btn) btn.click(); return !!btn;
    })()`);
    await settle();
    const closeState = await ev(`(() => ({
      confirmHidden: document.getElementById('confirmLayer').hidden,
      frames: modalFrames.length,
      form: !!document.querySelector('#formProject'),
      browse: !!document.querySelector('.doc-browse')
    }))()`);
    check(closeState.confirmHidden && closeState.frames === 0 && closeState.form && !closeState.browse,
      '只读目录浏览点 × 直接关掉，不弹「暂存并关闭 / 继续编辑」：' + JSON.stringify(closeState));

    console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
