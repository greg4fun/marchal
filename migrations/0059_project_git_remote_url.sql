-- Store the canonical git remote (origin) URL for each project so that fleet
-- machines which do NOT yet have the project checked out can clone it when a
-- sync is triggered.
--
-- Flow: when "Sync Now" is hit, every online machine gets a `pulling` sync_state
-- row. The fleet agent on a machine that already has the project reports its
-- `git config --get remote.origin.url` here; machines that are missing the
-- folder read this value (falling back to github_repo_url) and `git clone` it
-- before pulling. See scripts/agent.ts handleSync().
ALTER TABLE projects ADD COLUMN git_remote_url TEXT;
