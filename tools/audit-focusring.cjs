/* 焦点环体检：把每个页面 / 主要弹窗里的可聚焦元素挨个 focus 一遍，
 * 记下还有谁在用浏览器原生的 focus 环（新版 Chrome 是黑白双色硬框，看着像画错的黑框）。
 * 用法：node tools/audit-focusring.cjs
 * 数据：把真实 data 目录复制到临时目录跑，不写真实库。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8841, CDP = 9376;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-focus-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
try { fs.rmSync(path.join(DATA, 'settings.json'), { force: true }); } catch (e) {}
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
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot', 60000);

    /* 在页面里常驻一个体检函数：focus 每个可见可聚焦元素，读原生环 */
    await ev(`window.__auditFocus = async (rootSel) => {
      const root = rootSel ? document.querySelector(rootSel) : document;
      if (!root) return null;
      const sel = 'a[href],button,input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),[contenteditable="true"]';
      const out = [];
      const active = document.activeElement;
      for (const el of Array.from(root.querySelectorAll(sel))) {
        if (el.disabled || el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        try { el.focus({ preventScroll: true }); } catch (e) { continue; }
        /* :focus-visible 的判定是异步落地的：不隔一个任务读到的还是 UA 默认环 */
        await new Promise(r => setTimeout(r, 0));
        const cs = getComputedStyle(el);
        const w = parseFloat(cs.outlineWidth) || 0;
        /* 只揪「原生 / 纯黑」的环：outline-style:auto 是浏览器默认样式；
           rgb 三通道都低于 40 的是它的黑白硬框。品牌色细环不算问题 */
        const nums = (cs.outlineColor || '').split('(')[1];
        const rgb = nums ? nums.split(')')[0].split(',').map(x => parseFloat(x)) : [];
        const dark = rgb.length >= 3 && rgb[0] < 40 && rgb[1] < 40 && rgb[2] < 40;
        const native = cs.outlineStyle === 'auto' || (dark && w > 0);
        if (cs.outlineStyle !== 'none' && w > 0 && native) {
          const cls = (el.className || '').toString().trim().split(/\\s+/).slice(0, 3).join('.');
          out.push({
            tag: el.tagName.toLowerCase(),
            cls: cls,
            type: el.getAttribute('type') || '',
            id: el.id || '',
            w: cs.outlineWidth,
            style: cs.outlineStyle,
            color: cs.outlineColor,
            offset: cs.outlineOffset,
            focusVisible: el.matches(':focus-visible'),
            text: (el.getAttribute('placeholder') || el.textContent || '').trim().slice(0, 24)
          });
        }
      }
      try { if (active && active.focus) active.focus({ preventScroll: true }); else document.body.focus(); } catch (e) {}
      return out;
    };`);

    const report = [];
    const run = async (label, expr) => {
      try {
        if (expr) { await ev(expr); await sleep(650); }
        const hits = await ev(`window.__auditFocus()`);
        if (hits && hits.length) {
          report.push({ label, hits });
          console.log('\n## ' + label + '  (' + hits.length + ')');
          hits.forEach(h => console.log('   - ' + h.tag + (h.type ? '[' + h.type + ']' : '') +
            (h.cls ? '.' + h.cls : '') + '  ' + h.w + ' ' + h.style + ' ' + h.color +
            '  focusVisible=' + h.focusVisible + '  «' + h.text + '»'));
        } else {
          console.log('OK  ' + label);
        }
      } catch (e) {
        console.log('SKIP ' + label + ' → ' + String(e.message).slice(0, 160));
      }
    };

    /* ---- 各主视图 ---- */
    const views = ['dashboard', 'calendar', 'projects', 'people', 'assets', 'issues', 'ops', 'knowledge', 'resources', 'files', 'data', 'review', 'leave'];
    for (const v of views) {
      await run('视图 ' + v, `(() => { state.view = '${v}'; render(); })()`);
    }

    /* ---- 主要弹窗 ---- */
    const modals = [
      ['安排编辑', `(() => { const p = DATA.plans.find(x => x.kind !== 'note') || DATA.plans[0]; if (!p) return; openPlanModal(p.id); })()`],
      ['安排只读', `(() => { const p = DATA.plans[0]; if (p) openPlanReadOnly(p.id); })()`],
      ['问题处理', `(() => { const it = (DATA.issues || [])[0]; if (it) openIssueModal(it.id); })()`],
      ['支持单详情', `(() => { const t = (DATA.tickets || []).find(x => x.status !== 'closed') || (DATA.tickets || [])[0]; if (t) openTicketDetail(t.id); })()`],
      ['支持单关闭', `(() => { const t = (DATA.tickets || [])[0]; if (t) openCloseTicketModal(t.id); })()`],
      ['处置反馈', `(() => { const l = (DATA.logs || []).find(x => x.kind === 'memo') || (DATA.logs || [])[0]; if (l) openResolveModal(l.id); })()`],
      ['项目档案', `(() => { const p = (DATA.projects || [])[0]; if (p) openProjectModal(p.id); })()`],
      ['资产详情', `(() => { const a = (DATA.assets || [])[0]; if (a) openAssetDetail(a.id); })()`],
      ['人员档案', `(() => { const p = (DATA.people || [])[0]; if (p) openPersonModal(p.id); })()`],
      ['跟单', `(() => { const f = (DATA.follows || DATA.assets || [])[0]; if (f) openFollowModal(f.id); })()`],
      ['快速记录', `(() => { openCaptureModal(); })()`],
      ['全局搜索', `(() => { openSearchModal(); })()`],
      ['主题', `(() => { openThemeModal(); })()`],
      ['复核说明', `(() => { openSettleHelpModal(); })()`],
      ['知识库编辑', `(() => { openKnowledgeForm(); })()`],
      ['资源编辑', `(() => { openResourceForm(); })()`],
      ['项目速览', `(() => { const p = (DATA.projects || [])[0]; if (p) openProjectPeek(p.id); })()`]
    ];
    for (const [label, expr] of modals) {
      await run('弹窗 ' + label, `(() => { closeModal({ hard: true }); ${expr} })()`);
    }

    const total = report.reduce((n, r) => n + r.hits.length, 0);
    console.log('\n========== 合计 ' + total + ' 处原生焦点环 ==========');
    const byCls = {};
    report.forEach(r => r.hits.forEach(h => {
      const k = h.tag + (h.type ? '[' + h.type + ']' : '') + (h.cls ? '.' + h.cls : '');
      byCls[k] = (byCls[k] || 0) + 1;
    }));
    Object.entries(byCls).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log('  ' + n + 'x  ' + k));
    process.exitCode = total ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
