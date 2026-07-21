-- Add execution_summary to command_prompts for storing what was implemented
ALTER TABLE command_prompts ADD COLUMN execution_summary TEXT;
