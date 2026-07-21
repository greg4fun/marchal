-- Manual override for a project's local dev URL.
--
-- When set, the "Open Local" button uses this verbatim instead of the
-- auto-detected http://<machine LAN IP>:<local_port>. Blank/NULL = fall back to
-- automatic detection. Lets the user point at a custom host/port/scheme (e.g. a
-- tunnel, an https dev server, or a non-default IP) without losing auto-detect.
-- (prod_url, added in 0056, is already manual + auto-captured-on-deploy.)
ALTER TABLE projects ADD COLUMN local_url TEXT;
