ALTER TABLE inbox ADD COLUMN content_type TEXT DEFAULT 'text' CHECK(content_type IN ('text', 'voice'));
ALTER TABLE inbox ADD COLUMN transcription TEXT;
