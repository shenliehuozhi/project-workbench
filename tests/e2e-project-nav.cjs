/* 项目档案 · 详情页版块导航：条目 / 吸顶 / 点击滚动定位 / 高亮 / hash / 不跳视图。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 跑法：node tests/e2e-project-nav.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8827, CDP = 9361;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pdnav-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        scriptTags: document.scripts.length
      }))()`).catch(() => ({}));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* ---------- 造数据：安排够多，让页面确实超过两屏 ---------- */
    await ev(`(() => {
      const plans = [];
      for (let i = 0; i < 18; i++) {
        const d = new Date(2026, 9, 1 + i);
        plans.push({ id: 'a' + i, projectId: 'p1', date: d.toISOString().slice(0, 10),
          period: ['morning','afternoon','evening','allday'][i % 4],
          title: '第 ' + (i + 1) + ' 天现场工作', status: i % 2 ? 'done' : 'todo',
          staffIds: ['u1'], caseNote: i % 3 ? '现场情况：客户配合完成变更' : '', leftover: '', createdAt: i });
      }
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      DATA.projects = [{
        id: 'p1', name: '广期所ADS+UTS采购项目', code: 'CODE-p1', status: 'active', color: '#3b63e8',
        manager: '梁景辉', managerPhone: '', startDate: '2026-01-01', dueDate: '2026-12-31', note: '',
        client: { company: '广州期货交易所', contact: '', phone: '', email: '', address: '' },
        guides: [{ id: 'g1', kind: 'must', text: '进场前先确认客户值班人', createdAt: 1 }]
      }];
      DATA.people = [{ id: 'u1', name: '梁景辉', type: 'internal', role: '实施' },
                     { id: 'u2', name: '张伟', type: 'internal', role: '实施' }];
      DATA.plans = plans;
      DATA.logs = [{ id: 'l1', projectId: 'p1', kind: 'issue', title: '策略下发失败', status: 'open', date: '2026-11-20', createdAt: 1 },
                   { id: 'l2', projectId: 'p1', kind: 'todo', title: '补一份割接方案', status: 'open', date: '2026-11-21', createdAt: 2 }];
      DATA.assets = [{ id: 's1', projectId: 'p1', model: 'ADS3-X3', sn: 'SN1', brand: '绿盟', warrantyEnd: '2027-01-01' }];
      DATA.accounts = [{ id: 'c1', projectId: 'p1', assetId: 's1', platform: 'ADS 平台', username: 'admin', status: 'active' }];
      DATA.knowledge = [{ id: 'k1', projectId: 'p1', title: '策略下发排障手册', category: 'case', updatedAt: 100 }];
      render();
    })()`);
    await settle();

    /* ---------- 1. 导航存在、条目顺序正确、目标都存在 ---------- */
    const nav = await ev(`(() => {
      const n = document.getElementById('projectNav');
      if (!n) return { has: false };
      const items = Array.from(n.querySelectorAll('.pd-nav-item'));
      return {
        has: true,
        labels: items.map(b => (b.querySelector('span') || b).textContent.trim()),
        nums: items.map(b => (b.querySelector('.pd-nav-num') || {}).textContent || ''),
        targets: items.map(b => b.dataset.target),
        missing: items.map(b => b.dataset.target).filter(t => !document.getElementById(t)),
        action: items.map(b => b.dataset.action),
        sticky: getComputedStyle(n).position,
        contentPadTop: getComputedStyle(document.getElementById('content')).paddingTop
      };
    })()`);
    check(nav.has, '项目详情页出现版块导航');
    check(nav.labels.join('/') === '概况/开工须知/档案信息/时间线/人员/安排进展/设备与账号/问题与待办/附件与知识',
      '导航条目与顺序：' + nav.labels.join(' / '));
    check(nav.nums.length === nav.labels.length && nav.nums.some(x => x !== ''),
      '版块导航每一项后带数量（原 chips 的统计併进来了）：' + nav.nums.join(' / '));
    check(nav.missing.length === 0, '每个条目都指向真实存在的版块：缺 ' + (nav.missing.join(', ') || '无'));
    check(nav.action.every(a => a === 'project-jump'), '条目都注册了跳转动作 project-jump');
    check(nav.sticky === 'sticky', '导航条是吸顶的（滚过标题区后贴住内容区顶部）：' + nav.sticky);
    check(nav.contentPadTop === '0px', '详情页把内容区顶部内边距让出来，条子才能贴住顶栏下沿：' + nav.contentPadTop);

    /* 页面确实超过一屏，跳转才有意义 */
    const len = await ev(`(() => {
      const c = document.getElementById('content');
      return { h: c.scrollHeight, vh: c.clientHeight };
    })()`);
    check(len.h > len.vh * 1.6, '详情页长度超过 1.6 屏（' + Math.round(len.h) + 'px / ' + len.vh + 'px），跳转有用武之地');

    /* ---------- 2. 点「安排进展」滚到那一块，且没被吸顶导航压住 ---------- */
    await ev(`document.querySelector('.pd-nav-item[data-target="projectProgressCard"]').click()`);
    await sleep(900);
    const jump1 = await ev(`(() => {
      const c = document.getElementById('content');
      const nav = document.getElementById('projectNav');
      const el = document.getElementById('projectProgressCard');
      const cr = c.getBoundingClientRect();
      return {
        scrollTop: Math.round(c.scrollTop),
        top: Math.round(el.getBoundingClientRect().top - cr.top),
        navH: Math.round(nav.offsetHeight),
        navTop: Math.round(nav.getBoundingClientRect().top - cr.top),
        active: (document.querySelector('.pd-nav-item.is-active') || {}).textContent,
        hash: location.hash
      };
    })()`);
    check(jump1.scrollTop > 400, '点「安排进展」内容区确实滚下去了：scrollTop=' + jump1.scrollTop);
    const navBottom1 = jump1.navTop + jump1.navH;
    check(jump1.top >= navBottom1 - 2 && jump1.top <= navBottom1 + 30,
      '目标版块停在导航条下方（版块顶 ' + jump1.top + 'px vs 导航底 ' + navBottom1 + 'px），没被压住');
    check(jump1.navTop >= -2 && jump1.navTop <= 4, '滚动后导航条贴住内容区顶部，上方不漏内容：' + jump1.navTop + 'px');
    check(/安排进展/.test(jump1.active || ''), '当前版块高亮为「安排进展」：' + jump1.active);
    /* ---------- 3. 点「人员」：高亮跟着换，位置也换了 ---------- */
    await ev(`document.querySelector('.pd-nav-item[data-target="pdMembers"]').click()`);
    await sleep(900);
    const jump2 = await ev(`(() => {
      const c = document.getElementById('content');
      const nav = document.getElementById('projectNav');
      const el = document.getElementById('pdMembers');
      const cr = c.getBoundingClientRect();
      return { scrollTop: Math.round(c.scrollTop),
        top: Math.round(el.getBoundingClientRect().top - cr.top), navH: Math.round(nav.offsetHeight),
        navBottom: Math.round(nav.getBoundingClientRect().bottom - cr.top),
        active: (document.querySelector('.pd-nav-item.is-active') || {}).textContent };
    })()`);
    check(jump2.scrollTop < jump1.scrollTop, '「人员」在「安排进展」上面，滚回更靠前的位置：' + jump2.scrollTop + ' < ' + jump1.scrollTop);
    check(/人员/.test(jump2.active || ''), '高亮切到「人员」：' + jump2.active);
    check(jump2.top >= jump2.navBottom - 2 && jump2.top <= jump2.navBottom + 30, '人员版块同样停在导航条下方：' + jump2.top + 'px');

    /* ---------- 4. 只滚动不点：高亮跟着视口走（不是只在点击时变） ---------- */
    await ev(`(() => { const c = document.getElementById('content'); c.scrollTo({ top: 0, behavior: 'auto' }); })()`);
    await sleep(400);
    const atTop = await ev(`(document.querySelector('.pd-nav-item.is-active') || {}).textContent`);
    check(/概况/.test(atTop || ''), '滚回顶部时高亮回到「概况」：' + atTop);
    const maxScroll = await ev(`(() => { const c = document.getElementById('content'); return c.scrollHeight - c.clientHeight; })()`);
    await ev(`(() => { const c = document.getElementById('content'); c.scrollTo({ top: c.scrollHeight, behavior: 'auto' }); })()`);
    await sleep(500);
    const atBottom = await ev(`(document.querySelector('.pd-nav-item.is-active') || {}).textContent`);
    check(/附件与知识/.test(atBottom || ''), '滚到底部时高亮为最后一项：' + atBottom + '（maxScroll=' + Math.round(maxScroll) + '）');

    /* ---------- 5. 带 hash 进来直接落到那一块 ---------- */
    await ev(`(() => {
      state.view = 'issues'; render();
    })()`);
    await settle();
    const elsewhere = await ev(`!!document.getElementById('projectNav')`);
    check(!elsewhere, '其它视图没有这条导航（只在项目详情页出现）');
    await ev(`(() => {
      location.hash = '#pdMembers';
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1';
      render();
    })()`);
    await sleep(500);
    const byHash = await ev(`(() => {
      const c = document.getElementById('content');
      const nav = document.getElementById('projectNav');
      const el = document.getElementById('pdMembers');
      const cr = c.getBoundingClientRect();
      return { top: Math.round(el.getBoundingClientRect().top - cr.top),
        navBottom: Math.round(nav.getBoundingClientRect().bottom - cr.top),
        scrollTop: Math.round(c.scrollTop), active: (document.querySelector('.pd-nav-item.is-active') || {}).textContent };
    })()`);
    check(byHash.scrollTop > 0 && byHash.top >= byHash.navBottom - 2 && byHash.top <= byHash.navBottom + 40,
      '带 #pdMembers 进项目详情页直接落到人员版块：scrollTop=' + byHash.scrollTop + ' 顶=' + byHash.top);
    check(/人员/.test(byHash.active || ''), '带 hash 落地后高亮对应版块：' + byHash.active);

    /* ---------- 6. 版块内容变化后重绘，导航不会把滚动位置抢回去 ---------- */
    const beforeRe = await ev(`(() => { const c = document.getElementById('content'); return Math.round(c.scrollTop); })()`);
    await ev(`render()`);
    await settle();
    const afterRe = await ev(`(() => {
      const c = document.getElementById('content');
      return { scrollTop: Math.round(c.scrollTop), hasNav: !!document.getElementById('projectNav'),
        items: document.querySelectorAll('#projectNav .pd-nav-item').length };
    })()`);
    check(afterRe.hasNav && afterRe.items === 9, '重绘后导航仍在且条目齐全：' + afterRe.items + ' 条');
    check(Math.abs(afterRe.scrollTop - beforeRe) < 40, '重绘不会把滚动位置抢回顶部：' + beforeRe + ' → ' + afterRe.scrollTop);

    /* ---------- 7. 窄窗（900px，笔记本半屏）：导航不把页面撑出横向滚动条 ---------- */
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await ev(`(() => { state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1'; render(); })()`);
    await settle();
    const narrow = await ev(`(() => {
      const c = document.getElementById('content');
      const nav = document.getElementById('projectNav');
      const ov = () => c.scrollWidth - c.clientWidth;
      const withNav = ov();
      const keep = nav.style.display;
      nav.style.display = 'none'; const withoutNav = ov(); nav.style.display = keep;
      return { withNav, withoutNav,
        items: nav.querySelectorAll('.pd-nav-item').length,
        navW: Math.round(nav.getBoundingClientRect().width), cw: Math.round(c.clientWidth) };
    })()`);
    check(narrow.withNav <= narrow.withoutNav,
      '窄窗（900px）下导航条不额外撑出横向滚动条：带导航 ' + narrow.withNav + ' / 去掉导航 ' + narrow.withoutNav + 'px');
    check(narrow.items === 9, '窄窗下 9 个条目一条不少：' + narrow.items + ' 条 / 条宽 ' + narrow.navW + 'px');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    console.log('\n项目详情页版块导航：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    console.error('\n测试异常：', e && e.stack || e);
    fail++;
  } finally {
    cleanup();
    process.exitCode = fail ? 1 : 0;
  }
})();
