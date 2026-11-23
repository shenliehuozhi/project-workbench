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
/* 单选：搜索框 always 可见，点开就是候选列表（按最近有活动排序） */
function projectPicker(sel) {
  const p = projectById(sel);
  const act = projectActivityMap();
  const list = projectPickerOrder(sel);
  return '<div class="combo-pick" data-proj-picker>' +
    '<input type="hidden" name="projectId" value="' + esc(sel || '') + '" data-proj-value>' +
    '<div class="combo-anchor"><div class="combo-field">' + icon('search') +
      '<input type="search" class="combo-input" data-proj-search data-no-draft autocomplete="off" spellcheck="false" ' +
        'placeholder="搜索项目名称 / 编号 / 项目经理 / 客户名称" value="' + esc(p ? p.name : '') + '">' +
      '<i class="combo-caret"></i>' +
    '</div>' +
    '<div class="combo-menu" data-proj-menu hidden>' +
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
    '<div class="combo-picked" data-proj-picked>' + projPickedText(p) + '</div>' +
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
  let hit = 0;
  menu.querySelectorAll('[data-proj-pick]').forEach(opt => {
    const on = !key || (opt.dataset.search || '').indexOf(key) >= 0;
    opt.hidden = !on;
    if (on) hit++;
    opt.classList.toggle('is-on', opt.dataset.projPick === cur);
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
  const p = projectById(id);
  if (!box || !p) return;
  box.querySelector('[data-proj-value]').value = p.id;
  box.querySelector('[data-proj-search]').value = p.name;
  const picked = box.querySelector('[data-proj-picked]');
  if (picked) picked.innerHTML = projPickedText(p);
  syncMdProject(box, p.id);
  filterProjectPicker(box.querySelector('[data-proj-search]'), false);
  openProjMenu(box, false);
}
function closeProjMenu(box, restore) {
  const inp = box.querySelector('[data-proj-search]');
  const cur = projectById(box.querySelector('[data-proj-value]').value);
  if (restore !== false && inp) inp.value = cur ? cur.name : '';
  openProjMenu(box, false);
}
function optionList(map, sel) {
  return Object.keys(map).map(k => '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + map[k].label + '</option>').join('');
}
function tagOf(map, key) { const m = map[key] || map[Object.keys(map)[0]]; return '<span class="tag ' + m.cls + '">' + m.label + '</span>'; }

