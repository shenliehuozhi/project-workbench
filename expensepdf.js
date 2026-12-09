/* 报销单 PDF · 文本层结构化提取（本地，不联网）
 *
 * 公司报销单（ER 单号）是文本型 PDF：第 1 页主表带单号 / 金额 / 日期 / 摘要 /
 * 费用明细 / 审批记录，后面几页可能是贴的发票影像（无文本层）。
 * 这里只做「从文本里抠字段」，全部结果都交给用户核对后再入账，不自动改金额。
 * pdf.js 负责取文字，本项目只处理自己公司的单子，正则按这份版式写。
 */
'use strict';

const ExpensePdf = (function () {
  const BASE = 'vendor/pdf/';
  let docPromise = null;

  function ensureLib() {
    if (typeof pdfjsLib === 'undefined') throw new Error('PDF 组件没加载，检查 vendor/pdf 目录');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
    return pdfjsLib;
  }

  /* 从 File/ArrayBuffer 读文本：按 pdf.js 的原始 item 顺序拼，这份单子的字段就是顺序排的 */
  async function readText(file) {
    ensureLib();
    let data;
    if (file && file.arrayBuffer) data = await file.arrayBuffer();
    else if (file instanceof ArrayBuffer) data = file;
    else if (file && file.buffer) data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    else throw new Error('不支持的文件格式');
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(data),
      cMapUrl: 'vendor/pdf/cmaps/', cMapPacked: true }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i);
      const tc = await pg.getTextContent();
      pages.push({ no: i, text: (tc.items || []).map(it => it.str || '').join(''), items: tc.items || [] });
    }
    return pages;
  }

  const money = n => { const v = Number(String(n).replace(/[,，¥￥\s]/g, '')); return Number.isFinite(v) ? v : null; };
  const dateOf = s => {
    const m = String(s || '').match(/(20\d{2})\s*[-年/.]\s*(\d{1,2})\s*[-月/.]\s*(\d{1,2})/);
    return m ? m[1] + '-' + String(Number(m[2])).padStart(2, '0') + '-' + String(Number(m[3])).padStart(2, '0') : '';
  };

  /* 从文字里抠出字段；labels 是找到的字段名，方便界面显示「识别到什么」 */
  function parseText(text) {
    const t = String(text || '').replace(/\s+/g, ' ');
    const out = {
      reportNo: '', title: '', amount: '', date: '', submitDate: '', finalApprover: '',
      employee: '', department: '', amountCn: '', approveResult: '', invoiceNos: [],
      items: [], labels: []
    };
    const pick = (re, key, transform) => {
      const m = t.match(re);
      if (m) { out[key] = transform ? transform(m[1]) : String(m[1]).trim(); out.labels.push(key); }
      return !!m;
    };

    /* 单号：ER + 数字，也接受别的前缀 */
    pick(/报销单号\s*[:：]?\s*([A-Z]{1,5}\d{6,12})/i, 'reportNo');
    /* 简明摘要（费用说明）——后面到「贴票费用金额」或「编号」为止 */
    pick(/简明摘要\s*(.+?)(?:贴票费用金额|编号|费用承担部门|$)/, 'title', s => s.trim());
    /* 总金额（小写）：CNY 135.00 —— 报销单上的准确金额 */
    pick(/总金额\s*[（(]\s*小写\s*[）)]\s*[:：]?\s*(?:CNY|RMB|¥|￥)?\s*([\d,]+(?:\.\d{1,2})?)/i, 'amount', money);
    pick(/总金额\s*[（(]\s*大写\s*[）)]\s*[:：]?\s*([^\s贴]+)/, 'amountCn');
    pick(/员工[:：]?\s*([^\s]+(?:\s+\d+)?)/, 'employee');
    pick(/费用承担部门\s*(.+?)(?:简明摘要|贴票费用金额|$)/, 'department', s => s.trim());
    pick(/提交日期[:：]?\s*(20\d{2}[-年/.]\s*\d{1,2}[-月/.]\s*\d{1,2})/, 'submitDate', dateOf);
    pick(/最终审批[:：]?\s*([\u4e00-\u9fa5]{2,6})\s*\d{3,6}/, 'finalApprover');

    /* 费用发生日期：明细表里的第一条 */
    pick(/费用类型\s+费用发生日期[\s\S]*?\d+\s+\S+费\s+(20\d{2}[-年/.]\s*\d{1,2}[-月/.]\s*\d{1,2})/, 'date', dateOf);
    if (!out.date) {
      const dm = t.match(/(20\d{2}[-年/.]\s*\d{1,2}[-月/.]\s*\d{1,2})/);
      if (dm) { out.date = dateOf(dm[1]); out.labels.push('date'); }
    }

    /* 审批结果：审批记录里有「审批通过」即通过；有「驳回 / 不通过」记不通过 */
    if (/审批通过/.test(t)) { out.approveResult = 'approved'; out.labels.push('approveResult'); }
    else if (/驳回|不通过|审批拒绝/.test(t)) { out.approveResult = 'rejected'; out.labels.push('approveResult'); }

    /* 发票号码：报销单明细里一般不带，但贴票页若有文本层就能抠到（18~20 位） */
    const noRe = /发票号码\s*[:：]?\s*(\d{8,20})/g;
    let nm;
    while ((nm = noRe.exec(t))) { if (out.invoiceNos.indexOf(nm[1]) < 0) out.invoiceNos.push(nm[1]); }
    if (out.invoiceNos.length) out.labels.push('invoiceNos');

    /* 费用明细行：编号 + 类型 + 日期 + 发票描述 + 末尾「否 CNY 汇率 原币 本位币」 */
    const rowRe = /(\d+)\s+(交通费|住宿费|餐饮费|市内交通费|过路费|停车费|其他费?|[\u4e00-\u9fa5]{1,6}费)\s+(20\d{2}[-年/.]\s*\d{1,2}[-月/.]\s*\d{1,2})([\s\S]*?)(?=否\s*CNY|[￥¥]\s*[\d,.]+|$)/g;
    let rm;
    while ((rm = rowRe.exec(t))) {
      const seg = rm[4] || '';
      const tax = seg.match(/价税合计\s*[:：]?\s*([\d,.]+)/);
      const type = seg.match(/发票类型\s*[:：]?\s*([^,，;；]+)/);
      const inv = seg.match(/发票[（(](\d+)张/);
      const amt = tax ? money(tax[1]) : null;
      out.items.push({
        type: rm[2], date: dateOf(rm[3]),
        amount: amt, invoiceType: type ? type[1].trim() : '',
        count: inv ? Number(inv[1]) : 0
      });
    }
    if (out.items.length) out.labels.push('items');
    return out;
  }

  /* 对外主入口：文件 → { pages, text, fields } */
  async function parse(file) {
    const pages = await readText(file);
    const text = pages.map(p => p.text).join(' ');
    const fields = parseText(text);
    return { pages: pages.length, text: text.slice(0, 6000), fields: fields,
      imageOnlyPages: pages.filter(p => p.text.replace(/\s/g, '').length < 12).map(p => p.no) };
  }

  function available() { return typeof pdfjsLib !== 'undefined'; }

  return { parse, parseText, readText, available };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ExpensePdf;
