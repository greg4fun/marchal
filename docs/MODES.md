# marshal Operator Modes — Manifesto & Registry Spec

_Phase 0 deliverable of the Operator Modes Redesign (v2). This document is the audit,
the Mode Matrix, the admission test, and the decisions log. It is kept in sync with
`apps/web/src/modes/registry.ts` and `apps/web/src/modes/componentCatalog.ts` — the
build fails (`npm run check:modes`) when registry data violates the rules recorded here._

## 1. Mission

marshal rendered everything at once — 28 routes, 74 components, 13 project tabs,
one nav. The redesign reorganizes the entire UI around **operator modes**: one
operator wearing different hats, each mode filtering the whole platform down
to a single cognitive context.

Modes are **attention filters, not permissions**. There is one user. No auth, roles,
or access control were built — but the seams are clean so a future multi-user version
could map modes onto roles (see Decisions: member bypass).

| Key | Mode | Posture | Focus question |
|-----|------|---------|----------------|
| 1 | **Inventor** | Divergent | What's worth building next? |
| 2 | **Developer** | Reactive | What needs my decision right now? |
| 3 | **AI Operator** | Deliberate tuning | Are the agents reliable and cost-efficient? |
| 4 | **CEO** | Zoom-out | Is the portfolio pointed at the goal? |
| 5 | **Investor / Pitch** | Convergent persuasion | Can I pitch this today and survive scrutiny? |
| 6 | **Publisher / Growth** | Outward broadcast | Is the world hearing about what's live? |
| 0 | **Admin** | Service corridor | Where is everything, and is the platform itself healthy? |

Two structural rules sit above everything else:

- **CEO renders abstractions only.** Aggregates, trends, goals, gaps. Detail is always
  a deliberate jump into the owning mode. If CEO can show a terminal, the redesign failed.
- **Admin is the only surface that can see all platform components at once.** A service
  corridor, deliberately utilitarian. Every operational action has a home in a working
  mode; Admin duplicates access, never owns workflows.

## 2. Component inventory (Phase 0 audit)

Every route, page, panel, widget, tool, and notification surface in the platform as of
2026-07-09. Source of truth for the Admin component wall and the reachability check.

### Routes (28)
| Route | Component | Notes |
|---|---|---|
| `/` | Dashboard / MemberDashboard | superuser grid vs member list |
| `/project/:slug` | ProjectDetail | 13 tabs via `?tab=` |
| `/project/:slug/spec` | SpecEditor | |
| `/project/:slug/access` | ProjectAccess | |
| `/settings` | Settings | System/Personal/Account |
| `/invitations` | InvitationsPage | |
| `/focus` | FocusPage | |
| `/inbox` | InboxProcessor | |
| `/review` | WeeklyReview | |
| `/list` | ListView | |
| `/mindmap` | MindMap | |
| `/agent-runs` | GlobalAgentRuns | |
| `/spend` | SpendDashboard | |
| `/browser` | BrowserDashboard | |
| `/paperclip` | OrchestratorDashboard | |
| `/board` | BoardPage | Queries/Meetings/Terminal/Members tabs |
| `/cfo` | CFOTab | external iframe |
| `/command-centre` | GlobalCommandCentre | |
| `/terminal` | TerminalPage | |
| `/terminals` | TerminalsPage | |
| `/revenue` | RevenueClock | hardcoded week-1 plan |
| `/today` | TodayPage | |
| `/scheduler` | SchedulerPage | |
| `/admin/users` | UsersAdmin | |

### Project tabs (13) — `ProjectDetail` TAB_KEYS
tasks, notes, plan (ActionPlan/LaunchPlan/Roadmap), command (CommandCentre), terminal,
web-terminal, vscode, ai (AiAnalysis/WebAI), agent-runs, workflow (WorkflowSettings+Map),
files (FilesTab+LocalSpecs), spend, vcs (VcsGraph).

### Global chrome (mounted in Layout, all modes)
CommandPalette (Cmd+K), QuickAddModal (Cmd+N — Quick Capture), Quick Add FAB, CoachPanel,
AgentExecutionToasts (mode-scoped via ModeScopedToasts), user menu, last-project pill.

### Notification surfaces
AgentExecutionToasts (execution queue status), inbox nav badge, invitation avatar badge.
Post-redesign these carry categories: `agent-activity`, `approvals`, `inbox`, `finance`,
`growth`, `system`.

## 3. Mode Matrix

Cells: **S** = show as-is · **A** = adapted (note) · blank = hidden (not mounted).
**Admin shows everything by definition** (component wall) — its column is omitted.

| Component | Inventor | Developer | AI Operator | CEO | Investor | Publisher |
|---|---|---|---|---|---|---|
| Dashboard (grid) | | S | | A → PortfolioBoard supersedes as landing | | S |
| ListView | A: filter idea/exploring, sort by score | S | | | | S |
| ProjectDetail | A: tabs tasks/notes/plan/files | A: tabs tasks/command/terminal/web-terminal/vscode/agent-runs/workflow/files/vcs | A: tabs ai/agent-runs/command/workflow | | | A: tabs notes/files/tasks/plan |
| SpecEditor / LocalSpecs | S (manifesto/brief drafts) | S | | | | |
| InboxProcessor | A: + "promote to idea" outcome; primary surface | | | | | |
| MindMap | A: idea-landscape (idea/exploring scope) | | | | | |
| FocusPage (+internals) | | | | S (weekly-focus home) | | |
| WeeklyReview | | | | S | | |
| TodayPage | | A: cards extracted to ApprovalQueue | | S | | |
| RevenueClock | | | | S (kept per decision D8) | | |
| SpendDashboard / ProjectSpend | | | A: + cost/Mtok, honest cache state | (roll-up only via /ceo/portfolio) | | |
| GlobalCommandCentre + PromptCard | | S (execution queue) | A: PromptLibrary wrapper + versioning (D9 dual-home) | | | |
| GlobalAgentRuns | | S (run logs) | A: TracesView + prompt_version + eval score (D9) | | | |
| Terminal / Terminals / TerminalQueueSidebar | | S | | | | |
| SchedulerPage | | S (jobs = automation, not content) | | | | |
| Orchestrator (Dashboard + AgentInbox) | | S (approval-queue cousin) | | | | |
| BoardPage + MeetingsTab | | | | A: Terminal tab hidden (D7) | | |
| ChairmanChat | | | | S (D7) | | |
| Coach (Panel/Card/Setup) | | | | A: optional PortfolioBoard card slot | | |
| BrowserDashboard / MemoriesTab | A: folded into ResearchLibrary "Sources"/"Memories" tabs | | | | | |
| CFOTab (iframe) | | | | | | |
| UsersAdmin / Settings / ProfilePage | | | | | | |
| LaunchPlanView | | | | | | A: GrowthTrack playbook renderer + step status |
| AiAnalysis / IdeationButton / ReadmeButton | S | | | | | |
| WorkflowSettings + WorkflowMap | | S | A (workflow tab) | | | |
| VcsGraph / FilesTab / TaskList / NotesFeed / ActionPlan* / Roadmap | per project-tab rows above | | | | | |
| **NEW** InventorHome / IdeaBoard / IdeaCompare / ResearchLibrary | S | | | | | |
| **NEW** DeveloperHome / ApprovalQueue / FleetStatusWidget | | S | | | | |
| **NEW** EvalHealthBoard / PromptLibrary / TracesView / ModelRoutingConfig / CostDashboards | | | S | | | |
| **NEW** PortfolioBoard / WeeklyFocus / GoalsMilestones / GapList / ResourceAllocation / roll-ups | | | | S | | |
| **NEW** PitchReadinessBoard / PitchPackEditor / DeckEditor / DemoMode | | | | | S | |
| **NEW** PublisherHome / GrowthTrackView / ContentCalendar / Drafts / SeedingList / DesignPartnerPipeline | | | | | | S |
| **NEW** ComponentWall / RegistryViewer / FlagAudit / PlatformHealthStrip | | | | | | |

### Orphans (no working-mode home → Admin-only, reachable via component wall)
- **CFOTab** — external iframe, zero data integration. Admin-only. Deletion candidate
  once CEO ResourceAllocation covers its use.
- **BrowserDashboard** (standalone route) — capture/ops tooling; its useful views fold
  into Inventor's ResearchLibrary. Standalone page Admin-only.
- **TerminalPage** (`/terminal`, legacy single terminal) — superseded by `/terminals`;
  kept in Developer "More" overflow, candidate for deletion later.

## 4. Capability flags

Components declare flags in `componentCatalog.ts`; modes declare `mountConstraints`;
the shell + `check-modes` script enforce them. One generic mechanism.

- **`presentationSafe`** — safe to render in front of a skeptical outsider. NO terminals,
  secrets, raw logs, agent transcripts, personal/legal data, or uncurated cost dashboards.
  Investor mode requires it. Initially granted ONLY to the new Investor components
  (PitchReadinessBoard, PitchPackEditor + panels, DeckEditor, DemoMode).
- **`aggregate`** — summary/trend/goal/gap surfaces. CEO mode requires it. Granted to:
  PortfolioBoard + CEO widgets, TodayPage, WeeklyReview, FocusPage, BoardPage (adapted,
  D7), ChairmanChat (D7), RevenueClock (D8), FleetStatusWidget, PlatformHealthStrip,
  pitch/publish roll-ups.

## 5. Mode discipline — the admission test

A candidate becomes a mode only if **all three** hold:
1. **Distinct focus question** no existing mode answers.
2. **Distinct primary actions** — not a filtered view of another mode's actions.
3. **Distinct times or rituals** — a genuinely different session type, not a tab
   you'd flip to mid-task.

Corollaries:
- **Projects never become modes.** A project lives *inside* modes. **EDGE will be the
  strongest temptation** — a live trading operation feels mode-like. Resist until it is
  a daily ritualized session type AND passes all three tests.
- **Admin is the only "everything" surface.** No other mode may acquire a "show all" toggle.
- Failed candidates and reasoning are recorded here so debates don't rerun. (None yet.)

## 6. How to add a mode (must stay this short)

1. Add a `ModeDefinition` to `MODES` in `apps/web/src/modes/registry.ts` (id, label,
   focusQuestion, accent hexes, shortcut, landing, nav, routes, notificationCategories,
   mountConstraints, projectTabs).
2. Add its accent var block to `apps/web/src/index.css` (`[data-mode='<id>']`).
3. Add any new views to `componentCatalog.ts` (+ `routeTable.tsx` rows for new routes).
4. Run `npm run check:modes` — it validates the entry (unique shortcut, landing
   reachable, constraints satisfiable) and fails on any violation.

No core changes. If a new mode requires touching ModeContext/ModeSwitcher/App.tsx,
that is a regression against this spec.

## 7. Decisions log

- **D1 Theming**: `data-mode` attribute on `<html>` + CSS vars (`--mode-accent*`) in
  `index.css`; components consume via Tailwind arbitrary values. One definition site,
  purge-safe, atomic swap, and components never read the mode. Admin's vars are grays —
  the corridor must not feel like a living room.
- **D2 Switch guard (no auto-switching, structurally)**: the mode setter is exported
  only via `src/modes/modeSwitchInternal.ts`; `check-modes` fails the build if anything
  outside `ModeSwitcher.tsx`/`ModeContext.tsx` imports it. Every switch affordance lives
  in `ModeSwitcher.tsx`. There is no event, URL param, or API that can change modes.
  (Temptation noted per spec §4.8: "detect terminal focus → switch to Developer" —
  rejected, recorded, do not revisit.)
- **D3 Hard filtering** = registry-driven route generation: routes not in the current
  mode are never mounted (`<Route>` objects don't exist); wildcard redirects to the
  mode landing. Chosen over a mount-then-redirect gate wrapper (soft filtering).
- **D4 Members bypass modes**: mode machinery activates only for the superuser. Members
  keep the existing grant-based nav byte-identical. This is the clean seam for a future
  roles→modes mapping.
- **D5 Checks are a plain `tsx` script** (`scripts/check-modes.ts`, wired as `prebuild`),
  not a test framework — the repo has no test infra and the spec forbids new frameworks;
  a Node script satisfies "automated test that fails the build".
- **D6 Mode Matrix maintenance**: hand-maintained here; the *enforceable* parts
  (flags, constraints, reachability, Admin=100%) are validated from the registry by the
  check script on every build. Narrative cells are prose; numbers are code.
- **D7 Board + Chairman live in CEO** (user decision 2026-07-09): they are strategy/
  advisory instruments, not operational components — flagged `aggregate` with this
  rationale. BoardPage is adapted in CEO: its embedded Terminal tab is hidden (full
  BoardPage remains mountable in Admin).
- **D8 RevenueClock stays in CEO** (user decision 2026-07-09): kept alongside the new
  Goals/Milestones system until the operator retires it manually; flagged `aggregate`.
- **D9 Dual-homing** (spec allows with justification): GlobalCommandCentre — Developer
  uses it as an execution queue, AI Operator as versioned prompt assets (different
  primary actions on the same data). GlobalAgentRuns — Developer run logs vs AI Operator
  traces (adds prompt_version + eval joins).
- **D10 Data modeling**: PitchPack/GrowthTrack follow the `gtm_plans` precedent — one
  row per aggregate with JSON panel columns; real tables only where rows need date-range
  queries or cross-mode aggregation (content_items, design_partners, eval_*). Weekly
  focus is a `settings` key (`ceo_weekly_focus`), not a table — single item by definition.
- **D11 Benchmarks are static editable config** (`src/lib/pitchBenchmarks.ts`), every
  value carrying `source: 'AI Founder Fundraising Playbook (2026)'`. Bound metrics are
  computed server-side at read time and never persisted; authored vs bound fields are
  visually distinct (BoundField component).
- **D12 Research files**: the knowledge layer (ai_memories / saved_pages / pastes)
  IS the research library store; ResearchLibrary is a UI over it. The fundraising
  playbook source doc is not in the repo — a pending `ingest_tasks` row surfaces this
  in the CEO gap list (spec §8) rather than inventing contents.
- **D13 Migration numbering**: assigned in creation order at build time after
  `ls migrations | sort` (repo has historical duplicate numbers; next free is 0071).
- **D14 Rebuilds**: none. Every existing component is wrapped/adapted/re-homed.
  RevenueClock kept (D8); CFO iframe demoted, not rebuilt.
- **D15 PR/CI surfaces** in Developer mode: skipped — no PR/CI API exists in the
  platform. Recorded as a gap; the `vcs` project tab is the closest surface.
- **D16 CEO mounts NO project detail** (tightened during Phase 1 from the draft
  matrix): ProjectDetail is an operational surface; spec §4.7 says CEO never
  expands detail inline. CEO's routes are exactly its aggregate boards; project
  drill-down is always an annunciated jump to the owning mode. Likewise CEO and
  Investor have no Settings — Admin (Cmd+0) is the corridor to platform config.
- **D17 Dev-server quirk (pre-existing, noted during Phase 2 verification)**:
  vite proxies the `/terminal` PREFIX to the terminal server, which also
  catches full-page loads of `/terminals` in dev when that server is down.
  Client-side navigation is unaffected; production is unaffected.
- **D18 One-pager seeding source**: project READMEs live in `project_readmes`
  (not a projects column) — packs seed from there, `one_pager_needs_review = 1`
  until a human edits.
- **D19 `@shared` alias**: added to apps/web tsconfig `paths` (vite already had
  it) so web + functions share the deck/dd key constants from packages/shared.
- **D20 UI Mode Editor + vendor-neutral overrides** (user request 2026-07-09):
  `/admin/modes` patches built-in modes and creates new personas as an
  OVERRIDES layer merged over the code registry at boot (`src/modes/overrides.ts`).
  Storage is pluggable and NOT Cloudflare-locked: `server` = the platform's
  generic key/value settings endpoint (any backend — D1 today, SQLite/Postgres
  self-hosted tomorrow); `local` = pure browser localStorage (fully local
  hosting, zero backend); plus JSON export/import for hand portability.
  Overrides are validated with the SAME `validateModes()` the build enforces —
  invalid configs are rejected at save and ignored at boot. Capability FLAGS
  remain code-defined (a persona picks constraints; it cannot re-classify a
  component as presentationSafe from the UI). Admin is not editable — the
  corridor stays code, so the 100%-reachability guarantee holds. Custom
  accents apply via inline CSS vars from the mode definition.
- **D21 Assignable personas + granular per-user component override** (user
  request 2026-07-09): modes are assignable to member accounts (`user_modes`,
  migration 0076) — one or many per user; assigned members get the mode shell
  (switcher limited to their personas, Ctrl+digit only for assigned, hard
  filtering per mode) while members without assignments keep the legacy
  grant-based experience (D4 evolves, stays backward compatible).
  `user_catalog_access` is the granular matrix over mode-catalog component
  ids: visible=0 hides a component for that user EVERYWHERE, overriding
  whatever their modes show (deny `terminals` ⇒ Developer mode renders without
  terminals: nav, routes, and landing all subtract it). Managed in Users →
  Access → "Operator modes" tab. The existing per-project component grants
  (0045) still compose on top for project tabs. Scope note: this matrix
  governs UI MOUNTING; endpoint-level security remains the platform's member
  permission middleware (superuser-only endpoints stay blocked regardless).
- **D22 Built-in "All" persona, superuser-only** (user request 2026-07-09):
  registry id `all`, shortcut ⌘/Ctrl+8, indigo accent (the pre-modes colour),
  routes `'*ALL*'`, landing `/today`, nav = the pre-modes superuser bar with
  the long tail + the new mode homes in More ▾. It is the styled
  "everything at once" escape hatch; Admin remains the utilitarian corridor.
  `superuserOnly: true`: it never appears for members, is not assignable in
  the Users admin, and `isAllowed()` refuses it even if a stray user_modes
  row exists. Production reference: the superuser account on Cloudflare is
  the superuser account — "visible to admin" means role=superuser, which is that
  account (plus legacy no-uid sessions and fleet bearer tokens).
- The word "ship" is not used in UI copy, comments, or commit messages of this work.

## 9. Delivery record (2026-07-09, branch `operator-modes`, local only)

| Phase | Commit theme | Status |
|---|---|---|
| 0 | This document | ✓ |
| 1 | Mode core: registry, switcher, annunciation, hard filtering, check script | ✓ |
| 2 | Developer (/dev approval queue) + Admin (component wall, registry viewer, flag audit) | ✓ |
| 3 | Inventor (ideas, promote, research library) + AI Operator (evals, prompt versions, routing, costs) — migrations 0071–0072 | ✓ |
| 4 | CEO (portfolio, gaps, weekly focus, goals) + Publisher (growth tracks, two-channel rule, calendar, partners) — migrations 0073–0074 | ✓ |
| 5 | Investor (pitch packs, deck lint, bindings, Demo Mode) — migration 0075 | ✓ |
| 6 | Polish: per-mode Now/Next queues, verification sweep | ✓ |

Verified headless per phase (playwright against local D1): switching (click +
Ctrl+digit), hard-filter redirects, lastPath restore, wall inspection mounts,
promote transition, eval dataset lifecycle, weekly focus set, growth-track
channel flow, deck lint findings, Demo Mode. Migrations applied to LOCAL D1
only — remote untouched pending deploy approval.

## 8. Acceptance criteria mapping

| Criterion | Enforcement |
|---|---|
| 1. Investor renders zero operational components | `mountConstraints: ['presentationSafe']` + check script |
| 2. CEO mounts only `aggregate` | `mountConstraints: ['aggregate']` + check script |
| 3. Admin wall reaches 100% of inventory | check script asserts catalog ⊆ Admin routes |
| 4. No auto-switching | D2 import guard, scanned at build |
| 5. Annunciation always visible + transition | ModeHeader (persistent) + sweep keyed by switchCount |
| 6. Five-second test | accent + label + focusQuestion + Now/Next strip in every mode |
| 7. New mode = registry + views | §6 above |
| 8. Quick Capture from all modes | Cmd+N handler lives in Layout, which persists across switches |
| 9. Mode + per-mode state persist | `launchpad:mode`, `launchpad:modeState:<id>` |
| 10. Matrix matches reality | D6 |
| 11. Completeness score + biggest gap | server-computed, PitchReadinessBoard |
| 12. Demo Mode one action | `/investor/pack/:id/demo` |
| 13. Bound vs authored distinct | BoundField source badges |
