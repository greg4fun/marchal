-- Workspace configurations per project
CREATE TABLE IF NOT EXISTS workspace_configs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Default',
  browser_tabs TEXT NOT NULL DEFAULT '[]',
  applications TEXT NOT NULL DEFAULT '[]',
  terminal_commands TEXT NOT NULL DEFAULT '[]',
  desktop_space INTEGER,
  auto_activate INTEGER NOT NULL DEFAULT 0,
  platform TEXT NOT NULL DEFAULT 'macos',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_configs_project ON workspace_configs(project_id);

-- Browser workspace snapshots
CREATE TABLE IF NOT EXISTS browser_snapshots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  project_id TEXT,
  tabs TEXT NOT NULL DEFAULT '[]',
  tab_groups TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

-- Workspace activation log
CREATE TABLE IF NOT EXISTS workspace_activations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  config_id TEXT NOT NULL,
  machine_id TEXT,
  status TEXT NOT NULL DEFAULT 'started',
  steps_completed TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (config_id) REFERENCES workspace_configs(id)
);
