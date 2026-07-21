-- 0082: print-mode unattended runs + CLI restart on personality change (2026-07-16)

-- Per-project opt-in: unattended runs execute as `claude -p` print runs with a
-- real exit code instead of TUI paste + pane heuristics. Nothing hardcoded —
-- projects opt in individually.
ALTER TABLE projects ADD COLUMN print_mode INTEGER DEFAULT 0;

-- Set when an agent's personality changes; the board daemon bounces the
-- agent's CLI session so the next launch injects the NEW persona (personas are
-- injected at session launch, so a live session keeps the old one otherwise).
ALTER TABLE board_agents ADD COLUMN session_restart_pending INTEGER DEFAULT 0;

-- marshal pilots print mode first.
UPDATE projects SET print_mode = 1 WHERE slug = 'marshal';

-- Wendy already updated personalities before this restart mechanism existed —
-- flag those agents so their live sessions reload the new persona.
UPDATE board_agents SET session_restart_pending = 1
WHERE id IN (SELECT agent_id FROM agent_personality_versions WHERE changed_by = 'wendy');
