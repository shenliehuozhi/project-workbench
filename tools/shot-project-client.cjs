/* 项目档案「按客户」维度截图（开发自用）：一卡一客户，看头部/项目行/底部的排版与深浅色。
   用法：node tools/shot-project-client.cjs [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const OUT = path.join(os.tmpdir(), 'wb-shot-project-client');
const PORT = 8949, CDP = 8953;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projclient-shot-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(OUT, { recursive: true });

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
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');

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
    const shot = async (name, clip) => {
      const opts = { format: 'png', captureBeyondViewport: false };
      if (clip) opts.clip = Object.assign({ scale: 1 }, clip);
      const r = await send('Page.captureScreenshot', opts);
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', path.join(OUT, name + '.png'));
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot)`); } catch (e) { return false; }
    }, 'boot');
    await sleep(700);

    await ev(`(() => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const mk = (id, name, code, status, company, contact, phone, extra) => Object.assign({
        id, name, code, status, color: '#3b63e8', manager: '梁景辉', managerPhone: '13800000000',
        client: { company, contact, phone, email: '', address: '' },
        startDate: '2026-04-01', dueDate: '2026-12-31', note: ''
      }, extra || {});
      DATA.projects = [
        mk('p1', '省联社核心区防火墙替换', 'GZNS-2601', 'active', '广州农商银行', '陈志强', '020-3888 1234'),
        mk('p2', '广州农商银行数据迁移（二期）', 'GZNS-2604', 'active', '广州农商银行', '陈志强', '020-3888 1234'),
        mk('p3', '远程接入区改造', 'GZNS-2588', 'done', '广州农商银行', '', ''),
        mk('p4', '莲湾中心医院安全设备采购', 'LWYY-2602', 'active', '莲湾中心医院', '黄敏', '0757-2233 9001'),
        mk('p5', '松山湖材料实验室网络建设', 'SH-0032', 'paused', '松山湖材料实验室', '李工', '0769-8899 0011'),
        mk('p6', '南沙港机房上架与割接', '', 'active', '南沙港务集团', '周工', '020-6611 2200'),
        mk('p7', '临时排查（客户名待补）', '', 'paused', '', '', '')
      ];
      DATA.plans = [
        { id: 'pl1', projectId: 'p1', date: day(-1), title: '策略基线核查', status: 'done', createdAt: Date.now() - 86400000 },
        { id: 'pl2', projectId: 'p1', date: day(2), title: '双机热备调试', status: 'todo', createdAt: Date.now() - 3600000 },
        { id: 'pl3', projectId: 'p2', date: day(-3), title: '历史数据校验', status: 'part', createdAt: Date.now() - 3 * 86400000 },
        { id: 'pl4', projectId: 'p4', date: day(-2), title: '设备上架', status: 'done', createdAt: Date.now() - 2 * 86400000 },
        { id: 'pl5', projectId: 'p6', date: day(-6), title: '机柜布线', status: 'done', createdAt: Date.now() - 6 * 86400000 }
      ];
      DATA.logs = [
        { id: 'lg1', projectId: 'p1', date: day(-2), kind: 'issue', title: '主备切换后会话不同步', status: 'open',
          createdAt: Date.now() - 2 * 86400000, updatedAt: Date.now(), updates: [] },
        { id: 'lg2', projectId: 'p1', date: day(-4), kind: 'issue', title: '日志外发端口未开', status: 'done',
          createdAt: Date.now() - 4 * 86400000, updates: [] },
        { id: 'lg3', projectId: 'p4', date: day(-1), kind: 'issue', title: 'PACS 流量识别不准', status: 'open',
          createdAt: Date.now() - 86400000, updates: [] },
        { id: 'lg4', projectId: 'p4', date: day(-1), kind: 'todo', title: '补一份巡检表', status: 'open',
          createdAt: Date.now() - 86400000, updates: [] },
        { id: 'lg5', projectId: 'p6', date: day(-3), kind: 'todo', title: '确认电力扩容时间', status: 'open',
          createdAt: Date.now() - 3 * 86400000, updates: [] }
      ];
      DATA.assets = [
        { id: 'as1', projectId: 'p1', sn: 'SN-001', model: 'NF-FW2000', brand: '绿盟', category: 'FW', stage: 'warranty', licenses: [] },
        { id: 'as2', projectId: 'p1', sn: 'SN-002', model: 'NF-FW2000', brand: '绿盟', category: 'FW', stage: 'warranty', licenses: [] },
        { id: 'as3', projectId: 'p4', sn: 'SN-011', model: 'ADS-X3 VM', brand: '绿盟', category: 'ADS', stage: 'warranty', licenses: [] }
      ];
      DATA.accounts = [
        { id: 'ac1', projectId: 'p1', assetId: 'as1', platform: 'FW 管理台', username: 'admin',
          accountType: '系统管理员', role: '', status: 'active', expireDate: '', url: '', credential: '', credEnc: 0 },
        { id: 'ac2', projectId: 'p4', assetId: 'as3', platform: 'ADS 管理台', username: 'nsfocus',
          accountType: '系统管理员', role: '', status: 'active', expireDate: '', url: '', credential: '', credEnc: 0 }
      ];
      DATA.events = [];
      state.view = 'projects'; state.projectView = 'table'; state.projectDim = 'client';
      state.projectKeyword = ''; state.projectStatus = 'all'; state.projectClient = null;
      render();
      return 1;
    })()`);
    await sleep(600);
    console.log('CARDS', JSON.stringify(await ev(`Array.from(document.querySelectorAll('.client-card')).map(c => ({
      name: (c.querySelector('.client-text b') || {}).textContent,
      tags: Array.from(c.querySelectorAll('.client-nums .tag')).map(t => t.textContent.trim()),
      projs: c.querySelectorAll('.client-proj').length,
      facts: (c.querySelector('.client-facts') || {}).textContent,
      h: Math.round(c.getBoundingClientRect().height)
    }))`)));
    await shot('client-' + THEME, { x: 0, y: 0, width: 1440, height: 1000 });

    /* 卡上「只看这个客户」之后的样子：回到按项目表格，筛选条上带一枚可点掉的客户标签 */
    await ev(`document.querySelector('.client-card [data-action="project-client-only"]').click()`);
    await sleep(450);
    console.log('CHIP', JSON.stringify(await ev(`({
      chip: (document.querySelector('[data-action="project-client-clear"]') || {}).textContent || '',
      rows: document.querySelectorAll('.project-table tbody tr').length })`)));
    await shot('client-' + THEME + '-filtered', { x: 0, y: 0, width: 1440, height: 460 });

    for (const w of [1100, 430]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: w < 600 });
      await sleep(450);
      await shot('client-width-' + w, { x: 0, y: 0, width: w, height: 1000 });
    }
    await send('Emulation.clearDeviceMetricsOverride');
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    process.exit(0);
  }
})();
