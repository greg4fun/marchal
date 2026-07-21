#!/usr/bin/env npx tsx
/**
 * Pass-through regression test for invariant #2 — the load-bearing guarantee of the
 * whole feature: when a project is NOT isolated, isolation.ts is a pure pass-through, so
 * the launched command for a non-isolated project is byte-for-byte identical to `main`.
 *
 * Run: npx tsx scripts/lib/isolation.test.ts
 */
import assert from 'node:assert/strict';
import {
  boxExec, wrapTmux, boxExecShell, wrapTmuxShell, boxName,
  payloadHostDir, payloadContainerPath, toContainerPath,
} from './isolation.ts';

let failures = 0;
function test(name: string, fn: () => void) {
  try { fn(); console.log(`  ok  ${name}`); }
  catch (e: any) { failures++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

// ── invariant #2: argv pass-through when NOT isolated ───────────────────────
const argvs: string[][] = [
  ['~/.local/bin/claude', '--dangerously-skip-permissions', '--model', 'opus'],
  ['/opt/homebrew/bin/codex', '--full-auto'],
  ['tmux', 'send-keys', '-t', 'lp-agent-foo', 'Enter'],
  ['tmux', 'capture-pane', '-t', 'lp-foo', '-p', '-S', '-200'],
];
for (const argv of argvs) {
  test(`boxExec returns the SAME array reference when !isolated: ${argv[0]}`, () => {
    assert.equal(boxExec('foo', argv, false), argv); // identity, not just deep-equal
  });
  test(`wrapTmux !isolated wraps in ['tmux',...] but stays pass-through shape`, () => {
    // wrapTmux builds ['tmux', ...args]; when !isolated boxExec returns that array unchanged
    assert.deepEqual(wrapTmux('foo', argv.slice(1), false), ['tmux', ...argv.slice(1)]);
  });
}

// ── invariant #2: shell-string pass-through when NOT isolated ────────────────
const cmds = [
  'tmux send-keys -t lp-agent-foo "claude" Enter',
  'tmux load-buffer /tmp/lp-agent-prompt-abc123.md',
  'tmux paste-buffer -t lp-foo',
  'tmux capture-pane -t lp-foo -p -S -500',
];
for (const cmd of cmds) {
  test(`boxExecShell returns the EXACT string when !isolated: ${cmd.slice(0, 32)}…`, () => {
    assert.equal(boxExecShell('foo', cmd, false), cmd);
  });
  test(`wrapTmuxShell returns the EXACT string when !isolated: ${cmd.slice(0, 32)}…`, () => {
    assert.equal(wrapTmuxShell('foo', cmd, false), cmd);
  });
}

test('payloadHostDir is /tmp when !isolated (unchanged from main)', () => {
  assert.equal(payloadHostDir('foo', false), '/tmp');
});
test('payloadContainerPath equals host /tmp path when !isolated', () => {
  assert.equal(payloadContainerPath('foo', 'lp-agent-prompt-abc.md', false), '/tmp/lp-agent-prompt-abc.md');
});

// ── isolated wrapping shape (sanity, not exhaustive) ────────────────────────
test('boxExec wraps with docker exec -i and -w /workspace when isolated', () => {
  assert.deepEqual(
    boxExec('foo', ['tmux', 'ls'], true),
    ['docker', 'exec', '-i', '-w', '/workspace', 'lp-box-foo', 'tmux', 'ls'],
  );
});
test('boxExec uses -it when tty requested', () => {
  assert.deepEqual(
    boxExec('foo', ['bash'], true, { tty: true }),
    ['docker', 'exec', '-it', '-w', '/workspace', 'lp-box-foo', 'bash'],
  );
});
test('wrapTmuxShell prefixes docker exec when isolated', () => {
  assert.equal(
    wrapTmuxShell('foo', 'tmux capture-pane -t lp-agent-foo -p', true),
    'docker exec -i -w /workspace lp-box-foo tmux capture-pane -t lp-agent-foo -p',
  );
});
test('payloadHostDir is the per-box scratch dir when isolated', () => {
  assert.match(payloadHostDir('foo', true), /lp-box-foo$/);
});
test('payloadContainerPath is /tmp/<file> inside the box when isolated', () => {
  assert.equal(payloadContainerPath('foo', 'lp-action-plan-x.json', true), '/tmp/lp-action-plan-x.json');
});
test('boxName', () => assert.equal(boxName('foo'), 'lp-box-foo'));
test('toContainerPath maps a path under the project root to /workspace', () => {
  assert.equal(toContainerPath('/Users/dev/projects/foo', '/Users/dev/projects/foo/src/app.ts'), '/workspace/src/app.ts');
});
test('toContainerPath leaves a path outside the project root unchanged', () => {
  assert.equal(toContainerPath('/Users/dev/projects/foo', '/etc/passwd'), '/etc/passwd');
});

if (failures) { console.error(`\n${failures} test(s) failed`); process.exit(1); }
console.log('\nall isolation pass-through tests passed');
