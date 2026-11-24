/* 今日议程「接下来 7 天」回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8818, CDP = 9353;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-agenda-'));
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

    /* ---------------- 造一组可控安排：逾期 / 今天 / 未来 7 天内 / 超窗 / 已完成 / 请假 / 取消 ---------------- */
    const mk = await ev(`(() => {
      DATA.plans.length = 0;
      DATA.logs.length = 0;
      DATA.tickets && (DATA.tickets.length = 0);
      const day = n => toKey(addDays(fromKey(todayKey()), n));
      const add = (id, n, title, extra) => DATA.plans.push(Object.assign({
        id: id, date: day(n), projectId: '', title: title, status: 'todo',
        period: 'allday', kind: '', staffIds: [], createdAt: 1
      }, extra || {}));
      add('a-over', -1, '逾期的割接收尾');
      add('a-today', 0, '今天的巡检');
      add('a-t1', 1, '广州置业交易所ADS培训');
      add('a-t2', 2, 'NDR 割接准备');
      add('a-t3', 3, 'AD 证书部署');
      add('a-t5', 5, '周末值班');
      add('a-t9', 9, '下周的培训');
      add('a-done', 1, '已经做完的活', { status: 'done' });
      add('a-leave', 2, '明天请假', { kind: 'leave', status: 'done' });
      add('a-cancel', 1, '取消掉的培训', { status: 'cancel' });
      add('a-part-over', -1, '部分完成但日期过了的活', { status: 'part' });
      /* 两条未排期待办：一条过了日期（该算逾期），一条没到期 */
      DATA.logs.push({ id: 'todo-late', kind: 'todo', title: '逾期的割接待办', date: day(-2), status: 'open', planIds: [], createdAt: 2 });
      DATA.logs.push({ id: 'todo-fresh', kind: 'todo', title: '还没到期的待办', date: day(3), status: 'open', planIds: [], createdAt: 2 });
      window.__d = { t1: day(1), t2: day(2), t3: day(3), t5: day(5), t9: day(9) };
      state.view = 'dashboard';
      render();
      return { n: DATA.plans.length };
    })()`);
    check(mk.n === 11, '构造 11 条安排用于验证（含超窗/已完成/请假/取消/部分）：' + mk.n);

    /* ---------------- 纯函数：窗口与排序 ---------------- */
    const ahead = await ev(`(() => {
      const list = aheadPlans();
      const d = window.__d;
      return {
        ids: list.map(p => p.id),
        dated: list.map(p => p.date),
        expect: [d.t1, d.t2, d.t3, d.t5],
        label1: aheadDayLabel(d.t1),
        label2: aheadDayLabel(d.t2),
        label3: aheadDayLabel(d.t3),
        week3: WEEK_NAMES[(fromKey(d.t3).getDay() + 6) % 7],
        label9: aheadDayLabel(d.t9),
        c9: fmtCN(d.t9)
      };
    })()`);
    check(JSON.stringify(ahead.ids) === JSON.stringify(['a-t1', 'a-t2', 'a-t3', 'a-t5']),
      '未来只取 7 天内、未完成、非请假的安排，并按日期升序：' + ahead.ids.join(','));
    check(ahead.dated.join(',') === ahead.expect.join(','),
      '排序结果就是「明天→后天→第 3 天→第 5 天」');
    check(ahead.label1 === '明天' && ahead.label2 === '后天', '近两天用「明天 / 后天」说：' + ahead.label1 + ' / ' + ahead.label2);
    check(ahead.label3 === ahead.week3, '再往后用周几：' + ahead.label3);
    check(ahead.label9 === ahead.c9, '超出窗口的日期仍能给出「几月几日」标签：' + ahead.label9);

    /* ---------------- 首页卡片：出现「接下来 7 天」小节 ---------------- */
    const card = await ev(`(() => {
      const el = Array.from(document.querySelectorAll('.card.panel'))
        .find(c => /今日议程/.test((c.querySelector('.panel-title') || {}).textContent || ''));
      if (!el) return { none: true };
      const secs = Array.from(el.querySelectorAll('.agenda-sec')).map(s => s.textContent.trim());
      const rows = Array.from(el.querySelectorAll('.list-row')).filter(r => r.querySelector('.list-row-title'));
      const rowOf = t => rows.find(r => r.textContent.indexOf(t) >= 0);
      const pick = t => {
        const r = rowOf(t);
        if (!r) return null;
        const tag = r.querySelector('.tag');
        return { tag: tag ? tag.textContent.trim() : '', cls: tag ? tag.className : '',
          meta: (r.querySelector('.list-row-meta') || {}).textContent || '' };
      };
      return {
        secs: secs,
        summary: (el.querySelector('.section-desc') || {}).textContent || '',
        text: el.textContent,
        t1: pick('广州置业交易所ADS培训'),
        t2: pick('NDR 割接准备'),
        t5: pick('周末值班'),
        overPlan: pick('逾期的割接收尾'),
        partOver: pick('部分完成但日期过了的活'),
        todoLate: pick('逾期的割接待办'),
        todoFresh: pick('还没到期的待办'),
        todayRow: pick('今天的巡检'),
        doneShown: /已经做完的活/.test(el.textContent),
        leaveShown: /明天请假/.test(el.textContent),
        cancelShown: /取消掉的培训/.test(el.textContent),
        outShown: /下周的培训/.test(el.textContent),
        order: el.textContent.indexOf('今天的巡检') < el.textContent.indexOf('广州置业交易所ADS培训')
      };
    })()`);
    check(!card.none, '首页仍能找到「今日议程」卡片');
    check(card.secs.some(s => /接下来 7 天/.test(s)), '卡片里出现「接下来 7 天」小节：' + JSON.stringify(card.secs));
    check(/4 项/.test(card.secs.find(s => /接下来 7 天/.test(s)) || ''), '小节标出未来安排条数 4 项');
    check(/接下来 7 天 4 项/.test(card.summary), '摘要行也带上未来条数：' + card.summary);
    check(card.t1 && card.t1.tag === '明天' && /tag-orange/.test(card.t1.cls),
      '「明天」用橙色日签，比远处的灰签更醒目：' + (card.t1 && card.t1.tag));
    check(card.t2 && card.t2.tag === '后天' && /tag-blue/.test(card.t2.cls),
      '「后天」用主色蓝日签，不再是一排灰 chip 里最淡的那个：' + (card.t2 && card.t2.tag));
    check(card.t5 && /tag-gray/.test(card.t5.cls), '再远的周几仍是灰签，形成由近到远的层次');
    check(card.t5 && card.t5.meta.indexOf('月') >= 0, '更远的行仍在 meta 里写具体日期：' + (card.t5 && card.t5.meta));
    check(card.todayRow && card.todayRow.tag === '今天', '今天的行保持原样');
    check(!card.overPlan && !/逾期的割接收尾/.test(card.text),
      '工作安排即使日期过了也不判逾期、不进议程');
    check(!card.partOver && !/部分完成但日期过了的活/.test(card.text),
      '「部分完成」的安排同样不进议程');
    check(card.todoLate && /逾期/.test(card.todoLate.tag) && /tag-red/.test(card.todoLate.cls),
      '过了日期、没排期的待办标红「逾期」：' + (card.todoLate && card.todoLate.tag));
    check(card.todoFresh && card.todoFresh.tag === '待办',
      '没到期的待办仍是普通「待办」标签：' + (card.todoFresh && card.todoFresh.tag));
    check(/逾期待办 1 /.test(card.summary), '摘要里的逾期数来自待办，不是工作安排：' + card.summary);
    check(!card.doneShown, '已完成的安排不进预告');
    check(!card.leaveShown && !card.cancelShown, '请假与取消的安排不进预告');
    check(!card.outShown, '超过 7 天的安排不进预告：下周的培训未出现');
    check(card.order, '顺序是先「今天」再「接下来」');

    /* ---------------- 空态 ---------------- */
    const empty = await ev(`(() => {
      DATA.plans.length = 0; DATA.logs.length = 0;
      state.view = 'dashboard'; render();
      const el = Array.from(document.querySelectorAll('.card.panel'))
        .find(c => /今日议程/.test((c.querySelector('.panel-title') || {}).textContent || ''));
      return { text: el ? el.textContent : '', rows: el ? el.querySelectorAll('.list-row').length : -1 };
    })()`);
    check(/这几天没有待办/.test(empty.text) && empty.rows === 0,
      '什么都没有时给空态文案，不留空壳：' + empty.text.slice(0, 40));

    /* ---------------- 上限：行数不无限长，多出来的给「还有 N 条」 ---------------- */
    const capped = await ev(`(() => {
      DATA.plans.length = 0; DATA.logs.length = 0;
      const day = n => toKey(addDays(fromKey(todayKey()), n));
      for (let i = 0; i < 3; i++) DATA.logs.push({ id: 'o' + i, kind: 'todo', title: '逾期的活' + i,
        date: day(-1 - i), status: 'open', planIds: [], createdAt: i });
      for (let i = 0; i < 20; i++) DATA.plans.push({ id: 'c' + i, date: day(0), projectId: '', title: '今天的活' + i,
        status: 'todo', period: 'allday', kind: '', staffIds: [], createdAt: i });
      for (let i = 0; i < 8; i++) DATA.plans.push({ id: 'f' + i, date: day(1 + i % 5), projectId: '', title: '后面的活' + i,
        status: 'todo', period: 'allday', kind: '', staffIds: [], createdAt: i });
      state.view = 'dashboard'; render();
      const el = Array.from(document.querySelectorAll('.card.panel'))
        .find(c => /今日议程/.test((c.querySelector('.panel-title') || {}).textContent || ''));
      const rows = Array.from(el.querySelectorAll('.list-row')).filter(r => r.querySelector('.list-row-title'));
      const tail = Array.from(el.querySelectorAll('.list-row')).find(r => /还有 \\d+ 条/.test(r.textContent));
      const n = tail ? Number((tail.textContent.match(/还有 (\\d+) 条/) || [])[1]) : 0;
      return { rows: rows.length, tail: tail ? tail.textContent.trim() : '', rest: n, total: 31 };
    })()`);
    check(capped.rows <= 12, '安排再多，议程一次也只铺 12 行：' + capped.rows);
    check(/还有 \d+ 条/.test(capped.tail), '多出来的给「还有 N 条」兜底：' + capped.tail);
    check(capped.rows + capped.rest === capped.total,
      '显示的条数 + 剩余条数 = 总数 31，不漏也不重：' + capped.rows + ' + ' + capped.rest);

    console.log('\n今日议程未来安排：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
