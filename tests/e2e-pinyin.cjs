/* 拼音检索 · 端到端回归
 *
 * 中文名要打字才找得到，实际用起来还是打拼音快：实施人员里想选「徐子君」，
 * 手会先敲 xzj。所以选人 / 人员档案 / 项目选择器 / 全局搜索都接同一套拼音索引：
 *   ① 首字母缩写：xzj → 徐子君
 *   ② 全拼：xuzijun / xu（前缀）→ 徐子君
 *   ③ 中文照旧、工号照旧，英文数字原样保留（MAN-01 → man01）
 *   ④ 多音字姓氏按姓氏读音（单田芳 → stf，不是 dtf）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8971, CDP = 8972;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pinyin-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return; } catch (e) { /* 上下文尚未就绪 */ }
    await sleep(150);
  }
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
    await waitFor(async () => await ev(`typeof DATA !== 'undefined' && !!document.body && !!(document.body.dataset.boot && document.body.dataset.db)`), '页面 boot 完成', 60000);

    /* 0. 备数据：三个中文名（含一个多音字姓氏）+ 一个中文项目 */
    const seed = await ev(`(async () => {
      const mk = (id, name, extra) => Object.assign({
        id: id, name: name, type: 'internal', status: 'active', code: '', department: '交付一部',
        role: '实施工程师', phone: '', email: '', note: ''
      }, extra || {});
      const add = p => { if (!DATA.people.some(x => x.id === p.id)) DATA.people.push(p); };
      add(mk('py-xzj', '徐子君', { code: 'E1001' }));
      add(mk('py-qrd', '秦如东', { code: 'E1002' }));
      add(mk('py-stf', '单田芳', { code: 'E1003' }));
      if (!DATA.projects.some(x => x.id === 'py-proj')) {
        const copy = JSON.parse(JSON.stringify(DATA.projects[0] || {}));
        copy.id = 'py-proj'; copy.name = '广州农商行 ads 采购项目'; copy.code = 'GZ-ADS';
        copy.client = { company: '广州农商行', contact: '周经理' };
        DATA.projects.push(copy);
      }
      save(); render();
      await new Promise(r => setTimeout(r, 200));
      return { people: DATA.people.length, projects: DATA.projects.length,
        hasPy: typeof Pinyin !== 'undefined', xzj: typeof Pinyin !== 'undefined' ? Pinyin.index('徐子君') : '' };
    })()`);
    check(seed.hasPy && /xzj/.test(seed.xzj) && /xuzijun/.test(seed.xzj),
      '页面里有拼音索引，徐子君 → xzj / xuzijun：' + seed.xzj);

    /* 1. 打开新建安排弹窗，拿到实施人员选择器 */
    await ev(`(async () => {
      openPlanModal('', todayKey(), '', 'allday', '');
      await new Promise(r => setTimeout(r, 300));
      return true;
    })()`);
    const form = await ev(`(() => ({
      person: !!document.querySelector('[data-person-search]'),
      proj: !!document.querySelector('[data-proj-search]'),
      ph: (document.querySelector('[data-person-search]') || {}).placeholder || '',
      hint: (document.querySelector('[data-person-menu] .mpick-hint') || {}).textContent || ''
    }))()`);
    check(form.person && form.proj, '新建安排弹窗里人 / 项目两个搜索框都在');
    check(/拼音/.test(form.ph), '搜索框提示写清能打拼音：' + form.ph);
    check(/xzj/.test(form.hint), '下拉底部有首字母提示（xzj → 徐子君）：' + form.hint.slice(0, 40));

    /* 工具：输入关键词 → 读可见的人员行 */
    const typePerson = async q => {
      await ev(`(() => {
        const i = document.querySelector('[data-person-search]');
        i.value = ${JSON.stringify(q)};
        i.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await sleep(120);
      return ev(`(() => Array.from(document.querySelectorAll('[data-person-row]'))
        .filter(r => r.offsetParent !== null)
        .map(r => (r.querySelector('.grow') || r).textContent.replace(/\\s+/g, ' ').trim()))()`);
    };

    const all = await typePerson('');
    check(all.length >= 3, '清空关键词后所有人都在：' + all.length + ' 人');

    const byIni = await typePerson('xzj');
    check(byIni.length === 1 && /徐子君/.test(byIni[0]), '打首字母 xzj 只剩徐子君：' + JSON.stringify(byIni));

    const byFull = await typePerson('xuzijun');
    check(byFull.length === 1 && /徐子君/.test(byFull[0]), '打全拼 xuzijun 也能找到：' + JSON.stringify(byFull));

    const byPrefix = await typePerson('xu');
    check(byPrefix.some(x => /徐子君/.test(x)), '只打一半 xu 也能落到徐子君：' + JSON.stringify(byPrefix));

    const byCn = await typePerson('徐');
    check(byCn.length === 1 && /徐子君/.test(byCn[0]), '中文「徐」照旧能搜（拼音是叠加，不是替换）');

    const byQrd = await typePerson('qrd');
    check(byQrd.length === 1 && /秦如东/.test(byQrd[0]), 'qrd → 秦如东：' + JSON.stringify(byQrd));

    const byStf = await typePerson('stf');
    check(byStf.length === 1 && /单田芳/.test(byStf[0]), '多音字姓氏：stf → 单田芳（按 shàn 走，不是 dtf）');

    const byCode = await typePerson('E1002');
    check(byCode.length === 1 && /秦如东/.test(byCode[0]), '工号搜索没被拼音打乱');

    const byNone = await typePerson('zzzz');
    check(byNone.length === 0, '完全不相干的词不出人：' + JSON.stringify(byNone));

    /* 2. 项目选择器：同一个组件、同一套索引 */
    const projHit = await ev(`(() => {
      const i = document.querySelector('[data-proj-search]');
      i.value = 'gznsh';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      const rows = Array.from(document.querySelectorAll('[data-proj-pick]'))
        .filter(r => r.offsetParent !== null)
        .map(r => (r.textContent || '').replace(/\\s+/g, ' ').trim());
      return { rows: rows };
    })()`);
    check(projHit.rows.length === 1 && /广州农商行/.test(projHit.rows[0]),
      '项目也能打首字母：gznsh → 广州农商行 ads 采购项目：' + JSON.stringify(projHit.rows));

    const projCn = await ev(`(() => {
      const i = document.querySelector('[data-proj-search]');
      i.value = '农商行';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return Array.from(document.querySelectorAll('[data-proj-pick]'))
        .filter(r => r.offsetParent !== null).length;
    })()`);
    check(projCn === 1, '项目中文搜索照旧：' + projCn);

    /* 3. 人员档案列表：qrd 直接筛到一个人 */
    const people = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'people'; state.personType = 'all'; state.personStatus = 'all';
      state.personKeyword = 'qrd'; render();
      await new Promise(r => setTimeout(r, 250));
      const rows = Array.from(document.querySelectorAll('#peopleBody tr, .people-table tbody tr')).length;
      return { names: filteredPeople().map(p => p.name), rows: rows,
        kw: state.personKeyword };
    })()`);
    check(people.names.length === 1 && people.names[0] === '秦如东',
      '人员档案里搜 qrd 只剩秦如东：' + JSON.stringify(people.names));

    /* 4. 全局搜索：同一个词也能搜出人 */
    const global = await ev(`(async () => {
      state.personKeyword = '';
      openSearchModal();
      await new Promise(r => setTimeout(r, 200));
      const i = document.getElementById('globalSearchInput');
      i.value = 'xzj';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 320));
      const txt = (document.getElementById('searchResults') || {}).textContent || '';
      const groupHeads = Array.from(document.querySelectorAll('#searchResults .sr-group-head')).map(x => x.textContent.trim());
      return { hit: txt.indexOf('徐子君') >= 0, heads: groupHeads.join(' | '), len: txt.length };
    })()`);
    check(global.hit, '全局搜索打 xzj 能搜出徐子君：' + global.heads);
    await ev(`closeModal({ hard: true })`);

    await ev(`DB.flush()`);
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n拼音检索 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
