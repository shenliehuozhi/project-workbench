/* 项目工作台 · License 文件解析（纯前端，无外部依赖）
 *
 * 目标：上传授权文件之后，把文件里本来就写着的到期日、授权对象、绑定 SN
 * 直接读出来，不用再手工抄一遍，也不会抄错。
 *
 * 支持两类：
 *   1. NSFL 容器（NSFOCUS 的 .lic）：16 字节头 + r(32) + s(32) + AES-128-CBC 密文，
 *      明文是 XML。key/iv 由 r^s 逐字节派生，不用外部密钥。
 *   2. 明文 XML / 纯文本：直接按标签名或关键字提取。
 *
 * 只做读取：不解密出授权以外的文件、不签发、不修改、不伪造。
 * 验签只作为一条标注（签发的公钥是否在已知清单里），不参与「能不能用」的判断。
 */
'use strict';

const LicParse = (function () {
  const SUBTLE = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;

  /* ---------- 已知签发公钥（P-256，64 字节 X||Y） ----------
     不同产品线各自签发，公钥不同。没匹配上只说明「不在这份清单里」，
     不代表证书无效 —— 所以界面上只写「未匹配签发公钥」，不写「证书无效」。 */
  const KNOWN_KEYS = [
    {
      id: 'default', name: '内置默认公钥',
      hex: '30486694443416aa16be61a2415c720be2f343b7fa5ac2eceaff29c2f4d8d17c' +
        '159c0cd27391697b68197604e8d4423fa61cee7fd1c2622c9aa43af0f195d4dd'
    },
    {
      id: 'line-a', name: '产品线 A',
      hex: '17410a604734756ad832b37d0b619bf86b00f67eff6c02c4f8c829c1016d46cb' +
        '9c5c1796516cc03965b1733dd86af6107ac3ce4229a722ce8cd2c90533759903'
    }
  ];
  const extraKeys = [];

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

  /* ---------- NSFL 容器：校验和折叠 ----------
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

  /* ---------- 字段提取：NSFOCUS 的 XML ---------- */
  function parseXmlDoc(text) {
    if (typeof DOMParser === 'undefined') return null;
    try {
      const doc = new DOMParser().parseFromString(text, 'text/xml');
      if (!doc || doc.getElementsByTagName('parsererror').length) return null;
      const root = doc.documentElement;
      if (!root || root.nodeName === 'parsererror') return null;
      return doc;
    } catch (e) { return null; }
  }
  function nsfFields(text) {
    const doc = parseXmlDoc(text);
    if (!doc) return null;
    const root = doc.documentElement;
    if (String(root.nodeName || '').toLowerCase() !== 'license') return null;
    const q = sel => { try { return root.querySelector(sel); } catch (e) { return null; } };
    const at = (el, n) => (el && el.getAttribute(n)) || '';
    const prod = q('product');
    const exp = q('expiration');
    const user = q('user');
    const ser = q('serial');
    const hash = q('hash') || q('hashes > hash');
    const cfg = q('config') || q('private > config');
    const f = {
      certId: at(root, 'id'),
      licType: at(root, 'type'),
      product: at(prod, 'type'),
      mode: at(prod, 'mode'),
      model: at(cfg, 'model'),
      subject: at(user, 'name'),
      serial: at(ser, 'value'),
      fingerprint: at(hash, 'value'),
      beginAt: dateOf(at(exp, 'begin')),
      expireAt: dateOf(at(exp, 'end')),
      seats: []
    };
    [['user', '用户'], ['server', '服务器'], ['nic', '网口']].forEach(([a, label]) => {
      const v = at(cfg, a);
      if (v) f.seats.push({ label: label, value: v });
    });
    if (at(cfg, 'engine')) f.seats.push({ label: '引擎', value: at(cfg, 'engine') });
    if (at(cfg, 'language')) f.seats.push({ label: '语言', value: at(cfg, 'language') });
    const flags = [];
    const sms = q('nscloudsms');
    if (sms) flags.push('云短信 ' + (at(sms, 'isuse') === 'true' ? '开' : '关') + (at(sms, 'value') ? '（额度 ' + at(sms, 'value') + '）' : ''));
    const pcl = q('publiccloud');
    if (pcl && at(pcl, 'type')) flags.push('公有云 ' + at(pcl, 'type'));
    const le = q('logengine');
    if (le) flags.push('录屏 ' + (at(le, 'screenrecord') === 'true' ? '开' : '关'));
    if (at(root.querySelector('desc'), 'value')) f.desc = at(root.querySelector('desc'), 'value');
    f.flags = flags;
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
    const sn = t.match(/(?:serial(?:\s*(?:no\.?|number))?|s\/n|sn|序列号|设备序列号)\s*[:=#]?\s*["']?([A-Za-z0-9][A-Za-z0-9._-]{4,})/i);
    if (sn) out.serial = sn[1];
    const id = t.match(/(?:licen[cs]e\s*(?:id|no\.?)|证书\s*编号|cert(?:ificate)?\s*(?:id|no\.?))\s*[:=#]?\s*["']?([A-Za-z0-9-]{3,})/i);
    if (id) out.certId = id[1];
    const who = t.match(/(?:licensed\s*to|customer|company|授权对象|用户名称)\s*[:=]\s*["']?([^"'\r\n;<]{2,60})/i);
    if (who) out.subject = who[1].trim();
    return out;
  }

  function mergeFields(base, extra) {
    const out = Object.assign({}, base || {});
    Object.keys(extra || {}).forEach(k => {
      if (extra[k] && !out[k]) out[k] = extra[k];
    });
    return out;
  }

  /* ---------- NSFL 解析 ---------- */
  async function parseNsfl(bytes, res) {
    /* ok 三态：true 通过 / false 失败 / null 中性（例如「未能验签」，不代表文件坏） */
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
      res.error = '当前浏览器不支持 WebCrypto，无法解密这个容器';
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

  /* ---------- 对外：解析一段字节 ---------- */
  async function parseBytes(bytes, name) {
    const res = {
      ok: false, name: name || '', fmt: '', plain: '',
      fields: {}, sign: { state: 'none', by: '', note: '' },
      steps: [], error: ''
    };
    if (!bytes || !bytes.length) { res.error = '文件为空'; return res; }
    const isNsfl = bytes.length > 4 && bytes[0] === 0x4E && bytes[1] === 0x53 &&
      bytes[2] === 0x46 && bytes[3] === 0x4C;
    if (isNsfl) {
      await parseNsfl(bytes, res);
      if (res.ok) {
        const nsf = nsfFields(res.plain);
        res.fields = mergeFields(nsf, genericFields(res.plain));
        if (nsf) res.steps.push({ ok: true, text: 'XML 结构识别：license 节点，提取 ' + countFields(res.fields) + ' 项' });
        return res;
      }
      return res;
    }
    /* 明文 XML / 文本 */
    const text = decodeText(bytes);
    if (!text.trim()) { res.error = '文件里没有可读文本'; return res; }
    const doc = parseXmlDoc(text);
    const nsf = doc ? nsfFields(text) : null;
    const gen = genericFields(text);
    res.fields = mergeFields(nsf, gen);
    if (nsf) {
      res.ok = true; res.fmt = 'XML'; res.plain = text;
      res.steps.push({ ok: true, text: '明文 XML，license 节点结构完整' });
      res.steps.push({ ok: true, text: '提取 ' + countFields(res.fields) + ' 项字段' });
      res.sign = { state: 'none', by: '', note: '明文授权没有容器签名，只能按内容使用' };
      return res;
    }
    if (gen.expireAt || gen.serial || gen.certId) {
      res.ok = true; res.fmt = 'TEXT'; res.plain = text;
      res.steps.push({ ok: true, text: '按关键字提取到 ' + countFields(res.fields) + ' 项字段' });
      res.sign = { state: 'none', by: '', note: '非容器格式，内容未经签名校验' };
      return res;
    }
    res.error = '没认出授权内容：既不是 NSFL 容器，也找不到到期日 / 序列号等字段';
    return res;
  }
  function countFields(f) {
    return ['certId', 'licType', 'product', 'mode', 'model', 'subject', 'serial',
      'fingerprint', 'beginAt', 'expireAt'].filter(k => f && f[k]).length +
      ((f && Array.isArray(f.seats)) ? f.seats.length : 0);
  }
  function parseFile(file) {
    return file.arrayBuffer().then(buf => parseBytes(new Uint8Array(buf), file.name));
  }

  /* ---------- 对外：把解析结果压成能落库的精简结构 ---------- */
  function toMeta(res) {
    if (!res || !res.ok) return null;
    const f = res.fields || {};
    return {
      fmt: res.fmt || '',
      certId: String(f.certId || ''),
      licType: String(f.licType || ''),
      product: String(f.product || ''),
      mode: String(f.mode || ''),
      model: String(f.model || ''),
      /* <user name> 在厂商的文件里就是「授权给谁」——即客户名称，单独给一个语义明确的键 */
      subject: String(f.subject || ''),
      customer: String(f.subject || ''),
      serial: String(f.serial || ''),
      fingerprint: String(f.fingerprint || '').toUpperCase(),
      beginAt: String(f.beginAt || ''),
      expireAt: String(f.expireAt || ''),
      seats: Array.isArray(f.seats) ? f.seats.map(s => ({ label: String(s.label), value: String(s.value) })) : [],
      flags: Array.isArray(f.flags) ? f.flags.slice(0, 6) : [],
      sign: res.sign && res.sign.state === 'verified' ? 'verified' : 'unknown',
      signBy: (res.sign && res.sign.by) || '',
      parsedAt: Date.now()
    };
  }

  function addKey(hex, name) {
    const bytes = hexBytes(hex);
    if (bytes.length !== 64) return false;
    extraKeys.push({ id: 'extra-' + extraKeys.length, name: name || '自定义公钥', hex: hexOf(bytes) });
    return true;
  }

  return {
    parseBytes: parseBytes, parseFile: parseFile, toMeta: toMeta,
    addKey: addKey, keys: allKeys,
    dateOf: dateOf, hexOf: hexOf
  };
})();

/* Node 环境（单测）：浏览器里是全局变量，这里走 CommonJS 导出 */
if (typeof module !== 'undefined' && module.exports) module.exports = { LicParse: LicParse };
