-- Persistent agent context per project
CREATE TABLE IF NOT EXISTS agent_context (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  last_prompt_id TEXT,
  last_run_id TEXT,
  summary TEXT NOT NULL DEFAULT '',
  files_modified TEXT NOT NULL DEFAULT '[]',
  pending_work TEXT NOT NULL DEFAULT '',
  work_history_summary TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
