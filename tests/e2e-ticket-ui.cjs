/* 外部支持单 UI 调整：
 * 1) 处理结论只在关闭工单的弹窗里填写，未关闭详情不出现；
 * 2) 列表工单号高亮、类型列改为群聊名称；
 * 3) 工作台 CASE 列只在安排关联外部工单（有原厂工单号）时写入。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8897, CDP = 8914;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ticket-ui-'));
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
    /* 造一张未关闭、带群聊名称与工单号的支持单 */
    await ev(`(() => {
      DATA.projects = [{ id:'p1', name:'甲项目', code:'A-1', manager:'', status:'active',
        client:{ company:'甲公司', contact:'', phone:'', email:'', address:'', addresses:[] } }];
      DATA.assets = [{ id:'as1', projectId:'p1', sn:'26-38-00-1640', model:'NDR-F02',
        brand:'绿盟', platform:'', ip:'', status:'active' }];
      DATA.tickets = [{ id:'tkU1', no:'GD202611200215', vendor:'长亭广', chatName:'原厂联调群',
        projectId:'p1', assetId:'as1', title:'UTS-NDR-F02定制-问题沟通', type:'fault', status:'open',
        openedAt:Date.now(), closedAt:0, updates:[], detail:'', resolution:'' }];
      state.view='ops'; state.opsTab='tickets'; state.opsType='all';
      state.opsStatus='all'; state.opsProject='all'; state.opsKeyword='';
      render();
    })()`);
    await settle();

    /* --- 列表：工单号高亮 + 群聊名称列 --- */
    const listInfo = await ev(`(() => {
      const heads = Array.prototype.map.call(document.querySelectorAll('.ops-table thead th'), t => t.textContent.trim());
      const row = document.querySelector('.ops-row');
      return {
        heads: heads,
        hasHl: !!row.querySelector('.ops-no-hl'),
        hlText: (row.querySelector('.ops-no-hl')||{}).textContent || '',
        chatCell: row.querySelectorAll('td')[1].textContent.trim(),
        deviceCell: row.querySelectorAll('td')[4].textContent.trim(),
        stillTypeTag: !!row.querySelector('td:nth-child(2) .tag')
      };
    })()`);
    check(listInfo.heads[1] === '群聊名称', '列表第二列改为「群聊名称」：' + listInfo.heads[1]);
    check(listInfo.chatCell === '原厂联调群', '群聊名称显示在该列：' + listInfo.chatCell);
    check(!listInfo.stillTypeTag, '该列不再显示类型标签');
    check(listInfo.hasHl && /GD202611200215/.test(listInfo.hlText), '工单号高亮显示：' + listInfo.hlText);
    check(/设备 · 26-38-00-1640 · NDR-F02/.test(listInfo.deviceCell), '项目/设备列显示可辨识的设备信息：' + listInfo.deviceCell);

    /* --- 未关闭详情：不出现处理结论 --- */
    const openDetail = await ev(`(() => {
      openTicketDetail('tkU1');
      const m = document.getElementById('modal');
      return { text:m.textContent, hasResume:!!document.getElementById('ticketResolution') };
    })()`);
    check(!openDetail.hasResume, '未关闭详情没有处理结论输入框');
    check(openDetail.text.indexOf('处理结论') < 0, '未关闭详情不出现「处理结论」区块');
    check(/原厂联调群/.test(openDetail.text), '详情仍显示群聊名称');

    /* --- 记录跟进：提交后输入框不应被上一次内容填回 --- */
    await ev(`(() => {
      const ta = document.querySelector('#formTicketUpdate textarea[name="text"]');
      ta.value = '第一次跟进：已联系原厂确认版本。';
      ta.dispatchEvent(new Event('input', { bubbles:true }));
      return true;
    })()`);
    await waitFor(async () => await ev(`Object.keys(localStorage).filter(k => k.indexOf('wbModalDraft:formTicketUpdate') === 0).length > 0`), '跟进草稿落盘', 8000);
    const draftBefore = await ev(`Object.keys(localStorage).filter(k => k.indexOf('wbModalDraft:formTicketUpdate') === 0).length`);
    check(draftBefore > 0, '跟进内容输入后被暂存到本地');
    await ev(`(() => {
      const f = document.getElementById('formTicketUpdate');
      f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true }));
      return true;
    })()`);
    await settle();
    const afterFollow = await ev(`(() => ({
      text: (document.querySelector('#formTicketUpdate textarea[name="text"]') || {}).value || '',
      updates: (DATA.tickets.find(x => x.id==='tkU1').updates || []).length,
      drafts: Object.keys(localStorage).filter(k => k.indexOf('wbModalDraft:formTicketUpdate') === 0).length,
      draftBar: !!document.querySelector('.draft-bar')
    }))()`);
    check(afterFollow.updates === 1, '跟进已写入支持单');
    check(afterFollow.text === '', '记录跟进后输入框为空，不再填回上一次内容：' + JSON.stringify(afterFollow.text));
    check(afterFollow.drafts === 0 && !afterFollow.draftBar, '跟进提交后暂存草稿已清除');

    /* --- 点关闭：弹出填写处理结论的弹窗 --- */
    await ev(`openCloseTicketModal('tkU1')`);
    await waitFor(async () => await ev(`!!document.getElementById('formTicketClose')`), '关闭支持单弹窗');
    const closeForm = await ev(`(() => {
      const f = document.getElementById('formTicketClose');
      return { hasTextarea:!!f.querySelector('textarea[name="resolution"]'), btn:f.textContent };
    })()`);
    check(closeForm.hasTextarea, '关闭弹窗里有处理结论输入框');
    check(/确认关闭/.test(closeForm.btn), '关闭弹窗有确认关闭按钮');

    /* --- 提交关闭：写入结论并归档 --- */
    await ev(`(() => {
      const f = document.getElementById('formTicketClose');
      f.querySelector('textarea[name="resolution"]').value = '已确认误拦截，收窄白名单后恢复。';
      f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true }));
      return true;
    })()`);
    await settle();
    const closed = await ev(`(() => {
      const t = DATA.tickets.find(x => x.id==='tkU1');
      const m = document.getElementById('modal');
      return { status:t.status, resolution:t.resolution,
        hasResume:!!document.getElementById('ticketResolution'),
        showsConclusion:/处理结论/.test(m.textContent) && /收窄白名单/.test(m.textContent) };
    })()`);
    check(closed.status === 'closed', '确认关闭后状态变为已关闭');
    check(/收窄白名单/.test(closed.resolution || ''), '处理结论写入工单：' + closed.resolution);
    check(closed.showsConclusion, '已关闭详情以只读块展示处理结论');

    /* --- 工作台 CASE 列：仅有关联工单号才写 --- */
    const caseVals = await ev(`(() => {
      const schema = { c1:{ title:'CASE', type:'text' } };
      const ctx = { schema:schema, periodOf:()=> 'allday', planPeriod:{ allday:{label:'全天'} },
        projectById:()=>null, staffLabel:()=>'', feedbackOf:()=>null,
        logs:[{ id:'lg1', planIds:['plA'] }],
        tickets:[{ id:'t1', logId:'lg1', no:'GD202611200215' }] };
      const linked = WecomPush.buildValues({ id:'plA', date:'2026-11-22', title:'有单' }, ctx).values.c1;
      const plain = WecomPush.buildValues({ id:'plB', date:'2026-11-22', title:'无单' }, ctx).values.c1;
      return { linked:linked, plain:plain };
    })()`);
    check(/GD202611200215/.test(caseVals.linked || ''), '关联外部工单时 CASE 写工单号：' + caseVals.linked);
    check(!caseVals.plain, '无关联工单时 CASE 列不写');

    console.log('\n外部支持单 UI：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR', e.stack || e);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
