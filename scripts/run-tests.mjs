#!/usr/bin/env node
// Runs every test suite in the repo and aggregates the result. `npm test`.
import { spawnSync } from 'node:child_process';

const SUITES = [
  'scripts/lib/security.test.ts',
  'scripts/lib/isolation.test.ts',
  'scripts/lib/board-output.test.ts',
  'scripts/lib/terminal-auth.test.ts',
  'packages/selfhost/src/smoke.test.ts',
  'packages/selfhost/src/security.smoke.test.ts',
  'packages/selfhost/src/relay.smoke.test.ts',
  'packages/selfhost/src/kv-redis.test.ts', // skips unless REDIS_URL is set
  'packages/selfhost/src/d1-postgres.test.ts', // skips unless POSTGRES_URL is set
  'packages/shared/deckle.test.ts',
  'packages/council/src/council.test.ts',
  'packages/mcp/src/server.test.ts',
];

let failed = 0;
for (const suite of SUITES) {
  console.log(`\n\x1b[1m▶ ${suite}\x1b[0m`);
  const r = spawnSync('npx', ['tsx', suite], {
    stdio: 'inherit',
    env: { ...process.env, NODE_NO_WARNINGS: '1', MARSHAL_COUNCIL_PROVIDER: 'mock' },
  });
  if (r.status !== 0) {
    failed++;
    console.error(`\x1b[31m✗ ${suite} FAILED\x1b[0m`);
  }
}

console.log(
  failed
    ? `\n\x1b[31m${failed} suite(s) failed.\x1b[0m`
    : `\n\x1b[32m✓ all ${SUITES.length} suites passed.\x1b[0m`,
);
process.exit(failed ? 1 : 0);
