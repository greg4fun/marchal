-- 0080: Doctor agent — board-agent health status + daily platform health maintenance
-- that self-generates the Platform Improvement Book.
--
-- Pipeline (mirrors board_meeting: scheduler convenes, board daemon executes):
--   scheduler job_type='doctor_check' -> POST /doctor/runs (status='queued')
--   -> board.ts processDoctorRuns():
--        'queued'    : health-check every board agent (deterministic, no LLM)
--        'scanning'  : pull UNSEEN log/LLM-output records via GET /doctor/material
--        'analyzing' : Chairman print-mode pass -> findings -> book entries
--        'complete' | 'error'
--
-- "Never read the same thing twice" tracking:
--   doctor_seen_records   — exact (source, record_id) ledger. The ONLY eligibility
--                           filter, and deliberately so. A timestamp watermark is
--                           unsound: a row's ts is stamped at creation but it only
--                           becomes eligible (status flips to failed/timed_out) when it
--                           finishes, so a slow failure can land below an advanced
--                           watermark and be excluded forever — silently losing exactly
--                           the expensive failures worth diagnosing.
--   doctor_source_cursors — observability only (what has been read, and how far).
--                           Never used to filter; see above.
-- The ledger is committed when findings are SUBMITTED, not when material is read, so a
-- crashed run re-offers its material next time (at-least-once). Duplicate findings are
-- absorbed by improvement_book_entries.fingerprint, which folds a repeat into
-- occurrences++ instead of a new entry.

-- ── Board agent health status ───────────────────────────────────────────────
-- No CHECK: SQLite can't widen one later; validated app-side (AGENT_HEALTH_STATUSES).
ALTER TABLE board_agents ADD COLUMN health_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE board_agents ADD COLUMN health_detail TEXT;
ALTER TABLE board_agents ADD COLUMN health_metrics TEXT;   -- JSON: {responses_24h, failures_24h, ...}
ALTER TABLE board_agents ADD COLUMN health_checked_at TEXT;

-- ── Doctor runs ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS doctor_runs (
  id              TEXT PRIMARY KEY,
  status          TEXT NOT NULL DEFAULT 'queued',   -- queued|scanning|analyzing|complete|error
  trigger         TEXT NOT NULL DEFAULT 'scheduled', -- scheduled|manual
  job_run_id      TEXT,
  agents_checked  INTEGER NOT NULL DEFAULT 0,
  agents_unhealthy INTEGER NOT NULL DEFAULT 0,
  records_scanned INTEGER NOT NULL DEFAULT 0,
  sources_scanned TEXT,                              -- JSON: {source: count}
  findings_count  INTEGER NOT NULL DEFAULT 0,
  entries_created INTEGER NOT NULL DEFAULT 0,
  entries_updated INTEGER NOT NULL DEFAULT 0,
  summary_md      TEXT,
  error           TEXT,
  started_at      TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_doctor_runs_started ON doctor_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_doctor_runs_status ON doctor_runs(status, started_at);

-- ── Per-agent health check history (one row per agent per run) ──────────────
CREATE TABLE IF NOT EXISTS doctor_health_checks (
  id         TEXT PRIMARY KEY,
  run_id     TEXT REFERENCES doctor_runs(id) ON DELETE CASCADE,
  agent_id   TEXT NOT NULL REFERENCES board_agents(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  detail     TEXT,
  metrics    TEXT,                                   -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_doctor_health_agent ON doctor_health_checks(agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_doctor_health_run ON doctor_health_checks(run_id);

-- ── Ingestion tracking: per-source progress (OBSERVABILITY ONLY — never filters) ──
CREATE TABLE IF NOT EXISTS doctor_source_cursors (
  source       TEXT PRIMARY KEY,                     -- agent_runs|board_responses|execution_log|...
  last_seen_at TEXT,                                 -- max ts consumed, for the UI's reading ledger
  last_seen_id TEXT,
  rows_seen    INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Ingestion tracking: exact record ledger (authoritative dedup) ───────────
CREATE TABLE IF NOT EXISTS doctor_seen_records (
  source     TEXT NOT NULL,
  record_id  TEXT NOT NULL,
  run_id     TEXT,
  seen_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (source, record_id)
);
CREATE INDEX IF NOT EXISTS idx_doctor_seen_run ON doctor_seen_records(run_id);

-- ── Platform Improvement Book ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS improvement_book_chapters (
  id          TEXT PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  description TEXT,
  seq         INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS improvement_book_entries (
  id           TEXT PRIMARY KEY,
  chapter_id   TEXT NOT NULL REFERENCES improvement_book_chapters(id) ON DELETE CASCADE,
  run_id       TEXT REFERENCES doctor_runs(id),
  fingerprint  TEXT NOT NULL,                        -- chapter+normalised title; folds repeats
  title        TEXT NOT NULL,
  body_md      TEXT NOT NULL,
  recommendation_md TEXT,
  severity     TEXT NOT NULL DEFAULT 'info',         -- info|low|medium|high|critical
  status       TEXT NOT NULL DEFAULT 'open',         -- open|acknowledged|actioned|dismissed|resolved
  evidence     TEXT,                                 -- JSON: [{source, record_id, excerpt}]
  occurrences  INTEGER NOT NULL DEFAULT 1,
  task_id      TEXT,                                 -- set when promoted to a real task
  project_id   TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at  TEXT NOT NULL DEFAULT (datetime('now')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_book_entries_fingerprint ON improvement_book_entries(fingerprint);
CREATE INDEX IF NOT EXISTS idx_book_entries_chapter ON improvement_book_entries(chapter_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_book_entries_status ON improvement_book_entries(status, severity);

-- Seed chapters — the book's table of contents. The doctor files every finding
-- into one of these; it never invents chapters (keeps the book navigable).
INSERT OR IGNORE INTO improvement_book_chapters (id, slug, title, description, seq) VALUES
  ('bookchapter00001', 'agent-health',   'Agent Health',
   'Board agents failing, stalling, or producing degraded output.', 1),
  ('bookchapter00002', 'execution',      'Execution & Reliability',
   'Fleet run failures, stuck queues, sync and deploy breakage.', 2),
  ('bookchapter00003', 'prompt-quality', 'Prompt & Output Quality',
   'Prompts that produce weak, refused, truncated or off-target LLM output.', 3),
  ('bookchapter00004', 'cost',           'Cost & Efficiency',
   'Spend, token waste, redundant or oversized runs.', 4),
  ('bookchapter00005', 'ux',             'UX & Product',
   'Friction, confusion and dead ends in the operator experience.', 5),
  ('bookchapter00006', 'platform',       'Platform & Architecture',
   'Structural improvements, tech debt and missing capability.', 6);

-- Seed: daily doctor check at 06:00 UK time, before the CEO's day starts.
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, timezone, payload, enabled)
VALUES
  ('seedjob0doctor01', 'Doctor Daily Health Check',
   'Doctor agent checks board-agent health, scans unseen logs and LLM outputs, and writes the Platform Improvement Book',
   'doctor_check', 'daily', '06:00', 'Europe/London', '{}', 1);
