-- Off-LAN terminal input relay. The browser can't reach the machine directly, so
-- "send prompt" text is queued here; the fleet agent drains it and types it into
-- the project's live tmux session via send-keys. Mirror of terminal_snapshots
-- (output) in the other direction (input).
CREATE TABLE IF NOT EXISTS terminal_input (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL,
  text         TEXT NOT NULL,
  submit_enter INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  consumed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_terminal_input_pending
  ON terminal_input (project_id, consumed_at);
