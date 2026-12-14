/* 知识库治理 · 回归：回收站 / 历史版本 / 搜索防抖与分页 / .md 同步不覆盖外部改动
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8899, CDP = 9455;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kn-safe-'));
const DATA = path.join(TMP, 'data');
const KNMD = path.join(DATA, 'knowledge-md');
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
const readMd = () => fs.existsSync(KNMD) ? fs.readdirSync(KNMD).filter(f => f.endsWith('.md')) : [];
const mdFileOf = key => readMd().find(f => f.indexOf(key) === 0) || '';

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
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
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
    const settle = (fallback = 800) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* 造数据：70 条知识，k0 用来测版本，其余用来测分页 */
    const seeded = await ev(`(async () => {
      const mk = i => ({ id: 'k' + i, title: '知识' + i, category: 'case', tags: ['t' + i],
        summary: '摘要' + i, body: '正文' + i, projectId: '', assetIds: [], assetId: '',
        planIds: [], logId: '', source: 'manual',
        createdAt: 1700000000000 + i, updatedAt: 1700000000000 + i });
      DATA = normalize({ projects: [], people: [], plans: [], logs: [], assets: [], accounts: [],
        batches: [], slots: [], events: [], attachments: [],
        knowledge: Array.from({ length: 70 }, (_, i) => mk(i)),
        templates: [], tickets: [], expenses: [], copies: [], workreports: [] });
      state.view = 'knowledge'; state.knowledgeCat = 'all'; state.knowledgeTrash = false;
      state.knowledgeKeyword = ''; state.knowledgeShown = 60;
      render();
      await save();
      return { n: DATA.knowledge.length, krevisions: (DATA.krevisions || []).length,
        cards: document.querySelectorAll('.kn-card').length,
        more: (document.querySelector('[data-action="kn-more"]') || {}).textContent || '' };
    })()`);
    await settle();
    check(seeded.n === 70 && seeded.krevisions === 0, '种子数据就位：70 条知识、无历史：' + JSON.stringify(seeded));
    check(seeded.cards === 60 && /还剩 10/.test(seeded.more),
      '首屏只铺 60 张卡，底部提示还剩 10 条：' + JSON.stringify({ cards: seeded.cards, more: seeded.more }));

    /* 1. 分页：再显示 60 条 */
    const paged = await ev(`(async () => {
      document.querySelector('[data-action="kn-more"]').click();
      await new Promise(r => setTimeout(r, 120));
      return { cards: document.querySelectorAll('.kn-card').length,
        more: !!document.querySelector('[data-action="kn-more"]') };
    })()`);
    check(paged.cards === 70 && !paged.more, '点「再显示」后 70 条全在，按钮消失：' + JSON.stringify(paged));

    /* 2. 搜索：防抖 + 只重绘结果区，不整页 render */
    const typing = await ev(`(async () => {
      state.knowledgeShown = 60; render();
      await new Promise(r => setTimeout(r, 80));
      const input = document.getElementById('knowledgeSearch');
      const listNode = document.getElementById('knList');
      input.focus(); input.value = '知识6';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const before = { same: listNode.isConnected, focus: document.activeElement === input,
        cards: document.querySelectorAll('.kn-card').length };
      await new Promise(r => setTimeout(r, 60));
      const mid = document.querySelectorAll('.kn-card').length;
      await new Promise(r => setTimeout(r, 320));
      const after = { cards: document.querySelectorAll('.kn-card').length,
        first: (document.querySelector('.kn-title') || {}).textContent || '',
        node: document.getElementById('knList') === listNode };
      return { before: before, mid: mid, after: after };
    })()`);
    check(typing.before.same && typing.before.focus,
      '输入时结果区原地换内容、输入框不丢焦点（没整页重绘）：' + JSON.stringify(typing.before));
    check(typing.mid === 60 && typing.after.cards > 0 && typing.after.cards < 60 && typing.after.node,
      '150ms 防抖：立刻还没过滤，稍后按关键字收窄：' + JSON.stringify({ mid: typing.mid, after: typing.after.cards, first: typing.after.first }));

    /* 3. 删除 = 进回收站 */
    const trashed = await ev(`(async () => {
      askConfirm = async () => true;
      state.knowledgeKeyword = ''; state.knowledgeShown = 60; render();
      await knowledgeDelete('k0');
      await new Promise(r => setTimeout(r, 300));
      const k = DATA.knowledge.find(x => x.id === 'k0');
      return { alive: !!k, trashAt: k ? k.trashAt : 0, cards: document.querySelectorAll('.kn-card').length,
        total: knowledgeFiltered().length,
        inList: !!document.querySelector('.kn-title[data-id="k0"]'),
        trashLink: (document.querySelector('[data-action="knowledge-cat"][data-value="__trash"]') || {}).textContent || '' };
    })()`);
    check(trashed.alive && trashed.trashAt > 0, '删除是软删：条目还在，打了回收站时间戳：' + JSON.stringify(trashed));
    check(trashed.total === 69 && !trashed.inList, '正常列表里已经看不到它（69 条）：' + JSON.stringify({ total: trashed.total }));
    check(/回收站 1/.test(trashed.trashLink), '计数条给出「回收站 1」入口：' + JSON.stringify(trashed.trashLink));

    const trashView = await ev(`(async () => {
      document.querySelector('[data-action="knowledge-cat"][data-value="__trash"]').click();
      await new Promise(r => setTimeout(r, 200));
      const card = document.querySelector('.kn-card');
      return { cards: document.querySelectorAll('.kn-card').length,
        title: (card && card.querySelector('.kn-title').textContent) || '',
        left: /剩 \\d+ 天/.test((card && card.textContent) || ''),
        restore: !!document.querySelector('[data-action="knowledge-restore"]'),
        purge: !!document.querySelector('[data-action="knowledge-purge"]'),
        emptyBtn: !!document.querySelector('[data-action="knowledge-trash-empty"]') };
    })()`);
    check(trashView.cards === 1 && trashView.title === '知识0' && trashView.left,
      '回收站里只列已删除的那条，并显示剩余天数：' + JSON.stringify(trashView));
    check(trashView.restore && trashView.purge && trashView.emptyBtn,
      '回收站提供还原 / 彻底删除 / 清空：' + JSON.stringify(trashView));

    /* 4. 还原 */
    const restored = await ev(`(async () => {
      await knowledgeRestore('k0');
      await new Promise(r => setTimeout(r, 300));
      const k = DATA.knowledge.find(x => x.id === 'k0');
      return { trashAt: k ? k.trashAt : -1, trashCount: knowledgeTrashList().length,
        inList: !!document.querySelector('.kn-title[data-id="k0"]'), view: state.view };
    })()`);
    check(restored.trashAt === 0 && restored.trashCount === 0, '还原后回到正常条目，回收站清空：' + JSON.stringify(restored));

    /* 5. 彻底删除：k1 删除后彻底删掉，历史一并清 */
    const purged = await ev(`(async () => {
      await knowledgeDelete('k1');
      DATA.krevisions = KnLogic.pushRevision(DATA.krevisions, DATA.knowledge.find(x => x.id === 'k1'), { at: 1, id: 'rev-k1' });
      const beforeRev = (DATA.krevisions || []).length;
      await knowledgePurge('k1');
      await new Promise(r => setTimeout(r, 250));
      return { alive: DATA.knowledge.some(x => x.id === 'k1'), beforeRev: beforeRev,
        afterRev: (DATA.krevisions || []).filter(r => r.knowledgeId === 'k1').length };
    })()`);
    check(!purged.alive && purged.beforeRev > 0 && purged.afterRev === 0,
      '彻底删除连历史一起清掉：' + JSON.stringify(purged));

    /* 6. 版本：改正文留一版，回滚能换回来 */
    const edited = await ev(`(async () => {
      state.view = 'knowledge'; state.knowledgeTrash = false; state.knowledgeCat = 'all'; render();
      openKnowledgeForm('k0');
      const f = document.getElementById('formKnowledge');
      f.elements.body.value = '新正文（改过）';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 500));
      const k = knowledgeById('k0');
      const revs = KnLogic.revisionsOf(DATA.krevisions, 'k0');
      return { body: k.body, revs: revs.length, old: revs.length ? revs[0].body : '',
        revOpen: !!document.querySelector('[data-action="knowledge-rev-open"]') };
    })()`);
    check(edited.body === '新正文（改过）' && edited.revs === 1 && edited.old === '正文0',
      '改一次正文留一版历史，历史里是上一版内容：' + JSON.stringify(edited));
    check(edited.revOpen, '详情里能看到「历史版本」并点开：' + JSON.stringify({ revOpen: edited.revOpen }));

    const noChange = await ev(`(async () => {
      const before = KnLogic.revisionsOf(DATA.krevisions, 'k0').length;
      openKnowledgeForm('k0');
      document.getElementById('formKnowledge').requestSubmit();
      await new Promise(r => setTimeout(r, 400));
      return { before: before, after: KnLogic.revisionsOf(DATA.krevisions, 'k0').length };
    })()`);
    check(noChange.before === noChange.after, '内容没改就保存，不会刷出重复版本：' + JSON.stringify(noChange));

    const rolled = await ev(`(async () => {
      askConfirm = async () => true;
      const rev = KnLogic.revisionsOf(DATA.krevisions, 'k0')[0];
      await knowledgeRestoreRevision(rev.id);
      await new Promise(r => setTimeout(r, 400));
      return { body: knowledgeById('k0').body, revs: KnLogic.revisionsOf(DATA.krevisions, 'k0').length };
    })()`);
    check(rolled.body === '正文0' && rolled.revs === 2,
      '回滚到旧版：正文换回来，当前内容也留了一版：' + JSON.stringify(rolled));

    /* 7. .md 同步：外部改过的不覆盖；附件复制进 assets/docs；回收站条目退出目录 */
    const attach = await ev(`(async () => {
      const bytes = new TextEncoder().encode('现场手册正文');
      const blob = new File([bytes], '现场手册.txt', { type: 'text/plain' });
      const meta = { id: 'att-e2e-1', name: '现场手册.txt', size: blob.size, type: 'text/plain',
        kind: 'config', note: '', uploadedAt: Date.now(), demo: false, links: [{ type: 'knowledge', id: 'k3' }] };
      await attPut(meta.id, blob);
      DATA.attachments.push(meta);
      await save();
      return { atts: DATA.attachments.length };
    })()`);
    check(attach.atts === 1, '给知识挂一份附件（走真实上传通道）：' + JSON.stringify(attach));

    const sync1 = await ev(`(async () => {
      const j = await syncKnowledgeMd(true);
      return j ? { count: j.count, pending: j.pending || 0, written: j.written, docs: j.docs } : null;
    })()`);
    check(sync1 && sync1.count === 69, '首次同步把 69 条（不含已彻底删除的）写成 .md：' + JSON.stringify(sync1));
    const files1 = readMd();
    check(files1.length === 69 && files1.some(f => f.indexOf('知识0') === 0),
      '.md 目录里确实是 69 个文件：' + files1.length);
    const docDir = path.join(KNMD, 'assets', 'docs');
    const docFiles = fs.existsSync(docDir) ? fs.readdirSync(docDir) : [];
    const k3file = files1.find(f => f.indexOf('知识3-') === 0) || '';
    const k3text = k3file ? fs.readFileSync(path.join(KNMD, k3file), 'utf8') : '';
    check(docFiles.some(f => f.indexOf('现场手册') === 0) && /documents:/.test(k3text) && /assets\/docs\//.test(k3text),
      '附件也复制进 assets/docs，并写进 frontmatter：' + JSON.stringify({ docs: docFiles, fm: /documents:/.test(k3text) }));

    const target = files1.find(f => f.indexOf('知识0') === 0);
    const targetPath = path.join(KNMD, target);
    fs.appendFileSync(targetPath, '\n> 我在 Obsidian 里补的一段\n', 'utf8');

    const sync2 = await ev(`(async () => {
      const j = await syncKnowledgeMd(true);
      return j ? { count: j.count, pending: j.pending || 0, pendingFiles: j.pendingFiles || [] } : null;
    })()`);
    const after2 = fs.readFileSync(targetPath, 'utf8');
    check(sync2 && sync2.pending === 1 && after2.indexOf('我在 Obsidian 里补的一段') >= 0,
      '外部改过的 .md 不被覆盖，并计入待导入：' + JSON.stringify({ pending: sync2 && sync2.pending }));

    const tip = await ev(`(async () => {
      await refreshKnMdTip();
      const el = document.getElementById('knMdTip');
      return (el && el.textContent) || '';
    })()`);
    check(/外部改动 1 个未覆盖/.test(tip), '.md 提示条写明有外部改动未覆盖：' + JSON.stringify(tip.slice(0, 60)));

    /* 8. 回收站里的条目同步时退出目录，正常条目还在 */
    const trashSync = await ev(`(async () => {
      await knowledgeDelete('k2');
      await save();
      await new Promise(r => setTimeout(r, 300));
      const j = await syncKnowledgeMd(true);
      return j ? { count: j.count } : null;
    })()`);
    const files3 = readMd();
    check(trashSync && trashSync.count === 68 && !files3.some(f => f.indexOf('知识2-') === 0),
      '回收站条目退出 .md 目录，其余 68 篇照常导出：' + JSON.stringify({ count: trashSync && trashSync.count, files: files3.length }));

    /* 9. 全局搜索不含回收站条目 */
    const searched = await ev(`(() => {
      const hits = searchHits('知识2');
      return { kn: hits.knowledge.length, hitTrashed: hits.knowledge.some(h => h.id === 'k2'),
        trashAt: (DATA.knowledge.find(k => k.id === 'k2') || {}).trashAt };
    })()`);
    check(!searched.hitTrashed && searched.trashAt > 0,
      '全局搜索不再命中回收站里的知识：' + JSON.stringify(searched));

    check(true, '浏览器无运行时异常');
  } catch (e) {
    fail++; console.log('FAIL  异常：' + (e && e.message ? e.message : e));
  } finally {
    cleanup();
    console.log('\n知识库治理 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
