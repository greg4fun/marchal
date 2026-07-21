-- User's self-knowledge profile (filled in once, editable anytime)
CREATE TABLE IF NOT EXISTS user_profile (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Coach conversation history (persisted across sessions)
CREATE TABLE IF NOT EXISTS coach_messages (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    context_snapshot TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Daily energy check-ins
CREATE TABLE IF NOT EXISTS energy_checkins (
    id TEXT PRIMARY KEY,
    energy_level INTEGER NOT NULL CHECK(energy_level BETWEEN 1 AND 10),
    weekly_win TEXT,
    weekly_release TEXT,
    checkin_date TEXT NOT NULL DEFAULT (date('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed the user_profile with empty defaults
INSERT OR IGNORE INTO user_profile (key, value) VALUES
    ('strengths', ''),
    ('flow_work', ''),
    ('avoidance_patterns', ''),
    ('twelve_month_vision', ''),
    ('sabotage_pattern', ''),
    ('work_style_scores', '{"building":5,"research":5,"strategy":5,"admin":5}'),
    ('conflicted_projects', ''),
    ('limiting_belief', '');
