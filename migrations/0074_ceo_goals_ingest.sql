-- CEO mode data (docs/MODES.md Phase 4): portfolio goals + milestones, and
-- ingest tasks (pending research-document ingestions surfaced in the gap
-- list). Weekly focus is NOT a table — it lives in the settings key/value
-- store as 'ceo_weekly_focus' (single item by definition, D10).

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),   -- NULL = portfolio-level goal
  title TEXT NOT NULL,
  description TEXT,
  target_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','achieved','dropped')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','missed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_milestones_goal ON milestones(goal_id);

CREATE TABLE IF NOT EXISTS ingest_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL DEFAULT 'research_doc',
  target_mode TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','ingested','dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Spec §8: the fundraising-playbook SOURCE DOC is not in the repo (verified
-- 2026-07-09 — only board-output/pitch-*.html exist). Its benchmark numbers
-- are static config (src/lib/pitchBenchmarks.ts); ingesting the full report
-- into the research library is a visible pending task, not invented content.
INSERT INTO ingest_tasks (id, title, description, kind, target_mode) VALUES (
  lower(hex(randomblob(8))),
  'Ingest: AI Founder Fundraising Playbook (2026) source doc',
  'Benchmark numbers are embedded as static config in apps/web/src/lib/pitchBenchmarks.ts, but the full report was not found in the repo. Save the full report into the research library (saved pages / AI memories) to complete ingestion.',
  'research_doc',
  'investor'
);
