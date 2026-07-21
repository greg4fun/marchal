// D1 → Postgres adapter (self-host, scale profile).
//
// Same D1 surface as SqliteD1 (prepare → bind → first/all/run), backed by `pg`,
// with SQLite→Postgres SQL translation applied per query. For multi-machine
// deployments where a shared SQLite file isn't an option.
//
// Caveat: Postgres is strictly typed where SQLite has loose affinity. Bind values
// are coerced for the common cases (bool→0/1, undefined→null); the full ~620-query
// surface should be exercised against Postgres before relying on it in production.
import type { Pool } from 'pg';
import { translateQuery, translateDDL } from './sql-translate';

type Primitive = string | number | bigint | null | Buffer;

function sanitize(params: unknown[]): Primitive[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p instanceof ArrayBuffer) return Buffer.from(p);
    if (p instanceof Uint8Array) return Buffer.from(p);
    return p as Primitive;
  });
}

class PgStatement {
  constructor(
    private readonly pool: Pool,
    private readonly sql: string,
    private readonly params: Primitive[] = [],
  ) {}

  bind(...params: unknown[]): PgStatement {
    return new PgStatement(this.pool, this.sql, sanitize(params));
  }

  async first<T = any>(colName?: string): Promise<T | null> {
    const r = await this.pool.query(translateQuery(this.sql), this.params);
    const row = r.rows[0];
    if (!row) return null;
    return colName !== undefined ? ((row[colName] ?? null) as T) : (row as T);
  }

  async all<T = any>(): Promise<{ results: T[]; success: true; meta: Record<string, number> }> {
    const r = await this.pool.query(translateQuery(this.sql), this.params);
    return { results: r.rows as T[], success: true, meta: { rows_read: r.rowCount ?? r.rows.length } };
  }

  async run(): Promise<{ success: true; meta: Record<string, number> }> {
    const r = await this.pool.query(translateQuery(this.sql), this.params);
    return { success: true, meta: { changes: r.rowCount ?? 0, rows_written: r.rowCount ?? 0 } };
  }

  async raw<T = any>(): Promise<T[]> {
    const r = await this.pool.query({ text: translateQuery(this.sql), values: this.params, rowMode: 'array' });
    return r.rows as T[];
  }
}

/** Drop-in replacement for a Cloudflare `D1Database` binding, over Postgres. */
export class PostgresD1 {
  constructor(public readonly pool: Pool) {}

  prepare(sql: string): PgStatement {
    return new PgStatement(this.pool, sql);
  }

  async batch(statements: PgStatement[]): Promise<any[]> {
    const client = await this.pool.connect();
    const out: any[] = [];
    try {
      await client.query('BEGIN');
      for (const s of statements) out.push(await s.run());
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    await this.pool.query(translateDDL(sql));
    return { count: 0, duration: 0 };
  }

  dump(): never {
    throw new Error('D1 dump() is not supported by the Postgres adapter');
  }
}
