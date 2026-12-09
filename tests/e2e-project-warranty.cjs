/* 项目状态：完工后按维保服务期显示「维保中 / 已停保」· 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8815, CDP = 9355;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-project-warranty-'));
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
    ws.onmessage = m => {
      const d = JSON.parse(m.data);
      if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 800) => ev(`new Promise(r => {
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
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const mk = (id, name, status, serviceStart, serviceEnd) => ({
        id, name, code: 'CODE-' + id, status, color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company: '广州农商银行', contact: '陈工', phone: '020-12345678', email: '', address: '' },
        startDate: day(-400), dueDate: day(-60), serviceStart: serviceStart || '', serviceEnd: serviceEnd || '', note: ''
      });
      DATA.projects = [
        mk('in',   '在保项目',   'done',   day(-365), day(30)),
        mk('out',  '超保项目',   'done',   day(-800), day(-10)),
        mk('none', '没填维保期', 'done',   '',        ''),
        mk('wait', '还没到维保', 'done',   day(10),   day(400)),
        mk('run',  '在办项目',   'active', day(-100), day(-10))
      ];
      DATA.plans = []; DATA.logs = []; DATA.events = []; DATA.assets = []; DATA.accounts = [];
      state.view = 'projects'; state.projectView = 'table'; state.projectKeyword = ''; state.projectStatus = 'all';
      render();
    })()`);
    await settle();

    const rows = await ev(`(() => {
      const out = {};
      document.querySelectorAll('.project-table tbody tr').forEach(tr => {
        const btn = tr.querySelector('.proj-open');
        if (!btn) return;
        const tag = tr.querySelector('td:nth-child(4) .tag');
        out[btn.dataset.id] = { text: tag ? tag.textContent.trim() : '', cls: tag ? tag.className : '', title: tag ? tag.title : '' };
      });
      return out;
    })()`);
    check(rows.in && rows.in.text === '维保中' && /tag-green/.test(rows.in.cls), '维保期内的完工项目显示「维保中」（绿）');
    check(rows.in && /维保服务在保，至/.test(rows.in.title), '维保中的 title 带到期日');
    check(rows.out && rows.out.text === '已停保' && /tag-orange/.test(rows.out.cls), '超过维保期的完工项目显示「已停保」（橙）');
    check(rows.out && /已于 .* 到期/.test(rows.out.title), '已停保的 title 说明到期日');
    check(rows.none && rows.none.text === '待补维保期', '没填维保期的完工项目显示「待补维保期」');
    check(rows.wait && rows.wait.text === '待维保', '维保还没开始的完工项目显示「待维保」');
    check(rows.run && rows.run.text === '进行中', '在办项目仍显示「进行中」，不被维保期覆盖');

    const noOld = await ev(`document.querySelector('#content').textContent.indexOf('已结项') < 0`);
    check(noOld, '项目列表不再出现「已结项」');

    /* 编辑弹窗：状态下拉用「已完工」，并说明完工后的显示规则 */
    await ev(`document.querySelector('[data-action="edit-project"][data-id="in"]').click()`);
    await settle();
    const opts = await ev(`(() => {
      const sel = document.querySelector('#formProject [name="status"]');
      const hint = sel.closest('.field').querySelector('.field-hint');
      return { labels: Array.from(sel.options).map(o => o.textContent.trim()), hint: hint ? hint.textContent : '' };
    })()`);
    check(opts.labels.indexOf('已完工') >= 0 && opts.labels.indexOf('已结项') < 0, '状态下拉改为「已完工」，不再出现「已结项」');
    check(/维保中\s*\/\s*已停保/.test(opts.hint), '状态下拉下方说明完工后按维保期显示：' + JSON.stringify(opts).slice(0, 300));
    await ev(`(() => { const b = document.querySelector('#modal [data-action="close-modal"]'); if (b) b.click(); return 1; })()`);
    await settle();

    /* 档案页顶部提示：完工 + 当前维保状态 */
    await ev(`document.querySelector('.proj-open[data-id="out"]').click()`);
    await settle();
    const note = await ev(`(() => { const n = document.querySelector('.closed-note'); return n ? n.textContent : ''; })()`);
    check(/已完工/.test(note) && /已停保/.test(note), '超保项目档案顶部写「已完工 + 已停保」：' + note.trim().slice(0, 60));
    const info = await ev(`(() => {
      const it = Array.from(document.querySelectorAll('#pdInfo .info-item')).find(x => /项目状态/.test(x.textContent));
      return it ? it.textContent.trim() : '';
    })()`);
    check(/已停保/.test(info), '档案信息里的项目状态同步为「已停保」');

    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (error) {
    console.error('测试异常：', error && error.stack ? error.stack : error);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
