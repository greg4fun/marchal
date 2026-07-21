-- Board of Directors: AI multi-agent research system

CREATE TABLE IF NOT EXISTS board_agents (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  name TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'claude',  -- claude, codex, gemini, opencode, aider, cline, ollama
  model TEXT,                                -- e.g. claude-sonnet-4-5-20250514, gpt-4o, gemini-2.5-pro
  role TEXT,                                 -- e.g. "Senior Solicitor", "Financial Advisor"
  personality TEXT,                           -- Detailed personality/expertise prompt
  cli_command TEXT,                           -- Override CLI command (e.g. "claude", "codex", "gemini")
  api_mode INTEGER NOT NULL DEFAULT 0,       -- 0=CLI, 1=API
  auto_write INTEGER NOT NULL DEFAULT 0,     -- 0=ask before writes, 1=auto-write enabled
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS board_queries (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  query_text TEXT NOT NULL,
  initiated_by TEXT NOT NULL DEFAULT 'ceo',  -- ceo, orchestrator
  status TEXT NOT NULL DEFAULT 'pending',     -- pending, distributed, completed
  consolidated_analysis TEXT,                 -- Orchestrator's final analysis
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS board_responses (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  query_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  content TEXT,
  file_path TEXT,                             -- Path to saved markdown file
  status TEXT NOT NULL DEFAULT 'pending',     -- pending, running, completed, failed, timed_out
  started_at TEXT,
  ended_at TEXT,
  duration_seconds INTEGER,
  error_info TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (query_id) REFERENCES board_queries(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES board_agents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_board_responses_query ON board_responses(query_id);
CREATE INDEX IF NOT EXISTS idx_board_responses_agent ON board_responses(agent_id);
CREATE INDEX IF NOT EXISTS idx_board_queries_status ON board_queries(status);
