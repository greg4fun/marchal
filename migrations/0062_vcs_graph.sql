-- VCS commit-graph viewer (per project). The fleet agent computes `jj log` /
-- `git log --graph` for a project's checkout and pushes it here; the web app
-- polls it for the "Git Tree" tab. Demand-driven: the GET sets requested_at,
-- the agent fills content + updated_at on the project's Execution Target machine.
CREATE TABLE IF NOT EXISTS vcs_graph (
  project_id   TEXT PRIMARY KEY,
  machine_id   TEXT,            -- target machine (Execution Target) that should produce it
  content      TEXT,            -- rendered jj + git graph
  error        TEXT,            -- set instead of content when the agent couldn't produce it
  requested_at TEXT,            -- last time a viewer asked for a refresh
  updated_at   TEXT             -- last time the agent pushed content/error
);
