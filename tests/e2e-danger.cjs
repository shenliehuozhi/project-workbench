/* 危险操作闸门 e2e：
 *   · 没有完整备份时「清空数据 / 载入示例数据」必须被拦下，数据一个字都不许动；
 *   · 有备份后仍要手打确认文字，按钮才可用；
 *   · 校验通过后才真正清空 / 载入示例。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，纯前端断言。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8873, CDP = 8906;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-danger-e2e-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects.length > 0`), '示例数据就绪');
    /* 数据比事件绑定早：不等 boot 完，表单提交 / 按钮点击会走原生行为 */
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);
    await ev(`(async () => { state.view = 'data'; render(); await new Promise(r => setTimeout(r, 900)); })()`);

    /* 1. 没有备份：卡片上直接写清楚，且按钮点了也不动数据 */
    const note0 = await ev(`document.getElementById('dangerBackupNote').textContent.trim()`);
    check(/没有完整备份/.test(note0), '危险操作卡片提示当前没有完整备份：' + note0);

    const before = await ev(`DATA.projects.length`);
    await ev(`document.querySelector('[data-action="clear"]').click()`);
    await waitFor(async () => await ev(`!document.getElementById('confirmLayer').hidden`), '拦截弹窗出现');
    const blocked = await ev(`({
      title: document.getElementById('confirmTitle').textContent.trim(),
      body: document.getElementById('confirmBody').textContent,
      hasInput: !document.getElementById('confirmCheck').hidden,
      okText: document.getElementById('confirmOk').textContent.trim()
    })`);
    check(/没有备份/.test(blocked.title), '标题明确「没有备份，已阻止」：' + blocked.title);
    check(/完整备份/.test(blocked.body) && /附件/.test(blocked.body), '正文解释清楚缺什么、该先做什么');
    check(blocked.hasInput === false, '被拦下时不再要用户输入确认文字（根本不让继续）');
    await ev(`document.querySelector('[data-action="confirm-ok"]').click()`);
    await settle();
    check(await ev(`DATA.projects.length`) === before, '被拦下后数据没有变化（' + before + ' 个项目仍在）');
    check(await ev(`document.getElementById('confirmLayer').hidden === true`), '弹窗可以正常关掉');

    /* 2. 造一份「服务端完整备份」，卡片提示应变成可用 */
    const fullDir = path.join(DATA, 'full-backups');
    fs.mkdirSync(fullDir, { recursive: true });
    fs.writeFileSync(path.join(fullDir, 'workbench-full-20261120.zip'), 'fake-backup');
    await ev(`backupFactsCache = null; loadDangerGuardNote()`);
    await waitFor(async () => await ev(`/可用备份/.test(document.getElementById('dangerBackupNote').textContent)`), '备份状态重新载入');
    const note1 = await ev(`document.getElementById('dangerBackupNote').textContent.trim()`);
    check(/可用备份/.test(note1), '有完整备份后卡片改为显示可用备份：' + note1);

    /* 3. 有备份：要手打确认文字，按钮在输入一致前是禁用的 */
    await ev(`document.querySelector('[data-action="clear"]').click()`);
    await waitFor(async () => await ev(`!document.getElementById('confirmLayer').hidden`), '二次确认弹窗出现');
    const gate = await ev(`({
      hasInput: !document.getElementById('confirmCheck').hidden,
      disabled: document.getElementById('confirmOk').disabled,
      label: document.getElementById('confirmCheckLabel').textContent.trim(),
      body: document.getElementById('confirmBody').textContent
    })`);
    check(gate.hasInput === true, '出现「手打确认文字」输入框');
    check(gate.disabled === true, '没输入之前确认按钮是禁用的');
    check(/清空全部数据/.test(gate.label), '提示要输入的具体文字：' + gate.label);
    check(/可用备份/.test(gate.body), '确认框里显示这次能退回哪份备份');

    /* 回车也不能绕过 */
    await ev(`(() => { const OK = document.getElementById('confirmOk'); OK.disabled = false; OK.click(); })()`);
    await settle();
    check(await ev(`DATA.projects.length`) === before, '禁用按钮被脚本强行点亮后，校验仍然拦住（没清空）');
    check(await ev(`!document.getElementById('confirmLayer').hidden`), '校验没过时弹窗不关');

    /* 输错一次：仍旧不放行 */
    await ev(`(() => { const i = document.getElementById('confirmCheckInput'); i.value = '清空'; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await settle();
    check(await ev(`document.getElementById('confirmOk').disabled === true`), '输入不完整时按钮仍禁用');
    check(await ev(`DATA.projects.length`) === before, '输错时数据仍未被清空');

    /* 输对：按钮可用，点下去才真正清空 */
    await ev(`(() => { const i = document.getElementById('confirmCheckInput'); i.value = '清空全部数据'; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await settle();
    check(await ev(`document.getElementById('confirmOk').disabled === false`), '输入一致后按钮变为可用');
    await ev(`document.getElementById('confirmOk').click()`);
    await waitFor(async () => await ev(`DATA.projects.length === 0`), '数据清空生效', 8000);
    check(await ev(`DATA.plans.length === 0 && DATA.people.length === 0`), '清空是整批生效（安排 / 人员一起清）');

    /* 4. 载入示例数据同样要过闸门 */
    await ev(`render()`);
    await settle();
    await ev(`document.querySelector('[data-action="reseed"]').click()`);
    await waitFor(async () => await ev(`!document.getElementById('confirmLayer').hidden`), '载入示例确认弹窗');
    const seedGate = await ev(`({
      hasInput: !document.getElementById('confirmCheck').hidden,
      disabled: document.getElementById('confirmOk').disabled,
      label: document.getElementById('confirmCheckLabel').textContent.trim()
    })`);
    check(seedGate.hasInput === true && seedGate.disabled === true, '载入示例数据也要手打确认，且先禁用');
    check(/载入示例数据/.test(seedGate.label), '提示文字是「载入示例数据」');
    await ev(`(() => { const i = document.getElementById('confirmCheckInput'); i.value = '载入示例数据'; i.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await settle();
    await ev(`document.getElementById('confirmOk').click()`);
    await waitFor(async () => await ev(`DATA.projects.length > 0`), '示例数据载入生效', 8000);
    check(true, '校验通过后示例数据正常载入');
  } catch (e) {
    fail++;
    console.log('ERROR  ' + e.message);
  } finally {
    cleanup();
  }
  console.log('\n危险操作闸门 e2e：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})();
