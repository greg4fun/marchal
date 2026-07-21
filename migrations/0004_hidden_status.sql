-- Add 'hidden' status to projects
-- SQLite doesn't support ALTER CHECK, so we need to recreate the constraint
-- For D1, we'll just drop and re-add the check via a new column approach
-- Actually, D1/SQLite CHECK constraints aren't enforced on ALTER,
-- so we just need to ensure the app accepts it. The CHECK is only enforced on INSERT/UPDATE.
-- We need to recreate the table to update the CHECK constraint.

-- Create new table with updated CHECK
CREATE TABLE projects_new (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'idea'
        CHECK(status IN ('idea', 'exploring', 'building', 'launched', 'paused', 'abandoned', 'parked', 'hidden')),
    tagline TEXT,
    spec_md TEXT,
    values_score INTEGER DEFAULT 0,
    passion_score INTEGER DEFAULT 0,
    market_fit_score INTEGER DEFAULT 0,
    risk_failure_score INTEGER DEFAULT 0,
    risk_success_score INTEGER DEFAULT 0,
    ai_recommendation TEXT,
    ai_scored_at TEXT,
    github_repo_url TEXT,
    github_last_commit_at TEXT,
    github_last_commit_msg TEXT,
    last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_at TEXT,
    color TEXT DEFAULT '#6366f1',
    icon TEXT DEFAULT '🚀',
    sort_order INTEGER DEFAULT 0,
    local_directory TEXT,
    origin_hostname TEXT,
    last_scanned_at TEXT,
    scan_source_count INTEGER DEFAULT 0
);

-- Copy data
INSERT INTO projects_new SELECT * FROM projects;

-- Drop old table and rename
DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;

-- Recreate indexes
CREATE INDEX idx_projects_status ON projects(status);
CREATE INDEX idx_projects_last_activity ON projects(last_activity_at);
