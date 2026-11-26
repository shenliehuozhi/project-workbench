/* 数据管理页布局 e2e：分组标题 / 卡片铺满宽度 / 不溢出视口 / 不再限制 900px
 * 用临时数据目录 + 独立端口 + 无头 Chrome（1600 宽），纯前端断言。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8869, CDP = 8902;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-layout-e2e-'));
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined'`), '页面数据就绪');
    /* 数据比事件绑定早：不等 boot 完，表单提交 / 按钮点击会走原生行为 */
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);
    await ev(`(async () => { state.view = 'data'; render(); await new Promise(r => setTimeout(r, 600)); })()`);

    /* 1. 分组标题 */
    const secs = await ev(`Array.from(document.querySelectorAll('.data-sec h2')).map(h => h.textContent.trim())`);
    check(secs.length >= 6, '数据管理分成 ' + secs.length + ' 组：' + secs.join(' / '));
    check(/企业微信同步/.test(secs.join(',')) && /备份与恢复/.test(secs.join(',')), '分组覆盖企业微信同步与备份恢复');
    check(secs[secs.length - 1] === '危险操作', '清空数据单独放在最后的「危险操作」组');

    /* 2. 栅格铺满、不再限宽 */
    const grid = await ev(`(() => {
      const g = document.querySelector('.data-grid');
      const cs = getComputedStyle(g);
      const content = document.querySelector('.content').getBoundingClientRect();
      /* flex 布局没有 gridTemplateColumns，用「同一行里出现多少个不同的左边界」数出列数 */
      const tops = {};
      Array.from(document.querySelectorAll('.data-grid > .data-card')).forEach(c => {
        const r = c.getBoundingClientRect(); const k = Math.round(r.top);
        (tops[k] = tops[k] || new Set()).add(Math.round(r.left));
      });
      const cols = Math.max.apply(null, Object.keys(tops).map(k => tops[k].size));
      return { cols: cols, display: cs.display, maxW: cs.maxWidth,
        w: Math.round(g.getBoundingClientRect().width), contentW: Math.round(content.width) };
    })()`);
    check(grid.maxW === 'none', '卡片栅格不再限制 max-width（原 900px）：' + grid.maxW);
    check(grid.cols >= 2, '宽屏下并排排列：' + grid.cols + ' 列（' + grid.display + '）');
    check(grid.w > grid.contentW - 90, '栅格铺满内容区：' + grid.w + ' / ' + grid.contentW);

    /* 3. 不溢出、不重叠 */
    const box = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.data-grid > .data-card'));
      const g = document.querySelector('.data-grid').getBoundingClientRect();
      const right = Math.max.apply(null, cards.map(c => c.getBoundingClientRect().right));
      const left = Math.min.apply(null, cards.map(c => c.getBoundingClientRect().left));
      return { n: cards.length, right: Math.round(right), left: Math.round(left),
        gridRight: Math.round(g.right), gridLeft: Math.round(g.left), vw: innerWidth,
        over: cards.filter(c => c.getBoundingClientRect().right > g.right + 1).map(c => (c.querySelector('h3') || {}).textContent) };
    })()`);
    check(box.over.length === 0, '所有卡片都在栅格内，没有横向溢出：' + box.over.join('、'));
    check(box.right <= box.vw && box.left >= 0, '卡片左右边界都在视口内：' + box.left + '~' + box.right + ' / ' + box.vw);

    /* 4. 一行的卡片铺满整行（不留右侧空洞） */
    const rows = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.data-grid > .data-card'));
      const byY = {};
      cards.forEach(c => { const r = c.getBoundingClientRect(); const k = Math.round(r.top);
        const row = byY[k] = byY[k] || { left: r.left, right: r.right, n: 0 };
        row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right); row.n++; });
      const g = document.querySelector('.data-grid').getBoundingClientRect();
      return { rows: Object.keys(byY).sort((a, b) => a - b)
          .map(k => ({ n: byY[k].n, ext: Math.round(byY[k].right - byY[k].left) })),
        gridW: Math.round(g.width) };
    })()`);
    const shortRows = rows.rows.filter(r => r.ext < rows.gridW - 2);
    check(shortRows.length === 0, '每一行卡片都铺满，未出现整列空洞：' +
      JSON.stringify(rows.rows.map(r => r.n + '张/' + r.ext)) + ' 栅格 ' + rows.gridW);

    /* 5. 关键卡片还在（改动没丢内容） */
    const titles = await ev(`Array.from(document.querySelectorAll('.data-card h3')).map(h => h.textContent.replace(/\\s+/g,' ').trim())`);
    ['企业微信', '完整备份与恢复', '仅记录导出（JSON）', '工时结算导出', '示例数据', '节假日与调休',
     '设备公钥', '地图选点', 'Markdown 截图文件', '凭据加密', '关联自检', '数据库（SQLite）',
     '数据存储说明', '清空数据'].forEach(t => {
      check(titles.some(x => x.indexOf(t) >= 0), '卡片仍在：' + t);
    });

    /* 旧格式记录导入卡片已撤掉，但 JSON 记录导出现在配了正规导入入口 */
    const legacyImport = await ev(`({
      title: Array.from(document.querySelectorAll('.data-card h3')).some(h => /旧格式记录导入/.test(h.textContent)),
      btn: !!document.querySelector('[data-action="import"]'),
      file: !!document.getElementById('importFile')
    })`);
    check(!legacyImport.title && !legacyImport.btn && !legacyImport.file,
      '旧格式记录导入卡片 / 按钮 / 隐藏文件输入已删除：' + JSON.stringify(legacyImport));
    const jsonImport = await ev(`({
      card: Array.from(document.querySelectorAll('.data-card h3')).some(h => /仅记录导出（JSON）/.test(h.textContent)),
      btn: !!document.querySelector('.data-card [data-action="import-json"]'),
      file: !!document.getElementById('importJson'),
      accept: (document.getElementById('importJson') || {}).accept || ''
    })`);
    check(jsonImport.card && jsonImport.btn && jsonImport.file && /json/i.test(jsonImport.accept),
      'JSON 导出卡里补上了导入按钮和隐藏文件选择框：' + JSON.stringify(jsonImport));

    /* 6. 窄屏回落单列且不溢出 */
    await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 1, mobile: false });
    await settle();
    const narrow = await ev(`(() => {
      const g = document.querySelector('.data-grid').getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.data-grid > .data-card'));
      const right = Math.max.apply(null, cards.map(c => c.getBoundingClientRect().right));
      const full = cards.every(c => c.getBoundingClientRect().width > g.width - 2);
      return { full: full, right: Math.round(right), vw: innerWidth };
    })()`);
    check(narrow.full, '窄屏（760px）回落单列，每张卡都占满整行');
    check(narrow.right <= narrow.vw + 1, '窄屏下也没有横向溢出：' + narrow.right + ' / ' + narrow.vw);
  } catch (e) {
    fail++;
    console.log('ERROR  ' + e.message);
  } finally {
    cleanup();
  }
  console.log('\n数据管理布局 e2e：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})();
