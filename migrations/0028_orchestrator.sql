-- Orchestrator dispatch history
CREATE TABLE IF NOT EXISTS orchestrator_dispatches (
  id TEXT PRIMARY KEY,
  command TEXT NOT NULL,
  company_key TEXT NOT NULL,
  company_id TEXT,
  company_name TEXT,
  classification TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  response TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orchestrator_dispatches_created ON orchestrator_dispatches(created_at DESC);
