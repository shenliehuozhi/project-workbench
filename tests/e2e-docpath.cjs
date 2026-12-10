/* 项目档案 · 资料文件夹 + 交付物来源标注
 *
 * 背景：工作台管清单与状态，合同原件 / 图纸 / 安装包这些大文件留在本地目录。
 * 项目上要能记住那个目录，并且一点就回得去；交付物聚合到项目之后要能看出
 * 每个文件是从哪台设备 / 哪条问题传上来的。
 *
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 服务端用 WB_DOCPATH_DRYRUN=1 起，打开文件夹只走校验不真的弹资源管理器。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8807, CDP = 9341;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-docpath-'));
const DATA = path.join(TMP, 'data');
const DOCS = path.join(TMP, '资料目录');
const A_FILE = path.join(TMP, 'notes.txt');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(DOCS, { recursive: true });
fs.writeFileSync(A_FILE, 'not a folder');
/* 资料目录里放一份文件：项目档案点路径弹窗时要能真的列出内容 */
fs.writeFileSync(path.join(DOCS, '合同扫描件.pdf'), Buffer.alloc(1024, 1));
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
      cwd: ROOT,
      env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA, WB_DOCPATH_DRYRUN: '1' }),
      stdio: 'ignore'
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
    /* 无头浏览器默认不给剪贴板权限，navigator.clipboard.writeText 会 reject，
       退到 execCommand 也返回 false —— 那是环境限制，不是功能坏了。
       给这个源授权，才能真的验证「复制出来的是不是那条路径」。 */
    await send('Browser.grantPermissions', {
      origin: 'http://127.0.0.1:' + PORT,
      permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
    });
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

    /* 种子：一个项目、一台设备、两条附件（一条挂在设备上，一条直挂项目） */
    await ev(`(() => {
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      DATA.projects = [{
        id: 'p1', name: '莲湾中心医院安全设备采购', code: 'LW-2026-01', status: 'active',
        color: '#3b63e8', manager: '梁景辉', managerId: 'pe1', managerPhone: '13800000000',
        client: { company: '莲湾中心医院', contact: '陈工', phone: '', email: '', address: '' },
        startDate: day(-10), dueDate: day(60), note: '', docPath: ''
      }];
      DATA.people = [{ id: 'pe1', name: '梁景辉', code: '', type: 'internal', department: '交付部',
        role: '项目经理', phone: '13800000000', email: '', status: 'active', note: '' }];
      DATA.plans = []; DATA.logs = []; DATA.accounts = []; DATA.events = []; DATA.knowledge = [];
      DATA.assets = [{ id: 'as1', projectId: 'p1', sn: 'SN-7788', model: 'F1000-AI-55', brand: '绿盟',
        category: 'FW', stage: 'warranty', licenses: [] }];
      DATA.attachments = [
        { id: 'at1', name: '割接方案.docx', size: 20480, type: '', kind: 'doc', note: '',
          uploadedAt: Date.now() - 60000, demo: false,
          links: [{ type: 'asset', id: 'as1' }, { type: 'project', id: 'p1' }] },
        { id: 'at2', name: '验收单.pdf', size: 40960, type: '', kind: 'pdf', note: '',
          uploadedAt: Date.now() - 120000, demo: false, links: [{ type: 'project', id: 'p1' }] }
      ];
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      render();
      return true;
    })()`);

    /* ---------- 1. 表单里有这一栏 ---------- */
    await ev(`openProjectModal('p1')`);
    const f0 = await ev(`(() => {
      const inp = document.querySelector('#formProject [name="docPath"]');
      return { has: !!inp, hint: inp ? (inp.closest('.field').querySelector('.field-hint') || {}).textContent || '' : '' };
    })()`);
    check(f0.has, '编辑项目弹窗里有「资料文件夹」输入框');
    check(/大文件留在本地/.test(f0.hint), '字段提示说明大文件仍放本地目录：' + f0.hint.slice(0, 40) + '…');

    /* ---------- 2. 粘贴路径的归一化 ---------- */
    /* 从资源管理器「复制文件地址」粘过来常带引号、末尾还连一个反斜杠。
       这里用 JSON.stringify 注入，避免反斜杠在两层字符串里被吃掉。
       路径本身用真实建好的临时目录 —— 「打开文件夹」要能真的通过存在性校验。 */
    const clean = DOCS;
    const messy = '"' + DOCS + '\\"';
    await ev(`(() => {
      document.querySelector('#formProject [name="docPath"]').value = ${JSON.stringify(messy)};
      document.getElementById('formProject').requestSubmit();
      return true;
    })()`);
    await waitFor(async () => {
      const v = await ev(`(() => { const p = projectById('p1'); return p ? p.docPath : null; })()`);
      return v !== null && v !== '';
    }, '项目保存完成');
    const saved = await ev(`projectById('p1').docPath`);
    check(saved === clean, '带引号 + 末尾反斜杠的路径被收敛为干净路径（实际 ' + JSON.stringify(saved) + '）');

    /* ---------- 3. 详情页展示与操作 ---------- */
    const d0 = await ev(`(() => {
      const items = Array.from(document.querySelectorAll('.info-item'));
      const row = items.find(x => /资料文件夹/.test((x.querySelector('.info-label') || {}).textContent || ''));
      return {
        hasRow: !!row,
        text: row ? (row.querySelector('.docpath-text') || {}).textContent || '' : '',
        copy: !!(row && row.querySelector('[data-action="copy-docpath"]')),
        open: !!(row && row.querySelector('[data-action="open-docpath"]')),
        warn: !!(row && row.querySelector('.docpath-warn'))
      };
    })()`);
    check(d0.hasRow, '项目档案信息卡里出现「资料文件夹」一行');
    check(d0.text === clean, '路径按原样显示：' + d0.text);
    check(d0.copy && d0.open, '路径旁边有「复制路径」「打开文件夹」两个操作');
    check(!d0.warn, '合法盘符路径不显示「不像完整路径」警示');

    /* 复制：无头环境已授权剪贴板，能直接读出复制的内容 —— 比只看 toast 硬 */
    const toastText = `(document.getElementById('toast') || {}).textContent || ''`;
    await ev(`document.querySelector('[data-action="copy-docpath"]').click(); true`);
    await waitFor(async () => /已复制/.test(await ev(toastText)), '复制提示');
    const copied = await ev(toastText);
    check(/已复制/.test(copied), '点「复制路径」后给出复制成功提示：' + copied);
    const clip = await ev(`navigator.clipboard.readText().catch(e => 'ERR:' + e.message)`);
    check(clip === clean, '剪贴板里就是那条路径（实际 ' + JSON.stringify(clip) + '）');

    /* 打开：走服务端校验（dryRun），不该真的弹窗 */
    await ev(`document.querySelector('[data-action="open-docpath"]').click(); true`);
    await waitFor(async () => /已打开文件夹|路径已复制|复制失败/.test(await ev(toastText)), '打开文件夹反馈');
    const opened = await ev(toastText);
    check(/已打开文件夹/.test(opened), '点「打开文件夹」经服务端校验后打开成功：' + opened);

    /* ---------- 3b. 项目档案里的路径也能弹窗看文件（同文件中心） ---------- */
    const entry = await ev(`(() => {
      const row = Array.from(document.querySelectorAll('.info-item'))
        .find(x => /资料文件夹/.test((x.querySelector('.info-label') || {}).textContent || ''));
      const pathBtn = row.querySelector('.docpath-text');
      const see = Array.from(row.querySelectorAll('[data-action="files-local-modal"]'))
        .find(b => /看文件/.test(b.textContent));
      return { tag: pathBtn ? pathBtn.tagName : '', action: pathBtn ? pathBtn.dataset.action : '', see: !!see };
    })()`);
    check(entry.tag === 'BUTTON' && entry.action === 'files-local-modal', '资料路径本身可点，接到文件中心同一弹窗');
    check(entry.see, '资料路径旁有「看文件」按钮');

    await ev(`(() => {
      const row = Array.from(document.querySelectorAll('.info-item'))
        .find(x => /资料文件夹/.test((x.querySelector('.info-label') || {}).textContent || ''));
      row.querySelector('.docpath-text').click();
      return true;
    })()`);
    await waitFor(async () => /合同扫描件[.]pdf/.test(await ev(`(document.getElementById('modal') || {}).textContent || ''`)),
      '项目档案弹窗列出资料文件');
    const fm = await ev(`(() => {
      const m = document.getElementById('modal');
      return { open: !!m, file: /合同扫描件[.]pdf/.test(m.textContent),
        openFolder: !!m.querySelector('[data-action="files-open-here"]'),
        copy: !!m.querySelector('[data-action="files-copy-here"]') };
    })()`);
    check(fm.open && fm.file, '点项目档案路径弹出文件列表，能看到目录里的文件');
    check(fm.openFolder && fm.copy, '弹窗里可打开文件夹、复制路径');
    await ev(`closeModal(); true`);

    /* ---------- 4. 服务端接口的路径收口 ----------
     * 现在必须带项目 id：服务端拿它查登记的 docPath，防止直接打接口弹任意目录。
     * 先显式落一次盘，避免表单保存还没写完就打接口。 */
    await ev(`DB.save(DATA).then(() => true)`);
    const post = body => fetch('http://127.0.0.1:' + PORT + '/api/docpath/open', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ projectId: 'p1' }, body))
    }).then(async r => ({ code: r.status, json: await r.json().catch(() => ({})) }));

    const rel = await post({ path: '项目/莲湾' });
    check(rel.code === 400 && /绝对路径/.test(rel.json.error || ''), '相对路径被拒：' + rel.code + ' ' + (rel.json.error || ''));

    const gone = await post({ path: path.join(TMP, '不存在的目录') });
    check(gone.code === 404 && /不存在/.test(gone.json.error || ''), '不存在的目录给出明确原因：' + gone.code + ' ' + (gone.json.error || ''));

    const isFile = await post({ path: A_FILE });
    check(isFile.code === 400 && /不是文件夹/.test(isFile.json.error || ''), '指向文件时拒绝打开：' + isFile.code + ' ' + (isFile.json.error || ''));

    const root = await post({ path: path.parse(process.cwd()).root });
    check(root.code === 400 && /盘符根/.test(root.json.error || ''), '盘符根目录被拒（不让人一下掀开整个盘）：' + root.code + ' ' + (root.json.error || ''));

    const okDir = await post({ path: DOCS });
    check(okDir.code === 200 && okDir.json.ok === true, '项目登记目录内的真实目录返回成功：' + okDir.code + ' ok=' + okDir.json.ok);

    const outside = await post({ path: TMP });
    check(outside.code === 403 && /不在项目登记/.test(outside.json.error || ''), '项目登记目录外的真实目录被拒：' + outside.code + ' ' + (outside.json.error || ''));

    const noPid = await post({ path: DOCS, projectId: '' });
    check(noPid.code === 400 && /项目 id/.test(noPid.json.error || ''), '不带项目 id 时拒绝打开：' + noPid.code + ' ' + (noPid.json.error || ''));

    const noProject = await post({ path: DOCS, projectId: 'p-not-there' });
    check(noProject.code === 404 && /还没登记/.test(noProject.json.error || ''), '项目 id 不存在时拒绝打开：' + noProject.code + ' ' + (noProject.json.error || ''));

    /* ---------- 5. 交付物来源标注 ---------- */
    await ev(`openAttachModal('project', 'p1')`);
    const a0 = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.att-row')).map(r => ({
        name: (r.querySelector('.att-name') || {}).textContent || '',
        meta: (r.querySelector('.att-meta') || {}).textContent || ''
      }));
      return rows;
    })()`);
    const devRow = a0.find(r => /割接方案/.test(r.name)) || {};
    const projRow = a0.find(r => /验收单/.test(r.name)) || {};
    check(/来自 SN-7788/.test(devRow.meta || ''), '设备上传的附件标出来源：' + (devRow.meta || ''));
    check(!/来自 /.test(projRow.meta || ''), '直挂项目的附件不标来源（当前上下文就是项目本身）：' + (projRow.meta || ''));
    await ev(`closeModal(); true`);

    /* ---------- 6. 未填路径时的引导 ---------- */
    await ev(`(() => { const p = projectById('p1'); p.docPath = ''; render(); return true; })()`);
    const empty = await ev(`(() => {
      const items = Array.from(document.querySelectorAll('.info-item'));
      const row = items.find(x => /资料文件夹/.test((x.querySelector('.info-label') || {}).textContent || ''));
      return {
        val: row ? (row.querySelector('.info-value') || {}).textContent || '' : '',
        copy: !!(row && row.querySelector('[data-action="copy-docpath"]'))
      };
    })()`);
    check(/未填写/.test(empty.val) && /大文件留在本地/.test(empty.val), '没填路径时给「未填写」+ 一句引导，而不是空白一行');
    check(!empty.copy, '没填路径时不摆复制按钮（避免点了没反应）');

    /* ---------- 7. 按路径片段能搜到项目 ---------- */
    const found = await ev(`(() => {
      const p = projectById('p1');
      p.docPath = ${JSON.stringify(DOCS)};
      return { hit: projectMatches(p, '资料目录'), miss: projectMatches(p, '不相关的词') };
    })()`);
    check(found.hit && !found.miss, '项目搜索能按资料路径的片段命中（搜「资料目录」）');

    console.log('\n资料文件夹与交付物来源：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：' + (e && e.message));
    cleanup();
    process.exit(1);
  }
})();
