/* 项目档案「设备与账号」：一台设备一张卡平铺、账号挂在卡里、状态 chips 点击过滤。
 * 原来上下两块（实施进度看板 + 设备账号列表）合成一块，旧看板不再单独存在。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8886, CDP = 9392;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projassets-'));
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
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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
    await ev(`window.__psErr = [];
      window.addEventListener('error', e => window.__psErr.push(String(e.message || e)));
      window.addEventListener('unhandledrejection', e => window.__psErr.push(String((e.reason && e.reason.message) || e.reason)));`);

    const made = await ev(`(() => {
      const mk = (id, pid, sn, stage, hash) => ({
        id, projectId: pid, sn, model: '型号-' + sn, brand: '测试品牌', category: '安全设备',
        assetNo: '', quantity: 1, stage, stageAt: todayKey(), arrivedAt: '', mountedAt: '',
        liveAt: '', acceptedAt: '', acceptNo: '', warrantyMonths: 0, stopReason: '', stoppedAt: '',
        stageLog: [], hash: hash || '', location: '机房A', firmware: '', ip: '', swVersion: '',
        sigVersion: '', licType: '', svcLevel: '', warrantyStart: '', warrantyEnd: '',
        owner: '', note: '', licenses: []
      });
      const acc = (id, pid, aid, plat, user, status, expireDate, credential) => ({
        id, projectId: pid, assetId: aid, platform: plat, username: user, accountType: '管理员',
        role: 'admin', url: 'https://' + id + '.test/login', status, expireDate: expireDate || '',
        owner: '', note: '', credential: credential || ''
      });
      DATA = finalizeData(normalize({
        projects: [
          { id: 'ps1', name: '设备项目一', code: 'PS-001', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户甲' } },
          { id: 'ps2', name: '设备项目二', code: 'PS-002', status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '客户乙' } }
        ],
        people: [], plans: [], logs: [], tickets: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true,
        assets: [
          mk('a1', 'ps1', 'SN-A1', 'toArrive', 'A1B2-C3D4-E5F6-7A8B'),
          mk('a2', 'ps1', 'SN-A2', 'toMount'),
          mk('a3', 'ps1', 'SN-A3', 'warranty'),
          Object.assign(mk('a4', 'ps1', 'SN-A4', 'stopped'), { stopReason: 'retire', stoppedAt: todayKey() }),
          mk('b1', 'ps2', 'SN-B1', 'installing')
        ],
        accounts: [
          acc('c1', 'ps1', 'a1', '华为云', 'admin', 'active', '', 'tok-9f2a'),
          acc('c2', 'ps1', 'a1', '边界防火墙', 'ops', 'disabled', ''),
          acc('c3', 'ps1', '', '旧系统', 'legacy', 'active', ''),
          acc('c4', 'ps2', 'b1', '客户平台', 'cust', 'active', '')
        ]
      }));
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'ps1'; render();
      return { assets: DATA.assets.length, accounts: DATA.accounts.length, projects: DATA.projects.length };
    })()`);
    check(made.assets === 5 && made.accounts === 4 && made.projects === 2, '测试数据就位（2 个项目 / 5 台设备 / 4 个账号）');
    await settle(600);

    const nav = await ev(`(() => {
      const items = Array.from(document.querySelectorAll('#projectNav [data-target]')).map(b => b.dataset.target);
      const label = (document.querySelector('#projectNav [data-target="pdAssets"] span') || {}).textContent || '';
      return { items, hasAssets: items.indexOf('pdAssets') >= 0, hasStage: items.indexOf('pdStageBoard') >= 0, label };
    })()`);
    check(nav.hasAssets && nav.label === '设备与账号', '项目档案导航含「设备与账号」版块：' + nav.items.join(','));
    check(!nav.hasStage, '旧的「实施进度」版块已撤掉');

    const board = await ev(`(() => {
      const el = document.getElementById('pdAssets');
      if (!el) return { none: true };
      const cards = Array.from(el.querySelectorAll('.pab-card'));
      const wrap = el.querySelector('.pab-cards');
      const cardOf = sn => {
        const c = cards.find(x => ((x.querySelector('.pab-sn') || {}).textContent || '').trim() === sn);
        if (!c) return null;
        return {
          accs: Array.from(c.querySelectorAll('.pab-acc')).map(r => ({
            plat: ((r.querySelector('.pab-acc-plat') || {}).textContent || '').trim(),
            user: ((r.querySelector('.pab-acc-user') || {}).textContent || '').trim(),
            tag: ((r.querySelector('.pab-acc-tag') || {}).textContent || '').trim()
          })),
          none: !!c.querySelector('.pab-acc-none'),
          days: ((c.querySelector('.pab-days') || {}).textContent || '').trim(),
          hash: ((c.querySelector('.pab-hash .mono') || {}).textContent || '').trim(),
          hashEmpty: !!c.querySelector('.pab-ids.is-empty'),
          copyBtns: c.querySelectorAll('[data-action="copy-sn-hash"]').length,
          accCopyBtns: c.querySelectorAll('[data-action="copy-account-cred"]').length
        };
      };
      return {
        stats: el.querySelectorAll('.pab-stat').length,
        cards: cards.length,
        gridCols: wrap ? getComputedStyle(wrap).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        stages: cards.map(c => ((c.querySelector('.pab-stage .tag') || {}).textContent || '').trim()),
        sn: cards.map(c => ((c.querySelector('.pab-sn') || {}).textContent || '').trim()),
        a1: cardOf('SN-A1'), a2: cardOf('SN-A2'), a4: cardOf('SN-A4'),
        orphan: (el.querySelector('.pab-orphan') || {}).textContent || '',
        head: ((el.querySelector('.mini-title') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
        hasLoc: /机房A/.test(el.textContent),
        empties: el.querySelectorAll('.kb-empty').length,
        text: el.textContent,
        navNum: (document.querySelector('#projectNav [data-target="pdAssets"] .pd-nav-num') || {}).textContent || ''
      };
    })()`);
    check(!board.none, '项目档案显示「设备与账号」看板');
    check(board.stats === 7, '状态 chips = 全部 + 五个阶段 + 已停用（0 台也列出来，能看出分布）：' + board.stats);
    check(board.cards === 4 && board.gridCols >= 2,
      '一台设备一张卡平铺成网格（' + board.cards + ' 张 / ' + board.gridCols + ' 列）');
    check(board.stages.join(',') === '待到货,待上架,维保中,已停用', '每张卡右上角写着它现在的状态：' + board.stages.join(','));
    check(board.sn.join(',') === 'SN-A1,SN-A2,SN-A3,SN-A4', '卡片按状态先后排，停用排最后：' + board.sn.join(','));
    check(!!board.a1 && board.a1.accs.length === 2, '账号挂在它那台设备的卡里（SN-A1 有 2 个账号）');
    check(!!board.a1 && board.a1.accs[0].plat === '华为云' && board.a1.accs[0].user === 'admin',
      '账号行显示平台 + 账号：' + (board.a1 ? board.a1.accs.map(x => x.plat + '/' + x.user).join(',') : ''));
    check(!!board.a1 && board.a1.accs[1].tag === '停用', '停用账号在卡里带药丸标记（不用点开才知道）');
    check(!!board.a2 && board.a2.none && board.a2.accs.length === 0, '没账号的设备卡上直接给「登记第一个」入口');
    check(/旧系统/.test(board.orphan) && /未关联设备的账号/.test(board.orphan), '没挂设备的账号单独一条，不会丢');
    check(!/客户平台/.test(board.text) && !/SN-B1/.test(board.text), '其它项目的设备与账号不进本项目看板');
    check(/4 台设备 · 3 个账号/.test(board.head), '卡片头计数按本项目算：' + board.head);
    check(String(board.navNum).trim() === '4', '导航条计数为 4 台设备：' + board.navNum);
    check(board.hasLoc, '卡片带上品牌 / 位置等副信息');

    /* ---------- HASH 摊在卡上；SN+HASH / 账号+密码 一键复制 ---------- */
    check(board.a1 && board.a1.hash === 'A1B2-C3D4-E5F6-7A8B' && !board.a1.hashEmpty,
      '卡片上摊出设备指纹 HASH：' + (board.a1 ? board.a1.hash : ''));
    check(board.a2 && board.a2.hashEmpty && /未登记/.test(board.a2.hash),
      '没登记 HASH 的卡直说「未登记」，不拿 SN 冒充：' + (board.a2 ? board.a2.hash : ''));
    check(board.a1 && board.a1.copyBtns === 1 && board.a1.accCopyBtns === 2,
      '每张卡一枚 SN+HASH 复制、每个账号一枚账号密码复制：' +
      (board.a1 ? board.a1.copyBtns + ' / ' + board.a1.accCopyBtns : ''));

    const copied = await ev(`(async () => {
      const oldCopy = window.copyText;
      window.__copied = []; window.__copiedMsg = [];
      window.copyText = (t, msg) => { window.__copied.push(t); window.__copiedMsg.push(msg || ''); };
      const q = s => document.querySelector(s);
      q('#pdAssets [data-action="copy-sn-hash"][data-id="a1"]').click();
      q('#pdAssets [data-action="copy-account-cred"][data-id="c1"]').click();
      q('#pdAssets [data-action="copy-sn-hash"][data-id="a2"]').click();
      q('#pdAssets [data-action="copy-account-cred"][data-id="c2"]').click();
      await new Promise(r => setTimeout(r, 120));
      window.copyText = oldCopy;
      return { texts: window.__copied, msgs: window.__copiedMsg };
    })()`);
    check(copied.texts[0] === 'SN：SN-A1\nHASH：A1B2-C3D4-E5F6-7A8B',
      '点一下把 SN 和 HASH 一起复制走：' + JSON.stringify(copied.texts[0]));
    check(copied.texts[1] === '平台：华为云\n账号：admin\n密码：tok-9f2a',
      '账号那一行能把账号和密码一起复制（' + copied.texts[1].split('\n').length + ' 行）');
    check(copied.texts[2] === 'SN：SN-A2' && /没登记 HASH/.test(copied.msgs[2]),
      '没 HASH 时只复制 SN，并在提示里说清楚：' + JSON.stringify(copied.msgs));
    check(copied.texts[3] === '平台：边界防火墙\n账号：ops' && /没登记密码/.test(copied.msgs[3]),
      '账号没密码时只复制账号，不粘出一行空的「密码：」：' + JSON.stringify(copied.texts[3]));

    /* 详情弹窗里也有同一对按钮：卡片窄，字段多的时候还是会点进来看 */
    const detailBtns = await ev(`(async () => {
      openAssetDetail('a1');
      await new Promise(r => setTimeout(r, 160));
      const assetBtn = !!document.querySelector('.modal [data-action="copy-sn-hash"][data-id="a1"]');
      closeModal({ hard: true });
      openAccountDetail('c1');
      await new Promise(r => setTimeout(r, 160));
      const accBtn = !!document.querySelector('.modal [data-action="copy-account-cred"][data-id="c1"]');
      closeModal({ hard: true });
      return { assetBtn, accBtn };
    })()`);
    check(detailBtns.assetBtn && detailBtns.accBtn, '设备详情 / 账号详情弹窗里也有这两枚复制按钮');

    const copyHint = await ev(`(() => {
      const t = (document.querySelector('#pdAssets .hint-bar') || {}).textContent || '';
      return { sn: t.indexOf('SN + HASH') >= 0, acc: t.indexOf('账号 + 密码') >= 0 };
    })()`);
    check(copyHint.sn && copyHint.acc, '看板底部说明写清两枚复制按钮各带走什么：' + JSON.stringify(copyHint));

    /* ---------- 状态 chips 点击过滤 ---------- */
    const filt1 = await ev(`(() => {
      const q = s => document.querySelector(s);
      q('#pdAssets .pab-stat[data-value="toArrive"]').click();
      const el = q('#pdAssets');
      return { cards: el.querySelectorAll('.pab-card').length,
        sn: Array.from(el.querySelectorAll('.pab-sn')).map(x => x.textContent.trim()),
        on: Array.from(document.querySelectorAll('#pdAssets .pab-stat.is-on')).map(b => b.dataset.value),
        accs: el.querySelectorAll('.pab-acc').length,
        hint: (el.querySelector('.hint-bar') || {}).textContent || '' };
    })()`);
    check(filt1.cards === 1 && filt1.sn.join(',') === 'SN-A1', '点「待到货」只看这个状态（1 台）');
    check(filt1.accs === 2, '过滤后卡里的账号跟着设备一起留下（2 个）');
    check(filt1.on.length === 1 && filt1.on[0] === 'toArrive', '被点的 chip 高亮，其余不高亮');
    check(/正在只看/.test(filt1.hint) && /待到货/.test(filt1.hint), '底部说明写着正在只看哪个状态：' + filt1.hint.slice(0, 24));

    const filt2 = await ev(`(() => {
      const q = s => document.querySelector(s);
      q('#pdAssets .pab-stat[data-value="toArrive"]').click();   // 再点一次 = 取消
      const el = q('#pdAssets');
      return { cards: el.querySelectorAll('.pab-card').length,
        on: Array.from(el.querySelectorAll('.pab-stat.is-on')).map(b => b.dataset.value),
        orphan: !!el.querySelector('.pab-orphan') };
    })()`);
    check(filt2.cards === 4 && filt2.on.join(',') === '', '再点同一个 chip 回到全部（4 张卡，高亮回到「全部」）');
    check(filt2.orphan, '回到全部时「未关联设备的账号」也回来');

    const filt3 = await ev(`(() => {
      const q = s => document.querySelector(s);
      q('#pdAssets .pab-stat[data-value="stopped"]').click();
      const el = q('#pdAssets');
      const out = { sn: Array.from(el.querySelectorAll('.pab-sn')).map(x => x.textContent.trim()),
        days: ((el.querySelector('.pab-days') || {}).textContent || '').trim(),
        go: el.querySelectorAll('[data-action="stage-advance"]').length,
        orphan: !!el.querySelector('.pab-orphan') };
      q('#pdAssets .pab-stat-all').click();
      out.back = q('#pdAssets').querySelectorAll('.pab-card').length;
      return out;
    })()`);
    check(filt3.sn.join(',') === 'SN-A4', '「已停用」能单独筛出来：' + filt3.sn.join(','));
    check(/已停用 · 退役/.test(filt3.days), '停用设备写清原因，不再算「已 N 天」：' + filt3.days);
    check(filt3.go === 0, '停用设备不给「标记完成」，避免把停用设备又推回流程');
    check(!filt3.orphan, '筛状态时不把未关联账号混进来');
    check(filt3.back === 4, '点「全部」恢复 4 张卡');

    const filt4 = await ev(`(() => {
      const q = s => document.querySelector(s);
      q('#pdAssets .pab-stat[data-value="toAccept"]').click();    // 0 台的状态
      const el = q('#pdAssets');
      const empty = el.querySelector('.empty');
      const out = { cards: el.querySelectorAll('.pab-card').length, empty: empty ? empty.textContent : '' };
      q('#pdAssets .pab-stat-all').click();
      out.back = q('#pdAssets').querySelectorAll('.pab-card').length;
      return out;
    })()`);
    check(filt4.cards === 0 && /待验收/.test(filt4.empty) && /没有设备/.test(filt4.empty),
      '过滤到 0 台的状态显示空态而不是空白：' + filt4.empty.slice(0, 22));
    check(filt4.back === 4, '点「全部」恢复 4 张卡');

    /* ---------- 卡片上的三个操作 ---------- */
    const acts = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.pab-card')).find(c =>
        ((c.querySelector('.pab-sn') || {}).textContent || '').trim() === 'SN-A1');
      if (!card) return null;
      return {
        add: !!card.querySelector('[data-action="new-account"]'),
        addAsset: (card.querySelector('[data-action="new-account"]') || {}).dataset.asset,
        edit: !!card.querySelector('[data-action="edit-asset"]'),
        accEdit: card.querySelectorAll('[data-action="edit-account"]').length,
        go: !!card.querySelector('[data-action="stage-advance"]')
      };
    })()`);
    check(!!acts && acts.add && acts.addAsset === 'a1', '卡片右下角能直接给这台设备登记账号（asset 已带出）');
    check(!!acts && acts.edit && acts.accEdit === 2, '卡片上有编辑设备、编辑账号的入口');
    check(!!acts && acts.go, '推进阶段的按钮还在卡片右下角');

    /* 卡里的账号铅笔：直接编辑这个账号，不改归属 */
    const accEdit = await ev(`(() => {
      const b = document.querySelector('#pdAssets .pab-acc-edit[data-id="c2"]');
      if (!b) return false;
      b.click(); return true;
    })()`);
    await settle(400);
    const accForm = await ev(`(() => {
      const f = document.getElementById('formAccount');
      if (!f) return { open: false };
      return { open: true, asset: (f.querySelector('[name="assetId"]') || {}).value || '',
        plat: (f.querySelector('[name="platform"]') || {}).value || '' };
    })()`);
    check(accEdit && accForm.open && accForm.plat === '边界防火墙' && accForm.asset === 'a1',
      '卡里点账号铅笔能编辑该账号，设备归属仍是这台：' + JSON.stringify(accForm));
    await ev(`closeModal()`);
    await settle(300);

    const opened = await ev(`(() => {
      const b = document.querySelector('#pdAssets [data-action="stage-advance"]');
      if (!b) return false;
      b.click(); return true;
    })()`);
    await settle(400);
    const modal = await ev(`!!document.getElementById('formStage')`);
    check(opened && modal, '卡片的「标记完成」能打开阶段推进弹窗');
    await ev(`(() => { const b = document.querySelector('#modal [data-action="close-modal"]'); if (b) b.click(); return true; })()`);
    await settle(300);

    /* 窄屏：卡片收成一列，不横向撑破页面 */
    await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 1000, deviceScaleFactor: 1, mobile: false });
    await settle(400);
    const narrow = await ev(`(() => {
      const wrap = document.querySelector('#pdAssets .pab-cards');
      const el = document.getElementById('pdAssets');
      const cards = Array.from(document.querySelectorAll('#pdAssets .pab-card')).map(c => Math.round(c.getBoundingClientRect().width));
      return { cols: wrap ? getComputedStyle(wrap).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        minW: cards.length ? Math.min.apply(null, cards) : 0,
        overflow: el ? el.scrollWidth - el.clientWidth : -1 };
    })()`);
    check(narrow.cols >= 1 && narrow.minW >= 220 && narrow.overflow <= 1,
      '窄屏（760px）卡片不被压扁、也不横向溢出：' + narrow.cols + ' 列 / 最窄 ' + narrow.minW + 'px / 溢出 ' + narrow.overflow + 'px');
    await send('Emulation.clearDeviceMetricsOverride');
    await settle(300);

    /* 换项目：过滤要收回，否则新项目会被上一个项目的状态筛成空的 */
    await ev(`(() => { state.selectedProjectId = 'ps2'; render(); return true; })()`);
    await settle(500);
    const other = await ev(`(() => {
      const el = document.getElementById('pdAssets');
      return { text: el ? el.textContent : '', cards: el ? el.querySelectorAll('.pab-card').length : -1,
        filter: state.pdAssetFilter,
        on: Array.from(document.querySelectorAll('#pdAssets .pab-stat.is-on')).map(b => b.dataset.value) };
    })()`);
    check(other.cards === 1 && /SN-B1/.test(other.text) && !/SN-A1/.test(other.text), '切换项目后只看该项目的设备');
    check(/客户平台/.test(other.text), '账号也按项目隔离：另一项目的账号跟着它的设备出现');
    check(other.filter === '' && other.on.join(',') === '', '换项目自动把状态过滤收回「全部」');

    await ev(`(() => { state.view='assets'; state.assetTab='assets'; render(); return true; })()`);
    await settle(500);
    const seg = await ev(`Array.from(document.querySelectorAll('.seg button')).map(b => b.textContent.trim()).filter(t => /硬件设备|实施进度|账号资产|到期与续期/.test(t))`);
    check(seg.some(t => /硬件设备/.test(t)) && !seg.some(t => /实施进度/.test(t)), '资产台账不再有「实施进度」页：' + seg.join(' / '));

    const errors = await ev(`window.__psErr || []`);
    check(!errors.length, '全程没有未捕获异常：' + JSON.stringify(errors));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message ? e.message : e));
  } finally {
    console.log('\n==============================');
    console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  }
})();
