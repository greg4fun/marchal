-- Machine fleet registry
CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  hostname TEXT NOT NULL,
  display_name TEXT NOT NULL,
  ip_address TEXT,
  terminal_url TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'offline',
  last_heartbeat_at TEXT,
  queue_processing INTEGER NOT NULL DEFAULT 1,
  auto_sync INTEGER NOT NULL DEFAULT 1,
  auto_pull INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_machines_hostname ON machines(hostname);

-- Execution queue
CREATE TABLE IF NOT EXISTS execution_queue (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  prompt_id TEXT NOT NULL,
  target_machine_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  batch_id TEXT,
  prompt_title TEXT,
  prompt_md TEXT,
  error_message TEXT,
  picked_up_at TEXT,
  started_at TEXT,
  committed_at TEXT,
  synced_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (prompt_id) REFERENCES command_prompts(id),
  FOREIGN KEY (target_machine_id) REFERENCES machines(id)
);

CREATE INDEX IF NOT EXISTS idx_execution_queue_machine_status ON execution_queue(target_machine_id, status);
CREATE INDEX IF NOT EXISTS idx_execution_queue_project ON execution_queue(project_id);

-- Execution locks (per-project)
CREATE TABLE IF NOT EXISTS execution_locks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE,
  machine_id TEXT NOT NULL,
  queue_entry_id TEXT,
  locked_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  released_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (machine_id) REFERENCES machines(id)
);

-- Sync state (per project per machine)
CREATE TABLE IF NOT EXISTS sync_state (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  machine_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  direction TEXT,
  last_commit_hash TEXT,
  last_commit_message TEXT,
  last_sync_at TEXT,
  error_message TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (machine_id) REFERENCES machines(id),
  UNIQUE(project_id, machine_id)
);

-- Execution log
CREATE TABLE IF NOT EXISTS execution_log (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  prompt_id TEXT,
  queue_entry_id TEXT,
  machine_id TEXT NOT NULL,
  action TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'queue',
  commit_hash TEXT,
  sync_outcome TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (machine_id) REFERENCES machines(id)
);

CREATE INDEX IF NOT EXISTS idx_execution_log_project ON execution_log(project_id, created_at DESC);

-- Per-machine project path overrides
CREATE TABLE IF NOT EXISTS project_path_overrides (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  machine_id TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (machine_id) REFERENCES machines(id),
  UNIQUE(project_id, machine_id)
);

-- Add fleet fields to projects
ALTER TABLE projects ADD COLUMN project_path TEXT;
ALTER TABLE projects ADD COLUMN default_machine_id TEXT;
