/* 点击动作注册表的结构守卫（静态检查，不起浏览器）
 *
 * 背景：bindEvents 里原来有一个 1561 行 / 328 个 case 的 switch(a)，所有按钮、
 * 菜单项、行内操作都挤在那里。拆成「注册表内核 + 按视图分组」后，这里守住四件事：
 *   1. 分发不再退回大 switch；
 *   2. 注册表规模与动作名格式没有意外变化（漏注册会让按钮静默失效，最难查）；
 *   3. index.html 里 clickactions.js 与 actions-*.js 都排在 app.js 之前，
 *      且磁盘上新增的分组文件没有忘记引入；
 *   4. 分组文件不会重新长成一个巨型文件（否则拆分就白做了）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const app = read('app.js');
const kernel = read('clickactions.js');
const html = read('index.html');

const groupFiles = fs.readdirSync(ROOT).filter(f => /^actions-[a-z]+\.js$/.test(f)).sort();
const groups = groupFiles.map(f => ({ file: f, text: read(f) }));
const all = [kernel].concat(groups.map(g => g.text)).join('\n');

/* ---------- 1. app.js 不再有动作大 switch ---------- */
check(!/switch \(a\) \{/.test(app), 'app.js 里不再有 switch (a) 动作分发');
check(/window\.CLICK_ACTIONS/.test(app), 'app.js 通过 window.CLICK_ACTIONS 取处理函数');
check(/await runAction\(\{ el: el, id: id, a: a, e: e \}\)/.test(app),
  '分发把 el / id / a / e 传给处理函数');

/* ---------- 2. 注册表本身 ---------- */
const names = [...all.matchAll(/^ {2}def\(\[([^\]]*)\],/gm)]
  .flatMap(m => m[1].split(',').map(s => s.trim()).filter(s => /^'[^']+'$/.test(s)).map(s => s.slice(1, -1)));
check(names.length >= 328, '注册动作不少于拆分时的 328 个：实际 ' + names.length);
check(new Set(names).size === names.length, '动作名没有重复注册');
check(names.every(n => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(n)),
  '动作名统一是 kebab-case：' + names.filter(n => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(n)).slice(0, 5).join(', '));

/* 每个处理函数都是 async：分发处会 await，同步函数也能跑，但统一 async 更不容易踩坑 */
const defs = [...all.matchAll(/^ {2}def\(\[[^\]]*\], (async )?\(__ctx\) =>/gm)];
check(defs.length === names.length, '每个动作都有对应处理函数：' + defs.length + ' / ' + names.length);
check(defs.every(d => d[1]), '处理函数统一是 async');

/* 处理函数只能依赖全局，不能依赖调用现场：__ctx 里只有 el / id / a / e */
const ctxDecls = [...all.matchAll(/const \{ ([^}]*) \} = __ctx;/g)].map(m => m[1]);
const allowed = new Set(['el', 'id', 'a', 'e']);
const badCtx = ctxDecls.flatMap(d => d.split(',').map(s => s.trim())).filter(n => n && !allowed.has(n));
check(badCtx.length === 0, '从 __ctx 取的字段只有 el / id / a / e：' + (badCtx.join(', ') || '无'));

/* 已经全部改成 return，残留 break 说明有 case 没转干净 */
check(!/\bbreak;/.test(all), '动作文件里没有残留的 switch 式 break');

/* ---------- 3. 内核与分组的边界 ---------- */
check(/window\.CLICK_ACTIONS = A;/.test(kernel) && /window\.defClickAction = def;/.test(kernel),
  'clickactions.js 导出注册表与 defClickAction');
check(!/^ {2}def\(\[/m.test(kernel), 'clickactions.js 只剩内核，处理函数都搬到了 actions-*.js');
check(kernel.split('\n').length < 60, '内核保持精简：' + kernel.split('\n').length + ' 行');
check(groups.length >= 8, '按视图分组的文件数：' + groups.length);
groups.forEach(g => check(/const def = window\.defClickAction;/.test(g.text),
  g.file + ' 统一从内核取 def'));
check(/^ {2}def\(\[/m.test(all) && !/^ {2}def\(\[/m.test(kernel), '动作只注册在分组文件里');

/* 单个分组文件不许重新长成巨型文件 */
const fat = groups.filter(g => g.text.split('\n').length > 650);
check(fat.length === 0, '没有分组文件超过 650 行：' + (fat.map(g => g.file + '(' + g.text.split('\n').length + ')').join(', ') || '无'));

/* ---------- 4. 加载顺序 ---------- */
const iKernel = html.indexOf('clickactions.js');
const iApp = html.indexOf('app.js?v=');
check(iKernel > 0, 'index.html 引入 clickactions.js');
check(iKernel > 0 && iApp > 0 && iKernel < iApp, 'clickactions.js 在 app.js 之前加载（' + iKernel + ' < ' + iApp + '）');

const notLoaded = groups.filter(g => html.indexOf(g.file) < 0).map(g => g.file);
check(notLoaded.length === 0, '磁盘上的分组文件都已在 index.html 引入：缺 ' + (notLoaded.join(', ') || '无'));

const afterApp = groups.filter(g => html.indexOf(g.file) > html.indexOf('app.js?v=')).map(g => g.file);
check(afterApp.length === 0, '分组文件都排在 app.js 之前：' + (afterApp.join(', ') || '无'));

const firstGroup = Math.min(...groups.map(g => html.indexOf(g.file)).filter(i => i > 0));
check(iKernel < firstGroup, '内核排在第一个分组文件之前（' + iKernel + ' < ' + firstGroup + '）');

/* ---------- 5. 抽样：常用动作确实注册了 ---------- */
const must = ['row-more', 'open-issue', 'resolve-log', 'close-modal', 'schedule-log',
  'edit-log-from-issue', 'delete-log', 'log-follow-open', 'subtask-toggle', 'confirm-ok',
  'pf-save', 'wecom-table-push', 'stage-advance', 'review-confirm', 'backup-now', 'knmd-sync'];
const missing = must.filter(n => names.indexOf(n) < 0);
check(missing.length === 0, '常用动作都在注册表里：缺 ' + (missing.join(', ') || '无'));

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
