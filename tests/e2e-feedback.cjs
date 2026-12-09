/* 工作反馈保存前必须勾选顶部状态 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8806, CDP = 9340;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-feedback-'));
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

    // 用一条真实结构的安排，强制回到「未开始」，打开反馈弹窗
    await ev(`(() => {
      const p = DATA.plans[0];
      p.status = 'todo'; p.kind = ''; p.carryTo = ''; p.title = '回归测试工作内容ABC';
      window.__tp = p.id;
      openPlanFeedbackModal(p.id);
      return true;
    })()`);

    const s0 = await ev(`(() => ({
      warn: document.querySelectorAll('.pf-status-warn').length,
      warnText: (document.querySelector('.pf-status-warn')||{}).textContent || '',
      save: document.querySelectorAll('[data-action="pf-save"]').length,
      seg: document.querySelectorAll('.pf-seg').length,
      status: DATA.plans.find(x=>x.id===window.__tp).status,
      workTitle: (document.querySelector('.pf-work-title')||{}).textContent || '',
      workLabel: (document.querySelector('.pf-work-label')||{}).textContent || '',
      workMeta: (document.querySelector('.pf-work-meta')||{}).textContent || '',
      workEditable: document.querySelectorAll('.pf-work input, .pf-work textarea, .pf-work select').length
    }))()`);
    check(s0.warn === 1 && /先勾选/.test(s0.warnText), '未选状态时弹窗顶部显示提示');
    check(s0.save === 1 && s0.seg === 1 && s0.status === 'todo', '反馈弹窗正常打开，安排仍是未开始');
    check(s0.workTitle === '回归测试工作内容ABC', '反馈弹窗顶部只读展示工作内容');
    check(/只读/.test(s0.workLabel) && s0.workEditable === 0, '工作内容区块标注只读且无可编辑控件');
    check(s0.workMeta.length > 0, '工作内容下方展示日期 / 项目等上下文');

    // 关键：没勾选状态时点保存 → 拦住、toast 警告、弹窗不关
    await ev(`document.querySelector('[data-action="pf-save"]').click()`);
    const s1 = await ev(`(() => ({
      modalOpen: !document.getElementById('modalLayer').hidden && !!document.getElementById('modal').innerHTML,
      toastCls: document.getElementById('toast').className,
      toastMsg: (document.querySelector('#toast .toast-msg')||{}).textContent || '',
      shake: document.querySelectorAll('.pf-seg.pf-shake').length,
      status: DATA.plans.find(x=>x.id===window.__tp).status
    }))()`);
    check(s1.modalOpen, '未选状态点保存：弹窗没有关闭');
    check(/is-warn/.test(s1.toastCls) && /勾选一个完成状态/.test(s1.toastMsg), '未选状态点保存：弹出 warn 提示让用户勾选');
    check(s1.shake === 1, '未选状态点保存：状态选择区抖动提醒');
    check(s1.status === 'todo', '未选状态点保存：安排状态没有被改动');

    // 勾选「已完成」后提示消失、状态更新
    await ev(`document.querySelector('[data-action="pf-status"][data-value="done"]').click()`);
    const s2 = await ev(`(() => ({
      warn: document.querySelectorAll('.pf-status-warn').length,
      status: DATA.plans.find(x=>x.id===window.__tp).status,
      on: (document.querySelector('.pf-seg .fb-opt.is-on')||{}).textContent || ''
    }))()`);
    check(s2.status === 'done' && s2.on === '已完成', '勾选「已完成」后状态更新且按钮高亮');
    check(s2.warn === 0, '勾选状态后顶部提示消失');

    // 已完成收尾要短：只留 CASE / 遗留 / 一句话，配合人折叠，备注压成一行高度
    const s2b = await ev(`(() => {
      const m = document.querySelector('#modal');
      const fold = m.querySelector('.fb-fold');
      const heads = Array.from(m.querySelectorAll('.fb-head b')).map(x => x.textContent);
      const remark = m.querySelector('#pfRemark');
      return {
        heads: heads,
        fold: !!fold,
        foldText: fold ? fold.querySelector('summary').textContent : '',
        peopleInline: heads.some(t => /需要谁配合/.test(t)),
        remarkH: remark ? Math.round(remark.getBoundingClientRect().height) : -1,
        foldClosed: fold ? !fold.open : false,
        hint: (m.querySelector('.fb-hint') || {}).textContent || ''
      };
    })()`);
    check(s2b.heads.some(t => /这次做完了什么/.test(t)),
      '已完成时 CASE 区块换成产出视角：' + s2b.heads.join(' / '));
    check(s2b.heads.some(t => /一句话交代/.test(t)), '备注降成「一句话交代」');
    check(s2b.fold && s2b.foldClosed && /需要谁配合/.test(s2b.foldText) && !s2b.peopleInline,
      '「需要谁配合」收进折叠区，不再平铺：' + s2b.foldText);
    check(s2b.remarkH > 0 && s2b.remarkH <= 70, '备注框压到一句话的高度：' + s2b.remarkH + 'px');
    check(/保存后立刻显示/.test(s2b.hint) && !/原先在/.test(s2b.hint),
      '底部说明换成短版，不再挂三段长文');

    // 再点保存 → 这次能成功关闭
    await ev(`document.querySelector('[data-action="pf-save"]').click()`);
    const s3 = await ev(`(() => ({
      modalClosed: document.getElementById('modalLayer').hidden === true && !document.getElementById('modal').innerHTML,
      feedbackAt: DATA.plans.find(x=>x.id===window.__tp).feedback.at
    }))()`);
    check(s3.modalClosed && !!s3.feedbackAt, '勾选状态后保存成功，弹窗关闭并记下反馈');

    // 部分完成：不再出现「为什么是这个结果」分类 / 卡点说明，也不再强制选原因
    await ev(`(() => {
      const p = DATA.plans.find(x => x.id === window.__tp);
      p.status = 'part';
      openPlanFeedbackModal(p.id, { forceEdit: true });
      return true;
    })()`);
    const s3b = await ev(`(() => {
      const m = document.getElementById('modal');
      const heads = Array.from(m.querySelectorAll('.fb-head b')).map(x => x.textContent);
      return {
        reason: heads.some(t => /为什么是这个结果/.test(t)),
        causes: m.querySelectorAll('.fb-cause').length,
        causeNote: m.querySelectorAll('#pfCauseNote').length,
        cont: m.querySelectorAll('[data-action="pf-status"][data-value="part"]').length
      };
    })()`);
    check(!s3b.reason && s3b.causes === 0 && s3b.causeNote === 0,
      '部分完成反馈不再出现原因分类 / 卡点说明区块：' + JSON.stringify(s3b));
    await ev(`(() => {
      const ta = document.getElementById('pfCase');
      if (ta) ta.value = '做了一半，剩下的等客户开权限';
      document.querySelector('[data-action="pf-save"]').click();
      return true;
    })()`);
    const s3c = await ev(`(() => {
      const p = DATA.plans.find(x => x.id === window.__tp);
      return { closed: document.getElementById('modalLayer').hidden === true,
        note: (p.feedback || {}).note || '', cause: (p.feedback || {}).cause || '' };
    })()`);
    check(s3c.closed && !s3c.cause && /做了一半/.test(s3c.note),
      '没选原因也能保存部分完成，CASE 说明照常落库：' + JSON.stringify(s3c));

    // ===== 请假工作安排自动设为已完成 =====
    // 先注入一位实施人员并设为默认，否则请假会被「指定是谁请假」拦下
    await ev(`(() => {
      const id = 'ut_leave_staff';
      if (!DATA.people.find(x=>x.id===id))
        DATA.people.push({id, name:'请假测试员', dept:'测试部', role:'工程师', status:'active'});
      localStorage.setItem('pwb_default_staff_v1', id);
      window.__leaveBefore = DATA.plans.length;
      openPlanModal(null, '2026-11-20', null, 'allday', 'leave');
      return true;
    })()`);
    const lb = await ev(`(() => ({
      leaveChecked: !!document.querySelector('#formPlan input[name="planKind"][value="leave"]:checked'),
      statusVal: (document.querySelector('#formPlan select[name="status"]')||{}).value || ''
    }))()`);
    check(lb.leaveChecked, '请假表单默认选中「请假 / 不在岗」类型');
    check(lb.statusVal === 'todo', '请假表单状态下拉默认是「未开始」');

    // 真实触发表单提交
    await ev(`document.getElementById('formPlan').requestSubmit()`);
    const la = await ev(`(() => {
      const p = DATA.plans[window.__leaveBefore];
      return {
        kind: p.kind, status: p.status, title: p.title,
        leaveType: p.leaveType,
        modalOpen: !document.getElementById('modalLayer').hidden && !!document.getElementById('modal').innerHTML
      };
    })()`);
    check(la.kind === 'leave', '保存后记录为请假类型');
    check(la.status === 'done', '请假工作安排自动设为已完成（即使表单状态选的是未开始）');
    check(!!la.title && !!la.leaveType, '请假工作内容按请假类型命名并记录类型');
    check(!la.modalOpen, '请假保存后不强制弹出工作反馈要求');

    console.log('\n反馈状态必填校验 + 请假自动完成回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
