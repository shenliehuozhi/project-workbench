/* 排查「退回浏览器默认外观」的输入框：遍历所有视图与能打开的弹窗，
   按计算样式找出 inset 边框 / 0 圆角 / Arial 默认字体的控件。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8971, CDP = 8972;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-audit-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    const waitFor = async (fn, label, ms = 40000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(150); }
      throw new Error('等待超时：' + label);
    };
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot)`), 'boot', 60000);

    await ev(`(() => {
      window.__collect = (label, scope) => {
        const out = [];
        document.querySelectorAll('details').forEach(d => d.open = true);
        const sel = scope === 'modal' ? '#modal input, #modal textarea, #modal select' : 'input, textarea, select';
        document.querySelectorAll(sel).forEach(el => {
          const type = String(el.type || '').toLowerCase();
          if (['checkbox','radio','hidden','button','submit','reset','file','image','range','color'].indexOf(type) >= 0) return;
          if (el.hidden || !el.offsetHeight) return;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return;
          const native = cs.borderTopStyle === 'inset' ||
            (cs.borderTopLeftRadius === '0px' && (cs.fontSize === '13.3333px' || cs.fontFamily === 'Arial'));
          if (!native) return;
          out.push({
            label, tag: el.tagName, type,
            html: el.outerHTML.slice(0, 220),
            parent: el.parentElement ? String(el.parentElement.className || '').slice(0, 70) : '',
            border: cs.borderTopStyle + ' ' + cs.borderTopWidth + ' ' + cs.borderTopColor,
            radius: cs.borderTopLeftRadius, font: cs.fontSize + ' ' + cs.fontFamily.slice(0, 28),
            bg: cs.backgroundColor
          });
        });
        return out;
      };
      return 1;
    })()`);

    const ids = await ev(`(() => ({
      pid: ((DATA.projects||[])[0]||{}).id || '',
      log: ((DATA.logs||[]).find(x=>x.kind==='issue')||{}).id || ((DATA.logs||[])[0]||{}).id || '',
      todo: ((DATA.logs||[]).find(x=>x.kind==='todo')||{}).id || '',
      plan: ((DATA.plans||[])[0]||{}).id || '',
      person: ((DATA.people||[])[0]||{}).id || '',
      asset: ((DATA.assets||[])[0]||{}).id || '',
      account: ((DATA.accounts||[])[0]||{}).id || '',
      kn: ((DATA.knowledge||[])[0]||{}).id || '',
      rs: ((DATA.resources||[])[0]||{}).id || '',
      ticket: ((DATA.tickets||[])[0]||{}).id || ''
    }))()`);

    const all = [];
    const grab = async (label, scope) => { const r = await ev(`JSON.stringify(window.__collect(${JSON.stringify(label)}, ${JSON.stringify(scope || 'page')}))`); all.push(...JSON.parse(r)); };
    const close = async () => { await ev(`(() => { try { closeModal(); closeModal(); } catch(e) {} return 1; })()`); await sleep(80); };

    /* ① 各主视图 */
    const views = ['dashboard', 'calendar', 'leave', 'review', 'projects', 'people', 'assets', 'issues', 'ops', 'knowledge', 'resources', 'files', 'data'];
    for (const v of views) {
      const vr = await ev(`(() => { try { state.view = ${JSON.stringify(v)}; render(); return 1; } catch(e) { return 'ERR ' + e.message; } })()`);
      if (vr !== 1) { console.log('VIEWFAIL ' + v + ' ' + vr); continue; }
      await sleep(90);
      await grab('view:' + v);
      const tabN = await ev(`(() => document.querySelectorAll('.tabs-bar .tab, .seg button').length)()`);
      for (let i = 0; i < tabN; i++) {
        const clicked = await ev(`(() => { const t = document.querySelectorAll('.tabs-bar .tab, .seg button')[${i}]; if (!t) return 0; try { t.click(); return 1; } catch(e) { return 0; } })()`);
        if (!clicked) continue;
        await sleep(80);
        await grab('view:' + v + ':tab' + i);
      }
    }

    /* ② 弹窗：能开的都开一遍 */
    const cases = [
      ['openProjectModal', []], ['openProjectModal', [ids.pid]], ['openProjectPeekModal', [ids.pid]],
      ['openProjectSwitchModal', []], ['openProjectModalFromPlan', ['2026-11-27']],
      ['openProjectImportModal', []], ['openPlanModal', ['', '2026-11-27', ids.pid]],
      ['openPlanModal', [ids.plan]], ['openPlanImportModal', []],
      ['openLogModal', ['', '2026-11-27', 'issue', ids.pid]], ['openLogModal', [ids.log]],
      ['openIssueModal', [ids.log]], ['openIssueModal', [ids.todo]],
      ['openResolveModal', [ids.log]], ['openScheduleModal', [ids.log]],
      ['openDailyModal', ['2026-11-27']], ['openWorkLogModal', [ids.pid, '2026-11-27']],
      ['openCaptureModal', ['2026-11-27', 'issue']], ['openReviewModal', [ids.plan]],
      ['openDispatchModal', ['', '2026-11']], ['openTicketModal', []],
      ['openTicketModal', [ids.ticket]], ['openKnowledgeModal', [ids.kn]],
      ['openKnowledgeForm', [ids.kn]], ['openResourceForm', [ids.rs]],
      ['openPersonModal', []], ['openPersonModal', [ids.person]],
      ['openAssetModal', ['', ids.pid]], ['openAssetImportModal', []],
      ['openAccountModal', ['', ids.pid]], ['openAttachModal', ['asset', ids.asset]],
      ['openStageModal', [ids.plan]], ['openStopModal', [ids.plan]], ['openRenewModal', [ids.pid]],
      ['openThemeModal', []], ['openSearchModal', []], ['openSettleHelpModal', []],
      ['openReportModal', []], ['openNoLoginModal', []], ['openGuideQuickModal', [ids.pid, 0]],
      ['openMdImgModal', []]
    ];
    let openedN = 0, skipped = [];
    for (const [fn, args] of cases) {
      await close();
      const ok = await ev(`(() => { try { if (typeof ${fn} !== 'function') return 'NOFUNC'; ${fn}(${JSON.stringify(args)}); return 1; } catch(e) { return 'ERR ' + e.message; } })()`);
      if (ok !== 1) { skipped.push(fn + '(' + args.map(String).join(',') + '): ' + ok); continue; }
      openedN++;
      const nInputs = await ev(`(() => document.querySelectorAll('#modal input, #modal textarea, #modal select').length)()`);
      if (!nInputs) { skipped.push(fn + ': no-input'); continue; }
      await sleep(160);
      await grab(fn + '(' + args.map(x => String(x).slice(0, 12)).join(',') + ')', 'modal');
    }

    /* ③ 条件显示：企微同步开着定时时，执行时间输入框才会出现 */
    await ev(`(() => {
      state.view = 'data'; render();
      try {
        if (typeof wecomSyncState !== 'undefined') {
          wecomSyncState = wecomSyncState || {};
          wecomSyncState.settings = Object.assign({}, wecomSyncState.settings, { auto: true, mode: 'daily' });
        }
      } catch (e) {}
      return 1;
    })()`);
    await sleep(180);
    const wecomTabs = await ev(`(() => document.querySelectorAll('.tabs-bar .tab, .seg button').length)()`);
    for (let i = 0; i < wecomTabs; i++) {
      await ev(`(() => { const t = document.querySelectorAll('.tabs-bar .tab, .seg button')[${i}]; if (t) t.click(); return 1; })()`);
      await sleep(90);
      await grab('wecom-tab' + i);
    }

    /* 截图：三处修复后的输入框 */
    await close();
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(ROOT, '.shots', name + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', name);
    };
    await ev(`(() => { state.view = 'data'; render();
      document.querySelectorAll('details').forEach(d => d.open = true);
      const e = document.getElementById('holidayPaperYear'); if (e) e.scrollIntoView({ block: 'center' });
      return 1; })()`);
    await sleep(300); await shot('inputfix-holiday');
    await ev(`(() => { state.view = 'review'; state.reviewDim = 'manager'; render();
      const e = document.getElementById('settleMonth'); if (e) e.scrollIntoView({ block: 'center' });
      return 1; })()`);
    await sleep(300); await shot('inputfix-settle');
    const hasWecom = await ev(`(() => { state.view = 'data'; render();
      try { if (typeof wecomSyncState !== 'undefined') { wecomSyncState = wecomSyncState || {};
        wecomSyncState.settings = Object.assign({}, wecomSyncState.settings, { auto: true, mode: 'daily' }); } } catch (e) {}
      document.querySelectorAll('.tabs-bar .tab').forEach(t => { if (/企微|企业微信|推送/.test(t.textContent)) t.click(); });
      const e = document.getElementById('wecomProjectSyncTime'); if (e) e.scrollIntoView({ block: 'center' });
      return !!e; })()`);
    console.log('wecom time input rendered:', hasWecom);
    await sleep(300); await shot('inputfix-wecom');

    /* 按模板去重 */
    const groups = new Map();
    all.forEach(x => {
      const key = x.html.replace(/value="[^"]*"/g, 'value="…"');
      if (!groups.has(key)) groups.set(key, { ...x, labels: [], n: 0 });
      const g = groups.get(key); g.labels.push(x.label); g.n++;
    });
    console.log('弹窗覆盖：' + openedN + '/' + cases.length + ' 打开；无输入框或跳过：' + skipped.join(' | '));
    console.log('疑似默认外观控件：' + all.length + ' 处 / ' + groups.size + ' 种模板');
    for (const g of groups.values()) {
      console.log('\n--- ' + g.n + ' 处 / ' + g.labels.slice(0, 5).join(' | '));
      console.log(g.html);
      console.log('  border=' + g.border + ' radius=' + g.radius + ' font=' + g.font + ' bg=' + g.bg + ' parent=' + g.parent);
    }
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
