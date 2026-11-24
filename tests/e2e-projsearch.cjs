/* 弹窗里项目 / 人员选择器的「输入即筛」回归。
 * 曾经的 bug：.combo-opt 写了 display:flex，优先级压过浏览器默认的 [hidden]{display:none}，
 * 于是 opt.hidden = true 只改了属性、没真藏起来，输入关键词后列表一条不少。
 * 这里不看 hidden 属性，直接看 computed display，才算验到真效果。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8816, CDP = 9351;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projsearch-'));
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

    /* 造一批项目：名字里埋「广发」「农商」，方便验证命中与不命中 */
    await ev(`(() => {
      const mk = (id, name, code, company) => ({
        id, name, code, status: 'active', color: '#3b63e8', manager: '', managerPhone: '',
        client: { company, contact: '', phone: '', email: '', address: '' },
        startDate: '2026-01-01', dueDate: '2026-12-31', note: ''
      });
      DATA.projects = [
        mk('p1', '广发银行防火墙割接', 'GF-001', '广发银行股份有限公司'),
        mk('p2', '广州农商行维保项目', 'NS-002', '广州农村商业银行'),
        mk('p3', '松山湖材料实验室网络建设', 'SS-003', '松山湖材料实验室'),
        mk('p4', '广东移动客户响应中心', 'YD-004', '中国移动广东公司')
      ];
      DATA.people = [
        { id: 'u1', name: '刘洋', code: 'LY', department: '交付部', role: '工程师', type: 'staff', status: 'active' },
        { id: 'u2', name: '孙浩', code: 'SH', department: '交付部', role: '工程师', type: 'staff', status: 'active' },
        { id: 'u3', name: '陈工', code: 'CG', department: '客户', role: '甲方接口人', type: 'customer', status: 'active' }
      ];
      state.view = 'calendar';
      render();
      openPlanModal(null, todayKey(), '', '', 'work');
    })()`);

    const menuState = () => ev(`(() => {
      const box = document.querySelector('[data-proj-picker]');
      const menu = box && box.querySelector('[data-proj-menu]');
      if (!menu) return null;
      const opts = Array.from(menu.querySelectorAll('[data-proj-pick]'));
      const shown = opts.filter(o => getComputedStyle(o).display !== 'none' && o.offsetParent !== null);
      const empty = menu.querySelector('[data-proj-empty]');
      return {
        total: opts.length,
        shown: shown.length,
        names: shown.map(o => (o.querySelector('.grow') || {}).textContent || ''),
        menuHidden: menu.hidden,
        menuDisplay: getComputedStyle(menu).display,
        emptyHidden: empty ? empty.hidden : null,
        emptyDisplay: empty ? getComputedStyle(empty).display : '',
        search: (box.querySelector('[data-proj-search]') || {}).value
      };
    })()`);

    /* 打开菜单 + 输入关键词 */
    const typeSearch = kw => ev(`(() => {
      const box = document.querySelector('[data-proj-picker]');
      const inp = box.querySelector('[data-proj-search]');
      inp.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      inp.value = ${JSON.stringify(kw)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);

    await typeSearch('');
    const a0 = await menuState();
    check(!!a0 && a0.menuHidden === false && a0.menuDisplay !== 'none', '点搜索框会展开候选列表');
    check(a0 && a0.total === 4 && a0.shown === 4, '未输入时 4 个项目全部可见（' + (a0 && a0.shown) + '/' + (a0 && a0.total) + '）');

    await typeSearch('广发');
    const a1 = await menuState();
    check(a1 && a1.shown === 1, '输入「广发」只剩 1 条可见（实际 ' + (a1 && a1.shown) + '）');
    check(a1 && /广发银行防火墙割接/.test(a1.names.join('|')), '命中的正是「广发银行防火墙割接」：' + (a1 && a1.names.join('|')));
    const a1hidden = await ev(`(() => {
      const opts = Array.from(document.querySelectorAll('[data-proj-pick]'));
      const hiddenOne = opts.find(o => o.hidden);
      return hiddenOne ? getComputedStyle(hiddenOne).display : '';
    })()`);
    check(a1hidden === 'none', '被过滤掉的选项 computed display 为 none（' + a1hidden + '）');

    await typeSearch('农商');
    const a2 = await menuState();
    check(a2 && a2.shown === 1 && /农商行/.test(a2.names.join('|')), '按客户名「农商」也能搜到：' + (a2 && a2.names.join('|')));

    await typeSearch('NS-002');
    const a3 = await menuState();
    check(a3 && a3.shown === 1 && /农商行/.test(a3.names.join('|')), '按项目编号能搜到');

    await typeSearch('不存在的项目');
    const a4 = await menuState();
    check(a4 && a4.shown === 0, '无匹配时 0 条可见（实际 ' + (a4 && a4.shown) + '）');
    check(a4 && a4.emptyHidden === false && a4.emptyDisplay !== 'none', '无匹配时显示「没有匹配的项目档案」');

    /* 清空要能全部恢复 */
    await typeSearch('');
    const a5 = await menuState();
    check(a5 && a5.shown === 4, '清空关键词后 4 条恢复可见');
    check(a5 && a5.emptyHidden === true, '清空关键词后「没有匹配」提示收起');

    /* 点一条结果：隐藏字段与已选说明都要跟着变 */
    await typeSearch('广发');
    const a6 = await ev(`(() => {
      const box = document.querySelector('[data-proj-picker]');
      const opt = Array.from(box.querySelectorAll('[data-proj-pick]')).find(o => !o.hidden);
      opt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return {
        value: box.querySelector('[data-proj-value]').value,
        search: box.querySelector('[data-proj-search]').value,
        picked: (box.querySelector('[data-proj-picked]') || {}).textContent || '',
        menuHidden: box.querySelector('[data-proj-menu]').hidden
      };
    })()`);
    check(a6 && a6.value === 'p1', '点结果写回隐藏值 projectId=p1');
    check(a6 && /广发银行防火墙割接/.test(a6.search) && /广发银行防火墙割接/.test(a6.picked),
      '点结果后搜索框与已选说明同步为项目名');
    check(a6 && a6.menuHidden === true, '选中后候选列表收起');

    /* 候选列表按「最近有活动」排：项目一多，打开就该看到手上在推的 */
    const ord = await ev(`(() => {
      closeModal();
      const day = n => toKey(addDays(new Date(), n));
      DATA.plans = [
        { id: 'pl1', projectId: 'p3', date: day(0), period: 'am', title: '今天在推的活',
          status: 'todo', createdAt: Date.now(), staffIds: [], kinds: [], kind: 'work' },
        { id: 'pl2', projectId: 'p1', date: day(-5), period: 'am', title: '五天前的活',
          status: 'done', createdAt: Date.now() - 5 * 86400000, staffIds: [], kinds: [], kind: 'work' }
      ];
      DATA.logs = [];
      DATA.assets = [];
      DATA.accounts = [];
      DATA.events = [];   /* 种子 demo 事件会指向项目，先清干净再验排序 */
      return {
        order: projectPickerOrder('').map(p => p.id).slice(0, 2),
        acts: projectPickerOrder('').map(p => (projectActivityMap().get(p.id) || 0) > 0)
      };
    })()`);
    check(ord && ord.order[0] === 'p3' && ord.order[1] === 'p1',
      '默认顺序按最近活动倒序：今天有安排的 p3 在五天前的 p1 之前（' + (ord && ord.order.join(',')) + '）');
    check(ord && ord.acts.filter(Boolean).length === 2, '只有真动过的两个项目带活动时间');

    const menu = await ev(`(() => {
      openPlanModal(null, todayKey(), '', '', 'work');
      const box = document.querySelector('[data-proj-picker]');
      box.querySelector('[data-proj-search]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const opts = Array.from(box.querySelectorAll('[data-proj-pick]'));
      return {
        picked: box.querySelector('[data-proj-value]').value,
        search: box.querySelector('[data-proj-search]').value,
        pickedText: (box.querySelector('[data-proj-picked]') || {}).textContent || '',
        first: opts[0] ? opts[0].dataset.projPick : '',
        firstAct: opts[0] ? opts[0].dataset.act : '',
        firstActText: (opts[0] && opts[0].querySelector('.proj-act') || {}).textContent || '',
        acts: opts.map(o => (o.querySelector('.proj-act') || {}).textContent || ''),
        lastAct: (opts[opts.length - 1].querySelector('.proj-act') || {}).textContent || ''
      };
    })()`);
    check(menu && menu.picked === '' && menu.search === '',
      '新建安排不预选任何项目，搜索框留空');
    check(menu && /还没选项目/.test(menu.pickedText), '未选时给出「还没选项目」的提示：' + (menu && menu.pickedText));
    check(menu && menu.first === 'p3',
      '候选第一位仍是最近活动的 p3（' + (menu && menu.first) + '）');
    check(menu && Number(menu.firstAct) > 0 && /小时前|分钟前|刚刚|昨天|天前/.test(menu.firstActText),
      '首行标出最近活动时间：' + (menu && menu.firstActText));
    check(menu && menu.lastAct === '暂无活动', '没有活动的项目显示「暂无活动」');

    /* 留空不许保存：项目归属必须是人明确选的，不能靠默认值蒙混 */
    const guard = await ev(`(() => {
      const f = document.getElementById('formPlan');
      f.querySelector('[name="title"]').value = '没选项目的安排';
      const btn = f.querySelector('button[type="submit"]');
      if (btn) btn.click(); else f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return { toast: (document.getElementById('toast') || {}).textContent || '',
        stillOpen: !!document.getElementById('formPlan') };
    })()`);
    check(/请从项目档案中选择/.test(guard.toast) && guard.stillOpen,
      '项目留空时保存被拦下并提示选择项目：' + (guard && guard.toast));

    /* 问题 / 待办弹窗：改顶部的关联项目，下面 Markdown 编辑器的「截图存到项目」跟着联动 */
    const link = await ev(`(() => {
      closeModal();
      openLogModal(null, todayKey(), 'issue', 'p1');
      const sel = document.querySelector('#formLogEdit select[name="projectId"]');
      const md = document.querySelector('#formLogEdit [data-md-proj]');
      const before = md ? md.value : 'x';
      sel.value = 'p2';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return { before: before, after: md ? md.value : '' };
    })()`);
    check(link && link.before === 'p1', '问题弹窗记录本身的项目是 p1（' + (link && link.before) + '）');
    check(link && link.after === 'p2', '改关联项目后，截图存到项目联动到 p2（' + (link && link.after) + '）');

    const pin = await ev(`(() => {
      closeModal();
      openPlanModal(null, todayKey(), 'p4', '', 'work');
      const box = document.querySelector('[data-proj-picker]');
      box.querySelector('[data-proj-search]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const opts = Array.from(box.querySelectorAll('[data-proj-pick]'));
      return { first: opts[0].dataset.projPick,
        firstText: (opts[0].querySelector('.grow') || {}).textContent || '' };
    })()`);
    check(pin && pin.first === 'p4', '已选项目即使没有活动也置顶（第一项 ' + (pin && pin.first) + '）');
    check(pin && /广东移动/.test(pin.firstText), '置顶的确实是当前选中的项目');

    /* 另一套「关联项目」下拉（设备 / 账号 / 工单弹窗里那种原生 select）走 projectOptions。
       它和上面的搜索浮层刻意不同：原生下拉不重排候选（已选值本来就显示在框里，
       顶到第一位会让人误以为是「默认项目」），只把已选项标成 selected。
       依据见 e2e-project-preselect：编辑已有记录时候选仍按活动排序。 */
    const optOrd = await ev(`(() => {
      closeModal();
      const parse = sel => {
        const d = document.createElement('div');
        d.innerHTML = '<select>' + projectOptions(sel, false) + '</select>';
        const opts = Array.from(d.querySelector('select').options);
        return { order: opts.map(o => o.value), selected: (opts.find(o => o.selected) || {}).value || '' };
      };
      return { withSel: parse('p4'), noSel: parse('') };
    })()`);
    check(optOrd && optOrd.withSel.order.join(',') === 'p3,p1,p4,p2',
      '带列头的关联项目下拉：候选按活动排序，不把已选项顶到最前（' + (optOrd && optOrd.withSel.order.join(',')) + '）');
    check(optOrd && optOrd.withSel.selected === 'p4', '已选项目仍标记为选中（' + (optOrd && optOrd.withSel.selected) + '）');
    check(optOrd && optOrd.noSel.order[0] === 'p3' && optOrd.noSel.order[1] === 'p1',
      '没有已选时同样按最近活动倒序（' + (optOrd && optOrd.noSel.order.join(',')) + '）');

    /* 人员选择器同样是 combo-opt，同一处样式修复要一起生效 */
    await ev(`(() => {
      closeModal();
      openPlanModal(null, todayKey(), 'p1', '', 'work');
      const picker = document.querySelector('[data-person-picker]');
      const inp = picker.querySelector('[data-person-search]');
      inp.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      inp.value = '刘洋';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const b1 = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('[data-person-row]'));
      const shown = rows.filter(r => getComputedStyle(r).display !== 'none');
      return { total: rows.length, shown: shown.length,
        name: shown.map(r => (r.querySelector('.grow') || {}).textContent || '').join('|') };
    })()`);
    check(b1 && b1.shown === 1 && /刘洋/.test(b1.name),
      '人员选择器输入「刘洋」只留 1 条（' + (b1 && b1.shown) + '/' + (b1 && b1.total) + '）');

  } catch (e) {
    fail++;
    console.log('FAIL  异常：' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n项目 / 人员选择器搜索回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exit(fail ? 1 : 0);
  }
})();
