// Security smoke test: the self-host auth gate + the shared app's fail-closed
// superuser guard + secret redaction. Boots the real Hono app against a
// throwaway SQLite DB, exactly as server.ts composes it.
// Run: npx tsx packages/selfhost/src/security.smoke.test.ts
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

const dbPath = join(tmpdir(), `marshal-sec-smoke-${process.pid}.db`);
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

  // 1. Anonymous requests are rejected by the gate.
  assert.equal((await call('/api/projects')).status, 401);
  ok('auth gate: anonymous GET /api/projects → 401');
  assert.equal((await call('/api/api-tokens', {
    method: 'POST', body: JSON.stringify({ name: 'sneak' }), headers: { 'Content-Type': 'application/json' },
  })).status, 401);
  ok('auth gate: anonymous POST /api/api-tokens → 401');

  // 2. Defense in depth: even hitting the shared app DIRECTLY (as if the gate
  //    were misconfigured), an anonymous mint attempt fails closed with 403.
  const direct = await apiApp.fetch(new Request('http://localhost/api/api-tokens', {
    method: 'POST', body: JSON.stringify({ name: 'sneak' }), headers: { 'Content-Type': 'application/json' },
  }), env as any);
  assert.equal(direct.status, 403);
  ok('shared app: anonymous POST /api-tokens fails CLOSED (403) without the gate');

  // 3. Create the superuser via first-boot setup, then mint with the session.
  const setupRes = await call('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ email: 'sec@example.test', password: 'security-pass-1' }),
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(setupRes.status, 200);
  const cookie = (setupRes.headers.get('Set-Cookie') || '').split(';')[0];
  assert.ok(cookie.startsWith('lp_session='));
  ok('first-boot setup issues a session cookie');

  const mint = await call('/api/api-tokens', {
    method: 'POST',
    body: JSON.stringify({ name: 'fleet' }),
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
  });
  assert.equal(mint.status, 201);
  const minted = (await mint.json()) as any;
  assert.ok(typeof minted.token === 'string' && minted.token.length > 20);
  ok('superuser session can mint an API token (201)');

  // 4. The minted bearer token authenticates through the gate.
  const viaBearer = await call('/api/projects', { headers: { Authorization: `Bearer ${minted.token}` } });
  assert.equal(viaBearer.status, 200);
  ok('auth gate: minted bearer token grants API access');

  // 5. Secret settings are redacted on read.
  const putKey = await call('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ key: 'anthropic_api_key', value: 'sk-ant-secret-value' }),
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
  });
  assert.equal(putKey.status, 200);
  const settings = (await (await call('/api/settings', { headers: { Cookie: cookie } })).json()) as any[];
  const keyRow = settings.find(r => r.key === 'anthropic_api_key');
  assert.ok(keyRow, 'anthropic_api_key row exists');
  assert.equal(keyRow.value, '');
  assert.equal(keyRow.is_set, true);
  ok('GET /settings redacts secret values (value empty, is_set:true)');

  console.log(`\n${n} security assertions passed.`);
} finally {
  for (const ext of ['', '-wal', '-shm']) {
    try { rmSync(dbPath + ext); } catch { /* ignore */ }
  }
}
