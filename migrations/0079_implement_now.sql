-- Implement Now pipeline: marks prompts created by the per-task "Implement now"
-- button so the queue close-out can chain the production deploy automatically
-- (task -> prompt -> execute -> deploy).
ALTER TABLE command_prompts ADD COLUMN implement_now INTEGER DEFAULT 0;
