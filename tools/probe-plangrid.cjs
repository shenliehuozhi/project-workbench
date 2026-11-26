/* 表格视图「文字压到隔壁列」的复现与量测（开发自用）。
   构造与用户截图一致的数据（长项目名 + 人员胶囊 + 长工作内容），
   输出每个单元格的盒模型与文字实际范围，判断是「单元格没换行」还是「文字溢出」。
   用法：node tools/probe-plangrid.cjs [width=1000] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '.shots');
const WIDTH = Number(process.argv[2] || 1000);
const PORT = 8991, CDP = 8992;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('timeout ' + label);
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
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, 'server');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=' + WIDTH + ',1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, 'chrome');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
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
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), 'boot', 60000);

    await ev(`(async () => {
      const now = Date.now();
      DATA.projects = [
        { id: 'pa', name: '2026广州农商行ads采购项目43397', code: 'PRJ-43397', color: '#3b82f6', status: 'active',
          client: { company: '广州农商行' }, manager: '张三', staffIds: ['pe1'], createdAt: now, updatedAt: now },
        { id: 'pb', name: '2026易方达基金ADS采购项目44063', code: 'PRJ-44063', color: '#8b5cf6', status: 'active',
          client: { company: '易方达基金' }, manager: '张三', staffIds: ['pe1'], createdAt: now, updatedAt: now },
        { id: 'pc', name: '【2025主力产品】2025广发银行私行上架替换支撑项目287', code: 'PRJ-287', color: '#10b981', status: 'active',
          client: { company: '广发银行' }, manager: '李四', staffIds: ['pe1'], createdAt: now, updatedAt: now }
      ];
      DATA.people = [{ id: 'pe1', name: '徐子君', title: '实施工程师', phone: '', wecom: '', note: '', createdAt: now }];
      const d0 = toKey(addDays(fromKey(todayKey()), -1));
      const d1 = toKey(addDays(fromKey(todayKey()), -2));
      DATA.plans = [
        { id: 'q1', projectId: 'pa', date: d1, period: 'morning', title: '1.粤北人民医院网络不通问题协助排查 2.广州农商行ADS日常问题处理（geoip规则，实际是题目都匹配）',
          status: 'done', staffIds: ['pe1'], createdAt: now,
          feedback: { at: now, note: 'geojp 响应数据包也不对，要避免这种情况，应立即把源IP为0.0.0.0的量做限制，GEOTIP写明细规则', cause: '', supportIds: [] } },
        { id: 'q2', projectId: 'pb', date: d1, period: 'afternoon', title: '方案沟通', status: 'done', staffIds: ['pe1'], createdAt: now,
          feedback: { at: now, note: '已完成线上会议，客户运维 3 人参加，3 个路由分别接回，回注到ADS设备，NTA 做像分析 3 个路由器的量', cause: '', supportIds: [] } },
        { id: 'q3', projectId: 'pc', date: d0, period: 'allday', title: '上架替换项目支持', status: 'todo', staffIds: ['pe1'], createdAt: now }
      ];
      await save();
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table'; render();
      return true;
    })()`);
    await sleep(600);

    /* LEGACY=1 时把旧规则注回去，复现「文字压到隔壁列」的现场，用来确认根因就是这条 */
    if (process.env.LEGACY === '1') {
      await ev(`(() => {
        const s = document.createElement('style');
        s.textContent = '.wk-proj{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--muted);white-space:nowrap}';
        document.head.appendChild(s);
        return true;
      })()`);
      await sleep(200);
    }

    const info = await ev(`(() => {
      const wrap = document.getElementById('weekTableWrap');
      const tb = wrap ? wrap.querySelector('table') : null;
      if (!tb) return { err: 'no table' };
      const f = n => Math.round(n * 10) / 10;
      const rect = el => { const r = el.getBoundingClientRect(); return { l: f(r.left), r: f(r.right), w: f(r.width) }; };
      const rows = Array.from(tb.querySelectorAll('tbody tr')).filter(tr => !tr.classList.contains('wk-group'));
      const row = rows.find(tr => tr.querySelector('td.wk-proj')) || rows[0];
      const cells = Array.from(row.children).map(td => {
        const cs = getComputedStyle(td);
        const o = Object.assign(rect(td), {
          cls: td.className, col: td.dataset.col || '',
          scrollW: td.scrollWidth, clientW: td.clientWidth,
          ws: cs.whiteSpace, wb: cs.wordBreak, ow: cs.overflowWrap, of: cs.overflow
        });
        const inner = td.querySelector('button, .ent-chip, span');
        if (inner) o.inner = rect(inner);
        const txt = Array.from(td.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
        if (txt) { const rg = document.createRange(); rg.selectNodeContents(txt); o.text = rect(rg); }
        return o;
      });
      return {
        winW: window.innerWidth, wrapW: f(wrap.clientWidth), wrapScrollW: wrap.scrollWidth,
        tableW: f(tb.getBoundingClientRect().width), tableMin: getComputedStyle(tb).minWidth,
        layout: getComputedStyle(tb).tableLayout,
        ths: Array.from(tb.querySelectorAll('thead th')).map(th => {
          const cs = getComputedStyle(th);
          return { t: th.textContent, col: th.dataset.col || '', w: f(th.getBoundingClientRect().width), disp: cs.display };
        }),
        cells
      };
    })()`);
    console.log(JSON.stringify(info, null, 1));

    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'probe-plangrid.png'), Buffer.from(shot.data, 'base64'));
    console.log('saved ' + path.join(OUT, 'probe-plangrid.png'));
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    cleanup();
    process.exit(process.exitCode || 0);
  }
})();
