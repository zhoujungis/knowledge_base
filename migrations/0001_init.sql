-- 書閣 ShuGe — Cloudflare D1 schema
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active',
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY, to_email TEXT NOT NULL, kind TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, key_prefix TEXT NOT NULL, key_hash TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL,
  last_used_at TEXT, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS knowledge_bases (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '📚', color TEXT NOT NULL DEFAULT '#b5342b',
  visibility TEXT NOT NULL DEFAULT 'private',
  qa_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knowledge_members (
  kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'viewer', joined_at TEXT NOT NULL,
  PRIMARY KEY (kb_id, user_id)
);
CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge_tags (
  kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (kb_id, tag_id)
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, type TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'file',
  source_url TEXT NOT NULL DEFAULT '', storage_key TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0, mime TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued', error TEXT NOT NULL DEFAULT '',
  text_length INTEGER NOT NULL DEFAULT 0, chunk_count INTEGER NOT NULL DEFAULT 0,
  page_count INTEGER NOT NULL DEFAULT 0, qa_count INTEGER NOT NULL DEFAULT 0,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, storage_key TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kb_id TEXT NOT NULL, chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL, title_path TEXT NOT NULL DEFAULT '',
  page INTEGER NOT NULL DEFAULT 0, chapter TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '', paragraph INTEGER NOT NULL DEFAULT 0,
  token_count INTEGER NOT NULL DEFAULT 0, char_count INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}', embedding BLOB, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_kb ON document_chunks(kb_id);
-- BM25 关键词倒排索引（D1 上替代 SQLite FTS5，稳定可控）
CREATE TABLE IF NOT EXISTS chunk_keywords (
  chunk_id TEXT NOT NULL REFERENCES document_chunks(id) ON DELETE CASCADE,
  term TEXT NOT NULL, tf INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (chunk_id, term)
);
CREATE INDEX IF NOT EXISTS idx_kw_term ON chunk_keywords(term);
CREATE TABLE IF NOT EXISTS document_tasks (
  id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  queue_msg_id TEXT,
  type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  stage TEXT NOT NULL DEFAULT '', progress INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
  error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  started_at TEXT, finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON document_tasks(status);
CREATE TABLE IF NOT EXISTS document_task_logs (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES document_tasks(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'info', message TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kb_id TEXT REFERENCES knowledge_bases(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '新对话', mode TEXT NOT NULL DEFAULT 'rag',
  model_id TEXT NOT NULL DEFAULT '', temperature REAL NOT NULL DEFAULT 0.7,
  system_prompt TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'done',
  meta TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id);
CREATE TABLE IF NOT EXISTS message_sources (
  id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL, chunk_id TEXT NOT NULL, rank INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0, chunk_index INTEGER NOT NULL DEFAULT 0,
  page INTEGER NOT NULL DEFAULT 0, chapter TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '', snippet TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_src_msg ON message_sources(message_id);
CREATE TABLE IF NOT EXISTS ai_models (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'workers-ai',
  kind TEXT NOT NULL DEFAULT 'chat', model_name TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '', api_key_enc TEXT NOT NULL DEFAULT '',
  temperature REAL NOT NULL DEFAULT 0.7, max_tokens INTEGER NOT NULL DEFAULT 2048,
  top_k INTEGER NOT NULL DEFAULT 5, chunk_size INTEGER NOT NULL DEFAULT 400,
  chunk_overlap INTEGER NOT NULL DEFAULT 60,
  input_price REAL NOT NULL DEFAULT 0, output_price REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1, is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_requests (
  id TEXT PRIMARY KEY, user_id TEXT, kb_id TEXT, conversation_id TEXT,
  model_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'chat',
  input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ok',
  error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_req_time ON ai_requests(created_at);
CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '',
  model_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'chat',
  requests INTEGER NOT NULL DEFAULT 0, input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_usage_date ON ai_usage(date);
CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY, prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, content TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS search_logs (
  id TEXT PRIMARY KEY, user_id TEXT, kb_id TEXT, query TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'hybrid', hits INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, user_id TEXT, action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '', target_id TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '', meta TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at);
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
