/* 批量录入账号：一台设备多个账号（设备格 rowspan + 组内序号 + 加账号）
 * 1) 预铺：一台设备一格，账号行跟在格子里
 * 2) 「加账号」：只在同一台设备下添行，设备下拉不重复出现
 * 3) 「每台设备各加一个账号」：批量铺第二套账号，没填账号名的组跳过
 * 4) 换设备 = 换整组；两组合并回去
 * 5) 落库：同一台设备的多条账号 assetId 一致
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8831, CDP = 9363;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-accmulti-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1000));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* ---------- 隔离数据：3 台设备，as-1 已有一个账号 ---------- */
    await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '客户A的WAF项目', code: 'A-WAF', status: 'active',
          client: { company: '客户A', contact: '', phone: '', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        accounts: [{ id: 'ac-old', projectId: 'pa', assetId: 'as-1', platform: 'NHWF', accountType: '系统管理员',
          username: 'superadmin', credential: '', credEnc: 0, url: 'https://10.0.0.11', role: '超级管理员',
          status: 'active', expireDate: '', ownerId: '', owner: '', note: '' }],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          { id: 'as-1', projectId: 'pa', sn: 'SN-1', model: 'WAF-5000', category: 'NHWF', ip: '10.0.0.11', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-2', projectId: 'pa', sn: 'SN-2', model: 'WAF-3000', category: 'NHWF', ip: '10.0.0.12', stage: 'warranty', stageLog: [], licenses: [] },
          { id: 'as-3', projectId: 'pa', sn: 'SN-3', model: 'WAF-2000', category: 'NHWF', ip: '', stage: 'warranty', stageLog: [], licenses: [] }
        ]
      }));
      state.view = 'assets'; state.assetTab = 'accounts'; state.assetProject = 'pa'; render();
      openAccountBatchModal('pa');
      return true;
    })()`);

    /* ---------- 1. 预铺：一台设备一格 ---------- */
    const seed = await ev(`(() => {
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      return {
        rows: accBatchState.rows.length,
        groups: accBatchGroups().length,
        cells: cells.length,
        spans: cells.map(td => +td.getAttribute('rowspan')),
        sels: document.querySelectorAll('[data-accbatch-field="assetId"]').length,
        addBtns: document.querySelectorAll('[data-action="accbatch-add-same"]').length,
        idx: Array.from(document.querySelectorAll('.accb-idx')).map(x => x.textContent.trim()),
        have: Array.from(document.querySelectorAll('.accb-have')).map(x => x.textContent.trim()),
        arrow: document.querySelectorAll('.accb-dev-meta').length,
        add: (() => {
          const b = document.querySelector('[data-action="accbatch-add-same"]');
          const r = b.getBoundingClientRect();
          const sel = b.closest('.accb-dev').querySelector('select').getBoundingClientRect();
          return { text: (b.textContent || '').trim(), svg: !!b.querySelector('svg'),
            tip: b.getAttribute('data-tip') || '', label: b.getAttribute('aria-label') || '',
            w: Math.round(r.width), h: Math.round(r.height), selH: Math.round(sel.height) };
        })()
      };
    })()`);
    check(seed.rows === 3 && seed.groups === 3, '预铺：3 台设备 → 3 行、3 组');
    check(seed.cells === 3 && seed.spans.join(',') === '1,1,1', '每台设备占一格，初始各 1 行（rowspan=1）');
    check(seed.sels === 3 && seed.addBtns === 3, '每台设备只有一个设备下拉 + 一个「加账号」按钮');
    check(seed.idx.join(',') === '1,1,1', '每台设备下第一个账号序号都是 1');
    check(seed.have.join(',') === '库中已有 1', '库里已登记过账号的设备提示「库中已有 1」（只在有记录的格上出现）');
    check(seed.arrow === 1, '单账号且库里没有记录时不占第二行（只有 as-1 显示说明行）');
    check(seed.add.text === '' && seed.add.svg, '「加账号」只剩一个加号图标，不再占文字位置');
    check(seed.add.w <= 30, '加号只是窄窄一列（' + seed.add.w + 'px），不挤设备下拉');
    check(seed.add.h === seed.add.selH, '加号高度跟设备下拉对齐（' + seed.add.h + ' / ' + seed.add.selH + '）');
    check(/再加一个账号/.test(seed.add.tip) && /只填账号/.test(seed.add.tip),
      '说明写进悬停提示：' + seed.add.tip.replace(/\n/g, ' / '));
    check(seed.add.label === '加账号', '无文字按钮补 aria-label，读屏仍知道是什么');

    /* ---------- 2. 加账号：只加同一台设备，设备下拉不重复 ---------- */
    const add = await ev(`(() => {
      const first = document.querySelector('[data-action="accbatch-add-same"]');
      const dev = first.closest('.accb-dev-cell').querySelector('select').value;
      first.click();
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      const rows = accBatchState.rows;
      const nr = rows[1];
      const a = assetById(dev);
      return {
        dev, span: +cells[0].getAttribute('rowspan'), cells: cells.length,
        sels: document.querySelectorAll('[data-accbatch-field="assetId"]').length,
        rows: rows.length,
        sameDev: nr.assetId === dev,
        plat: nr.platform, url: nr.url, autoUrl: nr.urlAuto,
        expectUrl: assetLoginUrl(a),
        badge: (cells[0].querySelector('.accb-count') || {}).textContent || '',
        idx: Array.from(document.querySelectorAll('.accb-idx')).slice(0, 2).map(x => x.textContent.trim()),
        focused: (document.activeElement && document.activeElement.dataset || {}).accbatchField || '',
        focusEid: (document.activeElement && document.activeElement.dataset || {}).eid || '',
        newEid: nr.eid,
        msg: document.getElementById('accBatchMsg').textContent
      };
    })()`);
    check(add.span === 2 && add.cells === 3 && add.rows === 4, '「加账号」：该设备格变 2 行，总行数 4，格数仍是 3');
    check(add.sels === 3, '设备下拉仍是 3 个（没有为第二个账号重复一个设备下拉）');
    check(add.sameDev, '新账号自动落在同一台设备下（assetId 相同）');
    check(add.plat === 'NHWF' && add.url === add.expectUrl && add.autoUrl === true,
      '新账号继承平台，并按设备 IP 带出登录地址');
    check(add.badge === '2 个账号', '设备格徽标显示「2 个账号」');
    check(add.idx.join(',') === '1,2', '组内序号 1、2：能看出是第几个账号');
    check(add.focused === 'username' && add.focusEid === add.newEid, '加完直接把光标放到新账号的「账号 / 用户名」上');
    check(/第 2 个账号/.test(add.msg), '提示写清楚是这台设备的第 2 个账号');

    /* ---------- 3. 再加一个 → 3 行 ---------- */
    const add3 = await ev(`(() => {
      const first = document.querySelector('[data-action="accbatch-add-same"]');
      first.click();
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      return { span: +cells[0].getAttribute('rowspan'), rows: accBatchState.rows.length,
        badge: (cells[0].querySelector('.accb-count') || {}).textContent || '',
        idx: Array.from(document.querySelectorAll('.accb-idx')).slice(0, 3).map(x => x.textContent.trim()) };
    })()`);
    check(add3.span === 3 && add3.rows === 5, '再点一次「加账号」：同一台设备 3 个账号（总行数 5）');
    check(add3.badge === '3 个账号' && add3.idx.join(',') === '1,2,3', '徽标与组内序号同步到 3');

    /* ---------- 4. 每台设备各加一个账号 ---------- */
    const each = await ev(`(() => {
      /* 先把所有账号名填满，避免「没填就跳过」的规则挡着 */
      accBatchState.rows.forEach((r, i) => { r.username = 'u' + (i + 1); });
      accBatchRefresh();
      document.querySelector('[data-action="accbatch-add-each"]').click();
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      return {
        rows: accBatchState.rows.length,
        spans: cells.map(td => +td.getAttribute('rowspan')),
        groups: accBatchGroups().length,
        badges: cells.map(td => (td.querySelector('.accb-count') || {}).textContent || ''),
        msg: document.getElementById('accBatchMsg').textContent
      };
    })()`);
    check(each.groups === 3 && each.spans.join(',') === '4,2,2', '「每台设备各加一个账号」：三台设备各 +1（4/2/2 行）');
    check(each.rows === 8, '总行数 3+1+1+1+2 = 8（原 5 行 + 每台 1 行）');
    check(each.badges.join('|') === '4 个账号|2 个账号|2 个账号', '每格徽标都跟着更新');
    check(/已给 3 台设备各加 1 行账号/.test(each.msg), '结果提示说明给了几台设备各加一行');

    /* 有组没填账号名 → 跳过，不叠空行 */
    const eachSkip = await ev(`(() => {
      accBatchState.rows.forEach(r => { if (r.username === 'u8') r.username = ''; });
      accBatchRefresh();
      const before = accBatchState.rows.length;
      const eid = accBatchGroups()[2].rows[0].eid;
      accBatchState.rows.forEach(r => { if (r.assetId === 'as-3') r.username = ''; });
      accBatchRefresh();
      document.querySelector('[data-action="accbatch-add-each"]').click();
      return { before, after: accBatchState.rows.length, msg: document.getElementById('accBatchMsg').textContent, eid };
    })()`);
    check(eachSkip.after === eachSkip.before, '组里还有没填账号名的行 → 这台设备跳过，不叠空行');
    check(/台设备的账号还没填/.test(eachSkip.msg), '跳过原因写在提示里：' + eachSkip.msg);

    /* ---------- 5. 换设备 = 换整组 ---------- */
    const switchDev = await ev(`(() => {
      const head = document.querySelector('[data-accbatch-field="assetId"]');
      const eid = head.dataset.eid;
      const before = accBatchGroups()[0].rows.map(r => r.eid);
      head.value = 'as-2'; head.dispatchEvent(new Event('change', { bubbles: true }));
      const g = accBatchGroups();
      const asTwo = g.find(x => x.assetId === 'as-2');
      return {
        before,
        moved: before.every(id => (asTwo.rows.some(r => r.eid === id))),
        asTwoRows: asTwo ? asTwo.rows.length : 0,
        groups: g.length,
        sels: document.querySelectorAll('[data-accbatch-field="assetId"]').length,
        cells: Array.from(document.querySelectorAll('.accb-dev-cell')).map(td => +td.getAttribute('rowspan')),
        rows: accBatchState.rows.length,
        focusDev: (document.activeElement && document.activeElement.dataset || {}).eid === eid
      };
    })()`);
    check(switchDev.moved && switchDev.asTwoRows === 6, '改设备：这一组 4 行整组跟到新设备，并与原有 2 行合并成 6 行');
    check(switchDev.groups === 2 && switchDev.sels === 2, '合并后组数与设备下拉都减到 2 个');
    check(switchDev.cells.join(',') === '6,2' && switchDev.rows === 8, '设备格 rowspan 跟着重算（6 行 / 2 行）');
    check(switchDev.focusDev, '换完设备焦点还在这个设备下拉上（不用重新找）');

    /* 换到没 IP 的设备：自动带出的地址撤掉，手写的不动 */
    const urlFollow = await ev(`(() => {
      const g0 = accBatchGroups()[0];
      accBatchState.rows.forEach(r => { r.url = ''; r.urlAuto = true; });
      accBatchRefresh();
      const sel = document.querySelector('[data-accbatch-field="assetId"]');
      sel.value = 'as-3'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const cleared = accBatchGroups().find(x => x.assetId === 'as-3').rows.every(r => !r.url);
      const sel2 = document.querySelector('[data-accbatch-field="assetId"]');
      sel2.value = 'as-2'; sel2.dispatchEvent(new Event('change', { bubbles: true }));
      const back = accBatchGroups().find(x => x.assetId === 'as-2').rows.every(r => r.url === 'https://10.0.0.12');
      return { cleared, back };
    })()`);
    check(urlFollow.cleared, '换到没有 IP 的设备：整组自动带出的登录地址一起撤掉');
    check(urlFollow.back, '再换回有 IP 的设备：整组登录地址重新带出');

    /* ---------- 6. 落库：同设备多条账号 ---------- */
    const saved = await ev(`(async () => {
      accBatchState.rows.forEach((r, i) => { if (!String(r.username || '').trim()) r.username = 'fill' + (i + 1); });
      accBatchRefresh();
      const before = DATA.accounts.length;
      document.getElementById('formAccountBatch').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 600));
      const added = DATA.accounts.slice(before);
      const byDev = {};
      added.forEach(a => { const k = a.assetId || ''; byDev[k] = (byDev[k] || 0) + 1; });
      return { n: added.length, byDev, tab: state.assetTab,
        sameDevAll: added.filter(a => a.assetId === 'as-2').every(a => a.platform === 'NHWF') };
    })()`);
    check(saved.n === 8, '确认录入：8 行账号一次落库（共 ' + saved.n + ' 条）');
    check(Object.keys(saved.byDev).join(',') === 'as-2' && saved.byDev['as-2'] === 8,
      '落库的账号按设备归位：同一台设备下 8 条（' + JSON.stringify(saved.byDev) + '）');
    check(saved.sameDevAll, '同一台设备的账号平台都写对了（NHWF）');
    check(saved.tab === 'accounts', '录入完成停在账号资产 tab');

    /* ---------- 7. 删中间一行：rowspan 回落 ---------- */
    const del = await ev(`(() => {
      state.assetProject = 'pa'; render(); openAccountBatchModal('pa');
      /* 每次点都会重绘，按钮要重新拿 */
      document.querySelector('[data-action="accbatch-add-same"]').click();
      document.querySelector('[data-action="accbatch-add-same"]').click();   // 第一台设备 3 行
      const before = Array.from(document.querySelectorAll('.accb-dev-cell')).map(td => +td.getAttribute('rowspan'));
      const rows = accBatchState.rows;
      /* 删掉组内第二个账号 */
      document.querySelectorAll('[data-action="accbatch-del-row"]')[1].click();
      const after = Array.from(document.querySelectorAll('.accb-dev-cell')).map(td => +td.getAttribute('rowspan'));
      const sameDev = accBatchState.rows.slice(0, 2).every(r => r.assetId === 'as-1');
      return { before, after, sameDev, rows: accBatchState.rows.length };
    })()`);
    check(del.before[0] === 3 && del.after[0] === 2, '删掉组内一行：设备格 rowspan 从 3 回到 2');
    check(del.sameDev && del.rows === 4, '剩下的账号仍挂在同一台设备下');

    /* ---------- 8. 「添加一行」= 独立的不关联设备组 ---------- */
    const newRow = await ev(`(() => {
      document.querySelector('[data-action="accbatch-add-row"]').click();
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      const last = accBatchState.rows[accBatchState.rows.length - 1];
      return { groups: accBatchGroups().length, cells: cells.length,
        lastDev: last.assetId || '', spans: cells.map(td => +td.getAttribute('rowspan')).slice(-1),
        selCount: document.querySelectorAll('[data-accbatch-field="assetId"]').length };
    })()`);
    check(newRow.groups === 4 && newRow.lastDev === '', '「添加一行」新增一组「不关联设备」，不影响已有设备的组');
    check(newRow.selCount === 4, '新组也有自己的设备下拉（可以再挂到某台设备上）');

    /* ---------- 9. 设备多的时候不掉链子：60 台照样一格一台 ---------- */
    const scale = await ev(`(() => {
      modalFrames = []; document.getElementById('modalLayer').hidden = true; document.getElementById('modal').innerHTML = '';
      const assets = [];
      for (let i = 1; i <= 60; i++) {
        assets.push({ id: 'sc-' + i, projectId: 'pc', sn: '26-20-LY-' + String(i).padStart(4, '0'),
          model: 'NFNX3-HF200', category: 'NGWF', ip: '10.30.0.' + i, stage: 'warranty', stageLog: [], licenses: [] });
      }
      DATA.projects.push({ id: 'pc', name: '大项目', code: 'BIG', status: 'active',
        client: { company: '大客户', contact: '', phone: '', email: '', address: '' } });
      DATA.assets = DATA.assets.concat(assets);
      const t0 = performance.now();
      openAccountBatchModal('pc');
      const cost = Math.round(performance.now() - t0);
      const cells = Array.from(document.querySelectorAll('.accb-dev-cell'));
      const out = { cost, cells: cells.length, rows: accBatchState.rows.length,
        spans: cells.filter(td => +td.getAttribute('rowspan') === 1).length,
        sels: document.querySelectorAll('[data-accbatch-field="assetId"]').length,
        addBtns: document.querySelectorAll('[data-action="accbatch-add-same"]').length };
      closeModal({ hard: true });
      return out;
    })()`);
    check(scale.cells === 60 && scale.rows === 60 && scale.spans === 60,
      '60 台设备：一格一台、rowspan 全 1（' + scale.cells + '/' + scale.rows + '）');
    check(scale.sels === 60 && scale.addBtns === 60, '每台设备仍各有一个设备下拉和一个「加账号」');
    check(scale.cost < 3000, '60 台设备打开弹窗不卡（' + scale.cost + 'ms）');

    console.log('\n一台设备多账号：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); cleanup(); process.exit(1); });
