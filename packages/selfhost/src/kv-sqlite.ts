// KV → SQLite adapter (self-host).
//
// Replaces the Cloudflare KV binding. The app uses KV only for binary/base64
// blobs (attachments, inbox audio, board attachments) via get/put/delete.
// Backed by a single `_kv` table in the same SQLite database so self-hosting
// needs no extra service. A Redis adapter can implement the same shape later.
import type { DatabaseSync } from 'node:sqlite';

type KVValue = string | ArrayBuffer | Uint8Array | { arrayBuffer(): Promise<ArrayBuffer> };
type KVGetType = 'text' | 'json' | 'arrayBuffer' | 'stream';

export class SqliteKV {
  constructor(private readonly db: DatabaseSync) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS _kv (
         key TEXT PRIMARY KEY,
         value BLOB,
         expiration INTEGER
       )`,
    );
  }

  private nowSec() {
    return Math.floor(Date.now() / 1000);
  }

  async get(key: string, typeOrOpts?: KVGetType | { type?: KVGetType }): Promise<any> {
    const row = this.db.prepare('SELECT value, expiration FROM _kv WHERE key = ?').get(key) as
      | { value: Uint8Array | string; expiration: number | null }
      | undefined;
    if (!row) return null;
    if (row.expiration && row.expiration < this.nowSec()) {
      await this.delete(key);
      return null;
    }
    const type = typeof typeOrOpts === 'string' ? typeOrOpts : typeOrOpts?.type;
    const bytes = row.value instanceof Uint8Array ? row.value : new Uint8Array(Buffer.from(String(row.value)));
    switch (type) {
      case 'arrayBuffer':
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      case 'json':
        return JSON.parse(Buffer.from(bytes).toString('utf8'));
      case 'stream':
        return new Blob([bytes]).stream();
      default:
        return Buffer.from(bytes).toString('utf8');
    }
  }

  async put(
    key: string,
    value: KVValue,
    opts?: { expirationTtl?: number; expiration?: number },
  ): Promise<void> {
    let bytes: Uint8Array;
    if (typeof value === 'string') bytes = new Uint8Array(Buffer.from(value, 'utf8'));
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else if (value instanceof Uint8Array) bytes = value;
    else if (value && typeof (value as any).arrayBuffer === 'function')
      bytes = new Uint8Array(await (value as any).arrayBuffer());
    else bytes = new Uint8Array(Buffer.from(String(value)));

    const expiration = opts?.expirationTtl
      ? this.nowSec() + Number(opts.expirationTtl)
      : opts?.expiration ?? null;

    this.db
      .prepare(
        `INSERT INTO _kv (key, value, expiration) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, expiration = excluded.expiration`,
      )
      .run(key, bytes, expiration);
  }

  async delete(key: string): Promise<void> {
    this.db.prepare('DELETE FROM _kv WHERE key = ?').run(key);
  }

  async list(opts?: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[]; list_complete: boolean }> {
    const rows = opts?.prefix
      ? (this.db.prepare('SELECT key FROM _kv WHERE key LIKE ?').all(`${opts.prefix}%`) as any[])
      : (this.db.prepare('SELECT key FROM _kv').all() as any[]);
    return { keys: rows.map((r) => ({ name: r.key })), list_complete: true };
  }
}
