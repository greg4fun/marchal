-- Per-project local dev + production endpoints.
--
-- local_port: a STABLE, deterministic high port (20000–29999, hashed from the
-- slug) for the project's local dev server. Chosen to avoid the common ports
-- marshal's own infra already occupies (3000 xterm terminal, 3001 scanner,
-- 5173 Vite, 8080/8443 code-server, 8787 API). Assigned at project creation;
-- NULL on legacy rows — the UI falls back to the same hash (portForSlug), so the
-- "Open Local" URL is stable and bookmarkable even before this column is set.
-- marshal does NOT start the server; the user runs their dev server on this
-- port (e.g. PORT=<local_port> npm run dev) and marshal surfaces an
-- "Open Local" button → http://<machine LAN IP>:<local_port>.
--
-- prod_url: the project's Cloudflare Pages production URL (e.g.
-- https://foo.pages.dev). Auto-captured from `wrangler pages deploy` output by
-- the fleet agent on a successful deploy, and editable by hand. Drives the
-- "Open Production" button.
ALTER TABLE projects ADD COLUMN local_port INTEGER;
ALTER TABLE projects ADD COLUMN prod_url TEXT;
