-- Structured commit data for the Git Tree tab's graphical diagram. The agent
-- stores a JSON array of recent commits ({h,p,refs,s,a,d}) alongside the text
-- log, so the web app can draw an SVG commit graph (nodes + parent edges).
ALTER TABLE vcs_graph ADD COLUMN commits TEXT;
