-- Web AI jobs: optional execution mode that maps to a composer toggle the
-- content script clicks before submitting (e.g. web search, deep research,
-- image generation). 'default' = a plain prompt with no toggle.
--
-- Modes are provider-specific and best-effort: if the toggle can't be found in
-- the page, the content script runs a normal prompt and notes the degradation
-- in the response rather than failing the job.
ALTER TABLE browser_jobs ADD COLUMN mode TEXT NOT NULL DEFAULT 'default';
