// API 客户端：自动带 Token、401 时刷新 Token 并重放请求
let accessToken = localStorage.getItem('sg_access') || '';
let refreshToken = localStorage.getItem('sg_refresh') || '';
let refreshPromise = null;
const onLogoutCbs = new Set();
const PUBLIC_AUTH_PATHS = new Set([
  '/auth/register',
  '/auth/login',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
]);

export function setTokens(access, refresh) {
  accessToken = access || ''; refreshToken = refresh || '';
  if (access) localStorage.setItem('sg_access', access); else localStorage.removeItem('sg_access');
  if (refresh) localStorage.setItem('sg_refresh', refresh); else localStorage.removeItem('sg_refresh');
}
export const getAccess = () => accessToken;
export function onLogout(cb) { onLogoutCbs.add(cb); return () => onLogoutCbs.delete(cb); }
export function logoutLocal() {
  setTokens('', '');
  onLogoutCbs.forEach(cb => cb());
}

async function doRefresh() {
  if (!refreshToken) throw new Error('no refresh token');
  const res = await fetch('/api/auth/refresh', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh: refreshToken }),
  });
  if (!res.ok) throw new Error('refresh failed');
  const data = await res.json();
  setTokens(data.access, data.refresh);
  return data;
}

export async function api(path, { method = 'GET', body, form, raw = false } = {}) {
  const headers = {};
  const isPublicAuthRequest = PUBLIC_AUTH_PATHS.has(path);
  if (accessToken && !isPublicAuthRequest) headers.Authorization = `Bearer ${accessToken}`;
  let payload;
  if (form) { payload = form; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res = await fetch(`/api${path}`, { method, headers, body: payload });
  if (res.status === 401 && refreshToken && !isPublicAuthRequest) {
    refreshPromise = refreshPromise || doRefresh().finally(() => { refreshPromise = null; });
    try {
      await refreshPromise;
      headers.Authorization = `Bearer ${accessToken}`;
      res = await fetch(`/api${path}`, { method, headers, body: payload });
    } catch { logoutLocal(); throw new ApiError('会话已过期，请重新登录', 401); }
  }
  if (res.status === 401 && !isPublicAuthRequest) logoutLocal();
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `请求失败 (${res.status})`, res.status, data.code);
  return data;
}

// SSE 流式 POST：逐事件回调 onEvent(name, data)，支持 AbortSignal
export async function streamPost(path, body, onEvent, { signal } = {}) {
  // 若已过期，先尝试刷新
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const headers = { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) };
  let res = await fetch(`/api${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
  // 401 时尝试刷新后重放一次（流式也需要）
  if (res.status === 401 && refreshToken) {
    try {
      refreshPromise = refreshPromise || doRefresh().finally(() => { refreshPromise = null; });
      await refreshPromise;
      headers.Authorization = `Bearer ${accessToken}`;
      res = await fetch(`/api${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch { logoutLocal(); }
  }
  if (res.status === 401) logoutLocal();
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(err.error || `流式请求失败 (${res.status})`, res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    if (signal?.aborted) { try { await reader.cancel(); } catch {} throw new DOMException('Aborted', 'AbortError'); }
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx); buf = buf.slice(idx + 2);
      let ev = 'message', data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) ev = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (data) { try { onEvent(ev, JSON.parse(data)); } catch { /* skip */ } }
    }
  }
  buf += dec.decode();
  if (buf.trim()) {
    let ev = 'message'; let data = '';
    for (const line of buf.split('\n')) { if (line.startsWith('event:')) ev = line.slice(6).trim(); else if (line.startsWith('data:')) data += line.slice(5).trim(); }
    if (data) { try { onEvent(ev, JSON.parse(data)); } catch { /* ignore malformed trailing frame */ } }
  }
}

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export const fmtBytes = (n) => {
  if (!n && n !== 0) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
};
export const fmtNum = (n) => (n ?? 0).toLocaleString('zh-CN');
export const fmtDate = (iso) => iso ? new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtDateFull = (iso) => iso ? new Date(iso).toLocaleString('zh-CN') : '—';
export const timeAgo = (iso) => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' 天前';
  return new Date(iso).toLocaleDateString('zh-CN');
};
