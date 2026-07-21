-- 0066: Master scheduler (fleet-wide scheduled jobs + run history) and Chairman chat
-- Scheduler: jobs are dispatched by the master fleet agent (settings.master_scheduler_hostname,
-- normally studio) which claims due jobs atomically and reconciles fleet drift.
-- Chairman chat: turn-based chat with the board Chairman; the board.ts bridge answers
-- pending user/system rows and posts assistant rows.

-- Scheduled jobs registry
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  job_type TEXT NOT NULL CHECK(job_type IN ('prompt','ai_news','chairman_checkin','board_query')),
  schedule_kind TEXT NOT NULL CHECK(schedule_kind IN ('interval','daily','weekly')),
  interval_minutes INTEGER,           -- schedule_kind='interval'
  run_at_time TEXT,                   -- 'HH:MM' wall clock, for daily/weekly
  run_on_days TEXT,                   -- JSON array of 0-6 (Sun-Sat), for weekly
  active_from TEXT,                   -- 'HH:MM' quiet-hours window start (interval jobs)
  active_to TEXT,                     -- 'HH:MM' quiet-hours window end (interval jobs)
  timezone TEXT NOT NULL DEFAULT 'Europe/London',
  payload TEXT NOT NULL DEFAULT '{}', -- JSON, per-job_type params
  target_machine_id TEXT,             -- null = master/self or server-resolved machine
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT,                   -- UTC 'YYYY-MM-DD HH:MM:SS', computed server-side
  last_status TEXT,                   -- 'success' | 'error' | 'skipped'
  last_error TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (target_machine_id) REFERENCES machines(id)
);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due ON scheduled_jobs(enabled, next_run_at);

-- Run history
CREATE TABLE IF NOT EXISTS scheduled_job_runs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','success','error','skipped')),
  detail TEXT,
  result_ref TEXT,                    -- execution_queue id / board_query id / chairman message id
  machine_id TEXT,                    -- master machine that executed the dispatch
  FOREIGN KEY (job_id) REFERENCES scheduled_jobs(id)
);
CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job ON scheduled_job_runs(job_id, started_at DESC);

-- Chairman chat (mirrors coach_messages + turn lifecycle)
CREATE TABLE IF NOT EXISTS chairman_messages (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  context_snapshot TEXT,
  status TEXT NOT NULL DEFAULT 'complete' CHECK(status IN ('pending','processing','complete','error')),
  error TEXT,
  source TEXT NOT NULL DEFAULT 'user', -- 'user' | 'checkin' | 'ai_news' | 'system'
  in_reply_to_id TEXT,                 -- assistant row -> triggering user/system row
  job_run_id TEXT,                     -- set when a scheduled job produced this row
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chairman_messages_pending ON chairman_messages(status, created_at);

-- Master scheduler election: which fleet agent runs scheduler+reconciler ticks
INSERT OR IGNORE INTO settings (key, value) VALUES ('master_scheduler_hostname', 'studio.localdomain');

-- Seed: daily AI news digest at 07:30 UK time, delivered into the Chairman chat
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, timezone, payload, enabled)
VALUES
  ('seedjob0a1news01', 'AI News Daily Digest',
   'Chairman-delivered daily AI news digest (chat + optional ntfy push + dashboard card)',
   'ai_news', 'daily', '07:30', 'Europe/London',
   '{"topic":"AI industry news relevant to a solo founder running an AI-agent fleet: model releases, agent tooling, Cloudflare/Anthropic platform changes, notable startup/funding moves"}',
   1);

-- Seed: Chairman check-in every 3h between 08:00 and 22:00 UK time
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, interval_minutes, active_from, active_to, timezone, payload, enabled)
VALUES
  ('seedjob0checkin1', 'Chairman Check-in',
   'Chairman reviews portfolio state and posts a status summary plus one sharp question to the CEO',
   'chairman_checkin', 'interval', 180, '08:00', '22:00', 'Europe/London',
   '{"instruction":"Review the current portfolio state via the marshal API (projects, execution queue, board activity, revenue items). Post to the CEO: (1) a 3-5 line status summary of what the fleet did since the last check-in, (2) ONE sharp question that unblocks the highest-leverage decision. Be terse, no flattery."}',
   1);
