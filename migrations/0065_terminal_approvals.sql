-- Live Claude Code terminal approvals.
-- The fleet agent scans interactive tmux sessions for a "Do you want to proceed?"
-- permission prompt and reports it here; the web Revenue tab shows pending ones
-- and lets the operator answer; the agent picks the answer up and sends the keystroke
-- back into the session. Board/auto sessions run with --dangerously-skip-permissions
-- so they never produce a prompt — only interactive sessions land rows here.
CREATE TABLE IF NOT EXISTS terminal_approvals (
  id            TEXT PRIMARY KEY,
  machine_id    TEXT,
  session_name  TEXT NOT NULL,
  slug          TEXT,
  project_id    TEXT,
  -- stable id for one on-screen prompt = hash(session + question) so repeated
  -- scans of the same unanswered prompt upsert one row.
  fingerprint   TEXT NOT NULL,
  question      TEXT NOT NULL,
  options_json  TEXT,                 -- JSON: [{ "n": "1", "label": "Yes" }, ...]
  -- pending      → waiting on the operator
  -- answer_pending → the operator chose; agent hasn't sent the keystroke yet
  -- answered     → keystroke sent
  -- resolved     → prompt vanished from the pane (answered in-terminal or cancelled)
  status        TEXT NOT NULL DEFAULT 'pending',
  answer        TEXT,                 -- key to send, e.g. "1"
  answer_label  TEXT,
  detected_at   TEXT DEFAULT (datetime('now')),
  answered_at   TEXT,
  updated_at    TEXT DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_terminal_approvals_fp
  ON terminal_approvals(machine_id, session_name, fingerprint);
CREATE INDEX IF NOT EXISTS idx_terminal_approvals_status
  ON terminal_approvals(status);
