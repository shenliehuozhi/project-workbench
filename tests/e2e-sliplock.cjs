/* 请假条 / 加班申请 · 已确认结论锁定展示 · 端到端回归
 *
 * 台账里「请假条」「加班申请」这两格原来一直是下拉 —— 结论已经确认过（已提交 / 已申请），
 * 但下拉还留着，滚一遍表格（滚轮会改原生 select）就能把已确认的结论滚掉。
 * 所以确认过的结论改成锁定展示：
 *   ① 已提交 / 已申请 → 一枚绿色锁徽标（本身就是按钮），下拉藏起来但值仍留在 DOM 里
 *   ② 点第一下只解锁（锁扣打开、变琥珀色，下拉还不出来）；再点一下才放出下拉，
 *      两道动作才能改，连点两下也不会误改；改完随重绘自动收起（仍是已…就继续锁）
 *   ③ 未提交 / 无需 / 待确认 不锁，随时能改
 *   ④ 复核日历当天清单里的请假条确认按钮同样锁定
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8965, CDP = 8966;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sliplock-'));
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

    /* 0. 备数据：一条请假 + 一条加班 */
    const seed = await ev(`(async () => {
      let sid = (DATA.people[0] || {}).id || '';
      if (!sid) { sid = 'pe-lock'; DATA.people.push({ id: sid, name: '锁定测试员', status: 'active' }); save(); }
      const mk = async (date, title, leave) => {
        openPlanModal('', date, '', 'allday', leave ? 'leave' : '');
        await new Promise(r => setTimeout(r, 150));
        const f = document.getElementById('formPlan');
        f.elements['title'].value = title;
        if (leave) f.elements['leaveType'].value = 'annual';
        else { const cb = f.querySelector('input[name="ot"]'); cb.checked = true; refreshPlanOt(date); }
        const picker = f.querySelector('[data-person-picker]');
        if (picker) picker.insertAdjacentHTML('beforeend',
          '<input type="checkbox" name="staffIds" value="' + sid + '" checked hidden>');
        f.requestSubmit();
        await new Promise(r => setTimeout(r, 350));
      };
      await mk('2026-11-27', '锁定 · 年假体检', true);
      /* 加班那条直接落库：表单里同一天同一时段可能已有安排，走表单会撞「时段冲突」，
         这里要验的是台账里的锁定展示，不需要再验一遍排期表单。 */
      const oq = { id: 'pl-lock-ot', date: '2026-12-05', period: 'evening', title: '锁定 · 夜间割接',
        ot: true, otKind: 'restday', status: 'todo', staffIds: [sid], projectId: '', note: '' };
      DATA.plans.push(oq);
      save(); render();
      await new Promise(r => setTimeout(r, 200));
      const lq = DATA.plans.find(x => x.title === '锁定 · 年假体检');
      const got = DATA.plans.find(x => x.id === 'pl-lock-ot');
      return { leave: lq ? lq.id : '', ot: got ? got.id : '', otFlag: got ? !!got.ot : false,
        titles: DATA.plans.map(x => x.title).slice(-3).join('|'), sid: sid, people: DATA.people.length };
    })()`);
    check(!!seed.leave && !!seed.ot && seed.otFlag, '测试数据备好（请假 + 加班各一条）：' + JSON.stringify(seed));

    /* 1. 未确认时不是锁定态：照常是下拉 */
    const before = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'leave'; state.leaveMonth = '2026-11';
      state.leaveDim = 'list'; state.leaveKeyword = ''; state.leaveType = 'all'; state.leaveSlipFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const sel = document.querySelector('[data-leave-slip]');
      return { hasSel: !!sel, locked: document.querySelectorAll('.slip-cell.is-locked').length,
        lockChip: document.querySelectorAll('.slip-lock').length,
        visible: sel ? getComputedStyle(sel).display !== 'none' : false };
    })()`);
    check(before.hasSel && before.visible && before.locked === 0 && before.lockChip === 0,
      '待确认时仍是普通下拉，没有锁徽标：' + JSON.stringify(before));

    /* 2. 选「已提交」→ 锁定展示：徽标即按钮，下拉藏着但值还在 */
    const locked = await ev(`(async () => {
      const sel = document.querySelector('[data-leave-slip]');
      sel.value = 'yes';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 280));
      const q = DATA.plans.find(x => x.id === '${seed.leave}');
      const cell = document.querySelector('[data-slip-cell]');
      const chip = cell ? cell.querySelector('.slip-lock') : null;
      const sel2 = cell ? cell.querySelector('select') : null;
      return { rv: q.leaveRv, locked: cell ? cell.classList.contains('is-locked') : false,
        chip: chip ? chip.textContent.trim() : '', chipVis: chip ? getComputedStyle(chip).display !== 'none' : false,
        tag: chip ? chip.tagName : '', act: chip ? (chip.dataset.action || '') : '',
        kind: chip ? (chip.dataset.kind || '') : '',
        editBtn: cell ? !!cell.querySelector('.slip-edit-btn') : true,
        visBtns: cell ? Array.from(cell.querySelectorAll('button'))
          .filter(x => x.offsetParent !== null).length : -1,
        selInDom: !!sel2, selVal: sel2 ? sel2.value : '',
        selVis: sel2 ? getComputedStyle(sel2).display !== 'none' : true };
    })()`);
    check(locked.rv === 'yes' && locked.locked, '选「已提交」后这一格进入锁定态');
    check(/已提交/.test(locked.chip) && locked.chipVis && locked.tag === 'BUTTON' &&
      locked.act === 'slip-unlock' && locked.kind === 'leave' && !locked.editBtn && locked.visBtns === 1,
      '锁定后只有一枚「已提交」徽标，徽标本身就是解锁按钮（没有额外的「改」）：' + JSON.stringify(locked));
    check(locked.selInDom && locked.selVal === 'yes' && !locked.selVis,
      '下拉仍在 DOM 里（值仍是 yes）但被藏起来，滚轮不会误改：' + JSON.stringify(locked));

    /* 3. 第一下只解锁：徽标换成开锁色，下拉还不出来，数据一个字没动 */
    const half = await ev(`(async () => {
      const btn = document.querySelector('[data-slip-cell] .slip-lock');
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      const cell = document.querySelector('[data-slip-cell]');
      const sel = cell.querySelector('select');
      const chip = cell.querySelector('.slip-lock');
      const q = DATA.plans.find(x => x.id === '${seed.leave}');
      const ico = n => { const e = chip.querySelector(n); return e ? getComputedStyle(e).display !== 'none' : null; };
      return { unlocked: cell.classList.contains('is-unlocked'), open: cell.classList.contains('is-open'),
        selVis: sel ? getComputedStyle(sel).display !== 'none' : true,
        chipVis: chip ? getComputedStyle(chip).display !== 'none' : true,
        lockIco: ico('.slip-ico-lock'), unlockIco: ico('.slip-ico-unlock'),
        bg: chip ? getComputedStyle(chip).backgroundColor : '', title: chip ? chip.title : '',
        chipTxt: chip ? chip.textContent.trim() : '',
        rv: q.leaveRv, slip: leaveSlipOf(q) };
    })()`);
    check(half.unlocked && !half.open && !half.selVis && half.chipVis,
      '点第一下只解锁：下拉没出来，还是那枚徽标：' + JSON.stringify(half));
    check(!half.lockIco && half.unlockIco && /再点一下/.test(half.title),
      '解锁后徽标换成开锁图标、提示改成「再点一下」：' + half.title);
    check(/已提交/.test(half.chipTxt) && half.rv === 'yes' && half.slip === 'yes',
      '解锁只是展示层，结论没被改动：' + half.chipTxt);

    /* 3b. 解锁后点到别处：自己锁回去，避免「以为解锁了、过会儿点一下就改掉」 */
    const disarm = await ev(`(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await new Promise(r => setTimeout(r, 90));
      const cell = document.querySelector('[data-slip-cell]');
      const chip = cell.querySelector('.slip-lock');
      return { unlocked: cell.classList.contains('is-unlocked'),
        lockIco: getComputedStyle(chip.querySelector('.slip-ico-lock')).display !== 'none',
        title: chip.title };
    })()`);
    check(!disarm.unlocked && disarm.lockIco && /点一下解锁/.test(disarm.title),
      '解锁后点到别处会自动锁回去（不会留着「已解锁」状态等人误点）：' + JSON.stringify(disarm));

    /* 4. 再点一下：才放出下拉，徽标让位 */
    const unlocked = await ev(`(async () => {
      const btn = document.querySelector('[data-slip-cell] .slip-lock');
      btn.click();
      await new Promise(r => setTimeout(r, 90));
      btn.click();
      await new Promise(r => setTimeout(r, 120));
      const cell = document.querySelector('[data-slip-cell]');
      const sel = cell.querySelector('select');
      const chip = cell.querySelector('.slip-lock');
      const q = DATA.plans.find(x => x.id === '${seed.leave}');
      return { open: cell.classList.contains('is-open'),
        selVis: getComputedStyle(sel).display !== 'none',
        chipVis: chip ? getComputedStyle(chip).display !== 'none' : true,
        rv: q.leaveRv, slip: leaveSlipOf(q) };
    })()`);
    check(unlocked.open && unlocked.selVis && !unlocked.chipVis,
      '第二下才放出下拉，徽标让位：' + JSON.stringify(unlocked));
    check(unlocked.rv === 'yes' && unlocked.slip === 'yes', '两道动作之间结论始终没被改动');

    /* 5. 解锁后改回「未提交」→ 不再是锁定态 */
    const back = await ev(`(async () => {
      const sel = document.querySelector('[data-slip-cell] select');
      sel.value = 'no';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 280));
      const q = DATA.plans.find(x => x.id === '${seed.leave}');
      const sel2 = document.querySelector('[data-leave-slip]');
      return { rv: q.leaveRv, locked: document.querySelectorAll('.slip-cell.is-locked').length,
        selVis: sel2 ? getComputedStyle(sel2).display !== 'none' : false, val: sel2 ? sel2.value : '' };
    })()`);
    check(back.rv === 'no' && back.locked === 0 && back.selVis && back.val === 'no',
      '解锁后改「未提交」→ 恢复成可操作下拉：' + JSON.stringify(back));

    /* 5. 「无需提交 / 待确认」也不锁 —— 那是待办，不是结论 */
    const noneLock = await ev(`(async () => {
      const sel = document.querySelector('[data-leave-slip]');
      sel.value = 'none';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 260));
      const sel2 = document.querySelector('[data-leave-slip]');
      return { locked: document.querySelectorAll('.slip-cell.is-locked').length,
        selVis: sel2 ? getComputedStyle(sel2).display !== 'none' : false,
        rv: DATA.plans.find(x => x.id === '${seed.leave}').leaveRv };
    })()`);
    check(noneLock.rv === 'none' && noneLock.locked === 0 && noneLock.selVis,
      '选「无需提交」不锁，仍可继续改：' + JSON.stringify(noneLock));

    /* 6. 加班：已申请同样锁定，文字换成「已申请」 */
    const otLock = await ev(`(async () => {
      state.view = 'leave'; state.leaveTab = 'ot'; state.leaveMonth = '2026-12';
      state.leaveDim = 'list'; state.otApplyFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 250));
      const sel = document.querySelector('[data-ot-apply]');
      const visBefore = sel ? getComputedStyle(sel).display !== 'none' : false;
      sel.value = 'yes';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 280));
      const cell = document.querySelector('.leave-table [data-slip-cell]');
      const chip = cell ? cell.querySelector('.slip-lock') : null;
      const sel2 = cell ? cell.querySelector('select') : null;
      return { visBefore: visBefore, rv: DATA.plans.find(x => x.id === '${seed.ot}').otRv,
        chip: chip ? chip.textContent.trim() : '', locked: !!cell,
        selVis: sel2 ? getComputedStyle(sel2).display !== 'none' : true };
    })()`);
    check(otLock.visBefore && otLock.rv === 'yes', '加班明细先给下拉，选「已申请」后落库');
    check(otLock.locked && /已申请/.test(otLock.chip) && !otLock.selVis,
      '「已申请」也锁定展示，字面用自己的说法：' + otLock.chip);

    /* 7. 复核日历当天清单：请假条按钮同样锁定 */
    const modal = await ev(`(async () => {
      applyLeaveSlip('${seed.leave}', 'yes');
      await new Promise(r => setTimeout(r, 200));
      openReviewDayModal('2026-11-27');
      await new Promise(r => setTimeout(r, 200));
      const cell = document.querySelector('.rv-day-table [data-slip-cell]');
      const chip = cell ? cell.querySelector('.slip-lock') : null;
      const grp = cell ? cell.querySelector('.rv-day-slip') : null;
      const btns = grp ? grp.querySelectorAll('.btn').length : 0;
      return { hasCell: !!cell, chip: chip ? chip.textContent.trim() : '',
        grpVis: grp ? getComputedStyle(grp).display !== 'none' : true, btns: btns };
    })()`);
    check(modal.hasCell && /已提交/.test(modal.chip) && !modal.grpVis && modal.btns === 4,
      '当天清单里已提交 → 徽标锁定，四个按钮藏着：' + JSON.stringify(modal));

    const modalOpen = await ev(`(async () => {
      const btn = document.querySelector('.rv-day-table [data-slip-cell] .slip-lock');
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 120));
      const cell = document.querySelector('.rv-day-table [data-slip-cell]');
      const grp = cell.querySelector('.rv-day-slip');
      const halfOn = { unlocked: cell.classList.contains('is-unlocked'),
        grpVis: getComputedStyle(grp).display !== 'none' };
      btn.click();
      await new Promise(r => setTimeout(r, 150));
      return { clicked: !!btn, halfUnlocked: halfOn.unlocked, halfGrpVis: halfOn.grpVis,
        grpVis: getComputedStyle(grp).display !== 'none' };
    })()`);
    check(modalOpen.clicked && modalOpen.halfUnlocked && !modalOpen.halfGrpVis && modalOpen.grpVis,
      '弹窗里也是第一下只解锁、第二下才把四个结论按钮放回来：' + JSON.stringify(modalOpen));

    const modalSet = await ev(`(async () => {
      const b = document.querySelector('.rv-day-table [data-action="review-day-leave"][data-value="no"]');
      b.click();
      await new Promise(r => setTimeout(r, 320));
      const q = DATA.plans.find(x => x.id === '${seed.leave}');
      return { rv: q.leaveRv, chip: document.querySelectorAll('.rv-day-table .slip-lock').length };
    })()`);
    check(modalSet.rv === 'no' && modalSet.chip === 0,
      '在弹窗里改「未提交」→ 落库且不再锁定：' + JSON.stringify(modalSet));

    /* 8. 明细页脚有口径说明，别让人以为改不回去 */
    const hint = await ev(`(async () => {
      closeModal({ hard: true });
      state.view = 'leave'; state.leaveTab = 'leave'; state.leaveMonth = '2026-11';
      state.leaveSlipFilter = 'all'; render();
      await new Promise(r => setTimeout(r, 220));
      const bars = Array.from(document.querySelectorAll('.hint-bar')).map(x => x.textContent).join(' | ');
      return { hasHint: /锁定展示的结论/.test(bars), twoStep: /再点一下才放回下拉/.test(bars), txt: bars.slice(0, 90) };
    })()`);
    check(hint.hasHint && hint.twoStep, '台账页脚说明「已提交 / 已申请」锁定、且要点两下才改：' + hint.txt);
    await ev(`DB.flush()`);
    check(consoleErrors.length === 0, '页面无未捕获异常' + (consoleErrors.length ? '：' + consoleErrors[0] : ''));
  } catch (e) {
    fail++;
    console.log('FAIL  测试中断：' + (e && e.message));
  } finally {
    cleanup();
    console.log('\n锁定展示 E2E：' + pass + ' 通过 / ' + fail + ' 失败');
    process.exit(fail ? 1 : 0);
  }
})();
