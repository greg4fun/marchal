-- "Create README" feature. Stores the generated comprehensive README (markdown)
-- and a self-contained, portable HTML doc (inline CSS + inline SVG diagrams) per
-- project. `generated_commit_at` records the latest known commit at generation
-- time so the UI can flag the README as "out of sync" once newer commits land.
-- Kept in its own table (not on `projects`) so the large HTML blob never bloats
-- the many `SELECT * FROM projects` reads across the app.
CREATE TABLE IF NOT EXISTS project_readmes (
  project_id          TEXT PRIMARY KEY,
  readme_md           TEXT NOT NULL,
  readme_html         TEXT NOT NULL,
  model               TEXT,
  generated_commit_at TEXT,
  generated_by        TEXT,
  created_at          TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Lightweight marker on the project row so list views can show a badge without
-- joining the (potentially large) project_readmes table.
ALTER TABLE projects ADD COLUMN last_readme_generated_at TEXT;
