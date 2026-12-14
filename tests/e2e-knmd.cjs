/* 知识库 → .md 自动同步 · 端到端回归
 * 浏览器里保存 / 删除知识，检查本地 .md 文件随之新增 / 消失，
 * 并验证知识库页的状态条与「同步 .md」按钮。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8917, CDP = 9417;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-knmd-e2e-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const MD_DIR = path.join(DATA, 'knowledge-md');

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
const mdFiles = () => {
  try { return fs.readdirSync(MD_DIR).filter(f => f.endsWith('.md')); } catch (e) { return []; }
};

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
      '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [], people: [], plans: [], logs: [], assets: [], tickets: [],
        accounts: [], batches: [], slots: [], attachments: [], knowledge: [], events: [],
        templates: [], templatesSeeded: true
      }));
      state.view = 'knowledge'; render();
      return true;
    })()`);
    await waitFor(async () => { try { return await ev(`!!document.getElementById('knMdTip')`); } catch (e) { return false; } }, '知识库页渲染');

    const tip = await ev(`(() => {
      const el = document.getElementById('knMdTip');
      return { text: el.textContent, hasBtn: !!el.querySelector('[data-action="knmd-sync"]') };
    })()`);
    check(/已同步/.test(tip.text) && tip.hasBtn, '知识库页显示 .md 同步状态与按钮：' + tip.text.trim());

    /* 走真实表单提交：和手工新建完全一致的路径 */
    const added = await ev(`(async () => {
      openKnowledgeForm();
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formKnowledge');
      f.querySelector('input[name="title"]').value = '测试 · 割接方案';
      f.querySelector('input[name="tags"]').value = '割接、HA';
      f.querySelector('input[name="summary"]').value = '一次写完就同步';
      const body = f.querySelector('textarea[name="body"]');
      if (body) body.value = '## 步骤\\n\\n- 先备份\\n- 再切换';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 900));
      return { count: DATA.knowledge.length, title: DATA.knowledge[0] && DATA.knowledge[0].title };
    })()`);
    check(added.count === 1 && /割接方案/.test(added.title || ''), '表单保存知识成功：' + JSON.stringify(added));

    await waitFor(() => mdFiles().length === 1, '.md 文件落盘');
    const names = mdFiles();
    check(names.length === 1 && /测试 · 割接方案/.test(names[0]), '.md 文件按标题命名：' + names.join(','));
    const text = fs.readFileSync(path.join(MD_DIR, names[0]), 'utf8');
    check(/title: "测试 · 割接方案"/.test(text) && /category_label:/.test(text), 'frontmatter 写进 .md');
    check(/先备份/.test(text) && /再切换/.test(text), 'Markdown 正文写进 .md');
    check(/一次写完就同步/.test(text), '摘要写进 .md');

    const status = await (await fetch('http://127.0.0.1:' + PORT + '/api/knmd/status')).json();
    check(status.ok && status.count === 1, 'status 接口返回 1 篇：' + JSON.stringify(status && { count: status.count, error: status.lastError }));

    /* 删除同样走真实动作：现在是进回收站（软删），.md 仍要跟着消失 */
    const del = await ev(`(async () => {
      window.__origConfirm = window.askConfirm; window.askConfirm = async () => true;
      await knowledgeDelete(DATA.knowledge[0].id);
      window.askConfirm = window.__origConfirm;
      await new Promise(r => setTimeout(r, 900));
      return { n: DATA.knowledge.length, trashed: knowledgeTrashList().length };
    })()`);
    check(del.n === 1 && del.trashed === 1, '知识进回收站（软删，可还原）：' + JSON.stringify(del));
    await waitFor(() => mdFiles().length === 0, '删除后 .md 被清理');
    check(mdFiles().length === 0, '删除知识后 .md 文件消失');

    console.log('\n知识库 .md 自动同步：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERROR:', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
