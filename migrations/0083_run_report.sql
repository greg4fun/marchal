-- 0083: structured run report (2026-07-16)
-- Unattended runs end their final message with a fenced JSON run_report
-- (summary, files_changed, commit, assumptions); agent.ts parses it and stores
-- it here so runs carry structured evidence, not just pane scrollback.
ALTER TABLE agent_runs ADD COLUMN run_report TEXT;
