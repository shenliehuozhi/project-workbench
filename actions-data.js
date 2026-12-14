/* ============================================================================
 * actions-data.js —— 点击动作：数据与报表
 *
 * 导入导出、本地/服务端备份、登录与账号安全、运维报表、授权公钥
 *
 * 处理函数从 clickactions.js（注册表内核）拆出来，按视图分文件。约定见 clickactions.js
 * 顶部注释：新增动作放在对应视图文件里 def([...], async (__ctx) => { ... })，
 * 不要在 app.js 里写分支。本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  def(['ops-tab'], async (__ctx) => {
    const { el } = __ctx;
    state.opsTab = ['list', 'tickets', 'archive'].indexOf(el.dataset.value) >= 0 ? el.dataset.value : 'board'; render(); return;
  });

  /* ---- 账号 ---- */
  def(['account-modal'], async (__ctx) => {
    await openMyAccountModal(); return;
  });

  def(['login-guard'], async (__ctx) => {
    const { el } = __ctx;

    const guard = el.tagName === 'INPUT' ? el : el.querySelector('input');
    const want = !!(guard && guard.checked);
    const applied = await setLoginGuard(want);
    if (!applied && guard) guard.checked = !want;   // 取消了就把勾恢复原样
    return;
  });

  def(['account-logout'], async (__ctx) => {
    await accountLogout(); return;
  });

  def(['account-reset'], async (__ctx) => {
    const { el } = __ctx;
    await accountResetPw(el.dataset.u); return;
  });

  def(['account-del'], async (__ctx) => {
    const { el } = __ctx;
    await accountDel(el.dataset.u); return;
  });

  def(['ops-report'], async (__ctx) => {
    openOpsReport(state.opsMonth, state.opsProject); return;
  });

  def(['report-tab'], async (__ctx) => {
    const { el } = __ctx;
    switchReportPane(el.dataset.value === 'md' ? 'md' : 'preview'); return;
  });

  def(['report-copy'], async (__ctx) => {
    await copyReportText(); return;
  });

  def(['report-download'], async (__ctx) => {
    downloadReport(); return;
  });

  def(['report-docx'], async (__ctx) => {
    exportReportWord(); return;
  });

  def(['report-pdf'], async (__ctx) => {
    exportReportPdf(); return;
  });

  def(['backup-now'], async (__ctx) => {
    backupNow(); return;
  });

  def(['backup-write-now'], async (__ctx) => {
    backupWriteNow(); return;
  });

  def(['backup-enable'], async (__ctx) => {
    backupEnable(); return;
  });

  def(['backup-disable'], async (__ctx) => {
    backupDisable(); return;
  });

  def(['backup-reauth'], async (__ctx) => {
    backupReauth(); return;
  });

  def(['server-backup-run'], async (__ctx) => {
    serverBackupRun(); return;
  });

  def(['server-backup-refresh'], async (__ctx) => {
    loadServerBackup(); return;
  });

  /* 恢复演练：带 data-name 就演练那一份，不带就演练最新一份；只读，不覆盖当前数据 */
  def(['server-backup-verify'], async (__ctx) => {
    const { el } = __ctx;
    await serverBackupVerify(el && el.dataset ? el.dataset.name : '');
    return;
  });

  def(['goto-data'], async (__ctx) => {
    state.view = 'data'; render(); return;
  });

  def(['export'], async (__ctx) => {
    exportData(false); return;
  });

  def(['export-safe'], async (__ctx) => {
    exportData(true); return;
  });

  def(['import-json'], async (__ctx) => {
    const input = document.getElementById('importJson');
    if (input) input.click();
    return;
  });

  def(['export-csv'], async (__ctx) => {
    exportAssetCsv('filtered'); return;
  });

  def(['export-csv-all'], async (__ctx) => {
    exportAssetCsv('all'); return;
  });

  def(['project-report'], async (__ctx) => {
    const { el, id } = __ctx;
    openReportModal('project', id, el.dataset.value || 'cutover'); return;
  });

  def(['issue-report'], async (__ctx) => {
    const { id } = __ctx;
    openReportModal('issue', id, 'workorder'); return;
  });

  def(['report-switch'], async (__ctx) => {
    const { el, id } = __ctx;
    openReportModal('project', id, el.dataset.value === 'acceptance' ? 'acceptance' : 'cutover'); return;
  });

  def(['export-sqlite'], async (__ctx) => {
    exportSqlite(); return;
  });

  def(['import-sqlite'], async (__ctx) => {
    document.getElementById('importSqlite').click(); return;
  });

  def(['import-full-backup'], async (__ctx) => {
    document.getElementById('importFullBackup').click(); return;
  });

  def(['lic-rsa-import'], async (__ctx) => {
    document.getElementById('importLicRsa').click(); return;
  });

  def(['lic-rsa-clear'], async (__ctx) => {
    if (await askConfirm('清空额外导入的设备公钥？内置的 coll.pub 会保留，仍可直接解 v2 加密授权。')) {
      clearLicRsaKeys();
      toast('已清空额外导入的设备公钥，内置公钥仍可用');
      render();
    }
    return;
  });
})();
