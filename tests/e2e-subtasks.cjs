/* 子任务回归：详情弹窗直接看到 / 勾选 / 添加 / 删除清单，操作后仍留在详情。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8832, CDP = 9366;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-subtasks-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 900) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) }],
        people: [], plans: [], logs: [
          { id: 'l1', projectId: 'p1', date: todayKey(), kind: 'todo', title: '12月4日DDOS变更',
            detail: '准备账户和所有GEOP规则', status: 'open', solution: '', owner: '', ownerId: '',
            subtasks: [ { id: 's1', title: '准备账户和所有GEOP规则', done: false },
                        { id: 's2', title: 'Sync防护算法从1.SafeConnect换成2.DynamicCheck', done: false } ],
            updates: [], createdAt: Date.now(), resolvedAt: null }
        ], tickets: [], attachments: [], knowledge: [], events: [], batches: [], slots: [], copies: [],
        templates: [], templatesSeeded: true, assets: [], accounts: []
      }));
      state.view = 'issues'; render();
      return true;
    })()`);
    await settle();

    const badgeQuery = `(() => {
      const btn = document.querySelector('[data-action="open-issue"][data-id="l1"]');
      const row = btn && (btn.closest('tr') || btn.closest('[data-issue-card]'));
      const el = row && row.querySelector('.st-badge');
      return el ? el.textContent.trim() : '';
    })()`;
    const listBadge = await ev(badgeQuery);
    check(/0\/2/.test(listBadge), '列表仍显示 0/2 进度徽章（实际：' + listBadge + '）');

    await ev(`closeModal(); openIssueModal('l1')`);
    await settle();
    const detail = await ev(`(() => {
      const box = document.querySelector('#modal .subtask-box');
      const items = box ? Array.from(box.querySelectorAll('.subtask-item')) : [];
      const head = Array.from(document.querySelectorAll('#modal .sub-head span'))
        .map(x => x.textContent).find(t => /子任务/.test(t)) || '';
      return { hasBox: !!box, n: items.length, titles: items.map(x => x.querySelector('.st-title').textContent),
        head, add: !!(box && box.querySelector('[data-subtask-title]')) };
    })()`);
    check(detail.hasBox && detail.n === 2, '详情弹窗里直接列出两条子任务清单');
    check(/准备账户/.test(detail.titles.join('|')) && /DynamicCheck/.test(detail.titles.join('|')), '清单文字与列表上看到的两条一致');
    check(/子任务（0\/2）/.test(detail.head), '详情小节标题写「子任务（0/2）」');
    check(detail.add, '详情里带新增子任务输入框');

    const toggled = await ev(`(async () => {
      document.querySelector('#modal .subtask-item .st-check').click();
      await new Promise(r => setTimeout(r, 350));
      const box = document.querySelector('#modal .subtask-box');
      return { stillDetail: !!document.querySelector('#modal .issue-summary'),
        done: box ? box.querySelectorAll('.subtask-item.is-done').length : -1,
        head: Array.from(document.querySelectorAll('#modal .sub-head span')).map(x => x.textContent).find(t => /子任务/.test(t)) || '',
        stored: DATA.logs.find(x => x.id === 'l1').subtasks.filter(s => s.done).length };
    })()`);
    check(toggled.stillDetail && toggled.done === 1 && toggled.stored === 1, '详情里打勾后仍留在详情，库中同步 done');
    check(/子任务（1\/2）/.test(toggled.head), '打勾后小节计数变 1/2');

    const added = await ev(`(async () => {
      const input = document.querySelector('#modal .subtask-box [data-subtask-title]');
      input.value = '核对 GEOP 规则版本';
      document.querySelector('#modal .subtask-box [data-action="subtask-add"]').click();
      await new Promise(r => setTimeout(r, 350));
      const box = document.querySelector('#modal .subtask-box');
      return { stillDetail: !!document.querySelector('#modal .issue-summary'),
        n: box ? box.querySelectorAll('.subtask-item').length : -1,
        stored: DATA.logs.find(x => x.id === 'l1').subtasks.length };
    })()`);
    check(added.stillDetail && added.n === 3 && added.stored === 3, '详情里新增子任务后仍在详情，清单与库同步为 3 条');

    const removed = await ev(`(async () => {
      const items = document.querySelectorAll('#modal .subtask-item');
      items[1].querySelector('[data-action="subtask-del"]').click();
      await new Promise(r => setTimeout(r, 350));
      const box = document.querySelector('#modal .subtask-box');
      return { stillDetail: !!document.querySelector('#modal .issue-summary'),
        n: box ? box.querySelectorAll('.subtask-item').length : -1,
        stored: DATA.logs.find(x => x.id === 'l1').subtasks.length };
    })()`);
    check(removed.stillDetail && removed.n === 2 && removed.stored === 2, '详情里删除子任务后仍在详情，清单与库同步为 2 条');

    await ev(`closeModal(); openLogModal('l1')`);
    await settle();
    const editBox = await ev(`(() => {
      const box = document.querySelector('#formLogEdit .subtask-box');
      return { has: !!box, n: box ? box.querySelectorAll('.subtask-item').length : 0 };
    })()`);
    check(editBox.has && editBox.n === 2, '编辑原始记录弹窗里子任务清单仍在（两处共用）');

    await ev(`closeModal(); render()`);
    await settle();
    const badge = await ev(badgeQuery);
    check(/1\/2/.test(badge), '列表进度徽章随详情操作更新为 1/2（实际：' + badge + '）');

    console.log('结果：' + pass + ' 项通过，' + fail + ' 项失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
