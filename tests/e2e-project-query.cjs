/* 项目档案搜索的字段限定语法：经理: / 客户: / 编号: / 状态: / 参与: / 电话: / 名称:
 * 识别后从搜索框摘掉、变成可单独取消的筛选条；普通词仍走全文模糊（含拼音）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8933, CDP = 9433;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projQuery-'));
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

    await ev(`(() => {
      const mk = (id, name, code, status, company, managerId, phone, end, doc) => ({
        id, name, code, status, color: '#3b63e8', manager: '', managerId, managerPhone: phone,
        client: { company, contact: '', phone: '', email: '', address: '' },
        serviceStart: '2026-01-01', serviceEnd: end, docPath: doc || '',
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'project';
      state.projectKeyword = ''; state.projectStatus = 'all';
      state.projectClient = null; state.projectManager = null;
      state.projectAdv = {}; state.projectQuerySet = {}; state.projectNext = false;
      DATA.projects = [
        mk('p1', '莲湾中心医院安全设备采购', 'LW-001', 'active', '莲湾中心医院', 'pe1', '13800000000', '', 'D:\\星海项目'),
        mk('p2', '广州农商银行迁移项目', 'NS-002', 'done', '广州农商银行', 'pe1', '13800000000', '2027-12-31', ''),
        mk('p3', '等保整改项目', 'ZM-003', 'done', '广州农商银行', 'pe2', '13900000000', '2025-12-31', ''),
        mk('p4', '南方电网防火墙', 'NF-004', 'paused', '南方电网', 'pe2', '13900000000', '', 'D:\\南方电网'),
        mk('p5', '广州农商存储扩容', 'SP-005', 'active', '广州 农商银行', 'pe1', '13800000000', '', '')
      ];
      DATA.people = [
        { id: 'pe1', name: '陈磊', phone: '13800000000', role: '项目经理' },
        { id: 'pe2', name: '周敏', phone: '13900000000', role: '项目经理' },
        { id: 'pe5', name: '李四', phone: '13700000000', role: '实施' }
      ];
      DATA.plans = [
        { id: 'pl1', projectId: 'p1', date: '2026-12-04', title: '设备上架', status: 'done',
          staffIds: ['pe5'], dispatchRv: 'yes', workRv: 'yes', confirmRv: 'yes', confirmedAt: Date.now(), createdAt: Date.now() - 86400000 }
      ];
      DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = [];
      render();
    })()`);
    await settle();

    /* 输入一个完整搜索串：和真人改搜索框一样走 input 事件 */
    const type = async q => {
      await ev(`(() => {
        const i = document.getElementById('projectSearch');
        i.value = ${JSON.stringify(String(q))};
        i.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await settle();
      return ev(`(() => ({
        box: document.getElementById('projectSearch').value,
        chips: Array.prototype.map.call(document.querySelectorAll('.filter-bar .chip-btn'), b => b.textContent.trim()),
        rows: Array.prototype.map.call(document.querySelectorAll('.project-table tbody .proj-open'), b => b.dataset.id)
      }))()`);
    };

    /* ---------- 1. placeholder 与语法说明 ---------- */
    const hint = await ev(`(() => ({
      ph: document.getElementById('projectSearch').placeholder,
      hint: document.querySelector('.hint-bar').textContent
    }))()`);
    check(/经理:张三/.test(hint.ph), '搜索框提示字段语法：' + hint.ph);
    check(/客户:"广州 农商"/.test(hint.hint) && /状态:维保中/.test(hint.hint),
      '页面底部给出完整语法说明（含带空格值的引号写法）');

    /* ---------- 2. 单字段：经理 / 编号 / 名称 / 电话 ---------- */
    let s = await type('经理:陈磊');
    check(s.rows.length === 3 && s.chips.join('/') === '经理：陈磊 ×' && s.box === '',
      '经理:陈磊 → 摘成筛选条、搜索框清空、留下 3 条：' + JSON.stringify(s));
    s = await type('编号:ZM');
    check(s.rows.join() === 'p3' && /编号：ZM/.test(s.chips.join('/')),
      '编号:ZM → 只留 p3：' + JSON.stringify(s));
    s = await type('名称:莲湾');
    check(s.rows.join() === 'p1' && /名称：莲湾/.test(s.chips.join('/')),
      '名称:莲湾 → 只留 p1：' + JSON.stringify(s));
    s = await type('电话:139');
    check(s.rows.join() === 'p3,p4' && /电话：139/.test(s.chips.join('/')),
      '电话:139 → 命中周敏的 2 条：' + JSON.stringify(s));

    /* ---------- 3. 多字段叠加 + 普通词混写 ---------- */
    s = await type('经理:陈 客户:农商');
    check(s.rows.length === 2 && s.chips.length === 2 && s.chips.some(x => /经理：陈/.test(x)) &&
      s.chips.some(x => /客户：农商/.test(x)),
      '经理与客户两个条件叠加成两条筛选条，命中 2 条：' + JSON.stringify(s));
    s = await type('经理:周敏 农商');
    check(s.rows.join() === 'p3' && s.chips.length === 1 && s.box === '农商',
      '字段限定 + 普通词混写：字段做筛选条，普通词留在搜索框：' + JSON.stringify(s));
    s = await type('客户:"广州 农商"');
    check(s.rows.join() === 'p5' && /客户：广州 农商/.test(s.chips.join('/')),
      '引号里的空格值能整段命中带空格的客户名：' + JSON.stringify(s));

    /* ---------- 4. 状态：存储值 + 维保期对外口径 ---------- */
    s = await type('状态:维保中');
    check(s.rows.join() === 'p2' && /状态：维保中/.test(s.chips.join('/')),
      '状态:维保中 按维保期派生命中：' + JSON.stringify(s));
    s = await type('状态:已停保');
    check(s.rows.join() === 'p3' && /状态：已停保/.test(s.chips.join('/')),
      '状态:已停保 命中已过维保期的项目：' + JSON.stringify(s));
    s = await type('状态:暂停');
    check(s.rows.join() === 'p4', '状态:暂停 命中 paused 项目：' + JSON.stringify(s));
    s = await type('状态:进行中');
    check(s.rows.join() === 'p1,p5', '状态:进行中 命中两个 active 项目：' + JSON.stringify(s));

    /* ---------- 5. 参与人 / 拼音 / 其它别名 ---------- */
    s = await type('参与:李四');
    check(s.rows.join() === 'p1' && /参与：李四/.test(s.chips.join('/')),
      '参与:李四 命中安排里挂了李四的项目：' + JSON.stringify(s));
    s = await type('项目经理:cl');
    check(s.rows.length === 3 && /经理：cl/.test(s.chips.join('/')),
      '项目经理:cl 用拼音首字母也能匹配陈磊：' + JSON.stringify(s));

    /* ---------- 6. 清空与单条取消 ---------- */
    await type('经理:陈磊 编号:LW');
    check(await ev(`document.querySelectorAll('.filter-bar .chip-btn').length`) === 2, '两个条件同时显示两条筛选条');
    s = await type('');
    check(s.rows.length === 5 && s.chips.length === 0,
      '搜索框清空后，语法写入的筛选条一并撤掉：' + JSON.stringify(s));
    await type('经理:陈磊 编号:LW');
    await ev(`document.querySelector('[data-action="project-adv-clear"]').click()`); await settle();
    const afterOne = await ev(`(() => ({
      chips: Array.prototype.map.call(document.querySelectorAll('.filter-bar .chip-btn'), b => b.textContent.trim()),
      rows: document.querySelectorAll('.project-table tbody .proj-open').length
    }))()`);
    check(afterOne.chips.length === 1 && /经理：陈磊/.test(afterOne.chips[0]) && afterOne.rows === 3,
      '点编号筛选条 × 只取消这一个，经理条件仍在：' + JSON.stringify(afterOne));

    /* ---------- 7. 三维度共用，详情页也生效 ---------- */
    for (const dim of ['client', 'manager']) {
      await ev(`(() => { state.projectDim = ${JSON.stringify(dim)}; render(); })()`); await settle();
      check(await ev(`document.querySelectorAll('.filter-bar .chip-btn').length`) === 1,
        dim + ' 维度下同一套筛选条仍显示');
    }
    await ev(`(() => { state.projectDim = 'project'; state.projectView = 'detail';
      state.selectedProjectId = null; render(); })()`); await settle();
    s = await type('状态:维保中');
    check(s.rows.length === 0 && await ev(`document.querySelectorAll('.proj-item').length`) === 1,
      '详情页的项目搜索也认字段语法，只列出维保中的 p2');

    console.log(`\n通过 ${pass} / ${pass + fail}，失败 ${fail}`);
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
