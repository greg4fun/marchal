// Self-host adapter smoke test: migrations + D1/KV adapters against the real
// schema on a throwaway SQLite file. Run: npx tsx packages/selfhost/src/smoke.test.ts
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync } from 'node:fs';
import { buildEnv } from './env';
import { runMigrations } from './migrate';

const dbPath = join(tmpdir(), `marshal-smoke-${process.pid}.db`);
const migrationsDir = fileURLToPath(new URL('../../../migrations', import.meta.url));

let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

try {
  const { db, env } = buildEnv({ dbPath });

  const mig = runMigrations(db, migrationsDir);
  assert.ok(mig.total > 0 && mig.applied === mig.total);
  ok(`migrations applied to SQLite (${mig.applied}/${mig.total})`);

  const id = `prj_smoke_${process.pid}`;
  await env.DB.prepare('INSERT INTO projects (id, name, slug, status) VALUES (?, ?, ?, ?)')
    .bind(id, 'Smoke', `smoke-${process.pid}`, 'building')
    .run();
  const row = (await env.DB.prepare('SELECT name FROM projects WHERE id = ?').bind(id).first()) as { name: string } | null;
  assert.equal(row?.name, 'Smoke');
  ok('D1 adapter: INSERT (run) + SELECT (first)');

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM projects').first<number>('n');
  assert.ok(typeof count === 'number' && count >= 1);
  ok('D1 adapter: first(column) scalar read');

  await env.KV.put('smoke:k', 'aGVsbG8=', { expirationTtl: 60 });
  assert.equal(await env.KV.get('smoke:k'), 'aGVsbG8=');
  await env.KV.delete('smoke:k');
  assert.equal(await env.KV.get('smoke:k'), null);
  ok('KV adapter: put / get / delete round-trip');

  console.log(`\n${n} selfhost assertions passed.`);
} finally {
  for (const ext of ['', '-wal', '-shm']) {
    try { rmSync(dbPath + ext); } catch { /* ignore */ }
  }
}

// ── First-boot auth setup flow (GET/POST /api/auth/setup + login) ──────────
// Fresh DB: seeded superuser has password_hash NULL and AUTH_PASSWORD_HASH is
// blank, so setup must be offered once, claimable once, then closed.
{
  const { onRequestGet: setupGet, onRequestPost: setupPost } =
    await import('../../../apps/web/functions/api/auth/setup');
  const { onRequestPost: loginPost } =
    await import('../../../apps/web/functions/api/auth/login');

  const authDbPath = join(tmpdir(), `marshal-smoke-auth-${process.pid}.db`);
  delete process.env.AUTH_PASSWORD; // ensure a truly blank auth config
  try {
    const { db: authDb, env } = buildEnv({ dbPath: authDbPath });
    runMigrations(authDb, migrationsDir);

    const getRes1 = await setupGet({ request: new Request('http://localhost/api/auth/setup'), env } as any);
    assert.equal(getRes1.status, 200);
    assert.equal(((await getRes1.json()) as any).needs_setup, true);
    ok('auth setup: fresh DB reports needs_setup:true');

    const postBody = { email: 'owner@example.test', name: 'Owner', password: 'first-boot-pass' };
    const postRes1 = await setupPost({
      request: new Request('http://localhost/api/auth/setup', {
        method: 'POST', body: JSON.stringify(postBody), headers: { 'Content-Type': 'application/json' },
      }),
      env,
    } as any);
    assert.equal(postRes1.status, 200);
    const created = (await postRes1.json()) as any;
    assert.equal(created.success, true);
    assert.equal(created.user?.email, 'owner@example.test');
    const setCookie = postRes1.headers.get('Set-Cookie') || '';
    assert.ok(setCookie.includes('lp_session='));
    assert.ok(!setCookie.includes('Secure')); // plain-http request => no Secure flag
    ok('auth setup: POST creates admin account and returns session cookie');

    const postRes2 = await setupPost({
      request: new Request('http://localhost/api/auth/setup', {
        method: 'POST', body: JSON.stringify({ password: 'another-password' }), headers: { 'Content-Type': 'application/json' },
      }),
      env,
    } as any);
    assert.equal(postRes2.status, 403);
    ok('auth setup: second POST is rejected with 403');

    const loginRes = await loginPost({
      request: new Request('http://localhost/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email: 'owner@example.test', password: 'first-boot-pass' }), headers: { 'Content-Type': 'application/json' },
      }),
      env,
    } as any);
    assert.equal(loginRes.status, 200);
    assert.equal(((await loginRes.json()) as any).user?.email, 'owner@example.test');
    ok('auth setup: login with the new email + password succeeds');

    const getRes2 = await setupGet({ request: new Request('http://localhost/api/auth/setup'), env } as any);
    assert.equal(((await getRes2.json()) as any).needs_setup, false);
    ok('auth setup: needs_setup:false after account creation');

    console.log(`\n${n} selfhost assertions passed (incl. first-boot auth).`);
  } finally {
    for (const ext of ['', '-wal', '-shm']) {
      try { rmSync(authDbPath + ext); } catch { /* ignore */ }
    }
  }
}
