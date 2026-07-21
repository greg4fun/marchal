-- Phase 1-4: Prompt Dependencies, Multi-Phase Splitting, Execution Blocking, Status Snapshots

-- Add dependency/phase columns to command_prompts
ALTER TABLE command_prompts ADD COLUMN parent_prompt_id TEXT REFERENCES command_prompts(id);
ALTER TABLE command_prompts ADD COLUMN phase_number INTEGER;
ALTER TABLE command_prompts ADD COLUMN phase_label TEXT;
ALTER TABLE command_prompts ADD COLUMN original_prompt_md TEXT;
ALTER TABLE command_prompts ADD COLUMN depends_on TEXT DEFAULT '[]';  -- JSON array of prompt IDs
ALTER TABLE command_prompts ADD COLUMN dependency_override INTEGER DEFAULT 0;
ALTER TABLE command_prompts ADD COLUMN analysis_reasoning TEXT;  -- AI reasoning for task reorder or split

-- Auto-analyse toggle on projects
ALTER TABLE projects ADD COLUMN auto_analyse_tasks INTEGER DEFAULT 0;

-- Prompt status snapshots (Phase 4)
CREATE TABLE IF NOT EXISTS prompt_status_snapshots (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL REFERENCES command_prompts(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  summary TEXT NOT NULL,
  files_modified TEXT DEFAULT '[]',
  decisions_made TEXT DEFAULT '[]',
  system_state TEXT,
  created_at DATETIME DEFAULT (datetime('now'))
);

-- Dependency override audit log (Phase 3)
CREATE TABLE IF NOT EXISTS dependency_override_log (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL REFERENCES command_prompts(id),
  project_id TEXT NOT NULL,
  skipped_dependencies TEXT DEFAULT '[]',  -- JSON array of prompt IDs that were skipped
  reason TEXT,
  created_at DATETIME DEFAULT (datetime('now'))
);
