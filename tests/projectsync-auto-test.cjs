/* 项目信息表「自动同步」服务端单测：
 * 开关 / 三种方式（保存后 / 每天 / 每周日）设置与持久化、
 * 下次运行时间、runAuto 增量推送（只写改动、没变跳过）、
 * 未配置时报错、清标记后重建、状态回报。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProjectSync } = require('../server/projectsync.js');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };

const SCHEMA = { fCode: { title: '项目编号', type: 'text' }, fName: { title: '项目名称', type: 'text' } };
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projauto-'));
let pushCalls = [], updateCalls = [];
const wecomStub = {
  getTable: () => ({ configured: true, hasSchema: true, schema: SCHEMA }),
  push: async (recs, table) => {
    pushCalls.push({ recs, table });
    return { ok: true, count: recs.length, ids: recs.map((_, i) => 'r' + pushCalls.length + '_' + i) };
  },
  update: async (ups, table) => { updateCalls.push({ ups, table }); return { ok: true, count: ups.length }; }
};
const storeStub = { read: () => ({ bytes: Buffer.from('') }) };
const log = () => {};
const sync = createProjectSync({ dataDir: DATA_DIR, store: storeStub, wecom: wecomStub, log });

const data = { people: [], projects: [
  { id: 'p1', code: 'GF-001', name: '广发WAF', client: {} },
  { id: 'p2', code: 'ZF-002', name: '招商WAF', client: {} }
] };

(async () => {
  /* 默认：关闭、保存后方式；没有下次运行时间 */
  const s0 = await sync.status();
  check(s0.settings && s0.settings.auto === false && s0.settings.mode === 'save',
    '自动同步默认关闭、方式为保存后：' + JSON.stringify(s0.settings));
  check(!s0.nextRun, '关闭时没有下次运行时间');
  check(s0.lastAuto === null, '初始没有自动同步结果');

  /* 设置：开 + 每天 + 指定时间 */
  const set1 = sync.setSettings({ auto: true, mode: 'daily', time: '08:30' });
  check(set1.auto === true && set1.mode === 'daily' && set1.time === '08:30',
    '设置自动同步开关 / 方式 / 时间成功：' + JSON.stringify(set1));
  const s1 = await sync.status();
  check(s1.nextRun > Date.now(), '每天模式给出未来的下次运行时间：' + new Date(s1.nextRun).toLocaleString('zh-CN'));

  /* 非法值忽略，不破坏已保存的设置 */
  sync.setSettings({ mode: 'bogus', time: 'not-a-time' });
  const s2 = sync.getSettings();
  check(s2.mode === 'daily' && s2.time === '08:30', '非法的 mode / time 被忽略，保留原值');

  /* 持久化到状态文件：换个实例读同一目录 */
  const sync2 = createProjectSync({ dataDir: DATA_DIR, store: storeStub, wecom: wecomStub, log });
  const s3 = sync2.getSettings();
  check(s3.auto === true && s3.mode === 'daily' && s3.time === '08:30',
    '重启后自动同步设置仍在（状态文件持久化）：' + JSON.stringify(s3));
  sync.setSettings({ auto: false });
  sync2.setSettings({ auto: false });

  /* 未配置时 runAuto 明确报错 */
  const bare = createProjectSync({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-projauto-bare-')),
    store: storeStub, wecom: { getTable: () => ({ configured: false, hasSchema: false }) }, log });
  const bareAuto = await bare.runAuto({ data });
  check(bareAuto.ok === false && bareAuto.status === 'error' && /项目信息表/.test(bareAuto.error),
    '未配置项目表时自动同步返回明确错误：' + JSON.stringify(bareAuto));

  /* 首次 runAuto：两条全新建 */
  const a1 = await sync.runAuto({ data });
  check(a1.ok === true && a1.status === 'ok' && a1.count === 2 && a1.detail.indexOf('新建 2') >= 0,
    '首次自动同步全部新建：' + JSON.stringify(a1));
  check(pushCalls.length === 1 && pushCalls[0].table === 'project', '自动同步走 project 表新增');
  check(!!sync.state().recordIds['p1'] && !!sync.state().recordIds['p2'], '自动同步回填 record_id');
  const lastA1 = (await sync.status()).lastAuto;
  check(lastA1 && lastA1.status === 'ok' && lastA1.count === 2, 'lastAuto 回报在状态里');

  /* 内容没变：runAuto 跳过，不产生写入 */
  const a2 = await sync.runAuto({ data });
  check(a2.status === 'skipped' && a2.count === 0 && pushCalls.length === 1 && updateCalls.length === 0,
    '没改动时自动同步跳过，不打企微接口：' + JSON.stringify(a2));

  /* 改一条项目名：只更新这一条 */
  const data2 = JSON.parse(JSON.stringify(data));
  data2.projects[0].name = '广发WAF（二期）';
  const a3 = await sync.runAuto({ data: data2 });
  check(a3.status === 'ok' && a3.count === 1 && a3.detail.indexOf('更新 1') >= 0,
    '只改一条时自动同步只更新一条：' + JSON.stringify(a3));
  check(updateCalls.length === 1 && updateCalls[0].ups.length === 1 && pushCalls.length === 1,
    '增量自动同步不新增行（无重复行）');
  check(updateCalls[0].ups[0].record_id === sync.state().recordIds['p1'], '更新带正确的企微行 ID');

  /* 切到「每周日」模式，下次运行时间是周日（先重新打开开关） */
  sync.setSettings({ auto: true, mode: 'weekly', time: '23:30' });
  const s4 = await sync.status();
  const next = new Date(s4.nextRun);
  check(s4.settings.mode === 'weekly' && next.getDay() === 0,
    '每周日模式的下次运行落在周日：' + (s4.settings.mode + ' / ' + next.toLocaleString('zh-CN')));

  /* 关掉自动同步：下次运行时间清空 */
  sync.setSettings({ auto: false });
  const s5 = await sync.status();
  check(!s5.nextRun, '关闭自动同步后没有下次运行时间');

  /* 清标记后重建：下次 runAuto 全部新建 */
  await sync.clear();
  const a4 = await sync.runAuto({ data: data2 });
  check(a4.status === 'ok' && a4.count === 2 && pushCalls.length === 2,
    '清标记后自动同步重新建行：' + JSON.stringify(a4));

  console.log('\n项目信息表自动同步：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
