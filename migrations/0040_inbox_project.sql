-- 0040: Unify inbox with tasks.
-- Create a system "Inbox" project, then migrate every unprocessed TEXT inbox row
-- into a task inside that project. Voice items still in transcription remain in
-- the inbox table until transcribed (the API auto-promotes them on transcribe).

INSERT INTO projects (id, name, slug, status, tagline, color, icon, sort_order)
SELECT
  lower(hex(randomblob(8))),
  'Inbox',
  'inbox',
  'building',
  'Default landing zone for unrouted captures',
  '#f59e0b',
  '📥',
  -1
WHERE NOT EXISTS (SELECT 1 FROM projects WHERE slug = 'inbox');

-- Migrate text inbox items → tasks in Inbox project.
INSERT INTO tasks (id, project_id, title, status, priority, due_date, focus_area_id, created_at, updated_at)
SELECT
  lower(hex(randomblob(8))),
  (SELECT id FROM projects WHERE slug = 'inbox'),
  i.content,
  'todo',
  'medium',
  i.due_date,
  i.focus_area_id,
  i.created_at,
  i.created_at
FROM inbox i
WHERE i.processed = 0
  AND COALESCE(i.content_type, 'text') = 'text';

-- Flag those inbox rows as processed so they stop appearing.
UPDATE inbox
SET processed = 1,
    processed_as = 'task',
    processed_at = datetime('now'),
    project_id = (SELECT id FROM projects WHERE slug = 'inbox')
WHERE processed = 0
  AND COALESCE(content_type, 'text') = 'text';
