/* 顺延：原记录不再占工作安排表格的行，来源写进新记录备注
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8835, CDP = 9369;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-carryrow-'));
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

    const seed = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '顺延测试项目', code: 'CY-001', status: 'active', color: COLORS[0] }],
        people: [{ id: 'pe1', name: '徐莉' }],
        plans: [
          { id: 'old', projectId: 'p1', date: '2026-11-19', period: 'allday', title: '原计划：现场联调',
            status: 'todo', staff: '徐莉', note: '客户现场', createdAt: 100 },
          { id: 'keep', projectId: 'p1', date: '2026-11-19', period: 'morning', title: '照常安排：出方案',
            status: 'todo', staff: '徐莉', createdAt: 200 }
        ],
        logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return DATA.plans.length;
    })()`);
    check(seed === 2, '隔离数据注入（顺延前两条安排）');

    /* 1. 顺延前：表格里两条都在 */
    const before = await ev(`(() => {
      const html = planTableBody(['2026-11-19'], {});
      return { old: /原计划：现场联调/.test(html), keep: /照常安排：出方案/.test(html) };
    })()`);
    check(before.old && before.keep, '顺延前两条安排都占表格行');

    /* 2. 顺延：把原条标记退场，按既有流程生成新安排（说明 + 操作时间写进备注） */
    const carried = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === 'old');
      p.status = 'carry';
      p.carryTo = '2026-11-20';
      p.carryReason = '客户现场环境未就绪';
      const made = createCarryPlan(p, '2026-11-20', '客户现场环境未就绪', Date.parse('2026-11-19T21:06:00'));
      save();
      return { made: !!made, note: made ? made.note : '', from: made ? made.carryFrom : '',
        date: made ? made.date : '', oldNote: p.note };
    })()`);
    check(carried.made && carried.date === '2026-11-20' && carried.from === 'old', '顺延生成新安排并记录来源');
    check(/顺延说明（2026-11-19 21:06）：客户现场环境未就绪/.test(carried.note) && /客户现场/.test(carried.note),
      '新安排备注记了顺延说明 + 操作时间且保留原备注：' + carried.note);
    check(carried.oldNote === '客户现场', '原记录的备注没有被改动');

    /* 3. 顺延后：原条不再占表格行，新条在原日期也不出现 */
    const after = await ev(`(() => {
      const oldDay = planTableBody(['2026-11-19'], {});
      const newDay = planTableBody(['2026-11-20'], {});
      return {
        oldGone: !/原计划：现场联调/.test(oldDay),
        oldGhost: !/wk-ghost/.test(oldDay),
        keepStill: /照常安排：出方案/.test(oldDay),
        newThere: /原计划：现场联调/.test(newDay),
        newNote: /顺延说明（2026-11-19 21:06）/.test(newDay)
      };
    })()`);
    check(after.oldGone && after.oldGhost, '顺延原条不再以淡色行占工作安排位置');
    check(after.keepStill, '同天其它安排不受影响');
    check(after.newThere && after.newNote, '新安排出现在目标日，备注里能看到顺延说明与时间');

    /* 4. 当天明细仍能看到原记录（对账入口保留） */
    const daily = await ev(`(() => {
      openDailyModal('2026-11-19');
      const t = document.querySelector('.modal-body').textContent;
      const ok = /原计划：现场联调/.test(t);
      closeModal();
      return ok;
    })()`);
    check(daily, '当天明细里仍能看到顺延原记录，保留对账入口');

    /* 5. 连续顺延：备注逐条追加每次说明与时间，不互相覆盖 */
    const chain = await ev(`(() => {
      const b = DATA.plans.find(x => x.date === '2026-11-20' && x.carryFrom === 'old');
      b.status = 'carry'; b.carryTo = '2026-11-21';
      const c = createCarryPlan(b, '2026-11-21', '客户出差，改到周一', Date.parse('2026-11-20T10:30:00'));
      return { note: c ? c.note : '', times: (c ? c.note : '').match(/顺延说明（/g).length };
    })()`);
    check(/顺延说明（2026-11-19 21:06）：客户现场环境未就绪/.test(chain.note) &&
      /顺延说明（2026-11-20 10:30）：客户出差，改到周一/.test(chain.note),
      '连续顺延备注逐条追加每次说明与时间：' + chain.note);
    check(chain.times === 2, '连续顺延保留两条独立说明，不覆盖');

    /* 6. 角标口径必须跟表格一致：已经退场的原条不占行，也不能算进「本周 N 条」
       （否则表里 2 条、角标写 4 条，看着像凭空多出两条） */
    const count = await ev(`(() => {
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table';
      state.weekStart = mondayOf(new Date('2026-11-19'));
      render();
      const d = document.getElementById('planStatPick'); if (d) d.open = true;
      const chip = document.querySelector('#planStatPick > summary');
      const panel = document.querySelector('#planStatPick .wk-legend-panel');
      return {
        chip: chip.textContent.replace(/\\s+/g, ' ').trim(),
        tip: chip.getAttribute('data-tip') || '',
        text: panel ? panel.textContent.replace(/\\s+/g, ' ').trim() : '',
        rows: Array.from(document.querySelectorAll('#weekTableWrap tbody tr')).filter(tr => tr.querySelector('.wk-work')).length,
        period: (panel && panel.querySelector('.wk-legend-stats') ? panel.querySelector('.wk-legend-stats').textContent : '')
      };
    })()`);
    check(/本周 2 条/.test(count.chip), '角标只数还在表里的 2 条，不含 2 条顺延原条：' + count.chip);
    check(count.rows === 2, '表格里确实只有 2 条安排（全天各占两行）：' + count.rows);
    check(/另有 2 条已取消 \/ 已顺延/.test(count.text), '面板里说明另有 2 条退场、不计入条数：' + count.text.slice(0, 90));
    check(/另有 2 条/.test(count.tip), '悬停提示同样交代退场条数：' + count.tip);
    check((count.period.match(/\d+/g) || []).reduce((n, x) => n + Number(x), 0) === 2,
      '时段分布四项加起来也只数在表里的 2 条：' + count.period);
    check(/占两行但仍算 1 条/.test(count.text), '面板写明全天在表格里占两行、仍算 1 条');

    console.log('\n顺延退场回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
