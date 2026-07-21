-- 0084: Deckle interactive presentations (2026-07-16)
--
-- Deckle (a configurable interactive-deck host) turns a
-- JSON outline into a live deck the audience follows on their phones, tapping
-- bullets for AI explanations grounded in the speaker notes. See
-- docs/deckle-presentations.md and ~/projects/visual_timekeeper/docs/DECKLE-API.md.
--
-- Why a table and not a JSON column on projects: a project legitimately has more
-- than one deck at a time — a vc pitch, an enterprise pitch, and a deck per board
-- meeting — and each needs its OWN slug/token/code. A single column would force
-- every regeneration to overwrite the one previous deck, which is the exact failure
-- this table exists to prevent.
--
-- Identity = (project_id, kind, ref_id). `ref_id` is the audience for an investor
-- deck and the meeting id for a board deck. That triple is what makes regeneration
-- reuse a URL: publish looks up the row, finds slug+token, and sends them to
-- /api/publish, which overwrites in place. Without the row we would mint a new URL
-- and silently orphan the link already in an investor's inbox.

CREATE TABLE IF NOT EXISTS deckle_decks (
  id          TEXT PRIMARY KEY,
  -- NULL for board decks: board_meetings is portfolio-wide and has no project_id.
  project_id  TEXT REFERENCES projects(id),
  -- No CHECK: SQLite cannot widen one later (0080 precedent). Validated app-side.
  kind        TEXT NOT NULL DEFAULT 'investor',
  -- Discriminator within (project, kind): audience for 'investor', meeting id for 'board'.
  ref_id      TEXT,
  title       TEXT NOT NULL,
  slug        TEXT NOT NULL,
  -- The ONLY credential we store, and the only secret this feature introduces. It is
  -- Deckle's update key: whoever holds it can overwrite the deck. Never send it to a
  -- browser — the API returns url/code and regenerates server-side using this.
  token       TEXT NOT NULL,
  -- Access code for private decks; NULL when public. Shown in the UI on purpose:
  -- it is what the CEO reads out to the room.
  code        TEXT,
  url         TEXT NOT NULL,
  visibility  TEXT NOT NULL DEFAULT 'private',
  published_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- COALESCE, not a plain UNIQUE(project_id, kind, ref_id): SQLite treats NULLs as
-- distinct, so a plain index would let every board-deck publish insert a duplicate
-- row (project_id IS NULL) and regeneration would mint a fresh URL every time —
-- precisely the bug this table prevents for investor decks.
CREATE UNIQUE INDEX IF NOT EXISTS idx_deckle_decks_identity
  ON deckle_decks(COALESCE(project_id, ''), kind, COALESCE(ref_id, ''));
CREATE INDEX IF NOT EXISTS idx_deckle_decks_project ON deckle_decks(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_deckle_decks_slug ON deckle_decks(slug);

-- ── Audience questions pulled back from a deck ──────────────────────────────
-- Deckle owns the live Q&A; this is marshal's local copy, refreshed by an
-- explicit pull (POST /deckle-decks/:id/questions/refresh) and, for board decks,
-- after the meeting so unanswered questions can feed back into the board loop.
--
-- We store ALL questions with an `answered` flag rather than only the unanswered
-- ones: "unanswered" is a property that flips when the in-deck AI or the presenter
-- answers later, so storing only today's unanswered set would strand a question in
-- marshal's DB as permanently open long after it was answered in the deck.
CREATE TABLE IF NOT EXISTS deckle_deck_questions (
  id           TEXT PRIMARY KEY,
  deck_id      TEXT NOT NULL REFERENCES deckle_decks(id),
  -- Deckle's question id. Unique per deck, so re-pulling updates instead of duplicating.
  question_id  TEXT NOT NULL,
  slide_index  INTEGER NOT NULL DEFAULT 0,
  -- -1 when the question is about the slide rather than a specific bullet.
  bullet_index INTEGER NOT NULL DEFAULT -1,
  text         TEXT NOT NULL,
  votes        INTEGER NOT NULL DEFAULT 0,
  asked_at     TEXT,
  answered     INTEGER NOT NULL DEFAULT 0,
  answer_text  TEXT,
  answered_by  TEXT,
  pulled_at    TEXT NOT NULL DEFAULT (datetime('now')),
  -- Set when a question has been handed back to the board loop, so the daemon
  -- relays each one exactly once. Without it, every poll would re-post the same
  -- unanswered questions to chairman chat for as long as they stay unanswered.
  -- A ledger column, not a timestamp watermark, for the reason spelled out in
  -- 0080: a question can be asked mid-meeting and only pulled later, so "newer
  -- than the last relay" would silently skip it forever.
  relayed_at   TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_deckle_questions_unique ON deckle_deck_questions(deck_id, question_id);
CREATE INDEX IF NOT EXISTS idx_deckle_questions_open ON deckle_deck_questions(deck_id, answered);
