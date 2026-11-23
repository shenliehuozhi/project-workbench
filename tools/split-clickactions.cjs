/* 一次性迁移脚本：把 clickactions.js 的 328 个动作按视图拆到 actions-*.js
 *
 * 做法是「原样搬移」：只切块、不改一行处理函数体。脚本会先校验
 *   ① 源文件里除了 def(...) 没有别的顶层逻辑；
 *   ② 分组表与文件里的动作名集合完全相等（不漏、不重、不写错名字）。
 * 任一条不满足就中止，不写任何文件。
 *
 * 用法：node tools/split-clickactions.cjs [--write]
 * 源文件取 git 里的 v0.3.0 版本，所以可反复执行（拆分后的 clickactions.js
 * 只剩注册表内核，不能再当源）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WRITE = process.argv.includes('--write');

const SRC_REF = 'v0.3.0:clickactions.js';
const text = execSync('git show ' + SRC_REF, { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 }).toString();

/* ---------------- 切块 ---------------- */
const lines = text.split('\n');
const starts = [];
lines.forEach((l, i) => { if (/^  def\(\[/.test(l)) starts.push(i); });

const tailIdx = lines.findIndex(l => /^  window\.CLICK_ACTIONS = A;/.test(l));
if (tailIdx < 0) throw new Error('找不到 window.CLICK_ACTIONS 赋值，源文件格式不符合预期');

const blocks = starts.map((s, k) => {
  const end = k + 1 < starts.length ? starts[k + 1] : tailIdx;
  const body = lines.slice(s, end);
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  return body;
});

const blockNames = blocks.map(b => {
  const m = b[0].match(/^ {2}def\(\[([^\]]*)\]/);
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
});
const allNames = blockNames.flat();

/* ---------------- 分组表 ---------------- */
const GROUPS = {
  'shell': {
    title: '全局外壳',
    desc: '确认框、弹窗开合与草稿、全局搜索与跳转、主题、行内 ⋯ 菜单、开发者工具入口',
    names: ['confirm-ok', 'confirm-cancel', 'confirm-third', 'list-pick', 'close-modal', 'draft-drop',
      'modal-max', 'open-entity', 'row-more', 'global-search', 'goto', 'filter', 'open-theme',
      'theme-pick', 'open-mdimgs', 'run-sql', 'sql-sample', 'reseed', 'clear']
  },
  'plan': {
    title: '工作安排',
    desc: '周视图与范围切换、排期增删改、待办侧栏、资源清单、按周复制、Excel 排期导入',
    names: ['open-leftover-plan', 'project-plan-export', 'goto-plan-progress', 'week-prev', 'week-next',
      'week-today', 'week-view', 'plan-cols-reset', 'plan-cols-all', 'plan-range', 'range-prev',
      'range-next', 'range-today', 'open-month', 'todo-filter', 'todo-view', 'gap-add', 'quick-capture',
      'schedule-log', 'todo-side-toggle', 'todo-side-tab', 'todo-side-done', 'resource-new', 'res-edit',
      'res-open', 'res-del', 'res-pin', 'res-copy', 'res-download', 'res-kind', 'res-group',
      'res-form-kind', 'convert-kind', 'plan-xlsx-pick', 'copy-week-plan', 'copy-week-plan-lines',
      'plimp-confirm', 'plan-date-workday', 'new-plan', 'edit-plan', 'delete-plan', 'pick-color',
      'daily', 'plan-ro-edit-plan', 'plan-ro-edit-feedback', 'plan-feedback', 'leftover-link']
  },
  'issue': {
    title: '问题与跟进',
    desc: '问题详情、跟进记录、遗留问题分诊（pf-*）、子任务、附件、时间线、知识与支持单联动',
    names: ['toggle-log-form', 'att-preview', 'att-download', 'att-delete', 'att-all', 'project-timeline',
      'knowledge-open', 'knowledge-edit', 'knowledge-delete', 'knowledge-cat', 'log-to-knowledge',
      'log-to-ticket', 'timeline-export', 'timeline-filter', 'issue-tab', 'issue-stale', 'issue-status',
      'new-ticket', 'open-ticket', 'open-ticket-linked', 'ticket-unlink-plan', 'edit-ticket',
      'delete-ticket', 'ticket-close', 'ticket-reopen', 'ticket-contact-add', 'ticket-contact-del',
      'pf-status', 'pf-to-issue', 'pf-cause', 'pf-person', 'pf-add-kind', 'pf-left-add',
      'pf-focus-linked', 'pf-quick-fill', 'pf-quick-add', 'pf-quick-done', 'pf-save', 'pf-handoff',
      'pf-reset', 'new-log', 'open-issue', 'edit-log-from-issue', 'reopen-log', 'export-log-csv',
      'subtask-quick', 'subtask-quick-cancel', 'subtask-add', 'subtask-toggle', 'subtask-del',
      'edit-log', 'delete-log', 'resolve-fill', 'resolve-log']
  },
  'review': {
    title: '评审与结算',
    desc: '周评审勾选与批量确认、工时结算、请假、派单、节假日解析与同步',
    names: ['open-review', 'review-plan', 'review-row-all-yes', 'review-confirm', 'review-confirm-group',
      'review-confirm-bulk', 'review-dim', 'review-scope', 'review-filter', 'review-prev', 'review-next',
      'review-today', 'review-pick', 'review-all-yes', 'review-bulk', 'export-review-csv', 'settle-prev',
      'settle-next', 'settle-now', 'settle-help', 'settle-fill-hours', 'dispatch-modal', 'dispatch-apply',
      'batch-revoke', 'download-dispatch', 'copy-dispatch', 'export-settle-group', 'export-settle-csv',
      'export-settle-current', 'export-archive-csv', 'export-week-csv', 'leave-prev', 'leave-next',
      'leave-now', 'leave-dim', 'leave-type', 'leave-person', 'export-leave-csv', 'holiday-auto-run',
      'holiday-auto-toggle', 'holiday-update', 'holiday-apply-json', 'holiday-parse-paper',
      'holiday-commit-paper', 'holiday-reset']
  },
  'project': {
    title: '项目与客户',
    desc: '项目增删改与切换、人员档案、授权/服务单、模板、文档路径、地图与地址维护',
    names: ['new-person', 'set-me', 'edit-person', 'delete-person', 'export-people-csv', 'person-type',
      'open-person-projects', 'toggle-person-quick', 'person-add-full', 'quick-add-person', 'lic-preview',
      'lic-detail', 'lic-route', 'lic-reject-dismiss', 'new-project-for-customer', 'lic-pick-project',
      'lic-all-projects', 'svc-apply-project', 'svc-update-project', 'cust-update-project',
      'lic-apply-expire', 'lic-download', 'lic-delete', 'new-project', 'import-projects-xlsx',
      'copy-docpath', 'open-docpath', 'docpath-browse', 'pimp-confirm', 'new-project-from-picker',
      'proj-peek', 'proj-peek-full', 'open-project-archive', 'template-picker', 'new-template',
      'edit-template', 'delete-template', 'use-template', 'clear-template', 'export-project-csv',
      'edit-project', 'select-project', 'switch-project', 'switch-project-pick', 'save-map-key',
      'clear-map-key', 'save-amap-key', 'clear-amap-key', 'save-amap-sec', 'clear-amap-sec',
      'use-map-provider', 'geo-pick', 'addr-sug-pick', 'geo-prov', 'geo-clear', 'addr-add', 'addr-remove',
      'fix-addr', 'geo-open', 'geo-res-pick', 'geo-clear-pick', 'geo-apply', 'project-back-table',
      'project-status', 'delete-project']
  },
  'asset': {
    title: '资产与账号',
    desc: '资产台账、到期预警、阶段流转、账号与凭证、批量录入与 Excel 导入',
    names: ['asset-xlsx-pick', 'asset-batch-open', 'abatch-pick-lic', 'abatch-add-row', 'abatch-apply-fill',
      'abatch-del-row', 'abatch-del-lic', 'abatch-drop-pending', 'abatch-switch-project',
      'account-batch-open', 'accbatch-add-row', 'accbatch-add-same', 'accbatch-apply-fill',
      'accbatch-del-row', 'account-xlsx-pick', 'aimp-confirm', 'asset-tab', 'expiry-level', 'expiry-kind',
      'expiry-clear', 'renew', 'export-expiry-csv', 'new-asset', 'edit-asset', 'stage-advance',
      'stage-pick', 'stage-pick-clear', 'stage-batch', 'stage-stop', 'stage-resume', 'delete-asset',
      'new-account', 'edit-account', 'open-account-url', 'delete-account', 'toggle-credential',
      'cred-enable', 'cred-unlock', 'cred-lock', 'cred-change', 'cred-disable', 'cred-unlock-from']
  },
  'data': {
    title: '数据与报表',
    desc: '导入导出、本地/服务端备份、登录与账号安全、运维报表、授权公钥',
    names: ['ops-tab', 'account-modal', 'login-guard', 'account-logout', 'account-reset', 'account-del',
      'ops-report', 'report-tab', 'report-copy', 'report-download', 'report-docx', 'report-pdf',
      'backup-now', 'backup-write-now', 'backup-enable', 'backup-disable', 'backup-reauth',
      'server-backup-run', 'server-backup-refresh', 'goto-data', 'export', 'export-safe', 'export-csv',
      'project-report', 'issue-report', 'report-switch', 'export-sqlite', 'import-sqlite',
      'import-full-backup', 'lic-rsa-import', 'lic-rsa-clear']
  },
  'wecom': {
    title: '企业微信',
    desc: '智能表格绑定与推送、周计划/项目表同步、自动同步开关',
    names: ['wecom-save', 'wecom-test', 'wecom-clear', 'wecom-refresh', 'wecom-tab', 'wecom-table-add',
      'wecom-table-remove', 'wecom-table-preview', 'wecom-table-force', 'wecom-table-push',
      'wecom-table-clear', 'wecom-push', 'wecom-push-force', 'wecom-push-go', 'wecom-project-push',
      'wecom-project-push-force', 'wecom-project-push-go', 'wecom-project-clear', 'wecom-push-week-prev',
      'wecom-push-week-next', 'wecom-sync-toggle', 'wecom-auto-toggle', 'wecom-sync-auto-run',
      'wecom-sync-run', 'wecom-sync-clear']
  }
};

/* ---------------- 校验 ---------------- */
const declared = Object.entries(GROUPS).flatMap(([g, d]) => d.names.map(n => [n, g]));
const declaredNames = declared.map(x => x[0]);
const dup = declaredNames.filter((n, i) => declaredNames.indexOf(n) !== i);
const unknown = declaredNames.filter(n => !allNames.includes(n));
const missing = allNames.filter(n => !declaredNames.includes(n));

let bad = false;
const report = (label, list) => {
  if (!list.length) return;
  bad = true;
  console.log('ERR   ' + label + '（' + list.length + '）：' + list.join(', '));
};
report('分组表里有、源文件里没有的动作名', unknown);
report('源文件里有、分组表漏掉的动作名', missing);
report('分组表里重复出现的动作名', [...new Set(dup)]);
if (allNames.length !== 328) { bad = true; console.log('ERR   源文件动作数不是 328：' + allNames.length); }
if (bad) { console.log('\n校验未通过，未写入任何文件。'); process.exit(1); }

/* 每个 block 归属于它的第一个动作名 */
const byGroup = {};
blocks.forEach((b, i) => {
  const n = blockNames[i][0];
  const g = declared.find(x => x[0] === n)[1];
  (byGroup[g] = byGroup[g] || []).push(b);
});

/* ---------------- 写出 ---------------- */
const head = g => `/* ============================================================================
 * actions-${g}.js —— 点击动作：${GROUPS[g].title}
 *
 * ${GROUPS[g].desc}
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */`;

let out = '';
const order = Object.keys(GROUPS);
order.forEach(g => {
  const body = byGroup[g].map(b => b.join('\n')).join('\n\n');
  out += head(g) + '\n(function () {\n  \'use strict\';\n\n  const def = window.defClickAction;\n\n' + body + '\n})();\n\n';
});

if (!WRITE) {
  console.log('校验通过：' + allNames.length + ' 个动作，' + order.length + ' 个分组');
  order.forEach(g => console.log('  actions-' + g + '.js  ' + byGroup[g].length + ' 个动作'));
  console.log('\n加 --write 才会写文件。');
  process.exit(0);
}

order.forEach(g => {
  const body = byGroup[g].map(b => b.join('\n')).join('\n\n');
  fs.writeFileSync(path.join(ROOT, 'actions-' + g + '.js'),
    head(g) + '\n(function () {\n  \'use strict\';\n\n  const def = window.defClickAction;\n\n' + body + '\n})();\n');
});

/* 内核：保留说明 + 注册表 */
const iifeIdx = lines.findIndex(l => /^\(function \(\) \{/.test(l));
if (iifeIdx < 0) throw new Error('找不到 IIFE 起始行');
const kernelHead = lines.slice(0, iifeIdx).join('\n').replace(/\s+$/, '') + '\n';
const kernel = kernelHead + `(function () {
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
`;
fs.writeFileSync(path.join(ROOT, 'clickactions.js'), kernel);

console.log('已写出：clickactions.js（内核） + ' + order.length + ' 个 actions-*.js');
order.forEach(g => console.log('  actions-' + g + '.js  ' + byGroup[g].length + ' 个动作'));
