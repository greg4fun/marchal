-- Project-level default agent for prompt execution
ALTER TABLE projects ADD COLUMN default_agent TEXT NOT NULL DEFAULT 'claude';
ALTER TABLE projects ADD COLUMN auto_recommend_agent INTEGER NOT NULL DEFAULT 0;

-- Change command_prompts agent_provider to allow NULL (meaning "use project default")
-- SQLite doesn't support ALTER COLUMN, but the existing DEFAULT 'claude' is fine
-- NULL will mean "use project default", non-null means explicit override
