/* 续做安排：部分完成 → 排一条新安排接着做，自动带上现场情况 / 剩余 / 关联，
 * 原安排保留在当天，统计按整条链只算链尾（链尾完成补回之前扣的 0.5）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8871, CDP = 9387;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-continuation-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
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
        scriptTags: document.scripts.length
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    const seed = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '续做项目', code: 'CT-001', status: 'active', color: COLORS[0] }],
        people: [{ id: 'pe1', name: '徐莉' }],
        plans: [
          { id: 'a', projectId: 'p1', date: '2026-11-20', period: 'morning', title: '防火墙策略迁移',
            status: 'part', staff: '徐莉', staffIds: ['pe1'], caseNote: '已完成 20 条策略迁移',
            leftover: '剩余 NAT 例外规则待补',
            feedback: { note: '已完成 20 条策略迁移', cause: 'depend', causeNote: '客户环境未就绪', supportIds: [], at: 1700000000000, by: 'pe1' },
            createdAt: 100 },
          { id: 'b', projectId: 'p1', date: '2026-11-20', period: 'afternoon', title: '另一条安排', status: 'todo', createdAt: 101 }
        ],
        logs: [
          { id: 'l1', projectId: 'p1', date: '2026-11-20', kind: 'issue', title: 'NAT 顺序问题',
            status: 'open', planIds: ['a'], createdAt: 1, updatedAt: 1 }
        ],
        assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      openPlanFeedbackModal('a', { forceEdit: true });
      const m = document.getElementById('modal');
      return {
        plans: DATA.plans.length,
        issueIds: (DATA.plans.find(x => x.id === 'a').issueIds || []).slice(),
        date: (document.getElementById('pfContinueDate') || {}).value || '',
        want: nextWorkdayKey('2026-11-20'),
        period: (document.getElementById('pfContinuePeriod') || {}).value || '',
        checked: !!(document.getElementById('pfContinueMake') || {}).checked,
        chain: m.querySelectorAll('.pf-chain').length,
        heads: Array.from(m.querySelectorAll('.fb-head b')).map(x => x.textContent)
      };
    })()`);
    check(seed.plans === 2 && seed.issueIds.indexOf('l1') >= 0, '测试数据就位，关联问题已镜像到安排');
    check(seed.date === seed.want && seed.period === 'morning' && seed.checked,
      '续做区块默认下一工作日 + 继承上午时段，默认勾选（' + seed.date + ' ' + seed.period + '）');
    check(seed.heads.some(x => /接着做/.test(x)) && seed.chain === 0,
      '部分完成弹窗出现「接着做」区块；只有一段时不显示历次进展');

    /* 1. 保存反馈 → 生成续做段 */
    const made = await ev(`(() => {
      document.getElementById('pfContinueDate').value = '2026-11-22';
      document.getElementById('pfContinuePeriod').value = 'afternoon';
      savePlanFeedback('a');
      const a = DATA.plans.find(x => x.id === 'a');
      const c = DATA.plans.find(x => x.continueFrom === 'a');
      const l = DATA.logs.find(x => x.id === 'l1');
      return {
        total: DATA.plans.length,
        aStatus: a.status,
        c: c ? {
          id: c.id, date: c.date, period: c.period, title: c.title, projectId: c.projectId,
          staff: c.staff, status: c.status, workRootId: c.workRootId,
          caseNote: c.caseNote, note: c.note, issueIds: c.issueIds
        } : null,
        logPlanIds: (l.planIds || []).slice()
      };
    })()`);
    check(made.total === 3 && made.c && made.aStatus === 'part',
      '生成一条续做安排，原安排状态仍是「部分」');
    check(made.c && made.c.date === '2026-11-22' && made.c.period === 'afternoon' && made.c.status === 'todo' &&
      made.c.projectId === 'p1' && /防火墙策略迁移/.test(made.c.title) && /徐莉/.test(made.c.staff),
      '续做段继承项目 / 标题 / 人员，采用用户改过的日期与时段');
    check(made.c && /已完成 20 条策略迁移/.test(made.c.caseNote) && /剩余 NAT 例外规则待补/.test(made.c.caseNote) &&
      !/续做说明（/.test(made.c.note || '') && !/续来/.test(made.c.note || ''),
      '现场情况与剩余事项带进新段；「一句话交代」不再自动追加续做说明');
    check(made.c && /^> \d{4}-\d{2}-\d{2} \d{2}:\d{2} 现场情况：/.test(made.c.caseNote) &&
      !/上次做到|上次反馈/.test(made.c.caseNote) &&
      made.c.caseNote.split('\n').filter(l => l.indexOf('> ') === 0).length >= 2,
      '带过来的现场情况用具体时间开头、Markdown 引用立块，不再写「上次做到」：' +
        ((made.c || {}).caseNote || '').slice(0, 60));
    check(made.c && made.c.workRootId === 'a' && (made.c.issueIds || []).indexOf('l1') >= 0 &&
      made.logPlanIds.indexOf(made.c.id) >= 0,
      'workRootId 指向根段，关联的问题自动挂到续做段（双向一致）');

    /* 2. 再打开原安排：防重复 + 历次进展 */
    const again = await ev(`(() => {
      openPlanFeedbackModal('a', { forceEdit: true });
      const m = document.getElementById('modal');
      const out = {
        done: !!m.querySelector('.pf-cont-done'),
        dateInput: m.querySelectorAll('#pfContinueDate').length,
        chainRows: m.querySelectorAll('.pf-chain-row').length,
        cur: m.querySelectorAll('.pf-chain-row.is-cur').length,
        summary: (m.querySelector('.pf-chain summary') || {}).textContent || ''
      };
      savePlanFeedback('a');
      out.total = DATA.plans.length;
      closeModal();
      return out;
    })()`);
    check(again.done && again.dateInput === 0 && again.total === 3,
      '已生成续做段后显示「已续到」，不再给第二个日期输入（防重复）');
    check(again.chainRows === 2 && again.cur === 1 && /分 2 段做/.test(again.summary),
      '历次进展列出两段并标出当前段：' + again.summary);

    /* 二次续做：引用头必须是各自的时间，不能叠出「上次做到：上次做到：…」 */
    const second = await ev(`(() => {
      const c = DATA.plans.find(x => x.continueFrom === 'a');
      c.status = 'part';
      const n = createContinuePlan(c, '2026-11-23', 'morning', Date.now());
      const out = n ? { caseNote: n.caseNote } : null;
      if (n) DATA.plans = DATA.plans.filter(x => x.id !== n.id);
      c.status = 'todo';
      return out;
    })()`);
    check(second && !/上次做到|上次反馈/.test(second.caseNote) &&
      /^> 11月22日 下午 现场情况：/.test(second.caseNote) &&
      /> 20\d\d-\d\d-\d\d \d\d:\d\d 现场情况：/.test(second.caseNote) &&
      (second.caseNote.match(/剩余：/g) || []).length === 1,
      '二次续做按各段时间引用，旧前缀不再重复叠加：' + ((second || {}).caseNote || '').slice(0, 80));

    /* 3. 统计口径：一条链只算一条，链尾完成补回 0.5 */
    const stats = await ev(`(() => {
      const a = DATA.plans.find(x => x.id === 'a');
      const c = DATA.plans.find(x => x.continueFrom === 'a');
      const pair = [a, c];
      const fmt = s => ({ basis: s.basis, done: s.basisDone, part: s.basisPart, rate: s.rate });
      const s1 = fmt(SettleCore.resultStats(pair, DATA));
      c.status = 'done';
      const s2 = fmt(SettleCore.resultStats(pair, DATA));
      const cross = fmt(SettleCore.resultStats([a], DATA));
      c.status = 'carry';
      const s3 = fmt(SettleCore.resultStats(pair, DATA));
      c.status = 'todo';
      return { s1, s2, cross, s3 };
    })()`);
    check(stats.s1.basis === 1 && stats.s1.rate === 0,
      '部分 + 未开始的续做段合成一条有效安排，不按两条稀释');
    check(stats.s2.basis === 1 && stats.s2.done === 1 && stats.s2.rate === 100,
      '链尾完成 → 整条算完成，之前扣的 0.5 补回（' + stats.s2.rate + '%）');
    check(stats.cross.basis === 1 && stats.cross.part === 1 && stats.cross.rate === 50,
      '续做段不在本次范围内时按范围内的最后一段算，不把下周的活算进来');
    check(stats.s3.basis === 0 && stats.s3.rate === 0,
      '链尾顺延退场 → 整条链不进完成率分母');

    /* 4. 表格角标 + 续做段反馈窗的关联区 */
    await settle();
    const view = await ev(`(() => {
      state.view = 'calendar'; state.planRange = 'week';
      state.weekStart = fromKey('2026-11-16');
      render();
      const badges = Array.from(document.querySelectorAll('#content .wk-cont-badge')).map(x => x.textContent);
      const c = DATA.plans.find(x => x.continueFrom === 'a');
      openPlanFeedbackModal(c.id, { forceEdit: true });
      const linked = document.querySelector('.pf-linked-top');
      const out = { badges, linked: !!linked, linkedText: linked ? linked.textContent : '' };
      closeModal();
      return out;
    })()`);
    check(view.badges.some(x => /续 → 11月22日/.test(x)) && view.badges.some(x => /第 2 段 · 从 11月20日 续来/.test(x)),
      '周表格：父段显示「续 → 日期」，续做段显示「第 2 段 · 从哪天续来」');
    check(view.linked && /NAT 顺序问题/.test(view.linkedText),
      '续做段反馈窗顶部照样置顶关联问题，不用重新挂');

    /* 5. 老数据转正：历史「上次做到：上次做到：…」改成按时间立块的引用 */
    const legacy = await ev(`(() => {
      const raw = '上次做到：上次做到：已完成石角东4个门架\\n完成山塘2个门架\\n剩余：接着把这条做完';
      const src = { id: 'legacy_src', date: '2026-11-28', period: 'allday',
        feedback: { note: '已完成石角东4个门架', at: Date.parse('2026-11-28T20:30:00') } };
      const p = { id: 'legacy_p', date: '2026-11-29', period: 'allday', caseNote: raw,
        note: '交付《割接报告》\\n续做说明（2026-11-28 20:30）：从 11月28日 全天 续来；剩余：接着把这条做完\\n' +
          '续做说明（2026-11-29 23:58）：从 11月29日 全天 续来；剩余：接着把这条做完',
        continueFrom: 'legacy_src', feedback: { note: raw, at: null } };
      const d = JSON.parse(JSON.stringify(DATA));
      d.plans = d.plans.filter(x => x.id !== 'legacy_p').concat([src, p]);
      finalizeData(d);
      const target = d.plans.find(x => x.id === 'legacy_p');
      const once = target.caseNote;
      const onceNote = target.note;
      finalizeData(d);
      return { once, twice: target.caseNote, note: target.feedback.note, onceNote, twiceNote: target.note };
    })()`);
    check(/^> 2026-11-28 20:30 现场情况：/.test(legacy.once) &&
      !/上次做到|上次反馈/.test(legacy.once) &&
      /已完成石角东4个门架/.test(legacy.once) && /完成山塘2个门架/.test(legacy.once) &&
      /剩余：接着把这条做完/.test(legacy.once),
      '老数据「上次做到：上次做到：」转成按时间的引用块：' + legacy.once.slice(0, 70));
    check(legacy.once === legacy.twice && legacy.once === legacy.note,
      '转正幂等，反馈流水里同一段文案一起改');
    check(legacy.onceNote === '交付《割接报告》' && legacy.twiceNote === '交付《割接报告》',
      '「一句话交代」清掉自动续做说明、只留人写的那句：' + JSON.stringify(legacy.onceNote));

    console.log('\n续做安排回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
