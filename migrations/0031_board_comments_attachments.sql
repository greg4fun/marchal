-- Board query comments: CEO can comment on queries, Chairman responds or recalls the board
CREATE TABLE IF NOT EXISTS board_query_comments (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  query_id TEXT NOT NULL REFERENCES board_queries(id) ON DELETE CASCADE,
  author TEXT NOT NULL DEFAULT 'ceo',
  content TEXT NOT NULL,
  chairman_action TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Board query attachments: documents attached to queries for agents to reference
CREATE TABLE IF NOT EXISTS board_query_attachments (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  query_id TEXT NOT NULL REFERENCES board_queries(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
