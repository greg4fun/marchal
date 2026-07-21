-- Prompt versioning for the AI Operator mode's prompt library (docs/MODES.md
-- Phase 3). Every body change to a command_prompt records a new version; agent
-- runs stamp the version they executed so traces reconstruct
-- prompt-version <-> run <-> outcome.

CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY,
  prompt_id TEXT NOT NULL REFERENCES command_prompts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  prompt_md TEXT NOT NULL,
  change_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(prompt_id, version)
);
CREATE INDEX IF NOT EXISTS idx_prompt_versions_prompt ON prompt_versions(prompt_id, version DESC);

ALTER TABLE command_prompts ADD COLUMN current_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE agent_runs ADD COLUMN prompt_version INTEGER;

-- Backfill v1 from current bodies so history starts populated, not empty.
INSERT INTO prompt_versions (id, prompt_id, version, title, prompt_md, change_note)
SELECT lower(hex(randomblob(8))), id, 1, title, prompt_md, 'backfill: pre-versioning body'
FROM command_prompts;
