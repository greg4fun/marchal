-- Per-project opt-in: inject THIS host's LLM CLI login files (Claude Code, Codex,
-- Gemini) into the isolated box so the user doesn't have to /login inside every
-- container. Credentials are written into the box's ephemeral tmpfs at attach time
-- and vanish when the box is removed.
--
-- SECURITY: only ever applied on the owner/trusted attach path. It is NEVER stamped
-- into the signed web-terminal ticket, so a member's box never receives the host
-- owner's login. Only meaningful when isolated = 1.
ALTER TABLE projects ADD COLUMN share_cli_creds INTEGER NOT NULL DEFAULT 0;
