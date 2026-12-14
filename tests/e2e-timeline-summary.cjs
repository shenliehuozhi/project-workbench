/* 时间线展示工作结果 + 搜索现场情况总结
 * 1. 项目时间线里的「工作安排」条目要带上工作总结（CASE / 现场情况），
 *    不能只有标题和日期；
 * 2. 全局搜索要能按现场情况 / 遗留问题里的句子命中，并在结果里把这段内容显示出来
 *    （以前只显示「备注」，备注有值时总结被顶掉，搜到也看不出为什么命中）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8821, CDP = 9361;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-tlsummary-'));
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
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!document.body.dataset.boot`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* ---- 造数据：一条有总结 / 遗留，一条啥都没写 ---- */
    const seeded = await ev(`(() => {
      const t = todayKey();
      const proj = { id: 'p1', name: '时间线总结测试项目', code: 'TL-001', status: 'active',
        client: { company: '测试客户' }, startDate: t, dueDate: t, note: '' };
      const plan = (id, title, extra) => Object.assign({
        id, projectId: 'p1', date: t, period: 'morning', title, status: 'done', kind: '',
        staff: '刘洋', caseNote: '', leftover: '', note: '', issueIds: [], feedback: {},
        createdAt: Date.now(), completedAt: Date.now()
      }, extra || {});
      DATA = normalize({
        projects: [proj],
        plans: [
          plan('q1', '测试ACK FLOOD清洗情况', {
            /* 现场情况是 Markdown：引用块 + 加粗 + 截图，时间线上要压成一行纯文字 */
            caseNote: '> ' + t + ' 09:30 现场情况：\\n**ACK FLOOD** 攻防策略清洗完成，复测通过\\n![截图](/api/attach/x1.png)',
            note: '备注：客户全程在场',
            leftover: '遗留：下周复核阈值'
          }),
          plan('q2', '巡检方案确认', { caseNote: '', note: '' })
        ],
        logs: [], people: [], assets: [], accounts: [], batches: [], slots: [], events: [],
        attachments: [], knowledge: [], templates: [], tickets: [], copies: [], resources: []
      });
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'p1'; render();
      return { plans: DATA.plans.length };
    })()`);
    check(seeded && seeded.plans === 2, '测试数据写入 2 条安排');

    /* ---- 1. 聚合层：安排条目带上总结，Markdown 已压平 ---- */
    const agg = await ev(`(() => {
      const items = projectTimeline('p1').filter(x => x.kind === 'plan');
      const q1 = items.find(x => x.refId === 'q1') || {};
      const q2 = items.find(x => x.refId === 'q2') || {};
      return { count: items.length, note: q1.note || '', emptyNote: q2.note === undefined ? '(缺字段)' : q2.note };
    })()`);
    check(agg && agg.count === 2, '时间线聚合出 2 条安排（实际 ' + (agg && agg.count) + '）');
    check(/复盘|清洗完成|复测通过/.test(agg.note), '安排条目带上了总结内容：' + String(agg.note).slice(0, 50));
    check(!/[>*#]|!\[|\/api\/attach/.test(agg.note), '总结里的 Markdown 标记与图片地址已压平：' + String(agg.note).slice(0, 50));
    check(agg.emptyNote === '', '没写总结的安排 note 为空（不占一行）');

    /* ---- 2. 项目页时间线预览就渲染出总结 ---- */
    await settle();
    const page = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll('.tl-row'));
      const hit = rows.find(r => /测试ACK FLOOD清洗情况/.test(r.textContent || ''));
      const note = hit ? hit.querySelector('.tl-note') : null;
      return { rows: rows.length, hasNote: !!note,
        noteText: note ? note.textContent.trim() : '',
        rowsWithoutNote: rows.filter(r => !r.querySelector('.tl-note')).length };
    })()`);
    check(page && page.hasNote, '项目页时间线里「工作安排」下方显示了总结');
    check(page && /复测通过/.test(page.noteText), '总结文字是现场情况里的那句：' + String(page.noteText).slice(0, 40));
    check(page && page.rowsWithoutNote >= 1, '没写总结的条目不会渲染空行');

    /* ---- 3. 时间线弹窗同样带总结，筛选「安排」后仍在 ---- */
    const modal = await ev(`(() => {
      openProjectTimeline('p1');
      const m = document.getElementById('modal');
      if (!m) return { opened: false };
      const chip = Array.from(m.querySelectorAll('[data-action="timeline-filter"]')).find(b => b.dataset.value === 'plan');
      if (chip) chip.click();
      const rows = Array.from(m.querySelectorAll('.tl-row'));
      const hit = rows.find(r => /测试ACK FLOOD清洗情况/.test(r.textContent || ''));
      const note = hit ? hit.querySelector('.tl-note') : null;
      return { opened: true, rows: rows.length, hasNote: !!note, noteText: note ? note.textContent.trim() : '' };
    })()`);
    check(modal && modal.opened && modal.hasNote, '时间线弹窗里也显示总结（筛「安排」后）');
    check(modal && /复测通过/.test(modal.noteText), '弹窗内总结文字正确');

    /* ---- 4. 全局搜索：按现场情况里的句子能命中，且结果里能看到这段 ---- */
    const s1 = await ev(`(async () => {
      closeModal({ hard: true });
      openSearchModal();
      const input = document.getElementById('globalSearchInput');
      input.value = '复测通过';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      /* 输入有 90ms 防抖，不等等就还是在看上一屏结果 */
      await new Promise(r => setTimeout(r, 250));
      const box = document.getElementById('searchResults');
      const txt = box ? box.textContent : '';
      const kv = Array.from(document.querySelectorAll('.sr-kv')).find(x => /工作总结/.test(x.textContent || ''));
      return { hasGroup: /安排/.test(txt), hit: /测试ACK FLOOD清洗情况/.test(txt),
        kvText: kv ? kv.textContent.trim() : '', mark: !!document.querySelector('mark.sr-hit') };
    })()`);
    check(s1 && s1.hit, '按现场情况里的句子能搜到这条安排');
    check(s1 && /工作总结/.test(s1.kvText) && /复测通过/.test(s1.kvText),
      '搜索结果把「工作总结 / 现场情况」显式列出：' + String(s1.kvText).slice(0, 60));
    check(s1 && s1.mark, '命中词在结果里高亮');

    /* ---- 5. 遗留问题也能搜到（以前只搜标题 / 备注 / 现场情况） ---- */
    const s2 = await ev(`(async () => {
      const input = document.getElementById('globalSearchInput');
      input.value = '下周复核阈值';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const txt = (document.getElementById('searchResults') || {}).textContent || '';
      const kv = Array.from(document.querySelectorAll('.sr-kv')).find(x => /遗留问题/.test(x.textContent || ''));
      return { hit: /测试ACK FLOOD清洗情况/.test(txt), kvText: kv ? kv.textContent.trim() : '' };
    })()`);
    check(s2 && s2.hit, '按遗留问题里的句子也能搜到这条安排');
    check(s2 && /下周复核阈值/.test(s2.kvText), '结果里列出「遗留问题」字段');

    /* ---- 6. 导出表头带上总结列 ---- */
    const exp = await ev(`(() => {
      closeModal({ hard: true });
      let cap = null;
      const orig = exportTableXlsx;
      exportTableXlsx = (name, sheet, heads, lines) => { cap = { heads, row: lines[0] }; };
      try { state.timelineFilter = 'plan'; exportTimelineCsv('p1'); } finally { exportTableXlsx = orig; }
      return cap;
    })()`);
    check(exp && exp.heads.indexOf('工作总结 / 现场情况') > 0, '时间线导出多了「工作总结 / 现场情况」列：' + JSON.stringify(exp && exp.heads));
    check(exp && exp.row && exp.row[4] && /复测通过/.test(exp.row[4]), '导出内容里带上了总结正文');

    console.log('\n时间线总结 / 搜索现场情况：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    console.error('ERROR ' + (e && e.stack || e.message));
    fail++;
  } finally {
    cleanup();
  }
  process.exitCode = fail ? 1 : 0;
})();
