-- GrowthTracks for Publisher/Growth mode (docs/MODES.md Phase 4). One track
-- per product. JSON panel columns follow the gtm_plans precedent (D10);
-- content_items and design_partners are real tables because they need
-- date-range queries and cross-mode aggregation (Investor bindings).

CREATE TABLE IF NOT EXISTS growth_tracks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  -- JSON [{key,name,status:'active'|'paused',started_at}] — the API enforces
  -- the two-channel rule: max 2 active per product.
  channels TEXT NOT NULL DEFAULT '[]',
  -- JSON [{date,channel,metric,value}] (manual entry v1)
  audience_metrics TEXT NOT NULL DEFAULT '[]',
  -- JSON [{step,title,status:'todo'|'doing'|'done',due_date,gtm_plan_id}]
  launch_playbook TEXT NOT NULL DEFAULT '[]',
  -- JSON [{name,where,status:'todo'|'reached'|'replied',note}]
  seeding_list TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_growth_tracks_project ON growth_tracks(project_id);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  growth_track_id TEXT NOT NULL REFERENCES growth_tracks(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id),
  channel TEXT,
  title TEXT NOT NULL,
  body_md TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','published','killed')),
  scheduled_for TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_content_items_sched ON content_items(project_id, status, scheduled_for);

CREATE TABLE IF NOT EXISTS design_partners (
  id TEXT PRIMARY KEY,
  growth_track_id TEXT NOT NULL REFERENCES growth_tracks(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL,
  contact TEXT,
  stage TEXT NOT NULL DEFAULT 'identified'
    CHECK(stage IN ('identified','contacted','in_talks','pilot','converted','lost')),
  notes_md TEXT,
  roi_note TEXT,          -- documented ROI (hours saved, error reduction)
  roi_value_usd REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_design_partners_proj ON design_partners(project_id, stage);
