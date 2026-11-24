/* 企业微信「通用表格」e2e：
 *   · 标签页旁边有「＋ 新建表格」，点它直接开一张新表，不用改代码；
 *   · 新表选数据源（项目档案 / 工作安排），保存 Webhook 与示例 JSON 后能认列；
 *   · 认不出来的列可以在下拉里手动指定，保存后回显；
 *   · 预览走通用引擎（新建 / 更新 / 跳过），确认后才会真写；
 *   · 自建表可以删除，内置两张表不受影响。
 * 不真的连企业微信：Webhook 用格式合法的假地址，只验证流程与界面。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8875, CDP = 8908;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecomtable-e2e-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const FAKE_URL = 'https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=abcdefghijklmnopqrstuvwx';
const SCHEMA = JSON.stringify({
  schema: {
    f1: { title: '项目编号', type: 'text' },
    f2: { title: '项目名称', type: 'text' },
    f3: { title: '巡检结论', type: 'text' }
  },
  add_records: [{ values: {} }]
});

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
      '--window-size=1600,1000', 'about:blank'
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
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
    await ev(`(() => { state.view = 'data'; render(); })()`);
    /* 内置表是配置加载后才画出来的：等标签栏齐了再断言，别用固定 sleep 赌时序
       （两个内置表 + 「＋ 新建表格」共 3 个按钮；本机首屏要拉配置，给足 30 秒） */
    await waitFor(async () => await ev(`document.querySelectorAll('.wecom-tab').length >= 3`), '企微表标签栏就绪', 30000);

    /* 1. 默认两张内置表 + 新建入口 */
    const tabs0 = await ev(`Array.from(document.querySelectorAll('.wecom-tab')).map(b => b.textContent.trim())`);
    check(tabs0.length === 3, '默认两张表 + 一个「＋ 新建表格」入口：' + tabs0.join(' | '));
    check(/新建表格/.test(tabs0[2] || ''), '「＋ 新建表格」在标签栏里');

    /* 2. 点 + 号建一张新表 */
    await ev(`document.querySelector('[data-action="wecom-table-add"]').click()`);
    await waitFor(async () => await ev(`!!document.getElementById('formWecomTableAdd')`), '新建表弹窗');
    await ev(`(() => {
      const f = document.getElementById('formWecomTableAdd');
      f.querySelector('[name="label"]').value = '巡检记录表';
      f.querySelector('[name="source"]').value = 'project';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`);
    await waitFor(async () => await ev(`document.querySelectorAll('.wecom-tab').length === 4`), '新标签页出现', 8000);
    const tabs1 = await ev(`Array.from(document.querySelectorAll('.wecom-tab')).map(b => b.textContent.trim())`);
    check(/巡检记录表/.test(tabs1.join('|')), '新表出现在标签栏：' + tabs1.join(' | '));
    const active = await ev(`(document.querySelector('.wecom-tab.active') || {}).textContent || ''`);
    check(/巡检记录表/.test(active), '新建后自动切到这张表：' + active.trim());
    const srcVal = await ev(`document.getElementById('wecomSourceSelect').value`);
    const srcDisabled = await ev(`document.getElementById('wecomSourceSelect').disabled`);
    check(srcVal === 'project' && srcDisabled === false, '自建表的数据源可选，当前是项目档案');
    check(await ev(`document.querySelector('[data-action="wecom-table-remove"]') !== null`), '自建表有「删除这张表」按钮');

    /* 3. 保存 Webhook + 示例 JSON → 认列 */
    await ev(`(() => {
      document.getElementById('wecomUrlInput').value = ${JSON.stringify(FAKE_URL)};
      document.getElementById('wecomSchemaInput').value = ${JSON.stringify(SCHEMA)};
    })()`);
    await ev(`document.querySelector('[data-action="wecom-save"]').click()`);
    await waitFor(async () => await ev(`document.querySelectorAll('.wecom-map-row').length === 3`), '列映射出现', 8000);
    const chips = await ev(`Array.from(document.querySelectorAll('.wecom-field')).map(x => x.textContent.trim())`);
    check(chips.length === 3, '三列都识别出来了：' + chips.join(' / '));
    check(chips.some(x => /巡检结论/.test(x) && /未使用/.test(x)), '认不出来的列标成「未使用」，不静默丢弃');

    /* 4. 手动指定列映射：巡检结论 → 备注，保存后回显 */
    await ev(`(() => {
      const s = document.querySelector('[data-wecom-map="f3"]');
      s.value = 'note';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await ev(`document.querySelector('[data-action="wecom-save"]').click()`);
    /* 保存 = 请求 + loadWecomCfg + render 三步。等配置落定还不够，得等字段标签也重绘出来，
       否则会读到重绘前的那一屏（列表里还是「未使用」） */
    await waitFor(async () => await ev(`(wecomCfg && wecomCfg.map && wecomCfg.map.f3) === 'note' &&
      Array.from(document.querySelectorAll('.wecom-field')).some(x => /备注/.test(x.textContent))`), '列映射保存并重绘', 10000);
    const mapVal = await ev(`document.querySelector('[data-wecom-map="f3"]').value`);
    check(mapVal === 'note', '手动映射已保存并回显：f3 → ' + mapVal);
    const chip2 = await ev(`Array.from(document.querySelectorAll('.wecom-field')).map(x => x.textContent.trim()).find(x => /巡检结论/.test(x))`);
    check(/备注/.test(chip2 || ''), '字段标签跟着显示映射后的用途：' + chip2);

    /* 5. 预览：走通用引擎，按项目档案取行，全部为新建，且不真的推送 */
    await ev(`document.querySelector('[data-action="wecom-table-preview"]').click()`);
    await waitFor(async () => await ev(`!!document.querySelector('[data-action="wecom-table-push"]')`), '预览弹窗', 10000);
    const pv = await ev(`({
      title: document.querySelector('.modal-title').textContent.trim(),
      body: document.querySelector('.modal-body').textContent,
      count: document.querySelector('[data-action="wecom-table-push"]').textContent.trim()
    })`);
    check(/巡检记录表/.test(pv.title), '预览标题带表名：' + pv.title);
    check(/本次写/.test(pv.body) && /新建/.test(pv.body), '预览说明新建 / 更新 / 跳过');
    const total = await ev(`DATA.projects.length`);
    check(new RegExp('本次写[^0-9]*' + total).test(pv.body), '预览条数与项目数一致（' + total + ' 条）');
    check(/确认推送这/.test(pv.count), '有确认推送按钮：' + pv.count);

    /* 6. 取消预览不影响任何状态 */
    await ev(`document.querySelector('.modal [data-action="close-modal"]').click()`);
    await settle();

    /* 7. 删除自建表 → 回到两张内置表，且状态文件干净 */
    await ev(`document.querySelector('[data-action="wecom-table-remove"]').click()`);
    await waitFor(async () => await ev(`!document.getElementById('confirmLayer').hidden`), '删除确认');
    await ev(`document.querySelector('[data-action="confirm-ok"]').click()`);
    await waitFor(async () => await ev(`document.querySelectorAll('.wecom-tab').length === 3`), '标签页回到 3 个', 8000);
    const wecomJson = JSON.parse(fs.readFileSync(path.join(DATA, 'wecom.json'), 'utf8'));
    check(Object.keys(wecomJson.tables || {}).length === 0, '删除后配置里不留这张表：' + JSON.stringify(Object.keys(wecomJson.tables || {})));

    /* 8. 服务端表格清单接口 */
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/api/wecom/tables')).json();
    check(Array.isArray(list.tables) && list.tables.length === 2, '接口只回两张内置表');
    check(!!list.sources && list.sources.task && list.sources.project, '接口带上可选数据源清单');
  } catch (e) {
    fail++;
    console.log('ERROR  ' + e.message);
  } finally {
    cleanup();
  }
  console.log('\n通用企微表格 e2e：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})();
