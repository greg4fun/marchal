-- Core: Projects (startups, ideas, initiatives)
CREATE TABLE projects (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'idea'
        CHECK(status IN ('idea', 'exploring', 'building', 'launched', 'paused', 'abandoned', 'parked')),
    tagline TEXT,
    spec_md TEXT,
    values_score INTEGER DEFAULT 0,
    passion_score INTEGER DEFAULT 0,
    market_fit_score INTEGER DEFAULT 0,
    risk_failure_score INTEGER DEFAULT 0,
    risk_success_score INTEGER DEFAULT 0,
    ai_recommendation TEXT,
    ai_scored_at TEXT,
    github_repo_url TEXT,
    github_last_commit_at TEXT,
    github_last_commit_msg TEXT,
    last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_at TEXT,
    color TEXT DEFAULT '#6366f1',
    icon TEXT DEFAULT '🚀',
    sort_order INTEGER DEFAULT 0
);

-- Tasks within projects
CREATE TABLE tasks (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'todo'
        CHECK(status IN ('todo', 'in_progress', 'blocked', 'done')),
    priority TEXT DEFAULT 'medium'
        CHECK(priority IN ('critical', 'high', 'medium', 'low', 'someday')),
    due_date TEXT,
    completed_at TEXT,
    is_next_action BOOLEAN DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    sort_order INTEGER DEFAULT 0
);

-- Notes (text, transcribed voice, photo captions)
CREATE TABLE notes (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    note_type TEXT NOT NULL DEFAULT 'text'
        CHECK(note_type IN ('text', 'voice', 'photo', 'link', 'ai_insight')),
    source_url TEXT,
    transcription_status TEXT DEFAULT 'none'
        CHECK(transcription_status IN ('none', 'pending', 'processing', 'completed', 'failed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Activity log
CREATE TABLE activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Time sessions
CREATE TABLE time_sessions (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_minutes INTEGER,
    notes TEXT,
    session_type TEXT DEFAULT 'sprint'
        CHECK(session_type IN ('sprint', 'pomodoro', 'deep_work', 'research'))
);

-- Settings
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_notes_project ON notes(project_id);
CREATE INDEX idx_activity_project ON activity_log(project_id);
CREATE INDEX idx_projects_status ON projects(status);
CREATE INDEX idx_projects_last_activity ON projects(last_activity_at);
