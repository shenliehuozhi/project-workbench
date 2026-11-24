/* 顺延反馈弹窗：只留「顺延说明 + 顺延到哪天」两块，说明连同操作时间写进新安排备注，
 * 多次顺延逐条追加；空说明不许保存。临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8841, CDP = 9375;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-carryreason-'));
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

    const seed = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '顺延说明项目', code: 'CY-002', status: 'active', color: COLORS[0] }],
        people: [{ id: 'pe1', name: '徐莉' }],
        plans: [
          { id: 'a', projectId: 'p1', date: '2026-11-19', period: 'allday', title: '现场联调',
            status: 'carry', staff: '徐莉', note: '客户现场', carryTo: '2026-11-20', createdAt: 100 }
        ],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      openPlanFeedbackModal('a');
      return { ready: !!document.getElementById('pfCarryReason'), modal: document.getElementById('modal').className };
    })()`);
    check(seed.ready && /modal-xl/.test(seed.modal), '顺延弹窗已打开且是宽视图');

    /* 1. 弹窗极简：只有顺延说明 + 顺延到哪天，没有 CASE / 遗留 / 备注 / 原因 / 配合人 / 换方式 */
    const body = await ev(`(() => {
      const m = document.getElementById('modal');
      const heads = Array.from(m.querySelectorAll('.fb-head b')).map(x => x.textContent);
      return {
        heads,
        reasons: m.querySelectorAll('#pfCarryReason').length,
        dates: m.querySelectorAll('#pfCarryDate').length,
        case: m.querySelectorAll('#pfCase').length,
        left: m.querySelectorAll('#pfLeftover').length,
        remark: m.querySelectorAll('#pfRemark').length,
        cause: m.querySelectorAll('.fb-cause').length,
        people: m.querySelectorAll('.fb-person').length,
        wayout: m.querySelectorAll('[data-action="pf-handoff"]').length,
        saveText: (m.querySelector('[data-action="pf-save"]') || {}).textContent || ''
      };
    })()`);
    check(body.heads.length === 2 && /顺延说明/.test(body.heads[0]) && /顺延到哪天/.test(body.heads[1]),
      '弹窗只有两块：顺延说明 + 顺延到哪天（实际：' + body.heads.join(' / ') + '）');
    check(body.reasons === 1 && body.dates === 1, '顺延说明文本框与日期选择器各一个');
    check(body.case === 0 && body.left === 0 && body.remark === 0 && body.cause === 0 && body.people === 0 && body.wayout === 0,
      'CASE / 遗留 / 备注 / 原因 / 配合人 / 换方式区块都不渲染');
    check(/保存顺延/.test(body.saveText), '保存按钮文案是「保存顺延」');

    /* 2. 空说明保存：拦下、toast 警告、不生成新安排 */
    await ev(`document.querySelector('[data-action="pf-save"]').click()`);
    const empty = await ev(`(() => ({
      open: !document.getElementById('modalLayer').hidden,
      toast: (document.querySelector('#toast .toast-msg')||{}).textContent || '',
      plans: DATA.plans.length,
      status: DATA.plans.find(x=>x.id==='a').status
    }))()`);
    check(empty.open && /为什么顺延/.test(empty.toast) && empty.plans === 1 && empty.status === 'carry',
      '空顺延说明被拦下，弹窗不关、不生成新安排');

    /* 3. 填写说明 + 选日期，保存：说明带操作时间写进新安排备注 */
    const saved = await ev(`(() => {
      document.getElementById('pfCarryReason').value = '客户现场环境未就绪，等对方确认后再排';
      document.getElementById('pfCarryDate').value = '2026-11-20';
      document.querySelector('[data-action="pf-save"]').click();
      const parent = DATA.plans.find(x=>x.id==='a');
      const child = DATA.plans.find(x=>x.carryFrom==='a');
      return {
        closed: document.getElementById('modalLayer').hidden === true,
        made: !!child, date: child ? child.date : '', reason: parent ? parent.carryReason : '',
        note: child ? child.note : '', stamp: child ? /顺延说明（\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}）：/.test(child.note) : false,
        keepsBase: child ? /客户现场/.test(child.note) : false,
        feedbackNote: parent && parent.feedback ? parent.feedback.note : ''
      };
    })()`);
    check(saved.closed && saved.made && saved.date === '2026-11-20', '填写说明保存成功，弹窗关闭并生成新安排');
    check(saved.reason === '客户现场环境未就绪，等对方确认后再排' && saved.feedbackNote === saved.reason,
      '顺延说明记在原安排的 carryReason 与 feedback.note 上');
    check(saved.stamp && /客户现场环境未就绪/.test(saved.note) && saved.keepsBase,
      '新安排备注含「顺延说明（操作时间）：说明」且保留原备注：' + saved.note);

    /* 4. 再次顺延：备注逐条追加，不覆盖上一条 */
    const again = await ev(`(() => {
      const b = DATA.plans.find(x=>x.carryFrom==='a');
      b.status = 'carry';
      openPlanFeedbackModal(b.id);
      document.getElementById('pfCarryReason').value = '客户出差，改到周一';
      document.getElementById('pfCarryDate').value = '2026-11-21';
      document.querySelector('[data-action="pf-save"]').click();
      const c = DATA.plans.find(x=>x.carryFrom===b.id);
      return { note: c ? c.note : '', times: c ? (c.note.match(/顺延说明（/g)||[]).length : 0 };
    })()`);
    check(again.times === 2 && /客户现场环境未就绪/.test(again.note) && /客户出差，改到周一/.test(again.note),
      '二次顺延在原说明后追加新一条，两条都在：' + again.note);

    /* 5. 重开已顺延的反馈：先只读陈述上次的说明，点「修改反馈」才进编辑态带出原文 */
    const reopen = await ev(`(() => {
      const b = DATA.plans.find(x=>x.carryFrom==='a');
      openPlanFeedbackModal(b.id);
      const ro = document.querySelector('.plan-ro');
      const roHas = !!ro && /客户出差，改到周一/.test(ro.textContent);
      const btn = document.querySelector('[data-action="plan-ro-edit-feedback"]');
      if (btn) btn.click();
      const v = document.getElementById('pfCarryReason') ? document.getElementById('pfCarryReason').value : '';
      closeModal();
      return { roHas, v };
    })()`);
    check(reopen.roHas, '已顺延安排重开先只读陈述上次的顺延说明');
    check(/客户出差，改到周一/.test(reopen.v), '点「修改反馈」进编辑态自动带出上次说明：' + reopen.v);

    console.log('\n顺延说明回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
