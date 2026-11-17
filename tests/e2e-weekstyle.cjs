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
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成');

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
          stripe: getComputedStyle(td, '::before').width,
          stripeColor: getComputedStyle(td, '::before').backgroundColor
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
    check(s.some(x => /wk-today/.test(x.cls)), '今天那一行有 wk-today 高亮');

    console.log('\n工作安排日期辨识度回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
