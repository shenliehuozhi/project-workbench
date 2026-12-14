/* 全局搜索弹窗 + 项目时间线回归
 * 背景：searchHits / projectTimeline 从 app.js 抽到 searchlogic.js / timelinelogic.js，
 * 本脚本验证浏览器端模块挂载、搜索分桶渲染与时间线聚合渲染。
 * 用临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8804, CDP = 9338;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-searchmodal-'));
const DATA = path.join(TMP, 'data');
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
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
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

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    /* boot 卡住时要能说清卡在哪：先把页面状态打出来，再报超时（脚本没加载完 /
       数据库没连上都长一个样，只有这一步能把它们分开） */
    try {
      await waitFor(async () => {
        try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
        catch (e) { return false; }
      }, '页面 boot 完成', 60000);
    } catch (error) {
      const snap = await ev(`(() => ({
        readyState: document.readyState,
        boot: (document.body && document.body.dataset.boot) || '(空)',
        dbMode: (document.body && document.body.dataset.db) || '(空)',
        storageHint: (document.getElementById('storageHint') || {}).textContent || '(无)',
        scriptTags: document.scripts.length,
        lastLoaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop()).slice(-4)
      }))()`).catch(() => ({ snapshotError: true }));
      throw new Error(error.message + '。页面状态：' + JSON.stringify(snap));
    }

    /* 隔离数据：跨项目 / 人员 / 安排 / 问题 / 支持单 / 设备 / 交付物 / 知识 / 动态 */
    const seeded = await ev(`(() => {
      const at = Date.now();
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '防火墙割接', code: 'FW-01', status: 'active', manager: '陈磊',
          managerId: 'pe1', startDate: '2026-11-01', dueDate: '2026-11-30', note: '' }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' },
          { id: 'pe2', name: '刘洋', department: '安全交付部', role: '实施工程师' },
          { id: 'pe3', name: '孙浩', department: '安全交付部', role: '运维工程师' }],
        plans: [{ id: 'pl1', projectId: 'p1', date: '2026-11-10', period: 'morning', title: '割接前检查',
          status: 'done', staff: '刘洋', completedAt: at - 60000 }],
        logs: [
          { id: 'l1', projectId: 'p1', date: '2026-11-09', kind: 'issue', title: '策略未生效',
            detail: 'NAT 不通', status: 'resolved', owner: '孙浩', updates: [] },
          /* 外部支持单已并入问题：带 ticket 的 log，不再有独立 tickets 表 */
          { id: 't1', projectId: 'p1', date: '2026-11-09', kind: 'issue', title: '板卡告警',
            detail: '', status: 'open', owner: '', updates: [],
            ticket: { no: 'CASE-H3C-001', vendor: 'H3C', contact: '李工', chatName: '', type: 'fault',
              openedAt: at - 5000, closedAt: 0, contacts: [], fromTicket: '' } }
        ],
        tickets: [],
        assets: [{ id: 'a1', projectId: 'p1', sn: 'XH-1', model: 'F5000',
          stageLog: [{ date: '2026-11-05', from: 'toMount', to: 'installing' }],
          licenses: [{ name: 'lic-1.lic', uploadedAt: at - 4000 }] }],
        attachments: [{ id: 'at1', name: '拓扑图.pdf', size: 1024, type: 'application/pdf',
          uploadedAt: at - 3000, links: [{ type: 'project', id: 'p1' }] }],
        knowledge: [{ id: 'k1', title: '防火墙 NAT 排障', category: 'case', summary: '', body: '',
          tags: ['NAT'], projectId: 'p1', createdAt: at - 2000, updatedAt: at - 2000 }],
        events: [{ at: at - 1000, kind: 'plan', text: '项目已创建', subjectType: 'project', subjectId: 'p1', links: [] }],
        accounts: [], batches: [], slots: [], copies: [], templates: [], templatesSeeded: true
      }));
      render();
      return { ticketKept: DATA.logs.filter(l => !!l.ticket).length === 1, planDone: DATA.plans[0].status === 'done' };
    })()`);
    check(seeded.ticketKept && seeded.planDone, '隔离数据注入（外部单作为问题保留、安排完成）');

    const mods = await ev(`({ s: typeof window.SearchLogic === 'object', t: typeof window.TimelineLogic === 'object' })`);
    check(mods.s, 'SearchLogic 模块随页面挂载');
    check(mods.t, 'TimelineLogic 模块随页面挂载');

    /* 1. 全局搜索弹窗：关键词命中分桶（输入有 90ms 防抖，等一拍再读） */
    const sr = await ev(`(async () => {
      localStorage.removeItem('pwb_search_recent_v1');
      openSearchModal();
      const input = document.getElementById('globalSearchInput');
      if (!input) return { opened: false };
      input.value = '割接';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      const box = document.getElementById('searchResults');
      const text = box.textContent;
      return { opened: true, project: /项目档案（1）/.test(text), plan: /工作安排/.test(text) && /割接前检查/.test(text),
        hl: box.querySelectorAll('mark.sr-hit').length,
        noRememberBtn: !document.querySelector('[data-action="search-remember"]') &&
          !/记住这个词/.test(document.querySelector('.modal-foot, .modal-footer, #modal') ? document.querySelector('#modal').textContent : '') };
    })()`);
    check(sr.opened, '全局搜索弹窗打开');
    check(sr.noRememberBtn, '底部不再有「记住这个词」按钮，靠回车 / 点结果自动保存');
    check(sr.project, '关键词「割接」命中项目分组');
    check(sr.plan, '关键词「割接」命中工作安排分组');
    check(sr.hl >= 2, '命中关键词高亮（mark.sr-hit 共 ' + sr.hl + ' 处）');

    /* 2. 支持单按工单号 / 厂商命中 */
    const s2 = await ev(`(async () => {
      const input = document.getElementById('globalSearchInput');
      input.value = 'h3c';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      const text = document.getElementById('searchResults').textContent;
      return { group: /外部支持单（1）/.test(text), no: /CASE-H3C-001/.test(text), vendor: /H3C/.test(text) };
    })()`);
    check(s2.group && s2.no && s2.vendor, '支持单按厂商与工单号命中');

    /* 3. 回车记入最近搜索；空关键词显示 chip，点 chip 回填并重新高亮 */
    const s3 = await ev(`(async () => {
      const input = document.getElementById('globalSearchInput');
      input.value = '割接';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 120));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise(r => setTimeout(r, 60));
      const saved = searchRecentList();
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      const chip = document.querySelector('.sr-recent-chip');
      const chipText = chip ? chip.textContent : '';
      /* 标题要在点 chip 之前读：点完结果区就被命中列表替换了 */
      const hasRecentHead = /最近搜索/.test(document.getElementById('searchResults').textContent);
      let backfill = null;
      if (chip) {
        chip.click();
        await new Promise(r => setTimeout(r, 60));
        backfill = { val: input.value, marks: document.querySelectorAll('#searchResults mark.sr-hit').length };
      }
      return { saved, chipText, backfill, hasRecentHead };
    })()`);
    check(s3.saved.indexOf('割接') >= 0, '回车把关键词记入最近搜索');
    check(s3.chipText === '割接' && s3.hasRecentHead, '空输入时显示最近搜索 chip');
    check(s3.backfill && s3.backfill.val === '割接' && s3.backfill.marks >= 2, '点最近搜索 chip 回填并重新高亮');

    /* 4. 空关键词显示最近动态，无匹配显示空提示 */
    const s4 = await ev(`(async () => {
      const input = document.getElementById('globalSearchInput');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      const recent = document.getElementById('searchResults').textContent;
      input.value = '不存在的关键词xyz';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 160));
      const empty = document.getElementById('searchResults').textContent;
      return { recent: /最近的关联动态/.test(recent) && /项目已创建/.test(recent), empty: /没有匹配/.test(empty) };
    })()`);
    check(s4.recent, '空关键词显示最近的关联动态');
    check(s4.empty, '无匹配显示空提示');
    /* 清空最近搜索，避免影响后续用例 */
    await ev(`(function(){ localStorage.removeItem('pwb_search_recent_v1'); closeModal(); return true; })()`);

    /* 4.5 小事 / 常用资源进搜索；一组超过 6 条要能展开看完 */
    const sres = await ev(`(async () => {
      const now = Date.now();
      for (let i = 1; i <= 9; i++) {
        DATA.logs.push({ id: 'wk-sp-' + i, kind: 'work', status: 'resolved', date: todayKey(),
          title: '批量测试小事 ' + i, detail: '', projectId: '', planIds: [], updates: [], createdAt: now + i });
      }
      DATA.resources = DATA.resources || [];
      DATA.resources.push({ id: 'res-sp-1', title: '跳板机地址', kind: 'link',
        url: 'https://jump.example', group: '运维', note: '', body: '' });
      const h = searchHits('批量测试小事');
      const r = searchHits('跳板机');
      openSearchModal();
      const input = document.getElementById('globalSearchInput');
      input.value = '批量测试小事';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(x => setTimeout(x, 180));
      const box = document.getElementById('searchResults');
      const before = box.querySelectorAll('.sr-row').length;
      const more = box.querySelector('.sr-more');
      if (more) more.click();
      await new Promise(x => setTimeout(x, 80));
      const after = box.querySelectorAll('.sr-row').length;
      const group = /小事（9）/.test(box.textContent);
      closeModal();
      return { work: h.work.length, issue: h.issue.length, res: r.resource.length,
        before, after, hasMore: !!more, group };
    })()`);
    check(sres.work === 9 && sres.issue === 0 && sres.group, '小事在搜索里独立成组，不混进问题');
    check(sres.res === 1, '常用资源能被搜索命中');
    check(sres.hasMore && sres.before === 6 && sres.after === 9, '结果超过 6 条可展开看完（' + sres.before + ' → ' + sres.after + '）');

    /* 4.6 搜索结果逐条详情：资产 SN / HASH，账号用户名 / 密码（按掩码规则） */
    const sdet = await ev(`(async () => {
      const a = DATA.assets.find(x => x.id === 'a1');
      a.hash = 'ABC-DEF-123'; a.sn = 'XH-1'; a.model = 'F5000';
      DATA.accounts.push({ id: 'acc-detail', projectId: 'p1', assetId: 'a1', platform: 'WAF 控制台',
        accountType: '管理员', username: 'admin', credential: 'Pwd@2026', url: 'https://waf', role: '管理员',
        status: 'active', expireDate: '2027-01-01', note: '' });
      openSearchModal();
      const input = document.getElementById('globalSearchInput');
      input.value = 'ABC-DEF-123';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 180));
      let box = document.getElementById('searchResults');
      const kv = Array.from(box.querySelectorAll('.sr-kv')).map(x => x.textContent.trim());
      const detailRows = box.querySelectorAll('.sr-detail').length;
      /* 关联项目要带项目编号：名称同名时才分得清是哪一个 */
      const projKv = Array.from(box.querySelectorAll('.sr-kv')).find(x => /关联项目/.test(x.textContent));
      const projText = projKv ? projKv.textContent.trim() : '';
      const projCopy = projKv ? (projKv.querySelector('.sr-kv-copy') || { dataset: {} }).dataset.copy : '';
      /* 搜到设备要顺带看到这台设备上的账号与密码：不用再点进设备抽屉 */
      const accKv = Array.from(box.querySelectorAll('.sr-kv')).find(x => /^账号/.test(x.textContent));
      const accKvText = accKv ? accKv.textContent.trim() : '';
      const accKvCopy = accKv ? !!accKv.querySelector('[data-action="copy-account-cred"]') : false;
      const accCopyBtn = accKv ? accKv.querySelector('[data-action="copy-account-cred"]') : null;
      /* 逐字段复制按钮：拦下 copyText 记录剪贴板内容，再点 HASH 那一项 */
      const btnInfo = Array.from(box.querySelectorAll('.sr-kv .cp-btn')).map(b => ({ k: b.title, v: b.dataset.copy }));
      const origCopy = window.copyText;
      window.__searchCopied = '';
      window.copyText = t => { window.__searchCopied = t; };
      /* 设备上的账号行：点行尾复制要把「平台 / 账号 / 密码」整对抄走
         （必须在改搜索词之前点：换词会重绘结果，手里这个按钮就脱离文档了） */
      if (accCopyBtn) accCopyBtn.click();
      await new Promise(r => setTimeout(r, 120));
      const copiedAcc = window.__searchCopied;
      window.__searchCopied = '';
      const hashBtn = Array.from(box.querySelectorAll('.sr-kv .cp-btn')).find(b => b.dataset.copy === 'ABC-DEF-123');
      if (hashBtn) hashBtn.click();
      await new Promise(r => setTimeout(r, 80));
      const copiedHash = window.__searchCopied;
      window.__searchCopied = '';
      const snVal = Array.from(box.querySelectorAll('.sr-kv-copy')).find(x => x.dataset.copy === 'XH-1');
      if (snVal) snVal.click();
      await new Promise(r => setTimeout(r, 80));
      const copiedVal = window.__searchCopied;
      window.copyText = origCopy;
      input.value = 'WAF 控制台';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 180));
      box = document.getElementById('searchResults');
      const accText = box.textContent;
      const maskedBefore = /••••••••/.test(accText);
      const showBtn = box.querySelector('[data-action="toggle-credential"]');
      if (showBtn) showBtn.click();
      await new Promise(r => setTimeout(r, 140));
      const shownText = document.getElementById('searchResults').textContent;
      const userBtn = Array.from(box.querySelectorAll('.sr-kv .cp-btn')).some(b => b.dataset.copy === 'admin');
      const credKv = Array.from(box.querySelectorAll('.sr-kv')).find(x => /凭据/.test(x.textContent));
      /* 设备上的账号行：点行尾复制要把「平台 / 账号 / 密码」整对抄走
         （必须在改搜索词之前点：换词会重绘结果，手里这个按钮就脱离文档了） */
      closeModal();
      return { kv, detailRows, btnInfo, copiedHash, copiedVal, userBtn,
        credHasCopy: !!(credKv && (credKv.querySelector('.cp-btn') || credKv.querySelector('.sr-kv-copy'))),
        hasUser: /admin/.test(accText), hasPlatform: /WAF 控制台/.test(accText),
        maskedBefore, hasShow: !!showBtn, shown: /Pwd@2026/.test(shownText), projText, projCopy,
        accProj: /防火墙割接[ ]*·[ ]*FW-01/.test(accText), accSnip: accText.replace(/\s+/g, ' ').slice(0, 260),
        accKvText, accKvCopy, copiedAcc };
    })()`);
    check(sdet.detailRows >= 1 && sdet.kv.some(x => /序列号 SN\s*[:：]?\s*XH-1/.test(x)) &&
      sdet.kv.some(x => /硬件 HASH\s*[:：]?\s*ABC-DEF-123/.test(x)),
      '资产搜索结果逐条显示 SN 与 HASH：' + sdet.kv.join(' | ').slice(0, 120));
    check(sdet.btnInfo.filter(x => x.v).length >= 5 &&
      sdet.btnInfo.some(x => x.v === 'XH-1' && /SN/.test(x.k)) &&
      sdet.btnInfo.some(x => x.v === 'ABC-DEF-123' && /HASH/.test(x.k)),
      '搜索详情每一项都有独立复制按钮，数据项带原始值：' + JSON.stringify(sdet.btnInfo));
    check(sdet.copiedHash === 'ABC-DEF-123', '点 HASH 右侧按钮只复制该字段值：' + sdet.copiedHash);
    check(sdet.copiedVal === 'XH-1', '直接点字段值本身也只复制这一项：' + sdet.copiedVal);
    check(sdet.hasUser && sdet.hasPlatform && sdet.maskedBefore && sdet.hasShow && sdet.shown,
      '账号结果显示平台 / 账号，密码默认掩码、点显示后明文：' + JSON.stringify(sdet));
    check(sdet.userBtn && !sdet.credHasCopy, '账号用户名可独立复制，凭据不给复制入口');
    check(/防火墙割接\s*·\s*FW-01/.test(sdet.projText || '') && sdet.projCopy === '防火墙割接 · FW-01',
      '搜索结果里的关联项目带上项目编号（名称 · 编号）：' + sdet.projText + ' / ' + sdet.projCopy);
    check(sdet.accProj, '账号结果里的关联项目同样带编号：' + sdet.accSnip);
    check(/WAF 控制台/.test(sdet.accKvText || '') && /admin/.test(sdet.accKvText || '') &&
      /Pwd@2026/.test(sdet.accKvText || ''),
      '搜到设备时把设备上的账号与密码一起摆出来：' + sdet.accKvText);
    check(sdet.accKvCopy, '设备上的账号行带一键复制账号 / 密码');
    check(/admin/.test(sdet.copiedAcc || '') && /Pwd@2026/.test(sdet.copiedAcc || ''),
      '点它复制的是整对「账号 + 密码」：' + JSON.stringify(sdet.copiedAcc));

    /* 4. 项目页时间线聚合渲染 */
    const tl = await ev(`(() => {
      state.selectedProjectId = 'p1'; state.view = 'projects'; state.projectView = 'detail'; render();
      const text = (document.querySelector('.tl-list') || {}).textContent || '';
      /* 项目页预览按「最近 3 个有记录的日期」截断（见 TimelineLogic.previewByDays），
         11-05 的设备阶段会被挤出预览；聚合是否收录它，改从完整时间线判断。 */
      const fullText = projectTimeline('p1').map(x => x.title).join('');
      return {
        plan: /工作安排：割接前检查/.test(text),
        log: /登记问题：策略未生效/.test(text),
        ticket: /登记故障报修：板卡告警/.test(text),
        /* 注意：整段作为模板字符串传给 Runtime.evaluate，反斜杠转义会被吃掉，用 [^ ] 代替 */
        ticketNoFirst: /#[^ ]+ · 登记故障报修/.test(text),
        asset: /设备阶段：待上架 → 实施中/.test(fullText),
        attach: /上传交付物：拓扑图\.pdf/.test(text),
        knowledge: /沉淀知识：防火墙 NAT 排障/.test(text),
        eventInPreview: /关联变更/.test(text),
        eventInAggregate: projectTimeline('p1').some(x => x.kind === 'event')
      };
    })()`);
    check(tl.plan, '时间线渲染工作安排');
    check(tl.log, '时间线渲染问题登记');
    check(tl.ticket, '时间线渲染外部支持单登记');
    check(tl.ticketNoFirst, '外部支持单工单号前置显示');
    check(tl.asset, '时间线渲染设备阶段');
    check(tl.attach, '时间线渲染交付物上传');
    check(tl.knowledge, '时间线渲染知识沉淀');
    check(tl.eventInAggregate, '关联变更仍保留在聚合里（标签 / 筛选可用）');
    check(!tl.eventInPreview, '项目页默认「全部」不显示关联变更内容');

    /* 5. 时间线弹窗：默认「全部」不含变更，另有「全部（含关联变更）」与单独的「关联变更」 */
    const tm = await ev(`(() => {
      openProjectTimeline('p1');
      const modal = document.getElementById('modal');
      if (!modal) return { opened: false };
      const rowsOf = () => Array.from(modal.querySelectorAll('.tl-row'));
      const isEvent = r => !!r.querySelector('.tl-event');
      const clickChip = v => Array.from(modal.querySelectorAll('[data-action="timeline-filter"]'))
        .filter(b => b.dataset.value === v).forEach(b => b.click());
      const eventCount = projectTimeline('p1').filter(x => x.kind === 'event').length;
      const out = {
        opened: true,
        full: !!modal.querySelector('.tl-list-full'),
        rows: rowsOf().length,
        eventRows: rowsOf().filter(isEvent).length,
        eventCount,
        eventChip: !!Array.from(modal.querySelectorAll('[data-action="timeline-filter"]')).find(b => b.dataset.value === 'event'),
        fullChip: !!Array.from(modal.querySelectorAll('[data-action="timeline-filter"]')).find(b => b.dataset.value === 'allFull')
      };
      clickChip('allFull');
      out.fullRows = rowsOf().length;
      out.fullEventRows = rowsOf().filter(isEvent).length;
      clickChip('event');
      out.onlyEventRows = rowsOf().length;
      out.onlyEventAll = rowsOf().every(isEvent);
      clickChip('all');
      clickChip('ticket');
      out.afterFilter = rowsOf().length;
      return out;
    })()`);
    check(tm.opened && tm.full, '时间线弹窗打开且显示全部条目');
    check(tm.rows >= 7, '弹窗内条目不截断（' + tm.rows + ' 条）');
    check(tm.eventCount > 0 && tm.eventRows === 0, '默认「全部」不显示关联变更内容（聚合里仍有 ' + tm.eventCount + ' 条）');
    check(tm.eventChip && tm.fullChip, '「关联变更」和「全部（含关联变更）」筛选都在');
    check(tm.fullEventRows === tm.eventCount && tm.fullRows === tm.rows + tm.eventCount,
      '「全部（含关联变更）」能看到全部 ' + tm.fullRows + ' 条');
    check(tm.onlyEventRows === tm.eventCount && tm.onlyEventAll, '「关联变更」筛选只剩变更条目');
    check(tm.afterFilter === 1, '按「外部支持单」筛选只剩 1 条');
    await ev('closeModal();true');
  } catch (e) {
    fail++; console.log('FAIL  脚本异常：' + ((e && e.stack) || e));
  } finally {
    cleanup();
    console.log('\n全局搜索弹窗 + 项目时间线回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    if (fail) process.exitCode = 1;
  }
})();
