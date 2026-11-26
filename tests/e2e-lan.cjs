/* 局域网访问 · 端到端回归
 *
 * 场景：同事用 http://内网IP:端口 打开工作台。这种地址浏览器不算「安全上下文」，
 * crypto.subtle 直接不存在，会导致文件校验 / 备份哈希全挂；另外「打开资料文件夹」
 * 打开的是服务那台电脑的磁盘，对同事没有意义。
 *
 * 本测试用内网 IP 真正打开页面（服务监听 0.0.0.0，从本机访问自己的内网 IP
 * 时服务端看到的来源不是 127.0.0.1，正好复现「局域网访问」）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8995, CDP = 8996;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-lan-'));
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

/* 找一块能连上测试服务的真实网卡（跳过虚拟机 / 回环地址） */
const VIRTUAL = /vmware|virtualbox|hyper-?v|vethernet|loopback|nstun|tailscale|^wt0$|^tun\d|^utun/i;
async function findLanIp(port) {
  const cand = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(name => {
    if (VIRTUAL.test(name)) return;
    (nets[name] || []).forEach(n => {
      if (n.family !== 'IPv4' || n.internal) return;
      if (/^169\.254\./.test(n.address)) return;
      cand.push(n.address);
    });
  });
  for (const ip of cand) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 1200);
      const r = await fetch('http://' + ip + ':' + port + '/api/health', { signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) return ip;
    } catch (e) { /* 这块网卡不通，换下一块 */ }
  }
  return '';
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

    const lanIp = await findLanIp(PORT);
    check(!!lanIp, '找到可连通的局域网地址：' + (lanIp || '无（本机没有可用网卡，后续用 127 兜底）'));
    const host = lanIp || '127.0.0.1';
    const base = 'http://' + host + ':' + PORT + '/';

    /* 服务端要能分辨：内网地址访问 = 非本机 */
    const health = await (await fetch(base + 'api/health')).json();
    check(health.local === (host === '127.0.0.1' ? true : false), '服务端正确识别访问来源（local=' + health.local + '）');

    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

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
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 1. 页面确实跑在非 localhost 地址上，且前端认出了「局域网模式」 */
    const env = await ev(`({
      host: location.hostname,
      secure: (typeof isSecureContext === 'boolean') ? isSecureContext : null,
      hasSubtle: !!(window.crypto && crypto.subtle),
      lanMode: DB.lanMode(),
      local: DB.isLocal(),
      shaLoaded: typeof Sha256 !== 'undefined'
    })`);
    check(env.lanMode === (host !== '127.0.0.1'), '前端识别局域网模式（' + JSON.stringify({ host: env.host, lanMode: env.lanMode }) + '）');
    check(env.secure === false || env.secure === null, '页面处于非安全上下文（http 内网地址）');
    check(env.hasSubtle === false, '此上下文下 crypto.subtle 确实不可用');
    check(env.shaLoaded === true, '纯 JS SHA-256 已随页面加载');

    /* 2. 没有 WebCrypto 时，文件校验仍能算出标准 SHA-256 */
    const hash = await ev(`(async () => {
      const enc = new TextEncoder();
      const expect = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'; // sha256("abc")
      const viaSha = Sha256.hex(enc.encode('abc'));
      const viaTransfer = await FileTransfer.digest(enc.encode('abc'));
      return { viaSha, viaTransfer, expect };
    })()`);
    check(hash.viaSha === hash.expect, '降级实现算出的 SHA-256 与标准值一致');
    check(hash.viaTransfer === hash.expect, 'FileTransfer.digest 在无 WebCrypto 时仍可用（上传校验不会挂）');

    /* 3. 非安全上下文下复制改走同步兜底：调用不抛错、当场给出反馈 */
    const copied = await ev(`(() => {
      const before = document.querySelectorAll('.toast').length;
      try { copyText('lan-copy-check'); } catch (e) { return { ok: false, err: String(e) }; }
      const text = document.body.textContent;
      return { ok: /已复制到剪贴板|复制失败/.test(text), toasts: document.querySelectorAll('.toast').length - before };
    })()`);
    check(copied.ok, '局域网访问下「复制」有即时反馈（走同步兜底，不依赖剪贴板 API）');

    /* 3. 本机专属的「打开文件夹」在局域网访问时不出现，只留复制路径 */
    const doc = await ev(`(async () => {
      const p = DATA.projects.find(x => x.docPath) || DATA.projects[0];
      p.docPath = 'D:\\\\项目\\\\局域网测试';
      await DB.save(DATA);
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = p.id; render();
      await new Promise(r => setTimeout(r, 300));
      const body = document.body.innerHTML;
      const copyBtn = document.querySelector('[data-action="copy-docpath"]');
      const openBtn = document.querySelector('[data-action="open-docpath"]');
      return { hasOpen: !!openBtn, hasCopy: !!copyBtn, lanTag: /服务端路径/.test(body), pid: p.id };
    })()`);
    check(doc.hasCopy, '局域网访问时仍可「复制路径」');
    check(doc.hasOpen === false, '局域网访问时不显示「打开文件夹」（打开的是服务器的盘）');
    check(doc.lanTag, '路径旁标注了「服务端路径」');

    /* 4. 即便被直接调用，open-docpath 也不会去请求服务端开目录，而是退成复制 */
    const guarded = await ev(`(() => {
      const calls = [];
      const realFetch = window.fetch;
      window.fetch = function (u, o) { calls.push(String(u)); return realFetch.apply(this, arguments); };
      openDocPath(${JSON.stringify(doc.pid)});
      window.fetch = realFetch;
      return { calls };
    })()`);
    await sleep(200);
    check(!guarded.calls.some(u => /docpath\/open/.test(u)), '局域网访问时不会请求服务端打开目录');

    /* 5. 项目表单里不给「浏览本地」按钮（浏览的是服务器的目录） */
    const form = await ev(`(async () => {
      openProjectModal(${JSON.stringify(doc.pid)});
      await new Promise(r => setTimeout(r, 300));
      return { browse: !!document.querySelector('[data-action="docpath-browse"]'),
        hint: /运行服务那台电脑/.test(document.getElementById('modal').innerHTML) };
    })()`);
    check(form.browse === false, '局域网访问时不显示「浏览本地」');
    check(form.hint === true, '表单里说明了路径属于服务那台电脑');
    await ev('closeModal();true');

    console.log('\n局域网访问：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (err) {
    console.error('ERROR', err.stack || err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
