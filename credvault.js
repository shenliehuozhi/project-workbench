/* 项目工作台 · 凭据加密模块（可选开启）
 *
 * 账号的「凭据 / 口令」字段默认明文存在本机；开启加密后，该字段以
 * AES-256-GCM 密文落库，密钥由用户口令经 PBKDF2-SHA-256 派生，只存在
 * 当前页面会话内存里，刷新 / 关闭页面即失效（重新解锁才能查看）。
 *
 * 密文格式：enc:v1:<iv base64url>:<ct base64url>
 * 保险库配置（盐、迭代次数、校验密文）随业务数据一起存在 SQLite 的
 * meta 表里（DATA.credVault），导出备份时一起带走 —— 恢复数据后仍可用
 * 同一口令解锁。
 *
 * 校验密文（check）是把口令本身加密后的结果：解锁时先派生密钥再解开它，
 * 对不上说明口令错了，不用拿真实密文试错。
 */
'use strict';

const CredVault = (function () {
  const SUBTLE = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;
  const DEFAULT_ITER = 150000;
  const SALT_BYTES = 16;

  /* ---------- base64url 小工具（不依赖 Buffer，浏览器 / Node 通用） ---------- */
  function b64u(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function ub64(s) {
    const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = t.length % 4 ? '='.repeat(4 - (t.length % 4)) : '';
    const raw = atob(t + pad);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function randBytes(n) {
    const out = new Uint8Array(n);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(out);
    else for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }

  async function deriveKey(pass, saltB64, iter) {
    if (!SUBTLE) throw new Error('这个地址下浏览器关闭了加密能力（局域网 http 访问时会这样）：请在运行服务的那台电脑上开启 / 解锁加密');
    const km = await SUBTLE.importKey('raw', new TextEncoder().encode(String(pass)),
      'PBKDF2', false, ['deriveKey']);
    return SUBTLE.deriveKey(
      { name: 'PBKDF2', salt: ub64(saltB64), iterations: iter, hash: 'SHA-256' },
      km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encrypt(key, plain) {
    const iv = randBytes(12);
    const ct = await SUBTLE.encrypt({ name: 'AES-GCM', iv: iv }, key,
      new TextEncoder().encode(String(plain == null ? '' : plain)));
    return 'enc:v1:' + b64u(iv) + ':' + b64u(new Uint8Array(ct));
  }

  /* 解密失败（口令不对 / 数据被改动）返回 null，不抛错 */
  async function decrypt(key, payload) {
    if (!SUBTLE || !key) return null;
    const parts = String(payload || '').split(':');
    if (parts.length !== 4 || parts[0] !== 'enc' || parts[1] !== 'v1') return null;
    let iv, ct;
    try { iv = ub64(parts[2]); ct = ub64(parts[3]); } catch (e) { return null; }
    try {
      const pt = await SUBTLE.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
      return new TextDecoder().decode(pt);
    } catch (e) { return null; }
  }

  const isPayload = s => /^enc:v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/.test(String(s || ''));

  /* 新建保险库配置：随机盐 + 校验密文 */
  async function newVault(pass, iter) {
    const salt = b64u(randBytes(SALT_BYTES));
    const n = Number(iter) > 0 ? Number(iter) : DEFAULT_ITER;
    const key = await deriveKey(pass, salt, n);
    const check = await encrypt(key, pass);
    return { enabled: true, salt: salt, iter: n, check: check };
  }

  /* 解锁：派生密钥并解开校验密文。口令错误或密文损坏返回 null */
  async function unlock(pass, vault) {
    if (!vault || !vault.enabled || !vault.salt) return null;
    const key = await deriveKey(pass, vault.salt, vault.iter || DEFAULT_ITER);
    const ok = await decrypt(key, vault.check);
    return ok === String(pass) ? key : null;
  }

  return {
    encrypt: encrypt, decrypt: decrypt, deriveKey: deriveKey,
    newVault: newVault, unlock: unlock, isPayload: isPayload,
    defaultIter: DEFAULT_ITER
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CredVault;
