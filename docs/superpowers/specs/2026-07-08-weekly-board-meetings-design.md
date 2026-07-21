# Weekly Board Meetings — Design

**Date:** 2026-07-08
**Status:** Approved by CEO (chat, 2026-07-08)

## Purpose

A recurring, chairman-led board meeting that reviews deliveries, portfolio status,
new ideas from board members, AI market trends, and cross-startup
correlations/monetisation angles — and produces a report plus **actionables** the
CEO can edit, approve, and execute (to the chairman or as project prompts).
Includes accountability: each meeting reviews whether last week's approved
actionables were actually executed, and urges the CEO where they weren't.

## Decisions (from brainstorm)

- **UI**: Board page gets a **Meetings tab** (archive + detail); a short summary
  is also posted into Chairman chat when a meeting completes.
- **Actionable execution**: each actionable carries a suggested target —
  `chairman` (posted as a user message into Chairman chat) or `project`
  (approved command-prompt + execution-queue entry). CEO can edit the text and
  change the target before approving.
- **Agenda**: fixed 5 sections every week, and the chairman may add/modify items:
  1. Deliveries since last meeting
  2. Portfolio status + what to pursue next
  3. New ideas from board members
  4. AI market trends
  5. Cross-startup correlations & monetisation angles
- **Schedule**: weekly, Monday 08:00 Europe/London (a `scheduled_jobs` row,
  editable on the Scheduler page).
- **Architecture**: Approach A — meeting pipeline in `board.ts` with dedicated
  tables (chosen over query-only reuse and chairman-chat-only variants for
  auditability and persistent approval state).

## Data model — migration 0069

```sql
CREATE TABLE board_meetings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,                 -- e.g. 'Board Meeting — 2026-07-13'
  status TEXT NOT NULL DEFAULT 'preparing'
    CHECK(status IN ('preparing','in_session','consolidating','complete','error')),
  agenda_md TEXT,
  report_md TEXT,
  error TEXT,
  query_id TEXT,                       -- FK board_queries (the meeting's debate)
  job_run_id TEXT,                     -- scheduled_job_runs id when scheduler-convened
  chat_message_id TEXT,                -- chairman_messages summary row
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE board_meeting_actionables (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES board_meetings(id),
  seq INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL,               -- chairman-drafted prompt text (prefills textarea)
  rationale TEXT,
  suggested_target TEXT NOT NULL DEFAULT 'chairman'
    CHECK(suggested_target IN ('chairman','project')),
  project_id TEXT,                     -- suggested project when target='project'
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK(status IN ('proposed','approved','dismissed','executed')),
  final_text TEXT,                     -- CEO-edited text actually executed
  final_target TEXT,                   -- target actually used at approval
  final_project_id TEXT,
  executed_ref TEXT,                   -- chairman message id | execution_queue id
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_meeting_actionables ON board_meeting_actionables(meeting_id, seq);
```

The weekly job is created at rollout via `POST /scheduler/jobs` (not seeded in
the migration — `next_run_at` is computed server-side on create, and a
migration-seeded row would have `next_run_at=NULL`, i.e. never due):
`job_type='board_meeting'`, `schedule_kind='weekly'`, `run_on_days=[1]`
(Monday), `run_at_time='08:00'`, `timezone='Europe/London'`, enabled.

## Scheduling & dispatch

- Add `'board_meeting'` to `SCHEDULED_JOB_TYPES` in the API and to the
  Scheduler UI job-type options.
- `agent.ts` `dispatchScheduledJob`: new `board_meeting` branch → `POST
  /board/meetings` (convene). Creates a `board_meetings` row with
  status `preparing` and returns its id as `result_ref`. Dispatch is cheap;
  all heavy work happens in the board daemon.

## Meeting pipeline — `board.ts` (lp-boardd on studio)

The daemon polls for meetings in non-terminal states (same cadence as its
existing query/chat polling) and advances them through phases. Each phase is
resumable: status is persisted before/after each step so a daemon restart
picks up where it left off.

1. **Agenda phase** (`preparing`): gather context via the marshal API —
   dashboard summary, project activity + agent-run stats since the previous
   meeting, AI spend, open board queries, and **the previous meeting's
   actionables with their statuses** (proposed = ignored, approved-not-executed,
   executed). Run the chairman CLI with a meeting-agenda prompt: produce the
   fixed 5-section agenda populated with this data, plus any chairman-added
   items, plus an explicit "accountability" note on unexecuted actionables.
   Save `agenda_md`, create a board query whose `query_text` is the agenda
   (normal routing → 3–7 agents, all 3 providers), store `query_id`, set
   status `in_session`.
2. **Session phase** (`in_session`): the existing board-query orchestration
   answers the query. The meeting loop waits until the query's responses are
   collected (query status complete/consolidated), then sets `consolidating`.
3. **Consolidation phase** (`consolidating`): run the chairman CLI with the
   agenda, the query's `consolidated_analysis`, and the raw agent responses.
   Output contract: a markdown **meeting report** (minutes: per-agenda-section
   synthesis, disagreements, chairman's verdict) followed by a fenced JSON
   block of **actionables**:
   `[{title, body_md, rationale, suggested_target: 'chairman'|'project',
   project_id|null}]` (max ~7; each body_md written as a ready-to-run prompt).
   Parse strictly; on parse failure retry once with a repair prompt, else mark
   meeting `error` with the raw output preserved in `report_md`. Write report +
   actionable rows, set status `complete`, `completed_at`.
4. **Notify phase**: insert a `chairman_messages` assistant row
   (`source='board_meeting'`) with a 5–10 line summary and the meeting id
   (rendered as a "View meeting →" link in chat); store `chat_message_id`.

The meeting's board query is created with `initiated_by='board_meeting'` and
runs through the **untouched** normal orchestration (agents execute, standard
chairman consolidation writes `consolidated_analysis`, query completes). The
meeting pipeline then runs one additional chairman pass to turn the completed
query into meeting minutes + structured actionables. Cost: one extra weekly
`claude -p` call; benefit: zero changes to the battle-tested query flow, and
the Queries tab still shows the meeting query like any other.

## API endpoints (Hono, `[[route]].ts`)

Read (CEO + chairman):
- `GET /board/meetings` — list (id, title, status, created_at, counts of
  proposed/approved/executed actionables).
- `GET /board/meetings/:id` — full meeting incl. actionables.

Write (fleet/daemon token):
- `POST /board/meetings` — convene: `{job_run_id?}` → creates `preparing` row.
- `PUT /board/meetings/:id` — daemon updates status/agenda_md/report_md/
  query_id/chat_message_id/error.
- `POST /board/meetings/:id/actionables` — bulk insert parsed actionables.

CEO actions (web UI):
- `POST /board/meetings/actionables/:id/approve` —
  `{final_text, target: 'chairman'|'project', project_id?}`:
  - `chairman` → insert `chairman_messages` row
    (`role='user'`, `source='meeting_actionable'`); chat bridge executes it as
    a normal turn. `executed_ref` = message id.
  - `project` → create command-prompt (`status='approved'`, title from
    actionable title) + execution-queue entry (reuse the `prompt` scheduled-job
    dispatch pattern). `executed_ref` = queue entry id. Queue conflicts (409 /
    locked / no machine) leave status `approved` with the error surfaced —
    retryable from the UI.
  - Sets `status` (`executed` on success, `approved` if queued-but-pending),
    `final_*` fields, `approved_at`.
- `POST /board/meetings/actionables/:id/dismiss`.

The chairman persona's standing "no platform writes" rule gains one exception
mirror: the meeting pipeline (daemon token) writes meeting data; the chairman
chat persona itself still doesn't.

## UI

- **Board page → Meetings tab** (`BoardPage.tsx`): meeting list (status chip,
  date, actionable counts) → detail view: report markdown, collapsible agenda,
  actionable cards. Each card: title, rationale, **textarea prefilled with
  body_md** (editable), target selector (Chairman / project dropdown from
  `GET /api/projects`), **Approve** / **Dismiss** buttons, status chip; after
  execution, show `executed_ref` state (e.g. link to chairman chat / queue).
- **Chairman chat** (`ChairmanChat.tsx`): render `source='board_meeting'`
  summary rows with a "View meeting →" link to the Meetings tab.
- **Scheduler page**: `board_meeting` job type selectable/rendered.
- Dark theme, existing TanStack Query hook patterns (`useBoard`-style hooks).

## Error handling

- Any phase failure → meeting `status='error'`, `error` text stored; daemon
  does not retry automatically (next weekly run creates a fresh meeting), but
  a manual re-convene via `POST /board/meetings` is always possible.
- Session phase timeout: if the board query isn't complete after 60 min, the
  chairman consolidates whatever responses exist (matches existing board.ts
  partial-consolidation behaviour).
- Actionable JSON parse: one repair retry, then `error` with raw output kept.

## Testing / verification

- Local: run migration on local D1, `POST /board/meetings` manually, run
  `board.ts` against it, verify each phase transition + actionable rows.
- UI verified on localhost (meeting detail, edit-then-approve both targets).
- Approve→chairman path verified end-to-end: actionable → chat message →
  bridge picks it up.
- Then: migration to remote D1, `npx wrangler pages deploy dist`, restart
  `lp-boardd` and the studio fleet agent.

## Out of scope

- No changes to board-query routing itself.
- No mobile UI.
- No multi-user permissions beyond existing token roles.
- No automatic execution of actionables without CEO approval.
