-- Extend command_prompts statuses to include executing/failed, add last_executed_at
-- SQLite doesn't support ALTER CHECK, so recreate the table
CREATE TABLE command_prompts_new (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    prompt_md TEXT NOT NULL,
    task_ids TEXT NOT NULL DEFAULT '[]',
    task_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'under_review' CHECK(status IN ('under_review', 'approved', 'draft', 'in_progress', 'executing', 'completed', 'failed')),
    execution_mode TEXT NOT NULL DEFAULT 'manual' CHECK(execution_mode IN ('manual', 'auto')),
    approved_at TEXT,
    last_executed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO command_prompts_new (id, project_id, title, prompt_md, task_ids, task_count, status, execution_mode, approved_at, created_at, updated_at)
SELECT id, project_id, title, prompt_md, task_ids, task_count, status, execution_mode, approved_at, created_at, updated_at FROM command_prompts;

DROP TABLE command_prompts;

ALTER TABLE command_prompts_new RENAME TO command_prompts;
