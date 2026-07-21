-- APPLIED on remote (marshal-db) before this file was checked in — the
-- column was created out-of-band via wrangler. Renamed `.applied.sql` so
-- glob-based runners skip it; replaying this against current prod would fail
-- with "duplicate column name: use_personal_context". Keep the statement for
-- fresh-DB rebuilds — rename back to `.sql` first if bootstrapping a new D1.
--
-- Per-agent opt-in: when 1, the board agent receives the CEO's pinned
-- personal_facts (identity, vision, sabotage, guardrails, etc.) prepended to
-- its prompt. Chairman uses the same flag on its own board_agents row.
ALTER TABLE board_agents ADD COLUMN use_personal_context INTEGER NOT NULL DEFAULT 0;
