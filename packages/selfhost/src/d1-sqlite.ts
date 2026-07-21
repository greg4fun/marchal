// D1 → SQLite adapter (self-host).
//
// Mirrors the subset of the Cloudflare D1 API the app actually uses
// (prepare → bind → first/all/run), backed by Node's built-in `node:sqlite`.
// D1 *is* SQLite, so the dialect matches and the ~620 existing query call
// sites need zero changes — they keep calling `env.DB.prepare(sql).bind(...).first()`.
//
// Surface intentionally minimal: the codebase uses no RETURNING, no batch(),
// no `.meta`, and no `.raw()`. Those are still implemented defensively.
import type { DatabaseSync, StatementSync } from 'node:sqlite';

type Primitive = string | number | bigint | null | Uint8Array;

/** Coerce JS bind values to what node:sqlite accepts, matching D1 leniency. */
function sanitize(params: unknown[]): Primitive[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p instanceof ArrayBuffer) return new Uint8Array(p);
    // numbers, strings, bigint, Uint8Array pass through; objects (already
    // JSON.stringify'd by callers) would throw here just like D1.
    return p as Primitive;
  });
}

class SqliteStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly cache: Map<string, StatementSync>,
    private readonly sql: string,
    private readonly params: Primitive[] = [],
  ) {}

  bind(...params: unknown[]): SqliteStatement {
    return new SqliteStatement(this.db, this.cache, this.sql, sanitize(params));
  }

  private prep(): StatementSync {
    let s = this.cache.get(this.sql);
    if (!s) {
      s = this.db.prepare(this.sql);
      this.cache.set(this.sql, s);
    }
    return s;
  }

  async first<T = any>(colName?: string): Promise<T | null> {
    const row = this.prep().get(...this.params) as any;
    if (row === undefined || row === null) return null;
    if (colName !== undefined) return (row[colName] ?? null) as T;
    return row as T;
  }

  async all<T = any>(): Promise<{ results: T[]; success: true; meta: Record<string, number> }> {
    const results = this.prep().all(...this.params) as T[];
    return { results, success: true, meta: { rows_read: results.length, rows_written: 0, duration: 0, changes: 0 } };
  }

  async run(): Promise<{ success: true; meta: Record<string, number> }> {
    const info = this.prep().run(...this.params);
    const changes = Number(info.changes);
    return {
      success: true,
      meta: { changes, last_row_id: Number(info.lastInsertRowid), rows_written: changes, rows_read: 0, duration: 0 },
    };
  }

  /** Emulated: node:sqlite has no `.raw()`; return value arrays per row. */
  async raw<T = any>(): Promise<T[]> {
    const rows = this.prep().all(...this.params) as any[];
    return rows.map((r) => Object.values(r)) as T[];
  }
}

/** Drop-in replacement for a Cloudflare `D1Database` binding. */
export class SqliteD1 {
  private readonly cache = new Map<string, StatementSync>();
  constructor(public readonly db: DatabaseSync) {}

  prepare(sql: string): SqliteStatement {
    return new SqliteStatement(this.db, this.cache, sql);
  }

  async batch(statements: SqliteStatement[]): Promise<any[]> {
    const out: any[] = [];
    this.db.exec('BEGIN');
    try {
      for (const s of statements) out.push(await s.run());
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return out;
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.db.exec(sql);
    return { count: 0, duration: 0 };
  }

  dump(): never {
    throw new Error('D1 dump() is not supported by the self-host SQLite adapter');
  }
}
