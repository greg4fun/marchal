-- Mark execution_queue entries that were enqueued by a non-superuser (member).
-- When set, the queued prompt_md already contains injected safety guardrails and
-- the heartbeat delivers that guarded snapshot instead of the live prompt text.
ALTER TABLE execution_queue ADD COLUMN guarded INTEGER DEFAULT 0;
