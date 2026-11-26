/* Markdown 截图落盘：按项目分文件夹 · 端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 验证：Web 模式上传成真实文件、Markdown 只留 file:<id> 引用、按项目分目录、
 *       API 可取回、渲染 hydrate、管理列表与删除、本地模式退回 IndexedDB。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8813, CDP = 9347;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mdimage-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
function findFile(dir, name) {
  if (!fs.existsSync(dir)) return '';
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findFile(p, name); if (r) return r; }
    else if (e.name === name) return p;
  }
  return '';
}
/* 原文件存储：data/files/<kind>-<sha256>/ 下 record.json + content，按 fileId 反查 */
function findImgRecord(fileId) {
  const root = path.join(DATA, 'files');
  if (!fs.existsSync(root)) return null;
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try {
      /* record.json 是 { payload: '<json 串>', sha256 } 的带校验信封 */
      const doc = JSON.parse(fs.readFileSync(path.join(root, d.name, 'record.json'), 'utf8'));
      const rec = JSON.parse(doc.payload);
      if (rec.kind === 'img' && rec.fileId === fileId) return { rec: rec, dir: path.join(root, d.name) };
    } catch (e) { /* 半成品目录跳过 */ }
  }
  return null;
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

    check(await ev(`MD.serverMode()`), '页面处于 Web 服务模式');

    // 造一张小图，挂到第一个项目下，走真实的 addImages 入口
    const added = await ev(`(async () => {
      const p = DATA.projects[0];
      const cv = document.createElement('canvas'); cv.width = 48; cv.height = 32;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#e33'; ctx.fillRect(0, 0, 48, 32);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const file = new File([blob], 'probe.png', { type: 'image/png' });
      const holder = document.createElement('div');
      const ta = document.createElement('textarea');
      ta.setAttribute('data-md', '1');
      ta.setAttribute('data-md-project', p.id);
      ta.setAttribute('data-md-kind', '工作安排');
      ta.setAttribute('data-md-title', '广发银行防火墙割接');
      ta.setAttribute('data-md-field', '现场情况');
      holder.appendChild(ta); document.body.appendChild(holder);
      MD.enhance(holder);
      const sel = holder.querySelector('[data-md-proj]');
      /* 默认值：跟随这条记录自己的项目（data-md-project）；选项顺序按最近活动倒序 */
      const defVal = sel ? sel.value : null;
      const defText = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : '';
      const opts = sel ? Array.from(sel.options).map(o => o.value) : [];
      const wantOrder = (typeof sortProjectsByActivity === 'function'
        ? sortProjectsByActivity(DATA.projects) : DATA.projects).map(x => x.id);
      const n = await MD.addImages(ta, [file]);
      return { n: n, value: ta.value, pid: p.id, pname: p.name,
        defVal: defVal, defText: defText, opts: opts, wantOrder: wantOrder,
        selValue: sel ? sel.value : null };
    })()`);
    check(added.n === 1, 'addImages 插入 1 张图');
    check(added.defVal === added.pid, '编辑器「存到项目」默认跟随记录的项目');
    check(added.defText === added.pname, '下拉显示的正是该项目的名字');
    check(JSON.stringify(added.opts.slice(1)) === JSON.stringify(added.wantOrder),
      '下拉选项按最近活动倒序（与工作台项目排序一致）');
    check(/^!\[图片 1\]\(file:[a-f0-9]{16}\)$/.test(added.value.trim()),
      'Markdown 只写 file:<id> 引用');
    check(added.value.indexOf('base64') === -1, 'Markdown 里完全没有 base64');

    const id = /file:([a-f0-9]{16})/.exec(added.value)[1];

    /* 图片走统一原文件存储：data/files/<kind>-<hash>/{record.json,content}，
       服务端自己算 SHA-256 与 MIME，不信客户端声明的类型 */
    const ig = findImgRecord(id);
    const disk = ig ? path.join(ig.dir, 'content') : '';
    check(!!ig && fs.existsSync(disk), '图片原件已落成服务端文件（data/files）');
    check(!!ig && fs.statSync(disk).size > 0, '落盘文件非空');
    check(!!ig && /^[a-f0-9]{64}$/.test(ig.rec.sha256) && ig.rec.size === fs.statSync(disk).size,
      '记录里带 SHA-256 与大小');
    check(!!ig && /^image\/(png|jpeg)$/.test(ig.rec.type), '服务端按内容识别图片类型：' + (ig && ig.rec.type));

    // API 取回
    const served = await fetch('http://127.0.0.1:' + PORT + '/api/mdimg/file/' + id);
    check(served.status === 200 && /^image\/(jpeg|png)/.test(served.headers.get('content-type')),
      '图片可通过 /api/mdimg/file/<id> 取回');
    check(Buffer.from(await served.arrayBuffer()).equals(fs.readFileSync(disk)), '取回字节与磁盘文件一致');

    // 渲染自动 hydrate 成服务端 URL
    const rendered = await ev(`(async () => {
      const box = document.createElement('div');
      box.innerHTML = MD.render('![截图](file:' + ${JSON.stringify(id)} + ')');
      document.body.appendChild(box);
      await new Promise(r => setTimeout(r, 300));
      const img = box.querySelector('img.md-img');
      return { src: img ? img.getAttribute('src') : '', done: img ? !!img.dataset.mdimgDone : false };
    })()`);
    check(rendered.src === '/api/mdimg/file/' + id, '渲染后 src 指向服务端文件接口');
    check(rendered.done, 'hydrate 后打标，不会重复处理');

    // 再造一张走旧 uploads 链的图，确保列表能同时展示两条链
    const legacyUp = await fetch('http://127.0.0.1:' + PORT + '/api/mdimg/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', 'X-WB-Protocol': '2',
        'X-Md-Project': 'legacy-probe-project',
        'X-Md-Name': encodeURIComponent('旧链截图'), 'X-Md-Label': encodeURIComponent('旧链') },
      body: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
        '0000000a49444154789c6360000002000100' + '00000049454e44ae426082', 'hex')
    });
    const legacyUpBody = await legacyUp.json();
    check(legacyUp.status === 200 && !!legacyUpBody.id, '旧 uploads 链也能上传一张图');

    // 列表接口：粘贴截图(uploads) 与 图片资源(files) 两条链都要列出来
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/api/mdimg/list')).json();
    check(Array.isArray(list.groups) && typeof list.total === 'number' && typeof list.root === 'string',
      '截图列表接口返回合法结构');
    check(list.resourceTotal === 1 && list.uploadTotal >= 1,
      '列表同时含两条链的计数（图片资源 ' + list.resourceTotal + ' / 粘贴截图 ' + list.uploadTotal + '）');
    const resGroup = list.groups.find(g => g.source === 'resource');
    check(!!resGroup && resGroup.files.some(f => f.fileId === id),
      '图片资源链的那张图出现在 files 分组里');
    check(list.groups.some(g => g.source === 'upload'),
      '粘贴截图链的项目分组仍在列表里');

    // 数据管理页的管理入口：两条链都能看到，来源标签齐全
    const mgmt = await ev(`(async () => {
      state.view = 'data'; render();
      const btn = document.querySelector('[data-action="open-mdimgs"]');
      if (!btn) return { btn: false };
      btn.click();
      await new Promise(r => setTimeout(r, 400));
      return {
        btn: true,
        groups: document.querySelectorAll('.mdimg-group').length,
        files: document.querySelectorAll('.mdimg-file').length,
        srcTags: Array.from(document.querySelectorAll('.mdimg-src')).map(x => x.textContent),
        links: Array.from(document.querySelectorAll('.mdimg-file a')).map(a => a.getAttribute('href')),
        summary: (document.querySelector('.mdimg-summary') || {}).textContent || '',
        head: (document.querySelector('.modal-head') || {}).textContent || ''
      };
    })()`);
    check(mgmt.btn, '数据管理页有「查看截图文件」入口');
    check(/截图文件/.test(mgmt.head), '打开的是截图文件弹窗');
    check(mgmt.groups >= 2 && mgmt.files >= 2, '弹窗同时列出两个分组、两张以上的图');
    check(mgmt.srcTags.includes('图片资源') && mgmt.srcTags.includes('粘贴截图'),
      '每张图带来源标签（粘贴截图 / 图片资源）');
    check(mgmt.links.some(h => h === '/api/mdimg/file/' + id), '图片资源里的图可点开原图');
    check(/粘贴截图\s*\d+\s*张/.test(mgmt.summary) && /图片资源\s*\d+\s*张/.test(mgmt.summary),
      '汇总行分别显示两条链的张数');
    await ev(`closeModal && closeModal()`);

    // 本地 file:// 模式退回 IndexedDB（把 mode 临时改成 local 模拟无服务）
    const local = await ev(`(async () => {
      const old = DB.mode;
      DB.mode = () => 'local';
      try {
        const cv = document.createElement('canvas'); cv.width = 24; cv.height = 24;
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#38a'; ctx.fillRect(0, 0, 24, 24);
        const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
        const file = new File([blob], 'local.png', { type: 'image/png' });
        const ta = document.createElement('textarea'); document.body.appendChild(ta);
        const n = await MD.addImages(ta, [file]);
        const m = /img:(mi[A-Za-z0-9]+)/.exec(ta.value);
        const stored = m ? await MD.imgGet(m[1]).then(b => !!b && b.size > 0) : false;
        return { n, value: ta.value, stored };
      } finally { DB.mode = old; }
    })()`);
    check(local.n === 1 && /^!\[图片 1\]\(img:mi[A-Za-z0-9]+\)$/.test(local.value.trim()),
      '本地模式退回 img:<id> 引用');
    check(local.stored === true, '本地模式图片字节进 IndexedDB');

    // 手动把「存到项目」切回「未分类项目」时也照样能传（新存储不再按项目分目录，只看能不能落盘）
    const noPick = await ev(`(async () => {
      const cv = document.createElement('canvas'); cv.width = 20; cv.height = 20;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#3a8'; ctx.fillRect(0, 0, 20, 20);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const file = new File([blob], 'nopick.png', { type: 'image/png' });
      const holder = document.createElement('div');
      const ta = document.createElement('textarea'); ta.setAttribute('data-md', '1');
      ta.setAttribute('data-md-kind', '待办'); ta.setAttribute('data-md-field', '说明');
      holder.appendChild(ta); document.body.appendChild(holder);
      MD.enhance(holder);
      const sel = holder.querySelector('[data-md-proj]');
      if (sel) sel.value = '';            // 手动切到「未分类项目」
      const before = sel ? sel.value : 'x';
      await MD.addImages(ta, [file]);
      const m = /file:([a-f0-9]{16})/.exec(ta.value);
      return { before: before, id: m ? m[1] : '' };
    })()`);
    check(noPick.before === '', '可以把「存到项目」手动切回「未分类项目」');
    check(!!findImgRecord(noPick.id), '未分类状态下上传的图片同样落盘');

    /* 原文件不再物理删除：为免破坏已有引用，接口只登记「保留」 */
    const del = await fetch('http://127.0.0.1:' + PORT + '/api/mdimg/' + id, { method: 'DELETE' });
    const delBody = await del.json();
    check(delBody.ok === true && delBody.retained === true, '删除接口改为保留原件（retained=true）');
    check((await fetch('http://127.0.0.1:' + PORT + '/api/mdimg/file/' + id)).status === 200,
      '保留后图片仍可正常读取');

    // 历史 base64 照常显示
    const legacy = await ev(`(async () => {
      const box = document.createElement('div');
      box.innerHTML = MD.render('![老图](data:image/png;base64,iVBORw0KGgo=)');
      document.body.appendChild(box);
      await new Promise(r => setTimeout(r, 200));
      const img = box.querySelector('img');
      return img ? img.src.slice(0, 22) : '';
    })()`);
    check(legacy === 'data:image/png;base64,', '历史 base64 图片仍能显示');

    console.log('\nMarkdown 截图落盘回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
