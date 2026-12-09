/* 项目表单 · 客户名称下拉回归：
 * 下拉列出平台里所有已有客户（含项目数、按项目数排序）、输入即筛、点选填入、
 * 键盘可选、新客户名可直接输入、编辑时标出「当前」，以及保存后落到项目档案上。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8954, CDP = 8955;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-clientcombo-'));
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
    const settle = (ms = 500) => ev(`new Promise(r => setTimeout(r, ${ms}))`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 三个客户：广州农商银行 3 个项目、莲湾中心医院 2 个、松山湖 1 个（未填写客户的项目不进列表） */
    await ev(`(() => {
      const mk = (id, name, code, company) => ({
        id, name, code, status: 'active', color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company, contact: '', phone: '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '', note: ''
      });
      DATA.projects = [
        mk('p1', '核心区防火墙替换', 'GZ-01', '广州农商银行'),
        mk('p2', '数据迁移二期', 'GZ-02', '广州农商银行'),
        mk('p3', '远程接入改造', 'GZ-03', '广州农商银行'),
        mk('p4', '安全设备采购', 'LW-01', '莲湾中心医院'),
        mk('p5', 'PACS 区加固', 'LW-02', '莲湾中心医院'),
        mk('p6', '网络建设', 'SH-01', '松山湖材料实验室'),
        mk('p7', '临时排查', '', '')
      ];
      /* 这里只测项目表单的客户列表：把人员档案上的客户名清空，让客户只来自项目。
         人员档案的客户名也会并入同一个下拉（见 e2e-person-client）。 */
      DATA.people.forEach(p => { p.company = ''; });
      state.view = 'projects'; state.projectView = 'table'; render();
      return 1;
    })()`);

    const t0 = await ev(`(() => { openProjectModal(); return 1; })()`);
    await settle();
    const t1 = await ev(`(() => {
      const combo = document.querySelector('#formProject [data-client-combo]');
      const input = combo && combo.querySelector('[data-client-input]');
      return { combo: !!combo, name: input && input.name, tag: input && input.tagName,
        type: input && input.type, auto: input && input.autocomplete,
        toggle: !!combo.querySelector('[data-client-toggle]'),
        panelHidden: combo.querySelector('[data-client-panel]').hidden,
        hint: Array.from(document.querySelectorAll('#formProject .field-hint')).map(h => h.textContent).join(' | ') };
    })()`);
    check(t1.combo && t1.name === 'company', '客户名称仍是表单里的 company 字段（保存逻辑不用改）');
    check(t1.type === 'text' && t1.auto === 'off', '是可自由输入的文本框，不会被浏览器自动填充挡住');
    check(t1.toggle && t1.panelHidden, '右侧有下拉箭头，默认不展开');
    check(/列出平台上所有已有客户/.test(t1.hint), '字段说明写清了下拉用途：' + t1.hint.trim().slice(0, 40));

    /* 点箭头：列出全部已有客户，按项目数排序，未填写客户的项目不出现 */
    await ev(`document.querySelector('#formProject [data-client-toggle]').click()`);
    await settle(250);
    const t2 = await ev(`(() => {
      const panel = document.querySelector('#formProject [data-client-panel]');
      const opts = Array.from(panel.querySelectorAll('.client-opt'));
      const r = panel.getBoundingClientRect(), i = document.querySelector('[data-client-input]').getBoundingClientRect();
      return { hidden: panel.hidden, names: opts.map(o => o.dataset.clientName),
        counts: opts.map(o => (o.querySelector('em') || {}).textContent),
        tip: (panel.querySelector('.client-combo-tip') || {}).textContent || '',
        fixed: getComputedStyle(panel).position,
        /* 贴着输入框：在下方（top≈输入框底+4）或翻到上方（bottom≈输入框顶-4）都算对 */
        flush: Math.abs(r.top - (i.bottom + 4)) <= 2 || Math.abs(r.bottom - (i.top - 4)) <= 2,
        inView: r.top >= 0 && r.bottom <= innerHeight + 1 };
    })()`);
    check(!t2.hidden && t2.names.join(',') === '广州农商银行,莲湾中心医院,松山湖材料实验室',
      '下拉列出全部已有客户，按项目数倒序：' + t2.names.join(','));
    check(t2.counts.join('/') === '3 个项目/2 个项目/1 个项目', '每个客户带着项目数：' + t2.counts.join('/'));
    check(/共 3 个/.test(t2.tip), '面板顶部说明客户总数：' + t2.tip.trim());
    check(t2.fixed === 'fixed' && t2.flush && t2.inView, '面板用 fixed 贴着输入框，下面放不下就翻到上面且完整可见');

    /* 输入即筛 */
    await ev(`(() => { const i = document.querySelector('[data-client-input]'); i.value = '莲湾';
      i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await settle(250);
    const t3 = await ev(`Array.from(document.querySelectorAll('[data-client-panel] .client-opt')).map(o => o.dataset.clientName)`);
    check(t3.join(',') === '莲湾中心医院', '输入关键词只留匹配的客户：' + t3.join(','));

    /* 点选填入并收起 */
    await ev(`(() => { const o = document.querySelector('[data-client-panel] .client-opt');
      o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
    await settle(250);
    const t4 = await ev(`({ value: document.querySelector('[data-client-input]').value,
      hidden: document.querySelector('[data-client-panel]').hidden,
      focused: document.activeElement === document.querySelector('[data-client-input]') })`);
    check(t4.value === '莲湾中心医院', '点一下客户名填入输入框：' + t4.value);
    check(t4.hidden && t4.focused, '选完收起下拉，焦点回到输入框便于继续改/Submit');

    /* 直接输入新客户名：不匹配时给出说明，输入值不被改 */
    await ev(`(() => { const i = document.querySelector('[data-client-input]'); i.value = '全新的客户有限公司';
      i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await settle(250);
    const t5 = await ev(`({ empty: (document.querySelector('[data-client-panel] .client-combo-empty') || {}).textContent || '',
      value: document.querySelector('[data-client-input]').value,
      opts: document.querySelectorAll('[data-client-panel] .client-opt').length })`);
    check(t5.opts === 0 && /没有匹配的已有客户/.test(t5.empty), '新客户名没有匹配项时说明「保存时新建」：' + t5.empty.trim().slice(0, 30));
    check(t5.value === '全新的客户有限公司', '输入的新客户名保持原样，不会被强行套成已有客户');

    /* 键盘：Esc 收起；再按 ↓ 打开并选中第一项，Enter 填入 */
    await ev(`(() => { const i = document.querySelector('[data-client-input]');
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()`);
    await settle(200);
    check(await ev(`document.querySelector('[data-client-panel]').hidden`), 'Esc 收起下拉');
    await ev(`(() => { const i = document.querySelector('[data-client-input]');
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await settle(250);
    const t6 = await ev(`({ value: document.querySelector('[data-client-input]').value,
      active: Array.from(document.querySelectorAll('[data-client-panel] .client-opt')).map(o => o.classList.contains('is-active')),
      hidden: document.querySelector('[data-client-panel]').hidden })`);
    check(t6.value === '莲湾中心医院', '↓ ↓ Enter 选到第二项：' + t6.value);
    check(t6.hidden && t6.active.filter(Boolean).length === 0, '键盘选完也收起');

    /* 没用 ↑↓ 时回车不抢输入：新客户名不会被截成部分匹配的已有客户 */
    await ev(`(() => { const i = document.querySelector('[data-client-input]');
      i.value = '广州农商银行天河支行';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await settle(250);
    const t6b = await ev(`({ value: document.querySelector('[data-client-input]').value,
      hidden: document.querySelector('[data-client-panel]').hidden })`);
    check(t6b.value === '广州农商银行天河支行', '只打字不回车的部分匹配不会被自动替换：' + t6b.value);
    check(t6b.hidden, '回车把下拉收起，输入内容原样保留');

    /* 保存：客户名称真的落到项目档案 */
    await ev(`(() => { const i = document.querySelector('[data-client-input]');
      i.value = '莲湾'; i.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-client-panel] .client-opt')
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
    await settle(250);
    const saved = await ev(`(() => {
      const f = document.getElementById('formProject');
      f.querySelector('[name="code"]').value = 'NEW-9090';
      f.querySelector('[name="name"]').value = '下拉选客户测试项目';
      const sel = f.querySelector('[name="managerId"]');
      const opt = Array.from(sel.options).find(o => o.value);
      if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      f.requestSubmit();
      const p = DATA.projects.find(x => x.code === 'NEW-9090');
      return { saved: !!p, company: p && p.client.company, error: (document.querySelector('.toast') || {}).textContent || '' };
    })()`);
    await settle(300);
    check(saved.saved && saved.company === '莲湾中心医院', '保存后项目档案上的客户名称就是刚选的那个' + (saved.saved ? '：' + saved.company : '（未保存：' + saved.error + '）'));

    /* 编辑已有项目：预填并标出「当前」 */
    await ev(`(() => { openProjectModal('p1'); return 1; })()`);
    await settle();
    const t7 = await ev(`(() => {
      const i = document.querySelector('[data-client-input]');
      document.querySelector('[data-client-toggle]').click();
      return new Promise(r => setTimeout(() => {
        const opts = Array.from(document.querySelectorAll('[data-client-panel] .client-opt'));
        r({ value: i.value, total: opts.length,
          cur: opts.filter(o => o.classList.contains('is-cur')).map(o => o.dataset.clientName),
          now: opts.map(o => (o.querySelector('i') || {}).textContent || '') });
      }, 200));
    })()`);
    check(t7.value === '广州农商银行', '编辑时输入框预填原客户名：' + t7.value);
    check(t7.total === 3, '点箭头列出全部客户（没有被输入框里的值过滤掉）');
    check(t7.cur.join(',') === '广州农商银行', '下拉里把当前客户标出来：' + t7.cur.join(','));
    check(t7.now.filter(Boolean).join(',') === '当前', '当前客户带「当前」标记');

    /* 客户一多，面板自己滚列表：不该把面板滚没了 */
    const t8 = await ev(`(() => new Promise(r => {
      for (let i = 1; i <= 12; i++) {
        DATA.projects.push({ id: 'x' + i, name: '批量客户项目 ' + i, code: 'X-' + i, status: 'active',
          color: '#3b63e8', manager: '梁景辉', managerPhone: '',
          client: { company: '批量客户公司 ' + String(i).padStart(2, '0'), contact: '', phone: '', email: '', address: '' },
          startDate: '', dueDate: '', note: '' });
      }
      const inp = document.querySelector('[data-client-input]');
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const panel = document.querySelector('[data-client-panel]');
      const scrollable = panel.scrollHeight > panel.clientHeight + 1;
      panel.scrollTop = 80;
      panel.dispatchEvent(new Event('scroll', { bubbles: false }));
      window.dispatchEvent(new Event('scroll'));
      setTimeout(() => r({ hidden: panel.hidden, scrollable, top: panel.scrollTop }), 200);
    }))()`);
    check(t8.scrollable, '客户多时面板内部滚动（' + t8.top + 'px）');
    check(!t8.hidden, '在面板里滚列表不会把下拉关掉');

    /* 点面板外面收起（弹窗内别处） */
    await ev(`document.querySelector('#formProject [name="code"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
    await settle(200);
    check(await ev(`document.querySelector('[data-client-panel]').hidden`), '点面板外收起');

    console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (err) {
    console.error('ERROR', err && err.message || err);
    cleanup();
    process.exit(1);
  }
})();
