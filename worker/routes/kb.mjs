// 知识库系统（Cloudflare 版）
import { Hono } from 'hono';
import { uid, now, missing } from '../util.mjs';

export const app = new Hono();

export async function kbRole(db, userId, kbId) {
  if (await db.one('SELECT id FROM knowledge_bases WHERE id=? AND owner_id=?', kbId, userId)) return 'owner';
  const m = await db.one('SELECT role FROM knowledge_members WHERE kb_id=? AND user_id=?', kbId, userId);
  return m?.role || null;
}

async function kbStats(db, kbId) {
  const docs = await db.one(`SELECT COUNT(*) n, COALESCE(SUM(size_bytes),0) bytes, COALESCE(SUM(text_length),0) chars, COALESCE(SUM(chunk_count),0) chunks, COALESCE(SUM(qa_count),0) qa FROM documents WHERE kb_id=?`, kbId);
  const vectors = await db.one('SELECT COUNT(*) n FROM document_chunks WHERE kb_id=? AND embedding IS NOT NULL', kbId);
  return { documents: docs.n, bytes: docs.bytes, chars: docs.chars, chunks: docs.chunks, vectors: vectors.n, qa: docs.qa };
}

async function kbJson(db, kb, role) {
  const [members, tags, stats] = await Promise.all([
    db.all(`SELECT m.role, u.id, u.email, p.name, p.avatar FROM knowledge_members m JOIN users u ON u.id=m.user_id LEFT JOIN user_profiles p ON p.user_id=u.id WHERE m.kb_id=?`, kb.id),
    db.all(`SELECT t.id, t.name FROM knowledge_tags kt JOIN tags t ON t.id=kt.tag_id WHERE kt.kb_id=?`, kb.id),
    kbStats(db, kb.id),
  ]);
  return { ...kb, role, stats, members: members.map(m => ({ id: m.id, email: m.email, name: m.name || m.email.split('@')[0], avatar: m.avatar, role: m.role })), tags };
}

async function attachTags(db, kbId, tags) {
  await db.run('DELETE FROM knowledge_tags WHERE kb_id=?', kbId);
  for (const name of (Array.isArray(tags) ? tags : []).slice(0, 8)) {
    const t = String(name).trim();
    if (!t) continue;
    let tag = await db.one('SELECT id FROM tags WHERE name=?', t);
    if (!tag) { await db.insert('tags', { id: uid('tag'), name: t }); tag = await db.one('SELECT id FROM tags WHERE name=?', t); }
    await db.insert('knowledge_tags', { kb_id: kbId, tag_id: tag.id });
  }
}

app.get('/', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const list = await db.all(`SELECT DISTINCT kb.* FROM knowledge_bases kb LEFT JOIN knowledge_members m ON m.kb_id = kb.id AND m.user_id = ? WHERE kb.owner_id = ? OR m.user_id = ? ORDER BY kb.updated_at DESC`, user.id, user.id, user.id);
  // 并行获取角色与详情
  const roles = await Promise.all(list.map(kb => kbRole(db, user.id, kb.id)));
  const out = await Promise.all(list.map((kb, i) => kbJson(db, kb, roles[i])));
  return c.json({ list: out });
});

app.post('/', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const { name, description = '', icon = '📚', color = '#b5342b', tags = [] } = await c.req.json().catch(() => ({}));
  if (typeof name !== 'string' || !name.trim()) return c.json({ error: '知识库名称不能为空' }, 400);
  const id = uid('kb');
  await db.insert('knowledge_bases', { id, owner_id: user.id, name: name.trim().slice(0, 40), description: String(description).slice(0, 300), icon: String(icon).slice(0, 8), color: String(color).slice(0, 16), visibility: 'private', qa_count: 0, created_at: now(), updated_at: now() });
  await db.insert('knowledge_members', { kb_id: id, user_id: user.id, role: 'owner', joined_at: now() });
  await attachTags(db, id, tags);
  await db.insert('audit_logs', { id: uid('aud'), user_id: user.id, action: 'kb.create', target_type: 'kb', target_id: id, ip: '', meta: '{}', created_at: now() });
  return c.json({ kb: await kbJson(db, await db.one('SELECT * FROM knowledge_bases WHERE id=?', id), 'owner') });
});

// 中间件：加载 kb + 鉴权
async function loadKb(c, min = 'viewer') {
  const db = c.get('db'); const user = c.get('user');
  const kb = await db.one('SELECT * FROM knowledge_bases WHERE id=?', c.req.param('id'));
  if (!kb) throw missing('知识库不存在');
  const role = await kbRole(db, user.id, kb.id);
  if (!role) throw missing('知识库不存在或无权限');
  const order = { viewer: 0, editor: 1, owner: 2 };
  if (order[role] < order[min]) throw new Error('forbid');
  c.set('kb', kb); c.set('kbRole', role);
  return db;
}

app.get('/:id', async (c) => {
  const db = await loadKb(c);
  return c.json({ kb: await kbJson(db, c.get('kb'), c.get('kbRole')) });
});

app.put('/:id', async (c) => {
  const db = await loadKb(c, 'editor');
  const { name, description, icon, color, tags } = await c.req.json().catch(() => ({}));
  const patch = { updated_at: now() };
  if (name !== undefined) { if (typeof name !== 'string' || !name.trim()) return c.json({ error: '名称不能为空' }, 400); patch.name = name.trim().slice(0, 40); }
  if (description !== undefined) patch.description = String(description).slice(0, 300);
  if (icon !== undefined) patch.icon = String(icon).slice(0, 8);
  if (color !== undefined) patch.color = String(color).slice(0, 16);
  await db.update('knowledge_bases', c.req.param('id'), patch);
  if (Array.isArray(tags)) await attachTags(db, c.req.param('id'), tags);
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const db = await loadKb(c, 'owner');
  const kbId = c.req.param('id');
  // 删除文档对象存储 + Vector + R2
  const docs = await db.all('SELECT id, storage_key FROM documents WHERE kb_id=?', kbId);
  const { deleteDocVectors } = await import('../search.mjs');
  for (const d of docs) {
    const chunkIds = (await db.all('SELECT id FROM document_chunks WHERE document_id=?', d.id)).map(x => x.id);
    await deleteDocVectors(c.env, db, chunkIds);
    if (d.storage_key) await c.env.BUCKET.delete(d.storage_key).catch(() => {});
  }
  await db.run('DELETE FROM knowledge_bases WHERE id=?', kbId);
  return c.json({ ok: true });
});

// ---------- 成员 ----------
app.get('/:id/members', async (c) => {
  const db = await loadKb(c);
  return c.json({ members: (await kbJson(db, c.get('kb'), c.get('kbRole'))).members });
});
app.post('/:id/members', async (c) => {
  const db = await loadKb(c, 'owner');
  const { email, role = 'viewer' } = await c.req.json().catch(() => ({}));
  if (!['viewer', 'editor'].includes(role)) return c.json({ error: '成员角色只能是 viewer 或 editor' }, 400);
  const target = await db.one('SELECT id FROM users WHERE email=?', String(email || '').toLowerCase());
  if (!target) return c.json({ error: '用户不存在，请确认其已注册' }, 404);
  if (target.id === c.get('user').id) return c.json({ error: '不能添加自己' }, 400);
  const exists = await db.one('SELECT 1 x FROM knowledge_members WHERE kb_id=? AND user_id=?', c.req.param('id'), target.id);
  if (!exists) await db.insert('knowledge_members', { kb_id: c.req.param('id'), user_id: target.id, role, joined_at: now() });
  else await db.run('UPDATE knowledge_members SET role=? WHERE kb_id=? AND user_id=?', role, c.req.param('id'), target.id);
  return c.json({ ok: true });
});
app.put('/:id/members/:uid', async (c) => {
  const db = await loadKb(c, 'owner');
  const { role } = await c.req.json().catch(() => ({}));
  if (!['viewer', 'editor'].includes(role)) return c.json({ error: '无效角色' }, 400);
  await db.run('UPDATE knowledge_members SET role=? WHERE kb_id=? AND user_id=? AND role != ?', role, c.req.param('id'), c.req.param('uid'), 'owner');
  return c.json({ ok: true });
});
app.delete('/:id/members/:uid', async (c) => {
  const db = await loadKb(c, 'owner');
  const kb = c.get('kb');
  if (kb.owner_id === c.req.param('uid')) return c.json({ error: '不能移除所有者' }, 400);
  await db.run('DELETE FROM knowledge_members WHERE kb_id=? AND user_id=?', c.req.param('id'), c.req.param('uid'));
  return c.json({ ok: true });
});
