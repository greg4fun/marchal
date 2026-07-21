// Relay smoke test: the terminal input/snapshot relay + VCS graph endpoints.
// Boots the real Hono app against a throwaway SQLite DB (all migrations run,
// so the relay tables 0047/0048/0053 and the new 0056-0060 must apply cleanly),
// registers a machine via heartbeat, then exercises the relay round-trips the
// fleet agent and browser use.
// Run: npx tsx packages/selfhost/src/relay.smoke.test.ts
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';
import { Hono } from 'hono';
import { buildEnv } from './env';
import { runMigrations } from './migrate';
import { authGate } from './auth-gate';
import { app as apiApp } from '../../../apps/web/functions/api/[[route]]';
import { onRequestPost as authSetupPost } from '../../../apps/web/functions/api/auth/setup';

const dbPath = join(tmpdir(), `marshal-relay-smoke-${process.pid}.db`);
const migrationsDir = fileURLToPath(new URL('../../../migrations', import.meta.url));

let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

try {
  const { db, env } = buildEnv({ dbPath });
  runMigrations(db, migrationsDir);

  // Compose the server exactly like packages/selfhost/src/server.ts.
  const root = new Hono();
  root.post('/api/auth/setup', (c) => authSetupPost({ request: c.req.raw, env } as any));
  root.use('*', authGate(env as any));
  root.route('/', apiApp);
  const call = (path: string, init?: RequestInit) =>
    root.fetch(new Request(`http://localhost${path}`, init), env as any);

  // Superuser session via first-boot setup.
  const setupRes = await call('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ email: 'relay@example.test', password: 'relay-pass-1' }),
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(setupRes.status, 200);
  const cookie = (setupRes.headers.get('Set-Cookie') || '').split(';')[0];
  const asUser = { 'Content-Type': 'application/json', Cookie: cookie };

  // Register an (online) machine the same way the fleet agent does.
  const hb = await call('/api/machines/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ hostname: 'relay-host', display_name: 'Relay Host', terminal_url: 'ws://localhost:3000' }),
    headers: asUser,
  });
  assert.equal(hb.status, 201);
  const machineId = ((await hb.json()) as any).machine_id as string;
  assert.ok(machineId);
  ok('machine registered online via heartbeat');

  // Create a project — it gets a deterministic local_port (20000-29999).
  const projRes = await call('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'Relay Project', slug: 'relay-project' }),
    headers: asUser,
  });
  assert.equal(projRes.status, 201);
  const project = (await projRes.json()) as any;
  assert.ok(project.local_port >= 20000 && project.local_port < 30000);
  ok(`new project stamped with local_port ${project.local_port}`);

  // PUT accepts the new endpoint fields.
  const put = await call(`/api/projects/${project.id}`, {
    method: 'PUT',
    body: JSON.stringify({ local_url: 'http://dev.local:1234', prod_url: 'https://relay.pages.dev' }),
    headers: asUser,
  });
  assert.equal(put.status, 200);
  const updated = (await put.json()) as any;
  assert.equal(updated.local_url, 'http://dev.local:1234');
  assert.equal(updated.prod_url, 'https://relay.pages.dev');
  ok('PUT /projects/:id updates local_url + prod_url');

  // Queue a "Create snapshot" control — target machine resolved server-side
  // (no default_machine_id set → newest online machine) and carried in `text`.
  const snapIn = await call(`/api/projects/${project.id}/terminal-input`, {
    method: 'POST',
    body: JSON.stringify({ control: 'snapshot' }),
    headers: asUser,
  });
  assert.equal(snapIn.status, 200);
  const snapRow = db.prepare('SELECT * FROM terminal_input WHERE project_id = ?').get(project.id) as any;
  assert.equal(snapRow.control, 'snapshot');
  assert.equal(snapRow.text, machineId);
  ok('POST terminal-input control:snapshot lands with resolved target machine');

  // Queue plain text input; both rows are visible to the fleet drain endpoint.
  const textIn = await call(`/api/projects/${project.id}/terminal-input`, {
    method: 'POST',
    body: JSON.stringify({ text: 'echo hello relay' }),
    headers: asUser,
  });
  assert.equal(textIn.status, 200);
  const textInId = ((await textIn.json()) as any).id as string;
  const drain = (await (await call('/api/machines/terminal-input', { headers: asUser })).json()) as any;
  assert.equal(drain.inputs.length, 2);
  assert.ok(drain.inputs.some((i: any) => i.id === textInId && i.slug === 'relay-project'));
  ok('GET /machines/terminal-input returns pending inputs with project slug');

  // Consume one; it disappears from the drain feed.
  const consume = await call('/api/machines/terminal-input/consume', {
    method: 'POST',
    body: JSON.stringify({ ids: [textInId] }),
    headers: asUser,
  });
  assert.equal(((await consume.json()) as any).consumed, 1);
  const drain2 = (await (await call('/api/machines/terminal-input', { headers: asUser })).json()) as any;
  assert.equal(drain2.inputs.length, 1);
  ok('POST /machines/terminal-input/consume marks input consumed');

  // Snapshot relay round-trip: agent pushes a capture, browser reads it back
  // (and the read registers watch interest for the demand-driven capture loop).
  const push = await call('/api/machines/terminal-snapshot', {
    method: 'POST',
    body: JSON.stringify({ project_id: project.id, machine_id: machineId, session: 'lp-relay-project', content: '$ npm run dev\nready' }),
    headers: asUser,
  });
  assert.equal(push.status, 200);
  const snap = (await (await call(`/api/projects/${project.id}/terminal-snapshot`, { headers: asUser })).json()) as any;
  assert.equal(snap.content, '$ npm run dev\nready');
  assert.equal(snap.machine_id, machineId);
  const watch = db.prepare('SELECT * FROM terminal_watch WHERE project_id = ?').get(project.id) as any;
  assert.ok(watch, 'terminal_watch row registered by the poll');
  const watched = (await (await call('/api/machines/terminal-watch', { headers: asUser })).json()) as any;
  assert.ok(watched.projects.some((p: any) => p.project_id === project.id));
  ok('terminal snapshot round-trip + demand-driven watch registration');

  // VCS graph: first GET is demand-driven — inserts a pending request pinned to
  // the online machine; the fleet request feed then surfaces it.
  const vcs1 = (await (await call(`/api/projects/${project.id}/vcs-graph`, { headers: asUser })).json()) as any;
  assert.equal(vcs1.pending, true);
  assert.equal(vcs1.content, null);
  assert.equal(vcs1.machine_id, machineId);
  assert.equal(vcs1.has_online_machine, true);
  const vcsRow = db.prepare('SELECT * FROM vcs_graph WHERE project_id = ?').get(project.id) as any;
  assert.ok(vcsRow.requested_at, 'vcs request marked');
  const reqs = (await (await call('/api/machines/vcs-requests', { headers: asUser })).json()) as any;
  assert.ok(reqs.requests.some((r: any) => r.project_id === project.id && r.target_machine_id === machineId));
  ok('GET vcs-graph returns pending:true and queues a fleet vcs request');

  // Agent fills the graph; the browser sees content + structured commits.
  const fill = await call('/api/machines/vcs-graph', {
    method: 'POST',
    body: JSON.stringify({
      project_id: project.id,
      machine_id: machineId,
      content: '# jj log\n\n@ abc123',
      commits: [{ h: 'abc123', p: [], refs: 'main', s: 'initial', a: 'dev', d: '2026-07-04' }],
    }),
    headers: asUser,
  });
  assert.equal(fill.status, 200);
  const vcs2 = (await (await call(`/api/projects/${project.id}/vcs-graph`, { headers: asUser })).json()) as any;
  assert.equal(vcs2.content, '# jj log\n\n@ abc123');
  assert.equal(vcs2.commits.length, 1);
  assert.equal(vcs2.commits[0].h, 'abc123');
  ok('POST /machines/vcs-graph stores content + commits readable by the viewer');

  // Bad control values are rejected.
  const bad = await call(`/api/projects/${project.id}/terminal-input`, {
    method: 'POST',
    body: JSON.stringify({ control: 'rm-rf' }),
    headers: asUser,
  });
  assert.equal(bad.status, 400);
  ok('invalid control value → 400');

  console.log(`\n${n} relay assertions passed.`);
} finally {
  for (const ext of ['', '-wal', '-shm']) {
    try { rmSync(dbPath + ext); } catch { /* ignore */ }
  }
}
