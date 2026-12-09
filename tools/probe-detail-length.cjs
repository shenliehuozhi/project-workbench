/* 量一下项目详情页有多长、各版块在第几屏（评估「快速跳转」是否必要用，开发自用）。
   用法：node tools/probe-detail-length.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 8991, CDP = 8996;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-probe-detail-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
(async () => {
  let srv, chrome, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js'), '--no-open'], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + PORT + '/api/health')).status < 500; } catch (e) { return false; } }, '服务启动');
    chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
      '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,900', 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => { try { return (await fetch('http://127.0.0.1:' + CDP + '/json/version')).ok; } catch (e) { return false; } }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor(async () => { try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; } }, 'boot');
    await sleep(500);
    await ev(`(() => {
      const plans = [];
      for (let i = 0; i < 24; i++) {
        const d = new Date(2026, 9, 1 + i);
        plans.push({ id: 'pl' + i, projectId: 'p1', date: d.toISOString().slice(0, 10),
          period: ['morning','afternoon','evening','allday'][i % 4],
          title: '第 ' + (i + 1) + ' 天的现场工作内容，含策略梳理与变更实施',
          status: i % 3 === 0 ? 'done' : (i % 3 === 1 ? 'doing' : 'todo'),
          staffIds: ['pe1'], caseNote: i % 2 ? '现场情况：客户网络组配合，变更窗口 22:00-24:00' : '',
          leftover: i % 4 ? '' : '遗留：备用机策略尚未同步', createdAt: i });
      }
      const HEAVY = ${JSON.stringify(process.env.HEAVY === '1')};
      const logs = [];
      for (let i = 0; i < (HEAVY ? 30 : 12); i++) {
        logs.push({ id: 'lg' + i, projectId: 'p1', kind: ['issue','todo','note'][i % 3],
          title: '第 ' + (i + 1) + ' 条记录：某功能异常需要跟进处理', status: i % 2 ? 'open' : 'resolved',
          date: '2026-11-' + String(1 + i).padStart(2, '0'), createdAt: i });
      }
      DATA = finalizeData(normalize({
        projects: [{ id:'p1', name:'2026广州农商行ads采购项目433973', code:'ED20260301433973', manager:'徐子君', managerId:'pe1',
          status:'active', color:COLORS[0], startDate:'2026-09-01', dueDate:'2026-12-31',
          client:{ company:'广州农村商业银行股份有限公司', contact:'徐子君', phone:'138 0000 0000' },
          note:'实施人员：徐子君(Mangmang)、唐绍庆、彭泽覃',
          guides:[{ id:'g1', kind:'must', text:'进场前先确认客户网络组值班人', createdAt:1 }],
          docPath:'E:\\\\01E项目\\\\08EE广州农商行\\\\2026\\\\ED20260301433973-2026广州农商行ads采购项目433973' }],
        people: [{ id:'pe1', name:'徐子君', role:'项目经理' }, { id:'pe2', name:'唐绍庆' }, { id:'pe3', name:'彭泽覃' }],
        plans,
        logs,
        tickets: [{ id:'tk1', projectId:'p1', no:'GD202611270450', title:'登记技术支持：ADBOS 告警', status:'open', vendor:'绿盟' }],
        knowledge: [{ id:'k1', projectId:'p1', title:'ADS/NTA/ADBOS通信策略', category:'case', updatedAt: 100 }],
        assets: HEAVY
          ? ['ADS3-X3|SN0001','ADBOS-VM|SN0002','NTA-2000|SN0003','WAF-1000|SN0004','ADS-M|SN0005','IPS-3000|SN0006']
              .map((x, i) => ({ id: 'a' + (i + 1), projectId: 'p1', model: x.split('|')[0], sn: x.split('|')[1], brand: '绿盟', warrantyEnd: '2027-0' + (i + 1) + '-01' }))
          : [{ id:'a1', projectId:'p1', model:'ADS3-X3', sn:'SN0001', brand:'绿盟', warrantyEnd:'2026-09-15' },
             { id:'a2', projectId:'p1', model:'ADBOS-VM', sn:'SN0002', brand:'绿盟', warrantyEnd:'2027-03-01' }],
        accounts: HEAVY
          ? [1,2,3,4,5,6].map(i => ({ id: 'c' + i, projectId: 'p1', assetId: 'a' + i, platform: '平台' + i, username: 'admin', status: 'active' }))
              .concat([{ id: 'c7', projectId: 'p1', assetId: 'a1', platform: '平台1', username: 'audit', status: 'active' }])
          : [{ id:'c1', projectId:'p1', assetId:'a1', platform:'ADS3-X3 VM', username:'admin', status:'active' }],
        batches: [], attachments: [], events: [], templates: [], templatesSeeded: true
      }));
      state.view='projects'; state.selectedProjectId='p1'; state.projectView='detail'; render();
    })()`);
    await sleep(800);
    const m = await ev(`(() => {
      const sc = document.querySelector('#content') || document.scrollingElement;
      const vh = window.innerHeight;
      const cards = Array.from(document.querySelectorAll('#content .card'));
      const rows = cards.map(c => {
        const r = c.getBoundingClientRect();
        const t = (c.querySelector('.panel-title, .mini-title, .detail-name') || {}).textContent || '';
        return { title: t.trim().slice(0, 18), top: Math.round(r.top + sc.scrollTop), h: Math.round(r.height) };
      }).filter(x => x.h > 40);
      return {
        vh, scrollH: sc.scrollHeight, view: state.view,
        docH: document.documentElement.scrollHeight,
        winScroll: document.scrollingElement.scrollHeight,
        rows
      };
    })()`);
    console.log('视窗高度', m.vh, '| 内容滚动高度', m.scrollH, '| 屏数', (m.scrollH / m.vh).toFixed(1));
    m.rows.forEach(r => console.log(String(r.top).padStart(6), 'px  (第 ' + (r.top / m.vh + 1).toFixed(1) + ' 屏)  h=' + String(r.h).padStart(4), r.title));
  } catch (e) {
    console.error('量测失败：', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
})();
