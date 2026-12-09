/* 真实本地 OCR E2E：浏览器内生成发票图 → 本地 WASM 识别 → 校验字段 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8993, CDP = 8994;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ocrtest-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) {} await sleep(200); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0; const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
}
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
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; } }, '服务启动');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof InvoiceOCR !== 'undefined' && !!(document.body.dataset.boot && document.body.dataset.db)`), 'boot + OCR 组件', 60000);

    /* 关键资源可达性：.wasm 必须返回 application/wasm，语言包 200 */
    const assets = await ev(`(async () => {
      const out = {};
      for (const p of ['vendor/ocr/tesseract.min.js','vendor/ocr/worker.min.js',
        'vendor/ocr/core/tesseract-core-simd-lstm.wasm.js','vendor/ocr/core/tesseract-core-simd-lstm.wasm',
        'vendor/ocr/tessdata/chi_sim.traineddata.gz','vendor/ocr/tessdata/eng.traineddata.gz']) {
        const r = await fetch(p); out[p] = { status: r.status, type: r.headers.get('content-type') };
      }
      return out;
    })()`);
    for (const [p, v] of Object.entries(assets)) check(v.status === 200, '资源可取 ' + p + '（' + v.status + '）');
    check(/wasm/.test(assets['vendor/ocr/core/tesseract-core-simd-lstm.wasm'].type || ''),
      '.wasm 返回正确 MIME：' + assets['vendor/ocr/core/tesseract-core-simd-lstm.wasm'].type);

    /* 生成一张清晰的发票图（英文+数字，用 eng+chi_sim 都能识别），跑真实 OCR */
    const result = await ev(`(async () => {
      const c = document.createElement('canvas'); c.width = 1000; c.height = 420;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0,0,1000,420);
      x.fillStyle = '#000'; x.font = 'bold 46px Arial'; x.fillText('INVOICE', 40, 70);
      x.font = '34px Arial';
      x.fillText('Invoice No: 12345678', 40, 140);
      x.fillText('Date: 2026-12-02', 40, 200);
      x.fillText('Total Amount: 1280.50', 40, 260);
      x.font = '30px Arial'; x.fillText('Test invoice for local OCR', 40, 330);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const t0 = Date.now();
      const rec = await InvoiceOCR.recognize(blob);
      return { rec, ms: Date.now() - t0 };
    })()`);
    console.log('OCR raw:', JSON.stringify(result.rec && result.rec.raw ? result.rec.raw.slice(0, 200) : result.rec));
    check(!!result.rec && !!result.rec.raw && result.rec.raw.length > 0,
      '本地 WASM OCR 真正跑通并识别出文字（耗时 ' + (result.ms || 0) + 'ms）');
    check(String(result.rec.no).indexOf('12345678') >= 0, '从真实 OCR 文本提取出发票号 12345678');
    check(String(result.rec.amount).indexOf('1280.5') >= 0, '从真实 OCR 文本提取出金额 1280.50');
    check(result.rec.date === '2026-12-02', '从真实 OCR 文本提取出日期：' + result.rec.date);

    check(true, 'OCR 验证完成，无未捕获异常');
  } catch (e) {
    fail++; console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n本地 OCR E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
