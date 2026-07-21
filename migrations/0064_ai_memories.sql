-- Parsed AI chat conversations (Claude / ChatGPT / Gemini) captured by the
-- browser extension. Stores only the extracted conversation text (turns), not
-- raw HTML, so it stays compact and searchable. Re-grabbing the same chat
-- updates the row in place (upsert on provider+session_id). Accessible to the
-- Board Chairman for context when answering queries.
CREATE TABLE IF NOT EXISTS ai_memories (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
  provider TEXT NOT NULL,                 -- 'claude' | 'chatgpt' | 'gemini'
  session_id TEXT NOT NULL,               -- conversation id parsed from the URL
  url TEXT NOT NULL,                       -- reopen link (original tab URL)
  title TEXT,                              -- conversation title / first user turn
  content TEXT NOT NULL,                   -- markdown of turns (## You / ## Assistant …)
  turn_count INTEGER NOT NULL DEFAULT 0,
  char_count INTEGER NOT NULL DEFAULT 0,
  browser_id TEXT,                         -- which browser captured it
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per conversation; re-capture updates content/title/updated_at.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_memories_session ON ai_memories(provider, session_id);
CREATE INDEX IF NOT EXISTS idx_ai_memories_created ON ai_memories(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_memories_provider ON ai_memories(provider);
