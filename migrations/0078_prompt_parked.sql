-- Park a prompt for later: hides it from Today's "Decide now" queue and the
-- mode notification badges without touching its status, so approval semantics
-- stay intact. NULL = active, timestamp = when it was parked.
ALTER TABLE command_prompts ADD COLUMN parked_at TEXT;
