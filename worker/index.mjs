// 書閣 ShuGe — Cloudflare Worker 入口
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import INDEX_HTML from '../frontend/dist/index.html';
import { wrap } from './db.mjs';
import { HttpError, unauth, forbid, missing } from './util.mjs';
import { authMiddleware } from './auth.mjs';
import { initPrompts } from './prompts.mjs';
import { processQueue } from './pipeline.mjs';
import { app as authApp } from './auth.mjs';
import { app as kbApp } from './routes/kb.mjs';
import { app as docsApp } from './routes/docs.mjs';
import { app as chatApp } from './routes/chat.mjs';
import { app as adminApp } from './routes/admin.mjs';
import { app as manageApp } from './routes/manage.mjs';

const app = new Hono();

let promptsReady = null;

// ---------- 全局中间件 ----------
app.use('*', cors({ origin: '*', allowHeaders: ['Content-Type', 'Authorization', 'X-Access-Token'], allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }));
app.use('*', async (c, next) => {
  c.set('db', wrap(c.env.DB));
  if (!promptsReady) promptsReady = initPrompts(c.get('db')).catch(e => console.error('[prompts]', e.message));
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
app.use('/api/admin/*', authGuard);
app.use('/api/admin/*', adminGuard);

app.route('/api/kb', kbApp);
app.route('/api/docs', docsApp);
app.route('/api/chat', chatApp);
app.route('/api/manage', manageApp);
app.route('/api/admin', adminApp);

// SPA 回退：静态资源未命中的路径（如 /register、/knowledge/xxx）返回 index.html
app.notFound((c) => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith('/api')) return c.json({ error: '接口不存在' }, 404);
  return c.html(INDEX_HTML);
});
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, code: err.code }, err.status);
  if (err?.message === 'forbid') return c.json({ error: '没有权限' }, 403);
  if (err?.message?.startsWith('missing')) return c.json({ error: err.message.split(':')[1] || '资源不存在' }, 404);
  console.error('[error]', err);
  return c.json({ error: '服务器内部错误' }, 500);
});

export default {
  fetch: app.fetch,
  // ---------- Queue 消费者：文档处理流水线 ----------
  async queue(batch, env, ctx) {
    const db = wrap(env.DB);
    await processQueue(env, db, batch);
  },
};