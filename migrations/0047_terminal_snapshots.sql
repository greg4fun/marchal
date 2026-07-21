-- Cloud-relayed terminal preview.
-- The fleet agent periodically captures `tmux capture-pane` for the project's
-- agent session and pushes it here, so members can watch the live terminal from
-- anywhere (e.g. a phone off the LAN) without a direct WebSocket to the machine.
-- One row per project: the latest snapshot, upserted on every push.
CREATE TABLE IF NOT EXISTS terminal_snapshots (
  project_id  TEXT PRIMARY KEY,
  machine_id  TEXT,
  session     TEXT,
  content     TEXT NOT NULL,
  captured_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Demand-driven capture: the browser bumps last_seen_at every time it polls a
-- project's snapshot (i.e. while the tab is open). The fleet agent reads this and
-- only captures+pushes panes that are actually being watched, so an idle machine
-- with no viewers does zero captures and zero snapshot writes.
CREATE TABLE IF NOT EXISTS terminal_watch (
  project_id   TEXT PRIMARY KEY,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);
