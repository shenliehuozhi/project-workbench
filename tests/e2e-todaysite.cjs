/* 今日现场卡 · 端到端回归
 * 概览页在「今日议程」下方聚合今天要去的项目：地址 / 设备 / 账号 / 时段，
 * 并支持一键复制成纯文本发给同事。临时数据目录 + 独立端口 + 无头 Chrome。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8991, CDP = 8992;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-todaysite-'));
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
    const id = ++seq; pending.set(id, { res, rej });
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
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 造两条今天的安排：一条挂项目（应出现在现场卡），一条请假（不该出现） */
    const seeded = await ev(`(async () => {
      const d = new Date();
      const key = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      const pid = DATA.projects[0].id;
      DATA.plans = (DATA.plans || []).filter(p => p.date !== key);
      DATA.plans.push({ id:'site-a', date:key, period:'morning', projectId:pid, title:'现场巡检 A', status:'todo', staff:'刘洋' });
      DATA.plans.push({ id:'site-b', date:key, period:'afternoon', projectId:pid, title:'复核 B', status:'todo', staff:'孙浩' });
      DATA.plans.push({ id:'site-leave', date:key, period:'allday', kind:'leave', projectId:'', title:'请假', status:'todo', staff:'周敏' });
      await DB.save(DATA);
      return { key, pid, pname: DATA.projects[0].name, assets: DATA.assets.filter(a=>a.projectId===pid).length,
        accounts: DATA.accounts.filter(a=>a.projectId===pid).length };
    })()`);
    check(seeded.assets > 0 && seeded.accounts > 0, '测试数据就绪：项目已有设备与账号 ' + JSON.stringify(seeded));

    await ev(`(function(){ state.view='dashboard'; render(); return true; })()`);
    await sleep(300);

    const card = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.site-card'));
      const title = Array.from(document.querySelectorAll('.panel-title')).find(x => x.textContent.includes('今日现场'));
      const first = cards[0];
      return {
        title: !!title,
        count: cards.length,
        name: first ? (first.querySelector('.site-name')||{}).textContent : '',
        periods: first ? Array.from(first.querySelectorAll('.tag')).map(t=>t.textContent) : [],
        lines: first ? Array.from(first.querySelectorAll('.site-line')).map(l=>l.textContent.trim()) : [],
        copyBtn: !!document.querySelector('[data-action="copy-site"]')
      };
    })()`);
    check(card.title, '概览页渲染「今日现场」卡片');
    check(card.count === 1, '同一项目当天多条安排只出一张卡（不重复）');
    check(card.name === seeded.pname, '卡片显示项目名：' + card.name);
    check(card.periods.indexOf('上午') >= 0 && card.periods.indexOf('下午') >= 0, '时段标签合并显示：' + JSON.stringify(card.periods));
    check(card.lines.some(x => /设备 \d+ 台/.test(x)), '显示「要带的设备」行');
    check(card.lines.some(x => /账号 \d+ 个/.test(x)), '显示「账号」行');
    check(card.lines.some(x => /路|号|机房|省|市/.test(x)), '显示项目地址行：' + card.lines[0]);
    check(card.copyBtn, '卡片上有复制现场信息按钮');

    /* 复制文本内容正确，且不含账号密码 */
    const txt = await ev(`siteInfoText(${JSON.stringify(seeded.pid)})`);
    check(/【今日现场 · /.test(txt) && txt.includes(seeded.pname), '复制文本带项目名');
    check(/地址：.+/.test(txt), '复制文本带地址');
    check(/设备：.+/.test(txt) && /账号：.+/.test(txt), '复制文本带设备与账号');
    check(/上午/.test(txt) && /下午/.test(txt), '复制文本带时段');
    check(!/密码|credential/i.test(txt), '复制文本不含密码字段');

    /* 没有今天安排时整卡不渲染（不占位） */
    const empty = await ev(`(async () => {
      const keep = DATA.plans.slice();
      DATA.plans = DATA.plans.filter(p => p.date !== ${JSON.stringify(seeded.key)});
      render();
      const has = !!document.querySelector('.site-card');
      DATA.plans = keep; render();
      return has;
    })()`);
    check(empty === false, '今天没有安排时不渲染现场卡');

    /* 点卡片上的项目名必须跳到项目档案详情：曾只改 projectView 没切 state.view，
     * 从概览页点下去等于原地重绘，看起来「没反应」 */
    await ev(`document.querySelector('.site-name').click()`);
    await waitFor(async () => await ev(
      `state.view === 'projects' && state.projectView === 'detail' && state.selectedProjectId === ${JSON.stringify(seeded.pid)}`
    ), '点现场卡项目名跳到项目档案详情');
    const jumped = await ev(`({ view: state.view, pv: state.projectView, id: state.selectedProjectId })`);
    check(jumped.view === 'projects' && jumped.pv === 'detail' && jumped.id === seeded.pid,
      '点现场卡项目名跳到对应项目档案详情：' + JSON.stringify(jumped));

    console.log('\n今日现场卡：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
