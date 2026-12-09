/* 批量表单「防误操作丢内容」回归
 * 1) 空表关闭不打扰；有内容才弹确认
 * 2) 继续编辑：弹窗和内容都还在
 * 3) 存草稿并关闭 → 下次打开自动恢复 + 草稿条；丢弃草稿后不再恢复
 * 4) 直接「关闭」= 丢掉且不留草稿
 * 5) 输入不 blur 也已经进 state（不会因为没触发 change 而丢）
 * 6) 切项目会清行 → 先确认；取消则停在原项目
 * 7) 批量编辑 / 批量录入设备 也各有一道确认
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8833, CDP = 9365;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-accguard-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(120); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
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
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1584,1000', '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1200));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      localStorage.removeItem('wbTableDraft:accbatch');
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      DATA = finalizeData(normalize({
        projects: [
          { id: 'pa', name: '客户A的WAF项目', code: 'A-WAF', status: 'active',
            client: { company: '客户A', contact: '', phone: '', email: '', address: '' } },
          { id: 'pb', name: '客户B的NDR项目', code: 'B-NDR', status: 'active',
            client: { company: '客户B', contact: '', phone: '', email: '', address: '' } }
        ],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'as-a1', projectId: 'pa', sn: 'SN-A1', model: 'WAF-5000', category: 'ADS', ip: '10.0.0.11', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-a2', projectId: 'pa', sn: 'SN-A2', model: 'WAF-3000', category: 'ADS', ip: '', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-b1', projectId: 'pb', sn: 'SN-B1', model: 'NDR-1000', category: 'NDR', ip: '10.1.0.11', stage: 'warranty', stageLog: [], licenses: [] }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      return true;
    })()`);

    /* 点关闭 → 等确认框（没有的话就是直接关了） */
    const clickClose = `(async () => {
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      const layer = document.getElementById('confirmLayer');
      return {
        confirm: !layer.hidden,
        title: document.getElementById('confirmTitle').textContent,
        ok: document.getElementById('confirmOk').textContent,
        cancel: document.getElementById('confirmCancel').textContent,
        third: document.getElementById('confirmThird').hidden ? '' : document.getElementById('confirmThird').textContent,
        modalOpen: !document.getElementById('modalLayer').hidden
      };
    })()`;
    const answer = async which => ev(`(async () => {
      const b = document.getElementById('confirm${which}');
      if (b && !b.hidden) b.click();
      await new Promise(r => setTimeout(r, 260));
      return { confirmOpen: !document.getElementById('confirmLayer').hidden,
        modalOpen: !document.getElementById('modalLayer').hidden };
    })()`);

    /* ---------- 1. 空表：直接关，不打扰 ---------- */
    const emptyClose = await ev(`(async () => {
      openAccountBatchModal('pa');
      const rows = accBatchState.rows.length;
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      return { rows, confirm: !document.getElementById('confirmLayer').hidden,
        modalOpen: !document.getElementById('modalLayer').hidden };
    })()`);
    check(emptyClose.rows === 2, '预铺 2 台设备（pa 有 2 台）');
    check(!emptyClose.confirm && !emptyClose.modalOpen, '什么都没填时点关闭：直接关，不弹确认');

    /* ---------- 2. 输入不 blur 也进 state ---------- */
    const typed = await ev(`(() => {
      openAccountBatchModal('pa');
      const el = document.querySelector('[data-accbatch-field="username"]');
      el.focus(); el.value = 'admin1';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return { state: accBatchState.rows[0].username, dirty: accBatchHasContent(), touched: !!accBatchState.touched };
    })()`);
    check(typed.state === 'admin1', '只输入不 blur：值已经写进 state（不会因为没触发 change 丢掉）');
    check(typed.dirty && typed.touched, '填过内容后判定为「有内容」');

    /* ---------- 2b. 边打边自动存草稿（防刷新 / 崩溃） ---------- */
    const autoSave = await ev(`(async () => {
      localStorage.removeItem('wbTableDraft:accbatch');
      const el = document.querySelector('[data-accbatch-field="username"]');
      el.value = 'admin1'; el.dispatchEvent(new Event('input', { bubbles: true }));
      const immediate = !!localStorage.getItem('wbTableDraft:accbatch');
      await new Promise(r => setTimeout(r, 800));
      const raw = localStorage.getItem('wbTableDraft:accbatch');
      const d = raw ? JSON.parse(raw) : null;
      return { immediate, later: !!raw, name: d ? (d.rows[0] || {}).username : '' };
    })()`);
    check(!autoSave.immediate && autoSave.later && autoSave.name === 'admin1',
      '边打边自动存草稿（不用等关闭，刷新 / 崩溃也能捞回来）');

    /* ---------- 3. 有内容点关闭 → 弹确认 ---------- */
    const confirm1 = await ev(clickClose);
    check(confirm1.confirm && confirm1.title === '这些账号还没提交',
      '有内容点关闭：先弹确认（' + confirm1.title + '）');
    check(confirm1.ok === '存草稿并关闭' && confirm1.cancel === '继续编辑' && confirm1.third === '关闭',
      '三个选项：存草稿并关闭 / 继续编辑 / 关闭');
    check(confirm1.modalOpen, '确认框弹出时弹窗还在（没先把表格关掉）');

    /* ---------- 4. 继续编辑：内容都在 ---------- */
    const back = await answer('Cancel');
    const still = await ev(`(() => ({
      modal: !document.getElementById('modalLayer').hidden,
      rows: accBatchState.rows.length,
      name: accBatchState.rows[0].username,
      input: (document.querySelector('[data-accbatch-field="username"]') || {}).value || ''
    }))()`);
    check(!back.confirmOpen && back.modalOpen && still.modal, '选「继续编辑」：确认框关掉，弹窗还在');
    check(still.name === 'admin1' && still.input === 'admin1', '继续编辑后填的内容原样还在');

    /* ---------- 5. 存草稿并关闭 → 下次自动恢复 ---------- */
    await ev(clickClose);
    const saved = await answer('Ok');
    const draftRaw = await ev(`(() => {
      const raw = localStorage.getItem('wbTableDraft:accbatch');
      return raw ? { ok: true, n: (JSON.parse(raw).rows || []).length } : { ok: false };
    })()`);
    check(!saved.modalOpen && !saved.confirmOpen, '选「存草稿并关闭」：弹窗关掉');
    check(draftRaw.ok && draftRaw.n === 2, '整张表存进本机草稿（2 行）');

    const restored = await ev(`(() => {
      openAccountBatchModal();
      return {
        rows: accBatchState.rows.length,
        name: accBatchState.rows[0].username,
        bar: !!document.querySelector('#modal .draft-bar'),
        barTxt: (document.querySelector('#modal .draft-txt') || {}).textContent || '',
        banner: !!document.getElementById('accBatchProject')
      };
    })()`);
    check(restored.rows === 2 && restored.name === 'admin1', '再打开「批量录入账号」：自动恢复草稿内容');
    check(restored.bar && /已恢复上次没提交的 2 行/.test(restored.barTxt), '顶部有「已恢复」提示条，说明是哪一次');
    check(restored.banner, '恢复的是同一张表（项目下拉等控件都在）');

    /* ---------- 6. 丢弃草稿 ---------- */
    const dropped = await ev(`(async () => {
      document.querySelector('[data-action="accbatch-drop-draft"]').click();
      await new Promise(r => setTimeout(r, 120));
      return { bar: !!document.querySelector('#modal .draft-bar'),
        stored: !!localStorage.getItem('wbTableDraft:accbatch'),
        rows: accBatchState.rows.length, name: accBatchState.rows[0].username };
    })()`);
    check(!dropped.bar && !dropped.stored, '「丢弃草稿」：提示条消失、本机草稿清掉');
    check(dropped.rows === 2 && dropped.name === 'admin1', '丢弃草稿不动当前表格内容');

    /* ---------- 7. 关闭（第三个按钮）= 丢掉且不留草稿 ---------- */
    const discarded = await ev(`(async () => {
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      const t = document.getElementById('confirmThird');
      t.click();
      await new Promise(r => setTimeout(r, 260));
      return { modalOpen: !document.getElementById('modalLayer').hidden,
        stored: !!localStorage.getItem('wbTableDraft:accbatch'),
        state: accBatchState === null };
    })()`);
    check(!discarded.modalOpen && discarded.state, '选「关闭」：弹窗关掉、批量状态清空');
    check(!discarded.stored, '选「关闭」：本机不留草稿');
    const reopen = await ev(`(() => {
      openAccountBatchModal('pa');
      const r = { rows: accBatchState.rows.length, name: accBatchState.rows[0].username,
        bar: !!document.querySelector('#modal .draft-bar') };
      accBatchDraftDrop(); closeModal({ hard: true });
      return r;
    })()`);
    check(reopen.rows === 2 && reopen.name === '' && !reopen.bar, '丢掉草稿后重新打开：回到预铺空表，不会再「诈尸」');

    /* ---------- 8. 切项目：先确认 ---------- */
    const switchAsk = await ev(`(async () => {
      openAccountBatchModal('pa');
      const el = document.querySelector('[data-accbatch-field="username"]');
      el.value = 'ops1'; el.dispatchEvent(new Event('input', { bubbles: true }));
      const sel = document.getElementById('accBatchProject');
      sel.value = 'pb'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      return { confirm: !document.getElementById('confirmLayer').hidden,
        title: document.getElementById('confirmTitle').textContent,
        body: document.getElementById('confirmBody').textContent,
        ok: document.getElementById('confirmOk').textContent,
        project: accBatchState.projectId, rows: accBatchState.rows.length };
    })()`);
    check(switchAsk.confirm && switchAsk.title === '切换项目会清空当前行',
      '填了内容再换项目：先弹确认，不直接重建行');
    check(/2 行会被清空/.test(switchAsk.body), '确认文案说清会清掉几行：' + switchAsk.body.slice(0, 40));
    check(switchAsk.project === 'pa' && switchAsk.rows === 2, '确认框弹出时还没动数据');

    const stay = await ev(`(async () => {
      document.getElementById('confirmCancel').click();
      await new Promise(r => setTimeout(r, 240));
      return { project: accBatchState.projectId,
        sel: document.getElementById('accBatchProject').value,
        name: accBatchState.rows[0].username, rows: accBatchState.rows.length,
        confirm: !document.getElementById('confirmLayer').hidden };
    })()`);
    check(!stay.confirm && stay.project === 'pa' && stay.sel === 'pa', '选「留在当前项目」：下拉回到原项目，不会显示成 pb');
    check(stay.name === 'ops1' && stay.rows === 2, '留在原项目时已填的行一行没少');

    const goSwitch = await ev(`(async () => {
      const sel = document.getElementById('accBatchProject');
      sel.value = 'pb'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('confirmOk').click();
      await new Promise(r => setTimeout(r, 260));
      return { project: accBatchState.projectId, rows: accBatchState.rows.length,
        dev: accBatchState.rows[0].assetId, confirm: !document.getElementById('confirmLayer').hidden };
    })()`);
    check(!goSwitch.confirm && goSwitch.project === 'pb' && goSwitch.dev === 'as-b1',
      '选「仍然切换」：按新项目重铺行，设备只留 pb 的');
    await ev(`closeModal({ hard: true }); accBatchDraftDrop();`);

    /* ---------- 9. 批量编辑：改动才拦 ---------- */
    const bulkEmpty = await ev(`(async () => {
      state.view = 'assets'; state.assetTab = 'assets'; state.assetProject = 'pa';
      state.assetPick = { 'as-a1': true }; render();
      openAssetBulkModal();
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      return { confirm: !document.getElementById('confirmLayer').hidden,
        modalOpen: !document.getElementById('modalLayer').hidden };
    })()`);
    check(!bulkEmpty.confirm && !bulkEmpty.modalOpen, '批量编辑没动过任何格子：关闭不打扰');

    const bulkDirty = await ev(`(async () => {
      openAssetBulkModal();
      const cell = document.querySelector('[data-abulk-cell="as-a1"][data-key="location"]');
      cell.value = '机房 A 排'; cell.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      const out = { confirm: !document.getElementById('confirmLayer').hidden,
        title: document.getElementById('confirmTitle').textContent,
        body: document.getElementById('confirmBody').textContent,
        ok: document.getElementById('confirmOk').textContent };
      document.getElementById('confirmCancel').click();
      await new Promise(r => setTimeout(r, 200));
      return out;
    })()`);
    check(bulkDirty.confirm && bulkDirty.title === '改动还没保存',
      '批量编辑改了格子：关闭前提示（' + bulkDirty.title + '）');
    check(/1 行、1 格/.test(bulkDirty.body) && bulkDirty.ok === '放弃改动并关闭',
      '提示写清改了几行几格，按钮是「放弃改动并关闭」');
    await ev(`closeModal({ hard: true });`);

    /* ---------- 10. 批量录入设备：选了/加了行才拦 ---------- */
    const devBatch = await ev(`(async () => {
      openAssetBatchModal();
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 160));
      const empty = !document.getElementById('confirmLayer').hidden ? 'confirm' : 'closed';
      if (empty === 'confirm') { document.getElementById('confirmCancel').click(); await new Promise(r => setTimeout(r, 160)); }
      else openAssetBatchModal();
      document.querySelector('[data-action="abatch-add-row"]').click();
      document.querySelector('#modal [data-action="close-modal"]').click();
      await new Promise(r => setTimeout(r, 200));
      const out = { empty, confirm: !document.getElementById('confirmLayer').hidden,
        title: document.getElementById('confirmTitle').textContent,
        body: document.getElementById('confirmBody').textContent };
      document.getElementById('confirmCancel').click();
      await new Promise(r => setTimeout(r, 160));
      closeModal({ hard: true });
      return out;
    })()`);
    check(devBatch.empty === 'closed', '批量录入设备：空批次关闭不打扰');
    check(devBatch.confirm && devBatch.title === '设备还没录入',
      '加了行再关闭：提示这批设备还没录入');
    check(/1 台/.test(devBatch.body) && /重新来一遍/.test(devBatch.body),
      '提示说清有几台、以及关掉会怎样：' + devBatch.body.slice(0, 30));

    console.log('\n批量表单防丢内容：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
