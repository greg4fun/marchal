ALTER TABLE projects ADD COLUMN local_directory TEXT;

-- Stores discovered local spec files
CREATE TABLE local_specs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    file_name TEXT NOT NULL,
    content TEXT NOT NULL,
    size_bytes INTEGER DEFAULT 0,
    last_modified TEXT,
    checksum TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, file_path)
);

CREATE INDEX idx_local_specs_project ON local_specs(project_id);
