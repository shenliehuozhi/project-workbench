/* 工作安排表格 · 长文本不许压到隔壁列（端到端回归）
 *
 * 复盘一次真实事故：小事流水用的 .wk-proj 和表格单元格 td.wk-proj 撞了类名，
 * 裸类名把 td 一起改成了 display:inline-flex + white-space:nowrap，
 * 长项目名不再换行、直接压到「实施人员」列上，看起来像文字重影。
 *
 * 这里把「不越界」写成断言：
 *   ① 项目名称单元格必须允许换行（不是 nowrap），文字右边界不超出单元格；
 *   ② 相邻单元格的盒模型不许重叠（列宽被内容顶开就是这里失败）；
 *   ③ 表头与数据列左右对齐（列漂移会连带出现错位）；
 *   ④ 小事流水自己的行样式要还在（改名后不能把小事列表弄丢）；
 *   ⑤ 复核表的项目列同样不能 nowrap。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8971, CDP = 8972;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-tableclip-'));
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
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');

    const base = 'http://127.0.0.1:' + PORT + '/';
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--window-size=1100,1000', '--remote-debugging-port=' + CDP,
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
    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 造一条与截图一致的场景：超长项目名 + 人员胶囊 + 长工作内容 + 长现场情况 */
    await ev(`(async () => {
      const now = Date.now();
      DATA.projects = [
        { id: 'tp1', name: '2026广州农商行ads采购项目43397', code: 'PRJ-43397', color: '#3b82f6', status: 'active',
          client: { company: '广州农商行' }, manager: '张三', staffIds: ['tpe1'], createdAt: now, updatedAt: now },
        { id: 'tp2', name: '【2025主力产品】2025广发银行私行上架替换支撑项目287', code: 'PRJ-287', color: '#10b981',
          status: 'active', client: { company: '广发银行' }, manager: '李四', staffIds: ['tpe1'],
          createdAt: now, updatedAt: now }
      ];
      DATA.people = [{ id: 'tpe1', name: '徐子君（实施工程师）', title: '实施工程师', phone: '', wecom: '', note: '', createdAt: now }];
      DATA.plans = [
        { id: 'tq1', projectId: 'tp1', date: todayKey(), period: 'morning',
          title: '1.粤北人民医院网络不通问题协助排查 2.广州农商行ADS日常问题处理（geoip规则，实际是题目都匹配）',
          status: 'done', staffIds: ['tpe1'], createdAt: now,
          feedback: { at: now, cause: '', supportIds: [],
            note: 'geojp 响应数据包也不对，要避免这种情况，应立即把源 IP 为 0.0.0.0 的量做限制，GEOTIP 写明细规则' } },
        { id: 'tq2', projectId: 'tp2', date: todayKey(), period: 'afternoon', title: '上架替换项目支持',
          status: 'todo', staffIds: ['tpe1'], createdAt: now }
      ];
      DATA.logs = [{ id: 'tw1', projectId: 'tp2', date: todayKey(), kind: 'work', title: '补发 IPS 特征库',
        detail: '客户要的 7.1.4 版本已发邮件', status: 'resolved', planIds: [], updates: [], reopenCount: 0,
        createdAt: now, updatedAt: now }];
      await save();
      state.view = 'calendar'; state.planRange = 'week'; state.weekView = 'table'; render();
      return true;
    })()`);
    await sleep(600);

    /* ① 项目名称列：必须能换行，文字不越界 */
    const proj = await ev(`(() => {
      const td = document.querySelector('#weekTableWrap td.wk-proj');
      if (!td) return { err: 'no cell' };
      const cs = getComputedStyle(td);
      const box = td.getBoundingClientRect();
      const staffTd = td.parentElement.querySelector('td.wk-staff');
      const staffBox = staffTd ? staffTd.getBoundingClientRect() : null;
      const txt = Array.from(td.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
      let textRight = box.right;
      if (txt) { const rg = document.createRange(); rg.selectNodeContents(txt); textRight = rg.getBoundingClientRect().right; }
      return {
        ws: cs.whiteSpace, display: cs.display,
        left: box.left, right: box.right, height: box.height,
        scrollW: td.scrollWidth, clientW: td.clientWidth,
        textRight,
        staffLeft: staffBox ? staffBox.left : null
      };
    })()`);
    check(!proj.err, '表格里能取到项目名称单元格');
    check(proj.ws !== 'nowrap', '项目名称单元格允许换行（white-space=' + proj.ws + '）');
    check(proj.display !== 'inline-flex' && proj.display !== 'inline-block',
      '项目名称单元格仍是表格单元格（display=' + proj.display + '）');
    check(proj.textRight <= proj.right + 0.5,
      '项目名称文字没有超出单元格（文字右边界 ' + Math.round(proj.textRight) + ' / 单元格 ' + Math.round(proj.right) + '）');
    check(proj.staffLeft === null || proj.right <= proj.staffLeft + 0.5,
      '项目名称单元格没有压到实施人员列（本列右边 ' + Math.round(proj.right) + ' / 人员列左边 ' + (proj.staffLeft === null ? 'n/a' : Math.round(proj.staffLeft)) + '）');
    check(proj.height > 40, '长项目名换行成多行（行高 ' + Math.round(proj.height) + 'px）');

    /* ② 整行逐列检查：盒模型不许重叠，表头与数据列必须对齐 */
    const rows = await ev(`(() => {
      const tb = document.querySelector('#weekTableWrap table');
      const ths = Array.from(tb.querySelectorAll('thead th')).filter(th => getComputedStyle(th).display !== 'none');
      const tr = Array.from(tb.querySelectorAll('tbody tr')).find(x => x.querySelector('td.wk-proj'));
      const tds = Array.from(tr.children).filter(td => getComputedStyle(td).display !== 'none');
      const r = el => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left * 10) / 10, r: Math.round(b.right * 10) / 10, t: el.textContent.trim().slice(0, 12) }; };
      return {
        ths: ths.map(r),
        tds: tds.map(td => Object.assign(r(td), { cls: td.className, ws: getComputedStyle(td).whiteSpace })),
        tableW: Math.round(tb.getBoundingClientRect().width),
        wrapScroll: document.getElementById('weekTableWrap').scrollWidth
      };
    })()`);
    const overlaps = [];
    for (let i = 1; i < rows.tds.length; i++) {
      if (rows.tds[i].l < rows.tds[i - 1].r - 0.5) {
        overlaps.push('「' + (rows.tds[i - 1].cls || '第' + i + '列') + '」→「' + (rows.tds[i].cls || '第' + (i + 1) + '列') + '」');
      }
    }
    check(overlaps.length === 0, '同一行里相邻单元格不重叠' + (overlaps.length ? '：' + overlaps.join('；') : ''));
    const misalign = [];
    rows.tds.forEach((td, i) => {
      const th = rows.ths[i];
      if (th && Math.abs(th.l - td.l) > 1.5) misalign.push((th.t || i) + ' 表头 ' + th.l + ' / 数据 ' + td.l);
    });
    check(misalign.length === 0, '表头与数据列左右对齐' + (misalign.length ? '：' + misalign.join('；') : ''));

    /* ③ 长工作内容、长现场情况同样不许溢出 */
    const cellOverflow = await ev(`(() => {
      const tr = Array.from(document.querySelectorAll('#weekTableWrap tbody tr')).find(x => x.querySelector('td.wk-proj'));
      return Array.from(tr.children).filter(td => getComputedStyle(td).display !== 'none')
        .map(td => ({ cls: td.className, over: td.scrollWidth - td.clientWidth }))
        .filter(x => x.over > 1);
    })()`);
    check(cellOverflow.length === 0, '所有单元格内容都不溢出' +
      (cellOverflow.length ? '：' + cellOverflow.map(x => (x.cls || '?') + ' +' + x.over + 'px').join('，') : ''));

    /* ④ 小事流水自己的行样式还在（改名后别把列表弄丢） */
    const work = await ev(`(async () => {
      state.view = 'issues'; state.issueTab = 'work'; render();
      await new Promise(r => setTimeout(r, 120));
      const row = document.querySelector('.wf-row');
      const proj = document.querySelector('.wf-row .wf-proj');
      return {
        rows: document.querySelectorAll('.wf-row').length,
        days: document.querySelectorAll('.wf-day').length,
        title: !!document.querySelector('.wf-row .wf-title'),
        projDisplay: proj ? getComputedStyle(proj).display : '',
        projWs: proj ? getComputedStyle(proj).whiteSpace : '',
        oldClasses: document.querySelectorAll('.wk-row, .wk-day, .wk-title').length
      };
    })()`);
    check(work.rows === 1, '小事页签仍能列出小事（' + work.rows + ' 行）');
    check(work.days === 1 && work.title, '小事仍按日分组、标题可点');
    check(/flex/.test(work.projDisplay) && work.projWs === 'nowrap',
      '小事行里的项目标签保持单行内联（display=' + work.projDisplay + '，不换行）');
    check(work.oldClasses === 0, '旧类名 wk-row / wk-day / wk-title 已全部退场');

    /* ⑤ 复核表同样不能 nowrap（同一批类名） */
    const review = await ev(`(async () => {
      state.view = 'review'; render();
      await new Promise(r => setTimeout(r, 120));
      const td = document.querySelector('.review-table td.wk-proj');
      if (!td) return { err: 'no cell' };
      const b = td.getBoundingClientRect();
      const next = td.nextElementSibling ? td.nextElementSibling.getBoundingClientRect() : null;
      return { ws: getComputedStyle(td).whiteSpace, w: Math.round(b.width),
        right: b.right, nextLeft: next ? next.left : null };
    })()`);
    check(!review.err, '复核表里能取到项目档案列');
    check(review.ws !== 'nowrap', '复核表项目列允许换行（white-space=' + review.ws + '）');
    check(review.nextLeft === null || review.right <= review.nextLeft + 0.5, '复核表项目列不压到下一列');

    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n表格长文本 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
