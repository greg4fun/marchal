-- Action plan re-pointed from tasks to an ordered chain of single-run prompts.
-- A plan = an action_plans row (container) + its command_prompts (linked via
-- plan_id, ordered by phase_number, sequenced via depends_on). "Run Plan" sets
-- is_running=1 so the existing auto-queue executes the chain one prompt at a
-- time even when the project's global auto_run is off.

ALTER TABLE command_prompts ADD COLUMN plan_id TEXT;
CREATE INDEX IF NOT EXISTS idx_command_prompts_plan ON command_prompts(plan_id);

ALTER TABLE action_plans ADD COLUMN is_running INTEGER DEFAULT 0;
ALTER TABLE action_plans ADD COLUMN run_started_at TEXT;
