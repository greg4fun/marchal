// Applies the SQLite migrations to Postgres via the DDL translation layer.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { translateDDL } from './sql-translate';

export async function runMigrationsPg(pool: Pool, migrationsDir: string): Promise<{ applied: number; total: number }> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMP DEFAULT now())`,
  );
  const existing = await pool.query('SELECT name FROM _migrations');
  const already = new Set(existing.rows.map((r: { name: string }) => r.name));

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.startsWith('seed'))
    .sort();

  let applied = 0;
  for (const file of files) {
    if (already.has(file)) continue;
    const sql = translateDDL(readFileSync(join(migrationsDir, file), 'utf8'));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql); // multi-statement (no params) — simple query protocol
      await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      applied++;
    } catch (e) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  }
  return { applied, total: files.length };
}
