// Orchestration test for the council using the deterministic MockProvider.
// Run: npx tsx packages/council/src/council.test.ts
import assert from 'node:assert/strict';
import { runCouncil, DEFAULT_BOARD } from './council';
import { MockProvider } from './providers';

let n = 0;
const ok = (name: string) => { n++; console.log(`  ✓ ${name}`); };

const result = await runCouncil('Should I open-source my side project?', { provider: new MockProvider() });

assert.equal(result.advisors.length, DEFAULT_BOARD.length);
ok(`every board member (${DEFAULT_BOARD.length}) responded`);

assert.ok(result.advisors.every((a) => a.text.length > 0));
ok('all advisor responses are non-empty');

// Each advisor answered from its own seat (role name appears in its output).
assert.ok(result.advisors.every((a) => a.text.includes(a.persona.role)));
ok('advisors respond in-persona');

assert.ok(result.chairman.length > 0);
ok('chairman produced a synthesis');

// onAdvisor callback fires once per advisor.
let fired = 0;
await runCouncil('Test?', { provider: new MockProvider(), onAdvisor: () => { fired++; } });
assert.equal(fired, DEFAULT_BOARD.length);
ok('onAdvisor streaming callback fires once per advisor');

console.log(`\n${n} council assertions passed.`);
