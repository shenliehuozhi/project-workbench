/* 外部支持单增强：设备下拉按客户/项目搜索、技术支持类型、厂商默认绿盟、
 * 多对接人（结构化 contacts + 兼容字符串 contact）、群聊名称。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8896, CDP = 8913;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ticket-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws, seq = 0;
const pending = new Map();
function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');

    /* 数据比事件绑定早：不等 boot 完，表单提交 / 按钮点击会走原生行为 */
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);
    await ev(`(() => {
      const cl = n => ({ company:n+'公司', contact:'', phone:'', email:'', address:'' });
      DATA.projects = [
        { id:'p1', name:'甲项目', code:'A-1', client:cl('甲'), manager:'', managerPhone:'', status:'active' },
        { id:'p2', name:'乙项目', code:'B-2', client:cl('乙'), manager:'', managerPhone:'', status:'active' }
      ];
      DATA.assets = [
        { id:'a1', projectId:'p1', sn:'SN-AAA', model:'NSFOCUS-NX1', brand:'绿盟' },
        { id:'a2', projectId:'p2', sn:'SN-BBB', model:'H3C-F100', brand:'H3C' }
      ];
      DATA.tickets = [];
      state.opsProject = 'all'; state.opsKeyword = '';
      render();
    })()`);
    await settle();

    /* --- 表单初态 --- */
    await ev(`openTicketModal(null)`);
    await waitFor(async () => await ev(`!!document.getElementById('formTicket')`), '新建支持单弹窗');
    const init = await ev(`(() => {
      const f = document.getElementById('formTicket');
      const ast = f.querySelector('select[name="assetId"]');
      return {
        vendor: f.querySelector('[name="vendor"]').value,
        types: Array.prototype.map.call(f.querySelector('select[name="type"]').options, o => o.textContent),
        hasChat: !!f.querySelector('[name="chatName"]'),
        rows: f.querySelectorAll('.ticket-contact-row').length,
        addBtn: !!f.querySelector('[data-action="ticket-contact-add"]'),
        hint: ast.dataset.uiSearchHint || '',
        cols: ast.dataset.uiColsLabel || '',
        opts: Array.prototype.map.call(ast.options, o => ({ v:o.value, cust:o.dataset.cust||'', search:o.dataset.search||'' }))
      };
    })()`);
    check(init.vendor === '绿盟', '新建支持单厂商默认「绿盟」：' + init.vendor);
    check(init.types.indexOf('技术支持') >= 0, '类型下拉含「技术支持」：' + init.types.join('/'));
    check(init.hasChat, '表单有「群聊名称」输入');
    check(init.rows === 1 && init.addBtn, '对接人默认一行且有「添加对接人」按钮');
    check(/客户/.test(init.hint) && /项目/.test(init.hint) && /SN/.test(init.hint), '设备下拉提示写明客户/项目/SN：' + init.hint);
    check(/客户名称/.test(init.cols) && /设备/.test(init.cols), '设备下拉设了两列列头：' + init.cols);
    const o1 = init.opts.find(x => x.v === 'a1'), o2 = init.opts.find(x => x.v === 'a2');
    check(!!o1 && o1.cust === '甲公司' && /甲公司/.test(o1.search) && /sn-aaa/.test(o1.search),
      '设备 a1 的搜索关键词含客户与 SN：' + JSON.stringify(o1));
    check(!!o2 && o2.cust === '乙公司' && /乙项目/.test(o2.search) && /sn-bbb/.test(o2.search),
      '设备 a2 的搜索关键词含项目名与 SN：' + JSON.stringify(o2));

    /* --- 浮层按客户名搜索 --- */
    await ev(`(() => {
      const s = document.getElementById('formTicket').querySelector('select[name="assetId"]');
      s.parentElement.querySelector('[data-ui-trigger]').click();
      const i = document.getElementById('uiSelectSearch');
      i.value = '乙公司'; i.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await settle();
    const byCust = await ev(`(() => ({
      vals: Array.prototype.map.call(document.querySelectorAll('#uiSelectList .ui-select-opt'), o => o.dataset.val),
      head: (document.querySelector('#uiSelectList .ui-select-opt b') || {}).textContent || '',
      col1: document.getElementById('uiSelectCol1').textContent,
      col2: document.getElementById('uiSelectCol2').textContent
    }))()`);
    check(byCust.vals.length === 1 && byCust.vals[0] === 'a2', '按客户名「乙公司」搜设备只剩 a2：' + JSON.stringify(byCust.vals));
    check(byCust.head === '乙公司', '设备选项两列显示客户名：' + byCust.head);
    check(byCust.col1 === '客户名称' && /设备/.test(byCust.col2), '浮层列头被替换成设备口径：' + byCust.col1 + ' / ' + byCust.col2);

    /* --- 浮层按项目名搜索 --- */
    await ev(`(() => {
      const i = document.getElementById('uiSelectSearch');
      i.value = '甲项目'; i.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await settle();
    const byProj = await ev(`Array.prototype.map.call(document.querySelectorAll('#uiSelectList .ui-select-opt'), o => o.dataset.val)`);
    check(byProj.length === 1 && byProj[0] === 'a1', '按项目名「甲项目」搜设备只剩 a1：' + JSON.stringify(byProj));
    await ev(`uiCloseSelect(true)`);

    /* --- 添加多位对接人并保存 --- */
    await ev(`document.querySelector('#formTicket [data-action="ticket-contact-add"]').click()`);
    await settle();
    await ev(`(() => {
      const f = document.getElementById('formTicket');
      f.querySelector('[name="title"]').value = '技术支持单 · 联调';
      f.querySelector('[name="type"]').value = 'tech';
      f.querySelector('[name="chatName"]').value = '原厂联调群';
      f.querySelector('[name="projectId"]').value = 'p1';
      f.querySelector('[name="assetId"]').value = 'a1';
      const rows = f.querySelectorAll('.ticket-contact-row');
      rows[0].querySelector('.tc-name').value = '李工';
      rows[0].querySelector('.tc-phone').value = '400-100';
      rows[1].querySelector('.tc-name').value = '王工';
      rows[1].querySelector('.tc-phone').value = '13800000000';
      return true;
    })()`);
    check(await ev(`document.querySelectorAll('#formTicket .ticket-contact-row').length`) === 2, '「添加对接人」生成第二行');
    /* 删除到最后一行时不再删行，只清空，避免表单没有输入位 */
    await ev(`document.querySelectorAll('#formTicket [data-action="ticket-contact-del"]')[0].click()`);
    await ev(`document.querySelector('#formTicket [data-action="ticket-contact-del"]').click()`);
    check(await ev(`(() => { const r=document.querySelectorAll('#formTicket .ticket-contact-row'); return r.length===1 && r[0].querySelector('.tc-name').value===''; })()`), '删到只剩最后一行时仍保留输入行并清空');
    await ev(`document.querySelector('#formTicket [data-action="ticket-contact-add"]').click()`);
    await ev(`(() => {
      const rows = document.querySelectorAll('#formTicket .ticket-contact-row');
      rows[0].querySelector('.tc-name').value = '李工'; rows[0].querySelector('.tc-phone').value = '400-100';
      rows[1].querySelector('.tc-name').value = '王工'; rows[1].querySelector('.tc-phone').value = '13800000000';
      document.getElementById('formTicket').requestSubmit(); return true;
    })()`);
    await waitFor(async () => await ev(`!document.getElementById('formTicket') || document.getElementById('modalLayer').hidden`), '保存后弹窗关闭');
    await settle();
    const saved = await ev(`(() => {
      const t = (DATA.tickets || []).find(x => x.title === '技术支持单 · 联调') || {};
      return { type:t.type, vendor:t.vendor, chatName:t.chatName, contact:t.contact,
        contacts:(t.contacts||[]).map(x=>[x.name,x.phone]) };
    })()`);
    check(saved.type === 'tech', '技术支持类型落库：' + saved.type);
    check(saved.vendor === '绿盟', '默认厂商落库：' + saved.vendor);
    check(saved.chatName === '原厂联调群', '群聊名称落库：' + saved.chatName);
    check(saved.contacts.length === 2 && saved.contacts[0][1] === '400-100' && saved.contacts[1][0] === '王工',
      '两位对接人分别存姓名与电话：' + JSON.stringify(saved.contacts));
    check(/李工/.test(saved.contact) && /王工/.test(saved.contact), '兼容字符串 contact 含全部对接人：' + saved.contact);

    /* --- 详情展示 --- */
    const detail = await ev(`(() => {
      const t = (DATA.tickets || []).find(x => x.title === '技术支持单 · 联调');
      openTicketDetail(t.id);
      return document.getElementById('modal').textContent;
    })()`);
    check(/原厂联调群/.test(detail), '详情页显示群聊名称');
    check(/李工/.test(detail) && /王工/.test(detail), '详情页显示两位对接人');
    await ev(`closeModal()`);

    /* --- 列表按群聊名称搜索 --- */
    const byChat = await ev(`(() => {
      state.view = 'ops'; state.opsTab = 'tickets'; state.opsKeyword = '原厂联调群'; state.opsType = 'all'; state.opsStatus = 'all'; state.opsProject = 'all';
      render();
      return Array.prototype.map.call(document.querySelectorAll('.ops-row'), r => r.textContent).join(' | ');
    })()`);
    check(/技术支持单 · 联调/.test(byChat), '支持单列表可按群聊名称搜到：' + byChat.slice(0, 80));
    await ev(`state.opsKeyword=''; render()`);

    /* --- 旧 contact 自动迁移成结构化对接人 --- */
    await ev(`(() => {
      DATA.tickets = [{ id:'old1', title:'旧支持单', projectId:'p1', no:'CASE-1',
        type:'fault', status:'open', vendor:'H3C', contact:'赵工；钱工', openedAt:Date.now(), updates:[] }];
      render(); openTicketModal('old1');
      return true;
    })()`);
    await waitFor(async () => await ev(`!!document.getElementById('formTicket')`), '编辑旧支持单弹窗');
    const legacy = await ev(`(() => {
      const f = document.getElementById('formTicket');
      const rows = Array.prototype.map.call(f.querySelectorAll('.ticket-contact-row'),
        r => [r.querySelector('.tc-name').value, r.querySelector('.tc-phone').value]);
      return { rows:rows, vendor:f.querySelector('[name="vendor"]').value };
    })()`);
    check(legacy.rows.length === 2 && legacy.rows[0][0] === '赵工' && legacy.rows[1][0] === '钱工',
      '旧的单行 contact 按分隔符拆成两位对接人：' + JSON.stringify(legacy.rows));
    check(legacy.vendor === 'H3C', '编辑旧单不覆盖原厂商：' + legacy.vendor);

    console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
