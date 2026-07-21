-- Focus areas for Kanban-style focus board
CREATE TABLE IF NOT EXISTS focus_areas (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  name TEXT NOT NULL,
  description TEXT,
  color TEXT DEFAULT '#6366f1',  -- indigo default
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Link tasks to focus areas (nullable — tasks can exist without focus area)
ALTER TABLE tasks ADD COLUMN focus_area_id TEXT REFERENCES focus_areas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_focus_area ON tasks(focus_area_id);
