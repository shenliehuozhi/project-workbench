/* 外观主题回归：12 套配色、切换即生效、深色可读性、刷新后还记得
   临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8919, CDP = 8937;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-theme-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify({ requireLogin: false }));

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
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA_DIR }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/health'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'),
      '--window-size=1440,960', 'about:blank'], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');

    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = evm => { const m = JSON.parse(evm.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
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
    const booted = async () => {
      try { return await ev(`document.readyState==='complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    };
    await waitFor(booted, '页面 boot 完成', 60000);

    /* 1. 默认主题：日光，浅色基调 */
    const def = await ev(`(() => {
      const el = document.documentElement, cs = getComputedStyle(el);
      return { theme: el.dataset.theme, tone: el.dataset.tone, primary: cs.getPropertyValue('--primary').trim(),
        sidebar: cs.getPropertyValue('--sidebar-bg').trim(), body: getComputedStyle(document.body).backgroundColor,
        entry: !!document.querySelector('.theme-entry') };
    })()`);
    check(def.theme === 'daylight' && def.tone === 'light', '首屏默认「日光」浅色基调：' + def.theme + '/' + def.tone);
    check(def.primary.toUpperCase() === '#2D7FF9' && def.sidebar.toUpperCase() === '#EEF2F8',
      '日光只给侧栏与主色两个关键令牌：' + def.primary + ' / ' + def.sidebar);
    check(def.entry === true, '侧栏底部有「外观主题」入口');

    /* 2. 打开面板：12 张卡、四色色板、当前项高亮 */
    const grid = await ev(`(() => {
      document.querySelector('.theme-entry').click();
      const cards = Array.from(document.querySelectorAll('.theme-card'));
      const cur = document.querySelector('.theme-card.is-active');
      return { n: cards.length, swatches: cards[0] ? cards[0].querySelectorAll('.tc-swatches i').length : 0,
        names: cards.map(c => c.querySelector('.tc-name').textContent.trim()),
        cur: cur ? cur.dataset.id : '', hasModal: !!document.querySelector('.theme-grid') };
    })()`);
    check(grid.hasModal && grid.n === 12, '主题面板列出 12 套配色：' + grid.n);
    check(grid.swatches === 4, '每张卡展示四个色块（侧栏/强调 1/强调 2/辅助色）：' + grid.swatches);
    check(grid.cur === 'daylight', '当前主题在面板里高亮：' + grid.cur);
    check(grid.names.join(',').indexOf('午夜') >= 0 && grid.names.indexOf('莫奈花园') >= 0,
      '中文名齐全：' + grid.names.join('/'));

    /* 3. 点亮「午夜」：立刻换肤、写入记忆、面板就地更新选中态 */
    const picked = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.theme-card')).find(c => c.dataset.id === 'midnight');
      card.click();
      const el = document.documentElement, cs = getComputedStyle(el);
      const body = getComputedStyle(document.body);
      const active = Array.from(document.querySelectorAll('.theme-card.is-active')).map(c => c.dataset.id);
      return { theme: el.dataset.theme, tone: el.dataset.tone, primary: cs.getPropertyValue('--primary').trim(),
        sidebar: cs.getPropertyValue('--sidebar-bg').trim(), bodyBg: body.backgroundColor, bodyColor: body.color,
        stored: localStorage.getItem('wb_theme'), active: active.join(','),
        stillOpen: !!document.querySelector('.theme-grid') };
    })()`);
    check(picked.theme === 'midnight' && picked.tone === 'dark', '点一下立刻切到「午夜」深色：' + picked.theme + '/' + picked.tone);
    check(picked.primary.toUpperCase() === '#2D7FF9' && picked.sidebar.toUpperCase() === '#0B1120',
      '午夜用色板原值（侧栏 #0B1120）：' + picked.sidebar);
    check(picked.stored === 'midnight', '选择写进本机记忆：' + picked.stored);
    check(picked.active === 'midnight' && picked.stillOpen, '面板不重开，选中态就地刷新：' + picked.active);

    /* 4. 深色可读性：正文对卡片底至少 4.5:1，侧栏与卡片分得开 */
    const contrast = await ev(`(() => {
      /* Chrome 对 color-mix 的结果会返回 color(srgb 0..1)，普通颜色返回 rgb(0..255)，两种都要认 */
      const to255 = s => {
        const inner = s.slice(s.indexOf('(') + 1, s.indexOf(')'));
        const n = inner.split(/[^0-9.]+/).filter(Boolean).slice(0, 3).map(Number);
        return s.trim().indexOf('color') === 0 ? n.map(v => v * 255) : n;
      };
      const lum = rgb => {
        const m = to255(rgb).map(v => {
          v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
      };
      const cs = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const card = document.querySelector('.card');
      const csCard = card ? getComputedStyle(card) : null;
      const l1 = lum(body.color), l2 = lum(csCard ? csCard.backgroundColor : body.backgroundColor);
      const side = cs.getPropertyValue('--sidebar-bg').trim();
      return { ratio: Math.round((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) * 100) / 100,
        text: body.color, surface: csCard ? csCard.backgroundColor : body.backgroundColor, side };
    })()`);
    check(contrast.ratio >= 4.5, '深色正文对比度 ≥ 4.5:1：' + contrast.ratio + '（' + contrast.text + ' on ' + contrast.surface + '）');

    /* 5. 刷新后仍是午夜（记忆生效，且不闪回默认） */
    await send('Page.reload');
    /* reload 瞬间旧 DOM 还在：先让新文档换上来，再等 boot，避免取到空 body */
    await new Promise(r => setTimeout(r, 300));
    await waitFor(booted, '刷新后重新 boot', 60000);
    const afterReload = await ev(`(() => {
      const el = document.documentElement;
      return { theme: el.dataset.theme, tone: el.dataset.tone, body: getComputedStyle(document.body).backgroundColor };
    })()`);
    check(afterReload.theme === 'midnight' && afterReload.tone === 'dark', '刷新后主题仍为午夜：' + afterReload.theme);

    /* 6. 十二套逐一切换：主色与基调都和色板一致 */
    const all = await ev(`(() => {
      const bad = [];
      THEMES.forEach(t => {
        applyTheme(t.id, false);
        const cs = getComputedStyle(document.documentElement);
        const got = cs.getPropertyValue('--primary').trim().toUpperCase();
        const tone = document.documentElement.dataset.tone;
        if (got !== t.colors[1].toUpperCase()) bad.push(t.id + ':primary=' + got);
        if (tone !== (t.dark ? 'dark' : 'light')) bad.push(t.id + ':tone=' + tone);
        if (!document.querySelector('.theme-entry')) bad.push(t.id + ':入口丢了');
      });
      applyTheme('daylight', false);
      return { bad, n: THEMES.length };
    })()`);
    check(Array.isArray(all.bad) && all.bad.length === 0, '12 套主题的主色/明暗基调逐一对上：' + (all.bad || []).join(';'));

    /* 7. 侧栏入口的三个小圆点跟着主题走 */
    const dots = await ev(`(() => {
      applyTheme('paper', false);
      return Array.from(document.querySelectorAll('.theme-entry .te-dots i')).map(i => i.style.background);
    })()`);
    check(dots.length === 3 && /247, 243, 238/.test(dots[0]), '入口圆点跟随当前主题：' + dots.join(' | '));

    /* 8. 浅色主题也要真的浅：纸墨底比午夜亮得多 */
    const light = await ev(`(() => {
      const to255 = s => {
        const inner = s.slice(s.indexOf('(') + 1, s.indexOf(')'));
        const n = inner.split(/[^0-9.]+/).filter(Boolean).slice(0, 3).map(Number);
        return s.trim().indexOf('color') === 0 ? n.map(v => v * 255) : n;
      };
      const lum = rgb => { const m = to255(rgb); return (m[0] + m[1] + m[2]) / 3; };
      applyTheme('paper', false);
      const paper = lum(getComputedStyle(document.body).backgroundColor);
      applyTheme('midnight', false);
      const night = lum(getComputedStyle(document.body).backgroundColor);
      return { paper, night };
    })()`);
    check(light.paper > 200 && light.night < 60, '浅色/深色底真的分了明暗：纸墨 ' + Math.round(light.paper) + ' vs 午夜 ' + Math.round(light.night));

    const themeCount = await ev(`THEMES.length`);
    check(themeCount === 12, '主题表共 12 套：' + themeCount);

    /* 9. 工作安排表格：深色下行底必须跟着变深。
       行底色原来写死成近白色（斑马纹 #fafbfe / 今天 #e7f0ff），暗底里会横出一条白板，
       白底上的白字直接看不见 —— 这是深色主题最容易翻车的一处，单独盯住。 */
    const table = await ev(`(() => {
      const num = s => {
        const inner = s.slice(s.indexOf('(') + 1, s.indexOf(')'));
        const n = inner.split(/[^0-9.]+/).filter(Boolean).slice(0, 4).map(Number);
        /* color(srgb 0..1 / alpha)：只把前三个通道换算到 0..255，alpha 本来就是 0..1 */
        if (s.trim().indexOf('color') === 0) { n[0] *= 255; n[1] *= 255; n[2] *= 255; }
        return n;
      };
      const lum = s => { const m = num(s); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
      /* 半透明底（color-mix 兑透明）要按实际叠色算亮度，否则 18% 的绿会被误判成一块亮绿 */
      const effLum = (s, base) => {
        const m = num(s), a = m.length > 3 ? m[3] : 1;
        const b = num(base);
        const v = [0, 1, 2].map(i => m[i] * a + b[i] * (1 - a));
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
      };
      const k = typeof todayKey === 'function' ? todayKey() : '';
      if (!DATA.plans.some(p => p.date === k)) {
        DATA.plans.push({ id: 'tmp-theme-1', projectId: (DATA.projects[0] || {}).id || '', date: k,
          title: '深色行底色校验', status: 'done', period: 'allday', staff: '刘洋', caseNote: '', leftover: '', note: '', createdAt: Date.now() });
      }
      state.view = 'calendar'; state.weekView = 'table'; state.planRange = 'week';

      const probe = id => {
        applyTheme(id, false);
        render();
        const rows = Array.from(document.querySelectorAll('.week-table tbody tr'));
        const rowLum = rows.map(r => { const td = r.querySelector('td'); return td ? lum(getComputedStyle(td).backgroundColor) : -1; });
        const alt = rows.filter(r => r.classList.contains('wk-alt')).map(r => getComputedStyle(r.querySelector('td')).backgroundColor);
        const base = rows.filter(r => !r.classList.contains('wk-alt')).map(r => getComputedStyle(r.querySelector('td')).backgroundColor);
        const sel = document.querySelector('.week-table .cell-select');
        const per = document.querySelector('.week-table .period-select');
        const cell = document.querySelector('.week-table td.wk-work .wk-link, .week-table td.wk-text');
        const rowBg = (sel && sel.closest('tr') ? getComputedStyle(sel.closest('tr').querySelector('td')).backgroundColor : 'rgb(255,255,255)');
        const cs = getComputedStyle(document.documentElement);
        return {
          maxLum: Math.round(Math.max.apply(null, rowLum)),
          minLum: Math.round(Math.min.apply(null, rowLum.filter(v => v >= 0))),
          altBg: alt[0] || '', baseBg: base[0] || '',
          selBg: sel ? getComputedStyle(sel).backgroundColor : '',
          selLum: sel ? Math.round(effLum(getComputedStyle(sel).backgroundColor, rowBg)) : -1,
          perLum: per ? Math.round(effLum(getComputedStyle(per).backgroundColor, rowBg)) : -1,
          cellColor: cell ? getComputedStyle(cell).color : '',
          calBase: cs.getPropertyValue('--cal-base').trim(),
          calFill: cs.getPropertyValue('--cal-fill').trim(),
          rows: rows.length
        };
      };
      const night = probe('midnight');
      const day = probe('daylight');
      applyTheme('midnight', false);
      return { night, day };
    })()`);

    check(table.night.rows > 0, '工作安排表格能渲染出行：' + table.night.rows);
    check(table.night.maxLum < 90, '深色下没有任何近白的行底（最亮 ' + table.night.maxLum + '/255）');
    check(table.night.altBg !== table.night.baseBg && table.night.maxLum - table.night.minLum < 40,
      '斑马纹还在，但只是「一档明度差」：' + table.night.baseBg + ' vs ' + table.night.altBg);
    check(table.night.selLum < 140 && table.night.perLum < 160,
      '状态 / 时段下拉在暗底上不再发亮：状态 ' + table.night.selLum + '、时段 ' + table.night.perLum);
    check(table.day.maxLum > 200 && table.day.minLum > 200,
      '浅色下行底依然是亮的（没有被深色规则带跑）：' + table.day.maxLum + '/255');
    check(/^(color-mix|rgb|color)\(/.test(table.night.calBase) || table.night.calBase.length > 0,
      '日历块底色走 --cal-base 令牌：' + table.night.calBase.slice(0, 42));

    console.log('外观主题：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  } catch (e) {
    fail++;
    console.error('ERROR  ' + (e && e.stack ? e.stack : e));
  } finally {
    cleanup();
  }
  process.exit(fail ? 1 : 0);
})();
