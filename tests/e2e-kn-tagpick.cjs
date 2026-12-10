/* 知识表单「已有标签」选择 · 端到端回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8918, CDP = 9418;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kn-tagpick-'));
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
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const seeded = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [], people: [], plans: [], logs: [], assets: [], tickets: [],
        accounts: [], batches: [], slots: [], attachments: [], events: [],
        templates: [], templatesSeeded: true,
        knowledge: [
          { id: 'k1', title: 'A', tags: ['HA', '割接'] },
          { id: 'k2', title: 'B', tags: ['HA', '会话同步'] },
          { id: 'k3', title: 'C', tags: ['割接'] }
        ]
      }));
      state.view = 'knowledge'; render();
      openKnowledgeForm();
      return { chips: [...document.querySelectorAll('.kn-tag-pick')].map(b => b.dataset.tag),
        val: document.querySelector('#formKnowledge [name="tags"]').value };
    })()`);
    check(seeded.chips.length === 3, '已有标签去重列出 3 个：' + JSON.stringify(seeded.chips));
    check(seeded.chips.slice(0, 2).indexOf('HA') >= 0 && seeded.chips.slice(0, 2).indexOf('割接') >= 0 && seeded.chips[2] === '会话同步', '按使用次数排序，热度高的两个在前');
    check(seeded.val === '', '新建表单标签输入初始为空');

    const picked = await ev(`(() => {
      const pick = t => document.querySelector('.kn-tag-pick[data-tag="' + t + '"]');
      pick('HA').click(); pick('割接').click();
      const f = document.getElementById('formKnowledge');
      return { val: f.elements.tags.value,
        on: [...f.querySelectorAll('.kn-tag-pick.is-on')].map(b => b.dataset.tag) };
    })()`);
    check(picked.val === 'HA、割接', '点两个标签依次写入输入框：' + picked.val);
    check(picked.on.length === 2, '选中标签同步高亮');

    const toggled = await ev(`(() => {
      document.querySelector('.kn-tag-pick[data-tag="HA"]').click();
      const f = document.getElementById('formKnowledge');
      return { val: f.elements.tags.value,
        on: [...f.querySelectorAll('.kn-tag-pick.is-on')].map(b => b.dataset.tag) };
    })()`);
    check(toggled.val === '割接' && toggled.on.length === 1, '再点一次取消该标签，高亮同步去掉');

    const typed = await ev(`(() => {
      const f = document.getElementById('formKnowledge');
      f.elements.tags.value = '割接、新标签';
      f.elements.tags.dispatchEvent(new Event('input', { bubbles: true }));
      return [...f.querySelectorAll('.kn-tag-pick.is-on')].map(b => b.dataset.tag);
    })()`);
    check(typed.length === 1 && typed[0] === '割接', '手输内容变化时候选高亮跟着更新');

    const saved = await ev(`(() => {
      const f = document.getElementById('formKnowledge');
      f.elements.title.value = '知识标签测试';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const k = DATA.knowledge.find(x => x.title === '知识标签测试');
      return k ? k.tags : null;
    })()`);
    check(JSON.stringify(saved) === JSON.stringify(['割接', '新标签']), '保存后标签正确落库：' + JSON.stringify(saved));

    const edited = await ev(`(() => {
      const k = DATA.knowledge.find(x => x.title === '知识标签测试');
      openKnowledgeForm(k.id);
      const f = document.getElementById('formKnowledge');
      return { val: f.elements.tags.value,
        on: [...f.querySelectorAll('.kn-tag-pick.is-on')].map(b => b.dataset.tag) };
    })()`);
    check(edited.val === '割接、新标签', '重新编辑时标签回填');
    check(edited.on.length === 2 && edited.on.indexOf('割接') >= 0 && edited.on.indexOf('新标签') >= 0, '回填后两个标签都高亮（刚保存的新标签也进入候选）');

    console.log('知识标签候选选择：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('失败：' + e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
