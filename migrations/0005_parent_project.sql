-- Add parent project support for grouping sub-projects under one startup
ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX idx_projects_parent ON projects(parent_id);
