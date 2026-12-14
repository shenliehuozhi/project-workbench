/* 事项表单字段显隐回归：只有「问题」才需要最终结论，待办 / 备忘不该出现这一栏。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8814, CDP = 9348;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-logform-'));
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

    /* 弹窗里结论字段的状态：存在 / 隐藏 / 实际计算样式 */
    const solState = () => ev(`(() => {
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { exist: !!f, hidden: !!(f && f.hidden),
        display: f ? getComputedStyle(f).display : '', label: f ? ((f.querySelector('label') || {}).textContent || '') : '' };
    })()`);

    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t1 = await solState();
    check(t1.exist && t1.hidden && t1.display === 'none', '新增待办不显示「最终结论」：' + t1.display);

    await ev(`closeModal(); openLogModal(null, todayKey(), 'issue', '')`);
    const t2 = await solState();
    check(t2.exist && !t2.hidden && t2.display !== 'none' && /最终解决结论/.test(t2.label),
      '新增问题显示「最终解决结论」');

    await ev(`closeModal(); openLogModal(null, todayKey(), 'note', '')`);
    const t3 = await solState();
    check(t3.exist && t3.hidden && t3.display === 'none', '新增备忘不显示「最终结论」');

    /* 弹窗里能直接换类型：切到问题要出现，切回待办（没填内容）要收起 */
    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t4 = await ev(`(() => {
      const s = document.querySelector('#formLogEdit select[name="kind"]');
      s.value = 'issue'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { hidden: f.hidden, display: getComputedStyle(f).display };
    })()`);
    check(!t4.hidden && t4.display !== 'none', '类型切到「问题」时结论字段立刻出现');

    const t5 = await ev(`(() => {
      const s = document.querySelector('#formLogEdit select[name="kind"]');
      s.value = 'todo'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const f = document.querySelector('#formLogEdit [data-log-solution]');
      return { hidden: f.hidden, display: getComputedStyle(f).display };
    })()`);
    check(t5.hidden && t5.display === 'none', '再切回「待办」且没写内容时结论字段收起');

    /* 老数据兼容：待办已经写过结论的，字段仍然露出来，不能藏掉让人看不见也删不掉 */
    await ev(`(() => {
      state.view = 'issues';
      DATA.projects = [{ id: 'p1', name: '回导测试项目', code: 'P1', status: 'active', color: '#3b63e8',
        manager: '梁景辉', managerPhone: '', client: {}, startDate: '2026-01-01', dueDate: '', note: '' }];
      DATA.logs = [
        { id: 'l1', projectId: 'p1', date: todayKey(), kind: 'todo', title: '整理割接资料', detail: '', status: 'open',
          solution: '历史遗留下来的结论', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
        { id: 'l2', projectId: 'p1', date: todayKey(), kind: 'issue', title: '会话不同步', detail: '', status: 'open',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
        { id: 'l3', projectId: 'p1', date: todayKey(), kind: 'todo', title: '巡检机房温湿度', detail: '', status: 'open',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null }
      ];
      render();
      openLogModal('l1');
    })()`);
    const t6 = await solState();
    check(t6.exist && !t6.hidden && t6.display !== 'none', '编辑带历史结论的待办：字段仍可见，内容不丢');

    /* 详情页不再内嵌跟进表单：只留一个「追加一次跟进」按钮，点了才叠出独立的填写窗。
       这样详情是纯「读」的一屏（时间线 / 动态 / 附件连着），写的时候又是一整张干净的表 */
    await ev(`closeModal(); openIssueModal('l3')`);
    const t7 = await ev(`(() => {
      const m = document.getElementById('modal');
      const btn = m.querySelector('[data-action="log-follow-open"]');
      const inDetail = !!m.querySelector('#formLogUpdate');
      if (btn) btn.click();
      const m2 = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      const box = f && f.querySelector('[data-log-solution]');
      return { inDetail: inDetail, hasBtn: !!btn, opened: !!f, frames: modalFrames.length,
        title: (m2.querySelector('.modal-title') || {}).textContent || '',
        text: !!(f && f.querySelector('textarea[name="text"]')),
        sol: !!box, hidden: !!(box && box.hidden) };
    })()`);
    check(!t7.inDetail && t7.hasBtn, '待办详情里不再内嵌跟进表单，只留一个「追加一次跟进」按钮');
    check(t7.opened && t7.frames === 1 && /^追加一次跟进/.test(t7.title), '点按钮叠出独立跟进窗：' + t7.title);
    check(t7.text && t7.sol && t7.hidden, '跟进窗：能写进展，「解决结论」栏默认收起');
    /* 关掉跟进窗回到详情，两栏骨架与放大态都还在 */
    const t7d = await ev(`(() => {
      closeModal();
      const m = document.getElementById('modal');
      return { title: (m.querySelector('.modal-title') || {}).textContent || '',
        max: m.classList.contains('modal-max'), cols: !!m.querySelector('.pf-cols'),
        form: !!m.querySelector('#formLogUpdate') };
    })()`);
    check(/详情/.test(t7d.title) && t7d.max && t7d.cols && !t7d.form, '关掉跟进窗回到详情：仍是放大两栏，没有残留表单');

    /* 底部「追加本次跟进」是 form 外的按钮（靠 form="formLogUpdate" 关联）：真点一下确认能提交 */
    const submitFlow = await ev(`(async () => {
      const l = DATA.logs.find(x => x.id === 'l3');
      const before = (l.updates || []).length;
      closeModal(); closeModal();
      openIssueModal('l3');
      document.querySelector('#modal [data-action="log-follow-open"]').click();
      const f = document.getElementById('formLogUpdate');
      f.querySelector('textarea[name="text"]').value = '已巡检完，温湿度正常';
      document.querySelector('#modal .modal-foot button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 320));
      const m = document.getElementById('modal');
      return { before: before, after: (l.updates || []).length,
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        form: !!m.querySelector('#formLogUpdate'), frames: modalFrames.length };
    })()`);
    check(submitFlow.after === submitFlow.before + 1, '跟进窗底部的提交按钮真的能提交：' + JSON.stringify(submitFlow));
    check(/详情/.test(submitFlow.title) && !submitFlow.form && submitFlow.frames === 0, '提交后回到详情，跟进窗已关掉');

    /* 从「跟进」入口进来：详情之上直接叠出跟进窗并聚焦输入框（点标题看记录的停在详情，不弹窗） */
    const t7b = await ev(`(() => {
      closeModal(); closeModal();
      openIssueModal('l3', { follow: true });
      const f = document.getElementById('formLogUpdate');
      const ta = f && f.querySelector('textarea[name="text"]');
      return { opened: !!f, frames: modalFrames.length, focused: !!ta && document.activeElement === ta };
    })()`);
    check(t7b.opened && t7b.frames === 1 && t7b.focused, '从「跟进」按钮进来：直接叠出跟进窗并聚焦输入框');
    const t7c = await ev(`(() => {
      closeModal(); closeModal();
      openIssueModal('l3');
      const m = document.getElementById('modal');
      const ta = m.querySelector('#formLogUpdate textarea[name="text"]');
      return { form: !!m.querySelector('#formLogUpdate'), frames: modalFrames.length,
        focused: !!ta && document.activeElement === ta };
    })()`);
    check(!t7c.form && t7c.frames === 0 && !t7c.focused, '点标题看记录：只开详情，不弹跟进窗、也不抢焦点');
    await ev(`closeModal()`);

    await ev(`closeModal(); openIssueModal('l2')`);
    const t8 = await ev(`(() => {
      document.querySelector('#modal [data-action="log-follow-open"]').click();
      const box = document.querySelector('#formLogUpdate [data-log-solution]');
      const sel = document.querySelector('#formLogUpdate select[name="status"]');
      const initHidden = !!(box && box.hidden);
      sel.value = 'resolved'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      return { sol: !!box, initHidden: initHidden, afterResolved: !!(box && box.hidden) };
    })()`);
    check(t8.sol && t8.initHidden && !t8.afterResolved, '问题详情：解决结论默认收起，状态改「已解决」才展开');

    /* 问题 → 知识 / 支持单：入口在 ⋯ 菜单里，且必须把来源问题带过去 */
    await ev(`closeModal(); openIssueModal('l2')`);
    const t8b = await ev(`(async () => {
      const more = document.querySelector('#modal [data-action="row-more"]');
      if (!more) return { acts: [] };
      more.click();
      await new Promise(r => setTimeout(r, 60));
      const menu = document.querySelector('.row-more-menu');
      const acts = menu ? Array.from(menu.querySelectorAll('[data-action]')).map(b => b.dataset.action) : [];
      const kb = menu && menu.querySelector('[data-action="log-to-knowledge"]');
      if (kb) kb.click();
      await new Promise(r => setTimeout(r, 100));
      const f = document.getElementById('formKnowledge');
      const hid = f && f.querySelector('input[name="logId"]');
      return { acts, kbForm: !!f, logId: hid ? hid.value : '' };
    })()`);
    check(t8b.acts.indexOf('log-to-knowledge') >= 0 && t8b.acts.indexOf('log-to-ticket') >= 0,
      '问题⋯菜单提供「沉淀为知识 / 转外部支持单」：' + JSON.stringify(t8b.acts));
    check(t8b.kbForm && t8b.logId === 'l2', '从问题沉淀知识时带上来源问题（logId=l2）');

    /* 隐藏的字段不会把内容误写进去：新增待办保存后 solution 为空 */
    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    const t9 = await ev(`(() => {
      const f = document.getElementById('formLogEdit');
      f.querySelector('input[name="title"]').value = '待办保存后不该带结论';
      const before = DATA.logs.length;
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const l = DATA.logs[DATA.logs.length - 1];
      return { added: DATA.logs.length - before, kind: l && l.kind, sol: l && l.solution, title: l && l.title };
    })()`);
    check(t9.added === 1 && t9.kind === 'todo' && (t9.sol === '' || t9.sol == null),
      '保存新增待办：kind=todo 且 solution 为空（' + JSON.stringify(t9) + '）');

    /* 关联项目默认落到「最近活动过的项目」：结项项目不参与，用户的默认项目设置优先 */
    const t10 = await ev(`(() => {
      setDefaultProject('');
      const mk = (id, name, status) => ({ id, name, code: id.toUpperCase(), status, color: '#3b63e8',
        manager: '', managerPhone: '', client: {}, startDate: '', dueDate: '', note: '' });
      DATA.projects = [mk('pa', '甲项目', 'active'), mk('pb', '乙项目', 'active'), mk('pc', '丙项目', 'done')];
      DATA.plans = [];
      DATA.logs = [
        { id: 'lb', projectId: 'pb', date: todayKey(), kind: 'issue', title: '乙最近跟进', status: 'open',
          createdAt: Date.now(), updatedAt: Date.now() - 3600000, updates: [] },
        { id: 'la', projectId: 'pa', date: todayKey(), kind: 'issue', title: '甲三天前', status: 'open',
          createdAt: Date.now() - 3 * 86400000, updatedAt: Date.now() - 3 * 86400000, updates: [] },
        { id: 'lc', projectId: 'pc', date: todayKey(), kind: 'issue', title: '丙刚动过但已结项', status: 'open',
          createdAt: Date.now(), updatedAt: Date.now() - 60000, updates: [] }
      ];
      DATA.events = [];
      state.selectedProjectId = 'pa';
      render();
      openLogModal(null, todayKey(), 'todo', '');
      const todoPick = document.querySelector('#formLogEdit select[name="projectId"]').value;
      closeModal();
      openPlanModal(null, todayKey(), '', 'allday');
      const planPick = document.querySelector('#formPlan input[name="projectId"]').value;
      closeModal();
      setDefaultProject('pa');
      openLogModal(null, todayKey(), 'todo', '');
      const withDefault = document.querySelector('#formLogEdit select[name="projectId"]').value;
      closeModal();
      setDefaultProject('');
      return { todoPick, planPick, withDefault };
    })()`);
    check(t10.todoPick === '', '新增待办不预选项目，候选按活动情况展示：' + t10.todoPick);
    check(t10.planPick === '', '新增工作安排不预选项目（留空，由人自己选）：' + t10.planPick);
    check(t10.withDefault === '', '即使设了「默认项目」也不自动选中，项目一律自己挑：' + t10.withDefault);

    /* ---------------- 已解决的记录：不再出现「推进中」的动作 ----------------
     * 待办 / 问题一旦解决就是终态：跟进填写栏、上传交付物都不该再出现，
     * 否则界面上写着「已解决」，底下还摆着「追加一次跟进」「上传交付物」。
     * 但要保留已经传过的附件（能看能下载）和「重新打开」这条唯一出口。 */
    await ev(`(() => {
      setDefaultProject('');
      DATA.projects = [{ id: 'pd', name: '只读测试项目', code: 'PD', status: 'active', color: '#3b63e8',
        manager: '', managerPhone: '', client: {}, startDate: '', dueDate: '', note: '' }];
      DATA.logs = [
        { id: 'd1', projectId: 'pd', date: todayKey(), kind: 'todo', title: '已完成带附件', detail: '', status: 'resolved',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [{ at: Date.now() - 7200000, text: '做完了', status: 'resolved' }],
          createdAt: Date.now() - 86400000, resolvedAt: Date.now() - 7200000, nextAction: '不该出现' },
        { id: 'd2', projectId: 'pd', date: todayKey(), kind: 'issue', title: '进行中的问题', detail: '', status: 'open',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
        { id: 'd3', projectId: 'pd', date: todayKey(), kind: 'todo', title: '没附件的已完成', detail: '', status: 'resolved',
          solution: '', owner: '', ownerId: '', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: Date.now() }
      ];
      DATA.attachments = [{ id: 'at1', name: '验收单.pdf', size: 1024, type: 'application/pdf', kind: 'doc',
        note: '', uploadedAt: Date.now(), links: [{ type: 'log', id: 'd1' }] }];
      DATA.events = [];
      state.view = 'issues'; state.issueTab = 'archive';
      render();
    })()`);

    await ev(`openIssueModal('d1')`);
    const d1 = await ev(`(() => {
      const m = document.getElementById('modal');
      const note = m.querySelector('.closed-note');
      return {
        form: !!m.querySelector('#formLogUpdate'),
        cta: !!m.querySelector('[data-action="log-follow-open"]'),
        upload: !!m.querySelector('[data-att-upload]'),
        attBar: !!m.querySelector('.att-bar'),
        attName: !!Array.from(m.querySelectorAll('.att-name')).find(x => /验收单/.test(x.textContent)),
        preview: !!m.querySelector('[data-action="att-preview"]'),
        note: note ? note.textContent.replace(/\\s+/g, ' ').trim() : '',
        reopen: !!m.querySelector('[data-action="reopen-log"]'),
        next: /不该出现/.test(m.textContent),
        sub: (m.querySelector('.modal-sub') || {}).textContent || ''
      };
    })()`);
    check(!d1.form && !d1.cta, '已解决待办详情里没有跟进入口（表单和按钮都没有）');
    check(!d1.upload && !d1.attBar, '已解决待办详情里没有「上传交付物」入口');
    check(d1.attName && d1.preview, '已解决待办的已有附件仍可查看 / 下载');
    check(!!d1.note && /重新打开/.test(d1.note), '改成一句明确的收尾说明：' + d1.note);
    check(d1.reopen, '底部仍留着唯一出口「重新打开」');
    check(!d1.next, '已解决的记录不再显示「下一步」待办框');
    check(/只作留档回看|重新打开/.test(d1.sub), '副标题说明这是留档：' + d1.sub);

    /* 没有附件的已解决记录：整块附件区不出现，不留一个空壳 */
    await ev(`closeModal(); openIssueModal('d3')`);
    const d3 = await ev(`(() => {
      const m = document.getElementById('modal');
      return { att: !!m.querySelector('[data-att-box]'), upload: !!m.querySelector('[data-att-upload]'),
        txt: /交付物 \\/ 附件/.test(m.textContent) };
    })()`);
    check(!d3.att && !d3.upload && !d3.txt, '已解决且没有附件时不显示空的交付物区');

    /* 进行中的记录不受影响：表单和上传入口都还在 */
    await ev(`closeModal(); openIssueModal('d2')`);
    const d2 = await ev(`(() => {
      const m = document.getElementById('modal');
      return { form: !!m.querySelector('#formLogUpdate'), cta: !!m.querySelector('[data-action="log-follow-open"]'),
        upload: !!m.querySelector('[data-att-upload]'), note: !!m.querySelector('.closed-note') };
    })()`);
    check(!d2.form && d2.cta && d2.upload && !d2.note, '未解决的记录有「追加一次跟进」入口、能传交付物，表单不常驻');

    /* 重新打开后回到处理中，填写栏与上传入口一并恢复 */
    await ev(`closeModal(); openIssueModal('d1')`);
    const back = await ev(`(async () => {
      document.querySelector('#modal [data-action="reopen-log"]').click();
      await new Promise(r => setTimeout(r, 160));
      const ok = document.querySelector('#confirmLayer [data-action="confirm-ok"]');
      if (ok) ok.click();
      await new Promise(r => setTimeout(r, 180));
      const m = document.getElementById('modal');
      return { status: (DATA.logs.find(x => x.id === 'd1') || {}).status,
        cta: !!m.querySelector('[data-action="log-follow-open"]'), upload: !!m.querySelector('[data-att-upload]') };
    })()`);
    check(back.status === 'open' && back.cta && back.upload, '重新打开后跟进入口与上传入口恢复：' + JSON.stringify(back));

    /* 归档页的按钮也不再承诺「追加」 */
    /* 归档页已并到「问题跟进 → 问题归档」，按钮容器是 .archive-acts（旧断言还在找 .archive-foot）。
       上一步把 d1 重新打开了，归档只收已解决的，这里先关回去再验按钮文案。 */
    await ev(`closeModal(); state.view = 'ops'; state.opsTab = 'archive';
      /* 造一条独立的已解决问题：别把正在跟的那条改成已解决，后面的「进行中」断言还要用 */
      const any = DATA.logs.find(x => isIssue(x));
      if (any) DATA.logs.push(Object.assign({}, any, { id: 'archcopy', title: '归档入口文案', status: 'resolved',
        solution: '测试关闭', resolvedAt: Date.now(), updates: [], planIds: [] }));
      state.archiveProject = 'all'; state.archiveYear = 'all'; state.archiveKeyword = '';
      render()`);
    const arch = await ev(`(() => {
      const btn = Array.from(document.querySelectorAll('.archive-acts [data-action="open-issue"]')).map(b => b.textContent.trim());
      return btn;
    })()`);
    check(arch.length > 0 && arch.every(t => t === '查看留档'), '归档页入口写「查看留档」而不是「查看 / 追加留档」：' + JSON.stringify(arch));

    /* 问题列表：已解决的行走只读口径，入口按钮不再写「跟进」 */
    await ev(`(() => {
      DATA.logs.push({ id: 'd4', projectId: 'pd', date: todayKey(), kind: 'issue', title: '已解决的问题',
        detail: '', status: 'resolved', solution: '换版本解决', owner: '', ownerId: '', planIds: [],
        updates: [], createdAt: Date.now(), resolvedAt: Date.now() });
      state.view = 'ops'; state.opsTab = 'list'; render();
    })()`);
    const acts = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.issue-table tbody tr'));
      const pick = re => {
        const r = rows.find(x => re.test(x.textContent));
        const b = r && r.querySelector('td:last-child [data-action="open-issue"]');
        return b ? { text: b.textContent.trim(), follow: b.dataset.follow === '1' } : null;
      };
      return { done: pick(/已解决的问题/), open: pick(/进行中的问题/) };
    })()`);
    check(acts.done && acts.done.text === '查看', '已解决的问题行入口写「查看」而不是「跟进」：' + JSON.stringify(acts.done));
    check(acts.open && acts.open.text === '跟进', '进行中的问题行仍是「跟进」：' + JSON.stringify(acts.open));
    check(acts.open && acts.open.follow && acts.done && !acts.done.follow,
      '「跟进」按钮带 data-follow（点开直接落到填写栏），「查看」不带');

    /* 真的点一下列表里的「跟进」：走动作注册那条路，能抓出 ctx 缺字段之类的运行时报错
       （曾经 open-issue 里用了没解构的 el，点任何跟进都静默没反应） */
    const clickOpen = await ev(`(async () => {
      closeModal();
      const r = Array.from(document.querySelectorAll('.issue-table tbody tr'))
        .find(x => /进行中的问题/.test(x.textContent));
      const b = r && r.querySelector('td:last-child [data-action="open-issue"]');
      if (!b) return { err: '没找到跟进按钮' };
      b.click();
      await new Promise(r => setTimeout(r, 260));
      const m = document.getElementById('modal');
      const f = document.getElementById('formLogUpdate');
      const ta = f && f.querySelector('textarea[name="text"]');
      return { opened: !document.getElementById('modalLayer').hidden && /进行中的问题/.test(m.textContent),
        follow: !!(f && /^追加一次跟进/.test((m.querySelector('.modal-title') || {}).textContent || '')),
        focused: !!ta && document.activeElement === ta };
    })()`);
    check(clickOpen.opened, '点列表里的「跟进」能打开（不是点了没反应）：' + JSON.stringify(clickOpen));
    check(clickOpen.follow && clickOpen.focused, '从「跟进」点进来直接叠出跟进窗并聚焦输入框');
    await ev(`closeModal()`);

    /* 已交代的工作安排：只读详情里能看到交付物，但上传入口留在编辑态 */
    await ev(`(() => {
      DATA.plans = [{ id: 'pl1', projectId: 'pd', date: todayKey(), period: 'allday', title: '已完成安排',
        status: 'done', staff: '', createdAt: Date.now(),
        feedback: { at: Date.now(), note: '干完了', cause: '' } }];
      DATA.attachments = [{ id: 'at2', name: '割接方案.docx', size: 2048, type: '', kind: 'doc',
        note: '', uploadedAt: Date.now(), links: [{ type: 'plan', id: 'pl1' }] }];
      state.view = 'calendar'; render(); openPlanReadOnly('pl1', 'plan');
    })()`);
    const roPlan = await ev(`(() => {
      const m = document.getElementById('modal');
      return { attName: !!Array.from(m.querySelectorAll('.att-name')).find(x => /割接方案/.test(x.textContent)),
        upload: !!m.querySelector('[data-att-upload]'),
        secs: Array.from(m.querySelectorAll('.ro-block-head b')).map(b => b.textContent.trim()) };
    })()`);
    check(roPlan.attName, '已交代安排的只读详情能看到交付物');
    check(!roPlan.upload, '只读详情里没有上传入口（上传留在「编辑安排」）');
    /* 小节数会随分栏调整（右栏排期 / 交代结果 / 工时另起小节），断言改成「编号从 ① 起连续」，
       不写死节数，免得每加一节就误报 */
    const BUL = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪'];
    check(roPlan.secs.some(t => /交付物/.test(t)) &&
      roPlan.secs.length <= BUL.length &&
      roPlan.secs.every((t, i) => t.indexOf(BUL[i]) === 0),
      '只读详情小节编号从 ① 起连续排到 ' + BUL[roPlan.secs.length - 1] + '（共 ' + roPlan.secs.length + ' 节）：' + JSON.stringify(roPlan.secs));
    await ev(`closeModal()`);
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n事项表单字段显隐回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
