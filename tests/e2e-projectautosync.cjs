/* 项目信息表「自动同步」UI e2e：
 * 数据管理 → 企业微信 → 项目信息表标签，出现自动同步开关 / 方式选择 / 立即同步按钮；
 * 开关与方式切换写进服务端设置接口，页面状态与下次运行时间跟着更新。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不真发企微外网（不点「立即同步」的写入）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8943, CDP = 8962;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projauto-ui-'));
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
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 先配置项目信息表（Webhook + schema），否则配置卡只有「新建表格」 */
    const KEY = 'B'.repeat(60);
    const WEBHOOK = 'https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=' + KEY;
    const SCHEMA = { schema: {
      fCode: { title: '项目编号', type: 'text' }, fName: { title: '项目名称', type: 'text' },
      fClient: { title: '客户名称', type: 'text' }, fManager: { title: '项目经理', type: 'user' }
    }, add_records: [] };
    const cfg = await (await fetch('http://127.0.0.1:' + PORT + '/api/wecom?table=project', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: WEBHOOK, schema: JSON.stringify(SCHEMA) })
    })).json();
    check(cfg.configured && cfg.hasSchema, '项目表 Webhook 与字段配置成功');

    /* 切到数据管理 → 企业微信 → 项目信息表标签
       render() 在数据页会异步 loadWecomCfg，等它回来再断言，否则手动设的标签会被冲掉 */
    await ev(`(async () => {
      await loadWecomCfg();
      state.view = 'data'; wecomActiveTable = 'project';
      wecomCfg = wecomTableCfg('project') || null;
      render();
      await new Promise(r => setTimeout(r, 200));
      return true;
    })()`);
    await settle();
    const ui = await ev(`(() => {
      const html = document.getElementById('content').innerHTML;
      return {
        title: /项目信息表同步/.test(html),
        toggle: !!document.querySelector('[data-action="wecom-project-auto-toggle"]'),
        mode: !!document.getElementById('wecomProjectSyncMode'),
        run: !!document.querySelector('[data-action="wecom-project-auto-run"]'),
        clear: !!document.querySelector('[data-action="wecom-project-clear"]'),
        autoOn: !!(document.querySelector('[data-action="wecom-project-auto-toggle"]') || {}).checked,
        modeDisabled: (document.getElementById('wecomProjectSyncMode') || {}).disabled
      };
    })()`);
    check(ui.title && ui.toggle && ui.mode && ui.run,
      '项目信息表同步卡出现自动同步开关、方式选择、立即同步按钮：' + JSON.stringify(ui));
    check(!ui.autoOn && ui.modeDisabled, '默认关闭自动同步，方式选择禁用');

    /* 打开开关：写设置接口，页面回读后方式可选 */
    await ev(`document.querySelector('[data-action="wecom-project-auto-toggle"]').click(); true`);
    await waitFor(async () => await ev(`!!(document.querySelector('[data-action="wecom-project-auto-toggle"]') || {}).checked &&
      !(document.getElementById('wecomProjectSyncMode') || {}).disabled`), '开关打开后方式可选');
    const opened = await ev(`({ state: (wecomProjectState || {}).settings, toast: (document.getElementById('toast') || {}).textContent })`);
    check(opened.state && opened.state.auto === true, '打开开关后服务端设置 auto=true：' + JSON.stringify(opened.state));

    /* 切到「每天定时」：写 mode，出现执行时间与下次运行 */
    await ev(`(() => { const s = document.getElementById('wecomProjectSyncMode'); s.value = 'daily'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await waitFor(async () => await ev(`(wecomProjectState || {}).settings && wecomProjectState.settings.mode === 'daily'`), '每天模式写入服务端');
    await settle();
    const daily = await ev(`({
      mode: (wecomProjectState || {}).settings.mode,
      timeInput: !!document.getElementById('wecomProjectSyncTime'),
      saveTime: !!document.querySelector('[data-action="wecom-project-sync-save-time"]'),
      nextRun: (wecomProjectState || {}).nextRun,
      desc: document.getElementById('content').textContent
    })`);
    check(daily.mode === 'daily' && daily.timeInput && daily.saveTime,
      '每天模式出现执行时间输入与保存按钮：' + JSON.stringify({ mode: daily.mode, timeInput: daily.timeInput, saveTime: daily.saveTime }));
    check(daily.nextRun > Date.now() && /下次约/.test(daily.desc), '每天模式显示下次运行时间');

    /* 保存执行时间 */
    await ev(`(() => { const i = document.getElementById('wecomProjectSyncTime'); i.value = '07:45'; return true; })()`);
    await ev(`document.querySelector('[data-action="wecom-project-sync-save-time"]').click(); true`);
    await waitFor(async () => await ev(`(wecomProjectState || {}).settings && wecomProjectState.settings.time === '07:45'`), '执行时间写入服务端');
    const timed = await ev(`({ time: (wecomProjectState || {}).settings.time })`);
    check(timed.time === '07:45', '执行时间保存成功：' + JSON.stringify(timed));

    /* 服务端接口直接校验：设置落库、状态回报 */
    const api = await (await fetch('http://127.0.0.1:' + PORT + '/api/wecom/project/settings', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto: true, mode: 'weekly', time: '21:00' })
    })).json();
    check(api.auto === true && api.mode === 'weekly' && api.time === '21:00', '设置接口接受 weekly + 时间：' + JSON.stringify(api));
    const st = await (await fetch('http://127.0.0.1:' + PORT + '/api/wecom/project')).json();
    check(st.settings && st.settings.mode === 'weekly' && new Date(st.nextRun).getDay() === 0,
      '状态接口回报每周日的下次运行时间：' + JSON.stringify({ mode: st.settings.mode, nextRun: new Date(st.nextRun).toLocaleString('zh-CN') }));

    /* 关掉开关：方式再次禁用 */
    await ev(`(() => { state.view='data'; wecomActiveTable='project'; wecomCfg=wecomTableCfg('project')||null; render();
      const el = document.querySelector('[data-action="wecom-project-auto-toggle"]'); el.click(); return true; })()`);
    await waitFor(async () => await ev(`(wecomProjectState || {}).settings && (wecomProjectState || {}).settings.auto === false`), '关闭开关写入服务端');
    await settle();
    const closed = await ev(`({ disabled: (document.getElementById('wecomProjectSyncMode') || {}).disabled,
      nextRun: (wecomProjectState || {}).nextRun })`);
    check(closed.disabled && !closed.nextRun, '关闭后方式禁用且无下次运行时间：' + JSON.stringify(closed));

    console.log('\n项目信息表自动同步 UI：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
