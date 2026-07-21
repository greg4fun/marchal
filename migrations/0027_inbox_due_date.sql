-- Add due_date to inbox items so they can be scheduled for today
ALTER TABLE inbox ADD COLUMN due_date TEXT;
