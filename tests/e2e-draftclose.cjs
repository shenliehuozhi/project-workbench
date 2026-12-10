/* 弹窗草稿：全局搜索这类纯搜索弹窗不暂存；关闭确认框增加「关闭」直接丢弃
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8833, CDP = 9367;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-draftclose-'));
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

    const FORM = '<div class="modal-head"><div class="modal-title">草稿测试表单</div></div>' +
      '<form id="draftTestForm"><input name="title" value="原始值"></form>';
    const KEY = 'wbModalDraft:draftTestForm||草稿测试表单';
    await ev(`localStorage.removeItem(${JSON.stringify(KEY)}); true`);

    /* 1. 全局搜索：旧草稿不恢复、输入不写草稿、关闭不弹确认 */
    const s1 = await ev(`(() => {
      const k = 'wbModalDraft:plain||全局搜索';
      localStorage.setItem(k, JSON.stringify({ t: Date.now(), title: '全局搜索', fields: [{ s: 'globalSearchInput|search', v: '旧关键词' }] }));
      openSearchModal();
      const input = document.getElementById('globalSearchInput');
      const restored = input.value;
      input.value = '防火墙';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const snap = { restored, bar: !!document.querySelector('.draft-bar'), dirty: modalDirty() };
      requestCloseModal();
      snap.confirmOpen = !document.getElementById('confirmLayer').hidden;
      snap.modalHidden = document.getElementById('modalLayer').hidden;
      snap.draftLeft = !!localStorage.getItem(k);
      return snap;
    })()`);
    check(s1.restored === '', '搜索弹窗不回填旧草稿');
    check(s1.bar === false, '搜索弹窗不显示「已恢复上次没保存的内容」');
    check(s1.dirty === false, '搜索框不参与脏值判断');
    check(s1.confirmOpen === false, '搜索弹窗关闭不弹保存确认');
    check(s1.modalHidden === true && s1.draftLeft === false, '搜索弹窗直接关闭并清掉旧草稿');

    /* 2. 普通表单：改过之后关闭，确认框是三按钮 */
    const s2 = await ev(`(() => {
      openModal(${JSON.stringify(FORM)}, true);
      document.querySelector('#draftTestForm input').value = '改过的';
      const dirty = modalDirty();
      requestCloseModal();
      const btns = Array.from(document.querySelectorAll('.confirm-actions .btn')).filter(b => !b.hidden);
      return { dirty, open: !document.getElementById('confirmLayer').hidden,
        labels: btns.map(b => b.textContent.trim()), draft: !!localStorage.getItem(${JSON.stringify(KEY)}) };
    })()`);
    check(s2.dirty === true, '普通表单改动仍算脏值');
    check(s2.open === true && s2.draft === true, '普通表单关闭仍弹确认并暂存草稿');
    check(s2.labels.includes('继续编辑') && s2.labels.includes('关闭') && s2.labels.includes('暂存并关闭'),
      '确认框同时有「继续编辑 / 关闭 / 暂存并关闭」三个按钮');

    /* 3. 点「关闭」：直接关掉且不保留草稿 */
    const s3 = await ev(`(async () => {
      document.getElementById('confirmThird').click();
      await new Promise(r => setTimeout(r, 0));
      return { layerHidden: document.getElementById('confirmLayer').hidden,
        modalHidden: document.getElementById('modalLayer').hidden,
        draft: !!localStorage.getItem(${JSON.stringify(KEY)}) };
    })()`);
    check(s3.layerHidden === true && s3.modalHidden === true, '点「关闭」后确认框和弹窗都关掉');
    check(s3.draft === false, '点「关闭」不保留草稿');

    /* 4. 点「暂存并关闭」：草稿留下，重开能恢复 */
    const s4 = await ev(`(async () => {
      openModal(${JSON.stringify(FORM)}, true);
      document.querySelector('#draftTestForm input').value = '第二次改的';
      requestCloseModal();
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 0));
      return { modalHidden: document.getElementById('modalLayer').hidden, draft: !!localStorage.getItem(${JSON.stringify(KEY)}) };
    })()`);
    check(s4.modalHidden === true && s4.draft === true, '点「暂存并关闭」留下草稿');

    const s5 = await ev(`(() => {
      openModal(${JSON.stringify(FORM)}, true);
      const snap = { val: document.querySelector('#draftTestForm input').value,
        bar: !!document.querySelector('.draft-bar'), drop: !!document.querySelector('[data-action="draft-drop"]') };
      requestCloseModal();
      document.getElementById('confirmThird').click();
      return snap;
    })()`);
    check(s5.val === '第二次改的' && s5.bar && s5.drop, '重开表单恢复草稿并给出「丢弃草稿」入口');

    /* 6. 验收报告这类纯展示弹窗：readonly 源码框填值不算脏值，关闭不该弹「暂存并关闭」 */
    await ev(`(() => {
      if (!DATA.projects.length) DATA.projects.push({ id: 'rp1', name: '验收报告测试项目', code: 'RP-1',
        status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '测试客户' } });
      state.view = 'projects';
      render();
      return true;
    })()`);
    const s6 = await ev(`(() => {
      const pid = DATA.projects[0].id;
      openReportModal('project', pid, 'acceptance');
      const ta = document.getElementById('reportMd');
      const snap = {
        ro: !!(ta && ta.readOnly),
        hasText: !!(ta && ta.value.length > 0),
        fields: modalFieldEls(document.getElementById('modal')).map(el => el.id || el.name),
        dirty: modalDirty()
      };
      requestCloseModal();
      snap.confirmOpen = !document.getElementById('confirmLayer').hidden;
      snap.modalHidden = document.getElementById('modalLayer').hidden;
      return snap;
    })()`);
    check(s6.ro && s6.hasText, '验收报告源码框是只读的且已填入报告正文');
    check(s6.fields.indexOf('reportMd') < 0, '只读源码框不参与脏值/草稿字段比对');
    check(s6.dirty === false, '纯展示的报告弹窗不判定为「改过」');
    check(s6.confirmOpen === false && s6.modalHidden === true,
      '关闭验收报告直接关掉，不弹「继续编辑 / 暂存并关闭」');

    /* 7. 新增工作安排：项目 / 人员搜索框是纯筛选控件，不该被当成草稿回填 */
    const PLAN_KEY = 'wbModalDraft:formPlan||新增工作安排';
    await ev(`localStorage.removeItem(${JSON.stringify(PLAN_KEY)}); true`);
    const s7 = await ev(`(() => {
      openPlanModal(null);
      const m = document.getElementById('modal');
      const ps = m.querySelector('[data-proj-search]');
      const ss = m.querySelector('[data-person-search]');
      const qn = m.querySelector('[data-person-quick-name]');
      const excluded = modalFieldEls(m);
      ps.value = '星海'; ps.dispatchEvent(new Event('input', { bubbles: true }));
      ss.value = '张'; ss.dispatchEvent(new Event('input', { bubbles: true }));
      qn.value = '李四'; qn.dispatchEvent(new Event('input', { bubbles: true }));
      draftSaveNow();
      return {
        notFields: [ps, ss, qn].every(x => x && excluded.indexOf(x) < 0),
        dirty: modalDirty(),
        draft: !!localStorage.getItem(${JSON.stringify(PLAN_KEY)}),
        visible: ps.closest('[data-proj-picker]').querySelectorAll('[data-proj-pick]:not([hidden]):not(.combo-opt-none)').length
      };
    })()`);
    check(s7.notFields, '项目 / 人员搜索框与快速加人输入框不参与草稿字段比对');
    check(s7.dirty === false && s7.draft === false, '只输入搜索词不算「没保存的内容」，也不会写草稿');
    check(s7.visible === 1, '搜索框仍能正常筛选项目候选');

    /* 旧草稿里混着搜索词时也不能回填，但正文字段照旧恢复 */
    await ev(`closeModal(); true`);
    await ev(`localStorage.setItem(${JSON.stringify(PLAN_KEY)}, JSON.stringify({ t: Date.now(), title: '新增工作安排', fields: [
      { s: '?|search', v: '旧关键词' }, { s: 'title|textarea', v: '恢复的标题' }
    ] })); true`);
    const s8 = await ev(`(() => {
      openPlanModal(null);
      const m = document.getElementById('modal');
      const snap = {
        proj: m.querySelector('[data-proj-search]').value,
        person: m.querySelector('[data-person-search]').value,
        title: m.querySelector('[name="title"]').value,
        bar: !!m.querySelector('.draft-bar')
      };
      localStorage.removeItem(${JSON.stringify(PLAN_KEY)});
      closeModal();
      return snap;
    })()`);
    check(s8.proj === '' && s8.person === '', '旧草稿里的搜索词不会回填到新增安排的搜索框');
    check(s8.title === '恢复的标题' && s8.bar, '正文等真实内容仍照常恢复草稿');

    console.log('\n弹窗草稿 / 关闭确认回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
