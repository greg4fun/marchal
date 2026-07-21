-- 0069: Open-tabs exec summary job.
-- Adds an 'open_tabs_exec' scheduled job: the fleet summarizes the CEO's open
-- browser tabs (latest browser_sessions snapshot) and flags which are worth
-- reading, delivered to the Chairman chat. Also drops the scheduled_jobs.job_type
-- CHECK entirely so future job types never need another table rebuild.

-- Defer FK checks + detach run history around the rebuild (D1 enforces the
-- scheduled_job_runs FK; ids are preserved so the deferred check passes).
PRAGMA defer_foreign_keys = true;
CREATE TABLE _sjr_backup AS SELECT * FROM scheduled_job_runs;
DELETE FROM scheduled_job_runs;

CREATE TABLE scheduled_jobs_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  job_type TEXT NOT NULL,              -- no CHECK: validated app-side (SCHEDULED_JOB_TYPES)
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

INSERT INTO scheduled_job_runs SELECT * FROM _sjr_backup;
DROP TABLE _sjr_backup;

-- Seed: daily open-tabs exec summary at 08:00 UK, delivered into the Chairman chat.
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, timezone, payload, enabled)
VALUES
  ('seedjobopentab1', 'Open-Tabs Exec Summary',
   'Chairman summarizes the CEO open browser tabs (last synced snapshot) and flags what is worth reading',
   'open_tabs_exec', 'daily', '08:00', 'Europe/London',
   '{"instruction":"Summarize the open browser tabs. Group by theme, give a 1-line exec summary of what the CEO is currently juggling, then flag the 3-5 tabs most worth actually reading (title — why), and note anything stale/closeable."}',
   1);
