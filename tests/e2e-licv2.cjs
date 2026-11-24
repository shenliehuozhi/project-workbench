/* License v2 解析端到端：数据管理里的「设备公钥」卡片 + 浏览器内核对 v2 容器解密。
 * 临时目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const nodeCrypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8819, CDP = 9353;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-licv2-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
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

    /* 1. 数据管理里出现「设备公钥」卡片与导入按钮 */
    await ev(`state.view='data'; render();`);
    const ui = await ev(`(() => {
      const cards = Array.from(document.querySelectorAll('.data-card'));
      const card = cards.find(c => /设备公钥/.test(c.textContent));
      return { has: !!card, btn: !!(card && card.querySelector('[data-action="lic-rsa-import"]')),
        input: !!document.getElementById('importLicRsa') };
    })()`);
    check(ui.has && ui.btn && ui.input, '数据管理出现「设备公钥」卡片、导入按钮与文件输入');

    /* 1b. coll.pub 内置：空 localStorage 也有这把公钥，上传按钮仍保留 */
    const builtin = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.data-card')).find(c => /设备公钥/.test(c.textContent));
      return {
        ui: (card ? card.textContent : '').replace(/\\s+/g, ' '),
        all: allLicRsaKeys().map(k => ({ name: k.name, builtin: !!k.builtin, bytes: k.hex.length / 2 })),
        loaded: LicParse.rsaKeys().map(k => k.name),
        stored: licRsaKeys().length,
        upload: !!(card && card.querySelector('[data-action="lic-rsa-import"]'))
      };
    })()`);
    check(builtin.all.some(k => k.name === 'coll' && k.builtin && k.bytes === 294) && builtin.stored === 0,
      '内置 coll.pub 不依赖 localStorage：' + JSON.stringify(builtin.all));
    check(builtin.loaded.indexOf('coll') >= 0, '启动时自动把内置公钥灌进解析器：' + JSON.stringify(builtin.loaded));
    check(/内置/.test(builtin.ui) && builtin.upload, '公钥卡片标注「内置」，同时保留「导入 coll.pub」按钮');
    const afterClear = await ev(`(() => { clearLicRsaKeys(); return allLicRsaKeys().map(k => k.name); })()`);
    check(afterClear.indexOf('coll') >= 0, '清空额外导入的公钥后，内置 coll.pub 仍在：' + JSON.stringify(afterClear));

    /* 1c. 真机 v2 授权：不导入公钥也能用内置 coll.pub 解出字段 */
    const realLicHex = fs.readFileSync(path.join(ROOT, 'data/files/license-7878232363d53b465c44c7a21baf4b14c70ad39968f8e94c2a33b361858bc1ee/content')).toString('hex');
    const realParsed = await ev(`(async () => {
      const h = '${realLicHex}';
      const b = new Uint8Array(h.length / 2);
      for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16);
      const r = await LicParse.parseBytes(b, 'real.lic');
      return { ok: r.ok, cls: r.cls, keyBy: r.keyBy, subject: (r.fields || {}).subject, error: r.error };
    })()`);
    check(realParsed.ok && realParsed.cls === 'v2' && realParsed.keyBy === 'coll',
      '真实 v2 授权直接用内置公钥解出，无需手动导入：' + JSON.stringify(realParsed));
    check(/广州农村商业银行/.test(realParsed.subject || ''), '内置公钥解出的客户字段正确：' + realParsed.subject);

    /* 2. 浏览器内核对 v2：注入合成容器 + 公钥，走完整解析链路 */
    const kp = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 });
    const derHex = kp.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
    const plain = '<license type="buy"><product type="ADS" version="5.5"/>' +
      '<expiration start="20260101" end="20271231"/><user name="端到端客户"/>' +
      '<serial value="SN-E2E-1"/></license>';
    const body = Buffer.from(plain);
    const head = Buffer.concat([Buffer.from([0]), Buffer.from([body.length & 255, (body.length >> 8) & 255]),
      Buffer.alloc(29), Buffer.alloc(224)]);
    const enc = nodeCrypto.privateEncrypt({ key: kp.privateKey, padding: nodeCrypto.constants.RSA_NO_PADDING }, head);
    /* createCipheriv 默认已做 PKCS#7 填充，不能手工再 pad 一次 */
    const cipher = nodeCrypto.createCipheriv('aes-256-cbc', head.subarray(0, 32), Buffer.alloc(16));
    const ct = Buffer.concat([cipher.update(body), cipher.final()]);
    const blobHex = Buffer.concat([enc, ct]).toString('hex');

    const parsed = await ev(`(async () => {
      LicParse.addRsaPub('${derHex}', 'E2E 设备');
      const h = '${derHex}';
      const bytes = new Uint8Array(h.length/2);
      for (let i=0;i<bytes.length;i++) bytes[i]=parseInt(h.substr(i*2,2),16);
      const b = '${blobHex}';
      const blob = new Uint8Array(b.length/2);
      for (let i=0;i<blob.length;i++) blob[i]=parseInt(b.substr(i*2,2),16);
      const r = await LicParse.parseBytes(blob, 'e2e.lic');
      return { cls:r.cls, ok:r.ok, fmt:r.fmt, subject:(r.fields||{}).subject,
        expireAt:(r.fields||{}).expireAt, meta:LicParse.toMeta(r) };
    })()`);
    check(parsed.cls === 'v2' && parsed.ok && parsed.fmt === 'V2', '浏览器内核对 v2 容器解密成功');
    check(parsed.subject === '端到端客户' && parsed.expireAt === '2027-12-31',
      '解密后提出现实字段：客户 ' + parsed.subject + '，到期 ' + parsed.expireAt);
    check(parsed.meta && parsed.meta.customer === '端到端客户', 'toMeta 映射客户名称正确');

    /* 3. 新增字段经过 normLicParsed 白名单后仍保留 */
    const norm = await ev(`(() => {
      const p = { fmt:'V2', cls:'v2', product:'ADS', productType:'ADS-IPS', productVersion:'5.5',
        typeDesc:'正式证书', details:[{label:'私有段·hosts',value:'value=100'}],
        services:[{name:'antivirus',enabled:'true',end:'2027-12-31'}], serial:'SN-X' };
      const q = normLicParsed(p);
      return { pv:q.productVersion, pt:q.productType, td:q.typeDesc,
        d:q.details.length, s:q.services.length };
    })()`);
    check(norm.pv === '5.5' && norm.pt === 'ADS-IPS' && norm.td === '正式证书' && norm.d === 1 && norm.s === 1,
      'normLicParsed 保留版本 / 产品类别 / 类型描述 / 授权细节 / 服务项');

    /* 4. 详情行展示新字段 */
    const rows = await ev(`licDetailRows({ fmt:'V2', keyBy:'E2E 设备', product:'ADS', productVersion:'5.5',
      typeDesc:'正式证书', fingerprints:['A1-B2-C3-D4','E5-F6-07-18'], hashCount:'2',
      details:[{label:'私有段·hosts',value:'value=100'}],
      services:[{name:'antivirus',enabled:'true',end:'2027-12-31'}] }).map(r=>r.join('=')).join('|')`);
    check(/产品版本/.test(rows) && /全部指纹/.test(rows) && /授权细节/.test(rows) && /服务 \/ 应用/.test(rows),
      '授权详情展示版本 / 多指纹 / 授权细节 / 服务项');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\nLicense v2 端到端：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
