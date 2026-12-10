/* ============================================================================
 * actions-projfilter.js —— 点击动作：项目总览的维度切换与筛选条
 *
 * 从 actions-project.js 拆出：按项目 / 按客户 / 按项目经理三个维度，
 * 以及搜索框 字段:值 语法生成的筛选条（经理 / 客户 / 编号 / 状态 / 参与 …）。
 * 处理函数从 clickactions.js 注册表取 def，约定见 clickactions.js 顶部注释。
 * 本文件须在 app.js 之前加载。
 * ============================================================================ */
(function () {
  'use strict';

  const def = window.defClickAction;

  /* 项目总览的三个维度：按项目（一行一个）/ 按客户（一卡一个客户）/ 按项目经理（一卡一个经理）。
     切换不清筛选条件 —— 状态与关键词在三个维度里是同一套口径。 */
  def(['project-dim'], async (__ctx) => {
    const { el } = __ctx;
    const v = el.dataset.value;
    state.projectDim = v === 'client' || v === 'manager' ? v : 'project';
    render(); return;
  });

  /* 客户卡上的「只看这个客户」：切回按项目表格并按客户名收窄 */
  def(['project-client-only'], async (__ctx) => {
    const { el } = __ctx;
    state.projectClient = String(el.dataset.client == null ? '' : el.dataset.client);
    state.projectKeyword = '';
    state.projectDim = 'project';
    render(); return;
  });

  def(['project-client-clear'], async (__ctx) => {
    state.projectClient = null;
    if (state.projectQuerySet) delete state.projectQuerySet.client;
    render(); return;
  });

  /* 客户卡上的「客户人员 N」：切到人员档案，按这个客户筛好。
     客户方筛选一起带上：同名客户下如果混了我方驻场人员，也不该混进客户联系人名单。 */
  def(['project-client-people'], async (__ctx) => {
    const { el } = __ctx;
    state.view = 'people';
    state.personCompany = String(el.dataset.client == null ? 'all' : el.dataset.client);
    state.personType = 'customer';
    state.personStatus = 'all';
    state.personKeyword = '';
    render(); return;
  });

  /* 客户卡 / 项目档案页 / 项目表单上的「新增客户人员」：客户名称与人员类型都预填好，保存后直接挂在该客户下。
     已经有弹窗开着（项目表单）就叠一层，保存后能回到原表单，填了一半的内容不会丢。 */
  def(['project-client-person-new'], async (__ctx) => {
    const { el } = __ctx;
    const company = String(el.dataset.client == null ? '' : el.dataset.client);
    openPersonModal(null, { company, defaultType: 'customer', above: modalStacked() });
    return;
  });

  /* 经理卡上的「只看这个经理」：切回按项目表格并按经理名收窄 */
  def(['project-manager-only'], async (__ctx) => {
    const { el } = __ctx;
    state.projectManager = String(el.dataset.manager == null ? '' : el.dataset.manager);
    state.projectKeyword = '';
    state.projectDim = 'project';
    render(); return;
  });

  def(['project-manager-clear'], async (__ctx) => {
    state.projectManager = null;
    if (state.projectQuerySet) delete state.projectQuerySet.manager;
    render(); return;
  });

  /* 搜索框 字段:值 语法生成的筛选条：一条一条取消，不影响其它条件 */
  def(['project-adv-clear'], async (__ctx) => {
    const { el } = __ctx;
    const k = el.dataset.field;
    if (state.projectAdv && k) delete state.projectAdv[k];
    if (state.projectQuerySet && k) delete state.projectQuerySet[k];
    render(); return;
  });

  /* 取消「只看没下一步」：回到全部项目，别让人以为其他项目被藏了 */
  def(['project-next-clear'], async (__ctx) => {
    state.projectNext = false; render(); return;
  });

  def(['copy-client-list'], async (__ctx) => {
    copyClientList(); return;
  });

  def(['copy-client-projects'], async (__ctx) => {
    const { el } = __ctx;
    copyClientProjects(String(el.dataset.client == null ? '' : el.dataset.client));
    return;
  });

  def(['copy-manager-projects'], async (__ctx) => {
    const { el } = __ctx;
    copyManagerProjects(String(el.dataset.manager == null ? '' : el.dataset.manager));
    return;
  });
})();
