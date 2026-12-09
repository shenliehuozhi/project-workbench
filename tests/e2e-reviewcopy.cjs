/* 工作复核 · 项目编号 / 工作内容一键复制
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 * 覆盖：按时间 / 按项目经理两个维度，编号与工作内容都能点复制；
 *      点复制不会误开项目档案或编辑弹窗；没有编号的行不长出空壳入口。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8833, CDP = 9368;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-reviewcopy-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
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

    await ev(`(() => {
      window.__copied = '';
      if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); };
    })()`);
    const openReview = async dim => {
      await ev(`(() => {
        state.view = 'review'; state.reviewDim = '${dim}';
        state.reviewScope = 'month'; state.reviewDate = todayKey(); state.reviewFilter = 'all';
        if (typeof state.settleIncludeFuture !== 'undefined') state.settleIncludeFuture = true;
        render();
      })()`);
      await settle(900);
    };

    /* ---------------- 1. 按时间：编号 ---------------- */
    await openReview('time');
    const code = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const withCode = rows.filter(tr => tr.querySelector('.wk-proj .cp-hover'));
      const noCode = rows.filter(tr => !tr.querySelector('.wk-proj .cp-hover'));
      const r = withCode[0];
      const el = r.querySelector('.wk-proj .cp-hover');
      const svg = el.querySelector('svg');
      return {
        rows: rows.length, withCode: withCode.length, noCode: noCode.length,
        text: el.textContent.trim(),
        action: el.dataset.action,
        title: el.getAttribute('title'),
        iconOpacity: svg ? getComputedStyle(svg).opacity : 'no-svg',
        /* 没编号的行（未关联项目档案）不该多出一个空壳 div */
        emptySubs: noCode.filter(tr => {
          const sub = tr.querySelector('.wk-proj .cell-sub');
          return sub && !sub.textContent.trim();
        }).length
      };
    })()`);
    check(code.withCode >= 5, '按时间复核里每行都挂了编号复制入口：' + code.withCode + ' 行');
    check(code.action === 'field-copy' && code.title === '点击复制项目编号',
      '编号是「点一下就复制」的入口，不靠图标：' + code.action + ' / ' + code.title);
    check(code.iconOpacity === '0', '编号旁的小图标平时不显示，鼠标到这一行才浮出：opacity=' + code.iconOpacity);
    check(code.emptySubs === 0, '没有编号的行不会留一个空的编号占位');

    await ev(`document.querySelector('.review-table tbody tr .wk-proj .cp-hover').click()`);
    await settle(300);
    const gotCode = await ev(`window.__copied`);
    check(gotCode === code.text, '点编号复制的正是这一行的编号：' + gotCode);
    check(await ev(`document.getElementById('modalLayer').hidden`) === true,
      '点编号只复制，不会顺手打开项目档案');

    /* ---------------- 2. 按时间：工作内容 ---------------- */
    const work = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.review-table tbody tr'));
      const r = rows[0];
      const btn = r.querySelector('.wk-work .cp-btn');
      const link = r.querySelector('.wk-work .wk-link');
      if (!btn) return { err: '没有复制按钮' };
      const b = btn.getBoundingClientRect(), l = link.getBoundingClientRect(), td = r.querySelector('.wk-work').getBoundingClientRect();
      return {
        rows: rows.length,
        btnRows: rows.filter(x => x.querySelector('.wk-work .cp-btn')).length,
        label: btn.getAttribute('title'),
        opacity: getComputedStyle(btn).opacity,
        /* 行高由别的格子撑开时，整格内容垂直居中，图标跟着标题首行走 */
        sameLine: Math.abs(b.top - l.top) < 8,
        rightOfText: b.left > l.left + l.width / 2,
        inCell: b.right <= td.right + 1,
        tdH: Math.round(td.height)
      };
    })()`);
    check(work.btnRows === work.rows, '每条安排的工作内容都有复制入口：' + work.btnRows + '/' + work.rows);
    check(work.label === '复制工作内容', '按钮说明是「复制工作内容」');
    check(work.opacity === '0', '复制按钮平时隐藏，鼠标到这一格才露出');
    check(work.sameLine && work.rightOfText && work.inCell,
      '图标浮在格子右上角，不会把长标题挤到下一行：' + JSON.stringify({ sameLine: work.sameLine, rightOfText: work.rightOfText, inCell: work.inCell }));

    await ev(`(() => {
      window.__copied = '';
      document.querySelector('.review-table tbody tr .wk-work .cp-btn').click();
    })()`);
    await settle(300);
    const gotTitle = await ev(`window.__copied`);
    const firstTitle = await ev(`(() => {
      const r = document.querySelector('.review-table tbody tr');
      const link = r.querySelector('.wk-work .wk-link');
      const plan = DATA.plans.find(p => p.id === link.dataset.id);
      return plan ? mdText(plan.title) : '';
    })()`);
    check(gotTitle && gotTitle === firstTitle, '点工作内容的复制图标，复制的是这条安排的标题：' + gotTitle);
    check(await ev(`document.getElementById('modalLayer').hidden`) === true,
      '复制工作内容不会误开编辑弹窗');

    /* 点标题本身仍然进编辑 */
    await ev(`document.querySelector('.review-table tbody tr .wk-work .wk-link').click()`);
    await settle(500);
    check(await ev(`document.getElementById('modalLayer').hidden`) === false,
      '点标题文字仍然打开编辑弹窗（原有交互没被复制按钮抢走）');
    await ev(`closeModal && closeModal({ hard: true })`);
    await settle(300);

    /* ---------------- 3. 按项目经理：两处入口都在 ---------------- */
    await openReview('manager');
    const mgr = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.settle-table tbody tr'));
      return {
        rows: rows.length,
        code: rows.filter(r => r.querySelector('.wk-proj .cp-hover')).length,
        work: rows.filter(r => r.querySelector('.wk-work .cp-btn')).length,
        codeInline: rows.length ? getComputedStyle(rows[0].querySelector('.wk-proj .cp-hover')).cursor : ''
      };
    })()`);
    check(mgr.rows > 0 && mgr.code === mgr.rows && mgr.work === mgr.rows,
      '按项目经理归集里每行也都有编号与工作内容复制：' + JSON.stringify(mgr));
    check(mgr.codeInline === 'pointer', '编号是手型指针，看得出可以点');

    /* ---------------- 4. 深色主题下照样能复制 ---------------- */
    await ev(`(() => { if (typeof applyTheme === 'function') applyTheme('midnight', true); })()`);
    await settle(400);
    const dark = await ev(`(async () => {
      const row = document.querySelector('.settle-table tbody tr');
      const el = row.querySelector('.wk-proj .cp-hover');
      const btn = row.querySelector('.wk-work .cp-btn');
      if (!el || !btn) return { err: '深色主题下入口丢了' };
      window.__copied = '';
      el.click();
      await new Promise(r => setTimeout(r, 120));
      const code = window.__copied;
      window.__copied = '';
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      return { code: code, work: window.__copied, color: getComputedStyle(el).color };
    })()`);
    check(!dark.err && dark.code && dark.code === dark.code.trim() && dark.work,
      '深色主题下编号与工作内容都能复制：' + JSON.stringify({ code: dark.code, work: dark.work }));

    console.log('\n复核表复制入口：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('测试异常：', e && e.message ? e.message : e);
    cleanup();
    process.exit(1);
  }
})();
