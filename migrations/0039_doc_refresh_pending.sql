-- Phase 3 of project-specific agent integration: lets the UI request a
-- knowledge refresh and the fleet agent pick it up on its next poll.
-- Fleet agent clears the flag once it has written memory files and called
-- /doc-freshness/mark-refreshed.

ALTER TABLE projects ADD COLUMN doc_refresh_pending INTEGER NOT NULL DEFAULT 0;
