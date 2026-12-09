/* 项目档案两处修补回归：
 * ① 新建/编辑项目里「项目经理」旁边的「+ 新增」走完整人员档案弹窗（含电话），存完自动选中并带出电话；
 * ② 还没填项目名称的项目，在表格里显示灰色「未命名项目」占位，且照样能点开完整档案。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8804, CDP = 9338;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projfix-'));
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
      '--window-size=1440,900', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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

    /* 种子：一个正常项目 + 一个只填了编号、没填名称的项目（用户截图里的状态） */
    await ev(`(() => {
      const mk = (id, name, code) => ({
        id, name, code, status: 'active', color: '#3b63e8',
        managerId: '', manager: '', managerPhone: '',
        client: { company: '广东星海通信有限公司', contact: '刘世尧', phone: '18977752434', email: '', address: '' },
        startDate: '2026-11-28', dueDate: '', note: ''
      });
      DATA.projects = [mk('p1', '星海集团 · 互联网出口防火墙割接', 'ED20250301373733'), mk('p2', '', 'ED20250301370001')];
      DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.people = [];
      state.view = 'projects'; state.projectView = 'table'; state.projectKeyword = ''; state.projectStatus = 'all';
      render();
    })()`);
    await settle();

    /* ① 未命名项目：表格里要有可点的灰色占位 */
    const unnamed = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.project-table tbody tr'));
      const r = rows.find(x => /ED20250301370001/.test(x.textContent));
      if (!r) return { err: '没找到只填了编号的那一行' };
      const b = r.querySelector('button.proj-open');
      return { text: b ? b.textContent.trim() : '', muted: !!b && b.classList.contains('muted'),
        title: b ? (b.getAttribute('title') || '') : '', rowText: r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) };
    })()`);
    check(unnamed.text === '未命名项目', '没填名称的项目在表格里显示占位而不是空白：' + JSON.stringify(unnamed));
    check(unnamed.muted, '占位用灰色（muted），一眼看出是还没填而不是坏了');
    check(/还没填/.test(unnamed.title), '悬停提示说清「项目名称还没填，可进去补上」');

    const opened = await ev(`(async () => {
      const rows = Array.from(document.querySelectorAll('.project-table tbody tr'));
      const r = rows.find(x => /ED20250301370001/.test(x.textContent));
      r.querySelector('button.proj-open').click();
      await new Promise(x => setTimeout(x, 260));
      return { view: state.projectView, id: state.selectedProjectId,
        name: (document.querySelector('#pdHead .detail-name') || {}).textContent || '' };
    })()`);
    check(opened.view === 'detail' && opened.id === 'p2', '点「未命名项目」能打开完整档案：' + JSON.stringify(opened));
    check(/未命名项目/.test(opened.name), '详情页标题也用「未命名项目」占位，不留一个空标题');

    /* ② 项目经理「+ 新增」= 完整人员档案弹窗 */
    await ev(`(() => { state.projectView = 'table'; render(); })()`);
    await settle();
    const btn = await ev(`(async () => {
      openProjectModal('p2');
      await new Promise(x => setTimeout(x, 260));
      const f = document.getElementById('formProject');
      const box = f.querySelector('[data-person-field]');
      const b = f.querySelector('[data-action="person-add-full"]');
      const quick = f.querySelector('[data-action="toggle-person-quick"]');
      return { full: !!b, quick: !!quick, field: b ? b.dataset.returnField : '',
        type: b ? b.dataset.defaultType : '', label: b ? b.textContent.trim() : '' };
    })()`);
    check(btn.full && !btn.quick, '项目经理旁是「完整档案」新增，不再是就地只填姓名的快速新增');
    check(btn.field === 'managerId' && btn.type === 'internal', '按钮带上回填字段 managerId 与默认类型 internal：' + JSON.stringify(btn));

    const add = await ev(`(async () => {
      document.querySelector('#formProject [data-action="person-add-full"]').click();
      await new Promise(x => setTimeout(x, 260));
      const pf = document.getElementById('formPerson');
      const sel = pf && pf.querySelector('select[name="type"]');
      return { open: !!pf, type: sel ? sel.value : '', title: (document.querySelector('#modal .modal-title') || {}).textContent || '' };
    })()`);
    check(add.open, '点「+ 新增」弹出人员档案弹窗（叠在项目表单之上）');
    check(add.type === 'internal', '人员类型默认「内部人员」：' + JSON.stringify(add));

    const saved = await ev(`(async () => {
      const pf = document.getElementById('formPerson');
      pf.querySelector('input[name="name"]').value = '叶子宁';
      pf.querySelector('input[name="phone"]').value = '18026312347';
      pf.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise(x => setTimeout(x, 320));
      const f = document.getElementById('formProject');
      const sel = f && f.querySelector('[data-person-select][name="managerId"]');
      const phone = f && f.elements['managerPhone'];
      const who = DATA.people.find(p => p.name === '叶子宁');
      return { back: !!f, value: sel ? sel.value : null, phone: phone ? phone.value : null,
        whoType: who ? who.type : null, stillPerson: !!document.getElementById('formPerson'),
        option: sel ? Array.from(sel.options).some(o => o.value === (who || {}).id) : false };
    })()`);
    check(saved.back && !saved.stillPerson, '存完回到项目表单（人员弹窗收起，没把项目表单一起关掉）');
    check(saved.value && saved.option, '新建的经理已自动选中：' + JSON.stringify(saved));
    check(saved.phone === '18026312347', '电话自动带出到「项目经理电话」：' + saved.phone);
    check(saved.whoType === 'internal', '人员以「内部人员」类型入档');

    /* 只填了姓名也该能存：返回字段仍然选中 */
    const bare = await ev(`(async () => {
      document.querySelector('#formProject [data-action="person-add-full"]').click();
      await new Promise(x => setTimeout(x, 240));
      const pf = document.getElementById('formPerson');
      pf.querySelector('input[name="name"]').value = '刘世尧';
      pf.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise(x => setTimeout(x, 300));
      const sel = document.querySelector('#formProject [data-person-select][name="managerId"]');
      return { value: sel ? sel.value : null };
    })()`);
    check(!!bare.value, '只填姓名也能存下并自动选中');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n项目档案两处修补：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
