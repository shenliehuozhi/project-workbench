/* 资产产品类别 / 品牌：product type 优先（ICEYE→NIDPS）+ 手填下拉候选 · 回归
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8892, CDP = 9392;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetcombo-'));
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

    await ev(`(() => {
      localStorage.removeItem('pwb_asset_field_history_v1');
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广东顺德农商行 · ADS 采购', code: 'ADS-2026',
          status: 'active', startDate: todayKey(), dueDate: todayKey(),
          client: { company: '广东顺德农村商业银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view = 'assets'; state.selectedProjectId = 'p1';
      render();
      return true;
    })()`);

    /* 1. 解析层：产品类别读 <product type>，ICEYE 映射 NIDPS；detail/type 只是兜底 */
    const t1 = await ev(`(async () => {
      const enc = s => new TextEncoder().encode(s);
      const xml = t => '<license id="x" type="buy" version="1.0"><product type="' + t + '" version="4.5"/>' +
        '<product_detail><type value="UTS-NDR"/></product_detail><user>客户</user>' +
        '<serial value="26-16-LY-0125"/><expiration start="2026-06-06" end="2029-09-05"/></license>';
      const a = await LicParse.parseBytes(enc(xml('COLLAPSAR')), 'a.xml');
      const b = await LicParse.parseBytes(enc(xml('ICEYE')), 'b.xml');
      const c = await LicParse.parseBytes(enc('<license type="buy"><product_detail><type value="UTS-NDR"/></product_detail></license>'), 'c.xml');
      return { a: a.fields.productType, b: b.fields.productType, c: c.fields.productType };
    })()`);
    check(t1.a === 'COLLAPSAR', '产品类别取 <product type>：' + t1.a);
    check(t1.b === 'NIDPS', 'ICEYE 映射为 NIDPS：' + t1.b);
    check(t1.c === 'UTS-NDR', '没有 <product type> 时才退回 product_detail/type：' + t1.c);

    /* 2. 资产表单两个字段都既可手填也可下拉 */
    const t2 = await ev(`(() => {
      openAssetModal();
      const f = document.getElementById('formAsset');
      const cat = f.elements.category, brand = f.elements.brand;
      const model = f.elements.model, cpu = f.elements.cpu;
      const opts = id => Array.from(document.querySelectorAll('#' + id + ' option')).map(o => o.value);
      return {
        catList: cat.getAttribute('list'), brandList: brand.getAttribute('list'),
        catHist: cat.dataset.history, brandHist: brand.dataset.history,
        modelList: model && model.getAttribute('list'), modelHist: model && model.dataset.history,
        cpuList: cpu && cpu.getAttribute('list'), cpuHist: cpu && cpu.dataset.history,
        arrows: f.querySelectorAll('[data-action="list-pick"]').length,
        catOpts: opts('assetCatList'), brandOpts: opts('assetBrandList')
      };
    })()`);
    check(t2.catList === 'assetCatList' && t2.brandList === 'assetBrandList' &&
      t2.catHist === 'category' && t2.brandHist === 'brand' && t2.arrows === 4,
      '类别 / 品牌 / 型号 / CPU 都可手填，各有独立的下拉候选与展开箭头');
    check(t2.modelList === 'assetModelList' && t2.modelHist === 'model' &&
      t2.cpuList === 'assetCpuList' && t2.cpuHist === 'cpu',
      '设备型号与新增的 CPU 字段同样接入候选池：' + JSON.stringify(t2));
    check(t2.catOpts.indexOf('安全设备') >= 0 && t2.brandOpts.length === 0,
      '产品类别保留常用候选，品牌没有预设值也照样能开候选');

    /* 3. 上传 ICEYE 证书，产品类别直接填 NIDPS */
    const XML = '<?xml version="1.0"?><license id="ICE-1" type="buy" version="1.0">' +
      '<product type="ICEYE" version="4.5"/><product_detail><type value="UTS-NDR"/></product_detail>' +
      '<user>广东顺德农村商业银行股份有限公司</user><serial value="26-16-LY-0125"/>' +
      '<expiration start="2026-06-06" end="2029-09-05"/>' +
      '<hashes count="1"><hash value="8474-54F7-39F1-187F"/></hashes></license>';
    const t3 = await ev(`(async () => {
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(XML)}], 'iceye.xml', { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const f = document.getElementById('formAsset');
      return { category: f.elements.category.value, sn: f.elements.sn.value };
    })()`);
    check(t3.category === 'NIDPS' && t3.sn === '26-16-LY-0125',
      '上传 ICEYE 证书后产品类别自动填 NIDPS，SN 照常带入：' + t3.category);

    /* 4. 手输的值立刻进候选池，重开表单即可下拉选；箭头能展开 datalist */
    const t4 = await ev(`(() => {
      const f = document.getElementById('formAsset');
      const cat = f.elements.category, brand = f.elements.brand;
      const model = f.elements.model, cpu = f.elements.cpu;
      cat.value = 'ADS'; cat.dispatchEvent(new Event('change', { bubbles: true }));
      brand.value = '绿盟'; brand.dispatchEvent(new Event('change', { bubbles: true }));
      model.value = 'NIPSNX3-HH320D'; model.dispatchEvent(new Event('change', { bubbles: true }));
      cpu.value = 'Intel Xeon Silver 4314'; cpu.dispatchEvent(new Event('change', { bubbles: true }));
      let picked = 0;
      const orig = HTMLInputElement.prototype.showPicker;
      HTMLInputElement.prototype.showPicker = function () { picked++; };
      f.querySelector('[data-action="list-pick"]').click();
      HTMLInputElement.prototype.showPicker = orig;
      const saved = JSON.parse(localStorage.getItem('pwb_asset_field_history_v1') || '{}');
      return { picked, cat: saved.category, brand: saved.brand,
        model: saved.model, cpu: saved.cpu };
    })()`);
    check(t4.picked === 1, '点候选箭头会展开 datalist（仍可直接手输）');
    check(t4.cat.indexOf('ADS') >= 0 && t4.brand.indexOf('绿盟') >= 0,
      '手输过的值去重记入本机候选池');
    check((t4.model || []).indexOf('NIPSNX3-HH320D') >= 0 &&
      (t4.cpu || []).indexOf('Intel Xeon Silver 4314') >= 0,
      '设备型号与 CPU 的手输值同样进候选池');

    const t5 = await ev(`(() => {
      openAssetModal();
      const opts = id => Array.from(document.querySelectorAll('#' + id + ' option')).map(o => o.value);
      return { cat: opts('assetCatList'), brand: opts('assetBrandList'),
        model: opts('assetModelList'), cpu: opts('assetCpuList') };
    })()`);
    check(t5.cat.indexOf('ADS') >= 0 && t5.brand.indexOf('绿盟') >= 0,
      '重开资产表单，之前输入过的值直接出现在下拉候选里');
    check(t5.model.indexOf('NIPSNX3-HH320D') >= 0 && t5.cpu.indexOf('Intel Xeon Silver 4314') >= 0,
      '重开表单后型号 / CPU 也出现在下拉候选里');

    /* 5. 已建档设备的取值也进候选，不用重新手打 */
    const t6 = await ev(`(() => {
      DATA.assets.push({ id: 'a1', projectId: 'p1', sn: 'SN-EX-1', category: 'COLLAPSAR', brand: '华三',
        model: 'USG6525E', cpu: '飞腾 FT-2000', quantity: 1 });
      openAssetModal();
      const opts = id => Array.from(document.querySelectorAll('#' + id + ' option')).map(o => o.value);
      return { cat: opts('assetCatList'), brand: opts('assetBrandList'),
        model: opts('assetModelList'), cpu: opts('assetCpuList') };
    })()`);
    check(t6.cat.indexOf('COLLAPSAR') >= 0 && t6.brand.indexOf('华三') >= 0,
      '已有设备的类别 / 品牌自动成为候选项');
    check(t6.model.indexOf('USG6525E') >= 0 && t6.cpu.indexOf('飞腾 FT-2000') >= 0,
      '已有设备的型号 / CPU 也自动成为候选项');

    console.log('\n资产类别与候选框回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
