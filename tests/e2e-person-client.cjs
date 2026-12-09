/* 人员档案 · 客户关联回归：
 * 1. 人员表单有「所属客户」下拉（同项目表单：可选已有客户 / 可输新客户），保存后落到人员档案；
 * 2. 人员档案表格多一列「所属客户」，可按客户筛选、点客户名只看该客户的人；
 * 3. 项目表单里选了客户，客户联系人下拉自动只列该客户名下的人；没选客户时列全部客户方人员；
 * 4. 从项目 / 客户卡新增客户人员时，客户名称自动带入；
 * 5. 客户卡上出现「客户人员 N」，点进去就是该客户的人员。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8958, CDP = 8959;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-personclient-'));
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
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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
    const settle = (ms = 400) => ev(`new Promise(r => setTimeout(r, ${ms}))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 种子：两个客户的项目 + 一个只在人员档案里出现的客户；客户方人员 3 位（其中 1 位还没挂客户）
       + 第三方 1 位（也挂客户）、我方人员 1 位（不挂客户，用来验证「没有所属客户」） */
    await ev(`(() => {
      const mkProj = (id, name, company) => ({
        id, name, code: 'C-' + id, status: 'active', color: '#3b63e8',
        manager: '梁景辉', managerPhone: '13800000000',
        client: { company, contact: '', phone: '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '', note: ''
      });
      DATA.projects = [mkProj('p1', '核心区防火墙替换', '广州农商银行'), mkProj('p2', '数据迁移二期', '广州农商银行'),
        mkProj('p3', 'PACS 区加固', '莲湾中心医院')];
      const mkP = (id, name, type, company) => ({
        id, name, code: '', type, company, department: '', role: type === 'customer' ? '客户联系人' : '实施工程师',
        phone: '138 0000 00' + id.slice(-1), email: '', status: 'active', note: ''
      });
      DATA.people = [mkP('u1', '梁景辉', 'internal', ''),
        mkP('c1', '张伟', 'customer', '广州农商银行'), mkP('c2', '陈静', 'customer', '广州农商银行'),
        mkP('c3', '李娜', 'customer', '莲湾中心医院'), mkP('c4', '王强', 'customer', ''),
        mkP('t1', '赵工', 'partner', '南岭电力')];
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personCompany = 'all'; state.personKeyword = '';
      render();
      return 1;
    })()`);
    await settle(200);

    /* 1. 人员档案表格：多「所属客户」一列 */
    const t0 = await ev(`(() => {
      const ths = Array.from(document.querySelectorAll('.people-table thead th')).map(t => t.textContent.trim());
      const rows = Array.from(document.querySelectorAll('.people-table tbody tr')).map(tr =>
        Array.from(tr.children).map(td => td.textContent.trim()));
      return { heads: ths, rows, count: document.querySelectorAll('.people-table tbody tr').length };
    })()`);
    check(t0.heads.length === 8 && t0.heads[2] === '所属客户', '人员表有「所属客户」列：' + t0.heads.join(' / '));
    check(t0.count === 6, '六个人都列出来：' + t0.count);
    check(t0.rows.some(r => r[2].indexOf('广州农商银行') >= 0), '客户方人员显示所属客户');
    const t0by = n => (t0.rows.find(r => r[0].indexOf(n) >= 0) || [])[2] || '';
    check(t0by('赵工') === '南岭电力', '第三方人员也有所属客户：' + t0by('赵工'));
    check(t0by('梁景辉') === '—', '我方人员没有所属客户，显示 —：' + t0by('梁景辉'));

    /* 2. 新增人员表单：默认我方人员时「所属客户」不出现，切到客户方才出现 */
    await ev(`openPersonModal()`);
    await settle(200);
    const t1 = await ev(`(() => {
      const f = document.getElementById('formPerson');
      const combo = f.querySelector('[data-client-combo]');
      const inp = combo && combo.querySelector('[data-client-input]');
      const field = f.querySelector('[data-person-company-field]');
      return { combo: !!combo, name: inp && inp.name, value: inp && inp.value,
        toggle: !!combo.querySelector('[data-client-toggle]'),
        type: f.elements.type.value,
        hidden: field.style.display === 'none',
        hint: Array.from(f.querySelectorAll('.field-hint')).map(h => h.textContent).join(' | ') };
    })()`);
    check(t1.combo && t1.name === 'company', '人员表单的客户名称也是 company 字段');
    check(t1.value === '', '新增人员默认不带客户');
    check(t1.toggle, '右侧有下拉箭头');
    check(t1.type === 'internal' && t1.hidden, '默认我方人员：所属客户字段不出现');
    check(/只有客户方 \/ 第三方人员有所属客户/.test(t1.hint), '字段说明写清了适用范围');
    /* 切成客户方：字段出现 */
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.type.value = 'customer'; f.elements.type.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await settle(150);
    check(!(await ev(`document.getElementById('formPerson').querySelector('[data-person-company-field]').style.display === 'none'`)),
      '切到客户方后出现所属客户');
    /* 切到第三方也是出现 */
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.type.value = 'partner'; f.elements.type.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await settle(150);
    check(!(await ev(`document.getElementById('formPerson').querySelector('[data-person-company-field]').style.display === 'none'`)),
      '切到第三方后也出现所属客户');
    /* 切回我方人员：字段收起来 */
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.type.value = 'internal'; f.elements.type.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await settle(150);
    check(await ev(`document.getElementById('formPerson').querySelector('[data-person-company-field]').style.display === 'none'`),
      '切回我方人员后所属客户收起');

    await ev(`document.querySelector('#formPerson [data-client-toggle]').click()`);
    await settle(250);
    const t2 = await ev(`(() => {
      const opts = Array.from(document.querySelectorAll('#formPerson [data-client-panel] .client-opt'));
      return { names: opts.map(o => o.dataset.clientName),
        counts: opts.map(o => (o.querySelector('em') || {}).textContent || ''),
        people: opts.map(o => (o.querySelector('.co-people') || {}).textContent || '') };
    })()`);
    check(t2.names.indexOf('广州农商银行') >= 0 && t2.names.indexOf('莲湾中心医院') >= 0,
      '列出项目里的客户：' + t2.names.join(','));
    check(t2.people.slice(0, 2).join('/') === '2 人/1 人',
      '每行标出该客户已有的人员数：' + t2.people.join('/'));

    /* 点选已有客户 */
    await ev(`(() => {
      const o = Array.from(document.querySelectorAll('#formPerson [data-client-panel] .client-opt'))
        .find(x => x.dataset.clientName === '莲湾中心医院');
      o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    })()`);
    await settle(200);
    check(await ev(`document.querySelector('#formPerson [data-client-input]').value`) === '莲湾中心医院',
      '点一下就把客户名填进输入框');

    /* 直接输入新客户名也能保存 */
    await ev(`(() => {
      const f = document.getElementById('formPerson');
      f.querySelector('[data-client-input]').value = '新客户科技有限公司';
      f.elements.name.value = '测试客户联系人';
      f.elements.type.value = 'customer';
      f.requestSubmit();
      return 1;
    })()`);
    await settle(400);
    const t3 = await ev(`(() => {
      const p = DATA.people.find(x => x.name === '测试客户联系人');
      return { saved: !!p, company: p && p.company,
        viewRows: Array.from(document.querySelectorAll('.people-table tbody tr')).map(tr => tr.children[2].textContent.trim()) };
    })()`);
    check(t3.saved && t3.company === '新客户科技有限公司', '保存后人员档案上记下了客户名称：' + t3.company);
    check(t3.viewRows.some(x => x.indexOf('新客户科技有限公司') >= 0), '列表里能看到新客户的名称');

    /* 3. 按客户筛选 */
    await ev(`(() => { const s = document.querySelector('[data-person-filter="company"]'); s.value = '广州农商银行';
      s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle(300);
    const t4 = await ev(`(() => ({
      n: document.querySelectorAll('.people-table tbody tr').length,
      names: Array.from(document.querySelectorAll('.people-table tbody tr')).map(tr => tr.querySelector('td b').textContent.trim()),
      chip: (document.querySelector('.filter-bar .chip') || {}).textContent || ''
    }))()`);
    check(t4.n === 2 && t4.names.join(',') === '陈静,张伟', '按客户筛出该客户的人：' + t4.names.join(','));
    check(/广州农商银行/.test(t4.chip), '筛选条上有可取消的客户标签：' + t4.chip);

    /* 4. 客户卡：出现「客户人员 N」，点进去是该客户的人 */
    await ev(`(() => { state.view = 'projects'; state.projectDim = 'client'; state.projectClient = null;
      state.personCompany = 'all'; render(); return 1; })()`);
    await settle(300);
    const t5 = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.client-card')).find(c => /广州农商银行/.test(c.textContent));
      const b = card && card.querySelector('[data-action="project-client-people"]');
      const add = card && card.querySelector('[data-action="project-client-person-new"]');
      return { has: !!card, label: b ? b.textContent.trim() : '', add: !!add };
    })()`);
    check(t5.has, '按客户视图有广州农商银行的卡');
    check(/客户人员 2/.test(t5.label), '卡上有「客户人员 N」：' + t5.label);
    check(t5.add, '卡上有「新增客户人员」按钮');

    await ev(`document.querySelector('.client-card [data-action="project-client-people"]').click()`);
    await settle(300);
    const t6 = await ev(`(() => ({
      view: state.view, company: state.personCompany, type: state.personType,
      n: document.querySelectorAll('.people-table tbody tr').length,
      names: Array.from(document.querySelectorAll('.people-table tbody tr')).map(tr => tr.querySelector('td b').textContent.trim())
    }))()`);
    check(t6.view === 'people' && t6.company === '广州农商银行' && t6.type === 'customer',
      '点进去直接按客户 + 客户方筛好');
    check(t6.n === 2 && t6.names.join(',') === '陈静,张伟', '只列该客户的人：' + t6.names.join(','));

    /* 5. 从客户卡新增：客户名称与类型自动带入 */
    await ev(`(() => { state.view = 'projects'; state.projectDim = 'client'; render(); return 1; })()`);
    await settle(300);
    await ev(`document.querySelector('.client-card [data-action="project-client-person-new"]').click()`);
    await settle(300);
    const t7 = await ev(`(() => {
      const f = document.getElementById('formPerson');
      return { open: !!f, company: f && f.querySelector('[data-client-input]').value,
        type: f && f.elements.type.value };
    })()`);
    check(t7.open && t7.company === '广州农商银行', '新增客户人员自动带出客户名称：' + t7.company);
    check(t7.type === 'customer', '类型默认客户方：' + t7.type);
    await ev(`(() => { const f = document.getElementById('formPerson');
      f.elements.name.value = '客户新联系人'; f.requestSubmit(); return 1; })()`);
    await settle(400);
    check(await ev(`(DATA.people.find(p => p.name === '客户新联系人') || {}).company`) === '广州农商银行',
      '保存后挂在该客户下');

    /* 6. 项目表单：选了客户，客户联系人只列该客户的人 */
    await ev(`openProjectModal('p1')`);
    await settle(400);
    const t8 = await ev(`(() => {
      const f = document.getElementById('formProject');
      const sel = f.querySelector('[data-contact-select]');
      return { opts: Array.from(sel.options).map(o => o.textContent.trim()),
        hint: (f.querySelector('[data-contact-hint]') || {}).textContent || '',
        company: f.querySelector('[data-client-input]').value };
    })()`);
    check(t8.company === '广州农商银行', '打开项目时带出客户名称');
    check(t8.opts.join('|').indexOf('张伟') >= 0 && t8.opts.join('|').indexOf('李娜') < 0,
      '客户联系人只列这个客户的人：' + t8.opts.join(' / '));
    check(/该客户名下有 \d+ 位人员/.test(t8.hint), '字段说明标出该客户有几位人员：' + t8.hint);

    /* 换成另一个客户：联系人候选跟着变，之前选的人若不属于新客户会被清掉 */
    await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-client-input]');
      i.value = '莲湾中心医院';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await settle(250);
    const t9 = await ev(`(() => {
      const f = document.getElementById('formProject');
      const sel = f.querySelector('[data-contact-select]');
      return { opts: Array.from(sel.options).map(o => o.textContent.trim()), value: sel.value,
        hint: (f.querySelector('[data-contact-hint]') || {}).textContent || '' };
    })()`);
    check(t9.opts.join('|').indexOf('李娜') >= 0 && t9.opts.join('|').indexOf('张伟') < 0,
      '换客户后只列新客户的人：' + t9.opts.join(' / '));
    check(/该客户名下有 1 位人员/.test(t9.hint), '说明随客户更新：' + t9.hint);

    /* 客户名清空：回到全部客户方人员 */
    await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-client-input]');
      i.value = '';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return 1;
    })()`);
    await settle(250);
    const t10 = await ev(`(() => {
      const f = document.getElementById('formProject');
      return { list: Array.from(f.querySelector('[data-contact-select]').options).map(o => o.textContent.trim()).join('|'),
        hint: (f.querySelector('[data-contact-hint]') || {}).textContent || '' };
    })()`);
    check(t10.list.indexOf('张伟') >= 0 && t10.list.indexOf('李娜') >= 0 && t10.list.indexOf('王强') >= 0,
      '客户为空时列出全部客户方人员');
    check(/还没填客户名称/.test(t10.hint), '提示改回「还没填客户名称」：' + t10.hint);

    /* 7. 导出 / 复制：多一列「所属客户」 */
    const t11 = await ev(`(() => {
      const d = peopleTableData();
      return { head: d.heads[3], idx: d.heads.indexOf('所属客户'),
        sample: d.lines.find(l => l[0] === '张伟') };
    })()`);
    check(t11.idx === 3 && t11.sample && t11.sample[3] === '广州农商银行', '导出与复制带「所属客户」列');

    /* 8. 导航回人员档案：客户筛选自动清掉，不会只剩几个人 */
    await ev(`(() => { state.personCompany = '广州农商银行'; state.view = 'projects'; render();
      document.querySelector('.nav-item[data-view="people"]').click(); return 1; })()`);
    await settle(300);
    check(await ev(`state.personCompany`) === 'all', '从导航进人员档案时清掉客户筛选');

    console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (err) {
    console.error('ERROR', err && err.message || err);
    cleanup();
    process.exit(1);
  }
})();
