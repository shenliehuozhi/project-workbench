/* 到期提醒服务端单测：日期口径 / 档位 / 扫描 / 去重 / 消息组装 / 配置 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const { createExpiryRemind, scan, daysUntil, expiryTierOf, waitingTierOf, nextDueTierOf } = require('../server/expiryremind.js');
const { createWecom, validateBotUrl, maskUrl } = require('../server/wecom.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

/* 固定"现在"，避免测试随真实日期漂移 */
const NOW = new Date(2026, 10, 24, 9, 0, 0); // 2026-11-24 本地时区
const dayOffset = n => { const d = new Date(NOW); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
function pad(n) { return String(n).padStart(2, '0'); }

/* ---- 1. 日期口径与档位 ---- */
check(daysUntil(dayOffset(0), NOW) === 0, '今天到期 = 0 天');
check(daysUntil(dayOffset(7), NOW) === 7, '7 天后 = 7 天');
check(daysUntil(dayOffset(-3), NOW) === -3, '3 天前 = -3 天');
check(daysUntil('', NOW) === null && daysUntil('bad', NOW) === null, '无效日期返回 null');
check(expiryTierOf(-1).key === 'overdue' && expiryTierOf(0).key === 'd0', '过期/当天档位正确');
check(expiryTierOf(7).key === 'd7' && expiryTierOf(30).key === 'd30' && expiryTierOf(60).key === 'd60', '7/30/60 天档位正确');
check(expiryTierOf(61) === null, '超过 60 天不提醒');
check(waitingTierOf(2, 3) === null && waitingTierOf(3, 3).key === 'w1' && waitingTierOf(7, 3).key === 'w2', '待确认超时按阈值分档');
check(nextDueTierOf(30).key === 'nd30' && nextDueTierOf(7).key === 'nd7' && nextDueTierOf(3).key === 'nd3', '下一步截止按 1 个月 / 7 天 / 3 天分档');
check(nextDueTierOf(31) === null && nextDueTierOf(0).key === 'nd3', '超过 1 个月不提醒，今天算 3 天档');
check(nextDueTierOf(-1).key === 'od3' && nextDueTierOf(-5).key === 'od7' &&
  nextDueTierOf(-20).key === 'od30' && nextDueTierOf(-40).key === 'od30p', '逾期按 3 / 7 / 30 / 超 30 天升档');

/* ---- 2. 扫描：License 与待确认 ---- */
const data = {
  projects: [{ id: 'pr1', name: '测试项目', code: 'T001' }],
  people: [{ id: 'pe1', name: '张三' }],
  assets: [
    { id: 'a1', projectId: 'pr1', model: 'ADBOS', sn: 'SN001', stage: 'warranty',
      licenses: [
        { id: 'l1', name: '旧授权', expireAt: dayOffset(-100), parsed: { beginAt: dayOffset(-400) } },
        { id: 'l2', name: '当前授权', expireAt: dayOffset(20), parsed: { beginAt: dayOffset(-10), certId: 'CERT-9', licType: '正式' } }
      ] },
    { id: 'a2', projectId: 'pr1', model: 'WAF', sn: 'SN002', stage: 'warranty',
      licenses: [{ id: 'l3', name: '远授权', expireAt: dayOffset(200), parsed: { beginAt: dayOffset(100) } }] },
    { id: 'a3', projectId: 'pr1', model: '报废机', sn: 'SN003', stage: 'stopped', stoppedAt: dayOffset(-5),
      licenses: [{ id: 'l4', name: '报废授权', expireAt: dayOffset(1) }] }
  ],
  logs: [
    { id: 'g1', title: '超时的待确认', status: 'waiting', projectId: 'pr1', ownerId: 'pe1',
      updatedAt: NOW.getTime() - 8 * 86400000, nextAction: '电话跟进' },
    { id: 'g2', title: '刚待确认', status: 'waiting', projectId: 'pr1', owner: '李四',
      updatedAt: NOW.getTime() - 1 * 86400000 },
    { id: 'g3', title: '已解决', status: 'resolved', projectId: 'pr1', updatedAt: NOW.getTime() - 100 * 86400000 }
  ]
};
const items = scan(data, { now: NOW, settings: { waitDays: 3, scope: { license: true, waiting: true } } });
const lic = items.filter(x => x.kind === 'license');
const wait = items.filter(x => x.kind === 'waiting');
check(lic.length === 1, '只提醒每台设备当前有效的那份授权（旧授权/远期授权不算）');
check(lic[0] && lic[0].title === '当前授权' && lic[0].tier === 'd30', '当前授权落在 30 天档');
check(!items.some(x => x.key.indexOf('a3') >= 0), '报废设备的授权不提醒');
check(wait.length === 1 && wait[0].key === 'wait:g1', '只有超时的待确认事项被扫出');
check(wait[0] && wait[0].tier === 'w2' && wait[0].subject === '张三', '待确认超时档与责任人正确');
check(!items.some(x => x.key === 'wait:g3'), '已解决事项不提醒');
check(items[0].tier === 'overdue' || items[0].kind === 'license', '结果按紧急度排序');

/* scope 可关掉某类 */
const onlyLic = scan(data, { now: NOW, settings: { scope: { license: true, waiting: false } } });
check(onlyLic.every(x => x.kind === 'license'), 'scope 关掉待确认后只剩 License');
const onlyWait = scan(data, { now: NOW, settings: { scope: { license: false, waiting: true } } });
check(onlyWait.every(x => x.kind === 'waiting'), 'scope 关掉 License 后只剩待确认');

/* 下一步截止：从开放事项的 nextDue 推算，已关闭与远期都不提醒 */
const ndData = {
  projects: data.projects, people: data.people, assets: [],
  logs: [
    { id: 'nd1', title: '周四给方案', status: 'doing', projectId: 'pr1', ownerId: 'pe1', nextAction: '联系客户', nextDue: dayOffset(-2) },
    { id: 'nd2', title: '还没到期', status: 'open', nextDue: dayOffset(40) },
    { id: 'nd3', title: '已关闭', status: 'resolved', nextDue: dayOffset(-5) },
    { id: 'nd4', title: '3 天内', status: 'open', nextDue: dayOffset(3) }
  ]
};
const ndItems = scan(ndData, { now: NOW, settings: { scope: { license: false, waiting: false, nextDue: true } } });
check(ndItems.length === 2, '只扫出逾期与 3 天内到期的两条（远期与已关闭不算）');
check(ndItems[0].kind === 'nextDue' && ndItems[0].tier === 'od3' && ndItems[0].days === -2, '逾期项优先且档位正确');
check(ndItems[1].tier === 'nd3', '3 天内到期项排在逾期之后');
check(ndItems[0].fingerprint === 'nd|nd1|' + dayOffset(-2) + '|od3', '去重指纹含实体、截止日与档位');
check(ndItems[0].detail === '联系客户' && ndItems[0].subject === '张三', '消息带出下一步动作与责任人');
check(scan(ndData, { now: NOW, settings: { scope: { license: false, waiting: false, nextDue: false } } }).length === 0,
  'scope 关掉 nextDue 后不扫下一步截止');

/* ---- 3. 消息组装（text @人 / markdown） ---- */
const R = require('../server/expiryremind.js');
/* buildMessage 在工厂闭包内，用实例验证（下面创建实例时再测）；这里测纯函数 */

/* ---- 4. 工厂：配置 / 去重 / 立即推送 ---- */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-expiry-'));
const botFile = path.join(DIR, 'wecom-bot.json');
fs.writeFileSync(botFile, JSON.stringify({ url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' + 'B'.repeat(50) }));
const logs2 = [];
const wecom = createWecom(DIR, m => logs2.push(m));
const store = { read: () => ({ bytes: null }) };
const remind = createExpiryRemind({ dataDir: DIR, store, wecom, log: m => logs2.push(m) });

check(remind.getSettings().waitDays === 3 && remind.getSettings().enabled === false, '默认配置：3 天阈值、关闭');
check(remind.getSettings().scope.nextDue === true, '下一步截止提醒默认开启');
const s = remind.setSettings({ enabled: true, waitDays: 5, time: '08:30', scope: { license: true, waiting: false } });
check(s.enabled === true && s.waitDays === 5 && s.time === '08:30' && s.scope.waiting === false && s.scope.nextDue === true, '配置保存成功，未动的开关保留');
const s2 = remind.setSettings({ scope: { nextDue: false } });
check(s2.scope.nextDue === false && s2.scope.license === true, '下一步截止可单独关闭，其它开关不受影响');
remind.setSettings({ scope: { nextDue: true } });
check(remind.nextRunAt() > 0, '启用后有下次运行时间');

/* 预览：带 newTier 标记 */
(async () => {
  const pv = await remind.preview({ data, now: NOW, settings: { waitDays: 3, scope: { license: true, waiting: true } } });
  check(pv.total >= 2 && pv.pending === pv.total, '预览列出全部待提醒项，首次都是新档位');

  /* stub https.request 捕获推送包体 */
  const origRequest = https.request;
  const bodies = [];
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = chunk => { bodies.push({ url, opts, body: JSON.parse(chunk.toString()) }); };
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      cb(res);
      process.nextTick(() => { res.emit('data', Buffer.from(JSON.stringify({ errcode: 0, errmsg: 'ok' }))); res.emit('end'); });
    };
    req.destroy = e => req.emit('error', e);
    return req;
  };

  /* 带 @手机号 → text 消息（显式传两类都开的 settings） */
  const bothScope = { waitDays: 3, scope: { license: true, waiting: true } };
  const r1 = await remind.runAuto({ data, now: NOW, atMobiles: ['13800138000'], settings: bothScope });
  https.request = origRequest;
  check(r1.ok === true && r1.status === 'ok' && r1.count >= 2, '立即推送成功并记录条数');
  check(bodies.length === 1 && bodies[0].url.indexOf('/cgi-bin/webhook/send') >= 0, '推送走群机器人路径');
  check(bodies[0].body.msgtype === 'text' && bodies[0].body.text.mentioned_mobile_list[0] === '13800138000', '带 @手机号时用 text 消息并带 mentioned_mobile_list');
  check(!JSON.stringify(bodies[0].body).includes('B'.repeat(50)), '推送包体不含完整 key');

  /* 去重：同样数据再推一次应跳过 */
  const r2 = await remind.runAuto({ data, now: NOW });
  check(r2.status === 'skipped', '同档位不重复推送（去重生效）');

  /* force 忽略去重 */
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = chunk => {};
    req.end = () => { const res = new EventEmitter(); res.statusCode = 200; cb(res);
      process.nextTick(() => { res.emit('data', Buffer.from(JSON.stringify({ errcode: 0 }))); res.emit('end'); }); };
    req.destroy = e => req.emit('error', e);
    return req;
  };
  const r3 = await remind.runAuto({ data, now: NOW, force: true });
  https.request = origRequest;
  check(r3.status === 'ok', 'force 模式忽略去重，仍推送');

  /* 下一步截止走同一条企微通道：推送消息里带分组和逾期天数 */
  const ndBodies = [];
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = chunk => { ndBodies.push(JSON.parse(chunk.toString())); };
    req.end = () => { const res = new EventEmitter(); res.statusCode = 200; cb(res);
      process.nextTick(() => { res.emit('data', Buffer.from(JSON.stringify({ errcode: 0 }))); res.emit('end'); }); };
    req.destroy = e => req.emit('error', e);
    return req;
  };
  const rNd = await remind.runAuto({ data: ndData, now: NOW, settings: { scope: { license: false, waiting: false, nextDue: true } } });
  https.request = origRequest;
  check(rNd.status === 'ok' && /下一步截止/.test(ndBodies[0].markdown.content), '下一步截止进入企微推送消息');
  check(/已逾期 2 天/.test(ndBodies[0].markdown.content), '推送消息写明逾期天数');

  /* 状态：sentCount 与清空 */
  check(remind.status().sentCount > 0, '状态里有去重指纹');
  remind.clearSent();
  check(remind.status().sentCount === 0, '清空指纹后从头计数');

  /* 消息组装：markdown（无 @）直接测 buildMessage */
  const msg = remind.buildMessage(items, []);
  check(msg.msgtype === 'markdown' && /到期提醒/.test(msg.markdown.content), '无 @ 时用 markdown 消息');
  check(/License 授权到期/.test(msg.markdown.content) && /待确认超时/.test(msg.markdown.content), 'markdown 含两类提醒标题');
  const ndMsg = remind.buildMessage(ndItems, []);
  check(/下一步截止/.test(ndMsg.markdown.content) && /已逾期 2 天/.test(ndMsg.markdown.content), 'markdown 含下一步截止分组与逾期天数');

  /* ---- 5. 发送测试消息：不依赖真实数据、不污染去重指纹 ---- */
  fs.writeFileSync(botFile, JSON.stringify({ url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' + 'B'.repeat(50), atMobiles: ['13800138000'] }));
  const sentBefore = remind.status().sentCount;
  const lastAutoBefore = JSON.stringify(remind.status().lastAuto);
  const testBodies = [];
  const origReq2 = https.request;
  https.request = function (url, opts, cb) {
    const req = new EventEmitter();
    req.write = chunk => { testBodies.push(JSON.parse(chunk.toString())); };
    req.end = () => {
      const res = new EventEmitter(); res.statusCode = 200; cb(res);
      process.nextTick(() => { res.emit('data', Buffer.from(JSON.stringify({ errcode: 0, errmsg: 'ok' }))); res.emit('end'); });
    };
    req.destroy = e => req.emit('error', e);
    return req;
  };
  const t1 = await remind.sendTest();
  https.request = origReq2;
  check(t1.ok === true && t1.status === 'ok', '测试消息推送成功');
  check(testBodies.length === 1 && testBodies[0].msgtype === 'text' &&
    testBodies[0].text.mentioned_mobile_list[0] === '13800138000', '测试消息带 @手机号走 text');
  check(/测试消息/.test(testBodies[0].text.content) && /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(testBodies[0].text.content),
    '测试消息含标识与时间戳');
  check(!JSON.stringify(testBodies[0]).includes('B'.repeat(50)), '测试消息包体不含完整 key');
  check(remind.status().sentCount === sentBefore && JSON.stringify(remind.status().lastAuto) === lastAutoBefore,
    '测试消息不写去重指纹、不改 lastAuto');

  /* 未配置机器人时推送报错 */
  fs.writeFileSync(botFile, '{}');
  const wecom2 = createWecom(DIR, () => {});
  const remind2 = createExpiryRemind({ dataDir: path.join(DIR, 'sub'), store, wecom: wecom2, log: () => {} });
  const r4 = await remind2.runAuto({ data, now: NOW });
  check(r4.ok === false && /群机器人/.test(r4.error), '未配置群机器人时明确报错');
  const t2 = await remind2.sendTest();
  check(t2.ok === false && /群机器人/.test(t2.error), '未配置群机器人时测试消息也明确报错');

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('测试异常:', e); process.exit(1); });
