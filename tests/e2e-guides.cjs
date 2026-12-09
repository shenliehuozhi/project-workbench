/* 项目开工须知 · 端到端回归
 *
 * 须知和备忘是两回事：备忘会被转成安排 / 问题或归档，须知只要项目还在就一直有效。
 * 这个用例走完整条链：
 *   ① 项目表单加须知条目，链接指向已有知识 / 常用资源（存 id）
 *   ② 项目详情第一屏出「开工前先看」，点小签能打开对应知识 / 资源
 *   ③ 新建安排选完项目出折叠提醒，换项目跟着换，切请假就收起
 *   ④ 没填须知的老项目给就地添加入口；详情页直接增改删、排期提醒同步
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8963, CDP = 8964;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-guides-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1440,1000', '--remote-debugging-port=' + CDP,
      '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?' + encodeURIComponent(base), { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map(); const errs = [];
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errs.push((d.exception && d.exception.description) || d.text || 'unknown');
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 准备一条知识、一条常用资源：须知要能链到它们 */
    const seeded = await ev(`(() => {
      DATA.knowledge.push({ id: 'kguide1', projectId: DATA.projects[0].id, title: '割接操作手册',
        category: 'manual', body: '## 步骤\\n1. 备份\\n2. 割接', updatedAt: Date.now() });
      DATA.resources.push({ id: 'rguide1', kind: 'link', title: '客户堡垒机入口',
        url: 'https://example.com/bastion', updatedAt: Date.now() });
      save();
      return { kn: DATA.knowledge.length, rs: DATA.resources.length, pid: DATA.projects[0].id };
    })()`);
    check(seeded.kn >= 1 && seeded.rs >= 1, '先备好知识条目与常用资源：' + JSON.stringify(seeded));

    /* 1. 项目表单：加三条须知，分别链知识 / 资源 / 本地路径 */
    const form = await ev(`(async () => {
      openProjectModal(${JSON.stringify(seeded.pid)});
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formProject');
      const box = f.querySelector('[data-guide-list]');
      const before = box.querySelectorAll('[data-guide-row]').length;
      const add = () => { f.querySelector('[data-action="guide-add"]').click(); };
      add(); add(); add();
      await new Promise(r => setTimeout(r, 120));
      const rows = box.querySelectorAll('[data-guide-row]');
      const fill = (row, kind, text, type, target) => {
        row.querySelector('[data-guide-kind]').value = kind;
        row.querySelector('[data-guide-text]').value = text;
        const sel = row.querySelector('[data-guide-link-type]');
        sel.value = type; sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (type === 'knowledge') row.querySelector('[data-guide-kn]').value = target;
        if (type === 'resource') row.querySelector('[data-guide-rs]').value = target;
        if (type === 'url' || type === 'path') row.querySelector('[data-guide-link-value]').value = target;
      };
      fill(rows[0], 'must', '割接前先备份配置，放 02-割接 目录', 'knowledge', 'kguide1');
      fill(rows[1], 'how', '先跳堡垒机，再用 netops 账号；直连不通', 'resource', 'rguide1');
      fill(rows[2], 'deliver', '割接当天出报告，客户签字后传交付物', 'path', 'D:\\交付\\割接报告.docx');
      const hiddenOk = rows[0].querySelector('[data-guide-rs]').hidden &&
        rows[1].querySelector('[data-guide-kn]').hidden &&
        rows[2].querySelector('[data-guide-link-value]').hidden === false;
      /* 同一条须知再挂一个链接：点按钮真能加行，多余那行也能单独删掉 */
      const row0 = rows[0];
      row0.querySelector('[data-action="guide-link-add"]').click();
      await new Promise(r => setTimeout(r, 150));
      const l2 = row0.querySelectorAll('[data-guide-link]')[1];
      const lt2 = l2.querySelector('[data-guide-link-type]');
      lt2.value = 'path'; lt2.dispatchEvent(new Event('change', { bubbles: true }));
      l2.querySelector('[data-guide-link-value]').value = 'D:/割接/config-backup';
      row0.querySelector('[data-action="guide-link-add"]').click();
      await new Promise(r => setTimeout(r, 120));
      const beforeDel = row0.querySelectorAll('[data-guide-link]').length;
      row0.querySelectorAll('[data-action="guide-link-remove"]')[2].click();
      await new Promise(r => setTimeout(r, 120));
      const afterDel = row0.querySelectorAll('[data-guide-link]').length;
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 450));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)});
      return { before, rows: rows.length, hiddenOk, beforeDel, afterDel, guides: p && p.guides };
    })()`);
    check(form.before === 0 && form.rows === 3, '项目表单能从零添加须知行：' + JSON.stringify([form.before, form.rows]));
    check(form.beforeDel === 3 && form.afterDel === 2, '「再加一个链接」能加行，多余那行也能单独删掉');
    check(form.hiddenOk, '切链接类型就切对应目标控件，不会出现两套输入框');
    check(Array.isArray(form.guides) && form.guides.length === 3, '三条须知都存进项目档案');
    check(form.guides && form.guides[0].links.length === 2 && form.guides[0].links[1].type === 'path',
      '同一条须知能存两个链接：' + JSON.stringify((form.guides[0] || {}).links));
    check(form.guides && form.guides[0].link.type === 'knowledge' && form.guides[0].link.id === 'kguide1',
      '链知识存的是 id，不是标题快照');
    check(form.guides && form.guides[1].link.type === 'resource' && form.guides[1].link.id === 'rguide1',
      '链常用资源存的也是 id');
    check(form.guides && form.guides[2].link.type === 'path' && /交付/.test(form.guides[2].link.value),
      '本地路径单独存，不塞进链接字段');

    /* 重开项目表单：多链接要原样带出来，每行都能单独删 */
    const reopened = await ev(`(async () => {
      openProjectModal(${JSON.stringify(seeded.pid)});
      await new Promise(r => setTimeout(r, 300));
      const f = document.getElementById('formProject');
      const row0 = f.querySelectorAll('[data-guide-row]')[0];
      const ls = Array.prototype.slice.call(row0.querySelectorAll('[data-guide-link]'));
      const out = { n: ls.length, t1: ls[0].querySelector('[data-guide-link-type]').value,
        v2: ls[1].querySelector('[data-guide-link-value]').value,
        dels: ls.map(l => !l.querySelector('[data-action="guide-link-remove"]').hidden) };
      closeModal();
      await new Promise(r => setTimeout(r, 150));
      return out;
    })()`);
    check(reopened.n === 2 && reopened.t1 === 'knowledge' && /config-backup/.test(reopened.v2) &&
      reopened.dels.every(Boolean), '重开表单：两个链接都带出来，各自都能删：' + JSON.stringify(reopened));

    /* 2. 详情页：置顶卡片 + 可点的小签 */
    const detail = await ev(`(async () => {
      state.view = 'projects'; state.selectedProjectId = ${JSON.stringify(seeded.pid)};
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 300));
      const card = document.getElementById('projectGuideCard');
      const rows = card ? Array.from(card.querySelectorAll('.guide-row')) : [];
      const chips = card ? Array.from(card.querySelectorAll('.ent-chip')).map(x => x.textContent.trim()) : [];
      const paths = card ? Array.from(card.querySelectorAll('.guide-path')).map(x => x.textContent.trim()) : [];
      const multi = card ? Array.from(card.querySelectorAll('.guide-links')).filter(x => x.children.length > 1).length : 0;
      const row0Both = rows[0] ? (!!rows[0].querySelector('.ent-chip') && !!rows[0].querySelector('.guide-path')) : false;
      const head = document.querySelector('.project-layout-single > div');
      return { has: !!card, n: rows.length, kinds: rows.map(r => r.querySelector('.guide-kind').textContent),
        chips, paths, multi, row0Both, first: head ? head.firstElementChild.className : '',
        cardIdx: head ? Array.from(head.children).findIndex(x => x.id === 'projectGuideCard') : -1 };
    })()`);
    check(detail.has && detail.n === 3, '项目详情出现「开工前先看」卡片，三条都在');
    check(detail.kinds.join(',') === '必读,操作,交付', '三类分色显示：' + detail.kinds.join('/'));
    check(detail.chips.length === 2 && /割接操作手册/.test(detail.chips[0]) && /堡垒机/.test(detail.chips[1]),
      '知识 / 资源各出一枚可点小签：' + detail.chips.join(' | '));
    check(detail.multi === 2 && detail.row0Both && /config-backup/.test(detail.paths.join(' ')),
      '同一条须知的知识小签和路径并排显示：' + JSON.stringify({ multi: detail.multi, paths: detail.paths, both: detail.row0Both }));
    check(detail.cardIdx >= 0 && detail.cardIdx <= 2, '卡片就在标题区下面第一屏（位置 ' + detail.cardIdx + '）');

    const openKn = await ev(`(async () => {
      document.querySelector('#projectGuideCard .ent-chip').click();
      await new Promise(r => setTimeout(r, 300));
      const t = document.querySelector('.modal-title');
      return { title: t ? t.textContent : '' };
    })()`);
    check(/割接操作手册/.test(openKn.title), '点知识小签直接打开那条知识：' + openKn.title);
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 200)); return 1; })()`);

    /* 3. 排期弹窗：默认折叠、展开、换项目跟着换、切请假收起 */
    const tip = await ev(`(async () => {
      openPlanModal('', '2026-11-24', ${JSON.stringify(seeded.pid)});
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-plan-guide-tip]');
      const head = box && box.querySelector('.pgt-head');
      const body = box && box.querySelector('.pgt-body');
      return { shown: box && !box.hidden, head: head ? head.textContent : '',
        bodyHidden: body ? body.hidden : null, rows: body ? body.querySelectorAll('.guide-row').length : 0 };
    })()`);
    check(tip.shown, '新建安排选完项目，出须知提醒');
    check(/3 条开工须知/.test(tip.head) && /1 条必读/.test(tip.head), '提醒里报条数与必读数：' + tip.head.trim());
    check(tip.bodyHidden === true, '默认折叠，不挡着人填表');
    await ev(`(async () => {
      document.querySelector('#formPlan [data-plan-guide-tip] [data-action="guide-tip-toggle"]').click();
      await new Promise(r => setTimeout(r, 150));
      return 1;
    })()`);
    const opened = await ev(`(() => {
      const b = document.querySelector('#formPlan .pgt-body');
      const more = document.querySelector('#formPlan .pgt-more');
      return { hidden: b.hidden, n: b.querySelectorAll('.guide-row').length, more: more.textContent };
    })()`);
    check(opened.hidden === false && opened.n === 3 && /收起/.test(opened.more), '点开能看到三条，按钮变「收起」');

    const switched = await ev(`(async () => {
      const other = DATA.projects.find(x => x.id !== ${JSON.stringify(seeded.pid)});
      const box = document.querySelector('#formPlan [data-proj-picker]');
      pickProject(box, other.id);
      await new Promise(r => setTimeout(r, 200));
      const tip = document.querySelector('#formPlan [data-plan-guide-tip]');
      return { other: other.id, hidden: tip.hidden };
    })()`);
    check(switched.hidden === true, '换到没有须知的项目，提醒自动收起');
    await ev(`(async () => {
      const box = document.querySelector('#formPlan [data-proj-picker]');
      pickProject(box, ${JSON.stringify(seeded.pid)});
      await new Promise(r => setTimeout(r, 150));
      const rb = document.querySelector('#formPlan input[name="planKind"][value="leave"]');
      rb.checked = true; rb.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return 1;
    })()`);
    check(await ev(`document.querySelector('#formPlan [data-plan-guide-tip]').hidden`), '切到请假，须知提醒收起（请假不挂项目）');

    /* 4. 没须知的项目也给出入口卡，不用先去编辑整个项目 */
    await ev(`(async () => { closeModal(); await new Promise(r => setTimeout(r, 150)); return 1; })()`);
    const plain = await ev(`(async () => {
      const other = DATA.projects.find(x => x.id !== ${JSON.stringify(seeded.pid)});
      state.view = 'projects'; state.selectedProjectId = other.id; state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 250));
      const card = document.getElementById('projectGuideCard');
      return { has: !!card, txt: card ? card.textContent : '',
        action: !!(card && card.querySelector('[data-action="guide-quick-open"]')) };
    })()`);
    check(plain.has && plain.action && /添加第一条须知/.test(plain.txt),
      '空项目给就地添加入口，不用打开编辑弹窗：' + plain.txt.slice(0, 60));

    /* 5. 详情页直接增 / 改 / 删，不必进编辑弹窗 */
    const quick = await ev(`(async () => {
      state.view = 'projects'; state.selectedProjectId = ${JSON.stringify(seeded.pid)};
      state.projectView = 'detail'; render();
      await new Promise(r => setTimeout(r, 250));
      const card = document.getElementById('projectGuideCard');
      const add = card.querySelector('.guide-card-add');
      add.click();
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formGuideQuick');
      return { opened: !!f, title: f ? document.querySelector('.modal-title').textContent : '',
        rows: f ? f.querySelectorAll('[data-guide-row]').length : 0 };
    })()`);
    check(quick.opened && quick.rows === 1 && /添加开工须知/.test(quick.title),
      '详情页点「添加须知」直接开单条弹窗：' + JSON.stringify(quick));

    const added = await ev(`(async () => {
      const f = document.getElementById('formGuideQuick');
      f.querySelector('[data-guide-kind]').value = 'how';
      f.querySelector('[data-guide-text]').value = '上线前先跑健康检查脚本';
      const lt = f.querySelector('[data-guide-link-type]');
      lt.value = 'url'; lt.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      f.querySelector('[data-guide-link-value]').value = 'https://example.com/health';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 350));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)});
      const card = document.getElementById('projectGuideCard');
      return { count: p.guides.length, last: p.guides[p.guides.length - 1],
        cardText: card ? card.textContent : '', closed: !document.getElementById('formGuideQuick'),
        link: !!(card && card.querySelector('.guide-link')) };
    })()`);
    check(added.count === 4 && added.closed && added.last.kind === 'how' && /健康检查脚本/.test(added.cardText),
      '填写后直接落到项目并刷新详情页，不必保存整个项目表单：' + JSON.stringify({ n: added.count, last: added.last }));
    check(added.last.link.type === 'url' && added.last.link.value === 'https://example.com/health' && added.link,
      '就地添加的外链也能点开：' + JSON.stringify(added.last.link));

    const edited = await ev(`(async () => {
      const card = document.getElementById('projectGuideCard');
      const lines = card.querySelectorAll('.guide-card-line');
      lines[lines.length - 1].querySelector('[data-action="guide-quick-open"]').click();
      await new Promise(r => setTimeout(r, 220));
      const f = document.getElementById('formGuideQuick');
      const prefill = f.querySelector('[data-guide-text]').value;
      f.querySelector('[data-guide-text]').value = '上线前跑健康检查，结果发群里';
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 320));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)});
      return { prefill, last: p.guides[p.guides.length - 1].text,
        cardText: document.getElementById('projectGuideCard').textContent };
    })()`);
    check(/健康检查脚本/.test(edited.prefill) && /发群里/.test(edited.last) && /发群里/.test(edited.cardText),
      '行内编辑带出原文，保存后立即刷新卡片：' + JSON.stringify(edited));

    const removed = await ev(`(async () => {
      const card = document.getElementById('projectGuideCard');
      const lines = card.querySelectorAll('.guide-card-line');
      lines[lines.length - 1].querySelector('[data-action="guide-quick-remove"]').click();
      await new Promise(r => setTimeout(r, 280));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)});
      return { count: p.guides.length,
        cardText: document.getElementById('projectGuideCard').textContent };
    })()`);
    check(removed.count === 3 && !/健康检查/.test(removed.cardText),
      '行内删除即时生效：' + JSON.stringify(removed));

    const syncedTip = await ev(`(async () => {
      openPlanModal('', '2026-11-24', ${JSON.stringify(seeded.pid)});
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formPlan');
      const box = f.querySelector('[data-plan-guide-tip]');
      const head = box ? box.querySelector('.pgt-head').textContent : '';
      closeModal();
      await new Promise(r => setTimeout(r, 150));
      return head;
    })()`);
    check(/3 条开工须知/.test(syncedTip), '就地增改删除后排期提醒同步：' + syncedTip.trim());

    /* 5. 内容留空：只挂链接也算一条 —— 用户不想写那句话时不该被拦住 */
    const linkOnly = await ev(`(async () => {
      const card = document.getElementById('projectGuideCard');
      const before = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)}).guides.length;
      card.querySelector('.guide-card-add').click();
      await new Promise(r => setTimeout(r, 220));
      const f = document.getElementById('formGuideQuick');
      const sel = f.querySelector('[data-guide-link-type]');
      sel.value = 'knowledge'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      f.querySelector('[data-guide-kn]').value = 'kguide1';
      f.querySelector('[data-guide-text]').value = '';          // 故意留空
      f.requestSubmit();
      await new Promise(r => setTimeout(r, 320));
      const p = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)});
      const last = p.guides[p.guides.length - 1];
      const card2 = document.getElementById('projectGuideCard');
      const lines = card2.querySelectorAll('.guide-card-line');
      const row = lines[lines.length - 1];
      return { before, count: p.guides.length, text: last.text, link: last.link,
        closed: !document.getElementById('modalLayer') || document.getElementById('modalLayer').hidden,
        rowText: row.textContent.trim(), hasTextSpan: !!row.querySelector('.guide-text'),
        chip: (row.querySelector('.ent-chip') || {}).textContent || '' };
    })()`);
    check(linkOnly.count === linkOnly.before + 1 && linkOnly.closed,
      '内容留空、只选知识条目也能存下：' + JSON.stringify({ before: linkOnly.before, after: linkOnly.count }));
    check(linkOnly.text === '' && linkOnly.link.type === 'knowledge' && linkOnly.link.id === 'kguide1',
      '存的是空内容 + 链接 id，没有被当成空行丢掉');
    check(!linkOnly.hasTextSpan && /割接操作手册/.test(linkOnly.chip),
      '卡片上只出一个知识小签，不留空的文字位：' + linkOnly.rowText);

    const stillGuarded = await ev(`(async () => {
      const before = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)}).guides.length;
      document.getElementById('projectGuideCard').querySelector('.guide-card-add').click();
      await new Promise(r => setTimeout(r, 220));
      const f = document.getElementById('formGuideQuick');
      f.requestSubmit();                       // 内容空 + 没选链接
      await new Promise(r => setTimeout(r, 250));
      const after = DATA.projects.find(x => x.id === ${JSON.stringify(seeded.pid)}).guides.length;
      const toastText = (document.querySelector('#toast, .toast') || {}).textContent || '';
      const stillOpen = !document.getElementById('modalLayer').hidden;
      closeModal();
      return { before, after, toastText, stillOpen };
    })()`);
    check(stillGuarded.after === stillGuarded.before && stillGuarded.stillOpen,
      '内容与链接都没有时仍然拦住，不产生空条目');
    check(/至少要有一样/.test(stillGuarded.toastText),
      '拦截提示说清「内容或链接至少一样」：' + stillGuarded.toastText.trim());

    const norm = await ev(`(() => {
      const keep = normalizeGuides([{ kind: 'must', text: '', link: { type: 'knowledge', id: 'kguide1' } }]);
      const drop = normalizeGuides([{ kind: 'must', text: '', link: { type: 'none' } }]);
      const stale = normalizeGuides([{ kind: 'must', text: '', link: { type: 'knowledge', id: '' } }]);
      const two = normalizeGuides([{ kind: 'must', text: 'x', links: [
        { type: 'url', value: 'https://a.example.com/x' }, { type: 'path', value: 'D:\\\\a' }] }]);
      const dup = normalizeGuides([{ kind: 'must', links: [
        { type: 'path', value: 'D:\\\\a' }, { type: 'path', value: 'D:\\\\a' }] }]);
      const legacy = normalizeGuides([{ kind: 'must', text: 'x', link: { type: 'url', value: 'https://old.example.com' } }]);
      return { keep: keep.length, drop: drop.length, stale: stale.length,
        two: two[0].links.length, dup: dup[0].links.length,
        mirror: two[0].link.type, legacy: legacy[0].links.length };
    })()`);
    check(norm.keep === 1 && norm.drop === 0 && norm.stale === 0,
      '规范化：只有链接的留下，什么都没有 / 链接没选到的丢掉：' + JSON.stringify(norm));
    check(norm.two === 2 && norm.mirror === 'url' && norm.dup === 1 && norm.legacy === 1,
      '多链接：两个都留下、重复的去掉、老的单 link 数据迁成数组：' + JSON.stringify(norm));

    check(errs.length === 0, '页面无未捕获异常' + (errs.length ? '：' + errs[0].slice(0, 160) : ''));
    console.log('\n项目开工须知 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
