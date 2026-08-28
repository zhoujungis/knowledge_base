// 書閣 ShuGe — Cloudflare Pages Functions 入口
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { wrap } from './db.mjs';
import { HttpError, requestId, rateLimit } from './util.mjs';
import { authMiddleware } from './auth.mjs';
import { initPrompts } from './prompts.mjs';
import { app as authApp } from './auth.mjs';
import { app as kbApp } from './routes/kb.mjs';
import { app as docsApp } from './routes/docs.mjs';
import { app as chatApp } from './routes/chat.mjs';
import { app as adminApp } from './routes/admin.mjs';
import { app as manageApp } from './routes/manage.mjs';
import { initDemo } from './seed.mjs';

const app = new Hono();

let promptsReady = null;

// ---------- 全局中间件 ----------
const parseOrigins = (value) => String(value || '').split(',').map(x => x.trim()).filter(Boolean);
app.use('*', cors({
  origin: (origin, c) => {
    if (!origin) return undefined;
    const allowed = parseOrigins(c.env.ALLOWED_ORIGINS || c.env.PAGES_ORIGIN);
    // Same-origin browser requests do not need CORS. Unknown origins are denied.
    return allowed.includes(origin) ? origin : undefined;
  },
  allowHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Access-Token', 'X-Shuge-Bootstrap'],
  exposeHeaders: ['X-Request-Id'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: false,
  maxAge: 86400,
}));
app.use('*', async (c, next) => {
  const rid = requestId();
  c.set('requestId', rid);
  c.header('X-Request-Id', rid);
  c.set('db', wrap(c.env.DB));
  if (!promptsReady) promptsReady = initPrompts(c.get('db')).catch(e => console.error('[prompts]', e.message));
  else await promptsReady.catch(() => {});
  await next();
});

// ---------- 鉴权守卫 ----------
const authGuard = async (c, next) => {
  const user = await authMiddleware(c);
  if (!user) return c.json({ error: '未登录或会话已过期' }, 401);
  c.set('user', user);
  await next();
};
const adminGuard = async (c, next) => {
  if (c.get('user')?.role !== 'admin') return c.json({ error: '需要管理员权限' }, 403);
  await next();
};

// 无需登录：health / auth 路由
app.get('/api/health', (c) => c.json({ ok: true, name: '書閣 ShuGe', platform: 'cloudflare', version: '2.0.0', time: new Date().toISOString() }));
app.route('/api/auth', authApp);

// 登录保护
app.use('/api/kb/*', authGuard);
app.use('/api/docs/*', authGuard);
app.use('/api/chat/*', authGuard);
app.use('/api/manage/*', authGuard);
app.use('/api/manage/models/*', adminGuard);
app.use('/api/manage/prompts/*', adminGuard);
app.use('/api/manage/models', adminGuard);
app.use('/api/manage/prompts', adminGuard);
app.use('/api/admin/*', authGuard);
app.use('/api/admin/*', adminGuard);

// First-run bootstrap is deliberately separate from the admin namespace.
// It requires a deployment secret in production and is one-shot.
app.post('/api/bootstrap/init-demo', async (c) => {
  if (await rateLimit(c, 'auth')) return;
  const db = c.get('db');
  if (await db.one('SELECT id FROM users LIMIT 1')) return c.json({ error: '初始化已完成' }, 409);
  const supplied = c.req.header('x-shuge-bootstrap');
  const expected = c.env.BOOTSTRAP_TOKEN || (c.env.ENV === 'production' ? '' : 'local-seed');
  if (!expected || supplied !== expected) return c.json({ error: '无效的初始化令牌' }, 401);
  return c.json(await initDemo(c.env, db, c.executionCtx));
});

app.route('/api/kb', kbApp);
app.route('/api/docs', docsApp);
app.route('/api/chat', chatApp);
app.route('/api/manage', manageApp);
app.route('/api/admin', adminApp);

// 安全头
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

// SPA 回退：静态资源未命中的路径（如 /register、/knowledge/xxx）返回 index.html
app.notFound((c) => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith('/api')) return c.json({ error: '接口不存在' }, 404);
  return c.text('Not Found', 404);
});
app.onError((err, c) => {
  const rid = c.get('requestId') || '-';
  if (err instanceof HttpError) return c.json({ error: err.message, code: err.code, requestId: rid }, err.status);
  if (err?.message === 'forbid') return c.json({ error: '没有权限', requestId: rid }, 403);
  if (err?.message?.startsWith('missing')) return c.json({ error: err.message.split(':')[1] || '资源不存在', requestId: rid }, 404);
  if (err?.message?.includes('SHUGE_SECRET')) return c.json({ error: '服务器配置错误', requestId: rid }, 500);
  console.error(`[error:${rid}]`, err?.stack || err);
  const isProd = c.env?.ENV === 'production';
  return c.json({ error: isProd ? '服务器内部错误' : (err?.message || '服务器内部错误'), requestId: rid }, 500);
});

export default {
  fetch: app.fetch,
};
