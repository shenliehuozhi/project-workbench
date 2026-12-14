/* 问题跟进：看板卡片与问题列表的视觉核对（项目胶囊 / 信息分层 / 底部提示条）
   用法：node tools/shot-issue-cols.cjs [daylight|midnight|paper|...] */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const THEME = process.argv[2] || 'daylight';
const WIDTH = Number(process.argv[3]) || 1584;   /* 第二个参数给宽度，用来核对窄屏 */
const PORT = 8915, CDP = 9415;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-shot-issuecols-'));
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
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
    try { if (srv) srv.kill(); } catch (e) { /* ignore */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '服务启动');
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--window-size=' + WIDTH + ',1000', '--remote-debugging-port=' + CDP,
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
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);
    if (WIDTH !== 1584) await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 1000, deviceScaleFactor: 1, mobile: false });
    if (THEME !== 'daylight') await ev(`(() => { if (typeof applyTheme === 'function') applyTheme(${JSON.stringify(THEME)}, true); })()`);

    /* 演示数据：带项目 / 超长项目名 / 未关联项目 / 外部支持单 / 久未跟进 */
    const seeded = await ev(`(async () => {
      const now = Date.now(), D = 86400000;
      DATA = finalizeData(normalize({
        projects: [
          { id: 'p-demo1', name: '演示项目甲（华南区网络改造）', code: 'DEMO-001', status: 'active', color: '#2D7FF9' },
          { id: 'p-demo2', name: '2026 演示项目乙（跨省多点位安全设备替换与策略迁移）', code: 'DEMO-002', status: 'active', color: '#19C083' }
        ],
        logs: [
          { id: 'i1', kind: 'issue', title: '核心交换机告警反复出现，疑似风扇模块故障', projectId: 'p-demo1',
            date: '2026-12-09', status: 'doing', createdAt: now - D * 5,
            detail: '现场反馈夜间频繁出现 FAN 告警，重启后短暂恢复，需要确认备件是否在保。',
            updates: [{ at: now - D * 1, text: '已远程取回日志，确认是 3 号风扇转速异常；等客户确认上门时间。' }] },
          { id: 'i2', kind: 'issue', title: '专线偶发丢包，需要和运营商一起抓包定位', projectId: 'p-demo2',
            date: '2026-12-04', status: 'open', createdAt: now - D * 10,
            detail: '每天 19:00 后丢包率升高到 2%，怀疑运营商侧链路问题。',
            updates: [{ at: now - D * 8, text: '已提交工单给运营商，等待回访。' }] },
          { id: 'i3', kind: 'issue', title: '确认许可到期时间并补齐续费材料', projectId: '',
            date: '2026-12-11', status: 'waiting', createdAt: now - D * 3,
            detail: '授权还剩 21 天，需要客户走采购流程。',
            updates: [{ at: now - D * 2, text: '报价单已发客户，等对方确认。' }] },
          { id: 'i4', kind: 'issue', title: '监控平台日志磁盘占用过高', projectId: 'p-demo1',
            date: '2026-11-28', status: 'resolved', createdAt: now - D * 16,
            detail: '日志保留策略配置错误，磁盘 7 天打满一次。',
            solution: '改为滚动保留 30 天并加了磁盘水位告警，观察两周无复发。',
            updates: [{ at: now - D * 12, text: '策略已调整并验证。' }] },
          { id: 'i5', kind: 'issue', title: '无线 AP 掉线，已开厂商支持单跟进', projectId: 'p-demo2',
            date: '2026-12-07', status: 'doing', createdAt: now - D * 7,
            detail: '会议室 3 台 AP 每天上午集中掉线，需要厂商确认固件问题。',
            ticket: { no: 'CS-20261207-118', vendor: '厂商 A 售后', type: 'fault', openedAt: now - D * 7 },
            updates: [{ at: now - D * 1, text: '厂商要求提供 3 天的 AP 日志，已上传。' }] }
        ]
      }));
      state.view = 'ops';
      state.opsTab = 'board';
      state.issueProject = 'all'; state.issueKeyword = ''; state.issueStaleOnly = false;
      render();
      await new Promise(r => setTimeout(r, 400));
      const cards = Array.from(document.querySelectorAll('.ik-card'));
      return { cards: cards.length, projW: cards.map(c => { const p = c.querySelector('.ik-proj'); return p ? Math.round(p.getBoundingClientRect().width) : 0; }) };
    })()`);
    console.log('看板卡片数：' + seeded.cards + ' 项目标签宽度：' + JSON.stringify(seeded.projW));

    const shoot = async (name, sel, scale) => {
      /* 先把目标区域滚进视口，底部提示条 / 长表格才截得到 */
      await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: 'center' }); })()`);
      await sleep(150);
      let r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, name + '-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
      const box = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height };
      })()`);
      if (box) {
        const scrollY = await ev('window.scrollY');
        const clip = {
          x: Math.max(0, box.x - 10), y: Math.max(0, box.y - scrollY - 10),
          width: Math.min(box.width + 20, WIDTH - 12), height: Math.min(box.height + 20, 640),
          scale: scale || 1
        };
        r = await send('Page.captureScreenshot', { format: 'png', clip: clip });
        fs.writeFileSync(path.join(SHOTS, name + '-clip-' + THEME + '.png'), Buffer.from(r.result.data, 'base64'));
      }
      console.log('已存图：' + name + '-' + THEME + '.png' + (box ? '（宽 ' + Math.round(box.width) + '）' : ''));
    };

    /* 实测对比度：按层合成真实背景（含半透明胶囊底），不靠猜颜色 */
    const measure = async sels => ev(`(() => {
      const parse = c => {
        c = String(c || '').trim();
        let m = /^rgba?\\(([^)]+)\\)$/.exec(c);
        if (m) { const p = m[1].split(/[,/\\s]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
        m = /^color\\(srgb\\s+([^)]+)\\)$/.exec(c);   /* color-mix 在 Chrome 里算成 color(srgb …) */
        if (m) { const p = m[1].split(/[\\s/]+/).filter(Boolean).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; }
        return null;
      };
      const blend = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b), hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); };
      const fallback = document.documentElement.dataset.tone === 'dark' ? { r: 11, g: 17, b: 32, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
      const bgOf = el => {
        const chain = [];
        for (let n = el; n; n = n.parentElement) {
          const c = parse(getComputedStyle(n).backgroundColor);
          if (c && c.a > 0) chain.push(c);
          if (c && c.a >= 0.999) break;
        }
        let out = fallback;
        for (let i = chain.length - 1; i >= 0; i--) out = blend(chain[i], out);
        return out;
      };
      const rgb = c => 'rgb(' + Math.round(c.r) + ',' + Math.round(c.g) + ',' + Math.round(c.b) + ')';
      return ${JSON.stringify(sels)}.map(sel => {
        const el = document.querySelector(sel);
        if (!el) return { sel: sel, missing: true };
        const cs = getComputedStyle(el), bg = bgOf(el), raw = parse(cs.color);
        const fg = raw.a < 1 ? blend(raw, bg) : raw;
        return { sel: sel, ratio: Math.round(ratio(fg, bg) * 100) / 100, fg: rgb(fg), bg: rgb(bg), size: parseFloat(cs.fontSize) };
      });
    })()`);
    const showMeasure = rows => {
      let bad = 0;
      rows.forEach(r => {
        if (r.missing) { console.log('  ? ' + r.sel + '（未找到）'); return; }
        const ok = r.ratio >= (r.size >= 18 ? 3 : 4.5);
        if (!ok) bad++;
        console.log('  ' + (ok ? '✓' : '✗') + ' ' + r.sel + '  ' + r.ratio + ':1  ' + r.size + 'px  ' + r.fg + ' on ' + r.bg);
      });
      if (bad) console.log('  ⚠ 有 ' + bad + ' 处低于 4.5:1');
    };

    await shoot('issue-board', '.ik-board');
    await shoot('issue-card-2x', '.ik-col[data-drop-status="waiting"] .ik-card', 2);
    console.log('对比度（看板）：');
    showMeasure(await measure(['.ik-title', '.ik-detail', '.ik-last', '.ik-proj', '.ik-proj.is-none', '.ik-meta', '.hint-bar']));

    const rows = await ev(`(async () => {
      state.opsTab = 'list'; render();
      await new Promise(r => setTimeout(r, 300));
      return Array.from(document.querySelectorAll('.issue-table tbody tr')).map(tr => {
        const proj = tr.children[2] ? tr.children[2].textContent.trim() : '';
        const link = tr.querySelector('.issue-link');
        return { proj: proj, title: link ? link.textContent : '' };
      });
    })()`);
    console.log('列表行：');
    rows.forEach((r, i) => console.log('  ' + (i + 1) + '. [' + r.proj + '] ' + r.title));
    await shoot('issue-list', '.issue-table');
    await ev(`(async () => { state.opsTab = 'board'; render(); await new Promise(r => setTimeout(r, 250)); })()`);
    await shoot('issue-hint', '.hint-ops');
    await ev(`(() => { const d = document.querySelector('.hint-more'); if (d) d.open = true; })()`);
    await sleep(120);
    await shoot('issue-hint-open', '.hint-ops');
    console.log('对比度（列表）：');
    showMeasure(await measure(['.issue-table th', '.issue-link', '.issue-detail', '.td-proj', '.td-proj.is-none',
      '.follow-count', '.follow-count.is-alert', '.follow-when', '.last-update', '.solution-box']));
  } catch (e) {
    console.error('ERR', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
