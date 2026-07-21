-- Operator modes for member accounts (docs/MODES.md D21). A member can be
-- assigned one or more personas (built-in OR custom editor-created ids);
-- assigned members get the mode shell instead of the legacy section nav.
--
-- user_catalog_access is the granular per-user matrix over mode-catalog
-- component ids: visible = 0 hides that component for the user EVERYWHERE,
-- overriding whatever their modes would show (e.g. deny 'terminals' and
-- Developer mode renders without terminals for them). This governs UI
-- mounting; endpoint-level security remains the existing member middleware.

CREATE TABLE IF NOT EXISTS user_modes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, mode_id)
);
CREATE INDEX IF NOT EXISTS idx_user_modes_user ON user_modes(user_id);

CREATE TABLE IF NOT EXISTS user_catalog_access (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  component_id TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, component_id)
);
CREATE INDEX IF NOT EXISTS idx_uca2_user ON user_catalog_access(user_id);
