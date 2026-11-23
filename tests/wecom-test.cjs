/* 企业微信 Webhook 服务端模块单测：配置读写 / key 掩码 / URL 白名单 / 推送 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const { createWecom, validateUrl, maskUrl } = require('../server/wecom.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecom-'));
const logs = [];
const KEY = 'A'.repeat(60);
const URL = 'https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=' + KEY;

check(validateUrl(URL) === URL, '合法企微 Webhook 地址通过');
let rejected = 0;
['http://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook?key=' + KEY,
  'https://evil.com/cgi-bin/wedoc/smartsheet/webhook?key=' + KEY,
  'https://qyapi.weixin.qq.com/cgi-bin/other?key=' + KEY,
  'https://qyapi.weixin.qq.com/cgi-bin/wedoc/smartsheet/webhook',
  'not a url'].forEach(u => {
  try { validateUrl(u); } catch (e) { rejected++; }
});
check(rejected === 5, '非 https / 非官方域名 / 错路径 / 缺 key / 非法地址全部拒绝');

const masked = maskUrl(URL);
check(!masked.includes(KEY) && /AAAA…AAAA/.test(masked), '掩码不泄露完整 key：' + masked);

const w = createWecom(DIR, m => logs.push(m));
const empty = w.get();
check(empty.configured === false && empty.url === '' && empty.schema === null, '初始未配置');

let threw = false;
try { w.set({ url: 'https://evil.com/x?key=' + KEY }); } catch (e) { threw = true; }
check(threw && !w.get().configured, '保存时拒绝外部域名，且不落盘');

const SCHEMA = { fDfdRn: { title: '日期', type: 'date_time' }, fL6Bhi: { title: '工作内容', type: 'text' } };
const saved = w.set({ url: URL, schema: { schema: SCHEMA, add_records: [] } });
check(saved.configured === true && saved.hasSchema === true, '保存成功并回显配置状态');
check(!JSON.stringify(saved).includes(KEY), 'GET 回显不含完整 key');
check(saved.schema.fL6Bhi.title === '工作内容', 'schema 字段下发给前端用于映射（不含 key）');

try { w.set({ schema: 'not json' }); } catch (e) { /* 预期失败 */ }
check(w.get().hasSchema === true, '坏 JSON 被拒绝，原配置保留');

/* 人员映射：支持「张三=zhangsan」多行文本，也支持对象 */
const um1 = w.set({ userMap: '唐绍庆=tangshaoqing\n张三,zhangsan\n李四 lisi\n# 注释\n坏行' });
check(um1.userMap['唐绍庆'] === 'tangshaoqing' && um1.userMap['张三'] === 'zhangsan' && um1.userMap['李四'] === 'lisi',
  '人员映射文本按 = / , / 空格 解析');
check(Object.keys(um1.userMap).length === 3, '人员映射忽略注释与不完整行');
const um2 = w.set({ userMap: { '王五': 'wangwu', '': 'x' } });
check(Object.keys(um2.userMap).length === 1 && um2.userMap['王五'] === 'wangwu', '人员映射对象模式且过滤空姓名');
check(JSON.stringify(w.getTable('task')).includes('wangwu'), '人员映射随表配置下发（供推送转 userid）');

/* stub https.request 验证推送包体与返回处理 */
const origRequest = https.request;
let captured = null, omitFirstId = false;
https.request = function (url, opts, cb) {
  const req = new EventEmitter();
  req.write = data => { captured = { url: url, opts: opts, body: JSON.parse(data.toString()) }; };
  req.end = () => {
    const res = new EventEmitter();
    res.statusCode = 200;
    cb(res);
    process.nextTick(() => {
      const b = captured.body;
      const out = b.update_records
        ? { errcode: 0, errmsg: 'ok', update_records: b.update_records.map(u => ({ record_id: u.record_id })) }
        : { errcode: 0, errmsg: 'ok', add_records: b.add_records.map((r, i) => ({ record_id: omitFirstId && i === 0 ? '' : 'rec' + (i + 1) })) };
      res.emit('data', Buffer.from(JSON.stringify(out)));
      res.emit('end');
    });
  };
  req.destroy = e => req.emit('error', e);
  return req;
};

(async () => {
  const out = await w.push([{ values: { fDfdRn: '1735660800000' } }]);
  check(out.ok === true && out.count === 1 && out.ids[0] === 'rec1', '推送成功返回条数与记录 ID');
  check(captured.url === URL && captured.body.add_records.length === 1, '请求发到配置的 Webhook，包体是 add_records');
  check(captured.opts.headers['Content-Type'] === 'application/json; charset=utf-8', 'Content-Type 正确');

  /* 缺 ID 时按位置留空：后面的 ID 不能前移，否则 record_id 会关联到错的行 */
  omitFirstId = true;
  const part = await w.push([{ values: { fL6Bhi: 'a' } }, { values: { fL6Bhi: 'b' } }]);
  check(part.ids.length === 2 && part.ids[0] === '' && part.ids[1] === 'rec2',
    '企微漏返回 record_id 时按位置留空，不整体前移：' + JSON.stringify(part.ids));
  omitFirstId = false;

  /* 更新已有行：同一 Webhook 地址，包体换成 update_records，每条带 record_id */
  const up = await w.update([{ record_id: 'recX', values: { fL6Bhi: '改后的内容' } }]);
  check(up.ok === true && up.count === 1 && up.ids[0] === 'recX', '更新成功返回条数与带去的 record_id');
  check(captured.body.update_records && captured.body.update_records.length === 1 &&
    !captured.body.add_records, '更新请求包体是 update_records，不是 add_records');
  check(captured.body.update_records[0].record_id === 'recX', '更新记录带正确的 record_id');

  /* 连接测试：真写一条，带时间戳 + 测试标记，返回 record_id */
  const t = await w.test();
  check(t.ok === true && t.recordId === 'rec1' && t.fields === 2, '测试连接成功，返回记录 ID 与写入字段数');
  const testVals = captured.body.add_records[0].values;
  check(/^\d{13}$/.test(testVals.fDfdRn), '测试记录日期字段填毫秒时间戳');
  check(/连接测试/.test(testVals.fL6Bhi), '测试记录文本字段带【连接测试】标记');
  const t2 = await w.test();
  check(captured.body.add_records.length === 1, '每次测试只写一条记录');

  let bad = 0;
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = () => {};
    req.end = () => {
      const res = new EventEmitter(); res.statusCode = 200; cb(res);
      process.nextTick(() => {
        res.emit('data', Buffer.from(JSON.stringify({ errcode: 851003, errmsg: 'no authority' })));
        res.emit('end');
      });
    };
    req.destroy = e => req.emit('error', e);
    return req;
  };
  try { await w.push([{ values: {} }]); } catch (e) { bad = /851003/.test(e.message) ? 1 : 0; }
  check(bad === 1, '企微返回错误码时抛出可读错误');
  https.request = origRequest;

  let noCfg = false, noCfgTest = false, noSchema = false, badTest = 0;
  const w2 = createWecom(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecom2-')), () => {});
  try { await w2.push([{ values: {} }]); } catch (e) { noCfg = /还没配置/.test(e.message); }
  check(noCfg, '未配置时推送给出明确提示');
  let noCfgUpd = false;
  try { await w2.update([{ record_id: 'r', values: {} }]); } catch (e) { noCfgUpd = /还没配置/.test(e.message); }
  check(noCfgUpd, '未配置时更新给出明确提示');
  try { await w2.test(); } catch (e) { noCfgTest = /还没配置/.test(e.message); }
  check(noCfgTest, '未配置时测试连接给出明确提示');

  const w3 = createWecom(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-wecom3-')), () => {});
  w3.set({ url: URL });
  try { await w3.test(); } catch (e) { noSchema = /示例 JSON/.test(e.message); }
  check(noSchema, '已填地址但未识别字段时，测试连接提示先粘示例 JSON');

  /* 测试连接遇企微错误码也要抛可读错误 */
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = () => {};
    req.end = () => {
      const res = new EventEmitter(); res.statusCode = 200; cb(res);
      process.nextTick(() => {
        res.emit('data', Buffer.from(JSON.stringify({ errcode: 851003, errmsg: 'no authority' })));
        res.emit('end');
      });
    };
    req.destroy = e => req.emit('error', e);
    return req;
  };
  try { await w.test(); } catch (e) { badTest = /851003/.test(e.message) ? 1 : 0; }
  check(badTest === 1, '测试连接遇企微错误码抛出可读错误');
  https.request = origRequest;

  const cleared = w.clear();
  check(cleared.configured === false && cleared.url === '', '清除配置生效');
  check(fs.existsSync(path.join(DIR, 'wecom.json')), '配置文件落盘');

  console.log('\n企业微信 Webhook 服务端：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
