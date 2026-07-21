-- Add skip_permissions flag to projects for Claude --dangerously-skip-permissions
ALTER TABLE projects ADD COLUMN skip_permissions INTEGER NOT NULL DEFAULT 0;
