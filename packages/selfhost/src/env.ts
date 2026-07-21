// Builds the Hono `Bindings` (env) for self-host mode.
//
// On Cloudflare, `env` is provided by the platform (D1/KV/AI bindings + secrets).
// Self-hosted, we construct an equivalent object from a local SQLite file and
// pluggable providers, then hand it to the same Hono app via `app.fetch(req, env)`.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { SqliteD1 } from './d1-sqlite';
import { SqliteKV } from './kv-sqlite';
import { RedisKV } from './kv-redis';
import { PostgresD1 } from './d1-postgres';
import { runMigrationsPg } from './migrate-postgres';
import { makeAI, type TranscribeConfig } from './ai-transcribe';

export interface SelfHostConfig {
  dbPath?: string;
  /** When set, the main store is Postgres instead of SQLite (scale profile). */
  postgresUrl?: string;
  /** When set, KV is backed by Redis instead of the embedded SQLite-KV. */
  redisUrl?: string;
  authSecret?: string;
  authPasswordHash?: string;
  transcribe?: TranscribeConfig;
}

export interface SelfHostEnv {
  DB: SqliteD1 | PostgresD1;
  KV: SqliteKV | RedisKV;
  AI: ReturnType<typeof makeAI>;
  AUTH_SECRET: string;
  AUTH_PASSWORD_HASH: string;
}

/**
 * AUTH_PASSWORD (plaintext, self-host convenience) is hashed to the legacy
 * SHA-256 form at boot when no explicit AUTH_PASSWORD_HASH is configured.
 * With neither set, the web UI offers first-boot "create your admin account".
 */
function resolveAuthPasswordHash(config: SelfHostConfig): string {
  if (config.authPasswordHash) return config.authPasswordHash;
  if (process.env.AUTH_PASSWORD) {
    return createHash('sha256').update(process.env.AUTH_PASSWORD).digest('hex');
  }
  return '';
}

export function buildEnv(config: SelfHostConfig = {}): { db: DatabaseSync; env: SelfHostEnv } {
  const db = new DatabaseSync(config.dbPath || './marshal.db');
  // WAL for concurrent reads; FKs OFF to match D1's default behavior.
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = OFF;');

  const env: SelfHostEnv = {
    DB: new SqliteD1(db),
    KV: config.redisUrl ? new RedisKV(config.redisUrl) : new SqliteKV(db),
    AI: makeAI(config.transcribe),
    AUTH_SECRET: config.authSecret || 'dev-secret-change-me',
    AUTH_PASSWORD_HASH: resolveAuthPasswordHash(config),
  };
  return { db, env };
}

/**
 * Scale-profile env: Postgres for the main store (+ Redis or a small local
 * SQLite-KV for blobs). Async because the pg pool connects. The KV still uses a
 * tiny local SQLite file when Redis isn't configured.
 */
export async function buildPostgresEnv(
  config: SelfHostConfig & { postgresUrl: string },
  migrationsDir: string,
): Promise<{ env: SelfHostEnv; migrate: () => Promise<{ applied: number; total: number }>; close: () => Promise<void> }> {
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: config.postgresUrl });
  const kvDb = config.redisUrl ? null : new DatabaseSync(config.dbPath || './marshal-kv.db');
  if (kvDb) kvDb.exec('PRAGMA journal_mode = WAL;');

  const env: SelfHostEnv = {
    DB: new PostgresD1(pool),
    KV: config.redisUrl ? new RedisKV(config.redisUrl) : new SqliteKV(kvDb!),
    AI: makeAI(config.transcribe),
    AUTH_SECRET: config.authSecret || 'dev-secret-change-me',
    AUTH_PASSWORD_HASH: resolveAuthPasswordHash(config),
  };
  return {
    env,
    migrate: () => runMigrationsPg(pool, migrationsDir),
    close: () => pool.end(),
  };
}
