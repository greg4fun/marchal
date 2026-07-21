-- Per-project OS-level isolation. When isolated=1, every surface that runs a
-- provider CLI against the project (interactive terminal, queued/task/plan/
-- workflow prompts, code-aware generation, the heartbeat executor) plus its
-- terminal and code-server run inside a per-project Docker container that mounts
-- only this project's directory at /workspace. Default 0 = behaviour identical
-- to today (no Docker, direct on the host). Part of the execution-config group
-- alongside default_agent, prompt_agent_provider, skip_permissions, auto_run.
ALTER TABLE projects ADD COLUMN isolated INTEGER NOT NULL DEFAULT 0;
-- How mutable the box is when isolated=1: 'frozen' | 'userspace' | 'apt'.
-- 'userspace' (default) = non-root + persistent per-project Linuxbrew volume.
-- Allowed set enforced in the API, not the DB.
ALTER TABLE projects ADD COLUMN isolation_mode TEXT NOT NULL DEFAULT 'userspace';
