/* NGFW 证书的特性模块（<feature>）解析 · 端到端回归
 * 场景：NF（NGFW）证书把能力拆成一串 <feature>，其中 appid/ips/av/url 这类特征库
 *       各自带 expiration（往往比证书本身先到期）。要保证：
 *   ① 解析层把 feature 结构化：英文代码 + 中文对照 + 开关 + 各自到期 + 规格
 *   ② 中文对照取自对照表；表里没有的代码留空（界面标「中文名待补」），不硬编
 *   ③ 特性不再糊进「授权细节」，不会再出现 name=ips enabled=1 那种一行文本
 *   ④ 上传到设备后随 parsed 落库，刷新后详情里照样能看到
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8823, CDP = 9357;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-licfeat-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const CUSTOMER = '绿盟内部培训专用设备';
const FILE_NAME = 'NF-6.0.3-内部培训专用-21-19-P-0206.xml';
const CERT = [
  '<license type="try" id="352517" version="6.0.3">',
  '  <product type="NGFW"/>',
  '  <expiration begin="20230307" end="20270406"/>',
  '  <user name="' + CUSTOMER + '"/>',
  '  <hashes count="1"><hash value="D934-8D79-F0EF-1760"/><serial value="21-19-P-0206"/></hashes>',
  '  <serial value="21-19-P-0206"/>',
  '  <private>',
  '    <config type="engine" mode="all" nic="0" model="nf" language="zh_CN"/>',
  '    <feature name="fw" enabled="1" expiration="" capacity=""/>',
  '    <feature name="ipsecvpn" enabled="1" expiration="" capacity="50"/>',
  '    <feature name="appid" enabled="1" expiration="2027-10-04" capacity=""/>',
  '    <feature name="ips" enabled="1" expiration="2027-10-04" capacity=""/>',
  '    <feature name="av" enabled="1" expiration="2027-10-04" capacity=""/>',
  '    <feature name="url" enabled="1" expiration="2027-10-04" capacity=""/>',
  '    <feature name="tcc" enabled="1" expiration="2027-10-04" capacity=""/>',
  '    <feature name="cfd" enabled="0" expiration="" capacity=""/>',
  '  </private>',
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
    ws.onmessage = msg => {
      const m = JSON.parse(msg.data);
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
    await send('Page.enable'); await send('Runtime.enable');
    const boot = `document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`;
    await waitFor(async () => { try { return await ev(boot); } catch (e) { return false; } }, '页面 boot 完成', 60000);

    /* ---------------- 1. 解析层：feature → 特性模块 ---------------- */
    const parsed = await ev(`(async () => {
      const r = await LicParse.parseBytes(new TextEncoder().encode(${JSON.stringify(CERT)}), ${JSON.stringify(FILE_NAME)});
      const f = r.fields || {};
      const by = k => (f.features || []).find(x => x.key === k) || {};
      const meta = LicParse.toMeta(r);
      return {
        ok: r.ok, type: f.productType, n: (f.features || []).length,
        appid: by('appid').cn, ips: by('ips').cn, av: by('av').cn, url: by('url').cn,
        ipsec: by('ipsecvpn').cn, tcc: by('tcc').cn, cfd: by('cfd').cn,
        ipsEnd: by('ips').expiration, ipsOn: by('ips').enabled,
        cfdOn: by('cfd').enabled, cap: by('ipsecvpn').capacity,
        detailDump: (f.details || []).some(d => /feature/i.test(d.label) || /name=ips/.test(d.value)),
        metaN: (meta.features || []).length,
        metaIps: ((meta.features || []).find(x => x.key === 'ips') || {}).cn
      };
    })()`);
    console.log('       解析：' + JSON.stringify(parsed));
    check(parsed.ok && parsed.type === 'NGFW', 'NGFW 证书识别为 NGFW 产品类别');
    check(parsed.n === 8, '8 项特性全部结构化：' + parsed.n);
    check(parsed.appid === '应用特征库' && parsed.ips === '入侵防护特征库' &&
      parsed.av === '病毒特征库' && parsed.url === 'URL 分类库', '特征库中文对照正确（appid/ips/av/url）');
    check(parsed.ipsec === 'IPSec VPN', '功能模块中文对照正确：ipsecvpn → IPSec VPN');
    check(parsed.tcc === '' && parsed.cfd === '', '没收录的代码留空，不硬编中文');
    check(parsed.ipsEnd === '2027-10-04', '特征库带自己的到期日：' + parsed.ipsEnd);
    check(parsed.ipsOn === 'on' && parsed.cfdOn === 'off', 'enabled 1/0 归一成 on/off');
    check(parsed.cap === '50', '规格（隧道数）跟着解析：' + parsed.cap);
    check(!parsed.detailDump, '特性不再糊进「授权细节」');
    check(parsed.metaN === 8 && parsed.metaIps === '入侵防护特征库', 'toMeta 落库结构保留特性与中文名');

    /* ---------------- 2. 上传到设备：随 parsed 进 pendingLic ---------------- */
    const up = await ev(`(async () => {
      DATA.assets = [];
      DATA.projects = [{ id: 'licfeat-proj', name: 'NGFW 特性测试项目', code: 'E2E-NGFW-001',
        client: { company: ${JSON.stringify(CUSTOMER)} }, status: 'active' }];
      state.view = 'assets'; render(); openAssetModal();
      const input = document.querySelector('#formAsset [data-lic-upload]');
      const dt = new DataTransfer();
      dt.items.add(new File([${JSON.stringify(CERT)}], ${JSON.stringify(FILE_NAME)}, { type: 'text/xml' }));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 900));
      const m = pendingLic[0] || null;
      const norm = m && m.parsed ? normLicParsed(m.parsed) : null;
      return { count: pendingLic.length, n: m ? m.parsed.features.length : 0,
        normN: norm ? norm.features.length : 0, normCn: norm ? (norm.features.find(f => f.key === 'ips') || {}).cn : '' };
    })()`);
    console.log('       上传：' + JSON.stringify(up));
    check(up.count === 1 && up.n === 8, '证书上传后特性随解析结果进 pendingLic');
    check(up.normN === 8 && up.normCn === '入侵防护特征库', '归一化后特性不丢（刷新也能留下）');

    /* ---------------- 3. 详情弹窗：特性模块成表 ---------------- */
    const shown = await ev(`(async () => {
      const m = pendingLic[0];
      openLicDetail('', m.id);
      await new Promise(r => setTimeout(r, 300));
      const box = document.getElementById('licFeat');
      const rows = box ? Array.from(box.querySelectorAll('.lic-feat-row')) : [];
      return {
        head: (document.querySelector('.lic-feat-cnt') || {}).textContent || '',
        rows: rows.length,
        first: rows.length ? rows[0].querySelector('b').textContent : '',
        firstEnd: rows.length ? (rows[0].querySelector('.lic-feat-end') || {}).textContent || '' : '',
        todo: box ? box.querySelectorAll('.lic-feat-todo').length : 0,
        off: box ? box.querySelectorAll('.lic-feat-row.is-off').length : 0,
        stateText: box ? Array.from(box.querySelectorAll('.lic-feat-state')).map(x => x.textContent).join(',') : '',
        codes: box ? Array.from(box.querySelectorAll('.lic-feat-main code')).map(c => c.textContent).join(',') : ''
      };
    })()`);
    console.log('       详情：' + JSON.stringify(shown));
    check(shown.rows === 8, '详情里列出 8 个特性模块：' + shown.rows);
    check(/5 项带独立到期日/.test(shown.head), '标题写明几项带独立到期日：' + shown.head);
    check(shown.first === '应用特征库' && /已过期|到期/.test(shown.firstEnd),
      '特征库排前面并标出到期：' + shown.first + ' / ' + shown.firstEnd);
    check(shown.todo === 2, '未收录中文名的代码标「待补」：' + shown.todo);
    check(shown.off === 1, '未授权的特性置灰：' + shown.off);
    check(shown.stateText === '未授权', '置灰行标「未授权」：' + shown.stateText);
    check(/appid/.test(shown.codes), '行内保留英文代码做对照：' + shown.codes.slice(0, 40));

    /* ---------------- 4. 落库 → 刷新 → 特性还在 ---------------- */
    await ev(`(() => { closeModal(true); const f = document.getElementById('formAsset');
      f.elements.category.value = 'NGFW'; f.requestSubmit(); return true; })()`);
    await waitFor(async () => await ev(`DATA.assets.some(x => (x.sn || '') === '21-19-P-0206')`), '设备建档落库');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    await waitFor(async () => { try { return await ev(boot); } catch (e) { return false; } }, '刷新完成', 60000);
    const after = await ev(`(async () => {
      const a = DATA.assets.find(x => (x.sn || '') === '21-19-P-0206');
      const lic = a && (a.licenses || [])[0];
      const n = lic && lic.parsed && lic.parsed.features ? lic.parsed.features.length : 0;
      if (!lic) return { n: 0 };
      state.view = 'assets'; render();
      openLicDetail(a.id, lic.id);
      await new Promise(r => setTimeout(r, 300));
      const box = document.getElementById('licFeat');
      return { n: n, rows: box ? box.querySelectorAll('.lic-feat-row').length : 0,
        cn: lic.parsed.features.find(f => f.key === 'ips').cn };
    })()`);
    console.log('       刷新后：' + JSON.stringify(after));
    check(after.n === 8 && after.cn === '入侵防护特征库', '刷新后特性与中文名仍在档案里');
    check(after.rows === 8, '刷新后详情照样列出特性模块：' + after.rows);

    /* ---------------- 5. ICEYE（NIDPS）：model 当型号 + <service> 模块 ---------------- */
    const ICEYE = [
      '<license type="try" id="394903" version="5.6.11">',
      '  <product type="ICEYE" model="ips"/>  <expiration begin="20241223" end="20261222" />',
      '  <user name="试用证书6725567" />',
      '  <hashes count="1"><hash value="32C0-59B7-2892-F39F" /></hashes>',
      '  <serial value="32C0-59B7-2892-F39F"/>',
      '  <private><config type="engine" mode="all" nic="4" model="ips" language="zh_CN" libversion="CN" /></private>',
      '  <pubservice><nti key="d2fa399c"/><tac key="e37b846d"/></pubservice>',
      '  <service>',
      '    <function id="1" enabled="true" begin_time="20241223" end_time="20261222" name="application_management" />',
      '    <function id="2" enabled="true" begin_time="20241223" end_time="20261222" name="reputation_lib" />',
      '    <function id="3" enabled="true" begin_time="20241223" end_time="20261222" name="url_category" />',
      '    <function id="4" enabled="true" begin_time="20241223" end_time="20261222" name="antivirus" />',
      '    <function id="5" enabled="true" begin_time="20241223" end_time="20261222" name="tac_cloud" />',
      '    <function id="6" enabled="true" begin_time="20241223" end_time="20261222" name="nti" />',
      '    <function id="7" enabled="true" begin_time="20241223" end_time="20261222" name="idps" />',
      '    <function id="8" enabled="false" begin_time="" end_time="" name="av_stream" />',
      '    <function id="9" enabled="false" begin_time="" end_time="" name="ssl" trial="false"/>',
      '  </service>',
      '</license>'
    ].join('\n');
    const iceye = await ev(`(async () => {
      const r = await LicParse.parseBytes(new TextEncoder().encode(${JSON.stringify(ICEYE)}), 'eoi.agent.lic');
      const f = r.fields || {};
      const by = k => (f.features || []).find(x => x.key === k) || {};
      const meta = LicParse.toMeta(r);
      const norm = normLicParsed(meta);
      const rows = licDetailRows(meta).map(x => x[0] + '=' + x[1]);
      return {
        ok: r.ok, type: f.productType, model: f.model, label: f.modelLabel,
        n: (f.features || []).length, idps: by('idps').cn, end: by('idps').expiration,
        off: (f.features || []).filter(x => x.enabled === 'off').map(x => x.key).join(','),
        todo: (f.features || []).filter(x => !x.cn).map(x => x.key).join(','),
        metaLabel: meta.modelLabel, metaType: meta.modelType,
        normN: norm.features.length, normLabel: norm.modelLabel, normType: norm.modelType,
        row: rows.filter(x => /型号/.test(x)).join(''),
        catRow: rows.filter(x => /产品类别/.test(x)).join(''),
        batch: typeof AssetBatch !== 'undefined' ? AssetBatch.categoryOf(meta) : ''
      };
    })()`);
    console.log('       ICEYE：' + JSON.stringify(iceye));
    check(iceye.ok && iceye.type === 'NIDPS', 'ICEYE 证书按 NIDPS 归档：' + iceye.type);
    check(iceye.model === 'ips' && iceye.label === 'NIPS（入侵防御）', 'model="ips" 读成型号 NIPS（入侵防御）');
    check(iceye.n === 9, '<service> 的 9 个模块全部并进特性：' + iceye.n);
    check(iceye.idps === '入侵防护' && iceye.end === '2026-12-22', 'idps → 入侵防护，带自己的到期日');
    check(iceye.off === 'av_stream,ssl' && iceye.todo === '', '未授权的模块留着并置灰，中文名都收录了');
    check(iceye.metaLabel === 'NIPS（入侵防御）' && iceye.normN === 9 && iceye.normLabel === 'NIPS（入侵防御）',
      'toMeta / normLicParsed 都保留型号与模块（刷新不丢）');
    check(iceye.normType === 'NIPS', 'modelType 落库保留：' + iceye.normType);
    check(iceye.catRow === '产品类别=NIPS', '产品类别按 model 显示 NIPS（全大写）：' + iceye.catRow);
    check(iceye.batch === 'NIPS', '批量导入填到「产品类别」的也是 NIPS：' + iceye.batch);
    check(/ips · NIPS（入侵防御）/.test(iceye.row), '详情「产品系列 / 型号」显示 model 与型号：' + iceye.row);

    console.log('\nNGFW / ICEYE 特性解析：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.log('FAIL  运行异常：' + ((e && e.message) || e));
  } finally {
    cleanup();
    if (fail) process.exitCode = 1;
  }
})();
