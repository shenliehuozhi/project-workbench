/* 正文没有序列号的证书 → 从文件名补 SN · 回归
 * 场景：coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic 这类文件名，正文里没有 <serial>。
 *   1. 解析层按「年份-批次-短段」从文件名取出 26-41-JZ-0033，并标 serialFrom=name
 *   2. 上传到设备后 SN 进入 pendingLic.parsed，同时回填设备表单的「序列号 SN」
 *   3. 授权条目与详情弹窗都标明这个 SN 是从文件名读来的
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8821, CDP = 9355;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-licname-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const CUSTOMER = '广东省农村信用社联合社';
const FILE_NAME = 'coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic';
/* 正文故意不写 <serial>：COLLAPSAR 的部分产品线就是这样出证书的 */
const CERT = [
  '<license id="COLL-9F31" type="1" version="2">',
  '  <product type="COLLAPSAR" version="4.5" mode="正式"/>',
  '  <user>' + CUSTOMER + '</user>',
  '  <hash value="7F2A-9C04-B8E1-3D6F"/>',
  '  <expiration begin="20260901" end="20321228"/>',
  '</license>'
].join('\n');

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

    /* ---------------- 工具函数本身 ---------------- */
    const fn = await ev(`(() => ({
      hit: LicParse.serialFromName(${JSON.stringify(FILE_NAME)}),
      agentCode: LicParse.serialFromName('coll-00-26-41-JZ-0033.lic'),
      tailOnly: LicParse.serialFromName('coll-GF-0086.lic'),
      copy: LicParse.serialFromName('coll-221-GDHXYHGFYXGS-26-41-JZ-0033 (1).lic'),
      none: LicParse.serialFromName('H3C_F5000_IPS特征库_2026-2029.lic')
    }))()`);
    check(fn.hit === '26-41-JZ-0033', '文件名取出 SN：' + fn.hit);
    check(fn.agentCode === '26-41-JZ-0033', '渠道号 00 不并进 SN：' + fn.agentCode);
    check(fn.tailOnly === '', '只带尾段的 coll-GF-0086 不猜（正文里是 26-35-GF-0086）');
    check(fn.copy === '26-41-JZ-0033', '重复下载的「 (1)」不影响识别');
    check(fn.none === '', '不含 SN 的文件名不误报');

    /* ---------------- 上传一份正文无 SN 的证书 ---------------- */
    /* 证书客户要能对上项目档案：真实场景里客户项目早已建好，这里补同名的测试项目 */
    await ev(`(() => {
      DATA.assets = [];
      DATA.projects = [{ id: 'licname-proj', name: '文件名补 SN 测试项目', code: 'E2E-SN-001',
        client: { company: ${JSON.stringify(CUSTOMER)} }, status: 'active' }];
      state.view = 'assets'; render(); openAssetModal();
    })()`);
    const up = await ev(`(async () => {
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], ${JSON.stringify(FILE_NAME)}, { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 800));
      const m = pendingLic[0] || null;
      const f = document.getElementById('formAsset');
      const rows = m ? licDetailRows(m.parsed) : [];
      return {
        count: pendingLic.length,
        serial: m ? m.parsed.serial : '',
        serialFrom: m ? m.parsed.serialFrom : '',
        note: m ? m.parsed.customer : '',
        formSn: f ? f.elements.sn.value : '',
        chips: m ? licChips(m) : '',
        snRow: (rows.find(r => r[0] === '绑定 SN') || [])[1] || '',
        steps: m ? m.parsed.fmt : ''
      };
    })()`);
    check(up.count === 1, '证书已收下：' + up.count + ' 份');
    check(up.serial === '26-41-JZ-0033', '正文没有 SN 时用文件名的：' + up.serial);
    check(up.serialFrom === 'name', '来源标记 serialFrom=name');
    check(up.formSn === '26-41-JZ-0033', '设备表单的「序列号 SN」跟着补上：' + up.formSn);
    check(/文件名 SN 26-41-JZ-0033/.test(up.chips), '授权条目标签写明「文件名 SN」');
    check(/（正文未写序列号，取自文件名）/.test(up.snRow), '详情弹窗注明 SN 来自文件名：' + up.snRow);

    /* ---------------- 正文带 SN 时不被文件名覆盖 ---------------- */
    const withSn = await ev(`(async () => {
      const xml = ${JSON.stringify(CERT)}.replace('<hash', '<serial value="26-38-ABCD-0001"/>\\n  <hash');
      const r = await LicParse.parseBytes(new TextEncoder().encode(xml), ${JSON.stringify(FILE_NAME)});
      return { serial: r.fields.serial, from: r.fields.serialFrom || '' };
    })()`);
    check(withSn.serial === '26-38-ABCD-0001', '正文有 SN 时以正文为准：' + withSn.serial);
    check(withSn.from === '', '正文有 SN 时不打「取自文件名」标记');

    /* ---------------- 存盘后序列号还在 ---------------- */
    await ev(`(() => {
      const f = document.getElementById('formAsset');
      f.elements.category.value = 'COLLAPSAR';
      f.requestSubmit();
    })()`);
    await waitFor(async () => ev(`DATA.assets.some(x => (x.sn || '') === '26-41-JZ-0033')`), '设备建档落库');
    const saved = await ev(`(async () => {
      const a = DATA.assets.find(x => (x.sn || '') === '26-41-JZ-0033');
      const lic = a && (a.licenses || [])[0];
      const norm = lic && lic.parsed ? normLicParsed(lic.parsed) : null;
      return {
        sn: a ? a.sn : '',
        licSerial: lic && lic.parsed ? lic.parsed.serial : '',
        normFrom: norm ? norm.serialFrom : 'missing'
      };
    })()`);
    check(saved.sn === '26-41-JZ-0033', '设备以该 SN 建档：' + saved.sn);
    check(saved.licSerial === '26-41-JZ-0033', '授权条目保留 SN');
    check(saved.normFrom === 'name', '归一化（重新载入）后 serialFrom 不丢：' + saved.normFrom);

    console.log('\n文件名补 SN：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.log('FAIL  运行异常：' + ((e && e.message) || e));
  } finally {
    cleanup();
    if (fail) process.exitCode = 1;
  }
})();
