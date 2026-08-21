// 用户系统（Cloudflare 版）：注册/登录/JWT/刷新/改密/忘记密码/邮箱验证/资料/API Keys
import { Hono } from 'hono';
import { uid, now, sha256, hashPassword, verifyPassword, signJWT, verifyJWT, authSecret, unauth, bad, forbid, missing, rateLimit } from './util.mjs';

const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const ACCESS_TTL = 2 * 3600;

export const app = new Hono();

// ---------- 中间件 ----------
export async function authMiddleware(c) {
  const h = c.req.header('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : c.req.query('token');
  if (!token) return null;
  const payload = await verifyJWT(token, authSecret(c.env));
  if (!payload) return null;
  const db = c.get('db');
  const user = await db.one('SELECT * FROM users WHERE id=?', payload.sub);
  if (!user || user.status !== 'active') return null;
  const prof = await db.one('SELECT name, avatar, title, bio, company FROM user_profiles WHERE user_id=?', user.id);
  return { id: user.id, email: user.email, role: user.role, name: prof?.name || user.email.split('@')[0], avatar: prof?.avatar || '', title: prof?.title || '' };
}

function publicUser(user, prof) {
  return { id: user.id, email: user.email, role: user.role, email_verified: !!user.email_verified, created_at: user.created_at, last_login_at: user.last_login_at, name: prof?.name || '', avatar: prof?.avatar || '', title: prof?.title || '', bio: prof?.bio || '', company: prof?.company || '' };
}

async function issueTokens(env, db, user, device = '', ip = '') {
  const access = await signJWT({ sub: user.id, role: user.role, email: user.email }, authSecret(env), ACCESS_TTL);
  const refresh = uid('rt') + crypto.randomUUID().replace(/-/g, '');
  await db.insert('sessions', { id: uid('sess'), user_id: user.id, refresh_hash: await sha256(refresh), device, ip, created_at: now(), expires_at: new Date(Date.now() + REFRESH_TTL_MS).toISOString() });
  return { access, refresh, expires_in: REFRESH_TTL_MS };
}

async function sendMail(db, to, kind, subject, body) {
  await db.insert('email_outbox', { id: uid('mail'), to_email: to, kind, subject, body, created_at: now() });
}
const code6 = () => String(Math.floor(100000 + Math.random() * 900000));

// 公开接口之外的路由要求登录
const PUBLIC = new Set(['/register', '/login', '/refresh', '/forgot-password', '/reset-password']);
app.use('*', async (c, next) => {
  // When this app is mounted at /api/auth, c.req.path keeps the mount prefix.
  // Normalize it so public auth endpoints (especially registration) are not
  // incorrectly rejected by the authenticated-route middleware.
  const path = c.req.path.replace(/^\/api\/auth(?=\/|$)/, '') || '/';
  if (PUBLIC.has(path.replace(/^\/+/, '/'))) return next();
  const user = await authMiddleware(c);
  if (!user) return c.json({ error: '未登录或会话已过期' }, 401);
  c.set('user', user);
  await next();
});

// ---------- 注册 ----------
app.post('/register', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const { email, password, name } = await c.req.json().catch(() => ({}));
  const db = c.get('db');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) return c.json({ error: '邮箱格式不正确' }, 400);
  if (!password || password.length < 8) return c.json({ error: '密码至少 8 位' }, 400);
  if (await db.one('SELECT id FROM users WHERE email=?', email.toLowerCase())) return c.json({ error: '该邮箱已注册' }, 400);
  const userCount = await db.one('SELECT COUNT(*) n FROM users');
  const id = uid('u_');
  await db.insert('users', { id, email: email.toLowerCase(), password_hash: await hashPassword(password), role: userCount.n === 0 ? 'admin' : 'user', status: 'active', email_verified: 0, created_at: now() });
  await db.insert('user_profiles', { user_id: id, name: name || email.split('@')[0], avatar: '', title: '', bio: '', company: '', updated_at: now() });
  const code = code6();
  await db.insert('password_resets', { id: uid('vr'), user_id: id, code_hash: await sha256('verify:' + code), expires_at: new Date(Date.now() + 30 * 60000).toISOString() });
  await sendMail(db, email, 'verify', '【書閣】验证你的邮箱', `你的邮箱验证码是：${code}（30 分钟内有效）。`);
  const user = await db.one('SELECT * FROM users WHERE id=?', id);
  const tokens = await issueTokens(c.env, db, user, c.req.header('user-agent') || '', c.req.header('cf-connecting-ip') || '');
  await db.insert('audit_logs', { id: uid('aud'), user_id: id, action: 'user.register', target_type: 'user', target_id: id, ip: c.req.header('cf-connecting-ip') || '', meta: '{}', created_at: now() });
  const prof = await db.one('SELECT * FROM user_profiles WHERE user_id=?', id);
  return c.json({ user: publicUser(user, prof), ...tokens });
});

// ---------- 登录 ----------
app.post('/login', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const { email, password } = await c.req.json().catch(() => ({}));
  const db = c.get('db');
  const user = await db.one('SELECT * FROM users WHERE email=?', (email || '').toLowerCase());
  if (!user || !(await verifyPassword(password || '', user.password_hash))) return c.json({ error: '邮箱或密码错误' }, 401);
  if (user.status !== 'active') return c.json({ error: '账号已被停用' }, 403);
  await db.update('users', user.id, { last_login_at: now() });
  const tokens = await issueTokens(c.env, db, user, c.req.header('user-agent') || '', c.req.header('cf-connecting-ip') || '');
  await db.insert('audit_logs', { id: uid('aud'), user_id: user.id, action: 'user.login', target_type: 'user', target_id: user.id, ip: c.req.header('cf-connecting-ip') || '', meta: '{}', created_at: now() });
  const prof = await db.one('SELECT * FROM user_profiles WHERE user_id=?', user.id);
  return c.json({ user: publicUser(user, prof), ...tokens });
});

// ---------- 刷新 Token（轮换） ----------
app.post('/refresh', async (c) => {
  const { refresh } = await c.req.json().catch(() => ({}));
  const db = c.get('db');
  const sess = await db.one('SELECT * FROM sessions WHERE refresh_hash=? AND revoked_at IS NULL', await sha256(refresh || ''));
  if (!sess || new Date(sess.expires_at) < new Date()) return c.json({ error: '刷新令牌无效，请重新登录' }, 401);
  const user = await db.one('SELECT * FROM users WHERE id=?', sess.user_id);
  if (!user || user.status !== 'active') return c.json({ error: '账号不可用' }, 401);
  await db.update('sessions', sess.id, { revoked_at: now() });
  const tokens = await issueTokens(c.env, db, user, sess.device, c.req.header('cf-connecting-ip') || '');
  const prof = await db.one('SELECT * FROM user_profiles WHERE user_id=?', user.id);
  return c.json({ user: publicUser(user, prof), ...tokens });
});

// ---------- 退出 ----------
app.post('/logout', async (c) => {
  const { refresh } = await c.req.json().catch(() => ({}));
  const db = c.get('db');
  if (refresh) {
    const s = await db.one('SELECT id FROM sessions WHERE refresh_hash=?', await sha256(refresh));
    if (s) await db.update('sessions', s.id, { revoked_at: now() });
  }
  return c.json({ ok: true });
});

// ---------- 当前用户 ----------
app.get('/me', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const full = await db.one('SELECT * FROM users WHERE id=?', user.id);
  const prof = await db.one('SELECT * FROM user_profiles WHERE user_id=?', user.id);
  const sessions = await db.all('SELECT COUNT(*) n FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at > ?', user.id, now());
  return c.json({ user: publicUser(full, prof), session_count: sessions[0]?.n || 0 });
});

// ---------- 修改密码 ----------
app.post('/change-password', async (c) => {
  const { old_password, new_password } = await c.req.json().catch(() => ({}));
  if (!new_password || new_password.length < 8) return c.json({ error: '新密码至少 8 位' }, 400);
  const db = c.get('db'); const user = c.get('user');
  const full = await db.one('SELECT * FROM users WHERE id=?', user.id);
  if (!(await verifyPassword(old_password || '', full.password_hash))) return c.json({ error: '原密码错误' }, 400);
  await db.update('users', user.id, { password_hash: await hashPassword(new_password) });
  await db.run('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', now(), user.id);
  return c.json({ ok: true });
});

// ---------- 忘记密码 / 重置 ----------
app.post('/forgot-password', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const { email } = await c.req.json().catch(() => ({}));
  const db = c.get('db');
  const user = await db.one('SELECT * FROM users WHERE email=?', (email || '').toLowerCase());
  if (user) {
    const code = code6();
    await db.insert('password_resets', { id: uid('pr'), user_id: user.id, code_hash: await sha256('reset:' + code), expires_at: new Date(Date.now() + 15 * 60000).toISOString() });
    await sendMail(db, email, 'reset', '【書閣】重置密码', `你的重置验证码是：${code}（15 分钟内有效）。`);
  }
  return c.json({ ok: true, message: '如果邮箱存在，验证码已发送' });
});
app.post('/reset-password', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const { email, code, new_password } = await c.req.json().catch(() => ({}));
  if (!/^[0-9]{6}$/.test(code || '')) return c.json({ error: '验证码格式错误' }, 400);
  if (!new_password || new_password.length < 8) return c.json({ error: '新密码至少 8 位' }, 400);
  const db = c.get('db');
  const user = await db.one('SELECT * FROM users WHERE email=?', (email || '').toLowerCase());
  if (!user) return c.json({ error: '验证码错误或已过期' }, 400);
  const rec = await db.one('SELECT * FROM password_resets WHERE user_id=? AND used_at IS NULL AND code_hash=? AND expires_at > ?', user.id, await sha256('reset:' + code), now());
  if (!rec) return c.json({ error: '验证码错误或已过期' }, 400);
  await db.update('password_resets', rec.id, { used_at: now() });
  await db.update('users', user.id, { password_hash: await hashPassword(new_password), email_verified: 1 });
  await db.run('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', now(), user.id);
  return c.json({ ok: true });
});

// ---------- 邮箱验证 ----------
app.post('/verify-email', async (c) => {
  const { code } = await c.req.json().catch(() => ({}));
  if (!/^[0-9]{6}$/.test(code || '')) return c.json({ error: '验证码格式错误' }, 400);
  const db = c.get('db'); const user = c.get('user');
  const rec = await db.one('SELECT * FROM password_resets WHERE user_id=? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1', user.id, now());
  if (!rec || rec.code_hash !== await sha256('verify:' + code)) return c.json({ error: '验证码错误或已过期' }, 400);
  await db.update('password_resets', rec.id, { used_at: now() });
  await db.update('users', user.id, { email_verified: 1 });
  return c.json({ ok: true });
});
app.post('/resend-verify', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const db = c.get('db'); const user = c.get('user');
  const full = await db.one('SELECT * FROM users WHERE id=?', user.id);
  const code = code6();
  await db.insert('password_resets', { id: uid('vr'), user_id: user.id, code_hash: await sha256('verify:' + code), expires_at: new Date(Date.now() + 30 * 60000).toISOString() });
  await sendMail(db, full.email, 'verify', '【書閣】验证你的邮箱', `你的邮箱验证码是：${code}（30 分钟内有效）。`);
  return c.json({ ok: true });
});

// ---------- 资料 / 头像 ----------
app.put('/profile', async (c) => {
  const { name, avatar, title, bio, company } = await c.req.json().catch(() => ({}));
  if (avatar && avatar.length > 512 * 1024) return c.json({ error: '头像过大（上限 512KB）' }, 400);
  if (avatar && !avatar.startsWith('data:image/')) return c.json({ error: '头像必须是图片' }, 400);
  const db = c.get('db'); const user = c.get('user');
  const patch = { updated_at: now() };
  if (name !== undefined) patch.name = String(name).slice(0, 40);
  if (avatar !== undefined) patch.avatar = avatar;
  if (title !== undefined) patch.title = String(title).slice(0, 60);
  if (bio !== undefined) patch.bio = String(bio).slice(0, 300);
  if (company !== undefined) patch.company = String(company).slice(0, 60);
  await db.update('user_profiles', user.id, patch, 'user_id');
  const full = await db.one('SELECT * FROM users WHERE id=?', user.id);
  const prof = await db.one('SELECT * FROM user_profiles WHERE user_id=?', user.id);
  return c.json({ user: publicUser(full, prof) });
});

// ---------- 收件箱（模拟邮件） ----------
app.get('/mailbox', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const mails = await db.all('SELECT id, kind, subject, body, created_at FROM email_outbox WHERE to_email=? ORDER BY created_at DESC LIMIT 30', user.email);
  return c.json({ mails });
});

// ---------- API Keys ----------
app.get('/api-keys', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const keys = await db.all('SELECT id, name, key_prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys WHERE user_id=? ORDER BY created_at DESC', user.id);
  return c.json({ keys });
});
app.post('/api-keys', async (c) => {
  if (rateLimit(c, 'auth')) return;
  const { name } = await c.req.json().catch(() => ({}));
  const db = c.get('db'); const user = c.get('user');
  const raw = 'sg_' + crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await db.insert('api_keys', { id: uid('ak'), user_id: user.id, name: String(name || 'default').slice(0, 40), key_prefix: raw.slice(0, 10), key_hash: await sha256(raw), scopes: '["read","write"]', created_at: now() });
  return c.json({ key: raw, note: '密钥仅显示一次，请妥善保存' });
});
app.delete('/api-keys/:id', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const k = await db.one('SELECT * FROM api_keys WHERE id=? AND user_id=?', c.req.param('id'), user.id);
  if (!k) return c.json({ error: '资源不存在' }, 404);
  await db.update('api_keys', k.id, { revoked_at: now() });
  return c.json({ ok: true });
});
