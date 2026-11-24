/* 工作安排关联问题 / 待办 / 外部支持单：
 * 1) 关联选择器同时列出问题与外部支持单，可分别勾选；
 * 2) 直接勾选的支持单落到 plan.ticketIds，徽标 / 反馈置顶区 / 导出都能看到；
 * 3) 企微 CASE 列从直接关联的支持单取原厂工单号；
 * 4) 从反馈窗点开支持单叠层详情、摘掉关联。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8898, CDP = 9398;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planticket-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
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

    /* 干净基线：1 个项目、1 个问题、2 张支持单（其中一张直接挂问题） */
    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'广发银行 · WAF 替换采购', code:'GF-2026-WAF', manager:'陈磊',
          status:'active', startDate:todayKey(), dueDate:todayKey(), client:{ company:'广发银行股份有限公司' } }],
        people: [{ id:'pe1', name:'陈磊', department:'安全交付部', role:'项目经理' }],
        plans: [],
        logs: [{ id:'lg1', projectId:'p1', date:todayKey(), kind:'issue', title:'接口不通',
          status:'open', detail:'', solution:'', updates:[], owner:'', ownerId:'', reopenCount:0,
          createdAt:Date.now(), updatedAt:Date.now(), resolvedAt:null, planIds:[] }],
        assets: [],
        tickets: [
          { id:'tkA', no:'GD-1001', title:'原厂巡检支持', vendor:'绿盟', projectId:'p1',
            type:'fault', status:'open', openedAt:Date.now(), updates:[] },
          { id:'tkB', no:'GD-1002', title:'问题间接关联的单', vendor:'绿盟', projectId:'p1',
            logId:'lg1', type:'fault', status:'open', openedAt:Date.now(), updates:[] }
        ],
        accounts: [], batches: [], slots: [], attachments: [], knowledge: [], events: [],
        templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    /* --- 1. 关联选择器同时列出问题与支持单，两组 checkbox 分开 --- */
    const picker = await ev(`(() => {
      openPlanModal(null, todayKey(), 'p1', 'morning', 'work');
      const f = document.getElementById('formPlan');
      return {
        label: (f.querySelector('[data-plan-issue-block] label')||{}).textContent || '',
        issueBoxes: f.querySelectorAll('input[name="issueIds"]').length,
        ticketBoxes: f.querySelectorAll('input[name="ticketIds"]').length,
        ticketVals: Array.prototype.map.call(f.querySelectorAll('input[name="ticketIds"]'), x => x.value),
        text: f.querySelector('[data-plan-issue-block]').textContent
      };
    })()`);
    check(/支持单/.test(picker.label), '关联区块标签含「支持单」：' + picker.label);
    check(picker.issueBoxes >= 1, '选择器列出问题 / 待办：' + picker.issueBoxes + ' 条');
    check(picker.ticketBoxes === 2 && picker.ticketVals.indexOf('tkA') >= 0 && picker.ticketVals.indexOf('tkB') >= 0,
      '选择器列出全部 2 张外部支持单：' + picker.ticketVals.join(','));
    check(/已关联 0 条/.test(picker.text) && /共 3 条/.test(picker.text), '计数含问题 + 支持单');

    /* --- 2. 勾一张支持单后保存，落到 ticketIds --- */
    await ev(`(() => {
      const f = document.getElementById('formPlan');
      f.querySelector('[name="title"]').value = '现场排障';
      f.querySelector('input[name="ticketIds"][value="tkA"]').checked = true;
      f.requestSubmit();
      return true;
    })()`);
    await settle();
    const saved = await ev(`(() => {
      const p = DATA.plans.find(x => x.title === '现场排障');
      const el = document.createElement('div');
      el.innerHTML = issueBadgeHtml(p);
      const b = el.querySelector('.link-badge');
      return {
        ticketIds: (p && p.ticketIds) || [], issueIds: (p && p.issueIds) || [],
        badge: b ? b.textContent.trim() : '',
        badgeTip: b ? b.getAttribute('title') : '',
        exported: logTitlesOfPlan(p)
      };
    })()`);
    check(saved.ticketIds.length === 1 && saved.ticketIds[0] === 'tkA', '勾选的支持单保存到 plan.ticketIds：' + saved.ticketIds.join(','));
    check(saved.issueIds.length === 0, '问题关联未被支持单污染');
    check(/支持单 1/.test(saved.badge), '关联徽标显示「支持单 1」：' + saved.badge);
    check(/原厂巡检支持/.test(saved.badgeTip || ''), '徽标悬停提示含支持单标题');
    check(/支持单：#GD-1001/.test(saved.exported), '导出文案含支持单工单号：' + saved.exported);

    /* --- 3. 反馈弹窗置顶区展示支持单，点标题可叠层打开详情 --- */
    const pf = await ev(`(() => {
      const p = DATA.plans.find(x => x.title === '现场排障');
      openPlanFeedbackModal(p.id);
      const m = document.getElementById('modal');
      const row = m.querySelector('[data-action="open-ticket-linked"]');
      return {
        hasTop: !!document.getElementById('pfLinkedTop'),
        head: (m.querySelector('.pf-linked-head')||{}).textContent || '',
        ticketRow: !!row,
        rowText: row ? row.textContent.trim() : ''
      };
    })()`);
    check(pf.hasTop && /支持单/.test(pf.head), '反馈弹窗置顶区显示支持单：' + pf.head.slice(0, 60));
    check(pf.ticketRow && /GD-1001/.test(pf.rowText), '置顶区有支持单行且显示工单号：' + pf.rowText);

    await ev(`document.querySelector('[data-action="open-ticket-linked"]').click()`);
    await settle();
    const layered = await ev(`(() => ({
      detail: !!document.getElementById('modal').textContent.match(/外部支持单 · GD-1001/),
      pfStill: !!document.querySelector('.pf-body[data-pf]'),
      frames: (typeof modalFrames !== 'undefined') ? modalFrames.length : -1
    }))()`);
    check(layered.detail && layered.frames >= 1, '点支持单叠层打开详情，反馈窗留在下层（frames=' + layered.frames + '）');

    /* --- 4. CASE 列：直接关联 + 间接关联都取工单号，去重；无关联留空 --- */
    const cases = await ev(`(() => {
      const p = DATA.plans.find(x => x.title === '现场排障');
      const ctx = { schema:{ c1:{ title:'CASE', type:'text' } }, periodOf:()=> 'allday',
        planPeriod:{ allday:{label:'全天'} }, projectById:()=>null, staffLabel:()=>'', feedbackOf:()=>null,
        logs:DATA.logs, tickets:DATA.tickets };
      const direct = WecomPush.buildValues(p, ctx).values.c1;
      /* 去掉直接关联后只剩问题间接关联的 GD-1002 */
      const bak = p.ticketIds; p.ticketIds = ['tkB'];
      p.issueIds = ['lg1'];
      const viaLog = WecomPush.buildValues(p, ctx).values.c1;
      p.ticketIds = []; p.issueIds = [];
      const none = WecomPush.buildValues(p, ctx).values.c1;
      p.ticketIds = bak;
      return { direct:direct, viaLog:viaLog, none:none };
    })()`);
    check(/GD-1001/.test(cases.direct || ''), '直接关联的支持单工单号进 CASE：' + cases.direct);
    check(/GD-1002/.test(cases.viaLog || ''), '经问题间接关联的支持单工单号也进 CASE：' + cases.viaLog);
    check(!cases.none, '无关联时 CASE 留空（实际 ' + JSON.stringify(cases.none) + '）');

    /* --- 5. 摘掉关联：从反馈窗移除 ticketIds --- */
    const unlinked = await ev(`(() => {
      openPlanFeedbackModal(DATA.plans.find(x => x.title === '现场排障').id);
      const btn = document.querySelector('[data-action="ticket-unlink-plan"]');
      if (btn) btn.click();
      const p = DATA.plans.find(x => x.title === '现场排障');
      return { ticketIds:(p.ticketIds||[]).slice(), still:!!document.querySelector('[data-action="open-ticket-linked"]') };
    })()`);
    check(unlinked.ticketIds.length === 0 && !unlinked.still, '摘掉后 ticketIds 清空且置顶区不再显示该支持单');

    /* --- 6. normalize 保留 ticketIds、清掉已删除支持单 --- */
    const norm = await ev(`(() => {
      const p = { id:'px', title:'x', date:todayKey(), projectId:'p1', ticketIds:['tkA','gone'] };
      const o = normalize({ projects:[{ id:'p1', name:'p' }], plans:[p], logs:[],
        tickets:[{ id:'tkA', title:'t' }], assets:[], accounts:[] });
      const kept = o.plans.find(x => x.id === 'px');
      return { ticketIds: kept.ticketIds.slice() };
    })()`);
    check(norm.ticketIds.length === 1 && norm.ticketIds[0] === 'tkA', 'normalize 保留有效 ticketIds、剔除已删除单：' + norm.ticketIds.join(','));

    console.log('\n安排关联支持单：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
