/* 项目档案「设备与账号」：一台设备一张卡平铺 + 状态 chips 过滤 —— 截图核对（浅色 / midnight）
   用法：node tools/shot-assetcards.cjs [light|midnight]
   图：① 全部设备平铺（账号挂在卡里，含停用账号 / 未关联账号）
       ② 点「待到货」只看这个状态
       ③ 点一个 0 台的状态（空态） */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8894, CDP = 9394;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-assetcards-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false, theme: THEME }));
const SHOTS = path.join(ROOT, '.shots');
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}

(async () => {
  let srv, chrome, ws;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1100', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    if (THEME !== 'light') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);
    await ev(`(() => {
      const dk = n => { const d = new Date(); d.setDate(d.getDate() - n);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const mk = (id, sn, model, loc, stage, days, extra) => Object.assign({
        id, projectId: 'pst', sn, model, location: loc, brand: 'H3C', category: '安全设备',
        assetNo: '', quantity: 1, stage, stageAt: dk(days), arrivedAt: dk(days + 3),
        mountedAt: '', liveAt: '', acceptedAt: '', acceptNo: '', warrantyMonths: 0,
        stopReason: '', stoppedAt: '', stageLog: [], hash: '', firmware: '', ip: '',
        swVersion: '', sigVersion: '', licType: '', svcLevel: '', warrantyStart: '',
        warrantyEnd: '', owner: '', note: '', licenses: []
      }, extra || {});
      const acc = (id, aid, plat, user, status, expire, cred) => ({
        id, projectId: 'pst', assetId: aid, platform: plat, username: user,
        accountType: '管理员', role: 'admin', status, expireDate: expire || '',
        url: 'https://' + id + '.noc.local', credential: cred || '', credEnc: 0, owner: '', note: ''
      });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pst', name: '广东交投路段监控改造项目', code: 'JT-2026-01', status: 'active',
          startDate: dk(40), dueDate: dk(-30), color: '#2D7FF9',
          client: { company: '广东省交通投资集团有限公司', contact: '陈工', phone: '13800000000', email: '', address: '' } }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [
          mk('s1', '26-40-66-0081', 'ADCS-FW', '机房 A · 上架 2U', 'toArrive', 19,
            { hash: 'BB7B-4063-CABC-7EA3' }),
          mk('s2', '26-40-66-0082', 'ADCS-FW', '机房 A · 待拆箱', 'toArrive', 4,
            { hash: 'BB7B-4063-CABD-9F11' }),
          mk('s3', '26-40-66-0087', 'NFNX3-HF200', '机房 B · 未上架', 'toMount', 11,
            { hash: '9E4C-1120-77AF-30B2' }),
          mk('s4', '26-40-66-0092', 'NFNX3-HF200', '机房 B · 上架 7U', 'installing', 6),
          mk('s5', '26-40-66-0095', 'WAF-5000', '机房 C · 39U', 'toAccept', 9),
          mk('s6', '26-40-66-0101', 'ADCS-FW', '机房 A · 上架 4U', 'warranty', 320,
            { hash: 'BB7B-4063-CB01-4410', warrantyStart: dk(600), warrantyEnd: dk(260) }),
          mk('s7', '26-40-66-0102', 'NFNX3-HF200', '机房 B · 上架 12U', 'warranty', 180,
            { warrantyStart: dk(180), warrantyEnd: dk(-60) }),
          mk('s8', '26-40-66-0108', 'WAF-5000', '', 'warranty', 90,
            { warrantyStart: dk(900), warrantyEnd: dk(800) }),
          Object.assign(mk('s9', '26-40-66-0110', 'ADCS-FW', '机房 A · 下架', 'stopped', 60),
            { stopReason: 'retire', stoppedAt: dk(2) })
        ],
        accounts: [
          acc('c1', 's1', 'ADCS 管理台', 'admin', 'active', dk(-45), 'demo-token-1'),
          acc('c2', 's1', 'ADCS 只读', 'auditor', 'active', ''),
          acc('c3', 's6', 'H3C Cloud', 'h3c_admin', 'active', dk(-200)),
          acc('c4', 's6', '堡垒机', 'ops', 'disabled', ''),
          acc('c5', 's7', 'WAF 控制台', 'wafadmin', 'active', ''),
          acc('c6', 's4', '态势感知', 'soc', 'active', ''),
          acc('c7', '', '旧网管', 'legacy', 'recycled', '')
        ]
      }));
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'pst'; render();
      return DATA.assets.length;
    })()`);
    await sleep(500);

    const scrollToBoard = () => ev(`(() => {
      const el = document.getElementById('pdAssets');
      if (el) el.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -14);
      return true;
    })()`);

    /* sel 里用逗号分隔两个选择器时，截「从第一个的顶到最后一個的底」那一整段（看版块衔接） */
    const shotEl = async (name, sel, span) => {
      const r = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(sel.split(',')[0].trim())});
        if (${span ? 'true' : 'false'}) {
          const last = Array.from(document.querySelectorAll(${JSON.stringify(sel)}.split(',').pop().trim())).pop();
          const a = el.getBoundingClientRect(), b = last.getBoundingClientRect();
          return { x: Math.round(a.left + window.scrollX), y: Math.round(a.top + window.scrollY),
            w: Math.round(a.width), h: Math.round(b.bottom - a.top) };
        }
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.left + window.scrollX), y: Math.round(b.top + window.scrollY),
          w: Math.round(b.width), h: Math.round(b.height) };
      })()`);
      const res = await send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true,
        clip: { x: r.x - 10, y: r.y - 10, width: r.w + 20, height: r.h + 20, scale: 1 }
      });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(res.result.data, 'base64'));
      console.log('已存图：' + name + '.png  (' + r.w + '×' + r.h + ')');
    };

    await scrollToBoard();
    await sleep(300);
    await shotEl('assetcards-1-' + THEME, '#pdAssets');
    await shotEl('assetcards-0-' + THEME, '#pdAssets, #pdIssues', true);
    await shotEl('assetcards-card-' + THEME, '#pdAssets .pab-card');

    /* 点「待到货」→ 只看这个状态 */
    await ev(`(() => { document.querySelector('#pdAssets .pab-stat[data-value="toArrive"]').click(); return true; })()`);
    await sleep(280);
    await shotEl('assetcards-2-' + THEME, '#pdAssets');

    /* 点一个 0 台的状态 → 空态（先把待验收那台推到维保，制造 0 台） */
    await ev(`(() => {
      const a = assetById('s5');
      if (a) { a.stage = 'warranty'; a.stageAt = todayKey(); }
      render(); return true;
    })()`);
    await sleep(250);
    await scrollToBoard();
    await sleep(200);
    await ev(`(() => { document.querySelector('#pdAssets .pab-stat[data-value="toAccept"]').click(); return true; })()`);
    await sleep(300);
    await shotEl('assetcards-3-' + THEME, '#pdAssets');

    await ev(`(() => { document.getElementById('pdIssues').scrollIntoView({ block: 'center' }); return true; })()`);
    await sleep(300);
    const vp = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, 'assetcards-4-' + THEME + '.png'), Buffer.from(vp.result.data, 'base64'));
    console.log('已存图：assetcards-4-' + THEME + '.png');
    console.log('统计：' + await ev(`(() => {
      const el = document.getElementById('pdAssets');
      return '卡片 ' + el.querySelectorAll('.pab-card').length + ' / 空态 ' + el.querySelectorAll('.empty').length;
    })()`));
  } finally {
    cleanup();
  }
})().catch(e => { console.error(e); process.exit(1); });
