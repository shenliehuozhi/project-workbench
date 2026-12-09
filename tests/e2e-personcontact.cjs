/* 项目档案 · 客户联系人字段 · 回归
 *   1. 下拉默认只列客户方人员（历史选中的非客户方仍保留，不被清空）
 *   2. 「+ 新增」打开完整人员档案弹窗，类型默认「客户方」，不是「我方」
 *   3. 填完整档案保存后，人员落库并回填到「客户联系人」下拉、自动选中
 *   4. 回填触发 change，带出电话 / 邮箱到项目表单
 *   5. 保存项目后，contact / contactId 正确落库
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8821, CDP = 9355;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-personcontact-'));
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

    /* ---------------- 1. 客户联系人下拉默认只列客户方 ---------------- */
    const opts = await ev(`(() => {
      DATA.projects = [];
      openProjectModal();
      const f = document.getElementById('formProject');
      const sel = f.elements.contactId;
      return { all: DATA.people.slice(), list: Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent })) };
    })()`);
    const customerIds = opts.all.filter(p => p.type === 'customer').map(p => p.id);
    const internalIds = opts.all.filter(p => p.type === 'internal').map(p => p.id);
    const listedIds = opts.list.map(o => o.v).filter(Boolean);
    check(customerIds.every(id => listedIds.indexOf(id) >= 0), '所有客户方人员都出现在客户联系人下拉里');
    check(internalIds.every(id => listedIds.indexOf(id) < 0), '我方人员不出现在客户联系人下拉里（默认筛选客户方）');
    check(opts.list.some(o => o.t.indexOf('非客户方') >= 0) === false, '未被选中的非客户方人员不显示为「非客户方」');

    /* 已有的非客户方选中项要保留（老数据不被清空） */
    const legacy = await ev(`(() => {
      const internal = DATA.people.find(p => p.type === 'internal');
      const p = { id:'LEGACY1', name:'历史项目', code:'LG-1', status:'active', color:'#3b6ef6',
        startDate:'', dueDate:'', note:'', managerId:DATA.people[0].id,
        client:{ company:'老客户', contactId:internal.id, contact:internal.name, phone:'', email:'', address:'' } };
      DATA.projects.push(p);
      closeModal();
      openProjectModal('LEGACY1');
      const sel = document.getElementById('formProject').elements.contactId;
      return { value: sel.value, kept: Array.from(sel.options).some(x => x.value === internal.id && !x.disabled),
        marked: Array.from(sel.options).some(x => x.value === internal.id && x.textContent.indexOf('非客户方') >= 0) };
    })()`);
    check(legacy.kept, '老数据里选中的我方联系人仍保留在下拉中');
    check(legacy.marked, '保留的非客户方选中项标注「非客户方」');

    /* ---------------- 2. + 新增打开完整弹窗，默认客户方 ---------------- */
    const beforeN = await ev(`DATA.people.length`);
    await ev(`(() => {
      closeModal();
      openProjectModal();
      /* 项目经理那个「+ 新增」现在也走完整档案，必须按回填字段点名，别抓第一个 */
      const btn = document.querySelector('#formProject [data-action="person-add-full"][data-return-field="contactId"]');
      btn.click();
    })()`);
    const personForm = await ev(`(() => {
      const f = document.getElementById('formPerson');
      const frames = modalFrames.length;
      const stacked = !!document.querySelector('#formProject');
      return { has: !!f, frames, stacked, type: f ? f.elements.type.value : '',
        hasAllFields: !!(f && f.elements.code && f.elements.department && f.elements.phone && f.elements.email && f.elements.note),
        returnField: f ? f.dataset.returnField : '', title: (document.querySelector('.modal-title')||{}).textContent||'' };
    })()`);
    check(personForm.has, '点「+ 新增」打开完整人员档案弹窗（而不是就地只填姓名）');
    check(personForm.hasAllFields, '完整弹窗含工号 / 部门 / 电话 / 邮箱 / 备注等字段');
    check(personForm.type === 'customer', '人员类型默认是「客户方」而不是「我方」');
    check(personForm.returnField === 'contactId', '弹窗记住了回填目标字段 contactId');
    check(personForm.frames >= 1, '人员弹窗叠在项目表单之上（压了一层 modalFrames），保存后能回到原表单');

    /* ---------------- 3. 填完整档案保存 → 回填并自动选中 ---------------- */
    const filled = await ev(`(() => {
      const f = document.getElementById('formPerson');
      f.elements.name.value = '新客户联系人';
      f.elements.code.value = 'CUS-NEW-01';
      f.elements.department.value = '客户信息中心';
      f.elements.phone.value = '13900001111';
      f.elements.email.value = 'newcontact@example.com';
      f.elements.note.value = '测试新建客户方人员';
      f.requestSubmit();
      return true;
    })()`);
    await settle();
    const after = await ev(`(() => {
      const f = document.getElementById('formProject');
      const sel = f ? f.elements.contactId : null;
      const picked = sel && sel.value ? DATA.people.find(p => p.id === sel.value) : null;
      return { peopleN: DATA.people.length, stillProject: !!f,
        selVal: sel ? sel.value : '', selText: sel ? sel.options[sel.selectedIndex].textContent : '',
        pickedName: picked ? picked.name : '', pickedType: picked ? picked.type : '',
        phone: f ? f.elements.phone.value : '', email: f ? f.elements.email.value : '' };
    })()`);
    check(after.peopleN === beforeN + 1, '完整档案保存后人员落库');
    check(after.stillProject, '保存后回到原项目表单，没有被 commit 关掉');
    check(after.pickedName === '新客户联系人' && after.pickedType === 'customer', '新建人员回填到下拉并被选中（且是客户方）');
    check(after.phone === '13900001111', '回填触发 change，电话自动带出');
    check(after.email === 'newcontact@example.com', '回填触发 change，邮箱自动带出');

    /* ---------------- 4. 保存项目，contact / contactId 正确落库 ---------------- */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.elements.name.value = '联系人测试项目';
      f.elements.code.value = 'PC-2026-01';
      f.elements.company.value = '新客户联系人所在公司';
      if (!f.elements.managerId.value) f.elements.managerId.value = DATA.people[0].id;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.projects.find(x => x.code === 'PC-2026-01');
      return p ? { contact: p.client.contact, contactId: p.client.contactId, phone: p.client.phone } : null;
    })()`);
    check(!!saved, '项目保存成功');
    check(saved && saved.contact === '新客户联系人', '客户联系人姓名写入项目档案');
    check(saved && !!saved.contactId, '客户联系人 id 写入项目档案');
    check(saved && saved.phone === '13900001111', '带出的电话写入项目档案');

    /* ---------------- 5. 刷新后仍在（真的落库） ---------------- */
    await ev(`location.reload()`);
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '刷新后页面 boot 完成', 60000);
    const persisted = await ev(`(() => {
      const p = DATA.projects.find(x => x.code === 'PC-2026-01');
      const person = DATA.people.find(x => x.name === '新客户联系人');
      return { hasProject: !!p, hasPerson: !!person, personType: person ? person.type : '',
        contactId: p ? p.client.contactId : '', personId: person ? person.id : '' };
    })()`);
    check(persisted.hasProject && persisted.hasPerson, '刷新后项目与新建客户人员都还在');
    check(persisted.personType === 'customer', '刷新后人员仍是客户方');
    check(persisted.contactId === persisted.personId, '刷新后项目仍指向该客户联系人');

    /* ---------------- 6. 邮箱规范化：可填多个、各种分隔符统一、去重 ---------------- */
    const norm = await ev(`(() => ({
      multi: normalizeEmailText('a@x.com、b@x.com'),
      mixed: normalizeEmailText('a@x.com, b@x.com; c@x.com'),
      dup: normalizeEmailText('a@x.com、a@x.com, b@x.com'),
      array: normalizeEmailText(['a@x.com', 'b@x.com']),
      empty: normalizeEmailText('')
    }))()`);
    check(norm.multi === 'a@x.com、b@x.com', '多个邮箱用「、」分隔');
    check(norm.mixed === 'a@x.com、b@x.com、c@x.com', '逗号/分号/空格等分隔符统一成「、」');
    check(norm.dup === 'a@x.com、b@x.com', '重复邮箱去重');
    check(norm.array === 'a@x.com、b@x.com', '数组形式（历史脏数据）也能收敛');
    check(norm.empty === '', '空值保持空串');

    /* ---------------- 7. 联系人切换/清空时电话邮箱跟随，不残留上一个 ---------------- */
    const follow = await ev(`(() => {
      const withMail = { id: 'cw', name: '多邮箱联系人', type: 'customer',
        phone: '111', email: 'one@x.com、two@x.com' };
      const noMail = { id: 'cn', name: '无邮箱联系人', type: 'customer', phone: '222', email: '' };
      DATA.people.push(withMail, noMail);
      openProjectModal();
      const f = document.getElementById('formProject');
      const sel = f.elements.contactId;
      sel.dispatchEvent(new Event('change', { bubbles: true }));  // 触发选项刷新
      const pick = id => { sel.value = id; sel.dispatchEvent(new Event('change', { bubbles: true }));
        return { phone: f.elements.phone.value, email: f.elements.email.value }; };
      const a = pick('cw');
      const b = pick('cn');
      const c = pick('');
      closeModal();
      DATA.people = DATA.people.filter(p => p.id !== 'cw' && p.id !== 'cn');
      return { a, b, c };
    })()`);
    check(follow.a.email === 'one@x.com、two@x.com' && follow.a.phone === '111',
      '选多邮箱联系人，带出全部邮箱与电话');
    check(follow.b.email === '' && follow.b.phone === '222',
      '切到无邮箱联系人，邮箱清空（不再残留上一个的），电话更新');
    check(follow.c.email === '' && follow.c.phone === '',
      '改回「暂不指定」，电话邮箱都清空');

    /* ---------------- 8. 保存项目时多邮箱规范化落库 ---------------- */
    const savedMail = await ev(`(async () => {
      const withMail = { id: 'cm', name: '落库联系人', type: 'customer', phone: '333', email: 'x@a.com' };
      DATA.people.push(withMail);
      openProjectModal();
      const f = document.getElementById('formProject');
      f.elements.code.value = 'MAIL-1';
      f.elements.managerId.value = DATA.people.find(p => p.type === 'internal').id;
      f.elements.email.value = 'p1@x.com, p2@x.com';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.projects.find(x => x.code === 'MAIL-1');
      closeModal();
      DATA.people = DATA.people.filter(x => x.id !== 'cm');
      return p ? p.client.email : null;
    })()`);
    check(savedMail === 'p1@x.com、p2@x.com', '项目保存时多邮箱规范化落库（逗号→、）：' + savedMail);

    console.log('\n客户联系人回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++; console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
