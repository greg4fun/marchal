-- Living SPEC.md: investor-facing goal/problem/solution fields, editable in the
-- UI and rendered into each project's SPEC.md via the memory blueprint.
ALTER TABLE projects ADD COLUMN goal TEXT;
ALTER TABLE projects ADD COLUMN problem TEXT;
ALTER TABLE projects ADD COLUMN solution TEXT;
