-- Project workflow automation settings
ALTER TABLE projects ADD COLUMN wf_auto_task_to_prompt INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN wf_auto_merge_similar INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN wf_auto_approve_prompts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN wf_auto_deploy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN wf_deploy_keyword TEXT DEFAULT 'deploy to prod';

-- Workflow automation audit log
CREATE TABLE IF NOT EXISTS workflow_log (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  source_task_ids TEXT,
  result_prompt_id TEXT,
  merged_task_ids TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX IF NOT EXISTS idx_workflow_log_project ON workflow_log(project_id, created_at DESC);
