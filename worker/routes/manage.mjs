// 模型管理 / Prompt 管理 / 搜索 / 前端配置（Cloudflare 版）
import { Hono } from 'hono';
import { uid, now } from '../util.mjs';
import { getChatModels, decryptText, encryptText } from '../ai.mjs';
import { listPromptVersions, updatePrompt } from '../prompts.mjs';
import { kbRole } from './kb.mjs';
import { hybridSearch } from '../search.mjs';
import { isPrivateHost } from '../parsers.mjs';

export const app = new Hono();
function validateBaseUrl(value, allowEmpty = false) {
  if (!value && allowEmpty) return true;
  try {
    const u = new URL(String(value));
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (isPrivateHost(host)) return false;
    return true;
  } catch { return false; }
}

// ---------- 前端配置 ----------
app.get('/config', async (c) => {
  const db = c.get('db');
  const models = await getChatModels(db);
  const list = [];
  for (const m of models) {
    let configured = false;
    if (m.provider !== 'demo' && m.api_key_enc) configured = !!(await decryptText(m.api_key_enc, c.env.SHUGE_SECRET));
    list.push({ id: m.id, name: m.name, provider: m.provider, model_name: m.model_name, temperature: m.temperature, max_tokens: m.max_tokens, top_k: m.top_k, is_default: !!m.is_default, configured });
  }
  return c.json({ chat_models: list, user_role: c.get('user').role });
});

// ---------- AI 模型 ----------
app.get('/models', async (c) => {
  const db = c.get('db');
  const list = await db.all('SELECT * FROM ai_models ORDER BY kind, is_default DESC, created_at');
  const out = [];
  for (const m of list) {
    const key = await decryptText(m.api_key_enc, c.env.SHUGE_SECRET);
    const safe = { ...m };
    delete safe.api_key_enc;
    out.push({ ...safe, api_key_masked: key ? `${key.slice(0, 7)}…${key.slice(-4)}` : '', has_key: !!key });
  }
  return c.json({ list: out });
});

app.post('/models', async (c) => {
  const db = c.get('db');
  const b = await c.req.json().catch(() => ({}));
  if (typeof b.name !== 'string' || typeof b.model_name !== 'string' || !b.name.trim() || !b.model_name.trim()) return c.json({ error: '名称与模型标识必填' }, 400);
  if (!['chat', 'embedding'].includes(b.kind)) return c.json({ error: '类型必须是 chat 或 embedding' }, 400);
  if (!['openai', 'anthropic', 'deepseek', 'gemini', 'ollama', 'demo'].includes(b.provider)) return c.json({ error: '无效供应商' }, 400);
  if (b.provider !== 'demo' && (!b.base_url || !validateBaseUrl(b.base_url))) return c.json({ error: '外部模型 Base URL 必须是公开 HTTPS 地址' }, 400);
  const finite = (value, fallback, min, max) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const id = uid('mdl');
  await db.insert('ai_models', {
    id, name: b.name.trim(), provider: b.provider, kind: b.kind, model_name: b.model_name.trim(),
    base_url: b.base_url || '', api_key_enc: b.api_key ? await encryptText(b.api_key, c.env.SHUGE_SECRET) : '',
    temperature: finite(b.temperature, 0.7, 0, 2), max_tokens: Math.round(finite(b.max_tokens, 2048, 1, 32768)), top_k: Math.round(finite(b.top_k, 5, 1, 50)),
    chunk_size: Math.round(finite(b.chunk_size, 400, 80, 4000)), chunk_overlap: Math.round(finite(b.chunk_overlap, 60, 0, 1000)),
    input_price: finite(b.input_price, 0, 0, 10000), output_price: finite(b.output_price, 0, 0, 10000),
    is_active: b.is_active === false ? 0 : 1, is_default: b.is_default ? 1 : 0, created_at: now(),
  });
  if (b.is_default) await db.run('UPDATE ai_models SET is_default=0 WHERE kind=? AND id != ?', b.kind, id);
  return c.json({ id });
});

app.put('/models/:id', async (c) => {
  const db = c.get('db');
  const m = await db.one('SELECT * FROM ai_models WHERE id=?', c.req.param('id'));
  if (!m) return c.json({ error: '资源不存在' }, 404);
  const b = await c.req.json().catch(() => ({}));
  if (b.base_url !== undefined && !validateBaseUrl(b.base_url, m.provider === 'demo')) return c.json({ error: 'Base URL 必须是公开 HTTPS 地址' }, 400);
  const patch = {};
  const numeric = { temperature: [0, 2], max_tokens: [1, 32768], top_k: [1, 50], chunk_size: [80, 4000], chunk_overlap: [0, 1000], input_price: [0, 10000], output_price: [0, 10000] };
  for (const k of ['name', 'model_name', 'base_url']) if (b[k] !== undefined) patch[k] = String(b[k]).trim().slice(0, k === 'base_url' ? 500 : 200);
  for (const [k, [min, max]] of Object.entries(numeric)) if (b[k] !== undefined && Number.isFinite(Number(b[k]))) patch[k] = k === 'temperature' || k.includes('price') ? Math.min(max, Math.max(min, Number(b[k]))) : Math.round(Math.min(max, Math.max(min, Number(b[k]))));
  if (b.is_active !== undefined) patch.is_active = b.is_active ? 1 : 0;
  if (b.is_default !== undefined) patch.is_default = b.is_default ? 1 : 0;
  if (b.api_key !== undefined && b.api_key !== '') patch.api_key_enc = await encryptText(b.api_key, c.env.SHUGE_SECRET);
  await db.update('ai_models', m.id, patch);
  if (b.is_default) await db.run('UPDATE ai_models SET is_default=0 WHERE kind=? AND id != ?', m.kind, m.id);
  return c.json({ ok: true });
});

app.delete('/models/:id', async (c) => {
  const db = c.get('db');
  await db.run('DELETE FROM ai_models WHERE id=?', c.req.param('id'));
  return c.json({ ok: true });
});

app.post('/models/:id/test', async (c) => {
  const db = c.get('db');
  const m = await db.one('SELECT * FROM ai_models WHERE id=?', c.req.param('id'));
  if (!m) return c.json({ error: '资源不存在' }, 404);
  const key = await decryptText(m.api_key_enc, c.env.SHUGE_SECRET);
  if (!key) return c.json({ ok: false, message: '尚未配置 API Key' });
  const base = (m.base_url || 'https://api.openai.com/v1').replace(/\/$/, '');
  if (!validateBaseUrl(base)) return c.json({ ok: false, message: '模型 Base URL 不安全' }, 400);
  try {
    const url = m.kind === 'chat' ? `${base}/chat/completions` : `${base}/embeddings`;
    const body = m.kind === 'chat'
      ? JSON.stringify({ model: m.model_name, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5 })
      : JSON.stringify({ model: m.model_name, input: 'ping' });
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`);
    return c.json({ ok: true, message: '连接成功，模型可用' });
  } catch (e) {
    return c.json({ ok: false, message: `连接失败：${e.message}` });
  }
});

// ---------- Prompt ----------
app.get('/prompts', async (c) => {
  const db = c.get('db');
  return c.json({ list: await db.all('SELECT * FROM prompts ORDER BY key') });
});
app.get('/prompts/:id/versions', async (c) => {
  const db = c.get('db');
  return c.json({ versions: await listPromptVersions(db, c.req.param('id')) });
});
app.put('/prompts/:id', async (c) => {
  const db = c.get('db');
  const { content, name, description, note } = await c.req.json().catch(() => ({}));
  if (typeof content !== 'string' || !content.trim()) return c.json({ error: '内容不能为空' }, 400);
  try {
    await updatePrompt(db, c.req.param('id'), { content, name, description, note }, c.get('user'));
  } catch (e) { return c.json({ error: e.message }, 404); }
  return c.json({ ok: true });
});

// ---------- 搜索（限流） ----------
app.post('/search', async (c) => {
  const { rateLimit } = await import('../util.mjs');
  if (await rateLimit(c, 'search')) return;
  const db = c.get('db'); const user = c.get('user');
  const { query, kb_id: kbId, document_id: docId, top_k: rawTopK } = await c.req.json().catch(() => ({}));
  const topK = Math.min(50, Math.max(1, Math.round(Number(rawTopK) || 6)));
  if (typeof query !== 'string' || !query.trim()) return c.json({ error: '查询不能为空' }, 400);
  if (query.length > 2000) return c.json({ error: '查询过长' }, 400);
  let scope;
  if (docId) {
    const doc = await db.one('SELECT * FROM documents WHERE id=?', docId);
    if (!doc || !(await kbRole(db, user.id, doc.kb_id))) return c.json({ error: '文档不存在或无权限' }, 404);
    scope = { documentId: docId };
  } else {
    const allowed = await db.all(`SELECT DISTINCT kb.id FROM knowledge_bases kb LEFT JOIN knowledge_members m ON m.kb_id=kb.id AND m.user_id=? WHERE kb.owner_id=? OR m.user_id IS NOT NULL`, user.id, user.id);
    const ids = allowed.map(x => x.id);
    if (kbId) {
      if (!ids.includes(kbId)) return c.json({ error: '知识库不存在或无权限' }, 404);
      scope = { kbIds: [kbId] };
    } else {
      if (!ids.length) return c.json({ results: [], latency_ms: 0, injection: false });
      scope = { kbIds: ids };
    }
  }
  const out = await hybridSearch(c.env, db, query, scope, { topK: topK || 6, user_id: user.id });
  return c.json(out);
});
