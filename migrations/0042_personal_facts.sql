-- Atomic personality / self-knowledge facts.
-- Each row is one editable, deletable, pinnable fact. The legacy user_profile
-- table is still read by the coach for backward compatibility; new facts are
-- additive context.
CREATE TABLE IF NOT EXISTS personal_facts (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_personal_facts_category ON personal_facts(category);
CREATE INDEX IF NOT EXISTS idx_personal_facts_pinned ON personal_facts(pinned);
