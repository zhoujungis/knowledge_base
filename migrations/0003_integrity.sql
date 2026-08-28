-- 0003: atomic usage aggregation and lookup indexes
-- Merge legacy duplicate buckets before adding the unique constraint so usage totals are preserved.
DROP TABLE IF EXISTS _ai_usage_aggregate;
CREATE TABLE _ai_usage_aggregate AS
SELECT date, user_id, model_id, kind,
  SUM(requests) AS requests,
  SUM(input_tokens) AS input_tokens,
  SUM(output_tokens) AS output_tokens,
  SUM(cost_usd) AS cost_usd
FROM ai_usage
GROUP BY date, user_id, model_id, kind;
DELETE FROM ai_usage;
INSERT INTO ai_usage (id, date, user_id, model_id, kind, requests, input_tokens, output_tokens, cost_usd)
SELECT lower(hex(randomblob(16))), date, user_id, model_id, kind, requests, input_tokens, output_tokens, cost_usd
FROM _ai_usage_aggregate;
DROP TABLE _ai_usage_aggregate;
-- Legacy installs may still contain the removed Workers AI provider.
UPDATE ai_models SET provider='demo' WHERE provider='workers-ai';
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_usage_bucket ON ai_usage(date, user_id, model_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_refresh_hash ON sessions(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_password_resets_expiry ON password_resets(expires_at);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
