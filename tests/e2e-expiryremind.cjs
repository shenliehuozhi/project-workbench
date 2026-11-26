/* 到期主动提醒 UI e2e：
 * 数据管理 → 企业微信 → 到期提醒卡：群机器人配置（掩码回显）/ 规则保存 / 开关 /
 * 预览弹窗列出真实到期项 / 状态回报。不真发企微外网（推送发送由单测 stub 覆盖）。
 * 临时数据目录 + 独立端口 + 无头 Chrome。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8945, CDP = 8964;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-expiry-ui-'));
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

    /* 造数据：给第一台设备挂一张 20 天后到期的 License；造一条 5 天未更新的待确认事项 */
    const seeded = await ev(`(async () => {
      const d = new Date(); d.setDate(d.getDate() + 20);
      const key = x => x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
      const a = DATA.assets[0];
      a.stoppedAt = ''; a.stage = 'warranty';
      a.licenses = [{ id:'lic-e2e', name:'E2E授权', expireAt:key(d), parsed:{ beginAt:key(new Date()), certId:'E2E-1', licType:'正式' } }];
      DATA.logs.push({ id:'log-e2e', projectId:DATA.projects[0].id, kind:'issue', title:'E2E待确认超时',
        status:'waiting', owner:'测试员', updatedAt: Date.now()-5*86400000, createdAt: Date.now()-5*86400000 });
      await DB.save(DATA);
      return { asset:a.id, lic:a.licenses[0].expireAt };
    })()`);
    check(!!seeded.lic, '测试数据已落库：' + JSON.stringify(seeded));

    /* 配置群机器人（掩码回显） */
    const KEY = 'C'.repeat(50);
    const BOT = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' + KEY;
    const bot = await (await fetch('http://127.0.0.1:' + PORT + '/api/wecom/bot', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: BOT, atMobiles: '13800138000, 13900139000' })
    })).json();
    check(bot.configured && !JSON.stringify(bot).includes(KEY) && /CCCC…CCCC/.test(bot.url), '群机器人配置成功且 key 掩码：' + bot.url);
    check(bot.atMobiles.length === 2, '@手机号已保存：' + JSON.stringify(bot.atMobiles));

    /* 配置提醒规则 */
    const settings = await (await fetch('http://127.0.0.1:' + PORT + '/api/expiry-remind/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, waitDays: 3, time: '08:15', scope: { license: true, waiting: true } })
    })).json();
    check(settings.enabled && settings.time === '08:15' && settings.waitDays === 3, '规则保存成功：' + JSON.stringify(settings));

    /* 状态回报 */
    const st = await (await fetch('http://127.0.0.1:' + PORT + '/api/expiry-remind')).json();
    check(st.configured && st.settings.enabled === true && st.nextRun > 0, '状态回报：已配置 + 已启用 + 下次运行时间');
    check(st.botUrl && !st.botUrl.includes(KEY), '状态回报里的机器人地址是掩码');

    /* 切到数据页，确认卡片渲染 */
    await ev(`(async () => { await loadWecomCfg(); state.view='data'; render(); await new Promise(r=>setTimeout(r,200)); return true; })()`);
    await settle();
    const ui = await ev(`(() => {
      const html = document.getElementById('content').innerHTML;
      return {
        title: /到期主动提醒/.test(html),
        botSave: !!document.querySelector('[data-action="expiry-bot-save"]'),
        toggle: !!document.querySelector('[data-action="expiry-toggle"]'),
        toggleOn: !!(document.querySelector('[data-action="expiry-toggle"]')||{}).checked,
        time: (document.getElementById('expiryTime')||{}).value,
        waitDays: (document.getElementById('expiryWaitDays')||{}).value,
        licChecked: !!(document.getElementById('expiryScopeLic')||{}).checked,
        waitChecked: !!(document.getElementById('expiryScopeWait')||{}).checked,
        preview: !!document.querySelector('[data-action="expiry-preview"]'),
        send: !!document.querySelector('[data-action="expiry-send"]'),
        testBtn: !!document.querySelector('[data-action="expiry-test"]'),
        configured: /已配置/.test(html)
      };
    })()`);
    check(ui.title && ui.botSave && ui.toggle && ui.preview && ui.send && ui.testBtn, '到期提醒卡完整渲染（机器人/规则/预览/推送/测试消息按钮）');
    check(ui.toggleOn && ui.time === '08:15' && String(ui.waitDays) === '3', '卡片回显已保存的开关与时间/阈值');
    check(ui.licChecked && ui.waitChecked && ui.configured, '两类提醒都勾选，机器人显示已配置');

    /* 预览接口：应扫出 E2E 的 License（20天→d30）与待确认（5天→w1） */
    const pv = await (await fetch('http://127.0.0.1:' + PORT + '/api/expiry-remind/preview', { method: 'POST' })).json();
    check(pv.total >= 2 && pv.licenseCount >= 1 && pv.waitingCount >= 1, '预览扫出两类到期项：' +
      JSON.stringify({ total: pv.total, lic: pv.licenseCount, wait: pv.waitingCount, pending: pv.pending }));
    check(pv.items.some(x => x.title === 'E2E授权' && x.tier === 'd30'), 'E2E License 落在 30 天档');
    check(pv.items.some(x => x.title === 'E2E待确认超时' && x.tier === 'w1'), 'E2E 待确认落在超时 1 档');
    check(pv.pending === pv.total, '首次预览全部是新档位');

    /* 点「预览当前到期项」→ 弹窗列出 */
    await ev(`(function(){ document.querySelector('[data-action="expiry-preview"]').click(); return true; })()`);
    await settle(500);
    const modal = await ev(`(() => {
      const m = document.getElementById('modal');
      return m ? { open: m.style.display !== 'none', text: m.textContent } : { open:false, text:'' };
    })()`);
    check(modal.open && /当前到期项预览/.test(modal.text) && /E2E授权/.test(modal.text), '预览弹窗列出到期项');
    await ev(`closeModal && closeModal()`);

    /* 关掉开关 → 无下次运行时间 */
    await ev(`(function(){ const el=document.querySelector('[data-action="expiry-toggle"]'); el.click(); return true; })()`);
    await waitFor(async () => await ev(`(expiryRemindState||{}).settings && expiryRemindState.settings.enabled === false`), '关闭开关写入服务端');
    await settle();
    const off = await ev(`({ nextRun:(expiryRemindState||{}).nextRun, checked:!!(document.querySelector('[data-action="expiry-toggle"]')||{}).checked })`);
    check(!off.nextRun && !off.checked, '关闭后无下次运行时间且开关回显关闭：' + JSON.stringify(off));

    console.log('\n到期提醒 UI：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
