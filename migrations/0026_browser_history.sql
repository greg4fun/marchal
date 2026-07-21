-- Full browser history storage
CREATE TABLE IF NOT EXISTS browser_history (
  id TEXT PRIMARY KEY,
  browser_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT,
  visit_count INTEGER NOT NULL DEFAULT 1,
  last_visit_time TEXT,
  domain TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_browser_history_browser ON browser_history(browser_id);
CREATE INDEX IF NOT EXISTS idx_browser_history_domain ON browser_history(domain);
CREATE INDEX IF NOT EXISTS idx_browser_history_url ON browser_history(url);
CREATE UNIQUE INDEX IF NOT EXISTS idx_browser_history_browser_url ON browser_history(browser_id, url);

-- Add browser_id to browser_sessions
ALTER TABLE browser_sessions ADD COLUMN browser_id TEXT;

-- Browser registry
CREATE TABLE IF NOT EXISTS browsers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  device_name TEXT,
  user_agent TEXT,
  last_sync_at TEXT,
  history_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
