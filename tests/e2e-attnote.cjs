/* 交付物备注回归：上传后在文件行上就地写备注（回车 / 移开焦点保存）。
 * 临时目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8823, CDP = 9357;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-attnote-'));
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

    /* 注入隔离数据 + 进入项目详情 */
    const seeded = await ev(`(() => {
      const at = Date.now();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '防火墙割接', code: 'FW-01', status: 'active', manager: '陈磊',
          managerId: 'pe1', startDate: '2026-11-01', dueDate: '2026-11-30', note: '' }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], tickets: [], assets: [], attachments: [], knowledge: [],
        events: [], accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true
      }));
      state.view = 'projects'; state.selectedProjectId = 'p1'; state.projectView = 'detail';
      render();
      return !!(document.querySelector('[data-att-box][data-att-type="project"][data-att-id="p1"]'));
    })()`);
    check(seeded, '项目详情渲染出交付物上传区');

    /* 1. 上传栏没有"提前写备注"的输入框 */
    const bar = await ev(`(() => {
      const box = document.querySelector('[data-att-box][data-att-id="p1"]');
      return { file: !!box.querySelector('[data-att-upload]'),
        pre: !!box.querySelector('.att-bar [data-att-note-row]'),
        hint: box.querySelector('.lic-hint').textContent };
    })()`);
    check(bar.file && !bar.pre, '上传栏只有选文件，没有"先写备注"的输入框');
    check(/上传后在文件行上直接写备注/.test(bar.hint), '说明文字引导上传后再写备注');

    /* 2. 上传两个文件，note 初始为空 */
    const up = await ev(`(async () => {
      const box = document.querySelector('[data-att-box][data-att-id="p1"]');
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([1,2,3])], 'patch-a.zip', { type: 'application/zip' }));
      dt.items.add(new File([new Uint8Array([4,5,6])], 'patch-b.zip', { type: 'application/zip' }));
      const input = box.querySelector('[data-att-upload]');
      Object.defineProperty(input, 'files', { value: dt.files, configurable: true });
      await handleAttUpload(input);
      const notes = DATA.attachments.map(a => a.note);
      const rowNotes = document.querySelectorAll('[data-att-box][data-att-id="p1"] [data-att-note-row]');
      return { count: DATA.attachments.length, allEmpty: notes.every(n => !n), rowNotes: rowNotes.length };
    })()`);
    check(up.count === 2 && up.allEmpty, '上传 2 个文件，备注初始为空');
    check(up.rowNotes === 2, '每个文件行都有就地备注输入框');

    /* 3. 在文件行上输入备注 + 回车保存 */
    const enter = await ev(`(async () => {
      const a = DATA.attachments.find(x => x.name === 'patch-a.zip');
      const inp = document.querySelector('[data-att-note-row="' + a.id + '"]');
      inp.value = 'V4.5 补丁 · 已验收';
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return { saved: DATA.attachments.find(x => x.id === a.id).note,
        other: DATA.attachments.find(x => x.name === 'patch-b.zip').note };
    })()`);
    check(enter.saved === 'V4.5 补丁 · 已验收', '回车保存备注到对应文件');
    check(enter.other === '', '不影响其它文件的备注');

    /* 4. 移开焦点（change）也能保存 */
    const blur = await ev(`(async () => {
      const a = DATA.attachments.find(x => x.name === 'patch-b.zip');
      const inp = document.querySelector('[data-att-note-row="' + a.id + '"]');
      inp.value = '客户提供的原始包';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return DATA.attachments.find(x => x.id === a.id).note;
    })()`);
    check(blur === '客户提供的原始包', '移开焦点（change）也能保存备注');

    /* 5. 清空备注 */
    const clear = await ev(`(async () => {
      const a = DATA.attachments.find(x => x.name === 'patch-a.zip');
      const inp = document.querySelector('[data-att-note-row="' + a.id + '"]');
      inp.value = '';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return DATA.attachments.find(x => x.id === a.id).note;
    })()`);
    check(clear === '', '清空备注写回成功');

    /* 6. 落库：刷新后备注仍在 */
    const persisted = await ev(`(async () => {
      await save();
      return DATA.attachments.map(a => a.name + '=' + (a.note || '')).sort().join('|');
    })()`);
    check(/patch-b.zip=客户提供的原始包/.test(persisted), '备注随清单落库');

    /* 7. 重绘后输入框带出已存备注 */
    const rerender = await ev(`(() => {
      attRefreshUi();
      const a = DATA.attachments.find(x => x.name === 'patch-b.zip');
      const inp = document.querySelector('[data-att-note-row="' + a.id + '"]');
      return inp ? inp.value : 'MISSING';
    })()`);
    check(rerender === '客户提供的原始包', '重绘后备注输入框带出已存值');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n交付物备注回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
