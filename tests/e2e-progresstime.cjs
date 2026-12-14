/* 「最近进展」带时间戳
 * 覆盖：followWhen 的四种说法 / 问题列表行 / 项目档案卡片 / 每日反馈弹窗行 / 支持单行。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8917, CDP = 8934;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-progtime-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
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

    /* ---------------- 1. followWhen 的四种说法 ---------------- */
    const when = await ev(`(() => {
      const now = Date.now();
      return {
        today: followWhen(now - 60000),
        yesterday: followWhen(new Date(new Date().setDate(new Date().getDate() - 1)).setHours(9, 10, 0, 0)),
        days: followWhen(now - 3 * 86400000),
        old: followWhen(new Date('2024-05-06T15:20:00').getTime()),
        none: followWhen(0),
        stamp: fullStamp(new Date('2026-11-23T14:32:00').getTime())
      };
    })()`);
    check(/^今天 \d{2}:\d{2}$/.test(when.today), '刚写的进展说「今天 HH:mm」：' + when.today);
    check(/^昨天 09:10$/.test(when.yesterday), '昨天的进展说「昨天 09:10」：' + when.yesterday);
    check(/^\d{2}-\d{2} \d{2}:\d{2}$/.test(when.days), '前几天只给「MM-DD HH:mm」（同年不重复年份）：' + when.days);
    check(/^2024-05-06 15:20$/.test(when.old), '跨年补年份：' + when.old);
    check(when.none === '', '没有时间戳时不画空标签');
    check(when.stamp === '2026-11-23 14:32', 'fullStamp 给出完整时刻供 title 用：' + when.stamp);

    /* ---------------- 2. 造数据：一条昨天的进展 ---------------- */
    const twoDaysAgo = Date.UTC(2026, 10, 20, 2, 5, 0);   // 11-20 10:05 GMT+8
    const setup = await ev(`(() => {
      state.view = 'ops'; state.opsTab = 'list'; state.issueFilter = 'all';
      DATA.logs.length = 0;
      const proj = DATA.projects[0] ? DATA.projects[0].id : '';
      DATA.logs.push({
        id: 'pt_issue', projectId: proj, planId: null, planIds: [], assetId: null, date: todayKey(),
        kind: 'issue', title: '广州期货交易所特征不高亮问题', detail: '', nextAction: '', status: 'doing',
        solution: '', ownerId: '', owner: '', reopenCount: 0,
        createdAt: ${twoDaysAgo}, updatedAt: ${twoDaysAgo}, resolvedAt: null,
        updates: [{ id: 'u1', at: ${twoDaysAgo}, date: '2026-11-20', status: 'doing',
          text: '查清楚了，这是标品F02引入的，非弱密码和口令爆破会出现不高亮', next: '', author: '', authorId: '' }]
      });
      save(); render();
      return projectById(proj) ? 1 : 0;
    })()`);
    check(setup === 1, '测试数据就绪');
    await ev(`state.view = 'ops'; state.opsTab = 'list'; state.issueFilter = 'all'; render(); true`);
    await settle();

    /* ---------------- 3. 问题列表行 ---------------- */
    const row = await ev(`(() => {
      const el = document.querySelector('.issue-table .last-update');
      if (!el) return null;
      const t = el.querySelector('.lu-time');
      return { text: el.textContent, time: t ? t.textContent : '', title: t ? t.getAttribute('title') : '' };
    })()`);
    check(!!row, '问题列表出现「最近进展」行');
    check(row && /^11-20 10:05$/.test(row.time), '列表行把进展时间画在标签后面：' + (row && row.time));
    check(row && row.title === '2026-11-20 10:05', '悬停 title 给完整时刻：' + (row && row.title));
    check(row && /最近进展/.test(row.text) && /标品F02/.test(row.text), '标签与正文都还在：' + (row && row.text.slice(0, 40)));

    /* 时间必须在正文之前，否则被 120 字裁剪后时间会跑到行尾看不到 */
    const order = await ev(`(() => {
      const el = document.querySelector('.issue-table .last-update');
      const t = el.querySelector('.lu-time');
      return t ? el.textContent.indexOf(t.textContent) < el.textContent.indexOf('查清楚了') : false;
    })()`);
    check(order === true, '时间排在正文之前，长文本被裁也不丢时间');

    /* ---------------- 4. 项目档案卡片 ---------------- */
    await ev(`(() => {
      const p = projectById(DATA.logs[0].projectId);
      state.view = 'projects'; state.projectId = p.id; state.projectView = 'detail'; render();
      return true;
    })()`);
    await settle();
    const card = await ev(`(() => {
      const el = document.querySelector('.last-update');
      return el ? { hasTime: !!el.querySelector('.lu-time'), text: el.textContent } : null;
    })()`);
    check(!!card && card.hasTime, '项目档案「最近进展」也带时间：' + (card && card.text.slice(0, 40)));

    /* ---------------- 5. 每日反馈弹窗的事项行 / 支持单行 ---------------- */
    const left = await ev(`(() => {
      const p = { id: 'px' };
      const l = { id: 'l1', kind: 'issue', title: '特征库不高亮', status: 'doing', detail: '',
        updates: [{ id: 'u1', at: Date.now() - 3600000, text: '已升级到 F02', next: '' }] };
      return pfLeftRowHtml(p, l, false);
    })()`);
    check(/lu-time/.test(left) && /今天/.test(left), '每日反馈弹窗里的事项行也带时间');

    /* 外部支持单已并进问题（logs[].ticket），不再有独立的 pfTicketRowHtml，
       走的是同一个 pfLeftRowHtml —— 这里直接验证带 ticket 的问题行也带时间。 */
    const tk = await ev(`(() => {
      const p = { id: 'px' };
      const l = { id: 'l3', kind: 'issue', title: '原厂工单待回复', status: 'doing', detail: '',
        ticket: { no: 'SR-2026-001', vendor: '厂商 A', type: 'fault' },
        updates: [{ id: 'u1', at: Date.now() - 2 * 86400000, text: '原厂已受理' }] };
      return pfLeftRowHtml(p, l, false);
    })()`);
    check(/lu-time/.test(tk), '外部支持单（已并入问题）同样带时间');

    /* ---------------- 6. 没有进展时不画空行 ---------------- */
    const empty = await ev(`(() => {
      const l = { id: 'l2', kind: 'issue', title: '空', status: 'open', detail: '', updates: [] };
      return pfLeftRowHtml({ id: 'px' }, l, false);
    })()`);
    check(!/lu-time/.test(empty), '还没写过进展时不出现空时间标签');

    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：' + (e && e.message));
    cleanup();
    process.exit(1);
  }
})();
