/* 项目档案 · 客户人员直显 · 回归
 *   1. 档案页直接把该客户的人员列出来（姓名 / 岗位 / 电话 / 邮箱），不再跳「查看名单」
 *   2. 台账为空时，老档案上的联系人字段兜底显示
 *   3. 点某一行直接打开人员编辑
 *   4. 项目表单不再单独填客户联系人 / 电话 / 邮箱，只有只读的客户人员块
 *   5. 客户名称变了，人员块跟着重画
 *   6. 表单里新增客户人员，保存后回到表单名单里就有
 *   7. 老档案的 contact 字段不会因为表单没有 input 被抹掉
 *   8. 邮箱规范化、刷新后数据仍在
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

    /* ---------------- 0. 造数据：一个客户 3 人 + 一个没有台账的老档案 ---------------- */
    await ev(`(() => {
      DATA.people = [
        makePerson({ name: '陈志强', type: 'customer', company: '广州农商银行', role: '信息中心主管', phone: '138 0013 8891', email: 'chenzq@gzns.com' }),
        makePerson({ name: '张伟', type: 'customer', company: '广州农商银行', role: '客户方 IT', phone: '138 0012 8891', email: 'zhangwei@gzns.com' }),
        makePerson({ name: '李娜', type: 'customer', company: '莲湾中心医院', role: '客户联系人', phone: '0757-2233 9001', email: '' }),
        makePerson({ name: '梁景辉', type: 'internal', phone: '13500000000' })
      ];
      const mgrId = DATA.people.find(p => p.name === '梁景辉').id;
      DATA.projects = [
        { id: 'p1', name: '核心区防火墙替换', code: 'PC-2026-01', status: 'active', color: '#3b63e8',
          manager: '梁景辉', managerId: mgrId, managerPhone: '13500000000',
          client: { company: '广州农商银行', contact: '', contactId: '', phone: '', email: '', address: '' },
          startDate: '', dueDate: '', note: '' },
        { id: 'pLegacy', name: '老档案项目', code: 'LEGACY-1', status: 'active', color: '#3b63e8',
          manager: '梁景辉', managerId: mgrId, managerPhone: '13500000000',
          client: { company: '无台账客户', contact: '老王', phone: '020-8888 1234', email: 'laowang@old.com', address: '' },
          startDate: '', dueDate: '', note: '' }
      ];
      DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = [];
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1'; render();
      return 1;
    })()`);
    await settle();

    /* ---------------- 1. 档案页直接列名单 ---------------- */
    const detail = await ev(`(() => {
      const box = document.querySelector('.info-people');
      return {
        box: !!box,
        names: Array.from(document.querySelectorAll('.info-people .info-person-name')).map(n => n.textContent.trim()),
        tags: Array.from(document.querySelectorAll('.info-people .info-person-tag')).map(n => n.textContent.trim()),
        subs: Array.from(document.querySelectorAll('.info-people .info-person-sub')).map(n => n.textContent.trim()),
        viewBtn: !!document.querySelector('.info-people [data-action="project-client-people"]'),
        labels: Array.from(document.querySelectorAll('.info-label')).map(n => n.textContent.trim())
      };
    })()`);
    check(detail.box, '档案页有「客户人员」名单块');
    check(detail.names.join(',') === '陈志强,张伟', '直接列出该客户的人：' + detail.names.join(' / '));
    check(detail.tags.join('|').indexOf('信息中心主管') >= 0, '带上岗位：' + detail.tags.join(' / '));
    check(detail.subs.join('|').indexOf('138 0013 8891') >= 0 && detail.subs.join('|').indexOf('chenzq@gzns.com') >= 0,
      '带上电话与邮箱：' + detail.subs.join(' / '));
    check(!detail.viewBtn, '不再有「查看名单 →」跳转');
    check(detail.labels.indexOf('客户联系人') < 0 && detail.labels.indexOf('联系电话') < 0 && detail.labels.indexOf('电子邮箱') < 0,
      '档案页不再单列客户联系人 / 联系电话 / 电子邮箱：' + detail.labels.join(','));

    /* 2. 点一行直接打开人员编辑 */
    await ev(`document.querySelector('.info-people .info-person').click()`);
    await settle();
    const edit = await ev(`(() => {
      const f = document.getElementById('formPerson');
      return { open: !!f, name: f ? f.elements.name.value : '' };
    })()`);
    check(edit.open && edit.name === '陈志强', '点客户人员那一行直接打开人员编辑：' + edit.name);
    await ev(`closeModal()`);
    await settle(300);

    /* 3. 台账为空的老档案：老字段兜底 */
    const legacy = await ev(`(() => {
      state.selectedProjectId = 'pLegacy'; render();
      const rows = Array.from(document.querySelectorAll('.info-people .info-person.is-legacy'));
      return { n: rows.length, text: rows.length ? rows[0].textContent.replace(/\\s+/g, ' ').trim() : '',
        names: Array.from(document.querySelectorAll('.info-people .info-person-name')).map(n => n.textContent.trim()) };
    })()`);
    check(legacy.n === 1 && legacy.text.indexOf('老王') >= 0, '台账为空时老档案联系人兜底显示：' + legacy.text);
    check(legacy.names.indexOf('陈志强') < 0, '不会把别的客户的人混进来');

    /* ---------------- 4. 项目表单：没有联系人输入，只有只读名单 ---------------- */
    await ev(`state.selectedProjectId = 'p1'; render()`);
    await settle(300);
    await ev(`openProjectModal('p1')`);
    await settle(400);
    const form = await ev(`(() => {
      const f = document.getElementById('formProject');
      return {
        contactSel: !!f.querySelector('[data-contact-select]'),
        phone: !!f.querySelector('[name="phone"]'),
        email: !!f.querySelector('[name="email"]'),
        people: Array.from(f.querySelectorAll('[data-client-people] .info-person-name')).map(n => n.textContent.trim()),
        addBtn: !!f.querySelector('[data-action="project-client-person-new"]')
      };
    })()`);
    check(!form.contactSel && !form.phone && !form.email, '项目表单不再单独填客户联系人 / 电话 / 邮箱');
    check(form.people.join(',') === '陈志强,张伟', '表单里同样直接列该客户的人：' + form.people.join(' / '));
    check(form.addBtn, '表单里有「新增客户人员」入口');

    /* 5. 客户名称变了：名单跟着重画 */
    await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-client-input]');
      i.value = '莲湾中心医院';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await settle(250);
    const switched = await ev(`Array.from(document.querySelectorAll('#formProject [data-client-people] .info-person-name')).map(n => n.textContent.trim())`);
    check(switched.join(',') === '李娜', '换客户后名单只列新客户的人：' + switched.join(' / '));

    /* 6. 表单里新增客户人员 → 保存后回到表单，名单里就有 */
    await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-client-input]');
      i.value = '广州农商银行';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#formProject [data-action="project-client-person-new"]').click();
      return 1;
    })()`);
    await settle();
    const personForm = await ev(`(() => {
      const f = document.getElementById('formPerson');
      return { open: !!f, type: f ? f.elements.type.value : '',
        company: f ? f.querySelector('[data-client-input]').value : '' };
    })()`);
    check(personForm.open && personForm.type === 'customer' && personForm.company === '广州农商银行',
      '新增入口带出客户方类型与客户名称：' + personForm.company + ' / ' + personForm.type);
    await ev(`(() => {
      const f = document.getElementById('formPerson');
      f.elements.name.value = '新增联系人';
      f.elements.phone.value = '13900001111';
      f.elements.email.value = 'new@gzns.com';
      f.requestSubmit();
      return 1;
    })()`);
    await settle(500);
    const afterAdd = await ev(`(() => {
      const f = document.getElementById('formProject');
      return { stillProject: !!f,
        people: f ? Array.from(f.querySelectorAll('[data-client-people] .info-person-name')).map(n => n.textContent.trim()) : [] };
    })()`);
    check(afterAdd.stillProject, '保存后回到项目表单，没有被关掉');
    check(afterAdd.people.indexOf('新增联系人') >= 0, '新加的人立刻出现在表单名单里：' + afterAdd.people.join(' / '));

    /* 6.5 表单里点某个客户人员 → 叠层编辑，项目表单不被顶掉 */
    await ev(`document.querySelector('#formProject [data-client-people] .info-person').click()`);
    await settle();
    const stackedEdit = await ev(`(() => {
      const f = document.getElementById('formPerson');
      return { open: !!f, name: f ? f.elements.name.value : '', frames: modalFrames.length };
    })()`);
    check(stackedEdit.open && stackedEdit.frames >= 1, '表单里点客户人员是叠层编辑（压了一层），关掉能回原表单：' + stackedEdit.name);
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.name.value = '陈志强'; f.requestSubmit(); return 1; })()`);
    await settle(400);
    const backFromEdit = await ev(`({
      project: !!document.getElementById('formProject'),
      people: Array.from(document.querySelectorAll('#formProject [data-client-people] .info-person-name')).map(n => n.textContent.trim())
    })`);
    check(backFromEdit.project && backFromEdit.people.indexOf('陈志强') >= 0,
      '编辑保存后回到项目表单、名单照旧：' + backFromEdit.people.join(' / '));

    /* 7. 保存项目：老 contact 字段不被抹掉（表单没有这些 input） */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.elements.name.value = '核心区防火墙替换';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.projects.find(x => x.id === 'p1');
      return p ? { contact: p.client.contact, phone: p.client.phone, email: p.client.email } : null;
    })()`);
    check(!!saved, '项目保存成功');
    check(saved && saved.contact === '' && saved.phone === '', '没有老联系人时不会被塞一份假的');

    const legacySaved = await ev(`(async () => {
      openProjectModal('pLegacy');
      await new Promise(r => setTimeout(r, 200));
      const f = document.getElementById('formProject');
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 300));
      const p = DATA.projects.find(x => x.id === 'pLegacy');
      return p ? { contact: p.client.contact, phone: p.client.phone, email: p.client.email } : null;
    })()`);
    check(legacySaved && legacySaved.contact === '老王' && legacySaved.phone === '020-8888 1234',
      '老档案保存后联系人字段原样保留：' + JSON.stringify(legacySaved));

    /* 8. 邮箱规范化（人员档案仍要） */
    const norm = await ev(`(() => ({
      multi: normalizeEmailText('a@x.com、b@x.com'),
      mixed: normalizeEmailText('a@x.com, b@x.com; c@x.com'),
      dup: normalizeEmailText('a@x.com、a@x.com, b@x.com'),
      empty: normalizeEmailText('')
    }))()`);
    check(norm.multi === 'a@x.com、b@x.com', '多个邮箱用「、」分隔');
    check(norm.mixed === 'a@x.com、b@x.com、c@x.com', '逗号/分号等分隔符统一成「、」');
    check(norm.dup === 'a@x.com、b@x.com', '重复邮箱去重');
    check(norm.empty === '', '空值保持空串');

    /* 9. 刷新后仍指向该客户，名单照旧 */
    await ev(`location.reload()`);
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '刷新后页面 boot 完成', 60000);
    const persisted = await ev(`(() => {
      const p = DATA.projects.find(x => x.id === 'p1');
      const person = DATA.people.find(x => x.name === '新增联系人');
      return { hasProject: !!p, hasPerson: !!person, personType: person ? person.type : '',
        company: person ? person.company : '', people: peopleOfClient('广州农商银行').map(g => g.name) };
    })()`);
    check(persisted.hasProject && persisted.hasPerson && persisted.personType === 'customer',
      '刷新后项目与新增客户人员都还在');
    check(persisted.company === '广州农商银行' && persisted.people.indexOf('新增联系人') >= 0,
      '刷新后仍挂在该客户下：' + persisted.people.join(' / '));

    console.log('\n客户人员直显回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++; console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
