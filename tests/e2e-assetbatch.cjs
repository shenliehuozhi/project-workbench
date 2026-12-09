/* 资产台账 · 批量录入回归
 * 覆盖：多份 License 按 SN 归并生成设备、同 SN 续期合并、客户不符不录入、
 * 跨项目 SN 冲突、手工加行、确认落库与文件存储、重复导入只补充不重建。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8816, CDP = 9351;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-assetbatch-'));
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

function licXml(o) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<license id="' + o.cert + '" type="permanent" version="1.0">' +
      '<product type="' + (o.product || 'WAF') + '" version="6.0"/>' +
      '<product_detail><type value="' + (o.type || 'WAF V6') + '"/></product_detail>' +
      '<user name="' + o.customer + '"/>' +
      '<serial value="' + o.serial + '"/>' +
      '<expiration start="' + o.begin + '" end="' + o.end + '"/>' +
      '<hashes count="1"><hash value="' + o.hash + '"/></hashes>' +
    '</license>';
}
const FILES = [
  { name: 'fw1.lic', cert: 'CERT-1', serial: 'SN-A1', hash: 'AAAA-BBBB-CCCC-DDDD',
    begin: '2026-01-01', end: '2027-01-01', customer: '星海供应链' },
  { name: 'fw1-renew.lic', cert: 'CERT-2', serial: 'SN-A1', hash: 'AAAA-BBBB-CCCC-DDDD',
    begin: '2027-01-01', end: '2028-01-01', customer: '星海供应链' },
  { name: 'update.lic', cert: 'CERT-4', serial: 'SN-EX', hash: 'EEEE-FFFF-0000-1111',
    begin: '2026-05-01', end: '2029-01-01', customer: '星海供应链', product: 'ICEYE', type: 'UTS-NDR' },
  { name: 'other-project.lic', cert: 'CERT-5', serial: 'SN-OTHER', hash: '2222-3333-4444-5555',
    begin: '2026-01-01', end: '2027-01-01', customer: '星海供应链' },
  { name: 'wrong-customer.lic', cert: 'CERT-6', serial: 'SN-M1', hash: '6666-7777-8888-9999',
    begin: '2026-01-01', end: '2027-01-01', customer: '另一客户' }
];
const RENEW2 = { name: 'fw1-2029.lic', cert: 'CERT-9', serial: 'SN-A1', hash: 'AAAA-BBBB-CCCC-DDDD',
  begin: '2028-01-01', end: '2029-01-01', customer: '星海供应链' };
const FILE_PAYLOAD = JSON.stringify(FILES.map(f => ({ name: f.name, xml: licXml(f) })));
const RENEW_PAYLOAD = JSON.stringify([{ name: RENEW2.name, xml: licXml(RENEW2) }]);
const DUP_PAYLOAD = JSON.stringify(FILES.slice(0, 2).map(f => ({ name: f.name, xml: licXml(f) })));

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

    /* 隔离数据：两个客户项目 + 一个跨项目设备 */
    const seeded = await ev(`(() => {
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '星海防火墙交付', code: 'XH-FW', status: 'active',
            client: { company: '星海供应链', contact: '', phone: '', email: '', address: '' } },
          { id: 'p2', name: '另一客户项目', code: 'OT-01', status: 'active',
            client: { company: '另一客户', contact: '', phone: '', email: '', address: '' } }
        ],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [{ id: 'a-ex', projectId: 'p1', sn: 'SN-EX', model: 'F5000', brand: 'H3C',
          category: '', hash: '', location: '', ip: '', note: '', warrantyStart: '', warrantyEnd: '',
          stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'a-other', projectId: 'p2', sn: 'SN-OTHER', model: '别的设备',
            category: '服务器', stage: 'warranty', stageLog: [], licenses: [] }]
      }));
      state.view = 'assets'; state.assetTab = 'assets'; state.assetProject = 'p1';
      render();
      return { assets: DATA.assets.length };
    })()`);
    check(seeded.assets === 2, '隔离数据注入（两个项目、两台设备）');

    /* 打开批量录入 */
    const opened = await ev(`(() => {
      const hubBtn = document.querySelector('[data-action="asset-batch-hub"]');
      if (hubBtn) hubBtn.click();
      const b = document.querySelector('#modal [data-kind="asset"]');
      if (b) b.click();
      const modal = document.getElementById('modal');
      const sel = document.getElementById('abatchProject');
      const emptyDefault = !!(sel && sel.value === '');
      if (sel) { sel.value = 'p1'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      return { btn: !!b, open: !!document.getElementById('formAssetBatch'), emptyDefault,
        project: sel && sel.value, hint: (document.getElementById('abatchCustomerHint') || {}).textContent || '' };
    })()`);
    check(opened.btn && opened.open, '「批量录入 → 开始录入设备」打开设备批量录入弹窗');
    check(opened.emptyDefault, '批量录入：默认不自动选项目，由用户自己挑');
    check(opened.project === 'p1' && /星海供应链/.test(opened.hint), '手动选项目后显示对应客户');

    /* 上传 5 份证书：2 份同 SN、1 份补现有设备、1 份跨项目、1 份客户不符 */
    await ev(`(() => {
      const files = ${FILE_PAYLOAD};
      const dt = new DataTransfer();
      files.forEach(f => dt.items.add(new File([f.xml], f.name, { type: 'text/xml' })));
      const input = document.getElementById('abatchLicFile');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(async () => {
      try { return await ev(`abatchState && !abatchState.busy && abatchState.entries.length === 5`); }
      catch (e) { return false; }
    }, '5 份证书解析完成');

    const plan1 = await ev(`(() => {
      const r = abatchPlan();
      const stats = document.getElementById('abatchStats').textContent;
      const rows = r.rows.map(x => ({ sn: x.sn, act: x.act, lics: (x.newLics || []).length }));
      return { stats: stats, rows: rows, s: r.stats };
    })()`);
    check(plan1.s.add === 1 && plan1.s.update === 1 && plan1.s.mismatch === 1 && plan1.s.conflict === 1,
      '预览动作分类：新增 1 / 补充 1 / 客户不符 1 / 跨项目 1');
    check(plan1.s.licenses === 3, '同一 SN 的两份证书合并，本批共挂 3 份证书');
    check(/新增 1 台/.test(plan1.stats) && /将挂证书 3 份/.test(plan1.stats), '统计条同步显示新增与证书份数');
    const a1Row = plan1.rows.find(x => x.sn === 'SN-A1');
    check(a1Row && a1Row.act === 'add' && a1Row.lics === 2, 'SN-A1 合并成一台设备、挂 2 份证书');

    /* 批量填写：实施阶段刷到所有可录入行（客户不符 / 跨项目行不动） */
    const fillStage = await ev(`(() => {
      const f = document.getElementById('abatchFillField');
      f.value = 'stage'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const v = document.getElementById('abatchFillValue');
      v.value = 'installing'; v.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="abatch-apply-fill"]').click();
      const r = abatchPlan();
      return { msg: abatchState.msg, a1: r.rows.find(x => x.sn === 'SN-A1'),
        ex: r.rows.find(x => x.sn === 'SN-EX'), other: r.rows.find(x => x.sn === 'SN-OTHER') };
    })()`);
    check(fillStage.a1 && fillStage.a1.stage === 'installing' && fillStage.ex.stage === 'installing',
      '批量填写：实施阶段刷到新增与补充行');
    check(/应用到 2 行/.test(fillStage.msg) && fillStage.other.stage === '',
      '批量填写跳过客户不符 / 跨项目行');

    /* 证书行逐行修改：类别 / 品牌 / 型号 / 数量 / 位置 / IP / 三个版本号 */
    const edited = await ev(`(() => {
      window.__abSet = (sn, field, val) => {
        const tr = Array.from(document.querySelectorAll('.abatch-row')).find(x => {
          const el = x.querySelector('[data-abatch-field="sn"]'); return el && el.value === sn;
        });
        if (!tr) return false;
        const el = tr.querySelector('[data-abatch-field="' + field + '"]');
        if (!el) return false;
        el.value = val;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      };
      const ok = {};
      [['category', '边界防护'], ['brand', 'H3C'], ['model', 'F5000'], ['quantity', '2'],
        ['location', 'A 机房'], ['ip', '10.20.1.21'], ['firmware', 'V7.1.064'],
        ['swVersion', 'V6.0.7 R2'], ['sigVersion', 'IPS-2026.06.01']]
        .forEach(p => { ok[p[0]] = window.__abSet('SN-A1', p[0], p[1]); });
      const r = abatchPlan().rows.find(x => x.sn === 'SN-A1');
      return { ok: ok, snap: { category: r.category, brand: r.brand, model: r.model,
        qty: r.quantity, ip: r.ip, fw: r.firmware, sw: r.swVersion, sig: r.sigVersion, stage: r.stage } };
    })()`);
    check(Object.keys(edited.ok).every(k => edited.ok[k]) && edited.snap.category === '边界防护' &&
      edited.snap.brand === 'H3C' && edited.snap.model === 'F5000' && edited.snap.qty === '2' &&
      edited.snap.fw === 'V7.1.064' && edited.snap.sw === 'V6.0.7 R2' &&
      edited.snap.sig === 'IPS-2026.06.01' && edited.snap.stage === 'installing',
      '证书行可逐行修改类别 / 品牌 / 型号 / 数量 / 版本号');

    /* 手工加一行并填写 */
    await ev(`document.querySelector('[data-action="abatch-add-row"]').click(); true`);
    const manual = await ev(`(() => {
      const snEl = document.querySelector('#abatchTableWrap .abatch-row.is-invalid [data-abatch-field="sn"]');
      let snOk = false;
      if (snEl) { snEl.value = 'sn-man'; snEl.dispatchEvent(new Event('change', { bubbles: true })); snOk = true; }
      const ok = [['model', 'PowerEdge R750'], ['category', '服务器'], ['location', 'A 机房'],
        ['stage', 'toAccept'], ['quantity', '3'], ['firmware', 'V7.2'],
        ['swVersion', 'V7.2.1'], ['sigVersion', '20260701']]
        .map(p => window.__abSet('SN-MAN', p[0], p[1])).every(Boolean);
      return snOk && ok;
    })()`);
    check(manual, '手工行补填 SN 后进入待录入');
    await waitFor(async () => {
      try { return await ev(`abatchPlan().rows.some(x => x.sn === 'SN-MAN' && x.act === 'add')`); }
      catch (e) { return false; }
    }, '手工行进入新增');
    const plan2 = await ev(`({ s: abatchPlan().stats, text: document.getElementById('abatchStats').textContent })`);
    check(plan2.s.add === 2 && /新增 2 台/.test(plan2.text), '手工行与证书行一起计入新增');

    /* 确认落库 */
    await ev(`document.getElementById('formAssetBatch').requestSubmit(); true`);
    await waitFor(async () => {
      try { return await ev(`abatchState === null && document.getElementById('modalLayer').hidden`); }
      catch (e) { return false; }
    }, '批量录入保存完成');

    const saved = await ev(`(async () => {
      const a1 = DATA.assets.find(x => x.sn === 'SN-A1');
      const ex = DATA.assets.find(x => x.sn === 'SN-EX');
      const man = DATA.assets.find(x => x.sn === 'SN-MAN');
      const bad = DATA.assets.find(x => x.sn === 'SN-M1');
      const other = DATA.assets.find(x => x.sn === 'SN-OTHER');
      const blob = a1 && a1.licenses[0] ? await licGet(a1.licenses[0].id) : null;
      return {
        a1: !!a1, a1lic: a1 ? a1.licenses.length : 0, a1cat: a1 && a1.category,
        a1start: a1 && a1.warrantyStart, a1end: a1 && a1.warrantyEnd,
        a1stage: a1 && a1.stage, a1qty: a1 && a1.quantity, a1fw: a1 && a1.firmware,
        a1sw: a1 && a1.swVersion, a1sig: a1 && a1.sigVersion,
        a1log: a1 ? (a1.stageLog || []).length : -1,
        exlic: ex ? ex.licenses.length : 0, excat: ex && ex.category, exend: ex && ex.warrantyEnd,
        exstage: ex && ex.stage, exfw: ex && ex.firmware,
        exlog: ex && (ex.stageLog || []).map(x => x.note).join('|'),
        man: !!man && man.model === 'PowerEdge R750' && man.category === '服务器' && man.location === 'A 机房',
        manStage: man && man.stage, manQty: man && man.quantity, manFw: man && man.firmware,
        manSw: man && man.swVersion, manSig: man && man.sigVersion,
        bad: !!bad, otherLic: other ? other.licenses.length : 0, otherPid: other && other.projectId,
        event: DATA.events.filter(e => /批量录入资产/.test(e.text)).length,
        blob: !!(blob && blob.size > 0)
      };
    })()`);
    check(saved.a1 && saved.a1lic === 2, 'SN-A1 新增并挂上 2 份证书');
    check(saved.a1cat === '边界防护' && saved.a1start === '2027-01-01' && saved.a1end === '2028-01-01',
      '证书行改写类别并带入续期后的维保区间');
    check(saved.a1stage === 'installing' && saved.a1qty === 2 &&
      saved.a1fw === 'V7.1.064' && saved.a1sw === 'V6.0.7 R2' && saved.a1sig === 'IPS-2026.06.01',
      '新增设备落库：实施阶段 / 数量 / 三个版本号');
    check(saved.a1log === 1, '批量指定的实施阶段写入阶段履历');
    check(saved.exstage === 'installing' && !saved.exfw && /批量录入时调整/.test(saved.exlog),
      '已有设备按批量填写改阶段并留履历，未填的版本号不被别人的行覆盖');
    check(saved.exlic === 1 && saved.excat === 'NIDPS' && saved.exend === '2029-01-01',
      '已存在设备只补空字段并挂新证书；产品类别取 product type，ICEYE 记为 NIDPS');
    check(saved.man, '手工行按填写内容落库');
    check(saved.manStage === 'toAccept' && saved.manQty === 3 && saved.manFw === 'V7.2' &&
      saved.manSw === 'V7.2.1' && saved.manSig === '20260701',
      '手工行的阶段 / 数量 / 版本号一并落库');
    check(!saved.bad, '客户不符的证书没有生成设备');
    check(saved.otherPid === 'p2' && saved.otherLic === 0, '跨项目 SN 冲突未改挂、未挂证书');
    check(saved.event === 1, '批量录入写入一条项目动态');
    check(saved.blob, 'License 原文件已写入存储');

    /* 重复导入：先识别为已存在，再补一份续期证书 */
    await ev(`(() => {
      document.querySelector('[data-action="asset-batch-hub"]').click();
      document.querySelector('#modal [data-kind="asset"]').click();
      const sel = document.getElementById('abatchProject');
      if (sel) { sel.value = 'p1'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    })()`);
    await ev(`(() => {
      const files = ${DUP_PAYLOAD};
      const dt = new DataTransfer();
      files.forEach(f => dt.items.add(new File([f.xml], f.name, { type: 'text/xml' })));
      const input = document.getElementById('abatchLicFile');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(async () => {
      try { return await ev(`abatchState && !abatchState.busy && abatchState.entries.length === 2`); }
      catch (e) { return false; }
    }, '重复证书解析完成');
    const dup = await ev(`({ s: abatchPlan().stats, disabled: document.getElementById('abatchConfirm').disabled,
      text: document.getElementById('abatchStats').textContent })`);
    check(dup.s.skip === 1 && dup.s.licenses === 0 && dup.disabled === true, '重复证书识别为已存在，确认按钮不可用');

    await ev(`(() => {
      const files = ${RENEW_PAYLOAD};
      const dt = new DataTransfer();
      files.forEach(f => dt.items.add(new File([f.xml], f.name, { type: 'text/xml' })));
      const input = document.getElementById('abatchLicFile');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(async () => {
      try { return await ev(`abatchState && !abatchState.busy && abatchState.entries.length === 3`); }
      catch (e) { return false; }
    }, '续期证书解析完成');
    const renewPlan = await ev(`({ s: abatchPlan().stats, text: document.getElementById('abatchStats').textContent })`);
    check(renewPlan.s.update === 1 && renewPlan.s.licenses === 1, '续期证书识别为补充，将挂 1 份');
    await ev(`document.getElementById('formAssetBatch').requestSubmit(); true`);
    await waitFor(async () => {
      try { return await ev(`abatchState === null && document.getElementById('modalLayer').hidden`); }
      catch (e) { return false; }
    }, '续期补录保存完成');
    const after = await ev(`(() => {
      const a1 = DATA.assets.find(x => x.sn === 'SN-A1');
      return { n: DATA.assets.filter(x => x.sn === 'SN-A1').length,
        lics: a1 ? a1.licenses.length : 0, end: a1 && a1.warrantyEnd };
    })()`);
    check(after.n === 1 && after.lics === 3 && after.end === '2029-01-01', '重复导入只补证书不重建，维保到期推后');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n资产批量录入回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
