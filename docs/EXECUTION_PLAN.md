# marshal — Execution Plan (Prompt Playbook)

> Turns the strategic report _"Should Greg Stencel Open-Source LaunchPad?"_ into a sequenced set of
> copy-pasteable prompts. Each prompt is a self-contained Claude Code task: run them **in order**,
> one at a time, against the **real LaunchPad codebase** (not this empty `marshal` scaffold), unless
> a prompt says otherwise. The rename target is **`marshal`** — already chosen, terminal-friendly,
> in the "command centre / mission control / fleet" semantic field the report recommends.

---

## How to use this playbook

- **Executor:** Claude Code agents. Where the real-world step is human-only (registering a domain,
  clicking "post" on Show HN), the agent's job is to produce the finished artifact and the agent
  prompt ends with a `HUMAN STEP:` line telling you exactly what to do by hand.
- **Each prompt block has the same shape:** `CONTEXT` (why) → `TASK` (what to do) →
  `DELIVERABLE` (what to produce) → `ACCEPTANCE` (how we know it's done). Paste the whole fenced
  block into Claude Code.
- **Point each prompt at the right repo.** Engineering prompts assume you've opened Claude Code in
  the LaunchPad working tree. GTM prompts can run anywhere; their output lands in the `marshal` repo
  under `docs/launch/`.
- **Re-architecture prompts are dependency-ordered** — do not skip ahead; later abstractions assume
  earlier ones exist.
- **Strategic guardrails baked into every prompt** (from the report's Recommendations):
  1. Wedge = "the command centre for a portfolio of vibe-coded projects" (beachhead: ADHD builders/CTOs).
  2. Self-hostable, provider-agnostic, Docker-first.
  3. **Security is a feature:** sandbox-by-default, never `--dangerously-skip-permissions` out of the box, full audit trails.
  4. Open-core: open the Command Centre + fleet daemon + Board of Directors; keep cloud sync + team governance proprietary.
  5. Consistent personal byline (Greg = creator) on every artifact.

## Dependency graph (do them in this order)

```
PHASE 0 — Re-architecture & pre-launch (weeks 1–6)
  Identity      P0.1 name/trademark check ─► P0.2 mascot+brand kit
  Re-arch       P0.3 coupling audit ─► P0.4 storage ─► P0.5 cache/KV ─► P0.6 AI provider
                                   └─► P0.7 docker-compose ─► P0.8 npx quickstart
  Security      P0.9 sandbox-by-default ─► P0.10 perms+audit trail        (parallel to re-arch)
  Open-core     P0.11 monorepo split ─► P0.12 license/CLA/governance
                P0.13 MCP server  ·  P0.14 Board-of-Directors 1-command demo
  Docs          P0.15 README ─► P0.16 docs site ─► P0.17 demo video/GIFs   (needs P0.8 working)
  Seeding       P0.18 build-in-public cadence ·  P0.19 seed-100-stars list

PHASE 1 — Launch week (depends on all of Phase 0)
  P1.1 Show HN ─► P1.2 Reddit (staggered) ·  P1.3 Product Hunt ·  P1.4 rapid-response kit

PHASE 2 — Sustain (weeks 2–8)
  P2.1 same-day triage · P2.2 Discord · P2.3 weekly threads · P2.4 influencer outreach
  P2.5 metrics dashboard · P2.6 open-core monetization path
```

Realistic target band (per the report): **5,000–30,000 stars over 12 months**; 100k+ is upside, not a plan.

---

# PHASE 0 — Re-architecture & Pre-launch (weeks 1–6)

## Track A — Identity

### P0.1 — Validate the `marshal` name + trademark/domain sweep

```text
CONTEXT: We are renaming "LaunchPad" (overloaded, indefensible) to "marshal" — a short, lowercase,
terminal-friendly name in the command-centre/fleet semantic field. Before we sink brand equity into
it, confirm it's clear and reserve the assets.

TASK:
1. Research trademark + namespace availability for "marshal" as a developer tool: USPTO/EUIPO marks
   in software classes, existing dev tools named "marshal" (note: Go's encoding/json "marshal",
   HashiCorp, etc. — assess collision risk for a CLI/orchestration product), npm package name,
   PyPI, crates.io, GitHub org, Docker Hub org, and X/Twitter handle.
2. If "marshal" is bare-name-blocked on npm/GitHub, propose 3 fallback forms (e.g. `marshal-dev`,
   `usemarshal`, `marshalctl`, `marshald`) ranked by memorability + collision risk.
3. Check .com / .dev / .sh / .io domain availability for the top candidate(s).
4. Avoid the "-AI" suffix cliché (report guidance).

DELIVERABLE: docs/launch/naming-report.md with a clear go/no-go on "marshal", a table of
availability per namespace, the recommended exact package name + GitHub org + handle, and fallbacks.

ACCEPTANCE: A reader can decide in 2 minutes whether to commit to "marshal" and knows exactly which
names to register.
HUMAN STEP: Register the GitHub org, npm/PyPI placeholder, domain, and X handle the report recommends.
```

### P0.2 — Mascot + brand kit

```text
CONTEXT: A memorable mascot is a force-multiplier for swag, stickers, and social spread (report cites
the OpenClaw lobster, Ferris, the gopher, Octocat). "marshal" suggests a friendly authority figure /
flag-marshal / orbital-traffic-marshal motif — but stay open.

TASK:
1. Propose 3 mascot concepts tied to "marshal" (each: one-line identity, why it's meme-able, how it
   renders as a 1-color sticker). Recommend one.
2. Define the brand kit spec: primary wordmark (lowercase), 2–3 color palette, terminal-friendly
   ASCII logo for the CLI banner, and an SVG mascot brief precise enough to hand to an illustrator
   or image model.
3. Generate the ASCII banner now and drop it where the CLI prints its splash.

DELIVERABLE: docs/launch/brand-kit.md (concepts, palette, wordmark rules, mascot brief, ASCII banner)
+ the ASCII banner wired into the CLI startup output.

ACCEPTANCE: brand-kit.md is enough for a designer to deliver final assets without a meeting; the CLI
prints the banner on `marshal --help`.
HUMAN STEP: Commission/generate the final mascot SVG + sticker sheet.
```

## Track B — Re-architecture for self-hosting (highest-leverage technical work)

### P0.3 — Cloudflare coupling audit & decoupling map

```text
CONTEXT: LaunchPad is deeply Cloudflare-coupled (Pages Functions, D1, KV, Workers AI). Self-
hostability is the #1 viral driver for this audience, so Cloudflare dependence throttles adoption.
We will abstract behind interfaces, defaulting to self-hostable backends, with Cloudflare as ONE
adapter among several.

TASK:
1. Produce a complete inventory of every Cloudflare-specific touchpoint: D1 queries, KV reads/writes,
   Workers AI calls, Pages Functions request/response idioms, Durable Objects, R2, env/bindings,
   wrangler config, and any CF-specific runtime assumptions (no Node APIs, request lifetime, etc.).
2. For each, classify: (a) hard lock-in, (b) easy adapter, (c) trivial. Map each to a target
   abstraction: D1→SQLite/Postgres, KV→Redis (or SQLite-backed kv), Workers AI→pluggable LLM
   provider, Pages Functions→a portable HTTP handler layer.
3. Output a phased decoupling plan with file-level pointers and a recommended interface boundary
   for each subsystem (the seams P0.4–P0.6 will implement).

DELIVERABLE: docs/arch/decoupling-map.md — inventory table, classification, target abstractions,
ordered work plan, and risk notes. Do NOT change code yet.

ACCEPTANCE: Every Cloudflare API used in the codebase appears in the inventory with a target
abstraction and an effort estimate.
```

### P0.4 — Storage abstraction (D1 → SQLite/Postgres)

```text
CONTEXT: Implements the storage seam from docs/arch/decoupling-map.md. Goal: the data layer runs on
local SQLite by default, Postgres for scale, and Cloudflare D1 as an adapter — selected by config.

TASK:
1. Define a Storage interface covering every query the app makes (derive from the audit).
2. Implement adapters: SQLite (default, zero-config local), Postgres, and D1 (wraps existing calls).
3. Centralize schema + migrations so all three adapters share one source of truth.
4. Make the active backend selectable via a single env var / config key, defaulting to SQLite.
5. Update call sites to use the interface; keep behavior identical.

DELIVERABLE: storage interface + 3 adapters + migration runner + config switch + tests proving the
SQLite and (if available in CI) Postgres adapters pass the same suite.

ACCEPTANCE: App boots and exercises core flows on SQLite with no Cloudflare account; existing D1
path still works behind the adapter; test suite green.
```

### P0.5 — Cache/KV abstraction (KV → Redis / SQLite-kv)

```text
CONTEXT: Implements the KV seam. Self-hosters shouldn't need Cloudflare KV.

TASK:
1. Define a KeyValue interface (get/put/delete/list with TTL) from the audited usage.
2. Implement adapters: an embedded SQLite/in-memory kv (default, zero-dependency), Redis, and
   Cloudflare KV (wraps existing). Config-selectable, default = embedded.
3. Migrate call sites; preserve TTL/expiry semantics.

DELIVERABLE: KeyValue interface + 3 adapters + config switch + tests.

ACCEPTANCE: App runs with zero external services on the default adapter; KV path still works behind
the interface; tests green.
```

### P0.6 — Pluggable LLM provider (Workers AI → provider-agnostic)

```text
CONTEXT: The report says lead with "provider-agnostic (Claude/Codex/Gemini/Ollama already
supported)". Workers AI must become one provider behind an interface, with local Ollama as the
self-host hero path. Use the claude-api reference for correct Anthropic model IDs/params; default to
the latest Claude models for the hosted/managed path.

TASK:
1. Define an LLMProvider interface (chat/completion, streaming, tool-use, token accounting) covering
   how the Command Centre and Board of Directors call models today.
2. Implement adapters: Anthropic (Claude), OpenAI/Codex, Google (Gemini), Ollama (local), and
   Cloudflare Workers AI (wraps existing). Config-selectable; document a sane default.
3. Route all model calls through the interface. Preserve per-project spend tracking across providers.

DELIVERABLE: LLMProvider interface + adapters + config + spend-tracking that works across providers
+ tests (mock the network).

ACCEPTANCE: Command Centre and Board of Directors run end-to-end on Ollama with no cloud key, and on
Claude with a key; spend tracking attributes cost per project per provider.
```

### P0.7 — Docker-first local control plane (`docker compose up`)

```text
CONTEXT: Report: ship a `docker compose up` that runs the whole local plane in ~5 minutes. Depends on
P0.4–P0.6 (so the compose stack has self-hostable backends to point at).

TASK:
1. Author a docker-compose.yml that brings up the full local plane: web UI, API/control plane,
   SQLite (or Postgres profile), the embedded kv (or Redis profile), and a fleet daemon worker.
2. Provide a single .env.example with the minimum knobs (one API key OR Ollama endpoint).
3. Multi-stage Dockerfiles, healthchecks, sensible volumes for persistence, and a Postgres+Redis
   "scale" compose profile.
4. Document the 5-minute path in the README quickstart section (stub for P0.15 to expand).

DELIVERABLE: docker-compose.yml (+ optional profiles), Dockerfiles, .env.example, and a verified
"up in 5 minutes" flow.

ACCEPTANCE: On a clean machine with only Docker, `docker compose up` yields a working local UI where
a user can paste an idea and reach the DAG step.
```

### P0.8 — `npx marshal` quickstart

```text
CONTEXT: Report's 5-minute quickstart: `npx <name>` → opens local web UI → connect one API key (or
Ollama) → paste a project idea → watch it split into a DAG → approve → one agent builds it locally
in a sandboxed worktree → see the diff.

TASK:
1. Build an `npx marshal` entry that bootstraps the local plane (reuse the Docker stack or a node
   path), opens the browser to the UI, and walks first-run config (key or Ollama).
2. First-run wizard: pick provider, paste an idea, generate DAG, approve, dispatch ONE local agent
   into a sandboxed git worktree (see P0.9), show the diff.
3. Make failure modes friendly (no key, no Docker, port in use).

DELIVERABLE: working `npx marshal` quickstart + first-run wizard.

ACCEPTANCE: A new user goes from `npx marshal` to a reviewed diff in under 5 minutes without reading
docs.
```

## Track C — Security hardening (parallel to Track B)

### P0.9 — Sandbox-by-default for the fleet daemon

```text
CONTEXT: This is the report's #1 liability landmine: LaunchPad's fleet daemons autonomously run AI
coding CLIs across machines — the YOLO pattern that has wiped home directories. Sandboxing must be
the default, not opt-in. (Cloudflare's sandbox-sdk skill is available if a CF-hosted sandbox path is
wanted, but the self-host default should be container/worktree isolation.)

TASK:
1. Make every agent execution run inside an isolated sandbox by default: a dedicated git worktree
   per task, filesystem scope limited to that worktree, and container isolation (Docker) where
   available. No write access to $HOME or paths outside the project.
2. Add a resource/permission policy layer: allowed commands, network egress toggle, max runtime,
   and an explicit, loud, multi-step opt-out for users who really want fewer guardrails.
3. Guard against the documented `rm -rf ~/` class of failure (path expansion checks, deny-list).

DELIVERABLE: sandboxed execution path as the default for the fleet daemon + policy config + tests
that prove an agent cannot write outside its worktree.

ACCEPTANCE: A deliberately destructive agent command is contained to the worktree; escaping it
requires an explicit, documented opt-out.
```

### P0.10 — Kill `--dangerously-skip-permissions` defaults + full audit trail

```text
CONTEXT: "Make security a feature." Never ship YOLO mode on by default; record everything for the
governance/CTO story (the enterprise expansion wedge).

TASK:
1. Audit the codebase for any path that passes `--dangerously-skip-permissions` (or equivalent
   auto-approve) to coding CLIs. Remove it from all defaults; gate it behind the explicit opt-out
   from P0.9 with a clear warning.
2. Implement a structured, append-only audit log of every agent action: command, files touched,
   diff summary, provider, token spend, machine, timestamp, approval state.
3. Surface the audit trail in the UI and make it exportable (the CTO/governance demo).

DELIVERABLE: removed-by-default YOLO flag + append-only audit log + UI view + export.

ACCEPTANCE: Out of the box, no agent runs with skipped permissions; every action is reconstructable
from the audit log.
```

## Track D — Open-core structure

### P0.11 — Monorepo split: open core vs. proprietary

```text
CONTEXT: Open-source (MIT/Apache-2.0): Command Centre (prompt→DAG→fleet execution), fleet daemon
(provider-agnostic, Docker-first, sandboxed), Board of Directors council, local single-machine
quickstart. Keep proprietary: hosted cloud control plane, multi-machine cloud sync, team/org
governance dashboards, SSO/audit/RBAC, hosted spend analytics.

TASK:
1. Propose a package/directory layout that cleanly separates open-core from proprietary, with a hard
   interface boundary so the open product is fully functional standalone and the commercial layer
   plugs in.
2. Identify any current coupling that leaks proprietary concerns into the core and plan its removal.
3. Execute the restructure (or stage it with a clear migration checklist if too large for one pass).

DELIVERABLE: docs/arch/open-core-split.md (boundary definition + what's in/out) and the restructured
tree (or a staged checklist + the first migration step done).

ACCEPTANCE: The open-core packages build, run, and pass tests with zero references to proprietary
packages.
```

### P0.12 — License, CLA, and governance files

```text
CONTEXT: Permissive licensing maximizes reach and matches viral dev-tool norms (OpenCode/Aider/Cline
are Apache-2.0). Start permissive (MIT or Apache-2.0) for the open core; the report notes AGPL+
commercial dual-license is the later option if cloud-cloning becomes a threat — record that as a
documented future decision, don't adopt it now.

TASK:
1. Add LICENSE (recommend Apache-2.0 for patent grant; justify the choice in one paragraph) to the
   open-core packages.
2. Add CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md (responsible-disclosure, given the exec
   surface), a CLA or DCO policy, issue/PR templates, and a CHANGELOG.
3. Add a clear README section explaining the open-core boundary (what's free/self-hostable vs. the
   commercial cloud layer) so the model is honest and obvious.
4. Note the AGPL+commercial dual-license option as a future decision in docs/arch/licensing-notes.md.

DELIVERABLE: all governance/legal files + the open-core explainer + licensing-notes.md.

ACCEPTANCE: Repo passes a standard OSS "community health" checklist; the open/commercial split is
unambiguous to a first-time visitor.
HUMAN STEP: Confirm license choice with any co-owners / employer-IP considerations before tagging.
```

### P0.13 — MCP server interface

```text
CONTEXT: Report: "expose an MCP server so other agents can drive it." This makes marshal composable
inside the broader agent ecosystem and is a distribution channel of its own. Use the claude-api /
agents-sdk references for correct MCP patterns.

TASK:
1. Expose marshal's core capabilities as MCP tools: create project, generate DAG from an idea,
   dispatch a task to the fleet, fetch status/diffs, query the audit log, run the Board of Directors.
2. Document connection setup for Claude Code / other MCP clients.
3. Add an integration test that drives a full idea→DAG→dispatch cycle over MCP.

DELIVERABLE: MCP server + tool schemas + setup docs + integration test.

ACCEPTANCE: An external MCP client can run a project end-to-end through marshal without the web UI.
```

### P0.14 — Board of Directors: one-command "wow" demo

```text
CONTEXT: The report calls the multi-agent Board of Directors the most meme-able, lowest-risk,
instantly-demoable module (cf. Karpathy's llm-council) and says it should be runnable in literally
one command and shipped as an MCP server too. This is the social-proof centerpiece.

TASK:
1. Make the Board of Directors runnable standalone in one command (e.g. `npx marshal council "<question>"`):
   query → persona-driven advisors deliberate → anonymous peer-review/ranking → Chairman synthesis.
2. Provider-agnostic (works on Ollama and Claude). Beautiful terminal output (uses the brand banner).
3. Ship it as an MCP tool too (ties into P0.13).
4. Capture a clean asciinema/GIF of a run for the README and launch (feeds P0.17).

DELIVERABLE: one-command council demo + MCP tool + a recorded run.

ACCEPTANCE: A stranger can run one command and get a persona-driven strategic council answer in
under a minute, with no cloud key if they use Ollama.
```

## Track E — Docs & launch assets

### P0.15 — Screenshot/GIF-first README

```text
CONTEXT: Report: write a screenshot/GIF-first README (the common indie mistake is months building,
hours launching). HN over-indexes on permissive, self-hostable, privacy-first projects. Lead with
the wedge.

TASK: Write the top-level README that, in order:
1. One-line hook: "marshal — the command centre for your portfolio of vibe-coded projects."
2. A hero GIF (the DAG→fleet→diff loop) + the Board of Directors GIF (placeholders wired to P0.17).
3. The pain it solves (cite the review-bottleneck / sprawl framing succinctly, no wall of stats).
4. 5-minute quickstart (`npx marshal` and `docker compose up`).
5. Provider-agnostic + self-hostable + sandbox-by-default called out as headline features.
6. The open-core boundary, honestly stated.
7. A "who it's for" section: ADHD builders/CTOs first, then eng leaders, then orgs.
8. Personal byline: "Built by Greg Stencel" with links.

DELIVERABLE: README.md, screenshot/GIF-first, skimmable in 30 seconds.

ACCEPTANCE: A cold visitor understands what it is, who it's for, and how to try it in under a minute.
```

### P0.16 — Docs site

```text
CONTEXT: Convert attention into durable recognition with a docs site (report: docs site + Discord +
consistent byline).

TASK:
1. Stand up a docs site (pick a low-maintenance generator; static, fast, dark-mode). If hosting on
   pages.stencel.ai or similar fits, note it.
2. Sections: Quickstart, Concepts (Command Centre / DAG / Fleet / Board of Directors), Self-hosting
   (Docker + provider config + storage backends), Security model (sandboxing + audit + the YOLO-mode
   stance), MCP integration, Open-core vs. cloud, Contributing.
3. Wire the same hero GIFs and the ASCII brand banner.

DELIVERABLE: deployable docs site with the sections above (real content for Quickstart + Security;
stubs acceptable elsewhere).

ACCEPTANCE: `docker compose up` quickstart can be followed start-to-finish from the docs alone.
```

### P0.17 — Demo video script + GIF capture kit

```text
CONTEXT: Report: a <90-second demo video showing the DAG→fleet→diff loop and the Board of Directors.

TASK:
1. Write a tight <90s screen-recording script: hook (≤8s) → paste idea → DAG → approve → fleet
   builds in sandbox → diff review → Board of Directors cameo → one-line CTA. Time each beat.
2. Provide the exact commands/clicks to perform on camera and the demo data to use.
3. Produce a repeatable GIF-capture recipe (tool, dimensions, frame rate, file-size budget) for the
   hero GIFs referenced in P0.15/P0.16, and generate the GIFs if tooling is available.

DELIVERABLE: docs/launch/demo-script.md + GIF-capture recipe + generated GIFs (or a checklist if
recording must be manual).

ACCEPTANCE: Greg can record the full demo in one or two takes by following the script verbatim.
HUMAN STEP: Record + edit the <90s video; upload and link it from the README.
```

## Track F — Pre-launch seeding

### P0.18 — Build-in-public cadence + first X threads

```text
CONTEXT: Report: start building in public on X NOW; Steinberger monitored every mention; cadence and
authenticity beat polish. Personal brand attaches by repetition + a recognizable narrative.

TASK:
1. Draft a 6-week build-in-public content calendar (weeks 1–6 of Phase 0) — 3–4 posts/week — mapped
   to the actual milestones in this plan (decoupling, sandboxing, the council demo, the name reveal).
2. Write the first 5 threads in full (hooks + body + media slots), in Greg's voice, leading with the
   CTO insight and the "portfolio of vibe-coded projects" wedge. No naked promotion; journey-framed.
3. Provide a lightweight engagement SOP (what to reply to, how fast, how to turn issues into posts).

DELIVERABLE: docs/launch/build-in-public-calendar.md + 5 ready-to-post threads + engagement SOP.

ACCEPTANCE: Greg can post on day 1 without writing anything new and has a month+ of runway planned.
HUMAN STEP: Post thread #1 and start the cadence.
```

### P0.19 — "Seed 100 stars" outreach kit

```text
CONTEXT: Report Phase 0: seed 100+ stars from first-degree connections before launch (stars beget
stars; HN/Reddit ranking is momentum-sensitive). Greg's assets: JPMorgan platform-eng network,
Bournemouth University, the "Software as a Thought" LinkedIn series, the Mentour Pilot adviser
connection.

TASK:
1. Draft a tiered outreach list template (close devs → wider network → communities) and the exact
   short messages for each tier — honest, specific, easy to say yes to.
2. Write a LinkedIn announcement post tuned to the "Software as a Thought" audience.
3. Define the pre-launch "ready to ask" checklist (repo public, README done, demo GIF live) so asks
   go out only when the landing experience converts.

DELIVERABLE: docs/launch/seed-stars-kit.md (list template + per-tier messages + LinkedIn post +
readiness checklist).

ACCEPTANCE: On the day the repo goes public, Greg can send all outreach in under an hour.
HUMAN STEP: Send the outreach; aim for 100+ stars before P1.1.
```

---

# PHASE 1 — Launch week (depends on all of Phase 0)

### P1.1 — Show HN post + first comment

```text
CONTEXT: A successful Show HN drives 500–2,000 stars in 24h; timing (US Eastern, Tue–Thu morning) is
the dominant predictor. The honest, detailed first comment matters as much as the title.

TASK:
1. Draft 3 title options ("Show HN: marshal – mission control for your AI-generated projects"-style),
   ranked, each ≤80 chars and curiosity-driven without hype.
2. Write the detailed first comment: why Greg built it (the CTO insight), the tech stack, the
   open-core boundary, the security stance, what's rough/honest, and an invitation for feedback.
3. Write a short FAQ-style prep doc anticipating the top HN objections (security of autonomous
   fleets, "isn't this just Agent HQ / Vibe Kanban?", Cloudflare lock-in — now addressed) with
   crisp, non-defensive replies to paste as the thread develops.

DELIVERABLE: docs/launch/show-hn.md (titles + first comment + objection-handling replies).

ACCEPTANCE: Greg can post and run the thread for a day using only this doc.
HUMAN STEP: Post Tue–Thu ~8–10am US Eastern; reply within minutes for the first few hours.
```

### P1.2 — Reddit posts (staggered)

```text
CONTEXT: Report Phase 1: r/ClaudeAI, r/LocalLLaMA, r/ADHD_Programmers, r/selfhosted, staggered 3–5
days apart, journey-framed, NOT naked links. Each subreddit has different norms.

TASK: Write one tailored post per subreddit (title + body), each leading with the angle that
community cares about:
- r/ClaudeAI: provider-agnostic orchestration + Board of Directors, Claude-first.
- r/LocalLLaMA: runs fully local on Ollama, no cloud key, self-hostable.
- r/ADHD_Programmers: the executive-function/portfolio wedge — many half-built projects, a system
  that survives a bad-brain day.
- r/selfhosted: docker compose up, your data stays yours, sandbox-by-default.
Include a posting schedule (which day each goes up) and per-sub rule notes (self-promo limits).

DELIVERABLE: docs/launch/reddit-posts.md (4 posts + schedule + per-sub rules).

ACCEPTANCE: Each post reads as a builder sharing a journey, not an ad, and respects each sub's rules.
HUMAN STEP: Post on the staggered schedule, 3–5 days apart; engage in comments.
```

### P1.3 — Product Hunt launch kit

```text
CONTEXT: Report includes Product Hunt in launch week.

TASK: Produce the full PH kit: tagline, description, topics, the gallery shot list (reusing P0.17
GIFs), maker's first comment, and a "hunt day" checklist (timing, who to notify, how to respond).

DELIVERABLE: docs/launch/product-hunt.md.

ACCEPTANCE: Everything needed to launch on PH is in one doc; only assets need uploading.
HUMAN STEP: Schedule + run the PH launch.
```

### P1.4 — Launch-day rapid-response kit

```text
CONTEXT: OpenClaw-style success came partly from frenetic same-day iteration — fixing bugs surfaced
in the HN thread within hours. Be ready to ship.

TASK:
1. Create a launch-day runbook: where to watch (HN, Reddit, X, GitHub issues), response SLAs, and a
   triage rubric (ship-now bug vs. roadmap vs. won't-do).
2. Prepare canned-but-genuine response templates for the most likely issues (install failures on
   common OSes, missing provider keys, sandbox confusion).
3. Set up a fast hotfix loop: a branch/tag convention and a "verify before announce" checklist so
   same-day fixes don't regress.

DELIVERABLE: docs/launch/launch-day-runbook.md + response templates.

ACCEPTANCE: When a bug lands in the HN thread, Greg can triage, fix, verify, and reply within hours
using the runbook.
```

---

# PHASE 2 — Sustain (weeks 2–8)

### P2.1 — Same-day issue triage workflow

```text
CONTEXT: Report Phase 2: rapid public iteration; fix bugs surfaced same-day. Make it systematic so it
survives a busy week around a day job (15–25 hrs/week budget).

TASK: Set up GitHub issue/PR labels, a triage rubric, saved replies, and a lightweight automation
(e.g. labels/assignment via Actions) for incoming issues. Document a daily 30-minute triage routine.

DELIVERABLE: .github automations + docs/launch/triage-playbook.md.

ACCEPTANCE: A new issue is labeled and acknowledged within a day with minimal manual overhead.
```

### P2.2 — Discord setup

```text
CONTEXT: Report: convert attention into a Discord + docs site. Community is the retention flywheel.

TASK: Specify the Discord structure (channels: announcements, help, show-and-tell, self-hosting,
council, contributors), onboarding/rules, a welcome bot flow, and a link strategy from README/docs/
X. Draft the pinned "start here" message.

DELIVERABLE: docs/launch/discord-setup.md + ready-to-paste channel descriptions and pinned messages.

ACCEPTANCE: Greg can stand up the server in under an hour from the doc.
HUMAN STEP: Create the server and apply the structure.
```

### P2.3 — Weekly build-in-public threads (sustain cadence)

```text
CONTEXT: Report: weekly build-in-public threads sustain momentum after launch.

TASK: Extend the Phase 0 calendar into a repeatable weekly template (the "this week in marshal"
format): what shipped, a metric, a user story, a teaser. Pre-write the first 4 weeks post-launch and
provide a fill-in template for the rest.

DELIVERABLE: docs/launch/weekly-threads.md (template + 4 drafted weeks).

ACCEPTANCE: Greg has 4 weeks of post-launch content ready and a template to never miss a week.
```

### P2.4 — Influencer / community outreach

```text
CONTEXT: Report: targeted outreach to dev influencers covering agentic coding (Addy Osmani, Simon
Willison-adjacent audiences, multi-agent-orchestration commentators); leverage the Mentour Pilot
adviser connection for reach/storytelling.

TASK: Build a prioritized outreach list (handle, why relevant, best angle for them) and draft the
personalized, no-ask-first outreach messages (lead with value/story, not "please post"). Include a
follow-up cadence.

DELIVERABLE: docs/launch/influencer-outreach.md (list + personalized drafts + cadence).

ACCEPTANCE: Each message is specific to the recipient; none reads as a mass blast.
HUMAN STEP: Send outreach over weeks 2–8.
```

### P2.5 — Metrics dashboard & milestone tracker

```text
CONTEXT: Report milestones — Wk1: 500+ stars, HN front page; Mo1: 2,000+ stars, 200+ Discord, 10+
contributors; Mo3: 5,000+ stars, sustained weekly active self-hosters; Mo6: 10,000+ stars + clear
retention. Triggers to escalate: sustained WoW active-installer growth + inbound for the governance
layer.

TASK: Define the metrics to track (stars over time, npx/docker pulls as install proxy, Discord
members, active self-hosters, contributors, inbound governance leads) and how to collect each. Build
a simple tracker (script or sheet spec) and a single dashboard view with the milestone thresholds
and escalation triggers marked.

DELIVERABLE: docs/launch/metrics.md + a tracker (script or spec) + dashboard layout.

ACCEPTANCE: Greg can see, at a glance, progress against each report milestone and whether an
escalation trigger has fired.
```

### P2.6 — Open-core monetization path (plan BEFORE virality)

```text
CONTEXT: Report caveat: "plan the open-core monetization path before, not after, virality" — self-
funding an autonomous-fleet OSS project carries real burnout + API-cost exposure. Mirror Cline's
playbook (open core + Teams for enterprise).

TASK: Write the commercial plan: what the paid cloud/team layer includes (hosted control plane,
multi-machine sync, team governance, SSO/audit/RBAC, hosted spend analytics), pricing hypotheses,
the path from free self-host → paid cloud, and the cost-exposure model (who pays for inference; how
to avoid Steinberger's $10–20k/month trap). Identify the earliest credible revenue motion.

DELIVERABLE: docs/strategy/monetization.md.

ACCEPTANCE: There's a concrete, defensible answer to "how does this not bankrupt or burn out Greg"
before the project goes viral.
```

---

## Appendix — Cadence & effort

- **Effort:** ~15–25 hrs/week for ~3 months around a day job (per the report). Front-load the
  unglamorous launch prep; the common indie mistake is months building, hours launching.
- **Suggested sequencing:** run Track B (re-arch) and Track C (security) in parallel across weeks
  1–4; Track D + Track A in weeks 2–4; Track E + F in weeks 4–6; launch in week 6 (Tue–Thu morning,
  US Eastern); sustain weeks 7–14.
- **Do NOT** make the repo public or send P0.19 outreach until P0.15 (README) + P0.17 (hero GIF) +
  P0.9/P0.10 (security defaults) are done — a first impression with weak security defaults or no
  visuals wastes the one-time launch spike.

_Built by Greg Stencel._
```
