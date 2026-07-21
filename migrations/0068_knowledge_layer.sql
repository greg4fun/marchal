-- Defer FK checks to commit: the scheduled_jobs rebuild below drops a table that
-- scheduled_job_runs references. Ids are preserved across the rename, so the
-- deferred check passes at commit (D1 enforces FKs, so this is required).
PRAGMA defer_foreign_keys = true;

-- 0068: Unified knowledge layer.
-- Imports content from the configured pastebin service so the board/Chairman
-- and the web UI have one place to see everything: AI chat transcripts (existing
-- ai_memories), pastebin markdown notes (ai_memories with source_type='pastebin_memory'),
-- read-later saved pages (saved_pages), and pastes (pastes). Each imported row gets a
-- machine-facing `summary` (generated free on studio by the fleet agent) and, once
-- embedded into the studio-local RAG store, an `embedded_at` marker. Pastebin remains
-- the writable source of truth for its own types; the web hub proxies edits back to it.

-- ── Enrichment + provenance columns on ai_memories ──────────────────────────
-- Existing rows are browser-captured chats; default them to 'browser_capture'.
ALTER TABLE ai_memories ADD COLUMN summary TEXT;                       -- machine-facing summary (board/RAG use)
ALTER TABLE ai_memories ADD COLUMN source_type TEXT DEFAULT 'browser_capture'; -- 'browser_capture' | 'pastebin_memory'
ALTER TABLE ai_memories ADD COLUMN external_id TEXT;                   -- pastebin mem:<id> (dedupe key for imports)
ALTER TABLE ai_memories ADD COLUMN source_url TEXT;                    -- origin URL of the note (pastebin X-Source)
ALTER TABLE ai_memories ADD COLUMN embedded_at TEXT;                   -- set once the row is in studio rag.db

-- Dedupe imports: at most one row per (source_type, external_id). Chat rows have a
-- NULL external_id and are unaffected (they dedupe on provider+session_id already).
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_memories_external
  ON ai_memories(source_type, external_id) WHERE external_id IS NOT NULL;

-- ── Read-later saved pages (pastebin _later mirror) ─────────────────────────
CREATE TABLE IF NOT EXISTS saved_pages (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
  external_id TEXT UNIQUE,                 -- pastebin lat:<id> (dedupe key)
  url TEXT NOT NULL,
  title TEXT,
  note TEXT,                               -- user annotation from pastebin
  favicon TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  summary TEXT,                            -- machine-facing page summary (reading-list triage)
  embedded_at TEXT,
  saved_at TEXT,                           -- pastebin savedAt (ms epoch as text or ISO)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_saved_pages_read ON saved_pages(read, saved_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_pages_updated ON saved_pages(updated_at DESC);

-- ── Pastes (pastebin key/value mirror) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS pastes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
  key TEXT UNIQUE NOT NULL,                -- pastebin key (dedupe key)
  content TEXT NOT NULL DEFAULT '',
  char_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pastes_updated ON pastes(updated_at DESC);

-- ── Widen scheduled_jobs.job_type CHECK (SQLite can't ALTER a CHECK) ─────────
-- scheduled_job_runs.job_id has an FK to scheduled_jobs, and D1 enforces it, so
-- dropping scheduled_jobs would trip the child FK. Detach run history into a plain
-- backup table for the duration of the rebuild, then restore it (ids are preserved).
CREATE TABLE _sjr_backup AS SELECT * FROM scheduled_job_runs;
DELETE FROM scheduled_job_runs;

CREATE TABLE scheduled_jobs_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  job_type TEXT NOT NULL CHECK(job_type IN ('prompt','ai_news','chairman_checkin','board_query','pastebin_sync','reading_list_exec')),
  schedule_kind TEXT NOT NULL CHECK(schedule_kind IN ('interval','daily','weekly')),
  interval_minutes INTEGER,
  run_at_time TEXT,
  run_on_days TEXT,
  active_from TEXT,
  active_to TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/London',
  payload TEXT NOT NULL DEFAULT '{}',
  target_machine_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT,
  last_status TEXT,
  last_error TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (target_machine_id) REFERENCES machines(id)
);
INSERT INTO scheduled_jobs_new SELECT * FROM scheduled_jobs;
DROP TABLE scheduled_jobs;
ALTER TABLE scheduled_jobs_new RENAME TO scheduled_jobs;
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due ON scheduled_jobs(enabled, next_run_at);

-- Restore run history now that scheduled_jobs exists again with the same ids.
INSERT INTO scheduled_job_runs SELECT * FROM _sjr_backup;
DROP TABLE _sjr_backup;

-- ── Seed the two new scheduled jobs ─────────────────────────────────────────
-- Import + enrich pastebin content daily at 07:00 UK (before the reading-list report).
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, timezone, payload, enabled)
VALUES
  ('seedjobpbsync01', 'Pastebin Sync',
   'Import pastebin notes / read-later pages / pastes into marshal (deduped), then summarize + embed new items on studio',
   'pastebin_sync', 'daily', '07:00', 'Europe/London', '{}', 1);

-- Reading-list exec report daily at 07:45 UK, delivered into the Chairman chat.
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, timezone, payload, enabled)
VALUES
  ('seedjobrdlist01', 'Reading-List Exec Report',
   'Chairman summarizes unread saved pages and recommends what to read first (chat + dashboard card)',
   'reading_list_exec', 'daily', '07:45', 'Europe/London',
   '{"instruction":"Triage the CEO unread reading list: summarize each saved page, rank by relevance to active projects and goals, and say which 1-3 to read first and why."}',
   1);
