-- Add execution_mode, approved_at, and extend status for command prompts lifecycle
ALTER TABLE command_prompts ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'manual' CHECK(execution_mode IN ('manual', 'auto'));
ALTER TABLE command_prompts ADD COLUMN approved_at TEXT;
