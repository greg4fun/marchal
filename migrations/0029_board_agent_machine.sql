-- Add machine assignment to board agents
ALTER TABLE board_agents ADD COLUMN machine_id TEXT REFERENCES machines(id) ON DELETE SET NULL;
