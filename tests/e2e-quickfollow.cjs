/* 待办列表「快捷追加跟进」回归
 * 覆盖：按钮在操作列 / 就地展开 / 上一次跟进的提示 / 空内容拦截 /
 *       提交后追加流水且不改状态 / 下一步同步到事项 / Esc 收起 / 归档行不给按钮
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 用法：node tests/e2e-quickfollow.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8834, CDP = 9367;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-qfollow-'));
const DATA = path.join(TMP, 'data');
const SHOTS = path.join(os.tmpdir(), 'wb-shot-qfollow');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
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
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot ' + path.join(SHOTS, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造数据：一条有待办的记录（带 2 条历史跟进）、一条已完成的、一条已归档的 */
    await ev(`(() => {
      const t = todayKey();
      if (!DATA.projects.some(p => p.id === 'p1')) {
        DATA.projects.push({ id: 'p1', name: '2026广州农商行ads采购项目', code: 'ED2026', manager: '徐子君',
          status: 'active', color: '#2D7FF9', client: { company: '广州农商行' } });
      }
      DATA.logs = [
        { id: 't1', kind: 'todo', projectId: 'p1', title: '整理等保整改材料', date: t, dueDate: t,
          status: 'open', priority: 'q1', planIds: [], detail: '', createdAt: 1, updatedAt: 1,
          updates: [
            { id: 'u1', at: Date.now() - 86400000 * 2, date: t, status: 'open', text: '已找客户要来上一版整改表', next: '对照新标准过一遍', nextDue: '' },
            { id: 'u2', at: Date.now() - 86400000, date: t, status: 'open', text: '差异清单列了 12 条，发给客户确认', next: '等客户回话', nextDue: '' }
          ] },
        { id: 't2', kind: 'todo', projectId: 'p1', title: '安排下周巡检窗口', date: t, dueDate: '',
          status: 'open', priority: '', planIds: [], detail: '', createdAt: 2, updatedAt: 1, updates: [] },
        { id: 't3', kind: 'todo', projectId: 'p1', title: '已完成的活', date: t, dueDate: t,
          status: 'resolved', priority: '', planIds: [], detail: '', createdAt: 3, updatedAt: 2,
          resolvedAt: Date.now() - 3600000, archivedAt: 0, updates: [] },
        { id: 't4', kind: 'todo', projectId: 'p1', title: '已归档的活', date: t, dueDate: t,
          status: 'resolved', priority: '', planIds: [], detail: '', createdAt: 4, updatedAt: 2,
          resolvedAt: Date.now() - 7200000, archivedAt: Date.now() - 3600000, updates: [] },
        { id: 't5', kind: 'issue', projectId: 'p1', title: '出口策略偶发丢包', date: t,
          status: 'open', priority: '', planIds: [], detail: '', createdAt: 5, updatedAt: 3, updates: [] }
      ];
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; state.todoView = 'list';
      render();
    })()`);
    await sleep(400);

    /* ① 操作列有按钮，且未完成的两条都有 */
    const btns = await ev(`(() => {
      const b = Array.from(document.querySelectorAll('#content .issue-table tbody [data-action="follow-quick"]'));
      return { n: b.length, titles: b.map(x => x.title), cells: b.map(x => x.closest('td').children.length) };
    })()`);
    check(btns.n === 2, '未完成的两条待办各有一个快捷跟进按钮（实际 ' + btns.n + '）');
    check(btns.titles.every(t => /快捷追加跟进/.test(t)), '按钮 title 说明是快捷追加跟进');
    check(btns.cells.every(c => c >= 3), '操作列里跟进 / 完成 / 更多 三个动作都在（每格 ' + JSON.stringify(btns.cells) + ' 个子元素）');

    /* ② 点按钮弹小窗：标题带待办名、焦点在正文、上一次跟进作参照 */
    await ev(`document.querySelector('#content [data-action="follow-quick"][data-id="t1"]').click()`);
    await sleep(300);
    const open = await ev(`(() => {
      const m = document.getElementById('modal');
      const f = document.getElementById('formFollowQuick');
      const ta = f && f.querySelector('textarea[name="text"]');
      return {
        open: !document.getElementById('modalLayer').hidden && !!f,
        inline: !!document.querySelector('tr.fq-row'),
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        sub: (m.querySelector('.modal-sub') || {}).textContent || '',
        focus: !!ta && document.activeElement === ta,
        last: (m.querySelector('.resolve-last') || {}).textContent || '',
        next: f ? f.querySelector('input[name="next"]').value : null,
        hasDue: !!(f && f.querySelector('input[name="dueDate"]')),
        due: f && f.querySelector('input[name="dueDate"]') ? f.querySelector('input[name="dueDate"]').value : null,
        nextDue: f && f.querySelector('input[name="nextDue"]') ? f.querySelector('input[name="nextDue"]').value : null,
        foot: Array.from(m.querySelectorAll('.modal-foot [data-action], .modal-foot button')).map(b => b.textContent.trim())
      };
    })()`);
    check(open.open && !open.inline, '点按钮弹的是小窗，不再就地展开一行');
    check(/追加跟进/.test(open.title) && /整理等保整改材料/.test(open.title), '标题是「追加跟进 · 待办标题」');
    check(/状态不变/.test(open.sub), '副标题说明存完不改状态');
    check(open.focus, '弹窗打开后焦点落在「本次进展」输入框');
    check(/上一次跟进/.test(open.last) && /差异清单/.test(open.last), '弹窗里能对上一次跟进');
    check(open.next === '', '「下一步」框默认空（没填过当前下一步）');
    check(open.hasDue && open.due === (await ev('todayKey()')), '待办弹窗带「截止日期」，并预填当前那条的截止日：' + open.due);
    check(open.nextDue === '', '「下一步截止日」默认空（还没定过）');
    check(open.foot.some(t => /保存跟进/.test(t)) && open.foot.some(t => /取消/.test(t)), '底部是「保存跟进 / 取消」');
    await shot('qfollow-1-open');

    /* ③ 空内容提交：不加流水、弹窗不关，接着写 */
    await ev(`document.getElementById('formFollowQuick').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))`);
    await sleep(250);
    const empty = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 't1');
      return { n: l.updates.length, still: !document.getElementById('modalLayer').hidden,
        toast: (document.querySelector('.toast, #toast') || {}).textContent || '' };
    })()`);
    check(empty.n === 2, '空内容提交不追加流水（仍是 ' + empty.n + ' 条）');
    check(empty.still, '空内容提交后弹窗不关，可以直接接着写');

    /* ④ 正常提交：追加一条、状态不变、下一步同步、弹窗关闭 */
    const picked = await ev(`(async () => {
      const f = document.getElementById('formFollowQuick');
      const key = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const due = key(5), nd = key(2);
      f.querySelector('textarea[name="text"]').value = '客户确认了 9 条，剩下 3 条下周现场核';
      f.querySelector('input[name="next"]').value = '周三现场核对剩余 3 条';
      f.querySelector('input[name="dueDate"]').value = due;
      f.querySelector('input[name="nextDue"]').value = nd;
      f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return { due, nd };
    })()`);
    await sleep(500);
    const saved = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 't1');
      const last = l.updates[l.updates.length - 1];
      return { n: l.updates.length, text: last.text, next: last.next, status: l.status,
        nextAction: l.nextAction, closed: document.getElementById('modalLayer').hidden,
        dueDate: l.dueDate, nextDue: l.nextDue, updNextDue: last.nextDue,
        rowHasNext: Array.from(document.querySelectorAll('#content .issue-table tbody tr'))
          .some(r => /周三现场核对剩余 3 条/.test(r.textContent)),
        rowDueText: (() => {
          const r = Array.from(document.querySelectorAll('#content .issue-table tbody tr'))
            .find(x => /整理等保整改材料/.test(x.textContent));
          const td = r ? r.querySelector('td') : null;
          return td ? td.textContent.trim() : '';
        })() };
    })()`);
    check(saved.n === 3, '提交后流水从 2 条变 ' + saved.n + ' 条');
    check(/客户确认了 9 条/.test(saved.text), '流水内容就是刚写的那句');
    check(saved.next === '周三现场核对剩余 3 条', '「下一步」随流水一起存下来');
    check(saved.status === 'open', '追加跟进不改状态（仍是未完成）');
    check(saved.nextAction === '周三现场核对剩余 3 条', '事项级当前下一步同步更新');
    check(saved.closed, '存完弹窗自动关闭');
    check(saved.rowHasNext, '列表行上立刻能看到新的下一步');
    check(saved.dueDate === picked.due, '改的「截止日期」写回待办本身（列表第一列跟着变）：' + saved.dueDate);
    check(saved.nextDue === picked.nd && saved.updNextDue === picked.nd,
      '「下一步截止日」同时记在事项和这条流水上：' + JSON.stringify([saved.nextDue, saved.updNextDue]));
    const expectedDueText = await ev('fmtCN(' + JSON.stringify(picked.due) + ')');
    check(saved.rowDueText === expectedDueText, '列表第一列已经显示新的截止日：' + saved.rowDueText + ' / 期望 ' + expectedDueText);
    await shot('qfollow-2-saved');

    /* ⑤ Esc 关弹窗 */
    await ev(`document.querySelector('#content [data-action="follow-quick"][data-id="t2"]').click()`);
    await sleep(250);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(300);
    check(await ev(`document.getElementById('modalLayer').hidden`), 'Esc 关掉弹窗');

    /* ⑥ Ctrl + Enter 直接保存，不用挪到按钮上点 */
    await ev(`document.querySelector('#content [data-action="follow-quick"][data-id="t2"]').click()`);
    await sleep(200);
    await ev(`(() => {
      const ta = document.querySelector('#formFollowQuick textarea[name="text"]');
      ta.value = '约了客户周四上午做巡检';
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    })()`);
    await sleep(450);
    const ctrl = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 't2');
      return { n: l.updates.length, text: (l.updates[0] || {}).text || '',
        closed: document.getElementById('modalLayer').hidden };
    })()`);
    check(ctrl.n === 1 && /周四上午做巡检/.test(ctrl.text), 'Ctrl + Enter 直接存下这条跟进');
    check(ctrl.closed, 'Ctrl + Enter 存完同样关掉弹窗');

    /* ⑥ 已完成 / 已归档：可以有跟进，但归档行不再给按钮 */
    const doneTab = await ev(`(() => {
      document.querySelector('[data-action="todo-filter"][data-value="all"]').click();
      return 1;
    })()`);
    await sleep(300);
    const arch = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('#content .issue-table tbody tr'));
      const row = rows.find(r => /已归档的活/.test(r.textContent));
      return { has: !!row, btn: row ? !!row.querySelector('[data-action="follow-quick"]') : null };
    })()`);
    check(arch.has && arch.btn === false, '已归档的行不给快捷跟进按钮');

    /* ⑦ 详情里的跟进流水能看到这一条（同一条记录，两处一致） */
    const inDetail = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 't1');
      return updatesOf(l).length;
    })()`);
    check(inDetail === 3, '详情 / 时间线读的是同一份流水（3 条）');

    /* ⑧ 问题 / 备忘：没有「截止日期」这个概念，只留下一步截止日（铺满整行） */
    const issueModal = await ev(`(async () => {
      closeModal();
      openFollowModal('t5');
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formFollowQuick');
      const nd = f.querySelector('input[name="nextDue"]');
      const box = nd ? nd.closest('.field') : null;
      return { hasDue: !!f.querySelector('input[name="dueDate"]'), hasNextDue: !!nd,
        full: box ? box.classList.contains('full') : null };
    })()`);
    check(!issueModal.hasDue, '问题没有「截止日期」框，不让人以为问题也有期限');
    check(issueModal.hasNextDue && issueModal.full, '问题只有「下一步截止日」，且铺满整行不留半格');
    await shot('qfollow-3-issue');
    await ev(`closeModal()`);

    console.log('\n快捷追加跟进：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    console.log('截图目录：' + SHOTS);
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('测试失败：', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
