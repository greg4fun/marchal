// Self-host control plane — the same Hono API the Cloudflare Pages Function
// serves, but running on Node with SQLite/KV/AI adapters instead of D1/KV/Workers AI.
//
// This is the heart of the "decouple from Cloudflare" work: the API code is
// unchanged; only the runtime and bindings differ. Run with:
//   npm run dev:selfhost      (from repo root)
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEnv, buildPostgresEnv } from './env';
import { runMigrations } from './migrate';
import { authGate } from './auth-gate';
import { probeCapabilities } from './capabilities';
import { seedDemoData } from './seed-demo';
// The Cloudflare Pages Function and the Node server share the exact same app.
import { app as apiApp } from '../../../apps/web/functions/api/[[route]]';
// Auth endpoints are separate Pages Functions on Cloudflare; mount them here too.
import { onRequestPost as authLogin } from '../../../apps/web/functions/api/auth/login';
import { onRequestGet as authCheck } from '../../../apps/web/functions/api/auth/check';
import { onRequestPost as authLogout } from '../../../apps/web/functions/api/auth/logout';
import { onRequestGet as authSetupGet, onRequestPost as authSetupPost } from '../../../apps/web/functions/api/auth/setup';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..', '..'); // repo root
const MIGRATIONS_DIR = join(ROOT, 'migrations');
const WEB_DIST = join(ROOT, 'apps', 'web', 'dist');

const PORT = Number(process.env.PORT || 8787);

const commonConfig = {
  dbPath: process.env.MARSHAL_DB || join(ROOT, 'marshal.db'),
  redisUrl: process.env.REDIS_URL || undefined,
  authSecret: process.env.AUTH_SECRET,
  authPasswordHash: process.env.AUTH_PASSWORD_HASH,
  transcribe: { openaiApiKey: process.env.OPENAI_API_KEY },
};

let env;
let mig: { applied: number; total: number };
if (process.env.POSTGRES_URL) {
  const pg = await buildPostgresEnv({ ...commonConfig, postgresUrl: process.env.POSTGRES_URL }, MIGRATIONS_DIR);
  env = pg.env;
  mig = await pg.migrate();
} else {
  const sqlite = buildEnv(commonConfig);
  env = sqlite.env;
  mig = runMigrations(sqlite.db, MIGRATIONS_DIR);
}
console.log(`[marshal] migrations: ${mig.applied} applied this boot (${mig.total} total)`);

// MARSHAL_DEMO=1 seeds sample projects/board data on an empty DB (used for
// screenshots and demo GIFs; the UI also offers this via the welcome checklist).
if (process.env.MARSHAL_DEMO === '1') {
  const r = await seedDemoData((env as any).DB);
  console.log(`[marshal] demo data: ${r.seeded ? 'seeded' : `skipped (${r.reason})`}`);
}

const root = new Hono();
// /api/* is handled by the shared app (it sets its own basePath('/api')).
// Auth endpoints (separate Pages Functions on Cloudflare) — mount before the
// catch-all API app so login/check/logout resolve on the self-host server.
root.post('/api/auth/login', (c) => authLogin({ request: c.req.raw, env } as any));
root.get('/api/auth/check', (c) => authCheck({ request: c.req.raw, env } as any));
root.post('/api/auth/logout', (c) => authLogout({ request: c.req.raw, env } as any));
root.get('/api/auth/setup', (c) => authSetupGet({ request: c.req.raw, env } as any));
root.post('/api/auth/setup', (c) => authSetupPost({ request: c.req.raw, env } as any));

// Reject unauthenticated API requests BEFORE they reach the shared app — the
// Node twin of the Cloudflare Pages _middleware. Without this the entire
// self-host API is anonymous-accessible.
root.use('*', authGate(env as any));

// Self-host-only system endpoints (authenticated via the gate above).
root.get('/api/system/capabilities', (c) => c.json(probeCapabilities()));
root.post('/api/system/seed-demo', async (c) => c.json(await seedDemoData((env as any).DB)));

root.route('/', apiApp);

// Serve the built SPA if present; otherwise run the Vite dev server separately
// and let it proxy /api to this port.
if (existsSync(WEB_DIST)) {
  const rel = relative(process.cwd(), WEB_DIST) || '.';
  root.use('/*', serveStatic({ root: rel }));
  root.get('*', serveStatic({ path: join(rel, 'index.html') }));
  console.log(`[marshal] serving SPA from ${WEB_DIST}`);
} else {
  console.log('[marshal] no built SPA found (apps/web/dist). API-only — run `npm run dev:web` for the UI.');
}

serve({ fetch: (request: Request) => root.fetch(request, env as any), port: PORT }, (info) => {
  console.log(`[marshal] self-host control plane → http://localhost:${info.port}`);
  console.log('[marshal] storage: ' + (process.env.POSTGRES_URL ? 'Postgres' : 'SQLite') + '  ·  cache: ' + (process.env.REDIS_URL ? 'Redis' : 'SQLite-KV') + '  ·  AI: ' + (process.env.OPENAI_API_KEY ? 'OpenAI Whisper' : 'transcription disabled'));
});
