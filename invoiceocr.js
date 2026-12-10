/* 项目工作台 · 发票本地识别（纯前端，不联网不外传）
 *
 * 现在发票基本都是 PDF / OFD，图片是少数。按文件类型自动分流：
 *   PDF  → 先读文本层（电子发票直接有文字，最准）；没有文字层就渲染成图片，
 *          先扫页面上的二维码（铁路客票的增值税发票二维码里存着金额/日期/发票号，
 *          这类 PDF 的文字层被挖空，OCR 只会出乱码），扫不到才走本地 Tesseract OCR。
 *   OFD  → 本质是 ZIP + XML，用本地 fflate 解开，抠 TextObject / 文本节点。
 *   图片 → 直接本地 OCR。
 * 识别结果一律是「辅助提取」：金额/日期/发票号尽量抓，抓不到留空，人工核对后入账。
 *
 * 资源全在 vendor/：ocr/（tesseract wasm + 中文包）、pdf/（pdf.js）、
 * zip/（fflate）、qr/（jsQR 二维码解码）。
 */
'use strict';

const InvoiceOCR = (function () {
  let worker = null;
  let workerPromise = null;
  const OCR_BASE = 'vendor/ocr/';
  const PDF_BASE = 'vendor/pdf/';

  function ensureWorker(onProgress) {
    if (worker) return Promise.resolve(worker);
    if (workerPromise) return workerPromise;
    if (typeof Tesseract === 'undefined') return Promise.reject(new Error('本地 OCR 组件没加载'));
    const progress = m => { if (typeof onProgress === 'function') onProgress(m); };
    workerPromise = Tesseract.createWorker(['chi_sim', 'eng'], 1, {
      workerPath: OCR_BASE + 'worker.min.js',
      corePath: OCR_BASE + 'core/',
      langPath: OCR_BASE + 'tessdata/',
      logger: m => progress(m)
    }).then(w => { worker = w; return w; }).catch(err => { workerPromise = null; throw err; });
    return workerPromise;
  }

  /* 从识别文本里抠字段。中国发票版式多，规则保守：宁可留空让人填，不瞎猜。 */
  function extract(raw) {
    const text = String(raw || '').replace(/\r/g, '');
    const out = { amount: '', date: '', no: '', seller: '', raw: text };
    /* 时间戳（13:56:40）里的分钟数会被当成金额，先剔掉再抠钱 */
    const moneyText = text.replace(/[0-9]{1,2}\s*[:：]\s*[0-9]{2}(?:\s*[:：]\s*[0-9]{2})?/g, ' ');

    const money = '(?:¥|￥)?\\s*([0-9]{1,3}(?:[,，][0-9]{3})+(?:\\.[0-9]{1,2})?|[0-9]+\\.[0-9]{1,2}|[0-9]+)';
    const LABEL = '价税合计|小写|合计金额|合计|总金额|实付|金额|amount|total|subtotal|sum';
    /* 发票号是 8/20 位长数字，不能当金额；年份也排除 */
    const valid = v => Number.isFinite(v) && v > 0 && String(v).replace('.', '').length <= 9
      && !(v >= 2000 && v <= 2099 && Number.isInteger(v));
    /* 标签后金额放开到 30 字（「价税合计（大写）（小写）」中间隔了大写说明），
       但优先取带小数的，避免抓到税率整数。 */
    const labeled = [
      new RegExp('(?:' + LABEL + ')[^0-9]{0,30}' + money.replace('[0-9]+)','[0-9]+\\.[0-9]{1,2})'), 'gi'),
      new RegExp('(?:' + LABEL + ')[^0-9]{0,30}' + money, 'gi'),
      new RegExp(money + '\\s*元', 'g')
    ];
    const found = [];
    labeled.forEach(re => {
      let m;
      while ((m = re.exec(moneyText))) { const v = Number(m[1].replace(/[,，]/g, '')); if (valid(v)) found.push(v); }
    });
    if (!found.length) {
      const g = new RegExp(money, 'g'); let m;
      while ((m = g.exec(moneyText))) { const v = Number(m[1].replace(/[,，]/g, '')); if (valid(v)) found.push(v); }
    }
    /* 带货币符号的金额最可靠：铁路电子客票的文字顺序是打散的
       （「票价:二等座 360730…1990 徐子君 … ￥65.00」），标签和数字隔着几十个字，
       按标签根本连不上，不加这层就会被「发货请到95306」的客服号带偏。
       同一张票上通常有多个 ￥（单价/税额/合计），取最大的那个。 */
    const symFound = [];
    const symPre = /[¥￥]\s*([0-9]{1,3}(?:[,，][0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/g;
    const symPost = /([0-9]{1,3}(?:[,，][0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})\s*[¥￥]/g;
    let sm;
    while ((sm = symPre.exec(moneyText))) { const v = Number(sm[1].replace(/[,，]/g, '')); if (valid(v)) symFound.push(v); }
    while ((sm = symPost.exec(moneyText))) { const v = Number(sm[1].replace(/[,，]/g, '')); if (valid(v)) symFound.push(v); }
    if (symFound.length) out.amount = String(Math.max.apply(null, symFound));
    else if (found.length) out.amount = String(Math.max.apply(null, found));

    const dm = text.match(/(20[0-9]{2})\s*[-年/.]\s*([0-9]{1,2})\s*[-月/.]\s*([0-9]{1,2})\s*日?/);
    if (dm) {
      const mm = String(Number(dm[2])).padStart(2, '0'), dd = String(Number(dm[3])).padStart(2, '0');
      out.date = dm[1] + '-' + mm + '-' + dd;
    }

    /* 发票号码：新版 20 位、旧版 8 位。
       文本型电子发票里标签字可能带空格（「发 票 号 码 ：」），先压掉字间空格。
       坑：号码常和后面的日期/年份粘连——「发票号码：开票日期：263370000007049891602026年09月01日」
       是 20 位号 + 年份 2026 拼成 24 位，所以不能只按 20 位边界找。 */
    const tight = text.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1');
    const runs = tight.match(/[0-9]{8,}/g) || [];
    /* 全电发票号码固定 20 位、前两位是年份（26 = 2026）；
       统一社会信用代码以 91 开头，别把它当发票号 */
    const looksNo = s => s.length === 20 && /^2[0-9]/.test(s);
    let no = '';
    const nm = tight.match(/(?:发票号码|发票代码|号码|No\.?)\s*[:：]?\s*([0-9]{8,20})/i);
    if (nm) no = nm[1];
    if (!no) no = runs.find(looksNo) || '';                       /* 标准 20 位 */
    if (!no) {
      /* 号码和金额/日期粘成一串（20 位号 + 21 元 → 22 位）：前 20 位才像号码 */
      const glued = runs.find(x => x.length > 20 && x.length <= 30 && /^2[0-9]/.test(x));
      if (glued) no = glued.slice(0, 20);
    }
    if (!no) {
      /* 旧版 8 位号码：必须有「发票号码」标签，否则容易抓到纳税人识别号片段 */
      const nm8 = tight.match(/(?:发票号码)\s*[:：]?\s*([0-9]{8})(?![0-9])/);
      if (nm8) no = nm8[1];
    }
    if (no) out.no = no;

    /* 销售方名称：抬头区一般先写购买方、再写销售方，取最后一个像公司的名字。
       后缀按长短排序，否则「集团」会先把「集团股份有限公司广州分公司」切碎；
       大写金额（贰拾壹圆整…）粘在前面的名字要剔掉，那是金额不是公司名。
       量词用贪婪（{2,40} 而不是 {2,40}?）：非贪婪会先命中「…集团」就收手，
       把后面的「股份有限公司」当成第二家公司，销售方最后剩下半截。 */
    const orgRe = /[\u4e00-\u9fa5A-Za-z0-9（）()·]{2,40}(?:股份有限公司|有限责任公司|有限公司|分公司|集团)/g;
    const orgs = [];
    let om;
    const head = text.slice(0, 400);
    while ((om = orgRe.exec(head))) {
      const name = om[0];
      /* 大写金额才剔：「伍佰叁拾壹圆捌角壹分」。
         别用 [圆元角分整] 一把抓——「广州分公司」里也有个「分」，
         带分公司的销售方会被整条丢掉（销售方就只剩半截或空着）。 */
      if (/[壹贰叁肆伍陆柒捌玖拾佰仟]|圆|角|整/.test(name)) continue;
      /* 以「有限公司 / 股份有限公司」开头的只是半截，别当成一家 */
      if (/^(?:股份|有限责任)?(?:有限公司|分公司|集团)/.test(name)) continue;
      if (orgs.indexOf(name) < 0) orgs.push(name);
    }
    if (orgs.length >= 2) out.seller = orgs[orgs.length - 1];

    return out;
  }

  /* ---------- 行程单 ----------
   * 交通类费用常常还配一张行程单：滴滴/高德的多笔用车明细、地铁的进出站记录、
   * 高速的进口出口、航空的电子客票行程单、铁路票的「广州南—明珠」。
   * 它跟发票的关系有两类，不能一刀切：
   *   ① 纯明细（滴滴 / 地铁 / 高德）：发票另开一张，金额再算一遍就重复报销了；
   *   ② 唯一凭证（航空电子客票行程单）：它自己就是报销凭证，金额要计入。
   * 所以这里只负责「读出行程」，计不计金额由 asInvoice 交给界面决定。
   */
  const TRIP_KIND = { flight: '航班', train: '车次', ride: '网约车', metro: '地铁', toll: '通行费', other: '行程' };
  const pad2 = n => String(Number(n) || 0).padStart(2, '0');

  /* 滴滴的地址是「区|门牌」写法，界面里竖线很扎眼，换成间隔点 */
  const cleanPlace = s => String(s || '')
    .replace(/^([^|]+)\|/, '$1 · ')
    .replace(/\|/g, '·')
    .replace(/\s+/g, ' ')
    .trim();

  /* 行程单日期写法不一：2026-04-30 / 2026年4月30日 / 01-26（滴滴省略年份） */
  function tripCtx(text) {
    const m = text.match(/(20\d{2})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})/);
    return { year: m ? Number(m[1]) : new Date().getFullYear(), applyMonth: m ? Number(m[2]) : 0 };
  }
  /* 滴滴「申请日期 2026-09-01、行程 01-26」：行程月份远大于申请月份＝上一年的行程 */
  const tripYearFor = (ctx, month) =>
    (ctx.applyMonth && month && month - ctx.applyMonth > 6) ? ctx.year - 1 : ctx.year;

  /* 铁路票的文字层被挖空，站名只剩文件名里这一份：「1.广州南-明珠260901_65.00_…」 */
  function tripFromFileName(name) {
    const base = String(name || '').replace(/\.(pdf|ofd|png|jpe?g|webp|bmp)$/i, '');
    const m = base.match(/([\u4e00-\u9fa5]{2,8})\s*[-–—~至]\s*([\u4e00-\u9fa5]{2,8})(?=$|[\d_\s（(])/);
    return m ? { from: m[1], to: m[2], codeType: 'train' } : null;
  }

  /* 这份文件是不是行程单（不该进发票金额清单）：行程单自身没有「价税合计 / 发票号码」，
     而通行费发票虽然写了「行程信息：入口…出口…」，它仍是发票。 */
  function isTripDoc(raw) {
    const t = String(raw || '');
    if (/价税合计|增值税|发票号码|发票代码/.test(t)) return false;
    return /行程单|行程明细|行程记录|用车明细|乘车明细|入站站点|出站站点/.test(t);
  }

  function extractTrips(raw, fileName) {
    const text = String(raw || '').replace(/\r/g, ' ').replace(/\u00a0/g, ' ');
    const flat = text.replace(/\s+/g, ' ');
    const ctx = tripCtx(text);
    const legs = [];
    const seen = {};
    const add = leg => {
      if (!leg) return;
      leg.from = cleanPlace(leg.from); leg.to = cleanPlace(leg.to);
      leg.code = String(leg.code || '').trim();
      if (!leg.from && !leg.to && !leg.code) return;
      const k = [leg.date, leg.time, leg.from, leg.to, leg.code, leg.amount].join('|');
      if (seen[k]) return;
      seen[k] = 1;
      legs.push(leg);
    };
    let m;

    /* ① 网约车明细：序号 车型 上车时间 城市 起点 终点 里程 金额。
       不锚序号——文本拼起来后金额会和下一行序号粘在一起（74.08 1 快车），
       用「日期 时间」做锚点更稳。 */
    const ride = /(\d{1,2})-(\d{1,2})\s+(\d{1,2}:\d{2})\s+(?:周[一二三四五六日天]\s+)?(?:([\u4e00-\u9fa5]{2,10}市)\s+)?(\S+)\s+(\S+)\s+([\d.]+)\s+(\d{1,6}\.\d{2})/g;
    while ((m = ride.exec(flat))) {
      const mo = Number(m[1]), dd = Number(m[2]);
      add({ from: m[5], to: m[6], date: tripYearFor(ctx, mo) + '-' + pad2(mo) + '-' + pad2(dd),
        time: m[3], amount: Number(m[8]) || 0, codeType: 'ride',
        city: m[4] || '' });
    }

    /* ①b 高德企业版等整表行程：日期写全、没有里程列、金额带「元」，起终点还能带括号。
       例：1 风韵出行 经济型 2026-07-29 14:45 广州市 岭南新世界(5号门) 广东华兴银行科创中心 26.63元 */
    const rideFull = /(20\d{2})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?)\s+(?:([\u4e00-\u9fa5]{2,10}市)\s+)?(\S+)\s+(\S+)\s+(?:([\d.]+)\s+)?[¥￥]?(\d{1,6}\.\d{2})\s*元?/g;
    while ((m = rideFull.exec(flat))) {
      add({ from: m[6], to: m[7],
        date: m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]), time: m[4].slice(0, 5),
        amount: Number(m[9]) || 0, codeType: 'ride', city: m[5] || '' });
    }

    /* ② 地铁明细：入站/出站时间 + 两个站名 + 金额（时间常和站名粘在一起） */
    const metro = /(20\d{2})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*([\u4e00-\u9fa5]{1,12})\s+([\u4e00-\u9fa5]{1,12})\s+(\d{1,6}\.\d{2})/g;
    while ((m = metro.exec(flat))) {
      add({ from: m[5], to: m[6],
        date: m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]), time: m[4].slice(0, 5),
        amount: Number(m[7]) || 0, codeType: 'metro' });
    }

    /* ③ 通行费发票里的「入口…出口…」就是一段行程 */
    const toll = flat.match(/入口[：:]\s*([^，,；;]+?)\s*[，,]\s*时间[：:]\s*(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\s*(\d{1,2}:\d{2}(?::\d{2})?)[^；;]*[；;]\s*出口[：:]\s*([^，,；;]+?)\s*[，,]\s*时间[：:]/);
    if (toll) {
      add({ from: toll[1], to: toll[6],
        date: toll[2] + '-' + pad2(toll[3]) + '-' + pad2(toll[4]), time: toll[5].slice(0, 5),
        codeType: 'toll' });
    }

    /* ④ 单段行程：航空「自 上海虹桥 至 北京首都」、「上海虹桥 → 北京首都」 */
    if (!legs.length) {
      const seg = flat.match(/(?:自|从)\s*([\u4e00-\u9fa5]{2,10}(?:站|机场)?)\s*(?:至|到|—|→)\s*([\u4e00-\u9fa5]{2,10}(?:站|机场)?)/)
        || flat.match(/([\u4e00-\u9fa5]{2,10}(?:站|机场))\s*(?:→|—|~|～)\s*([\u4e00-\u9fa5]{2,10}(?:站|机场))/);
      /* 铁路电子客票的文字层是「广州南站 明珠站 C7619」，两个站名直接相邻 */
      const rail = !seg && flat.match(/([\u4e00-\u9fa5]{2,10}站)\s+([\u4e00-\u9fa5]{2,10}站)/);
      const hit = seg ? [seg[1], seg[2]] : rail ? [rail[1], rail[2]] : null;
      if (hit) {
        /* 发车时间带「开」字，别把购票日期当成行程日期 */
        const dm = flat.match(/(20\d{2})\s*[-年/]\s*(\d{1,2})\s*[-月/]\s*(\d{1,2})\s*日?\s*(\d{1,2}:\d{2})/);
        add({ from: hit[0], to: hit[1],
          date: dm ? dm[1] + '-' + pad2(dm[2]) + '-' + pad2(dm[3]) : '', time: dm ? dm[4] : '' });
      }
    }

    /* ⑤ 文字层靠不住时（铁路客票的文字被挖空），从文件名里的「A-B」补一段 */
    if (!legs.length && fileName) add(tripFromFileName(fileName));

    if (!legs.length) return null;

    /* 车次 / 航班号：只对单段行程有意义，多笔明细（滴滴/地铁）不挂 */
    let code = '', codeType = '';
    /* 铁路票里车次和拼音是连着的（「C7619Guangzhounan」），\b 在这断不开，
       所以只要求左边不是字母数字、右边不是数字 */
    const cm = flat.match(/(?:车次|列车)\s*[：:]?\s*([A-Z]?\d{1,4})/)
      || flat.match(/(?:航班号?|航班)\s*[：:]?\s*([A-Z]{2}\d{3,4})/i)
      || flat.match(/(?:^|[^A-Za-z0-9])([GDCZTK]\d{1,4})(?![0-9])/)
      || flat.match(/(?:^|[^A-Za-z0-9])([A-Z]{2}\d{3,4})(?![0-9])/);
    if (cm && legs.length === 1) {
      code = String(cm[1]).toUpperCase();
      codeType = /^[A-Z]{2}\d/.test(code) ? 'flight' : 'train';
    } else {
      codeType = codeType || legs[0].codeType || 'other';
    }

    /* 航空行程单是唯一报销凭证，金额要计入；滴滴/地铁只是明细，发票另开 */
    const asInvoice = /民航发展基金|燃油附加费|票价/.test(text) && !/价税合计/.test(text);
    const totalM = text.match(/(?:合计|总计|共计)\s*[¥￥]?\s*([\d,]+\.\d{2})\s*元?/);
    const total = totalM ? Number(totalM[1].replace(/,/g, '')) : 0;

    /* 行程类型看每段自己带的 codeType，比全文找关键词准（滴滴表头也有「起点/终点」） */
    const first = legs[0].codeType || '';
    const kind = first === 'metro' || /入站站点|出站站点|地铁/.test(text) ? 'metro'
      : first === 'toll' || /入口[：:]|出口[：:]|通行费/.test(text) ? 'toll'
      : first === 'ride' ? 'ride'
      : codeType === 'flight' ? 'flight'
      : codeType === 'train' ? 'train'
      : /起点|终点|车型|网约车|滴滴|快车|专车/.test(text) ? 'ride' : 'other';

    return {
      kind, legs, total, asInvoice,
      passenger: (text.match(/(?:旅客姓名|乘机人|乘客|旅客)\s*[：:]?\s*([\u4e00-\u9fa5]{2,4})/) || [])[1] || '',
      seat: (text.match(/(商务座|优选一等座|一等座|二等座|无座|硬座|软座|硬卧[上中下]?铺?|软卧[上下]?铺?|高级软卧|经济舱|公务舱|头等舱|超级经济舱|明珠经济舱|超值经济舱)/) || [])[1] || '',
      code, codeType,
      raw: text.slice(0, 1200)
    };
  }

  async function readFile(file) {
    if (file && file.arrayBuffer) return await file.arrayBuffer();
    if (file instanceof ArrayBuffer) return file;
    if (file && file.buffer) return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    throw new Error('不支持的文件格式');
  }

  /* ---------- 二维码：铁路客票等「文字被挖空」的发票靠它救命 ----------
     增值税发票二维码常见格式：
       01,51,,26639143490000009877,267.00,20260426,,6930
     各段含义随票种略有差异，但「20 位发票号 + 金额 + YYYYMMDD 日期」稳定。
     这里不硬套固定下标，按类型识别，兼容其他分隔符/顺序。 */
  function parseQr(text) {
    const s = String(text || '');
    const parts = s.split(/[,，;；|]/).map(x => x.trim()).filter(Boolean);
    let no = '', amount = '', date = '';
    for (const p of parts) {
      if (!no && /^[0-9]{20}$/.test(p)) no = p;
      else if (!no && /^[0-9]{8}$/.test(p)) no = p;
      else if (!date && /^20[0-9]{6}$/.test(p)) {
        date = p.slice(0, 4) + '-' + p.slice(4, 6) + '-' + p.slice(6, 8);
      } else if (!amount && /^[0-9]{1,7}\.[0-9]{2}$/.test(p) && Number(p) > 0) {
        amount = p;
      }
    }
    /* 日期也可能是 2026-04-26 / 2026年04月26日 */
    if (!date) {
      const dm = s.match(/(20[0-9]{2})\s*[-/.年]\s*([0-9]{1,2})\s*[-/.月]\s*([0-9]{1,2})/);
      if (dm) date = dm[1] + '-' + dm[2].padStart(2, '0') + '-' + dm[3].padStart(2, '0');
    }
    return (no || amount || date) ? { no, amount, date, raw: s } : null;
  }

  function scanQr(canvas) {
    if (typeof jsQR === 'undefined' || !canvas || !canvas.width) return null;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
        || jsQR(img.data, img.width, img.height, { inversionAttempts: 'invertFirst' });
      return r && r.data ? r.data : null;
    } catch (e) { return null; }
  }

  /* ---------- 图片：直接本地 OCR ---------- */
  async function recognizeImage(file, onProgress) {
    const w = await ensureWorker(onProgress);
    const r = await w.recognize(file, {}, { text: true });
    return (r && r.data && r.data.text) || '';
  }

  /* ---------- PDF：先文本层，再渲染 OCR ---------- */
  function ensurePdf() {
    if (typeof pdfjsLib === 'undefined') throw new Error('PDF 组件没加载，检查 vendor/pdf 目录');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_BASE + 'pdf.worker.min.js';
    return pdfjsLib;
  }

  async function renderPdfPage(doc, page) {
    const pg = await doc.getPage(page);
    /* 扫描/矢量描边的客票字很小，4 倍分辨率给二维码和 OCR 更多像素 */
    const viewport = pg.getViewport({ scale: 4 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pg.render({ canvasContext: ctx, viewport: viewport }).promise;
    const png = await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('页面渲染失败')), 'image/png'));
    return { canvas, png };
  }

  async function recognizePdf(file, onProgress) {
    const pdfjs = ensurePdf();
    const note = m => { if (typeof onProgress === 'function') onProgress(m); };
    const bytes = await readFile(file);
    /* 地铁/部分税局的 PDF 用预定义 CMap（不内嵌），不指 cMapUrl 就一个字都读不出来 */
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes),
      cMapUrl: PDF_BASE + 'cmaps/', cMapPacked: true }).promise;
    const texts = [];
    let rendered = false, qr = null;
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      const t = (tc.items || []).map(it => it.str || '').join('');
      if (t.replace(/\s/g, '').length >= 12) { texts.push(t); continue; }   /* 有文本层，直接用 */

      rendered = true;
      note({ status: 'rendering', message: '第 ' + i + ' 页文字很少，正在转成图片' });
      const { canvas, png } = await renderPdfPage(doc, i);
      /* 先扫二维码：铁路客票的发票信息在二维码里，文字层是空的、OCR 是乱码 */
      const qrText = scanQr(canvas);
      if (qrText) {
        const parsed = parseQr(qrText);
        if (parsed && (parsed.amount || parsed.date || parsed.no)) {
          qr = qr || parsed;
          texts.push('发票号码:' + (parsed.no || '') + ' 价税合计:' + (parsed.amount || '') + ' 开票日期:' + (parsed.date || ''));
          note({ status: 'qr', message: '从发票二维码读取金额与日期' });
          continue;                       /* 二维码给力，这页不必再 OCR */
        }
      }
      note({ status: 'recognizing', message: '正在本地识别第 ' + i + ' 页' });
      texts.push(await recognizeImage(png, onProgress));
    }
    return { raw: texts.join(' '), viaOcr: rendered, qr };
  }

  /* ---------- OFD：ZIP + XML 直接抠文字 ---------- */
  function ensureFflate() {
    if (typeof fflate === 'undefined') throw new Error('OFD 组件没加载，检查 vendor/zip 目录');
    return fflate;
  }
  function xmlText(xml) {
    const stripped = String(xml || '')
      .replace(/<[^>]+>/g, ' ')             /* 去标签，留内容 */
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    return stripped.replace(/\s+/g, ' ').trim();
  }
  async function recognizeOfd(file) {
    const fflate = ensureFflate();
    const bytes = new Uint8Array(await readFile(file));
    const unzipped = await new Promise((res, rej) => fflate.unzip(bytes, (err, r) => err ? rej(err) : res(r)));
    const parts = [];
    Object.keys(unzipped).sort().forEach(name => {
      /* 页面、模板、签名里的文字都收；资源二进制跳过 */
      if (!/\.xml$/i.test(name)) return;
      if (!/(Pages|Page_|Template|Content|Document)/i.test(name)) return;
      parts.push(xmlText(new TextDecoder().decode(unzipped[name])));
    });
    return { raw: parts.join(' '), viaOcr: false };
  }

  /* ---------- 统一入口 ---------- */
  async function recognize(file, onProgress) {
    const name = String((file && file.name) || '').toLowerCase();
    const type = String((file && file.type) || '').toLowerCase();
    const isPdf = type === 'application/pdf' || /\.pdf$/.test(name);
    const isOfd = /\.ofd$/.test(name) || type.indexOf('ofd') >= 0;
    let result;
    if (isOfd) result = await recognizeOfd(file);
    else if (isPdf) result = await recognizePdf(file, onProgress);
    else result = { raw: await recognizeImage(file, onProgress), viaOcr: true };
    const fields = extract(result.raw);
    /* 二维码里的数据最可信，直接覆盖文本/OCR 抠出来的（可能是乱码里的假数字） */
    if (result.qr) {
      ['amount', 'date', 'no'].forEach(k => { if (result.qr[k]) fields[k] = result.qr[k]; });
      fields.qrRaw = result.qr.raw;
    }
    /* 扫描件 OCR 常是乱码，硬抠出的金额不可信。中文识别 < 6 字就当 OCR 失败，
       金额从文件名兜底；但二维码已给出字段时别清掉。 */
    const cjkCount = (String(result.raw || '').match(/[\u4e00-\u9fa5]/g) || []).length;
    const ocrUnreliable = result.viaOcr && isPdf && cjkCount < 6 && !result.qr;
    if (ocrUnreliable) { fields.amount = ''; fields.date = ''; fields.no = ''; }
    if (!fields.amount) {
      const fn = String((file && file.name) || '');
      const fm = fn.match(/(?:^|[_\s-])(\d{1,4}(?:\.\d{1,2}))(?:[_\s-]|$)/);
      if (fm) { fields.amount = fm[1]; fields.fromFileName = true; }
    }
    /* 告诉界面识别来源：二维码直读 / 文本层 / OCR / OFD */
    fields.source = result.qr ? 'qr' : isOfd ? 'ofd' : result.viaOcr ? 'ocr' : 'text';

    /* 行程：发票自带的（通行费进出口、铁路「广州南-明珠」）和独立行程单共用一套解析，
       差别只在 kind = 'trip' 时进「行程」区，不占发票金额清单 */
    const trip = extractTrips(result.raw, (file && file.name) || '');
    if (trip) {
      fields.trips = trip.legs;
      fields.tripKind = trip.kind;
      fields.tripTotal = trip.total;
      fields.tripAsInvoice = trip.asInvoice;
      fields.tripSeat = trip.seat;
      fields.tripCode = trip.code;
      fields.tripCodeType = trip.codeType;
      fields.tripPassenger = trip.passenger;
      fields.tripRaw = trip.raw;
    }
    fields.tripDoc = isTripDoc(result.raw);
    fields.kind = fields.tripDoc ? 'trip' : 'invoice';
    return fields;
  }

  function available() { return typeof Tesseract !== 'undefined'; }
  function pdfAvailable() { return typeof pdfjsLib !== 'undefined'; }
  function ofdAvailable() { return typeof fflate !== 'undefined'; }
  function qrAvailable() { return typeof jsQR !== 'undefined'; }
  function destroy() { if (worker) { try { worker.terminate(); } catch (e) {} worker = null; workerPromise = null; } }

  return { recognize, recognizeImage, recognizePdf, recognizeOfd, extract, parseQr,
    extractTrips, isTripDoc, tripFromFileName, TRIP_KIND,
    available, pdfAvailable, ofdAvailable, qrAvailable, destroy };
})();
if (typeof window !== 'undefined') window.InvoiceOCR = InvoiceOCR;
if (typeof module !== 'undefined' && module.exports) module.exports = InvoiceOCR;
