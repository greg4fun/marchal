// Applies the existing D1 migrations to a local SQLite database.
//
// The migrations under /migrations are plain SQLite DDL (D1 is SQLite), so they
// run unchanged. Seed files (seed_*.sql) are skipped — they contain personal
// data and are not part of the schema. Applied migrations are tracked in
// `_migrations` so repeated boots are idempotent.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export function runMigrations(db: DatabaseSync, migrationsDir: string): { applied: number; total: number } {
  db.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (
       name TEXT PRIMARY KEY,
       applied_at TEXT DEFAULT (datetime('now'))
     )`,
  );
  const already = new Set((db.prepare('SELECT name FROM _migrations').all() as { name: string }[]).map((r) => r.name));

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.startsWith('seed'))
    .sort();

  let applied = 0;
  for (const file of files) {
    if (already.has(file)) continue;
    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file);
      db.exec('COMMIT');
      applied++;
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    }
  }
  return { applied, total: files.length };
}
