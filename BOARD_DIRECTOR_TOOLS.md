# Board Director — Available Tools

This is the full set of tools, agent types, and skills the board director can use.

## Core tools (always loaded)

| Tool | What it does |
|------|-------------|
| **Bash** | Run shell commands (foreground or background) |
| **Read** | Read files, images, PDFs, notebooks |
| **Edit** | Exact string replace in a file |
| **Write** | Create/overwrite a file |
| **Agent** | Spawn subagents (see agent types below) |
| **Workflow** | Deterministic multi-agent orchestration |
| **Skill** | Invoke a skill / slash command |
| **AskUserQuestion** | Ask the user a multiple-choice decision |
| **ScheduleWakeup** | Self-pace a `/loop` task |
| **ToolSearch** | Load schemas for deferred tools (below) |

## Deferred tools (callable after ToolSearch loads their schema)

**Task management:** `TaskCreate` · `TaskGet` · `TaskList` · `TaskUpdate` · `TaskOutput` · `TaskStop`

**Scheduling / cron:** `CronCreate` · `CronList` · `CronDelete`

**Agent comms & control:** `SendMessage` · `Monitor` · `PushNotification` · `RemoteTrigger`

**Planning / worktrees:** `EnterPlanMode` · `ExitPlanMode` · `EnterWorktree` · `ExitWorktree`

**Web:** `WebFetch` · `WebSearch`

**Code / editing:** `LSP` · `NotebookEdit` · `DesignSync`

**Google MCP (claude.ai):** `mcp__claude_ai_Gmail__*` · `mcp__claude_ai_Google_Calendar__*` · `mcp__claude_ai_Google_Drive__*` (each has `authenticate` / `complete_authentication`)

## Agent types (for the Agent tool)

- **claude** — catch-all, full tool access (`*`)
- **general-purpose** — research / multi-step search, full tools
- **Explore** — read-only fan-out search (no Edit/Write)
- **Plan** — architecture/planning, read-only
- **claude-code-guide** — Q&A about Claude Code / SDK / API
- **statusline-setup** — configure status line

## Skills

`code-review` · `simplify` · `verify` · `run` · `security-review` · `review` · `deep-research` · `schedule` · `loop` · `init` · `claude-api` · `update-config` · `fewer-permission-prompts` · `keybindings-help`

**Cloudflare skills:** `cloudflare` · `wrangler` · `durable-objects` · `agents-sdk` · `sandbox-sdk` · `workers-best-practices` · `web-perf` · `turnstile-spin` · `cloudflare-email-service`
