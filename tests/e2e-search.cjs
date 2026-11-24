/* 搜索框 · 中文输入法（IME）回归
 * 问题背景：组合期间每次按键都会触发 input，若立即 render() 重建 DOM，
 * 输入法会话被打断，表现为「输入框无法输入文字」。
 * 本脚本用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8802, CDP = 9336;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ime-'));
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    const inject = () => `(() => {
      const el = document.getElementById('projectSearch');
      if (el) { el.focus(); el.value = ''; try { el.setSelectionRange(0,0); } catch(e){} }
      state.view = 'projects'; state.projectKeyword = '';
      DATA.projects = ['莲湾中心医院安全设备采购','松山湖材料实验室','广州农商银行迁移'].map((name,i) => ({
        id: 'p'+i, name, code: 'CODE-'+i, status: 'active', color: '#3b82f6',
        manager: '', managerPhone: '', client: { company:'', contact:'', phone:'', email:'', address:'' },
        startDate: '', dueDate: '', note: ''
      }));
      render();
      const cur = document.getElementById('projectSearch');
      if (cur) cur.focus();
      return !!cur;
    })()`;
    check(await ev(inject()), '项目档案页搜索框存在且可聚焦');

    /* 1. 普通输入（非输入法） */
    await send('Input.insertText', { text: '莲湾' });
    await settle();
    const a = await ev(`(() => { const el = document.getElementById('projectSearch');
      return { value: el && el.value, kw: state.projectKeyword, items: document.querySelectorAll('.project-table tbody tr').length }; })()`);
    check(a.value === '莲湾' && a.kw === '莲湾' && a.items === 1, '普通输入：关键词与列表筛选同步更新');

    /* 2. 输入法组合期间：input 事件带 isComposing=true，不能重绘输入框 */
    await ev(inject());
    const mid = await ev(`(() => {
      const cur = document.getElementById('projectSearch');
      cur.focus(); cur.setAttribute('data-probe', 'keep'); cur.value = 'lian';
      cur.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'lian' }));
      const after = document.getElementById('projectSearch');
      return { survived: !!after && after.getAttribute('data-probe') === 'keep' };
    })()`);
    check(mid.survived, '输入法组合期间不重建输入框（IME 会话不被打断）');

    /* 3. 组合文本显示 → 选字上屏 → 关键词/筛选/焦点全部正常 */
    await ev(inject());
    await send('Input.imeSetComposition', {
      text: 'lian', selectionStart: 4, selectionEnd: 4, replacementStart: 0, replacementEnd: 0
    });
    await settle();
    const live = await ev(`({ value: (document.getElementById('projectSearch') || {}).value || '' })`);
    check(live.value === 'lian', '组合中的拼音显示在输入框内');
    await send('Input.insertText', { text: '莲' });
    await settle();
    const done = await ev(`(() => { const el = document.getElementById('projectSearch');
      return { value: el && el.value, kw: state.projectKeyword,
        active: document.activeElement && document.activeElement.id,
        items: document.querySelectorAll('.project-table tbody tr').length }; })()`);
    check(done.value === '莲' && done.kw === '莲' && done.items === 1 && done.active === 'projectSearch',
      '选字上屏后关键词、筛选、焦点都正常');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n搜索框 IME 回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
