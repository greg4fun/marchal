-- Per-prompt agent/provider selection for command centre
ALTER TABLE command_prompts ADD COLUMN agent_provider TEXT NOT NULL DEFAULT 'claude';
ALTER TABLE command_prompts ADD COLUMN agent_model TEXT;

-- Inter-agent communication / open questions
CREATE TABLE IF NOT EXISTS board_agent_questions (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  from_agent_id TEXT NOT NULL,
  to_agent_id TEXT,  -- NULL = broadcast to chairman
  question_text TEXT NOT NULL,
  answer_text TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open, answered, closed
  query_id TEXT,  -- optional link to board query
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (from_agent_id) REFERENCES board_agents(id) ON DELETE CASCADE,
  FOREIGN KEY (to_agent_id) REFERENCES board_agents(id) ON DELETE SET NULL,
  FOREIGN KEY (query_id) REFERENCES board_queries(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_questions_from ON board_agent_questions(from_agent_id);
CREATE INDEX IF NOT EXISTS idx_agent_questions_to ON board_agent_questions(to_agent_id);
CREATE INDEX IF NOT EXISTS idx_agent_questions_status ON board_agent_questions(status);
