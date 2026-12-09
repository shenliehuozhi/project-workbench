/* 外部支持单并入问题 · 端到端回归
 *
 * 支持单不再是独立实体：问题身上挂 ticket 即为外部支持单，跟进 / 状态 / 结论只有一份。
 * 这个用例走完整条链：
 *   ① 页面不再有「外部支持单」页签，列表里只按身份标记
 *   ② 新建问题可选形态；「转为外部支持单」就地改一条记录，不新增第二条
 *   ③ 厂商信息落库后看板卡片变紫标，但仍可拖拽、仍有状态圆点
 *   ④ 跟进与结论只有一条时间线，关闭外部单同样要求写结论
 *   ⑤ 老 tickets 数据一次折算：有来源的并进去、手工单落成独立问题，且重复加载不翻倍
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8993, CDP = 8994;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-handoff-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map(); const errs = [];
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errs.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 播种一条未解决问题的同时，喂两条老 tickets —— 写库后整页重载，
       走一遍真实的「启动时折算」路径（运行时注入不会触发 normalize）。 */
    await ev(`(() => {
      const pid = DATA.projects[0].id;
      const id = 'handoff-log-1';
      DATA.logs = DATA.logs.filter(l => l.id !== id && l.id !== 'from-manual-ticket');
      DATA.logs.push({ id, kind: 'issue', status: 'open', projectId: pid, planIds: [], assetId: '',
        title: 'GD202611270450 ADBOS 告警top无数据', detail: '客户反馈告警 top 无数据，需原厂排查',
        nextAction: '', nextDue: '', owner: '', ownerId: '', priority: '', subtasks: [],
        date: '2026-11-27', createdAt: Date.now(), updatedAt: Date.now(),
        updates: [], solution: '', resolvedAt: null });
      DATA.tickets = [
        { id: 'tk-old-1', logId: id, no: 'GD202611270450', vendor: '绿盟', type: 'tech',
          title: 'ADBOS 告警top无数据', projectId: pid, status: 'doing', openedAt: Date.now() - 3600000,
          closedAt: 0, updates: [{ id: 'u1', at: Date.now() - 1800000, text: '原厂已取日志', status: 'doing', by: '' }] },
        { id: 'tk-old-2', logId: '', no: 'GD202612010001', vendor: 'H3C', type: 'fault',
          title: '手工登记的原厂工单', projectId: pid, status: 'closed', openedAt: Date.now() - 86400000,
          closedAt: Date.now() - 43200000, resolution: '更换光模块', updates: [] }
      ];
      save();
    })()`);
    await sleep(400);
    await send('Page.reload');
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '重载后 boot', 60000);
    const seeded = await ev(`(() => {
      state.view = 'ops'; state.opsTab = 'board'; state.issueFilter = 'all'; state.issueKeyword = '';
      state.issueProject = 'all'; state.issueStaleOnly = false;
      render();
      const id = 'handoff-log-1';
      const l = DATA.logs.find(x => x.id === id);
      const card = document.querySelector('[data-issue-card="' + id + '"]');
      return { pid: DATA.projects[0].id, id, cards: document.querySelectorAll('[data-issue-card]').length,
        kpi: document.querySelector('.stat-card .stat-value') && document.querySelector('.stat-card .stat-value').textContent,
        ticketSpilled: DATA.tickets.length,
        mergedNo: l && l.ticket ? l.ticket.no : '', mergedUps: l ? (l.updates || []).length : -1,
        manualLog: !!DATA.logs.find(x => /手工登记的原厂工单/.test(x.title || '')),
        cardPresent: !!card, hasDots: !!(card && card.querySelector('.ik-dot')) };
    })()`);
    check(seeded.cardPresent && seeded.hasDots, '播种普通问题：看板有卡片、有状态圆点 ' + JSON.stringify(seeded));
    check(seeded.ticketSpilled === 0 && seeded.mergedNo === 'GD202611270450' && seeded.mergedUps === 1,
      '启动即折算：老单并进来源问题、跟进合成一条时间线、旧表清空 ' + JSON.stringify(seeded));
    check(seeded.manualLog, '没有来源的手工单落成一条独立问题，历史不丢');

    /* 1. 页签：不再有「外部支持单」独立页面 */
    const tabs = await ev(`(() => {
      state.opsTab = 'list'; render();
      return Array.from(document.querySelectorAll('.tabs-bar .tab')).map(b => b.textContent.replace(/\\s+/g, ' ').trim());
    })()`);
    check(tabs.length === 3 && !tabs.some(t => /支持单/.test(t)),
      '问题页只剩看板 / 列表 / 归档三个页签：' + JSON.stringify(tabs));

    /* 2. 转单入口：另起一条普通问题（上面那条已被折算成外部单），点开后表单是外部形态 */
    const conv = await ev(`(async () => {
      const pid = DATA.projects[0].id;
      DATA.logs = DATA.logs.filter(l => l.id !== 'plain-1');
      DATA.logs.push({ id: 'plain-1', kind: 'issue', status: 'open', projectId: pid, planIds: [], assetId: '',
        title: '普通问题样本', detail: '', nextAction: '', nextDue: '', owner: '', ownerId: '',
        priority: '', subtasks: [], date: '2026-12-01', createdAt: Date.now(), updatedAt: Date.now(),
        updates: [], solution: '', resolvedAt: null });
      const plain = DATA.logs.find(l => l.id === 'plain-1');
      const items = rowMoreItems(plain).map(x => x.act);
      const n0 = DATA.logs.length;
      openTicketFromLog(plain.id);
      await new Promise(r => setTimeout(r, 400));
      const f = document.getElementById('formLogEdit');
      const type = f && f.querySelector('select[name="issueType"]');
      const box = f && f.querySelector('[data-log-ticket]');
      return { items: items, n0: n0, issueType: type ? type.value : '',
        ticketVisible: box ? !box.hidden : null, title: f ? f.elements.title.value : '' };
    })()`);
    check(conv.items.indexOf('log-to-ticket') >= 0, '普通问题有「转为外部支持单」入口：' + JSON.stringify(conv.items));
    check(conv.issueType === 'external' && conv.ticketVisible === true && conv.title === '普通问题样本',
      '转单表单直接是外部形态、带出原问题标题：' + JSON.stringify(conv));

    /* 3. 保存：记录数不变、厂商信息落到同一个 log 上 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formLogEdit');
      f.elements.tkVendor.value = '绿盟';
      f.elements.tkNo.value = 'GD202611270450';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 900));
      const l = DATA.logs.find(x => x.id === 'plain-1');
      return { n1: DATA.logs.length, tickets: DATA.tickets.length,
        ticket: l && l.ticket ? { no: l.ticket.no, vendor: l.ticket.vendor, type: l.ticket.type } : null,
        ups: l ? (l.updates || []).length : -1 };
    })()`);
    check(saved.n1 === conv.n0 && saved.tickets === 0, '转单保存不新增记录、旧 tickets 表保持空：' + JSON.stringify(saved));
    check(saved.ticket && saved.ticket.no === 'GD202611270450' && saved.ticket.vendor === '绿盟',
      '厂商与工单号落在同一条问题上：' + JSON.stringify(saved.ticket));
    check(seeded.mergedUps === 1, '老支持单的跟进已合入这条问题的时间线（1 次）：' + seeded.mergedUps);

    /* 4. 看板卡片：紫标 + 仍可拖拽 + 仍有状态圆点 + 标题打开问题详情 */
    const card = await ev(`(() => {
      state.opsTab = 'board'; render();
      const c = document.querySelector('[data-issue-card="${seeded.id}"]');
      if (!c) return null;
      const tag = c.querySelector('.tag-purple');
      const title = c.querySelector('.ik-title');
      return { tag: tag ? tag.textContent.trim() : '', draggable: c.getAttribute('draggable'),
        dots: c.querySelectorAll('.ik-dot').length, act: title ? title.dataset.action : '',
        vendorLine: (c.querySelector('.ik-ticket-line') || {}).textContent || '' };
    })()`);
    check(card && /外部支持单/.test(card.tag) && /GD202611270450/.test(card.tag), '看板卡片标成「外部支持单 #单号」：' + JSON.stringify(card));
    check(card && card.draggable === 'true' && card.dots === 4 && card.act === 'open-issue',
      '外部单仍可拖拽、仍有 4 个状态圆点、标题打开问题详情：' + JSON.stringify(card));

    /* 5. 详情：顶部提示条 + 右栏厂商信息 + 共用一条时间线 */
    const det = await ev(`(async () => {
      openIssueModal(${JSON.stringify(seeded.id)});
      await new Promise(r => setTimeout(r, 500));
      const tip = document.querySelector('.handoff-tip');
      const side = document.querySelector('.log-ro-side');
      const tl = document.querySelectorAll('.timeline .tl-item').length;
      const hasForm = !!document.getElementById('formLogUpdate');
      const jump = document.querySelector('.handoff-tip [data-action="open-ticket"]');
      return { tip: tip ? tip.textContent.replace(/\\s+/g, ' ').trim() : '',
        side: side ? side.textContent.replace(/\\s+/g, ' ').trim() : '',
        timeline: tl, updForm: hasForm, jumpSupport: !!jump };
    })()`);
    check(!!det && /外部支持单/.test(det.tip) && /编辑厂商信息/.test(det.tip), '详情顶部提示条说明这是外部支持单：' + (det && det.tip));
    check(!!det && /厂商/.test(det.side) && /GD202611270450/.test(det.side), '右栏有厂商 / 工单号 / 支持类型：' + (det && det.side).slice(0, 120));
    check(!!det && !det.jumpSupport, '不再有「查看支持单」跳转（没有第二个页面了）');
    check(!!det && det.timeline >= 2, '跟进只有一条时间线（登记 + 折算过来的原厂进展）：' + (det && det.timeline));

    /* 6. 外部单关闭同样要写结论；关闭后 ticket.closedAt 落库 */
    const closing = await ev(`(async () => {
      closeModal();
      const l = DATA.logs.find(x => x.id === ${JSON.stringify(seeded.id)});
      /* 还没写结论：必须逼问一句，不能静默关闭 */
      const needsBefore = logNeedsConclusion(l, 'resolved');
      l.solution = '原厂更换光模块后告警恢复正常，已观察 24 小时';
      const needsAfter = logNeedsConclusion(l, 'resolved');
      addLogUpdate(l, { status: 'resolved', text: '原厂更换光模块后恢复', solution: l.solution });
      save(); render();
      const after = DATA.logs.find(x => x.id === ${JSON.stringify(seeded.id)});
      return { needsBefore: needsBefore, needsAfter: needsAfter,
        status: after.status, closedAt: after.ticket.closedAt > 0 };
    })()`);
    check(closing.needsBefore === true && closing.needsAfter === false,
      '外部单关闭要写结论，写了合格结论就不再拦：' + JSON.stringify(closing));
    check(closing.status === 'resolved' && closing.closedAt === true, '关闭外部单时状态与厂商关闭时间同步：' + JSON.stringify(closing));

    /* 7. 新建问题：形态默认普通，选外部才展开厂商块 */
    const create = await ev(`(async () => {
      openLogModal(null, '', 'issue', '');
      await new Promise(r => setTimeout(r, 350));
      const f = document.getElementById('formLogEdit');
      const type = f.querySelector('select[name="issueType"]');
      const box = f.querySelector('[data-log-ticket]');
      const before = { val: type.value, hidden: box.hidden };
      type.value = 'external'; type.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      const after = { val: type.value, hidden: box.hidden };
      closeModal();
      return { before: before, after: after,
        fields: Array.from(f.querySelectorAll('[data-log-ticket] input')).map(x => x.name).filter(Boolean) };
    })()`);
    check(create.before.val === '' && create.before.hidden === true, '新建问题默认是普通问题、厂商块隐藏：' + JSON.stringify(create.before));
    check(create.after.hidden === false && create.fields.indexOf('tkNo') >= 0 && create.fields.indexOf('tkVendor') >= 0,
      '选「外部支持单」后展开厂商 / 工单号字段：' + JSON.stringify(create.fields));

    /* 8. 老数据折算：有来源的并入、手工单落成独立问题，重复加载不翻倍 */
    const fold = await ev(`(() => {
      const snap = JSON.parse(JSON.stringify(DATA));
      const again = normalize(JSON.parse(JSON.stringify(snap)));
      const l = again.logs.find(x => x.id === ${JSON.stringify(seeded.id)});
      const manual = again.logs.filter(x => x.ticket && x.ticket.no === 'GD202612010001')[0];
      return { ticketsLeft: (again.tickets || []).length, ups: l ? (l.updates || []).length : -1,
        manual: manual ? { title: manual.title, status: manual.status, solution: manual.solution } : null };
    })()`);
    check(fold.ticketsLeft === 0, '折算后旧 tickets 表清空：' + fold.ticketsLeft);
    check(fold.ups === seeded.mergedUps + 1,
      '重复 normalize 不会把跟进流水再拼一遍：' + fold.ups + ' / 期望 ' + (seeded.mergedUps + 1));    check(!!fold.manual && fold.manual.status === 'resolved' && /更换光模块/.test(fold.manual.solution || ''),
      '手工登记的老单落成独立问题并保留结论：' + JSON.stringify(fold.manual));

    check(errs.length === 0, '页面无未捕获异常' + (errs.length ? '：' + errs.slice(0, 2).join(' | ') : ''));
    console.log('\n外部支持单并入问题 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
  } catch (e) {
    fail++; console.error('ERROR ', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
