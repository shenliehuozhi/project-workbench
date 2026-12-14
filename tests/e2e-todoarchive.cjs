/* 待办归档：
 * 1) 待办备忘页第三个标签「归档」，只显示已完成待办（问题 / 备忘 / 未完成待办都不进来）；
 * 2) 统计卡按已完成待办算，年份 / 项目 / 关键词筛选，且与「问题归档」的筛选状态互不串；
 * 3) 时间线留档能看到跟进流水；重新打开后从归档消失、回到待办；
 * 4) 顶部主按钮在归档页不高亮，归档页可导出 Excel。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8941, CDP = 8960;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-todo-arc-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 造数据：两条已完成待办（不同年、不同项目），一条未完成待办，一条已解决问题，一条已归档备忘 */
    await ev(`(() => {
      const p1 = DATA.projects[0].id, p2 = (DATA.projects[1] || DATA.projects[0]).id;
      DATA.logs.push(
        { id: 'ta_done1', kind: 'todo', title: '归档待办甲-割接验证', projectId: p1, date: '2025-03-10',
          status: 'resolved', createdAt: new Date('2025-03-09T09:00:00').getTime(),
          resolvedAt: new Date('2025-03-10T18:00:00').getTime(), updatedAt: new Date('2025-03-10T18:00:00').getTime(),
          priority: 'q1', detail: '在工作安排「3月9日 上午 方案沟通」的遗留问题里按「待办」登记：验证割接结果',
          nextAction: '归档留档', owner: '陈磊',
          updates: [{ id: 'u1', at: new Date('2025-03-10T18:00:00').getTime(), date: '2025-03-10', status: 'resolved', text: '已完成割接验证，结果正常' }] },
        { id: 'ta_done2', kind: 'todo', title: '归档待办乙-证书续期', projectId: p2, date: '2026-11-20',
          status: 'resolved', createdAt: new Date('2026-11-18T09:00:00').getTime(),
          resolvedAt: Date.now() - 3600000, updatedAt: Date.now() - 3600000,
          detail: '证书续期完成', owner: '周敏', updates: [] },
        { id: 'ta_done3', kind: 'todo', title: '完成待办丁-先留在已完成', projectId: p1, date: '2026-11-25',
          status: 'resolved', createdAt: Date.now() - 7200000, resolvedAt: Date.now() - 3600000,
          updatedAt: Date.now() - 3600000, archivedAt: 0, updates: [] },
        { id: 'ta_open', kind: 'todo', title: '未完成待办丙-不要进归档', projectId: p1, date: '', status: 'open', createdAt: Date.now(), updates: [] },
        { id: 'ta_issue', kind: 'issue', title: '已解决问题-不要进归档', projectId: p1, date: '2025-03-11', status: 'resolved', resolvedAt: Date.now(), createdAt: Date.now(),
          solution: '最终结论：如果要具体确认前端抓包的话，目前我这边确认到的操作是这样，需要在 web 界面创建抓包任务并修改配置后再启动',
          updates: [{ id: 'iu1', at: Date.now(), status: 'resolved', text: '第一轮排查：确认策略配置正常，抓包后再看反向探测包' }] },
        { id: 'ta_note', kind: 'note', title: '已归档备忘-不要进归档', projectId: p1, date: '2025-03-12', status: 'resolved', resolvedAt: Date.now(), createdAt: Date.now(), updates: [] }
      );
      save(); state.view = 'issues'; state.issueTab = 'todo'; render();
      return true;
    })()`);
    await settle();

    /* 1. 标签出现、计数正确 */
    const tabs = await ev(`Array.prototype.map.call(document.querySelectorAll('.tabs-bar .tab'), b => ({
      text: b.textContent.trim(), value: b.dataset.value, active: b.classList.contains('active')
    }))`);
    const archTab = tabs.filter(t => t.value === 'archive')[0];
    check(tabs.length === 4 && !!archTab && /归档/.test(archTab.text),
      '待办备忘页有「归档」标签（待办 / 备忘 / 小事 / 归档）：' + JSON.stringify(tabs.map(t => t.text)));
    check(/2/.test(archTab.text), '归档标签上的数量只算已完成待办=2，不含已解决问题与已归档备忘：' + archTab.text);

    /* 2. 默认在待办页，切到归档 */
    await ev(`document.querySelector('.tabs-bar .tab[data-value="archive"]').click(); true`);
    await settle();
    const ar = await ev(`({
      view: state.view, tab: state.issueTab,
      cards: Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent),
      counts: Array.prototype.map.call(document.querySelectorAll('.stat-card .stat-value'), b => b.textContent.trim()),
      years: Array.prototype.map.call(document.querySelectorAll('#todoArchiveYear option'), o => o.value),
      hasIssue: document.body.textContent.indexOf('已解决问题-不要进归档') >= 0,
      hasOpen: document.body.textContent.indexOf('未完成待办丙-不要进归档') >= 0,
      hasNote: document.body.textContent.indexOf('已归档备忘-不要进归档') >= 0,
      primaryNew: Array.prototype.filter.call(document.querySelectorAll('#topActions .btn-primary'), b => /新增待办|记备忘/.test(b.textContent)).length,
      exportBtn: !!document.querySelector('[data-action="export-todo-archive-csv"]')
    })`);
    check(ar.tab === 'archive' && ar.cards.length === 2, '归档页列出 2 条已完成待办：' + JSON.stringify(ar.cards));
    check(ar.cards.indexOf('归档待办甲-割接验证') >= 0 && ar.cards.indexOf('归档待办乙-证书续期') >= 0,
      '两条已完成待办都在归档里');
    check(!ar.hasIssue && !ar.hasOpen && !ar.hasNote, '已解决问题 / 未完成待办 / 已归档备忘都不进待办归档');
    check(ar.counts.indexOf('2') >= 0, '统计卡把归档总数算成 2：' + JSON.stringify(ar.counts));
    check(ar.years.indexOf('all') >= 0 && ar.years.indexOf('2025') >= 0 && ar.years.indexOf('2026') >= 0,
      '年份下拉从完成时间提取出 2025 / 2026：' + JSON.stringify(ar.years));
    check(ar.primaryNew === 0, '归档页顶部没有高亮的新建主按钮');
    check(ar.exportBtn, '归档页有导出 Excel 按钮');

    /* 3. 时间线留档：点开 details 看到跟进流水 */
    const tl = await ev(`(() => {
      const card = Array.prototype.find.call(document.querySelectorAll('.archive-card'),
        c => /割接验证/.test(c.textContent));
      const d = card && card.querySelector('.archive-details');
      if (d) d.open = true;
      return { has: !!d, text: d ? d.textContent : '' };
    })()`);
    check(tl.has && /待办登记/.test(tl.text) && /已完成割接验证/.test(tl.text),
      '归档卡片可展开完整跟进留档，含待办登记与跟进流水');

    /* 4. 年份 / 项目 / 关键词筛选 */
    await ev(`(() => { const s = document.getElementById('todoArchiveYear'); s.value = '2025'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await settle();
    const yf = await ev(`({ state: state.todoArchiveYear, cards: Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent) })`);
    check(yf.state === '2025' && yf.cards.length === 1 && /割接验证/.test(yf.cards[0]),
      '按年份筛到 2025 只留甲：' + JSON.stringify(yf));

    await ev(`(() => { const s = document.getElementById('todoArchiveYear'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await settle();
    await ev(`(() => {
      const s = document.getElementById('todoArchiveProject');
      const opt = Array.prototype.find.call(s.options, o => o.textContent.indexOf('星海') >= 0);
      s.value = opt ? opt.value : s.options[1].value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return s.value;
    })()`);
    await settle();
    const pf = await ev(`({ state: state.todoArchiveProject, cards: Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent) })`);
    check(pf.state !== 'all' && pf.cards.length === 1, '按项目筛只剩该项目下的已完成待办：' + JSON.stringify(pf));

    await ev(`(() => { const s = document.getElementById('todoArchiveProject'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await settle();
    await ev(`(() => {
      const i = document.getElementById('todoArchiveSearch');
      i.value = '证书'; i.dispatchEvent(new Event('input', { bubbles: true })); return true;
    })()`);
    await settle();
    const kf = await ev(`({ state: state.todoArchiveKeyword, cards: Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent),
      focus: document.activeElement && document.activeElement.id })`);
    check(kf.state === '证书' && kf.cards.length === 1 && /证书续期/.test(kf.cards[0]),
      '关键词搜索命中乙：' + JSON.stringify(kf));
    check(kf.focus === 'todoArchiveSearch', '搜索输入重绘后仍保留输入焦点');

    /* 5. 与问题归档的筛选状态互不串 */
    const iso = await ev(`({ issueYear: state.archiveYear, issueKw: state.archiveKeyword, todoYear: state.todoArchiveYear, todoKw: state.todoArchiveKeyword })`);
    check(iso.issueYear === 'all' && iso.issueKw === '', '待办归档筛选没有写进问题归档状态：' + JSON.stringify(iso));
    await ev(`(() => { state.archiveYear = '2025'; state.archiveKeyword = '问题'; const i = document.getElementById('todoArchiveSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await settle();
    const iso2 = await ev(`({ issueYear: state.archiveYear, issueKw: state.archiveKeyword, todoKw: state.todoArchiveKeyword,
      cards: document.querySelectorAll('.archive-card').length })`);
    check(iso2.issueYear === '2025' && iso2.issueKw === '问题' && iso2.todoKw === '' && iso2.cards === 2,
      '问题归档的状态不会被待办归档的重绘清掉：' + JSON.stringify(iso2));

    /* 6. 重新打开：从归档消失，回到待办；累计重开次数 */
    await ev(`document.querySelector('.archive-card [data-action="reopen-log"][data-id="ta_done1"]').click(); true`);
    await waitFor(async () => await ev(`!document.getElementById('confirmLayer').hidden`), '重开确认弹窗出现');
    await ev(`document.querySelector('[data-action="confirm-ok"]').click(); true`);
    await settle();
    const reopened = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'ta_done1');
      return { status: l.status, resolvedAt: l.resolvedAt, reopen: l.reopenCount || 0,
        cards: Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent) };
    })()`);
    check(reopened.status === 'open' && !reopened.resolvedAt && reopened.reopen === 1,
      '重新打开后回到未完成、清掉完成时间并累计重开：' + JSON.stringify(reopened));
    check(reopened.cards.length === 1 && reopened.cards.indexOf('归档待办乙-证书续期') >= 0,
      '重开后这条从归档列表消失');

    /* 7. 显式归档：完成先留在「已完成」，归档后才进「归档」并从已完成消失 */
    await ev(`(() => {
      state.view = 'issues'; state.issueTab = 'todo'; state.todoFilter = 'done';
      state.todoArchiveYear = 'all'; state.todoArchiveProject = 'all'; state.todoArchiveKeyword = '';
      render(); return true;
    })()`);
    await settle();
    const split = await ev(`(() => {
      const segs = Array.prototype.map.call(document.querySelectorAll('.seg button'), b => b.textContent);
      const titles = Array.prototype.map.call(document.querySelectorAll('.issue-table tbody tr .issue-link'), b => b.textContent);
      const tabs = Array.prototype.map.call(document.querySelectorAll('.tabs-bar .tab'), b => b.textContent);
      return { segs, titles, tabs };
    })()`);
    check(split.titles.indexOf('完成待办丁-先留在已完成') >= 0 && split.titles.indexOf('归档待办甲-割接验证') < 0,
      '已归档的不在「已完成」，刚完成的还在：' + JSON.stringify(split.titles));
    check(split.tabs.some(t => /归档 1/.test(t)), '归档页签只数真正归档的一条（前面已重开一条）：' + JSON.stringify(split.tabs));

    await ev(`(() => {
      const row = Array.prototype.find.call(document.querySelectorAll('.issue-table tbody tr'), tr => tr.textContent.indexOf('完成待办丁') >= 0);
      const btn = row && row.querySelector('[data-action="archive-log"]');
      if (btn) btn.click(); return !!btn;
    })()`);
    await settle();
    const archived = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'ta_done3');
      const titles = Array.prototype.map.call(document.querySelectorAll('.issue-table tbody tr .issue-link'), b => b.textContent);
      state.issueTab = 'archive'; render();
      const cards = Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent);
      return { at: l.archivedAt, status: l.status, titles, cards };
    })()`);
    check(!!archived.at && archived.status === 'resolved' && archived.titles.indexOf('完成待办丁-先留在已完成') < 0,
      '点归档后从「已完成」消失、完成状态不变：' + JSON.stringify({ at: !!archived.at, status: archived.status, titles: archived.titles }));
    check(archived.cards.indexOf('完成待办丁-先留在已完成') >= 0, '归档页立刻出现这条：' + JSON.stringify(archived.cards));

    await ev(`document.querySelector('.archive-card [data-action="unarchive-log"][data-id="ta_done3"]').click(); true`);
    await settle();
    const unarchived = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'ta_done3');
      const cards = Array.prototype.map.call(document.querySelectorAll('.archive-card .archive-title'), b => b.textContent);
      state.issueTab = 'todo'; state.todoFilter = 'done'; render();
      const titles = Array.prototype.map.call(document.querySelectorAll('.issue-table tbody tr .issue-link'), b => b.textContent);
      return { at: l.archivedAt, status: l.status, cards, titles };
    })()`);
    check(unarchived.at === 0 && unarchived.status === 'resolved' &&
      unarchived.cards.indexOf('完成待办丁-先留在已完成') < 0 && unarchived.titles.indexOf('完成待办丁-先留在已完成') >= 0,
      '移回已完成：归档页消失、回到已完成、状态不变：' + JSON.stringify({ at: unarchived.at, status: unarchived.status }));

    /* 问题归档卡片：展开时间线后不能被右侧图片撑成竖排 */
    const issueLayout = await ev(`(() => {
      state.view = 'ops'; state.opsTab = 'archive';
      state.archiveYear = 'all'; state.archiveProject = 'all'; state.archiveKeyword = ''; render();
      const card = Array.prototype.find.call(document.querySelectorAll('.archive-card'),
        c => /已解决问题-不要进归档/.test(c.textContent || ''));
      if (!card) return null;
      const det = card.querySelector('.archive-details');
      if (det) det.open = true;
      const main = card.querySelector('.archive-main');
      const acts = card.querySelector('.archive-acts');
      const sol = card.querySelector('.solution-box');
      const widths = Array.prototype.map.call(det.querySelectorAll('.tl-text'),
        el => Math.round(el.getBoundingClientRect().width));
      return {
        children: Array.prototype.map.call(card.children, x => x.className),
        mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
        actsW: acts ? Math.round(acts.getBoundingClientRect().width) : 0,
        solW: sol ? Math.round(sol.getBoundingClientRect().width) : 0,
        detW: det ? Math.round(det.getBoundingClientRect().width) : 0,
        widths: widths
      };
    })()`);
    check(issueLayout && issueLayout.children.join(',') === 'archive-main,archive-acts',
      '问题归档卡片补回 main/acts 两栏骨架：' + JSON.stringify(issueLayout && issueLayout.children));
    check(issueLayout && issueLayout.solW > 300 && issueLayout.detW > 300,
      '展开时间线后最终结论和时间线仍是正常宽度：' + JSON.stringify(issueLayout && { solW: issueLayout.solW, detW: issueLayout.detW }));
    check(issueLayout && issueLayout.widths.length > 0 && issueLayout.widths.every(w => w > 200),
      '跟进正文没有被压成竖排：' + JSON.stringify(issueLayout && issueLayout.widths));

    console.log('\n待办归档：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
