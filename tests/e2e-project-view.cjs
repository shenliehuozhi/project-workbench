/* 项目档案 · 两级视图回归：表格总览 → 点击展开完整档案 → 返回表格。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8803, CDP = 9337;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projview-'));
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
      const mk = (id, name, status) => ({
        id, name, code: 'CODE-' + id, status, color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company: '广州农商银行', contact: '陈工', phone: '020-12345678', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      state.view = 'projects'; state.projectView = 'table'; state.projectKeyword = ''; state.projectStatus = 'all';
      DATA.projects = [mk('p1','莲湾中心医院安全设备采购','active'), mk('p2','松山湖材料实验室网络建设','done'), mk('p3','广州农商银行迁移项目','paused')];
      /* 最近活动：p1 刚刚跟进过问题；p2 五天前做过安排；p3 只有三十天后的排期。
       * 这里必须用「刚刚」：未来排期按今天零点算，若写成「一小时前」，跨过零点后
       * 这个时间会落到今天零点之前，p3 反而排到 p1 前面（功能本身没错，是种子数据不稳）。 */
      DATA.plans = [
        { id: 'pl2', projectId: 'p2', date: day(-5), title: '策略调优', status: 'done', createdAt: Date.now() - 5 * 86400000 },
        { id: 'pl3', projectId: 'p3', date: day(30), title: '上线割接', status: 'todo', createdAt: Date.now() - 40 * 86400000 }
      ];
      DATA.logs = [
        { id: 'lg1', projectId: 'p1', date: day(-3), kind: 'issue', title: '会话不同步', status: 'open',
          createdAt: Date.now() - 3 * 86400000, updatedAt: Date.now(), updates: [] }
      ];
      DATA.events = [];
      /* 设备与账号：p2 两台设备，第一台挂两个账号，另有一个没挂设备的账号 */
      DATA.assets = [
        { id: 'as1', projectId: 'p2', sn: 'SN-001', model: 'ADS-X3 VM', brand: '绿盟', category: 'ADS',
          stage: 'warranty', ip: '10.20.1.21', licenses: [],
          /* 维保 45 天后到期：设备行要能直接看到「维保至」并标橙 */
          warrantyEnd: toKey(addDays(new Date(), 45)) },
        { id: 'as2', projectId: 'p2', sn: 'SN-002', model: 'NIPS-2000', brand: '绿盟', category: 'NIPS',
          stage: 'warranty', licenses: [] }
      ];
      DATA.accounts = [
        { id: 'ac1', projectId: 'p2', assetId: 'as1', platform: 'ADS3-X3 VM 管理台', username: 'admin',
          accountType: '系统管理员', role: '超级管理员', status: 'active', expireDate: '2027-01-31',
          url: 'https://10.20.1.21', credential: '', credEnc: 0 },
        { id: 'ac2', projectId: 'p2', assetId: 'as1', platform: 'ADS 只读', username: 'auditor',
          accountType: '普通用户', role: '只读', status: 'active', expireDate: '', url: '', credential: '', credEnc: 0 },
        { id: 'ac3', projectId: 'p2', assetId: '', platform: '堡垒机', username: 'ops',
          accountType: '运维账号', role: '', status: 'active', expireDate: '2029-01-01', url: '', credential: '', credEnc: 0 }
      ];
      render();
    })()`);

    const t0 = await ev(`({ order: Array.from(document.querySelectorAll('.project-table tbody tr'))
        .map(tr => ((tr.querySelector('.proj-open') || {}).dataset || {}).id),
      head: Array.from(document.querySelectorAll('.project-table thead th')).map(th => th.textContent),
      actCell: (document.querySelector('.project-table tbody tr td:nth-child(9)') || {}).textContent || '' })`);
    check(t0.order.join(',') === 'p1,p3,p2',
      '表格按最近活动倒序：刚跟进过的 p1 → 只有未来排期的 p3 → 五天前的 p2（实际 ' + t0.order.join(',') + '）');
    check(t0.head.indexOf('最近活动') >= 0, '表头新增「最近活动」列');
    check(/小时前|刚刚/.test(t0.actCell.trim()), '最近活动列显示相对时间：' + t0.actCell.trim());

    const t1 = await ev(`({ rows: document.querySelectorAll('.project-table tbody tr').length,
      detail: !!document.querySelector('.detail-head'),
      title: document.getElementById('pageSub').textContent,
      backTop: document.querySelectorAll('#topActions [data-action="project-back-table"]').length })`);
    check(t1.rows === 3 && !t1.detail, '默认进入表格总览：3 行项目、不显示完整档案');
    check(/点击一行查看完整档案/.test(t1.title), '副标题提示点击行展开档案');
    check(t1.backTop === 0, '表格视图顶部没有「返回表格」按钮');

    await ev(`document.querySelector('.proj-open[data-id="p2"]').click()`);
    const t2 = await ev(`({ view: state.projectView, id: state.selectedProjectId,
      detail: !!document.querySelector('.detail-head'),
      name: (document.querySelector('.detail-name') || {}).textContent || '',
      backTop: document.querySelectorAll('#topActions [data-action="project-back-table"]').length,
      backInline: document.querySelectorAll('.detail-actions [data-action="project-back-table"]').length })`);
    check(t2.view === 'detail' && t2.id === 'p2' && t2.detail && /松山湖材料实验室/.test(t2.name),
      '点击项目名展开完整档案并选中对应项目');
    check(t2.backTop === 1 && t2.backInline === 1, '档案页顶部与标题区各有一个「返回表格」入口');

    /* 进了档案就不再摆左侧项目列表：改单列铺满，靠标题区「切换项目」搜索切换 */
    const t2b = await ev(`(() => {
      const btn = document.querySelector('.detail-actions [data-action="switch-project"]');
      const layout = document.querySelector('.project-layout');
      return {
        items: document.querySelectorAll('.proj-item').length,
        single: !!document.querySelector('.project-layout-single'),
        cols: layout ? getComputedStyle(layout).gridTemplateColumns : '',
        btn: !!btn, btnText: btn ? btn.textContent.trim() : ''
      };
    })()`);
    check(t2b.items === 0, '进入档案后不再显示左侧项目列表');
    check(t2b.single && t2b.cols.split(' ').length === 1, '档案页改为单列铺满（' + t2b.cols + '）');
    check(t2b.btn && /切换项目/.test(t2b.btnText), '标题区保留「切换项目」入口：' + t2b.btnText);

    await ev(`document.querySelector('.detail-actions [data-action="switch-project"]').click()`);
    const sw = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('[data-proj-switch-row]'));
      return {
        open: !document.getElementById('modalLayer').hidden,
        head: (document.querySelector('.modal-title') || {}).textContent || '',
        order: rows.map(r => r.dataset.id),
        cur: rows.filter(r => r.classList.contains('is-cur')).map(r => r.dataset.id),
        acts: rows.map(r => (r.querySelector('.proj-switch-act') || {}).textContent || ''),
        focused: document.activeElement === document.querySelector('[data-proj-switch-search]')
      };
    })()`);
    check(sw.open && /切换项目/.test(sw.head), '点「切换项目」打开搜索弹窗：' + sw.head);
    check(sw.order.join(',') === 'p1,p3,p2', '弹窗里按最近活动排序：' + sw.order.join(','));
    check(sw.cur.join(',') === 'p2', '当前项目 p2 标为「当前」并高亮');
    check(sw.focused, '打开弹窗即聚焦搜索框，可直接打字');
    check(/小时前|刚刚/.test(sw.acts[0] || ''), '每行标出最近活动时间：' + sw.acts[0]);

    const swFilter = await ev(`(() => {
      const inp = document.querySelector('[data-proj-switch-search]');
      const vis = () => Array.from(document.querySelectorAll('[data-proj-switch-row]'))
        .filter(r => !r.hidden).map(r => r.dataset.id);
      const type = v => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
      type('莲湾'); const a = vis();
      type('zzz'); const b = vis(); const empty = !document.querySelector('[data-proj-switch-empty]').hidden;
      type(''); const all = vis();
      return { a: a, b: b, empty: empty, all: all.length };
    })()`);
    check(swFilter.a.join(',') === 'p1', '输入关键词即时过滤（莲湾 → p1）：' + swFilter.a.join(','));
    check(swFilter.b.length === 0 && swFilter.empty, '没有匹配时给出空提示');
    check(swFilter.all === 3, '清空关键词恢复全部项目');

    const swPick = await ev(`(() => {
      const inp = document.querySelector('[data-proj-switch-search]');
      inp.value = '莲湾'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-proj-switch-row]:not([hidden])').click();
      return { id: state.selectedProjectId, view: state.projectView,
        modal: !document.getElementById('modalLayer').hidden,
        name: (document.querySelector('.detail-name') || {}).textContent || '',
        items: document.querySelectorAll('.proj-item').length };
    })()`);
    check(swPick.id === 'p1' && swPick.view === 'detail', '搜索后点一行直接切到该项目（不用回表格）');
    check(!swPick.modal && /莲湾/.test(swPick.name), '切换后弹窗关闭并渲染新档案：' + swPick.name.trim());
    check(swPick.items === 0, '切换后依旧不显示左侧列表');

    /* 回车进第一条：回到 p2 继续后续用例 */
    await ev(`(() => {
      document.querySelector('.detail-actions [data-action="switch-project"]').click();
      const inp = document.querySelector('[data-proj-switch-search]');
      inp.value = '松山湖'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`);
    const swEnter = await ev(`({ id: state.selectedProjectId,
      modal: !document.getElementById('modalLayer').hidden })`);
    check(swEnter.id === 'p2' && !swEnter.modal, '搜索后回车直接进第一条（p2）');

    /* 设备与账号合并成一张卡：账号挂在它所属的设备下面，不再左右两张卡各排一列。
     * 无头窗口默认只有 800px 宽，两栏会按断点收成一列，这里先把视口拉到桌面宽度再验并排。 */
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1000, deviceScaleFactor: 1, mobile: false });
    await settle();
    /* 1440 以下先单列：两栏各只有 500 多像素时，账号行会被压成「AD…」「🔗1」半个值 */
    const stacked = await ev(`(() => {
      const pick = txt => Array.from(document.querySelectorAll('.card'))
        .find(c => (((c.querySelector('.mini-title') || {}).textContent) || '').indexOf(txt) >= 0);
      const a = pick('设备与账号'), b = pick('问题 / 待办 / 备忘');
      if (!a || !b) return null;
      const r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect();
      return { sameParent: a.parentElement === b.parentElement,
        oneCol: Math.abs(r1.left - r2.left) < 2 && r2.bottom <= r1.top + 2 };
    })()`);
    check(stacked && stacked.sameParent && stacked.oneCol,
      '窄屏（1440 以下）两张卡先单列铺满，账号行不被挤成半个值');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await settle();
    const assetCard = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.card'))
        .find(c => /设备与账号/.test(((c.querySelector('.mini-title') || {}).textContent) || ''));
      const titles = Array.from(document.querySelectorAll('.mini-title')).map(x => x.textContent.trim());
      const blocks = Array.from(document.querySelectorAll('.dev-block')).map(b => ({
        model: (((b.querySelector('.dev-row .ref-title') || {}).textContent) || '').trim(),
        accs: Array.from(b.querySelectorAll('.acc-row .acc-plat')).map(x => x.textContent.trim()),
        addAsset: (((b.querySelector('.dev-row [data-action="new-account"]') || {}).dataset) || {}).asset || '',
        none: !!b.querySelector('.acc-none'),
        svc: (() => {
          const el = b.querySelector('.dev-row .dev-svc');
          return el ? { txt: el.textContent.trim(), cls: el.className, tip: el.title } : null;
        })(),
        exps: Array.from(b.querySelectorAll('.acc-exp')).map(x => x.textContent.trim()),
        orphan: /未关联设备的账号/.test(b.textContent),
        urls: Array.from(b.querySelectorAll('.acc-row')).map(r => ({
          plat: (((r.querySelector('.acc-plat') || {}).textContent) || '').trim(),
          url: (((r.querySelector('.acc-url') || {}).dataset) || {}).url || '',
          urlText: (((r.querySelector('.acc-url') || {}).textContent) || '').trim(),
          none: !!r.querySelector('.acc-url-none')
        }))
      }));
      const accRows = Array.from(document.querySelectorAll('.acc-row')).map(r => {
        const kids = Array.from(r.children);
        const cy = kids.map(k => { const b = k.getBoundingClientRect(); return Math.round(b.top + b.height / 2); });
        return {
          h: Math.round(r.getBoundingClientRect().height),
          spread: cy.length ? Math.max.apply(null, cy) - Math.min.apply(null, cy) : 0,
          seps: r.querySelectorAll('.acc-sep').length,
          text: (r.textContent || '').trim(),
          parts: kids.map(k => ({ cls: k.className, txt: (k.textContent || '').trim() }))
        };
      });
      const issueCard = Array.from(document.querySelectorAll('.card'))
        .find(c => (((c.querySelector('.mini-title') || {}).textContent) || '').indexOf('问题 / 待办 / 备忘') >= 0);
      const r1 = card && card.getBoundingClientRect(), r2 = issueCard && issueCard.getBoundingClientRect();
      return {
        has: !!card, titles,
        pill: card ? ((card.querySelector('.count-pill') || {}).textContent || '') : '',
        blocks,
        accRows,
        devBtn: (() => {
          const b = document.querySelector('.dev-row [data-action="new-account"]');
          return b ? { txt: (b.textContent || '').trim(), ghost: b.classList.contains('btn-ghost') } : null;
        })(),
        sameRowParent: !!card && !!issueCard && card.parentElement === issueCard.parentElement,
        sideBySide: !!r1 && !!r2 && Math.abs(r1.top - r2.top) < 4 && r2.right <= r1.left + 2
      };
    })()`);
    check(assetCard.has, '项目档案里设备与账号合并成一张「设备与账号」卡');
    check(!assetCard.titles.some(t => /^硬件资产（/.test(t)) && !assetCard.titles.some(t => /^账号资产（/.test(t)),
      '不再有分开的「硬件资产」「账号资产」两张卡：' + JSON.stringify(assetCard.titles));
    check(/2 台设备 · 3 个账号/.test(assetCard.pill), '卡片头写清台数与账号数：' + assetCard.pill);

    const dev1 = assetCard.blocks.find(b => b.model === 'ADS-X3 VM');
    const dev2 = assetCard.blocks.find(b => b.model === 'NIPS-2000');
    check(dev1 && dev1.accs.join(',') === 'ADS3-X3 VM 管理台,ADS 只读',
      '第一台设备下面直接列出它的 2 个账号：' + (dev1 && dev1.accs.join(' / ')));
    check(dev2 && dev2.accs.length === 0 && dev2.none, '没有账号的设备给出「还没有账号」+ 就地登记入口');
    check(dev1 && dev1.addAsset === 'as1', '设备行的「+ 账号」带上该设备 id，登记时自动挂到这台设备');
    /* 维保截至时间直接写在设备行上：现场最常问「这台还保到什么时候」 */
    check(dev1 && dev1.svc && /^维保至 \d{4}-\d{2}-\d{2}$/.test(dev1.svc.txt),
      '设备行显示维保截至日期：' + JSON.stringify(dev1 && dev1.svc));
    check(dev1 && /text-orange/.test(dev1.svc.cls) && /还剩 \d+ 天/.test(dev1.svc.tip),
      '90 天内到期标橙、悬停给出剩余天数：' + JSON.stringify(dev1 && dev1.svc));
    check(dev2 && dev2.svc && dev2.svc.txt === '维保期未设置' && /text-orange/.test(dev2.svc.cls),
      '维保中却没填到期日的设备明确写「维保期未设置」，不留空白：' + JSON.stringify(dev2 && dev2.svc));

    check(dev1 && dev1.exps.length === 1 && /2027-01-31/.test(dev1.exps[0]),
      '90 天内到期的账号在行内提示到期日：' + JSON.stringify(dev1 && dev1.exps));
    const orphanBlock = assetCard.blocks.find(b => b.orphan);
    check(orphanBlock && orphanBlock.exps.length === 0,
      '远期到期（2029 年）不占行内宽度，交给账号详情与「到期与续期」');

    const orphan = assetCard.blocks.find(b => b.orphan);
    check(orphan && /堡垒机/.test(JSON.stringify(orphan.accs)), '没挂设备的账号收在「未关联设备的账号」分组里');

    /* 账号行直接把登录地址摊出来：现场要的是「登哪个地址、用哪个账号」，不该再点进详情找 */
    const accUrls = [].concat.apply([], assetCard.blocks.map(b => b.urls));
    const admin = accUrls.find(u => u.plat === 'ADS3-X3 VM 管理台');
    const readonly = accUrls.find(u => u.plat === 'ADS 只读');
    check(admin && admin.url === 'https://10.20.1.21', '账号行显示登录地址（完整地址挂在按钮上）：' + JSON.stringify(admin));
    check(admin && admin.urlText === '10.20.1.21', '展示时省掉协议头，省出宽度给用户名和状态：' + (admin && admin.urlText));
    check(readonly && readonly.none && readonly.url === '', '没填地址的账号明确写「未填登录地址」，不留空白让人猜');

    const openUrl = await ev(`(() => {
      const btn = document.querySelector('.acc-url[data-url="https://10.20.1.21"]');
      let opened = '';
      const raw = window.open;
      window.open = u => { opened = u; return null; };
      btn.click();
      window.open = raw;
      return opened;
    })()`);
    check(openUrl === 'https://10.20.1.21', '点账号行上的地址能直接打开登录页：' + openUrl);

    /* 账号行只占一行：字段用 1px 竖线元素分隔（不是 · 这类字符，口令里出现什么字符都不会混淆） */
    const row0 = assetCard.accRows[0] || { parts: [], spread: 99, seps: 0, text: '' };
    const idxOf = cls => row0.parts.findIndex(p => (' ' + p.cls + ' ').indexOf(' ' + cls + ' ') >= 0);
    check(assetCard.accRows.length > 0 && assetCard.accRows.every(r => r.spread <= 3),
      '账号信息只占一行（不再拆成两行）：' + JSON.stringify(assetCard.accRows.map(r => r.spread)));
    check(idxOf('acc-type') >= 0 && idxOf('acc-type') < idxOf('acc-plat') && idxOf('acc-type') < idxOf('acc-user'),
      '账号类型排在平台与账号前面：' + row0.parts.map(p => p.txt).join(' / '));
    check(row0.seps >= 3 && row0.text.indexOf('·') < 0,
      '字段之间用竖线元素分隔，正文里不再混用 · 字符：竖线 ' + row0.seps + ' 条');
    const idxUrl = row0.parts.findIndex(p => (' ' + p.cls + ' ').indexOf(' acc-url ') >= 0);
    /* 中间隔着一个竖线元素，所以下标差 2；没有权限角色时就紧跟在账号后面 */
    const urlAfter = idxOf('acc-role') >= 0 ? idxOf('acc-role') + 2 : idxOf('acc-user') + 2;
    check(idxUrl > 0 && idxUrl === urlAfter,
      '登录地址紧接着账号 / 权限角色，不再被甩到行尾：' + row0.parts.map(p => p.txt).join(' / '));
    check(assetCard.devBtn && assetCard.devBtn.txt === '登记账号' && !assetCard.devBtn.ghost,
      '设备行的「登记账号」是有边框的按钮、文案完整（不再和同行「N 个账号」计数长得一样）：' + JSON.stringify(assetCard.devBtn));

    check(assetCard.sameRowParent && assetCard.sideBySide,
      '设备与账号和「问题 / 待办 / 备忘」并排在同一行（左右两栏），不再各占一整行');
    await send('Emulation.clearDeviceMetricsOverride');
    await settle();

    /* 两张卡片右上角都要有快捷新增：进展表的「+ 记安排」「问题 / 待办 / 备忘」的「+ 记待办」，
     * 和下方资产卡的「+ 登记设备」一致。安排卡片已升级成全宽进展表，不在 detail-panels 内。 */
    const quick = await ev(`(() => {
      const heads = Array.from(document.querySelectorAll('.detail-panels .card .mini-head, #projectProgressCard .mini-head'));
      const find = txt => heads.find(h => ((h.querySelector('.mini-title') || {}).textContent || '').indexOf(txt) >= 0);
      const planHead = find('工作安排进展表'), logHead = find('问题 / 待办 / 备忘');
      const planBtn = planHead && planHead.querySelector('[data-action="new-plan"]');
      const logBtn = logHead && logHead.querySelector('[data-action="new-log"]');
      const acts = planHead && planHead.querySelector('.mini-acts');
      return {
        plan: !!planBtn, log: !!logBtn,
        planText: planBtn ? planBtn.textContent.trim() : '',
        logText: logBtn ? logBtn.textContent.trim() : '',
        planProject: planBtn ? planBtn.dataset.project : '',
        logKind: logBtn ? logBtn.dataset.kind : '',
        logProject: logBtn ? logBtn.dataset.project : '',
        pillInside: !!acts && !!acts.querySelector('.count-pill')
      };
    })()`);
    check(quick.plan && quick.log, '「工作安排进展表」「问题 / 待办 / 备忘」都有快捷新增入口');
    check(/记安排/.test(quick.planText) && /记待办/.test(quick.logText),
      '按钮文案：' + quick.planText + ' / ' + quick.logText);
    check(quick.pillInside, '数量与新增按钮在同一行右侧');
    check(quick.planProject === 'p2' && quick.logProject === 'p2', '两个入口都带上了当前项目 p2');
    check(quick.logKind === 'todo', '待办入口预置 kind=todo（可在弹窗里改成问题 / 备忘）');

    await ev(`document.querySelector('#projectProgressCard [data-action="new-plan"]').click()`);
    const qp = await ev(`({ open: !!document.getElementById('formPlan'),
      project: (document.querySelector('#formPlan input[name="projectId"]') || {}).value || '' })`);
    check(qp.open && qp.project === 'p2', '点「+ 记安排」直接打开新增安排并带出项目 p2（' + qp.project + '）');
    await ev(`closeModal()`);

    await ev(`document.querySelector('.detail-panels [data-action="new-log"]').click()`);
    const ql = await ev(`({ open: !!document.getElementById('formLogEdit'),
      kind: (document.querySelector('#formLogEdit select[name="kind"]') || {}).value || '',
      project: (document.querySelector('#formLogEdit select[name="projectId"]') || {}).value || '' })`);
    check(ql.open && ql.kind === 'todo' && ql.project === 'p2',
      '点「+ 记待办」打开新增待办，类型 todo 与项目 p2 都已带出');
    await ev(`closeModal()`);

    await ev(`document.querySelector('.detail-actions [data-action="project-back-table"]').click()`);
    const t3 = await ev(`({ view: state.projectView, rows: document.querySelectorAll('.project-table tbody tr').length,
      detail: !!document.querySelector('.detail-head') })`);
    check(t3.view === 'table' && t3.rows === 3 && !t3.detail, '点击返回后回到表格总览');

    await ev(`document.querySelector('[data-action="project-status"][data-value="done"]').click()`);
    const t4 = await ev(`({ rows: document.querySelectorAll('.project-table tbody tr').length,
      status: state.projectStatus })`);
    check(t4.status === 'done' && t4.rows === 1, '按状态筛选：已结项只剩 1 行');
    await ev(`document.querySelector('[data-action="project-status"][data-value="all"]').click()`);

    await ev(`openEntity('project', 'p1')`);
    const t5 = await ev(`({ view: state.projectView, id: state.selectedProjectId,
      name: (document.querySelector('.detail-name') || {}).textContent || '' })`);
    check(t5.view === 'detail' && t5.id === 'p1' && /莲湾中心医院/.test(t5.name),
      '从其它页面跳转项目时直接进入完整档案');

    /* 用户反馈：打开某项目详情后，来回切换左侧导航标签，右侧仍停在旧详情、像没刷新。
     * 期望：从左侧导航重新进入「项目档案」时回到表格总览。 */
    await ev(`document.querySelector('.nav-item[data-view="calendar"]').click()`);
    const navAway = await ev(`({ view: state.view })`);
    check(navAway.view === 'calendar', '从项目详情切到左侧「工作安排」');
    await ev(`document.querySelector('.nav-item[data-view="projects"]').click()`);
    const navBack = await ev(`({ view: state.view, pv: state.projectView,
      rows: document.querySelectorAll('.project-table tbody tr').length,
      detail: !!document.querySelector('.detail-head') })`);
    check(navBack.view === 'projects' && navBack.pv === 'table' && navBack.rows === 3 && !navBack.detail,
      '切回「项目档案」回到表格总览，不再停留在上次打开的项目详情');
    await ev(`document.querySelector('.nav-item[data-view="projects"]').click()`);
    const navAgain = await ev(`({ pv: state.projectView, detail: !!document.querySelector('.detail-head') })`);
    check(navAgain.pv === 'table' && !navAgain.detail, '连续点「项目档案」仍保持表格（来回切换不会卡在详情）');

    /* goto 到项目档案：带 select-project 展开详情，不带则回表格 */
    await ev(`(() => { const b = document.createElement('button');
      b.dataset.action = 'goto'; b.dataset.view = 'projects'; b.dataset.selectProject = 'p1';
      document.body.appendChild(b); b.click(); b.remove(); })()`);
    const gotoDetail = await ev(`({ pv: state.projectView, id: state.selectedProjectId,
      detail: !!document.querySelector('.detail-head') })`);
    check(gotoDetail.pv === 'detail' && gotoDetail.id === 'p1' && gotoDetail.detail,
      'goto 带 select-project 时展开对应项目详情');
    await ev(`(() => { const b = document.createElement('button');
      b.dataset.action = 'goto'; b.dataset.view = 'projects';
      document.body.appendChild(b); b.click(); b.remove(); })()`);
    const gotoTable = await ev(`({ pv: state.projectView, detail: !!document.querySelector('.detail-head') })`);
    check(gotoTable.pv === 'table' && !gotoTable.detail, 'goto 不带项目时回到表格总览');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n项目两级视图回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
