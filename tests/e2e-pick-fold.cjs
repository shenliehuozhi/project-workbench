/* 关联选择列表：已解决条目的折叠 / 展开 / 筛选 / 已勾选保留 · 端到端回归 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8991, CDP = 8992;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pickfold-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
    const id = ++seq; pending.set(id, { res, rej });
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
  const consoleErrors = [];
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        consoleErrors.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    const r = await ev(`(() => {
      DATA.projects = [{ id: 'p1', name: '星海供应链', code: 'XH-001', status: 'active' }];
      const mk = (id, title, status, kind, extra) => Object.assign({
        id, title, kind: kind || 'issue', projectId: 'p1', status, date: todayKey(),
        createdAt: Date.now(), updatedAt: Date.now(), content: '', updates: []
      }, extra || {});
      DATA.logs = [
        mk('open-1', '在办问题A', 'doing'),
        mk('done-1', '已解决问题B', 'resolved'),
        mk('done-2', '已关闭工单C', 'resolved', 'issue', { ticket: { no: 'CASE-1', status: 'closed' } }),
        mk('done-pick', '已解决但仍关联D', 'resolved'),
        mk('open-2', '在办问题E', 'waiting'),
        mk('open-3', '在办问题F', 'open'),
        mk('open-4', '在办问题G', 'doing'),
        mk('open-5', '在办问题H', 'waiting')
      ];
      const sel = ['done-pick'];
      const html = logPickListHtml(sel);
      document.body.innerHTML = '<div class="pick-wrap">' + html + '</div>';
      const fold = document.querySelector('.pick-fold');
      const summary = fold ? fold.querySelector('summary') : null;
      const pickOf = id => document.querySelector('.pick-item input[value="' + id + '"]');
      const before = {
        hasFold: !!fold, foldOpen: fold ? fold.open : null,
        summary: summary ? summary.textContent : '',
        openVisible: !!pickOf('open-1'),
        closedInFold: !!fold && !!fold.querySelector('input[value="done-1"]'),
        pickedResolvedInOn: (() => { const i = pickOf('done-pick'); return !!i && i.checked && !i.closest('.pick-fold'); })(),
        titleCount: (document.querySelector('.pick-wrap > summary') || document.body).textContent
      };
      /* 筛选关键词：折叠区应自动展开，命中的已解决项可见 */
      const input = document.querySelector('[data-pick-filter]');
      if (input) { input.value = '已解决问题B'; filterPickList(input); }
      const afterFilter = {
        foldOpen: fold ? fold.open : null,
        hitVisible: (() => { const i = pickOf('done-1'); return !!i && i.closest('label').style.display !== 'none'; })(),
        missHidden: (() => { const i = pickOf('open-1'); return !!i && i.closest('label').style.display === 'none'; })()
      };
      return { before, afterFilter, hasFilter: !!input };
    })()`);

    check(r.before.hasFold, '已解决 / 已关闭条目收进可展开分组');
    check(r.before.foldOpen === false, '分组默认折叠');
    check(/2 条/.test(r.before.summary), '分组摘要显示折叠条数：' + r.before.summary.trim());
    check(r.before.openVisible, '在办条目直接可见');
    check(r.before.closedInFold, '未勾选的已解决条目在折叠区里');
    check(r.before.pickedResolvedInOn, '已勾选的已解决项仍在「已关联」区可见');
    check(!/已关联[\s\S]*已关联/.test(r.before.titleCount || ''), '选择区摘要的「已关联 N 条」不重复');
    check(r.hasFilter && r.afterFilter.foldOpen === true, '筛选时折叠区自动展开');
    check(r.afterFilter.hitVisible && r.afterFilter.missHidden, '筛选只显示命中项');
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n关联列表折叠 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
