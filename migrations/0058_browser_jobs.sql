-- Web AI jobs: drive a logged-in web LLM (Claude / ChatGPT / Gemini) via the
-- marshal browser extension.
--
-- Flow: the project "Web AI" tab creates a job (provider + prompt). The browser
-- extension's background worker polls /fleet/browser-jobs-queue, opens/focuses a
-- tab to the provider, a content script types the prompt, submits, scrapes the
-- streamed response, and posts it back. On completion the server saves the
-- response as a project note and (when write_to_disk=1) the fleet agent writes a
-- timestamped WEB_AI_RESEARCH_<ts>.md file into the project directory.
CREATE TABLE browser_jobs (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,                          -- 'claude' | 'chatgpt' | 'gemini'
  prompt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',           -- queued | running | done | error
  response TEXT,
  error TEXT,
  browser_id TEXT,                                 -- extension/browser that processed it
  write_to_disk INTEGER NOT NULL DEFAULT 1,        -- write a WEB_AI_RESEARCH_*.md file
  file_path TEXT,                                  -- relative filename once written
  file_written_at TEXT,
  note_id TEXT,                                    -- project note created from the response
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  completed_at TEXT
);
CREATE INDEX idx_browser_jobs_status ON browser_jobs(status);
CREATE INDEX idx_browser_jobs_project ON browser_jobs(project_id, created_at);
