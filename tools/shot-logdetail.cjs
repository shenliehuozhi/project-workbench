/* 待办 / 备忘 / 问题 / 外部支持单详情的截图，开发自用。
   两栏骨架：左列内容（下一步 / 时间线 / 追加跟进入口），右栏属性与关联；另出「追加一次跟进」独立窗。
   用法：node tools/shot-logdetail.cjs [light|midnight] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'light';
const PORT = 8949, CDP = 9449;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-logdetail-'));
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
    try { if (ws) ws.close(); } catch (e) {}
    try { if (chrome) chrome.kill(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=1584,1000', '--remote-debugging-port=' + CDP,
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const shot = async name => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
      console.log('shot', name);
    };

    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    const seed = await ev(`(async () => {
      localStorage.clear();
      const now = Date.now(), day = 86400000;
      DATA = finalizeData(normalize({
        projects: [{ id: 'p1', name: '广发银行 · 互联网出口 WAF 替换', code: 'GF-2026-WAF', manager: '陈磊',
          status: 'active', startDate: todayKey(), dueDate: todayKey(), client: { company: '广发银行股份有限公司' } }],
        people: [{ id: 'pe1', name: '陈磊', department: '安全交付部', role: '项目经理' },
                 { id: 'pe2', name: '黄伟雄', department: '安全交付部', role: '实施工程师' }],
        plans: [{ id: 'pl1', date: todayKey(), period: 'afternoon', projectId: 'p1', staff: ['陈磊'], staffIds: ['pe1'],
          title: '核心交换机堆叠链路复位与业务验证', note: '', status: 'todo', hours: 4,
          caseNote: '', leftover: '', feedback: { at: null, status: '', note: '', cause: '', causeNote: '', supportIds: [] },
          issueIds: ['lg1'], ticketIds: [] }],
        logs: [
          { id: 'lg1', projectId: 'p1', date: todayKey(), kind: 'issue', title: '核心交换机堆叠分裂，业务每 20 分钟闪断一次',
            status: 'doing', ownerId: 'pe1', priority: 'urgent',
            detail: '## 现象\\n- 09:00 起业务侧每 20 分钟左右闪断 2-3 秒\\n- 两台核心的 **堆叠链路** 日志出现 MAD conflict\\n\\n## 已排除\\n- 出口 WAF 策略无变更（对比昨日配置快照）\\n- 上联主备切换记录为空',
            solution: '', nextAction: '等客户网络组确认能否在 22:00 后重启备机堆叠口', nextDue: todayKey(),
            subtasks: [{ id: 'st1', title: '抓取两台核心的堆叠日志', done: true },
                       { id: 'st2', title: '对比 MAD 检测配置差异', done: true },
                       { id: 'st3', title: '和客户约窗口做复位验证', done: false }],
            updates: [
              { at: now - 2 * day, status: 'doing', authorId: 'pe1', text: '## 第一轮\\n- 已取回两台设备的「display stack」与 MAD 日志\\n- 备机 MAD 检测口 **跨了聚合口**，怀疑配置不一致' },
              { at: now - day, status: 'doing', authorId: 'pe1', text: '## 第二轮\\n- 与客户确认：上周做过一次板卡扩容，扩容后没重启堆叠\\n- 建议约窗口做一次堆叠复位\\n\\n> 需要客户网络组在场', next: '约 22:00 后窗口', nextDue: todayKey() }
            ],
            planIds: ['pl1'], assetIds: [], reopenCount: 1,
            createdAt: now - 3 * day, updatedAt: now - day, resolvedAt: null },
          { id: 'lg2', projectId: 'p1', date: todayKey(), kind: 'todo', title: '把这次排障过程整理成知识条目',
            status: 'open', ownerId: 'pe1', priority: 'high', detail: '', solution: '', nextAction: '按「堆叠分裂排查」模板写一版',
            nextDue: toKey(addDays(fromKey(todayKey()), -2)), subtasks: [], updates: [], planIds: [], assetIds: [],
            reopenCount: 0, createdAt: now - day, updatedAt: now - day, resolvedAt: null },
          { id: 'lg3', projectId: '', date: todayKey(), kind: 'note', title: '客户提到明年 Q1 还有一批出口设备要换',
            status: 'open', ownerId: '', priority: 'normal', detail: '先记着，等这轮割接收尾再去问预算和型号。', solution: '',
            nextAction: '', nextDue: '', subtasks: [], updates: [], planIds: [], assetIds: [],
            reopenCount: 0, createdAt: now - day, updatedAt: now - day, resolvedAt: null }
        ],
        tickets: [{ id: 'tk1', no: 'NSF-20261205-0412', title: 'S5735 堆叠分裂反复重启，需要原厂确认 MAD 配置',
          type: 'fault', status: 'doing', projectId: 'p1', assetId: '', logId: 'lg1',
          vendor: '华为', chatName: '广发-华为原厂支持群', contacts: [{ name: '原厂 TAC 李工', phone: '400-822-9999' }],
          contact: '', detail: '堆叠分裂后 MAD 检测口跨聚合口，复位后仍复现；请原厂确认 MAD 双主检测的推荐配置。',
          resolution: '', openedAt: now - 2 * day, closedAt: 0,
          updates: [
            { at: now - 2 * day, status: 'doing', by: '我', text: '已提交 TAC 工单，附上两台设备的「display stack」与诊断日志。' },
            { at: now - day, status: 'doing', by: '我', text: '原厂回复：MAD 检测口必须接独立的物理口，不能跨聚合。\\n需要客户确认是否有空闲端口。' }
          ] }],
        knowledge: [{ id: 'kn1', projectId: 'p1', title: '堆叠分裂：MAD 检测口跨聚合导致双主', logId: 'lg1',
          category: 'case', date: todayKey(), body: '', createdAt: now - day, updatedAt: now - day }],
        assets: [], accounts: [], batches: [], slots: [], attachments: [], events: [],
        templates: [], templatesSeeded: true
      }));
      render();
      if (${JSON.stringify(THEME)} !== 'light' && typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true);
      return { logs: DATA.logs.length, tickets: DATA.tickets.length };
    })()`);
    console.log('种子 →', JSON.stringify(seed));

    const probe = async (fn) => ev(`(async () => {
      ${fn}
      await new Promise(r => setTimeout(r, 600));
      const m = document.getElementById('modal');
      const main = m && m.querySelector('.pf-main');
      const side = m && m.querySelector('.pf-side');
      const body = m && m.querySelector('.modal-body');
      return {
        title: (m.querySelector('.modal-title') || {}).textContent || '',
        max: m.classList.contains('modal-max'),
        mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
        sideW: side ? Math.round(side.getBoundingClientRect().width) : 0,
        overflowX: body ? body.scrollWidth > body.clientWidth + 1 : null,
        heads: Array.prototype.map.call(m.querySelectorAll('.pf-main .sub-head, .pf-side .sub-head'), h => h.textContent.trim().slice(0, 16)),
        geo: (function () {
          const pick = el => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return { cls: el.className || el.tagName, h: Math.round(r.height), sh: el.scrollHeight, flex: cs.flex, minH: cs.minHeight };
          };
          return {
            modal: (function () { const cs = getComputedStyle(m); return { h: Math.round(m.getBoundingClientRect().height), overflow: cs.overflow, display: cs.display }; })(),
            body: body ? pick(body) : null,
            cols: m.querySelector('.pf-cols') ? pick(m.querySelector('.pf-cols')) : null,
            main: main ? pick(main) : null,
            kids: main ? Array.prototype.map.call(main.children, pick) : [],
            /* 相邻子项有没有压到一起：flex 容器高度不够时子项会被压缩，文字就叠在一起了 */
            overlaps: main ? (function () {
              const ks = Array.prototype.slice.call(main.children);
              const bad = [];
              for (let i = 0; i < ks.length - 1; i++) {
                const a = ks[i].getBoundingClientRect(), b = ks[i + 1].getBoundingClientRect();
                if (a.bottom - b.top > 1) bad.push((ks[i].className || '') + ' ↕ ' + (ks[i + 1].className || '') + ' = ' + Math.round(a.bottom - b.top));
              }
              return bad;
            })() : []
          };
        })()
      };
    })()`);

    for (const [id, name] of [['lg1', 'issue'], ['lg2', 'todo'], ['lg3', 'memo']]) {
      const r = await probe(`closeModal(); await new Promise(r => setTimeout(r, 200)); openIssueModal('${id}');`);
      console.log(name + ' →', JSON.stringify(r));
      await sleep(250);
      await shot('logro-' + name + '-' + THEME);
    }
    /* 还原成普通尺寸（不放大）时内容会超出视口：不能因为容器高度不够就把子项压扁 */
    const restored = await probe(`closeModal(); await new Promise(r => setTimeout(r, 200)); openIssueModal('lg1');
      document.querySelector('#modal [data-action="modal-max"]').click();`);
    console.log('还原态 →', JSON.stringify({ max: restored.max, overlaps: restored.geo.overlaps, mainH: restored.geo.main && restored.geo.main.h }));
    await sleep(250);
    await shot('logro-issue-restored-' + THEME);

    /* 跟进窗：详情里不再有表单，点「追加一次跟进」才叠出这一层 */
    const fol = await ev(`(() => {
      closeModal(); openIssueModal('lg2');
      const m = document.getElementById('modal');
      const inDetail = !!m.querySelector('#formLogUpdate');
      const hasCta = !!m.querySelector('[data-action="log-follow-open"]');
      m.querySelector('[data-action="log-follow-open"]').click();
      const m2 = document.getElementById('modal');
      return { inDetail: inDetail, hasCta: hasCta, followOpen: !!m2.querySelector('#formLogUpdate'),
        frames: modalFrames.length, title: (m2.querySelector('.modal-title') || {}).textContent || '',
        w: Math.round(m2.getBoundingClientRect().width) };
    })()`);
    console.log('跟进窗 →', JSON.stringify(fol));
    await sleep(300);
    await shot('logro-follow-' + THEME);
    const backToDetail = await ev(`(() => {
      closeModal();
      const m = document.getElementById('modal');
      return { title: (m.querySelector('.modal-title') || {}).textContent || '', max: m.classList.contains('modal-max'),
        hasCols: !!m.querySelector('.pf-cols'), hasForm: !!m.querySelector('#formLogUpdate') };
    })()`);
    console.log('关掉跟进窗 →', JSON.stringify(backToDetail));

    const tk = await probe(`closeModal(); await new Promise(r => setTimeout(r, 200)); openTicketDetail('tk1');`);
    console.log('ticket →', JSON.stringify(tk));
    await sleep(250);
    await shot('logro-ticket-' + THEME);

    console.log('已存图：logro-{issue,todo,memo,ticket}-' + THEME + '.png');
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally { cleanup(); }
})();
