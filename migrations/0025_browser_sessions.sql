-- Browser session data sent from the extension
CREATE TABLE IF NOT EXISTS browser_sessions (
  id TEXT PRIMARY KEY,
  total_tabs INTEGER NOT NULL DEFAULT 0,
  windows INTEGER NOT NULL DEFAULT 0,
  unique_domains INTEGER NOT NULL DEFAULT 0,
  categories TEXT NOT NULL DEFAULT '{}',
  top_domains TEXT NOT NULL DEFAULT '[]',
  raw_data TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
