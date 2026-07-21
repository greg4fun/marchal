-- Eval + model-routing shells for AI Operator mode (docs/MODES.md Phase 3).
-- Schema is real; there is NO eval runner in v1 — runs are created as shells
-- and graded manually (or by a future runner). UIs show honest empty states,
-- never fabricated numbers.

CREATE TABLE IF NOT EXISTS eval_datasets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id),
  prompt_id TEXT REFERENCES command_prompts(id),
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS eval_cases (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES eval_datasets(id) ON DELETE CASCADE,
  input_md TEXT NOT NULL,
  expected_md TEXT,
  grader TEXT NOT NULL DEFAULT 'manual' CHECK(grader IN ('exact','contains','llm_judge','manual')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_eval_cases_dataset ON eval_cases(dataset_id);

CREATE TABLE IF NOT EXISTS eval_runs (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES eval_datasets(id),
  prompt_id TEXT REFERENCES command_prompts(id),
  prompt_version INTEGER,
  model TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','error')),
  pass_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  pass_rate REAL,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_eval_runs_dataset ON eval_runs(dataset_id, created_at DESC);

CREATE TABLE IF NOT EXISTS eval_results (
  id TEXT PRIMARY KEY,
  eval_run_id TEXT NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES eval_cases(id),
  passed INTEGER,            -- NULL until graded (manual grading in v1)
  score REAL,
  output_md TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_eval_results_run ON eval_results(eval_run_id);

-- Which model serves which task class (ai_usage_log.feature values).
CREATE TABLE IF NOT EXISTS model_routes (
  id TEXT PRIMARY KEY,
  feature TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  fallback_model TEXT,
  max_cost_usd_per_call REAL,
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
