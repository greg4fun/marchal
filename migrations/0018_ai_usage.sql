-- AI usage logging for cost tracking
CREATE TABLE IF NOT EXISTS ai_usage_log (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  feature TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_project ON ai_usage_log(project_id);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_log(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_feature ON ai_usage_log(feature);

-- Per-project budget fields
ALTER TABLE projects ADD COLUMN monthly_budget_usd REAL;
ALTER TABLE projects ADD COLUMN budget_alert_pct INTEGER NOT NULL DEFAULT 80;
ALTER TABLE projects ADD COLUMN budget_kill_switch INTEGER NOT NULL DEFAULT 0;
