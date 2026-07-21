<div align="center">

```
███╗   ███╗ █████╗ ██████╗ ███████╗██╗  ██╗ █████╗ ██╗
████╗ ████║██╔══██╗██╔══██╗██╔════╝██║  ██║██╔══██╗██║
██╔████╔██║███████║██████╔╝███████╗███████║███████║██║
██║╚██╔╝██║██╔══██║██╔══██╗╚════██║██╔══██║██╔══██║██║
██║ ╚═╝ ██║██║  ██║██║  ██║███████║██║  ██║██║  ██║███████╗
╚═╝     ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
```

### the command centre for your portfolio of vibe-coded projects

Capture an idea by voice → turn it into a living spec and an implementation plan →
dispatch it to a fleet of AI coding agents that build while you sleep → read the run report →
let your **Board of Directors** review it in a weekly meeting → publish the deck.

Self-hostable · provider-agnostic (Claude / Codex / Gemini / Ollama) · **sandbox-by-default** · Apache-2.0

[![CI](https://github.com/gregstencel/marshal/actions/workflows/ci.yml/badge.svg)](https://github.com/gregstencel/marshal/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node >= 24](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](https://nodejs.org)
[![npm](https://img.shields.io/npm/v/agent-marshal.svg)](https://www.npmjs.com/package/agent-marshal)

<!-- TODO(launch): record per docs/launch/demo-script.md with MARSHAL_DEMO=1 -->
<!-- ![marshal demo](docs/media/demo-loop.gif) -->

</div>

---

## Overview & Purpose

**marshal** is a self-hostable control centre for managing a portfolio of software
projects — especially the sprawl of half-built, AI-generated ("vibe-coded") projects that
pile up when AI writes most of the code. The bottleneck has shifted from *writing* code to
*managing* it: planning, dispatching, reviewing, and governing work across many projects and
machines. marshal fills that gap.

It runs one loop, continuously:

1. **Plan** — capture an idea (text or voice), and turn it into a phased implementation plan
   with discrete prompts, a dependency DAG, and an agent-maintained per-project **SPEC.md**.
2. **Execute** — dispatch those prompts to a *fleet* of autonomous AI coding agents
   (Claude, Codex, Gemini, Ollama) that run against real git checkouts, commit, sync results
   back, and file structured **run reports**.
3. **Decide** — govern the portfolio with a **Board of Directors**: a persistent Chairman
   chat with one-tap decision buttons, scheduled **weekly board meetings** whose actionables
   become real tasks, a daily **doctor** self-check, and a weekly **performance coach** that
   tunes each board agent's personality.

It is built for solo builders and engineering leaders who suddenly have a stack of
AI-generated projects to steer. The whole single-machine product runs locally on
**Node + SQLite** — no Cloudflare account and no cloud database required — and is provider-agnostic,
including a fully-local mode on Ollama with no API key.

> **Heritage.** marshal is the open-core release of a private platform ("LaunchPad") its
> author used to run dozens of AI-built projects. A few internal identifiers (the `lp_session`
> cookie, `lp-` tmux prefixes) keep their legacy names for compatibility; `LAUNCHPAD_*` env
> vars still work but are deprecated in favour of `MARSHAL_*`.

---

## Quickstart (≈5 minutes)

**Prerequisites:** Node.js 24+ (the Docker image uses `node:24-slim`). Optional:
[Ollama](https://ollama.com) for a zero-key AI experience, an Anthropic and/or OpenAI key for
cloud AI and voice transcription, and — for the autonomous fleet — `tmux` plus whichever AI
coding CLIs you want to dispatch to (`claude`, `codex`, `gemini`/`agy`).

**Option A — `npx`** (boots the local control plane and opens the UI):

```sh
npx agent-marshal     # → http://localhost:8787
```

> First boot: your browser opens on a one-time **"create your admin account"** screen — no
> config files needed. (From a git clone, the first run also builds the web UI, ~1 min.)

**Option B — Docker** (whole control plane in one container, SQLite-backed):

```sh
cp .env.example .env  # optional: add a key, or leave empty to use local Ollama
docker compose up     # → http://localhost:8787
```

The default Compose profile is a single self-contained container on SQLite with no external
services. A `scale` profile (`docker compose --profile scale up`) additionally starts Postgres +
Redis — set `POSTGRES_URL`/`REDIS_URL` (see the commented lines in `docker-compose.yml`) to use them.

**Option C — develop from a clone:**

```sh
npm install
npm run dev:selfhost   # API control plane on Node + SQLite (no Cloudflare), port 8787
npm run dev:web        # the React UI (proxies /api → :8787)
npm test               # all suites: security · self-host adapters · council · MCP
```

**Try the Board of Directors right now** (no install state, no key needed with Ollama running):

```sh
npx agent-marshal council "Should I rewrite this service or refactor it?"
```

---

## Key Features

**Works with the agents you already pay for.** marshal is not another coding agent — it is the
mission control you wrap around Claude Code, Codex CLI, Gemini CLI/Antigravity, and Ollama.

### Plan

| Feature | What it does | Needs |
|---|---|---|
| **Command Centre** | Idea → phased plan → implementation prompts → dependency DAG → execution queue. Prompts can be split, given guardrails, and have dependencies resolved before dispatch. | `ANTHROPIC_API_KEY` for AI generation |
| **Living SPEC.md** | Every project carries an agent-maintained `SPEC.md` (goal / problem / solution / capabilities / recent decisions). Fleet agents read it before working and update it after — plus editable investor fields on the project page. | Nothing extra |
| **ADHD focus tools** | Energy-aware daily focus (AI picks 3–5 tasks), quick-capture inbox, voice-to-task transcription, weekly AI reviews, streaks, reflections. | Voice capture needs `OPENAI_API_KEY` (Whisper) |
| **Knowledge layer / RAG** | The browser extension captures AI chats, open tabs, and your reading list into a searchable memory table; local Ollama embeddings power semantic recall for the board — zero cloud key. | The extension + Ollama (optional) |
| **Coach** | Streaming (SSE) chat with tool use that can create/update tasks and notes and query projects inline; builds a personal-context profile over time. | `ANTHROPIC_API_KEY` |

### Execute

| Feature | What it does | Needs |
|---|---|---|
| **Fleet** | Long-lived Node daemons run Claude / Codex / Gemini / Ollama against real git checkouts in `tmux`, commit, push, and sync results back. Live terminals, snapshots, and a Git Tree view per project. The gemini seat auto-detects `agy` (Antigravity CLI) and falls back to `gemini`. | A machine with `tmux` + the agent CLIs you use |
| **Implement Now** | One click on a task: generate a code-aware prompt → dispatch to an agent in `tmux` → execute → commit + sync. Task → shipped diff without leaving the task list. | A fleet machine |
| **Run reports + print mode** | Per-project opt-in unattended runs (`claude -p`) complete on real exit codes instead of terminal-watching; every run files a structured report (summary, diff stats, spend) you can read from the web or mobile. | Nothing extra |
| **Per-project isolation** | Flip a toggle and a project's terminals + agents run inside a per-project Docker container. | Docker + one image build |

### Decide & govern

| Feature | What it does | Needs |
|---|---|---|
| **Board of Directors** | One-command, provider-agnostic multi-agent strategic council. Advisor personas answer in role; a Chairman synthesizes one decisive call. | Nothing (`--provider mock`) · Ollama for local · a key for Claude |
| **Chairman chat + master scheduler** | A persistent Chairman conversation (Board → Chat) with one-tap **decision buttons** when the Chairman needs a call from you. A scheduler runs interval / daily / weekly jobs (timezone-aware): board meetings, doctor checks, coaching, news digests, knowledge sync. | A fleet machine running the board daemon |
| **Weekly board meetings** | Scheduled multi-agent deep-dives: the Chairman drafts an agenda, the board debates, minutes + actionables come back — and each actionable can be approved into a real task or routed to the Chairman chat. | Board daemon |
| **Doctor + Platform Improvement Book** | A daily doctor agent health-checks the platform and writes findings into an agent-authored improvement book; findings can be promoted straight to tasks. | Board daemon |
| **Performance coach** | Weekly 1:1s with every board agent. Personality updates are versioned git-style — review, diff, and roll back any agent's personality at `/admin/personalities`. | Board daemon |

### Present & operate anywhere

| Feature | What it does | Needs |
|---|---|---|
| **8 operator modes** | The web UI is organised into attention-filtered modes — Inventor, Developer, AI Operator, CEO, Investor, Publisher, Admin (+ a superuser-only All) — with a Mode Editor for custom personas, a per-user component matrix, `Cmd+K` palette, and a live shortcut legend (`?`). Spec: [`docs/MODES.md`](docs/MODES.md). | Nothing extra |
| **Deckle interactive decks** | Investor pitch packs and board meetings publish as live interactive presentations: the audience follows on their phones, taps bullets for grounded AI explanations, and asks questions that flow back into marshal (and into the meeting). Deckle host is configurable; regeneration keeps the same URL + access code. | A reachable Deckle deployment |
| **Mobile app** | Expo / React Native client with the same operator modes: voice capture, board **voice calls** (speech in, spoken replies out), Chairman decision relay, and terminal-approval cards you can answer from your phone. | Expo tooling (ships as source) |
| **MCP server** | Drive the command centre + council from any MCP client (Claude Code, etc.) over stdio. | Nothing extra |
| **Self-host runtime** | The entire control plane on Node + SQLite — no vendor lock-in. Storage, cache, and AI are behind adapter interfaces (Postgres/Redis optional; Cloudflare Pages + D1 as an alternative deploy). | Node 24+, or Docker |
| **Browser extension** | Manifest V3 tab/history capture, AI-chat memory parsing (Claude/ChatGPT/Gemini), and a URL pastebin. | Chrome-family browser |

### Security is a feature

marshal runs coding agents autonomously, so it is **safe by default** (full model in
[`docs/SECURITY.md`](docs/SECURITY.md), policy in [`scripts/lib/security.ts`](scripts/lib/security.ts)):

- **No auto-approve out of the box.** The dangerous auto-approve flags
  (`--dangerously-skip-permissions`, `--full-auto`, `--yolo`) are withheld unless the run is inside
  per-project Docker isolation, `MARSHAL_SANDBOX=container`, or you explicitly set
  `MARSHAL_ALLOW_DANGEROUS=1`.
- **Blast-radius containment** — per-task git worktrees plus path guards against the `rm -rf ~/` class.
- **Append-only audit log** of every agent action.
- **Terminal guardrails** — web-terminal access is authorised by HMAC-signed tickets; member-typed
  commands pass a server-side blocklist.
- **Member execution guardrails** — prompts enqueued by non-superusers get a non-negotiable safety
  preamble prepended server-side before reaching an agent.
- **First-boot admin creation** and secrets redacted from `GET /settings` (any `*_api_key`,
  `*_secret`, `*_token`, `*_password` setting is masked).

---

## Operator Modes & Keyboard Shortcuts

The web UI is organised into **operator modes** — attention filters that show one
cognitive context at a time (full spec: `docs/MODES.md`). Switch with the mode chip
next to the logo, `Cmd+K → "Switch to …"`, or the shortcuts below. Press **`?`**
anywhere in the app (or the `?` button in the top-right of the nav) for the live
in-app legend — it always reflects your personas and any custom ones from the
Mode Editor.

### Mode shortcuts

macOS browsers reserve `⌘+digit` for tab switching — **`Ctrl+digit` always works**
(both are handled).

| Shortcut | Mode | Focus question |
|---|---|---|
| `Ctrl/⌘ 1` | 🟠 Inventor | What's worth building next? |
| `Ctrl/⌘ 2` | 🟢 Developer | What needs my decision right now? |
| `Ctrl/⌘ 3` | 🟣 AI Operator | Are the agents reliable and cost-efficient? |
| `Ctrl/⌘ 4` | 🔵 CEO | Is the portfolio pointed at the goal? |
| `Ctrl/⌘ 5` | 🔴 Investor / Pitch | Can I pitch this today and survive scrutiny? |
| `Ctrl/⌘ 6` | 🩵 Publisher / Growth | Is the world hearing about what's live? |
| `Ctrl/⌘ 8` | 🟦 All (superuser only) | Everything at once — the pre-modes view |
| `Ctrl/⌘ 0` | ⚪ Admin | Where is everything, and is the platform itself healthy? |

Custom personas created in **Admin → Mode Editor** get their own digit and appear in
the legend automatically. Members see only the personas assigned to them
(Users → Access → Operator modes).

### Global shortcuts

| Shortcut | Action |
|---|---|
| `Cmd/Ctrl K` | Command palette — projects, pages, actions, mode switches |
| `Cmd/Ctrl N` | Quick capture (task / note / capture / project) from any mode |
| `?` | Keyboard-shortcut legend |
| `Esc` | Close any modal / palette / capture |

### Inside surfaces

| Shortcut | Where | Action |
|---|---|---|
| `↑ ↓ ↵` | Command palette | Navigate and open |
| `← → Space` | Investor Demo Mode | Previous / next slide |
| `Esc` | Demo Mode | Back to the pack editor |
| `↵` | Quick-add inputs | Save (Today, Publisher drafts, evals…) |

## Architecture

marshal splits cleanly into two planes:

- **Control plane** — the Hono API + a database. It is the single source of truth for projects,
  tasks, prompts, the execution queue, the scheduler, board state, and audit logs. The same API
  code runs **either** on Cloudflare Pages Functions + D1 (the original cloud deployment) **or**
  on Node + SQLite via the self-host runtime — only the runtime and bindings differ.
- **Execution plane** — the local **fleet**: long-lived Node daemons on real machines that poll the
  API, run AI coding CLIs in `tmux` against real git checkouts, and sync the results back. The
  board daemon (`scripts/board.ts`) lives here too — it runs the Chairman, board meetings, the
  doctor, and coaching sessions on the master scheduler's clock.

```
   Web ─┐                                            ┌─ Fleet Agent  (scripts/agent.ts)
Mobile ─┼─▶  Control plane (Hono API)  ─▶ DB / KV / AI ├─ Board Chairman (scripts/board.ts)
   Ext ─┘         ▲                                    └─ Terminal Server (WebSocket → tmux)
                  └──────── poll heartbeat / queue ───────┘   → claude / codex / gemini / ollama
                          CONTROL PLANE   │   EXECUTION PLANE
```

**Runtime targets for the control plane**

| Target | Storage | Cache | AI | Entry |
|---|---|---|---|---|
| **Self-host (default)** | SQLite | embedded SQLite-KV | Ollama / Claude / OpenAI Whisper | `packages/selfhost/src/server.ts` |
| **Cloud (original)** | Cloudflare D1 | Cloudflare KV | Workers AI (Whisper) | `apps/web/functions/api/[[route]].ts` on Pages |

The self-host server imports the *exact same* Hono app the Cloudflare Pages Function serves
(`apps/web/functions/api/[[route]]`) and swaps in Node-backed adapters for storage, cache, and AI.
This is the core of the "decouple from Cloudflare" design — the API code is unchanged.

**Surfaces**

| Surface | Tech | Role |
|---|---|---|
| Web app | React SPA | Primary UI — operator modes, projects, board, coach, terminal |
| Control-plane API | Hono | The single backend (CRUD, fleet coordination, scheduler, AI, board) |
| Fleet Agent (`scripts/agent.ts`) | Node daemon | Autonomous prompt → code → git execution + scheduled jobs |
| Board Chairman (`scripts/board.ts`) | Node daemon | Chairman chat, board meetings, doctor, coaching — multi-provider fan-out |
| Terminal Server (`scripts/terminal-server.ts`) | Node + WebSocket | tmux bridge + secondary executor |
| Board / Council (`packages/council`) | Node CLI / lib | Provider-agnostic advisory council (in-process, no CLIs needed) |
| MCP server (`packages/mcp`) | Node (stdio) | Exposes command centre + council as MCP tools |
| Mobile app (`apps/mobile`) | Expo / React Native | Operator modes, voice capture, board calls, approvals |
| Browser extension (`packages/browser-extension`) | Manifest V3 | Tab/history/AI-chat capture, URL pastebin |

**Open core.** The full single-machine product is open-source (Apache-2.0) and self-hostable. A
commercial cloud layer (not in this repo) adds hosted multi-machine sync and team governance (SSO,
RBAC, org audit, spend analytics). The boundary is drawn so the open product is genuinely useful
standalone — details in [`docs/arch/open-core-split.md`](docs/arch/open-core-split.md). For the full
system writeup see [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## Tech Stack

**Backend / control plane**
- [Hono](https://hono.dev) 4.12 — the API framework (one router, shared across runtimes)
- Node.js 24 + [tsx](https://github.com/privatenumber/tsx) 4.19 (TypeScript executed directly, no build step for scripts)
- SQLite (self-host default) · Cloudflare D1 (cloud) · adapters in `packages/selfhost/`
- Embedded SQLite-KV cache (self-host) · Cloudflare KV (cloud)
- [Zod](https://zod.dev) 4 — validation
- [`ws`](https://github.com/websockets/ws) 8 — terminal WebSocket transport

**Frontend (`apps/web`)**
- React 18.3 + TypeScript 5.6, built with Vite 5.4
- TailwindCSS 3.4 (dark theme), Framer Motion 11
- TanStack Query 5.59 (server state), React Router 6.27
- XTerm.js 6 (embedded terminal), `@uiw/react-md-editor`, `marked` + `DOMPurify`

**AI providers (all optional, pluggable)**
- Claude (Anthropic) · OpenAI (Whisper voice transcription) · Google Gemini · **Ollama (local, no key)** · Cloudflare Workers AI

**CLI / fleet (`scripts/`)**
- Node + TypeScript daemons; `tmux` for persistent agent sessions
- AI coding CLIs driven as subprocesses: `claude`, `codex`, `gemini` / `agy` (Antigravity CLI,
  auto-detected and preferred for the gemini seat; paths configurable)

**Mobile (`apps/mobile`)**
- Expo + React Native, Expo Router; `expo-av`, `expo-speech`, `expo-calendar`, `expo-haptics`, `expo-secure-store`; AsyncStorage offline queue

**Browser extension (`packages/browser-extension`)**
- Manifest V3 service worker + popup; `chrome.storage.local`; Bearer-token API calls

**Tooling**
- [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol) 1.29 (MCP server)
- Docker / Docker Compose for one-command local boot
- GitHub Actions CI (`.github/workflows/ci.yml`)

---

## Usage

### The Board of Directors from the CLI

```sh
npx agent-marshal council "Should I rewrite this service or refactor it?"
```

A board of advisor personas weighs in, then a Chairman synthesizes one decisive recommendation.
It auto-selects Claude if `ANTHROPIC_API_KEY` is set, otherwise runs fully local on Ollama (no
cloud key). The whole board runs **in-process** — no agent CLIs required — and
`MARSHAL_COUNCIL_PROVIDER=mock|ollama|anthropic` pins the provider (mock is a deterministic,
zero-key demo). For development you can call the council package directly:

```sh
# Local, no key (needs Ollama running):
npm run council -- --provider ollama "Should I open-source my side project?"

# Claude:
ANTHROPIC_API_KEY=sk-ant-... npm run council -- "Is now the time to ship?"

# Offline / deterministic demo:
npm run council -- --provider mock "Should I rewrite or refactor?"
```

### Other useful scripts

See [`package.json`](package.json):

| Command | What it does |
|---|---|
| `npm start` | Boot the local control plane via `bin/marshal.mjs` (same as `npx agent-marshal`) |
| `npm run dev:scanner` | Run the project scanner that discovers local project markdown |
| `npm run dev:terminal` | Run the WebSocket terminal server |
| `npm run scan` | Sync local project specs into the control plane |
| `npm run test:selfhost` | Self-host adapter smoke test only |

> The self-host server runs all SQL migrations in [`migrations/`](migrations/) automatically on
> boot, so a fresh SQLite database is created and brought up to date with no extra steps.
> `MARSHAL_DEMO=1` seeds sample projects and board data on an empty database.

### Use it as an MCP server

Drive marshal from Claude Code or any MCP client (exposes `council`, `list_projects`,
`create_project`, `enqueue_prompt`, `get_audit_log`):

```sh
claude mcp add marshal -- npx tsx /ABS/PATH/marshal/packages/mcp/src/server.ts
```

The API-backed tools talk to the running self-host control plane (`MARSHAL_API_URL`, default
`http://localhost:8787`); the `council` tool runs standalone. See
[`packages/mcp/README.md`](packages/mcp/README.md).

### End-to-end flow: idea → shipped → reviewed → presented

1. **Capture** an idea (voice or text) into the **inbox** (voice is transcribed via Whisper).
2. **Triage** it into a project; AI generates a phased action plan and the project's
   **SPEC.md** records goal / problem / solution.
3. The **Command Centre** turns selected tasks into implementation *prompts* — or you hit
   **Implement Now** on a task and marshal generates the prompt, picks the machine, and
   dispatches in one click.
4. A **Fleet Agent** picks it up, acquires a per-project lock, `git pull --rebase`, launches the
   chosen CLI in `tmux` (unattended print mode if enabled), and executes inside the sandbox policy.
5. On completion it commits, pushes, updates sync state and the SPEC, and files a structured
   **run report** with an AI summary and spend.
6. The **board reviews**: the weekly meeting covers what shipped, the doctor flags regressions,
   and actionables you approve become the next round of tasks. Anything needing your call lands
   in the Chairman chat as a decision button (web or phone).
7. When it's time to show someone, the pitch pack or the meeting itself publishes as a live
   **Deckle deck** — audience questions flow back into marshal.

---

## Configuration

All configuration is via environment variables. Copy [`.env.example`](.env.example) to `.env` and
edit. **Everything is optional** — with no keys set, marshal runs locally and the Board of Directors
works against a local Ollama. Do **not** commit real secrets; change `AUTH_SECRET` for any real
deployment.

### Core (self-host runtime)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | Port for the local control plane (UI + API). |
| `MARSHAL_DB` | `./marshal.db` (or `/data/marshal.db` in Docker) | Path to the SQLite database file. |
| `MARSHAL_DEMO` | _(unset)_ | `1` seeds sample projects/board data on an empty database (demo/GIF recording). |
| `AUTH_SECRET` | `dev-secret-change-me` | HMAC secret for the session cookie and web-terminal tickets. **Change this** for any real deployment. |
| `AUTH_PASSWORD_HASH` | _(blank)_ | SHA-256 hash of your login password. With neither this nor a first-boot admin set, the UI offers "create your admin account". |

### Security & sandbox (fleet execution policy)

Defaults live in [`scripts/lib/security.ts`](scripts/lib/security.ts).

| Variable | Default | Purpose |
|---|---|---|
| `MARSHAL_SANDBOX` | `worktree` | Fleet execution isolation: `none` \| `worktree` \| `container`. |
| `MARSHAL_SANDBOX_IMAGE` | `node:24-slim` | Container image used when sandboxing in Docker. |
| `MARSHAL_ALLOW_DANGEROUS` | _(unset)_ | Set to `1`/`true` to permit agent auto-approve flags **outside** a container (off by default). |
| `MARSHAL_AUDIT_DIR` | `~/.marshal` | Directory for the append-only `audit.log`. |
| `MARSHAL_CLAUDE_BIN` | `~/.local/bin/claude` | Path to the Claude Code CLI. |
| `MARSHAL_CODEX_BIN` | `/opt/homebrew/bin/codex` | Path to the Codex CLI. |
| `MARSHAL_GEMINI_BIN` | `/opt/homebrew/bin/gemini` | Path to the Gemini CLI (`agy` is auto-detected and preferred when installed). |

### Fleet daemons (`scripts/agent.ts`, `scripts/board.ts`, `scripts/terminal-server.ts`)

| Variable | Purpose |
|---|---|
| `MARSHAL_URL` | Control-plane URL the daemons poll (e.g. `http://localhost:8787`). |
| `MARSHAL_TOKEN` | Bearer API token for daemon auth (Settings → API Tokens). |
| `MARSHAL_PASSWORD` | Password fallback if no token is set (`agent.ts`, `sync-projects.ts`). |
| `MARSHAL_HOSTNAME` | Override the machine's reported hostname (`sync-projects.ts`). |
| `MARSHAL_FALLBACK_MACHINE_ID` | Machine that also picks up prompts targeted at offline machines. |
| `MARSHAL_GIT_HOST` / `MARSHAL_GIT_USER` | SSH host/user for auto-creating bare git remotes for new projects (else local-only). |
| `PASTEBIN_URL` / `PASTEBIN_TOKEN` | Optional pastebin endpoint for the knowledge-layer sync job (skipped if unset). |

### Council (Board of Directors) — `packages/council`

| Variable | Default | Effect |
|---|---|---|
| `MARSHAL_COUNCIL_PROVIDER` | auto | `anthropic` \| `ollama` \| `mock` (auto: Claude if `ANTHROPIC_API_KEY` is set, else Ollama). |
| `MARSHAL_COUNCIL_MODEL` | `claude-opus-4-8` | Anthropic model ID. |
| `OLLAMA_MODEL` | `llama3.2` | Local model for Ollama. |
| `OLLAMA_HOST` | `http://localhost:11434` | Local Ollama endpoint (also used for knowledge-layer embeddings). |

### AI providers (all optional)

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude — Command Centre AI, Board of Directors, coach, summaries. |
| `OPENAI_API_KEY` | OpenAI — Whisper voice transcription (enables voice capture). |

### MCP server — `packages/mcp`

| Variable | Default | Effect |
|---|---|---|
| `MARSHAL_API_URL` | `http://localhost:8787` | Self-host control-plane URL for API-backed tools. |
| `MARSHAL_TOKEN` | _(none)_ | Bearer token for API tools. |
| `MARSHAL_AUDIT_DIR` | `~/.marshal` | Where the `get_audit_log` tool reads `audit.log`. |

### Scale profile (Docker)

The optional `scale` Compose profile reads `POSTGRES_PASSWORD` (default `marshal`) for the Postgres
service. The Postgres and Redis adapters ship and are covered by the test suite; SQLite stays the
recommended single-machine default.

> **Deprecated aliases:** the legacy platform used `LAUNCHPAD_*` prefixed variables
> (e.g. `LAUNCHPAD_URL`, `LAUNCHPAD_TOKEN`) and the `lp_session` cookie. The daemons still read
> the `LAUNCHPAD_*` forms as fallbacks, but the `MARSHAL_*` variables above are canonical. The
> Cloudflare cloud runtime keeps its bindings in `apps/web/wrangler.toml`.

---

## Project Structure

```
marshal/
├── bin/
│   └── marshal.mjs              # `npx agent-marshal` entry — boots self-host server / `council`
├── package.json                 # Root monorepo scripts & server deps
├── Dockerfile                   # Two-stage: build SPA → run self-host server
├── docker-compose.yml           # One-command local boot (+ optional scale profile)
├── .env.example                 # Annotated configuration template
│
├── apps/
│   ├── web/                     # React SPA + the canonical Hono API
│   │   ├── functions/api/[[route]].ts   # The single API router (shared by both runtimes)
│   │   ├── functions/_middleware.ts     # Auth middleware
│   │   ├── src/                 # App.tsx, modes/ (operator-mode registry), hooks/, components/
│   │   └── wrangler.toml        # Cloudflare bindings (D1, KV, AI) for the cloud runtime
│   ├── api/                     # Cloudflare-flavoured API dev harness (wrangler.toml)
│   └── mobile/                  # Expo / React Native client (modes, voice capture, board calls)
│
├── packages/
│   ├── selfhost/                # Node + SQLite/KV/AI adapters; src/server.ts (self-host entry)
│   ├── council/                 # Board of Directors — CLI (src/cli.ts) + library (src/council.ts)
│   ├── mcp/                     # MCP server exposing command centre + council (src/server.ts)
│   ├── shared/                  # Shared domain types & the Deckle publish service (deckle.ts)
│   ├── orchestrator/            # Workflow dispatch worker (wrangler.toml)
│   └── browser-extension/       # Manifest V3 extension (background.js, popup, manifest.json)
│
├── scripts/
│   ├── agent.ts                 # Fleet agent daemon (prompt → code → git + scheduled jobs)
│   ├── board.ts                 # Board Chairman daemon (chat, meetings, doctor, coaching)
│   ├── terminal-server.ts       # WebSocket ↔ tmux bridge + secondary executor
│   ├── scanner.ts / sync-projects.ts   # Discover & sync local project markdown
│   ├── rag-query.ts             # Local semantic recall over the knowledge layer (Ollama)
│   ├── lib/security.ts          # Fleet execution security policy (sandbox/flag-gating/audit)
│   ├── run-tests.mjs            # Unified test runner (security · selfhost · council · mcp)
│   └── …                        # agent-brief, backup, generate-system-index, workspace-manager
│
├── migrations/                  # 89 SQL migrations (0001–0084), run automatically on boot
│
├── docs/
│   ├── SECURITY.md              # Full security model
│   ├── MODES.md                 # Operator-modes spec (mode matrix, registry rules)
│   ├── FLEET.md                 # Fleet machine setup
│   ├── deckle-presentations.md  # Deckle deck integration
│   ├── arch/open-core-split.md  # Open-source vs. commercial boundary
│   ├── launch/demo-script.md    # Demo recording recipe
│   └── site/index.html          # Landing page
│
├── ARCHITECTURE.md · BOARD_DIRECTOR_TOOLS.md   # Deep design docs
├── CONTRIBUTING.md · CODE_OF_CONDUCT.md · LICENSE (Apache-2.0)
└── .github/                     # CI workflow, issue & PR templates
```

> **Assumption:** the endpoint and table counts quoted in `ARCHITECTURE.md` describe the original
> cloud system and are kept as design references; treat them as approximate for the open
> self-host build.

---

<div align="center">

Built by **Greg Stencel** · Apache-2.0 · Contributions welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md)

</div>
