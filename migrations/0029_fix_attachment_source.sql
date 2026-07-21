-- Drop the CHECK constraint on source by recreating without it
-- SQLite doesn't support ALTER TABLE DROP CONSTRAINT, so we work around it
-- The simplest fix: just allow any source value
CREATE TABLE IF NOT EXISTS attachments_new (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'upload',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    transcription TEXT,
    ai_processed_at TEXT
);

INSERT OR IGNORE INTO attachments_new SELECT id, project_id, file_name, mime_type, size_bytes, source, created_at, transcription, ai_processed_at FROM attachments;

DROP TABLE attachments;
ALTER TABLE attachments_new RENAME TO attachments;

CREATE INDEX IF NOT EXISTS idx_attachments_project ON attachments(project_id);
