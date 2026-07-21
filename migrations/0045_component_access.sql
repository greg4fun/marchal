-- Migration 0045: granular component + section access per user
-- Project components: opt-OUT (visible unless a visible=0 row hides it)
-- Global sections:   opt-IN  (hidden unless a visible=1 row grants it)

CREATE TABLE IF NOT EXISTS user_component_access (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  component TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, project_id, component)
);
CREATE INDEX IF NOT EXISTS idx_uca_user ON user_component_access(user_id);

CREATE TABLE IF NOT EXISTS user_section_access (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, section)
);
CREATE INDEX IF NOT EXISTS idx_usa_user ON user_section_access(user_id);
