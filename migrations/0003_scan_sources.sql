-- Track where each project was scanned from (multiple machines)
CREATE TABLE scan_sources (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    hostname TEXT NOT NULL,
    local_path TEXT NOT NULL,
    last_scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
    file_count INTEGER DEFAULT 0,
    total_size_bytes INTEGER DEFAULT 0,
    newest_file_modified TEXT,
    content_checksum TEXT,           -- combined hash of all spec files
    version_label TEXT DEFAULT 'latest',  -- 'latest', 'older', 'conflict'
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, hostname)
);

CREATE INDEX idx_scan_sources_project ON scan_sources(project_id);
CREATE INDEX idx_scan_sources_hostname ON scan_sources(hostname);

-- Add origin tracking to projects
ALTER TABLE projects ADD COLUMN origin_hostname TEXT;
ALTER TABLE projects ADD COLUMN last_scanned_at TEXT;
ALTER TABLE projects ADD COLUMN scan_source_count INTEGER DEFAULT 0;
