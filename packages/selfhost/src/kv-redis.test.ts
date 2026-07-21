// RedisKV round-trip test against a real Redis. Requires REDIS_URL; skips otherwise
// (so it doesn't break CI, which has no Redis). Run:
//   docker run -d -p 6399:6379 redis:7-alpine
//   REDIS_URL=redis://localhost:6399 npx tsx packages/selfhost/src/kv-redis.test.ts
import assert from 'node:assert/strict';
import { RedisKV } from './kv-redis';

if (!process.env.REDIS_URL) {
  console.log('  ⃠ skipped (set REDIS_URL to run RedisKV test)');
  process.exit(0);
}

let n = 0;
const ok = (s: string) => { n++; console.log(`  ✓ ${s}`); };

const kv = new RedisKV(process.env.REDIS_URL, `kvtest:${process.pid}:`);
try {
  // text round-trip
  await kv.put('attachment:1', 'aGVsbG8=');
  assert.equal(await kv.get('attachment:1'), 'aGVsbG8=');
  ok('put / get text');

  // arrayBuffer view returns the stored bytes (matches CF KV / SqliteKV)
  const ab = await kv.get('attachment:1', 'arrayBuffer');
  assert.equal(new Uint8Array(ab as ArrayBuffer).length, 8);
  ok('get arrayBuffer returns stored bytes');

  // json
  await kv.put('cfg', JSON.stringify({ a: 1 }));
  assert.deepEqual(await kv.get('cfg', 'json'), { a: 1 });
  ok('get json parses');

  // list with prefix
  await kv.put('inbox:a', '1');
  await kv.put('inbox:b', '2');
  const { keys } = await kv.list({ prefix: 'inbox:' });
  assert.ok(keys.some((k) => k.name === 'inbox:a') && keys.some((k) => k.name === 'inbox:b'));
  ok('list returns prefixed keys');

  // ttl expiry (1s)
  await kv.put('ephemeral', 'x', { expirationTtl: 1 });
  assert.equal(await kv.get('ephemeral'), 'x');
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(await kv.get('ephemeral'), null);
  ok('expirationTtl expires the key');

  // delete
  await kv.delete('attachment:1');
  assert.equal(await kv.get('attachment:1'), null);
  ok('delete removes the key');

  // cleanup test keys
  for (const k of (await kv.list()).keys) await kv.delete(k.name);
  console.log(`\n${n} RedisKV assertions passed.`);
} finally {
  await kv.close();
}
