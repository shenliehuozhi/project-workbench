/* 工作总结（周报）E2E：
 *   工具栏入口 → 按当前周打开模板 → 从本周安排生成草稿 → 选汇报人 → 保存 →
 *   刷新后仍能打开同一周的周报 → 删除后回归空状态。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8829, CDP = 9361;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-workreport-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文未就绪 */ }
    await sleep(150);
  }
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
    let seq = 0; const pending = new Map();
    const consoleErrors = [];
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
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
      return r.result && r.result.value;
    };
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造数据：两个客户 / 项目，本周一条完成、一条待办，下周一条计划 */
    const seeded = await ev(`(() => {
      const ws = mondayOf(new Date());
      const k = n => toKey(addDays(ws, n));
      /* 固定钟点：周报只写日期，这里造出不同日期 / 不同钟点，验证钟点不外泄 */
      const at = (n, h, mi) => new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + n, h, mi, 0).getTime();
      const proj = (id, name, company) => ({ id, name, code: id.toUpperCase(), manager: '', managerId: '', managerPhone: '',
        status: 'active', color: '#3b63e8', startDate: k(0), dueDate: k(5), note: '',
        client: { company, contact: '', contactId: '', phone: '', email: '', address: '' } });
      const person = { id: 'pe1', name: '王德宏', status: 'active', type: 'internal', role: '项目经理',
        department: '交付部', phone: '', email: '', company: '', createdAt: Date.now() };
      const plan = (id, projectId, date, title, status, extra) => Object.assign({ id, projectId, date, period: 'allday', slot: 'allday',
        title, kinds: [], kind: 'work', status, staffIds: [], caseNote: '', leftover: '', note: '',
        hours: 0, issueIds: [], feedback: {}, dispatch: '', dispatchRv: '', ticket: '', reviewNote: '',
        reviewedAt: null, confirmedAt: null, batchId: '', ticketNo: '', submittedAt: null, createdAt: Date.now() }, extra || {});
      const plans = [
        /* 现场情况带引用块 / 时间前缀 / 截图，验证自动生成只留正文；feedback.at 是同一天 → 会带时刻 */
        plan('p1', 'pa', k(0), '完成接口联调', 'done', {
          caseNote: '> 2026-12-07 09:30 现场情况：\\n接口联调通过，剩 2 个字段待客户确认\\n\\n![图片 1](file:abc123)',
          feedback: { at: at(0, 9, 30) }
        }),
        plan('p2', 'pa', k(1), '整理验收材料', 'todo', { leftover: '客户验收材料未给齐',
          caseNote: '排查过程：'.repeat(4) + '逐条核对ACL与NAT策略、抓包比对收发方向、确认授权到期时间与许可容量，'.repeat(3) + '结尾标记OK' }),
        /* 原定工作取消、另排了别的：取消的原安排仍算「本周未完成」 */
        plan('p5', 'pa', k(4), '原定客户培训', 'cancel', { caseNote: '取消后改做验收材料' }),
        /* 同一客户的第二个项目：周报要按项目分开，不能混成一段 */
        plan('p4', 'pb', k(2), '机房巡检复核', 'done', {}),
        /* 下周计划里也挂着现场情况 / 遗留问题：属于回顾内容，不能带进「下周工作计划」 */
        plan('p3', 'pb', k(7), '下周机房巡检', 'todo', {
          caseNote: '2026-12-07 10:00 现场情况：巡检工具还没装好', leftover: '待客户开远程'
        })
      ];
      /* 小事（kind=work）与备忘（kind=note）不排安排，但周报里要算本周干的活 */
      const log = (id, projectId, kind, title, status, ts) => ({ id, projectId, kind, title, status,
        date: toKey(new Date(ts)), createdAt: ts, resolvedAt: status === 'resolved' ? ts : null, updates: [] });
      const logs = [
        log('l1', 'pa', 'work', '回复客户关于授权续期的问题', 'resolved', at(1, 10, 30)),
        log('l2', 'pa', 'note', '核对 ADS 抓包命令', 'resolved', at(2, 19, 48)),
        /* 备忘可以停在「待处理」；小事按设计一律已闭环，所以用备忘来验证未处理的不进周报 */
        log('l3', 'pb', 'note', '还没处理完的备忘', 'open', at(2, 11, 0))
      ];
      DATA = normalize({ projects: [proj('pa', '核心网改造', '广发银行'), proj('pb', '机房巡检', '广发银行')],
        people: [person], plans: plans, logs: logs, assets: [], accounts: [], batches: [], slots: [],
        events: [], attachments: [], knowledge: [], templates: [], tickets: [], expenses: [], copies: [], workreports: [] });
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week'; state.weekStart = ws;
      render();
      return { week: toKey(ws), plans: DATA.plans.length, reports: DATA.workreports.length };
    })()`);
    await settle();
    check(seeded.week && seeded.plans === 5 && seeded.reports === 0, '周报测试数据就位：' + JSON.stringify(seeded));

    /* 工具栏入口 + 模板结构 */
    const opened = await ev(`(() => {
      const btn = document.querySelector('[data-action="workreport-open"]');
      if (btn) btn.click();
      return { button: !!btn, week: btn && btn.dataset.week };
    })()`);
    await settle();
    const tmpl = await ev(`(() => {
      const f = document.getElementById('formWorkReport');
      if (!f) return null;
      const labels = Array.from(f.querySelectorAll('.wrs-sec-title')).map(x => x.textContent.trim());
      return {
        title: (f.querySelector('[name="title"]') || {}).value || '',
        period: (f.querySelector('.wr-meta-value') || {}).textContent || '',
        labels: labels,
        textareas: f.querySelectorAll('textarea[data-md]').length,
        people: f.querySelectorAll('[data-person-row]').length,
        state: (f.querySelector('[data-wr-state]') || {}).textContent || ''
      };
    })()`);
    check(opened.button && opened.week === seeded.week, '工作安排工具栏有「工作总结」，带上当前周：' + JSON.stringify(opened));
    check(tmpl && tmpl.title.indexOf('广东代表处工程交付部周报') >= 0 &&
      /周一 10:00 - 下周一 10:00/.test(tmpl.period) && tmpl.textareas === 4 &&
      tmpl.labels.join('|').indexOf('本周进展') >= 0 && tmpl.labels.join('|').indexOf('下周工作计划') >= 0,
      '周报模板结构：标题 / 汇报时间 / 四段正文：' + JSON.stringify(tmpl));
    check(tmpl && tmpl.people === 1 && /尚未保存/.test(tmpl.state), '汇报人可从人员档案选择，初始未保存：' + JSON.stringify(tmpl));

    /* 打开即自动生成：这一周还没保存过，三段正文直接按工作安排写好 */
    const auto = await ev(`(() => {
      const f = document.getElementById('formWorkReport');
      const v = n => (f.querySelector('textarea[name="' + n + '"]') || {}).value || '';
      return { progress: v('progress'), unfinished: v('unfinished'), next: v('nextPlan'),
        state: (f.querySelector('[data-wr-state]') || {}).textContent || '' };
    })()`);
    check(/1、核心网改造（PA），完成接口联调（\d{2}-\d{2}）；/.test(auto.progress),
      '每条工作只标日期，不精确到时分：' + JSON.stringify(auto.progress));
    check(/1、核心网改造（PA），完成接口联调/.test(auto.progress) &&
      /2、机房巡检（PB），完成机房巡检复核/.test(auto.progress),
      '分组标题带项目名称 + 项目编号，同一客户的两个项目分开成段：' + JSON.stringify(auto.progress));
    check(auto.progress.indexOf('…') < 0 && auto.unfinished.indexOf('…') < 0 && auto.next.indexOf('…') < 0 &&
      auto.progress.indexOf('等 ') < 0,
      '所有段落都不再出现省略号 / 「等 N 项」：' + JSON.stringify(auto));
    check(auto.unfinished.indexOf('结尾标记OK') >= 0,
      '超长现场情况完整带出（不再按 120 字截断）：' + auto.unfinished.slice(-40));
    check(auto.progress.indexOf('回复客户关于授权续期的问题') >= 0 &&
      auto.progress.indexOf('核对 ADS 抓包命令') >= 0,
      '「小事」与已处理的「备忘」也写进本周进展：' + JSON.stringify(auto.progress));
    check(/回复客户关于授权续期的问题（\d{2}-\d{2}）/.test(auto.progress) &&
      /核对 ADS 抓包命令（\d{2}-\d{2}）/.test(auto.progress),
      '小事 / 备忘也标出处理日期：' + JSON.stringify(auto.progress));
    check(auto.progress.indexOf('还没处理完的备忘') < 0,
      '没处理的备忘不算本周进展：' + JSON.stringify(auto.progress));
    check(!/上午|下午/.test(auto.progress + auto.unfinished + auto.next) &&
      !/\d{1,2}:\d{2}/.test(auto.progress + auto.unfinished + auto.next),
      '全文只有日期，没有「上午 / 下午」，也没有几点几分：' + JSON.stringify(auto));
    check(/现场情况：接口联调通过，剩 2 个字段待客户确认/.test(auto.progress) &&
      auto.progress.indexOf('![图片') < 0 && auto.progress.indexOf('2026-12-07 09:30') < 0,
      '现场情况一起带进周报，并剥掉引用块 / 时间前缀 / 截图：' + JSON.stringify(auto.progress));
    check(/1、核心网改造（PA），待完成整理验收材料（[^）]+）；/.test(auto.unfinished) &&
      /遗留问题：客户验收材料未给齐/.test(auto.unfinished),
      '「本周未完成」带遗留问题：' + JSON.stringify(auto.unfinished));
    check(/未完成原定客户培训（\d{2}-\d{2}）；/.test(auto.unfinished) &&
      auto.progress.indexOf('原定客户培训') < 0,
      '取消掉的原安排算进「本周未完成」，而且不写成待完成 / 不算进展：' + JSON.stringify(auto.unfinished));
    check(/1、机房巡检（PB），计划下周机房巡检（[^）]+）；/.test(auto.next) && /自动生成/.test(auto.state),
      '自动生成「下周计划」，并标明是自动草稿：' + JSON.stringify(auto));
    check(auto.next.indexOf('现场情况') < 0 && auto.next.indexOf('遗留问题') < 0 &&
      auto.next.indexOf('巡检工具还没装好') < 0 && auto.next.indexOf('待客户开远程') < 0,
      '「下周工作计划」不带现场情况 / 卡点 / 遗留问题（那些是回顾内容）：' + JSON.stringify(auto.next));

    /* 工作总结默认只读：自动写好的三段先进预览，点「编辑」才露编辑框 */
    const previewMode = await ev(`(() => {
      const f = document.getElementById('formWorkReport');
      return ['progress', 'unfinished', 'nextPlan'].map(n => {
        const ta = f.querySelector('textarea[name="' + n + '"]');
        const wrap = ta && ta.closest('.md-edit');
        const pv = wrap && wrap.querySelector('.md-preview');
        return { n: n, wrap: !!wrap, preview: !!(wrap && wrap.classList.contains('is-preview')),
          taHidden: ta ? ta.hidden : null, pvHidden: pv ? pv.hidden : null };
      });
    })()`);
    check(previewMode.every(x => x.wrap && x.preview && x.taHidden && x.pvHidden === false),
      '三段自动生成的内容默认只读预览，不直接露编辑框：' + JSON.stringify(previewMode));
    const editSwitch = await ev(`(async () => {
      const ta = document.querySelector('#formWorkReport textarea[name="progress"]');
      const wrap = ta.closest('.md-edit');
      wrap.querySelector('[data-md-tab="edit"]').click();
      await new Promise(r => setTimeout(r, 120));
      return { preview: wrap.classList.contains('is-preview'), hidden: ta.hidden };
    })()`);
    check(!editSwitch.preview && !editSwitch.hidden,
      '点「编辑」才切回可改的正文：' + JSON.stringify(editSwitch));

    /* 清空后点「重新生成」仍能补回同样的三段 */
    const regen = await ev(`(async () => {
      const f = document.getElementById('formWorkReport');
      ['progress', 'unfinished', 'nextPlan'].forEach(n => {
        const ta = f.querySelector('textarea[name="' + n + '"]'); if (ta) ta.value = '';
      });
      document.querySelector('[data-action="workreport-generate"]').click();
      await new Promise(r => setTimeout(r, 200));
      const v = n => (f.querySelector('textarea[name="' + n + '"]') || {}).value || '';
      return { progress: v('progress'), unfinished: v('unfinished'), next: v('nextPlan') };
    })()`);
    check(/核心网改造（PA），完成接口联调（[^）]+）；/.test(regen.progress) &&
      /核心网改造（PA），待完成整理验收材料（[^）]+）；/.test(regen.unfinished) &&
      /机房巡检（PB），计划下周机房巡检（[^）]+）；/.test(regen.next),
      '「重新生成」按项目（名称 + 编号）归并出模板句式：' + JSON.stringify(regen));

    /* 选汇报人 + 保存 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formWorkReport');
      mpickToggle(f.querySelector('[data-person-picker]'), 'pe1', true);
      f.querySelector('[name="title"]').value = '广东代表处工程交付部周报';
      document.querySelector('[data-action="workreport-save"]').click();
      await new Promise(r => setTimeout(r, 450));
      const r = DATA.workreports[0];
      return r ? { n: DATA.workreports.length, week: r.weekStart, title: r.title,
        to: r.toNames, progress: r.progress, next: r.nextPlan,
        state: (f.querySelector('[data-wr-state]') || {}).textContent || '',
        dot: !!document.querySelector('.wk-report-dot') } : null;
    })()`);
    check(saved && saved.n === 1 && saved.week === seeded.week && saved.to === '王德宏' &&
      /完成接口联调/.test(saved.progress) && /下周机房巡检/.test(saved.next),
      '保存后按周落库，汇报人 / 正文都记下：' + JSON.stringify(saved));
    check(saved && /已保存/.test(saved.state) && saved.dot,
      '保存后状态与工具栏小绿点即时更新：' + JSON.stringify(saved));

    /* 刷新后同一周还能打开 */
    await ev(`location.reload(); true`);
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '刷新后 boot 完成', 60000);
    const reopened = await ev(`(async () => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      state.weekStart = fromKey('${seeded.week}'); render();
      document.querySelector('[data-action="workreport-open"]').click();
      await new Promise(r => setTimeout(r, 120));
      const f = document.getElementById('formWorkReport');
      return { count: DATA.workreports.length,
        title: (f.querySelector('[name="title"]') || {}).value || '',
        progress: (f.querySelector('textarea[name="progress"]') || {}).value || '',
        state: (f.querySelector('[data-wr-state]') || {}).textContent || '' };
    })()`);
    check(reopened.count === 1 && reopened.title.indexOf('广东代表处工程交付部周报') >= 0 &&
      /完成接口联调/.test(reopened.progress) && /已保存/.test(reopened.state),
      '刷新后同一周周报仍在，打开即回填：' + JSON.stringify(reopened));

    /* 删除 */
    const deleted = await ev(`(async () => {
      document.querySelector('[data-action="workreport-del"]').click();
      await new Promise(r => setTimeout(r, 120));
      const layer = document.getElementById('confirmLayer');
      const asked = layer && !layer.hidden;
      if (asked) document.querySelector('#confirmLayer [data-action="confirm-ok"]').click();
      await new Promise(r => setTimeout(r, 350));
      return { asked: asked, n: DATA.workreports.length,
        modal: !document.getElementById('modalLayer').hidden };
    })()`);
    check(deleted.asked && deleted.n === 0 && !deleted.modal, '删除周报要二次确认，删完关闭弹窗：' + JSON.stringify(deleted));

    check(consoleErrors.length === 0, '浏览器无运行时异常' + (consoleErrors.length ? '：' + consoleErrors[0].slice(0, 180) : ''));
    console.log('\n工作总结 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
  } catch (e) {
    console.error('测试异常：' + (e && (e.stack || e.message || e)));
    fail++;
  } finally {
    cleanup();
    process.exit(fail ? 1 : 0);
  }
})();
