/* 遗留说明的解析口径：一条一行，可以带 [问题] / [待办] 前缀，也容忍 Markdown 符号
 *
 * 这段逻辑决定「登记到遗留区的那一行」进待办列表还是进问题列表，以前只被 e2e 间接覆盖，
 * 前缀写错（例如「问题:」「【待办】」）就会悄悄归成待办。这里把口径钉住。
 */
'use strict';
const path = require('path');
const { parseLeftEntry } = require(path.join(__dirname, '..', 'planfeedback.js'));

let pass = 0, fail = 0;
const check = (ok, msg, extra) => {
  if (ok) { pass++; console.log('PASS  ' + msg); }
  else { fail++; console.log('FAIL  ' + msg + (extra ? '  →  ' + JSON.stringify(extra) : '')); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(eq(parseLeftEntry('[问题] 现场没信号'), { title: '现场没信号', kind: 'issue' }), '[问题] 前缀归到问题');
check(eq(parseLeftEntry('【待办】：补验收单'), { title: '补验收单', kind: 'todo' }), '【待办】：全角括号 + 冒号');
check(eq(parseLeftEntry('问题：A'), { title: 'A', kind: 'issue' }), '「问题：」无括号也识别');
check(eq(parseLeftEntry('待办: B'), { title: 'B', kind: 'todo' }), '「待办:」半角冒号也识别');
check(eq(parseLeftEntry('  待办：C  '), { title: 'C', kind: 'todo' }), '前后空格不影响前缀识别');

check(eq(parseLeftEntry('普通一条', 'issue'), { title: '普通一条', kind: 'issue' }), '没有前缀时沿用调用方给的默认类型（问题）');
check(eq(parseLeftEntry('普通一条', 'todo'), { title: '普通一条', kind: 'todo' }), '没有前缀时沿用调用方给的默认类型（待办）');
check(parseLeftEntry('普通一条').kind === 'todo', '默认类型缺省是待办');

check(eq(parseLeftEntry('- [ ] 带复选框'), { title: '带复选框', kind: 'todo' }), 'Markdown 复选框剥掉');
check(eq(parseLeftEntry('- 列表项'), { title: '列表项', kind: 'todo' }), '列表符号剥掉');
check(eq(parseLeftEntry('1. 编号项'), { title: '编号项', kind: 'todo' }), '有序列表编号剥掉');
check(eq(parseLeftEntry('3、顿号编号'), { title: '顿号编号', kind: 'todo' }), '顿号编号剥掉');
check(eq(parseLeftEntry('## 标题'), { title: '标题', kind: 'todo' }), '标题井号剥掉');
check(eq(parseLeftEntry('**加粗**'), { title: '加粗', kind: 'todo' }), '首尾加粗星号剥掉');

check(eq(parseLeftEntry(''), { title: '', kind: 'todo' }), '空串返回空标题，不抛');
check(eq(parseLeftEntry(null), { title: '', kind: 'todo' }), 'null / undefined 也安全');
check(eq(parseLeftEntry('[问题]'), { title: '', kind: 'issue' }), '只有前缀没有内容：类型仍按前缀走，标题为空');

/* 前缀区分：同一段文本换前缀，类型必须跟着变，标题内容不变 */
const a = parseLeftEntry('[问题] 同一条');
const b = parseLeftEntry('[待办] 同一条');
check(a.kind === 'issue' && b.kind === 'todo' && a.title === b.title, '同一句话只靠前缀决定进问题还是待办');

/* 前缀后面直接顶文字（没有冒号 / 空格）也要吃掉前缀 */
check(parseLeftEntry('[待办]直接写').title === '直接写', '前缀后直接接正文');

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
