/* 问题 / 待办「涉及设备」多选回归：勾选、移除、清空、落库与旧数据兼容。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8831, CDP = 9365;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-logmulti-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 两份项目、四台设备：一条老数据只挂 d1，一条新数据直接挂 d1+d2 */
    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const dev = (id, pid, sn, model) => ({ id, projectId: pid, sn, model, category: 'ADS',
        ip: '', stage: 'warranty', stageLog: [], licenses: [] });
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p1', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) },
          { id: 'p2', name: '项目乙', code: 'P2', status: 'active', client: Object.assign({ company: '客户乙' }, base) }
        ],
        people: [], plans: [], logs: [
          { id: 'l1', projectId: 'p1', date: todayKey(), kind: 'todo', title: '老数据一台设备', detail: '', status: 'open',
            solution: '', owner: '', ownerId: '', assetId: 'd1', planIds: [], updates: [], createdAt: Date.now(), resolvedAt: null },
          { id: 'l2', projectId: 'p1', date: todayKey(), kind: 'issue', title: '新数据两台设备', detail: '', status: 'open',
            solution: '', owner: '', ownerId: '', assetId: 'd1', assetIds: ['d1', 'd2'], planIds: [], updates: [],
            createdAt: Date.now(), resolvedAt: null }
        ], tickets: [], attachments: [], knowledge: [], events: [], batches: [], slots: [], copies: [],
        templates: [], templatesSeeded: true,
        assets: [dev('d1', 'p1', '26-35-GF-0006', 'ADS-M'), dev('d2', 'p1', '26-35-GF-0056', 'ADS-M'),
          dev('d3', 'p1', '26-35-GF-0057', 'UTSNXI-VM100C'), dev('d4', 'p2', '26-38-00-1640', 'ADS-M')],
        accounts: []
      }));
      state.view = 'issues'; render();
      return true;
    })()`);
    await settle();

    const legacy = await ev(`(() => { const l = DATA.logs.find(x => x.id === 'l1');
      return { ids: l.assetIds, first: l.assetId }; })()`);
    check(JSON.stringify(legacy.ids) === '["d1"]' && legacy.first === 'd1', '老的单设备数据 normalize 成 assetIds=["d1"]');
    const multi = await ev(`(() => { const l = DATA.logs.find(x => x.id === 'l2');
      return { ids: l.assetIds, first: l.assetId }; })()`);
    check(JSON.stringify(multi.ids) === '["d1","d2"]' && multi.first === 'd1', '多台数据 assetIds 全保留，assetId 留第一台');

    /* 老记录编辑时也能看到原来那台设备被勾上 */
    await ev(`closeModal(); openLogModal('l1')`);
    await settle();
    const legacyForm = await ev(`(() => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      return { multi: !!(sel && sel.multiple), checked: sel ? Array.from(sel.selectedOptions).map(o => o.value) : [],
        text: sel ? sel.parentElement.querySelector('.ui-select-text').textContent : '' };
    })()`);
    check(legacyForm.multi && JSON.stringify(legacyForm.checked) === '["d1"]', '编辑老记录时原设备仍勾选');

    /* 新建表单：字段标签、控件属性、选项数 */
    await ev(`closeModal(); openLogModal(null, todayKey(), 'todo', '')`);
    await settle();
    const form = await ev(`(() => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      const label = sel && sel.closest('.field').querySelector('label');
      const btn = sel && sel.parentElement.querySelector('[data-ui-trigger]');
      return { exist: !!sel, multi: !!(sel && sel.multiple), flag: sel && sel.dataset.uiMulti,
        label: label ? label.textContent : '', opts: sel ? sel.options.length : 0,
        btn: !!btn, text: btn ? btn.querySelector('.ui-select-text').textContent : '' };
    })()`);
    check(form.exist && form.multi && form.flag === '1', '新增问题表单用多选下拉（name=assetIds）');
    check(/涉及设备/.test(form.label) && /可多选/.test(form.label), '字段标签写「涉及设备 · 可多选」');
    check(form.opts === 5 && form.btn && /不关联设备/.test(form.text), '设备选项含空项 + 4 台，触发器显示默认文案');

    /* 连勾两台：每次都重新查询选项，因为重绘后旧节点已脱离 DOM */
    const pick = await ev(`(async () => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      sel.parentElement.querySelector('[data-ui-trigger]').click();
      await new Promise(r => setTimeout(r, 150));
      const clickOpt = async i => {
        const opts = document.querySelectorAll('#uiSelectList .ui-select-opt');
        opts[i].click(); await new Promise(r => setTimeout(r, 120));
      };
      await clickOpt(0);
      const after1 = { open: !document.getElementById('uiSelectPanel').hidden,
        picked: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length };
      await clickOpt(1);
      return { after1, open: !document.getElementById('uiSelectPanel').hidden,
        checked: Array.from(sel.selectedOptions).map(o => o.value),
        chips: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length,
        text: sel.parentElement.querySelector('.ui-select-text').textContent };
    })()`);
    check(pick.after1.open && pick.after1.picked === 1, '勾第一台后面板不关，顶部出现 1 枚 chip');
    check(pick.open && pick.checked.length === 2 && pick.chips === 2, '接着勾第二台仍不关，累计 2 台 / 2 枚 chip');
    check(/已选 2 台/.test(pick.text), '触发器文字写「已选 2 台 · 第一台 SN」');

    /* 单枚移除 / 全部清空 */
    const rm = await ev(`(async () => {
      const sel = document.querySelector('#formLogEdit select[name="assetIds"]');
      document.querySelector('#uiSelectPicked [data-picked-x]').click();
      await new Promise(r => setTimeout(r, 120));
      const one = { checked: Array.from(sel.selectedOptions).map(o => o.value),
        chips: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length,
        open: !document.getElementById('uiSelectPanel').hidden };
      document.querySelector('[data-multi-clear]').click();
      await new Promise(r => setTimeout(r, 120));
      return { one, checked: Array.from(sel.selectedOptions).map(o => o.value),
        chips: document.querySelectorAll('#uiSelectPicked .ui-picked-chip').length,
        open: !document.getElementById('uiSelectPanel').hidden };
    })()`);
    check(rm.one.checked.length === 1 && rm.one.chips === 1 && rm.one.open, '点 × 只移除一台，其余选择保留');
    check(rm.checked.length === 0 && rm.chips === 0 && rm.open, '点「清空」全部撤掉，面板仍可继续勾选');

    /* 换项目只保留该项目设备 */
    const switched = await ev(`(async () => {
      const f = document.getElementById('formLogEdit');
      const sel = f.querySelector('select[name="assetIds"]');
      sel.parentElement.querySelector('[data-ui-trigger]').click();
      await new Promise(r => setTimeout(r, 100));
      document.querySelectorAll('#uiSelectList .ui-select-opt')[0].click();
      await new Promise(r => setTimeout(r, 100));
      const pj = f.querySelector('select[name="projectId"]');
      pj.value = 'p2'; pj.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      const after = f.querySelector('select[name="assetIds"]');
      return { opts: Array.from(after.options).map(o => o.value).filter(Boolean),
        checked: Array.from(after.selectedOptions).map(o => o.value) };
    })()`);
    check(JSON.stringify(switched.opts) === '["d4"]' && switched.checked.length === 0,
      '改项目后设备只列该项目，跨项目已勾设备自动撤掉');

    /* 回到项目甲，勾两台并保存 */
    const saved = await ev(`(async () => {
      const f = document.getElementById('formLogEdit');
      const pj = f.querySelector('select[name="projectId"]');
      pj.value = 'p1'; pj.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      const sel = f.querySelector('select[name="assetIds"]');
      sel.parentElement.querySelector('[data-ui-trigger]').click();
      await new Promise(r => setTimeout(r, 100));
      for (const i of [0, 1]) {
        document.querySelectorAll('#uiSelectList .ui-select-opt')[i].click();
        await new Promise(r => setTimeout(r, 100));
      }
      document.getElementById('uiSelectPanel').hidden = true;
      f.querySelector('[name="title"]').value = 'DDOS 变更涉及两台设备';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 900));
      const l = DATA.logs[DATA.logs.length - 1];
      return { title: l.title, ids: l.assetIds, first: l.assetId };
    })()`);
    check(saved.title === 'DDOS 变更涉及两台设备', '保存后标题正确写入');
    check(JSON.stringify(saved.ids) === '["d1","d2"]' && saved.first === 'd1', '两台设备都落库，assetId 仍是第一台');

    /* 详情、关联面板、报告与知识沉淀都按全量设备走 */
    const detail = await ev(`(() => {
      openIssueModal(DATA.logs[DATA.logs.length - 1].id);
      const row = Array.from(document.querySelectorAll('.issue-meta-item'))
        .find(x => /涉及设备/.test(x.textContent || ''));
      return { row: !!row, chips: row ? row.querySelectorAll('.ent-chip').length : 0,
        text: row ? row.textContent : '' };
    })()`);
    check(detail.row && detail.chips === 2 && /0006/.test(detail.text) && /0056/.test(detail.text),
      '问题详情「涉及设备」列出两台 SN');

    const refs = await ev(`(() => {
      const l = DATA.logs[DATA.logs.length - 1];
      return { d2: refsOf('asset', 'd2').logs.some(x => x.id === l.id),
        draft: HubLogic.knowledgeDraftFromLog(l).assetIds,
        ctx: issueReportCtx(l).assets.map(a => a.sn) };
    })()`);
    check(refs.d2, '设备 d2 的关联面板能看到这条问题');
    check(JSON.stringify(refs.draft) === '["d1","d2"]', '从问题沉淀知识时把两台设备都带过去');
    check(refs.ctx.length === 2, '工单报告上下文包含两台设备');

    const audit = await ev(`(() => {
      const l = DATA.logs[DATA.logs.length - 1];
      const backup = DATA.assets;
      DATA.assets = backup.filter(a => a.id !== 'd2');
      const hit = auditRefs().filter(x => x.type === 'log' && x.id === l.id && /设备已删除/.test(x.text));
      DATA.assets = backup;
      return hit.length;
    })()`);
    check(audit === 1, '多台设备里删掉其中一台，关联自检能点出这条问题');

    console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
