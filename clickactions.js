/* ============================================================================
 * clickactions.js —— 点击动作注册表
 *
 * 原来 bindEvents 里有一个 1561 行 / 328 个 case 的 switch (a)，所有按钮、菜单项、
 * 表格行内操作都挤在那里：加一个动作要滚到中间找空位，改一个动作要避开周围几十个
 * 不相干的 case，冲突几乎必然。
 *
 * 现在每个动作就是一个具名处理函数，靠 def([...], fn) 注册；处理函数本身按视图
 * 分散在 actions-*.js（工作安排、问题、评审结算、项目、资产、数据、企微、外壳）。
 * 本文件只留注册表内核。分发在 app.js 的点击监听里：取 data-action → 查注册表 → await。
 *
 * 约定：
 *   - 处理函数收到 ctx = { el, id, a, e }：el 是带 data-action 的元素、id 是
 *     el.dataset.id、a 是动作名、e 是原始点击事件；
 *   - 原来 case 里的 break 已等价改写为 return（跳出处理函数）；
 *   - 处理函数只依赖模块级全局（DATA / state / render / toast …），不依赖调用现场；
 *   - 新增动作：在对应的 actions-*.js 里加一条 def([...], async (ctx) => { ... })，
 *     不要在 app.js 里写分支；
 *   - 加载顺序：本文件 → actions-*.js → app.js。
 * ============================================================================ */
(function () {
  'use strict';

  /* 328 个动作分散在 actions-*.js，这里只保留注册表本身。
   * 各分组文件通过 window.defClickAction 注册，必须先于它们加载。 */
  const A = Object.create(null);
  function def(names, fn) {
    names.forEach(n => { A[n] = fn; });
    return fn;
  }

  window.CLICK_ACTIONS = A;
  window.defClickAction = def;
})();
