/* 已交代过的安排：点「编辑安排 / 编写反馈」先看只读详情（按类别陈述安排 / 总结 / 状态），
 * 不摆表单控件、不挂 Markdown 编辑工具栏；点底部明确入口才进入编辑态。
 * 独立数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-planro-'));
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
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [
          { id: 'pl1', date: todayKey(), period: 'morning', projectId: 'p1', staff: ['pe1'],
            title: '## 现场排障\\n- 核对 **WAF** 策略', caseNote: '## 处理记录\\n- 已完成主备心跳',
            leftover: '策略回滚预案待归档', note: '交接已完成', status: 'done', hours: 4,
            feedback: { at: Date.now(), status: 'done', note: '已完成主备心跳', cause: '', causeNote: '', supportIds: [] },
            issueIds: ['lg1'], ticketIds: ['tkA'] },
          { id: 'pl2', date: todayKey(), period: 'afternoon', projectId: 'p1', staff: ['pe1'],
            title: '还没交代的安排', caseNote: '', leftover: '', note: '', status: 'todo', hours: 4,
            feedback: { at: null, status: '', note: '', cause: '', causeNote: '', supportIds: [] },
            issueIds: [], ticketIds: [] }
        ],
        logs: [{ id: 'lg1', projectId: 'p1', date: todayKey(), kind: 'todo', title: '导出巡检报告',
          status: 'open', detail: '', solution: '', updates: [], planIds: ['pl1'], reopenCount: 0,
          createdAt: Date.now(), updatedAt: Date.now(), resolvedAt: null }],
        assets: [], tickets: [{ id: 'tkA', no: 'GD-1001', title: '原厂巡检支持', vendor: '绿盟',
          projectId: 'p1', type: 'fault', status: 'open', openedAt: Date.now(), updates: [] }],
        accounts: [], batches: [], slots: [], attachments: [], knowledge: [], events: [],
        templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    const roState = () => ev(`(() => {
      const m = document.getElementById('modal');
      const ro = m.querySelector('.plan-ro');
      return {
        hasRo: !!ro,
        from: ro ? ro.dataset.roFrom : '',
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        inputs: m.querySelectorAll('input').length,
        selects: m.querySelectorAll('select').length,
        textareas: m.querySelectorAll('textarea').length,
        mdEdits: m.querySelectorAll('.md-edit').length,
        mdTabs: m.querySelectorAll('[data-md-tab]').length,
        segs: m.querySelectorAll('.pf-seg').length,
        blocks: Array.prototype.map.call(m.querySelectorAll('.ro-block-head b'), x => x.textContent),
        text: ro ? ro.textContent : '',
        linkedRows: m.querySelectorAll('.ro-linked-row').length,
        linkedBtns: m.querySelectorAll('.ro-linked-row button, .ro-linked-row input').length,
        editPlanBtn: !!m.querySelector('[data-action="plan-ro-edit-plan"]'),
        editFbBtn: !!m.querySelector('[data-action="plan-ro-edit-feedback"]'),
        tipSvg: (() => {
          const s = m.querySelector('.ro-tip svg');
          if (!s) return null;
          const r = s.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) };
        })()
      };
    })()`);

    /* 1. 已交代：编辑安排入口进只读详情，整块没有表单 / 编辑控件 */
    await ev(`(() => { openPlanModal('pl1'); return true; })()`);
    const a = await roState();
    check(a.hasRo && /工作安排详情/.test(a.title), '已交代安排打开为只读详情');
    check(a.inputs === 0 && a.selects === 0 && a.textareas === 0, '只读详情不含任何输入框 / 下拉 / 文本框');
    check(a.mdEdits === 0 && a.mdTabs === 0 && a.segs === 0, '只读详情不含 Markdown 工具栏 / 状态选择按钮');
    check(a.blocks.indexOf('① 这条是什么') >= 0 && a.blocks.some(t => /交代结果$/.test(t)),
      '按类别陈述：基本信息 / 交代结果分块展示：' + a.blocks.join(' | '));
    check(a.blocks.some(t => /交付物 \/ 附件$/.test(t)),
      '只读详情也列出交付物 / 附件（能看能下载，上传入口留在编辑态）：' + a.blocks.join(' | '));
    check(/项目工作/.test(a.text) && /已完成/.test(a.text) && /核对/.test(a.text),
      '陈述里含类型 / 状态 / 安排内容');
    check(/已完成主备心跳/.test(a.text) && /策略回滚预案待归档/.test(a.text) && /交接已完成/.test(a.text),
      '陈述里含工作总结 / 遗留问题 / 备注');
    check(a.linkedRows === 2 && a.linkedBtns === 0, '关联事项以文字陈述，不出现摘掉 / 记进展按钮');
    check(a.editPlanBtn && a.editFbBtn, '底部保留明确的编辑入口');
    check(!!a.tipSvg && a.tipSvg.w <= 20 && a.tipSvg.h <= 20,
      '只读提示图标尺寸正常（' + (a.tipSvg ? a.tipSvg.w + '×' + a.tipSvg.h : '无') + '），不撑爆内容');

    /* 2. 点「编辑安排」才进入表单 */
    await ev(`(() => { document.querySelector('[data-action="plan-ro-edit-plan"]').click(); return true; })()`);
    const b = await ev(`(() => {
      const f = document.getElementById('formPlan');
      return { hasForm: !!f, editId: f && f.dataset.editId, hasTextarea: !!f && !!f.querySelector('textarea[name="title"]') };
    })()`);
    check(b.hasForm && b.editId === 'pl1' && b.hasTextarea, '点「编辑安排」进入原编辑表单');

    /* 3. 编写反馈入口同样先只读，点「修改反馈」进反馈表单 */
    await ev(`(() => { openPlanFeedbackModal('pl1'); return true; })()`);
    const c = await roState();
    check(c.hasRo && c.from === 'feedback', '编写反馈入口也先给只读详情');
    check(c.inputs === 0 && c.textareas === 0 && c.mdEdits === 0, '反馈只读态同样不摆编辑控件');
    await ev(`(() => { document.querySelector('[data-action="plan-ro-edit-feedback"]').click(); return true; })()`);
    const d = await ev(`(() => {
      const m = document.getElementById('modal');
      return { hasFb: !!m.querySelector('.pf-body'), hasCase: !!m.querySelector('#pfCase') };
    })()`);
    check(d.hasFb && d.hasCase, '点「修改反馈」进入反馈编辑表单');

    /* 4. 还没交代的安排：保持原来的直接编辑，不被只读挡住 */
    await ev(`(() => { openPlanModal('pl2'); return true; })()`);
    const e = await ev(`(() => ({
      ro: !!document.querySelector('.plan-ro'), form: !!document.getElementById('formPlan')
    }))()`);
    check(!e.ro && e.form, '未交代安排仍直接进编辑表单');

    /* 5. 保存反馈后（at 有值）再点编写反馈：进只读 */
    await ev(`(() => {
      const q = DATA.plans.find(x => x.id === 'pl2');
      q.status = 'done'; q.feedback.at = Date.now();
      openPlanFeedbackModal('pl2');
      return true;
    })()`);
    const f2 = await roState();
    check(f2.hasRo && f2.text.indexOf('还没交代的安排') >= 0, '交代后编写反馈进只读详情');

    console.log('\n已交代安排只读详情：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
