/* 工作安排只读详情的截图，开发自用。两栏骨架：左列陈述内容，右栏排期 / 交代结果 / 工时。
   用法：node tools/shot-planro.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8947, CDP = 9447;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-planro-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const info = await ev(`(async () => {
      localStorage.clear();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · 互联网出口 WAF 替换', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' },
                 { id: 'pe2', name: '黄伟雄', department: '安全交付部', role: '实施工程师' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'allday', projectId: 'p1', staff: ['陈磊'], staffIds: ['pe1'],
          title: '## 策略下发与回滚验证\\n- 完成 6 台 WAF 的 **OWASP 规则集** 下发\\n- 主备心跳、会话同步各验证一轮\\n- 回滚预案在测试口跑通一次',
          caseNote: '## 现场记录\\n- 01:20 到达机房，与客户值班工程师确认变更窗口\\n- 02:05 策略下发完成，误报在登录接口有 3 条，已加白\\n- 03:40 回滚演练完成，耗时 8 分钟',
          leftover: '登录接口白名单需要在下个窗口收敛到 2 条',
          note: '交换机侧 ACL 由客户网络组配合；变更单号 CHG-20261109-07',
          status: 'done', hours: 8,
          feedback: { at: Date.now(), status: 'done', cause: '', causeNote: '', supportIds: ['pe2'] },
          issueIds: ['lg1'], ticketIds: [] },
          /* 请假也要走同一套两栏：没有「交付物」一节，编号不能跳号 */
          { id: 'pl2', date: todayKey(), period: 'morning', kind: 'leave', leaveType: 'personal',
            projectId: '', staff: ['陈磊'], staffIds: ['pe1'], title: '上午复诊，下午回岗',
            caseNote: '', leftover: '', note: '', status: 'todo', hours: 4,
            feedback: { at: null, status: '', note: '', cause: '', causeNote: '', supportIds: [] },
            issueIds: [], ticketIds: [] }],
        logs: [{ id: 'lg1', projectId: 'p1', date: todayKey(), kind: 'issue', title: '登录接口误拦截导致验证码不显示',
          status: 'open', detail: '', solution: '', updates: [], planIds: ['pl1'], reopenCount: 0,
          createdAt: Date.now(), updatedAt: Date.now(), resolvedAt: null }],
        assets: [], tickets: [], accounts: [], batches: [], slots: [], attachments: [], knowledge: [], events: [],
        templates: [], templatesSeeded: true
      }));
      render();
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      openPlanReadOnly('pl1', 'plan');
      await new Promise(r => setTimeout(r, 700));
      const m = document.getElementById('modal');
      const main = m && m.querySelector('.pf-main');
      const side = m && m.querySelector('.pf-side');
      const body = m && m.querySelector('.plan-ro');
      return {
        max: m ? m.classList.contains('modal-max') : null,
        bodyPad: body ? getComputedStyle(body).padding : '',
        mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
        sideW: side ? Math.round(side.getBoundingClientRect().width) : 0,
        blocks: Array.prototype.map.call(m.querySelectorAll('.ro-block-head b'), b => b.textContent.trim()),
        overflowX: body ? body.scrollWidth > body.clientWidth + 1 : null
      };
    })()`);
    console.log('详情 →', JSON.stringify(info));
    await sleep(300);
    await shot('planro-' + THEME);

    /* 请假详情：没有交付物一节，编号要接着排，不跳号 */
    const leave = await ev(`(async () => {
      closeModal();
      await new Promise(r => setTimeout(r, 250));
      openPlanReadOnly('pl2', 'plan');
      await new Promise(r => setTimeout(r, 600));
      const m = document.getElementById('modal');
      return { title: (m.querySelector('.modal-title') || {}).textContent || '',
        blocks: Array.prototype.map.call(m.querySelectorAll('.ro-block-head b'), b => b.textContent.trim()) };
    })()`);
    console.log('请假详情 →', JSON.stringify(leave));
    await sleep(300);
    await shot('planro-leave-' + THEME);

    console.log('已存图：planro-' + THEME + '.png / planro-leave-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
