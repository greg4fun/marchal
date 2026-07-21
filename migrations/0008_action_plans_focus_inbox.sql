-- Action Plans
CREATE TABLE IF NOT EXISTS action_plans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  summary TEXT,
  sources_used TEXT, -- JSON array of source types used
  custom_instructions TEXT,
  status TEXT DEFAULT 'active' CHECK(status IN ('active', 'completed', 'archived')),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS action_plan_phases (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES action_plans(id),
  phase_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed')),
  created_at TEXT DEFAULT (datetime('now'))
);

-- Add plan columns to tasks
ALTER TABLE tasks ADD COLUMN plan_id TEXT;
ALTER TABLE tasks ADD COLUMN phase_id TEXT;
ALTER TABLE tasks ADD COLUMN milestone TEXT;
ALTER TABLE tasks ADD COLUMN energy_required TEXT DEFAULT 'medium' CHECK(energy_required IN ('low', 'medium', 'high'));

-- Daily Focus
CREATE TABLE IF NOT EXISTS daily_focus (
  id TEXT PRIMARY KEY,
  focus_date TEXT NOT NULL,
  task_ids TEXT NOT NULL, -- JSON array of task IDs
  generated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(focus_date)
);

CREATE TABLE IF NOT EXISTS daily_reflections (
  id TEXT PRIMARY KEY,
  reflection_date TEXT NOT NULL,
  done_summary TEXT,
  blockers TEXT,
  next_steps TEXT,
  energy_level INTEGER CHECK(energy_level BETWEEN 1 AND 5),
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(reflection_date)
);

-- Inbox
CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  processed INTEGER DEFAULT 0,
  processed_as TEXT, -- 'task', 'note', or 'discarded'
  processed_to_id TEXT, -- ID of created task/note
  project_id TEXT, -- assigned project if processed
  created_at TEXT DEFAULT (datetime('now')),
  processed_at TEXT
);

-- Weekly Reviews
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id TEXT PRIMARY KEY,
  week_start TEXT NOT NULL,
  week_end TEXT NOT NULL,
  ai_summary TEXT,
  wins TEXT,
  improvements TEXT,
  next_week_goals TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(week_start)
);

-- Focus Sessions (Pomodoro)
CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES tasks(id),
  session_type TEXT DEFAULT 'pomodoro' CHECK(session_type IN ('pomodoro', 'sprint', 'deep_work')),
  duration_minutes INTEGER DEFAULT 25,
  started_at TEXT DEFAULT (datetime('now')),
  ended_at TEXT,
  completed INTEGER DEFAULT 0
);
