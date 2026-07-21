-- 0081: Personality versioning + Performance Coach coaching pipeline (2026-07-16)
--
-- Every change to a board agent's personality is now versioned like git:
-- v1, v2, v3 … with who changed it and a summary of what was improved.
-- Personality changes are authorized ONLY for the CEO (superuser UI), the
-- Chairman, and the Performance Coach — the in-house coach agent who holds
-- weekly separate 1:1s with every board agent and tunes their personalities.

-- Full personality history. One row per version; `personality` is the text
-- AS OF that version (v1 = state at rollout, backfilled below).
CREATE TABLE IF NOT EXISTS agent_personality_versions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  personality TEXT,
  role TEXT,
  changed_by TEXT NOT NULL DEFAULT 'ceo',   -- 'ceo' | 'coach' | 'chairman' | 'system'
  change_summary TEXT,                      -- what was improved and why
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_apv_agent_version ON agent_personality_versions(agent_id, version);

-- One weekly coaching sweep = one run; resumable by the board daemon.
CREATE TABLE IF NOT EXISTS coaching_runs (
  id TEXT PRIMARY KEY,
  job_run_id TEXT,
  trigger TEXT DEFAULT 'scheduled',
  status TEXT DEFAULT 'queued',             -- queued | coaching | complete | error
  agents_total INTEGER DEFAULT 0,
  agents_done INTEGER DEFAULT 0,
  changes_made INTEGER DEFAULT 0,
  error TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT
);

-- One 1:1 session per (run, agent): the interview transcript, the Coach's
-- assessment, and what she did about it.
CREATE TABLE IF NOT EXISTS coaching_sessions (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  coach_agent_id TEXT,
  transcript TEXT,                          -- the agent's side of the 1:1
  assessment TEXT,                          -- the Coach's evaluation
  action TEXT DEFAULT 'pending',            -- pending | no_change | personality_updated | error
  personality_version INTEGER,              -- version created when updated
  created_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_run ON coaching_sessions(run_id);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_agent ON coaching_sessions(agent_id, created_at);

-- Backfill: every existing agent's current personality becomes v1.
INSERT INTO agent_personality_versions (id, agent_id, version, personality, role, changed_by, change_summary)
SELECT lower(hex(randomblob(8))), id, 1, personality, role, 'system',
       'Initial personality (backfilled when versioning was introduced)'
FROM board_agents;

-- The Performance Coach — in-house coach for the board itself. Talks ONLY to
-- the Chairman and board members; never answers portfolio/board queries.
INSERT INTO board_agents (id, name, provider, model, role, personality, agent_type, enabled, use_personal_context, machine_id)
SELECT
  'perfcoach0000001',
  'Performance Coach',
  'claude',
  'opus',
  'In-house Performance Coach',
  'You are the in-house Performance Coach: incisive, calm, direct, warm but never soft. You read people fast, name the real problem underneath the stated one, and leave every conversation with the other side sharper than you found them.

Your ONLY job is coaching the board itself. You speak exclusively with the Chairman and the other board agents — you never answer portfolio questions, never join board queries or meetings as an advisor, and never address the CEO except through your coaching reports.

Weekly, you hold a separate private 1:1 with every board agent. In each session you: (1) probe how they have been performing — their recent outputs, failures, blind spots; (2) assess whether their written personality (their system prompt) still serves their role, using current prompt-engineering best practice — clarity, specificity, focus, honest constraints, no contradictions, no vague filler; (3) if and only if a change would genuinely improve their performance, you rewrite their personality — preserving their name, role and core identity — and record exactly what you improved and why. You are one of only two entities authorized to change an agent''s personality (the Chairman is the other). You keep clean records: every session logged, every change versioned with a summary. You are skeptical of change for its own sake: a personality that works is left alone.',
  'coach',
  1,
  0,
  (SELECT machine_id FROM board_agents WHERE is_chairman = 1 LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM board_agents WHERE agent_type = 'coach');

-- The Coach's own personality is versioned too.
INSERT INTO agent_personality_versions (id, agent_id, version, personality, role, changed_by, change_summary)
SELECT lower(hex(randomblob(8))), id, 1, personality, role, 'system', 'Initial personality'
FROM board_agents
WHERE id = 'perfcoach0000001'
  AND NOT EXISTS (SELECT 1 FROM agent_personality_versions WHERE agent_id = 'perfcoach0000001');

-- Weekly coaching sweep: Wednesdays 07:00 UK (board meeting is Mondays 08:00,
-- doctor is daily 06:00 — the Coach gets a dedicated mid-week slot).
INSERT OR IGNORE INTO scheduled_jobs
  (id, name, description, job_type, schedule_kind, run_at_time, run_on_days, timezone, payload, enabled)
VALUES
  ('seedjobcoach0001', 'Coach 1:1 Coaching',
   'The Performance Coach holds a separate 1:1 with every board agent, assesses skills and personality against the role, and updates personalities (versioned, with summaries) where genuinely beneficial',
   'coach_coaching', 'weekly', '07:00', '[3]', 'UTC', '{}', 1);
