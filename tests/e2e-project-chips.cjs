/* 项目详情页 chips 改为弹窗查看 + 项目列表去掉统计栏/状态筛选/复制按钮。
 * 用户反馈：「都去掉」「这些可点击的 不要都是点了后直接跳转 而是直接弹出查看」。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8963, CDP = 8968;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projchips-'));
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

    /* ---------- 种子：2 个项目，p1 下挂问题/待办/备忘/支持单/知识/资产/人员 ---------- */
    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '甲项目', code: 'J-001', manager: '唐绍庆', status: 'active', color: COLORS[0],
            client: { company: '广发银行' } },
          { id: 'p2', name: '乙项目', code: 'Y-002', manager: '陈磊', status: 'done', color: COLORS[1],
            client: { company: '星海集团' } }
        ],
        people: [{ id: 'pe1', name: '唐绍庆' }, { id: 'pe2', name: '陈磊' }],
        plans: [{ id: 'pl1', projectId: 'p1', date: '2026-11-18', period: 'morning', title: '联调', status: 'todo' }],
        logs: [
          { id: 'i1', projectId: 'p1', kind: 'issue', title: '接口报错', status: 'open', date: '2026-11-18' },
          { id: 'i2', projectId: 'p1', kind: 'issue', title: '已修复问题', status: 'resolved', date: '2026-11-10' },
          { id: 'i3', projectId: 'p2', kind: 'issue', title: '乙的问题', status: 'open', date: '2026-11-18' },
          { id: 't1', projectId: 'p1', kind: 'todo', title: '备份配置', status: 'open', date: '2026-11-18' },
          { id: 'm1', projectId: 'p1', kind: 'note', title: '备忘一条', status: 'open', date: '2026-11-18' }
        ],
        tickets: [{ id: 'tk1', projectId: 'p1', no: 'T-1', title: '厂商单', status: 'open', vendor: '某厂商' }],
        knowledge: [{ id: 'k1', projectId: 'p1', title: '排障手册', category: 'case', updatedAt: 100 }],
        assets: [
          { id: 'a1', projectId: 'p1', model: 'WAF-100', sn: 'SN1', hash: 'HASH-ABC', stage: 'toMount',
            location: '机房A', ip: '10.0.0.1', warrantyEnd: '2026-11-20' },
          { id: 'a2', projectId: 'p2', model: 'FW-200', sn: 'OTHER-SN', hash: 'OTHER-HASH' }
        ],
        accounts: [{ id: 'ac1', projectId: 'p1', assetId: 'a1', platform: 'WAF 控制台', accountType: '管理员',
          username: 'admin', credential: 'Pwd@2026', url: 'https://waf.test', role: '管理员', status: 'active',
          expireDate: '2027-05-01' }],
        batches: [], logsExtra: [], attachments: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'project';
      state.projectStatus = 'all'; state.projectKeyword = ''; state.projectClient = null;
      render();
    })()`);
    await settle();
    const seeded = await ev(`DATA.projects.length + '/' + DATA.logs.length`);
    check(seeded === '2/5', '隔离数据注入：2 个项目 / 5 条记录（实际 ' + seeded + '）');

    /* ---------- 1. 项目列表页：统计栏 / 状态筛选 / 复制按钮都去掉 ---------- */
    const tableUi = await ev(`(() => ({
      stats: !!document.querySelector('#content .person-stats'),
      statusBtns: document.querySelectorAll('#content [data-action="project-status"]').length,
      copyBtn: !!document.querySelector('#content [data-action="copy-project-list"]'),
      dimBtns: document.querySelectorAll('#content [data-action="project-dim"]').length,
      search: !!document.querySelector('#content #projectSearch'),
      rows: document.querySelectorAll('.project-table tbody tr').length
    }))()`);
    check(!tableUi.stats, '列表页顶部统计栏已去掉');
    check(tableUi.statusBtns === 0, '列表页状态筛选按钮（全部/进行中/暂停/已结项）已去掉');
    check(!tableUi.copyBtn, '列表页「复制当前列表」按钮已去掉');
    check(tableUi.dimBtns === 3 && tableUi.search, '维度切换（按项目/按客户/按项目经理）与搜索框保留');
    check(tableUi.rows === 2, '项目表格仍正常渲染 2 行');
    await ev(`state.projectDim='client'; render()`); await settle();
    const clientUi = await ev(`(() => ({
      stats: !!document.querySelector('#content .person-stats'),
      copyBtn: !!document.querySelector('#content [data-action="copy-client-list"]'),
      cards: document.querySelectorAll('.client-card').length
    }))()`);
    check(!clientUi.stats && !clientUi.copyBtn && clientUi.cards > 0, '客户维度同样去掉统计栏与复制按钮、卡片正常');
    await ev(`state.projectDim='manager'; render()`); await settle();
    const mgrUi = await ev(`(() => ({
      stats: !!document.querySelector('#content .person-stats'),
      copyBtn: !!document.querySelector('#content [data-action="copy-client-list"]'),
      cards: document.querySelectorAll('.mgr-card').length
    }))()`);
    check(!mgrUi.stats && !mgrUi.copyBtn && mgrUi.cards > 0, '经理维度同样去掉统计栏与复制按钮、卡片正常');
    await ev(`state.projectDim='project'; render()`); await settle();

    /* ---------- 2. 详情页：chips 与版块导航合并成一条 ---------- */
    await ev(`state.selectedProjectId='p1'; state.projectView='detail'; render()`); await settle();
    const nav = await ev(`(() => {
      const n = document.getElementById('projectNav');
      const items = Array.from(n.querySelectorAll('.pd-nav-item'));
      return {
        hasNav: !!n,
        chips: document.querySelectorAll('.detail-chips').length,
        labels: items.map(b => (b.querySelector('span') || {}).textContent || ''),
        nums: items.map(b => (b.querySelector('.pd-nav-num') || {}).textContent || ''),
        warn: !!n.querySelector('.pd-nav-item.has-warn'),
        contentPadTop: getComputedStyle(document.getElementById('content')).paddingTop
      };
    })()`);
    check(nav.hasNav, '详情页有一条版块导航');
    check(nav.chips === 0, '原来那排 chips（9 项安排 / 问题 2 / 0 台设备…）已经并进导航条，不再单占一行');
    check(nav.labels.length === 9, '导航条 9 个版块：' + nav.labels.join(' / '));
    check(nav.nums.filter((x, i) => i !== 2).every(x => x !== ''),
      '除纯文本的「档案信息」外，每一项都带数量（含 0，不是空着）：' + nav.nums.join(' / '));
    check(nav.nums[0] === '0%', '「概况」显示整体进度：' + nav.nums[0]);
    check(nav.nums[2] === '' || nav.nums[2] === '0', '「档案信息」是纯文本，要么不报数字要么 0：' + nav.nums[2]);
    /* 按标签取索引：版块增减时不用再数位置 */
    const numOf = label => nav.nums[nav.labels.indexOf(label)];
    check(numOf('安排进展') === '1', '「安排进展」= 本项目 1 条安排：' + numOf('安排进展'));
    check(numOf('问题与待办') === '4', '「问题与待办」= 本项目 4 条记录（问题/待办/备忘，乙项目的不混入）：' + numOf('问题与待办'));
    check(numOf('附件与知识') === '1', '「附件与知识」= 交付物 0 + 知识 1：' + numOf('附件与知识'));
    check(nav.warn, '有设备即将到期时「问题与待办」右上角有红点（原「到期 N 项」的提醒没丢）');
    check(nav.contentPadTop === '0px', '这一页仍是吸顶导航（内容区顶部内边距让给内容容器）');

    /* 点导航项：滚到版块，停在详情页 */
    const jump = await ev(`(() => {
      document.querySelector('.pd-nav-item[data-target="pdIssues"]').click();
      return { view: state.view, pv: state.projectView,
        active: (document.querySelector('.pd-nav-item.is-active') || {}).textContent || '' };
    })()`);
    /* 等平滑滚动真正停住再判高亮：固定 sleep 在滚动途中会判成上一块 */
    await ev(`(async () => {
      const c = document.getElementById('content');
      let last = -1;
      for (let i = 0; i < 80; i++) {
        await new Promise(r => setTimeout(r, 50));
        const cur = Math.round(c.scrollTop);
        if (cur === last) return true;
        last = cur;
      }
      return true;
    })()`);
    await sleep(160);
    const afterJump = await ev(`(() => {
      const c = document.getElementById('content'), nav = document.getElementById('projectNav');
      const el = document.getElementById('pdIssues');
      return { scrollTop: Math.round(c.scrollTop),
        top: Math.round(el.getBoundingClientRect().top - c.getBoundingClientRect().top),
        navBottom: Math.round(nav.getBoundingClientRect().bottom - c.getBoundingClientRect().top),
        active: (document.querySelector('.pd-nav-item.is-active') || {}).textContent || '' };
    })()`);
    check(jump.view === 'projects' && jump.pv === 'detail', '点导航项只滚页内，不跳视图');
    check(afterJump.scrollTop > 0 && afterJump.top >= afterJump.navBottom - 2 && afterJump.top <= afterJump.navBottom + 30,
      '目标版块停在吸顶条下方：版块顶 ' + afterJump.top + 'px / 导航底 ' + afterJump.navBottom + 'px');
    check(/问题与待办/.test(afterJump.active), '当前版块高亮为「问题与待办」：' + afterJump.active);

    /* 归档 / 支持单 / 到期仍在卡片底部；资产台账按反馈挪到卡片上方按钮区 */
    const moreKinds = ['archive', 'ticket', 'expiry'];
    const moreFound = await ev(`Array.from(document.querySelectorAll('.pd-more-row [data-action="project-chip"]')).map(b => b.dataset.kind)`);
    check(moreKinds.every(k => moreFound.indexOf(k) >= 0), '卡片底部保留归档/支持单/到期入口：' + moreFound.join(','));
    const assetTop = await ev(`(() => {
      const top = document.querySelector('#pdAssets .mini-acts [data-action="project-chip"][data-kind="assets"]');
      const bottom = document.querySelector('#pdAssets .pd-more-row [data-action="project-chip"][data-kind="assets"]');
      return { top: !!top, bottom: !!bottom, label: top ? top.textContent.trim() : '' };
    })()`);
    check(assetTop.top && !assetTop.bottom && /资产台账/.test(assetTop.label),
      '资产台账按钮在设备卡片上方按钮区，不再沉到底部：' + assetTop.label);
    for (const kind of moreKinds) {
      const r = await ev(`(() => {
        const b = document.querySelector('.pd-more-row [data-action="project-chip"][data-kind="${kind}"]');
        if (!b) return { ok:false };
        b.click();
        const layer = document.getElementById('modalLayer');
        return { ok: !layer.hidden, view: state.view, pv: state.projectView,
          title: (document.querySelector('#modal .modal-title')||{}).textContent||'',
          sub: (document.querySelector('#modal .modal-sub')||{}).textContent||'',
          rows: document.querySelectorAll('#modal .list-row').length,
          empty: !!document.querySelector('#modal .empty') };
      })()`);
      check(r.ok && r.view === 'projects' && r.pv === 'detail', kind + '：点开是弹窗，仍停在详情页');
      check(/甲项目/.test(r.title) && /共/.test(r.sub), kind + '：弹窗标题带项目名与条数：' + r.title);
      check(r.rows > 0 || r.empty, kind + '：弹窗有条目或空状态提示');
      if (kind === 'ticket') check(r.rows === 1, '支持单只列本项目的 1 张单');
      if (kind === 'archive') check(r.rows === 1, '问题归档只列本项目已解决的 1 条');
      await ev(`closeModal()`);
    }

    /* 资产台账：详情字段 + 弹窗内搜索 + 凭据显示，全部限定本项目 */
    const assetModal = await ev(`(() => {
      document.querySelector('#pdAssets .mini-acts [data-kind="assets"]').click();
      const box = document.getElementById('projectAssetResults');
      return {
        open: !document.getElementById('modalLayer').hidden,
        title: (document.querySelector('#modal .modal-title')||{}).textContent||'',
        sub: (document.querySelector('#modal .modal-sub')||{}).textContent||'',
        search: !!document.getElementById('projectAssetSearch'),
        rows: box ? box.querySelectorAll('.sr-row').length : 0,
        details: box ? box.querySelectorAll('.sr-detail').length : 0,
        copies: box ? Array.from(box.querySelectorAll('.sr-kv .cp-btn, .sr-kv-copy')).map(b => b.dataset.copy) : [],
        text: box ? box.textContent : ''
      };
    })()`);
    check(assetModal.open && /甲项目/.test(assetModal.title) && /资产台账/.test(assetModal.title),
      '资产台账从上方按钮点开，标题带项目名');
    check(assetModal.search && assetModal.sub.indexOf('共 2 条') >= 0, '弹窗顶部有搜索框，并报出当前项目共 2 条：' + assetModal.sub);
    check(assetModal.rows === 2 && assetModal.details === 2, '设备与账号各一条，均带详情字段');
    check(/SN1/.test(assetModal.text) && /HASH-ABC/.test(assetModal.text) &&
      /admin/.test(assetModal.text) && /凭据/.test(assetModal.text),
      '详情含 SN、HASH、账号与凭据字段：' + assetModal.text.slice(0, 120));
    check(!/OTHER-SN/.test(assetModal.text), '乙项目的设备不会串进甲项目的资产弹窗');
    check(['SN1', 'HASH-ABC', 'admin'].every(v => assetModal.copies.indexOf(v) >= 0) &&
      assetModal.copies.indexOf('Pwd@2026') < 0,
      '项目资产弹窗的字段也逐项可复制，凭据明文不进复制按钮：' + assetModal.copies.join(' | '));

    const searchBy = async kw => {
      await ev(`(() => { const i = document.getElementById('projectAssetSearch');
        i.value = ${JSON.stringify(kw)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(240);
      return ev(`(() => {
        const box = document.getElementById('projectAssetResults');
        return { rows: box.querySelectorAll('.sr-row').length, text: box.textContent,
          sub: (document.querySelector('#projectAssetSub')||{}).textContent||'',
          marks: box.querySelectorAll('.sr-hit').length };
      })()`);
    };
    const byHash = await searchBy('HASH-ABC');
    check(byHash.rows === 1 && /SN1/.test(byHash.text) && /匹配 1 \/ 2 条/.test(byHash.sub) && byHash.marks > 0,
      '按 HASH 搜索即时过滤、高亮命中并更新计数：' + byHash.sub);
    const byPlatform = await searchBy('WAF 控制台');
    check(byPlatform.rows === 1 && /admin/.test(byPlatform.text) && /Pwd@2026/.test(byPlatform.text) === false,
      '按平台搜索定位到账号，凭据仍默认掩码');
    const masked = await ev(`(() => { const v = document.querySelector('#projectAssetResults .cred-val');
      return v ? v.textContent : ''; })()`);
    check(masked === '••••••••', '账号凭据默认掩码：' + masked);
    await ev(`(() => { const b = document.querySelector('#projectAssetResults [data-action="toggle-credential"]');
      if (b) b.click(); })()`);
    await settle();
    const shown = await ev(`(() => { const v = document.querySelector('#projectAssetResults .cred-val');
      return v ? v.textContent : ''; })()`);
    check(shown === 'Pwd@2026', '点「显示」在原弹窗内展开明文，不跳走：' + shown);
    await ev(`closeModal()`);

    /* 「全部事项」还能进问题跟进页，并按本项目筛选 */
    const allBtn = await ev(`!!document.querySelector('.pd-more-row [data-action="goto"][data-ops-tab="board"]')`);
    check(allBtn, '卡片底部保留「全部事项」进问题跟进页的入口');

    /* 弹窗里的条目点开详情：仍是弹窗，不跳走 */
    await ev(`document.querySelector('.pd-more-row [data-kind="ticket"]').click()`); await settle();
    const detail = await ev(`(() => {
      const row = document.querySelector('#modal .list-row [data-action="open-entity"], #modal .list-row [data-action="open-ticket"]');
      if (row) row.click();
      return { open: !document.getElementById('modalLayer').hidden, view: state.view, pv: state.projectView };
    })()`);
    check(detail.open && detail.view === 'projects' && detail.pv === 'detail', '弹窗里点条目查看详情、不跳视图');
    await ev(`closeModal()`);

    console.log('\n项目 chips 弹窗回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('测试异常：', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
