/* 点击动作注册表的结构守卫（静态检查，不起浏览器）
 *
 * 背景：bindEvents 里原来有一个 1561 行 / 328 个 case 的 switch(a)，所有按钮、
 * 菜单项、行内操作都挤在那里。拆成 clickactions.js 后，这里守住三件事：
 *   1. 分发不再退回大 switch；
 *   2. 注册表规模与动作名格式没有意外变化（漏注册会让按钮静默失效，最难查）；
 *   3. index.html 里 clickactions.js 必须排在 app.js 之前。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const app = read('app.js');
const actions = read('clickactions.js');
const html = read('index.html');

/* ---------- 1. app.js 不再有动作大 switch ---------- */
check(!/switch \(a\) \{/.test(app), 'app.js 里不再有 switch (a) 动作分发');
check(/window\.CLICK_ACTIONS/.test(app), 'app.js 通过 window.CLICK_ACTIONS 取处理函数');
check(/await runAction\(\{ el: el, id: id, a: a, e: e \}\)/.test(app),
  '分发把 el / id / a / e 传给处理函数');

/* ---------- 2. 注册表本身 ---------- */
const names = [...actions.matchAll(/^ {2}def\(\[([^\]]*)\],/gm)]
  .flatMap(m => m[1].split(',').map(s => s.trim()).filter(s => /^'[^']+'$/.test(s)).map(s => s.slice(1, -1)));
check(names.length >= 328, '注册动作不少于拆分时的 328 个：实际 ' + names.length);
check(new Set(names).size === names.length, '动作名没有重复注册');
check(names.every(n => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n)),
  '动作名统一是 kebab-case：' + names.filter(n => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(n)).slice(0, 5).join(', '));

/* 每个处理函数都是 async：分发处会 await，同步函数也能跑，但统一 async 更不容易踩坑 */
const defs = [...actions.matchAll(/def\(\[[^\]]*\], (async )?\(__ctx\) =>/g)];
check(defs.length === names.length, '每个动作都有对应处理函数：' + defs.length + ' / ' + names.length);
check(defs.every(d => d[1]), '处理函数统一是 async');

/* 处理函数只能依赖全局，不能依赖调用现场：__ctx 里只有 el / id / a / e */
const ctxDecls = [...actions.matchAll(/const \{ ([^}]*) \} = __ctx;/g)].map(m => m[1]);
const allowed = new Set(['el', 'id', 'a', 'e']);
const bad = ctxDecls.flatMap(d => d.split(',').map(s => s.trim())).filter(n => n && !allowed.has(n));
check(bad.length === 0, '从 __ctx 取的字段只有 el / id / a / e：' + (bad.join(', ') || '无'));

/* 已经全部改成 return，残留 break 说明有 case 没转干净 */
check(!/\bbreak;/.test(actions), 'clickactions.js 里没有残留的 switch 式 break');

/* ---------- 3. 加载顺序 ---------- */
const iActions = html.indexOf('clickactions.js');
const iApp = html.indexOf('app.js?v=');
check(iActions > 0, 'index.html 引入 clickactions.js');
check(iActions > 0 && iApp > 0 && iActions < iApp, 'clickactions.js 在 app.js 之前加载（' + iActions + ' < ' + iApp + '）');

/* ---------- 4. 抽样：常用动作确实注册了 ---------- */
const must = ['row-more', 'open-issue', 'resolve-log', 'close-modal', 'schedule-log',
  'edit-log-from-issue', 'delete-log', 'toggle-log-form', 'subtask-toggle', 'confirm-ok'];
const missing = must.filter(n => names.indexOf(n) < 0);
check(missing.length === 0, '常用动作都在注册表里：缺 ' + (missing.join(', ') || '无'));

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
