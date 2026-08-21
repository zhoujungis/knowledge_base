// 管理后台（Cloudflare 版）
import { Hono } from 'hono';
import { uid, now } from '../util.mjs';

export const app = new Hono();

app.get('/dashboard', async (c) => {
  const db = c.get('db');
  const today = new Date().toISOString().slice(0, 10);
  const todayUse = await db.one(`SELECT COALESCE(SUM(input_tokens),0) it, COALESCE(SUM(output_tokens),0) ot, COALESCE(SUM(requests),0) req, COALESCE(SUM(cost_usd),0) cost FROM ai_usage WHERE date=?`, today);
  const stats = {
    users: (await db.one('SELECT COUNT(*) n FROM users')).n,
    users_today: (await db.one('SELECT COUNT(*) n FROM users WHERE created_at >= ?', today)).n,
    kbs: (await db.one('SELECT COUNT(*) n FROM knowledge_bases')).n,
    documents: (await db.one('SELECT COUNT(*) n FROM documents')).n,
    chunks: (await db.one('SELECT COUNT(*) n FROM document_chunks')).n,
    vectors: (await db.one('SELECT COUNT(*) n FROM document_chunks WHERE embedding IS NOT NULL')).n,
    storage_bytes: (await db.one('SELECT COALESCE(SUM(size_bytes),0) b FROM documents')).b,
    ai_requests_today: todayUse.req, input_tokens_today: todayUse.it, output_tokens_today: todayUse.ot, cost_today: todayUse.cost,
  };
  const trend = [];
  for (let i = 13; i >= 0; i--) {
    const date = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const row = await db.one('SELECT COALESCE(SUM(requests),0) req, COALESCE(SUM(cost_usd),0) cost, COALESCE(SUM(input_tokens),0) it, COALESCE(SUM(output_tokens),0) ot FROM ai_usage WHERE date=?', date);
    const docs = await db.one('SELECT COUNT(*) n FROM documents WHERE created_at >= ? AND created_at < ?', date, new Date(new Date(date).getTime() + 864e5).toISOString());
    trend.push({ date: date.slice(5), requests: row.req, cost: +row.cost.toFixed(4), tokens: row.it + row.ot, documents: docs.n });
  }
  const recentUsers = await db.all('SELECT u.id, u.email, u.role, u.status, u.created_at, p.name FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY u.created_at DESC LIMIT 8');
  const runningTasks = await db.all(`SELECT t.*, d.name doc_name FROM document_tasks t JOIN documents d ON d.id=t.document_id WHERE t.status IN ('running','pending') ORDER BY t.created_at DESC LIMIT 10`);
  return c.json({ stats, trend, recentUsers, runningTasks });
});

app.get('/users', async (c) => {
  const db = c.get('db');
  const q = c.req.query('q') ? `%${c.req.query('q')}%` : null;
  const list = await db.all(`
    SELECT u.id, u.email, u.role, u.status, u.email_verified, u.created_at, u.last_login_at, p.name, p.title,
      (SELECT COUNT(*) FROM knowledge_bases kb WHERE kb.owner_id=u.id) kb_count,
      (SELECT COUNT(*) FROM ai_requests r WHERE r.user_id=u.id) req_count
    FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
    ${q ? 'WHERE u.email LIKE ? OR p.name LIKE ?' : ''}
    ORDER BY u.created_at DESC`, ...(q ? [q, q] : []));
  return c.json({ list });
});

app.put('/users/:id', async (c) => {
  const db = c.get('db'); const me = c.get('user');
  const user = await db.one('SELECT * FROM users WHERE id=?', c.req.param('id'));
  if (!user) return c.json({ error: '资源不存在' }, 404);
  const body = await c.req.json().catch(() => ({}));
  if (user.id === me.id && (body.status === 'disabled' || (body.role && body.role !== 'admin'))) return c.json({ error: '不能对自己执行该操作' }, 400);
  const patch = {};
  if (body.status && ['active', 'disabled'].includes(body.status)) patch.status = body.status;
  if (body.role && ['admin', 'user'].includes(body.role)) patch.role = body.role;
  if (Object.keys(patch).length) await db.update('users', user.id, patch);
  if (patch.status === 'disabled') await db.run('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL', now(), user.id);
  await db.insert('audit_logs', { id: uid('aud'), user_id: me.id, action: `admin.user_${Object.keys(patch).join('_')}`, target_type: 'user', target_id: user.id, ip: '', meta: JSON.stringify(patch), created_at: now() });
  return c.json({ ok: true });
});

app.get('/knowledge', async (c) => {
  const db = c.get('db');
  const list = await db.all(`
    SELECT kb.*, u.email owner_email, p.name owner_name,
      (SELECT COUNT(*) FROM documents d WHERE d.kb_id=kb.id) doc_count,
      (SELECT COUNT(*) FROM document_chunks ch WHERE ch.kb_id=kb.id) chunk_count
    FROM knowledge_bases kb JOIN users u ON u.id=kb.owner_id LEFT JOIN user_profiles p ON p.user_id=u.id
    ORDER BY kb.created_at DESC`);
  return c.json({ list });
});

app.get('/documents', async (c) => {
  const db = c.get('db');
  const status = c.req.query('status');
  let sql = 'SELECT d.*, kb.name kb_name, u.email FROM documents d JOIN knowledge_bases kb ON kb.id=d.kb_id JOIN users u ON u.id=d.user_id';
  const p = [];
  if (status) { sql += ' WHERE d.status=?'; p.push(status); }
  sql += ' ORDER BY d.created_at DESC LIMIT 300';
  return c.json({ list: await db.all(sql, ...p) });
});

app.get('/tasks', async (c) => {
  const db = c.get('db');
  const status = c.req.query('status');
  let sql = 'SELECT t.*, d.name doc_name, d.type doc_type FROM document_tasks t JOIN documents d ON d.id=t.document_id';
  const p = [];
  if (status) { sql += ' WHERE t.status=?'; p.push(status); }
  sql += ' ORDER BY t.created_at DESC LIMIT 200';
  return c.json({ list: await db.all(sql, ...p) });
});

app.post('/tasks/:id/retry', async (c) => {
  const db = c.get('db');
  const task = await db.one('SELECT * FROM document_tasks WHERE id=?', c.req.param('id'));
  if (!task) return c.json({ error: '资源不存在' }, 404);
  if (task.status !== 'failed') return c.json({ error: '只有失败任务可重试' }, 400);
  await db.update('document_tasks', task.id, { status: 'pending', attempts: 0, error: '', stage: '等待重试' });
  await db.update('documents', task.document_id, { status: 'queued', error: '' });
  await c.env.QUEUE.send({ documentId: task.document_id });
  return c.json({ ok: true });
});

app.get('/ai-usage', async (c) => {
  const db = c.get('db');
  const days = Math.min(60, +c.req.query('days') || 14);
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const row = await db.one('SELECT COALESCE(SUM(requests),0) req, COALESCE(SUM(input_tokens),0) it, COALESCE(SUM(output_tokens),0) ot, COALESCE(SUM(cost_usd),0) cost FROM ai_usage WHERE date=?', date);
    daily.push({ date: date.slice(5), requests: row.req, input_tokens: row.it, output_tokens: row.ot, cost: +row.cost.toFixed(4) });
  }
  const totals = daily.reduce((a, x) => ({ requests: a.requests + x.requests, input: a.input + x.input_tokens, output: a.output + x.output_tokens, cost: +(a.cost + x.cost).toFixed(4) }), { requests: 0, input: 0, output: 0, cost: 0 });
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const byModel = await db.all(`
    SELECT COALESCE(m.name, '（已删除模型）') model, a.kind, SUM(a.requests) req, SUM(a.input_tokens) it, SUM(a.output_tokens) ot, SUM(a.cost_usd) cost
    FROM ai_usage a LEFT JOIN ai_models m ON m.id=a.model_id
    WHERE a.date >= ? GROUP BY a.model_id, a.kind ORDER BY req DESC`, since.slice(0, 10));
  const byUser = await db.all(`
    SELECT COALESCE(u.email, '匿名') email, COUNT(*) req, COALESCE(SUM(r.total_tokens),0) tokens
    FROM ai_requests r LEFT JOIN users u ON u.id=r.user_id
    WHERE r.created_at >= ? GROUP BY r.user_id ORDER BY req DESC LIMIT 10`, since);
  const recent = await db.all(`
    SELECT r.*, m.name model_name, u.email FROM ai_requests r
    LEFT JOIN ai_models m ON m.id=r.model_id LEFT JOIN users u ON u.id=r.user_id
    ORDER BY r.created_at DESC LIMIT 30`);
  return c.json({ daily, totals, byModel, byUser, recent });
});

app.get('/logs', async (c) => {
  const db = c.get('db');
  const limit = Math.min(500, +c.req.query('limit') || 100) | 0;
  const list = await db.all(`SELECT a.*, u.email FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT ${limit}`);
  return c.json({ list });
});

app.get('/search-logs', async (c) => {
  const db = c.get('db');
  return c.json({ list: await db.all('SELECT s.*, u.email FROM search_logs s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 100') });
});

app.get('/settings', async (c) => {
  const db = c.get('db');
  const rows = await db.all('SELECT * FROM system_settings');
  return c.json({ settings: Object.fromEntries(rows.map(r => [r.key, r.value])) });
});
app.put('/settings', async (c) => {
  const db = c.get('db');
  const body = await c.req.json().catch(() => ({}));
  for (const [k, v] of Object.entries(body)) {
    if (!/^[a-z_.]{2,40}$/.test(k)) continue;
    const exists = await db.one('SELECT key FROM system_settings WHERE key=?', k);
    if (exists) await db.run('UPDATE system_settings SET value=?, updated_at=? WHERE key=?', String(v), now(), k);
    else await db.run('INSERT INTO system_settings (key, value, updated_at) VALUES (?,?,?)', k, String(v), now());
  }
  return c.json({ ok: true });
});

// ---------- 初始化演示数据（部署后调用一次） ----------
app.post('/init-demo', async (c) => {
  const db = c.get('db');
  const { initDemo } = await import('../seed.mjs');
  const result = await initDemo(c.env, db);
  return c.json(result);
});
