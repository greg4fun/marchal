-- Add under_review and approved statuses to command_prompts
-- SQLite doesn't support ALTER CHECK, so recreate the table
CREATE TABLE command_prompts_new (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt_md TEXT NOT NULL,
    task_ids TEXT NOT NULL DEFAULT '[]',
    task_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'under_review' CHECK(status IN ('under_review', 'approved', 'draft', 'in_progress', 'completed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO command_prompts_new SELECT * FROM command_prompts;

DROP TABLE command_prompts;

ALTER TABLE command_prompts_new RENAME TO command_prompts;
