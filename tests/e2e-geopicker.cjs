/* 项目地址 · 地图选点回归：没有 key 的兜底路径（网页版搜索 + 粘坐标）+ 有 key 的页内地图路径。
 * 页内地图用假 TMap 桩件验证接线（真实 SDK 要联网和真 key，测试环境不拉）。
 * 临时数据目录 + 独立端口 + 无头 Chrome，不碰真实数据。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8811, CDP = 9342;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-geo-'));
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
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const ev = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result && r.result.result && r.result.result.value;
    };

    /* 等这一轮 DOM 更新落地：连续两帧 + 一个宏任务。同步 render / 开弹窗 / 切菜单都在
       一帧内画完，比固定 sleep 快；万一 rAF 不触发（后台标签页）还有兜底超时兜住。 */
    const settle = (fallback = 1000) => ev(`new Promise(r => {
      const done = () => setTimeout(r, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, ${fallback});
    })`);
    await send('Page.enable'); await send('Runtime.enable');
    await waitFor(async () => {
      try { return await ev(`document.readyState === 'complete' && !!(document.body && document.body.dataset.boot)`); }
      catch (e) { return false; }
    }, '页面 boot 完成', 60000);

    /* ---------------- 坐标解析（纯函数） ---------------- */
    const parse = await ev(`(() => {
      const p = t => { const g = parseGeoText(t); return g ? g.lng + ',' + g.lat : ''; };
      return {
        plain: p('113.264385, 23.129112'),
        swap: p('23.129112 113.264385'),
        amapUrl: p('https://uri.amap.com/marker?position=113.2645,23.1291&name=x&callnative=0'),
        qqUrl: p('https://apis.map.qq.com/uri/v1/marker?marker=coord:23.1291,113.2645;title:x'),
        latLngQ: p('https://example.com/m?lat=23.1291&lng=113.2645&zoom=16'),
        bad: p('12, 34'),
        empty: p(''),
        fmt: fmtGeo({ lng: 113.264385, lat: 23.129112 })
      };
    })()`);
    check(parse.plain === '113.264385,23.129112', '普通「经度, 纬度」解析正确：' + parse.plain);
    check(parse.swap === '113.264385,23.129112', '顺序反过来（纬度在前）也能自动纠正：' + parse.swap);
    check(parse.amapUrl === '113.2645,23.1291', '认得高德 marker 链接里的坐标：' + parse.amapUrl);
    check(parse.qqUrl === '113.2645,23.1291', '认得腾讯 coord:纬度,经度 链接：' + parse.qqUrl);
    check(parse.latLngQ === '113.2645,23.1291', '认得 lat=/lng= 查询参数：' + parse.latLngQ);
    check(parse.bad === '', '不在国内范围的坐标被拒绝：' + (parse.bad || '（空）'));
    check(parse.empty === '', '空文本不报错');
    check(parse.fmt === '113.264385, 23.129112', '坐标统一按「经度, 纬度」6 位显示：' + parse.fmt);

    /* ---------------- 项目表单：入口 ---------------- */
    const form = await ev(`(() => {
      DATA.people = [{ id: 'u1', name: '梁景辉', code: 'E01', type: 'self', role: '工程师',
        phone: '13800000000', email: '', status: 'active' }];
      DATA.projects = []; DATA.plans = []; DATA.logs = []; DATA.assets = []; DATA.accounts = []; DATA.events = [];
      state.view = 'projects'; state.projectView = 'table'; render();
      openProjectModal();
      const f = document.getElementById('formProject');
      f.querySelector('[name="name"]').value = '广州天河割接项目';
      f.querySelector('[name="code"]').value = 'T-001';
      f.querySelector('[name="company"]').value = '广州农商银行';
      const mgr = f.querySelector('[name="managerId"]'); if (mgr) mgr.value = 'u1';
      return {
        btn: !!f.querySelector('[data-action="geo-pick"]'),
        btnText: (f.querySelector('[data-action="geo-pick"]') || {}).textContent || '',
        line: (f.querySelector('[data-geo-line]') || {}).textContent || '',
        hidden: !!f.querySelector('[name="geoLng"]') && !!f.querySelector('[name="geoLat"]')
      };
    })()`);
    check(form.btn && /地图选点/.test(form.btnText), '项目地址旁有「地图选点」按钮：' + form.btnText.trim());
    check(form.hidden, '表单里有隐藏的经纬度字段，跟着项目一起存');
    check(/未选点/.test(form.line), '没选点时明确显示未选点：' + form.line.trim());

    /* ---------------- 没 key 时地址框不弹联想，不影响手填 ---------------- */
    const noKeyAddr = await ev(`(async () => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-addr-input]');
      i.value = '广州市天河区';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 500));
      const box = f.querySelector('[data-addr-sug]');
      const out = { open: box ? !box.hidden : false, ph: i.getAttribute('placeholder') };
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
      return out;
    })()`);
    check(!noKeyAddr.open, '没配 key 时地址框不会弹联想');
    check(/省市区/.test(noKeyAddr.ph), '没配 key 时还是普通的手填提示：' + noKeyAddr.ph);

    /* ---------------- 没有 key 的兜底路径 ---------------- */
    await ev(`(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; return true; })()`);
    await ev(`document.querySelector('#formProject [data-action="geo-pick"]').click()`);
    const noKey = await ev(`(() => ({
      title: (document.querySelector('.modal-title') || {}).textContent || '',
      help: (document.querySelector('.geo-help') || {}).textContent || '',
      map: !!document.getElementById('geoMap'),
      kw: (document.querySelector('[data-geo-kw]') || {}).value || '',
      btns: Array.from(document.querySelectorAll('[data-action="geo-open"]')).map(b => b.dataset.which),
      check: (document.querySelector('[data-geo-check]') || {}).textContent || ''
    }))()`);
    check(/地图选点/.test(noKey.title), '点开的是「地图选点」弹窗：' + noKey.title);
    check(!noKey.map && /还没配地图 key/.test(noKey.help), '没配 key 时不硬塞地图，给出兜底说明');
    check(noKey.btns.join(',') === 'tencent,amap', '提供腾讯 / 高德两个网页版入口');
    check(noKey.kw === '广州农商银行', '搜索框默认带上客户名（没有地址时）');
    check(/还没选点/.test(noKey.check), '弹窗里也有选点状态提示');

    await ev(`document.querySelector('[data-action="geo-open"][data-which="tencent"]').click()`);
    await ev(`document.querySelector('[data-action="geo-open"][data-which="amap"]').click()`);
    const opened = await ev(`window.__opened`);
    check(opened.length === 2 && opened[0].indexOf('https://map.qq.com/?what=') === 0,
      '腾讯地图按钮打开网页版搜索：' + opened[0]);
    check(opened[0].indexOf(encodeURIComponent('广州农商银行')) > 0, '搜索词跟着输入框走（含中文编码）');
    check(opened[1].indexOf('https://www.amap.com/search?query=') === 0, '高德按钮打开高德搜索：' + opened[1]);

    const coordTyping = await ev(`(() => {
      const c = document.querySelector('[data-geo-coord]');
      const t = v => { c.value = v; c.dispatchEvent(new Event('input', { bubbles: true }));
        return (document.querySelector('[data-geo-check]') || {}).textContent || ''; };
      return { ok: t('113.264385, 23.129112'), bad: t('12, 34'), url: t('https://uri.amap.com/marker?position=113.3245,23.1355') };
    })()`);
    check(/已选点：113.264385, 23.129112/.test(coordTyping.ok), '粘坐标后即时确认：' + coordTyping.ok);
    check(/没认出国内坐标/.test(coordTyping.bad), '粘错坐标给出明确提示：' + coordTyping.bad);
    check(/113.324500, 23.135500/.test(coordTyping.url), '直接粘地图链接也能认出坐标：' + coordTyping.url);

    const applied = await ev(`(() => {
      const addr = document.querySelector('[data-geo-addr]');
      addr.value = '广州市天河区天河路 299 号 12 楼';
      document.querySelector('[data-action="geo-apply"]').click();
      const f = document.getElementById('formProject');
      return {
        modal: !document.getElementById('modalLayer').hidden,
        formShown: !!f,
        lng: f.querySelector('[name="geoLng"]').value,
        lat: f.querySelector('[name="geoLat"]').value,
        address: f.querySelector('[name="address"]').value,
        line: (f.querySelector('[data-geo-line]') || {}).textContent || '',
        link: (f.querySelector('[data-geo-line] .geo-link') || {}).href || ''
      };
    })()`);
    check(applied.formShown && applied.modal, '「用这个点」后回到项目表单（弹窗栈没乱）');
    check(applied.lng === '113.3245' && applied.lat === '23.1355', '经纬度写回表单：' + applied.lng + ',' + applied.lat);
    check(applied.address === '广州市天河区天河路 299 号 12 楼', '地址写回表单：' + applied.address);
    check(/113.324500, 23.135500/.test(applied.line), '表单里显示已选点：' + applied.line.trim());
    check(applied.link.indexOf('https://uri.amap.com/marker?position=113.3245,23.1355') === 0,
      '「在地图查看」指向合规的高德 URI：' + applied.link.slice(0, 60));

    /* ---------------- 保存 / 档案展示 ---------------- */
    const saved = await ev(`(() => {
      document.getElementById('formProject').requestSubmit();
      const p = DATA.projects[0];
      return { n: DATA.projects.length, lng: p && p.geo ? p.geo.lng : null, lat: p && p.geo ? p.geo.lat : null,
        id: p ? p.id : '', address: p ? p.client.address : '' };
    })()`);
    check(saved.n === 1 && saved.lng === 113.3245 && saved.lat === 23.1355,
      '保存项目时把坐标一起写进档案：' + saved.lng + ',' + saved.lat);
    check(saved.address.indexOf('天河路 299 号') > 0, '地址照旧存在 client.address');

    const detail = await ev(`(() => {
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = ${JSON.stringify(saved.id)}; render();
      const a = document.querySelector('.info-value .geo-inline .geo-link');
      return { exists: !!a, text: a ? a.textContent.trim() : '', href: a ? a.href : '' };
    })()`);
    check(detail.exists && /113.324500, 23.135500/.test(detail.text),
      '档案信息卡在地址后面显示坐标：' + detail.text);
    check(detail.href.indexOf('uri.amap.com/marker?position=113.3245,23.1355') > 0, '点坐标能直接在地图里看');

    /* ---------------- 清除坐标 ---------------- */
    const cleared = await ev(`(() => {
      openProjectModal(${JSON.stringify(saved.id)});
      const f = document.getElementById('formProject');
      const before = f.querySelector('[name="geoLng"]').value;
      f.querySelector('[data-action="geo-clear"]').click();
      const mid = { lng: f.querySelector('[name="geoLng"]').value, line: (f.querySelector('[data-geo-line]') || {}).textContent || '' };
      f.requestSubmit();
      const p = DATA.projects[0];
      return { before: before, mid: mid, geoAfter: p.geo === undefined ? 'undefined' : JSON.stringify(p.geo) };
    })()`);
    check(cleared.before === '113.3245', '编辑已有项目时坐标带出来了');
    check(cleared.mid.lng === '' && /未选点/.test(cleared.mid.line), '「清除坐标」把表单里的点清掉');
    check(cleared.geoAfter === 'undefined', '保存后档案里的 geo 真的被删掉，不留旧点：' + cleared.geoAfter);

    /* ---------------- 配了 key：页内地图（假 SDK 验证接线） ---------------- */
    const keyed = await ev(`(() => {
      localStorage.setItem('pwb_map_key_v1', 'test-key-abcd1234');
      window.__tmap = { maps: 0, markers: 0, searches: 0, geocodes: 0 };
      function Map(el, opt) {
        window.__tmap.maps++; this.el = el; this.opt = opt; this.click = null;
        this.on = (n, fn) => { this.click = fn; };
        this.setCenter = () => {}; this.setZoom = () => {}; this.destroy = () => {};
      }
      function LatLng(lat, lng) { this.lat = lat; this.lng = lng; }
      function MarkerStyle(o) { Object.assign(this, o); }
      function MultiMarker(o) { window.__tmap.markers++; this.setGeometries = g => { this.geoms = g; }; }
      function Search() {
        window.__tmap.searches++;
        this.search = q => Promise.resolve({ data: [{ title: '天河体育中心', address: '广州市天河区天河路 299 号',
          location: { lat: 23.1355, lng: 113.3245 } }] });
      }
      function Geocoder() {
        window.__tmap.geocodes++;
        this.getAddress = () => Promise.resolve({ result: { address: '反查：广州市越秀区中山五路' } });
      }
      window.TMap = { Map: Map, LatLng: LatLng, MarkerStyle: MarkerStyle, MultiMarker: MultiMarker,
        service: { Search: Search, Geocoder: Geocoder } };
      openProjectModal(${JSON.stringify(saved.id)});
      document.querySelector('#formProject [data-action="geo-pick"]').click();
      return { key: mapKey(), mapBox: !!document.getElementById('geoMap') };
    })()`);
    check(keyed.key === 'test-key-abcd1234' && keyed.mapBox, '配了 key 后弹窗里出现地图容器');
    await waitFor(async () => await ev(`/地图已就绪/.test((document.querySelector('[data-geo-mapstate]') || {}).textContent || '')`), '地图就绪');
    const mapInit = await ev(`({ maps: window.__tmap.maps, markers: window.__tmap.markers,
      tip: (document.querySelector('[data-geo-mapstate]') || {}).textContent || '',
      services: window.__tmap.searches + window.__tmap.geocodes })`);
    check(mapInit.maps === 1 && mapInit.markers === 1, '拿到 SDK 后初始化地图与标记图层（' + mapInit.maps + '/' + mapInit.markers + '）');
    check(/地图已就绪/.test(mapInit.tip), '就绪提示：' + mapInit.tip.trim());
    check(mapInit.services === 2, '搜索 / 逆地理两个服务都建好了');

    const searched = await ev(`(async () => {
      const kw = document.querySelector('[data-geo-kw]');
      kw.value = '天河体育中心';
      kw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      for (let i = 0; i < 40; i++) {
        if (document.querySelectorAll('[data-action="geo-res-pick"]').length) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const rows = Array.from(document.querySelectorAll('[data-action="geo-res-pick"]'));
      return { n: rows.length, text: rows[0] ? rows[0].textContent : '',
        coord: (document.querySelector('[data-geo-coord]') || {}).value || '',
        addr: (document.querySelector('[data-geo-addr]') || {}).value || '' };
    })()`);
    check(searched.n === 1, '搜索回车后列出候选地点：' + searched.n);
    check(/天河体育中心/.test(searched.text), '候选显示名称与地址：' + searched.text.trim());
    check(searched.coord === '113.324500, 23.135500', '搜索结果自动选中第一个点：' + searched.coord);
    check(/天河路 299 号/.test(searched.addr), '地址框同步成结果地址：' + searched.addr);

    const clicked = await ev(`(async () => {
      const c = document.querySelector('[data-geo-coord]');
      c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true }));
      geoMapCtx.map.click({ latLng: { lat: 23.1, lng: 113.2 } });
      for (let i = 0; i < 40; i++) {
        if (/反查/.test((document.querySelector('[data-geo-addr]') || {}).value || '')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      return { coord: (document.querySelector('[data-geo-coord]') || {}).value || '',
        addr: (document.querySelector('[data-geo-addr]') || {}).value || '',
        geoms: (geoMapCtx.marker.geoms || []).length };
    })()`);
    check(clicked.coord === '113.200000, 23.100000', '地图上点一下就把点定下来：' + clicked.coord);
    check(/反查：广州市越秀区中山五路/.test(clicked.addr), '点完自动逆地理回填地址：' + clicked.addr);
    check(clicked.geoms === 1, '地图标记跟着移动');

    const mapApplied = await ev(`(() => {
      document.querySelector('[data-action="geo-apply"]').click();
      const f = document.getElementById('formProject');
      return { lng: f.querySelector('[name="geoLng"]').value, lat: f.querySelector('[name="geoLat"]').value,
        addr: f.querySelector('[name="address"]').value,
        mapGone: !!document.querySelector('#geoMap') };
    })()`);
    check(mapApplied.lng === '113.2' && mapApplied.lat === '23.1', '页内选的点同样写回表单');
    check(/反查/.test(mapApplied.addr), '地址用逆地理结果回填');
    check(!mapApplied.mapGone, '关掉弹窗后地图容器不残留');

    /* ---------------- 高德：同一套接线换一家 SDK ---------------- */
    const amapReady = await ev(`(() => {
      localStorage.removeItem('pwb_map_key_v1');
      localStorage.setItem('pwb_amap_key_v1', 'amap-key-8888');
      localStorage.setItem('pwb_amap_security_v1', 'amap-sec-7777');
      setMapProvider('amap');
      window.TMap = undefined;
      window.__amap = { maps: 0, markers: 0, plugins: [] };
      function AMapMap(el, opt) {
        window.__amap.maps++; this.el = el; this.opt = opt; this.click = null;
        this.on = (n, fn) => { this.click = fn; };
        this.setCenter = () => {}; this.setZoom = () => {}; this.destroy = () => {};
      }
      function AMapMarker(o) {
        window.__amap.markers++; this.o = o; this.pos = o.position;
        this.setPosition = p => { this.pos = p; };
        this.show = () => { this.shown = true; }; this.hide = () => { this.shown = false; };
      }
      function AMapSearch() {
        this.search = (q, cb) => cb('complete', { poiList: { pois: [
          { name: '天河体育中心', address: '天河路 299 号', pname: '广东省', cityname: '广州市', adname: '天河区',
            location: { lng: 113.3245, lat: 23.1355 } }] } });
      }
      function AMapGeocoder() {
        this.getAddress = (ll, cb) => cb('complete', { regeocode: {
          formattedAddress: '反查：广州市海珠区新港中路 1 号',
          addressComponent: { province: '广东省', city: '广州市', district: '海珠区', township: '琶洲街道' } } });
      }
      window.AMap = { Map: AMapMap, Marker: AMapMarker, PlaceSearch: AMapSearch, Geocoder: AMapGeocoder,
        plugin: (list, cb) => { window.__amap.plugins = list.slice(); if (cb) cb(); } };
      openProjectModal(${JSON.stringify(saved.id)});
      document.querySelector('#formProject [data-action="geo-pick"]').click();
      return { prov: geoProvider(), key: amapKey(), box: !!document.getElementById('geoMap') };
    })()`);
    check(amapReady.prov === 'amap' && amapReady.key === 'amap-key-8888' && amapReady.box,
      '只配高德 key 时内嵌地图自动改用高德');
    await waitFor(async () => await ev(`/高德地图已就绪/.test((document.querySelector('[data-geo-mapstate]') || {}).textContent || '')`), '高德地图就绪');
    const amapInit = await ev(`({ maps: window.__amap.maps, markers: window.__amap.markers,
      plugins: window.__amap.plugins, which: geoMapCtx && geoMapCtx.which,
      tip: (document.querySelector('[data-geo-mapstate]') || {}).textContent || '' })`);
    check(amapInit.maps === 1 && amapInit.which === 'amap', '高德地图实例建起来（' + amapInit.maps + '）');
    check(amapInit.plugins.join(',') === 'AMap.PlaceSearch,AMap.Geocoder', '按需加载高德的搜索与逆地理插件');
    check(/高德地图已就绪/.test(amapInit.tip), '就绪提示标明用的是高德：' + amapInit.tip.trim());

    const amapSearch = await ev(`(async () => {
      const kw = document.querySelector('[data-geo-kw]');
      kw.value = '天河体育中心';
      kw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      for (let i = 0; i < 40; i++) {
        if (document.querySelectorAll('[data-action="geo-res-pick"]').length) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const rows = Array.from(document.querySelectorAll('[data-action="geo-res-pick"]'));
      return { n: rows.length, text: rows[0] ? rows[0].textContent : '',
        coord: (document.querySelector('[data-geo-coord]') || {}).value || '' };
    })()`);
    check(amapSearch.n === 1, '高德搜索结果也进同一个候选列表：' + amapSearch.n);
    check(/天河体育中心/.test(amapSearch.text), '高德候选显示名称与地址：' + amapSearch.text.trim());
    check(amapSearch.coord === '113.324500, 23.135500', '高德搜索同样自动选中第一个点：' + amapSearch.coord);

    const amapClick = await ev(`(async () => {
      const c = document.querySelector('[data-geo-coord]');
      c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true }));
      geoMapCtx.map.click({ lnglat: { lng: 113.31, lat: 23.09 } });
      for (let i = 0; i < 40; i++) {
        if (/反查/.test((document.querySelector('[data-geo-addr]') || {}).value || '')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      return { coord: (document.querySelector('[data-geo-coord]') || {}).value || '',
        addr: (document.querySelector('[data-geo-addr]') || {}).value || '',
        pos: geoMapCtx.marker.pos };
    })()`);
    check(amapClick.coord === '113.310000, 23.090000', '高德地图点一下就定下坐标：' + amapClick.coord);
    check(/反查：广州市海珠区新港中路/.test(amapClick.addr), '高德逆地理回填地址：' + amapClick.addr);
    check(Array.isArray(amapClick.pos) && amapClick.pos[0] === 113.31, '高德的标记跟着点到新位置：' + JSON.stringify(amapClick.pos));

    const amapApply = await ev(`(() => {
      document.querySelector('[data-action="geo-apply"]').click();
      const f = document.getElementById('formProject');
      return { lng: f.querySelector('[name="geoLng"]').value, lat: f.querySelector('[name="geoLat"]').value,
        addr: f.querySelector('[name="address"]').value };
    })()`);
    check(amapApply.lng === '113.31' && amapApply.lat === '23.09', '高德选的点同样写回表单');
    check(/反查/.test(amapApply.addr), '高德的逆地理地址写回项目地址');

    /* ---------------- 项目地址输入框：边打边搜 ---------------- */
    const addrType = await ev(`(async () => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-addr-input]');
      i.value = '天河体育';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      for (let k = 0; k < 60; k++) {
        if (document.querySelectorAll('[data-action="addr-sug-pick"]').length) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const box = f.querySelector('[data-addr-sug]');
      const rows = Array.from(f.querySelectorAll('[data-action="addr-sug-pick"]'));
      return { n: rows.length, open: box ? !box.hidden : false,
        text: rows[0] ? rows[0].textContent : '',
        sub: rows[0] && rows[0].querySelector('span') ? rows[0].querySelector('span').textContent : '',
        ph: i.getAttribute('placeholder') };
    })()`);
    check(addrType.n === 1 && addrType.open, '输入两个字以上就自动联想（高德）：' + addrType.n);
    check(/天河体育中心/.test(addrType.text), '候选显示地点名称与地址：' + addrType.text.trim());
    check(addrType.sub === '广东省广州市天河区天河路 299 号',
      '候选第二行是省市+街道的完整地址：' + addrType.sub);
    check(/边打边搜/.test(addrType.ph), '有高德 key 时输入框提示能边打边搜：' + addrType.ph);

    const addrPick = await ev(`(() => {
      document.querySelector('[data-action="addr-sug-pick"]').click();
      const f = document.getElementById('formProject');
      const box = f.querySelector('[data-addr-sug]');
      return { addr: f.querySelector('[name="address"]').value,
        lng: f.querySelector('[name="geoLng"]').value, lat: f.querySelector('[name="geoLat"]').value,
        line: (f.querySelector('[data-geo-line]') || {}).textContent || '',
        closed: !box || box.hidden };
    })()`);
    check(addrPick.addr === '广东省广州市天河区天河路 299 号',
      '点候选填入的是完整地址（不是只有街道）：' + addrPick.addr);
    check(addrPick.lng === '113.3245' && addrPick.lat === '23.1355', '同时带上经纬度，不用再开弹窗');
    check(/113\.324500, 23\.135500/.test(addrPick.line) && /在地图查看/.test(addrPick.line),
      '地址下方的坐标行跟着更新：' + addrPick.line.trim());
    check(addrPick.closed, '选完候选就收起下拉');

    const addrKeys = await ev(`(async () => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-addr-input]');
      i.value = '珠江新城';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      for (let k = 0; k < 60; k++) {
        if (document.querySelectorAll('[data-action="addr-sug-pick"]').length) break;
        await new Promise(r => setTimeout(r, 50));
      }
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      const on = !!f.querySelector('.addr-sug-row.is-on');
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return { on: on, addr: f.querySelector('[name="address"]').value,
        lng: f.querySelector('[name="geoLng"]').value,
        closed: !f.querySelector('[data-addr-sug]') || f.querySelector('[data-addr-sug]').hidden };
    })()`);
    check(addrKeys.on && addrKeys.lng === '113.3245', '↑↓ 选中候选、回车也能填：' + addrKeys.lng);
    check(addrKeys.closed, '回车选完同样收起下拉');

    const addrAppend = await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-addr-input]');
      i.value = i.value + ' 12 楼';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return { lng: f.querySelector('[name="geoLng"]').value };
    })()`);
    check(addrAppend.lng === '113.3245', '在已选地址后面补楼层，坐标仍然保留');

    const addrChange = await ev(`(() => {
      const f = document.getElementById('formProject');
      const i = f.querySelector('[data-addr-input]');
      i.value = '完全不同的手填地址';
      i.dispatchEvent(new Event('input', { bubbles: true }));
      return { lng: f.querySelector('[name="geoLng"]').value,
        line: (f.querySelector('[data-geo-line]') || {}).textContent || '' };
    })()`);
    check(addrChange.lng === '' && /未选点/.test(addrChange.line), '改成别的地址后旧坐标自动作废，不会地址和点对不上');

    /* ---------------- 两家都配了 key：弹窗里可切图商 ---------------- */
    const provChips = await ev(`(() => {
      localStorage.setItem('pwb_map_key_v1', 't-key-1234');
      window.TMap = undefined;
      window.__tmap2 = { maps: 0 };
      function Map(el, opt) { window.__tmap2.maps++; this.el = el; this.on = (n, fn) => { this.click = fn; };
        this.setCenter = () => {}; this.setZoom = () => {}; this.destroy = () => {}; }
      function LatLng(lat, lng) { this.lat = lat; this.lng = lng; }
      function MarkerStyle(o) { Object.assign(this, o); }
      function MultiMarker() { this.setGeometries = g => { this.geoms = g; }; }
      function Search() { this.search = () => Promise.resolve({ data: [] }); }
      function Geocoder() { this.getAddress = () => Promise.resolve({}); }
      window.TMap = { Map: Map, LatLng: LatLng, MarkerStyle: MarkerStyle, MultiMarker: MultiMarker,
        service: { Search: Search, Geocoder: Geocoder } };
      document.querySelector('#formProject [data-action="geo-pick"]').click();
      return { prov: geoProvider(),
        chips: Array.from(document.querySelectorAll('[data-action="geo-prov"]')).map(b => b.dataset.which + ':' + b.classList.contains('is-on')) };
    })()`);
    check(provChips.prov === 'amap', '两家都配了 key 时按上次选的图商走（高德）');
    check(provChips.chips.join(',') === 'tencent:false,amap:true', '弹窗里出现图商切换、高德为当前：' + provChips.chips.join(','));
    await settle();
    const switched = await ev(`(async () => {
      document.querySelector('[data-action="geo-prov"][data-which="tencent"]').click();
      for (let i = 0; i < 60; i++) {
        if (geoMapCtx && geoMapCtx.which === 'tencent') break;
        await new Promise(r => setTimeout(r, 50));
      }
      const on = document.querySelector('[data-action="geo-prov"].is-on');
      return { which: geoMapCtx && geoMapCtx.which, pref: mapProviderPref(), maps: window.__tmap2.maps,
        on: on ? on.dataset.which : '' };
    })()`);
    check(switched.which === 'tencent' && switched.pref === 'tencent', '点「腾讯地图」就换成腾讯的底图：' + switched.which);
    check(switched.maps === 1, '换图商时高德的地图被销毁、腾讯的重新建起来');
    check(switched.on === 'tencent', '切换按钮的选中态跟着变');

    /* ---------------- 数据管理里的 key 设置 ---------------- */
    const keyCard = await ev(`(() => {
      closeModal();
      state.view = 'data'; render();
      const card = Array.from(document.querySelectorAll('.data-card')).filter(c => /地图选点/.test((c.querySelector('h3') || {}).textContent || ''))[0];
      const txt = card ? card.textContent : '';
      return { has: !!card, text: txt,
        inputs: ['mapKeyInput', 'amapKeyInput', 'amapSecInput'].map(id => !!document.getElementById(id)),
        maskedT: /t-ke••••1234/.test(txt), maskedA: /amap••••8888/.test(txt), maskedS: /amap••••7777/.test(txt),
        provBtns: Array.from(document.querySelectorAll('[data-action="use-map-provider"]')).map(b => b.dataset.which) };
    })()`);
    check(keyCard.has && keyCard.inputs.every(Boolean), '数据管理页有「地图选点」设置卡，腾讯 / 高德 / 高德密钥三行都在');
    check(/只存在这台设备/.test(keyCard.text), '明确写清 key 只存本机、不进备份');
    check(/Referer|白名单/.test(keyCard.text), '给出两家的申请与白名单填写说明');
    check(keyCard.maskedT && keyCard.maskedA && keyCard.maskedS, '两家 key 与安全密钥都打码显示，不整串回显');
    check(keyCard.provBtns.join(',') === 'tencent,amap', '两家都配了 key 时给「内嵌地图用哪家」的切换');

    const keyOps = await ev(`(() => {
      const clickAct = a => { const b = document.querySelector('[data-action="' + a + '"]'); if (b) b.click(); return !!b; };
      const out = {};
      /* 空输入不该把已有 key 清掉 */
      clickAct('save-map-key'); out.tKept = mapKey();
      clickAct('save-amap-key'); out.aKept = amapKey();
      clickAct('save-amap-sec'); out.sKept = amapSecurity();
      /* 存新值：每点一次都会重绘数据页，节点要重新取 */
      let i = document.getElementById('mapKeyInput'); i.value = 'new-key-9999';
      clickAct('save-map-key'); out.tSaved = mapKey();
      i = document.getElementById('amapKeyInput'); i.value = 'new-amap-0001';
      clickAct('save-amap-key'); out.aSaved = amapKey();
      i = document.getElementById('amapSecInput'); i.value = 'new-sec-0002';
      clickAct('save-amap-sec'); out.sSaved = amapSecurity();
      /* 指定用高德 */
      const ab = Array.from(document.querySelectorAll('[data-action="use-map-provider"]')).filter(b => b.dataset.which === 'amap')[0];
      if (ab) ab.click();
      out.provAmap = geoProvider();
      /* 清掉高德，应自动退回腾讯 */
      clickAct('clear-amap-key'); out.aCleared = amapKey(); out.provFallback = geoProvider();
      clickAct('clear-map-key'); out.tCleared = mapKey();
      clickAct('clear-amap-sec'); out.sCleared = amapSecurity();
      return out;
    })()`);
    check(keyOps.tKept && keyOps.aKept && keyOps.sKept, '空输入不会把已有 key 清掉');
    check(keyOps.tSaved === 'new-key-9999' && keyOps.aSaved === 'new-amap-0001' && keyOps.sSaved === 'new-sec-0002',
      '腾讯 key / 高德 key / 高德安全密钥都能分别保存');
    check(keyOps.provAmap === 'amap', '可以指定内嵌地图用高德：' + keyOps.provAmap);
    check(keyOps.aCleared === '' && keyOps.provFallback === 'tencent', '清掉高德 key 后自动退回腾讯');
    check(keyOps.tCleared === '' && keyOps.sCleared === '', '腾讯 key 与安全密钥都能清除');

    const noGeoRegression = await ev(`(() => {
      const p = DATA.projects[0];
      return { geo: p.geo === undefined ? 'undefined' : JSON.stringify(p.geo), address: p.client.address };
    })()`);
    check(noGeoRegression.geo === 'undefined' && !!noGeoRegression.address,
      '没选点的项目照常保存，地址文字仍在：' + noGeoRegression.address);

    /* ---------------- 地址够不够具体：判断规则 ---------------- */
    const addrJudge = await ev(`(() => {
      const t = a => addrLacksRegion(a);
      return { street: t('临江大道1号'), cross: t('捷进中路与丹桂园大街交叉口东140米'),
        districtOnly: t('天河区临江大道1号'), empty: t(''),
        city: t('广州市天河区天河路 299 号'), prov: t('广东省广州市天河区临江大道1号') };
    })()`);
    check(addrJudge.street && addrJudge.cross && addrJudge.districtOnly && !addrJudge.empty,
      '只到街道 / 路口描述 / 只有区县 → 都算不够具体（不看长短）');
    check(!addrJudge.city && !addrJudge.prov, '到「市 + 区」或带省名的算完整，不再去打搅');

    /* 高德个别 POI 不带省市：地址主体要以地点名为准，补全时也只加前缀、不顶掉名字 */
    const poiName = await ev(`(() => {
      const noRegion = poiMapOf({ name: '珠江银行学院(西北2门)', address: '捷进中路与丹桂园大街交叉口东140米',
        location: { lng: 113.358435, lat: 22.949261 } });
      const withRegion = poiMapOf({ name: '广州国际金融中心', address: '珠江东路11号',
        pname: '广东省', cityname: '广州市', adname: '天河区', location: { lng: 113.32, lat: 23.12 } });
      return {
        noRegionFull: noRegion.full, noRegionSub: noRegion.address,
        regionFull: withRegion.full,
        joined: addrWithRegion({ prefix: '广东省广州市番禺区', full: '广东省广州市番禺区市桥街道捷进二路-道路停车位' },
          '珠江银行学院(西北2门)'),
        joinedLack: addrWithRegion({ prefix: '广东省广州市番禺区', full: '广东省广州市番禺区市桥街道' }, ''),
        joinedClean: addrWithRegion({ prefix: '广东省佛山市南海区桂城街道', full: '广东省佛山市南海区桂城街道灯湖东路6号' }, '广发金融中心'),
        joinedStreet: addrWithRegion({ prefix: '广东省佛山市南海区桂城街道', full: '广东省佛山市南海区桂城街道灯湖东路6号' }, '灯湖东路8号')
      };
    })()`);
    check(poiName.noRegionFull === '珠江银行学院(西北2门)',
      '地图没给省市时，地址主体用地点名而不是路口描述：' + poiName.noRegionFull);
    check(poiName.noRegionSub === '捷进中路与丹桂园大街交叉口东140米', '候选第二行仍显示街道描述帮助区分同名地点');
    check(poiName.regionFull === '广东省广州市天河区珠江东路11号', '有省市时照旧拼成「省市区 + 门牌」：' + poiName.regionFull);
    check(poiName.joined === '广东省广州市番禺区珠江银行学院(西北2门)',
      '补全只加省市区前缀，地点名保留下来：' + poiName.joined);
    check(poiName.joinedLack === '广东省广州市番禺区市桥街道', '原文为空时退回逆地理整条地址');
    check(poiName.joinedClean === '广东省佛山市南海区桂城街道灯湖东路6号广发金融中心',
      '逆地理地址干净时精确到门牌，再接地点名：' + poiName.joinedClean);
    check(poiName.joinedStreet === '广东省佛山市南海区桂城街道灯湖东路8号',
      '原文自己带门牌时不重复拼地点名：' + poiName.joinedStreet);

    /* ---------------- 老数据：只有街道的地址，按坐标补全 ---------------- */
    const addrFixEntry = await ev(`(() => {
      setAmapKey('amap-key-8888'); setMapProvider('amap');
      DATA.projects = [{ id: 'pfix', name: '临江大道割接', code: 'FIX-01', status: 'active',
        managerId: 'u1', manager: '梁景辉', managerPhone: '', color: '#3b63e8',
        startDate: '2026-11-01', dueDate: '', note: '',
        client: { company: '广州农商银行', address: '捷进中路与丹桂园大街交叉口东140米' },
        geo: { lng: 113.358435, lat: 22.949261, at: Date.now() } }];
      state.view = 'projects'; state.projectView = 'detail'; state.selectedProjectId = 'pfix'; render();
      const btn = document.querySelector('[data-action="fix-addr"]');
      return { has: !!btn, text: btn ? btn.textContent.trim() : '', addr: DATA.projects[0].client.address };
    })()`);
    check(addrFixEntry.has, '地址只到路口、坐标还在时，档案里给「补全地址」入口：' + addrFixEntry.text);
    check(addrFixEntry.addr === '捷进中路与丹桂园大街交叉口东140米', '没点之前不动原有地址文字');

    const addrFixed = await ev(`(async () => {
      document.querySelector('[data-action="fix-addr"]').click();
      for (let i = 0; i < 80; i++) {
        if (!document.querySelector('[data-action="fix-addr"]') && /海珠区/.test(DATA.projects[0].client.address)) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const info = Array.from(document.querySelectorAll('.info-item'))
        .filter(x => /项目地址/.test((x.querySelector('.info-label') || {}).textContent || ''))[0];
      return { addr: DATA.projects[0].client.address,
        btn: !!document.querySelector('[data-action="fix-addr"]'),
        shown: info ? info.querySelector('.info-value').textContent : '' };
    })()`);
    check(addrFixed.addr === '广东省广州市海珠区琶洲街道捷进中路与丹桂园大街交叉口东140米',
      '点「补全地址」补到街道一级，原来的路口描述不被逆地理顶掉：' + addrFixed.addr);
    check(/广东省广州市海珠区琶洲街道捷进中路/.test(addrFixed.shown), '档案信息卡同步显示完整地址');
    check(!addrFixed.btn, '地址已完整，补全入口自动消失');

    const addrAuto = await ev(`(async () => {
      DATA.projects.push({ id: 'pfix2', name: '珠江城割接', code: 'FIX-02', status: 'active',
        managerId: 'u1', manager: '梁景辉', managerPhone: '', color: '#e0814a',
        startDate: '2026-11-02', dueDate: '', note: '',
        client: { company: '珠江城', address: '珠江东路11号' },
        geo: { lng: 113.3245, lat: 23.12, at: Date.now() } });
      openProjectModal('pfix2');
      const f = document.getElementById('formProject');
      const i = f.querySelector('[name="address"]');
      const before = i.value;
      for (let k = 0; k < 60; k++) {
        if (/海珠区/.test(i.value)) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const out = { before: before, after: i.value, geoAddr: f.dataset.geoAddr || '',
        lng: f.querySelector('[name="geoLng"]').value, saved: DATA.projects.filter(x => x.id === 'pfix2')[0].client.address };
      closeModal();
      return out;
    })()`);
    check(addrAuto.before === '珠江东路11号' && addrAuto.after === '广东省广州市海珠区琶洲街道珠江东路11号',
      '打开编辑表单时也自动按坐标补全地址：' + addrAuto.after);
    check(addrAuto.geoAddr === addrAuto.after && addrAuto.lng === '113.3245',
      '补全后地址与坐标仍是对应关系，不会互相作废');
    check(addrAuto.saved === '珠江东路11号', '自动补全只填表单不擅自落盘，等用户点保存');

    console.log('\n地图选点回归：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
    cleanup();
    process.exit(fail ? 1 : 0);
  } catch (e) {
    console.log('ERROR ' + (e && e.message ? e.message : e));
    cleanup();
    process.exit(1);
  }
})();
