/* Markdown 双栏实时预览：保留原生 textarea，输入防抖后刷新右侧预览。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 9397;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mdlive-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db) && typeof MD !== 'undefined' && !!MD.render`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 单独挂一个编辑器，避开弹窗流程；测的就是 md.js 本身的状态切换和防抖渲染。 */
    await ev(`(() => {
      const old = document.getElementById('liveTa');
      if (old && old.closest) old.closest('.md-edit').remove();
      const ta = document.createElement('textarea');
      ta.id = 'liveTa'; ta.dataset.md = '1'; ta.dataset.mdProject = 'p1';
      document.body.appendChild(ta);
      MD.mount(ta);
      return true;
    })()`);

    const stateOf = () => ev(`(() => {
      const ta = document.getElementById('liveTa');
      const wrap = ta.closest('.md-edit');
      const pv = wrap.querySelector('.md-preview');
      const on = wrap.querySelector('.md-tab.is-on');
      const refresh = wrap.querySelector('[data-md-refresh]');
      return {
        mode: on ? on.dataset.mdTab : '',
        taHidden: ta.hidden, pvHidden: pv.hidden,
        split: wrap.classList.contains('is-split'),
        pvHtml: pv.innerHTML, refreshHidden: refresh.hidden,
        tabs: Array.from(wrap.querySelectorAll('[data-md-tab]')).map(b => b.dataset.mdTab)
      };
    })()`);
    const clickTab = mode => ev(`(() => {
      document.getElementById('liveTa').closest('.md-edit')
        .querySelector('[data-md-tab=' + ${JSON.stringify(mode)} + ']').click();
      return true;
    })()`);
    const setValue = value => ev(`(() => {
      const ta = document.getElementById('liveTa');
      ta.value = ${JSON.stringify(value)};
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);

    const s0 = await stateOf();
    check(s0.tabs.length === 3 && s0.tabs.indexOf('split') >= 0, '编辑器有「编辑 / 双栏 / 预览」三个模式');
    check(s0.mode === 'edit' && !s0.taHidden && s0.pvHidden, '默认仍是编辑态（不破坏既有习惯）');

    /* 1. 双栏：编辑框与预览同时在，输入防抖后渲染 */
    await clickTab('split');
    const s1 = await stateOf();
    check(s1.mode === 'split' && s1.split && !s1.taHidden && !s1.pvHidden, '点「双栏」后编辑框与预览同时可见');

    await setValue('## 实时标题\n\n**加粗内容** 与 [链接](https://example.com)');
    const immediate = await stateOf();
    check(!/实时标题/.test(immediate.pvHtml), '刚输入时不重绘，140ms 防抖生效');
    await sleep(280);
    const after = await stateOf();
    check(/<h2>实时标题<\/h2>/.test(after.pvHtml), '防抖后实时渲染标题');
    check(/<strong>加粗内容<\/strong>/.test(after.pvHtml), '防抖后实时渲染加粗');
    check(/href="https:\/\/example\.com"/.test(after.pvHtml), '链接按既有安全规则渲染');

    /* 2. Markdown 表格在双栏里也实时成表 */
    await setValue('| 列一 | 列二 |\n| --- | --- |\n| A | B |');
    await sleep(280);
    const tbl = await stateOf();
    check(/<table>/.test(tbl.pvHtml) && /<th>列一<\/th>/.test(tbl.pvHtml), '双栏下表格实时渲染');
    check(/data-md-tbl-edit/.test(tbl.pvHtml), '预览表格仍有「编辑表格」入口');

    /* 2b. 放大 + 双栏：必须是上下两栏通栏，不能把工具栏 / 截图归属行折成几列 */
    await ev(`(() => {
      document.getElementById('liveTa').closest('.md-edit').querySelector('[data-md-zoom]').click();
      return true;
    })()`);
    await sleep(120);
    const zoom = await ev(`(() => {
      const ta = document.getElementById('liveTa');
      const wrap = ta.closest('.md-edit');
      const cs = getComputedStyle(wrap);
      const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
      return {
        direction: cs.flexDirection, wrap: cs.flexWrap,
        wrapBox: box(wrap), bar: box(wrap.querySelector('.md-bar')),
        projBar: box(wrap.querySelector('.md-proj-bar')),
        input: box(ta), preview: box(wrap.querySelector('.md-preview')), hint: box(wrap.querySelector('.md-hint'))
      };
    })()`);
    check(zoom.direction === 'column' && zoom.wrap === 'nowrap', '放大双栏不再横向折行（column + nowrap）');
    check(Math.abs(zoom.bar.w - zoom.wrapBox.w) < 6 && Math.abs(zoom.projBar.w - zoom.wrapBox.w) < 6,
      '放大后工具栏与截图归属行都通栏，没有错位成独立列');
    check(zoom.preview.y >= zoom.input.y + zoom.input.h - 2 && Math.abs(zoom.preview.w - zoom.input.w) < 6,
      '放大后编辑区在上、预览区在下，且两栏等宽');
    await ev(`(() => {
      document.getElementById('liveTa').closest('.md-edit').querySelector('[data-md-zoom]').click();
      return true;
    })()`);

    /* 3. 模式互斥：回编辑 / 去预览都不留双栏状态 */
    await clickTab('edit');
    const s2 = await stateOf();
    check(s2.mode === 'edit' && !s2.split && !s2.taHidden && s2.pvHidden, '切回「编辑」收起预览，恢复原来的单栏');
    await clickTab('preview');
    const s3 = await stateOf();
    check(s3.mode === 'preview' && !s3.split && s3.taHidden && !s3.pvHidden, '切到「预览」仍是只读单栏');

    /* 4. 长文降级：不逐字重排，点刷新才更新 */
    await clickTab('split');
    await setValue('长文内容'.repeat(13000));
    await sleep(280);
    const long1 = await stateOf();
    check(long1.refreshHidden === false, '超过 50KB 长文显示「刷新预览」按钮');
    check(!/长文内容/.test(long1.pvHtml), '长文不自动重排预览');
    await ev(`(() => {
      document.getElementById('liveTa').closest('.md-edit').querySelector('[data-md-refresh]').click();
      return true;
    })()`);
    const long2 = await stateOf();
    check(/长文内容/.test(long2.pvHtml), '点刷新后长文预览更新');
    check(long2.refreshHidden === false, '长文刷新按钮保持可见');

    console.log('\nMarkdown 双栏实时预览：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
