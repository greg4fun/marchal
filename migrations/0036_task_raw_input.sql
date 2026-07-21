-- Preserve original user input before AI summarization
ALTER TABLE tasks ADD COLUMN raw_input TEXT;
