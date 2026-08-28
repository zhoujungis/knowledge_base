// 公共工具：WebCrypto JWT(HS256) / PBKDF2 密码 / 限流 / 审计
// 全部基于 WebCrypto，Pages Functions 原生可用，无需 Node 模块。
const enc = new TextEncoder();

// 密钥获取：生产环境强制要求 SHUGE_SECRET，未配置时抛错避免回退到公开演示密钥
export const DEMO_SECRET = 'shuge-demo-secret-change-in-production';
export function isProdEnv(env) {
  // Pages production is explicit; local Pages dev may still expose Vectorize metadata.
  return env?.ENV === 'production';
}
export const authSecret = (env) => {
  if (env?.SHUGE_SECRET) return env.SHUGE_SECRET;
  if (isProdEnv(env)) throw new HttpError(500, '服务器未配置 SHUGE_SECRET，请联系管理员执行 wrangler secret put SHUGE_SECRET');
  console.warn('[security] 使用演示密钥，仅限本地开发');
  return DEMO_SECRET;
};

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const bad = (msg, code) => new HttpError(400, msg, code);
export const unauth = (msg = '未登录或会话已过期') => new HttpError(401, msg);
export const forbid = (msg = '没有权限') => new HttpError(403, msg);
export const missing = (msg = '资源不存在') => new HttpError(404, msg);

// ---------- base64url ----------
const b64 = {
  enc: (buf) => {
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)),
};

// ---------- JWT (HS256) ----------
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signJWT(payload, secret, ttlSec) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = { ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSec };
  const h = b64.enc(enc.encode(JSON.stringify(header)));
  const p = b64.enc(enc.encode(JSON.stringify(body)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`${h}.${p}`));
  return `${h}.${p}.${b64.enc(sig)}`;
}
export async function verifyJWT(token, secret) {
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return null;
    const header = JSON.parse(new TextDecoder().decode(b64.dec(h)));
    if (header.alg !== 'HS256') return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64.dec(s), enc.encode(`${h}.${p}`));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64.dec(p)));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

// ---------- PBKDF2 密码哈希 ----------
const ITER = 120000;
function bytesToHex(b) { return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
function hexToBytes(h) { return Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16))); }
function constantTimeEqual(a = '', b = '') {
  const left = String(a); const right = String(b);
  let diff = left.length ^ right.length;
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i++) diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  return diff === 0;
}
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
  return `pbkdf2$${ITER}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}
export async function verifyPassword(password, stored) {
  try {
    const [scheme, iter, saltHex, hashHex] = stored.split('$');
    if (scheme !== 'pbkdf2') return false;
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: +iter, hash: 'SHA-256' }, key, 256);
    return constantTimeEqual(bytesToHex(new Uint8Array(bits)), hashHex);
  } catch { return false; }
}
export async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return bytesToHex(new Uint8Array(d));
}

// ---------- AES-GCM 加密 API Key（HKDF 派生，防彩虹表） ----------
async function aesKey(secret) {
  const hk = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('shuge-aes-gcm-v1'), info: enc.encode('api-key-encryption') },
    hk,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
export async function encryptText(plain, secret) {
  if (!plain) return '';
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(plain));
  const out = new Uint8Array(iv.length + ct.byteLength);
  out.set(iv, 0); out.set(new Uint8Array(ct), iv.length);
  let binary = '';
  for (let i = 0; i < out.length; i++) binary += String.fromCharCode(out[i]);
  return btoa(binary);
}
export async function decryptText(payload, secret) {
  if (!payload) return '';
  try {
    const raw = Uint8Array.from(atob(payload), c => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await aesKey(secret), raw.slice(12));
    return new TextDecoder().decode(pt);
  } catch { return ''; }
}

// ---------- 限流（D1 持久化优先，内存回退；解决多 isolate 绕过） ----------
const buckets = new Map();
const RULES = { auth: { limit: 20, window: 60000 }, api: { limit: 300, window: 60000 }, upload: { limit: 20, window: 60000 }, chat: { limit: 60, window: 60000 }, search: { limit: 100, window: 60000 } };
let cleanupArmed = false;
export async function rateLimit(c, group = 'api') {
  const rule = RULES[group] || RULES.api;
  const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const key = `${group}:${ip}`;
  const t = Date.now();
  // 优先用 D1 做分布式限流
  try {
    const db = c.get('db');
    if (db) {
      const row = await db.one(`
        INSERT INTO rate_limits (k, count, window_start) VALUES (?, 1, ?)
        ON CONFLICT(k) DO UPDATE SET
          count = CASE WHEN ? - window_start > ? THEN 1 ELSE count + 1 END,
          window_start = CASE WHEN ? - window_start > ? THEN ? ELSE window_start END
        RETURNING count, window_start
      `, key, t, t, rule.window, t, rule.window, t);
      if (row) {
        if (row.count > rule.limit) return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
        return null;
      }
    }
  } catch { /* 回退到内存 */ }
  // 内存回退（单 isolate）
  if (!cleanupArmed) {
    cleanupArmed = true;
    setTimeout(() => { const now = Date.now(); for (const [k, b] of buckets) if (now - b.start > 120000) buckets.delete(k); cleanupArmed = false; }, 60000);
  }
  let b = buckets.get(key);
  if (!b || t - b.start > rule.window) { b = { start: t, count: 0 }; buckets.set(key, b); }
  if (++b.count > rule.limit) return c.json({ error: '请求过于频繁，请稍后再试' }, 429);
  return null;
}
export async function checkRateLimit(c, group = 'api') { return rateLimit(c, group); }

export const now = () => new Date().toISOString();
export const requestId = () => `${Date.now().toString(36)}-${[...crypto.getRandomValues(new Uint8Array(4))].map(x => x.toString(16).padStart(2,'0')).join('')}`;
export function estimateTokens(text = '') {
  if (!text) return 0;
  let cjk = 0, other = 0;
  for (const ch of text) { if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(ch)) cjk++; else if (/\S/.test(ch)) other++; }
  return Math.ceil(cjk * 0.7 + other / 4);
}
let seq = 0;
export function uid(prefix = '') {
  seq = (seq + 1) % 1679616;
  const t = Date.now().toString(36);
  const r = [...crypto.getRandomValues(new Uint8Array(4))].map(x => x.toString(16).padStart(2, '0')).join('');
  return prefix ? `${prefix}_${t}${r}${seq.toString(36).padStart(4, '0')}` : `${t}${r}${seq.toString(36)}`;
}
export function safeJson(s, fb = {}) { try { return JSON.parse(s || ''); } catch { return fb; } }
