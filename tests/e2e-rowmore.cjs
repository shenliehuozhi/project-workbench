/* 行内「更多」菜单：问题 / 待办列表不用点开详情就能做那些次操作
 * 覆盖：按钮存在、菜单内容、定位不出屏、再点收起、点外面收起、Esc 收起、
 *       菜单项真的能触发动作（编辑原始记录打开表单）、待办菜单少掉「问题」专属项、
 *       产出型三动作（工单报告 / 外部支持单 / 沉淀知识）已从问题详情整体移除。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8919, CDP = 8936;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-rowmore-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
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

    /* ---------------- 1. 造一条问题、一条待办 ---------------- */
    const setup = await ev(`(() => {
      const now = Date.now();
      DATA.logs.length = 0;
      DATA.plans.length = 0;
      const proj = DATA.projects[0] ? DATA.projects[0].id : '';
      const mk = (id, kind, title, status) => ({
        id, projectId: proj, planId: null, planIds: [], assetId: null, date: todayKey(),
        kind, title, detail: '', nextAction: '', status, solution: '', ownerId: '', owner: '',
        reopenCount: 0, createdAt: now, updatedAt: now, resolvedAt: null,
        updates: [{ id: id + 'u', at: now, date: todayKey(), status, text: '已排查一轮', next: '', author: '', authorId: '' }]
      });
      DATA.logs.push(mk('rm_issue', 'issue', '广州期货交易所特征不高亮问题', 'doing'));
      DATA.logs.push(mk('rm_todo', 'todo', '整理割接回退脚本', 'open'));
      state.view = 'ops'; state.opsTab = 'list'; state.issueFilter = 'all';
      save(); render();
      return document.querySelectorAll('[data-action="row-more"]').length;
    })()`);
    check(setup === 1, '问题列表每行都有⋯按钮（造了 1 条问题）');

    /* ---------------- 2. 操作列瘦身：只留 跟进 / ✓ / ⋯ ---------------- */
    const acts = await ev(`(() => {
      const td = document.querySelector('.issue-table .issue-link[data-id="rm_issue"]').closest('tr').querySelector('td:last-child');
      return Array.from(td.querySelectorAll('[data-action]')).map(b => b.dataset.action);
    })()`);
    check(JSON.stringify(acts) === JSON.stringify(['open-issue', 'resolve-log', 'row-more']),
      '操作列只剩「跟进 / 关闭 / ⋯」，排期与编辑删除已收进菜单：' + JSON.stringify(acts));

    /* ---------------- 3. 点开菜单：内容与位置 ---------------- */
    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').click(); true`);
    await settle();
    const menu = await ev(`(() => {
      const m = document.querySelector('.row-more-menu');
      if (!m) return null;
      const r = m.getBoundingClientRect();
      return {
        labels: Array.from(m.querySelectorAll('.row-more-item')).map(b => b.querySelector('.row-more-text').firstChild.textContent.trim()),
        head: (m.querySelector('.row-more-head') || {}).textContent || '',
        inView: r.top >= 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        top: Math.round(r.top), height: Math.round(r.height), vh: innerHeight
      };
    })()`);
    check(!!menu, '点⋯后弹出菜单');
    check(menu && menu.labels.join('|') === '排到工作安排|沉淀为知识|转为外部支持单|编辑原始记录|删除',
      '问题菜单是「排期 / 沉淀知识 / 转支持单 / 编辑 / 删除」，两个产出型动作带上来源：' + (menu && menu.labels.join(' / ')));
    check(menu && /广州期货交易所特征不高亮问题/.test(menu.head), '菜单头写明是哪条记录：' + (menu && menu.head));
    check(menu && menu.inView, '菜单整体在视口内，不会被表格容器裁掉：top=' + (menu && menu.top) + ' h=' + (menu && menu.height));
    check(await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').classList.contains('is-open')`),
      '菜单打开时按钮自身高亮，能看出浮层从哪冒出来');

    /* ---------------- 4. 再点一次同按钮 → 收起 ---------------- */
    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').click(); true`);
    await settle();
    check(await ev(`!document.querySelector('.row-more-menu')`), '再点一次⋯收起菜单');

    /* ---------------- 5. 点外面 / Esc 收起 ---------------- */
    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').click(); true`);
    await settle();
    await ev(`document.querySelector('.page-title, h1, #pageTitle').click(); true`);
    await settle();
    check(await ev(`!document.querySelector('.row-more-menu')`), '点页面其他地方收起菜单');

    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').click(); true`);
    await settle();
    await ev(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    await settle();
    check(await ev(`!document.querySelector('.row-more-menu')`), 'Esc 收起菜单，且不会顺手关掉别的弹窗');

    /* ---------------- 6. 菜单项真的能干活：编辑原始记录 ---------------- */
    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_issue"]').click(); true`);
    await settle();
    await ev(`(() => {
      const b = Array.from(document.querySelectorAll('.row-more-menu .row-more-item'))
        .find(x => /编辑原始记录/.test(x.textContent));
      b.click(); return true;
    })()`);
    await settle();
    const after = await ev(`(() => {
      const layer = document.getElementById('modalLayer');
      const m = document.getElementById('modal');
      return { menuGone: !document.querySelector('.row-more-menu'),
        modalOpen: !layer.hidden, txt: (m ? m.textContent : '').slice(0, 160) };
    })()`);
    check(after.menuGone, '点菜单项后菜单立刻收起');
    check(after.modalOpen && /编辑/.test(after.txt), '「编辑原始记录」真的打开了编辑表单：' + after.txt.replace(/\s+/g, ' ').slice(0, 50));
    await ev(`closeModal(); render(); true`);
    await settle();

    /* ---------------- 7. 待办列表：同一套⋯，但没有问题专属项 ---------------- */
    await ev(`(() => { state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; state.todoView = 'list'; render(); return true; })()`);
    await settle();
    const todoHas = await ev(`!!document.querySelector('[data-action="row-more"][data-id="rm_todo"]')`);
    check(todoHas, '待办列表每行也有⋯');
    const todoActs = await ev(`(() => {
      const td = document.querySelector('.issue-link[data-id="rm_todo"]').closest('tr').querySelector('td:last-child');
      return Array.from(td.querySelectorAll('[data-action]')).map(b => b.dataset.action);
    })()`);
    check(JSON.stringify(todoActs) === JSON.stringify(['follow-quick', 'resolve-log', 'row-more']),
      '待办行只留「跟进 / 完成 / ⋯」：' + JSON.stringify(todoActs));
    await ev(`document.querySelector('[data-action="row-more"][data-id="rm_todo"]').click(); true`);
    await settle();
    const todoMenu = await ev(`(() => {
      const m = document.querySelector('.row-more-menu');
      return m ? Array.from(m.querySelectorAll('.row-more-item')).map(b => b.querySelector('.row-more-text').firstChild.textContent.trim()) : null;
    })()`);
    check(todoMenu && JSON.stringify(todoMenu) === JSON.stringify(['排到工作安排', '转为问题', '编辑原始记录', '删除']),
      '待办菜单是「排期 / 转问题 / 编辑 / 删除」，不带问题专属的报告与知识：' + (todoMenu && todoMenu.join(' / ')));
    await ev(`closeRowMore(); true`);

    /* ---------------- 8. 详情底部与标题栏都不再有产出型动作 ---------------- */
    await ev(`(() => { state.view = 'ops'; state.opsTab = 'list'; state.issueFilter = 'all'; render(); openIssueModal('rm_issue'); return true; })()`);
    await settle();
    const foot = await ev(`(() => {
      const m = document.getElementById('modal');
      return {
        acts: Array.from(m.querySelectorAll('.modal-foot [data-action]')).map(b => b.dataset.action),
        head: !!m.querySelector('.modal-head-btns [data-action="row-more"]'),
        txt: m.textContent
      };
    })()`);
    check(!/issue-report|log-to-ticket|log-to-knowledge/.test(foot.acts.join(',')),
      '详情底部不再出现工单报告 / 外部支持单 / 沉淀知识：' + foot.acts.join(' / '));
    /* 这两个动作收进了标题栏的⋯：留在问题里发起才能把来源（logId）带过去，
       但不再占着底部按钮的位置，也不出现已经下线的「生成工单报告」 */
    check(foot.head, '问题详情标题栏的⋯收录「沉淀为知识 / 转外部支持单」');
    await ev(`document.querySelector('.modal-head-btns [data-action="row-more"]').click(); true`);
    await settle();
    const headMenu = await ev(`(() => {
      const m = document.querySelector('.row-more-menu');
      return m ? Array.from(m.querySelectorAll('.row-more-item')).map(b => b.querySelector('.row-more-text').firstChild.textContent.trim()) : null;
    })()`);
    check(JSON.stringify(headMenu) === JSON.stringify(['沉淀为知识', '转为外部支持单']),
      '标题栏⋯只有这两个产出型动作，不重复底部已有的按钮：' + (headMenu && headMenu.join(' / ')));
    await ev(`closeRowMore(); true`);
    check(!/生成工单报告|登记外部支持单/.test(foot.txt),
      '问题详情里没有已下线的「生成工单报告 / 登记外部支持单」文字');
    check(foot.acts.includes('resolve-log') && foot.acts.includes('edit-log-from-issue') && foot.acts.includes('schedule-log'),
      '底部的记录本身动作保留：关闭并写结论 / 编辑原始记录 / 排到工作安排');
    /* 详情改两栏后，主列的小节标题只看 .pf-main 里的；右栏（属性 / 子任务 / 关联）不算顺序 */
    const order = await ev(`(() => {
      const m = document.getElementById('modal');
      const main = m.querySelector('.pf-main') || m;
      const heads = Array.from(main.querySelectorAll('.sub-head')).map(x => (x.textContent || '').trim());
      const idxAtt = heads.findIndex(x => x.indexOf('交付物 / 附件') >= 0);
      const cta = main.querySelector('.log-follow-cta');
      const kids = Array.from(main.children);
      return { last: idxAtt === heads.length - 1, ctaAt: kids.indexOf(cta), kids: kids.length,
        form: !!document.getElementById('formLogUpdate') };
    })()`);
    check(order.last, '交付物 / 附件排在主列最后');
    check(!order.form && order.ctaAt > 0, '主列里只有一个「追加一次跟进」入口，没有内嵌表单：' + JSON.stringify(order));
    await ev(`closeRowMore(); closeModal(); render(); true`);

    /* 待办详情同理：底部没有「转为问题」，标题栏⋯里就得有 */
    await ev(`(() => { state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'open'; state.todoView = 'list'; render(); openIssueModal('rm_todo'); return true; })()`);
    await settle();
    await ev(`document.querySelector('.modal-head-btns [data-action="row-more"]').click(); true`);
    await settle();
    const todoHeadMenu = await ev(`(() => {
      const m = document.querySelector('.row-more-menu');
      return m ? Array.from(m.querySelectorAll('.row-more-item')).map(b => b.querySelector('.row-more-text').firstChild.textContent.trim()) : null;
    })()`);
    check(JSON.stringify(todoHeadMenu) === JSON.stringify(['转为问题']),
      '待办详情标题栏⋯只剩「转为问题」：' + (todoHeadMenu && todoHeadMenu.join(' / ')));
    await ev(`closeRowMore(); closeModal(); render(); true`);

    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：' + (e && e.message));
    cleanup();
    process.exit(1);
  }
})();
