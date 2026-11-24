/* 已填内容的 Markdown 字段默认进「预览（只读）」：编辑安排工作内容 / 反馈现场情况 / 卡点说明
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8896, CDP = 9396;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mdpreview-'));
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

    await ev(`(() => {
      localStorage.clear();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · WAF 替换采购', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'morning', projectId: 'p1', staff: ['pe1'],
          title: '## 现场排障\\n- 核对 **WAF** 策略\\n- 回滚预案归档',
          caseNote: '## 处理记录\\n- 已完成主备心跳\\n- 备份归档 v1',
          /* at 留空 = 刚改完状态还没交代：仍走编辑表单，才能测 Markdown 默认预览。
             已交代（at 有值）的安排现在走只读详情，不摆编辑控件 */
          status: 'part', hours: 4, feedback: { at: null, status: 'part', note: '' },
          issueIds: [], ticketIds: [] }],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    const stateOf = sel => ev(`(() => {
      const ta = document.querySelector(${JSON.stringify(sel)});
      if (!ta) return null;
      const wrap = ta.closest('.md-edit');
      const pv = wrap && wrap.querySelector('.md-preview');
      const tabOn = wrap && (wrap.querySelector('[data-md-tab="preview"]').classList.contains('is-on') ? 'preview' : 'edit');
      return {
        value: ta.value, taHidden: ta.hidden, pvHidden: pv ? pv.hidden : null, tabOn,
        pvHtml: pv ? pv.innerHTML : '', marked: ta.hasAttribute('data-md-preview-first'),
        mounted: ta.dataset.mdMounted === '1'
      };
    })()`);

    /* 1. 编辑安排：已填工作内容默认预览（只读），点「编辑」回到编辑态 */
    await ev(`(() => { openPlanModal('pl1'); return true; })()`);
    const a1 = await stateOf('#formPlan [name="title"]');
    check(!!a1 && a1.mounted && a1.marked, '工作内容已挂载编辑器且标记默认预览');
    check(a1.tabOn === 'preview' && a1.taHidden && !a1.pvHidden, '已填工作内容默认进预览、编辑框隐藏');
    check(/<h2>/.test(a1.pvHtml) && /<strong>/.test(a1.pvHtml), '预览把 Markdown 渲染成 HTML（只读）');
    await ev(`(() => { document.querySelector('#formPlan [data-md-tab="edit"]').click(); return true; })()`);
    const a2 = await stateOf('#formPlan [name="title"]');
    check(a2.tabOn === 'edit' && !a2.taHidden && a2.pvHidden, '点「编辑」切回编辑态，可继续修改');

    /* 2. 工作反馈：现场情况已填默认预览；卡点说明空内容保持编辑态 */
    await ev(`(() => { openPlanFeedbackModal('pl1'); return true; })()`);
    const b1 = await stateOf('#pfCase');
    check(!!b1 && b1.marked && b1.tabOn === 'preview' && b1.taHidden && !b1.pvHidden,
      '反馈现场情况已填，默认进预览（只读）');
    check(/<h2>/.test(b1.pvHtml) && /<ul>/.test(b1.pvHtml), '现场情况预览渲染成标题 / 列表');
    await ev(`(() => { document.querySelector('#pfCase').closest('.md-edit').querySelector('[data-md-tab="edit"]').click(); return true; })()`);
    const b2 = await stateOf('#pfCase');
    check(b2.tabOn === 'edit' && !b2.taHidden, '现场情况点「编辑」可改');
    const c1 = await stateOf('#pfCauseNote');
    check(!!c1 && c1.marked && c1.tabOn === 'edit' && !c1.taHidden,
      '卡点说明为空时保持编辑态，不影响录入');

    /* 3. 新建安排（工作内容空）保持编辑态 */
    await ev(`(() => { openPlanModal(null, todayKey(), 'p1', 'morning', 'work'); return true; })()`);
    const d1 = await stateOf('#formPlan [name="title"]');
    check(!!d1 && d1.value === '' && d1.tabOn === 'edit' && !d1.taHidden,
      '新建安排工作内容为空，保持编辑态可直接输入');

    console.log('\nMarkdown 默认只读预览：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
