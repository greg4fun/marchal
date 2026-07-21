-- Provider used by the prompt agents that execute the code-aware generation
-- tasks (Generate README / Action Plan / Prompt / Plan). Separate from
-- `default_agent` (which drives regular command-prompt execution). When a
-- generation meta-prompt has its own agent_provider it wins; otherwise the
-- prompt agent runs on this provider. Prompt-agent runs always skip permissions.
ALTER TABLE projects ADD COLUMN prompt_agent_provider TEXT NOT NULL DEFAULT 'claude';
