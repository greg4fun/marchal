-- Per-project documentation freshness tracking.
-- Phase 1 of project-specific agent integration: lets the UI and default agent
-- detect when a project's CLAUDE.md / .claude/memory/*.md lags behind git history
-- so agent knowledge can be refreshed before a user starts a conversation.

-- When agent knowledge was last refreshed for this project (marshal-side action).
-- NULL = never refreshed.
ALTER TABLE projects ADD COLUMN last_documentation_update TEXT;

-- Latest project commit the system has observed (reported by the fleet agent
-- running `git log -1` on the project path, or by sync-projects.ts).
-- Used as the comparison point against last_documentation_update.
ALTER TABLE projects ADD COLUMN last_known_commit_at TEXT;
ALTER TABLE projects ADD COLUMN last_known_commit_sha TEXT;

-- When the freshness was last polled (informational — lets UI show "checked X ago").
ALTER TABLE projects ADD COLUMN last_doc_check_at TEXT;
