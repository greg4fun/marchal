-- Add objective and definition_of_done to projects
ALTER TABLE projects ADD COLUMN objective TEXT;
ALTER TABLE projects ADD COLUMN definition_of_done TEXT;
