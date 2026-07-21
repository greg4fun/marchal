/**
 * marshal — fleet execution security policy.
 *
 * The fleet agent autonomously runs AI coding CLIs against real checkouts. Out
 * of the box this MUST be safe: no auto-approve / "YOLO" flags, blast radius
 * confined to the project, and every dispatch recorded in an append-only audit
 * log. Dangerous auto-approve is only permitted when the operator has put the
 * agent in a real sandbox (container) or explicitly opted in.
 *
 * This module is pure/side-effect-light and unit-tested (see security.test.ts) so
 * the security-critical decisions are verifiable without the live fleet.
 */
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { execSync } from 'child_process';
import type { IsolationMode } from './isolation';

export type Isolation = 'none' | 'worktree' | 'container';

/** Auto-approve flags that let an agent act without per-action confirmation. */
export const DANGEROUS_FLAGS = ['--dangerously-skip-permissions', '--full-auto', '--yolo'] as const;

export interface SecurityPolicy {
  /** Execution isolation level. Default: 'worktree'. */
  isolation: Isolation;
  /** Operator override: allow dangerous auto-approve flags even without a container. */
  allowDangerous: boolean;
  claudeBin: string;
  codexBin: string;
  geminiBin: string;
}

export function loadPolicy(env: NodeJS.ProcessEnv = process.env): SecurityPolicy {
  const iso = (env.MARSHAL_SANDBOX || 'worktree') as Isolation;
  const isolation: Isolation = ['none', 'worktree', 'container'].includes(iso) ? iso : 'worktree';
  return {
    isolation,
    allowDangerous: env.MARSHAL_ALLOW_DANGEROUS === '1' || env.MARSHAL_ALLOW_DANGEROUS === 'true',
    claudeBin: env.MARSHAL_CLAUDE_BIN || '~/.local/bin/claude',
    codexBin: env.MARSHAL_CODEX_BIN || '/opt/homebrew/bin/codex',
    geminiBin: env.MARSHAL_GEMINI_BIN || '/opt/homebrew/bin/gemini',
  };
}

/**
 * Dangerous auto-approve is allowed only inside a real OS sandbox (container)
 * or when the operator explicitly opts in. A git worktree limits blast radius
 * but shares the same filesystem/home, so it does NOT by itself authorize it.
 *
 * `isolatedRun` = this specific run executes inside a per-project Docker box
 * (projects.isolated=1, see resolveRunIsolation). The box mounts only the
 * project dir and has no host access, so it IS the sandbox the gate protects —
 * auto-approve is safe and frictionless inside it.
 */
export function dangerousAllowed(policy: SecurityPolicy, isolatedRun = false): boolean {
  return policy.allowDangerous || policy.isolation === 'container' || isolatedRun;
}

/**
 * Resolve whether a given project's run is isolated and in which mode. The
 * per-project `projects.isolated` column is authoritative; MARSHAL_SANDBOX=container
 * is a machine-wide floor that forces every project into a box.
 */
export function resolveRunIsolation(
  project: { isolated?: number | boolean | null; isolation_mode?: string | null },
  policy: SecurityPolicy = loadPolicy(),
): { isolated: boolean; mode: IsolationMode } {
  const isolated = project.isolated === 1 || project.isolated === true || policy.isolation === 'container';
  const m = (project.isolation_mode || 'userspace') as IsolationMode;
  const mode: IsolationMode = (['frozen', 'userspace', 'apt'] as const).includes(m as any) ? m : 'userspace';
  return { isolated, mode };
}

export interface AgentCommandOptions {
  provider: string; // 'claude' | 'codex' | 'gemini' | custom
  model?: string | null;
  cliCommand?: string | null; // explicit override (e.g. board-agent config)
  requestSkipPermissions?: boolean; // project.skip_permissions
}

export interface BuiltCommand {
  command: string;
  dangerousRequested: boolean;
  dangerousApplied: boolean;
  warnings: string[];
}

/** Remove dangerous auto-approve flags from a command string. */
export function stripDangerousFlags(cmd: string): { sanitized: string; stripped: string[] } {
  let out = cmd;
  const stripped: string[] = [];
  for (const flag of DANGEROUS_FLAGS) {
    const re = new RegExp('\\s*' + flag.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '\\b', 'g');
    if (re.test(out)) {
      out = out.replace(re, '');
      stripped.push(flag);
    }
  }
  return { sanitized: out.replace(/\s{2,}/g, ' ').trim(), stripped };
}

/**
 * Build a safe launch command for the given provider under the active policy.
 * Safe by default: dangerous flags are only emitted when permitted.
 */
export function buildAgentCommand(opts: AgentCommandOptions, policy: SecurityPolicy = loadPolicy(), isolatedRun = false): BuiltCommand {
  const warnings: string[] = [];
  const allowDanger = dangerousAllowed(policy, isolatedRun);
  const gateMsg = `(sandbox=${policy.isolation}, isolatedRun=${isolatedRun}, allowDangerous=${policy.allowDangerous}). Isolate the project, run in a container sandbox, or set MARSHAL_ALLOW_DANGEROUS=1 to enable autonomous auto-approve.`;

  // Explicit custom command (board-agent cli_command): sanitize unless permitted.
  if (opts.cliCommand) {
    if (allowDanger) {
      return { command: opts.cliCommand, dangerousRequested: stripDangerousFlags(opts.cliCommand).stripped.length > 0, dangerousApplied: true, warnings };
    }
    const { sanitized, stripped } = stripDangerousFlags(opts.cliCommand);
    if (stripped.length) warnings.push(`Stripped ${stripped.join(', ')} from custom command ${gateMsg}`);
    return { command: sanitized, dangerousRequested: stripped.length > 0, dangerousApplied: false, warnings };
  }

  if (opts.provider === 'codex') {
    // Safe default uses `codex exec` (still prompts); --full-auto only when permitted.
    if (allowDanger) return { command: `${policy.codexBin} --full-auto`, dangerousRequested: true, dangerousApplied: true, warnings };
    warnings.push(`codex: --full-auto withheld ${gateMsg}`);
    return { command: `${policy.codexBin} exec`, dangerousRequested: true, dangerousApplied: false, warnings };
  }

  if (opts.provider === 'gemini') {
    if (allowDanger) return { command: `${policy.geminiBin} --yolo`, dangerousRequested: true, dangerousApplied: true, warnings };
    warnings.push(`gemini: --yolo withheld ${gateMsg}`);
    return { command: policy.geminiBin, dangerousRequested: true, dangerousApplied: false, warnings };
  }

  // claude (default)
  const dangerRequested = !!opts.requestSkipPermissions;
  let flags = '';
  let applied = false;
  if (dangerRequested) {
    if (allowDanger) {
      flags += ' --dangerously-skip-permissions';
      applied = true;
    } else {
      warnings.push(`claude: --dangerously-skip-permissions withheld ${gateMsg}`);
    }
  }
  if (opts.model) flags += ` --model ${opts.model}`;
  return { command: `${policy.claudeBin}${flags}`, dangerousRequested: dangerRequested, dangerousApplied: applied, warnings };
}

// ─── Path containment ───────────────────────────────────────
// Guards against the documented `rm -rf ~/`-class escape: any execution or
// worktree path must resolve inside its declared base.

export function assertWithin(baseDir: string, targetDir: string): string {
  const base = path.resolve(baseDir);
  const target = path.resolve(targetDir);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error(`Path escapes sandbox boundary: "${target}" is not within "${base}"`);
  }
  return target;
}

export function isWithin(baseDir: string, targetDir: string): boolean {
  try {
    assertWithin(baseDir, targetDir);
    return true;
  } catch {
    return false;
  }
}

// ─── Append-only audit log ──────────────────────────────────

export function auditLogPath(): string {
  const dir = process.env.MARSHAL_AUDIT_DIR || path.join(os.homedir(), '.marshal');
  return path.join(dir, 'audit.log');
}

export interface AuditEvent {
  event: string; // e.g. 'dispatch'
  project_id?: string;
  prompt_id?: string | null;
  machine_id?: string | null;
  provider?: string;
  command?: string;
  isolation?: Isolation;
  dangerous_applied?: boolean;
  exec_dir?: string;
  [k: string]: unknown;
}

/** Append a structured audit record. Never throws — logging must not block execution. */
export function auditLog(ev: AuditEvent): void {
  try {
    const file = auditLogPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...ev }) + '\n', { mode: 0o600 });
  } catch (e) {
    console.warn('[audit] write failed (continuing):', (e as Error).message);
  }
}

// ─── Worktree isolation (opt-in via MARSHAL_SANDBOX=worktree) ─

/** Create a per-task git worktree inside the project to confine writes. */
export function prepareWorktree(projectPath: string, taskId: string): string {
  const wtPath = assertWithin(projectPath, path.join(projectPath, '.marshal-worktrees', taskId));
  fs.mkdirSync(path.dirname(wtPath), { recursive: true });
  const branch = `marshal/task-${taskId}`;
  execSync(`git worktree add -B ${branch} ${JSON.stringify(wtPath)}`, { cwd: projectPath });
  return wtPath;
}

export function cleanupWorktree(projectPath: string, wtPath: string): void {
  try {
    execSync(`git worktree remove --force ${JSON.stringify(wtPath)}`, { cwd: projectPath });
  } catch {
    /* best effort */
  }
}

// ─── Legacy ephemeral container wrapper (NOT the dispatch path) ─────────
// This is an EPHEMERAL `docker run --rm` wrapper for a single command. It cannot
// host a long-lived tmux session across prompts, so the fleet dispatch path uses
// the PERSISTENT per-project box in scripts/lib/isolation.ts instead (ensureBox +
// wrapTmuxShell). These helpers remain only as a generic one-shot sandbox utility.

export interface ContainerOptions {
  /** Host directory to mount read-write at /workspace (the project). */
  workdir: string;
  /** Container image. Default: MARSHAL_SANDBOX_IMAGE or node:24-slim. */
  image?: string;
  /** Allow network egress (default false — deny). */
  network?: boolean;
  /** Extra env vars to pass into the container. */
  env?: Record<string, string>;
}

/** Wrap a shell command to run inside a Docker sandbox scoped to the project. */
export function wrapInContainer(command: string, opts: ContainerOptions): string {
  const image = opts.image || process.env.MARSHAL_SANDBOX_IMAGE || 'node:24-slim';
  const net = opts.network ? '' : ' --network none';
  const envFlags = Object.entries(opts.env || {})
    .map(([k, v]) => ` -e ${k}=${JSON.stringify(v)}`)
    .join('');
  const mount = `${JSON.stringify(path.resolve(opts.workdir))}:/workspace`;
  return `docker run --rm${net} -v ${mount} -w /workspace${envFlags} ${image} bash -lc ${JSON.stringify(command)}`;
}

/** Apply the policy's isolation to a command. Container → wrapped; else passthrough. */
export function applyIsolation(command: string, workdir: string, policy: SecurityPolicy = loadPolicy()): string {
  if (policy.isolation === 'container') return wrapInContainer(command, { workdir });
  return command;
}
