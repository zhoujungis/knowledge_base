// 文档系统（Cloudflare 版）：R2 存储 + Queue 投递
import { Hono } from 'hono';
import { uid, now, safeJson, bad, missing } from '../util.mjs';
import { FILE_TYPES, MAX_FILE_SIZE } from '../parsers.mjs';
import { kbRole } from './kb.mjs';
import { summarize, getChatModel } from '../ai.mjs';
import { deleteDocVectors } from '../search.mjs';

export const app = new Hono();

export async function enqueueDoc(env, db, documentId, reindex = false) {
  if (reindex) {
    const chunkIds = (await db.all('SELECT id FROM document_chunks WHERE document_id=?', documentId)).map(x => x.id);
    await deleteDocVectors(env, db, chunkIds);
    await db.run('DELETE FROM document_chunks WHERE document_id=?', documentId);
    await db.update('documents', documentId, { status: 'queued', error: '', chunk_count: 0, text_length: 0, completed_at: null, updated_at: now() });
  }
  await db.insert('document_tasks', { id: uid('task'), document_id: documentId, queue_msg_id: '', type: 'ingest', status: 'pending', stage: '排队中', progress: 0, attempts: 0, max_attempts: 3, error: '', created_at: now() });
  await env.QUEUE.send({ documentId });
}

async function docJson(db, d) {
  const task = await db.one('SELECT id, status, stage, progress, attempts, max_attempts, error, started_at, finished_at FROM document_tasks WHERE document_id=? ORDER BY created_at DESC LIMIT 1', d.id);
  const kb = await db.one('SELECT name, icon, color FROM knowledge_bases WHERE id=?', d.kb_id);
  return { ...d, task, kb_name: kb?.name, kb_icon: kb?.icon };
}

async function requireDoc(c, min = 'viewer') {
  const db = c.get('db'); const user = c.get('user');
  const doc = await db.one('SELECT * FROM documents WHERE id=?', c.req.param('id'));
  if (!doc) throw missing();
  const role = await kbRole(db, user.id, doc.kb_id);
  if (!role) throw missing('知识库不存在或无权限');
  if (min === 'editor' && role === 'viewer') throw new Error('forbid');
  c.set('doc', doc); c.set('kbRole', role);
  return db;
}

// ---------- 上传（multipart → R2） ----------
app.post('/upload', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const body = await c.req.parseBody();
  const kbId = body.kb_id;
  if (!kbId || !['owner', 'editor'].includes(await kbRole(db, user.id, kbId) || '')) return c.json({ error: '需要知识库编辑权限' }, 403);
  const file = body.file;
  if (!file || typeof file === 'string') return c.json({ error: '未收到文件' }, 400);
  if (file.size > MAX_FILE_SIZE) return c.json({ error: '文件超过大小限制（50MB）' }, 413);
  const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
  const type = Object.keys(FILE_TYPES).find(t => FILE_TYPES[t].ext === ext);
  if (!type) return c.json({ error: `不支持的文件格式 ${ext}` }, 400);
  const id = uid('doc');
  const storageKey = `${kbId}/${id}${ext}`;
  await c.env.BUCKET.put(storageKey, file.stream(), { httpMetadata: { contentType: file.type || FILE_TYPES[type].mime } });
  await db.insert('documents', {
    id, kb_id: kbId, user_id: user.id, name: file.name.slice(0, 200), type, source: 'file', source_url: '',
    storage_key: storageKey, size_bytes: file.size, mime: FILE_TYPES[type].mime, status: 'queued', error: '', meta: '{}', created_at: now(), updated_at: now(),
  });
  await db.insert('document_versions', { id: uid('dv'), document_id: id, version: 1, storage_key: storageKey, note: '初始上传', user_id: user.id, created_at: now() });
  await enqueueDoc(c.env, db, id);
  await db.run('UPDATE knowledge_bases SET updated_at=? WHERE id=?', now(), kbId);
  await db.insert('audit_logs', { id: uid('aud'), user_id: user.id, action: 'doc.upload', target_type: 'document', target_id: id, ip: c.req.header('cf-connecting-ip') || '', meta: JSON.stringify({ name: file.name, size: file.size }), created_at: now() });
  return c.json({ document: await docJson(db, await db.one('SELECT * FROM documents WHERE id=?', id)) });
});

// ---------- URL 导入 ----------
app.post('/import-url', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const { kb_id: kbId, url } = await c.req.json().catch(() => ({}));
  if (!kbId || !['owner', 'editor'].includes(await kbRole(db, user.id, kbId) || '')) return c.json({ error: '需要知识库编辑权限' }, 403);
  if (!/^https?:\/\//i.test(url || '')) return c.json({ error: 'URL 必须以 http(s) 开头' }, 400);
  const kind = /youtube\.com|youtu\.be/.test(url) ? 'youtube' : /github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(url) ? 'github' : 'url';
  const id = uid('doc');
  await db.insert('documents', { id, kb_id: kbId, user_id: user.id, name: url.slice(0, 120), type: 'html', source: kind, source_url: url, storage_key: '', size_bytes: 0, mime: 'text/html', status: 'queued', error: '', meta: '{}', created_at: now(), updated_at: now() });
  await enqueueDoc(c.env, db, id);
  await db.run('UPDATE knowledge_bases SET updated_at=? WHERE id=?', now(), kbId);
  return c.json({ document: await docJson(db, await db.one('SELECT * FROM documents WHERE id=?', id)) });
});

// ---------- 列表 ----------
app.get('/', async (c) => {
  const db = c.get('db'); const user = c.get('user');
  const { kb_id: kbId, status } = c.req.query();
  let sql = `SELECT d.* FROM documents d JOIN knowledge_bases kb ON kb.id = d.kb_id LEFT JOIN knowledge_members m ON m.kb_id = kb.id AND m.user_id = ? WHERE (kb.owner_id = ? OR m.user_id IS NOT NULL)`;
  const params = [user.id, user.id];
  if (kbId) { sql += ' AND d.kb_id = ?'; params.push(kbId); }
  if (status) { sql += ' AND d.status = ?'; params.push(status); }
  sql += ' ORDER BY d.created_at DESC LIMIT 500';
  const list = await db.all(sql, ...params);
  const out = [];
  for (const d of list) out.push(await docJson(db, d));
  return c.json({ list: out });
});

app.get('/:id', async (c) => {
  const db = await requireDoc(c);
  const versions = await db.all('SELECT id, version, note, created_at FROM document_versions WHERE document_id=? ORDER BY version DESC', c.req.param('id'));
  return c.json({ document: await docJson(db, c.get('doc')), versions });
});

app.get('/:id/status', async (c) => {
  const db = await requireDoc(c);
  const doc = await db.one('SELECT id, status, error FROM documents WHERE id=?', c.req.param('id'));
  const task = await db.one('SELECT * FROM document_tasks WHERE document_id=? ORDER BY created_at DESC LIMIT 1', c.req.param('id'));
  return c.json({
    doc, task,
    steps: [
      { key: 'upload', label: '上传', done: true },
      { key: 'parse', label: '解析', done: (task?.progress ?? 0) >= 22 },
      { key: 'chunk', label: '分块', done: (task?.progress ?? 0) >= 50 },
      { key: 'embed', label: '向量化', done: (task?.progress ?? 0) >= 90 },
      { key: 'index', label: '索引', done: doc?.status === 'completed' },
    ],
  });
});

app.get('/:id/tasks', async (c) => {
  const db = await requireDoc(c);
  const tasks = await db.all('SELECT * FROM document_tasks WHERE document_id=? ORDER BY created_at DESC', c.req.param('id'));
  let logs = [];
  if (tasks.length) logs = await db.all(`SELECT * FROM document_task_logs WHERE task_id IN (${tasks.map(() => '?').join(',')}) ORDER BY created_at`, ...tasks.map(t => t.id));
  return c.json({ tasks, logs });
});

app.get('/:id/chunks', async (c) => {
  const db = await requireDoc(c);
  const page = Math.max(1, +c.req.query('page') || 1), limit = Math.min(50, +c.req.query('limit') || 20);
  const total = await db.one('SELECT COUNT(*) n FROM document_chunks WHERE document_id=?', c.req.param('id'));
  const list = await db.all('SELECT id, chunk_index, content, title_path, page, chapter, section, token_count FROM document_chunks WHERE document_id=? ORDER BY chunk_index LIMIT ? OFFSET ?', c.req.param('id'), limit, (page - 1) * limit);
  return c.json({ list, total: total.n, page, pages: Math.ceil(total.n / limit) });
});

app.post('/:id/reprocess', async (c) => {
  const db = await requireDoc(c, 'editor');
  const running = await db.one(`SELECT id FROM document_tasks WHERE document_id=? AND status='running'`, c.req.param('id'));
  if (running) return c.json({ error: '文档正在处理中' }, 400);
  await enqueueDoc(c.env, db, c.req.param('id'), true);
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const db = await requireDoc(c, 'editor');
  const doc = c.get('doc');
  const chunkIds = (await db.all('SELECT id FROM document_chunks WHERE document_id=?', doc.id)).map(x => x.id);
  await deleteDocVectors(c.env, db, chunkIds);
  if (doc.storage_key) await c.env.BUCKET.delete(doc.storage_key);
  await db.run('DELETE FROM documents WHERE id=?', doc.id);
  return c.json({ ok: true });
});

// ---------- 摘要 ----------
app.post('/:id/summary', async (c) => {
  const db = await requireDoc(c);
  const doc = c.get('doc');
  let meta = safeJson(doc.meta);
  if (meta.summary) return c.json({ summary: meta.summary });
  if (doc.status !== 'completed') return c.json({ error: '文档尚未处理完成' }, 400);
  const row = await db.one('SELECT GROUP_CONCAT(content, ?) t FROM (SELECT content FROM document_chunks WHERE document_id=? ORDER BY chunk_index LIMIT 30) parts', '\n\n', doc.id);
  const model = await getChatModel(db);
  const summary = await summarize(c.env, db, row?.t || '', model, { user_id: c.get('user').id, kb_id: doc.kb_id });
  meta.summary = summary;
  await db.run('UPDATE documents SET meta=? WHERE id=?', JSON.stringify(meta), doc.id);
  return c.json({ summary });
});

// ---------- R2 预览 / 下载 ----------
app.get('/:id/raw', async (c) => {
  await requireDoc(c);
  const doc = c.get('doc');
  if (!doc.storage_key) return c.json({ error: '该文档来自 URL 导入，无原始文件' }, 404);
  const obj = await c.env.BUCKET.get(doc.storage_key);
  if (!obj) return c.json({ error: '文件不存在' }, 404);
  const mimeMap = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8', html: 'text/html; charset=utf-8', json: 'application/json', xml: 'application/xml' };
  return new Response(obj.body, {
    headers: {
      'Content-Type': mimeMap[doc.type] || obj.httpMetadata?.contentType || 'application/octet-stream',
      'Content-Disposition': /pdf|png|jpg|jpeg|webp|gif/.test(doc.type) ? 'inline' : 'attachment',
    },
  });
});
