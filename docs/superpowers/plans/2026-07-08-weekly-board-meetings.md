# Weekly Board Meetings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A weekly, chairman-led board meeting that reviews deliveries/status/trends via the existing board-query pipeline and produces a report plus editable actionables the CEO approves into Chairman chat or project execution.

**Architecture:** New `board_meetings` + `board_meeting_actionables` D1 tables. The scheduler (`agent.ts` master on studio) convenes a meeting via `POST /board/meetings`; the board daemon (`board.ts`, tmux `lp-boardd` on studio) advances it through a resumable state machine: agenda draft (chairman `claude -p`) → board query (`initiated_by='board_meeting'`, untouched normal orchestration) → extraction pass (chairman `claude -p` → report markdown + fenced-JSON actionables) → chairman-chat notification. The web UI adds a Meetings tab on the Board page with per-actionable edit/approve/dismiss.

**Tech Stack:** Cloudflare Pages + Hono (single router `apps/web/functions/api/[[route]].ts`), D1 (SQLite), React 18 + TanStack Query v5 + Tailwind (dark: gray-950/gray-800/indigo), Node daemons run via `npx tsx`.

**Spec:** `docs/superpowers/specs/2026-07-08-weekly-board-meetings-design.md`

## Global Constraints

- Repo root: `/path/to/marshal`. The API is ONE file: `apps/web/functions/api/[[route]].ts` (~13k lines) — insert new endpoints where indicated, never reformat surrounding code.
- ID pattern everywhere: `crypto.randomUUID().replace(/-/g, '').substring(0, 16)`.
- Datetime pattern: D1 `datetime('now')` (UTC, no zone marker).
- **No unit-test framework exists in this repo.** Verification per task = typecheck/build (`cd apps/web && npm run build`) for web code, `npx esbuild <file> --bundle --external:* --platform=node --outfile=/dev/null` for daemon scripts (syntax/parse gate), plus concrete curl checks against a local `wrangler pages dev` instance for API tasks.
- Local API for curl checks (run once, keep in background):
  `cd apps/web && npx wrangler pages dev dist --port 8787` after applying migrations locally with
  `cd apps/web && npx wrangler d1 execute marshal-db --local --file=../../migrations/0069_board_meetings.sql`.
  (If `dist/` is stale, `npm run build` first.)
- Remote migrations (rollout task only): `cd apps/web && npx wrangler d1 execute marshal-db --remote --file=../../migrations/0069_board_meetings.sql`.
- Do NOT modify `processDistributedQueries`, `chairmanConsolidate`, or the `POST /execution-queue` handler logic.
- Dark theme UI conventions: `bg-gray-900` cards, `border-gray-800`, indigo accents, `text-[10px]`/`text-xs` metadata.
- Commit after every task with a conventional message ending in:
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`
- Meeting status values (exact strings): `preparing`, `in_session`, `consolidating`, `complete`, `error`.
- Actionable status values (exact strings): `proposed`, `approved`, `dismissed`, `executed`.
- Actionable target values (exact strings): `chairman`, `project`.
- New chairman-message sources (exact strings): `board_meeting` (assistant summary), `meeting_actionable` (approved actionable posted as user turn).

---

### Task 1: Migration 0069 — meeting tables

**Files:**
- Create: `migrations/0069_board_meetings.sql`

**Interfaces:**
- Produces: tables `board_meetings` and `board_meeting_actionables` exactly as below — every later task depends on these column names.

- [ ] **Step 1: Write the migration**

```sql
-- 0069: Weekly board meetings. Convened by the scheduler (job_type='board_meeting'),
-- executed by the board daemon (board.ts) on studio: agenda draft -> board query
-- (initiated_by='board_meeting', normal orchestration) -> extraction pass -> report
-- + actionables. Actionables are CEO-approved into chairman chat or project prompts.
CREATE TABLE IF NOT EXISTS board_meetings (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'preparing'
                    CHECK(status IN ('preparing','in_session','consolidating','complete','error')),
  agenda_md       TEXT,
  report_md       TEXT,
  error           TEXT,
  query_id        TEXT REFERENCES board_queries(id),
  job_run_id      TEXT,
  chat_message_id TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_board_meetings_created ON board_meetings(created_at DESC);

CREATE TABLE IF NOT EXISTS board_meeting_actionables (
  id               TEXT PRIMARY KEY,
  meeting_id       TEXT NOT NULL REFERENCES board_meetings(id),
  seq              INTEGER NOT NULL DEFAULT 0,
  title            TEXT NOT NULL,
  body_md          TEXT NOT NULL,
  rationale        TEXT,
  suggested_target TEXT NOT NULL DEFAULT 'chairman'
                     CHECK(suggested_target IN ('chairman','project')),
  project_id       TEXT,
  status           TEXT NOT NULL DEFAULT 'proposed'
                     CHECK(status IN ('proposed','approved','dismissed','executed')),
  final_text       TEXT,
  final_target     TEXT,
  final_project_id TEXT,
  executed_ref     TEXT,
  error            TEXT,
  approved_at      TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_meeting_actionables ON board_meeting_actionables(meeting_id, seq);
```

- [ ] **Step 2: Apply locally and verify**

Run:
```bash
cd /path/to/marshal/apps/web && npx wrangler d1 execute marshal-db --local --file=../../migrations/0069_board_meetings.sql
npx wrangler d1 execute marshal-db --local --command "SELECT name FROM sqlite_master WHERE name LIKE 'board_meeting%'"
```
Expected: two rows — `board_meetings`, `board_meeting_actionables`.

- [ ] **Step 3: Commit**

```bash
cd /path/to/marshal && git add migrations/0069_board_meetings.sql && git commit -m "feat: migration 0069 — board meetings + actionables tables

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: API — meeting CRUD endpoints + job type + chat sources

**Files:**
- Modify: `apps/web/functions/api/[[route]].ts`
  - `SCHEDULED_JOB_TYPES` const (search for `const SCHEDULED_JOB_TYPES = [` — near line 8968)
  - `app.post('/chairman/messages', ...)` and `app.post('/chairman/reply', ...)` source whitelists (near lines 9212 / 9244)
  - New endpoints inserted immediately AFTER the `app.post('/board/queries/:id/attachments', ...)` handler block (search `'/board/queries/:id/attachments'`, ~line 10402; insert after that handler's closing `});`)

**Interfaces:**
- Consumes: Task 1 tables.
- Produces:
  - `GET /board/meetings?limit=N` → array of meeting rows + `actionable_count`, `proposed_count`, `done_count` (numbers).
  - `GET /board/meetings/:id` → meeting row + `actionables: []` (ordered by seq).
  - `POST /board/meetings` body `{title?, job_run_id?}` → 201 meeting row (status `preparing`).
  - `PUT /board/meetings/:id` body any of `{status, agenda_md, report_md, error, query_id, chat_message_id, title}` → updated row; sets `completed_at` when status becomes `complete`.
  - `POST /board/meetings/:id/actionables` body `{actionables: [{title, body_md, rationale?, suggested_target?, project_id?}]}` → 201 array of created rows.
  - `'board_meeting'` accepted as a `scheduled_jobs.job_type`.
  - `'board_meeting'` + `'meeting_actionable'` accepted as chairman-message sources.

- [ ] **Step 1: Extend job types and chat source whitelists**

In `[[route]].ts`, change:

```ts
const SCHEDULED_JOB_TYPES = ['prompt', 'ai_news', 'chairman_checkin', 'board_query', 'pastebin_sync', 'reading_list_exec', 'open_tabs_exec'];
```
to:
```ts
const SCHEDULED_JOB_TYPES = ['prompt', 'ai_news', 'chairman_checkin', 'board_query', 'pastebin_sync', 'reading_list_exec', 'open_tabs_exec', 'board_meeting'];
```

In `app.post('/chairman/messages', ...)` change the source whitelist line to:
```ts
  const source = ['user', 'checkin', 'ai_news', 'system', 'reading_list', 'open_tabs', 'board_meeting', 'meeting_actionable'].includes(body.source) ? body.source : 'user';
```
Make the identical whitelist change in `app.post('/chairman/reply', ...)`.

- [ ] **Step 2: Add the meeting endpoints**

Insert after the `POST /board/queries/:id/attachments` handler:

```ts
// ─── Board Meetings (weekly board meeting pipeline) ─────────────────────
// Convened by the scheduler (agent.ts 'board_meeting' job) or manually from the
// UI; executed by the board daemon (board.ts) on studio which advances status:
// preparing -> in_session -> consolidating -> complete | error.

const MEETING_STATUSES = ['preparing', 'in_session', 'consolidating', 'complete', 'error'];

app.get('/board/meetings', async (c) => {
  const limit = Math.min(parseInt(c.req.query('limit') || '20', 10) || 20, 100);
  const result = await c.env.DB.prepare(`
    SELECT m.*,
      (SELECT COUNT(*) FROM board_meeting_actionables a WHERE a.meeting_id = m.id) AS actionable_count,
      (SELECT COUNT(*) FROM board_meeting_actionables a WHERE a.meeting_id = m.id AND a.status = 'proposed') AS proposed_count,
      (SELECT COUNT(*) FROM board_meeting_actionables a WHERE a.meeting_id = m.id AND a.status IN ('approved','executed')) AS done_count
    FROM board_meetings m ORDER BY m.created_at DESC, m.id DESC LIMIT ?`).bind(limit).all();
  return c.json(result.results);
});

app.get('/board/meetings/:id', async (c) => {
  const id = c.req.param('id');
  const meeting = await c.env.DB.prepare('SELECT * FROM board_meetings WHERE id = ?').bind(id).first();
  if (!meeting) return c.json({ error: 'Meeting not found' }, 404);
  const actionables = await c.env.DB.prepare(
    'SELECT * FROM board_meeting_actionables WHERE meeting_id = ? ORDER BY seq ASC, created_at ASC'
  ).bind(id).all();
  return c.json({ ...(meeting as any), actionables: actionables.results });
});

app.post('/board/meetings', async (c) => {
  const body = await c.req.json().catch(() => ({} as any));
  const id = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
  const title = (body.title && String(body.title).trim()) || `Board Meeting — ${new Date().toISOString().slice(0, 10)}`;
  await c.env.DB.prepare(
    'INSERT INTO board_meetings (id, title, job_run_id) VALUES (?, ?, ?)'
  ).bind(id, title, body.job_run_id || null).run();
  const created = await c.env.DB.prepare('SELECT * FROM board_meetings WHERE id = ?').bind(id).first();
  return c.json(created, 201);
});

app.put('/board/meetings/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  if (body.status !== undefined && !MEETING_STATUSES.includes(body.status)) {
    return c.json({ error: 'invalid status' }, 400);
  }
  const updates: string[] = [];
  const values: any[] = [];
  for (const key of ['status', 'agenda_md', 'report_md', 'error', 'query_id', 'chat_message_id', 'title']) {
    if (body[key] !== undefined) { updates.push(`${key} = ?`); values.push(body[key]); }
  }
  if (body.status === 'complete') updates.push("completed_at = datetime('now')");
  if (updates.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  values.push(id);
  await c.env.DB.prepare(`UPDATE board_meetings SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();
  const updated = await c.env.DB.prepare('SELECT * FROM board_meetings WHERE id = ?').bind(id).first();
  if (!updated) return c.json({ error: 'Meeting not found' }, 404);
  return c.json(updated);
});

app.post('/board/meetings/:id/actionables', async (c) => {
  const meetingId = c.req.param('id');
  const meeting = await c.env.DB.prepare('SELECT id FROM board_meetings WHERE id = ?').bind(meetingId).first();
  if (!meeting) return c.json({ error: 'Meeting not found' }, 404);
  const body = await c.req.json();
  const items = Array.isArray(body.actionables) ? body.actionables : [];
  if (items.length === 0) return c.json({ error: 'actionables array is required' }, 400);
  let seq = 0;
  for (const item of items) {
    if (!item?.title || !item?.body_md) continue;
    const aid = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
    const target = item.suggested_target === 'project' ? 'project' : 'chairman';
    await c.env.DB.prepare(
      'INSERT INTO board_meeting_actionables (id, meeting_id, seq, title, body_md, rationale, suggested_target, project_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(aid, meetingId, seq++, String(item.title).substring(0, 300), String(item.body_md), item.rationale ? String(item.rationale) : null, target, item.project_id || null).run();
  }
  const result = await c.env.DB.prepare(
    'SELECT * FROM board_meeting_actionables WHERE meeting_id = ? ORDER BY seq ASC'
  ).bind(meetingId).all();
  return c.json(result.results, 201);
});
```

- [ ] **Step 3: Build**

Run: `cd /path/to/marshal/apps/web && npm run build`
Expected: exits 0.

- [ ] **Step 4: Curl-verify against local wrangler**

Start (background, leave running for later tasks): `cd /path/to/marshal/apps/web && npx wrangler pages dev dist --port 8787`

```bash
curl -s -X POST http://localhost:8787/api/board/meetings -H 'Content-Type: application/json' -d '{}'
# expect 201 JSON: {"id":"…","title":"Board Meeting — 2026-…","status":"preparing",…}
MID=<id from above>
curl -s -X PUT http://localhost:8787/api/board/meetings/$MID -H 'Content-Type: application/json' -d '{"status":"in_session","agenda_md":"# Agenda"}'
# expect status:"in_session"
curl -s -X POST http://localhost:8787/api/board/meetings/$MID/actionables -H 'Content-Type: application/json' -d '{"actionables":[{"title":"Test","body_md":"Do X","suggested_target":"chairman"}]}'
# expect 201 array with one row, status:"proposed"
curl -s http://localhost:8787/api/board/meetings | head -c 400
# expect the meeting with actionable_count:1, proposed_count:1
curl -s -X PUT http://localhost:8787/api/board/meetings/$MID -H 'Content-Type: application/json' -d '{"status":"bogus"}'
# expect {"error":"invalid status"} 400
```
(If local auth middleware blocks requests, add `-H "Authorization: Bearer $MARSHAL_TOKEN"` to each curl.)

- [ ] **Step 5: Commit**

```bash
cd /path/to/marshal && git add apps/web/functions/api/'[[route]].ts' && git commit -m "feat: board meeting CRUD endpoints + board_meeting job type + chat sources

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: API — actionable approve / dismiss endpoints

**Files:**
- Modify: `apps/web/functions/api/[[route]].ts` — insert immediately after the Task 2 meeting endpoints.

**Interfaces:**
- Consumes: Task 1 tables; Task 2 chat-source whitelist (`meeting_actionable`).
- Produces:
  - `POST /board/meetings/actionables/:id/approve` body `{final_text?, target?, project_id?}` → `{actionable, executed_ref}`. Defaults: `final_text` ← `body_md`, `target` ← `suggested_target`, `project_id` ← stored `project_id`.
  - `POST /board/meetings/actionables/:id/dismiss` → updated actionable (status `dismissed`).

- [ ] **Step 1: Add the endpoints**

```ts
// Approve an actionable: chairman target posts the (possibly edited) text as a
// pending user turn in chairman chat (the lp-boardd bridge executes it);
// project target creates an approved command prompt and enqueues it for fleet
// execution (minimal mirror of POST /execution-queue: server-side machine
// resolution + lock/sync checks; superuser path, so no member guardrails and
// no task_ids to start).
app.post('/board/meetings/actionables/:id/approve', async (c) => {
  const id = c.req.param('id');
  const actionable = await c.env.DB.prepare('SELECT * FROM board_meeting_actionables WHERE id = ?').bind(id).first() as any;
  if (!actionable) return c.json({ error: 'Actionable not found' }, 404);
  if (actionable.status === 'executed') return c.json({ error: 'Already executed' }, 409);
  const body = await c.req.json().catch(() => ({} as any));
  const finalText = String(body.final_text ?? actionable.body_md).trim();
  if (!finalText) return c.json({ error: 'final_text must not be empty' }, 400);
  const target = (body.target ?? actionable.suggested_target) === 'project' ? 'project' : 'chairman';

  let executedRef: string;
  if (target === 'chairman') {
    const msgId = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
    await c.env.DB.prepare(
      "INSERT INTO chairman_messages (id, role, content, status, source) VALUES (?, 'user', ?, 'pending', 'meeting_actionable')"
    ).bind(msgId, finalText).run();
    executedRef = msgId;
  } else {
    const projectId = body.project_id || actionable.final_project_id || actionable.project_id;
    if (!projectId) return c.json({ error: 'project_id is required for project target' }, 400);
    const project = await c.env.DB.prepare('SELECT id, default_machine_id FROM projects WHERE id = ?').bind(projectId).first() as any;
    if (!project) return c.json({ error: 'Project not found' }, 404);

    // Resolve target machine: project default if online, else first online.
    const online = await c.env.DB.prepare("SELECT id FROM machines WHERE status = 'online' ORDER BY last_heartbeat_at DESC").all();
    const onlineIds = (online.results || []).map((r: any) => r.id);
    const machineId = (project.default_machine_id && onlineIds.includes(project.default_machine_id))
      ? project.default_machine_id : onlineIds[0];
    if (!machineId) return c.json({ error: 'No online machine available to execute on' }, 409);

    const lock = await c.env.DB.prepare(
      "SELECT id FROM execution_locks WHERE project_id = ? AND released_at IS NULL AND expires_at > datetime('now')"
    ).bind(projectId).first();
    if (lock) return c.json({ error: 'Project has an active execution lock — retry shortly' }, 409);
    const syncing = await c.env.DB.prepare(
      "SELECT project_id FROM sync_state WHERE project_id = ? AND status IN ('pushing','pulling') AND updated_at >= datetime('now', '-10 minutes')"
    ).bind(projectId).first();
    if (syncing) return c.json({ error: 'Sync in progress for this project — retry shortly' }, 409);

    const promptId = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
    await c.env.DB.prepare(
      "INSERT INTO command_prompts (id, project_id, title, prompt_md, task_ids, task_count, status, agent_provider) VALUES (?, ?, ?, ?, '[]', 0, 'executing', 'claude')"
    ).bind(promptId, projectId, `Board actionable: ${String(actionable.title).substring(0, 160)}`, finalText).run();
    const queueId = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
    await c.env.DB.prepare(
      "INSERT INTO execution_queue (id, project_id, prompt_id, target_machine_id, status, prompt_title, prompt_md, guarded) VALUES (?, ?, ?, ?, 'queued', ?, ?, 0)"
    ).bind(queueId, projectId, promptId, machineId, `Board actionable: ${String(actionable.title).substring(0, 160)}`, finalText).run();
    await c.env.DB.prepare(
      'INSERT INTO activity_log (project_id, action, detail) VALUES (?, ?, ?)'
    ).bind(projectId, 'command_prompt_created', `Board meeting actionable queued: ${String(actionable.title).substring(0, 160)}`).run();
    executedRef = queueId;
  }

  await c.env.DB.prepare(
    "UPDATE board_meeting_actionables SET status = 'executed', final_text = ?, final_target = ?, final_project_id = ?, executed_ref = ?, approved_at = datetime('now') WHERE id = ?"
  ).bind(finalText, target, target === 'project' ? (body.project_id || actionable.project_id) : null, executedRef, id).run();
  const updated = await c.env.DB.prepare('SELECT * FROM board_meeting_actionables WHERE id = ?').bind(id).first();
  return c.json({ actionable: updated, executed_ref: executedRef });
});

app.post('/board/meetings/actionables/:id/dismiss', async (c) => {
  const id = c.req.param('id');
  const r = await c.env.DB.prepare(
    "UPDATE board_meeting_actionables SET status = 'dismissed' WHERE id = ? AND status = 'proposed'"
  ).bind(id).run();
  if (((r as any)?.meta?.changes || 0) === 0) return c.json({ error: 'Actionable not found or not in proposed state' }, 409);
  const updated = await c.env.DB.prepare('SELECT * FROM board_meeting_actionables WHERE id = ?').bind(id).first();
  return c.json(updated);
});
```

- [ ] **Step 2: Build**

Run: `cd /path/to/marshal/apps/web && npm run build` — expect exit 0.

- [ ] **Step 3: Curl-verify** (rebuild + restart the `wrangler pages dev` instance from Task 2 first)

```bash
# Using the meeting + actionable created in Task 2 (or create fresh ones the same way):
AID=<actionable id>
curl -s -X POST http://localhost:8787/api/board/meetings/actionables/$AID/approve -H 'Content-Type: application/json' -d '{"final_text":"Edited: do X now","target":"chairman"}'
# expect {"actionable":{…,"status":"executed","final_text":"Edited: do X now","final_target":"chairman","executed_ref":"…"},…}
curl -s "http://localhost:8787/api/chairman/messages?limit=5&source=meeting_actionable"
# expect the pending user row with content "Edited: do X now"
curl -s -X POST http://localhost:8787/api/board/meetings/actionables/$AID/approve -H 'Content-Type: application/json' -d '{}'
# expect 409 {"error":"Already executed"}
# dismiss path: create a second actionable via Task 2's bulk endpoint, then:
curl -s -X POST http://localhost:8787/api/board/meetings/actionables/<second-id>/dismiss
# expect status:"dismissed"
```

- [ ] **Step 4: Commit**

```bash
cd /path/to/marshal && git add apps/web/functions/api/'[[route]].ts' && git commit -m "feat: board meeting actionable approve/dismiss endpoints

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: agent.ts — board_meeting scheduler dispatch

**Files:**
- Modify: `scripts/agent.ts` — inside `dispatchScheduledJob` (search `if (job.job_type === 'chairman_checkin')`, ~line 2034; insert the new branch immediately BEFORE it).

**Interfaces:**
- Consumes: `POST /board/meetings` (Task 2).
- Produces: scheduler runs of `job_type='board_meeting'` create a `preparing` meeting row; `result_ref` = meeting id.

- [ ] **Step 1: Add the dispatch branch**

```ts
    if (job.job_type === 'board_meeting') {
      // Convene only — the board daemon (board.ts on studio) runs the whole
      // meeting pipeline off the 'preparing' row.
      const meeting = await apiRequest('/board/meetings', {
        method: 'POST',
        body: JSON.stringify({ job_run_id: runId, title: payload.title || undefined }),
      });
      return { status: 'success', detail: 'meeting convened — board daemon runs the pipeline', result_ref: meeting?.id };
    }
```

- [ ] **Step 2: Syntax gate**

Run: `cd /path/to/marshal && npx esbuild scripts/agent.ts --bundle --external:* --platform=node --outfile=/dev/null`
Expected: exits 0, no parse errors.

- [ ] **Step 3: Commit**

```bash
cd /path/to/marshal && git add scripts/agent.ts && git commit -m "feat: agent.ts dispatches board_meeting scheduled jobs (convene only)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: board.ts — meeting pipeline (agenda → session → report + actionables → notify)

**Files:**
- Modify: `scripts/board.ts`
  - New section AFTER `chairmanConsolidate` (search `// ─── Comment Processing`, insert the new section just before it)
  - `main()` loop (search `await processChairmanChat();`, ~line 1628): add `await processBoardMeetings();` after it.

**Interfaces:**
- Consumes: `GET/PUT /board/meetings*` + bulk actionables (Task 2); `POST /board/queries` with `initiated_by`; `GET /board/queries/:id`; `POST /chairman/reply` with `source:'board_meeting'`; existing helpers `apiRequest`, `createSession`, `killSession`, `BOARD_OUTPUT_DIR` and imports `fs`, `path`, `crypto`, `execSync` (all already imported at top of board.ts).
- Produces: meetings advance `preparing → in_session → consolidating → complete|error`; report + actionables written; chairman-chat summary posted with link `/board?tab=meetings&meeting=<id>`.

- [ ] **Step 1: Add the meeting pipeline section**

```ts
// ─── Weekly Board Meetings ───────────────────────────────────
// Resumable state machine over board_meetings rows. Each phase persists status
// via the API before heavy work, so a daemon restart resumes cleanly:
//   preparing     -> chairman drafts agenda, board query created -> in_session
//   in_session    -> wait for the query's normal orchestration to complete
//   consolidating -> chairman extraction pass -> report + actionables -> complete
// The meeting query runs through the UNTOUCHED normal flow (agents +
// chairmanConsolidate); the extraction pass here is an additional chairman run.

const MEETING_SESSION_TIMEOUT_MS = 2 * 60 * 60 * 1000; // consolidate with whatever exists after 2h

// One headless chairman print run (same tmux print-mode pattern as
// chairmanConsolidate). Returns trimmed stdout, or null on failure/too-short.
async function runChairmanPrint(prompt: string, tag: string, timeoutPolls = 120): Promise<string | null> {
  const promptFile = `/tmp/lp-board-meeting-prompt-${tag}.md`;
  const outputFile = `/tmp/lp-board-meeting-output-${tag}.md`;
  fs.writeFileSync(promptFile, prompt);
  const sessionName = `lp-board-meeting-${tag}`;
  const printCmd = `cat ${promptFile} | ~/.local/bin/claude --dangerously-skip-permissions -p --output-format text > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;
  killSession(sessionName); // stale session from a crashed run
  createSession(sessionName, BOARD_OUTPUT_DIR);
  try {
    execSync(`tmux send-keys -t ${sessionName} ${JSON.stringify(printCmd)} Enter`);
  } catch (err) {
    console.error(`[board] Failed to launch chairman print run (${tag}):`, err);
    killSession(sessionName);
    try { fs.unlinkSync(promptFile); } catch {}
    return null;
  }
  let found = false;
  for (let i = 0; i < timeoutPolls; i++) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      if (fs.existsSync(outputFile) && fs.readFileSync(outputFile, 'utf-8').includes('___BOARD_DONE___')) { found = true; break; }
    } catch { /* not ready */ }
  }
  let out: string | null = null;
  if (found) {
    try { out = fs.readFileSync(outputFile, 'utf-8').replace('___BOARD_DONE___', '').trim(); } catch {}
  }
  killSession(sessionName);
  try { fs.unlinkSync(promptFile); } catch {}
  try { fs.unlinkSync(outputFile); } catch {}
  return out && out.length > 50 ? out : null;
}

async function meetingFail(meeting: any, error: string): Promise<void> {
  console.error(`[board] Meeting ${meeting.id.substring(0, 8)} failed: ${error}`);
  try {
    await apiRequest(`/board/meetings/${meeting.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error: error.substring(0, 2000) }),
    });
  } catch (err) { console.error('[board] Failed to record meeting error:', err); }
}

// Best-effort context gatherers — a missing endpoint never blocks the meeting.
async function safeGet(endpoint: string): Promise<any> {
  try { return await apiRequest(endpoint); } catch { return null; }
}

async function buildMeetingContext(meeting: any): Promise<string> {
  const [summary, runStats, spend, projects, meetings] = await Promise.all([
    safeGet('/dashboard/summary'),
    safeGet('/agent-runs/stats/recent'),
    safeGet('/ai-spend'),
    safeGet('/projects'),
    safeGet('/board/meetings?limit=5'),
  ]);
  let ctx = `# Live portfolio context (gathered ${new Date().toISOString()})\n\n`;
  if (summary) ctx += `## Dashboard summary\n${JSON.stringify(summary).substring(0, 4000)}\n\n`;
  if (runStats) ctx += `## Recent agent-run stats\n${JSON.stringify(runStats).substring(0, 2000)}\n\n`;
  if (spend) ctx += `## AI spend\n${JSON.stringify(spend).substring(0, 2000)}\n\n`;
  if (Array.isArray(projects)) {
    ctx += `## Projects\n` + projects.map((p: any) =>
      `- ${p.name} [${p.status}] — ${(p.tagline || '').substring(0, 120)}`
    ).join('\n') + '\n\n';
  }
  // Accountability: the previous completed meeting's actionables and what
  // happened to them. 'proposed' after a week = ignored by the CEO.
  const prev = (Array.isArray(meetings) ? meetings : []).find((m: any) => m.status === 'complete' && m.id !== meeting.id);
  if (prev) {
    const prevFull = await safeGet(`/board/meetings/${prev.id}`);
    if (prevFull?.actionables?.length) {
      ctx += `## Previous meeting (${prev.title}) actionables — accountability check\n` +
        prevFull.actionables.map((a: any) =>
          `- [${a.status.toUpperCase()}] ${a.title}${a.status === 'proposed' ? ' ← never actioned by the CEO' : ''}`
        ).join('\n') + '\n\n';
    }
  }
  return ctx;
}

async function meetingAgendaPhase(meeting: any): Promise<void> {
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: drafting agenda...`);
  const context = await buildMeetingContext(meeting);
  const prompt = `You are the Chairman of the CEO's Board of Directors, preparing the agenda for this week's board meeting ("${meeting.title}").

${context}
Write the meeting agenda as markdown. It MUST contain these five fixed sections, each populated with the concrete data above (names, numbers, dates — not placeholders):

1. **Deliveries since last meeting** — what shipped / what the agents completed
2. **Portfolio status & what to pursue next** — per-project one-liners + the single highest-leverage move
3. **New ideas from the board** — prompt the members to bring proposals
4. **AI market trends** — what happened in the AI world this week that matters to this portfolio
5. **Cross-startup correlations & monetisation** — overlaps between projects and concrete monetisation angles

You may ADD further agenda items you judge important this week (accountability on ignored actionables, risks, spend anomalies). If the accountability check above shows ignored actionables, include a pointed section urging the CEO on them.

Output ONLY the agenda markdown — no preamble.`;
  const agenda = await runChairmanPrint(prompt, `agenda-${meeting.id.substring(0, 8)}`);
  if (!agenda) { await meetingFail(meeting, 'Agenda draft failed (chairman print run empty)'); return; }

  const queryText = `WEEKLY BOARD MEETING — ${meeting.title}

You are attending the weekly board meeting. Below is the Chairman's agenda. Respond to EVERY agenda item from your own expertise: assess the status honestly, challenge weak plans, bring at least one NEW idea or monetisation angle, and flag AI-market trends relevant to this portfolio. Be concrete and terse — proposals, not essays.

${agenda}`;
  const query = await apiRequest('/board/queries', {
    method: 'POST',
    body: JSON.stringify({ query_text: queryText, initiated_by: 'board_meeting' }),
  });
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({ agenda_md: agenda, query_id: query.id, status: 'in_session' }),
  });
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: in session (query ${query.id.substring(0, 8)})`);
}

async function meetingSessionCheck(meeting: any): Promise<void> {
  if (!meeting.query_id) { await meetingFail(meeting, 'in_session without query_id'); return; }
  const query = await apiRequest(`/board/queries/${meeting.query_id}`);
  const ageMs = Date.now() - new Date(String(meeting.created_at).replace(' ', 'T') + 'Z').getTime();
  const done = query.status === 'completed';
  if (!done && ageMs < MEETING_SESSION_TIMEOUT_MS) return; // keep waiting
  if (!done) console.warn(`[board] Meeting ${meeting.id.substring(0, 8)}: session timeout — consolidating with partial responses`);
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'consolidating' }),
  });
  await meetingConsolidatePhase({ ...meeting, status: 'consolidating' });
}

function extractActionablesJson(text: string): any[] | null {
  const matches = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  if (matches.length === 0) return null;
  try {
    const parsed = JSON.parse(matches[matches.length - 1][1]);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((a: any) => a && a.title && a.body_md);
  } catch { return null; }
}

async function meetingConsolidatePhase(meeting: any): Promise<void> {
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: writing minutes + actionables...`);
  const query = await apiRequest(`/board/queries/${meeting.query_id}`);
  const responses = (query.responses || []).filter((r: any) => r.status === 'completed' && r.content);
  const projects = await safeGet('/projects');
  const projectList = Array.isArray(projects)
    ? projects.map((p: any) => `- ${p.id} = ${p.name}`).join('\n') : '(unavailable)';

  const basePrompt = `You are the Chairman closing this week's board meeting ("${meeting.title}").

## Agenda
${meeting.agenda_md || query.query_text}

## Chairman's consolidated analysis of the session
${(query.consolidated_analysis || '(consolidation unavailable — use the raw responses)').substring(0, 12000)}

## Raw board member responses
${responses.map((r: any) => `### ${r.agent_name || r.agent_id}\n${String(r.content).substring(0, 5000)}`).join('\n\n')}

## Known project ids (use these EXACT ids for project_id)
${projectList}

Produce, in this exact order:

1. The **meeting report** in markdown: minutes per agenda section (synthesis, agreements, disagreements), then a "Chairman's verdict" section, then an "Urgings to the CEO" section (be direct about ignored actionables and stalled projects).
2. A fenced \`\`\`json code block containing ONLY an array of at most 7 actionables:
   [{"title": "short imperative", "body_md": "a complete, self-contained ready-to-run prompt", "rationale": "why this matters for revenue", "suggested_target": "chairman" | "project", "project_id": "<exact id from the list>" | null}]
   Use "project" + a project_id when the work belongs to one project's codebase; use "chairman" for strategic/coordination work. body_md must be executable as-is by an agent with no other context.

Output nothing after the JSON block.`;

  let output = await runChairmanPrint(basePrompt, `report-${meeting.id.substring(0, 8)}`);
  let actionables = output ? extractActionablesJson(output) : null;
  if (output && !actionables) {
    console.warn(`[board] Meeting ${meeting.id.substring(0, 8)}: actionables JSON parse failed — retrying with repair prompt`);
    const repair = await runChairmanPrint(
      `Your previous output had an invalid or missing \`\`\`json actionables block. Here it is:\n\n${output.substring(0, 20000)}\n\nRe-emit ONLY the corrected fenced \`\`\`json block (array of {title, body_md, rationale, suggested_target, project_id}). Nothing else.`,
      `repair-${meeting.id.substring(0, 8)}`, 60);
    if (repair) actionables = extractActionablesJson(repair);
  }
  if (!output) { await meetingFail(meeting, 'Report pass failed (chairman print run empty)'); return; }

  // Report = output minus the trailing JSON block (kept raw if parsing failed).
  const reportMd = actionables ? output.replace(/```json\s*[\s\S]*?```\s*$/, '').trim() : output;
  if (actionables && actionables.length > 0) {
    await apiRequest(`/board/meetings/${meeting.id}/actionables`, {
      method: 'POST',
      body: JSON.stringify({ actionables: actionables.slice(0, 7) }),
    });
  }
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      report_md: reportMd.substring(0, 60000),
      status: 'complete',
      error: actionables ? null : 'Actionables JSON could not be parsed — report saved without actionables',
    }),
  });

  // Notify chairman chat (deterministic summary — no extra LLM call).
  const count = actionables ? Math.min(actionables.length, 7) : 0;
  const excerpt = reportMd.split('\n').slice(0, 12).join('\n').substring(0, 900);
  try {
    const msg = await apiRequest('/chairman/reply', {
      method: 'POST',
      body: JSON.stringify({
        content: `## 🏛 ${meeting.title} — complete\n\n${excerpt}\n\n…\n\n**${count} actionable${count === 1 ? '' : 's'} await your review.** [View meeting →](/board?tab=meetings&meeting=${meeting.id})`,
        source: 'board_meeting',
        job_run_id: meeting.job_run_id || null,
      }),
    });
    if (msg?.id) {
      await apiRequest(`/board/meetings/${meeting.id}`, {
        method: 'PUT',
        body: JSON.stringify({ chat_message_id: msg.id }),
      });
    }
  } catch (err) { console.warn('[board] Meeting chat notification failed:', err); }
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: complete (${count} actionables)`);
}

async function processBoardMeetings(): Promise<void> {
  try {
    const meetings = await apiRequest('/board/meetings?limit=10') as any[];
    if (!Array.isArray(meetings)) return;
    for (const m of meetings) {
      try {
        if (m.status === 'preparing') await meetingAgendaPhase(m);
        else if (m.status === 'in_session') await meetingSessionCheck(m);
        else if (m.status === 'consolidating') await meetingConsolidatePhase(m); // crash recovery
      } catch (err: any) {
        await meetingFail(m, String(err?.message || err));
      }
    }
  } catch (err) {
    console.error('[board] Meeting pipeline error:', err);
  }
}
```

- [ ] **Step 2: Wire into the main loop**

In `main()`, after `await processChairmanChat();` add:
```ts
    await processBoardMeetings();
```

- [ ] **Step 3: Syntax gate**

Run: `cd /path/to/marshal && npx esbuild scripts/board.ts --bundle --external:* --platform=node --outfile=/dev/null`
Expected: exit 0.

- [ ] **Step 4: Logic smoke test of the pure helper**

Run:
```bash
cd /path/to/marshal && npx tsx -e "
const text = 'report text\n\`\`\`json\n[{\"title\":\"t\",\"body_md\":\"b\",\"suggested_target\":\"chairman\",\"project_id\":null}]\n\`\`\`';
const matches = [...text.matchAll(/\`\`\`json\s*([\s\S]*?)\`\`\`/g)];
const parsed = JSON.parse(matches[matches.length-1][1]);
console.log(parsed.length === 1 && parsed[0].title === 't' ? 'OK' : 'FAIL');
"
```
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
cd /path/to/marshal && git add scripts/board.ts && git commit -m "feat: board.ts weekly meeting pipeline (agenda -> session -> minutes + actionables -> chat notify)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: Web — api client methods + useBoardMeetings hooks

**Files:**
- Modify: `apps/web/src/lib/api.ts` — add methods right after the Chairman chat block (search `clearChairmanMessages`).
- Create: `apps/web/src/hooks/useBoardMeetings.ts`

**Interfaces:**
- Consumes: Tasks 2–3 endpoints.
- Produces (used verbatim by Task 7):
  - `api.getBoardMeetings()`, `api.getBoardMeeting(id)`, `api.conveneBoardMeeting()`, `api.approveMeetingActionable(id, data)`, `api.dismissMeetingActionable(id)`
  - Types `BoardMeeting`, `MeetingActionable`; hooks `useBoardMeetings()`, `useBoardMeeting(id)`, `useConveneBoardMeeting()`, `useApproveActionable()`, `useDismissActionable()`

- [ ] **Step 1: api.ts methods**

```ts
  // Weekly board meetings
  getBoardMeetings: () =>
    request<any[]>('/board/meetings'),
  getBoardMeeting: (id: string) =>
    request<any>(`/board/meetings/${id}`),
  conveneBoardMeeting: () =>
    request<any>('/board/meetings', { method: 'POST', body: JSON.stringify({}) }),
  approveMeetingActionable: (id: string, data: { final_text: string; target: 'chairman' | 'project'; project_id?: string | null }) =>
    request<any>(`/board/meetings/actionables/${id}/approve`, { method: 'POST', body: JSON.stringify(data) }),
  dismissMeetingActionable: (id: string) =>
    request<any>(`/board/meetings/actionables/${id}/dismiss`, { method: 'POST' }),
```

- [ ] **Step 2: Create the hook file**

`apps/web/src/hooks/useBoardMeetings.ts`:

```ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

export interface MeetingActionable {
  id: string;
  meeting_id: string;
  seq: number;
  title: string;
  body_md: string;
  rationale?: string | null;
  suggested_target: 'chairman' | 'project';
  project_id?: string | null;
  status: 'proposed' | 'approved' | 'dismissed' | 'executed';
  final_text?: string | null;
  final_target?: string | null;
  final_project_id?: string | null;
  executed_ref?: string | null;
  approved_at?: string | null;
  created_at: string;
}

export interface BoardMeeting {
  id: string;
  title: string;
  status: 'preparing' | 'in_session' | 'consolidating' | 'complete' | 'error';
  agenda_md?: string | null;
  report_md?: string | null;
  error?: string | null;
  query_id?: string | null;
  chat_message_id?: string | null;
  created_at: string;
  completed_at?: string | null;
  actionable_count?: number;
  proposed_count?: number;
  done_count?: number;
  actionables?: MeetingActionable[];
}

const RUNNING = ['preparing', 'in_session', 'consolidating'];

export function useBoardMeetings() {
  return useQuery<BoardMeeting[]>({
    queryKey: ['board-meetings'],
    queryFn: () => api.getBoardMeetings(),
    // Poll only while a meeting is running (pipeline phases take minutes).
    refetchInterval: (query) =>
      (query.state.data || []).some(m => RUNNING.includes(m.status)) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useBoardMeeting(id: string | null) {
  return useQuery<BoardMeeting>({
    queryKey: ['board-meeting', id],
    queryFn: () => api.getBoardMeeting(id!),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data && RUNNING.includes(query.state.data.status) ? 15_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useConveneBoardMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.conveneBoardMeeting(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['board-meetings'] }),
  });
}

export function useApproveActionable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { final_text: string; target: 'chairman' | 'project'; project_id?: string | null } }) =>
      api.approveMeetingActionable(id, data),
    onSuccess: (_r, vars) => {
      qc.invalidateQueries({ queryKey: ['board-meetings'] });
      qc.invalidateQueries({ queryKey: ['board-meeting'] });
      qc.invalidateQueries({ queryKey: ['chairman-messages'] });
      void vars;
    },
  });
}

export function useDismissActionable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.dismissMeetingActionable(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['board-meetings'] });
      qc.invalidateQueries({ queryKey: ['board-meeting'] });
    },
  });
}
```

- [ ] **Step 3: Build**

Run: `cd /path/to/marshal/apps/web && npm run build` — expect exit 0.

- [ ] **Step 4: Commit**

```bash
cd /path/to/marshal && git add apps/web/src/lib/api.ts apps/web/src/hooks/useBoardMeetings.ts && git commit -m "feat: board meetings api client + TanStack hooks

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: Web — Meetings tab UI

**Files:**
- Create: `apps/web/src/components/Board/MeetingsTab.tsx`
- Modify: `apps/web/src/components/Board/BoardPage.tsx`
  - tab union + tab list (search `useState<'chat' | 'chairman' | 'agents' | 'queries' | 'cfo'>`, ~line 188, and the tab array `(['chat', 'chairman', 'queries', 'agents', 'cfo'] as const)`, ~line 321)
  - tab labels ternary (~line 331) and tab content region (~line 337)

**Interfaces:**
- Consumes: Task 6 hooks/types verbatim; `MarkdownPreview` from `../Shared/MarkdownPreview` (existing, prop `content: string`); `useProjects` from `../../hooks/useProjects` (existing — returns `{ data }` array of `{id, name, status}`).
- Produces: `<MeetingsTab initialMeetingId={string | null} />` export; Board page tab `meetings`; URL params `?tab=meetings&meeting=<id>` honoured on load (chat notification links point here).

- [ ] **Step 1: Create MeetingsTab.tsx**

```tsx
import { useEffect, useState } from 'react';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { useProjects } from '../../hooks/useProjects';
import {
  BoardMeeting, MeetingActionable,
  useApproveActionable, useBoardMeeting, useBoardMeetings, useConveneBoardMeeting, useDismissActionable,
} from '../../hooks/useBoardMeetings';

const STATUS_BADGES: Record<BoardMeeting['status'], string> = {
  preparing: 'bg-amber-500/20 text-amber-400',
  in_session: 'bg-blue-500/20 text-blue-400',
  consolidating: 'bg-purple-500/20 text-purple-400',
  complete: 'bg-green-500/20 text-green-400',
  error: 'bg-red-500/20 text-red-400',
};

function parseDbDate(s: string): Date {
  return new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
}

function ActionableCard({ actionable }: { actionable: MeetingActionable }) {
  const { data: projects = [] } = useProjects();
  const approve = useApproveActionable();
  const dismiss = useDismissActionable();
  const [text, setText] = useState(actionable.final_text || actionable.body_md);
  const [target, setTarget] = useState<'chairman' | 'project'>(actionable.suggested_target);
  const [projectId, setProjectId] = useState(actionable.project_id || '');
  const settled = actionable.status !== 'proposed';

  return (
    <div className={`bg-gray-900 border rounded-lg p-4 space-y-3 ${settled ? 'border-gray-800 opacity-80' : 'border-indigo-500/30'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-white">{actionable.title}</h4>
          {actionable.rationale && <p className="text-xs text-gray-500 mt-0.5">{actionable.rationale}</p>}
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${
          actionable.status === 'executed' ? 'bg-green-500/20 text-green-400'
          : actionable.status === 'dismissed' ? 'bg-gray-700 text-gray-400'
          : actionable.status === 'approved' ? 'bg-blue-500/20 text-blue-400'
          : 'bg-amber-500/20 text-amber-400'
        }`}>{actionable.status}</span>
      </div>

      {settled ? (
        <div className="text-xs text-gray-400 whitespace-pre-wrap bg-gray-950/50 border border-gray-800 rounded p-2 max-h-40 overflow-y-auto">
          {actionable.final_text || actionable.body_md}
        </div>
      ) : (
        <>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={target}
              onChange={e => setTarget(e.target.value as 'chairman' | 'project')}
              className="bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white"
            >
              <option value="chairman">→ Chairman (chat)</option>
              <option value="project">→ Project (fleet run)</option>
            </select>
            {target === 'project' && (
              <select
                value={projectId}
                onChange={e => setProjectId(e.target.value)}
                className="bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-xs text-white max-w-[200px]"
              >
                <option value="">Select project…</option>
                {(projects as any[]).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <div className="flex-1" />
            <button
              onClick={() => dismiss.mutate(actionable.id)}
              disabled={dismiss.isPending}
              className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg"
            >
              Dismiss
            </button>
            <button
              onClick={() => approve.mutate({ id: actionable.id, data: { final_text: text, target, project_id: target === 'project' ? projectId : null } })}
              disabled={approve.isPending || !text.trim() || (target === 'project' && !projectId)}
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium rounded-lg"
            >
              {approve.isPending ? 'Executing…' : 'Approve & execute'}
            </button>
          </div>
          {approve.isError && <p className="text-[11px] text-red-400">{(approve.error as Error)?.message}</p>}
        </>
      )}
      {actionable.status === 'executed' && (
        <p className="text-[10px] text-gray-500">
          Executed → {actionable.final_target === 'chairman' ? 'Chairman chat' : 'fleet queue'} · ref {actionable.executed_ref}
        </p>
      )}
    </div>
  );
}

export function MeetingsTab({ initialMeetingId }: { initialMeetingId: string | null }) {
  const { data: meetings = [], isLoading } = useBoardMeetings();
  const convene = useConveneBoardMeeting();
  const [selectedId, setSelectedId] = useState<string | null>(initialMeetingId);
  const { data: meeting } = useBoardMeeting(selectedId);
  const [showAgenda, setShowAgenda] = useState(false);

  // Auto-select the newest meeting when nothing is selected yet.
  useEffect(() => {
    if (!selectedId && meetings.length > 0) setSelectedId(meetings[0].id);
  }, [meetings, selectedId]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
      {/* Meeting list */}
      <div className="space-y-2">
        <button
          onClick={() => convene.mutate()}
          disabled={convene.isPending || meetings.some(m => ['preparing', 'in_session', 'consolidating'].includes(m.status))}
          className="w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm font-medium rounded-lg"
          title="Convene an ad-hoc board meeting now (the weekly one runs Mondays 08:00)"
        >
          {convene.isPending ? 'Convening…' : '🏛 Convene meeting now'}
        </button>
        {isLoading && <p className="text-xs text-gray-500 py-4 text-center">Loading…</p>}
        {!isLoading && meetings.length === 0 && (
          <p className="text-xs text-gray-500 py-4 text-center">No meetings yet. The weekly meeting runs Mondays 08:00, or convene one now.</p>
        )}
        {meetings.map(m => (
          <button
            key={m.id}
            onClick={() => setSelectedId(m.id)}
            className={`w-full text-left bg-gray-900 border rounded-lg p-3 transition-colors ${
              selectedId === m.id ? 'border-indigo-500' : 'border-gray-800 hover:border-gray-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-white truncate">{m.title}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_BADGES[m.status]}`}>{m.status.replace('_', ' ')}</span>
            </div>
            <div className="text-[10px] text-gray-500 mt-1">
              {parseDbDate(m.created_at).toLocaleDateString()} · {m.actionable_count ?? 0} actionables
              {(m.proposed_count ?? 0) > 0 && <span className="text-amber-400"> · {m.proposed_count} awaiting you</span>}
            </div>
          </button>
        ))}
      </div>

      {/* Meeting detail */}
      <div className="space-y-4 min-w-0">
        {!meeting && <p className="text-sm text-gray-500 py-12 text-center">Select a meeting.</p>}
        {meeting && (
          <>
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white">{meeting.title}</h3>
                <span className={`text-[10px] px-2 py-0.5 rounded-full ${STATUS_BADGES[meeting.status]}`}>{meeting.status.replace('_', ' ')}</span>
              </div>
              {meeting.status === 'error' && <p className="text-xs text-red-400 mt-2">{meeting.error}</p>}
              {['preparing', 'in_session', 'consolidating'].includes(meeting.status) && (
                <p className="text-xs text-gray-400 mt-2 animate-pulse">
                  {meeting.status === 'preparing' ? 'Chairman is drafting the agenda…'
                    : meeting.status === 'in_session' ? 'Board members are debating the agenda…'
                    : 'Chairman is writing the minutes and actionables…'}
                </p>
              )}
              {meeting.agenda_md && (
                <div className="mt-3">
                  <button onClick={() => setShowAgenda(v => !v)} className="text-xs text-indigo-400 hover:text-indigo-300">
                    {showAgenda ? '▾ Hide agenda' : '▸ Show agenda'}
                  </button>
                  {showAgenda && (
                    <div className="mt-2 border border-gray-800 rounded-lg p-3 bg-gray-950/50 text-sm">
                      <MarkdownPreview content={meeting.agenda_md} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {meeting.report_md && (
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 text-sm">
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Meeting report</h4>
                <MarkdownPreview content={meeting.report_md} />
              </div>
            )}

            {(meeting.actionables?.length ?? 0) > 0 && (
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                  Actionables — edit, then approve to execute
                </h4>
                {meeting.actionables!.map(a => <ActionableCard key={a.id} actionable={a} />)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Wire into BoardPage**

In `BoardPage.tsx`:

1. Add import at top: `import { MeetingsTab } from './MeetingsTab';` and `import { useSearchParams } from 'react-router-dom';`
2. Replace the activeTab state line with URL-param-aware init:
```tsx
  const [searchParams] = useSearchParams();
  const TAB_VALUES = ['chat', 'chairman', 'agents', 'queries', 'cfo', 'meetings'] as const;
  type BoardTab = typeof TAB_VALUES[number];
  const urlTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<BoardTab>(
    TAB_VALUES.includes(urlTab as BoardTab) ? (urlTab as BoardTab) : 'chat'
  );
```
3. In the tab-list array change `(['chat', 'chairman', 'queries', 'agents', 'cfo'] as const)` to `(['chat', 'meetings', 'chairman', 'queries', 'agents', 'cfo'] as const)`.
4. In the label ternary add `meetings`: change
   `{tab === 'chat' ? 'Chat' : tab === 'chairman' ? 'Terminal' : tab === 'cfo' ? 'CFO' : tab}`
   to
   `{tab === 'chat' ? 'Chat' : tab === 'chairman' ? 'Terminal' : tab === 'cfo' ? 'CFO' : tab === 'meetings' ? 'Meetings' : tab}`
5. After the Chat tab render line add:
```tsx
      {/* Meetings Tab — weekly board meetings with approvable actionables */}
      {activeTab === 'meetings' && <MeetingsTab initialMeetingId={searchParams.get('meeting')} />}
```

- [ ] **Step 3: Build**

Run: `cd /path/to/marshal/apps/web && npm run build` — expect exit 0.

- [ ] **Step 4: Visual verify on localhost**

With `wrangler pages dev dist --port 8787` running (local D1 has the Task 2/3 test meeting):
`cd /path/to/marshal/apps/web && npm run dev` → open `http://localhost:5173/board?tab=meetings`.
Expected: Meetings tab active; test meeting listed; actionable card shows textarea + target selector; the Task 3 executed actionable renders read-only with its status chip. Deep link `?tab=meetings&meeting=<id>` selects that meeting.

- [ ] **Step 5: Commit**

```bash
cd /path/to/marshal && git add apps/web/src/components/Board/MeetingsTab.tsx apps/web/src/components/Board/BoardPage.tsx && git commit -m "feat: Meetings tab on Board page (report, agenda, editable actionables)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 8: Web — chat header + scheduler labels

**Files:**
- Modify: `apps/web/src/components/Chairman/ChairmanChat.tsx` (SOURCE_HEADERS, line ~9)
- Modify: `apps/web/src/hooks/useChairmanChat.ts` (ChairmanMessage source union, line ~11)
- Modify: `apps/web/src/components/Scheduler/scheduleUtils.ts` (JOB_TYPE_META, line ~105)
- Modify: `apps/web/src/components/Scheduler/SchedulerPage.tsx` (PAYLOAD_HINTS, line ~18)
- Check/Modify: `apps/web/src/hooks/useScheduler.ts` — if `SchedulerJob['job_type']` is a string-literal union, add `'board_meeting'`; if it's `string`, no change.

**Interfaces:**
- Consumes: sources/labels defined in Tasks 2–5.
- Produces: chat bubbles for `source='board_meeting'` show a header; scheduler UI can create/edit `board_meeting` jobs.

- [ ] **Step 1: ChairmanChat SOURCE_HEADERS**

```ts
const SOURCE_HEADERS: Record<string, string> = {
  checkin: '🤵 Scheduled check-in',
  ai_news: '📰 AI News Digest',
  board_meeting: '🏛 Weekly Board Meeting',
};
```

- [ ] **Step 2: useChairmanChat source type**

Change the `source` field of `ChairmanMessage` to:
```ts
  source: 'user' | 'checkin' | 'ai_news' | 'system' | 'board_meeting' | 'meeting_actionable';
```

- [ ] **Step 3: Scheduler metadata**

`scheduleUtils.ts` JOB_TYPE_META — add:
```ts
  board_meeting: { emoji: '🏛', label: 'Board meeting' },
```
`SchedulerPage.tsx` PAYLOAD_HINTS — add:
```ts
  board_meeting: '{"title": "optional meeting title"}',
```
Check `useScheduler.ts`: if `job_type` is a literal union, extend it with `'board_meeting'`.

- [ ] **Step 4: Build**

Run: `cd /path/to/marshal/apps/web && npm run build` — expect exit 0.

- [ ] **Step 5: Commit**

```bash
cd /path/to/marshal && git add apps/web/src/components/Chairman/ChairmanChat.tsx apps/web/src/hooks/useChairmanChat.ts apps/web/src/components/Scheduler/scheduleUtils.ts apps/web/src/components/Scheduler/SchedulerPage.tsx apps/web/src/hooks/useScheduler.ts && git commit -m "feat: board-meeting labels in chairman chat + scheduler UI

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 9: Rollout — remote migration, deploy, weekly job, daemon restarts, e2e

> This task has production side effects (deploy + daemon restarts on studio). It follows the CEO-approved spec rollout section.

**Files:** none (operations only)

**Interfaces:**
- Consumes: everything above, merged on `main`.

- [ ] **Step 1: Remote migration**

```bash
cd /path/to/marshal/apps/web && npx wrangler d1 execute marshal-db --remote --file=../../migrations/0069_board_meetings.sql
```
Expected: success; verify with
`npx wrangler d1 execute marshal-db --remote --command "SELECT name FROM sqlite_master WHERE name LIKE 'board_meeting%'"` → two tables.

- [ ] **Step 2: Build + deploy web**

```bash
cd /path/to/marshal/apps/web && npm run build && npx wrangler pages deploy dist
```
Expected: deployment URL printed. Then `curl -s -H "Authorization: Bearer $MARSHAL_TOKEN" https://<your-marshal-host>/api/board/meetings` → `[]`.

- [ ] **Step 3: Create the weekly scheduled job**

```bash
curl -s -X POST -H "Authorization: Bearer $MARSHAL_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Weekly Board Meeting","description":"Chairman-led weekly board meeting: deliveries, status, trends, actionables","job_type":"board_meeting","schedule_kind":"weekly","run_on_days":[1],"run_at_time":"08:00","timezone":"Europe/London","payload":{}}' \
  https://<your-marshal-host>/api/scheduler/jobs
```
Expected: 201 with a computed `next_run_at` (next Monday 08:00 Europe/London as UTC).

- [ ] **Step 4: Restart the daemons on studio**

Push main first (`git push`), then on studio pull + restart the fleet agent and board daemon per the existing recipes (see `.claude/memory/feature_master_scheduler.md` and `.claude/memory/terminal_server_ops.md`): the board daemon tmux session MUST be `lp-boardd`; the fleet agent session is `lp-fleet-agent`. After restart, capture panes to confirm both started clean (`[board] Board of Directors Chairman starting...` / `[scheduler] master role: ACTIVE`).

- [ ] **Step 5: End-to-end test with a real meeting**

```bash
curl -s -X POST -H "Authorization: Bearer $MARSHAL_TOKEN" -H 'Content-Type: application/json' -d '{"title":"Board Meeting — e2e verification"}' https://<your-marshal-host>/api/board/meetings
```
Then watch it advance (poll every ~2 min): `curl -s -H "Authorization: Bearer $MARSHAL_TOKEN" https://<your-marshal-host>/api/board/meetings | head -c 600`.
Expected within ~30–60 min: status walks `preparing → in_session → consolidating → complete`; `GET /board/meetings/:id` shows `agenda_md`, `report_md`, and 1–7 actionables; a `source='board_meeting'` chairman message exists with the meeting link.
Finally, in the UI at `https://<your-marshal-host>/board?tab=meetings`: edit one actionable's text, approve to Chairman → verify the chat turn appears and the bridge answers it.

- [ ] **Step 6: Report to CEO**

Summarise: what shipped, the e2e meeting's report quality, next Monday's scheduled run time, and anything that needed adjustment.

---

## Self-Review Notes

- Spec coverage: data model (T1), scheduling+dispatch (T2 job type, T4, T9 job creation), pipeline all four phases (T5), API incl. approve/dismiss with both targets (T2/T3), UI Meetings tab + chat header + scheduler labels (T6–T8), error handling (meetingFail, repair retry, session timeout — T5), rollout+verification (T9). Out-of-scope items untouched.
- The approve→project path intentionally mirrors (not refactors) `POST /execution-queue` minus member guardrails and task_ids; documented in the endpoint comment.
- `meetingSessionCheck` calls `meetingConsolidatePhase` in the same tick after persisting `consolidating`, and the poll loop also handles a stranded `consolidating` row — crash-safe either way.
