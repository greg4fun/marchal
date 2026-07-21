-- Migration 0044: Multi-user access (auth, ownership, memberships, invitations)
-- Additive & non-destructive. The primary user becomes superuser + owner of all existing projects.

-- 1. Users -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  -- pbkdf2$<iterations>$<saltB64>$<hashB64>; NULL => verify against legacy AUTH_PASSWORD_HASH env (superuser only)
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('superuser','member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

-- 2. Project memberships (per-user access level on a project) ---------------
CREATE TABLE IF NOT EXISTS project_members (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL DEFAULT 'read' CHECK(access_level IN ('read','task','execute','full')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON project_members(project_id);

-- 3. Invitations -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_invitations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  access_level TEXT NOT NULL DEFAULT 'read' CHECK(access_level IN ('read','task','execute','full')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','revoked')),
  invited_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  UNIQUE(project_id, email)
);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON project_invitations(email);

-- 4. Ownership / attribution columns ---------------------------------------
ALTER TABLE projects ADD COLUMN owner_id TEXT REFERENCES users(id);
ALTER TABLE agent_runs ADD COLUMN launched_by_user_id TEXT REFERENCES users(id);

-- 5. Seed superuser. password_hash NULL => legacy env password path.
-- Replace email/name with your own, or set them via env before deploying.
INSERT OR IGNORE INTO users (id, email, name, password_hash, role, status)
VALUES ('usr_superuser', 'admin@example.com', 'Admin', NULL, 'superuser', 'active');

-- 6. Superuser owns every existing project --------------------------------------
UPDATE projects SET owner_id = 'usr_superuser' WHERE owner_id IS NULL;
