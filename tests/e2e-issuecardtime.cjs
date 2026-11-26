/* 问题看板：「最近」进展带时间戳；「待确认」状态给出明确口径
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8935, CDP = 8950;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-issuecardtime-'));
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

    await ev(`(() => {
      const at = new Date(); at.setHours(10, 32, 0, 0);
      if (at.getTime() > Date.now()) at.setTime(Date.now() - 60000);
      DATA.logs.push({ id: 'qt_cardtime', title: '最近进展时间测试', kind: 'issue', status: 'doing',
        date: todayKey(), projectId: (DATA.projects[0] || {}).id || '', detail: '', solution: '',
        updates: [{ id: 'u1', at: at.getTime(), status: 'doing', text: '近期的SP版本是025P02，可能在明年1-2月', next: '' }] });
      state.view = 'ops'; state.opsTab = 'board'; render();
      return true;
    })()`);

    const card = await ev(`(() => {
      const l = DATA.logs.find(x => x.id === 'qt_cardtime');
      const box = document.querySelector('.ik-card[data-issue-card="qt_cardtime"]');
      const last = box && box.querySelector('.ik-last');
      const t = last && last.querySelector('.lu-time');
      return { last: last ? last.textContent : '', when: t ? t.textContent : '', title: t ? t.title : '',
        expect: followWhen(l.updates[0].at), full: fullStamp(l.updates[0].at) };
    })()`);
    check(card.when === card.expect && card.when.length > 0, '看板卡片「最近」后面显示具体时间：' + card.when);
    check(card.title === card.full, '完整时刻挂在时间戳 title 上：' + card.title);
    check(/最近/.test(card.last) && /025P02/.test(card.last), '时间没有挤掉最近进展正文：' + card.last);

    const wait = await ev(`(() => ({
      dot: (document.querySelector('.ik-dot-waiting') || {}).title || '',
      head: (document.querySelector('.ik-col[data-drop-status="waiting"] .ik-col-head .tag') || {}).title || '',
      hint: (document.querySelector('.hint-bar') || {}).textContent || '',
      label: (document.querySelector('.ik-col[data-drop-status="waiting"] .ik-col-head .tag') || {}).textContent || ''
    }))()`);
    check(wait.label === '待确认' && /等客户/.test(wait.dot) && /确认/.test(wait.dot),
      '待确认圆点给出状态口径：' + wait.dot);
    check(/等客户/.test(wait.head) && /不算解决/.test(wait.hint),
      '列头与提示条解释「待确认」不是已解决');

    console.log('\n问题看板最近时间 / 待确认口径：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
