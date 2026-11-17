/* ============================================================
   浮动提示（自绘 tooltip）
   ------------------------------------------------------------
   原生 title 的问题：延迟 1 秒、样式写死成系统白/黑框、多行糊成一坨、
   小图标上出现时还会遮住旁边的内容。这里统一接管：

   - 悬停 180ms 出现，键盘 Tab 聚焦也能看到（触屏不出）
   - 深色卡片 + 箭头，上/下自动翻转，贴边自动夹紧，箭头始终指向元素
   - 多行（title 里用 \n 分隔）按行显示，带引导点
   - 文案里的 Ctrl+K / Alt+Z / Esc 自动渲染成键帽
   - 删除 / 清空 这类危险操作，左侧带一条红色竖条
   - 元素带 data-tip 时优先用它；原生 title 会在首次悬停时自动迁移成
     data-tip，并顺手补 aria-label，屏幕阅读器仍有描述
   ============================================================ */
(function () {
  'use strict';
  if (window.Tip) return;

  var DELAY = 180;     /* 悬停多久出现，比原生 1s 快，又不会扫过就闪 */
  var GAP = 9;         /* 与元素之间的空隙 */
  var EDGE = 10;       /* 离视口边缘的最小距离 */

  var box = null, bodyEl = null, arrowEl = null;
  var host = null, timer = 0, hideTimer = 0;

  /* ---------- 文本处理 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* 文案里的快捷键：Ctrl+K / Alt+Z / Ctrl+Shift+Enter / Esc / Enter / Tab */
  function fmtLine(line) {
    return esc(line)
      .replace(/(^|[\s(（【])((?:Ctrl|Alt|Shift|Cmd)\+(?:Shift\+)?[A-Za-z0-9]+)(?=$|[\s)）】,，。])/g, '$1<kbd>$2</kbd>')
      .replace(/(^|[\s(（【])(Esc|Enter|Tab)(?=$|[\s)）】,，。])/g, '$1<kbd>$2</kbd>');
  }

  function toneOf(t) {
    if (/删除|清空|重置|覆盖|不可恢复|移除/.test(t)) return 'danger';
    if (/未保存|未闭环|注意|提醒/.test(t)) return 'warn';
    return '';
  }

  /* ---------- 取文案：title → data-tip ----------
     每次都先看 title：有些按钮的文案是动态的（放大↔还原），
     只在第一次读 data-tip 的话会一直显示旧的那句。 */
  function readTip(el) {
    var t;
    if (el.hasAttribute('title')) {
      t = el.getAttribute('title');
      el.removeAttribute('title');       /* 拆掉原生提示，否则会和我们的一起冒出来 */
      if (t) el.setAttribute('data-tip', t);
      else el.removeAttribute('data-tip');
      if (t && !el.textContent.trim() && !el.getAttribute('aria-label')) {
        el.setAttribute('aria-label', t);
      }
    } else {
      t = el.getAttribute('data-tip');
    }
    return String(t == null ? '' : t).replace(/\s+$/, '');
  }

  /* 找当前鼠标下的提示源：从最近的祖先开始找，子元素自己的提示优先 */
  function hostOf(node) {
    if (!node || node.nodeType !== 1) return null;
    var el = node.closest('[data-tip], [title]');
    if (!el) return null;
    if (box && (el === box || box.contains(el))) return null;
    return el;
  }

  /* ---------- 节点 ---------- */
  function ensure() {
    if (box) return;
    box = document.createElement('div');
    box.className = 'tip';
    box.setAttribute('role', 'tooltip');
    box.innerHTML = '<span class="tip-arrow"></span><div class="tip-body"></div>';
    document.body.appendChild(box);
    bodyEl = box.querySelector('.tip-body');
    arrowEl = box.querySelector('.tip-arrow');
  }

  function render(text) {
    var items = splitLines(text);
    if (!items.length) return false;
    bodyEl.innerHTML = items.map(function (it) {
      if (typeof it === 'string') return '<div class="tip-line">' + fmtLine(it) + '</div>';
      return '<div class="tip-line is-act">' + fmtLine(it.act) + '</div>';
    }).join('');
    box.classList.toggle('is-multi', items.length > 1);
    var tone = toneOf(text);
    if (tone) box.setAttribute('data-tone', tone); else box.removeAttribute('data-tone');
    return true;
  }

  /* 长句拆行：读起来是清单，不是一坨
     - 「，点击…」这类动作尾巴单独一行、弱化显示
     - 用 · 串起来的多个字段太长时，一行一段 */
  function splitLines(text) {
    var out = [];
    text.split(/\n+/).forEach(function (raw) {
      var s = String(raw).replace(/\s+$/, '').trim();
      if (!s) return;
      var m = s.match(/^(.*?)[，,]\s*(点击[^，。；]*)$/);
      if (m && m[1].length >= 10) {
        out.push(m[1]);
        out.push({ act: m[2] });
        return;
      }
      /* 单独一行的「点击…」也当动作行 */
      if (/^点击/.test(s) && s.length <= 22) { out.push({ act: s }); return; }
      var parts = s.split(' · ');
      if (s.length > 34 && parts.length >= 3) {
        parts.forEach(function (p) { if (p.trim()) out.push(p.trim()); });
        return;
      }
      out.push(s);
    });
    return out;
  }

  /* ---------- 定位 ---------- */
  function place() {
    if (!host || !box) return;
    var r = host.getBoundingClientRect();
    if (!r.width && !r.height) { hide(); return; }

    /* 先归零再量：fixed 元素的收缩宽度会受 left 影响 */
    box.style.left = '0px';
    box.style.top = '0px';
    var w = box.offsetWidth, h = box.offsetHeight;

    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var p = host.getAttribute('data-tip-place') || 'top';

    /* 空间不够就翻到另一边 */
    if (p === 'top' && r.top - h - GAP < EDGE) {
      p = (r.bottom + h + GAP <= vh - EDGE) ? 'bottom' : 'top';
    } else if (p === 'bottom' && r.bottom + h + GAP > vh - EDGE) {
      p = (r.top - h - GAP >= EDGE) ? 'top' : 'bottom';
    }

    var x, y;
    if (p === 'left' || p === 'right') {
      x = p === 'left' ? r.left - w - GAP : r.right + GAP;
      y = r.top + r.height / 2 - h / 2;
    } else {
      x = r.left + r.width / 2 - w / 2;
      y = p === 'top' ? r.top - h - GAP : r.bottom + GAP;
    }

    /* 贴边夹紧 */
    x = Math.min(Math.max(EDGE, x), Math.max(EDGE, vw - w - EDGE));
    y = Math.min(Math.max(EDGE, y), Math.max(EDGE, vh - h - EDGE));

    box.style.left = Math.round(x) + 'px';
    box.style.top = Math.round(y) + 'px';
    box.setAttribute('data-place', p);

    /* 箭头对准元素中心（夹紧后也跟着偏移，不会指歪） */
    if (p === 'left' || p === 'right') {
      var ay = Math.min(Math.max(14, r.top + r.height / 2 - y), Math.max(14, h - 14));
      arrowEl.style.left = '';
      arrowEl.style.top = Math.round(ay) + 'px';
    } else {
      var ax = Math.min(Math.max(16, r.left + r.width / 2 - x), Math.max(16, w - 16));
      arrowEl.style.top = '';
      arrowEl.style.left = Math.round(ax) + 'px';
    }
  }

  /* ---------- 显示 / 隐藏 ---------- */
  function show(el, instant) {
    ensure();
    var text = readTip(el);
    if (!text) return;

    clearTimeout(timer);
    clearTimeout(hideTimer);
    host = el;

    if (!render(text)) { hide(); return; }

    if (box.classList.contains('is-in')) { place(); return; }

    timer = setTimeout(function () {
      if (!host || host !== el || !host.isConnected) return;
      place();
      box.classList.add('is-in');
    }, instant ? 0 : DELAY);
  }

  function hide() {
    clearTimeout(timer);
    clearTimeout(hideTimer);
    host = null;
    if (box) box.classList.remove('is-in');
  }
  function hideSoon() {
    if (!host) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 60);
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch') return;
    var el = hostOf(e.target);
    if (!el) return;
    if (el === host) return;
    show(el, false);
  }, true);

  document.addEventListener('pointerout', function (e) {
    if (e.pointerType === 'touch') return;
    if (!host) return;
    var to = e.relatedTarget;
    if (to && host.contains(to)) return;
    hideSoon();
  }, true);

  /* 键盘聚焦：只有 :focus-visible（Tab 走查）才出，鼠标点按钮不会闪 */
  document.addEventListener('focusin', function (e) {
    var el = hostOf(e.target);
    if (!el) return;
    var kb = true;
    try { kb = el.matches(':focus-visible'); } catch (_) { /* 老浏览器就当键盘 */ }
    if (kb) show(el, true);
  }, true);
  document.addEventListener('focusout', hide, true);

  /* 一滚就走：fixed 定位不会跟着元素跑，留着就是错位 */
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', function () {
    if (box && box.classList.contains('is-in')) place();
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hide();
  }, true);

  window.Tip = {
    hide: hide,
    refresh: function () { if (host && box && box.classList.contains('is-in')) place(); }
  };
})();
