-- "Create README" — write to the project directory (not just the DB).
-- After the Worker generates a README into `project_readmes`, it flags the
-- project so a fleet agent (which has filesystem access to the project's
-- `project_path`) writes README.md + README.html into the repo on its next
-- poll, then clears the flag. Mirrors the existing doc-refresh queue pattern.
ALTER TABLE projects ADD COLUMN readme_write_pending INTEGER DEFAULT 0;
ALTER TABLE projects ADD COLUMN readme_written_at TEXT;
