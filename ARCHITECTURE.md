# marshal — Architecture & Features

## Overview

marshal is a full-stack, ADHD-friendly portfolio command centre for tracking multiple projects, ideas, and ventures from a single dashboard — and then **autonomously executing code work on them** across a fleet of machines and a board of multi-provider AI agents. Deployed on Cloudflare's edge infrastructure.

**Live URL:** http://localhost:8787
**Password-protected** via HMAC-SHA256 cookie auth.

### Two planes

marshal splits cleanly into a **control plane** and an **execution plane**:

- **Control plane (cloud):** the Cloudflare-hosted API + D1 database are the single source of truth. Every surface reads and writes here.
- **Execution plane (local fleet):** long-lived Node daemons on real machines poll the API, run AI coding CLIs (Claude / Codex / Gemini / Ollama / Aider / Cline) inside tmux against real git checkouts, and sync the results back.

### Six runtime surfaces

| Surface | Tech | Role |
|---------|------|------|
| **Web app** | React SPA | Primary UI — dashboard, projects, coach, terminals, board |
| **API Worker** | Hono on Pages Functions | ~267 endpoints, the single backend |
| **Fleet Agent** | `scripts/agent.ts` daemon | Autonomous prompt → code → git execution + code-aware generation |
| **Board Chairman** | `scripts/board.ts` | Multi-provider AI advisory council |
| **Terminal Server** | `scripts/terminal-server.ts` | WebSocket tmux bridge + 2nd executor + cloud terminal relay |
| **Mobile app** | Expo / React Native | 7-tab capture & review on the go |
| **Browser extension** | Manifest V3 | Tab/history capture, URL pastebin |

```
   Web ─┐                                            ┌─ Fleet Agent (agent.ts)
Mobile ─┼─▶ API Worker (Hono, ~267) ─▶ D1 / KV / AI  │   Board Chairman (board.ts)
   Ext ─┘        ▲                                    └─ Terminal Server (WS)
                 └──────── poll /heartbeat (10s) ────────┘  → tmux → claude/codex/gemini
                          CONTROL PLANE  │  EXECUTION PLANE
```

---

## Tech Stack

### Frontend
- **React 18.3** + TypeScript 5.6
- **Vite 5.4** (build tooling)
- **TailwindCSS 3.4** (utility-first styling)
- **Framer Motion 11** (animations)
- **TanStack Query 5.59** (server state, caching, mutations)
- **React Router v6.27** (client-side routing)
- **XTerm.js 6.0** (embedded terminal)
- **@uiw/react-md-editor 4.0** (markdown editing)
- **marked + DOMPurify** (markdown rendering + sanitization)

### Backend
- **Cloudflare Pages Functions** (serverless API, same domain as frontend)
- **Hono.js 4.12** (lightweight API framework inside Pages Functions)
- **Cloudflare D1** (SQLite database at edge, 59 tables)
- **Cloudflare KV** (key-value store for file attachments up to 25MB)
- **Cloudflare Workers AI** (Whisper model for voice transcription)

### CLI Tools & Scripts
- **Node.js + TypeScript** scripts (`scripts/`)
- **tsx 4.19** runtime for local script execution
- Fleet agent daemon, Board of Directors chairman, terminal server
- **tmux** for persistent agent sessions; Python PTY helper bridges tmux ↔ WebSocket
- AI coding CLIs: `claude` (`~/.local/bin`), `codex` (`/opt/homebrew/bin`), `gemini` (`/opt/homebrew/bin`), plus Ollama/Aider/Cline and any enabled board agent

### Mobile
- **Expo + React Native**, Expo Router (file-based tabs)
- `expo-av` (voice), `expo-calendar`, `expo-haptics`, `expo-secure-store`, `expo-file-system`
- AsyncStorage-backed offline sync queue

### Browser Extension
- **Manifest V3** service worker + popup
- `chrome.storage.local` for config/snapshots; Bearer-token API calls

---

## Infrastructure

```
┌─────────────────────────────────────────────────┐
│              Cloudflare Pages                    │
│         marshal.pages.dev                  │
│                                                  │
│  ┌──────────┐  ┌─────────────────────────────┐  │
│  │  Static   │  │   Pages Functions (API)     │  │
│  │  React    │  │   /api/* → Hono.js router   │  │
│  │  SPA      │  │   ~267 endpoints            │  │
│  │  24 routes│  │   Auth + access middleware  │  │
│  └──────────┘  └──────────┬──────────────────┘  │
│                            │                     │
│              ┌─────────────┼─────────────┐       │
│              │             │             │       │
│         ┌────▼───┐   ┌────▼───┐   ┌─────▼──┐   │
│         │   D1   │   │   KV   │   │Workers │   │
│         │ SQLite │   │  Files  │   │  AI    │   │
│         │59 tbls │   │        │   │Whisper │   │
│         └────────┘   └────────┘   └────────┘   │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│              Fleet Agent Network                 │
│                                                  │
│  MacBook Pro     Mac Studio      Windows PC      │
│  (dev)           (always-on,     (gpu, 4090,     │
│                   git origin)     SSH as gsten)  │
│       │               │              │           │
│       └───── API heartbeat + queue polling ──────│
│              Git sync after execution            │
│              tmux session management             │
│              Cloud terminal relay (snapshots)    │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│              Board of Directors                  │
│                                                  │
│  Chairman orchestrates parallel AI agents:       │
│  Claude, Codex, Gemini, Ollama, Aider, Cline    │
│  Each runs in tmux (print mode preferred)        │
│  Inter-agent questions; responses → Chairman     │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│              Local Machine                       │
│                                                  │
│  npx tsx scripts/sync-projects.ts ~/projects     │
│  ├── Scans directories for .md spec files        │
│  ├── Authenticates with MARSHAL_PASSWORD       │
│  ├── POSTs to /api/scanner/sync                  │
│  └── Writes .launchpad marker files              │
└─────────────────────────────────────────────────┘
```

---

## Database Schema (D1 / SQLite, 59 tables)

Migrations `0001`–`0052` (56 numbered files + seed files). Below, tables are grouped by domain. (The raw migration set also contains three SQLite rebuild temp tables — `projects_new`, `command_prompts_new`, `attachments_new` — which are not live tables.)

### Core (5)
- **projects** — each row is a startup/project. `id`, `name`, `slug` (unique), `status`, `tagline`, `spec_md`; `parent_id` (self-FK for grouping); `objective`, `definition_of_done`; scores (`values_score`, `passion_score`, `market_fit_score`, …); AI fields (`ai_recommendation` JSON, `ai_scored_at`); GitHub (`github_repo_url`, `github_last_commit_at/msg`); scanner (`origin_hostname`, `last_scanned_at`, `scan_source_count`); display (`color`, `icon`, `sort_order`); execution config (`default_agent`, `prompt_agent_provider`, `skip_permissions`, `auto_run`); doc/readme freshness columns; timestamps. Status enum: `idea | exploring | building | launched | paused | abandoned | parked | hidden`.
- **tasks** — `project_id` FK, `title`, `description`, `status` (`todo | in_progress | blocked | done`), `priority` (`critical | high | medium | low | someday`), `due_date`, `completed_at`, `is_next_action`, `sort_order`, `energy_required`, `plan_id`, `phase_id`, `milestone`.
- **notes** — `project_id` FK, `content`, `note_type` (`text | voice | photo | link | ai_insight`), `source_url`, `transcription_status`.
- **activity_log** — `project_id`, `action`, `detail`, `created_at`.
- **time_sessions** — sprint/pomodoro/deep-work/research time tracking.

### Settings / Local / Attachments (4)
- **settings** — key-value store (`anthropic_api_key`, `github_token`, `projects_root`, `terminal_url`, `member_execution_guardrails`, custom prompts, …).
- **local_specs** — markdown files discovered by the scanner; `project_id` + `file_path` unique, `content`, `checksum`, `last_modified`.
- **scan_sources** — multi-machine scanner tracking; `project_id` + `hostname` unique, `local_path`, `file_count`, `content_checksum`, `version_label` (`latest | older`).
- **attachments** — `project_id` FK, `file_name`, `mime_type`, `size_bytes`, `source` (`upload | voice | camera`), `transcription` (Whisper); content stored in KV as base64 (`attachment:{id}`).

### Focus / ADHD / Inbox (6)
- **focus_areas** — Kanban focus-board areas (color, sort_order, project assignment).
- **focus_sessions** — pomodoro/sprint/deep_work tracking per task.
- **daily_focus** — today's selected task IDs (JSON array).
- **daily_reflections** — `done_summary`, `blockers`, `next_steps`, `energy_level`.
- **weekly_reviews** — AI weekly summary with wins/improvements/goals.
- **inbox** — quick-capture text/voice items, `processed` flag, optional project/focus-area assignment.

### Plans & Workflow (3)
- **action_plans** — plan container; `status` (active/completed/archived); `is_running` + `run_started_at` drive ordered prompt-chain execution (migration 0051).
- **action_plan_phases** — phases within a plan.
- **workflow_log** — automation audit (task→prompt merges, auto-approval, auto-deploy).

### Command Centre / Prompts (1)
- **command_prompts** — implementation prompts for Claude Code/CLIs. `status` (`under_review | approved | draft | in_progress | executing | completed | failed`); `agent_provider` + `agent_model` per-prompt override; `plan_id`, `phase_number`, `phase_label`, `depends_on` (JSON) for plan chains; `execution_summary`; `skip_permissions`.

### AI Orchestration & Usage (5)
- **agent_runs** — execution history (status, output, duration, token estimate).
- **agent_context** — per-project long-term memory (`last_prompt_id`, `summary`, `files_modified`, `work_history`).
- **prompt_status_snapshots** — execution snapshots (files modified, decisions, system state).
- **dependency_override_log** — audit of skipped dependencies.
- **ai_usage_log** — token usage and cost (per feature/model/project).

### Coach / Profile (4)
- **user_profile** — legacy key-value coach profile (strengths, flow_work, patterns, vision, beliefs, work_style_scores).
- **coach_messages** — conversation history.
- **energy_checkins** — daily energy (1–10), weekly_win, weekly_release.
- **personal_facts** — atomic personal-knowledge facts (category, content, source, pinned).

### Fleet & Machines (9)
- **machines** — registered nodes (hostname, tags, terminal_url, heartbeat, queue/sync/pull toggles).
- **execution_queue** — prompt execution queue with machine targeting; `guarded` flags member-submitted entries carrying injected safety guardrails; lifecycle timestamps (`picked_up_at`, `started_at`, `committed_at`, `synced_at`, `completed_at`).
- **execution_locks** — distributed per-project locking (30-min expiry).
- **sync_state** — git sync status between machines (direction, last_commit_hash, last_sync_at).
- **execution_log** — audit trail (queue entry, sync outcome, commit hash).
- **project_path_overrides** — per-machine path mapping.
- **terminal_snapshots** — cloud-relayed tmux capture (one row per project, upserted) — migration 0047.
- **terminal_watch** — demand-driven polling tracker; the fleet only pushes snapshots while a watcher is recent — migration 0047.
- **terminal_input** — off-LAN terminal input relay; browser enqueues text, agent drains and types into tmux (`consumed_at` flag) — migration 0048.

### Browser & Workspace (6)
- **browser_sessions**, **browser_history**, **browsers**, **browser_snapshots** — extension capture + tab-set snapshots.
- **workspace_configs**, **workspace_activations** — workspace setup (tabs/apps/terminal commands/desktop space) + activation log.

### Board of Directors / Multi-Agent (8)
- **board_agents** — multi-provider agents (claude, codex, gemini, ollama, aider, cline), model, role, personality, guardrails, `is_chairman`, `use_personal_context`, machine assignment.
- **board_queries** — research queries; `initiated_by` (ceo/orchestrator); status (pending/distributed/completed); `consolidated_analysis`.
- **board_responses** — per-agent responses (status, `file_path`, timing).
- **board_query_comments** — CEO comments with `chairman_action`.
- **board_query_attachments** — documents for agent reference.
- **board_agent_questions** — inter-agent questions (from→to or broadcast to chairman; open/answered/closed).
- **agent_memory** — per-agent memory (context/conversation/preference/benchmark).
- **agent_benchmarks** — per-agent performance scoring.

### Orchestrator (1)
- **orchestrator_dispatches** — workflow dispatch history (command, company_key, classification, status, response).

### README Generation (1)
- **project_readmes** — generated README markdown + HTML (model, generated_commit_at, generated_by) — migration 0049. `projects.last_readme_generated_at / readme_write_pending / readme_written_at` drive list badges + the fleet write-to-disk queue (migrations 0049–0050).

### Multi-User & Access Control (5)
- **users** — accounts (email, pbkdf2 `password_hash`, role `superuser | member`, status, last_login_at).
- **project_members** — per-user access level per project (`read | task | execute | full`).
- **project_invitations** — pending/accepted/declined/revoked invitations.
- **user_component_access** — opt-OUT per `(user, project, component)`, hides individual project tabs.
- **user_section_access** — opt-IN per `(user, section)`, grants global nav areas.

### API / Auth (1)
- **api_tokens** — bearer token auth for fleet/mobile/extension (`token_hash`, `lp_` prefix, `expires_at`, `last_used_at`).

---

## Authentication

- Password verified against SHA-256 hash stored as Cloudflare Pages secret (`AUTH_PASSWORD_HASH`)
- HMAC-signed session cookie (`lp_session`) with 30-day expiry
- HttpOnly, Secure, SameSite=Strict
- Middleware checks all requests; static assets pass through
- Unauthenticated page requests get `data-auth="required"` injected into HTML
- Fleet agents authenticate via Bearer tokens (`api_tokens` table)

---

## Access Control & Multi-User

marshal supports a **superuser** (`usr_superuser`, owner of all projects — claimed on first boot) plus invited **member** accounts with scoped access. Superuser and fleet/mobile Bearer tokens bypass all checks — only members are restricted; legacy session cookies without a `uid` resolve to superuser so live sessions don't break. (Migrations `0044_multi_user`, `0045_component_access`, `0046_execution_queue_guarded`.)

**Identity:** HMAC(`AUTH_SECRET`) session cookie carries `{iat,exp,uid,email,role}`. Resolved by identity middleware in `[[route]].ts` onto `c.get('user')`.

**Access levels (per project):** `read < task < execute < full`, stored in `project_members.access_level` (owner/superuser = full + manage). `read` = view, `task` = edit tasks/notes/prompts, `execute` = run prompts, `full` = manage the project.

**Granular grants:**
- `user_component_access` — opt-OUT per `(user, project, component)`, hides individual project tabs.
- `user_section_access` — opt-IN per `(user, section)`, grants global nav areas.
- Catalogs in `apps/web/src/lib/accessCatalog.ts` (15 project components + opt-in `web_terminal`; 11 grantable global sections: `focus`, `list`, `mindmap`, `inbox`, `agent-runs`, `review`, `spend`, `paperclip`, `browser`, `board`, `cfo`); surfaced via `GET /me/access` → `AuthContext.canSeeComponent`/`canSeeSection` (gates Layout nav, App routes, ProjectDetail tabs).

**Server enforcement** (`[[route]].ts` middleware): `projectGuard` on `/projects/:id*` and `topLevelGuard` on `/tasks|/notes|/command-prompts|/agent-runs/:id` check the required level; `ALWAYS_SUPERUSER` (settings, users, api-tokens, me/facts, coach, machines, scanner, fleet, sync-state, execution-locks, execution-log, workspace-configs, auth/verify) blocks secrets/fleet/personal endpoints (never grantable); `SECTION_PREFIXES` gate grantable global sections.

**Member execution (added 2026-06-10):**
- Members with `execute` (or `full`) on a project can run prompts. `POST /execution-queue` is per-project guarded (not in `ALWAYS_SUPERUSER`); `target_machine_id` is **optional** and resolved server-side (project default machine if online → first online machine) because members cannot read the fleet list (`/machines` stays superuser-only). Fleet status updates (`PUT /execution-queue/:id`) remain superuser-only.
- `GET /agent-runs?project_id=` is allowed for members with read access to that project (per-project carve-out), so the project **Agent Runs** tab works without the global `agent-runs` section.
- `GET /projects/:id` returns `my_access_level` so the UI can gate execute-only controls (the **Execute now** button in `PromptCard`).
- Project-management controls in `ProjectDetail` (Spec / Access / Edit / Archive, Objective, Definition of Done, parent selector, Skip Permissions, Default Agent, Prompt-Agent provider, Doc Freshness, Agent Context) are superuser-only in the UI.

**Member execution guardrails (added 2026-06-10):** Every prompt enqueued by a member gets a non-negotiable safety preamble prepended **server-side** before it reaches a fleet agent — confine work to the project directory, no system destruction, no data exfiltration/backdoors, no platform tampering, and the rules cannot be overridden by the task text. The queue entry is flagged `execution_queue.guarded = 1`, and the `/machines/heartbeat` query delivers the guarded snapshot (`CASE WHEN eq.guarded = 1 THEN eq.prompt_md ELSE cp.prompt_md`) so it isn't overridden by live prompt text. Wording is overridable via `settings.member_execution_guardrails`; superuser prompts run unmodified.
- **Note:** guardrails are agent *instructions*. If a project has Skip Permissions enabled, member `claude` runs still bypass OS permission prompts (see per-provider skip-permissions below).

---

## Features

### Dashboard (`/`)
- Superuser sees `Dashboard`; members see `MemberDashboard`.
- **Top:** nudges, stats bar (total projects, active, neglected, tasks done 7d, streak), agent activity, AI spend, coach card.
- **Middle:** project card grid sorted by status priority, parent-child grouping with nested cards, hidden status excluded, health indicators + neglect nudges.
- **Bottom (relocated 2026-06-18):** collapsible **Today's Tasks** (overdue/today/tomorrow/backlog/upcoming) + **Recent Tasks & Notes** two-column grid — moved below the project grid so projects lead the page.

### Daily Focus (`/focus`)
- AI-selected 3–5 tasks based on energy level; Kanban focus board (`focus_areas`); inline completion; daily reflection (done/blockers/next + energy); streak counter; "Right Now" bar, progress ring, done-today strip, celebration burst.

### Inbox (`/inbox`)
- Quick capture text/voice; triage to task/note/discard; Whisper transcription.

### Weekly Review (`/review`)
- AI summary from completed tasks, reflections, activity — Wins / Patterns / Areas to Improve / Suggested Focus.

### List View (`/list`)
- Sortable table: name, status, tasks, last active, created.

### Mind Map (`/mindmap`)
- SVG radial visualization, By Status / By Group modes, interactive (click/zoom/pan/hover).

### Project Detail (`/project/:slug`)
16 tabs, each gated per-project via `canSeeComponent`:
1. **Tasks** — drag-reorder, checkboxes, priorities, energy levels
2. **Notes** — text/voice/photo/link/ai_insight feed
3. **Plan** — AI-generated ordered prompt chain (run/stop)
4. **Roadmap** — timeline view of the prompt chain (legacy phase plans still render)
5. **Command** — implementation prompts with per-prompt agent provider/model selectors, execution queue
6. **Terminal** — project-scoped tmux terminal with multi-agent picker
7. **VS Code** — browser code-server launch
8. **Agent Runs** — execution history for this project
9. **Workflow** — automation settings (task→prompt, auto-merge, auto-approve, auto-deploy)
10. **Files** — upload, voice recorder, camera, Whisper transcription
11. **AI Analysis** — summary + market research
12. **Local Specs** — scanner-discovered markdown files
13. **Spend** — per-project token usage
14. **Workspace** — workspace configs + activation
15. **Activity** — chronological log
16. **Web Terminal** (opt-in `web_terminal`) — guardrailed off-LAN terminal preview + send-prompt input

### Command Centre (`/command-centre`)
- All implementation prompts across projects; filter, manage, execute; per-prompt agent provider/model + agent suggestion/recommendation.

### Terminal (`/terminal`)
- Single embedded xterm.js with persistent tmux sessions, multi-machine tab switching, execute-queue paste, auto-launch Claude Code.

### Terminals (`/terminals`) — NEW
- Fullscreen XTerm.js **grid of up to 8 panes**, each bound to a project on any fleet machine. Auto-balancing rows (a partial last row stretches to fill), ResizeObserver reflow, panes persisted across refresh via `localStorage`. A top-left dropdown "+" adds panes; an LLM/agent picker spins up extra agent sessions (Claude, Gemini, Codex, Ollama, Apex, Fleet Worker, plus enabled board agents). macOS→Linux path translation for WSL/GPU machines.

### Agent Runs (`/agent-runs`)
- Global execution history across all agents and machines.

### Spend (`/spend`)
- AI token usage per project; cost breakdown and trends. (Nav entry now lives under Settings.)

### Browser (`/browser`)
- Browser automation snapshots and session management.

### Orchestrator / Paperclip (`/paperclip`)
- Multi-agent workflow orchestration and dispatch; agent inbox.

### Board of Directors (`/board`)
- Multi-agent AI research: configure agents (Claude/Codex/Gemini/Ollama/Aider/Cline), create queries distributed to all agents, CEO comments with chairman-action tracking, document attachments, inter-agent questions, consolidated response view. The **CFO** view is now a sub-tab here (moved out of top nav).

### Settings (`/settings`)
- Anthropic API key, terminal URL, machine fleet management (online/offline, queue/sync/pull toggles), custom prompts, AI-spend link, guardrail wording. `/settings/me` holds the personal profile; `/admin/users` is the granular access matrix.

---

## API Endpoint Families

One Hono router (`apps/web/functions/api/[[route]].ts`), **~267 endpoints**, project-scoped where possible:

| Family | Responsibility |
|--------|---------------|
| `/projects`, `/tasks`, `/notes` | Core CRUD + parent/child hierarchy, voice-to-task |
| `/dashboard` | Summary, today-tasks segmentation, stalled-project nudges |
| `/focus*`, `/reflections`, `/review/weekly` | Daily focus generation, kanban areas, reflections, AI weekly reviews |
| `/inbox`, `/attachments`, `/transcribe` | Capture → Whisper transcribe → triage; files in KV |
| `/coach` | **SSE** streaming chat w/ tool use, profile, energy check-ins, context |
| `/me/*`, `/me/facts` | Current user, access info, atomic personal-knowledge facts |
| `/users`, `/api-tokens` | Admin user CRUD + role/section/project grants; token lifecycle |
| `/command-prompts`, `/projects/:id/command-prompt/*` | Spec authoring: generate (API or **from-code**), import, split, analyse-split, dependencies, guardrails, force-execute, snapshots |
| `/action-plans`, `/projects/:id/plan/*`, `/projects/:id/ai/plan/from-code` | Action plans + **ordered prompt chains**: generate-from-code, import, run, stop, status |
| `/projects/:id/readme/*` | **README generation via prompt agent**: generate, store, mark-written, html |
| `/projects/:id/workflow*` | Workflow automation: flags, log, process (task→prompt pipeline) |
| `/machines`, `/execution-queue`, `/execution-locks`, `/sync-state`, `/execution-log` | **Fleet coordination** |
| `/projects/:id/terminal-snapshot`, `/terminal-input`, `/web-terminal/ticket`, `/machines/terminal-watch` | **Cloud terminal relay** (off-LAN snapshot/input) |
| `/agent-runs`, `/projects/:id/agent-context` | Execution records + per-project long-term memory |
| `/board/*` | Agents, queries, responses, comments, agent-questions, benchmarks, memory, attachments |
| `/scanner/sync`, `/projects/:id/local-specs` | Multi-machine project/spec discovery |
| `/projects/:id/ai/*` | Claude-powered summarize / research / action-plan |
| `/ai-spend` | Token/cost tracking, custom pricing, budget checks |
| `/projects/:id/doc-freshness` | Doc-staleness reporting |
| `/browser*`, `/orchestrator/*` | Browser session capture; cross-company task dispatch |
| `/workspace-configs` | Per-machine workspace setup |
| `/mobile/*` | Bundled, Bearer-authed mobile endpoints |
| `/auth`, `/settings`, `/health` | Auth, key-value config, health check |

### Realtime channels
- **Coach chat** — SSE over `POST /api/coach/chat`; stream parsed for `delta` text and `[action_type: detail]` tool actions; up to 5 tool-use rounds (create/update task & note, query/list projects).
- **Terminal (live)** — WebSocket to the local terminal server (`input`/`output`/`ping`, 10s heartbeat) when on-LAN.
- **Terminal (cloud relay)** — when off-LAN, the fleet pushes `terminal_snapshots` and drains `terminal_input` via the API (demand-driven by `terminal_watch`), so the web terminal works remotely without a direct socket.
- **Board** — agent response/status surfaced on `BoardPage`.

---

## Web Frontend Detail (`apps/web/src`)

Feature-organized React SPA, auth-gated at mount via `GET /api/auth/check`. **24 routes** in `App.tsx` (6 shared, 11 grantable sections, 6 superuser-only, 1 fallback). **64 component `.tsx` files across 19 feature directories.** All server state flows through **TanStack Query** hooks (`src/hooks/` — `useProjects.ts` holds ~150 query/mutation hooks, plus `useCoach.ts`, `useMe.ts`, `useActiveTask.ts`), keyed and cache-invalidated on mutation. The API client (`src/lib/api.ts`, ~230 methods) is a single `request<T>()` wrapper plus separate clients for the local terminal server (`scanner`, `terminal`, `heartbeatApi`).

**Nav (superuser):** Focus · Dashboard · List · Map · Inbox · Prompts · Command · **Terminals** · Agents · Review · Paperclip · Browser · Board · Settings. (CFO folded into Board; Spend moved under Settings.) Member nav is filtered by granted global sections.

**Polling tiers:** heartbeat / execution queue (5s), agent questions (15s), agent runs (10s), machines (15s), inbox count (30s), generation status / README while in-progress (~8s).

**Cross-cutting:** dark Tailwind theme (gray-950 / gray-800 / indigo); `Layout` shell with Cmd+K quick-add and inbox badge; voice I/O via Web Speech API with Whisper fallback; localStorage persistence for active task, last project, coach panel/voice settings, and open terminal panes.

---

## Execution Plane — the Fleet (`scripts/`)

This is what makes marshal autonomous. Long-lived Node daemons run on each machine, coordinate through the cloud API, and drive real AI coding CLIs in tmux.

### Fleet Agent — `agent.ts` (~1,543 lines)

Per-machine daemon that turns approved prompts into committed code, and runs **code-aware generation** for free via local CLIs.

- **Loops:** poll execution queue (10s), heartbeat (30s — reports IP / terminal URL / tags), auto-queue checker (30s), terminal snapshot relay + input drainer (3s, demand-driven), workflow processor (60s), doc-freshness reporter (10 min), doc-refresh queue (5 min), README write queue (2 min), weekly backup (Sun ≥3am).
- **Auth:** `MARSHAL_TOKEN` Bearer (fallback: password → `lp_session` cookie). Optional TLS certs at `~/.launchpad-certs/`.
- **Queue lifecycle:** `picked_up → executing → committed → synced → done` (or `error` on conflict/failure/timeout; `waiting_for_machine` when the target is offline).
- **Dispatch:** resolves provider (prompt `agent_provider` → project `default_agent` → `claude`; **generation runs resolve from the prompt only**, never falling back to `default_agent`), launches the CLI in a tmux session:
  - **Claude** (interactive): `~/.local/bin/claude [--dangerously-skip-permissions] [--model X]`, waits for the `❯` ready marker, pastes the prompt via tmux load-buffer / paste-buffer.
  - **Codex** (one-shot): `codex [--full-auto]` with prompt on stdin.
  - **Gemini** (interactive): `gemini [--yolo --skip-trust]` with `GEMINI_CLI_TRUST_WORKSPACE=true`.
  - **Board agent / other provider:** uses the `board_agents.cli_command` override (ollama/apex/worker/etc.).
- **Per-provider skip-permissions (2026-06-17):** `skipPerms = isGenerationRun || project.skip_permissions` now applies the right auto-approval flag for **each** provider (`--dangerously-skip-permissions` / `--full-auto` / `--yolo --skip-trust`), so Gemini and Codex no longer block on interactive prompts during unattended runs — closing the prior gap where the toggle only affected Claude.
- **Git-first sync:** detect merge-conflict markers (block) → `git pull --rebase` (block on conflict) → auto-commit if the tree is dirty (`[marshal] Auto-commit before executing: …`) → run → commit (`[marshal] {title} ({MACHINE})`) → push → update `sync_state` / `execution_log`. In the marshal repo it also regenerates `.system-index.md` and amends.
- **Reporting:** captures tmux pane output → `execution_summary` on the prompt + an `agent_runs` record → AI summary via `/agent-runs/:id/summarize` → `execution_log` events. (Generation runs skip the metered summary.)

### Prompt-Agent — code-aware generation without the paid API

A cross-cutting pattern (no dedicated file; embedded in `agent.ts` + API): code-aware AI content is generated by the **fleet CLI**, not the metered Anthropic API. The API enqueues a special meta-prompt; the agent picks it up, **always skips permissions**, runs the CLI against the real repo, writes output to `/tmp`, then **imports it before marking the queue entry `done`** so the UI never sees "done" before the artifact exists.

| Generation title | Temp file | Import endpoint |
|---|---|---|
| `Generate README` | `README.md` + `README.html` in repo (committed) | `POST /projects/:id/readme/store` (HTML cached for the **Show** button) |
| `Generate Action Plan` | `/tmp/lp-action-plan-{id}.json` | `POST /projects/:id/action-plan/import` |
| `Generate Prompt` | `/tmp/lp-command-prompt-{id}.json` | `POST /projects/:id/command-prompt/import` |
| `Generate Prompt (Workflow)` | `/tmp/lp-command-prompt-wf-{id}.json` | same (honors `wf_auto_approve_prompts`) |
| `Generate Plan` | `/tmp/lp-plan-{id}.json` | `POST /projects/:id/plan/import` |

The provider used is the project's **`prompt_agent_provider`** (migration 0052) — a per-project selector separate from `default_agent`, chosen in Project Detail ("Claude Code" / "Codex CLI" / "Gemini CLI").

**Plans as ordered prompt chains (migration 0051):** an action plan is a container + a chain of `command_prompts` linked by `depends_on` and `phase_number`. "Run Plan" sets `is_running=1`, approves each non-completed step as `auto`, and chains `depends_on=[prevId]`; the auto-queue then executes one step at a time independent of the project's global `auto_run`. "Stop" flips `is_running=0`.

### Board Chairman — `board.ts` (~1,312 lines)

A multi-provider "board of directors." The CEO (user) poses a query; every enabled board agent answers in persona; a designated **Chairman** synthesizes.

- **Agents** (`board_agents`): provider, model, role (CEO Advisor, CFO, Legal, Growth…), personality, guardrails, optional `is_chairman`, `use_personal_context`. Per-agent filesystem memory at `board-agents/{id}/memory.md` + `history.md`.
- **Fan-out:** prefers **print mode** (`cat prompt.md | claude -p` / `codex exec --full-auto` / `gemini -p`) for clean stdout; falls back to **interactive tmux** for providers without print support. All pending agents run concurrently (`Promise.allSettled`).
- **Per-provider wall-clock timeouts** (`PROVIDER_EXEC_TIMEOUT_SECONDS`): claude 900s, codex 600s, gemini 600s — enforced via `gtimeout`/`timeout`/perl `alarm`, preventing multi-hour socket hangs.
- **Persona injection** (per provider): Claude `--append-system-prompt`, Codex writes `AGENTS.md` into a per-agent tmpdir, Gemini `-i`. The assembled prompt = core directive + guardrails + (optional) CEO personal facts + board roster + role + persistent memory + recent history + query + attachments.
- **Inter-agent questions:** responses are scanned for `QUESTION TO [role]:` and spawn follow-up board queries.
- **Output:** each response → `board-output/{timestamp}_{agent}_{queryId}.md` (YAML frontmatter); Chairman synthesis → `chairman_{queryId}.md`; statuses tracked in `board_responses`.
- **Launcher** `marshal-board-agent.sh`: standalone wrapper opening one interactive board-agent session with persona injection and an `--auto-write` (skip-permissions) toggle.

### Terminal Server — `terminal-server.ts` (~1,656 lines)

Bridge between the web terminal UI and real shells, **plus a second autonomous executor and the cloud relay**.

- **Sessions** (tmux): interactive `lp-{slug}`, agent `lp-agent-{slug}` (and `lp-agent-{slug}-{key}` for extra picker agents), board `lp-board-{slug}`; CLIs auto-launched with ready-marker detection.
- **WebSocket protocol** (JSON, port 3000 / `TERMINAL_PORT`): `attach`/`session-attached` (with `agent`/`cliCommand`/`skipPermissions`/`sessionType`), `switch-session`, `input`/`output`, `command` (restricted mode), `resize`, `kill-session`, `write-brief`, `ping`/`pong`. A Python PTY helper bridges tmux ↔ WebSocket and handles `TIOCSWINSZ` resizes; sessions survive disconnects.
- **Multi-agent launch:** `agentLaunchCommand(agent, skipPerms)` routes claude/gemini/codex/ollama/apex/worker (and `cliCommand` overrides), so the Terminals grid and the project terminal's "+" picker can run several LLMs side-by-side on one project, each with project-brief context injection.
- **Heartbeat scheduler:** independently polls pending prompts (10–600s, 30s default), runs one prompt per project, feeds the CLI via file-payload + `send-keys`, auto-completes after ~2 idle polls (~60s) or a 30-min timeout, and emits run-completion events the browser drains.
- **Cloud relay:** captures watched panes and pushes `terminal_snapshots`; drains `terminal_input` and types it into tmux (off-LAN send-prompt).
- **REST:** `/sessions`, `/heartbeat*`, `/scan-dir` + `/discover-dirs` (markdown discovery), `/write-temp`, `/vscode/*` (browser code-server), `/setup-project` (git init / bare repo / SSH keys).
- **Security:** path allowlist confined to `$HOME`; restricted member mode (HMAC-SHA256 ticket, command blocklist, no shell metacharacters, single-line ≤2000 chars, sent as `\r`); optional TLS via `TLS_CERT`/`TLS_KEY`; otherwise bound to localhost.

### Supporting scripts
`sync-projects.ts` / `scanner.ts` (discover local project markdown → API), `agent-brief.ts` / `agent-brief-writer.ts` (project briefs injected into prompts), `generate-system-index.ts` (post-commit `.system-index.md`), `backup.ts` (weekly), `workspace-manager.ts` (workspace configs). No new scripts since early June — recent evolution is inside `agent.ts`, `terminal-server.ts`, and `board.ts`.

---

## Mobile App (`apps/mobile`)

Expo + React Native, Expo Router. Bearer-token auth (server URL + token in `expo-secure-store`, verified via `/auth/verify`).

**7 tabs:** Focus (daily kanban + quick-add) · Projects (bucketed by status) · Inbox (text/voice capture + triage) · Prompts (autonomous queue with status/execute) · Calendar (voice-to-event via `expo-calendar`) · Settings (token/URL, sync status, auto-transcribe) · plus an always-on **Capture FAB**.

**Offline-first:** pending tasks/notes/inbox items queue in AsyncStorage; background sync every 30s; retry ≤5× over 7 days; status surfaced in Settings.

**Native:** voice (`expo-av` → `/transcribe`), calendar read/parse, haptics, secure store, file system for attachments. Talks exclusively to the `/mobile/*` and shared API families.

---

## Browser Extension (`packages/browser-extension`)

Manifest V3 (permissions: tabs, history, storage, activeTab; hosts: `marshal.example.com`, `pastebin.example.com`).

- **Background worker:** persistent browser UUID; groups open tabs by domain/category; posts session summaries to `/api/browser-session`; batch-syncs history (≤10k entries, then incremental 7-day) to `/api/browser-history/sync`; **Alt+Shift+U** appends the active tab URL to a pastebin key (read-modify-write, single-writer-safe).
- **Popup:** Session stats · Snapshots (save & restore tab sets) · History sync · Config (server, token, pastebin URL/token).
- Auth via Bearer token in `chrome.storage.local`.

---

## Shared Package (`packages/shared`)

Single source of domain types/constants consumed by web, mobile, and scripts:
- **Types:** `Project`, `Task`, `Note`, `Machine`, `ExecutionQueueEntry`, `ExecutionLock`, `SyncState`, dashboard shapes, and status enums (`ProjectStatus`, `TaskStatus`, `TaskPriority`, `NoteType`).
- **Constants:** status/priority/icon/color maps, health-scoring (days-inactive → color/urgency), slug generation.

---

## End-to-End Flows

**Idea → shipped code (autonomous):**
1. Capture (voice/text) → `inbox` (Whisper transcribes voice).
2. Triage into a project as task/note; AI generates a phased action plan (or a code-aware plan via the prompt agent).
3. CommandCentre turns selected tasks into a `command_prompt` — authored manually, via API, or **from project code** via the prompt agent; AI can split it, add guardrails, resolve questions, set dependencies.
4. Approve + set to auto → enqueued in `execution_queue` for a target machine (or chained via a running Plan).
5. Fleet Agent picks it up → acquires `execution_lock` → `git pull --rebase` → launches Claude/Codex/Gemini in tmux → executes.
6. On completion → commit → push → `sync_state` updated → `agent_runs` + AI summary logged → spend recorded.
7. Web UI reflects status via polling; coach context refreshes.

**Code-aware generation (free):** a "Generate README / Action Plan / Prompt / Plan" button enqueues a meta-prompt → fleet agent runs the project's `prompt_agent_provider` CLI against the real repo → writes `/tmp` (or repo) output → imports before `done`. No metered API cost.

**Strategic decision (board):** CEO posts a `board_query` → `board.ts` fans out to all enabled agents in persona (print mode, per-provider timeouts) → responses saved to `board-output/` and `board_responses`; inter-agent questions may spawn follow-ups → Chairman synthesizes → CEO reviews/comments in `BoardPage`.

**Coaching loop:** `CoachPanel` streams `/coach/chat` (SSE) → Claude with tool use creates tasks/notes and queries projects inline → energy check-ins and personal facts feed future context → weekly review generated from completed tasks + reflections.

---

## Cross-Cutting Concerns

- **Auth:** Bearer tokens (`api_tokens`, SHA-256 hashed, `lp_` prefix) for machine/mobile/extension; HMAC session cookie for web; secrets in `settings` + Pages secrets.
- **Concurrency:** per-project `execution_locks` (30-min expiry) prevent two machines racing the same repo; schedulers run one prompt per project.
- **Consistency:** git-pull-first with auto-commit of dirty trees; `sync_state` exposes push/pull/conflict to the UI.
- **Cost control:** every metered Claude call logs to `ai_usage_log`; `/ai-spend` budget checks per project; custom pricing in `settings`; code-aware generation routed through free fleet CLIs instead of the API.
- **Memory/freshness:** `agent_context` (per-project), `personal_facts` (about the CEO), doc-freshness + readme columns drive proactive `CLAUDE.md` / README regeneration.
- **Observability:** `execution_log`, `agent_runs`, board-output transcripts, heartbeat indicators, cloud terminal snapshots.

---

## Known Gaps & Roadmap

- **CF deploy discovery:** new projects don't know which of 3 Cloudflare accounts to deploy to (an earlier dropdown attempt was reverted).
- **Open items:** Opus 4.8 model pinning/tiering in dispatch; per-project live-URL surfacing; agent self-awareness; visible running-task view; precreated sessions; presenter notes; OpenClaw architecture diagram + killswitches; phone build status; agent→user email/WhatsApp channel; group marshal/provider tabs into separate browser windows.

---

## File Structure

```
marshal/
├── package.json                    # Root monorepo scripts
├── SYSTEM.md                       # System description
├── ARCHITECTURE.md                 # This file
├── FEATURES.md                     # User-facing feature guide
├── FLEET.md                        # Fleet setup and usage
├── migrations/                     # 56 numbered SQL files (0001-0052) + seeds
├── board-output/                   # Board agent response transcripts (.md)
├── scripts/
│   ├── agent.ts                    # Fleet agent daemon (~1543 lines)
│   ├── board.ts                    # Board of Directors chairman (~1312 lines)
│   ├── terminal-server.ts          # WebSocket terminal server + relay (~1656 lines)
│   ├── marshal-board-agent.sh      # Per-provider persona launcher
│   ├── scanner.ts                  # Directory scanner
│   ├── sync-projects.ts            # Remote sync CLI
│   ├── agent-brief.ts              # Project brief generator
│   ├── agent-brief-writer.ts       # Brief persistence
│   ├── generate-system-index.ts    # Post-commit .system-index.md regen
│   ├── backup.ts                   # Weekly backup scheduler
│   └── workspace-manager.ts        # Workspace config management
├── packages/
│   ├── shared/
│   │   ├── types.ts                # Shared TypeScript interfaces
│   │   └── constants.ts            # Statuses, priorities, icons, colors
│   └── browser-extension/          # Manifest V3 extension
│       ├── manifest.json
│       ├── background.js           # Service worker (tab/history capture)
│       └── popup.html / popup.js   # Popup UI
├── plans/                          # Implementation plan documents
└── apps/
    ├── mobile/                     # Expo + React Native
    │   └── app/(tabs)/             # focus, projects, inbox, prompts, calendar, settings, capture
    └── web/
        ├── wrangler.toml           # Cloudflare config (D1, KV, AI bindings)
        ├── functions/
        │   ├── _middleware.ts      # Auth middleware
        │   └── api/
        │       ├── [[route]].ts    # All API routes (Hono, ~267 endpoints)
        │       └── auth/
        │           ├── login.ts
        │           └── check.ts
        └── src/
            ├── App.tsx             # Root with auth + routing (24 routes)
            ├── lib/
            │   ├── api.ts          # API client (~230 methods)
            │   ├── accessCatalog.ts# Project components + global sections
            │   └── health.ts       # Health color logic
            ├── hooks/
            │   ├── useProjects.ts  # ~150 TanStack Query hooks
            │   ├── useCoach.ts     # Coach-specific hooks
            │   ├── useMe.ts        # Current-user hooks
            │   └── useActiveTask.ts
            └── components/         # 64 .tsx files, 19 directories
                ├── Admin/          # UsersAdmin
                ├── AgentRuns/      # GlobalAgentRuns
                ├── Auth/           # LoginPage, InvitationsPage
                ├── Board/          # BoardPage
                ├── Browser/        # BrowserDashboard
                ├── CFO/            # CFOTab (now a Board sub-tab)
                ├── Coach/          # CoachPanel, CoachProfileSetup, DashboardCoachCard
                ├── CommandCentre/  # GlobalCommandCentre, PromptCard
                ├── Dashboard/      # Dashboard, MemberDashboard, HealthIndicator, ListView, ProjectCard
                ├── Focus/          # FocusPage, DailyFocus, FocusBoard, WeeklyReview,
                │                   #   ProgressRing, RightNowBar, DoneTodayStrip, CelebrationBurst
                ├── Inbox/          # InboxProcessor
                ├── MindMap/        # MindMap
                ├── Orchestrator/   # OrchestratorDashboard, AgentInbox
                ├── Project/        # 21 files: ProjectDetail, TaskList, NotesFeed, CommandCentre,
                │                   #   ActionPlanView, ActionPlanGenerator, Roadmap, ProjectTerminalTab,
                │                   #   WebTerminal, ProjectVSCodeTab, AgentRuns, AgentContext, FilesTab,
                │                   #   LocalSpecs, AiAnalysis, ActivityTimeline, ReadmeButton,
                │                   #   SpecEditor, ProjectAccess, WorkflowSettings, DocFreshnessRow
                ├── Settings/       # Settings, PersonalProfile, ProfilePage
                ├── Shared/         # Layout, QuickAddModal, MarkdownPreview, StatusBadge,
                │                   #   AgentExecutionToasts, HeartbeatIndicator
                ├── Spend/          # SpendDashboard, ProjectSpend
                ├── Terminal/       # Terminal, TerminalQueueSidebar
                └── Terminals/      # TerminalsPage (multi-terminal grid)
```

---

## Documentation & System Awareness

Three-tier documentation keeps Claude Code and fleet agents oriented:

1. **`CLAUDE.md`** (quick reference) — Loaded automatically at conversation start. Commands, file map, conventions, don'ts. Under 150 lines. Auto-regenerated by marshal when project docs go stale.
2. **`.system-index.md`** (auto-generated) — Tables, endpoints, routes, components. Regenerated by `npx tsx scripts/generate-system-index.ts`. Fleet agent auto-regenerates after commits.
3. **`SYSTEM.md` + `ARCHITECTURE.md`** (manual) — Comprehensive docs updated when features or architecture change.

The fleet agent (`scripts/agent.ts`) runs `generate-system-index.ts` post-commit and amends the result. Failures are non-fatal — execution continues regardless.

## Cloudflare Resources

| Resource | ID |
|----------|----|
| Pages Project | your Cloudflare Pages project (optional cloud runtime) |
| D1 Database | `REPLACE_WITH_YOUR_D1_DATABASE_ID` (marshal-db) |
| KV Namespace | `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` |
| Workers AI | Whisper (`@cf/openai/whisper`) |
| Auth Secret | `AUTH_PASSWORD_HASH` (Pages secret) |
| HMAC Secret | `AUTH_SECRET` (Pages secret) |
```

