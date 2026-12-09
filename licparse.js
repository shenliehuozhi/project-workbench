/* 项目工作台 · License 文件解析（纯前端，无外部依赖）
 *
 * 目标：上传授权文件之后，把文件里本来就写着的到期日、授权对象、绑定 SN
 * 直接读出来，不用再手工抄一遍，也不会抄错。
 *
 * 支持三类（与 nsf_lic.py 的复现保持一致）：
 *   1. NSFL 容器 v1（NSFOCUS 的 .lic）：16 字节头 + r(32) + s(32) + AES-128-CBC 密文，
 *      明文是 XML。key/iv 由 r^s 逐字节派生；4 字节折叠校验；ECDSA P-256 验签。
 *   2. 加密容器 v2：256 字节 RSA-2048 头（公钥运算还原出版本/明文长度/AES-256 key，
 *      IV 全零）+ AES-256-CBC 密文 + PKCS#7 填充。解密需设备上的 coll.pub（DER SPKI），
 *      没有公钥时给出可操作的诊断，而不是笼统的「没认出」。
 *   3. 明文 XML / 纯文本：直接按标签或关键字提取。
 *
 * 只做读取：不解密授权以外的文件、不签发、不修改、不伪造。
 * 验签只作为一条标注（签发的公钥是否在已知清单里），不参与「能不能用」的判断。
 */
'use strict';

const LicParse = (function () {
  const SUBTLE = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;

  /* 产品类别别名：<product type> 是厂商自己的产品线代号，少数代号要在台账里换个叫法。
     ICEYE 各张证书（NIDS / NIPS）统一归到 NIDPS，跟设备侧口径一致。 */
  const CATEGORY_ALIAS = { ICEYE: 'NIDPS' };
  const categoryOf = v => {
    const s = String(v == null ? '' : v).trim();
    return CATEGORY_ALIAS[s.toUpperCase()] || s;
  };

  /* ---------- 已知签发公钥（P-256，64 字节 X||Y） ----------
     全部来自真实证书签名反推 / 厂商内置，见 pubkeys/index.txt：
       default       内置兜底公钥（LicParseTest.exe 0xA4A6A0）
       group_*       同批多张证书交叉验证一致，可信
       single_coll_* 仅一张证书可验证，仍作为「已匹配」提示但不声称绝对可信
     没匹配上只说明「不在这份清单里」，不代表证书无效 —— 界面只写「未匹配签发公钥」。 */
  const KNOWN_KEYS = [
    {
      id: 'default', name: '内置默认公钥',
      hex: '30486694443416aa16be61a2415c720be2f343b7fa5ac2eceaff29c2f4d8d17c' +
        '159c0cd27391697b68197604e8d4423fa61cee7fd1c2622c9aa43af0f195d4dd'
    },
    {
      id: 'group-20c803', name: '签发组 20C803（ESPC / LAS 等）',
      hex: '21d48caec834e9a0664188078111f158094461313127ba354eb24e3d4f8332684' +
        '01592ad409a4c1cd6f7a21275b9b5ceb5781f94e6255d751f47d0e4a1620ab5'
    },
    {
      id: 'group-568237', name: '签发组 568237（ICEYE / NF / SAS 等）',
      hex: '17410a604734756ad832b37d0b619bf86b00f67eff6c02c4f8c829c1016d46cb' +
        '9c5c1796516cc03965b1733dd86af6107ac3ce4229a722ce8cd2c90533759903'
    },
    {
      id: 'single-coll-221', name: '证书签发公钥（coll-221，单样本）',
      hex: '209b31b091493ec50353c2aad277b25383809386409fcbc2ee41c2f2e03921bc' +
        'd6caa86070d5d9e0d1e04f88baaa15e51c5b97b25a349d67d048648b683e76d4'
    }
  ];
  const extraKeys = [];       /* 外部追加的 P-256 公钥 */
  const rsaPubs = [];         /* v2 容器用的 RSA-2048 公钥（DER SPKI） */

  /* ---------- 字节与编码小工具 ---------- */
  function concat(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }
  function eqBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function hexOf(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
    return s;
  }
  function hexBytes(h) {
    h = String(h || '').replace(/[^0-9a-f]/gi, '');
    if (h.length % 2) h = h.slice(0, -1);
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function b64u(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function sha256(u8) {
    return SUBTLE.digest('SHA-256', u8).then(buf => new Uint8Array(buf));
  }
  function decodeText(u8) {
    let b = u8;
    if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) b = b.subarray(3);
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(b).replace(/\u0000/g, '');
    } catch (e) {
      let s = '';
      for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
      return s;
    }
  }
  function decodeEntities(s) {
    return String(s || '').replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
      return String.fromCodePoint(parseInt(e.slice(1), 10));
    });
  }

  /* ---------- NSFL v1：校验和折叠 ----------
     逐字节 add / xor 交替；每个 8 字节组的遍历顺序被编译器重排过，
     顺序必须照抄，换成顺序 qword 求和算出来的值一定对不上。 */
  function fold(order, start) {
    let a = (order[0] + order[1]) & 0xFF;
    let op = start;
    for (let i = 2; i < order.length; i++) {
      a = (op === 'x') ? (a ^ order[i]) : (a + order[i]);
      a &= 0xFF;
      op = (op === 'x') ? '+' : 'x';
    }
    return a;
  }
  function checksum4(d) {
    return new Uint8Array([
      fold([d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7]], 'x'),
      fold([d[14], d[15], d[13], d[12], d[11], d[10], d[9], d[8]], 'x'),
      fold([d[16], d[23], d[17], d[22], d[18], d[21], d[19], d[20]], 'x'),
      fold([d[24], d[31], d[30], d[25], d[29], d[26], d[28], d[27]], 'x')
    ]);
  }
  /* key = C[0:16]，iv = C[16:32]；C 由 r^s 逐个字节变换得到 */
  function deriveKeyIv(r, s) {
    const c = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      const x = r[i] ^ s[i];
      c[i] = (((x - 2) << 5) & 0xFF) | ((x + 0x9E) >> 3);
    }
    return [c.subarray(0, 16), c.subarray(16, 32)];
  }
  function aesCbcDecrypt(key, iv, ct) {
    return SUBTLE.importKey('raw', key, { name: 'AES-CBC' }, false, ['decrypt'])
      .then(k => SUBTLE.decrypt({ name: 'AES-CBC', iv: iv }, k, ct))
      .then(buf => new Uint8Array(buf));
  }
  /* WebCrypto 的 ECDSA 签名格式就是 r||s，与容器里的 64 字节一致 */
  function verifyP256(pub, payload, sig) {
    if (!SUBTLE || pub.length < 64) return Promise.resolve(false);
    const jwk = {
      kty: 'EC', crv: 'P-256', ext: true,
      x: b64u(pub.subarray(0, 32)), y: b64u(pub.subarray(32, 64))
    };
    return SUBTLE.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      .then(k => SUBTLE.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, sig, payload))
      .catch(() => false);
  }
  function allKeys() {
    const list = KNOWN_KEYS.map(k => ({ id: k.id, name: k.name, bytes: hexBytes(k.hex) }))
      .filter(k => k.bytes.length === 64);
    return list.concat(extraKeys.map(k => ({ id: k.id, name: k.name, bytes: hexBytes(k.hex) }))
      .filter(k => k.bytes.length === 64));
  }

  /* ---------- v2：RSA-2048 公钥（DER SubjectPublicKeyInfo） ---------- */
  function derTlv(buf, off) {
    if (off + 2 > buf.length) throw new Error('DER 长度不足');
    const tag = buf[off];
    let ln = buf[off + 1];
    off += 2;
    if (ln & 0x80) {
      const nb = ln & 0x7F;
      if (!nb || nb > 4 || off + nb > buf.length) throw new Error('DER 长度域非法');
      ln = 0;
      for (let i = 0; i < nb; i++) ln = ln * 256 + buf[off + i];
      off += nb;
    }
    if (off + ln > buf.length) throw new Error('DER 内容越界');
    return { tag: tag, body: buf.subarray(off, off + ln), next: off + ln };
  }
  /* d2i_RSA_PUBKEY：DER SPKI -> { n, e }（BigInt） */
  function parseRsaPubDer(der) {
    const b = der instanceof Uint8Array ? der : hexBytes(der);
    const seq = derTlv(b, 0);
    if (seq.tag !== 0x30) throw new Error('不是 DER SEQUENCE');
    let t = derTlv(seq.body, 0);                  // AlgorithmIdentifier
    if (t.tag !== 0x30) throw new Error('算法标识缺失');
    t = derTlv(seq.body, t.next);                // BIT STRING
    if (t.tag !== 0x03 || !t.body.length || t.body[0] !== 0) throw new Error('SPKI 不是 BIT STRING');
    const rs = derTlv(t.body, 1);                // RSAPublicKey
    if (rs.tag !== 0x30) throw new Error('RSAPublicKey 缺失');
    const nTlv = derTlv(rs.body, 0);
    const eTlv = derTlv(rs.body, nTlv.next);
    if (nTlv.tag !== 0x02 || eTlv.tag !== 0x02) throw new Error('RSA n/e 不是 INTEGER');
    /* DER INTEGER 为正数时前面补一个 0x00 符号位，位长要按去掉符号位后的实际字节算 */
    const stripSign = u => (u.length > 1 && u[0] === 0) ? u.subarray(1) : u;
    const nb = stripSign(nTlv.body);
    const toInt = u => { let v = 0n; for (let i = 0; i < u.length; i++) v = (v << 8n) | BigInt(u[i]); return v; };
    return { n: toInt(nb), e: toInt(stripSign(eTlv.body)), bits: nb.length * 8 };
  }
  function modPow(base, exp, mod) {
    let r = 1n;
    base %= mod;
    while (exp > 0n) {
      if (exp & 1n) r = r * base % mod;
      base = base * base % mod;
      exp >>= 1n;
    }
    return r;
  }
  function bigToBytes(v, len) {
    const out = new Uint8Array(len);
    for (let i = len - 1; i >= 0; i--) { out[i] = Number(v & 255n); v >>= 8n; }
    return out;
  }
  function bytesToBig(u8) {
    let v = 0n;
    for (let i = 0; i < u8.length; i++) v = (v << 8n) | BigInt(u8[i]);
    return v;
  }
  const V2_HEAD = 256;
  /* 参考脚本用 >7.5；实测真实 v2 样本约 7.8，但内容重复的短证书可能略低于 7.5，
     这里放到 7.2 并配合「256 字节以上 + 16 字节对齐 + 非 NSFL + 非 XML」四重条件，
     避免把低熵的合法 v2 误判成未知文件。 */
  const V2_ENTROPY_MIN = 7.2;
  async function parseLicV2(bytes, rsa) {
    if (bytes.length <= V2_HEAD) throw new Error('v2 容器长度 ' + bytes.length + ' <= ' + V2_HEAD);
    if (bytes.length % 16) throw new Error('v2 密文长度不是 16 的倍数');
    const c = bytesToBig(bytes.subarray(0, V2_HEAD));
    if (c >= rsa.n) throw new Error('头部块 >= RSA 模数，公钥不匹配');
    const p = bigToBytes(modPow(c, rsa.e, rsa.n), V2_HEAD);
    if (p[0] !== 0) throw new Error('版本字节 ' + p[0].toString(16) + ' != 00，公钥不对或文件损坏');
    const ptLen = p[1] | (p[2] << 8);
    const key = p.subarray(0, 32);
    const iv = new Uint8Array(16);
    /* WebCrypto 的 AES-CBC.decrypt 会自动去掉 PKCS#7 填充，这里拿到的已是明文，
       不要再 unpadPkcs7 —— 否则真实证书 XML 末尾的 \r\n(0x0A) 会被当成 10 字节填充而报错。
       （合成测试曾因 XML 恰好 16 字节对齐、填充为整块 0x10 而侥幸通过。） */
    const plain = await aesCbcDecrypt(key, iv, bytes.subarray(V2_HEAD));
    if (plain.length !== ptLen) throw new Error('明文 ' + plain.length + ' 字节 != 头部声明 ' + ptLen);
    return plain;
  }

  /* ---------- 容器分类 / 诊断 ---------- */
  function entropy(u8) {
    const cnt = new Map();
    for (let i = 0; i < u8.length; i++) cnt.set(u8[i], (cnt.get(u8[i]) || 0) + 1);
    let h = 0;
    const n = u8.length || 1;
    cnt.forEach(c => { const p = c / n; h -= p * Math.log2(p); });
    return h;
  }
  function classifyContainer(bytes) {
    if (!bytes || !bytes.length) return 'unknown';
    let s = '';
    for (let i = 0; i < Math.min(bytes.length, 64); i++) s += String.fromCharCode(bytes[i]);
    if (s.trim().charAt(0) === '<') return 'xml';
    if (bytes[0] === 0x4E && bytes[1] === 0x53 && bytes[2] === 0x46 && bytes[3] === 0x4C) return 'legacy';
    if (bytes.length > V2_HEAD && bytes.length % 16 === 0 && entropy(bytes) > V2_ENTROPY_MIN) return 'v2';
    return 'unknown';
  }
  function diagnoseContainer(bytes) {
    const ent = entropy(bytes);
    const cls = classifyContainer(bytes);
    const text = {
      xml: '明文 XML', legacy: 'NSFL 容器 v1', v2: '加密容器 v2', unknown: '未知'
    }[cls];
    const lines = [
      '大小：' + bytes.length + ' 字节',
      '16 字节对齐：' + (bytes.length % 16 === 0 ? '是' : '否'),
      '熵：' + ent.toFixed(3) + ' bit/byte（>7.5 基本可判定加密或压缩）',
      '魔数：' + hexOf(bytes.subarray(0, 4)),
      '判定：' + text
    ];
    if (cls === 'v2') {
      lines.push('头部 256 字节：RSA-2048 块，公钥运算还原出版本/明文长度/AES-256 key');
      lines.push('其余：AES-256-CBC 密文（IV 全零，PKCS#7 填充）');
      lines.push('解密需要设备上的 coll.pub（DER SubjectPublicKeyInfo），导入后重新上传即可');
    } else if (cls === 'legacy') {
      lines.push('NSFL v1：AES key/iv 由文件内 r⊕s 派生，4 字节折叠校验 + ECDSA P-256 验签');
    }
    return { cls: cls, text: text, size: bytes.length, entropy: ent, aligned: bytes.length % 16 === 0, lines: lines };
  }

  /* ---------- 日期 ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validYmd(y, m, d) {
    if (!(y > 1990 && y < 2200) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  function dateOf(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return validYmd(+m[1], +m[2], +m[3]) ? m[1] + '-' + m[2] + '-' + m[3] : '';
    m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m && validYmd(+m[1], +m[2], +m[3])) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    m = s.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (m && validYmd(+m[1], +m[2], +m[3])) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    return '';
  }

  /* ---------- 文件名里的序列号 ----------
     部分产品线（COLLAPSAR 等）出的证书正文不写 <serial>，但厂商的文件名一直带着它：
       coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic  →  26-41-JZ-0033
       iceye-NIPS-GDSDNCSYYH-26-10-JZ-0518.lic  →  26-10-JZ-0518
     文件名结构是「产品-渠道-客户-序列号」，客户代号是长字母串，序列号是
     「年份两位-批次两位-短段…」：从尾部往前收，遇到长字母段（客户代号）就停，
     再从收集到的段里找第一个「两位年份 + 两位数字」的位置作为序列号起点。
     只在「内容确实没有 SN」时兜底；宁可认不出，也不猜半截 —— coll-GF-0086.lic
     只带尾段（正文里是 26-35-GF-0086），这种不匹配，留给正文或人工处理。 */
  function serialFromName(name) {
    const base = String(name == null ? '' : name).replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
      /* 同一份文件重复下载会被浏览器加「 (1)」「（2）」，先摘掉再认 */
      .replace(/\s*[(（]\d+[)）]\s*$/, '').trim();
    if (!base) return '';
    const parts = base.split('-').filter(Boolean);
    const tail = [];
    for (let i = parts.length - 1; i >= 0; i--) {
      const g = parts[i];
      if (!/^[A-Za-z0-9]{1,6}$/.test(g)) break;          // 太长：客户代号 / 产品名
      if (!/\d/.test(g) && g.length > 2) break;           // 纯字母不短于 3 位：同上
      tail.unshift(g);
      if (tail.length > 6) break;
    }
    /* 起点：两位年份（10–29）+ 紧跟两位数字，且后面至少还有一段 */
    for (let i = 0; i + 2 < tail.length; i++) {
      if (/^[12]\d$/.test(tail[i]) && /^\d{2}$/.test(tail[i + 1])) {
        const sn = tail.slice(i).join('-').toUpperCase();
        return sn.length >= 8 ? sn : '';
      }
    }
    return '';
  }
  /* 成功的解析结果补一次：正文没有 SN 才用文件名的，来源记在 fields.serialFrom 上，
     核对时据此区分「签名内的身份位」和「从文件名读来的标注」 */
  function fillSerialFromName(res, name) {
    if (!res || !res.ok) return res;
    const f = res.fields || (res.fields = {});
    if (f.serial) return res;
    const sn = serialFromName(name || res.name);
    if (!sn) return res;
    f.serial = sn;
    f.serialFrom = 'name';
    res.steps.push({ ok: true, text: '正文没有序列号，按文件名补 SN：' + sn });
    return res;
  }

  /* ---------- 轻量 XML 读取（浏览器 / Node 通用，不依赖 DOMParser） ----------
     厂商的授权 XML 都是「标签 + 属性」的扁平结构，属性名/结构在不同产品线间
     略有差异（<user name> 与 <user>文本</user>、<expiration begin> 与 start、
     <hash> 与 <hashes><hash>），所以用节点扫描统一收拢，浏览器和 Node 行为一致。 */
  function xmlNodes(text) {
    const root = { tag: '#root', attrs: {}, text: '', children: [], parent: null };
    const stack = [root];
    const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[5] !== undefined) {
        const t = m[5].replace(/\s+/g, ' ').trim();
        if (t) stack[stack.length - 1].text += (stack[stack.length - 1].text ? ' ' : '') + decodeEntities(t);
      } else if (m[1]) {
        if (stack.length > 1) stack.pop();
      } else if (m[2]) {
        const attrs = {};
        const ar = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
        let am;
        while ((am = ar.exec(m[3] || ''))) attrs[am[1].toLowerCase()] = decodeEntities(am[3] !== undefined ? am[3] : am[4]);
        const node = { tag: m[2].toLowerCase(), attrs: attrs, text: '', children: [], parent: stack[stack.length - 1] };
        node.parent.children.push(node);
        if (!m[4]) stack.push(node);
      }
    }
    return root;
  }
  function walk(node, tag, out) {
    (node.children || []).forEach(c => {
      if (c.tag === tag) out.push(c);
      walk(c, tag, out);
    });
    return out;
  }
  function firstOf(node, tag) { return walk(node, tag, [])[0] || null; }
  function attr(node, name) { return (node && node.attrs && node.attrs[String(name).toLowerCase()]) || ''; }

  /* ---------- NGFW（NF 下一代防火墙）的特性模块 ----------
     NF 把能力拆成一串 <feature name="ips" enabled="1" expiration="2027-10-04" capacity=""/>：
     有的是模块开关（fw / qos / ddos / ipsecvpn …），有的是特征库订阅（appid / ips / av / url，
     带自己的 expiration，往往比证书本身更早到期）。
     设备侧和它的授权接口都按「特性 + 中文名」展示（waf_rule=WEB防护规则库、nti=威胁情报库 …），
     所以这里带一张对照表：证书里只有英文代码，中文名由这张表补上。
     表里没有的代码不硬编中文，界面上照原代码显示并标「中文名待补」，免得写错意思。 */
  const NGFW_FEATURE_CN = {
    /* 特征库 / 规则库订阅（带到期日，最需要盯的就是这几项） */
    appid: '应用特征库',
    ips: '入侵防护特征库',
    av: '病毒特征库',
    url: 'URL 分类库',
    waf_rule: 'WEB 防护规则库',
    nti: '威胁情报库',
    /* 功能模块（开关型） */
    fw: '传统防火墙',
    qos: '流量管理',
    ddos: 'DDoS 防护',
    ipsecvpn: 'IPSec VPN',
    sslvpn: 'SSL VPN',
    assets: '资产识别',
    atp: '高级威胁防护',
    rsas: '漏洞扫描（RSAS）',
    ks8: '容器安全（K8s）',
    protection_traffic: '防护带宽',
    protection_times: '防护次数'
  };
  /* ICEYE（NIDPS）把授权模块写成 <service><function name="idps" .../>，名字是下划线代码。
     中文名按设备「授权模块」页的叫法对齐（appid/ips/av/url 那套是 NF 的口径，不要混用）：
       lic_auth_modules / lic_auth_cloud / lic_auth_update 里能对上的就照抄。 */
  const ICEYE_FUNC_CN = {
    idps: '入侵防护',
    application_management: '应用管理',
    url_category: 'URL 分类库',
    antivirus: '病毒库',
    av_stream: '流式防病毒',
    reputation_lib: '系统规则库',
    nti: '威胁情报检测',
    tac_cloud: '威胁情报攻击源追溯',
    ssl: 'SSL 解密',
    /* 设备模块列表里有、证书暂时没出现的，先留着，遇到就自动对上 */
    traffic: '流量管理',
    dlp: '数据泄露防护',
    sandbox: '云端沙箱检测',
    engine_update: '引擎软件更新'
  };
  /* <pubservice> 里的云服务子标签：tac 就是证书 service 里的 tac_cloud */
  const ICEYE_PUB_ALIAS = { nti: 'nti', tac: 'tac_cloud' };
  const iceyeCn = key => ICEYE_FUNC_CN[String(key || '').toLowerCase()] || '';

  /* ICEYE 的 model 才是真正的型号：ips = 入侵防御（NIPS）、ids = 入侵检测（NIDS）。
     <product type="ICEYE" model="ips"> 与老证书 <private><config model="ips"> 两种位置都读。 */
  const MODEL_CN = {
    ips: { code: 'NIPS', cn: '入侵防御' },
    ids: { code: 'NIDS', cn: '入侵检测' }
  };
  const modelTypeOf = m => {
    const x = MODEL_CN[String(m || '').trim().toLowerCase()];
    return x ? x.code : '';
  };
  const modelLabelOf = m => {
    const x = MODEL_CN[String(m || '').trim().toLowerCase()];
    return x ? x.code + '（' + x.cn + '）' : '';
  };
  const featureCn = key => NGFW_FEATURE_CN[String(key || '').toLowerCase()] || '';
  /* enabled 在 XML 里是 "1"/"0"，也见过 true/false：统一成 'on' / 'off' / '' */
  function flagOn(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'yes' || s === 'on') return 'on';
    if (s === '0' || s === 'false' || s === 'no' || s === 'off') return 'off';
    return '';
  }

  function nsfFields(text) {
    const root = xmlNodes(text);
    const lic = firstOf(root, 'license');
    if (!lic) return null;
    const get = tag => firstOf(lic, tag);
    const val = tag => { const n = get(tag); return n ? (n.text || '').trim() : ''; };
    const prod = get('product');
    const pdetail = get('product_detail') || get('productdetails');
    const exp = get('expiration');
    const user = get('user');
    const ser = get('serial');
    const cfg = get('config');
    /* 产品类别主要读 <product type>（COLLAPSAR / ADS / ICEYE …），ICEYE 统一记 NIDPS；
       product_detail/type 只在 <product type> 缺失时兜底 */
    const productType = categoryOf(attr(prod, 'type') || val('product') ||
      attr(firstOf(pdetail || lic, 'type'), 'value') || attr(pdetail || lic, 'type') ||
      attr(firstOf(pdetail || lic, 'category'), 'value'));
    const f = {
      certId: attr(lic, 'id'),
      licType: attr(lic, 'type'),
      certVersion: attr(lic, 'version'),
      product: attr(prod, 'type') || val('product'),
      productType: productType,
      productVersion: attr(prod, 'version'),
      mode: attr(prod, 'mode') || attr(cfg, 'mode'),
      /* 先读 <product model>（新证书），老证书才退回 <private><config model> */
      model: attr(prod, 'model') || attr(cfg, 'model'),
      typeDesc: attr(get('type_desc'), 'value'),
      /* COLLAPSAR 用 <user>文本</user>，老证书用 <user name="..."/>，两种都收 */
      subject: val('user') || attr(user, 'name'),
      serial: attr(ser, 'value') || val('serial'),
      beginAt: dateOf(attr(exp, 'start') || attr(exp, 'begin')),
      expireAt: dateOf(attr(exp, 'end')),
      seats: [], details: [], services: [], flags: [], features: []
    };
    /* 型号：ICEYE 证书的 model="ips"/"ids" 就是 NIPS / NIDS，直接给出可读叫法。
       modelType 是给「产品类别」那格用的（按 model 显示，全大写），modelLabel 带中文解释 */
    f.modelType = modelTypeOf(f.model);
    f.modelLabel = modelLabelOf(f.model);
    /* 指纹可能有多条（多机/多指纹证书）：全部保留，fingerprint 仍取第一条兼容旧逻辑 */
    const hashes = walk(lic, 'hash', []);
    f.fingerprints = hashes.map(h => attr(h, 'value')).filter(Boolean);
    f.fingerprint = f.fingerprints[0] || '';
    f.hashCount = attr(get('hashes'), 'count') || String(f.fingerprints.length || '');
    [['user', '用户'], ['server', '服务器'], ['nic', '网口'], ['dev', '设备数'],
      ['engine', '引擎'], ['language', '语言'], ['version', '版本'], ['libversion', '库版本']].forEach(([a, label]) => {
      const v = attr(cfg, a);
      if (v && !f.seats.some(s => s.value === v)) f.seats.push({ label: label, value: v });
    });
    /* <private> / <pubservice> 的授权细节：主机数、硬件指纹、云授权、增值服务等
       feature 单独结构化（见下），这里跳过，免得同一批特性又被拼成一行糊状文本 */
    [['private', '私有段'], ['pubservice', '增值服务']].forEach(([tag, label]) => {
      const box = get(tag);
      if (!box) return;
      (box.children || []).forEach(ch => {
        if (ch.tag === 'feature') return;
        const kv = Object.keys(ch.attrs || {}).map(k => k + '=' + ch.attrs[k]).join(' ');
        const value = (kv || (ch.text || '').trim()).replace(/\s+/g, ' ').slice(0, 120);
        if (!value) return;
        f.details.push({ label: label + '·' + ch.tag, value: value });
      });
    });
    /* NGFW 的特性模块：<feature name="ips" enabled="1" expiration="2027-10-04" capacity=""/>
       按原文顺序收；中文名查对照表，查不到就留空（界面标「中文名待补」） */
    walk(lic, 'feature', []).forEach(fn => {
      const key = String(attr(fn, 'name') || '').trim();
      if (!key || f.features.some(x => x.key.toLowerCase() === key.toLowerCase())) return;
      f.features.push({
        key: key, cn: featureCn(key),
        enabled: flagOn(attr(fn, 'enabled')),
        expiration: dateOf(attr(fn, 'expiration')),
        capacity: String(attr(fn, 'capacity') || '').trim()
      });
    });
    /* <service>/<function-group> 里的功能项与起止时间：订阅类证书的真正到期分散在这里 */
    ['service', 'function-group'].forEach(tag => {
      const box = get(tag);
      if (!box) return;
      walk(box, 'function', []).forEach(fn => {
        const name = attr(fn, 'name') || attr(fn, 'appalias') || attr(fn, 'id');
        if (!name) return;
        f.services.push({
          name: name, enabled: attr(fn, 'enabled'),
          begin: dateOf(attr(fn, 'begin_time') || attr(fn, 'begin')),
          end: dateOf(attr(fn, 'end_time') || attr(fn, 'end'))
        });
      });
    });
    walk(lic, 'app', []).forEach(ap => {
      const name = attr(ap, 'appalias') || attr(ap, 'name') || attr(ap, 'appid');
      if (name) f.services.push({ name: name, enabled: attr(ap, 'enabled'), begin: '', end: '' });
    });
    /* ICEYE（NIDPS）把授权模块写在 <service><function name="idps" begin_time end_time/>，
       和 NGFW 的 <feature> 是同一层意思：并进 features，界面统一按「特性模块」展示。
       停用的模块也留着（能看出「买了没开」），各自的起止就是那条订阅的截止。 */
    if (/^ICEYE$/i.test(f.product) || /^NIDPS$/i.test(f.productType)) {
      f.services.forEach(sv => {
        const key = String(sv.name || '').trim();
        if (!key || f.features.some(x => x.key.toLowerCase() === key.toLowerCase())) return;
        f.features.push({
          key: key, cn: iceyeCn(key), enabled: flagOn(sv.enabled),
          expiration: sv.end || '', capacity: ''
        });
      });
      /* 云服务的 key 有的只写在 <pubservice>（nti / tac），没有起止：
         并到同名模块上，别在特性表里再开一行重复的 */
      const pub = get('pubservice');
      (pub && pub.children ? pub.children : []).forEach(ch => {
        const key = ICEYE_PUB_ALIAS[String(ch.tag || '').toLowerCase()];
        if (!key) return;
        const hit = f.features.find(x => x.key.toLowerCase() === key.toLowerCase());
        if (hit) {
          if (!hit.cn) hit.cn = iceyeCn(key);
          if (!hit.enabled) hit.enabled = 'on';
          return;
        }
        f.features.push({ key: key, cn: iceyeCn(key), enabled: 'on', expiration: '', capacity: '' });
      });
    }
    const sms = get('nscloudsms');
    if (sms) f.flags.push('云短信 ' + (attr(sms, 'isuse') === 'true' ? '开' : '关') + (attr(sms, 'value') ? '（额度 ' + attr(sms, 'value') + '）' : ''));
    const pcl = get('publiccloud');
    if (pcl && attr(pcl, 'type')) f.flags.push('公有云 ' + attr(pcl, 'type'));
    const le = get('logengine');
    if (le) f.flags.push('录屏 ' + (attr(le, 'screenrecord') === 'true' ? '开' : '关'));
    const desc = get('desc');
    if (attr(desc, 'value')) f.desc = attr(desc, 'value');
    return f;
  }

  /* ---------- 字段提取：其它格式的兜底 ---------- */
  function genericFields(text) {
    const t = String(text || '');
    const date = re => { const m = t.match(re); return m ? dateOf(m[1]) : ''; };
    const out = {};
    const D = '(\\d{4}[-/.年]?\\d{1,2}[-/.月]?\\d{1,2}日?|\\d{8})';
    out.expireAt = date(new RegExp('(?:expir\\w*|valid\\s*(?:to|until|thru|till)?|not\\s*after|到期|有效期至|有效截止)' + '[^0-9]{0,24}' + D, 'i'));
    out.beginAt = date(new RegExp('(?:begin|start|issue[ds]?|effective|生效|起始|签发)' + '[^0-9]{0,24}' + D, 'i'));
    /* XML 形式 <serial value="X"/>：先按属性取，避免关键字正则把 value 当成序列号 */
    const attrSn = t.match(/<serial\b[^>]*\bvalue\s*=\s*["']([^"']+)["']/i);
    const sn = attrSn ? [, attrSn[1]] : t.match(/(?:serial(?:\s*(?:no\.?|number))?|s\/n|sn|序列号|设备序列号)\s*[:=#]?\s*["']?([A-Za-z0-9][A-Za-z0-9._-]{4,})/i);
    if (sn) out.serial = sn[1];
    const id = t.match(/(?:licen[cs]e\s*(?:id|no\.?)|证书\s*编号|cert(?:ificate)?\s*(?:id|no\.?))\s*[:=#]?\s*["']?([A-Za-z0-9-]{3,})/i);
    if (id) out.certId = id[1];
    const attrUser = t.match(/<user\b[^>]*\bname\s*=\s*["']([^"']+)["']/i) || t.match(/<user\b[^>]*>([^<]+)<\/user>/i);
    const who = attrUser ? [, attrUser[1]] : t.match(/(?:licensed\s*to|customer|company|授权对象|用户名称)\s*[:=]\s*["']?([^"'\r\n;<]{2,60})/i);
    if (who) out.subject = who[1].trim();
    return out;
  }

  function mergeFields(base, extra) {
    const out = Object.assign({}, base || {});
    Object.keys(extra || {}).forEach(k => {
      if (extra[k] && !(Array.isArray(out[k]) && out[k].length) && !out[k]) out[k] = extra[k];
    });
    return out;
  }
  function applyFields(res, plain) {
    const nsf = nsfFields(plain);
    res.fields = mergeFields(nsf, genericFields(plain));
    if (nsf) res.steps.push({ ok: true, text: 'XML 结构识别：license 节点，提取 ' + countFields(res.fields) + ' 项' });
    return nsf;
  }

  /* ---------- NSFL v1 解析 ---------- */
  async function parseNsfl(bytes, res) {
    const step = (ok, text) => res.steps.push({ ok: ok === null ? null : !!ok, text: text });
    const n = bytes.length;
    const ver = bytes[4] | (bytes[5] << 8);
    const body = (bytes[8] | (bytes[9] << 8) | (bytes[10] << 16) | (bytes[11] << 24)) >>> 0;
    if (n <= 0x60) { res.error = '文件只有 ' + n + ' 字节，不像完整的授权文件'; return false; }
    if (ver > 0x100) { res.error = '容器版本号 0x' + ver.toString(16) + ' 超出预期'; return false; }
    if (bytes[6] & 1) { res.error = '容器标志位不符（flags bit0 应为 0）'; return false; }
    if (body < 0x50 || body % 16 || body + 0x10 !== n) {
      res.error = '长度字段与文件大小不一致（body ' + body + ' + 16 ≠ ' + n + '），文件可能不完整';
      return false;
    }
    step(true, '容器识别：NSFL v' + ver.toString(16) + '，签名 64 字节 + 密文 ' + (body - 0x40) + ' 字节');

    const digest = await sha256(concat(bytes.subarray(0, 0xC), bytes.subarray(0x10)));
    const calc = checksum4(digest);
    const stored = bytes.subarray(0xC, 0x10);
    if (!eqBytes(calc, stored)) {
      res.error = '校验和不符（计算 ' + hexOf(calc) + '，文件 ' + hexOf(stored) + '），文件被改动或不是标准容器';
      step(false, 'SHA-256 折叠校验');
      return false;
    }
    step(true, 'SHA-256 折叠校验通过（' + hexOf(calc) + '）');

    if (!SUBTLE) {
      res.error = '这个地址下浏览器关闭了加密能力（局域网 http 访问时会这样）：请在这台服务器本机打开工作台再解析';
      return false;
    }
    const r = bytes.subarray(0x10, 0x30);
    const s = bytes.subarray(0x30, 0x50);
    const kv = deriveKeyIv(r, s);
    let plain;
    try {
      plain = await aesCbcDecrypt(kv[0], kv[1], bytes.subarray(0x50));
    } catch (e) {
      res.error = 'AES-128-CBC 解密失败：填充非法或密钥不匹配';
      step(false, 'AES-128-CBC 解密');
      return false;
    }
    step(true, 'AES-128-CBC 解密，明文 ' + plain.length + ' 字节');

    const sig = concat(r, s);
    let by = '';
    for (const k of allKeys()) {
      /* eslint-disable no-await-in-loop */
      const ok = await verifyP256(k.bytes, plain, sig);
      if (ok) { by = k.name; break; }
    }
    res.sign = by
      ? { state: 'verified', by: by, note: '签名与「' + by + '」匹配，文件自签发后未被改动' }
      : { state: 'unknown', by: '', note: '签发公钥不在已知清单里（各产品线各用自己的公钥），内容仍可读，只是无法确认来源' };
    step(by ? true : null, by ? '签名验证通过（' + by + '）' : '签名未匹配已知公钥，按未验签处理');

    res.ok = true;
    res.fmt = 'NSFL';
    res.plain = decodeText(plain);
    return true;
  }

  /* ---------- v2 解析入口 ---------- */
  async function parseV2Container(bytes, res) {
    res.cls = 'v2';
    const diag = diagnoseContainer(bytes);
    res.diagnosis = diag;
    res.steps.push({ ok: true, text: '容器识别：' + diag.text + '，' + bytes.length + ' 字节，熵 ' + diag.entropy.toFixed(2) });
    if (!rsaPubs.length) {
      res.error = '这是 v2 加密容器（256B RSA 头 + AES-256-CBC），需要设备上的 coll.pub 才能解出内容。' +
        '请在「数据管理 · 设备公钥」导入 coll.pub（DER 格式）后重新上传；原始文件已保留。';
      res.needKey = true;
      res.steps.push({ ok: null, text: '未导入 coll.pub，无法还原 AES key' });
      return false;
    }
    if (!SUBTLE) {
      res.error = '这个地址下浏览器关闭了加密能力（局域网 http 访问时会这样）：请在这台服务器本机打开工作台再解析 v2 容器';
      return false;
    }
    for (const k of rsaPubs) {
      try {
        const plain = await parseLicV2(bytes, k.rsa);
        res.ok = true;
        res.fmt = 'V2';
        res.plain = decodeText(plain);
        res.keyBy = k.name;
        res.sign = { state: 'none', by: '', note: 'v2 头部经 RSA 公钥「' + k.name + '」还原；读取端不做正文验签' };
        res.steps.push({ ok: true, text: 'RSA-2048 公钥还原头部 + AES-256-CBC 解密，明文 ' + plain.length + ' 字节' });
        return true;
      } catch (e) {
        res.steps.push({ ok: null, text: '公钥「' + k.name + '」尝试失败：' + ((e && e.message) || e) });
      }
    }
    res.error = 'v2 容器用已导入的 ' + rsaPubs.length + ' 把设备公钥都解不开，可能公钥不属于这台设备或文件已损坏';
    return false;
  }

  /* ---------- 对外：解析一段字节 ---------- */
  async function parseBytes(bytes, name) {
    const res = {
      ok: false, name: name || '', fmt: '', cls: '', plain: '',
      fields: {}, sign: { state: 'none', by: '', note: '' },
      steps: [], error: '', needKey: false, diagnosis: null
    };
    if (!bytes || !bytes.length) { res.error = '文件为空'; return res; }
    const cls = classifyContainer(bytes);
    res.cls = cls;
    if (cls === 'legacy') {
      if (await parseNsfl(bytes, res)) { applyFields(res, res.plain); fillSerialFromName(res, name); }
      return res;
    }
    if (cls === 'v2') {
      if (await parseV2Container(bytes, res)) { applyFields(res, res.plain); fillSerialFromName(res, name); }
      return res;
    }
    /* 明文 XML / 文本 */
    const text = decodeText(bytes);
    if (!text.trim()) { res.error = '文件里没有可读文本'; return res; }
    const nsf = nsfFields(text);
    const gen = genericFields(text);
    res.fields = mergeFields(nsf, gen);
    if (nsf) {
      res.ok = true; res.fmt = 'XML'; res.plain = text;
      res.steps.push({ ok: true, text: '明文 XML，license 节点结构完整' });
      res.steps.push({ ok: true, text: '提取 ' + countFields(res.fields) + ' 项字段' });
      res.sign = { state: 'none', by: '', note: '明文授权没有容器签名，只能按内容使用' };
      return fillSerialFromName(res, name);
    }
    if (gen.expireAt || gen.serial || gen.certId) {
      res.ok = true; res.fmt = 'TEXT'; res.plain = text;
      res.steps.push({ ok: true, text: '按关键字提取到 ' + countFields(res.fields) + ' 项字段' });
      res.sign = { state: 'none', by: '', note: '非容器格式，内容未经签名校验' };
      return fillSerialFromName(res, name);
    }
    res.error = cls === 'unknown'
      ? '没认出授权内容：' + diagnoseContainer(bytes).lines.join('；')
      : '没认出授权内容：既不是标准容器，也找不到到期日 / 序列号等字段';
    res.diagnosis = diagnoseContainer(bytes);
    return res;
  }
  function countFields(f) {
    return ['certId', 'licType', 'certVersion', 'product', 'productType', 'productVersion', 'mode', 'model',
      'typeDesc', 'subject', 'serial', 'beginAt', 'expireAt'].filter(k => f && f[k]).length +
      ((f && Array.isArray(f.seats)) ? f.seats.length : 0) +
      ((f && Array.isArray(f.details)) ? f.details.length : 0) +
      ((f && Array.isArray(f.services)) ? f.services.length : 0) +
      ((f && Array.isArray(f.features)) ? f.features.length : 0);
  }
  function parseFile(file) {
    return file.arrayBuffer().then(buf => parseBytes(new Uint8Array(buf), file.name));
  }

  /* ---------- 对外：把解析结果压成能落库的精简结构 ---------- */
  function toMeta(res) {
    if (!res || !res.ok) return null;
    const f = res.fields || {};
    const short = (arr, n) => Array.isArray(arr) ? arr.slice(0, n).map(x =>
      typeof x === 'string' ? x : { label: String(x.label || ''), value: String(x.value || '') }) : [];
    return {
      fmt: res.fmt || '', cls: res.cls || '',
      certId: String(f.certId || ''),
      licType: String(f.licType || ''),
      product: String(f.product || ''),
      productType: String(f.productType || ''),
      productVersion: String(f.productVersion || ''),
      certVersion: String(f.certVersion || ''),
      typeDesc: String(f.typeDesc || ''),
      mode: String(f.mode || ''),
      model: String(f.model || ''),
      /* ips → NIPS / ids → NIDS：产品类别按 model 显示时用它，没收录的型号留空 */
      modelType: String(f.modelType || ''),
      /* ips → NIPS（入侵防御）/ ids → NIDS（入侵检测），没收录的型号留空 */
      modelLabel: String(f.modelLabel || ''),
      /* <user name> / <user>文本</user> 在厂商文件里就是「授权给谁」——即客户名称 */
      subject: String(f.subject || ''),
      customer: String(f.subject || ''),
      serial: String(f.serial || ''),
      /* 'name' = 正文没有 SN，这个值是从文件名读来的（只作标注，不当签名内的身份位） */
      serialFrom: f.serialFrom === 'name' ? 'name' : '',
      fingerprint: String(f.fingerprint || '').toUpperCase(),
      fingerprints: short(f.fingerprints, 12).map(x => String(x).toUpperCase()),
      hashCount: String(f.hashCount || ''),
      beginAt: String(f.beginAt || ''),
      expireAt: String(f.expireAt || ''),
      seats: short(f.seats, 8),
      details: short(f.details, 16),
      /* 服务 / 应用是 name + 开关 + 起止，不是 label/value 对，单独收（否则名字会全空） */
      services: Array.isArray(f.services) ? f.services.slice(0, 16).filter(x => x && (x.name || x.label))
        .map(x => ({
          name: String(x.name || x.label || ''), enabled: String(x.enabled || ''),
          begin: String(x.begin || ''), end: String(x.end || '')
        })) : [],
      /* NGFW 特性模块：代码 + 中文名 + 开关 + 各自到期 + 规格，界面上按「特性」成表展示 */
      features: Array.isArray(f.features) ? f.features.slice(0, 40).map(x => ({
        key: String(x.key || ''), cn: String(x.cn || ''),
        enabled: String(x.enabled || ''),
        expiration: String(x.expiration || ''),
        capacity: String(x.capacity || '')
      })) : [],
      flags: short(f.flags, 6).map(x => String(x)),
      desc: String(f.desc || ''),
      sign: res.sign && res.sign.state === 'verified' ? 'verified' : 'unknown',
      signBy: (res.sign && res.sign.by) || '',
      keyBy: String(res.keyBy || ''),
      parsedAt: Date.now()
    };
  }

  function addKey(hex, name) {
    const bytes = hexBytes(hex);
    if (bytes.length !== 64) return false;
    extraKeys.push({ id: 'extra-' + extraKeys.length, name: name || '自定义公钥', hex: hexOf(bytes) });
    return true;
  }
  /* v2 设备公钥：DER SPKI（支持传入 hex 字符串或 Uint8Array） */
  function addRsaPub(der, name) {
    try {
      const rsa = parseRsaPubDer(der);
      if (rsa.bits > 2048 || rsa.bits < 1024) return false;
      const hex = hexOf(der instanceof Uint8Array ? der : hexBytes(der));
      rsaPubs.push({ id: 'rsa-' + rsaPubs.length, name: name || '设备公钥 ' + (rsaPubs.length + 1), hex: hex, rsa: rsa });
      return true;
    } catch (e) { return false; }
  }
  function rsaKeys() {
    return rsaPubs.map(k => ({ id: k.id, name: k.name, hex: k.hex, bits: k.rsa.bits }));
  }

  return {
    parseBytes: parseBytes, parseFile: parseFile, toMeta: toMeta,
    addKey: addKey, keys: allKeys,
    addRsaPub: addRsaPub, rsaKeys: rsaKeys,
    classify: classifyContainer, diagnose: diagnoseContainer,
    dateOf: dateOf, hexOf: hexOf, serialFromName: serialFromName,
    featureCn: featureCn, featureDict: NGFW_FEATURE_CN
  };
})();

/* Node 环境（单测）：浏览器里是全局变量，这里走 CommonJS 导出 */
if (typeof module !== 'undefined' && module.exports) module.exports = { LicParse: LicParse };
