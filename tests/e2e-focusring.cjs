/* 焦点环：全站不能出现浏览器原生的黑白焦点框（弹窗里那个「黑框」就是它）
 * 用临时数据 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：Markdown 编辑框聚焦不再画黑框（焦点交给外层容器）；
 *      键盘焦点走品牌色细环；
 *      13 个视图 + 主要弹窗全量扫一遍，原生 / 纯黑焦点环必须为 0。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8847, CDP = 9382;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-focusring-'));
const DATA = path.join(TMP, 'data');
fs.cpSync(path.join(ROOT, 'data'), DATA, { recursive: true });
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
      '--window-size=1600,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
    const settle = (fallback = 600) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 通用的「原生 / 纯黑焦点环」扫描器 */
    await ev(`window.__ringScan = async () => {
      const sel = 'a[href],button,input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),[contenteditable="true"]';
      const bad = [];
      for (const el of Array.from(document.querySelectorAll(sel))) {
        if (el.disabled || el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        try { el.focus({ preventScroll: true }); } catch (e) { continue; }
        await new Promise(r => setTimeout(r, 0));
        const cs = getComputedStyle(el);
        const w = parseFloat(cs.outlineWidth) || 0;
        const nums = (cs.outlineColor || '').split('(')[1];
        const rgb = nums ? nums.split(')')[0].split(',').map(x => parseFloat(x)) : [];
        const dark = rgb.length >= 3 && rgb[0] < 40 && rgb[1] < 40 && rgb[2] < 40;
        if (cs.outlineStyle !== 'none' && w > 0 && (cs.outlineStyle === 'auto' || dark)) {
          bad.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className || '').toString().trim().split(/\\s+/).slice(0, 2).join('.'),
            outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor
          });
        }
      }
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      return bad;
    };`);

    /* ---------- 1. 复现用户那一步：支持单详情里的跟进编辑框 ---------- */
    const editor = await ev(`(async () => {
      state.view = 'ops'; render();
      await new Promise(r => setTimeout(r, 400));
      const t = (DATA.tickets || []).find(x => x.status !== 'closed') || (DATA.tickets || [])[0];
      if (!t) return { err: '没有未关闭的支持单' };
      closeModal({ hard: true });
      openTicketDetail(t.id);
      await new Promise(r => setTimeout(r, 500));
      const ta = document.querySelector('#formTicketUpdate textarea');
      if (!ta) return { err: '跟进表单没有编辑框' };
      const before = getComputedStyle(ta.closest('.md-edit'));
      const idleBorder = before.borderColor, idleShadow = before.boxShadow;
      ta.focus();
      await new Promise(r => setTimeout(r, 120));
      const cs = getComputedStyle(ta);
      const wrap = ta.closest('.md-edit');
      const ws2 = wrap ? getComputedStyle(wrap) : null;
      const box = ta.getBoundingClientRect();
      return {
        ticket: t.no,
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        outlineColor: cs.outlineColor,
        hasClass: ta.classList.contains('md-input'),
        wrapBorder: ws2 && ws2.borderColor,
        idleBorder: idleBorder,
        wrapShadow: ws2 && ws2.boxShadow,
        idleShadow: idleShadow,
        wrapBg: ws2 && ws2.backgroundColor,
        w: Math.round(box.width), h: Math.round(box.height)
      };
    })()`);
    check(!editor.err, '支持单跟进编辑框就位：' + (editor.err || editor.ticket));
    check(editor.hasClass && editor.outlineStyle === 'none',
      '编辑框聚焦时不再画焦点框（outline-style=' + editor.outlineStyle + '）');
    check(!!editor.wrapBorder && editor.wrapBorder !== editor.idleBorder && editor.wrapShadow !== editor.idleShadow,
      '焦点反馈交给外层 .md-edit：边框变色 + 柔光（' + editor.idleBorder + ' → ' + editor.wrapBorder + '）');
    check(editor.w === undefined || editor.w > 200, '编辑框宽度正常：' + editor.w + '×' + editor.h);

    /* ---------- 2. 键盘焦点用品牌色细环，不是原生黑白框 ---------- */
    const btnRing = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'dashboard'; render();
      await new Promise(r => setTimeout(r, 400));
      const btn = document.querySelector('#topActions .btn-primary') || document.querySelector('.btn');
      btn.focus();
      await new Promise(r => setTimeout(r, 60));
      const cs = getComputedStyle(btn);
      return { visible: btn.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset };
    })()`);
    check(btnRing.style === 'solid' && btnRing.width === '2px',
      '按钮键盘焦点是 2px 实线细环：' + btnRing.style + ' ' + btnRing.width);
    check(!/rgb\(1[0-9],\s*1[0-9],\s*1[0-9]\)/.test(btnRing.color) && !/rgb\(74,\s*86,\s*107\)/.test(btnRing.color),
      '细环用品牌色，不再是原生深灰/黑：' + btnRing.color);

    /* ---------- 3. 全量扫描：视图 ---------- */
    const views = ['dashboard', 'calendar', 'projects', 'people', 'assets', 'issues', 'ops', 'knowledge', 'resources', 'files', 'data', 'review', 'leave'];
    let viewBad = [];
    for (const v of views) {
      await ev(`(() => { closeModal({ hard: true }); state.view = '${v}'; render(); })()`);
      await settle(400);
      const bad = await ev(`window.__ringScan()`);
      if (bad && bad.length) viewBad = viewBad.concat(bad.map(b => v + ' → ' + b.tag + (b.cls ? '.' + b.cls : '') + ' ' + b.outline));
    }
    check(viewBad.length === 0, '13 个视图里没有原生焦点环' + (viewBad.length ? '：' + viewBad.slice(0, 6).join(' | ') : ''));

    /* ---------- 4. 全量扫描：主要弹窗 ---------- */
    const modals = [
      ['安排编辑', `(() => { const p = DATA.plans.find(x => x.kind !== 'note') || DATA.plans[0]; if (p) openPlanModal(p.id); })()`],
      ['问题处理', `(() => { const it = (DATA.issues || [])[0]; if (it) openIssueModal(it.id); })()`],
      ['支持单详情', `(() => { const t = (DATA.tickets || []).find(x => x.status !== 'closed'); if (t) openTicketDetail(t.id); })()`],
      ['支持单关闭', `(() => { const t = (DATA.tickets || [])[0]; if (t) openCloseTicketModal(t.id); })()`],
      ['项目档案', `(() => { const p = (DATA.projects || [])[0]; if (p) openProjectModal(p.id); })()`],
      ['资产详情', `(() => { const a = (DATA.assets || [])[0]; if (a) openAssetDetail(a.id); })()`],
      ['快速记录', `(() => { openCaptureModal(); })()`],
      ['全局搜索', `(() => { openSearchModal(); })()`]
    ];
    let modalBad = [];
    for (const [label, expr] of modals) {
      await ev(`(() => { closeModal({ hard: true }); ${expr} })()`);
      await settle(500);
      const bad = await ev(`window.__ringScan()`);
      if (bad && bad.length) modalBad = modalBad.concat(bad.map(b => label + ' → ' + b.tag + (b.cls ? '.' + b.cls : '') + ' ' + b.outline));
    }
    check(modalBad.length === 0, '8 个主要弹窗里没有原生焦点环' + (modalBad.length ? '：' + modalBad.slice(0, 6).join(' | ') : ''));

    /* ---------- 5. 深色主题下同样成立 ---------- */
    await ev(`(() => { closeModal({ hard: true }); if (typeof applyTheme === 'function') applyTheme('midnight', true); state.view = 'ops'; render(); })()`);
    await settle(400);
    const dark = await ev(`(async () => {
      const t = (DATA.tickets || []).find(x => x.status !== 'closed');
      if (!t) return null;
      openTicketDetail(t.id);
      await new Promise(r => setTimeout(r, 450));
      const ta = document.querySelector('#formTicketUpdate textarea');
      if (!ta) return null;
      ta.focus();
      await new Promise(r => setTimeout(r, 120));
      const cs = getComputedStyle(ta);
      const btn = document.querySelector('.modal .btn-primary');
      btn && btn.focus();
      await new Promise(r => setTimeout(r, 60));
      const bs = btn ? getComputedStyle(btn) : null;
      return { taOutline: cs.outlineStyle, btnOutline: bs && (bs.outlineStyle + ' ' + bs.outlineWidth), btnColor: bs && bs.outlineColor,
        btnCls: btn ? (btn.className + ' · ' + String(btn.textContent || '').trim().slice(0, 10)) : '',
        btnActive: btn === document.activeElement };
    })()`);
    check(!!dark && dark.taOutline === 'none', '深色主题下编辑框也不画焦点框');
    check(!!dark && dark.btnOutline === 'solid 2px', '深色主题下按钮仍是品牌色细环：' + JSON.stringify(dark));

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e);
    process.exitCode = 2;
  } finally {
    cleanup();
  }
})();
