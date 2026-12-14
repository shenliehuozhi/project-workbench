/* 工作安排表格：不同日期的辨识度（星期色条 / 斑马纹 / 状态底色）· 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8808, CDP = 9342;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-weekstyle-'));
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

    // 切到工作安排 → 周 → 表格视图
    await ev(`(() => {
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';
      render();
      return true;
    })()`);

    const s = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr'))
        .filter(r => r.querySelector('td.wk-date'));
      return rows.map(r => {
        const td = r.querySelector('td.wk-date');
        const dowEl = r.querySelector('.wk-date-dow');
        return {
          cls: r.className,
          dow: (r.className.match(/wk-dow-([0-9])/) || [])[1] || '',
          color: getComputedStyle(r).getPropertyValue('--dow-color').trim(),
          bg: getComputedStyle(td).backgroundColor,
          dowColor: getComputedStyle(dowEl).color,
          grayInk: getComputedStyle(r).getPropertyValue('--muted') ? (() => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--muted)'; r.appendChild(probe);
            const c = getComputedStyle(probe).color; probe.remove(); return c;
          })() : '',
          dowWeight: getComputedStyle(dowEl).fontWeight,
          stripe: getComputedStyle(td, '::before').width,
          stripeColor: getComputedStyle(td, '::before').backgroundColor,
          /* 上半部分 2×2：年份/星期标签在上，月日/星期简称在下，中间竖线 */
          layout: (() => {
            const top = td.querySelector('.wk-date-top');
            const year = td.querySelector('.wk-date-year');
            const label = td.querySelector('.wk-date-dow-label');
            const main = td.querySelector('.wk-date-main');
            const yb = year.getBoundingClientRect(), lb = label.getBoundingClientRect();
            const mb = main.getBoundingClientRect(), db = dowEl.getBoundingClientRect();
            return {
              grid: top ? getComputedStyle(top).gridTemplateColumns : '',
              rows: top ? getComputedStyle(top).gridTemplateRows : '',
              lineW: top ? parseFloat(getComputedStyle(top, '::before').width) : 0,
              topRowAligned: Math.abs(yb.top - lb.top) < 6,
              bottomRowAligned: Math.abs(mb.top - db.top) < 6,
              yearAboveMain: yb.bottom < mb.top + 2,
              yearLeftOfLabel: yb.left < lb.left,
              mainLeftOfDow: mb.left < db.left,
              /* 星期简称大字居中在右半栏（红框位置），不是贴在"星期"二字下方的小字 */
              dowCenteredInRightHalf: (() => {
                const cellW = td.getBoundingClientRect().width;
                const half = cellW / 2;
                const dowMid = (db.left + db.right) / 2 - td.getBoundingClientRect().left;
                return dowMid > half && Math.abs(dowMid - (half + cellW / 4)) < cellW * 0.18;
              })(),
              yearText: year.textContent,
              labelText: label.textContent,
              dowText: dowEl.textContent.trim(),
              mainFont: parseFloat(getComputedStyle(main).fontSize),
              dowFont: parseFloat(getComputedStyle(dowEl).fontSize),
              noOverflow: [year, label, main, dowEl].every(x => x.scrollWidth <= x.clientWidth + 1)
            };
          })()
        };
      });
    })()`);
    const uniq = key => Array.from(new Set(s.map(x => x[key]))).length;

    check(s.length === 7, '一周表格有 7 个日期行');
    check(s.every(x => /^[0-9]$/.test(x.dow)), '每行都带 wk-dow-0..6 星期标识');
    check(uniq('color') >= 5, '周一到周日有 5 种以上不同色条色');
    check(uniq('stripeColor') >= 5, '色条实际渲染出 5 种以上颜色');
    check(s.every(x => x.stripe === (/wk-today/.test(x.cls) ? '6px' : '4px')),
      '日期列左侧星期色条 4px（今天行加粗到 6px 并用主色）');
    check(s.some(x => /wk-alt/.test(x.cls)) && s.some(x => !/wk-alt/.test(x.cls)), '相邻日期有斑马纹交替');
    check(uniq('bg') >= 2, '不同日期行背景色不再完全相同');
    check(uniq('dowColor') >= 5, '星期文字跟色条同色，放大辨识效果');
    check(s.every(x => x.dowColor !== x.grayInk), '含空白日在内，每天星期都用星期色而非灰色兜底');
    check(s.some(x => /wk-today/.test(x.cls)), '今天那一行有 wk-today 高亮');
    check(s.every(x => x.layout.topRowAligned && x.layout.bottomRowAligned), '年份/星期标签同一行、月日/星期简称同一行');
    check(s.every(x => x.layout.yearAboveMain), '年份在上、月日在下');
    check(s.every(x => x.layout.yearLeftOfLabel && x.layout.mainLeftOfDow), '日期在左半、星期在右半');
    check(s.every(x => /^\d+(\.\d+)?px \d+(\.\d+)?px$/.test(x.layout.grid)), '日期列上半部分拆成等宽两栏');
    check(s.every(x => x.layout.lineW >= 1), '两栏之间有竖线分隔');
    check(s.every(x => /^\d{4}$/.test(x.layout.yearText)), '左上显示四位年份');
    check(s.every(x => x.layout.labelText === '星期'), '右上显示「星期」标签');
    check(s.every(x => x.layout.mainFont >= 14 && x.layout.dowFont >= 14), '日期与星期字体放大到 14px 以上');
    check(s.every(x => x.layout.dowFont >= 28), '星期简称放大到 28px 以上（用户手写大字的效果）');
    check(s.every(x => x.layout.dowCenteredInRightHalf), '星期简称大字居中在右半栏（红框位置），不再贴"星期"下方');
    check(s.every(x => x.layout.noOverflow), '放大后四格文字都不溢出');
    const wed = s.find(x => x.dow === '2');
    const thu = s.find(x => x.dow === '3');
    check(!!wed && Number(wed.dowWeight) <= 500 && !!thu && wed.dowColor !== thu.dowColor,
      '星期简称不加粗（字重≤500），星期三仍用红色区分、其余六天各自星期色');

    /* 表格框按可视区铺满：内容少时行高均分，下方不再留一大片空白 */
    const fill = await ev(`(() => {
      const wrap = document.getElementById('weekTableWrap');
      const content = document.getElementById('content');
      if (!wrap || !content) return null;
      const wr = wrap.getBoundingClientRect(), cr = content.getBoundingClientRect();
      const rows = Array.from(wrap.querySelectorAll('.week-table tbody tr'));
      const table = wrap.querySelector('.week-table');
      return {
        wrapH: Math.round(wr.height), contentH: Math.round(cr.height),
        bottomGap: Math.round(cr.bottom - wr.bottom),
        tableH: Math.round(table.getBoundingClientRect().height),
        rowH: Math.round(rows[0] ? rows[0].getBoundingClientRect().height : 0),
        rowNH: rows.length,
        cssHeight: getComputedStyle(wrap).height
      };
    })()`);
    check(fill && fill.bottomGap < 40, '表格框铺到内容区底部，下方空白很小：' + JSON.stringify(fill && { gap: fill.bottomGap, wrapH: fill.wrapH, contentH: fill.contentH }));
    check(fill && fill.tableH >= fill.wrapH - 2, '表格高度撑满框（内容少时行高均分）：' + JSON.stringify(fill && { tableH: fill.tableH, wrapH: fill.wrapH }));

    /* 跨日区分靠「按天交替的底色块」，不靠画粗线：同天多行共用一个底色，换天才换档。
       色块必须是冷调（蓝分量不低于红分量），中性灰在明亮界面里会显脏。 */
    const dayTint = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.week-table tbody tr')).filter(r =>
        !r.classList.contains('wk-group') && !r.classList.contains('wk-today') &&
        !r.classList.contains('wk-weekend') && !r.classList.contains('wk-holiday') && !r.classList.contains('wk-makeup'));
      const bg = r => r ? getComputedStyle(r.querySelector('td:not(.wk-date)')).backgroundColor : '';
      const rgb = s => {
        const n = (String(s).match(/[\\d.]+/g) || []).slice(0, 3).map(Number);
        if (n.length !== 3) return [255, 255, 255];
        return n[0] <= 1 ? n.map(v => v * 255) : n;
      };
      const dist = (a, b) => {
        const x = rgb(a), y = rgb(b);
        return Math.round(Math.sqrt(Math.pow(x[0] - y[0], 2) + Math.pow(x[1] - y[1], 2) + Math.pow(x[2] - y[2], 2)));
      };
      const alt = rows.find(r => r.classList.contains('wk-alt'));
      const plain = rows.find(r => !r.classList.contains('wk-alt'));
      const alts = rows.filter(r => r.classList.contains('wk-alt'));
      const td = alt && alt.querySelector('td:not(.wk-date)');
      const ac = rgb(bg(alt));
      return {
        altBg: bg(alt), plainBg: bg(plain),
        diff: dist(bg(alt), bg(plain)),
        cool: ac[2] >= ac[0],
        topWidth: td ? getComputedStyle(td).borderTopWidth : '',
        altRows: alts.length,
        sameColor: alts.length < 2 || alts.every(r => bg(r) === bg(alts[0]))
      };
    })()`);
    check(dayTint && dayTint.diff >= 12 && dayTint.cool,
      '跨日底色交替且是冷调浅蓝，不发灰：' + JSON.stringify(dayTint));
    check(dayTint && dayTint.topWidth !== '2px' && dayTint.sameColor,
      '不加粗分隔线，同一天多行共用同一底色：' + JSON.stringify(dayTint));

    /* 内容很多时仍可滚动：框高固定，表格比框高，行高回到自然高度不被压扁 */
    /* 点日期 / 星期就看这一天的整天：和顶栏「看今天」同一个弹窗 */
    const dateClick = await ev(`(async () => {
      const td = document.querySelector('.week-table tbody td.wk-date');
      if (!td) return null;
      const top = td.querySelector('.wk-date-top');
      const date = top.dataset.date || '';
      const cs = getComputedStyle(top);
      top.click();
      await new Promise(r => setTimeout(r, 300));
      const body = document.querySelector('#modal [data-daily], #modalLayer [data-daily]');
      const head = document.querySelector('#modal .modal-head, #modalLayer .modal-head');
      const out = { action: top.dataset.action, date, cursor: cs.cursor, title: top.title,
        open: !document.getElementById('modalLayer').hidden,
        modalDate: body ? body.dataset.daily : '',
        headText: head ? head.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) : '' };
      closeModal();
      return out;
    })()`);
    check(dateClick && dateClick.action === 'daily' && dateClick.cursor === 'pointer',
      '日期列整块（日期 + 星期）是可点的入口：' + JSON.stringify(dateClick && { action: dateClick.action, cursor: dateClick.cursor }));
    check(dateClick && dateClick.open && dateClick.modalDate === dateClick.date,
      '点日期 / 星期打开的就是这一天的整天小结：' + JSON.stringify(dateClick && { date: dateClick.date, modalDate: dateClick.modalDate, head: dateClick.headText }));
    check(dateClick && /看 .* 整天/.test(dateClick.title || ''),
      '悬停提示写清点它是看整天：' + (dateClick && dateClick.title));

    const many = await ev(`(() => {
      const wrap = document.getElementById('weekTableWrap');
      const tbody = wrap.querySelector('tbody');
      const row = tbody.querySelector('tr');
      if (!row) return null;
      const clone = () => { const r = row.cloneNode(true); r.classList.remove('wk-today'); return r; };
      for (let i = 0; i < 16; i++) tbody.appendChild(clone());
      const table = wrap.querySelector('.week-table');
      const out = {
        wrapH: Math.round(wrap.getBoundingClientRect().height),
        tableH: Math.round(table.getBoundingClientRect().height),
        scrollable: wrap.scrollHeight > wrap.clientHeight + 2,
        rowH: Math.round(row.getBoundingClientRect().height)
      };
      return out;
    })()`);
    check(many && many.scrollable && many.tableH > many.wrapH && many.rowH >= 40,
      '内容多时框高固定、表格可滚、行高不被压扁：' + JSON.stringify(many));

    console.log('\n工作安排日期辨识度回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
