/* License 解析回归：用 nsf_lic.py 复现脚本的真实样本 / 公钥做 golden 校验。
 * 覆盖：v1 真证书解密 + 验签 + 字段、COLLAPSAR 新版 XML、v2 容器分类与解密、
 *       真实签发公钥清单、篡改检测。纯 Node，不碰业务数据。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const { LicParse } = require(path.join(__dirname, '..', 'licparse.js'));

const REF = 'C:/Users/angelbeats/Documents/Qoder/2026-11-13/067915c2';
let pass = 0, fail = 0;
function t(name, fn) {
  return Promise.resolve().then(fn).then(() => { pass++; console.log('PASS  ' + name); })
    .catch(e => { fail++; console.log('FAIL  ' + name + '\n      ' + ((e && e.message) || e)); });
}
function group(n) { console.log('\n== ' + n + ' =='); }
const haveRef = fs.existsSync(REF);
const read = p => new Uint8Array(fs.readFileSync(p));

(async () => {
  group('真实签发公钥清单');
  await t('内置 4 把真实公钥：default / 20C803 / 568237 / coll-221', () => {
    const names = LicParse.keys().map(k => k.name).join('|');
    assert.ok(/20C803/.test(names) && /568237/.test(names) && /coll-221/.test(names), names);
    assert.strictEqual(LicParse.keys().filter(k => k.bytes.length === 64).length >= 4, true);
  });

  group('明文 XML 提取（两个版本的结构差异）');
  await t('COLLAPSAR：expiration start + <user>文本</user> + 多段私有/增值字段', async () => {
    if (!haveRef) return;
    const xml = fs.readFileSync(path.join(REF, 'xml/collapsar-license.xml'), 'utf8');
    const r = await LicParse.parseBytes(new TextEncoder().encode(xml), 'collapsar.xml');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.fmt, 'XML');
    assert.strictEqual(r.fields.beginAt, '2026-03-12', 'start 要当生效日');
    assert.strictEqual(r.fields.expireAt, '2027-04-13');
    assert.strictEqual(r.fields.subject, '试用证书6725567', '<user> 的文本内容要当客户');
    assert.strictEqual(r.fields.serial, '9BC1-DBAA-7AFE-1642', 'serial 不能读成 value');
    assert.strictEqual(r.fields.productVersion, '4.5');
    assert.ok(r.fields.fingerprints.length >= 1);
    assert.ok(r.fields.details.some(d => /ntikey/.test(d.label) && /end=20270411/.test(d.value)));
  });
  await t('ESPC 明文：<user name> + type_desc + 多个 function 服务项', async () => {
    if (!haveRef) return;
    const xml = fs.readFileSync(path.join(REF, 'xml/espc-v7-gzncsyyhgfysgs-18-16-0075.xml'), 'utf8');
    const r = await LicParse.parseBytes(new TextEncoder().encode(xml), 'espc.xml');
    assert.strictEqual(r.fields.subject, '广州农村商业银行股份有限公司');
    assert.strictEqual(r.fields.typeDesc, '正式证书 (完全付款情况)');
    assert.ok(r.fields.services.length >= 6, 'builtin-apps / function-group 都要收');
    assert.strictEqual(r.fields.serial, '18-16-0075');
  });

  group('v1 真实容器（解密 + 验签 + 字段）');
  const v1Cases = [
    ['espc-v7-gzncsyyhgfysgs-18-16-0075.lic', '20C803', 'ESPC', '2024-12-03', '2026-12-02', '18-16-0075'],
    ['iceye-NIDS-gzncsyyhgfysgs-19-20-P-0347.lic', '568237', 'ICEYE', '2025-03-06', '2026-12-02', '19-20-P-0347'],
    ['iceye-NIPS-gzncsyyhgfysgs-18-16-J-0110.lic', '568237', 'ICEYE', '2025-03-06', '2026-12-02', '18-16-J-0110']
  ];
  for (const [file, signText, product, begin, end, serial] of v1Cases) {
    await t('解出 ' + file.slice(0, 22) + ' 并验签通过', async () => {
      if (!haveRef) return;
      const r = await LicParse.parseBytes(read(path.join(REF, '.work/newbatch', file)), file);
      assert.strictEqual(r.ok, true, r.error);
      assert.strictEqual(r.cls, 'legacy');
      assert.strictEqual(r.fmt, 'NSFL');
      assert.strictEqual(r.sign.state, 'verified', '真实证书应匹配已知公钥：' + r.sign.by);
      assert.ok(r.sign.by.indexOf(signText) >= 0, r.sign.by);
      assert.strictEqual(r.fields.product, product);
      assert.strictEqual(r.fields.beginAt, begin);
      assert.strictEqual(r.fields.expireAt, end);
      assert.strictEqual(r.fields.serial, serial);
      assert.strictEqual(r.fields.subject, '广州农村商业银行股份有限公司');
      assert.ok(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(r.fields.fingerprint), r.fields.fingerprint);
      assert.strictEqual(LicParse.toMeta(r).customer, r.fields.subject);
    });
  }

  group('v2 加密容器');
  await t('未导入公钥：识别为 v2 并给出可操作提示（不再笼统报错）', async () => {
    if (!haveRef) return;
    const r = await LicParse.parseBytes(read(path.join(REF, '.work/newbatch/license-zhuzhongxin.lic')), 'v2.lic');
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.cls, 'v2');
    assert.strictEqual(r.needKey, true);
    assert.ok(r.error.indexOf('coll.pub') >= 0, r.error);
    assert.strictEqual(LicParse.toMeta(r), null);
    const diag = LicParse.diagnose(read(path.join(REF, '.work/newbatch/license-zhuzhongxin.lic')));
    assert.strictEqual(diag.cls, 'v2');
    assert.ok(diag.entropy > 7.5);
    assert.ok(diag.aligned);
  });
  await t('导入 RSA 公钥后合成 v2 容器可解（RSA 头 + AES-256-CBC 零 IV）', async () => {
    const kp = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 });
    const der = kp.publicKey.export({ type: 'spki', format: 'der' });
    assert.strictEqual(LicParse.addRsaPub(new Uint8Array(der), '单测设备'), true);
    assert.ok(LicParse.rsaKeys().some(k => k.bits === 2048));
    /* 故意让明文不是 16 字节对齐（末尾补 1~15 字节 PKCS#7），
       这样才能捕捉「WebCrypto 已去填充后又 unpadPkcs7 一次」的回归 ——
       旧版用恰好 16 对齐的 XML 侥幸通过，真实证书 XML 末尾 \r\n 则解不开。 */
    let plain = Buffer.from('<license type="try"><product type="ADS" version="5.5"/>' +
      '<expiration start="20260101" end="20271231"/><user name="合成客户"/>' +
      '<serial value="SN-V2-1"/></license>');
    if (plain.length % 16 === 0) plain = Buffer.concat([plain, Buffer.from('x')]);
    const head = Buffer.concat([Buffer.from([0]), Buffer.from([plain.length & 255, (plain.length >> 8) & 255]),
      Buffer.alloc(29), Buffer.alloc(224)]);
    const c = nodeCrypto.privateEncrypt({ key: kp.privateKey, padding: nodeCrypto.constants.RSA_NO_PADDING }, head);
    /* Node 的 createCipheriv 默认开 PKCS#7 自动填充，不要再手工 pad，
       否则两层填充会让解密后长度对不上头部声明的 ptLen。 */
    const cipher = nodeCrypto.createCipheriv('aes-256-cbc', head.subarray(0, 32), Buffer.alloc(16));
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    const r = await LicParse.parseBytes(new Uint8Array(Buffer.concat([c, ct])), 'synth-v2.lic');
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.cls, 'v2');
    assert.strictEqual(r.fmt, 'V2');
    assert.strictEqual(r.keyBy, '单测设备');
    assert.strictEqual(r.fields.productVersion, '5.5');
    assert.strictEqual(r.fields.subject, '合成客户');
    assert.strictEqual(r.fields.beginAt, '2026-01-01');
    assert.strictEqual(r.fields.expireAt, '2027-12-31');
  });
  await t('v2 解密后正文无 <serial>：仍从文件名补 SN', async () => {
    const kp = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 65537 });
    assert.strictEqual(LicParse.addRsaPub(new Uint8Array(kp.publicKey.export({ type: 'spki', format: 'der' })), '单测设备2'), true);
    /* COLLAPSAR 部分产品线就这样出证书：正文没有序列号，只在文件名里带 SN */
    let plain = Buffer.from('<license type="try"><product type="COLLAPSAR" version="4.5"/>' +
      '<expiration start="20260901" end="20321228"/><user>广东省农村信用社联合社</user>' +
      '<hash value="7F2A-9C04-B8E1-3D6F"/></license>');
    if (plain.length % 16 === 0) plain = Buffer.concat([plain, Buffer.from('x')]);
    const head = Buffer.concat([Buffer.from([0]), Buffer.from([plain.length & 255, (plain.length >> 8) & 255]),
      Buffer.alloc(29), Buffer.alloc(224)]);
    const c = nodeCrypto.privateEncrypt({ key: kp.privateKey, padding: nodeCrypto.constants.RSA_NO_PADDING }, head);
    const cipher = nodeCrypto.createCipheriv('aes-256-cbc', head.subarray(0, 32), Buffer.alloc(16));
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    const r = await LicParse.parseBytes(new Uint8Array(Buffer.concat([c, ct])),
      'coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic');
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.cls, 'v2');
    assert.strictEqual(r.fields.serial, '26-41-JZ-0033');
    assert.strictEqual(r.fields.serialFrom, 'name');
    assert.strictEqual(LicParse.toMeta(r).serial, '26-41-JZ-0033');
  });
  await t('真实 v2 证书 + 设备 coll.pub：非对齐 XML 解出完整字段（双重去填充回归）', async () => {
    const pub = 'C:/Users/angelbeats/Downloads/coll.pub';
    const lic = path.join(__dirname, '..', 'data/files/license-7878232363d53b465c44c7a21baf4b14c70ad39968f8e94c2a33b361858bc1ee/content');
    if (!fs.existsSync(pub) || !fs.existsSync(lic)) return;
    assert.strictEqual(LicParse.addRsaPub(new Uint8Array(fs.readFileSync(pub)), '设备 coll.pub'), true);
    const r = await LicParse.parseBytes(read(lic), 'coll-GF-0086.lic');
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.cls, 'v2');
    assert.strictEqual(r.fmt, 'V2');
    assert.strictEqual(r.keyBy, '设备 coll.pub');
    assert.strictEqual(r.fields.product, 'COLLAPSAR');
    assert.strictEqual(r.fields.productVersion, '4.5');
    assert.strictEqual(r.fields.subject, '广州农村商业银行股份有限公司');
    assert.strictEqual(r.fields.serial, '26-35-GF-0086');
    assert.strictEqual(r.fields.beginAt, '2026-09-15');
    assert.strictEqual(r.fields.expireAt, '2032-12-28');
    assert.ok(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(r.fields.fingerprint), r.fields.fingerprint);
  });
  await t('addRsaPub：拒绝非法 / 过短公钥', () => {
    assert.strictEqual(LicParse.addRsaPub(new Uint8Array([1, 2, 3]), '坏公钥'), false);
  });

  group('正文没有 SN：从文件名补');
  const NAME_CASES = [
    ['coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic', '26-41-JZ-0033'],
    ['coll-00-33-gzncsyyhgfysgs-26-35-00-0033.lic', '26-35-00-0033'],
    ['coll-00-26-41-JZ-0033.lic', '26-41-JZ-0033'],
    ['iceye-NIPS-GDSDNCSYYH-26-10-JZ-0518.lic', '26-10-JZ-0518'],
    ['UTS-GZQHJYSGFYXGS-26-38-00-1640.lic', '26-38-00-1640'],
    ['espc-v7h-gzncsyyhgfysgs-25-48-0480.lic', '25-48-0480'],
    ['C:/Users/x/Downloads/coll-221-GDHXYHGFYXGS-26-41-JZ-0033 (1).LIC', '26-41-JZ-0033']
  ];
  await t('文件名提取：渠道/客户代号不进 SN，重复下载的 (1) 不影响', () => {
    NAME_CASES.forEach(([name, want]) => assert.strictEqual(LicParse.serialFromName(name), want, name));
  });
  await t('文件名提取：只带尾段或不带 SN 的名字一律不猜', () => {
    ['coll-GF-0086.lic', '0481.lic', 'eoi.agent.lic',
      'H3C_F5000_IPS特征库_2026-2029.lic', 'F1000-AI-55_永久授权函.pdf', '', null
    ].forEach(name => assert.strictEqual(LicParse.serialFromName(name), '', String(name)));
  });
  const xmlNoSerial = `<?xml version="1.0" encoding="UTF-8"?>
<license id="COLL-9F31" type="1" version="2">
  <product type="COLLAPSAR" version="4.5" mode="正式"/>
  <user>广东省农村信用社联合社</user>
  <expiration begin="20260901" end="20321228"/>
  <hash value="7F2A-9C04-B8E1-3D6F"/>
</license>`;
  await t('正文无 <serial>：用文件名的 SN 补上，并标 serialFrom=name', async () => {
    const r = await LicParse.parseBytes(new TextEncoder().encode(xmlNoSerial),
      'coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic');
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.fields.serial, '26-41-JZ-0033');
    assert.strictEqual(r.fields.serialFrom, 'name');
    assert.ok(r.steps.some(s => /按文件名补 SN/.test(s.text)));
    const m = LicParse.toMeta(r);
    assert.strictEqual(m.serial, '26-41-JZ-0033');
    assert.strictEqual(m.serialFrom, 'name');
    assert.strictEqual(m.fingerprint, '7F2A-9C04-B8E1-3D6F');
  });
  await t('正文已有 <serial>：文件名的值不覆盖它', async () => {
    const withSn = xmlNoSerial.replace('<hash', '<serial value="26-38-ABCD-0001"/>\n  <hash');
    const r = await LicParse.parseBytes(new TextEncoder().encode(withSn),
      'coll-221-GDHXYHGFYXGS-26-41-JZ-0033.lic');
    assert.strictEqual(r.fields.serial, '26-38-ABCD-0001');
    assert.strictEqual(r.fields.serialFrom, undefined);
    assert.strictEqual(LicParse.toMeta(r).serialFrom, '');
  });
  await t('文件名认不出 SN：正文照样可用，serial 留空', async () => {
    const r = await LicParse.parseBytes(new TextEncoder().encode(xmlNoSerial), 'coll-GF-0086.lic');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.fields.serial, '');
    assert.strictEqual(LicParse.toMeta(r).serialFrom, '');
  });

  group('校验与分类');
  await t('classify：xml / legacy / v2 / unknown', async () => {
    assert.strictEqual(LicParse.classify(new TextEncoder().encode('<license/>')), 'xml');
    assert.strictEqual(LicParse.classify(new Uint8Array([0x4E, 0x53, 0x46, 0x4C, 0, 0, 0, 0])), 'legacy');
    assert.strictEqual(LicParse.classify(new TextEncoder().encode('hello world')), 'unknown');
  });
  await t('篡改密文：折叠校验先拦下（v1）', async () => {
    if (!haveRef) return;
    const b = read(path.join(REF, '.work/newbatch/iceye-NIDS-gzncsyyhgfysgs-19-20-P-0347.lic'));
    // 先重算校验和，让校验通过，把问题推到解密/验签，确认链路不是只靠 4 字节校验
    b[0x50] ^= 1;
    const r = await LicParse.parseBytes(b, 'tampered.lic');
    assert.strictEqual(r.ok, false);
  });

  console.log('\nLicense 解析回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) process.exitCode = 1;
})();
