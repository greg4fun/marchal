/**
 * Shared launch helpers for the fleet executors.
 *
 * NOTE on the "single launch primitive" (invariant #4): the load-bearing shared choke
 * point is scripts/lib/isolation.ts — every tmux/CLI/stdin step in BOTH executors
 * (agent.ts dispatch and terminal-server.ts heartbeat/interactive) is routed through it,
 * so wrapping it once sandboxes them all. We deliberately do NOT unify the provider
 * command STRINGS: agent.ts and terminal-server.ts use different binaries today
 * (`~/.local/bin/claude` + `/opt/homebrew/bin/codex` vs `"$HOME/.local/bin/claude"` +
 * bare `codex`), and force-unifying them would change terminal-server's launched command
 * — a regression. Each daemon keeps its own resolver; this module hosts the agent-side
 * one so agent.ts dispatch stays readable and unit-testable.
 */

import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { execSync } from 'child_process';

/** Per-project box context threaded through the agent's tmux helpers. */
export interface Box {
  slug: string;
  isolated: boolean;
  // Optional subfolder of /workspace to run in (projects.isolation_workdir). When
  // unset, sessions start at /workspace. Resolved via boxWorkdir() at the call site.
  workdir?: string | null;
}

/**
 * Locate the Google Antigravity CLI (`agy`, gemini-cli's successor) on this
 * machine. Checks the standard install location (~/.local/bin/agy) first,
 * then PATH. Returns the resolved binary path, or null when agy is not
 * installed — callers fall back to classic gemini-cli for the 'gemini' seat.
 */
export function detectAgyBin(): string | null {
  const local = path.join(os.homedir(), '.local', 'bin', 'agy');
  if (fs.existsSync(local)) return local;
  try {
    const found = execSync('command -v agy', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return found || null;
  } catch {
    return null;
  }
}

// Probed once at module load; the fleet doesn't install/uninstall CLIs mid-run.
const AGY_BIN: string | null = detectAgyBin();

/**
 * Resolve the agent.ts provider launch command — byte-for-byte the logic that lived
 * inline in executeQueueEntry (agent.ts) so the non-isolated launched command is
 * unchanged, EXCEPT the 'gemini' seat: agy (Antigravity CLI) is preferred when
 * installed, with classic gemini-cli as the fallback.
 */
export function resolveAgentLaunchCommand(opts: {
  resolvedProvider: string;
  skipPerms: boolean;
  agentModel?: string | null;
  boardCliCommand?: string | null;
  boardModel?: string | null;
}): string {
  const { resolvedProvider, skipPerms, agentModel, boardCliCommand, boardModel } = opts;
  if (resolvedProvider === 'codex') {
    const autoFlag = skipPerms ? ' --full-auto' : '';
    const bin = process.env.MARSHAL_CODEX_BIN || '/opt/homebrew/bin/codex';
    return boardCliCommand || `${bin}${autoFlag}`;
  } else if (resolvedProvider === 'gemini') {
    const agy = process.env.MARSHAL_GEMINI_BIN || AGY_BIN;
    if (agy) {
      // 'gemini' provider launches Google Antigravity CLI (`agy`), the successor
      // to gemini-cli. Auth/config in ~/.gemini. Auto-approve is
      // --dangerously-skip-permissions (Claude-style). agy has NO
      // --yolo/--skip-trust (verified agy v1.0.14); trust is via
      // ~/.gemini/trustedFolders.json, not a flag/env.
      const autoFlag = skipPerms ? ' --dangerously-skip-permissions' : '';
      return boardCliCommand || `${agy}${autoFlag}`;
    }
    // Fallback: classic gemini-cli when agy is not installed on this machine.
    // GEMINI_CLI_TRUST_WORKSPACE=true is belt-and-braces with --skip-trust:
    // recent gemini-cli builds (>=0.4) ignore --skip-trust headless and only
    // honour the env var.
    const trustEnv = skipPerms ? 'GEMINI_CLI_TRUST_WORKSPACE=true ' : '';
    const autoFlag = skipPerms ? ' --yolo --skip-trust' : '';
    return boardCliCommand || `${trustEnv}/opt/homebrew/bin/gemini${autoFlag}`;
  } else {
    // Default: Claude Code
    const skipPermsFlag = skipPerms ? ' --dangerously-skip-permissions' : '';
    const modelFlag = agentModel || boardModel ? ` --model ${agentModel || boardModel}` : '';
    const bin = process.env.MARSHAL_CLAUDE_BIN || '~/.local/bin/claude';
    return boardCliCommand || `${bin}${skipPermsFlag}${modelFlag}`;
  }
}
