-- Allow inbox items to be assigned to focus areas
ALTER TABLE inbox ADD COLUMN focus_area_id TEXT REFERENCES focus_areas(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inbox_focus_area ON inbox(focus_area_id);
