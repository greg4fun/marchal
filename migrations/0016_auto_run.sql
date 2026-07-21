-- Per-project auto-run toggle for heartbeat scheduler
ALTER TABLE projects ADD COLUMN auto_run INTEGER NOT NULL DEFAULT 0;
