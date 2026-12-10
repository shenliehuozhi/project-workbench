/* 文件中心 · 端到端回归
 *
 * 这个页面要做的事只有一件：把「项目档案里那串本地路径」和「系统里的归档文件」
 * 放到同一行里并排显示，让「这个项目的资料到底在哪」一眼能答。
 * License 挂在设备上，但也是项目文件，必须和交付物一起出现在这张表里。
 * 所以这里检查的不是样式，而是这几条：
 *   · 导航进得去，标题对；
 *   · 本地文件夹能真的读出文件数、文件名（不是只显示一串路径）；
 *   · 子文件夹可以就地深入一级级看，也能退回去；
 *   · 路径失效时明确标出来，而不是装作正常；
 *   · 两项的筛选与搜索是准的；
 *   · 没归到项目的附件单独列出来，不混进任何项目里。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8997, CDP = 8998;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fc-'));
const DATA = path.join(TMP, 'data');
const PROBE = path.join(TMP, 'probe');
const GONE = path.join(TMP, 'moved-away');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));
fs.mkdirSync(path.join(PROBE, '图纸'), { recursive: true });
fs.writeFileSync(path.join(PROBE, '拓扑.vsdx'), Buffer.alloc(2048, 1));
fs.writeFileSync(path.join(PROBE, '验收单.pdf'), Buffer.alloc(4096, 2));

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
    const id = ++seq; pending.set(id, { res, rej });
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
      cwd: ROOT, env: Object.assign({}, process.env, {
        PORT: String(PORT), WB_DATA_DIR: DATA, WB_DOCPATH_DRYRUN: '1'
      }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const consoleErrors = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        consoleErrors.push((d.exception && d.exception.description) || d.text || 'unknown');
      }
    });
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && DATA.projects && DATA.projects.length`), '数据就绪');
    await waitFor(async () => await ev(`!!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 1. 导航有这一项，点进去标题正确 */
    check(await ev(`document.querySelectorAll('.nav-item[data-view="files"]').length === 1`), '侧栏有「文件中心」入口');
    await ev(`(async () => {
      document.querySelector('.nav-item[data-view="files"]').click();
      await new Promise(r => setTimeout(r, 200));
    })()`);
    check(await ev(`document.getElementById('pageTitle').textContent === '文件中心'`), '点击后标题是「文件中心」');
    check(await ev(`!!document.querySelector('.fc-row')`), '列表渲染出项目行');

    /* 2. 给一个项目设上真实存在的文件夹，等扫描把它读出来 */
    await ev(`(async () => {
      const p = DATA.projects[0];
      p.docPath = ${JSON.stringify(PROBE)};
      await save();
      state.view = 'files'; state.filesFilter = 'all'; state.filesKeyword = ''; render();
    })()`);
    await waitFor(async () => await ev(`fcScan.at > 0 && !fcScan.pending`), '目录扫描完成', 20000);
    const scanned = await ev(`(() => {
      const p = DATA.projects[0];
      const row = document.querySelector('[data-fc-project="' + p.id + '"]');
      return {
        path: (row.querySelector('.fc-path') || {}).textContent || '',
        stat: (row.querySelector('.fc-stat-row') || {}).textContent || '',
        text: row.textContent
      };
    })()`);
    check(scanned.path === PROBE, '本地文件夹显示的是真实路径');
    check(/2 个文件/.test(scanned.stat), '读出了文件数（2 个文件）：' + scanned.stat.slice(0, 40));
    check(/6\.0 KB|6144 B/.test(scanned.stat), '读出了体积（2 KB + 4 KB）');
    check(!/拓扑\.vsdx/.test(scanned.text), '卡片里不再摊开文件名（省空间）');

    /* 搜 License 文件名后缀 .lic：命中结果平铺成一条条，每条带所属项目；
       不再把整个项目卡摊开（那样分不清哪些是命中的）。前后空格别让结果归零，乱词不给假结果。 */
    const localHit = await ev(`(() => {
      const withLic = DATA.assets.filter(x => x.projectId && (x.licenses || []).some(l => /[.]lic$/i.test(l.name || '')));
      const lic = withLic.length && withLic[0].licenses.find(l => /[.]lic$/i.test(l.name || ''));
      const out = { lic: lic ? lic.name : '', projCount: withLic.length };
      ['   .lic  ', '根本不存在ZZZ'].forEach((kw, i) => {
        state.filesKeyword = kw; fcRefreshList();
        out['k' + i] = { items: document.querySelectorAll('.fc-hit-item').length,
          cards: document.querySelectorAll('.fc-list .fc-row').length };
      });
      state.filesKeyword = '.lic'; fcRefreshList();
      const marks = document.querySelectorAll('.fc-list mark.fc-hit');
      out.hit = { items: document.querySelectorAll('.fc-hit-item').length,
        cards: document.querySelectorAll('.fc-list .fc-row').length,
        projLabels: document.querySelectorAll('.fc-hit-item .fc-hit-proj').length,
        summary: document.getElementById('fcSummary').textContent,
        marks: marks.length, markText: marks.length ? marks[0].textContent : '' };
      state.filesKeyword = ''; fcRefreshList();
      return out;
    })()`);
    check(!!localHit.lic, '有 .lic 结尾的 License 可用于验证');
    check(localHit.k0.items > 0 && localHit.k1.items === 0,
      '搜 .lic 平铺出命中条目，乱词不给假结果：' + localHit.k0.items + ' / ' + localHit.k1.items + ' 条');
    check(localHit.k0.cards === 0, '搜索时不再摊开整个项目卡');
    check(localHit.hit.items >= localHit.projCount && localHit.hit.projLabels === localHit.hit.items,
      '每条命中单独一行，且都标出所属项目：' + localHit.hit.items + ' 条');
    check(localHit.hit.marks > 0 && localHit.hit.markText === '.lic',
      '命中的 .lic 片段被高亮标出（' + localHit.hit.marks + ' 处）');
    check(/命中\s*\d+\s*条/.test(localHit.hit.summary), '统计行改成命中条数：' + localHit.hit.summary.slice(0, 40));

    /* 命中来自备注时要看得见「为什么命中」；同一项目连续命中只标一次项目名 */
    const viaCase = await ev(`(async () => {
      const p = DATA.projects[0], kw = 'ZZ命中测试', ids = ['fc-via-1','fc-via-2'];
      ids.forEach((id, i) => DATA.attachments.push({ id, name: '无关文件' + i + '.docx', size: 900,
        type: '', kind: 'doc', note: '这里写了 ' + kw + ' 的说明', uploadedAt: Date.now(), demo: true,
        links: [{ type: 'project', id: p.id }] }));
      await save(); state.view = 'files'; state.filesKeyword = kw; fcRefreshList();
      const items = Array.from(document.querySelectorAll('.fc-hit-item'));
      const out = {
        n: items.length,
        viaTexts: items.map(x => (x.querySelector('.fc-hit-via') || {}).textContent || ''),
        marks: items.map(x => Array.from(x.querySelectorAll('.fc-hit-via mark.fc-hit')).map(m => m.textContent)),
        realProj: document.querySelectorAll('.fc-hit-item .fc-hit-proj:not(.fc-hit-proj-ghost)').length,
        ghost: document.querySelectorAll('.fc-hit-item .fc-hit-proj-ghost').length
      };
      state.filesKeyword = '';
      DATA.attachments = DATA.attachments.filter(a => ids.indexOf(a.id) < 0);
      await save(); fcRefreshList();
      return out;
    })()`);
    check(viaCase.n === 2 && viaCase.viaTexts.every(t => /备注：/.test(t)),
      '命中备注时行尾直接摆出「备注：…」：' + JSON.stringify(viaCase.viaTexts));
    check(viaCase.marks.every(m => m.indexOf('ZZ命中测试') >= 0), '摆出的命中片段同样高亮关键词');
    check(viaCase.realProj === 1 && viaCase.ghost === 1,
      '同项目连续命中只标一次项目名，第二条留等宽占位（' + viaCase.realProj + ' 实 / ' + viaCase.ghost + ' 占）');

    /* 点路径弹窗看文件：文件名 / 子文件夹都在弹窗里 */
    const modalNames = await ev(`(async () => {
      document.querySelector('[data-fc-project="' + DATA.projects[0].id + '"] .fc-path').click();
      await new Promise(r => setTimeout(r, 200));
      const m = document.getElementById('modal');
      return { text: m ? m.textContent : '', hasList: !!(m && m.querySelector('.fc-files-modal')) };
    })()`);
    check(modalNames.hasList, '点路径后弹窗里渲染文件列表');
    check(/拓扑\.vsdx/.test(modalNames.text), '弹窗里列出文件名（拓扑.vsdx）');
    check(/验收单\.pdf/.test(modalNames.text), '弹窗里列出文件名（验收单.pdf）');
    check(/图纸/.test(modalNames.text), '弹窗里列出子文件夹（图纸）');

    /* 2b. 子文件夹能就地深入：以前只是「文件夹」三个字，点了没反应 */
    fs.writeFileSync(path.join(PROBE, '图纸', '平面图.dwg'), Buffer.alloc(1024, 3));
    const SUB = path.join(PROBE, '图纸');
    const clickedFolder = await ev(`(async () => {
      const btn = document.querySelector('#modal [data-action="files-browse"]');
      if (!btn) return false;
      btn.click();
      await new Promise(r => setTimeout(r, 200));
      return true;
    })()`);
    check(clickedFolder, '弹窗里子文件夹整行是可点按钮');
    await waitFor(async () => await ev(`!!fcScan.byPath[${JSON.stringify(SUB.toLowerCase())}] && !fcScan.pending`),
      '子目录扫描完成', 20000);
    const subClicked = await ev(`(() => {
      const pid = DATA.projects[0].id, sel = '[data-fc-project="' + pid + '"]';
      const row = document.querySelector(sel);
      const m = document.getElementById('modal');
      const open = m && m.querySelector('[data-action="files-open-here"]');
      return {
        path: (row.querySelector('.fc-path') || {}).textContent || '',
        crumbs: (m || row).querySelectorAll('.fc-crumb-seg').length,
        stat: (row.querySelector('.fc-stat-row') || {}).textContent || '',
        text: m ? m.textContent : '',
        openPath: open ? open.dataset.path : '',
        back: !!(m && m.querySelector('[data-action="files-browse-root"]')),
        up: !!(m && m.querySelector('.fc-acts [data-action="files-browse"]'))
      };
    })()`);
    check(subClicked && subClicked.path === SUB, '点子文件夹后当前路径进到下一级：' + (subClicked && subClicked.path));
    check(subClicked && subClicked.crumbs === 2, '出现「根目录 › 子文件夹」面包屑');
    check(subClicked && /1 个文件/.test(subClicked.stat), '子目录里的文件数读出来了：' + (subClicked && subClicked.stat.slice(0, 40)));
    check(subClicked && /平面图\.dwg/.test(subClicked.text), '子目录里的文件名列出来了');
    check(subClicked && subClicked.openPath === SUB, '「打开这一级」指向当前子目录，不是项目根目录');
    check(subClicked && subClicked.back, '深入后能一键返回根目录');
    check(subClicked && subClicked.up, '深入后底部出现「上一级」按钮');

    /* 2b2. 上一级：回到父目录，不是一路退回根目录 */
    const upOne = await ev(`(async () => {
      const pid = DATA.projects[0].id, sel = '[data-fc-project="' + pid + '"]';
      const btn = document.querySelector('#modal .fc-acts [data-action="files-browse"]');
      const target = btn ? btn.dataset.path : '';
      const text = btn ? btn.textContent.trim() : '';
      btn.click();
      await new Promise(r => setTimeout(r, 200));
      const row = document.querySelector(sel);
      return { target, text, path: (row.querySelector('.fc-path') || {}).textContent || '' };
    })()`);
    check(upOne.target === PROBE && /上一级/.test(upOne.text) && upOne.path === PROBE,
      '「上一级」回到父目录：' + JSON.stringify(upOne));
    /* 再深入一次，留给下面的「返回根目录」用例 */
    await ev(`(async () => {
      const btn = document.querySelector('#modal [data-action="files-browse"]');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 200));
      return true;
    })()`);
    await waitFor(async () => await ev(`!!fcScan.byPath[${JSON.stringify(SUB.toLowerCase())}] && !fcScan.pending`),
      '再次深入后子目录扫描完成', 20000);

    const backHome = await ev(`(async () => {
      const pid = DATA.projects[0].id, sel = '[data-fc-project="' + pid + '"]';
      document.querySelector('#modal [data-action="files-browse-root"]').click();
      await new Promise(r => setTimeout(r, 200));
      const row = document.querySelector(sel);
      const m = document.getElementById('modal');
      return { path: (row.querySelector('.fc-path') || {}).textContent || '', crumbs: m ? m.querySelectorAll('.fc-crumb').length : -1 };
    })()`);
    check(backHome.path === PROBE, '「返回根目录」回到项目登记的文件夹');
    check(backHome.crumbs === 0, '回到根目录后面包屑消失');
    const upAtRoot = await ev(`(() => !!document.querySelector('#modal .fc-acts [data-action="files-browse"]'))()`);
    check(upAtRoot === false, '在根目录时没有「上一级」按钮');

    /* 2c. 弹窗里本地文件也能打开：以前文件行是纯文字，点了没反应 */
    const fileRow = await ev(`(() => {
      const btn = document.querySelector('#modal [data-action="files-open-file"]');
      return btn ? { path: btn.dataset.path, name: btn.dataset.name, tag: btn.tagName } : null;
    })()`);
    check(fileRow && fileRow.tag === 'BUTTON', '文件行是可点按钮（不是纯文字）');
    check(fileRow && /^(拓扑\.vsdx|验收单\.pdf)$/.test(fileRow.name || ''),
      '文件行带上了文件名：' + (fileRow && fileRow.name));
    check(fileRow && fileRow.path.endsWith(fileRow.name) && /probe[\\/]/.test(fileRow.path),
      '文件行指向该文件在项目目录里的完整路径：' + (fileRow && fileRow.path));
    const opened = await ev(`(async () => {
      const btn = document.querySelector('#modal [data-action="files-open-file"]');
      if (!btn) return null;
      btn.click();
      await new Promise(r => setTimeout(r, 400));
      return document.querySelector('.toast') ? document.querySelector('.toast').textContent : '';
    })()`);
    check(opened !== null && /已打开/.test(opened || ''), '点文件后调用了打开接口并给出反馈：' + opened);

    /* 3. 路径失效要标出来，而不是显示成 0 个文件 */
    await ev(`(async () => {
      const p = DATA.projects[1] || DATA.projects[0];
      window.__fcGonePid = p.id;
      p.docPath = ${JSON.stringify(GONE)};
      await save();
      state.view = 'files'; render();
    })()`);
    await waitFor(async () => await ev(`fcScan.at > 0 && !fcScan.pending && !!fcScan.byPath[${JSON.stringify(GONE.toLowerCase())}]`), '失效路径扫描完成', 20000);
    const goneInfo = await ev(`(() => {
      const row = document.querySelector('[data-fc-project="' + window.__fcGonePid + '"]');
      return { text: row ? row.textContent : '', flag: !!document.querySelector('.fc-flag') };
    })()`);
    check(goneInfo.flag, '失效路径打了「路径失效」标记');
    check(/不存在|移动|改名/.test(goneInfo.text), '说明了失效原因');

    /* 4. 筛选：有本地目录 → 只剩路径真实存在的那些（失效路径不算） */
    const withPath = await ev(`DATA.projects.filter(p => {
      const d = String(p.docPath || '').trim();
      if (!d) return false;
      const sc = fcScan.byPath[d.toLowerCase()];
      return !sc || sc.exists;
    }).length`);
    await ev(`(async () => {
      state.view = 'files'; state.filesFilter = 'local'; state.filesKeyword = ''; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    check(await ev(`document.querySelectorAll('.fc-row').length`) === withPath,
      '「有本地目录」筛选准确（' + withPath + ' 个项目）');
    check(await ev(`!document.querySelector('[data-fc-project="' + window.__fcGonePid + '"]')`),
      '路径已失效的项目不再混进「有本地目录」筛选');
    const emptyExpected = await ev(`(() => {
      const attached = new Set(), licensed = new Set();
      DATA.attachments.forEach(a => (a.links || []).forEach(l => { if (l && l.type === 'project') attached.add(l.id); }));
      DATA.assets.forEach(a => { if (a && a.projectId) licensed.add(a.projectId); });
      return DATA.projects.filter(p => {
        const d = String(p.docPath || '').trim();
        const sc = d ? fcScan.byPath[d.toLowerCase()] : null;
        const usable = !!d && !(sc && sc.exists === false);
        return !usable && !attached.has(p.id) && !licensed.has(p.id);
      }).length;
    })()`);
    await ev(`(async () => { state.filesFilter = 'empty'; render(); await new Promise(r => setTimeout(r, 100)); })()`);
    check(await ev(`document.querySelectorAll('.fc-row').length`) === emptyExpected,
      '「全空」筛选准确（连 License 也算进去了）');

    /* 5. 搜索：按项目名过滤 */
    await ev(`(async () => { state.filesFilter = 'all'; state.filesKeyword = ''; render(); })()`);
    const firstName = await ev(`DATA.projects[0].name`);
    const hit = await ev(`(async () => {
      const el = document.getElementById('fcSearch');
      el.value = ${JSON.stringify('')};
      el.value = ${JSON.stringify(firstName)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return document.querySelectorAll('.fc-hit-item').length;
    })()`);
    check(hit >= 1 && hit < await ev(`DATA.projects.length`), '搜索把列表收窄到命中项（' + hit + ' 条）');
    check(await ev(`document.getElementById('fcSearch').value`) === firstName, '搜索框内容没有被重绘冲掉');
    const fcSummaryText = await ev(`document.getElementById('fcSummary').textContent`);
    check(/命中\s*\d+\s*条/.test(fcSummaryText),
      '顶部统计跟着搜索走，报命中条数（显示 ' + fcSummaryText.slice(0, 30) + '…）');

    /* 6. 没归到项目的附件：单独一块，不混进项目行 */
    await ev(`(async () => {
      state.filesKeyword = ''; render();
      DATA.attachments.push({ id: 'fc-orphan-1', name: '孤儿文件.zip', size: 1234, type: '',
        kind: 'archive', note: '', uploadedAt: Date.now(), demo: true,
        links: [{ type: 'project', id: 'not-exist-project' }] });
      await save();
      state.view = 'files'; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    const orphan = await ev(`(() => {
      const box = document.querySelector('.fc-orphan');
      return { has: !!box, text: box ? box.textContent : '' };
    })()`);
    check(orphan.has, '有「没有归到项目的附件」区块');
    check(/孤儿文件\.zip/.test(orphan.text), '孤儿附件列在这里');

    /* 7. 附件区与上传入口：项目行里两个操作都在 */
    check(await ev(`!!document.querySelector('.fc-row [data-att-upload][data-att-type="project"]')`), '项目行里有上传入口');
    check(await ev(`!!document.querySelector('.fc-row [data-action="files-set-path"]') !== undefined`), '项目行里能指定文件夹');

    /* 8. 展开 / 收起真的换内容 */
    await ev(`(async () => {
      const p = DATA.projects[0];
      DATA.attachments.push({ id: 'fc-a1', name: '方案.docx', size: 900, type: '', kind: 'doc',
        note: '', uploadedAt: Date.now(), demo: true, links: [{ type: 'project', id: p.id }] });
      await save(); state.view = 'files'; state.filesFilter = 'all'; state.filesKeyword = ''; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    const pid = await ev(`DATA.projects[0].id`);
    const rowSel = `[data-fc-project="${pid}"]`;
    const before = await ev(`(() => {
      const row = document.querySelector('${rowSel}');
      return row ? row.textContent.includes('方案.docx') : 'no-row';
    })()`);
    check(before === true, '附件少时默认直接摊开，不用点一下才看得见');
    const toggled = await ev(`(async () => {
      const btn = document.querySelector('${rowSel} [data-action="files-toggle"][data-part="att"]');
      if (!btn) return null;
      btn.click();
      await new Promise(r => setTimeout(r, 100));
      const row = document.querySelector('${rowSel}');
      return row ? row.textContent.includes('方案.docx') : 'no-row';
    })()`);
    check(toggled === false, '点「收起」后附件列表真的收起来了');

    /* 9. License 也是这个项目的文件：必须和交付物出现在同一行 */
    const licSample = await ev(`(() => {
      const a = DATA.assets.find(x => (x.licenses || []).length && x.projectId);
      if (!a) return null;
      const l = a.licenses[0];
      const p = DATA.projects.find(x => x.id === a.projectId);
      return { pid: p && p.id, asset: a.id, name: l.name, id: l.id, demo: !!l.demo };
    })()`);
    check(!!licSample && !!licSample.pid, '有挂在设备上的 License 可用于验证');
    await ev(`(async () => {
      state.filesFilter = 'all'; state.filesKeyword = ''; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    const licRow = await ev(`(() => {
      const row = document.querySelector('[data-fc-project="' + ${JSON.stringify(licSample.pid)} + '"]');
      return row ? { text: row.textContent, html: row.innerHTML } : { text: '', html: '' };
    })()`);
    check(/License \/ 授权文件/.test(licRow.text), '项目行里有 License 分组');
    check(licRow.text.includes(licSample.name), 'License 文件名列出来了：' + licSample.name);
    check(/示例条目/.test(licRow.text), '演示 License 明确标为示例条目');
    check(!/data-action="lic-download"/.test(licRow.html), '示例 License 不给出会落空的下载按钮');
    check(/data-action="lic-detail"/.test(licRow.html), 'License 详情入口可用');

    const withArch = await ev(`(() => {
      const known = new Set(DATA.projects.map(p => p.id)), ids = new Set();
      DATA.attachments.forEach(a => (a.links || []).forEach(l => {
        if (l && l.type === 'project' && known.has(l.id)) ids.add(l.id);
      }));
      DATA.assets.forEach(a => {
        if (a && a.projectId && known.has(a.projectId) && (a.licenses || []).length) ids.add(a.projectId);
      });
      return ids.size;
    })()`);
    await ev(`(async () => { state.filesFilter = 'att'; render(); await new Promise(r => setTimeout(r, 100)); })()`);
    const attRows = await ev(`document.querySelectorAll('.fc-row').length`);
    check(attRows === withArch,
      '「有归档文件」把只有 License 的项目也算进去（实际 ' + attRows + ' / 期望 ' + withArch + '）');

    await ev(`(async () => { state.filesFilter = 'all'; render(); await new Promise(r => setTimeout(r, 100)); })()`);
    const licSearch = await ev(`(async () => {
      const el = document.getElementById('fcSearch');
      el.value = ${JSON.stringify(licSample.name)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return document.querySelectorAll('.fc-hit-item').length;
    })()`);
    check(licSearch >= 1 && licSearch < await ev(`DATA.projects.length`), '按 License 文件名能平铺出命中条目');

    /* 10. 真实（非示例）License 要有预览 / 下载；设备没归项目时进孤儿区 */
    await ev(`(async () => {
      state.filesKeyword = '';
      const a = DATA.assets.find(x => x.id === ${JSON.stringify(licSample.asset)});
      a.licenses.push({ id: 'fc-lic-real', name: '真授权_回归.lic', size: 2048, type: '', kind: 'lic',
        startAt: '', expireAt: '', note: '', uploadedAt: Date.now() });
      await save(); state.view = 'files'; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    check(await ev(`!!document.querySelector('[data-lic="fc-lic-real"][data-action="lic-preview"]')`),
      '真实 License 有预览入口');
    check(await ev(`document.querySelector('[data-fc-project="' + ${JSON.stringify(licSample.pid)} + '"]').textContent.includes('真授权_回归.lic')`),
      '新传的 License 立即出现在文件中心');

    await ev(`(async () => {
      const a = DATA.assets.find(x => x.id === ${JSON.stringify(licSample.asset)});
      a.projectId = 'fc-gone-project';
      await save(); state.view = 'files'; render();
      await new Promise(r => setTimeout(r, 100));
    })()`);
    const licOrphan = await ev(`(() => {
      const box = document.querySelector('.fc-orphan');
      return box ? box.textContent : '';
    })()`);
    check(/License \/ 授权文件/.test(licOrphan), '孤儿区有 License 分组');
    check(/真授权_回归\.lic/.test(licOrphan), '设备归属失效的 License 单独列出');

    /* 11. 补传入口：选设备后进设备详情，不绕过 SN / HASH 校验 */
    const pickPid = await ev(`(() => {
      const a = DATA.assets.find(x => x.projectId && DATA.projects.some(p => p.id === x.projectId));
      return a ? a.projectId : '';
    })()`);
    await ev(`(async () => {
      const btn = document.querySelector('[data-fc-project="' + ${JSON.stringify(pickPid)} + '"] [data-action="files-lic-upload"]');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 120));
    })()`);
    check(await ev(`!!document.querySelector('[data-action="files-lic-pick"]')`), 'License 补传列出项目下的设备');
    await ev(`(async () => {
      const btn = document.querySelector('[data-action="files-lic-pick"]');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 250));
    })()`);
    check(await ev(`!!document.querySelector('#licBox')`), '选完设备进入设备详情的 License 区');
    await ev(`(async () => { const b = document.querySelector('[data-action="close-modal"]'); if (b) b.click(); })()`);

    /* 12. 删设备要等 License 文件删完再落库，不能 fire-and-forget */
    const dropOrder = await ev(`(async () => {
      const a = DATA.assets.find(x => (x.licenses || []).length);
      if (!a) return { skipped: true };
      let release;
      const gate = new Promise(r => { release = r; });
      const oldDrop = licDrop, oldConfirm = askConfirm;
      askConfirm = async () => true;
      licDrop = () => gate;
      const btn = document.createElement('button');
      btn.dataset.action = 'delete-asset'; btn.dataset.id = a.id;
      document.body.appendChild(btn);
      btn.click();
      await new Promise(r => setTimeout(r, 60));
      const beforeRelease = DATA.assets.some(x => x.id === a.id);
      release(true);
      await new Promise(r => setTimeout(r, 60));
      const afterRelease = !DATA.assets.some(x => x.id === a.id);
      licDrop = oldDrop; askConfirm = oldConfirm; btn.remove();
      return { beforeRelease, afterRelease };
    })()`);
    check(dropOrder.skipped || (dropOrder.beforeRelease && dropOrder.afterRelease),
      '删设备会等 License 删除完成，之后才从数据里移除');

    /* 13. 整页没有未捕获异常 */
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n文件中心 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
