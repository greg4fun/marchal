-- Agent management enhancements: chairman, tags, guardrails, types, memory

-- Chairman designation (only one at a time, enforced in application)
ALTER TABLE board_agents ADD COLUMN is_chairman INTEGER NOT NULL DEFAULT 0;

-- Agent type: director (board member), worker (task executor)
ALTER TABLE board_agents ADD COLUMN agent_type TEXT NOT NULL DEFAULT 'director';

-- Tags for categorization (JSON array, e.g. ["legal", "finance"])
ALTER TABLE board_agents ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';

-- Per-agent guardrails (text prompt prepended to all queries)
ALTER TABLE board_agents ADD COLUMN guardrails TEXT;

-- Agent-specific strengths for task routing (text description)
ALTER TABLE board_agents ADD COLUMN strengths TEXT;

-- Per-agent memory table
CREATE TABLE IF NOT EXISTS agent_memory (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  agent_id TEXT NOT NULL,
  memory_type TEXT NOT NULL DEFAULT 'context',  -- context, conversation, preference, benchmark
  content TEXT NOT NULL,
  metadata TEXT,  -- JSON for extra fields
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES board_agents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_memory_agent ON agent_memory(agent_id);
CREATE INDEX IF NOT EXISTS idx_agent_memory_type ON agent_memory(agent_id, memory_type);

-- Agent benchmarks table
CREATE TABLE IF NOT EXISTS agent_benchmarks (
  id TEXT PRIMARY KEY DEFAULT (hex(randomblob(8))),
  agent_id TEXT NOT NULL,
  task_description TEXT NOT NULL,
  score INTEGER,          -- 1-10 rating
  duration_seconds INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (agent_id) REFERENCES board_agents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_benchmarks_agent ON agent_benchmarks(agent_id);
