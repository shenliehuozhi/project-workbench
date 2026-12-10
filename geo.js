/* ============================================================
 * geo.js —— 从 app.js 拆出：地图选点 + 地址边搜
 * 经典脚本、全局作用域；必须在 app.js 之前加载。
 * 本文件所有函数 / const 仍是全局的，供 app.js 的事件分发与视图直接调用。
 * ============================================================ */

/* ============ 地图选点：坐标解析与地图链接 ============
 * 合规口径：只用腾讯 / 高德（国内测绘资质）。项目地址本身仍是文本，
 * 坐标是可选附加信息（gcj02），没有坐标也不影响任何既有功能。
 * 腾讯位置服务的 key 由用户自己申请后填在「数据管理」里，只存本机浏览器，
 * 不写进代码、不进导出与备份。 */
const MAP_KEY_STORAGE = 'pwb_map_key_v1';          // 腾讯位置服务（老键名不动，已有的 key 不会丢）
const AMAP_KEY_STORAGE = 'pwb_amap_key_v1';       // 高德开放平台 Web端(JS API)
const AMAP_SEC_STORAGE = 'pwb_amap_security_v1';  // 高德「安全密钥」（新 key 必填）
const MAP_PROVIDER_STORAGE = 'pwb_map_provider_v1';
const LIC_RSA_KEYS_STORAGE = 'pwb_lic_rsa_keys_v1';   // 额外导入的设备公钥（DER hex），只存本机
/* coll.pub 是设备侧 RSA-2048 公钥（DER SPKI），v2 加密授权靠它还原 AES key。
   内置这把常用公钥，新机器打开就能解 v2；其他型号仍可点「导入 coll.pub」追加。
   内置公钥不写 localStorage，也不进导出与备份；清空只清用户自己导入的。 */
const BUILTIN_LIC_RSA_KEYS = [
  { name: 'coll', builtin: true, hex: '30820122300d06092a864886f70d01010105000382010f003082010a0282010100c684285a1dc9e7819cf226b12ef97f1c62f2e9c738135c5f80be56a2ece29d23800c20760cbb1ed20997fb3f86da4e7b82ab26bb440daa35e1b7f73c4c4be4ff6f9ba5bbd0a73781cd8efdafea75ff0d09fa36361571b528215bea6fa6f8a4cdaa0a742e664ced2f47015b427e0dadd350d3e0f5992862bb284a770bf1fdcf687dd74a0aaa11fea70576fab076b61b1192b142489e8f2df48cf3b054d04de6b5ffe591d60b4608bb98d65260226d935a443f21c62b808af33924746531f6ed2b283689bcdf78a4df74a415609e1cc62c9eafe5281c0af1c0709b1cbfedf8ba220681f12df352d6ea98eb7e4d6fc4d6df10390aae5b1d171a4788b0e3378092590203010001' }
];
/* 只返回用户额外导入的公钥；内置公钥单独走 allLicRsaKeys()。 */
function licRsaKeys() {
  try {
    const raw = JSON.parse(localStorage.getItem(LIC_RSA_KEYS_STORAGE) || '[]');
    return Array.isArray(raw) ? raw.filter(x => x && x.hex && x.name) : [];
  } catch (e) { return []; }
}
function allLicRsaKeys() {
  const seen = Object.create(null);
  return BUILTIN_LIC_RSA_KEYS.concat(licRsaKeys()).filter(x => {
    if (seen[x.hex]) return false;
    seen[x.hex] = 1;
    return true;
  });
}
function loadLicRsaKeys() {
  let n = 0;
  const have = Object.create(null);
  (LicParse.rsaKeys ? LicParse.rsaKeys() : []).forEach(k => { have[k.hex] = 1; });
  allLicRsaKeys().forEach(x => {
    if (have[x.hex]) return;
    if (LicParse.addRsaPub(x.hex, x.name)) { have[x.hex] = 1; n++; }
  });
  return n;
}
function saveLicRsaKey(hex, name) {
  if (allLicRsaKeys().some(x => x.hex === hex)) return false;
  const list = licRsaKeys();
  list.push({ hex: hex, name: name, at: Date.now() });
  try { localStorage.setItem(LIC_RSA_KEYS_STORAGE, JSON.stringify(list.slice(-12))); } catch (e) {}
  return true;
}
function clearLicRsaKeys() {
  try { localStorage.removeItem(LIC_RSA_KEYS_STORAGE); } catch (e) {}
}
function mapKey() {
  try { return (localStorage.getItem(MAP_KEY_STORAGE) || '').trim(); } catch (e) { return ''; }
}
function setMapKey(k) {
  try {
    const v = String(k || '').trim();
    if (v) localStorage.setItem(MAP_KEY_STORAGE, v);
    else localStorage.removeItem(MAP_KEY_STORAGE);
  } catch (e) { /* 存不了就本次生效 */ }
}
function amapKey() {
  try { return (localStorage.getItem(AMAP_KEY_STORAGE) || '').trim(); } catch (e) { return ''; }
}
function setAmapKey(k) {
  try {
    const v = String(k || '').trim();
    if (v) localStorage.setItem(AMAP_KEY_STORAGE, v);
    else localStorage.removeItem(AMAP_KEY_STORAGE);
  } catch (e) { /* 存不了就本次生效 */ }
}
/* 高德 2021-12-02 之后申请的 key 还要配「安全密钥」，否则地图会报 INVALID_USER_SCODE */
function amapSecurity() {
  try { return (localStorage.getItem(AMAP_SEC_STORAGE) || '').trim(); } catch (e) { return ''; }
}
function setAmapSecurity(k) {
  try {
    const v = String(k || '').trim();
    if (v) localStorage.setItem(AMAP_SEC_STORAGE, v);
    else localStorage.removeItem(AMAP_SEC_STORAGE);
  } catch (e) { /* 存不了就本次生效 */ }
}
/* 用户显式指定的图商（'tencent' / 'amap'），没指定过返回空串 */
function mapProviderPref() {
  try {
    const v = localStorage.getItem(MAP_PROVIDER_STORAGE);
    return v === 'amap' || v === 'tencent' ? v : '';
  } catch (e) { return ''; }
}
function setMapProvider(p) {
  try {
    if (p === 'amap' || p === 'tencent') localStorage.setItem(MAP_PROVIDER_STORAGE, p);
    else localStorage.removeItem(MAP_PROVIDER_STORAGE);
  } catch (e) { /* 存不了就本次生效 */ }
}
function mapKeyOf(which) { return which === 'amap' ? amapKey() : mapKey(); }
function mapNameOf(which) { return which === 'amap' ? '高德地图' : '腾讯地图'; }
/* 页内地图到底用哪家：优先用户选的（但那家得配了 key），否则谁配了用谁；都没配就按偏好（默认腾讯） */
function geoProvider() {
  const pref = mapProviderPref();
  if (pref && mapKeyOf(pref)) return pref;
  if (mapKey()) return 'tencent';
  if (amapKey()) return 'amap';
  return pref || 'tencent';
}
/* 中国境内经纬度范围（含港澳台与南海诸岛），用来挡掉明显填错的坐标 */
function geoInChina(lng, lat) {
  return isFinite(lng) && isFinite(lat) && lng >= 73 && lng <= 136 && lat >= 3 && lat <= 54;
}
/* 两段数字按「谁像经度」自动定序：先当成 (lng,lat)，不成立再反过来 */
function geoFromPair(a, b) {
  const x = Number(a), y = Number(b);
  if (!isFinite(x) || !isFinite(y)) return null;
  if (geoInChina(x, y)) return { lng: x, lat: y };
  if (geoInChina(y, x)) return { lng: y, lat: x };
  return null;
}
/* 从一段文本里认出坐标：支持 "113.26,23.13"、地图链接（position= / coord: / lat=&lng=） */
function parseGeoText(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const q = n => { const m = new RegExp('[?&#]' + n + '=(-?\\d+(?:\\.\\d+)?)').exec(s); return m ? m[1] : ''; };
  const qLat = q('lat'), qLng = q('lng');
  if (qLat && qLng) return geoFromPair(qLng, qLat);
  const nums = s.match(/-?\d{1,3}(?:\.\d+)?/g) || [];
  for (let i = 0; i + 1 < nums.length; i++) {
    const g = geoFromPair(nums[i], nums[i + 1]);
    if (g) return g;
  }
  return null;
}
function fmtGeo(g) {
  return g && geoInChina(Number(g.lng), Number(g.lat))
    ? Number(g.lng).toFixed(6) + ', ' + Number(g.lat).toFixed(6) : '';
}
/* 项目的坐标：老项目没有这个字段，一律当作「没选点」 */
function geoOfProject(p) {
  const g = p && p.geo;
  if (!g) return null;
  const lng = Number(g.lng), lat = Number(g.lat);
  return geoInChina(lng, lat) ? { lng: lng, lat: lat } : null;
}
/* 在地图里看这个点：走高德 URI（不需要 key，手机上会直接唤起 App） */
function geoViewUrl(g, title) {
  return 'https://uri.amap.com/marker?position=' + g.lng + ',' + g.lat +
    '&name=' + encodeURIComponent(title || '项目位置') + '&coordinate=gaode&callnative=0';
}
/* 网页版地图搜索：没有 key 时的兜底，直接把关键词丢给地图站 */
function geoSearchUrl(which, kw) {
  const q = encodeURIComponent(String(kw || '').trim() || '地图');
  return which === 'amap' ? 'https://www.amap.com/search?query=' + q
    : 'https://map.qq.com/?what=' + q;
}
function geoLineHtml(g) {
  if (!g) return '<span class="muted">未选点：可以粘贴经纬度，或只填文字地址</span>';
  return '<span class="geo-coord">' + esc(fmtGeo(g)) + '</span>' +
    '<a class="geo-link" href="' + esc(geoViewUrl(g)) + '" target="_blank" rel="noopener">在地图查看</a>' +
    '<button type="button" class="link-btn" data-action="geo-clear">清除坐标</button>';
}
/* 地址够不够具体：不看长短，只看有没有「XX市 + XX区/县」
 * 高德/腾讯经常给「捷进中路与丹桂园大街交叉口东140米」这种路口描述，一样算不完整 */
function addrLacksRegion(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (/省/.test(s)) return false;                  // 带省名，基本写全了
  return !(/市/.test(s) && /[区县旗]/.test(s));     // 至少到「市 + 区/县」才算够具体
}
/* 按坐标反查地址：优先高德（formattedAddress 本身就是省市区街道），腾讯兜底 */
function withTimeout(p, ms, msg) {
  return Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error(msg || '超时')), ms))]);
}
async function reverseGeocode(geo) {
  if (!geo) throw new Error('没有坐标');
  if (geoProvider() === 'amap') {
    const AMap = await loadAMapSdk();
    await loadAMapPlugins(AMap);
    if (!AMap.Geocoder) throw new Error('高德逆地理插件没就绪');
    return await new Promise((resolve, reject) => {
      const gc = new AMap.Geocoder();
      gc.getAddress([geo.lng, geo.lat], (status, res) => {
        const rg = res && res.regeocode;
        const addr = String((rg && (rg.formattedAddress || rg.address)) || '').trim();
        /* 前缀到街道/乡镇一级：只到区会显得不够精确（用户要的是「…南海区桂城街道灯湖东路6号」这种） */
        const comp = (rg && rg.addressComponent) || {};
        const prefix = joinAddr([comp.province, comp.city, comp.district, comp.township]);
        if (status === 'complete' && addr) resolve({ full: addr, prefix: prefix });
        else reject(new Error('高德没返回地址'));
      });
    });
  }
  const TMap = await loadTMapSdk();
  if (!TMap.service || !TMap.service.Geocoder) throw new Error('腾讯逆地理没就绪');
  const gc = new TMap.service.Geocoder();
  const res = await gc.getAddress({ location: new TMap.LatLng(geo.lat, geo.lng) });
  const r = res && (res.result || res);
  const addr = String((r && (r.address || (r.formatted_addresses && r.formatted_addresses.recommend))) || '').trim();
  if (!addr) throw new Error('腾讯没返回地址');
  const comp = (r && (r.address_component || r.addressComponent)) || {};
  return { full: addr, prefix: joinAddr([comp.province, comp.city, comp.district]) };
}
/* 逆地理给的整条地址里常挂着「-道路停车位」「出入口」这类点位描述，拿它当地址会很怪 */
const ADDR_NOISY = /停车|出入口|交叉口|附近|-/;
/* 原文本身已经是地址（带路名/门牌）还是地点名：地址就补前缀，地点名则「精确地址 + 名称」 */
const ADDR_HAS_STREET = /[路街巷弄号栋幢座层村]/;
/* 拼完整地址：能精确到门牌就用逆地理整条（不脏时），脏/拿不到就用省市区街道前缀；
 * 无论如何都保留用户选中的地点名，不拿「道路停车位」把它顶掉 */
function addrWithRegion(rev, text) {
  const t = String(text || '').trim();
  const full = String((rev && rev.full) || '').trim();
  const prefix = String((rev && rev.prefix) || '').trim();
  const dirty = !full || ADDR_NOISY.test(full);
  if (!t) return dirty ? (prefix || full) : full;
  if (ADDR_HAS_STREET.test(t)) return joinAddr([prefix || full, t]);   // 原文自带路名门牌：只补前缀
  return joinAddr([dirty ? prefix : full, t]);                          // 原文是地点名：精确地址 + 名称
}
/* 表单里的地址只要缺省市区，就按已有坐标反查一次补上（不碰坐标，用户改过地址就放弃）
 * quiet：不弹「正在补全」的提示，用于已经有 toast 的调用点 */
async function completeFormAddr(form, geo, opts) {
  const o = opts || {};
  if (!form || !geo) return '';
  /* 默认补主地址；附加地址可以传 input 进来，但它的坐标不属于项目，别写 dataset.geoAddr */
  const addrIn = o.input || form.querySelector('[name="address"]');
  const isMain = !!addrIn && addrIn.name === 'address';
  if (!addrIn || !addrLacksRegion(addrIn.value)) return '';
  if (!mapKey() && !amapKey()) return '';
  const start = addrIn.value;
  try {
    if (!o.quiet) toast('正在按坐标补全地址…');
    const rev = await withTimeout(reverseGeocode(geo), 8000, '地图服务没响应');
    const addr = addrWithRegion(rev, start);
    if (!addr || addrLacksRegion(addr)) return '';                       // 反查结果本身也不够具体就算了
    if (!document.body.contains(addrIn) || addrIn.value !== start) return '';  // 期间用户改过就不覆盖
    addrIn.value = addr;
    if (isMain) form.dataset.geoAddr = addr;                             // 只有主地址的坐标对应关系需要记
    if (!o.quiet) toast(o.doneMsg || ('已按坐标补全地址：' + addr + '，确认后点「保存项目」'));
    return addr;
  } catch (e) { return ''; }
}
/* 详情页「补全地址」：按已存的坐标反查一次，把省市区补进档案（用户点了才改，不静默动数据） */
let geoRevBusy = false;
async function fixProjectAddr(id) {
  const p = projectById(id);
  if (!p) return;
  const geo = geoOfProject(p);
  if (!geo) { toast('这个项目还没有坐标：先用「地图选点」在地图上点一个点', 'warn'); return; }
  if (!mapKey() && !amapKey()) {
    toast('要先在「数据管理 → 地图选点」里填一家地图 key，才能按坐标反查地址', 'warn'); return;
  }
  if (geoRevBusy) return;
  geoRevBusy = true;
  toast('正在按坐标反查地址…');
  try {
    const rev = await withTimeout(reverseGeocode(geo), 8000, '地图服务没响应（8 秒），稍后再试');
    const before0 = String((p.client && p.client.address) || '').trim();
    const addr = addrWithRegion(rev, before0);
    if (!addr || addrLacksRegion(addr)) throw new Error('反查结果没有更具体');
    p.client = p.client || {};
    p.client.address = addr;
    /* 多地址：主地址同步进列表第一条，说明不动 */
    if (Array.isArray(p.client.addresses) && p.client.addresses.length) p.client.addresses[0].text = addr;
    await save();
    render();
    toast('已补全项目地址：' + addr);
  } catch (e) {
    toast('补全失败（' + (e && e.message ? e.message : '未知原因') + '）：可以手动在项目地址框里搜索选点', 'warn');
  } finally { geoRevBusy = false; }
}
/* 打开编辑表单时同样兜一下：老项目地址只到街道、坐标还在 → 反查后填进地址框，用户确认再保存 */
async function autoFillProjectAddr(form, proj) {
  if (!form || !proj) return;
  await completeFormAddr(form, geoOfProject(proj));
}
/* 把选点结果写回项目表单（表单可能正被压在弹窗栈里，节点引用一直有效） */
function writeFormGeo(form, data) {
  if (!form) return;
  if (data && data.address !== undefined) {
    const a = form.querySelector('[name="address"]');
    if (a) a.value = data.address;
  }
  const lngIn = form.querySelector('[name="geoLng"]');
  const latIn = form.querySelector('[name="geoLat"]');
  const g = data && data.geo ? data.geo : null;
  if (lngIn) lngIn.value = g ? g.lng : '';
  if (latIn) latIn.value = g ? g.lat : '';
  const line = form.querySelector('[data-geo-line]');
  if (line) line.innerHTML = geoLineHtml(g);
  /* 记下「这个坐标对应哪段地址文字」：之后手改地址就自动作废坐标，避免两者对不上 */
  const addrNow = form.querySelector('[name="address"]');
  if (g) form.dataset.geoAddr = addrNow ? addrNow.value : '';
  else delete form.dataset.geoAddr;
}

/* ---- SDK 加载：腾讯 GL JS / 高德 JS API 2.0，都是填了 key 才加载 ---- */
let tmapLoading = null;
function loadTMapSdk() {
  if (window.TMap) return Promise.resolve(window.TMap);
  if (tmapLoading) return tmapLoading;
  const key = mapKey();
  tmapLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    /* key 是用户自己申请的，运行时从本机偏好读；代码里不留任何有效 key */
    s.src = 'https://map.qq.com/api/gljs?v=1.exp&libraries=service&key=' + encodeURIComponent(key);
    s.onload = () => (window.TMap ? resolve(window.TMap) : reject(new Error('地图 SDK 未就绪')));
    s.onerror = () => reject(new Error('地图脚本加载失败'));
    document.head.appendChild(s);
  }).catch(e => { tmapLoading = null; throw e; });
  return tmapLoading;
}
let amapLoading = null;
function loadAMapSdk() {
  if (window.AMap && window.AMap.Map) return Promise.resolve(window.AMap);
  if (amapLoading) return amapLoading;
  const key = amapKey();
  amapLoading = new Promise((resolve, reject) => {
    /* 官方推荐用 callback，避免 onload 有时早于 SDK 挂载 */
    window.__geoAmapReady = () => {
      if (window.AMap && window.AMap.Map) resolve(window.AMap);
      else reject(new Error('高德 SDK 未就绪'));
    };
    /* 新申请的 key 必须带安全密钥，否则地图直接报 INVALID_USER_SCODE */
    const sec = amapSecurity();
    if (sec) window._AMapSecurityConfig = { securityJsCode: sec };
    const s = document.createElement('script');
    s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key) + '&callback=__geoAmapReady';
    s.onerror = () => reject(new Error('高德地图脚本加载失败'));
    document.head.appendChild(s);
  }).catch(e => { amapLoading = null; throw e; });
  return amapLoading;
}
/* 搜索 / 逆地理是 separate plugin，得等它们加载完再建实例 */
function loadAMapPlugins(AMap) {
  return new Promise(resolve => {
    try {
      if (!AMap || typeof AMap.plugin !== 'function') return resolve();
      AMap.plugin(['AMap.PlaceSearch', 'AMap.Geocoder'], () => resolve());
    } catch (e) { resolve(); }
  });
}
/* 地图上下文：map / marker / search / geocoder 都是各 SDK 的原生对象，
   统一用 which 标记图商，读写都走下方 geoMapMove / geoMapSearch 两个入口 */
let geoMapCtx = null;   // { which, map, marker, search, geocoder }
function geoPickState() {
  const coord = document.querySelector('[data-geo-coord]');
  const addr = document.querySelector('[data-geo-addr]');
  return { coord: coord, addr: addr, geo: coord ? parseGeoText(coord.value) : null };
}
function geoRefreshCheck(msg) {
  const el = document.querySelector('[data-geo-check]');
  if (!el) return;
  if (msg) { el.textContent = msg; el.className = 'geo-check is-warn'; return; }
  const st = geoPickState();
  if (st.coord && String(st.coord.value).trim() && !st.geo) {
    el.textContent = '这段里没认出国内坐标：需要「经度, 纬度」，例如 113.264385, 23.129112';
    el.className = 'geo-check is-warn';
    return;
  }
  if (st.geo) {
    el.textContent = '已选点：' + fmtGeo(st.geo) + '（GCJ-02）';
    el.className = 'geo-check is-ok';
    return;
  }
  el.textContent = '还没选点：只填地址也能保存，选点后会多带一组经纬度';
  el.className = 'geo-check';
}
/* 把地图上的标记和视野挪到这个点（两家 SDK 的写法不同，统一在这里） */
function geoMapMove(g) {
  const ctx = geoMapCtx;
  if (!ctx || !ctx.map) return;
  try {
    if (ctx.which === 'amap') {
      if (ctx.marker) {
        if (typeof ctx.marker.show === 'function') ctx.marker.show();
        ctx.marker.setPosition([g.lng, g.lat]);
      }
      ctx.map.setCenter([g.lng, g.lat]);
    } else if (ctx.marker) {
      ctx.marker.setGeometries([{ id: 'pick', styleId: 'default', position: new window.TMap.LatLng(g.lat, g.lng) }]);
      ctx.map.setCenter(new window.TMap.LatLng(g.lat, g.lng));
    }
  } catch (e) { /* 地图没起来就算了，坐标框已经填好 */ }
}
/* 选一个点：地图标记、坐标框、地址框（可选）一起更新 */
function geoSetPick(lat, lng, addrText) {
  const st = geoPickState();
  const g = { lng: Number(lng), lat: Number(lat) };
  if (!geoInChina(g.lng, g.lat)) return;
  if (st.coord) st.coord.value = fmtGeo(g);
  if (addrText && st.addr) st.addr.value = addrText;
  geoRefreshCheck();
  geoMapMove(g);
}
function geoRenderResults(list) {
  const box = document.querySelector('[data-geo-results]');
  if (!box) return;
  if (!list || !list.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.innerHTML = list.slice(0, 10).map(x => {
    const loc = x.location || {};
    const addrText = x.full || x.address || x.title || '';
    const sub = addrText && addrText !== String(x.title || '').trim() ? addrText : '';
    return '<button type="button" class="geo-res" data-action="geo-res-pick"' +
      ' data-lat="' + esc(loc.lat) + '" data-lng="' + esc(loc.lng) + '"' +
      ' data-addr="' + esc(addrText) + '">' +
      '<b>' + esc(x.title || '未命名地点') + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</button>';
  }).join('');
  box.hidden = false;
}
/* 内联 SVG 图钉：不引用任何外部图片（地图站点会拦 / 也没必要） */
const GEO_PIN_URI = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34" viewBox="0 0 24 34">' +
  '<path d="M12 33s11-12.4 11-21A11 11 0 1 0 1 12c0 8.6 11 21 11 21z" fill="#e05252"/>' +
  '<circle cx="12" cy="12" r="4.2" fill="#fff"/></svg>');

async function geoMountTencent(center, tip) {
  const TMap = await loadTMapSdk();
  const box = document.getElementById('geoMap');
  if (!box) return;
  const c = center || { lng: 113.264385, lat: 23.129112 };
  const map = new TMap.Map(box, {
    center: new TMap.LatLng(c.lat, c.lng), zoom: center ? 16 : 12, viewMode: '2D'
  });
  const marker = new TMap.MultiMarker({
    map: map, styles: { default: new TMap.MarkerStyle({ width: 24, height: 34, anchor: { x: 12, y: 34 }, src: GEO_PIN_URI }) },
    geometries: []
  });
  let geocoder = null, search = null;
  try { geocoder = new TMap.service.Geocoder(); } catch (e) { geocoder = null; }
  try { search = new TMap.service.Search({ pageSize: 10 }); } catch (e) { search = null; }
  geoMapCtx = { which: 'tencent', map: map, marker: marker, geocoder: geocoder, search: search };
  if (center) geoSetPick(center.lat, center.lng, '');
  map.on('click', ev => {
    const ll = ev && ev.latLng;
    if (!ll) return;
    geoSetPick(ll.lat, ll.lng, '');
    if (!geocoder) return;
    try {
      geocoder.getAddress({ location: ll }).then(res => {
        const r = res && (res.result || res);
        if (r && r.address) {
          const st = geoPickState();
          if (st.addr) st.addr.value = r.address;
        }
      }).catch(() => {});
    } catch (e) { /* 逆地理失败不影响选点 */ }
  });
  if (tip) tip.textContent = '腾讯地图已就绪：搜索框回车定位，或直接在地图上点一下选点';
}

async function geoMountAmap(center, tip) {
  const AMap = await loadAMapSdk();
  await loadAMapPlugins(AMap);
  const box = document.getElementById('geoMap');
  if (!box) return;
  const c = center || { lng: 113.264385, lat: 23.129112 };
  const map = new AMap.Map(box, { zoom: center ? 16 : 12, viewMode: '2D', center: [c.lng, c.lat] });
  /* 高德默认标记是它自己 CDN 上的图，直接用即可；先藏起来，等选了点再 show */
  let marker = null;
  try {
    marker = new AMap.Marker({ position: [c.lng, c.lat], anchor: 'bottom-center', map: map, visible: !!center });
  } catch (e) { marker = null; }
  let geocoder = null, search = null;
  try { geocoder = new AMap.Geocoder({ city: '全国' }); } catch (e) { geocoder = null; }
  try { search = new AMap.PlaceSearch({ pageSize: 10 }); } catch (e) { search = null; }
  geoMapCtx = { which: 'amap', map: map, marker: marker, geocoder: geocoder, search: search };
  if (center) geoSetPick(center.lat, center.lng, '');
  map.on('click', ev => {
    const ll = ev && (ev.lnglat || ev.latLng);
    if (!ll) return;
    const lng = typeof ll.getLng === 'function' ? ll.getLng() : (ll.lng !== undefined ? ll.lng : ll[0]);
    const lat = typeof ll.getLat === 'function' ? ll.getLat() : (ll.lat !== undefined ? ll.lat : ll[1]);
    geoSetPick(lat, lng, '');
    if (!geocoder) return;
    try {
      geocoder.getAddress([lng, lat], (status, res) => {
        const rg = res && res.regeocode;
        const addr = rg && (rg.formattedAddress ||
          String(rg.addressComponent && rg.addressComponent.township || '') + '');
        if (status === 'complete' && addr) {
          const st = geoPickState();
          if (st.addr) st.addr.value = addr;
        }
      });
    } catch (e) { /* 逆地理失败不影响选点 */ }
  });
  if (tip) tip.textContent = '高德地图已就绪：搜索框回车定位，或直接在地图上点一下选点';
}

async function geoMountMap(center) {
  const tip = document.querySelector('[data-geo-mapstate]');
  const which = geoProvider();
  try {
    if (which === 'amap') await geoMountAmap(center, tip);
    else await geoMountTencent(center, tip);
  } catch (e) {
    const msg = e && e.message ? e.message : '未知原因';
    const hint = which === 'amap'
      ? '检查 key 是否为「Web端(JS API)」类型，以及安全密钥是否填了（新 key 必填）'
      : '检查 key 是否为「JavaScript API GL」类型，以及 Referer 白名单是否包含当前地址';
    if (tip) tip.textContent = mapNameOf(which) + '没加载起来（' + msg + '）：' + hint + '。也可以继续手填坐标。';
  }
}
/* 搜索：把各家的结果统一成 {title, address, location:{lat,lng}} 再交给同一个候选列表 */
function geoMapSearch(kw) {
  const ctx = geoMapCtx;
  if (!ctx || !ctx.search) return;
  const q = String(kw || '').trim();
  if (!q) return;
  if (ctx.which === 'amap') {
    try {
      ctx.search.search(q, (status, res) => {
        const pois = (status === 'complete' && res && res.poiList && res.poiList.pois) || [];
        const list = pois.map(poiMapOf);
        geoRenderResults(list);
        const first = list[0];
        if (first && first.location.lat && first.location.lng) {
          geoSetPick(first.location.lat, first.location.lng, first.full || first.address || first.title || '');
          try { ctx.map.setZoom(16); } catch (e) { /* 忽略 */ }
        }
      });
    } catch (e) { geoRenderResults([]); }
    return;
  }
  try {
    ctx.search.search({ keyword: q }).then(res => {
      const list = (res && (res.data || (res.result && res.result.data))) || [];
      geoRenderResults(list);
      const first = list[0];
      const loc = first && first.location;
      if (loc && loc.lat && loc.lng) {
        geoSetPick(loc.lat, loc.lng, first.full || first.address || first.title || '');
        ctx.map.setZoom(16);
      }
    }).catch(() => { geoRenderResults([]); });
  } catch (e) { geoRenderResults([]); }
}
/* 老名字保留：外部脚本 / 旧测试可能还在调 */
function geoTMapSearch(kw) { geoMapSearch(kw); }

/* ============ 地址输入框的「边打边搜」（高德 PlaceSearch） ============
 * 只在配了高德 key 时生效：输入两个字以上自动联想，↑↓ 选、回车填，
 * 选中候选就把地址文本 + 经纬度一起写进表单。没 key 时完全不影响手填。 */
let addrSug = { timer: 0, seq: 0, items: [], idx: -1, input: null };
function addrSugCell(input) { return input && input.closest ? input.closest('.addr-cell') : null; }
function addrSugBoxEl(input) {
  const cell = addrSugCell(input);
  return cell ? cell.querySelector('[data-addr-sug]') : null;
}
function addrSugClose(input) {
  const box = addrSugBoxEl(input || addrSug.input);
  if (box) { box.hidden = true; box.innerHTML = ''; }
  addrSug.items = []; addrSug.idx = -1;
}
/* 表单里地址框常常贴着弹窗底部，向下放不下就翻到上面去；高度也跟着可用空间收 */
function addrSugPlace(input) {
  const box = addrSugBoxEl(input);
  const cell = addrSugCell(input);
  if (!box || !cell) return;
  const scroller = input.closest('.modal');
  const cr = cell.getBoundingClientRect();
  const top = scroller ? scroller.getBoundingClientRect().top : 0;
  const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
  const below = bottom - cr.bottom - 10;
  const above = cr.top - top - 10;
  const up = below < 210 && above > below;
  box.classList.toggle('is-up', up);
  box.style.maxHeight = Math.max(132, Math.min(272, up ? above : below)) + 'px';
}
function addrSugRender(input, list) {
  const box = addrSugBoxEl(input);
  if (!box) return;
  addrSug.input = input;
  if (!list.length) {
    box.innerHTML = '<div class="addr-sug-empty">没搜到匹配的地点：可以继续手填，或用右边「地图选点」在地图上点</div>';
    box.hidden = false; addrSug.items = []; addrSug.idx = -1;
    addrSugPlace(input);
    return;
  }
  addrSug.items = list.slice(0, 8);
  addrSug.idx = -1;
  box.innerHTML = addrSug.items.map((x, i) => {
    const title = String(x.title || '').trim();
    /* 第二行给信息量最大的那一档：街道描述和完整地址谁长用谁（都不等于地点名） */
    const pick = [String(x.address || '').trim(), String(x.full || '').trim()]
      .filter(t => t && t !== title)
      .sort((a, b) => b.length - a.length)[0] || '';
    return '<button type="button" class="addr-sug-row" data-action="addr-sug-pick" data-i="' + i + '">' +
      '<b>' + esc(x.title || '未命名地点') + '</b>' + (pick ? '<span>' + esc(pick) + '</span>' : '') +
    '</button>';
  }).join('') +
    '<div class="addr-sug-foot">高德搜索 · ↑↓ 选择，回车填入完整地址，选中会一起带上经纬度</div>';
  box.hidden = false;
  addrSugPlace(input);
}
function addrSugLoading(input) {
  const box = addrSugBoxEl(input);
  if (!box) return;
  addrSug.input = input;
  box.innerHTML = '<div class="addr-sug-empty">正在搜「' + esc(String(input.value || '').trim()) + '」…</div>';
  box.hidden = false;
  addrSugPlace(input);
}
async function addrSugSearch(input, kw) {
  const seq = ++addrSug.seq;
  addrSugLoading(input);
  try {
    const AMap = await loadAMapSdk();
    await loadAMapPlugins(AMap);
    if (seq !== addrSug.seq || !document.body.contains(input)) return;
    if (String(input.value || '').trim() !== kw) return;
    if (!AMap.PlaceSearch) throw new Error('高德搜索插件没就绪');
    const svc = new AMap.PlaceSearch({ pageSize: 8 });
    svc.search(kw, (status, res) => {
      if (seq !== addrSug.seq || !document.body.contains(input)) return;
      const pois = (status === 'complete' && res && res.poiList && res.poiList.pois) || [];
      addrSugRender(input, pois.map(poiMapOf));
    });
  } catch (e) {
    if (seq !== addrSug.seq) return;
    const box = addrSugBoxEl(input);
    if (box) {
      box.innerHTML = '<div class="addr-sug-empty is-warn">地址联想没连上高德（' +
        esc(e && e.message ? e.message : '未知原因') + '）：检查 key 类型是否 Web端(JS API)、安全密钥是否填了。也可以继续手填。</div>';
      box.hidden = false;
    }
  }
}
/* 地址分段拼接：省 + 市 + 区 + 街道，重复的段自动去掉（末尾与开头重叠的也只留一份）
 * 高德 POI 的 address 常常只是街道（「临江大道1号」），拼上省市才是能看懂的完整地址 */
function joinAddr(parts) {
  let out = '';
  (parts || []).forEach(raw => {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return;
    if (!out) { out = s; return; }
    if (out.indexOf(s) >= 0) return;              // 这一段已经在里面了
    if (s.indexOf(out) === 0) { out = s; return; } // 新段更全（自带省市），直接用新的
    let cut = 0;
    for (let k = Math.min(out.length, s.length); k > 1; k--) {
      if (out.slice(-k) === s.slice(0, k)) { cut = k; break; }
    }
    out += s.slice(cut);
  });
  return out;
}
/* 高德 POI → 统一结构，联想与地图搜索共用 */
function poiMapOf(p) {
  const street = String(Array.isArray(p.address) ? p.address.join('') : (p.address == null ? '' : p.address)).trim();
  const region = joinAddr([p.pname, p.cityname, p.adname]);
  /* 有省市：用「省市区 + 街道」；只有街道而地图没给省市：以地点名为准，
   * 否则会填成「捷进中路与丹桂园大街交叉口东140米」这种找不到名字的描述 */
  const base = region ? (street || p.name || '') : (p.name || street || '');
  const full = region ? joinAddr([region, base]) : base;
  return {
    title: p.name || '',
    address: street,
    full: full || street,
    location: { lng: p.location && p.location.lng, lat: p.location && p.location.lat }
  };
}
function addrSugPick(i) {
  const item = addrSug.items[i];
  const input = addrSug.input;
  if (!item || !input) return false;
  const form = input.closest('form');
  /* 附加地址也能搜地点，但坐标只有一个：只回填文字，别把主地址的定位顶掉 */
  const isMain = input.name === 'address';
  const text = (item.full || item.address || item.title || '').trim();
  if (text) input.value = text;
  const g = item.location;
  const ok = !!(g && geoInChina(Number(g.lng), Number(g.lat)));
  let geo = null;
  if (isMain && form && ok) {
    geo = { lng: Number(g.lng), lat: Number(g.lat) };
    writeFormGeo(form, { geo: geo });
    form.dataset.geoAddr = input.value;
  }
  addrSugClose(input);
  if (isMain) toast(ok ? '已填入地址并选点：' + fmtGeo(geo) : '已填入地址');
  else {
    toast(ok ? '已填入地址（项目坐标仍取主地址）' : '已填入地址');
    /* 附加地址也要完整：POI 没带省市时用它自己的坐标反查补全，不动项目坐标 */
    if (ok && addrLacksRegion(input.value)) {
      completeFormAddr(form, { lng: Number(g.lng), lat: Number(g.lat) }, { quiet: true, input: input })
        .then(full => { if (full) toast('附加地址已按坐标补全为：' + full); });
    }
  }
  /* 高德 POI 一般自带省市；万一来源只给了路口/门牌描述，按选中的坐标再补一次 */
  if (form && geo) completeFormAddr(form, geo, { quiet: true });
  return true;
}
function addrSugMove(step) {
  const input = addrSug.input;
  const box = addrSugBoxEl(input);
  if (!box || box.hidden || !addrSug.items.length) return;
  const n = addrSug.items.length;
  addrSug.idx = (addrSug.idx + step + n) % n;
  Array.from(box.querySelectorAll('.addr-sug-row')).forEach((r, i) => r.classList.toggle('is-on', i === addrSug.idx));
  const on = box.querySelector('.addr-sug-row.is-on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
}
/* 输入框打字：改过文字就作废之前选的点（坐标和地址必须对得上） */
function onAddrTyping(input) {
  const form = input.closest('form');
  /* 只有主地址承载项目坐标：附加地址改字不能把主地址的定位作废 */
  const isMain = input.name === 'address';
  if (isMain && form) {
    const picked = form.dataset.geoAddr;
    /* 在已选地址后面补「3 楼」「B 座」这类细化，点还有效；改成别的地址才作废坐标 */
    if (picked !== undefined && input.value !== picked &&
        !input.value.startsWith(picked) && !picked.startsWith(input.value)) {
      delete form.dataset.geoAddr;
      writeFormGeo(form, { geo: null });
    }
  }
  addrSug.input = input;
  clearTimeout(addrSug.timer);
  const kw = String(input.value || '').trim();
  if (kw.length < 2 || !amapKey()) { addrSugClose(input); return; }
  addrSug.timer = setTimeout(() => addrSugSearch(input, kw), 260);
}
/* 地图选点弹窗：没有 key 也能用 —— 跳网页版地图搜索 + 手动粘坐标 */
let geoPickTarget = null;
let geoPickRow = null;              // 从哪一行地址点进来的：附加行只回填文字，不动项目坐标
function openGeoPickerModal(form, row) {
  geoPickTarget = form || null;
  geoPickRow = row || null;
  geoMapCtx = null;                 // 上一张地图的引用作废，别指到已经不在文档里的节点
  const addrIn = row ? row.querySelector('[data-addr-input]') : (form && form.querySelector('[name="address"]'));
  const isMain = !addrIn || addrIn.name === 'address';
  const lngIn = form && form.querySelector('[name="geoLng"]');
  const latIn = form && form.querySelector('[name="geoLat"]');
  const curAddr = addrIn ? addrIn.value : '';
  const curGeo = lngIn && latIn && lngIn.value && latIn.value ? geoFromPair(Number(lngIn.value), Number(latIn.value)) : null;
  const company = (form && form.querySelector('[name="company"]') || {}).value || '';
  const kw = String(curAddr || '').trim() || String(company || '').trim();
  const which = geoProvider();
  const ready = !!mapKeyOf(which);
  const canSwitch = !!mapKey() && !!amapKey();   // 两家都配了才能切
  const html = modalHead('地图选点',
      '在国内地图上搜索地址、选一个点，回填「' + (isMain ? '项目地址与经纬度' : '这处地址，项目坐标仍取主地址') + '」（GCJ-02，腾讯 / 高德口径）') +
    '<div class="modal-body">' +
      '<div class="geo-search-row">' +
        '<input class="project-search geo-kw" data-geo-kw type="search" autocomplete="off" spellcheck="false"' +
          ' placeholder="搜索地址 / 楼宇 / 客户名称" value="' + esc(kw) + '">' +
        '<button type="button" class="btn btn-sm" data-action="geo-open" data-which="tencent"' +
          ' title="在新窗口打开腾讯地图网页版搜索这个词">' + icon('map') + '腾讯地图</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="geo-open" data-which="amap"' +
          ' title="在新窗口打开高德地图网页版搜索这个词">高德地图</button>' +
      '</div>' +
      (ready
        ? '<div class="geo-map-wrap">' +
            (canSwitch
              ? '<div class="geo-prov-row">' +
                  ['tencent', 'amap'].map(w => '<button type="button" class="geo-prov' + (w === which ? ' is-on' : '') + '"' +
                    ' data-action="geo-prov" data-which="' + w + '" title="切换内嵌地图与搜索结果来源">' +
                    mapNameOf(w) + '</button>').join('') +
                  '<span class="geo-prov-tip">两家都配了 key，可随时切</span>' +
                '</div>'
              : '') +
            '<div id="geoMap" class="geo-map"></div>' +
            '<div class="geo-map-tip" data-geo-mapstate>' + mapNameOf(which) + '加载中…</div></div>' +
          '<div class="geo-results" data-geo-results hidden></div>'
        : '<div class="geo-help">' +
            '<b>还没配地图 key（腾讯 / 高德任选一家），这里不能内嵌地图 —— 但仍然可以选点：</b>' +
            '<span>① 点上面「腾讯地图 / 高德地图」在新窗口搜这个地址；② 在地图里长按点位看坐标并复制；③ 粘到下面的「坐标」里。</span>' +
            '<span class="muted">想要页内搜索 + 点图选点：到「数据管理 → 地图选点」给腾讯或高德填一枚自己申请的 key（都免费，几十秒）。</span>' +
          '</div>') +
      '<div class="geo-fields">' +
        '<label class="geo-field"><span>地址</span><input data-geo-addr value="' + esc(curAddr) + '"' +
          ' placeholder="省市区、街道、楼层 / 客户地址"></label>' +
        '<label class="geo-field"><span>坐标</span><input data-geo-coord value="' + (curGeo ? fmtGeo(curGeo) : '') + '"' +
          ' placeholder="113.264385, 23.129112，也可直接粘贴地图链接"></label>' +
      '</div>' +
      '<div class="geo-check" data-geo-check>' + (curGeo ? '已选点：' + esc(fmtGeo(curGeo)) : '还没选点：只填地址也能保存') + '</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      /* 附加地址不承载项目坐标，别给它一个「清除坐标」去误清主地址的定位 */
      (isMain ? '<button type="button" class="btn btn-ghost" data-action="geo-clear-pick">清除坐标</button>' : '') +
      '<button type="button" class="btn btn-primary" data-action="geo-apply">用这个点</button>');
  openModalAbove(html, true);
  const kwIn = document.querySelector('[data-geo-kw]');
  const coordIn = document.querySelector('[data-geo-coord]');
  if (kwIn) {
    kwIn.focus();
    kwIn.select();
    kwIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); geoMapSearch(kwIn.value); } });
  }
  if (coordIn) coordIn.addEventListener('input', () => geoRefreshCheck());
  if (ready) geoMountMap(curGeo);
}
function projPickedText(p) {
  if (!p) {
    return '还没选项目：上面输入名称 / 编号 / 客户名即筛，列表按最近有活动排序，点一条就选中';
  }
  return '<span class="proj-picked-tx">已选 <b>' + esc(p.name) + '</b>' + (p.code ? ' · ' + esc(p.code) : '') +
    (p.client && p.client.company ? ' · ' + esc(p.client.company) : '') + '</span>' +
    '<button type="button" class="btn btn-sm btn-ghost proj-peek" data-action="proj-peek" data-project="' + esc(p.id) + '"' +
      ' title="看一眼这个项目的档案，不用离开当前表单">' + icon('folder') + '查看档案</button>';
}
/* 候选列表顺序：当前已选置顶，其余按「最近有活动」倒序（和项目档案同一套口径）。
   项目一多（几十上百条）时，打开就能看到手上正在推的那几个，不用每次翻列表。
   没有任何活动记录的老项目排最后，按名称排，顺序稳定。 */
function projectPickerOrder(sel) {
  const base = sortProjectsByActivity(DATA.projects);
  const cur = sel ? projectById(sel) : null;
  return cur ? [cur].concat(base.filter(x => x.id !== cur.id)) : base;
}
/* 「未分类项目」：项目信息还没拿到（客户没立项、编号还没给）时先记下来，
   等拿到了再点编辑补挂。选择器用一个哨兵值占位，数据里 projectId 仍是空字符串，
   这样它还是「项目工作」，照样进复核 / 结算，只是暂时不在某个项目名下。 */
const PROJECT_NONE = '__none__';
function projUnassignedPickedText() {
  return '<span class="proj-picked-tx is-none">未分类项目 <em>项目信息还没拿到，先按这样存；拿到后点编辑补挂</em></span>';
}
/* 单选：搜索框 always 可见，点开就是候选列表（按最近有活动排序）
   opts.unassigned —— 进来时就已经是未分类（编辑一条还没挂项目的安排）；
   opts.allowNone === false 时不提供「未分类项目」出口（留给必须挂项目的场景）。 */
function projectPicker(sel, opts) {
  opts = opts || {};
  const p = projectById(sel);
  const unassigned = !!opts.unassigned && !p;
  const act = projectActivityMap();
  const list = projectPickerOrder(sel);
  const noneOpt = opts.allowNone === false ? '' :
    '<div class="combo-opt combo-opt-none" role="option" data-proj-pick="' + PROJECT_NONE + '"' +
      ' data-search="未分类项目 未分类 无项目 未关联 待补 还没立项" ' +
      'title="项目信息还没拿到时先选这个，拿到后点这条安排补挂项目">' +
      '<i class="dot" style="background:#b9c2d0"></i>' +
      '<span class="grow">未分类项目<small>项目信息还没拿到 · 先记下来，之后再补挂</small></span>' +
    '</div>';
  return '<div class="combo-pick' + (unassigned ? ' is-unassigned' : '') + '" data-proj-picker' +
      (unassigned ? ' data-unassigned="1"' : '') + '>' +
    '<input type="hidden" name="projectId" value="' + esc(p ? p.id : '') + '" data-proj-value>' +
    '<div class="combo-anchor"><div class="combo-field">' + icon('search') +
      '<input type="search" class="combo-input" data-proj-search data-no-draft autocomplete="off" spellcheck="false" ' +
        'placeholder="搜索项目名称 / 编号 / 项目经理 / 客户名称，可打拼音" value="' +
        esc(p ? p.name : (unassigned ? '未分类项目' : '')) + '">' +
      '<i class="combo-caret"></i>' +
    '</div>' +
    '<div class="combo-menu" data-proj-menu hidden>' +
      noneOpt +
      list.map(x => {
        const at = act.get(x.id) || 0;
        return '<div class="combo-opt" role="option" data-proj-pick="' + esc(x.id) + '" data-search="' + esc(projSearchText(x)) + '"' +
          ' data-act="' + at + '" title="' + esc(x.name + '（最近活动：' + (at ? fmtAgo(at) : '暂无记录') + '）') + '">' +
          '<i class="dot" style="background:' + esc(x.color) + '"></i>' +
          '<span class="grow">' + esc(x.name) + '<small>' +
            esc([x.code, (x.client && x.client.company) || ''].filter(Boolean).join(' · ') || '未填编号 / 客户') +
          '</small></span>' +
          '<span class="proj-act">' + esc(at ? fmtAgo(at) : '暂无活动') + '</span>' +
        '</div>';
      }).join('') +
      '<div class="combo-empty" data-proj-empty hidden>没有匹配的项目档案</div>' +
      '<div class="mpick-hint">按最近有活动排序；没有活动记录的老项目排在后面</div>' +
    '</div></div>' +
    '<div class="combo-picked" data-proj-picked>' + (unassigned ? projUnassignedPickedText() : projPickedText(p)) + '</div>' +
  '</div>';
}
function projMenuOf(box) { return box ? box.querySelector('[data-proj-menu]') : null; }
/* 菜单默认向下展开；下面放不下就翻到上面，避免被弹窗底边切掉 */
function placeComboMenu(box, menu) {
  if (!box || !menu) return;
  const field = box.querySelector('.combo-field');
  if (!field) return;
  const r = field.getBoundingClientRect();
  const need = Math.min(248, menu.scrollHeight || 248);
  const below = window.innerHeight - r.bottom - 14;
  const above = r.top - 14;
  menu.classList.toggle('is-up', below < need && above > below);
}
function openProjMenu(box, open) {
  const menu = projMenuOf(box);
  if (!menu) return;
  menu.hidden = !open;
  if (open) {
    const inp = box.querySelector('[data-proj-search]');
    filterProjectPicker(inp, false);
    placeComboMenu(box, menu);
  }
}
/* 输入即筛：不重绘、不动输入法状态，只切 display */
function filterProjectPicker(input, open) {
  const box = input && input.closest('[data-proj-picker]');
  const menu = projMenuOf(box);
  if (!menu) return;
  if (open !== false) menu.hidden = false;
  const key = String(input.value || '').trim().toLowerCase();
  const cur = box.querySelector('[data-proj-value]').value;
  /* 「未分类项目」是个占位项，不是某个项目 id：用 data-unassigned 标出当前是否选的是它 */
  const un = box.dataset.unassigned === '1' && !cur;
  let hit = 0;
  menu.querySelectorAll('[data-proj-pick]').forEach(opt => {
    const on = !key || (opt.dataset.search || '').indexOf(key) >= 0;
    opt.hidden = !on;
    if (on) hit++;
    opt.classList.toggle('is-on', opt.dataset.projPick === PROJECT_NONE ? un : opt.dataset.projPick === cur);
  });
  const empty = menu.querySelector('[data-proj-empty]');
  if (empty) empty.hidden = hit > 0;
}
/* 顶部选了哪个项目，同一张表单里 Markdown 编辑器的「截图存到项目」就跟着切到哪个：
   截图按项目分文件夹落盘，跟着这条记录的项目走才不会塞进别的目录。
   联动是单向的（上改下），用户在下面手动换项目后仍以他的选择为准，直到再次改上面。 */
function syncMdProject(box, id) {
  const scope = (box && box.closest && box.closest('form')) || document;
  scope.querySelectorAll('[data-md-proj]').forEach(sel => {
    if (Array.prototype.some.call(sel.options, o => o.value === id)) sel.value = id;
  });
  /* 本地（file://）模式没有上面的下拉，Markdown 编辑器走 textarea 上的 data-md-project，
     一起同步过来，截图才会存到这条安排所属项目的文件夹 */
  scope.querySelectorAll('textarea[data-md][data-md-project]').forEach(ta => {
    ta.dataset.mdProject = id || '';
  });
}
function pickProject(box, id) {
  if (!box) return;
  /* 未分类项目：把隐藏值清空、标记打上，界面显示「未分类项目」而不是空白——
     空白会让人以为没选，下次打开又去点一个项目 */
  if (id === PROJECT_NONE) {
    box.querySelector('[data-proj-value]').value = '';
    box.querySelector('[data-proj-search]').value = '未分类项目';
    box.dataset.unassigned = '1';
    box.classList.add('is-unassigned');
    const pickedNone = box.querySelector('[data-proj-picked]');
    if (pickedNone) pickedNone.innerHTML = projUnassignedPickedText();
    syncMdProject(box, '');
    if (typeof refreshPlanGuideTip === 'function') refreshPlanGuideTip(box, '');
    filterProjectPicker(box.querySelector('[data-proj-search]'), false);
    openProjMenu(box, false);
    return;
  }
  const p = projectById(id);
  if (!box || !p) return;
  box.querySelector('[data-proj-value]').value = p.id;
  box.querySelector('[data-proj-search]').value = p.name;
  delete box.dataset.unassigned;
  box.classList.remove('is-unassigned');
  const picked = box.querySelector('[data-proj-picked]');
  if (picked) picked.innerHTML = projPickedText(p);
  syncMdProject(box, p.id);
  /* 排期表单：换了项目，开工须知提醒跟着换（其他表单没有这个容器，函数会自己跳过） */
  if (typeof refreshPlanGuideTip === 'function') refreshPlanGuideTip(box, p.id);
  filterProjectPicker(box.querySelector('[data-proj-search]'), false);
  openProjMenu(box, false);
}
function closeProjMenu(box, restore) {
  const inp = box.querySelector('[data-proj-search]');
  const cur = projectById(box.querySelector('[data-proj-value]').value);
  if (restore !== false && inp) inp.value = cur ? cur.name : (box.dataset.unassigned === '1' ? '未分类项目' : '');
  openProjMenu(box, false);
}
function optionList(map, sel) {
  return Object.keys(map).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + map[k].label + '</option>').join('');
}
function tagOf(map, key) { const m = map[key] || map[Object.keys(map)[0]]; return '<span class="tag ' + m.cls + '">' + m.label + '</span>'; }

/* ============ 行程地理：地名换坐标，供「行程地图」把所有段画在同一张图上 ============
 * 用的是「数据管理 → 地图选点」里已经配好的高德 key（Web端 JS API + 安全密钥），
 * 不额外要一枚 key，也不把地名发到别的服务。
 * 没配 key、地名太糊、网络不通时不许装死：一律退化成「在高德地图里打开这一段」的链接。 */
const TRIP_GEO_STORAGE = 'pwb_trip_geo_v1';
const TRIP_GEO_MAX = 240;         /* 地名 → 坐标的缓存条数上限，只为一台设备少查几次 */

function tripGeoCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(TRIP_GEO_STORAGE) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) { return {}; }
}
function tripGeoCacheGet(key) {
  if (!key) return null;
  const hit = tripGeoCache()[key];
  const lng = Number(hit && hit.lng), lat = Number(hit && hit.lat);
  return geoInChina(lng, lat) ? { lng: lng, lat: lat } : null;
}
function tripGeoCachePut(key, g) {
  const lng = Number(g && g.lng), lat = Number(g && g.lat);
  if (!key || !geoInChina(lng, lat)) return;
  try {
    const all = tripGeoCache();
    all[key] = { lng: lng, lat: lat, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > TRIP_GEO_MAX) {
      keys.sort((a, b) => (Number(all[a].at) || 0) - (Number(all[b].at) || 0))
        .slice(0, keys.length - TRIP_GEO_MAX).forEach(k => { delete all[k]; });
    }
    localStorage.setItem(TRIP_GEO_STORAGE, JSON.stringify(all));
  } catch (e) { /* 存不下就算了，下次再查 */ }
}
/* 缓存键带城市：「东站」「南站」这种名字，不同城市各有一个 */
function tripGeoKeyOf(place, city) {
  return String(city || '').trim() + '|' + String(place || '').trim().toLowerCase();
}
/* 两点直线距离（km）：不查路网，飞机火车地铁都能用，所以口径老实叫「直线」 */
function tripDistanceKm(a, b) {
  if (!a || !b) return 0;
  const rad = d => Number(d) * Math.PI / 180;
  const dLat = rad(b.lat) - rad(a.lat);
  const dLng = rad(b.lng) - rad(a.lng);
  const h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/* 地理编码之间留间隔：高德 personal key 默认 3 QPS，一口气发五六条会有一部分直接报错 */
let tripGeoAt = 0;
async function tripGeoWait() {
  const wait = tripGeoAt + 340 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  tripGeoAt = Date.now();
}
/* 「新市|岭南新世界」这种「片区|地点」写法：竖线后面那段更具体。
   整串一起查，高德会先命中「新市」这个外省的乡 / 村，整段路就飞到几千里外去了。
   注意：行程单入库时 cleanPlace() 会把 | 统一换成「·」，所以两种分隔符都要认，
   否则带片区前缀的整串（「海八东路 · 佛山南海金融城瑾程酒店」）在高德基本查不到。 */
const TRIP_PLACE_SEP = /[|｜·•・]/g;
function tripGeoQueryOf(place) {
  const raw = String(place || '').trim();
  const parts = raw.split(TRIP_PLACE_SEP).map(s => s.trim()).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1] : raw;
  const whole = raw.replace(TRIP_PLACE_SEP, ' ').replace(/\s+/g, ' ').trim();
  const q = last.replace(/\s+/g, ' ').trim();
  /* 括号里常是「利口福旁 / 5号门」这类备注，先查全称，再退到去备注的名字 */
  const short = q.replace(/[（(][^）)]*[）)]/g, '').trim();
  /* 「岭南新世界-5号门」「广发金融中心-东门」这种门牌后缀，完整名地理编码常查不到，
     再退到核心楼盘名（同库其他行程往往已经定位过同一个地方） */
  const core = short.replace(/[-—–－]\s*(?:\d+\s*)?(?:号门|东门|西门|南门|北门|入口|出口|门)\s*$/, '').trim();
  return {
    q: q.length >= 2 ? q : whole,
    whole: whole,
    alt: q !== whole ? whole : '',
    short: short && short !== q && short.length >= 2 ? short : '',
    core: core && core !== q && core !== short && core.length >= 2 ? core : ''
  };
}
/* 这条结果可不可信：城市要对，地名也要沾边。
   只看城市太宽松——「岭南新世界」按佛山市查，高德也会随便给一个佛山地址，
   结果画出一跨城却全在佛山的假路线；反过来只看地名又会飞到外省。 */
function tripGeoPlausible(addr, city, q) {
  const a = String(addr || '');
  const s = String(q || '');
  if (!a || !s) return false;
  const nameOk = a.indexOf(s) >= 0 || (s.length >= 4 && a.indexOf(s.slice(0, 2)) >= 0);
  const c = String(city || '').replace(/[市地区县]$/, '');
  return c ? (a.indexOf(c) >= 0 && nameOk) : nameOk;
}
function tripGeoLookup(AMap, text, city) {
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => fin(null), 5000);
    try {
      const gc = new AMap.Geocoder({ city: String(city || '').trim() || '全国' });
      gc.getLocation(text, (status, res) => {
        const g = res && res.geocodes && res.geocodes[0];
        const lng = Number(g && g.location && g.location.lng);
        const lat = Number(g && g.location && g.location.lat);
        if (status !== 'complete' || !geoInChina(lng, lat)) return fin(null);
        if (!tripGeoPlausible(g.formattedAddress || g.address, city, text)) return fin(null);
        fin({ lng: lng, lat: lat });
      });
    } catch (e) { fin(null); }
  });
}
/* 地名 → 坐标（高德 Geocoder）。没有 key 直接返回 null，调用方走文字链接兜底 */
async function tripGeocode(place, city, allowNationwide) {
  const raw = String(place || '').trim();
  if (!raw || !amapKey()) return null;
  const cityName = String(city || '').trim();
  const pair = tripGeoQueryOf(raw);
  /* 本地出行只允许在默认城市里查：放开全国会把「岭南新世界」命中海南、画出假路线。
     火车 / 航班没有可靠的默认城市时才放开全国兜底。 */
  const wide = allowNationwide !== false;
  const key = tripGeoKeyOf(pair.q, cityName) + (cityName && !wide ? '|local' : '');
  const hit = tripGeoCacheGet(key);
  if (hit) return hit;
  let AMap = null;
  try { AMap = await withTimeout(loadAMapSdk(), 8000, '地图服务没响应'); } catch (e) { return null; }
  try { await loadAMapPlugins(AMap); } catch (e) { /* 插件失败照样试一下 */ }
  if (!AMap || !AMap.Geocoder) return null;
  /* 有城市先按城市查（「岭南新世界」不带城市会跑到广西）；完整名 → 去备注 → 去门牌后缀 */
  const tries = [];
  const add = (text, c) => {
    const s = String(text || '').trim();
    if (!s || tries.some(x => x.q === s && x.city === c)) return;
    tries.push({ q: s, city: c });
  };
  if (cityName) {
    add(pair.q, cityName); add(pair.short, cityName); add(pair.core, cityName); add(pair.alt, cityName);
    if (wide) add(pair.q, '');
  } else {
    add(pair.q, ''); add(pair.short, ''); add(pair.core, ''); add(pair.alt, '');
  }
  for (const one of tries.slice(0, 4)) {
    await tripGeoWait();
    const g = await tripGeoLookup(AMap, one.q, one.city);
    if (g) { tripGeoCachePut(key, g); return g; }
  }
  return null;
}
/* 行程单上的「城市」是出发城市（用户确认：高德企业版那列只写出发地），
   但也只是默认搜索城市——两端没写城市时都先在这里搜，不要放开到全国乱命中
   （放开后「岭南新世界」能查到海南，画出一千公里的假路线）。
   只有地名自己写了「XX市」才改用那座城市；火车 / 航班跨城，不拿项目城市去卡。 */
function tripIsLocal(trip) {
  const k = String((trip && (trip.kind || trip.codeType)) || '');
  return k === 'ride' || k === 'metro' || k === 'taxi' || k === 'bus';
}
function tripCityOf(trip, fallbackCity) {
  const own = String((trip && trip.city) || '').trim();
  if (own) return own;
  return tripIsLocal(trip) ? String(fallbackCity || '').trim() : '';
}
/* 一端的搜索城市：地名里明确写了「XX市」用它，否则回落到默认城市。
   「南海区 · 广发金融中心」只有区名，仍按默认城市搜；搜不到就留「没定位到」让人手动改。 */
function tripPlaceCity(place, defaultCity) {
  const m = String(place || '').match(/([\u4e00-\u9fa5]{2,8})市/);
  return m ? m[1] + '市' : String(defaultCity || '').trim();
}
/* 同地点在别的行程里存过坐标就直接用：最近那次「重新定位」把旧坐标清掉后，
   完整 POI 名（带「-5号门」「(利口福旁)」）高德反而查不到，
   但同库的「新市 · 岭南新世界-5号门」早就有正确坐标，没有理由再查一遍。 */
function tripPlaceKeyOf(place) {
  const raw = String(place || '').trim();
  const parts = raw.split(TRIP_PLACE_SEP).map(s => s.trim()).filter(Boolean);
  const s = parts.length > 1 ? parts[parts.length - 1] : raw;
  return s
    .replace(/[（(][^）)]{0,12}(?:旁|边|附近|门口|入口)[）)]/g, '')
    .replace(/[（(]\s*\d+\s*号门\s*[）)]/g, '')
    .replace(/[-—–－]\s*(?:\d+\s*)?(?:号门|东门|西门|南门|北门|入口|出口|门)\s*$/, '')
    .replace(/\s+/g, '').toLowerCase();
}
function tripGeoKnownPlaces(legs) {
  const idx = Object.create(null);
  (legs || []).forEach(l => {
    const g = (typeof expTripGeoOf === 'function') ? expTripGeoOf(l.t) : null;
    if (!g) return;
    const own = l.t && l.t.geo && l.t.geo.lock;
    [l.t.from, l.t.to].forEach((p, i) => {
      const k = tripPlaceKeyOf(p);
      const g2 = i === 0 ? g.from : g.to;
      if (k && (!idx[k] || own)) idx[k] = { lng: g2.lng, lat: g2.lat };
    });
  });
  return idx;
}
/* 一段行程的两端：已有坐标 → 同地点坐标 → 现查；两端各有自己的搜索城市 */
async function tripGeoResolve(trip, fallbackCity, known) {
  const t = trip || {};
  const ok = g => g && geoInChina(Number(g.lng), Number(g.lat));
  const defaultCity = tripCityOf(t, fallbackCity);
  const wide = !tripIsLocal(t);
  let from = ok(t.geo && t.geo.from) ? { lng: Number(t.geo.from.lng), lat: Number(t.geo.from.lat) } : null;
  let to = ok(t.geo && t.geo.to) ? { lng: Number(t.geo.to.lng), lat: Number(t.geo.to.lat) } : null;
  const knownFrom = known && t.from ? known[tripPlaceKeyOf(t.from)] : null;
  const knownTo = known && t.to ? known[tripPlaceKeyOf(t.to)] : null;
  if (!from && ok(knownFrom)) from = { lng: Number(knownFrom.lng), lat: Number(knownFrom.lat) };
  if (!to && ok(knownTo)) to = { lng: Number(knownTo.lng), lat: Number(knownTo.lat) };
  if (!from && t.from) from = await tripGeocode(t.from, tripPlaceCity(t.from, defaultCity), wide);
  if (!to && t.to) to = await tripGeocode(t.to, tripPlaceCity(t.to, defaultCity), wide);
  let distance = (from && to) ? Math.round(tripDistanceKm(from, to) * 10) / 10 : 0;
  /* 打车跑到上千公里，基本是同名地点认错了城市；宁可留「没定位到」让人手动改，
     也别把一条假路线画到海南 / 北京去（用户手动锁定的坐标不再拦） */
  if (from && to && tripIsLocal(t) && !(t.geo && t.geo.lock) && distance > 120) {
    from = null; to = null; distance = 0;
  }
  return { from: from, to: to, distance: distance };
}
/* 一笔报销的「默认城市」：自己某段写了城市就用它，否则从关联项目的客户地址里取「XX市」 */
function tripExpenseCity(e) {
  if (!e) return '';
  const own = (Array.isArray(e.trips) ? e.trips : []).map(t => String((t && t.city) || '').trim()).filter(Boolean);
  if (own.length) return own[0];
  const p = e.projectId && typeof projectById === 'function' ? projectById(e.projectId) : null;
  const addr = String((p && p.client && p.client.address) || '');
  const m = /([\u4e00-\u9fa5]{2,8}市)/.exec(addr);
  return m ? m[1] : '';
}
/* 这段路在地图上怎么走：打车/自驾看驾车路线，火车地铁看公交模式，飞机只给两点的位置 */
function tripRouteMode(trip) {
  const k = String((trip && (trip.kind || trip.codeType)) || '');
  if (k === 'flight') return 'flight';
  if (k === 'train' || k === 'metro') return 'bus';
  return 'car';
}
/* 高德 App / 网页版打开这一段：有坐标就导航，没坐标就搜「A到B」 */
function tripRouteUri(trip, geo) {
  const t = trip || {};
  const from = geo && geo.from, to = geo && geo.to;
  const fromName = String(t.from || '').trim() || '出发地';
  const toName = String(t.to || '').trim() || '到达地';
  if (from && to) {
    return 'https://uri.amap.com/navigation?from=' + Number(from.lng) + ',' + Number(from.lat) + ',' +
      encodeURIComponent(fromName) + '&to=' + Number(to.lng) + ',' + Number(to.lat) + ',' +
      encodeURIComponent(toName) + '&mode=' + (tripRouteMode(t) === 'bus' ? 'bus' : 'car') +
      '&policy=1&src=workbench&coordinate=gaode&callnative=0';
  }
  return 'https://www.amap.com/search?query=' + encodeURIComponent(fromName + ' 到 ' + toName);
}
/* 地图上那一条线用实线还是虚线：查得到路网就走实线，飞机火车只是「连线示意」 */
function tripRouteDashed(trip) {
  const m = tripRouteMode(trip);
  return m === 'bus' || m === 'flight';
}

/* ============ 行程地图：全部行程画在同一张图上 ============
 * 一段一张小地图等于让人来回点，这里把每笔报销里的行程都摊在一张地图上：
 * 左边按日期列出全部路段，右边画线，点一行就缩放到那一段；两段以上还能看整体走向。
 * 坐标用「数据管理 → 地图选点」里那把高德 key（Web端 JS API + 安全密钥）换，
 * 换到的坐标回写到这条行程，下次打开不再查。没 key / 没网 / 地名太糊时不留空白画布：
 * 只列清单，点一行照样能「在高德地图打开」。 */
const TRIP_MAP_MAX_LEGS = 80;     /* 一次最多现查这么多段，再多就先画已有坐标的，别把几百次地理编码排起来 */
const TRIP_MAP_COLORS = { car: '#3b63e8', bus: '#0f8f7d', flight: '#d94a58' };
let tripMapCtx = null;            /* { map, lines:{}, dots:{}, big:[], legs:{}, dirty:false } */

/* 全部行程（跨所有报销）：结构里带排序键，列表和地图共用同一份顺序 */
function tripMapLegs() {
  if (typeof expenseAllTrips === 'function') {
    try { return expenseAllTrips(); } catch (e) { /* 退到下面的兜底 */ }
  }
  const out = [];
  const exps = (typeof DATA !== 'undefined' && Array.isArray(DATA.expenses)) ? DATA.expenses : [];
  exps.forEach(e => {
    (Array.isArray(e.trips) ? e.trips : []).forEach((t, i) => {
      if (!t || (!t.from && !t.to)) return;
      out.push({ e: e, t: t, key: String(e.id || 'E') + ':' + String(t.id || ('#' + i)) });
    });
  });
  out.sort((a, b) => String(b.t.date || b.e.date || '').localeCompare(String(a.t.date || a.e.date || '')));
  return out;
}
function tripMapLegByKey(key) {
  if (!key) return null;
  return tripMapLegs().find(x => x.key === key) || null;
}
function tripMapColor(t) {
  return TRIP_MAP_COLORS[tripRouteMode(t)] || '#7b879e';
}
function tripMapPlaceKey(g) {
  return Number(g.lng).toFixed(4) + ',' + Number(g.lat).toFixed(4);
}
/* 这一段能拿来画线吗：两头都得有地名，缺一头就只留在清单里 */
function tripMapDrawable(t) { return !!(t && t.from && t.to); }

/* 两端之间的平滑弧线：拿 1/3、2/3 两个控制点做三次贝塞尔，采样成折线交给 AMap。
 * 不用 geodesic —— 同城短途在高德里 geodesic 看着还是直线；
 * 也不调/path 规划接口 —— 没有额外配额，只是把「这趟从哪到哪」画好看、好认。
 * 弯度按距离取 20%，封顶 1.0 度，免得北京—广州那种长线拱出地图。 */
function tripCurvePath(from, to) {
  const x0 = Number(from && from.lng), y0 = Number(from && from.lat);
  const x3 = Number(to && to.lng), y3 = Number(to && to.lat);
  if (![x0, y0, x3, y3].every(Number.isFinite)) return [];
  const dx = x3 - x0, dy = y3 - y0;
  if (!dx && !dy) return [[x0, y0]];
  /* 经线在高纬度会缩：先折算成「等距」坐标算垂线，再折回经纬度，弧线才不会歪 */
  const cosLat = Math.max(0.25, Math.cos((y0 + y3) / 2 * Math.PI / 180));
  const ex = dx * cosLat, ey = dy;
  const span = Math.sqrt(ex * ex + ey * ey);
  const normX = -ey / span / cosLat, normY = ex / span;
  const bend = Math.max(0.008, Math.min(span * 0.20, 1.0));
  const x1 = x0 + dx / 3 + normX * bend, y1 = y0 + dy / 3 + normY * bend;
  const x2 = x0 + dx * 2 / 3 + normX * bend, y2 = y0 + dy * 2 / 3 + normY * bend;
  const out = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, u = 1 - t;
    const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
    const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
    out.push([Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
  }
  return out;
}

/* 清单里的一行：日期、票种、区间、定位状态；点了就缩放到这一段 */
function tripMapRowHtml(leg) {
  const t = leg.t || {};
  const kind = (typeof EXP_TRIP_KIND !== 'undefined' && EXP_TRIP_KIND[t.kind]) || null;
  const g = (typeof expTripGeoOf === 'function') ? expTripGeoOf(t) : null;
  const km = g && Number(g.distance) > 0 ? Number(g.distance) : 0;
  const locked = !!(t.geo && t.geo.lock);
  const when = String(t.date || leg.e.date || '');
  const tip = [leg.e.title || '未填写说明', when, t.code, t.seat].filter(Boolean).join(' · ');
  /* 外层是 div：一行里要放「定位」「修正」「锁定」三个按钮，按钮里不能嵌按钮 */
  return '<div class="exp-tmap-row" data-action="tripmap-focus" data-key="' + esc(leg.key) + '"' +
    ' data-tmap-row="' + esc(leg.key) + '">' +
    '<button type="button" class="exp-tmap-row-main" data-action="tripmap-focus" data-key="' + esc(leg.key) + '"' +
      ' title="' + esc(tip || '看这一段') + '">' +
      '<span class="exp-tmap-meta">' +
        '<span class="exp-tmap-when">' + esc(when ? when.slice(5) : '—') + '</span>' +
        '<span class="exp-trip-kind ' + (kind ? kind.cls : 'is-other') + '">' + esc(kind ? kind.label : '行程') + '</span>' +
        '<span class="exp-tmap-st" data-tmap-st="' + esc(leg.key) + '">' +
          (g ? (km ? km + ' km' : '已定位') : (tripMapDrawable(t) ? '待定位' : '缺地名')) + '</span>' +
        (locked ? '<span class="exp-tmap-lock-tag">已锁定</span>' : '') +
      '</span>' +
      '<span class="exp-tmap-path">' + esc(t.from || '—') + '<i>→</i>' + esc(t.to || '—') + '</span>' +
    '</button>' +
    '<button type="button" class="exp-tmap-fix" data-action="tripmap-fix" data-key="' + esc(leg.key) + '"' +
      ' title="自动定位不准时，手动修正起点 / 终点位置" aria-label="修正位置">⌖</button>' +
    '<button type="button" class="exp-tmap-lock' + (locked ? ' is-on' : '') + '"' +
      ' data-action="tripmap-lock" data-key="' + esc(leg.key) + '"' +
      ' title="' + (locked ? '位置已锁定，重新定位会跳过；点这里解锁' : '锁定当前位置，重新定位不会清掉') + '"' +
      ' aria-label="' + (locked ? '解锁位置' : '锁定位置') + '">' +
      icon(locked ? 'lock' : 'unlock') + '</button>' +
  '</div>';
}
function tripMapRowState(key, text, bad) {
  const el = document.querySelector('[data-tmap-st="' + String(key).replace(/"/g, '\\"') + '"]');
  if (!el) return;
  el.textContent = text;
  el.className = 'exp-tmap-st' + (bad ? ' is-bad' : ' is-ok');
}
function tripMapMarkRow(key) {
  document.querySelectorAll('[data-tmap-row]').forEach(r => r.classList.toggle('is-on', r.dataset.tmapRow === key));
  const on = document.querySelector('[data-tmap-row].is-on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
}
/* 底部「在地图打开这一段」：有坐标走导航 URI，没坐标退回「A 到 B」搜索 */
function tripMapLinkTo(key) {
  const a = document.querySelector('.exp-tmap-open');
  if (!a) return;
  const leg = tripMapLegByKey(key) || tripMapLegByKey(document.querySelector('[data-tmap-row].is-on') ? document.querySelector('[data-tmap-row].is-on').dataset.tmapRow : '');
  if (!leg) return;
  const g = (typeof expTripGeoOf === 'function') ? expTripGeoOf(leg.t) : null;
  a.href = tripRouteUri(leg.t, g);
  a.textContent = '';
  a.innerHTML = icon('map') + '在高德地图打开这段';
}
function tripMapHead(key) {
  const leg = tripMapLegByKey(key);
  if (!leg) return '';
  const t = leg.t;
  const bits = [String(t.date || leg.e.date || ''), t.time, t.code, t.seat, t.passenger].filter(Boolean);
  return '已聚焦 ' + (t.from || '出发') + ' → ' + (t.to || '到达') +
    (bits.length ? ' · ' + bits.join(' · ') : '') + ' · ' + (leg.e.title || '未填写说明');
}
function tripMapStateText(short) {
  const ctx = tripMapCtx;
  if (!ctx) return '';
  const n = ctx.total || 0;
  const km = Math.round((ctx.km || 0) * 10) / 10;
  return '共 ' + n + ' 段 · 已定位 ' + ctx.done + ' 段' +
    (km > 0 ? ' · 直线合计 ' + km + ' km' : '') + (short ? '' : ' · 点左边任意一段可放大查看');
}
function tripMapSetTip(text, warn) {
  const tip = document.querySelector('[data-trip-mapstate]');
  if (!tip) return;
  tip.textContent = text;
  tip.className = 'geo-map-tip' + (warn ? ' is-warn' : '');
  tripMapSumRefresh();
}
/* 左侧「N 段 / M 个地点 / K 段已定位」跟着定位进度走，别停在打开那一刻 */
function tripMapSumRefresh() {
  const el = document.querySelector('[data-tmap-sum]');
  if (!el) return;
  const total = Number(el.dataset.total) || 0;
  const places = Number(el.dataset.places) || 0;
  const done = tripMapCtx ? tripMapCtx.done : 0;
  el.innerHTML = '<b>' + total + ' 段</b><span>' + places + ' 个地点</span>' +
    (done ? '<i>' + done + ' 段已定位</i>' : '<i class="is-warn">都还没定位</i>');
}
/* 路线方向箭头：高德自带的 showDir 在虚线上经常不画，自己沿弧线放两个旋转箭头，
   实线 / 虚线都看得见，也只指明「从哪头到哪头」，不会误导成路网走向 */
function tripArrowIcon(color) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">' +
    '<path d="M3 11 H17 M11 5 L17 11 L11 17" stroke="' + String(color || '#3b63e8') +
    '" stroke-width="2.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>');
}
function tripMapArrows(AMap, ctx, key, path, color) {
  (ctx.arrows[key] || []).forEach(m => { try { ctx.map.remove(m); } catch (e) { /* 忽略 */ } });
  ctx.arrows[key] = [];
  if (!path || path.length < 5) return;
  [0.35, 0.7].forEach(f => {
    const i = Math.max(1, Math.min(path.length - 2, Math.round((path.length - 1) * f)));
    const a = path[i - 1], b = path[i + 1];
    const deg = Math.atan2(Number(b[1]) - Number(a[1]), Number(b[0]) - Number(a[0])) * 180 / Math.PI;
    try {
      const m = new AMap.Marker({
        position: [path[i][0], path[i][1]], icon: tripArrowIcon(color),
        anchor: 'center', angle: -deg, zIndex: 42, extData: { tripArrow: true }
      });
      ctx.map.add(m);
      ctx.arrows[key].push(m);
    } catch (e) { /* 箭头画不上不影响线 */ }
  });
}
function tripMapAddLeg(leg, geo) {
  const ctx = tripMapCtx;
  if (!ctx || !ctx.map || !window.AMap) return;
  const AMap = window.AMap;
  const key = leg.key;
  if (ctx.lines[key]) { try { ctx.map.remove(ctx.lines[key]); } catch (e) { /* 忽略 */ } delete ctx.lines[key]; }
  let line = null;
  const path = tripCurvePath(geo.from, geo.to);
  try {
    line = new AMap.Polyline({
      path: path,
      strokeColor: tripMapColor(leg.t), strokeWeight: 3, strokeOpacity: 0.72,
      strokeStyle: tripRouteDashed(leg.t) ? 'dashed' : 'solid',
      lineJoin: 'round', lineCap: 'round', showDir: false, zIndex: 30
    });
    ctx.map.add(line);
  } catch (e) { line = null; }
  tripMapArrows(AMap, ctx, key, path, tripMapColor(leg.t));
  /* 地点圆点按坐标去重：同一个站进出多次只画一个点，鼠标悬停能看到地名 */
  [[geo.from, leg.t.from], [geo.to, leg.t.to]].forEach(pair => {
    const g = pair[0], name = String(pair[1] || '').trim();
    const k = tripMapPlaceKey(g);
    if (ctx.dots[k]) {
      const dot = ctx.dots[k];
      if (name && dot.names.indexOf(name) < 0) {
        dot.names.push(name);
        try { dot.marker.setContent('<span class="exp-tmap-dot" title="' + esc(dot.names.join(' / ')) + '"></span>'); } catch (e) { /* 忽略 */ }
      }
      return;
    }
    try {
      const marker = new AMap.Marker({
        position: [g.lng, g.lat], anchor: 'center', zIndex: 50,
        content: '<span class="exp-tmap-dot" title="' + esc(name) + '"></span>'
      });
      ctx.map.add(marker);
      ctx.dots[k] = { marker: marker, names: name ? [name] : [], geo: g };
    } catch (e) { /* 一个点画不上不影响线 */ }
  });
  ctx.legs[key] = { leg: leg, geo: geo, line: line, path: path };
  if (!ctx.doneKeys[key]) {
    ctx.doneKeys[key] = 1;
    ctx.done++;
    ctx.km = (ctx.km || 0) + (Number(geo.distance) > 0 ? Number(geo.distance) : 0);
  }
  tripMapRowState(key, Number(geo.distance) > 0 ? Number(geo.distance) + ' km' : '已定位');
}
/* 点一行：这一段加粗、起终点挂上带文字的牌子，其余线路压淡，视野收到这一段 */
/* 聚焦时按采样点的经纬度范围定视野：AMap 的 setFitView 对弯曲的 Polyline 有时只按两端算，
   弧顶会被裁到屏幕外；直接 setBounds 才稳。老 SDK 没 Bounds 就退回 setFitView。 */
function tripMapFitPath(path, overlays) {
  const ctx = tripMapCtx;
  if (!ctx || !ctx.map || !path || path.length < 2) return;
  const AMap = window.AMap;
  let xs = [], ys = [];
  path.forEach(p => { if (p && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))) { xs.push(Number(p[0])); ys.push(Number(p[1])); } });
  if (xs.length < 2) return;
  try {
    if (AMap && AMap.Bounds && AMap.LngLat && typeof ctx.map.setBounds === 'function') {
      const sw = new AMap.LngLat(Math.min.apply(null, xs), Math.min.apply(null, ys));
      const ne = new AMap.LngLat(Math.max.apply(null, xs), Math.max.apply(null, ys));
      ctx.map.setBounds(new AMap.Bounds(sw, ne), false, [80, 80, 80, 80]);
      return;
    }
  } catch (e) { /* 往下走兜底 */ }
  try { ctx.map.setFitView(overlays || null, false, [80, 80, 80, 80]); } catch (e) { /* 忽略 */ }
}
function tripMapFocus(key) {
  const ctx = tripMapCtx;
  const leg = tripMapLegByKey(key);
  if (!leg) return;
  tripMapMarkRow(key);
  tripMapLinkTo(key);
  if (!ctx || !ctx.map) return;
  const item = ctx.legs[key];
  if (!item || !item.line) {
    tripMapSetTip('这一段还没定位出坐标：点右边「在高德地图打开这段」能直接搜这个区间。');
    return;
  }
  Object.keys(ctx.lines).forEach(k => {
    const l = ctx.lines[k];
    if (!l) return;
    try {
      l.setOptions(k === key
        ? { strokeWeight: 6, strokeOpacity: 0.95, zIndex: 60 }
        : { strokeWeight: 2, strokeOpacity: 0.3, zIndex: 20 });
    } catch (e) { /* 忽略 */ }
  });
  ctx.big.forEach(m => { try { ctx.map.remove(m); } catch (e) { /* 忽略 */ } });
  ctx.big = [];
  const AMap = window.AMap;
  [[item.geo.from, leg.t.from || '出发', '#3b63e8'], [item.geo.to, leg.t.to || '到达', '#e0453f']].forEach(x => {
    try {
      const pin = new AMap.Marker({
        position: [x[0].lng, x[0].lat], anchor: 'bottom-center', zIndex: 70,
        content: '<div class="trip-map-pin" style="--pin:' + x[2] + '">' + esc(x[1]) + '</div>'
      });
      ctx.map.add(pin);
      ctx.big.push(pin);
    } catch (e) { /* 忽略 */ }
  });
  tripMapFitPath(item.path || [], [item.line].concat(ctx.big));
  tripMapSetTip(tripMapHead(key) + '（' + tripMapStateText(true) + '）');
}
/* 看全部：取消聚焦，把全部线路收回视野 */
function tripMapFitAll() {
  const ctx = tripMapCtx;
  if (!ctx || !ctx.map) return;
  Object.keys(ctx.lines).forEach(k => {
    try { ctx.lines[k].setOptions({ strokeWeight: 3, strokeOpacity: 0.72, zIndex: 30 }); } catch (e) { /* 忽略 */ }
  });
  ctx.big.forEach(m => { try { ctx.map.remove(m); } catch (e) { /* 忽略 */ } });
  ctx.big = [];
  document.querySelectorAll('[data-tmap-row]').forEach(r => r.classList.remove('is-on'));
  try { ctx.map.setFitView(null, false, [60, 60, 60, 60]); } catch (e) { /* 忽略 */ }
  tripMapSetTip(tripMapStateText());
}
function tripMapDestroy() {
  if (tripMapCtx && tripMapCtx.map) { try { tripMapCtx.map.destroy(); } catch (e) { /* 忽略 */ } }
  tripMapCtx = null;
}

/* 坐标落盘：发票自带的行程是现造的临时对象，必须走 setGeo 才能写回 invoices[].trip */
function tripMapStoreGeo(leg, geo, lock) {
  const out = Object.assign({}, geo);
  if (lock) out.lock = true;
  if (typeof leg.t.setGeo === 'function') leg.t.setGeo(out); else leg.t.geo = out;
}
/* 建图 + 逐段定位：已经在行程里存过坐标的先画，其余的并发查（3 路），
   每查完一段就落一条线，不让人对着一张空地图等。 */
async function tripMapRun(legs, focusKey) {
  const box = document.getElementById('tripMap');
  if (!box) return;
  let AMap = null;
  try { AMap = await withTimeout(loadAMapSdk(), 12000, '高德地图脚本没加载起来'); }
  catch (e) {
    const msg = (e && e.message) || '未知原因';
    tripMapSetTip('地图没加载起来（' + msg + '）：检查高德 key 是不是「Web端(JS API)」、安全密钥填了没。左边清单照样能看，点一行可在地图里打开。', true);
    try { box.remove(); } catch (err) { /* 忽略 */ }
    return;
  }
  if (!document.getElementById('tripMap')) return;   /* 用户已经关掉了 */
  let map = null;
  try {
    map = new AMap.Map(box, {
      zoom: 5, center: [108.9, 34.3], viewMode: '2D', resizeEnable: true
    });
  } catch (e) {
    tripMapSetTip('地图画不出来（' + ((e && e.message) || '未知原因') + '），可以用左边的清单逐段打开。', true);
    return;
  }
  tripMapCtx = { map: map, lines: {}, dots: {}, arrows: {}, big: [], legs: {}, doneKeys: {}, done: 0,
    km: 0, total: legs.length, dirty: false };
  map.on('click', () => { /* 留空：地图点击不做选点，避免误改数据 */ });

  const known = tripGeoKnownPlaces(legs);
  const pending = [];
  legs.forEach(leg => {
    const g = (typeof expTripGeoOf === 'function') ? expTripGeoOf(leg.t) : null;
    if (g && tripMapDrawable(leg.t)) {
      /* 旧坐标可能是早先版本按全国乱查存下的：打车画到上千公里先拦下来，让人用 ⌖ 改。
         用户手动锁定过的坐标不再拦——那是有意为之，不能被自动规则推翻。 */
      if (tripIsLocal(leg.t) && !(leg.t.geo && leg.t.geo.lock) && Number(g.distance) > 120) {
        tripMapRowState(leg.key, '坐标可疑，点⌖修正', true);
      } else tripMapAddLeg(leg, g);
    } else pending.push(leg);
  });
  tripMapSetTip(tripMapStateText() + (pending.length ? ' · 正在定位 ' + pending.length + ' 段…' : ''));
  try { map.setFitView(null, false, [60, 60, 60, 60]); } catch (e) { /* 没有线就算了 */ }

  const cap = pending.slice(0, TRIP_MAP_MAX_LEGS);
  const skipped = pending.length - cap.length;
  let idx = 0;
  const worker = async () => {
    while (idx < cap.length) {
      const leg = cap[idx++];
      if (!document.getElementById('tripMap')) return;
      let g = null;
      try { g = await tripGeoResolve(leg.t, tripExpenseCity(leg.e), known); } catch (e) { g = null; }
      if (!tripMapCtx || !document.getElementById('tripMap')) return;
      if (!g || !g.from || !g.to) { tripMapRowState(leg.key, '没定位到', true); continue; }
      const geo = { from: g.from, to: g.to, distance: g.distance };
      tripMapStoreGeo(leg, geo);
      leg.e.updatedAt = Date.now();
      tripMapCtx.dirty = true;
      tripMapAddLeg(leg, g);
      tripMapSetTip(tripMapStateText() + (idx < cap.length ? ' · 正在定位…' : ''));
    }
  };
  await Promise.all([worker(), worker()]);
  if (!document.getElementById('tripMap') || !tripMapCtx) return;
  try { map.setFitView(null, false, [60, 60, 60, 60]); } catch (e) { /* 忽略 */ }
  tripMapSetTip(tripMapStateText() + (skipped ? ' · 另有 ' + skipped + ' 段先不自动定位（点开再看）' : ''));
  if (tripMapCtx.dirty) { try { await save(); } catch (e) { /* 存不下不影响本屏 */ } }
  if (focusKey) tripMapFocus(focusKey);
}

/* 行程地图弹窗：左边全部路段，右边一张图 */
function openTripMapModal(opts) {
  const o = opts || {};
  const legs = tripMapLegs().filter(x => x.t && (x.t.from || x.t.to));
  if (!legs.length) {
    toast('还没有能上地图的行程：先识别行程单 / 发票，把出发地和到达地填上', 'warn');
    return;
  }
  const hasKey = !!amapKey();
  const focusKey = String(o.focus || '');
  const places = Object.create(null);
  legs.forEach(l => { [l.t.from, l.t.to].forEach(v => { const s = String(v || '').trim(); if (s) places[s] = 1; }); });
  const nPlace = Object.keys(places).length;
  const done = legs.filter(l => tripMapDrawable(l.t) && typeof expTripGeoOf === 'function' && expTripGeoOf(l.t)).length;
  tripMapDestroy();
  const html = modalHead('行程地图',
      legs.length + ' 段行程 · ' + nPlace + ' 个地点 · ' + (hasKey ? '高德地图' : '本机没配 key')) +
    '<div class="modal-body exp-tmap' + (hasKey ? '' : ' is-nokey') + '">' +
      '<div class="exp-tmap-side">' +
        '<div class="exp-tmap-sum" data-tmap-sum data-places="' + nPlace + '" data-total="' + legs.length + '">' +
          '<b>' + legs.length + ' 段</b><span>' + nPlace + ' 个地点</span>' +
          (done ? '<i>' + done + ' 段已定位</i>' : '<i class="is-warn">都还没定位</i>') +
        '</div>' +
        '<div class="exp-tmap-list" data-tmap-list>' + legs.map(tripMapRowHtml).join('') + '</div>' +
      '</div>' +
      '<div class="exp-tmap-main">' +
        (hasKey ? '<div id="tripMap" class="geo-map exp-tmap-canvas"></div>' : '') +
        '<div class="geo-map-tip" data-trip-mapstate>' +
          (hasKey ? '正在加载地图…' : '这台浏览器里没读到高德 key：左边清单照样按日期列出全部行程，点一行可用网页版高德打开') +
        '</div>' +
        (hasKey ? '' :
          '<div class="geo-help exp-tmap-help">' +
            '<b>想在这张图上直接看全部行程，需要一枚高德 key：</b>' +
            '<span>到「数据管理 → 地图选点」把高德 <b>Web端(JS API)</b> key 和安全密钥填上；' +
            'key 只存这台设备的浏览器，换浏览器 / 隐私模式 / 换个端口打开都要重新填。</span>' +
          '</div>') +
      '</div>' +
    '</div>' +
    modalFoot(
      '<a class="btn btn-ghost exp-tmap-open" href="' + esc(tripRouteUri(legs[0].t, null)) + '" target="_blank" rel="noopener">' +
        icon('map') + '在高德地图打开这段</a>' +
      (hasKey ? '<button type="button" class="btn btn-ghost" data-action="tripmap-fit" title="取消聚焦，把全部线路收回视野">' +
        icon('map') + '看全部</button>' : '') +
      (hasKey ? '<button type="button" class="btn btn-ghost" data-action="tripmap-refresh"' +
        ' title="清掉已存的坐标，按现在的地名重新定位一遍">重新定位</button>' : '') +
      '<button type="button" class="btn" data-action="close-modal">关闭</button>');
  /* 从列表工具栏进来时底下没有弹窗：用整窗打开；从详情里点「地图」才叠一层，关掉回详情 */
  const layer = document.getElementById('modalLayer');
  (layer && !layer.hidden ? openModalAbove : openModal)(html, true);
  const m = document.getElementById('modal');
  if (m) {
    m.classList.add('modal-max', 'modal-xxl');
    const mb = m.querySelector('.modal-head [data-action="modal-max"]');
    if (mb) { mb.innerHTML = icon('shrink'); mb.title = '还原弹窗（Alt+Z）'; }
  }
  if (focusKey) { tripMapMarkRow(focusKey); tripMapLinkTo(focusKey); }
  if (!hasKey) return;
  tripMapRun(legs, focusKey);
}

/* 手动修正一段行程的起点 / 终点：复用「地图选点」的搜索、点图和坐标解析。
   自动定位只求个大概，跨城 / 同名楼很容易认错，这里让人一眼改到位。 */
let tripFixKey = '', tripFixEnd = 'from';
function openTripFixModal(key, end) {
  const leg = tripMapLegByKey(key);
  if (!leg || !leg.t) return;
  tripFixKey = String(key || '');
  tripFixEnd = end === 'to' ? 'to' : 'from';
  const t = leg.t;
  const name = String((tripFixEnd === 'from' ? t.from : t.to) || '').trim();
  const g = (typeof expTripGeoOf === 'function') ? expTripGeoOf(t) : null;
  const cur = g && g[tripFixEnd];
  const label = tripFixEnd === 'from' ? '起点' : '终点';
  const provider = geoProvider();
  const ready = !!mapKeyOf(provider);
  const canSwitch = !!mapKey() && !!amapKey();
  const ends = ['from', 'to'].map(x =>
    '<button type="button" class="trip-fix-end' + (x === tripFixEnd ? ' is-on' : '') + '"' +
      ' data-action="tripmap-fix-end" data-end="' + x + '">' +
      (x === 'from' ? '起点' : '终点') + '：' + esc(String(t[x] || '—')) + '</button>').join('');
  const html = modalHead('修正位置 · ' + label, name || '这段行程') +
    '<div class="modal-body trip-fix">' +
      '<div class="trip-fix-ends">' + ends + '</div>' +
      '<div class="geo-search-row">' +
        '<input class="project-search geo-kw" data-geo-kw type="search" autocomplete="off" spellcheck="false"' +
          ' placeholder="搜索地址 / 楼宇，或直接拖地图选点" value="' + esc(name) + '">' +
        '<button type="button" class="btn btn-sm" data-action="geo-open" data-which="tencent">腾讯地图</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="geo-open" data-which="amap">高德地图</button>' +
      '</div>' +
      (ready
        ? '<div class="geo-map-wrap">' +
            (canSwitch ? '<div class="geo-prov-row">' +
              ['tencent', 'amap'].map(w => '<button type="button" class="geo-prov' + (w === provider ? ' is-on' : '') + '"' +
                ' data-action="geo-prov" data-which="' + w + '">' + mapNameOf(w) + '</button>').join('') +
              '</div>' : '') +
            '<div id="geoMap" class="geo-map"></div>' +
            '<div class="geo-map-tip" data-geo-mapstate>地图加载中…</div>' +
            '<div class="geo-results" data-geo-results hidden></div></div>'
        : '<div class="geo-help"><b>这台设备没配地图 key，不能内嵌地图：</b>' +
          '<span>点上面「高德地图 / 腾讯地图」搜到位置后复制经纬度，粘到下面「坐标」里即可。</span></div>') +
      '<div class="geo-fields">' +
        '<label class="geo-field"><span>地址</span><input data-geo-addr value="' + esc(name) + '"></label>' +
        '<label class="geo-field"><span>坐标</span><input data-geo-coord value="' + (cur ? fmtGeo(cur) : '') +
          '" placeholder="113.264385, 23.129112（经度, 纬度）"></label>' +
      '</div>' +
      '<div class="geo-check" data-geo-check></div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-action="close-modal">取消</button>' +
      '<button type="button" class="btn btn-primary" data-action="tripmap-fix-apply">保存位置</button>');
  openModalAbove(html, true);
  const kwIn = document.querySelector('[data-geo-kw]');
  const coordIn = document.querySelector('[data-geo-coord]');
  if (kwIn) {
    kwIn.focus(); kwIn.select();
    kwIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); geoMapSearch(kwIn.value); } });
  }
  if (coordIn) coordIn.addEventListener('input', () => geoRefreshCheck());
  geoRefreshCheck();
  if (ready) geoMountMap(cur || null);
}
