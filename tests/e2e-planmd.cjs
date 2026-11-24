/* 工作安排「工作内容」：大文本框 + Markdown 编辑 / 预览 / 摘要渲染回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8891, CDP = 9391;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planmd-'));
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
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · WAF 替换采购', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    /* 1. 工作内容改成大文本框，并挂上 Markdown 编辑器 */
    const t1 = await ev(`(() => {
      openPlanModal(null, todayKey(), 'p1', 'morning', 'work');
      const f = document.getElementById('formPlan');
      const ta = f.querySelector('[name="title"]');
      return {
        tag: ta.tagName, mdMounted: ta.dataset.mdMounted === '1',
        minH: parseInt(getComputedStyle(ta).minHeight, 10) || 0,
        required: ta.hasAttribute('required'),
        wrap: !!ta.closest('.md-edit'),
        tools: f.querySelectorAll('[data-md-cmd]').length,
        previewTab: !!f.querySelector('[data-md-tab="preview"]'),
        imageBtn: !!f.querySelector('[data-md-cmd="image"]'),
        mdProject: ta.dataset.mdProject || ''
      };
    })()`);
    check(t1.tag === 'TEXTAREA' && t1.minH >= 140 && t1.required, '工作内容是大文本框（≥140px）且仍必填');
    check(t1.mdMounted && t1.wrap && t1.tools >= 7 && t1.previewTab && t1.imageBtn,
      '工作内容已挂 Markdown 编辑器：工具栏 / 预览 / 插图都在');
    check(t1.mdProject === 'p1', '工作内容的截图归属项目跟随表单所选项目');

    /* 2. Markdown 预览确实渲染成 HTML */
    const MD_TEXT = '## 盘点接口联调\n- 核对 WAF 策略\n- **回滚预案**归档';
    const t2 = await ev(`(() => {
      const f = document.getElementById('formPlan');
      const ta = f.querySelector('[name="title"]');
      ta.value = ${JSON.stringify(MD_TEXT)};
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      f.querySelector('[data-md-tab="preview"]').click();
      const prev = f.querySelector('.md-preview');
      const r = { html: prev.innerHTML, previewShown: !prev.hidden, editorHidden: ta.hidden };
      f.querySelector('[data-md-tab="edit"]').click();
      r.back = !ta.hidden && prev.hidden;
      return r;
    })()`);
    check(t2.previewShown && t2.editorHidden && /<h2>/.test(t2.html) && /<ul>/.test(t2.html) && /<strong>/.test(t2.html),
      '点「预览」按 Markdown 渲染：标题 / 列表 / 加粗');
    check(t2.back === true, '预览可切回编辑，原文不丢');

    /* 3. 保存后原文保留，列表 / 表格只显示去掉格式符号的摘要 */
    const t3 = await ev(`(() => {
      const f = document.getElementById('formPlan');
      f.requestSubmit();
      const ps = DATA.plans.filter(p => (p.title || '').indexOf('盘点接口联调') >= 0);
      const p = ps[ps.length - 1];
      const body = planTableBody([todayKey()], {});
      const box = document.createElement('div'); box.innerHTML = body;
      const btn = Array.prototype.slice.call(box.querySelectorAll('.wk-work .wk-link'))
        .filter(b => /盘点接口联调/.test(b.textContent))[0];
      return {
        saved: !!p, raw: p ? p.title : '',
        cell: btn ? btn.textContent : '',
        plain: mdText(${JSON.stringify(MD_TEXT)})
      };
    })()`);
    check(t3.saved && t3.raw === MD_TEXT, '保存后工作内容保留 Markdown 原文（不丢格式、不转义）');
    check(/盘点接口联调/.test(t3.cell) && !/##|\*\*/.test(t3.cell) && /核对 WAF 策略/.test(t3.cell),
      '工作安排表格里显示纯文本摘要，不露出 ## / ** 记号');
    check(/盘点接口联调/.test(t3.plain) && !/##|\*\*/.test(t3.plain),
      'mdText 把 Markdown 压成可搜索 / 可导出的纯文本');

    /* 4. 工作反馈弹窗的「工作内容 · 只读」按 Markdown 渲染 */
    const t4 = await ev(`(() => {
      const p = DATA.plans.filter(x => (x.title || '').indexOf('盘点接口联调') >= 0).pop();
      openPlanFeedbackModal(p.id, {});
      const box = document.querySelector('.pf-work-title');
      return { html: box ? box.innerHTML : '', hasBody: !!box && !!box.querySelector('.md-body') };
    })()`);
    check(t4.hasBody && /<h2>/.test(t4.html) && /<strong>/.test(t4.html),
      '反馈弹窗只读区把工作内容渲染成 Markdown');

    /* 5. 切项目会同步更新截图归属 */
    const t5 = await ev(`(() => {
      openPlanModal(null, todayKey(), '', 'morning', 'work');
      const f = document.getElementById('formPlan');
      const ta = f.querySelector('[name="title"]');
      pickProject(f.querySelector('[data-proj-picker]'), 'p1');
      return { hid: f.querySelector('[name="projectId"]').value, md: ta.dataset.mdProject || '' };
    })()`);
    check(t5.hid === 'p1' && t5.md === 'p1', '表单里改项目后，工作内容截图的归属跟着切');

    /* 6. 请假模式仍可不填工作内容，但提示支持 Markdown */
    const t6 = await ev(`(() => {
      openPlanModal(null, todayKey(), null, 'allday', 'leave');
      const ta = document.querySelector('#formPlan [name="title"]');
      return { required: ta.hasAttribute('required'), ph: ta.placeholder, md: ta.dataset.mdMounted === '1' };
    })()`);
    check(t6.required === false && /Markdown/.test(t6.ph) && t6.md === true,
      '请假事由仍可留空，且同样支持 Markdown 编辑');

    console.log('\n工作内容 Markdown 回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
