-- 0069: Weekly board meetings. Convened by the scheduler (job_type='board_meeting'),
-- executed by the board daemon (board.ts) on studio: agenda draft -> board query
-- (initiated_by='board_meeting', normal orchestration) -> extraction pass -> report
-- + actionables. Actionables are CEO-approved into chairman chat or project prompts.
CREATE TABLE IF NOT EXISTS board_meetings (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'preparing'
                    CHECK(status IN ('preparing','in_session','consolidating','complete','error')),
  agenda_md       TEXT,
  report_md       TEXT,
  error           TEXT,
  query_id        TEXT REFERENCES board_queries(id),
  job_run_id      TEXT,
  chat_message_id TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_board_meetings_created ON board_meetings(created_at DESC);

CREATE TABLE IF NOT EXISTS board_meeting_actionables (
  id               TEXT PRIMARY KEY,
  meeting_id       TEXT NOT NULL REFERENCES board_meetings(id),
  seq              INTEGER NOT NULL DEFAULT 0,
  title            TEXT NOT NULL,
  body_md          TEXT NOT NULL,
  rationale        TEXT,
  suggested_target TEXT NOT NULL DEFAULT 'chairman'
                     CHECK(suggested_target IN ('chairman','project')),
  project_id       TEXT,
  status           TEXT NOT NULL DEFAULT 'proposed'
                     CHECK(status IN ('proposed','approved','dismissed','executed')),
  final_text       TEXT,
  final_target     TEXT,
  final_project_id TEXT,
  executed_ref     TEXT,
  error            TEXT,
  approved_at      TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_meeting_actionables ON board_meeting_actionables(meeting_id, seq);
