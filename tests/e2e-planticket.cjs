/* 工作安排关联外部支持单（并入问题后的新模型）：
 *   外部单就是一条带 ticket 字段的问题，安排只挂 issueIds 一个口；
 *   关联选择器 / 徽标 / 导出 / 反馈置顶区 / 企微 CASE / 摘掉关联都走同一条路径。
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
    let seq = 0; const pending = new Map(); const errs = [];
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errs.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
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
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)'
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* 干净基线：1 个项目、2 条问题（其中一条是外部支持单）、1 条待办、0 张安排 */
    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'广发银行 · WAF 替换采购', code:'GF-2026-WAF', manager:'陈磊',
          status:'active', startDate:todayKey(), dueDate:todayKey(), client:{ company:'广发银行股份有限公司' } }],
        people: [{ id:'pe1', name:'陈磊', department:'安全交付部', role:'项目经理' }],
        plans: [],
        logs: [
          { id:'lg1', projectId:'p1', date:todayKey(), kind:'issue', title:'接口不通',
            status:'open', detail:'', solution:'', updates:[], owner:'', ownerId:'', reopenCount:0,
            createdAt:Date.now(), updatedAt:Date.now(), resolvedAt:null, planIds:[] },
          { id:'lg2', projectId:'p1', date:todayKey(), kind:'issue', title:'原厂巡检支持',
            status:'open', detail:'', solution:'', updates:[], owner:'', ownerId:'', reopenCount:0,
            createdAt:Date.now(), updatedAt:Date.now(), resolvedAt:null, planIds:[],
            ticket:{ no:'GD-1001', type:'fault', vendor:'绿盟', contacts:[], contact:'', chatName:'', openedAt:Date.now(), closedAt:0, fromTicket:'' } },
          { id:'lg3', projectId:'p1', date:todayKey(), kind:'todo', title:'补一份巡检报告',
            status:'open', detail:'', updates:[], planIds:[], createdAt:Date.now() }
        ],
        assets: [], tickets: [], accounts: [], batches: [], slots: [], attachments: [], knowledge: [], events: [],
        templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    /* --- 1. 关联选择器是一个池子：外部单以「外部支持单」标签列在 issueIds 里，没有 ticketIds --- */
    const picker = await ev(`(() => {
      openPlanModal(null, todayKey(), 'p1', 'morning', 'work');
      const f = document.getElementById('formPlan');
      const boxes = Array.prototype.slice.call(f.querySelectorAll('input[name="issueIds"]'));
      const ext = boxes.find(x => x.value === 'lg2');
      return {
        label: (f.querySelector('[data-plan-issue-block] label')||{}).textContent || '',
        issueVals: boxes.map(x => x.value),
        ticketBoxes: f.querySelectorAll('input[name="ticketIds"]').length,
        extKind: ext ? (ext.closest('.pick-item').querySelector('.pick-kind')||{}).textContent : '',
        text: f.querySelector('[data-plan-issue-block]').textContent
      };
    })()`);
    check(/支持单/.test(picker.label), '关联区块标签含「支持单」：' + picker.label);
    check(picker.issueVals.indexOf('lg2') >= 0 && picker.issueVals.indexOf('lg1') >= 0 && picker.issueVals.indexOf('lg3') >= 0,
      '选择器一个池子列出问题 / 待办 / 外部单：' + picker.issueVals.join(','));
    check(picker.ticketBoxes === 0, '不再有独立的 ticketIds 勾选框');
    check(/外部支持单/.test(picker.extKind || ''), '外部单在池中标记「外部支持单」：' + picker.extKind);

    /* --- 2. 勾外部单后保存：落到 issueIds，徽标 / 导出都按外部单口径 --- */
    await ev(`(() => {
      const f = document.getElementById('formPlan');
      f.querySelector('[name="title"]').value = '现场排障';
      f.querySelector('input[name="issueIds"][value="lg2"]').checked = true;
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
        issueIds: (p && p.issueIds) || [], ticketIds: (p && p.ticketIds) || [],
        badge: b ? b.textContent.trim() : '', badgeTip: b ? b.getAttribute('title') : '',
        exported: logTitlesOfPlan(p)
      };
    })()`);
    check(saved.issueIds.length === 1 && saved.issueIds[0] === 'lg2', '勾选的外部单保存到 plan.issueIds：' + saved.issueIds.join(','));
    check(saved.ticketIds.length === 0, '不再写 plan.ticketIds');
    check(/外部支持单 1/.test(saved.badge), '关联徽标显示「外部支持单 1」：' + saved.badge);
    check(/原厂巡检支持/.test(saved.badgeTip || ''), '徽标悬停提示含外部单标题');
    check(/外部支持单：原厂巡检支持/.test(saved.exported), '导出文案含外部单前缀：' + saved.exported);

    /* --- 3. 反馈窗置顶区：外部单与问题同区展示，点标题叠层打开同一条问题详情 --- */
    const pf = await ev(`(() => {
      openPlanFeedbackModal(DATA.plans.find(x => x.title === '现场排障').id);
      const m = document.getElementById('modal');
      const row = Array.prototype.slice.call(m.querySelectorAll('[data-action="open-issue"]'))
        .find(b => b.dataset.id === 'lg2');
      return {
        hasTop: !!document.getElementById('pfLinkedTop'),
        head: (m.querySelector('.pf-linked-head')||{}).textContent || '',
        row: !!row, rowText: row ? row.textContent.trim() : '',
        kind: row ? (row.closest('.pf-left-row').querySelector('.pf-left-kind')||{}).textContent : '',
        quick: !!(row && row.closest('.pf-left-row').nextElementSibling &&
          row.closest('.pf-left-row').nextElementSibling.matches('.pf-quick[data-log="lg2"]'))
      };
    })()`);
    check(pf.hasTop && /关联/.test(pf.head), '反馈弹窗置顶区正常显示：' + pf.head.slice(0, 70));
    check(pf.row && /GD-1001/.test(pf.rowText) && /外部支持单/.test(pf.kind), '外部单行显示工单号与「外部支持单」标签：' + pf.rowText);
    check(pf.quick, '外部单复用同一条时间线，置顶区有快捷进展输入');

    await ev(`document.querySelector('.pf-left-row [data-action="open-issue"][data-id="lg2"]').click()`);
    await settle();
    const layered = await ev(`(() => ({
      detail: !!document.getElementById('modal').textContent.match(/外部支持单 · 绿盟 #GD-1001/),
      pfStill: !!document.querySelector('.pf-body[data-pf]'),
      frames: (typeof modalFrames !== 'undefined') ? modalFrames.length : -1
    }))()`);
    check(layered.detail && layered.frames >= 1, '点外部单叠层打开问题详情，反馈窗留在下层（frames=' + layered.frames + '）');

    /* --- 4. 企微 CASE 列：从关联问题的 ticket.no 取；无关联留空 --- */
    const cases = await ev(`(() => {
      const p = DATA.plans.find(x => x.title === '现场排障');
      const ctx = { schema:{ c1:{ title:'CASE', type:'text' } }, periodOf:()=> 'allday',
        planPeriod:{ allday:{label:'全天'} }, projectById:()=>null, staffLabel:()=>'', feedbackOf:()=>null,
        logs:DATA.logs };
      const direct = WecomPush.buildValues(p, ctx).values.c1;
      /* 双向清关联：权威在 log.planIds，镜像在 plan.issueIds，两条都认 */
      const lg2 = DATA.logs.find(x => x.id === 'lg2');
      const bak = lg2.planIds.slice();
      lg2.planIds = [];
      p.issueIds = [];
      const none = WecomPush.buildValues(p, ctx).values.c1;
      lg2.planIds = bak;
      p.issueIds = ['lg2'];
      return { direct:direct, none:none };
    })()`);
    check(/GD-1001/.test(cases.direct || ''), '关联外部单的工单号进 CASE：' + cases.direct);
    check(!cases.none, '无关联时 CASE 留空（实际 ' + JSON.stringify(cases.none) + '）');

    /* --- 5. 摘掉关联：从反馈窗移除 issueIds（走 leftover-link 同一入口） --- */
    const unlinked = await ev(`(() => {
      openPlanFeedbackModal(DATA.plans.find(x => x.title === '现场排障').id);
      const row = Array.prototype.slice.call(document.querySelectorAll('.pf-left-row [data-action="open-issue"]'))
        .find(b => b.dataset.id === 'lg2');
      const pin = row && row.closest('.pf-left-row').querySelector('[data-action="leftover-link"]');
      if (pin) pin.click();
      const p = DATA.plans.find(x => x.title === '现场排障');
      return { issueIds:(p.issueIds||[]).slice(), planIds:(DATA.logs.find(x=>x.id==='lg2').planIds||[]).slice(), hadPin:!!pin };
    })()`);
    check(unlinked.hadPin && unlinked.issueIds.length === 0 && unlinked.planIds.length === 0,
      '摘掉后 issueIds 与 log.planIds 双向清空：' + JSON.stringify(unlinked));

    /* --- 6. 搜索：按工单号 / 厂商能搜到外部单，点开走问题详情 --- */
    const search = await ev(`(() => {
      const hitGD = searchHits('GD-1001').ticket;
      const hitVendor = searchHits('绿盟').ticket;
      openEntity('ticket', 'lg2');
      const modalText = document.getElementById('modal').textContent;
      closeModal();
      return { gd: hitGD.map(x => x.id), vendor: hitVendor.map(x => x.id), detail: /外部支持单 · 绿盟 #GD-1001/.test(modalText) };
    })()`);
    check(search.gd.indexOf('lg2') >= 0, '按工单号能搜到外部单（ticket 桶）');
    check(search.vendor.indexOf('lg2') >= 0, '按厂商能搜到外部单');
    check(search.detail, 'ticket 桶点开走问题详情，没有第二个页面');

    /* --- 7. normalize 幂等：旧 tickets 折算进 issueIds 后清空，重跑不翻倍 --- */
    const norm = await ev(`(() => {
      const o = normalize({ projects:[{ id:'p1', name:'p' }], plans:[{ id:'px', title:'x', date:todayKey(), projectId:'p1', ticketIds:['tkA','gone'] }],
        logs:[], tickets:[{ id:'tkA', no:'GD-1', title:'老单', vendor:'绿盟', status:'open', updates:[] }], assets:[], accounts:[] });
      const kept = o.plans.find(x => x.id === 'px');
      const ext = o.logs.filter(l => l.ticket);
      const ups1 = ext[0] ? (ext[0].updates||[]).length : -1;
      const o2 = normalize(JSON.parse(JSON.stringify(o)));
      const ups2 = o2.logs.filter(l => l.ticket).map(l => (l.updates||[]).length);
      return { issueIds: kept.issueIds.slice(), ticketIds: kept.ticketIds.slice(), ticketsLeft: (o.tickets||[]).length,
        extN: ext.length, ups1, ups2 };
    })()`);
    check(norm.issueIds.length === 1 && norm.extN === 1 && norm.issueIds[0],
      '老 ticketIds 折算进 issueIds，并落成一条带 ticket 的问题：' + norm.issueIds.join(','));
    check(norm.ticketIds.length === 0 && norm.ticketsLeft === 0, '旧 tickets 表与 ticketIds 清空');
    check(norm.ups1 === norm.ups2[0] && norm.ups1 >= 0, '重复 normalize 不把跟进翻倍：' + norm.ups1 + ' / ' + JSON.stringify(norm.ups2));

    check(errs.length === 0, '页面无未捕获异常' + (errs.length ? '：' + errs.slice(0, 2).join(' | ') : ''));
    console.log('\n安排关联外部支持单：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
