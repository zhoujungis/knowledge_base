-- 0002: 性能索引 + 外键/限流/生命周期
CREATE INDEX IF NOT EXISTS idx_sessions_user_exp ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_hash ON sessions(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_kb_owner ON knowledge_bases(owner_id);
CREATE INDEX IF NOT EXISTS idx_documents_kb ON documents(kb_id);
CREATE INDEX IF NOT EXISTS idx_documents_user ON documents(user_id);
CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_created ON documents(created_at);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_kb ON document_chunks(kb_id);
CREATE INDEX IF NOT EXISTS idx_tasks_doc ON document_tasks(document_id);
CREATE INDEX IF NOT EXISTS idx_req_user_time ON ai_requests(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_model ON ai_usage(model_id, date);
CREATE INDEX IF NOT EXISTS idx_search_time ON search_logs(created_at);
CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL);
