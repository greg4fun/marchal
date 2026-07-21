/**
 * Tests for the fleet security policy. Run: npx tsx scripts/lib/security.test.ts
 * Pure assertions, no test framework needed — exits non-zero on first failure.
 */
import assert from 'node:assert/strict';
import {
  buildAgentCommand,
  stripDangerousFlags,
  assertWithin,
  isWithin,
  dangerousAllowed,
  wrapInContainer,
  applyIsolation,
  resolveRunIsolation,
  type SecurityPolicy,
} from './security';

const SAFE: SecurityPolicy = { isolation: 'worktree', allowDangerous: false, claudeBin: 'claude', codexBin: 'codex', geminiBin: 'gemini' };
const CONTAINER: SecurityPolicy = { ...SAFE, isolation: 'container' };
const OVERRIDE: SecurityPolicy = { ...SAFE, allowDangerous: true };

let n = 0;
const ok = (name: string) => { n++; console.log(`  ✓ ${name}`); };

// ── default (worktree, no override): NO dangerous flags ──
{
  const claude = buildAgentCommand({ provider: 'claude', requestSkipPermissions: true }, SAFE);
  assert.equal(claude.command, 'claude');
  assert.equal(claude.dangerousApplied, false);
  assert.ok(claude.warnings.some(w => w.includes('withheld')));
  ok('claude: skip-permissions withheld by default even when project requests it');

  const codex = buildAgentCommand({ provider: 'codex' }, SAFE);
  assert.equal(codex.command, 'codex exec');
  assert.equal(codex.dangerousApplied, false);
  ok('codex: defaults to `exec`, not --full-auto');

  const gemini = buildAgentCommand({ provider: 'gemini' }, SAFE);
  assert.equal(gemini.command, 'gemini');
  assert.ok(!gemini.command.includes('--yolo'));
  ok('gemini: defaults without --yolo');
}

// ── container sandbox: dangerous flags permitted ──
{
  assert.equal(dangerousAllowed(CONTAINER), true);
  const claude = buildAgentCommand({ provider: 'claude', requestSkipPermissions: true }, CONTAINER);
  assert.equal(claude.command, 'claude --dangerously-skip-permissions');
  assert.equal(claude.dangerousApplied, true);
  ok('claude: skip-permissions allowed inside container sandbox');

  const codex = buildAgentCommand({ provider: 'codex' }, CONTAINER);
  assert.equal(codex.command, 'codex --full-auto');
  ok('codex: --full-auto allowed inside container sandbox');
}

// ── explicit operator override ──
{
  const gemini = buildAgentCommand({ provider: 'gemini' }, OVERRIDE);
  assert.equal(gemini.command, 'gemini --yolo');
  ok('gemini: --yolo allowed with MARSHAL_ALLOW_DANGEROUS override');
}

// ── claude without skip request: clean, with model ──
{
  const c = buildAgentCommand({ provider: 'claude', requestSkipPermissions: false, model: 'claude-opus-4-8' }, SAFE);
  assert.equal(c.command, 'claude --model claude-opus-4-8');
  assert.equal(c.dangerousApplied, false);
  ok('claude: model flag passes through, no dangerous flag');
}

// ── custom cli_command sanitized unless permitted ──
{
  const s = buildAgentCommand({ provider: 'x', cliCommand: 'mycli --full-auto --dangerously-skip-permissions run' }, SAFE);
  assert.ok(!s.command.includes('--full-auto'));
  assert.ok(!s.command.includes('--dangerously-skip-permissions'));
  assert.equal(s.command, 'mycli run');
  ok('custom command: dangerous flags stripped by default');

  const p = buildAgentCommand({ provider: 'x', cliCommand: 'mycli --yolo run' }, CONTAINER);
  assert.equal(p.command, 'mycli --yolo run');
  ok('custom command: dangerous flags kept inside container');
}

// ── stripDangerousFlags ──
{
  const r = stripDangerousFlags('claude --dangerously-skip-permissions --model x');
  assert.equal(r.sanitized, 'claude --model x');
  assert.deepEqual(r.stripped, ['--dangerously-skip-permissions']);
  ok('stripDangerousFlags removes only dangerous flags');
}

// ── path containment ──
{
  assert.equal(isWithin('/home/u/proj', '/home/u/proj/src/a.ts'), true);
  assert.equal(isWithin('/home/u/proj', '/home/u/proj'), true);
  assert.equal(isWithin('/home/u/proj', '/home/u/other'), false);
  assert.equal(isWithin('/home/u/proj', '/home/u/proj/../secret'), false);
  assert.throws(() => assertWithin('/home/u/proj', '/etc/passwd'));
  ok('assertWithin/isWithin block path escapes (rm -rf ~ class)');
}

// ── container isolation ──
{
  const wrapped = wrapInContainer('claude --dangerously-skip-permissions', { workdir: '/home/u/proj' });
  assert.ok(wrapped.startsWith('docker run --rm --network none '));
  assert.ok(wrapped.includes('/home/u/proj'));
  assert.ok(wrapped.includes(':/workspace'));
  assert.ok(wrapped.includes('-w /workspace'));
  ok('wrapInContainer: no-network, project mounted at /workspace');

  const withNet = wrapInContainer('npm install', { workdir: '/home/u/proj', network: true });
  assert.ok(!withNet.includes('--network none'));
  ok('wrapInContainer: network opt-in drops --network none');

  // applyIsolation only wraps when isolation === 'container'
  assert.equal(applyIsolation('claude', '/home/u/proj', SAFE), 'claude');
  assert.ok(applyIsolation('claude', '/home/u/proj', CONTAINER).startsWith('docker run'));
  ok('applyIsolation: passthrough for worktree, wraps for container');
}

// ── per-project isolated box authorizes auto-approve (isolatedRun gate) ──
{
  // SAFE policy (worktree, no override): normally withholds...
  assert.equal(dangerousAllowed(SAFE), false);
  // ...but an isolated run (project.isolated=1) authorizes it — the box IS the sandbox.
  assert.equal(dangerousAllowed(SAFE, true), true);
  ok('dangerousAllowed: isolatedRun authorizes auto-approve under the safe policy');

  const gated = buildAgentCommand({ provider: 'claude', requestSkipPermissions: true }, SAFE, false);
  assert.equal(gated.dangerousApplied, false);
  const boxed = buildAgentCommand({ provider: 'claude', requestSkipPermissions: true }, SAFE, true);
  assert.equal(boxed.command, 'claude --dangerously-skip-permissions');
  assert.equal(boxed.dangerousApplied, true);
  ok('buildAgentCommand: skip-permissions withheld on host, applied for an isolated run');

  const codexBoxed = buildAgentCommand({ provider: 'codex' }, SAFE, true);
  assert.equal(codexBoxed.command, 'codex --full-auto');
  ok('buildAgentCommand: codex --full-auto applied for an isolated run');
}

// ── resolveRunIsolation ──
{
  assert.deepEqual(resolveRunIsolation({ isolated: 0 }, SAFE), { isolated: false, mode: 'userspace' });
  assert.deepEqual(resolveRunIsolation({ isolated: 1, isolation_mode: 'frozen' }, SAFE), { isolated: true, mode: 'frozen' });
  // machine-wide floor: MARSHAL_SANDBOX=container forces isolation even when project.isolated=0
  assert.equal(resolveRunIsolation({ isolated: 0 }, CONTAINER).isolated, true);
  // invalid mode falls back to userspace
  assert.equal(resolveRunIsolation({ isolated: 1, isolation_mode: 'bogus' }, SAFE).mode, 'userspace');
  ok('resolveRunIsolation: per-project column authoritative; container policy is a floor; mode validated');
}

console.log(`\n${n} security assertions passed.`);
