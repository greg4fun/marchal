-- 0067: GTM / Launch plans. Narrative sections live here as JSON; the checklist
-- is materialised into real tasks rows (milestone='launch', tasks.gtm_plan_id)
-- so launch work shows up in FocusBoard/Today like any other task.
CREATE TABLE IF NOT EXISTS gtm_plans (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id),
  board_query_id  TEXT REFERENCES board_queries(id),
  title           TEXT,
  summary         TEXT,
  sections        TEXT NOT NULL DEFAULT '[]',
  status          TEXT NOT NULL DEFAULT 'generating'
                    CHECK(status IN ('generating','structuring','ready','error','archived')),
  error           TEXT,
  model           TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gtm_plans_project ON gtm_plans(project_id, created_at DESC);

ALTER TABLE tasks ADD COLUMN gtm_plan_id TEXT;
