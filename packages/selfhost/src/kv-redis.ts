// KV → Redis adapter (self-host, scale profile).
//
// Drop-in for SqliteKV / the Cloudflare KV binding, backed by Redis so the
// control plane can be shared across machines. Same get/put/delete/list surface
// and the same get-type semantics (text default, plus arrayBuffer/json/stream).
//
// The app stores base64/text strings in KV (attachments, inbox audio), so values
// are kept as Redis strings; arrayBuffer returns the bytes of the stored string,
// matching Cloudflare KV and SqliteKV behavior.
import { createClient } from 'redis';

type KVValue = string | ArrayBuffer | Uint8Array | { arrayBuffer(): Promise<ArrayBuffer> };
type KVGetType = 'text' | 'json' | 'arrayBuffer' | 'stream';

export class RedisKV {
  private readonly client: ReturnType<typeof createClient>;
  private readonly ready: Promise<unknown>;

  constructor(url = process.env.REDIS_URL || 'redis://localhost:6379', private readonly prefix = 'kv:') {
    this.client = createClient({ url });
    this.client.on('error', (e) => {
      const m = (e as Error).message;
      if (m) console.warn('[redis-kv] error:', m);
    });
    this.ready = this.client.connect();
  }

  private k(key: string) {
    return this.prefix + key;
  }

  async get(key: string, typeOrOpts?: KVGetType | { type?: KVGetType }): Promise<any> {
    await this.ready;
    const val = await this.client.get(this.k(key));
    if (val === null || val === undefined) return null;
    const str = typeof val === 'string' ? val : String(val);
    const type = typeof typeOrOpts === 'string' ? typeOrOpts : typeOrOpts?.type;
    const bytes = new Uint8Array(Buffer.from(str, 'utf8'));
    switch (type) {
      case 'arrayBuffer':
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      case 'json':
        return JSON.parse(str);
      case 'stream':
        return new Blob([bytes]).stream();
      default:
        return str;
    }
  }

  async put(key: string, value: KVValue, opts?: { expirationTtl?: number; expiration?: number }): Promise<void> {
    await this.ready;
    let str: string;
    if (typeof value === 'string') str = value;
    else if (value instanceof ArrayBuffer) str = Buffer.from(value).toString('utf8');
    else if (value instanceof Uint8Array) str = Buffer.from(value).toString('utf8');
    else if (value && typeof (value as any).arrayBuffer === 'function')
      str = Buffer.from(await (value as any).arrayBuffer()).toString('utf8');
    else str = String(value);

    const ttl = opts?.expirationTtl
      ? Number(opts.expirationTtl)
      : opts?.expiration
        ? Math.max(1, opts.expiration - Math.floor(Date.now() / 1000))
        : undefined;
    if (ttl) await this.client.set(this.k(key), str, { EX: ttl });
    else await this.client.set(this.k(key), str);
  }

  async delete(key: string): Promise<void> {
    await this.ready;
    await this.client.del(this.k(key));
  }

  async list(opts?: { prefix?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean }> {
    await this.ready;
    const match = `${this.prefix}${opts?.prefix ?? ''}*`;
    const keys: { name: string }[] = [];
    for await (const k of this.client.scanIterator({ MATCH: match })) {
      const name = (Array.isArray(k) ? k : [k]).flat() as string[];
      for (const full of name) keys.push({ name: String(full).slice(this.prefix.length) });
    }
    return { keys, list_complete: true };
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      /* best effort */
    }
  }
}
