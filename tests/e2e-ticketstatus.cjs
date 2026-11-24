/* 外部支持单状态一致性：
 * 1) 关闭 / 重新打开后，底层列表的状态列要立刻更新（以前只 save 不 render，
 *    连关几张再关掉弹窗，列表里全是「处理中」，看着像关闭没生效）；
 * 2) 关闭弹窗里明示状态变化：处理中 → 已关闭；
 * 3) 跟进记录里顺手改状态，列表同步；
 * 4) 老数据「有 closedAt 但状态还是处理中」在 normalize 时自愈成已关闭。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8899, CDP = 8916;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ticket-st-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');

    /* 数据比事件绑定早：不等 boot 完，表单提交 / 按钮点击会走原生行为 */
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);
    /* 默认筛选：外协支持单一进来就显示全部状态，已关闭的也要列出来 */
    const defaultFilter = await ev(`({ status: state.opsStatus, tab: state.opsTab })`);
    check(defaultFilter.status === 'all', '支持单状态筛选默认是全部状态：' + JSON.stringify(defaultFilter));
    await ev(`(() => {
      DATA.tickets = [{ id:'tkclosed', no:'GD999', vendor:'绿盟', chatName:'支持群', projectId:'',
        assetId:'', title:'已关闭的历史单', type:'fault', status:'closed',
        openedAt: Date.now() - 86400000, closedAt: Date.now(), updates:[], detail:'', resolution:'' }];
      state.view='ops'; state.opsTab='tickets'; state.opsProject='all'; state.opsType='all'; state.opsKeyword='';
      render(); return true;
    })()`);
    await settle();
    const defaultList = await ev(`(() => ({
      select: (document.querySelector('[data-ops-filter="opsStatus"]') || {}).value || '',
      ids: Array.prototype.map.call(document.querySelectorAll('.ops-row'), tr => tr.dataset.id)
    }))()`);
    check(defaultList.select === 'all' && defaultList.ids.indexOf('tkclosed') >= 0,
      '默认选中「全部状态」，已关闭支持单也显示在列表里：' + JSON.stringify(defaultList));

    /* 两张未关闭的支持单：tk1 处理中、tk2 已报单 */
    await ev(`(() => {
      DATA.projects = [{ id:'p1', name:'甲项目', code:'A-1', manager:'', status:'active',
        client:{ company:'甲公司', contact:'', phone:'', email:'', address:'', addresses:[] } }];
      DATA.assets = [];
      DATA.tickets = [
        { id:'tk1', no:'GD001', vendor:'绿盟', chatName:'支持群', projectId:'p1', assetId:'',
          title:'NDR 特征库升级异常', type:'fault', status:'doing',
          openedAt: Date.now() - 86400000, closedAt:0, updates:[], detail:'', resolution:'' },
        { id:'tk2', no:'GD002', vendor:'绿盟', chatName:'支持群', projectId:'p1', assetId:'',
          title:'WAF 巡检', type:'inspect', status:'open',
          openedAt: Date.now() - 3600000, closedAt:0, updates:[], detail:'', resolution:'' }
      ];
      state.view='ops'; state.opsTab='tickets'; state.opsType='all';
      state.opsStatus='all'; state.opsProject='all'; state.opsKeyword='';
      render();
    })()`);
    await settle();

    const rowStatus = () => ev(`(() => {
      const out = {};
      Array.prototype.forEach.call(document.querySelectorAll('.ops-row'), tr => {
        const cells = tr.querySelectorAll('td');
        out[tr.dataset.id] = ((cells[5] || {}).textContent || '').trim();
      });
      return out;
    })()`);
    const kpiOpen = () => ev(`(() => {
      const card = Array.prototype.find.call(document.querySelectorAll('.stat-card'),
        c => /未关闭支持单/.test(c.textContent));
      return card ? { value: (card.querySelector('.stat-value') || {}).textContent,
        foot: (card.querySelector('.stat-foot') || {}).textContent } : null;
    })()`);

    check(JSON.stringify(await rowStatus()) === JSON.stringify({ tk2: '已报单', tk1: '处理中' }),
      '初始：处理中 / 已报单两张未关闭支持单');

    /* --- 关闭弹窗要写清状态变化 --- */
    await ev(`openCloseTicketModal('tk1')`);
    await waitFor(async () => await ev(`!!document.getElementById('formTicketClose')`), '关闭支持单弹窗');
    const closeDialog = await ev(`(() => {
      const f = document.getElementById('formTicketClose');
      const box = f.querySelector('.ticket-close-state');
      return {
        tags: box ? Array.prototype.map.call(box.querySelectorAll('.tag'), x => x.textContent.trim()) : [],
        hasArrow: !!f.querySelector('.tcs-arrow'),
        hint: (f.querySelector('.field-hint') || {}).textContent || ''
      };
    })()`);
    check(closeDialog.tags.join('→') === '处理中→已关闭',
      '关闭弹窗写明状态变化：处理中 → 已关闭：' + JSON.stringify(closeDialog.tags));
    check(closeDialog.hasArrow && /状态自动改成「已关闭」/.test(closeDialog.hint),
      '关闭弹窗提示关闭会一并改状态，而不是只加一条跟进');

    /* --- 确认关闭：列表当场刷新（不切页、不重开） --- */
    await ev(`(() => {
      const f = document.getElementById('formTicketClose');
      f.querySelector('textarea[name="resolution"]').value = '原厂确认是策略冲突，调整后恢复。';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    await settle();
    const afterClose = await rowStatus();
    check(afterClose.tk1 === '已关闭', '关闭后底层列表状态列立刻变成「已关闭」（不再停在处理中）：' + afterClose.tk1);
    check(afterClose.tk2 === '已报单', '同页另一张未关闭的单不受影响：' + afterClose.tk2);
    const kpiAfter = await kpiOpen();
    check(kpiAfter && kpiAfter.value === '1', '未关闭支持单统计同步减一：' + JSON.stringify(kpiAfter));
    const closeLog = await ev(`(() => {
      const t = DATA.tickets.find(x => x.id === 'tk1');
      const last = (t.updates || []).slice(-1)[0] || {};
      return { status: t.status, closedAt: !!t.closedAt, upStatus: last.status, upText: last.text || '',
        resolution: t.resolution || '' };
    })()`);
    check(closeLog.status === 'closed' && closeLog.closedAt, '工单本身置为已关闭并写了关闭时间：' + JSON.stringify(closeLog));
    check(closeLog.upStatus === 'closed' && /关闭支持单/.test(closeLog.upText), '跟进记录里留下「关闭支持单」这一条：' + closeLog.upText);

    /* --- 关掉弹窗后列表仍是已关闭（用户看到的那一屏） --- */
    await ev(`(() => { closeModal(); return true; })()`);
    await settle();
    check((await rowStatus()).tk1 === '已关闭', '关掉详情弹窗后列表仍显示已关闭');

    /* --- 未关闭筛选下该单从列表消失 --- */
    await ev(`(() => { state.opsStatus='unclosed'; render(); return true; })()`);
    await settle();
    const unclosedRows = await ev(`Array.prototype.map.call(document.querySelectorAll('.ops-row'), tr => tr.dataset.id)`);
    check(unclosedRows.length === 1 && unclosedRows[0] === 'tk2',
      '「未关闭」筛选下已关闭的单从列表消失：' + JSON.stringify(unclosedRows));

    /* --- 重新打开：列表同样当场回到处理中 --- */
    await ev(`(() => { state.opsStatus='all'; render(); reopenTicket('tk1'); return true; })()`);
    await settle();
    const afterReopen = await rowStatus();
    check(afterReopen.tk1 === '处理中', '重新打开后列表立刻回到「处理中」：' + afterReopen.tk1);

    /* --- 跟进表单顺手改状态，列表同步 --- */
    await ev(`(() => {
      openTicketDetail('tk1');
      const f = document.getElementById('formTicketUpdate');
      f.querySelector('textarea[name="text"]').value = '已把日志发给原厂等待定位。';
      f.querySelector('select[name="status"]').value = 'waiting';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    await settle();
    check((await rowStatus()).tk1 === '待厂商回复', '跟进时改状态，列表同步为「待厂商回复」');

    /* --- 老数据自愈：有 closedAt 却还是处理中 --- */
    const healed = await ev(`(() => {
      const norm = normalize({ tickets: [{ id:'old', title:'老单', status:'doing', openedAt: 1, closedAt: 2 }] });
      return { status: norm.tickets[0].status, closedAt: norm.tickets[0].closedAt };
    })()`);
    check(healed.status === 'closed' && healed.closedAt === 2,
      '老数据「有 closedAt 但状态是处理中」自动修正为已关闭：' + JSON.stringify(healed));

    /* --- 从项目档案的「支持单 N」入口进入，也按默认显示全部 --- */
    await ev(`(() => {
      state.opsStatus='unclosed';
      const b = document.createElement('button');
      b.dataset.action='goto'; b.dataset.view='ops'; b.dataset.opsTab='tickets'; b.dataset.opsProject='p1';
      document.body.appendChild(b); b.click(); b.remove(); return true;
    })()`);
    await settle();
    const gotoState = await ev(`({ status: state.opsStatus, project: state.opsProject })`);
    check(gotoState.status === 'all' && gotoState.project === 'p1',
      '从项目支持单入口进入时，状态筛选也重置为全部：' + JSON.stringify(gotoState));

    console.log('\n外部支持单状态一致性：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
