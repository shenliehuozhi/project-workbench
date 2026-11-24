/* 项目档案：编号必填 / 名称可空、附加地址也能搜地图、弹窗默认放大
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8834, CDP = 9368;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projform2-'));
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
      DATA = finalizeData(normalize({
        projects: [],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' }],
        plans: [], logs: [], assets: [], tickets: [], accounts: [], batches: [], slots: [],
        attachments: [], knowledge: [], events: [], templates: [], templatesSeeded: true
      }));
      render();
      return true;
    })()`);

    /* 1. 表单结构：名称非必填、编号必填、无「主地址」标签、默认放大 */
    const t1 = await ev(`(() => {
      openProjectModal();
      const m = document.getElementById('modal');
      const f = document.getElementById('formProject');
      const nameIn = f.querySelector('[name="name"]');
      const codeIn = f.querySelector('[name="code"]');
      const mb = m.querySelector('.modal-head [data-action="modal-max"]');
      return {
        max: m.classList.contains('modal-max'), maxTitle: mb ? mb.title : '',
        nameRequired: nameIn.hasAttribute('required'),
        nameStar: /\\*/.test(nameIn.closest('.field').querySelector('label').textContent),
        codeRequired: codeIn.hasAttribute('required'),
        mainTag: /主地址/.test(f.querySelector('[data-addr-list]').textContent)
      };
    })()`);
    check(t1.max === false && /放大/.test(t1.maxTitle), '新建项目弹窗保持原来的大小');
    check(t1.nameRequired === false && t1.nameStar === false, '项目名称非必填');
    check(t1.codeRequired === true, '项目编号仍必填');
    check(t1.mainTag === false, '表单地址行不再显示「主地址」说明');

    /* 2. 名称留空也能建档；编号留空拦住 */
    const t2 = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.querySelector('[name="name"]').value = '';
      f.querySelector('[name="code"]').value = 'TEST-001';
      f.querySelector('[name="managerId"]').value = 'pe1';
      const before = DATA.projects.length;
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 120));
      return { before, after: DATA.projects.length, code: (DATA.projects[0] || {}).code, name: (DATA.projects[0] || {}).name };
    })()`);
    check(t2.after === t2.before + 1 && t2.code === 'TEST-001' && !t2.name, '项目名称留空仍能保存，编号写入档案');

    const t3 = await ev(`(async () => {
      openProjectModal();
      const f = document.getElementById('formProject');
      f.querySelector('[name="name"]').value = '有名称';
      f.querySelector('[name="code"]').value = '';
      f.querySelector('[name="managerId"]').value = 'pe1';
      const before = DATA.projects.length;
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 120));
      return { before, after: DATA.projects.length };
    })()`);
    check(t3.after === t3.before, '项目编号留空仍然拦住');

    /* 3. 附加地址：同样有自动搜索属性、同样有地图选点按钮，输入不冲掉主坐标 */
    const pid = await ev(`DATA.projects[0].id`);
    const t4 = await ev(`(async () => {
      openProjectModal(${JSON.stringify(pid)});
      const f = document.getElementById('formProject');
      addrAddRow(f);
      const rows = f.querySelectorAll('[data-addr-row]');
      const mainIn = rows[0].querySelector('[name="address"]');
      const extraIn = rows[1].querySelector('[data-addr-input]');
      mainIn.value = '广东省佛山市禅城区祖庙路1号';
      f.querySelector('[name="geoLng"]').value = '113.12';
      f.querySelector('[name="geoLat"]').value = '23.02';
      f.dataset.geoAddr = mainIn.value;
      extraIn.value = '广东省广州市天河区珠江新城';
      onAddrTyping(extraIn);
      await new Promise(r => setTimeout(r, 30));
      return {
        max: document.getElementById('modal').classList.contains('modal-max'),
        rows: rows.length,
        extraAuto: !!extraIn && extraIn.hasAttribute('data-addr-input'),
        pickBtns: f.querySelectorAll('[data-addr-row] [data-action="geo-pick"]').length,
        lng: f.querySelector('[name="geoLng"]').value,
        lat: f.querySelector('[name="geoLat"]').value,
        geoAddr: f.dataset.geoAddr || ''
      };
    })()`);
    check(t4.max === true, '编辑已有项目仍默认放大');
    check(t4.extraAuto === true && t4.pickBtns === 2, '附加地址同样支持自动搜索与地图选点');
    check(t4.lng === '113.12' && t4.lat === '23.02' && t4.geoAddr === '广东省佛山市禅城区祖庙路1号',
      '改附加地址不会作废主地址坐标');

    /* 4. 从附加地址点地图选点：只回填这一行，主地址与坐标不动 */
    const t5 = await ev(`(async () => {
      const f = document.getElementById('formProject');
      const rows = f.querySelectorAll('[data-addr-row]');
      const mainIn = rows[0].querySelector('[name="address"]');
      const extraIn = rows[1].querySelector('[data-addr-input]');
      rows[1].querySelector('[data-action="geo-pick"]').click();
      const sub = document.querySelector('.modal-sub');
      document.querySelector('[data-geo-addr]').value = '广州市天河区体育西路';
      document.querySelector('[data-geo-coord]').value = '113.33, 23.13';
      document.querySelector('[data-action="geo-apply"]').click();
      await new Promise(r => setTimeout(r, 60));
      return {
        hint: sub ? sub.textContent : '',
        mainText: mainIn.value, extraText: extraIn.value,
        lng: f.querySelector('[name="geoLng"]').value
      };
    })()`);
    check(/项目坐标仍取主地址/.test(t5.hint), '附加地址的选点弹窗说明坐标归属');
    check(t5.extraText === '广州市天河区体育西路' && t5.mainText === '广东省佛山市禅城区祖庙路1号' && t5.lng === '113.12',
      '附加地址选点只回填本行，主地址与坐标不变');

    /* 5. 保存后两处地址都落库，第一处仍是主地址 */
    const t6 = await ev(`(async () => {
      const f = document.getElementById('formProject');
      f.querySelector('[data-addr-note]').value = '总部';
      f.querySelectorAll('[data-addr-note]')[1].value = '机房';
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 120));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(pid)});
      return { list: (p.client.addresses || []).map(x => x.text + '/' + x.note), main: p.client.address };
    })()`);
    check(t6.list.length === 2 && t6.list[0] === '广东省佛山市禅城区祖庙路1号/总部' &&
      t6.list[1] === '广州市天河区体育西路/机房' && t6.main === t6.list[0].split('/')[0],
      '两处地址与各自说明都保存，第一处同步为主地址');

    /* 6. 附加地址也补成完整地址：写回本行，不动主地址的坐标对应关系 */
    const t7 = await ev(`(async () => {
      openProjectModal(${JSON.stringify(pid)});
      const f = document.getElementById('formProject');
      addrAddRow(f);
      const rows = f.querySelectorAll('[data-addr-row]');
      const mainIn = rows[0].querySelector('[name="address"]');
      const extraIn = rows[1].querySelector('[data-addr-input]');
      mainIn.value = '广东省佛山市禅城区祖庙路1号';
      extraIn.value = '体育西路';
      f.dataset.geoAddr = mainIn.value;
      const origRev = window.reverseGeocode, origKey = window.mapKey;
      window.reverseGeocode = async () => ({ full: '广东省广州市天河区体育西路', prefix: '广东省广州市天河区' });
      window.mapKey = () => 'test';
      const full = await completeFormAddr(f, { lng: 113.33, lat: 23.13 }, { quiet: true, input: extraIn });
      window.reverseGeocode = origRev; window.mapKey = origKey;
      return { full, extra: extraIn.value, main: mainIn.value, geoAddr: f.dataset.geoAddr };
    })()`);
    check(t7.full === '广东省广州市天河区体育西路' && t7.extra === t7.full &&
      t7.main === '广东省佛山市禅城区祖庙路1号' && t7.geoAddr === t7.main,
      '附加地址按坐标补成完整地址，主地址与坐标对应关系不受影响');

    /* 7. 附加地址的「地图选点」会触发补全，且补全目标是这一行 */
    const t8 = await ev(`(async () => {
      openProjectModal(${JSON.stringify(pid)});
      const f = document.getElementById('formProject');
      addrAddRow(f);
      const rows = f.querySelectorAll('[data-addr-row]');
      const extraIn = rows[1].querySelector('[data-addr-input]');
      extraIn.value = '体育西路';
      f.dataset.geoAddr = '主地址原文';
      const orig = window.completeFormAddr;
      window.completeFormAddr = (form, geo, opts) => {
        window.__called = { isExtra: !!(opts && opts.input === extraIn), hasGeo: !!geo };
        return Promise.resolve('');
      };
      rows[1].querySelector('[data-action="geo-pick"]').click();
      document.querySelector('[data-geo-addr]').value = '体育西路';
      document.querySelector('[data-geo-coord]').value = '113.33, 23.13';
      document.querySelector('[data-action="geo-apply"]').click();
      await new Promise(r => setTimeout(r, 60));
      window.completeFormAddr = orig;
      return window.__called;
    })()`);
    check(!!(t8 && t8.isExtra && t8.hasGeo), '附加地址选点后按该行坐标触发补全');

    console.log('\n项目档案表单回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR', e && e.stack || e);
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
