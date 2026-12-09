/* 「蓝色主操作必须跟着当前看的东西走」回归
 *
 * 背景：页头右侧那个蓝按钮，语义是「当前列表的主操作」。之前资产台账固定把「登记账号」
 * 涂成蓝色（看的是硬件资产），待办备忘固定把「新增待办」涂成蓝色（切到备忘也一样），
 * 加上页面内还各有一个蓝按钮，用户没法判断哪个才是主操作。
 *
 * 这里一次性锁死这条规则：
 *   1) 待办 / 备忘两个标签，页头蓝色按钮跟着切
 *   2) 快捷录入表单的提交键是次操作（灰），一屏只有一个蓝
 *   3) 资产台账 硬件 / 账号 两个标签，页头蓝按钮跟着切，工具栏「批量录入」是灰的
 *   4) 问题跟进 看板 / 外部支持单 两个标签，页头蓝按钮跟着切
 *   5) 新建时默认值跟着当前筛选：知识分类、资源类型
 *
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8827, CDP = 9362;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-primaryfollow-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1000));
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

    const rm = `(() => {
      modalFrames = [];
      document.getElementById('modalLayer').hidden = true;
      document.getElementById('modal').innerHTML = '';
      return true;
    })()`;
    await ev(rm);

    /* ---------- 隔离数据：一个项目 + 一条待办 ---------- */
    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '测试项目', code: 'T-1', status: 'active',
          client: { company: '测试客户', contact: '', phone: '', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true, assets: []
      }));
      const now = Date.now();
      DATA.logs.push({ id: 'l1', projectId: 'p1', planId: null, planIds: [], assetId: null, date: todayKey(),
        kind: 'todo', title: '一件事', detail: '', nextAction: '', priority: '', status: 'open', solution: '',
        owner: '', ownerId: '', updates: [], reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null });
      render();
      return true;
    })()`);

    /* ========== 1. 待办备忘：页头蓝按钮跟着标签 ========== */
    const issuesPrimary = await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; render();
      const read = () => ({
        todo: !!document.querySelector('#topActions .btn-primary[data-action="new-log"][data-kind="todo"]'),
        memo: !!document.querySelector('#topActions .btn-primary[data-action="new-log"][data-kind="note"]'),
        quickBlue: !!document.querySelector('#formItemInline button.btn-primary')
      });
      const onTodo = read();
      state.issueTab = 'memo'; render();
      const onMemo = read();
      state.issueTab = 'todo'; render();
      return { onTodo, onMemo };
    })()`);
    check(issuesPrimary.onTodo.todo && !issuesPrimary.onTodo.memo, '待办标签：页头「新增待办」是蓝色主操作，「记备忘」是灰的');
    check(issuesPrimary.onMemo.memo && !issuesPrimary.onMemo.todo, '切到备忘标签：蓝色主操作自动换成「记备忘」');
    check(!issuesPrimary.onTodo.quickBlue && !issuesPrimary.onMemo.quickBlue,
      '快捷录入表单的提交键改成次操作，一屏只有一个蓝色按钮');

    /* ========== 2. 资产台账：同上 ========== */
    const assetPrimary = await ev(`(() => {
      state.view = 'assets'; state.assetTab = 'assets'; render();
      const read = () => ({
        dev: !!document.querySelector('#topActions .btn-primary[data-action="new-asset"]'),
        acc: !!document.querySelector('#topActions .btn-primary[data-action="new-account"]'),
        batchBlue: !!document.querySelector('.filter-bar .btn-primary[data-action="asset-batch-open"]')
      });
      const onDev = read();
      state.assetTab = 'accounts'; render();
      const onAcc = read();
      state.assetTab = 'assets'; render();
      return { onDev, onAcc };
    })()`);
    check(assetPrimary.onDev.dev && !assetPrimary.onDev.acc, '硬件资产标签：页头蓝色是「登记设备」');
    check(assetPrimary.onAcc.acc && !assetPrimary.onAcc.dev, '账号资产标签：页头蓝色换成「登记账号」');
    check(!assetPrimary.onDev.batchBlue && !assetPrimary.onAcc.batchBlue, '工具栏「批量录入」不再抢蓝，全屏只有一个主操作');

    /* ========== 3. 问题跟进：外部支持单已并入问题，页头只有一个主操作 ========== */
    const opsPrimary = await ev(`(() => {
      state.view = 'ops'; state.opsTab = 'board'; render();
      const read = () => ({
        issue: !!document.querySelector('#topActions .btn-primary[data-action="new-log"]'),
        ticketPrimary: !!document.querySelector('#topActions .btn-primary[data-action="new-ticket"]'),
        newTicket: !!document.querySelector('#topActions [data-action="new-log"][data-external="1"]')
      });
      const onBoard = read();
      state.opsTab = 'list'; render();
      const onList = read();
      state.opsTab = 'board'; render();
      return { onBoard, onList };
    })()`);
    check(opsPrimary.onBoard.issue && !opsPrimary.onBoard.ticketPrimary, '问题看板：页头蓝色是「新建问题」');
    check(opsPrimary.onList.issue && !opsPrimary.onList.ticketPrimary && opsPrimary.onList.newTicket,
      '问题列表：主操作仍是「新建问题」，新建支持单是次按钮（外部单已并入问题）');

    /* ========== 4. 新建时的默认值跟着当前筛选 ========== */
    const knDefault = await ev(`(() => {
      state.view = 'knowledge'; state.knowledgeCat = 'ops'; render();
      document.querySelector('#topActions [data-action="knowledge-edit"]').click();
      const sel = document.querySelector('#formKnowledge select[name="category"]');
      const val = sel ? sel.value : '';
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      state.knowledgeCat = 'all'; render();
      return val;
    })()`);
    check(knDefault === 'ops', '知识库：在「运维手册」分类下新建，分类默认就是运维手册');

    const resDefault = await ev(`(() => {
      state.view = 'resources'; state.resKind = 'image'; render();
      document.querySelector('#topActions [data-action="resource-new"]').click();
      const form = document.getElementById('formResource');
      const kind = form ? form.dataset.resKind : '';
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      state.resKind = 'all'; render();
      return kind;
    })()`);
    check(resDefault === 'image', '常用资源：在「图片」筛选下添加，类型默认就是图片');

    console.log('\n主操作跟随标签回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
