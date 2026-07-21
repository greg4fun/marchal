/**
 * Per-project Docker isolation — the ONLY module that knows the box is Docker/runc.
 *
 * Both fleet daemons (scripts/agent.ts and scripts/terminal-server.ts) import this;
 * neither hand-writes `docker exec` strings. A future runtime swap (gVisor/Kata) is a
 * one-flag change here with no daemon edits.
 *
 * HARD INVARIANT #2 — when a project is NOT isolated this module is a pure pass-through:
 *   - boxExec / wrapTmux return the input argv UNCHANGED (no re-quoting/normalising)
 *   - boxExecShell / wrapTmuxShell return the input command string UNCHANGED
 *   - ensureBox / startBoxVscode return immediately (no container, no port, no code-server)
 * So the launched command for a non-isolated project is byte-for-byte identical to `main`.
 *
 * Path model (invariant #6 — payload/temp files must be container-visible):
 *   - The project dir is bind-mounted at /workspace.
 *   - A per-box host scratch dir is bind-mounted at the container's /tmp, so the existing
 *     `/tmp/lp-*` path conventions are IDENTICAL inside the container. Host-side, when
 *     isolated, callers read/write those files in the scratch dir instead of /tmp.
 */
import { execSync, execFileSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

export type IsolationMode = 'frozen' | 'userspace' | 'apt';

export interface BoxEnv {
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  [key: string]: string | undefined;
}

export interface BoxSpec {
  slug: string;
  hostPath: string;        // resolved project dir on THIS machine
  isolated: boolean;
  mode: IsolationMode;
  env: BoxEnv;
  idePort?: number;        // host loopback port to publish code-server on (isolated + VS Code only)
  shareCreds?: boolean;    // inject this host's LLM CLI login files into the box (owner/trusted only)
}

const IMAGE = process.env.LP_BOX_IMAGE || 'lp-agent-docker:latest';
const DOCKER = process.env.LP_DOCKER_BIN || 'docker';
const PKG_PREFIX = '/home/box/.linuxbrew';   // Linuxbrew prefix baked into the image
const CONTAINER_IDE_PORT = 8080;             // code-server bind port inside the box
const CRED_KEYS = ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'];

// Container-side dev-server ports an isolated project's app may bind. These live in the
// box's OWN network namespace, so 3000 here NEVER touches the host's terminal-server
// (host:3000). Each is published to a RANDOM free host port (Docker picks it — see runArgs),
// which is what gets forwarded back to the host. PORT below makes 3000 the in-box default
// for single-server frameworks; 5173 (Vite) and 8000 (Django/uvicorn/http.server) cover the
// rest. NOT 8080 — that's code-server (IDE).
export const BOX_APP_PORTS = [3000, 5173, 8000];
const BOX_PRIMARY_APP_PORT = 3000;

// LLM CLI logins copied from THIS host into the box when share_cli_creds is on, so the
// user doesn't have to /login inside every container. `file` is relative to ~; `container`
// is the absolute path inside the box (under the writable tmpfs cred dirs). `keychainSvc`,
// when set and on macOS, is the AUTHORITATIVE source — Claude Code keeps its live token in
// the login Keychain and leaves ~/.claude/.credentials.json as a stale (expired) snapshot,
// so we read the Keychain first and only fall back to the dotfile.
const CRED_SOURCES: Array<{ container: string; file: string; keychainSvc?: string }> = [
  { container: '/home/box/.claude/.credentials.json',    file: '.claude/.credentials.json', keychainSvc: 'Claude Code-credentials' }, // Claude Code OAuth
  { container: '/home/box/.codex/auth.json',             file: '.codex/auth.json' },              // Codex login
  { container: '/home/box/.gemini/oauth_creds.json',     file: '.gemini/oauth_creds.json' },      // Gemini OAuth
  { container: '/home/box/.gemini/google_accounts.json', file: '.gemini/google_accounts.json' },  // Gemini account map
  // The 'gemini' provider now launches Antigravity CLI (`agy`). Verified (agy
  // v1.0.14): agy reuses ~/.gemini for auth/config (oauth_creds.json +
  // google_accounts.json, plus its own ~/.gemini/antigravity-cli/ subdir), so
  // the two Gemini cred mounts above already cover agy in isolated/docker runs.
];

export function boxName(slug: string): string {
  return `lp-box-${slug}`;
}

function pkgVolumeName(slug: string): string {
  return `lp-box-pkgs-${slug}`;
}

/** Per-box host scratch dir, bind-mounted at the container's /tmp. */
export function boxScratchHostDir(slug: string): string {
  return path.join(os.tmpdir(), `lp-box-${slug}`);
}

/**
 * Host directory where a caller should write a payload/temp file the CLI will read
 * (or read a generation artifact the CLI wrote). For isolated projects this is the
 * per-box scratch dir (mounted at the container's /tmp); otherwise '/tmp' as today.
 */
export function payloadHostDir(slug: string, isolated: boolean): string {
  return isolated ? boxScratchHostDir(slug) : '/tmp';
}

/**
 * The path the CLI uses *inside the box* for a /tmp file `filename`. Because the box's
 * /tmp IS the scratch dir, this is always `/tmp/<filename>` when isolated. When not
 * isolated it equals the host path, so wrapped commands diff clean against `main`.
 */
export function payloadContainerPath(slug: string, filename: string, isolated: boolean): string {
  return isolated ? path.posix.join('/tmp', filename) : path.join('/tmp', filename);
}

/** The project root inside every box. */
export const BOX_WORKSPACE = '/workspace';

/**
 * Resolve the working directory INSIDE the box. The project root is always mounted
 * at /workspace; an optional per-project subfolder (projects.isolation_workdir) lets
 * a monorepo run in e.g. /workspace/apps/web. The subpath is sanitised — relative
 * only, no `..` traversal — so it can never escape the mount; anything invalid falls
 * back to the workspace root. Empty/undefined = /workspace (the original behaviour).
 */
export function boxWorkdir(workdir?: string | null): string {
  if (!workdir) return BOX_WORKSPACE;
  const segs = String(workdir).trim().split(/[\\/]+/).filter(s => s && s !== '.');
  if (!segs.length || segs.some(s => s === '..')) return BOX_WORKSPACE;
  return path.posix.join(BOX_WORKSPACE, ...segs);
}

/** Map a host path under the project root to its /workspace equivalent (invariant #6). */
export function toContainerPath(hostProjectRoot: string, hostPath: string): string {
  const rel = path.relative(hostProjectRoot, hostPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return hostPath; // not under the project
  return path.posix.join('/workspace', rel.split(path.sep).join('/'));
}

/**
 * argv form. If isolated: ['docker','exec', tty?'-it':'-i', '-w','/workspace', box, ...argv].
 * If NOT isolated: returns argv UNCHANGED (invariant #2).
 */
export function boxExec(
  slug: string, argv: string[], isolated: boolean, opts?: { tty?: boolean },
): string[] {
  if (!isolated) return argv;
  return [DOCKER, 'exec', opts?.tty ? '-it' : '-i', '-w', '/workspace', boxName(slug), ...argv];
}

/** boxExec for tmux verbs (invariant #5 — ALL tmux verbs for an isolated project go through the box). */
export function wrapTmux(
  slug: string, tmuxArgs: string[], isolated: boolean, opts?: { tty?: boolean },
): string[] {
  return boxExec(slug, ['tmux', ...tmuxArgs], isolated, opts);
}

/**
 * String/shell form for the daemons' execSync call-sites. Returns `cmd` UNCHANGED when
 * not isolated (invariant #2); else prefixes `docker exec`. The caller is responsible for
 * translating any host-path arguments inside `cmd` to container paths first (cwd→/workspace,
 * temp files→payloadContainerPath).
 */
export function boxExecShell(
  slug: string, cmd: string, isolated: boolean, opts?: { tty?: boolean },
): string {
  if (!isolated) return cmd;
  return `${DOCKER} exec ${opts?.tty ? '-it' : '-i'} -w /workspace ${boxName(slug)} ${cmd}`;
}

/** Shell sibling of wrapTmux: wraps a full `tmux …` command string. */
export function wrapTmuxShell(
  slug: string, tmuxCmd: string, isolated: boolean, opts?: { tty?: boolean },
): string {
  return boxExecShell(slug, tmuxCmd, isolated, opts);
}

// ─── Container lifecycle (runtime only; no-ops when not isolated) ────────────

function isRunning(slug: string): boolean {
  try {
    const out = execFileSync(DOCKER, ['ps', '-q', '-f', `name=^${boxName(slug)}$`], { encoding: 'utf-8' });
    return out.trim().length > 0;
  } catch { return false; }
}

function exists(slug: string): boolean {
  try {
    const out = execFileSync(DOCKER, ['ps', '-aq', '-f', `name=^${boxName(slug)}$`], { encoding: 'utf-8' });
    return out.trim().length > 0;
  } catch { return false; }
}

/**
 * Live host⇄container app-port mappings for a running box, e.g.
 *   [{ container: 3000, host: 32768 }, { container: 5173, host: 32769 }, …]
 * Reads the random free host ports Docker assigned to the `-p 127.0.0.1::<port>` forwards
 * (see runArgs). Returns [] when the box isn't running. Host ports change on each recreate,
 * so always resolve live — never cache across a box restart.
 */
export function boxAppPorts(slug: string): Array<{ container: number; host: number }> {
  try {
    const out = execFileSync(DOCKER, ['port', boxName(slug)], { encoding: 'utf-8' });
    const map: Array<{ container: number; host: number }> = [];
    for (const line of out.split('\n')) {
      // Docker prints e.g. "3000/tcp -> 127.0.0.1:32768".
      const m = line.match(/^(\d+)\/tcp\s*->\s*\S+:(\d+)/);
      if (!m) continue;
      const container = parseInt(m[1], 10);
      if (BOX_APP_PORTS.includes(container)) map.push({ container, host: parseInt(m[2], 10) });
    }
    return map.sort((a, b) => BOX_APP_PORTS.indexOf(a.container) - BOX_APP_PORTS.indexOf(b.container));
  } catch { return []; }
}

export function dockerAvailable(): boolean {
  try {
    execFileSync(DOCKER, ['info'], { stdio: 'ignore' });
    return true;
  } catch { return false; }
}

function runArgs(spec: BoxSpec): string[] {
  const scratch = boxScratchHostDir(spec.slug);
  fs.mkdirSync(scratch, { recursive: true });

  const args = ['run', '-d', '--name', boxName(spec.slug),
    '-v', `${spec.hostPath}:/workspace`,
    '-w', '/workspace',
    // The box's /tmp IS this per-box host scratch dir → host and container share payloads
    // and generation artifacts via the unchanged /tmp/lp-* conventions (invariant #6).
    '-v', `${scratch}:/tmp`,
  ];

  if (spec.mode === 'userspace') {
    // Persistent per-project package volume at the Linuxbrew prefix; `brew install`
    // (no root) writes here and survives stop/rm (invariant #9).
    args.push('-v', `${pkgVolumeName(spec.slug)}:${PKG_PREFIX}`);
  }

  if (spec.idePort) {
    // code-server published to host loopback only — never reachable from LAN/internet (§9).
    args.push('-p', `127.0.0.1:${spec.idePort}:${CONTAINER_IDE_PORT}`);
  }

  // Forward each in-box app port to a RANDOM free host port. The empty host side
  // (`127.0.0.1::<port>`) tells Docker to bind an unused ephemeral host port — guaranteed
  // not already taken, never the host's 3000 (terminal-server) or any other infra port.
  // Loopback only, like the IDE port; the assigned random ports are read back via
  // boxAppPorts(). The in-box dev server must bind 0.0.0.0 (HOST env below) to be reachable.
  for (const p of BOX_APP_PORTS) {
    args.push('-p', `127.0.0.1::${p}`);
  }

  // creds passed by value (never mount ~/.claude)
  for (const k of CRED_KEYS) {
    const v = spec.env[k] ?? process.env[k];
    if (v) args.push('-e', `${k}=${v}`);
  }
  args.push('-e', 'GEMINI_CLI_TRUST_WORKSPACE=true');
  // Pin HOME so `~/.local/bin/claude` and `$HOME/.local/bin/claude` (the host launch
  // strings) resolve to the box user's home regardless of the --user uid (§E symlinks).
  args.push('-e', 'HOME=/home/box');
  // Dev-server convention so apps are reachable through the forwarded ports: bind all
  // interfaces (not 127.0.0.1 — that wouldn't cross the container boundary) on the primary
  // app port. PORT is the de-facto standard (Next, CRA, many node servers); frameworks that
  // ignore it (Vite→5173, http.server→8000) are still covered by the other forwarded ports.
  args.push('-e', 'HOST=0.0.0.0');
  args.push('-e', `PORT=${BOX_PRIMARY_APP_PORT}`);

  // Resource limits + no new host attack surface (no docker socket, no host net, no privileged).
  args.push('--pids-limit=512', '--memory=4g', '--cpus=2');

  if (spec.mode === 'apt') {
    // Looser: writable root FS + container-root (mapped to an unprivileged host uid via
    // rootless Docker / userns-remap). Still only /workspace mounted, no socket, no host net.
    // No --read-only, no --user.
  } else {
    // frozen/userspace: read-only root FS (this is what makes `frozen` refuse system
    // installs); /workspace, the box's /tmp scratch, and (userspace only) the Linuxbrew
    // volume stay writable. The CLIs + code-server still need writable HOME leaves — give
    // them ephemeral tmpfs WITHOUT shadowing the compat symlinks under /home/box/.local/bin.
    const { uid, gid } = os.userInfo();
    args.push('--user', `${uid}:${gid}`);
    args.push('--cap-drop=ALL', '--security-opt=no-new-privileges', '--read-only');
    // Docker Desktop mounts a bare `--tmpfs PATH` as root:root mode 0755, which the
    // non-root box user (--user above) CANNOT write into — so tmux's TMUX_TMPDIR and the
    // CLIs' TMPDIR (below) would still fail with "Permission denied" / EACCES. Pin each
    // tmpfs to the box uid/gid at mode 0700 so the leaves come up box-owned and writable.
    for (const leaf of [
      '/home/box/.config', '/home/box/.cache', '/home/box/.local/share', '/home/box/.npm',
      '/home/box/.claude', '/home/box/.gemini', '/home/box/.codex',
      '/home/box/.tmux', '/home/box/.tmp',
    ]) {
      args.push('--tmpfs', `${leaf}:rw,mode=0700,uid=${uid},gid=${gid}`);
    }
    // The box's /tmp is the host scratch bind-mount, which Docker Desktop (macOS) pins to
    // root:root 0755 — unwritable by the non-root box user. So anything that writes under
    // /tmp fails: tmux ("couldn't create directory /tmp/tmux-<uid>") and the CLIs via
    // os.tmpdir() (Claude Code: "EACCES … mkdir '/tmp/claude-<uid>'"). Redirect both to
    // box-owned tmpfs leaves. (apt mode runs as container-root, so its default /tmp is fine.)
    args.push('-e', 'TMUX_TMPDIR=/home/box/.tmux');
    args.push('-e', 'TMPDIR=/home/box/.tmp');
  }

  args.push(IMAGE);
  return args;
}

/**
 * Inject this host's LLM CLI login files into a running box (Claude Code / Codex /
 * Gemini), so the user is already authenticated inside the container. Best-effort:
 * host files that don't exist are skipped, and any single failure is swallowed.
 *
 * Written via an in-container box process rather than `docker cp` — the latter is
 * refused on a --read-only rootfs even when the target is a writable tmpfs. The box
 * process runs as the box user and writes into the ephemeral tmpfs cred dirs, so the
 * files land box-owned, mode 600, and vanish when the box is removed (never persisted).
 *
 * SECURITY: callers must only pass shareCreds for the owner/trusted attach path —
 * never for a member web-terminal ticket (would hand the host owner's login to a member).
 */
export function injectCreds(slug: string): void {
  const home = os.homedir();
  for (const s of CRED_SOURCES) {
    let data: Buffer | undefined;
    // macOS: prefer the Keychain (live token) over the possibly-stale dotfile.
    if (s.keychainSvc && process.platform === 'darwin') {
      try {
        const out = execFileSync('security', ['find-generic-password', '-w', '-s', s.keychainSvc],
          { stdio: ['ignore', 'pipe', 'ignore'] });
        if (out && out.toString().trim()) data = out;
      } catch { /* not in keychain — fall back to the dotfile below */ }
    }
    if (!data) {
      try { data = fs.readFileSync(path.join(home, s.file)); } catch { continue; } // missing → skip
    }
    const dir = path.posix.dirname(s.container);
    try {
      execFileSync(DOCKER, ['exec', '-i', boxName(slug), 'bash', '-c',
        `umask 077; mkdir -p '${dir}' && cat > '${s.container}' && chmod 600 '${s.container}'`],
        { input: data, stdio: ['pipe', 'ignore', 'ignore'] });
    } catch { /* best-effort — a refused/failed inject must not block the attach */ }
  }
}

/**
 * Ensure the project's container exists and is running. NO-OP when !isolated.
 * Idempotent: starts a stopped box, runs a new one otherwise. When spec.shareCreds is
 * set, (re)injects the host's CLI login files each time so tokens stay fresh.
 */
export async function ensureBox(spec: BoxSpec): Promise<void> {
  if (!spec.isolated) return;
  if (!dockerAvailable()) {
    throw new Error(`[isolation] project ${spec.slug} is isolated but Docker is not available on this machine`);
  }
  if (isRunning(spec.slug)) { if (spec.shareCreds) injectCreds(spec.slug); return; }
  if (exists(spec.slug)) {
    execFileSync(DOCKER, ['start', boxName(spec.slug)], { stdio: 'ignore' });
    if (spec.shareCreds) injectCreds(spec.slug);
    return;
  }
  execFileSync(DOCKER, runArgs(spec), { stdio: 'ignore' });
  console.log(`[isolation] started box ${boxName(spec.slug)} (mode=${spec.mode}) for ${spec.hostPath}`);
  if (spec.shareCreds) injectCreds(spec.slug);
}

/** Start code-server inside the box bound to the container IDE port (isolated only). */
export async function startBoxVscode(slug: string, isolated: boolean, workdir?: string | null): Promise<void> {
  if (!isolated) return;
  // Already listening? `docker exec` a cheap check; otherwise launch detached.
  try {
    execFileSync(DOCKER, ['exec', boxName(slug), 'pgrep', '-f', 'code-server'], { stdio: 'ignore' });
    return; // already running
  } catch { /* not running — launch below */ }
  execFileSync(DOCKER, ['exec', '-d', boxName(slug), 'code-server',
    '--bind-addr', `0.0.0.0:${CONTAINER_IDE_PORT}`,
    '--auth', 'none', '--disable-telemetry', '--disable-update-check',
    '--disable-workspace-trust', boxWorkdir(workdir)], { stdio: 'ignore' });
  console.log(`[isolation] started code-server in ${boxName(slug)} at ${boxWorkdir(workdir)}`);
}

/** docker stop/rm the box (idle reaper). NO-OP semantics safe to call when absent. */
export async function reapBox(slug: string): Promise<void> {
  try { execFileSync(DOCKER, ['stop', boxName(slug)], { stdio: 'ignore' }); } catch { /* ignore */ }
  try { execFileSync(DOCKER, ['rm', boxName(slug)], { stdio: 'ignore' }); } catch { /* ignore */ }
}
