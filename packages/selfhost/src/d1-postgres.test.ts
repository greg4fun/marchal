// PostgresD1 adapter test against a real Postgres. Requires POSTGRES_URL; skips
// otherwise. The key milestone: all 50 SQLite migrations apply to Postgres via
// the translation layer, then D1-style CRUD works on the real schema. Run:
//   docker run -d -p 5499:5432 -e POSTGRES_PASSWORD=pw postgres:17-alpine
//   POSTGRES_URL=postgres://postgres:pw@localhost:5499/postgres \
//     npx tsx packages/selfhost/src/d1-postgres.test.ts
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { PostgresD1 } from './d1-postgres';
import { runMigrationsPg } from './migrate-postgres';

if (!process.env.POSTGRES_URL) {
  console.log('  ⃠ skipped (set POSTGRES_URL to run PostgresD1 test)');
  process.exit(0);
}

const migrationsDir = fileURLToPath(new URL('../../../migrations', import.meta.url));
let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

const pool = new Pool({ connectionString: process.env.POSTGRES_URL });
try {
  const mig = await runMigrationsPg(pool, migrationsDir);
  assert.ok(mig.total > 0 && mig.applied === mig.total);
  ok(`all ${mig.total} migrations applied to Postgres via translation`);

  const db = new PostgresD1(pool);
  const id = `prj_pg_${process.pid}`;

  await db.prepare('INSERT INTO projects (id, name, slug, status) VALUES (?, ?, ?, ?)')
    .bind(id, 'PG Smoke', `pg-${process.pid}`, 'building').run();
  const row = (await db.prepare('SELECT name, status FROM projects WHERE id = ?').bind(id).first()) as
    | { name: string; status: string } | null;
  assert.equal(row?.name, 'PG Smoke');
  assert.equal(row?.status, 'building');
  ok('D1 INSERT (run) + SELECT (first) — ? params translated to $N');

  const count = await db.prepare('SELECT COUNT(*) AS n FROM projects').first<string>('n');
  assert.ok(Number(count) >= 1);
  ok('first(column) scalar read');

  const all = await db.prepare('SELECT id FROM projects WHERE id = ?').bind(id).all();
  assert.equal(all.results.length, 1);
  ok('all() returns results');

  // datetime('now') translation
  await db.prepare('UPDATE projects SET updated_at = datetime(\'now\') WHERE id = ?').bind(id).run();
  ok("datetime('now') translated to now()");

  // ON CONFLICT upsert (portable) + INSERT OR IGNORE translation path
  await db.prepare('INSERT OR IGNORE INTO projects (id, name, slug, status) VALUES (?, ?, ?, ?)')
    .bind(id, 'dup', `pg-${process.pid}`, 'idea').run();
  const still = await db.prepare('SELECT name FROM projects WHERE id = ?').bind(id).first<string>('name');
  assert.equal(still, 'PG Smoke');
  ok('INSERT OR IGNORE → ON CONFLICT DO NOTHING (row unchanged)');

  await db.prepare('DELETE FROM projects WHERE id = ?').bind(id).run();
  console.log(`\n${n} PostgresD1 assertions passed.`);
} finally {
  await pool.end();
}
