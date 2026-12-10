/* 小事 · 端到端回归
 *
 * 零碎工作不想塞进工作安排，也不该变成要催办的待办。这条链路验证：
 *   · 顶栏与项目详情都有「记小事」入口；
 *   · 记完即闭环：不进备忘红点、不进待办队列；
 *   · 在项目时间线里独立成「小事」一类，可筛选；
 *   · 可以连着记多条，刷新后仍在。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8981, CDP = 8982;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-worklog-'));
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
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    const boot = async () => {
      await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
      await waitFor(async () => await ev(`!!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);
    };
    await boot();

    const pid = await ev(`DATA.projects[0].id`);
    const pname = await ev(`DATA.projects[0].name`);

    /* 1. 入口 */
    check(await ev(`!!document.querySelector('#topActions [data-action="worklog-new"]')`), '顶栏有「记小事」入口');
    check(await ev(`LOG_KIND.work && LOG_KIND.work.label === '小事'`), '日志类型里有独立的小事');
    await ev(`document.querySelector('#topActions [data-action="worklog-new"]').click()`);
    await sleep(120);
    check(await ev(`!!document.querySelector('#formWorkLog')`), '点开后是小事专用的短表单');
    check(await ev(`document.querySelector('#modal').textContent.includes('不排期、不催办')`), '表单说明了不催办');
    check(await ev(`!document.querySelector('#formWorkLog [name="nextAction"]')`), '没有下一步动作这类催办字段');
    check(await ev(`!document.querySelector('#formWorkLog [name="projectId"]').required`), '项目不是必填');
    check(await ev(`document.querySelector('#formWorkLog [name="projectId"] option[value=""]') !== null`), '项目下拉有「未关联项目」空选项');

    /* 2. 提交一条：闭环、不进待办 / 备忘 */
    const before = await ev(`({ memo: openMemos().length, todo: openTodos().length, tl: projectTimeline(${JSON.stringify(pid)}).length })`);
    await ev(`(async () => {
      /* 保存走的是 async 提交处理器：它抛的错不会冒到 requestSubmit 的调用点，
         这里挂两个监听把异常留下来，失败时能直接看到是哪一句炸的 */
      window.__wlErrs = [];
      window.addEventListener('error', e => window.__wlErrs.push('err: ' + (e.message || '')));
      window.addEventListener('unhandledrejection', e => window.__wlErrs.push('rej: ' +
        String((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
      const f = document.getElementById('formWorkLog');
      f.elements.projectId.value = ${JSON.stringify(pid)};
      f.elements.title.value = '给客户补发 IPS 升级包';
      f.elements.detail.value = '发给星海供应链，已确认收件';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      /* 保存要先落盘再刷新界面，250ms 在慢盘 / 大库上不够；等条件而不是等固定时间 */
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 100));
        const c = document.getElementById('wlCount');
        if (c && c.textContent.indexOf('条') >= 0 && c.textContent.indexOf('本次已记') >= 0) break;
      }
    })()`);
    const saved = await ev(`(() => {
      const l = DATA.logs.find(x => x.title === '给客户补发 IPS 升级包');
      return l ? { kind: l.kind, status: l.status, projectId: l.projectId, detail: l.detail } : null;
    })()`);
    check(!!saved && saved.kind === 'work', '保存为 work 类型');
    check(!!saved && saved.status === 'resolved', '一登记就是已闭环状态');
    check(!!saved && saved.projectId === pid, '挂到了选中的项目');
    const after = await ev(`({ memo: openMemos().length, todo: openTodos().length, tl: projectTimeline(${JSON.stringify(pid)}).length })`);
    check(after.memo === before.memo, '备忘红点没有增加');
    check(after.todo === before.todo, '没有混进待办队列');
    check(after.tl === before.tl + 1, '项目时间线多了一条');
    const afterSave = await ev(`(() => {
      const c = document.getElementById('wlCount');
      const f = document.getElementById('formWorkLog');
      return { count: c ? c.textContent.trim() : '(无 wlCount)', title: f ? f.elements.title.value : '(无表单)',
        modal: !!f, errs: window.__wlErrs || [] };
    })()`);
    check(/1 条/.test(afterSave.count), '连续录入计数显示已记 1 条：' + JSON.stringify(afterSave));
    check(afterSave.title === '', '记完清空输入框，方便接着写：' + JSON.stringify(afterSave));
    check(await ev(`document.getElementById('formWorkLog').elements.projectId.value === ${JSON.stringify(pid)}`), '项目和日期保留，不用重选');

    /* 3. 连着记第二条 */
    await ev(`(async () => {
      const f = document.getElementById('formWorkLog');
      f.elements.title.value = '帮客户重置堡垒机临时账号';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      /* 保存要先落盘再刷新界面，250ms 在慢盘 / 大库上不够；等条件而不是等固定时间 */
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 100));
        const c = document.getElementById('wlCount');
        if (c && c.textContent.indexOf('条') >= 0 && c.textContent.indexOf('本次已记') >= 0) break;
      }
    })()`);
    check(await ev(`DATA.logs.filter(l => l.kind === 'work').length === 2`), '连着记下第二条');
    await ev(`document.querySelector('#modal [data-action="close-modal"]').click()`);
    await sleep(100);

    /* 4. 项目详情入口预选当前项目 */
    await ev(`(async () => {
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ${JSON.stringify(pid)};
      render(); await new Promise(r => setTimeout(r, 120));
    })()`);
    check(await ev(`!!document.querySelector('.panel [data-action="worklog-new"][data-project="${pid}"]')`),
      '项目详情的时间线面板里有「记小事」');
    check(await ev(`(() => {
      const tlBtn = document.querySelector('[data-action="project-timeline"]');
      const acts = tlBtn && tlBtn.parentElement;
      if (!acts || !acts.classList.contains('panel-acts')) return false;
      const btns = Array.from(acts.querySelectorAll('button'));
      return btns.length === 2 && btns.every(b => b.offsetWidth > 0 && b.getBoundingClientRect().right <= window.innerWidth + 1);
    })()`), '时间线面板的「记小事」与「查看全部」都在屏内');
    await ev(`document.querySelector('.panel [data-action="worklog-new"][data-project="${pid}"]').click()`);
    await sleep(100);
    check(await ev(`document.getElementById('formWorkLog').elements.projectId.value === ${JSON.stringify(pid)}`),
      '从项目进来时项目已预选');
    await ev(`document.querySelector('#modal [data-action="close-modal"]').click()`);
    await sleep(100);

    /* 5. 时间线里可筛选 */
    const tl = await ev(`(() => {
      const items = projectTimeline(${JSON.stringify(pid)});
      const w = items.filter(x => x.kind === 'work');
      return { count: w.length, title: w.length ? w[0].title : '', all: items.length };
    })()`);
    check(tl.count === 2, '时间线聚合出两条小事');
    check(/^小事：/.test(tl.title), '时间线标题带「小事」前缀');
    await ev(`document.querySelector('[data-action="project-timeline"]').click()`);
    await sleep(150);
    check(await ev(`!!document.querySelector('#tlFilter [data-action="timeline-filter"][data-value="work"]')`),
      '时间线弹窗有「小事」筛选');
    await ev(`document.querySelector('#tlFilter [data-action="timeline-filter"][data-value="work"]').click()`);
    await sleep(120);
    const filtered = await ev(`document.getElementById('tlFull').textContent`);
    check(/补发 IPS 升级包/.test(filtered), '筛选后能看到小事内容');
    check(!/项目已创建|工作安排/.test(filtered), '筛选后不混进其他类型');
    await ev(`document.querySelector('#modal [data-action="close-modal"]').click()`);
    await sleep(100);

    /* 6. 刷新后还在 */
    await send('Page.reload', { ignoreCache: false });
    await boot();
    check(await ev(`DATA.logs.filter(l => l.kind === 'work').length === 2`), '刷新后小事仍在');
    check(await ev(`DATA.logs.filter(l => l.kind === 'work').every(l => l.status === 'resolved')`), '刷新后仍是闭环状态');

    /* 7. 跨项目杂事：不填项目也能保存，并在「看今天」里出现 */
    await ev(`document.querySelector('#topActions [data-action="worklog-new"]').click()`);
    await sleep(120);
    const noProjDay = await ev(`document.getElementById('formWorkLog').elements.date.value`);
    await ev(`(async () => {
      const f = document.getElementById('formWorkLog');
      f.elements.projectId.value = '';
      f.elements.title.value = '整理会议室设备台账';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      /* 保存要先落盘再刷新界面，250ms 在慢盘 / 大库上不够；等条件而不是等固定时间 */
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 100));
        const c = document.getElementById('wlCount');
        if (c && c.textContent.indexOf('条') >= 0 && c.textContent.indexOf('本次已记') >= 0) break;
      }
    })()`);
    const noProj = await ev(`(() => {
      const l = DATA.logs.find(x => x.title === '整理会议室设备台账');
      return l ? { kind: l.kind, projectId: l.projectId, status: l.status,
        inDay: logsOn(${JSON.stringify(noProjDay)}).some(y => y.id === l.id) } : null;
    })()`);
    check(!!noProj && noProj.kind === 'work' && noProj.projectId === '', '不填项目的小事能保存且项目为空');
    check(!!noProj && noProj.status === 'resolved', '无项目小事同样闭环');
    check(!!noProj && noProj.inDay, '无项目小事照样出现在「看今天」的按日汇总里');
    await ev(`document.querySelector('#modal [data-action="close-modal"]').click()`);

    /* 8. 小事闭环：不进安排关联、不进周报导出 */
    const wId = await ev(`DATA.logs.find(l => l.kind === 'work').id`);
    const workTitles = await ev(`DATA.logs.filter(l => l.kind === 'work').map(l => l.title)`);
    await ev(`(() => {
      /* 模拟老数据已经把小事挂到安排上，再看 normalize 是否清掉 */
      const p = DATA.plans[0] || (DATA.plans.push({ id: 'p-link-test', date: todayKey(), title: '测试安排',
        status: 'todo', projectId: ${JSON.stringify(pid)}, issueIds: [], ticketIds: [] }), DATA.plans[0]);
      const w = DATA.logs.find(l => l.kind === 'work');
      p.issueIds = [w.id];
      w.planIds = [p.id];
      DATA = normalize(DATA);
      return true;
    })()`);
    check(await ev(`(() => { const w = DATA.logs.find(l => l.kind === 'work');
      return !(w.planIds || []).length && DATA.plans.every(p => !(p.issueIds || []).includes(w.id)); })()`),
      'normalize 会清掉小事误挂的安排关联');
    check(!await ev(`logPickListHtml([]).includes(${JSON.stringify(wId)})`), '安排表单的选择列表里选不到小事');
    const exported = await ev(`(() => {
      const titles = ${JSON.stringify(workTitles)};
      const old = exportTableXlsx;
      let rows = null;
      exportTableXlsx = (a, b, c, d) => { rows = d; };
      exportLogCsv('');
      exportTableXlsx = old;
      return { hit: !!rows && rows.some(r => titles.some(t => String(r[0]).includes(t))), n: rows ? rows.length : -1 };
    })()`);
    check(!exported.hit, '「导出明细」不含小事（导出 ' + exported.n + ' 行）');

    /* 9. 小事闭环：能按月回看、搜得到、点开是专用详情，导出的是小事自己 */
    await ev(`state.view = 'issues'; state.issueTab = 'work'; state.workMonth = 'all'; state.workProject = 'all'; state.workKeyword = ''; render();`);
    check(await ev(`!!document.querySelector('.tabs-bar [data-action="issue-tab"][data-value="work"]')`), '待办备忘里小事有独立页签');
    check(await ev(`document.querySelectorAll('.wf-row').length`) === 3, '小事页签按月回看能列出全部 3 件');
    check(await ev(`document.querySelectorAll('.wf-day').length >= 1`), '小事按自然日分组展示');

    const search = await ev(`(() => {
      const h = searchHits('整理会议室');
      return { work: h.work.length, issue: h.issue.length };
    })()`);
    check(search.work === 1 && search.issue === 0, '全局搜索把小事归到「小事」而不是「问题」');

    await ev(`(() => { const r = Array.from(document.querySelectorAll('.wf-row')).find(x => x.textContent.indexOf('补发 IPS') >= 0); r.querySelector('.wf-title').click(); return true; })()`);
    await sleep(150);
    const detail = await ev(`(() => {
      const t = document.getElementById('modal').textContent;
      return { isWork: /小事 ·/.test(t), reopen: /重新打开/.test(t), follow: /追加本次跟进/.test(t),
        schedule: /排到工作安排/.test(t), edit: !!document.querySelector('#modal [data-action="worklog-edit"]') };
    })()`);
    check(detail.isWork, '小事点开是专用详情');
    check(!detail.reopen && !detail.follow && !detail.schedule, '小事详情不出现重新打开 / 追加跟进 / 排期');
    check(detail.edit, '小事详情可直接编辑');

    /* 从详情进编辑：带出原内容，保存后是更新而不是新增 */
    await ev(`document.querySelector('#modal [data-action="worklog-edit"]').click()`);
    await sleep(150);
    check(await ev(`document.getElementById('formWorkLog').elements.title.value.indexOf('IPS') >= 0`),
      '编辑小事带出原有内容');
    await ev(`(async () => {
      const f = document.getElementById('formWorkLog');
      f.elements.title.value = '给星海供应链补发 IPS 特征库升级包（已回访）';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 300));
    })()`);
    const edited = await ev(`(() => {
      const l = DATA.logs.find(x => x.title === '给星海供应链补发 IPS 特征库升级包（已回访）');
      return { n: DATA.logs.filter(x => x.kind === 'work').length, ok: !!l,
        status: l ? l.status : '', solvedAt: l ? !!l.resolvedAt : false };
    })()`);
    check(edited.n === 3 && edited.ok, '编辑小事是更新原记录，不新增一条');
    check(edited.status === 'resolved' && edited.solvedAt, '编辑后仍保持「做完即闭环」');

    /* 筛选：切到「未关联项目」只剩跨项目那一条 */
    await ev(`(() => {
      const sel = document.querySelector('[data-work-filter="project"]');
      sel.value = 'none';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    check(await ev(`document.querySelectorAll('.wf-row').length`) === 1, '按「未关联项目」筛选只剩 1 件');
    await ev(`(() => {
      const sel = document.querySelector('[data-work-filter="project"]');
      sel.value = 'all';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    await ev(`closeModal(); true`);
    await sleep(100);

    const workExport = await ev(`(() => {
      const old = exportTableXlsx; let rows = null, sheet = '';
      exportTableXlsx = (a, b, c, d) => { sheet = b; rows = d; };
      exportWorkCsv();
      exportTableXlsx = old;
      return { n: rows ? rows.length : -1, sheet,
        hasDetail: rows ? rows.some(r => r[4] === '发给星海供应链，已确认收件') : false };
    })()`);
    check(workExport.n === 3 && workExport.sheet === '小事流水', '导出小事是独立表格（' + workExport.sheet + ' · ' + workExport.n + ' 行）');
    check(workExport.hasDetail, '导出包含补充说明，不只是标题');

    /* 10. 无未捕获异常 */
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n小事记录 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
