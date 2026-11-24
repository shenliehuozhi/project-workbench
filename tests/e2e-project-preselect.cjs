/* 所属项目不自动选择：所有新建表单一律空着，候选只按活动情况排序；
 * 编辑已有记录、从具体问题/项目点进来带的 projectId 仍然保留。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8893, CDP = 8910;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projsel-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    /* 数据比事件绑定早：不等 boot 完，表单提交会走原生提交（submit 监听还没挂上） */
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 造三个项目：活动量 p2 > p3 > p1，验证顺序只看活动、不看建档顺序 */
    await ev(`(() => {
      DATA.projects = [
        { id:'p1', name:'甲项目', code:'A-1', createdAt:1000, status:'active', client:{company:'甲公司'} },
        { id:'p2', name:'乙项目', code:'B-2', createdAt:3000, status:'active', client:{company:'乙公司'} },
        { id:'p3', name:'丙项目', code:'C-3', createdAt:2000, status:'paused', client:{company:'丙公司'} }
      ];
      DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = [];
      DATA.tickets = [{ id:'t1', projectId:'p1', title:'一格老单', type:'fault', status:'open', no:'', updates:[] }];
      state.selectedProjectId = 'p1'; state.opsProject = 'p2';
    })()`);

    /* 1. 新建支持单：空着 + 按活动排序 + 没有把上次选中的 p2 顶上来 */
    const tk = await ev(`(() => {
      openTicketModal();
      const s = document.querySelector('#formTicket select[name="projectId"]');
      return { value: s.value, first: s.options[0].textContent, order: Array.from(s.options).map(o=>o.value) };
    })()`);
    check(tk.value === '' && tk.first.indexOf('请选择') >= 0, '新建外部支持单：所属项目默认空着，有明确占位');
    check(tk.order.slice(1).join(',') === 'p2,p3,p1', '候选按活动情况排序，不把上次选中项顶到最前：' + tk.order.join(','));

    /* 2. 筛选到某个项目再新建，也不能被筛选条件带偏 */
    const filtered = await ev(`(() => { state.opsProject = 'p1'; openTicketModal();
      return document.querySelector('#formTicket select[name="projectId"]').value; })()`);
    check(filtered === '', '在项目筛选视图下新建支持单，也不自动带入筛选的项目');
    await ev(`state.opsProject = 'all'`);

    /* 3. 其余带关联项目的表单：一律不预选，但保留占位 */
    const others = await ev(`(() => {
      const out = {};
      openLogModal();
      out.log = document.querySelector('#formLogEdit select[name="projectId"]').value;
      openAssetModal();
      out.asset = document.querySelector('#formAsset select[name="projectId"]').value;
      out.assetFirst = document.querySelector('#formAsset select[name="projectId"]').options[0].textContent;
      openAccountModal();
      out.account = document.querySelector('#formAccount select[name="projectId"]').value;
      openAssetBatchModal();
      out.batch = document.querySelector('#abatchProject').value;
      return out;
    })()`);
    check(others.log === '', '新建问题 / 待办 / 备忘：关联项目默认空着');
    check(others.asset === '' && /请选择/.test(others.assetFirst), '新建设备：关联项目默认空着且有占位');
    check(others.account === '', '新建账号资产：关联项目默认空着');
    check(others.batch === '', '批量录入资产：默认不归属任何项目');

    /* 4. 显式上下文仍然带入；编辑老单保持原值（不是「自动选择」） */
    const kept = await ev(`(() => {
      openTicketModal(null, { prefill: { projectId: 'p1' } });
      const pre = document.querySelector('#formTicket select[name="projectId"]').value;
      openTicketModal('t1');
      const ed = document.querySelector('#formTicket select[name="projectId"]').value;
      const edOrder = Array.from(document.querySelectorAll('#formTicket select[name="projectId"] option')).map(o=>o.value);
      closeModal();
      return { pre, ed, edOrder };
    })()`);
    check(kept.pre === 'p1', '从问题登记支持单：显式带入来源项目');
    check(kept.ed === 'p1' && kept.edOrder.slice(1).join(',') === 'p2,p3,p1',
      '编辑已有支持单：保留原项目，但候选仍按活动排序（' + kept.edOrder.join(',') + '）');

    /* 5. 空项目不允许提交 */
    const guard = await ev(`(() => {
      openTicketModal();
      const f = document.getElementById('formTicket');
      f.querySelector('[name="title"]').value = '没选项目的单';
      document.querySelector('#formTicket button[type="submit"]').click();
      const toast = document.getElementById('toast').textContent;
      const stillOpen = !!document.getElementById('formTicket');
      closeModal();
      return { toast, stillOpen };
    })()`);
    check(/请选择所属项目/.test(guard.toast) && guard.stillOpen, '不选项目提交会被拦下并提示选择');

    console.log('\n所属项目不自动选择 e2e：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
