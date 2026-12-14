/* 企业微信推送 UI e2e：配置卡渲染 / 字段识别 / 保存 API / 推送按钮
 * 用临时数据目录 + 独立端口 + 无头 Chrome；推送 API 用 mock 拦截，不真发外网。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8858, CDP = 8892;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecom-e2e-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const SCHEMA_OBJ = {
  schema: {
    fDfdRn: { title: '日期', type: 'date_time' },
    f8RZeu: { title: '单选', type: 'single_select', enum: ['上午', '下午', '全天', '夜晚'] },
    fShOs4: { title: '实施人员', type: 'user' },
    fL6Bhi: { title: '工作内容', type: 'text' },
    fhaSAX: { title: '是否打卡', type: 'single_select', enum: ['是', '否'] }
  },
  add_records: []
};
const KEY = 'B'.repeat(60);
const WEBHOOK = 'https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=' + KEY;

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
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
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
    check(await ev(`DB.mode()`) === 'server', '测试运行在服务端模式');

    /* 1. 数据管理页有配置卡 */
    const card = await ev(`(async () => {
      state.view = 'data'; render();
      /* 配置卡是异步拉取各表状态后才画全的：等两张标签、同步开关、表单都到位再断言。
         只等第一个标签会撞上「卡画了一半」——标签有了，同步开关还没补上 */
      for (let i = 0; i < 100; i++) {
        if (document.querySelectorAll('[data-action="wecom-tab"]').length >= 2 &&
            document.querySelector('[data-action="wecom-sync-toggle"]') &&
            document.querySelector('.wecom-form')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const html = document.getElementById('content').innerHTML;
      return { title: /企业微信 · 智能表格同步/.test(html), hasUrl: !!document.getElementById('wecomUrlInput'),
        hasSchema: !!document.getElementById('wecomSchemaInput'), mentionNoAdmin: /不需要管理员建自建应用/.test(html),
        hasTest: !!document.querySelector('[data-action="wecom-test"]'),
        styled: !!document.querySelector('.wecom-form'),
        hasSync: !!document.querySelector('[data-action="wecom-sync-toggle"]') && /每周日自动同步/.test(html),
        tabs: Array.prototype.map.call(document.querySelectorAll('[data-action="wecom-tab"]'), b => b.dataset.table) };
    })()`);
    check(card.title && card.hasUrl && card.hasSchema && card.mentionNoAdmin, '数据管理页渲染企业微信配置卡');
    check(!card.hasTest, '未配置时不显示「测试连接」按钮');
    check(card.styled, '配置卡使用美化后的表单布局');
    check(card.hasSync, '配置卡显示每周日自动同步设置');
    check(card.tabs && card.tabs.indexOf('task') >= 0 && card.tabs.indexOf('project') >= 0,
      '配置卡显示任务安排表/项目信息表两个标签页');

    /* 2. 保存配置（含示例 JSON），key 不回显 */
    const saved = await ev(`(async () => {
      document.getElementById('wecomUrlInput').value = ${JSON.stringify(WEBHOOK)};
      document.getElementById('wecomSchemaInput').value = ${JSON.stringify(JSON.stringify(SCHEMA_OBJ))};
      const r = await fetch('/api/wecom', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ url: document.getElementById('wecomUrlInput').value, schema: document.getElementById('wecomSchemaInput').value }) });
      const j = await r.json();
      return { ok: r.ok, configured: j.configured, hasSchema: j.hasSchema, keyLeaked: JSON.stringify(j).includes('B'.repeat(20)),
        mask: j.url, fields: j.schema ? Object.keys(j.schema).length : 0 };
    })()`);
    check(saved.ok && saved.configured && saved.hasSchema, '保存 Webhook 与示例 JSON 成功');
    check(!saved.keyLeaked && /…/.test(saved.mask), '响应只含掩码，不泄露 key：' + saved.mask);
    check(saved.fields === 5, 'schema 字段完整下发：' + saved.fields);

    /* 3. 重新渲染，字段映射识别 */
    const mapped = await ev(`(async () => {
      wecomCfg = null; await loadWecomCfg(); render();
      await new Promise(r => setTimeout(r, 100));
      const html = document.getElementById('content').innerHTML;
      return { hasFields: /wecom-fields/.test(html), hasDate: /日期/.test(html) && /wecom-field/.test(html),
        idleCount: (html.match(/wecom-field is-idle/g) || []).length };
    })()`);
    check(mapped.hasFields && mapped.hasDate, '配置卡展示识别出的字段用途');

    /* 3a2. 成员列：直接按姓名写入，不再要求人员映射（企微接受姓名数组） */
    const umap = await ev(`(async () => {
      const html = document.getElementById('content').innerHTML;
      const noInput = !document.getElementById('wecomUserMapInput');
      const tag = /成员·按姓名写入/.test(html), hint = /直接写入姓名/.test(html);
      return { noInput, tag, hint };
    })()`);
    check(umap.noInput && umap.tag && umap.hint, '成员列标注「按姓名写入」，配置卡不再出现人员映射');

    /* 3b. 配置完成后出现「测试连接」按钮，点击调用 /api/wecom/test 并提示删除测试记录 */
    const testUI = await ev(`(async () => {
      const b = document.querySelector('[data-action="wecom-test"]');
      const has = !!b;
      window.__testCalled = false;
      const orig = window.fetch;
      window.fetch = function(url, opts) {
        if (url === '/api/wecom/test') {
          window.__testCalled = true;
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true, recordId:'rec-test-1', count:1, fields:5 }) });
        }
        return orig.apply(this, arguments);
      };
      await wecomTest();
      window.fetch = orig;
      const toast = (document.getElementById('toast')||{}).textContent || '';
      return { has, called: window.__testCalled, toast };
    })()`);
    check(testUI.has, '配置完成后配置卡出现「测试连接」按钮');
    check(testUI.called, '点测试连接调用 /api/wecom/test');
    check(/连接成功/.test(testUI.toast) && /rec-test-1/.test(testUI.toast) && /删除/.test(testUI.toast),
      '测试成功提示含记录 ID 并提醒删除：' + testUI.toast);

    /* 3c. 测试失败时给出错误提示 */
    const testFail = await ev(`(async () => {
      const orig = window.fetch;
      window.fetch = function(url) {
        if (url === '/api/wecom/test') return Promise.resolve({ ok:false, json: () => Promise.resolve({ error:'企微返回错误（851003）：无权限' }) });
        return orig.apply(this, arguments);
      };
      await wecomTest();
      window.fetch = orig;
      return (document.getElementById('toast')||{}).textContent || '';
    })()`);
    check(/851003|无权限/.test(testFail), '测试失败时展示企微返回的错误：' + testFail);

    /* 4. 工作安排页有推送按钮；无数据时不弹确认 */
    const btn = await ev(`(async () => {
      state.view = 'calendar'; render();
      await new Promise(r => setTimeout(r, 100));
      const b = document.querySelector('[data-action="wecom-push"]');
      return { has: !!b, label: b ? b.textContent.trim() : '' };
    })()`);
    check(btn.has && /推送到企业微信/.test(btn.label), '工作安排工具栏有「推送到企业微信」按钮（常驻，不收进更多）');

    /* 5. 生成记录并预览（mock push API，验证前端确实调用了它） */
    const preview = await ev(`(async () => {
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'广发银行WAF', code:'GF-001', manager:'唐绍庆', status:'active', color:COLORS[0], client:{company:'广发银行'} }],
        people: [{ id:'pe1', name:'唐绍庆' }],
        plans: [
          { id:'m1', projectId:'p1', date:'2026-11-16', period:'morning', title:'## 盘点接口联调', status:'todo', staff:'唐绍庆', createdAt:100 },
          { id:'m2', projectId:'p1', date:'2026-11-17', period:'morning', title:'## 已取消不该推送', status:'cancel', staff:'唐绍庆', createdAt:110 },
          { id:'m3', projectId:'p1', date:'2026-11-18', period:'morning', title:'## 顺延原记录不该推送', status:'carry', carryTo:'2026-11-20', staff:'唐绍庆', createdAt:120 }
        ],
        logs:[], assets:[], tickets:[], accounts:[], batches:[], slots:[], attachments:[], knowledge:[], events:[],
        templates:[], templatesSeeded:true
      }));
      state.weekStart = fromKey('2026-11-16');
      await loadWecomCfg();
      const g = wecomRecordsFor(weekKeys().slice(0,5));
      const works = g.result.records.map(r => r.values.fL6Bhi);
      return { count: g.result.records.length, date: g.result.records[0].values.fDfdRn,
        work: g.result.records[0].values.fL6Bhi, period: g.result.records[0].values.f8RZeu[0].text, works };
    })()`);
    check(preview.count === 1 && preview.work === '盘点接口联调' && preview.period === '上午',
      '按示例 schema 生成 1 条记录，工作内容去 Markdown、时段正确');
    check(preview.count === 1 && !preview.works.some(w => /取消|顺延原记录/.test(w)),
      '取消与顺延原记录不推送（退场口径与日历/复制一致）');

    /* 5a. 示例 JSON 里有「项目经理」列时，按人员档案姓名写入（不写括号账号） */
    const mgrPreview = await ev(`(async () => {
      const saved = wecomCfg.schema;
      wecomCfg.schema = Object.assign({}, saved, { fMgr: { title:'项目经理', type:'user' } });
      const proj = DATA.projects.find(p => p.id === 'p1');
      proj.manager = '唐绍庆(账号)'; proj.managerId = 'pe1';
      const g = wecomRecordsFor(weekKeys().slice(0,5));
      const rec = g.result.records[0];
      wecomCfg.schema = saved;
      return { v: rec && rec.values.fMgr, source: !!WecomPush.SOURCE_KEYS.manager };
    })()`);
    check(Array.isArray(mgrPreview.v) && mgrPreview.v[0] === '唐绍庆' && mgrPreview.source,
      '前端预览把项目经理列写成人员档案姓名：' + JSON.stringify(mgrPreview));

    /* 手动推送改走服务端预览：状态未更新(todo)时拒绝并列出 */
    const blocked = await ev(`(async () => {
      window.__prevCalled = false;
      const orig = window.fetch;
      window.fetch = function(url, opts) {
        if (url === '/api/wecom/sync/preview') {
          window.__prevCalled = true;
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true, week:[], total:1,
            pendingTodo:[{id:'m1',date:'2026-11-16',title:'还没更新状态'}], records:[], skipped:[] }) });
        }
        return orig.apply(this, arguments);
      };
      wecomPushPreview();
      await new Promise(r => setTimeout(r, 500));
      window.fetch = orig;
      const body = (document.getElementById('modal')||{}).textContent || '';
      return { called: window.__prevCalled, blocked: /还不能推送|未更新状态/.test(body), shows: /还没更新状态/.test(body), body: body.slice(0,200) };
    })()`);
    check(blocked.called && blocked.blocked && blocked.shows, '有安排未更新状态时，推送被阻止并列出是哪几条');
    await ev(`closeModal()`);

    const pushed = await ev(`(async () => {
      window.__pushBody = null;
      const orig = window.fetch;
      window.fetch = function(url, opts) {
        if (url === '/api/wecom/sync/push') {
          window.__pushBody = JSON.parse(opts.body);
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true, count:1, added:1, updated:0, ids:['r1'] }) });
        }
        return orig.apply(this, arguments);
      };
      wecomPushMeta = { records: [{ values: { fL6Bhi: '盘点接口联调' } }], planIds: ['m1'] };
      await wecomPushGo();
      window.fetch = orig;
      return { body: window.__pushBody, toast: (document.getElementById('toast')||{}).textContent || '' };
    })()`);
    check(pushed.body && pushed.body.records.length === 1 && pushed.body.records[0].values.fL6Bhi === '盘点接口联调',
      '点确认推送后调用 /api/wecom/sync/push，包体含 add_records');
    check(pushed.body && pushed.body.planIds && pushed.body.planIds[0] === 'm1',
      '推送包体带上 planIds，供服务端分流新增/更新');
    check(/新建 1 条 \/ 更新 0 条/.test(pushed.toast), '推送成功提示回报新建/更新条数');

    /* 5c. 推送范围跟着「当前查看的周」走：切到上上周再点推送，推的就是上上周 */
    const prevWeek = await ev(`(async () => {
      /* 「上上周」是按今天算出来的相对说法，所以日期也按今天推，不能写死某一天 */
      const start = mondayOf(new Date(Date.now() - 14 * 86400000));
      state.weekStart = start;
      const keys = weekKeys();
      window.__weekBody = null;
      const orig = window.fetch;
      window.fetch = function(url, opts) {
        if (url === '/api/wecom/sync/preview') {
          window.__weekBody = JSON.parse(opts.body);
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true,
            week: window.__weekBody.week, total:2, added:0, updated:1, unchanged:1,
            records: [{ values: { fL6Bhi: '两周前那条' } }], planIds: ['old1'],
            changed: [{ id:'old1', title:'两周前那条', kind:'update' }], skipped: [] }) });
        }
        return orig.apply(this, arguments);
      };
      wecomPushPreview();                        /* 不带参数 = 当前查看的这一周 */
      /* 预览是异步渲染的：等弹窗里出现「上上周」再读，别用固定 sleep 赌 */
      let body = '';
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) {
        body = (document.getElementById('modal') || {}).textContent || '';
        if (/上上周/.test(body)) break;
        await new Promise(r => setTimeout(r, 100));
      }
      window.fetch = orig;
      return { week: window.__weekBody && window.__weekBody.week,
        rel: /上上周/.test(body), range: body.indexOf(keys[0]) >= 0 && body.indexOf(keys[6]) >= 0,
        expect: keys[0] + ' ~ ' + keys[6], body: body.slice(0, 160) };
    })()`);
    check(prevWeek.week && prevWeek.week[0] === prevWeek.expect.split(' ~ ')[0] &&
      prevWeek.week[6] === prevWeek.expect.split(' ~ ')[1],
      '切到上上周点推送，预览请求带的就是上上周（' + prevWeek.expect + '）');
    check(prevWeek.rel && prevWeek.range, '预览弹窗写明「上上周」与具体日期，不会误以为推本周');
    await ev(`closeModal(); state.weekStart = mondayOf(new Date()); render()`);

    /* 5b. 预览弹窗标注「新建 / 更新」，不再提示重复会建行 */
    const previewLabel = await ev(`(async () => {
      const orig = window.fetch;
      window.fetch = function(url) {
        if (url === '/api/wecom/sync/preview') {
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true, week:[], total:2, fresh:0,
            added:1, updated:1, pendingTodo:[], skipped:[],
            records:[{values:{fL6Bhi:'新的一条'}},{values:{fL6Bhi:'改过的一条'}}], planIds:['a','b'] }) });
        }
        return orig.apply(this, arguments);
      };
      wecomPushPreview();
      await new Promise(r => setTimeout(r, 500));
      window.fetch = orig;
      const body = (document.getElementById('modal')||{}).textContent || '';
      return { body: body.slice(0,400) };
    })()`);
    check(/1 条新建/.test(previewLabel.body) && /1 条更新已有行/.test(previewLabel.body) && /不会产生重复行/.test(previewLabel.body),
      '预览弹窗标注新建/更新条数，并说明不会重复建行');
    await ev(`closeModal()`);

    /* 5b2. 任务安排也按内容指纹增量：行上有 record_id + 指纹且没改 → 预览不写；改一条 → 只更新它 */
    const taskDelta = await ev(`(async () => {
      /* 前面的推送测试只改了内存 DATA，reload 后已回到种子数据；这里重设并落库 */
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'广发银行WAF', code:'GF-001', manager:'唐绍庆', status:'active', color:COLORS[0], client:{company:'广发银行'} }],
        people: [{ id:'pe1', name:'唐绍庆' }],
        plans: [{ id:'m1', projectId:'p1', date:'2026-11-16', period:'morning', title:'盘点接口联调', status:'done', staff:'唐绍庆', createdAt:100 }],
        logs:[], assets:[], tickets:[], accounts:[], batches:[], slots:[], attachments:[], knowledge:[], events:[],
        templates:[], templatesSeeded:true
      }));
      await DB.save(DATA);
      state.weekStart = fromKey('2026-11-16');
      const row0 = (DATA.plans || []).find(x => x.id === 'm1');
      if (!row0) return { skip: true, dbg: 'no-m1', ids: (DATA.plans || []).map(p => p.id).slice(0, 8), wk: weekKeys()[0] };
      const q = await (await fetch('/api/wecom/sync/preview', { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify({ week: weekKeys() }) })).json();
      const pid = (q.planIds || [])[0], h = (q.hashes || [])[0];
      const row = (DATA.plans || []).find(x => x.id === pid);
      if (!row || !h) return { skip: true, dbg: 'no-plan', wk: weekKeys()[0], total: q.total, n: (q.records||[]).length };
      row.wecomRecordId = 'rec-task-1'; row.wecomHash = h;
      await DB.save(DATA);
      const same = await (await fetch('/api/wecom/sync/preview', { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify({ week: weekKeys() }) })).json();
      /* 同一状态下打开弹窗，应提示「没有变化」并给重写入口 */
      wecomPushPreview();
      for (let i = 0; i < 25 && !(document.getElementById('modal') || {}).textContent; i++) await new Promise(r => setTimeout(r, 100));
      const m = document.getElementById('modal');
      const txt = m ? m.textContent.replace(/\\s+/g,' ') : '';
      const hasForce = !!document.querySelector('[data-action="wecom-push-force"]');
      if (m) closeModal();
      row.title = (row.title || '') + '（改过）';
      await DB.save(DATA);
      const diff = await (await fetch('/api/wecom/sync/preview', { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify({ week: weekKeys() }) })).json();
      /* 复原 */
      row.wecomRecordId = ''; row.wecomHash = ''; row.title = String(row.title).replace(/（改过）$/, '');
      row.status = 'todo';
      await DB.save(DATA);
      return { skip:false, modalText: txt.slice(0,120), hasForce,
        same: { n:(same.records||[]).length, same:same.unchanged, add:same.added, upd:same.updated },
        diff: { n:(diff.records||[]).length, upd:diff.updated, ids:diff.planIds } };
    })()`);
    check(!taskDelta.skip && taskDelta.same.n === 0 && taskDelta.same.same >= 1,
      '任务安排内容与指纹一致时预览跳过：' + JSON.stringify(taskDelta.same || taskDelta));
    check(taskDelta.hasForce && /没有变化/.test(taskDelta.modalText || ''),
      '任务安排无变化时弹窗提示「没有变化」并给出重写入口：' + (taskDelta.modalText || ''));
    check(!taskDelta.skip && taskDelta.diff.n === 1 && taskDelta.diff.upd === 1,
      '任务安排只改一条时仅该条进入更新列表');

    /* 5b3. 配置卡出现「保存后自动推送改动」开关，切换后服务端 settings.auto 生效 */
    const autoToggle = await ev(`(async () => {
      state.view = 'data'; wecomActiveTable = 'task';
      wecomCfg = wecomTableCfg('task') || null; render();
      const has = !!document.querySelector('[data-action="wecom-auto-toggle"]');
      const hasRun = !!document.querySelector('[data-action="wecom-sync-auto-run"]');
      const r1 = await (await fetch('/api/wecom/sync/settings', { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify({ auto: true }) })).json();
      const r2 = await (await fetch('/api/wecom/sync/settings', { method:'POST', credentials:'same-origin',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify({ auto: false }) })).json();
      return { has, hasRun, on: r1.auto, off: r2.auto };
    })()`);
    check(autoToggle.has && autoToggle.hasRun, '配置卡出现「保存后自动推送改动」开关与「立即推送改动」按钮');
    check(autoToggle.on === true && autoToggle.off === false, '实时推送开关可开可关（服务端 settings.auto 生效）');

    /* 5c. 项目信息表：切换到 project 标签，独立配置，项目页出现推送按钮 */
    const projTab = await ev(`(async () => {
      wecomActiveTable = 'project';
      wecomCfg = wecomTableCfg('project') || null;
      state.view = 'data'; render();
      await new Promise(r => setTimeout(r, 200));
      const html = document.getElementById('content').innerHTML;
      return { title: /项目信息表/.test(html), hasProjectCard: /项目信息表同步/.test(html),
        projTabActive: !!document.querySelector('[data-action="wecom-tab"][data-table="project"].active'),
        hasUrl: !!document.getElementById('wecomUrlInput') };
    })()`);
    check(projTab.title && projTab.hasProjectCard && projTab.projTabActive, '切到项目信息表标签，显示项目同步配置');

    /* 配置项目表（独立 Webhook + 项目字段 schema），确认不污染任务表 */
    const projCfg = await ev(`(async () => {
      const pSchema = { schema: {
        fCode: { title:'项目编号', type:'text' }, fName: { title:'项目名称', type:'text' },
        fClient: { title:'客户名称', type:'text' }, fStage: { title:'项目阶段', type:'single_select', enum:['进行中','暂停','已结项'] },
        fManager: { title:'项目经理', type:'user' }, fStaff: { title:'实施人员', type:'user' }
      }, add_records: [] };
      const r = await fetch('/api/wecom?table=project', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ url: ${JSON.stringify(WEBHOOK)}, schema: JSON.stringify(pSchema) }) });
      const j = await r.json();
      const task = await (await fetch('/api/wecom?table=task', { credentials:'same-origin' })).json();
      await loadWecomCfg(); state.view='projects'; render();
      const html = document.getElementById('content').innerHTML;
      const pushBtn = !!document.querySelector('[data-action="wecom-project-push"]');
      /* 回到数据管理页看项目表的字段标签 */
      state.view = 'data'; wecomActiveTable = 'project';
      wecomCfg = wecomTableCfg('project') || null; render();
      const cfgHtml = document.getElementById('content').innerHTML;
      return { ok: r.ok, label: j.label, hasSchema: j.hasSchema,
        taskStillConfigured: task.configured, pushBtn: pushBtn,
        staffUsable: Array.prototype.some.call(document.querySelectorAll('.wecom-field'),
          el => /实施人员/.test(el.textContent) && /成员·按姓名写入/.test(el.textContent)),
        noMapInput: !document.getElementById('wecomUserMapInput') };
    })()`);
    check(projCfg.ok && projCfg.label === '项目信息表' && projCfg.hasSchema, '项目表独立保存成功');
    check(projCfg.taskStillConfigured, '配置项目表不影响任务安排表');
    check(projCfg.pushBtn, '项目档案页出现「推送项目到企微」按钮');
    check(projCfg.staffUsable && projCfg.noMapInput, '项目表「实施人员」列可直接写入，且无需人员映射');

    /* 项目推送预览：写项目 + 安排，走 /api/wecom/project/preview；实施人员由安排汇总 */
    const projPreview = await ev(`(async () => {
      DATA.people = [{ id:'pe1', name:'唐绍庆' }, { id:'pe2', name:'徐子君(Mangmang)' }];
      DATA.projects = [{ id:'pj1', code:'GF-001', name:'广发WAF', status:'active',
        manager:'唐绍庆', managerId:'pe1', client:{ company:'广发银行' } }];
      DATA.plans = [
        { id:'pl1', projectId:'pj1', date:'2026-11-17', period:'morning', title:'现场巡检', status:'done', staffIds:['pe2'] },
        { id:'pl2', projectId:'pj1', date:'2026-11-18', period:'morning', title:'策略调优', status:'done', staffIds:['pe2','pe1'] }
      ];
      await DB.save(DATA);
      const r = await fetch('/api/wecom/project/preview', { method:'POST', credentials:'same-origin' });
      const j = await r.json();
      const v = (j.records && j.records[0] && j.records[0].values) || {};
      return { ok: r.ok, total: j.total, added: j.added, updated: j.updated,
        code: v.fCode, manager: v.fManager, staff: v.fStaff, projectIds: j.projectIds };
    })()`);
    check(projPreview.ok && projPreview.total === 1 && projPreview.added === 1 && projPreview.code === 'GF-001' &&
      projPreview.projectIds[0] === 'pj1', '项目预览从真实 SQLite 读项目并标注新建');
    check(projPreview.manager && projPreview.manager[0] === '唐绍庆', '项目经理成员列按姓名写入');
    check(projPreview.staff && projPreview.staff.length === 2 &&
      projPreview.staff[0] === '徐子君(Mangmang)' && projPreview.staff[1] === '唐绍庆',
      '实施人员由项目安排汇总去重后按姓名写入：' + JSON.stringify(projPreview.staff));

    /* 预览弹窗里成员列要显示姓名，不能是空白或「/」 */
    const projModal = await ev(`(async () => {
      await wecomProjectPushPreview();
      const m = document.querySelector('.modal-body');
      const text = m ? m.textContent : '';
      if (m) closeModal();
      return { shown: /实施人员：徐子君\\(Mangmang\\)/.test(text), text: text.replace(/\\s+/g,' ').slice(0, 160) };
    })()`);
    check(projModal.shown, '项目推送预览能看到实施人员姓名：' + projModal.text);

    /* 增量判定：项目行上有 record_id + 内容指纹且没改 → 预览不写；只改一个字段 → 只有它更新 */
    const projDelta = await ev(`(async () => {
      const q = await (await fetch('/api/wecom/project/preview', { method:'POST', credentials:'same-origin' })).json();
      const h = (q.hashes || [])[0];
      DATA.projects[0].wecomRecordId = 'rec-e2e-1';
      DATA.projects[0].wecomHash = h;
      await DB.save(DATA);
      const same = await (await fetch('/api/wecom/project/preview', { method:'POST', credentials:'same-origin' })).json();
      /* 同一状态下打开弹窗，应提示「没有变化」并给强制全量入口 */
      await wecomProjectPushPreview();
      const m = document.querySelector('.modal');
      const txt = m ? m.textContent.replace(/\\s+/g,' ') : '';
      const hasForce = !!document.querySelector('[data-action="wecom-project-push-force"]');
      if (m) closeModal();
      const forced = await (await fetch('/api/wecom/project/preview?force=1', { method:'POST', credentials:'same-origin' })).json();
      DATA.projects[0].client.company = '广发银行（新）';
      await DB.save(DATA);
      const diff = await (await fetch('/api/wecom/project/preview', { method:'POST', credentials:'same-origin' })).json();
      /* 复原，别影响后续断言 */
      DATA.projects[0].wecomRecordId = ''; DATA.projects[0].wecomHash = '';
      DATA.projects[0].client.company = '广发银行';
      await DB.save(DATA);
      return {
        hash: h, modalText: txt.slice(0, 120), hasForce: hasForce,
        same: { n:(same.records||[]).length, same:same.unchanged, add:same.added, upd:same.updated },
        forced: { n:(forced.records||[]).length, upd:forced.updated },
        diff: { n:(diff.records||[]).length, upd:diff.updated, same:diff.unchanged }
      };
    })()`);
    check(projDelta.hash && projDelta.same.n === 0 && projDelta.same.same === 1 &&
      projDelta.same.add === 0 && projDelta.same.upd === 0, '内容与指纹一致时预览全部跳过');
    check(projDelta.hasForce && /没有变化/.test(projDelta.modalText),
      '无变化时弹窗提示「没有变化」并给出强制全量入口：' + projDelta.modalText);
    check(projDelta.forced.n === 1 && projDelta.forced.upd === 1, 'force 预览忽略指纹，全部按更新');
    check(projDelta.diff.n === 1 && projDelta.diff.upd === 1 && projDelta.diff.same === 0,
      '只改了客户名称时仅该条进入更新列表');

    /* 项目推送确认：提交带 projectIds */
    const projPush = await ev(`(async () => {
      let body = null;
      const orig = window.fetch;
      window.fetch = function(url, opts) {
        if (url === '/api/wecom/project/push') { body = JSON.parse(opts.body);
          return Promise.resolve({ ok:true, json: () => Promise.resolve({ ok:true, count:1, added:1, updated:0 }) }); }
        return orig.apply(this, arguments);
      };
      wecomProjectMeta = { records:[{values:{fCode:'GF-001'}}], projectIds:['pj1'] };
      await wecomProjectPushGo();
      window.fetch = orig;
      const toast = (document.getElementById('toast')||{}).textContent || '';
      return { body: body, toast: toast };
    })()`);
    check(projPush.body && projPush.body.projectIds[0] === 'pj1', '项目推送提交带 projectIds');
    check(/新建 1 \/ 更新 0/.test(projPush.toast), '项目推送成功提示回报新建/更新');

    /* 5b. 漏推周提醒：最近 4 个已结束的周里，有可推安排却一条都没关联企微行才算漏 */
    const gap = await ev(`(() => {
      const mon = mondayOf(new Date());
      const w = n => toKey(addDays(mon, -7 * n));
      const mk = (id, date, status, extra) => Object.assign({ id: id, date: date, status: status,
        title: '安排 ' + id, kind: 'work', projectId: '', staffIds: [] }, extra || {});
      DATA.plans = [
        mk('gapA1', w(1) + '-02', 'done'), mk('gapA2', w(1) + '-04', 'part'),   // 上周：两条可推、零关联 → 漏
        mk('gapB1', w(2) + '-03', 'done', { wecomRecordId: 'rec-old' }),         // 两周前：已关联 → 不漏
        mk('gapC1', w(3) + '-02', 'todo'),                                       // 三周前：全是未开始 → 不推也不催
        mk('gapNow', toKey(mon) + '-01', 'done')                                 // 本周未结束 → 不催
      ];
      const gaps = wecomPushGaps();
      const html = wecomPushGapHtml();
      const card = wecomSyncCardHtml();
      /* 给上周那条补上关联，提醒应立刻消失 */
      DATA.plans.find(p => p.id === 'gapA1').wecomHash = 'h1';
      const after = wecomPushGaps();
      return { gaps: gaps, html: html, inCard: /wecom-gap-alert/.test(card),
        after: after.length, today: todayKey() };
    })()`);
    const gapMon = new Date(gap.today + 'T12:00:00');
    gapMon.setDate(gapMon.getDate() - ((gapMon.getDay() + 6) % 7) - 7);
    const gapWeek = [gapMon.getFullYear(), String(gapMon.getMonth() + 1).padStart(2, '0'), String(gapMon.getDate()).padStart(2, '0')].join('-');
    const gapShort = gapWeek.slice(5, 7).replace(/^0/, '') + '/' + gapWeek.slice(8, 10);
    check(gap.gaps.length === 1 && gap.gaps[0].week === gapWeek && gap.gaps[0].total === 2,
      '只认最近已结束且一条都没关联的周：' + JSON.stringify(gap.gaps) + ' / ' + gapWeek);
    check(gap.html.indexOf(gapShort + ' 那周（2 条）') >= 0 && /data-action="goto-data"/.test(gap.html) && gap.inCard,
      '提醒点名是哪一周 / 几条，带「去企微同步补推」直达，数据管理卡里也看得到：' + gap.html.slice(0, 200));
    check(gap.after === 0, '补推一条关联后提醒立刻消失：' + JSON.stringify(gap.after));

    /* 6. 外部域名被 API 拒绝 */
    const rejected = await ev(`(async () => {
      const r = await fetch('/api/wecom', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ url:'https://evil.example.com/hook?key=' + 'C'.repeat(60) }) });
      return { ok: r.ok, status: r.status };
    })()`);
    check(rejected.status === 400, 'API 拒绝外部域名 Webhook（SSRF 防护）');

    console.log('\n企业微信推送 e2e：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
