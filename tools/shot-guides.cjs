/* 项目开工须知截图（开发自用）：项目详情置顶卡 / 项目表单录入区 / 排期弹窗提醒。
   用法：node tools/shot-guides.cjs [outDir] [theme=light] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, '.shots');
const THEME = process.argv[3] || 'light';
const PORT = 8965, CDP = 8966;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-guides-'));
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
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
(async () => {
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--hide-scrollbars', '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
    });
    const send = (method, params) => new Promise((res, rej) => {
      const id = ++seq; pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
      console.log('shot', name);
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), 'boot 完成', 60000);
    await ev(`(async () => {
      if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      await new Promise(r => setTimeout(r, 200));
      return 1;
    })()`);

    const pid = await ev(`(() => {
      const p = DATA.projects[0];
      DATA.knowledge.push({ id: 'kguide1', projectId: p.id, title: '割接操作手册',
        category: 'manual', body: '## 步骤\\n1. 备份\\n2. 割接', updatedAt: Date.now() });
      DATA.resources.push({ id: 'rguide1', kind: 'link', title: '客户堡垒机入口',
        url: 'https://example.com/bastion', updatedAt: Date.now() });
      p.guides = [
        { kind: 'must', text: '割接前必须先备份配置，备份文件放资料文件夹 02-割接 目录', link: { type: 'knowledge', id: 'kguide1', value: '' } },
        { kind: 'must', text: '客户只给 22:00–02:00 窗口，白天改配置会被拦', link: { type: 'none', id: '', value: '' } },
        { kind: 'how', text: '先跳堡垒机，再用 netops 账号进防火墙；直连地址不通', link: { type: 'resource', id: 'rguide1', value: '' } },
        { kind: 'how', text: '变更单提前 1 天在 OA 提交，单号回填到安排里', link: { type: 'none', id: '', value: '' } },
        { kind: 'deliver', text: '割接当天出报告，客户签字后传到交付物', link: { type: 'none', id: '', value: '' } },
        { kind: 'deliver', text: '备份原件保留 30 天，到期前提醒客户确认是否清理', link: { type: 'path', id: '', value: 'D:\\过程资料\\备份' } }
      ];
      save();
      return p.id;
    })()`);
    console.log('pid', pid);

    /* ① 项目详情第一屏 */
    await ev(`(async () => {
      state.view = 'projects'; state.selectedProjectId = ${JSON.stringify(pid)};
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 350));
      window.scrollTo(0, 0);
      const card = document.getElementById('projectGuideCard');
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(pid)});
      return { chips: card ? card.querySelectorAll('.ent-chip').length : -1,
        links: p.guides.map(g => g.link), kn: DATA.knowledge.map(k => k.id), rs: DATA.resources.map(r => r.id) };
    })()`);
    await sleep(500);
    await shot('guides-1-detail');

    /* ② 项目表单录入区 */
    await ev(`(async () => {
      openProjectModal(${JSON.stringify(pid)});
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formProject');
      const blk = f.querySelector('[data-guide-list]');
      if (blk) blk.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 250));
      return 1;
    })()`);
    await sleep(400);
    await shot('guides-2-form');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 200)); return 1; })()`);

    /* ③ 排期弹窗提醒（展开） */
    await ev(`(async () => {
      openPlanModal('', '2026-11-24', ${JSON.stringify(pid)});
      await new Promise(r => setTimeout(r, 300));
      document.querySelector('#formPlan [data-plan-guide-tip] [data-action="guide-tip-toggle"]').click();
      await new Promise(r => setTimeout(r, 200));
      const t = document.querySelector('#formPlan [data-plan-guide-tip]');
      if (t) t.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 250));
      return 1;
    })()`);
    await sleep(450);
    await shot('guides-3-plan-tip');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 180)); return 1; })()`);

    /* ④ 详情页就地添加弹窗 */
    await ev(`(async () => {
      state.view = 'projects'; state.selectedProjectId = ${JSON.stringify(pid)};
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 250));
      document.querySelector('#projectGuideCard [data-action="guide-quick-open"]').click();
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formGuideQuick');
      if (f) f.querySelector('[data-guide-text]').value = '割接前先确认客户窗口审批已通过';
      return 1;
    })()`);
    await sleep(350);
    await shot('guides-4-quick-modal');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 180)); return 1; })()`);

    /* ⑤ 没有须知的项目：入口卡 */
    await ev(`(async () => {
      const other = DATA.projects.find(x => x.id !== ${JSON.stringify(pid)});
      state.view = 'projects'; state.selectedProjectId = other.id;
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 250));
      window.scrollTo(0, 0);
      return 1;
    })()`);
    await sleep(350);
    await shot('guides-5-empty');

    /* ⑥ 只挂链接、不写内容的须知：卡片上只出一个知识小签 */
    await ev(`(async () => {
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(pid)});
      p.guides = [
        { kind: 'must', text: '', link: { type: 'knowledge', id: 'kguide1', value: '' } },
        { kind: 'how', text: '先跳堡垒机，再用 netops 账号进防火墙', link: { type: 'resource', id: 'rguide1', value: '' } },
        { kind: 'deliver', text: '', link: { type: 'url', id: '', value: 'https://example.com/report' } }
      ];
      save();
      state.view = 'projects'; state.selectedProjectId = ${JSON.stringify(pid)};
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 300));
      window.scrollTo(0, 0);
      return 1;
    })()`);
    await sleep(400);
    await shot('guides-6-link-only');

    /* ⑦ 添加弹窗：内容空着、只选了知识条目 */
    await ev(`(async () => {
      document.querySelector('#projectGuideCard [data-action="guide-quick-open"]').click();
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formGuideQuick');
      const sel = f.querySelector('[data-guide-link-type]');
      sel.value = 'knowledge'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      f.querySelector('[data-guide-kn]').value = 'kguide1';
      f.querySelector('[data-guide-text]').value = '';
      return 1;
    })()`);
    await sleep(350);
    await shot('guides-7-empty-text');
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 150)); return 1; })()`);

    /* ⑧ 一条须知挂多个链接：知识 + 外链 + 本地路径 三行并排 */
    await ev(`(async () => {
      document.querySelector('#projectGuideCard [data-action="guide-quick-open"]').click();
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formGuideQuick');
      f.querySelector('[data-guide-text]').value = '割接前先看手册、下载脚本、备份原配置';
      const rows = () => f.querySelectorAll('[data-guide-link]');
      const l1 = rows()[0];
      const t1 = l1.querySelector('[data-guide-link-type]');
      t1.value = 'knowledge'; t1.dispatchEvent(new Event('change', { bubbles: true }));
      l1.querySelector('[data-guide-kn]').value = 'kguide1';
      f.querySelector('[data-action="guide-link-add"]').click();
      await new Promise(r => setTimeout(r, 120));
      rows()[1].querySelector('[data-guide-link-value]').value = 'https://example.com/script.zip';
      f.querySelector('[data-action="guide-link-add"]').click();
      await new Promise(r => setTimeout(r, 120));
      const l3 = rows()[2];
      const t3 = l3.querySelector('[data-guide-link-type]');
      t3.value = 'path'; t3.dispatchEvent(new Event('change', { bubbles: true }));
      l3.querySelector('[data-guide-link-value]').value = 'D:\\\\过程资料\\\\割接\\\\脚本';
      await new Promise(r => setTimeout(r, 150));
      return rows().length;
    })()`);
    await sleep(350);
    await shot('guides-8-multi-link');

    /* ⑨ 存下来之后卡片上的三个链接 */
    await ev(`(async () => {
      document.getElementById('formGuideQuick').requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      window.scrollTo(0, 0);
      const card = document.getElementById('projectGuideCard');
      const row = card.querySelector('.guide-card-line');
      if (row) row.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 250));
      return card.querySelectorAll('.guide-card-line .guide-links > *').length;
    })()`);
    await sleep(400);
    await shot('guides-9-multi-link-card');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
  } finally {
    cleanup();
    process.exit(0);
  }
})();
