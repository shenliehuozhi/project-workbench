/* 常用资源 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8823, CDP = 9358;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-resources-'));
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

    /* ---------------- 入口 ---------------- */
    const entry = await ev(`(() => {
      DATA.resources = [];
      const nav = Array.from(document.querySelectorAll('.nav-item')).find(b => b.dataset.view === 'resources');
      const out = { nav: !!nav, label: nav ? nav.textContent.trim() : '',
        icon: nav ? !!nav.querySelector('.nav-ico svg') : false };
      if (nav) nav.click();
      out.view = state.view;
      out.title = document.getElementById('pageTitle').textContent;
      out.active = (document.querySelector('.nav-item.active') || {}).dataset.view;
      out.actions = Array.from(document.querySelectorAll('#topActions [data-action]')).map(b => b.dataset.action);
      out.empty = document.querySelector('.content .empty') ? document.querySelector('.content .empty').textContent : '';
      return out;
    })()`);
    check(entry.nav && entry.label === '常用资源', '左侧导航有「常用资源」入口：' + entry.label);
    check(entry.icon, '导航项图标正常渲染');
    check(entry.view === 'resources' && entry.title === '常用资源' && entry.active === 'resources',
      '点进来切到常用资源页，菜单高亮跟着走');
    check(entry.actions.indexOf('resource-new') >= 0, '页面右上角有「添加资源」按钮');
    check(/还没有收录常用资源/.test(entry.empty), '空库时给空态说明');

    /* ---------------- 添加链接：地址自动补协议 ---------------- */
    const addLink = await ev(`(async () => {
      document.querySelector('[data-action="resource-new"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formResource');
      const out = { form: !!f, kind: f ? f.elements.kind.value : '' };
      f.elements.title.value = '堡垒机';
      f.elements.url.value = '10.0.0.8/portal';
      f.elements.group.value = '内网系统';
      f.elements.note.value = '运维登录入口';
      f.querySelector('button[type="submit"]').click();
      /* 保存是异步的（写库 + 重绘）：等卡片真的画出来再读，别赌 200ms */
      for (let i = 0; i < 120; i++) {
        if (document.querySelector('.res-card')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const card = document.querySelector('.res-card');
      out.closed = document.getElementById('modalLayer').hidden;
      out.count = DATA.resources.length;
      out.url = DATA.resources[0] && DATA.resources[0].url;
      out.title = card ? card.querySelector('.res-title').textContent.trim() : '';
      out.sub = card ? (card.querySelector('.res-sub') || {}).textContent : '';
      out.badge = card ? card.querySelector('.tag').textContent.trim() : '';
      out.group = card ? (card.querySelector('.res-group') || {}).textContent : '';
      out.use = card ? card.querySelector('.res-use').textContent.trim() : '';
      return out;
    })()`);
    check(addLink.form && addLink.kind === 'link', '新增弹窗默认是「链接」类型');
    check(addLink.count === 1 && addLink.closed && addLink.title === '堡垒机', '保存后弹窗关闭，卡片落到页面上');
    check(addLink.url === 'https://10.0.0.8/portal', '没写协议的地址自动补 https://：' + addLink.url);
    check(/10\.0\.0\.8\/portal/.test(addLink.sub) && addLink.badge === '链接' && addLink.group === '内网系统',
      '卡片显示地址、类型与分组');
    check(addLink.use === '还没用过', '新加的卡片标「还没用过」');

    /* ---------------- 点开链接：新窗口 + 计次 ---------------- */
    const openLink = await ev(`(() => {
      window.__opened = [];
      window.open = (u) => { window.__opened.push(String(u)); return null; };
      document.querySelector('.res-card .res-title').click();
      const r = DATA.resources[0];
      return { opened: window.__opened, count: r.useCount, used: !!r.lastUsedAt,
        text: document.querySelector('.res-card .res-use').textContent.trim() };
    })()`);
    check(openLink.opened.length === 1 && openLink.opened[0] === 'https://10.0.0.8/portal',
      '点卡片在新窗口打开这个地址：' + openLink.opened[0]);
    check(openLink.count === 1 && openLink.used, '打开一次就记一次使用');

    /* ---------------- 添加文本：内容、预览、复制 ---------------- */
    const addNote = await ev(`(async () => {
      document.querySelector('[data-action="resource-new"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formResource');
      f.querySelector('[data-action="res-form-kind"][data-kind="note"]').click();
      const out = {
        kind: f.elements.kind.value,
        linkHidden: f.querySelector('[data-res-field="link"]').hidden,
        noteShown: !f.querySelector('[data-res-field="note"]').hidden,
        activeTab: f.querySelector('[data-action="res-form-kind"][data-kind="note"]').classList.contains('active')
      };
      f.elements.title.value = '常用巡检命令';
      f.elements.body.value = 'show interface brief\\nshow cpu\\ndisplay alarm';
      f.elements.group.value = '常用命令';
      f.querySelector('button[type="submit"]').click();
      for (let i = 0; i < 120; i++) {
        if (DATA.resources.some(r => r.title === '常用巡检命令')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const cards = Array.from(document.querySelectorAll('.res-card'));
      const card = cards.find(c => /常用巡检命令/.test(c.textContent));
      out.saved = !!card && DATA.resources.length === 2;
      out.sub = card ? card.querySelector('.res-sub').textContent.trim() : '';
      out.badge = card ? card.querySelector('.tag').textContent.trim() : '';
      card.querySelector('.res-title').click();
      await new Promise(r => setTimeout(r, 150));
      const m = document.getElementById('modal');
      out.preview = !!m.querySelector('.res-text') && /show interface brief/.test(m.querySelector('.res-text').textContent);
      out.copyBtn = !!m.querySelector('[data-action="res-copy"]');
      closeModal();
      return out;
    })()`);
    check(addNote.kind === 'note' && addNote.linkHidden && addNote.noteShown && addNote.activeTab,
      '切到「文本」类型时表单字段跟着换');
    check(addNote.saved && addNote.badge === '文本', '文本资源保存成功');
    check(/show interface brief/.test(addNote.sub), '卡片上给出内容摘要：' + addNote.sub);
    check(addNote.preview && addNote.copyBtn, '点开文本资源能看到全文，并提供复制按钮');

    const copyNote = await ev(`(async () => {
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /常用巡检命令/.test(c.textContent));
      window.__copied = null;
      const orig = navigator.clipboard && navigator.clipboard.writeText;
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
      const r = DATA.resources.find(x => x.title === '常用巡检命令');
      const before = r.useCount;
      card.querySelector('[data-action="res-copy"]').click();
      await new Promise(r => setTimeout(r, 150));
      if (navigator.clipboard && orig) navigator.clipboard.writeText = orig;
      return { copied: window.__copied, before: before, after: r.useCount };
    })()`);
    check(copyNote.copied && /display alarm/.test(copyNote.copied), '点复制拿到的是完整内容');
    check(copyNote.after === copyNote.before + 1, '复制也算用了一次：' + copyNote.before + ' → ' + copyNote.after);

    /* ---------------- 添加图片：上传 + 落 file:<id> 引用 ---------------- */
    const addImage = await ev(`(async () => {
      document.querySelector('[data-action="resource-new"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formResource');
      f.querySelector('[data-action="res-form-kind"][data-kind="image"]').click();
      f.elements.title.value = '机房拓扑';
      const cv = document.createElement('canvas');
      cv.width = 320; cv.height = 200;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#3b63e8'; ctx.fillRect(0, 0, 320, 200);
      ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif'; ctx.fillText('TOPO', 20, 60);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const file = new File([blob], 'topo.png', { type: 'image/png' });
      const dt = new DataTransfer(); dt.items.add(file);
      const picker = f.querySelector('input[name="imageFile"]');
      picker.files = dt.files;
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      const out = { preview: !!f.querySelector('[data-res-img-preview] img') };
      f.querySelector('button[type="submit"]').click();
      for (let i = 0; i < 60; i++) {
        if (DATA.resources.some(r => r.kind === 'image')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const img = DATA.resources.find(r => r.kind === 'image');
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /机房拓扑/.test(c.textContent));
      out.ref = img ? img.ref : '';
      out.card = !!card;
      out.thumb = !!(card && card.querySelector('.res-thumb img'));
      out.thumbAttr = card && card.querySelector('.res-thumb img')
        ? card.querySelector('.res-thumb img').getAttribute('data-mdfile') : '';
      out.src = card && card.querySelector('.res-thumb img') ? card.querySelector('.res-thumb img').getAttribute('src') || '' : '';
      return out;
    })()`);
    check(addImage.preview, '选了图片先在表单里给本地预览');
    const refId = (/^!\[[^\]]*\]\(file:([a-f0-9]{16})\)$/.exec(addImage.ref) || [])[1] || '';
    check(addImage.card && !!refId, '图片入库后记成 Markdown 引用 ![名称](file:<id>)：' + addImage.ref);
    check(addImage.thumb && addImage.thumbAttr === refId, '卡片缩略图指向同一个文件编号：' + addImage.thumbAttr);
    check(/^\/api\/mdimg\/file\//.test(addImage.src), '缩略图真的取到了图片：' + addImage.src);

    const imgMeta = await ev(`(async () => {
      const img = DATA.resources.find(r => r.kind === 'image');
      const refs = FullBackup.references(DATA).map(r => r.kind + ':' + r.id);
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /机房拓扑/.test(c.textContent));
      card.querySelector('.res-thumb').click();
      await new Promise(r => setTimeout(r, 180));
      const m = document.getElementById('modal');
      const out = { refs: refs,
        full: !!m.querySelector('.res-full img'),
        download: !!m.querySelector('[data-action="res-download"]'),
        title: /机房拓扑/.test(m.querySelector('.modal-title') ? m.querySelector('.modal-title').textContent : m.textContent) };
      closeModal();
      return out;
    })()`);
    check(imgMeta.refs.indexOf('file:' + refId) >= 0,
      '完整备份能扫到这张图片的引用（不会漏备）：' + imgMeta.refs.join(','));
    check(imgMeta.full && imgMeta.title, '点缩略图打开大图预览');
    check(imgMeta.download, '大图预览里有「下载原图」');

    /* ---------------- 筛选：类型 / 分组 / 搜索 ---------------- */
    const filters = await ev(`(() => {
      const count = () => document.querySelectorAll('.res-card').length;
      const out = { all: count() };
      document.querySelector('.chip[data-action="res-kind"][data-value="link"]').click();
      out.link = count();
      document.querySelector('.chip[data-action="res-kind"][data-value="image"]').click();
      out.image = count();
      document.querySelector('.chip[data-action="res-kind"][data-value="all"]').click();
      out.backAll = count();
      const gchip = Array.from(document.querySelectorAll('.res-gchip')).find(b => b.dataset.value === '常用命令');
      out.hasGroupChip = !!gchip;
      gchip.click();
      out.group = count();
      out.groupTitles = Array.from(document.querySelectorAll('.res-card .res-title')).map(t => t.textContent.trim());
      document.querySelector('.res-gchip[data-value="all"]').click();
      out.afterGroupReset = count();
      return out;
    })()`);
    check(filters.all === 3 && filters.link === 1 && filters.image === 1 && filters.backAll === 3,
      '类型筛选只留下对应类型：' + JSON.stringify([filters.link, filters.image, filters.backAll]));
    check(filters.hasGroupChip && filters.group === 1 && filters.groupTitles[0] === '常用巡检命令',
      '分组筛选生效，只显示该组的资源');
    check(filters.afterGroupReset === 3, '切回全部分组能恢复');

    const search = await ev(`(async () => {
      const inp = document.getElementById('resSearch');
      inp.value = '堡垒';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      const out = { n: document.querySelectorAll('.res-card').length,
        titles: Array.from(document.querySelectorAll('.res-card .res-title')).map(t => t.textContent.trim()) };
      const again = document.getElementById('resSearch');
      again.value = '';
      again.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      out.reset = document.querySelectorAll('.res-card').length;
      return out;
    })()`);
    check(search.n === 1 && search.titles[0] === '堡垒机', '搜索按名称过滤：' + search.titles.join(','));
    check(search.reset === 3, '清空搜索恢复全部');

    /* ---------------- 置顶 / 编辑 / 删除 ---------------- */
    const pin = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /常用巡检命令/.test(c.textContent));
      card.querySelector('[data-action="res-pin"]').click();
      const first = document.querySelector('.res-card .res-title').textContent.trim();
      return { first: first, pinned: DATA.resources.find(r => r.title === '常用巡检命令').pinned,
        cls: document.querySelector('.res-card').classList.contains('is-pinned') };
    })()`);
    check(pin.pinned && pin.first === '常用巡检命令' && pin.cls, '置顶后排到最前面，并有置顶样式');

    const edit = await ev(`(async () => {
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /堡垒机/.test(c.textContent));
      card.querySelector('[data-action="res-edit"]').click();
      await new Promise(r => setTimeout(r, 150));
      const f = document.getElementById('formResource');
      const out = { title: f.elements.title.value, kind: f.elements.kind.value,
        url: f.elements.url.value, group: f.elements.group.value,
        listWrap: !!f.elements.group.closest('.list-input'),
        arrow: !!f.querySelector('[data-action="list-pick"]'),
        opts: Array.from(f.querySelectorAll('#resGroupList option')).map(o => o.value) };
      f.elements.title.value = '堡垒机（新版）';
      f.querySelector('button[type="submit"]').click();
      for (let i = 0; i < 120; i++) {
        if (DATA.resources.some(r => r.title === '堡垒机（新版）')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      out.saved = DATA.resources.some(r => r.title === '堡垒机（新版）');
      out.count = DATA.resources.length;
      return out;
    })()`);
    check(edit.title === '堡垒机' && edit.kind === 'link' && edit.group === '内网系统',
      '编辑弹窗带出原来的内容');
    check(edit.saved && edit.count === 3, '改名后保存，不新增记录');
    check(edit.listWrap && edit.arrow, '分组框带展开箭头，可从已有值里选（也可手输）');
    check(edit.opts.indexOf('内网系统') >= 0 && edit.opts.indexOf('常用命令') >= 0,
      '分组候选来自已有资源的真实分组：' + JSON.stringify(edit.opts));

    const del = await ev(`(async () => {
      const card = Array.from(document.querySelectorAll('.res-card')).find(c => /常用巡检命令/.test(c.textContent));
      card.querySelector('[data-action="res-del"]').click();
      await new Promise(r => setTimeout(r, 150));
      const layer = document.getElementById('confirmLayer');
      const out = { confirm: !layer.hidden, text: document.getElementById('confirmBody').textContent };
      document.getElementById('confirmOk').click();
      for (let i = 0; i < 120; i++) {
        if (DATA.resources.length === 2) break;
        await new Promise(r => setTimeout(r, 50));
      }
      out.count = DATA.resources.length;
      out.titles = DATA.resources.map(r => r.title);
      return out;
    })()`);
    check(del.confirm, '删除前弹应用内确认框');
    check(del.count === 2 && del.titles.indexOf('常用巡检命令') < 0, '确认后从清单里移除');

    /* ---------------- 刷新后还在：真落库了 ----------------
       踩过的坑：resources 没进 db.js 的 TABLES，页面里看着加上了，一刷新就空。
       这里必须真的 reload 一次，光看内存里的 DATA 是发现不了的 */
    /* 落盘是排队写的：等队列清空再刷新，否则刚存的改动会丢在队列里 */
    await ev(`DB.flush()`);
    await send('Page.reload', { ignoreCache: true });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '刷新后页面重新 boot', 60000);
    const persisted = await ev(`(() => {
      state.view = 'resources';
      render();
      return { n: (DATA.resources || []).length,
        titles: (DATA.resources || []).map(r => r.title),
        cards: document.querySelectorAll('.res-card').length };
    })()`);
    check(persisted.n === 2 && persisted.cards === 2,
      '刷新后资源还在（真的写进 SQLite 了）：' + persisted.titles.join(' / '));
    check(persisted.titles.indexOf('堡垒机（新版）') >= 0, '刷新后改过的名字也还在');
    check(persisted.titles.indexOf('常用巡检命令') < 0, '刷新后已删除的不会被写回来');

    /* ---------------- 数据清洗与统计 ---------------- */
    const clean = await ev(`(() => {
      const out = normalize({ projects: [], plans: [], logs: [], assets: [], accounts: [], people: [],
        batches: [], slots: [], events: [], attachments: [], knowledge: [], templates: [], tickets: [], copies: [],
        resources: [
          { id: 'r1', title: '只有引用', ref: 'file:0123456789abcdef' },
          { id: 'r2', title: '坏引用', kind: 'image', ref: 'javascript:alert(1)' },
          { id: 'r3', title: '', kind: 'link', url: 'x.example.com' },
          { id: 'r4', kind: 'unknown', url: 'https://a.example.com' }
        ] }).resources;
      return { n: out.length, k1: out[0].kind, r2: out[1].ref, t3: out[2].title, k4: out[3].kind };
    })()`);
    check(clean.n === 4 && clean.k1 === 'image', '有图片引用但没写类型的，按图片收下');
    check(clean.r2 === '', '非法图片引用被清掉，不留给备份');
    check(clean.t3 === '未命名资源', '没名字的资源给个兜底标题');
    check(clean.k4 === 'link', '类型写错但有地址的，按链接收下');

    /* 类型 ↔ 分组联动：选了类型，分组只列该类型下真实存在的；冲突时退回全部分组 */
    const link = await ev(`(() => {
      DATA.resources = [
        { id: 'g1', title: '链接A', kind: 'link', url: 'https://a.example.com', group: '常用系统' },
        { id: 'g2', title: '链接B', kind: 'link', url: 'https://b.example.com', group: '机房资料' },
        { id: 'g3', title: '图片A', kind: 'image', ref: 'file:0123456789abcdef', group: '拓扑图' }
      ];
      state.view = 'resources'; state.resKind = 'all'; state.resGroup = 'all'; state.resKeyword = '';
      render();
      const chips = () => Array.from(document.querySelectorAll('.res-gchip')).map(b => b.dataset.value);
      const allGroups = chips();
      state.resKind = 'image'; state.resGroup = 'all'; render();
      const imgGroups = chips();
      /* 制造冲突：选了 image 类型下的「拓扑图」分组，再切到 link 类型 */
      state.resGroup = '拓扑图'; render();
      const beforeSwitch = (document.querySelector('.res-gchip.chip-on') || {}).dataset.value;
      const b = Array.from(document.querySelectorAll('[data-action="res-kind"]')).find(x => x.dataset.value === 'link');
      b.click();
      const after = { kind: state.resKind, group: state.resGroup, chips: chips() };
      return { allGroups, imgGroups, beforeSwitch, after };
    })()`);
    check(link.allGroups.indexOf('常用系统') >= 0 && link.allGroups.indexOf('拓扑图') >= 0,
      '未选类型时，分组 chip 列全部分组');
    check(link.imgGroups.indexOf('拓扑图') >= 0 && link.imgGroups.indexOf('常用系统') < 0,
      '选了「图片」类型后，分组只列该类型下真实存在的「拓扑图」');
    check(link.beforeSwitch === '拓扑图', '图片类型下「拓扑图」分组可选中');
    check(link.after.kind === 'link' && link.after.group === 'all',
      '切到「链接」类型后，原「拓扑图」分组不存在，自动退回「全部分组」');
    check(link.after.chips.indexOf('拓扑图') < 0 && link.after.chips.indexOf('常用系统') >= 0 &&
      link.after.chips.indexOf('机房资料') >= 0,
      '链接类型下分组 chip 只剩该类型真实的分组');

    console.log('\n常用资源：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
