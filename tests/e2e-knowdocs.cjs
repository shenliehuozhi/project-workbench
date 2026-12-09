/* 知识库文档：上传 md/docx/txt/doc + 在线预览（md 渲染、docx 文字、txt 原文、doc 兜底）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8833, CDP = 9367;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-knowdocs-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ requireLogin: false }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(150); }
  throw new Error('等待超时：' + label);
}
let srv, chrome, ws;
function cleanup() {
  try { if (ws) ws.close(); } catch (e) {}
  try { if (chrome) chrome.kill(); } catch (e) {}
  try { if (srv) srv.kill(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
}

(async () => {
  let pass = 0, fail = 0;
  const check = (ok, msg) => { if (ok) { pass++; console.log('PASS  ' + msg); } else { fail++; console.log('FAIL  ' + msg); } };
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
      cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), WB_DATA_DIR: DATA }), stdio: 'ignore'
    });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); return r.status < 500; } catch (e) { return false; }
    }, '测试服务启动');
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(TMP, 'chrome'), 'about:blank'
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version'); return r.ok; } catch (e) { return false; }
    }, '无头浏览器启动');
    const tab = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://127.0.0.1:' + PORT + '/', { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result && r.result.result && r.result.result.value;
    };
    const settle = (fallback = 900) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot && document.body.dataset.db)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    await ev(`(() => {
      const base = { contact: '', phone: '', email: '', address: '' };
      const dev = (id, sn) => ({ id, projectId: 'pa', sn, model: 'ADS-M', category: 'ADS',
        ip: '', stage: 'warranty', stageLog: [], licenses: [] });
      DATA = finalizeData(normalize({
        projects: [{ id: 'pa', name: '项目甲', code: 'P1', status: 'active', client: Object.assign({ company: '客户甲' }, base) }],
        people: [], plans: [], logs: [], tickets: [], attachments: [], knowledge: [], events: [],
        batches: [], slots: [], copies: [], templates: [], templatesSeeded: true,
        assets: [dev('d1', '26-35-GF-0006')], accounts: []
      }));
      state.view = 'knowledge'; render(); return true;
    })()`);
    await settle();

    /* 新建知识 → 保存后直接进详情，才能接着上传文档 */
    const created = await ev(`(async () => {
      openKnowledgeForm();
      await new Promise(r => setTimeout(r, 250));
      const f = document.getElementById('formKnowledge');
      f.querySelector('[name="title"]').value = 'ADS 部署手册';
      const pj = f.querySelector('[name="projectId"]');
      pj.value = 'pa'; pj.dispatchEvent(new Event('change', { bubbles: true }));
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 700));
      return { n: DATA.knowledge.length, detail: !!document.querySelector('#modal .kn-body'),
        hasBox: !!document.querySelector('#modal [data-att-box][data-att-type="knowledge"]'),
        uploadLabel: document.querySelector('#modal .lic-upload') ? document.querySelector('#modal .lic-upload').textContent.trim() : '' };
    })()`);
    check(created.n === 1 && created.detail, '新建知识保存后直接回到知识详情');
    check(created.hasBox && /上传文档/.test(created.uploadLabel), '知识详情有「上传文档」附件区');

    /* 上传 md / txt / docx / doc（docx 用本地 fflate 现场打包） */
    const uploaded = await ev(`(async () => {
      const kid = DATA.knowledge[0].id;
      const put = async (name, bytes, type) => {
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], name, { type: type || '' }));
        const input = document.createElement('input');
        input.type = 'file'; input.multiple = true; input.files = dt.files;
        input.dataset.attType = 'knowledge'; input.dataset.attId = kid;
        await handleAttUpload(input);
        await new Promise(r => setTimeout(r, 320));
      };
      const md = '# ADS 部署\\n\\n## 准备账户\\n先建 admin 账号。\\n\\n## 验证\\n用 ping 检查连通。';
      await put('部署手册.md', md, 'text/markdown');
      await put('现场记录.txt', '2026-12-04 现场记录\\n设备 26-35-GF-0006 正常。', 'text/plain');
      /* 用工作台自己的 Word 导出器造真实 docx：带样式、页脚、表格，才能验证页面级预览 */
      const docMd = ['# 割接步骤', '', '第一步：**备份配置**', '', '第二步：切换流量', '',
        '| 设备 | 状态 |', '| --- | --- |', '| 26-35-GF-0006 | 正常 |'].join('\\n');
      const docxBytes = DocExport.docx(docMd, { title: '割接方案' });
      await put('割接方案.docx', docxBytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      await put('旧版说明.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'application/msword');
      const list = DATA.attachments.map(a => ({ id: a.id, name: a.name, kind: a.kind,
        links: (a.links || []).map(l => l.type + ':' + l.id) }));
      const mdRow = Array.from(document.querySelectorAll('#modal .att-row'))
        .find(x => /部署手册\.md/.test(x.textContent));
      return { list, kid, rows: document.querySelectorAll('#modal .att-row').length,
        count: document.querySelector('#modal [data-att-count-type="knowledge"]') ?
          document.querySelector('#modal [data-att-count-type="knowledge"]').textContent : '',
        uploadLabel: document.querySelector('#modal .lic-upload') ?
          document.querySelector('#modal .lic-upload').textContent.trim() : '',
        mdKind: mdRow ? mdRow.querySelector('.att-kind').textContent.trim() : '' };
    })()`);
    check(uploaded.list.length === 4 && uploaded.rows === 4, 'md / txt / docx / doc 四种文件都能上到知识条目');
    check(uploaded.count === '4', '详情标题的附件计数跟着变 4');
    check(/上传文档/.test(uploaded.uploadLabel), '上传后按钮文案仍是「上传文档」，不被刷新重置');
    check(uploaded.mdKind === 'Markdown', '.md 文件行标「Markdown」而不是「配置 / 文本」');
    check(uploaded.list.every(a => a.links.some(x => x.indexOf('knowledge:') === 0)), '每个文件都挂到知识条目上');
    check(uploaded.list.some(a => a.links.some(x => x.indexOf('project:pa') === 0)), '知识文档同时挂到所属项目');

    const mdAtt = uploaded.list.find(a => /\.md$/.test(a.name)).id;
    const mdPv = await ev(`(async () => {
      await attPreview(${JSON.stringify(mdAtt)});
      await new Promise(r => setTimeout(r, 500));
      const stage = document.getElementById('attPvStage');
      return { sub: document.getElementById('attPvSub').textContent,
        h2: Array.from(stage.querySelectorAll('h2')).map(x => x.textContent),
        text: stage.textContent.slice(0, 100), rawInHtml: stage.innerHTML.indexOf('# ADS 部署') >= 0,
        hasDownload: !!document.querySelector('#modal [data-action="att-download"]') };
    })()`);
    check(/Markdown/.test(mdPv.sub) && mdPv.h2.indexOf('准备账户') >= 0 && mdPv.h2.indexOf('验证') >= 0,
      'md 在线预览按排版渲染出标题');
    check(!mdPv.rawInHtml && /先建 admin 账号/.test(mdPv.text), 'md 正文转成 HTML 而不是显示源码');
    check(mdPv.hasDownload, '预览里保留「下载原件」');
    await ev(`closeModal()`); await settle(400);

    const txtAtt = uploaded.list.find(a => /\.txt$/.test(a.name)).id;
    const txtPv = await ev(`(async () => {
      await attPreview(${JSON.stringify(txtAtt)});
      await new Promise(r => setTimeout(r, 400));
      const stage = document.getElementById('attPvStage');
      const pre = stage.querySelector('.att-pv-text');
      return { label: document.getElementById('attPvSub').textContent,
        text: pre ? pre.textContent : '', isPre: !!pre };
    })()`);
    check(txtPv.isPre && /现场记录/.test(txtPv.text) && /26-35-GF-0006/.test(txtPv.text), 'txt 在线预览按原文显示');
    check(/文本/.test(txtPv.label), 'txt 预览副标题标「文本」');
    await ev(`closeModal()`); await settle(400);

    const docxAtt = uploaded.list.find(a => /\.docx$/.test(a.name)).id;
    const docxPv = await ev(`(async () => {
      await attPreview(${JSON.stringify(docxAtt)});
      await new Promise(r => setTimeout(r, 600));
      const stage = document.getElementById('attPvStage');
      return { label: document.getElementById('attPvSub').textContent,
        text: stage.textContent,
        nativePages: stage.querySelectorAll('.att-pv-docx-native .docx-wrapper > section.docx').length,
        note: stage.querySelector('.att-pv-note') ? stage.querySelector('.att-pv-note').textContent : '',
        fail: stage.textContent.indexOf('解析失败') >= 0 };
    })()`);
    check(!docxPv.fail && /割接步骤/.test(docxPv.text) && /第一步：\s*备份配置/.test(docxPv.text) &&
      /第二步：切换流量/.test(docxPv.text) && /26-35-GF-0006/.test(docxPv.text),
      'docx 页面级预览读出标题、正文与表格内容');
    check(docxPv.nativePages >= 1 && /Word/.test(docxPv.label), 'docx 按 Word 页面渲染，副标题正常');
    check(/页面级预览/.test(docxPv.note), 'docx 预览说明写明页面级渲染');
    check(!/\.docx-wrapper\s*\{/.test(docxPv.text), '渲染库的样式文本不混进可见正文');
    await ev(`closeModal()`); await settle(400);

    /* 页面级组件缺位是 Mammoth 语义兜底仍在 */
    const mammothPv = await ev(`(async () => {
      const saved = window.docx; window.docx = undefined;
      await attPreview(${JSON.stringify(docxAtt)});
      await new Promise(r => setTimeout(r, 500));
      window.docx = saved;
      const stage = document.getElementById('attPvStage');
      return { h1: Array.from(stage.querySelectorAll('h1')).map(x => x.textContent),
        strong: Array.from(stage.querySelectorAll('strong')).map(x => x.textContent),
        tables: stage.querySelectorAll('table').length };
    })()`);
    check(mammothPv.h1.indexOf('割接步骤') >= 0 && mammothPv.strong.indexOf('备份配置') >= 0 && mammothPv.tables >= 1,
      '页面级组件不可用时 Mammoth 语义兜底仍在');
    await ev(`closeModal()`); await settle(400);

    const docAtt = uploaded.list.find(a => /\.doc$/.test(a.name)).id;
    const docPv = await ev(`(async () => {
      await attPreview(${JSON.stringify(docAtt)});
      await new Promise(r => setTimeout(r, 400));
      return document.getElementById('modal').textContent;
    })()`);
    check(/老式二进制格式/.test(docPv) && /另存为 \.docx/.test(docPv), '老式 .doc 明确提示另存为 docx，并给下载入口');
    await ev(`closeModal()`); await settle(400);

    const badge = await ev(`(() => { state.view = 'knowledge'; render();
      const card = document.querySelector('.kn-card');
      return card ? card.textContent : ''; })()`);
    check(/文档 4/.test(badge), '知识卡片上显示文档数量徽章');

    const reloadOk = await ev(`(async () => {
      await save(); await boot();
      return { att: DATA.attachments.length, link: (DATA.attachments[0].links || []).some(l => l.type === 'knowledge') };
    })()`);
    check(reloadOk.att === 4 && reloadOk.link, '刷新后四个文档与知识关联仍在');

    /* 老导出/不规范的 docx（只有 document.xml）仍要有内容，不能白屏 */
    const fallback = await ev(`(async () => {
      const kid = DATA.knowledge[0].id;
      const NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="' + NS + '"><w:body>' +
        '<w:p><w:r><w:t>老导出内容</w:t></w:r></w:p></w:body></w:document>';
      const bytes = fflate.zipSync({ 'word/document.xml': fflate.strToU8(xml) });
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], '旧导出.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
      const input = document.createElement('input'); input.type = 'file'; input.files = dt.files;
      input.dataset.attType = 'knowledge'; input.dataset.attId = kid;
      await handleAttUpload(input);
      await new Promise(r => setTimeout(r, 320));
      const a = (DATA.attachments || []).find(x => /旧导出\\.docx/.test(x.name));
      await attPreview(a.id);
      await new Promise(r => setTimeout(r, 500));
      const stage = document.getElementById('attPvStage');
      return { text: stage.textContent,
        note: stage.querySelector('.att-pv-note') ? stage.querySelector('.att-pv-note').textContent : '' };
    })()`);
    check(/老导出内容/.test(fallback.text) && /按标题/.test(fallback.note),
      '只有 document.xml 的旧导出 docx 也能按结构读出内容');

    /* 内容类型声明坏掉 → Mammoth 走不通，fflate 纯文字兜底仍要把内容读出来 */
    const broken = await ev(`(async () => {
      const kid = DATA.knowledge[0].id;
      const NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="' + NS + '"><w:body>' +
        '<w:p><w:r><w:t>兜底内容</w:t></w:r></w:p></w:body></w:document>';
      const bytes = fflate.zipSync({
        '[Content_Types].xml': fflate.strToU8('<Types><broken'),
        'word/document.xml': fflate.strToU8(xml)
      });
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], '损坏包.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
      const input = document.createElement('input'); input.type = 'file'; input.files = dt.files;
      input.dataset.attType = 'knowledge'; input.dataset.attId = kid;
      await handleAttUpload(input);
      await new Promise(r => setTimeout(r, 320));
      const a = (DATA.attachments || []).find(x => /损坏包\.docx/.test(x.name));
      await attPreview(a.id);
      await new Promise(r => setTimeout(r, 500));
      const stage = document.getElementById('attPvStage');
      return { text: stage.textContent,
        note: stage.querySelector('.att-pv-note') ? stage.querySelector('.att-pv-note').textContent : '' };
    })()`);
    check(/兜底内容/.test(broken.text) && /按文字展示/.test(broken.note),
      '解析不了的 docx 退回纯文字预览，内容不丢');

    console.log('结果：' + pass + ' 项通过，' + fail + ' 项失败');
    process.exitCode = fail ? 1 : 0;
  } catch (e) {
    console.error('ERROR ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { cleanup(); }
})();
