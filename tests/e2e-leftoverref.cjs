/* 待办「跟进时间线」里的遗留登记说明：注明安排日期 / 时段，标题可点回到工作安排，默认只读 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8927, CDP = 8934;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-leftref-e2e-'));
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

    /* ---------------- 造数据：一条已交代的安排，从遗留问题登记一条待办 ---------------- */
    const setup = await ev(`(() => {
      DATA.logs.length = 0; DATA.plans.length = 0;
      const proj = DATA.projects[0] ? DATA.projects[0].id : '';
      const now = Date.now();
      DATA.plans.push({
        id: 'lrref_done', projectId: proj, date: todayKey(), period: 'morning',
        title: '方案沟通', status: 'done', staffIds: [], staff: '', issueIds: [],
        hours: 0, caseNote: '', leftover: '', note: '', feedback: { at: now }, createdAt: now
      });
      return { proj, date: fmtCN(todayKey()) };
    })()`);
    check(!!setup.proj, '测试数据就绪：有可用项目');

    await ev(`openPlanFeedbackModal('lrref_done', { forceEdit: true }); true`);
    await settle();
    await ev(`(() => {
      document.getElementById('pfLeftNew').value = '编写实施方案';
      document.querySelector('[data-action="pf-left-add"]').click();
      return true;
    })()`);
    await settle();

    const stored = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '编写实施方案');
      return { found: !!l, detail: l ? l.detail : '', from: l ? l.leftoverPlanId : '', date: l ? l.date : 'n/a' };
    })()`);
    check(stored.found && /月\d+日/.test(stored.detail) && /上午/.test(stored.detail) && /方案沟通/.test(stored.detail),
      '登记说明写入安排日期 / 时段 / 标题：' + stored.detail);
    check(stored.from === 'lrref_done' && stored.date === '', '登记仍不继承安排日期，只留来源 ID：' + JSON.stringify({ from: stored.from, date: stored.date }));

    /* ---------------- 待办列表里的说明也按同样口径显示 / 可点 ---------------- */
    await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'all';
      state.todoView = 'list'; state.itemProject = 'all'; render(); return true;
    })()`);
    await settle();
    const rowLink = await ev(`(() => {
      const row = Array.prototype.find.call(document.querySelectorAll('.issue-table tbody tr'),
        tr => /编写实施方案/.test(tr.textContent || ''));
      const b = row ? row.querySelector('.issue-detail .leftover-plan-link') : null;
      return { row: !!row, has: !!b, text: b ? b.textContent : '', action: b ? b.dataset.action : '' };
    })()`);
    check(rowLink.row && rowLink.has && rowLink.action === 'open-leftover-plan', '待办列表说明里的来源安排也是可点入口');
    check(/月\d+日/.test(rowLink.text) && /上午/.test(rowLink.text) && /方案沟通/.test(rowLink.text),
      '待办列表说明带上了安排日期 / 时段 / 标题：' + rowLink.text);
    await ev(`document.querySelector('.issue-table .leftover-plan-link').click(); true`);
    await settle();
    const fromList = await ev(`(() => {
      const m = document.querySelector('#modal');
      return { ro: !!m && !!m.querySelector('.plan-ro'), title: m ? (m.querySelector('.modal-head') || {}).textContent || '' : '' };
    })()`);
    check(fromList.ro && /方案沟通/.test(fromList.title), '从待办列表点进去，打开的是那条只读工作安排');

    const link = await ev(`(() => {
      const l = (DATA.logs || []).find(x => x.title === '编写实施方案');
      openIssueModal(l.id);
      const b = document.querySelector('#modal .leftover-plan-link');
      const txt = (document.querySelector('#modal') || {}).textContent || '';
      return {
        has: !!b, text: b ? b.textContent : '', action: b ? b.dataset.action : '',
        date: b ? b.title : '', dateShown: /月\\d+日/.test(txt),
        oldPlain: /在工作安排「方案沟通」的遗留问题里/.test(txt)
      };
    })()`);
    check(link.has && link.action === 'open-leftover-plan', '跟进时间线里的来源安排渲染为可点按钮');
    check(/月\d+日/.test(link.text) && /上午/.test(link.text) && /方案沟通/.test(link.text),
      '可读文字里带上了安排日期 / 时段：' + link.text);
    check(link.dateShown && !link.oldPlain, '详情里不再出现缺少时间的旧写法');

    /* ---------------- 点击入口：默认只读，已完成沿用只读文案 ---------------- */
    await ev(`document.querySelector('#modal .leftover-plan-link').click(); true`);
    await settle();
    const ro = await ev(`(() => {
      const m = document.querySelector('#modal');
      const txt = m ? m.textContent : '';
      return {
        ro: !!m && !!m.querySelector('.plan-ro'),
        hasForm: !!m && !!m.querySelector('#formPlan'),
        title: (m && m.querySelector('.modal-head b')) ? m.querySelector('.modal-head b').textContent : (m ? (m.querySelector('.modal-head') || {}).textContent || '' : ''),
        tip: (m && m.querySelector('.ro-tip')) ? m.querySelector('.ro-tip').textContent : '',
        readOnlyNote: /只读详情/.test(txt),
        frames: modalFrames.length,
        editBtn: !!m && !!Array.prototype.find.call(m.querySelectorAll('button'), b => /编辑安排/.test(b.textContent || ''))
      };
    })()`);
    check(ro.ro && !ro.hasForm, '点来源安排进入只读详情，没有摊开编辑表单');
    check(/方案沟通/.test(ro.title || '') && /月\d+日/.test(ro.title || ''), '只读详情标题带时间与标题：' + ro.title);
    check(/已经交代过了/.test(ro.tip) && ro.readOnlyNote, '已完成的安排沿用「已经交代过了」只读文案：' + ro.tip);
    check(ro.editBtn, '只读详情底部仍可显式进入编辑');

    /* 只读详情的④不能再空着：登记事项要列出来，且标题可点 */
    const roLeft = await ev(`(() => {
      const block = Array.prototype.find.call(document.querySelectorAll('#modal .ro-block'),
        b => /遗留问题/.test((b.querySelector('.ro-block-head') || {}).textContent || ''));
      const btn = block ? block.querySelector('.ro-linked-title') : null;
      return {
        head: block ? (block.querySelector('.ro-block-head') || {}).textContent || '' : '',
        body: block ? (block.querySelector('.ro-block-body') || {}).textContent || '' : '',
        btnId: btn ? btn.dataset.id : ''
      };
    })()`);
    check(/编写实施方案/.test(roLeft.body) && /本条遗留登记/.test(roLeft.body),
      '只读详情④列出本条遗留登记的待办：' + roLeft.body);
    check(/条事项/.test(roLeft.head), '只读详情④标出事项数：' + roLeft.head);
    await ev(`document.querySelector('#modal .ro-linked-title').click(); true`);
    await settle();
    const roStack = await ev(`(() => ({
      issue: !!document.querySelector('#modal #formLogUpdate'), frames: modalFrames.length
    }))()`);
    check(roStack.issue && roStack.frames > ro.frames, '从只读详情④点事项标题叠层打开跟进详情');
    await ev(`closeModal(); true`);
    await settle();
    const roBack = await ev(`!!document.querySelector('#modal .plan-ro')`);
    check(roBack, '关掉跟进详情回到只读工作安排');

    /* ---------------- 未完成的安排：从登记入口回看也默认只读，但文案不说谎 ---------------- */
    await ev(`(() => {
      const now = Date.now();
      DATA.plans.push({
        id: 'lrref_open', projectId: DATA.projects[0].id, date: todayKey(), period: 'afternoon',
        title: '未完成的方案沟通', status: 'todo', staffIds: [], staff: '', issueIds: [],
        hours: 0, caseNote: '', leftover: '', note: '', feedback: {}, createdAt: now
      });
      const l = DATA.logs.find(x => x.title === '编写实施方案');
      l.leftoverPlanId = 'lrref_open';
      openIssueModal(l.id);
      return true;
    })()`);
    await settle();
    const openLink = await ev(`(() => {
      const b = document.querySelector('#modal .leftover-plan-link');
      return { text: b ? b.textContent : '', period: b ? /下午/.test(b.textContent) : false };
    })()`);
    check(/未完成的方案沟通/.test(openLink.text) && openLink.period, '改指到另一条安排时，文字跟着显示那条的时间 / 标题：' + openLink.text);
    await ev(`document.querySelector('#modal .leftover-plan-link').click(); true`);
    await settle();
    const openRo = await ev(`(() => {
      const m = document.querySelector('#modal');
      return {
        ro: !!m && !!m.querySelector('.plan-ro'),
        hasForm: !!m && !!m.querySelector('#formPlan'),
        tip: (m && m.querySelector('.ro-tip')) ? m.querySelector('.ro-tip').textContent : ''
      };
    })()`);
    check(openRo.ro && !openRo.hasForm, '未完成安排从登记入口点进来也默认只读');
    check(/回看/.test(openRo.tip) && !/已经交代过/.test(openRo.tip), '未完成安排不再误报「已经交代过」：' + openRo.tip);

    /* ---------------- 旧数据：没有 leftoverPlanId，也要按标题回查并补出时间 ---------------- */
    const legacy = await ev(`(() => {
      const now = Date.now();
      DATA.logs.push({
        id: 'lrref_legacy', projectId: DATA.projects[0].id, planIds: [], assetId: null,
        date: todayKey(), kind: 'todo', title: '旧数据待办',
        detail: '在工作安排「未完成的方案沟通」的遗留问题里按「待办」登记',
        status: 'open', solution: '', ownerId: '', owner: '', updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now, resolvedAt: null
      });
      openIssueModal('lrref_legacy');
      const b = document.querySelector('#modal .leftover-plan-link');
      return { has: !!b, text: b ? b.textContent : '' };
    })()`);
    check(legacy.has && /月\d+日/.test(legacy.text) && /未完成的方案沟通/.test(legacy.text),
      '旧登记文字没有来源 ID 时按标题回查，也补出安排日期：' + legacy.text);

    /* 周表格里「同项目当天未闭环」的待办，点进安排只读详情也必须还在 */
    const roAuto = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'lrref_open');
      p.leftover = '手工遗留说明';
      openPlanReadOnly(p.id, 'log-leftover');
      const block = Array.prototype.find.call(document.querySelectorAll('#modal .ro-block'),
        b => /遗留问题/.test((b.querySelector('.ro-block-head') || {}).textContent || ''));
      return {
        head: block ? (block.querySelector('.ro-block-head') || {}).textContent || '' : '',
        body: block ? (block.querySelector('.ro-block-body') || {}).textContent || '' : ''
      };
    })()`);
    check(/手工遗留说明/.test(roAuto.body), '手填遗留说明仍在只读详情④：' + roAuto.body);
    check(/编写实施方案/.test(roAuto.body) && /本条遗留登记/.test(roAuto.body), '只读详情④保留本条登记事项');
    check(/旧数据待办/.test(roAuto.body) && /同项目当天未闭环/.test(roAuto.body),
      '只读详情④也列出同项目当天未闭环的待办：' + roAuto.body);
    check(/2 条事项/.test(roAuto.head), '只读详情④按两类事项计数：' + roAuto.head);

    /* ---------------- 工作反馈里点同一个入口：叠层打开，关掉回到反馈窗 ---------------- */
    await ev(`openPlanFeedbackModal('lrref_done', { forceEdit: true }); true`);
    await settle();
    const fbBefore = await ev(`(() => {
      const b = document.querySelector('.pf-left-last .leftover-plan-link');
      return { has: !!b, frames: modalFrames.length };
    })()`);
    check(fbBefore.has, '工作反馈「事项说明」里的来源安排同样可点');
    await ev(`document.querySelector('.pf-left-last .leftover-plan-link').click(); true`);
    await settle();
    const fbRo = await ev(`(() => ({
      ro: !!document.querySelector('#modal .plan-ro'), frames: modalFrames.length
    }))()`);
    check(fbRo.ro && fbRo.frames > fbBefore.frames, '从反馈窗点来源安排是叠层只读，不顶掉反馈窗');
    await ev(`closeModal(); true`);
    await settle();
    const fbBack = await ev(`!!document.querySelector('#modal .pf-body[data-pf]')`);
    check(fbBack, '关掉只读详情后回到原工作反馈窗');

    console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
