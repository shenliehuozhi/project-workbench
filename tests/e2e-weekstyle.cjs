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
    check(s.every(x => x.stripe === '4px'), '日期列左侧 4px 星期色条存在');
    check(s.some(x => /wk-alt/.test(x.cls)) && s.some(x => !/wk-alt/.test(x.cls)), '相邻日期有斑马纹交替');
    check(uniq('bg') >= 2, '不同日期行背景色不再完全相同');
    check(uniq('dowColor') >= 5, '星期文字跟色条同色，放大辨识效果');
    check(s.every(x => x.dowColor !== x.grayInk), '含空白日在内，每天星期简称都用星期色而非灰色兜底');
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

    console.log('\n工作安排日期辨识度回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
