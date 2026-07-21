-- PitchPacks for Investor/Pitch mode (docs/MODES.md Phase 5). One row per
-- (project, audience) with JSON panel columns (gtm_plans precedent, D10).
-- BOUND metrics (eval pass rate, cost/Mtok, partner ROI, channel signals) are
-- NEVER stored here — computed at read time from AI Operator / Publisher data
-- so the pitch can't drift from the operations (D11).

CREATE TABLE IF NOT EXISTS pitch_packs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  -- Audience tunes the ask (slide 10): vc = raise, internal = mandate/pilot,
  -- enterprise = design partnership. Evidence upstream stays identical.
  audience TEXT NOT NULL DEFAULT 'vc' CHECK(audience IN ('vc','internal','enterprise')),
  one_pager_md TEXT,
  one_pager_source TEXT NOT NULL DEFAULT 'authored'
    CHECK(one_pager_source IN ('authored','seeded_readme')),
  one_pager_needs_review INTEGER NOT NULL DEFAULT 0,
  -- JSON [{key,title,body_md,speaker_notes_md}] x10 — keys from shared DECK_SLIDE_KEYS
  deck TEXT NOT NULL DEFAULT '[]',
  -- JSON [{question_key,answer_md,status:'empty'|'draft'|'pitch_ready'}] x4 — keys from shared DD_QUESTION_KEYS
  dd_answers TEXT NOT NULL DEFAULT '[]',
  -- JSON {gross_margin_pct,target_margin_pct,cogs_levers:[{key,done,note}],pricing_model,pricing_notes_md,margin_path_md}
  unit_economics TEXT NOT NULL DEFAULT '{}',
  -- JSON {buying_committee_md,pilot_to_paid_md,positioning_md}
  gtm_evidence TEXT NOT NULL DEFAULT '{}',
  -- JSON {narrative_md,metrics:[{label,value,as_of}]}
  traction TEXT NOT NULL DEFAULT '{}',
  -- JSON {eu_ai_act_tier,gdpr_status,tdm_audit_status,notes_md}
  compliance TEXT NOT NULL DEFAULT '{}',
  moat_statement_md TEXT,
  -- 0..1, recomputed server-side on every write (weights in the API handler)
  completeness_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft','in_review','pitch_ready','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pitch_packs_proj_aud ON pitch_packs(project_id, audience);
