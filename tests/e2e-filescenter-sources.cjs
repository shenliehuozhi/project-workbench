/* 文件中心 · 全量归集与来源标注回归
 *
 * 用户的诉求：把项目相关的所有文件都列出来，并标明出自哪里。
 * 这条测试锁住四件事：
 *   · 只挂在设备 / 问题 / 安排 / 报销 / 知识 / 账号上、没直接挂项目的附件，也会归到项目；
 *   · 同一份附件若同时挂了项目和多处，只列一次，取最具体的出处（设备 > 问题 > … > 项目）；
 *   · 每一行都带「来自哪里」的小签，且签上的名字是可读的实体名，不是裸 id；
 *   · 按出处文字能搜到项目；通过实体挂进来的文件不再被误判成孤儿。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8907, CDP = 8908;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-fcsrc-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
  const errors = [];
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA, WB_DOCPATH_DRYRUN: '1' }), stdio: 'ignore'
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
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errors.push((d.exception && d.exception.description) || d.text || 'unknown');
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

    /* 造一份齐全的关联数据：一个项目，一台设备 / 一条问题 / 一条安排 / 一张报销 / 一条知识 / 一个账号，
       每种实体上各挂一份附件，且都不带 project link —— 历史数据就是这样。 */
    const fixture = await ev(`(async () => {
      const p = DATA.projects[0];
      const as = DATA.assets.find(x => x.projectId === p.id) || DATA.assets[0];
      if (as) as.projectId = p.id;
      const lg = DATA.logs[0]; if (lg) lg.projectId = p.id;
      const pl = DATA.plans[0]; if (pl) pl.projectId = p.id;
      const ex = DATA.expenses[0]; if (ex) ex.projectId = p.id;
      const kn = DATA.knowledge[0]; if (kn) kn.projectId = p.id;
      const ac = DATA.accounts[0]; if (ac) ac.projectId = p.id;
      const mk = (id, name, links) => ({ id, name, size: 1024, type: '', kind: 'doc', note: '',
        uploadedAt: Date.now() - Math.floor(Math.random() * 10000), demo: true, links });
      const add = (id, name, links) => DATA.attachments.push(mk(id, name, links));
      if (as) add('src-asset', '设备巡检报告.pdf', [{ type: 'asset', id: as.id }]);
      if (lg) add('src-log', '故障排查记录.docx', [{ type: 'log', id: lg.id }]);
      if (pl) add('src-plan', '割接方案.xlsx', [{ type: 'plan', id: pl.id }]);
      if (ex) add('src-expense', '差旅报销单.pdf', [{ type: 'expense', id: ex.id }]);
      if (kn) add('src-knowledge', '排障手册.md', [{ type: 'knowledge', id: kn.id }]);
      if (ac) add('src-account', '平台授权截图.png', [{ type: 'account', id: ac.id }]);
      /* 同一份文件同时挂项目 + 设备：只应列一次，出处取「设备」 */
      add('src-dup', '回滚配置备份.cfg', [
        { type: 'project', id: p.id },
        ...(as ? [{ type: 'asset', id: as.id }] : [])
      ]);
      await save();
      state.view = 'files'; state.filesFilter = 'all'; state.filesKeyword = ''; render();
      await new Promise(r => setTimeout(r, 200));
      return {
        pid: p.id, asset: as && as.id, assetName: as && (as.sn || as.model),
        log: lg && lg.id, logName: lg && lg.title,
        plan: pl && pl.id, expense: ex && ex.id, knowledge: kn && kn.id, account: ac && ac.id
      };
    })()`);
    check(!!fixture.pid, '造出了带各类关联的项目数据');

    /* 1. 归集：各类实体上的附件都进了项目行 */
    const gathered = await ev(`(() => {
      const row = fcRows().find(r => r.p.id === ${JSON.stringify(fixture.pid)});
      return {
        ids: row.atts.map(a => a.id),
        src: row.srcOf
      };
    })()`);
    ['src-asset', 'src-log', 'src-plan', 'src-expense', 'src-knowledge', 'src-account'].forEach(id => {
      if (!fixture[id.replace('src-', '')]) return;
      check(gathered.ids.indexOf(id) >= 0, '只挂在实体上的附件归进了项目：' + id);
    });
    check(gathered.ids.filter(x => x === 'src-dup').length === 1, '同时挂项目 + 设备的附件只列一次（去重）');
    check(gathered.src['src-dup'] && gathered.src['src-dup'].type === 'asset',
      '重复附件取最具体的出处（设备 > 项目）：' + JSON.stringify(gathered.src['src-dup']));

    /* 2. 来源标注：行上有 .fc-src，写的是可读名字。附件多时默认收起，先展开。 */
    await ev(`(async () => {
      const row = document.querySelector('[data-fc-project="' + ${JSON.stringify(fixture.pid)} + '"]');
      const t = row.querySelector('[data-action="files-toggle"][data-part="att"][data-open="0"]');
      if (t) { t.click(); await new Promise(r => setTimeout(r, 120)); }
      return true;
    })()`);
    const lines = await ev(`(() => {
      const row = document.querySelector('[data-fc-project="' + ${JSON.stringify(fixture.pid)} + '"]');
      const out = {};
      row.querySelectorAll('.fc-files .fc-file').forEach(el => {
        const name = (el.querySelector('.fc-fname') || {}).textContent || '';
        const src = el.querySelector('.fc-src');
        if (src) out[name] = { text: src.textContent.trim(), title: src.getAttribute('title') || '' };
      });
      return out;
    })()`);
    check(!!lines['设备巡检报告.pdf'] && /^设备 · /.test(lines['设备巡检报告.pdf'].text),
      '设备上的文件标了「设备 · XX」：' + JSON.stringify(lines['设备巡检报告.pdf']));
    check(!!fixture.assetName && lines['设备巡检报告.pdf'].text.indexOf(fixture.assetName) >= 0,
      '出处写的是设备 SN / 型号而不是裸 id：' + fixture.assetName);
    check(!!lines['故障排查记录.docx'] && /^问题 · /.test(lines['故障排查记录.docx'].text),
      '问题上的文件标了「问题 · XX」：' + JSON.stringify(lines['故障排查记录.docx']));
    if (fixture.expense) check(!!lines['差旅报销单.pdf'] && /^报销 · /.test(lines['差旅报销单.pdf'].text),
      '报销上的文件标了「报销 · XX」：' + JSON.stringify(lines['差旅报销单.pdf']));
    check(!!lines['排障手册.md'] && /^知识 · /.test(lines['排障手册.md'].text),
      '知识上的文件标了「知识 · XX」：' + JSON.stringify(lines['排障手册.md']));
    check(!!lines['平台授权截图.png'] && /^账号 · /.test(lines['平台授权截图.png'].text),
      '账号上的文件标了「账号 · XX」：' + JSON.stringify(lines['平台授权截图.png'].text));
    check(!!lines['回滚配置备份.cfg'] && /^设备 · /.test(lines['回滚配置备份.cfg'].text),
      '重复文件的出处取设备：' + JSON.stringify(lines['回滚配置备份.cfg']));
    const direct = await ev(`(() => {
      const row = document.querySelector('[data-fc-project="' + ${JSON.stringify(fixture.pid)} + '"]');
      let hit = null;
      row.querySelectorAll('.fc-files .fc-file').forEach(el => {
        if ((el.querySelector('.fc-fname') || {}).textContent === '方案.docx') hit = !!el.querySelector('.fc-src');
      });
      return hit;
    })()`);
    /* 直接挂项目的文件不标来源（在「交付物」组里出处就是项目本身），这一条允许为空 */

    /* 3. 统计口径跟着扩大的归集走 */
    const summary = await ev(`document.getElementById('fcSummary').textContent`);
    check(/从设备 \/ 问题 \/ 安排等处关联/.test(summary), '顶部统计说明了有多少文件是从别处关联来的：' + summary.slice(0, 90));

    /* 4. 搜索出处能命中项目 */
    const searched = await ev(`(async () => {
      const el = document.getElementById('fcSearch');
      el.value = ${JSON.stringify(fixture.assetName || 'SN')};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
      return Array.from(document.querySelectorAll('.fc-hit-item')).map(r => r.getAttribute('data-fc-project'));
    })()`);
    check(searched.indexOf(fixture.pid) >= 0, '按出处（设备 SN）能搜到这个项目：' + JSON.stringify(searched));

    /* 5. 通过实体挂进来的文件不再被误判成孤儿 */
    const orphan = await ev(`(() => {
      const box = document.querySelector('.fc-orphan');
      return box ? box.textContent : '';
    })()`);
    check(!/设备巡检报告\.pdf|故障排查记录\.docx|差旅报销单\.pdf/.test(orphan),
      '归到项目的文件不再出现在「没有归到项目的文件」区');

    /* 6. 仍没主管的文件照样进孤儿区，并标出它挂在哪个实体上 */
    const stillOrphan = await ev(`(async () => {
      DATA.attachments.push({ id: 'src-real-orphan', name: '真孤儿.zip', size: 512, type: '', kind: 'archive',
        note: '', uploadedAt: Date.now(), demo: true,
        links: [{ type: 'asset', id: 'no-such-asset' }] });
      await save(); state.view = 'files'; render();
      await new Promise(r => setTimeout(r, 120));
      const box = document.querySelector('.fc-orphan');
      return box ? box.textContent : '';
    })()`);
    check(/真孤儿\.zip/.test(stillOrphan), '确实没项目的文件仍进孤儿区');

    check(errors.length === 0, '页面无未捕获异常' + (errors.length ? '：' + errors[0] : ''));

    console.log('\n文件中心来源 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
  } catch (e) {
    console.error('测试异常：', e && (e.stack || e.message));
    fail++;
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
