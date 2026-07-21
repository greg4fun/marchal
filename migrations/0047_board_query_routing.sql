-- Chairman routing: queries are dispatched to a selected subset of agents, not all.
-- routing_info stores JSON: { mode: 'auto' | 'explicit' | 'all', rationale: string, selected: string[] }
ALTER TABLE board_queries ADD COLUMN routing_info TEXT;
