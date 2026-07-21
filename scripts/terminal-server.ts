import { createServer as createHttpServer, IncomingMessage, ServerResponse } from 'http';
import { createServer as createHttpsServer } from 'https';
import { WebSocketServer, WebSocket } from 'ws';
import { spawn, execSync } from 'child_process';
import { readdir, readFile, stat } from 'fs/promises';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import * as net from 'net';
import { writeProjectBrief, AgentKind } from './agent-brief-writer';
import {
  ensureBox, startBoxVscode, wrapTmux, wrapTmuxShell, payloadHostDir, payloadContainerPath, boxWorkdir,
  boxAppPorts,
  type BoxSpec, type IsolationMode,
} from './lib/isolation.ts';
import { dangerousAllowed, loadPolicy } from './lib/security';
import { buildAllowedOrigins, isOriginAllowed as originAllowed, secretMatches } from './lib/terminal-auth';

// Same safe-by-default execution policy as the fleet agent: auto-approve /
// skip-permissions is withheld unless running in a container sandbox or the
// operator set MARSHAL_ALLOW_DANGEROUS=1. See scripts/lib/security.ts.
const securityPolicy = loadPolicy();

const PORT = parseInt(process.env.TERMINAL_PORT || '3000', 10);
// Optional API access so the server can resolve a project's isolation flag from
// authoritative config (invariant #3) for trusted full attach + the heartbeat executor.
// Members are covered authoritatively by the signed ticket (below), so this is best-effort.
const MARSHAL_URL = process.env.MARSHAL_URL || process.env.LAUNCHPAD_URL /* legacy */ || '';
const MARSHAL_TOKEN = process.env.MARSHAL_TOKEN || process.env.LAUNCHPAD_TOKEN /* legacy */ || '';
const TLS_CERT = process.env.TLS_CERT || path.join(os.homedir(), '.marshal-certs', 'cert.pem');
const TLS_KEY = process.env.TLS_KEY || path.join(os.homedir(), '.marshal-certs', 'key.pem');
const USE_TLS = fs.existsSync(TLS_CERT) && fs.existsSync(TLS_KEY);

// ─── Check tmux at startup ─────────────────────────────────

try {
  const ver = execSync('tmux -V', { encoding: 'utf-8' }).trim();
  console.log(`[startup] Found ${ver}`);
} catch {
  console.error('[startup] ERROR: tmux is not installed. Install with: brew install tmux');
  process.exit(1);
}

// ─── Helpers ────────────────────────────────────────────────

function isPathAllowed(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  return resolved.startsWith(os.homedir());
}

// ─── Restricted (member) web-terminal: auth + guardrails ─────
// Shared secret with the Marshal API (same one it signs session cookies with).
// Members get a guardrailed, command-only session; without this secret set,
// restricted mode is refused (superusers still use the normal raw terminal).
const WEB_TERMINAL_SECRET = process.env.AUTH_SECRET || process.env.WEB_TERMINAL_SECRET || '';
if (!WEB_TERMINAL_SECRET) {
  console.warn('[startup] AUTH_SECRET not set — restricted member web-terminal sessions will be refused. Set AUTH_SECRET (matching the Marshal API) to enable them.');
}

interface WebTerminalTicket {
  uid: string; pid: string; slug: string; scope: string; exp: number;
  // Authoritative isolation for members — stamped by the API when it mints the
  // ticket, so a member cannot disable their own sandbox via a forged WS payload.
  isolated?: number; isolation_mode?: string; isolation_workdir?: string | null;
}

// Verify a ticket minted by the API's signTicket(): base64(json).hexHmac over
// the base64 payload, HMAC-SHA256 with the shared secret. Returns null if the
// signature is bad, it's expired, or the scope is wrong.
function verifyWebTerminalTicket(ticket: unknown): WebTerminalTicket | null {
  if (typeof ticket !== 'string' || !WEB_TERMINAL_SECRET) return null;
  const parts = ticket.split('.');
  if (parts.length !== 2) return null;
  const [b64, sigHex] = parts;
  const expectedHex = createHmac('sha256', WEB_TERMINAL_SECRET).update(b64).digest('hex');
  let sigBuf: Buffer, expBuf: Buffer;
  try { sigBuf = Buffer.from(sigHex, 'hex'); expBuf = Buffer.from(expectedHex, 'hex'); } catch { return null; }
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const data = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as WebTerminalTicket;
    if (data.scope !== 'web-terminal') return null;
    if (!data.exp || data.exp < Date.now()) return null;
    if (!data.slug) return null;
    return data;
  } catch { return null; }
}

// ─── Origin allowlist + shared secret for privileged / mutating access ──────
// The privileged HTTP endpoints (session spawn, temp-write, heartbeat queue,
// workspace activate, …) and the trusted full-attach WebSocket run shells as the
// host user with every provider key in the environment. Previously they were
// reachable by anyone who could open a socket (CORS:* + Private-Network-Access +
// 0.0.0.0), so any web page the user visited — or any LAN host — could get a
// shell. We now require, for those operations, EITHER a request from an allowed
// browser Origin (browsers attach an accurate Origin they cannot forge, which
// blocks the "any web page you visit reaches loopback" attack) OR the shared
// secret (for trusted non-browser callers that send no Origin).
const CONTROL_PLANE_URL = MARSHAL_URL;
const CONTROL_PLANE_TOKEN = MARSHAL_TOKEN;

const ALLOWED_ORIGINS = buildAllowedOrigins([
  ...(process.env.TERMINAL_ALLOWED_ORIGINS || '').split(','),
  CONTROL_PLANE_URL,             // the marshal app origin = the browser's Origin
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:3000', 'http://127.0.0.1:3000',
  'http://localhost:8787', 'http://127.0.0.1:8787',
]);
// Shared secret for trusted non-browser callers (fleet scripts / curl). Reuses
// the same secrets the rest of the stack already shares with the API.
const TERMINAL_SHARED_SECRET =
  process.env.TERMINAL_SHARED_SECRET || CONTROL_PLANE_TOKEN || process.env.AUTH_SECRET || '';

function isOriginAllowed(origin: string | undefined | null): boolean {
  return originAllowed(origin, ALLOWED_ORIGINS);
}
function presentedSecret(req: IncomingMessage): string {
  const auth = (req.headers['authorization'] as string) || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  const x = req.headers['x-terminal-secret'];
  return typeof x === 'string' ? x : '';
}
function hasSharedSecret(req: IncomingMessage): boolean {
  return secretMatches(presentedSecret(req), TERMINAL_SHARED_SECRET);
}
// A request may perform privileged/mutating operations if it comes from an
// allowed browser Origin OR presents the shared secret.
function isTrustedRequest(req: IncomingMessage): boolean {
  const origin = req.headers['origin'] as string | undefined;
  return isOriginAllowed(origin) || hasSharedSecret(req);
}

// Server-side guardrail for member-typed commands. The user chose a blocklist
// model; on a real shell a blocklist is bypassable, so we also reject shell
// metacharacters (no chaining/substitution/redirection/pipes), strip control
// characters, and enforce a single command per line. This errs aggressive and
// is intentionally easy to tune. True safety comes from running these in the
// isolated env (see the project's "isolated environment" task).
const BLOCKED_PATTERNS: RegExp[] = [
  /\brm\s+-\w*[rf]/, /\brmdir\b/, /\bmkfs\b/, /\bdd\b/, /\bshred\b/, /\bfdisk\b/,
  /\bsudo\b/, /\bsu\b/, /\bdoas\b/, /\bchown\b/, /\bchmod\s+(-\w+\s+)?777\b/,
  /\bkill\b/, /\bpkill\b/, /\bkillall\b/, /\breboot\b/, /\bshutdown\b/, /\bhalt\b/, /\bpoweroff\b/,
  /\bcurl\b/, /\bwget\b/, /\bnc\b/, /\bncat\b/, /\bnetcat\b/, /\btelnet\b/, /\bssh\b/, /\bscp\b/, /\bsftp\b/, /\brsync\b/,
  /\bexit\b/, /\blogout\b/, /\bexec\b/, /\beval\b/, /\bsource\b/, /\bexport\b/, /\bunset\b/, /\balias\b/, /\bunalias\b/,
  /\bbash\b/, /\bzsh\b/, /\bsh\b/, /\bfish\b/, /\bdash\b/, /\bksh\b/,
  /\btmux\b/, /\bscreen\b/, /\bcrontab\b/, /\bsystemctl\b/, /\bservice\b/, /\blaunchctl\b/, /\bnohup\b/, /\bdisown\b/,
  /\bgit\s+push\b/,
  /\/dev\//, /\/etc\//, /\/proc\//, /\/sys\//,
];

function sanitizeMemberCommand(input: unknown): { ok: true; cmd: string } | { ok: false; reason: string } {
  if (typeof input !== 'string') return { ok: false, reason: 'invalid command' };
  const cmd = input.replace(/[\r\n]+$/, '');
  if (cmd.length === 0) return { ok: false, reason: 'empty command' };
  if (cmd.length > 2000) return { ok: false, reason: 'command too long (max 2000 chars)' };
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(cmd)) return { ok: false, reason: 'control characters are not allowed' };
  if (/[\r\n]/.test(cmd)) return { ok: false, reason: 'only one command per line is allowed' };
  if (/[;&|`><$(){}\\]/.test(cmd)) return { ok: false, reason: 'shell metacharacters ( ; & | ` > < $ ( ) { } \\ ) are not allowed' };
  const lowered = cmd.toLowerCase();
  for (const re of BLOCKED_PATTERNS) {
    if (re.test(lowered)) return { ok: false, reason: 'this command is blocked by the terminal guardrails' };
  }
  return { ok: true, cmd };
}

// ─── Isolation resolution (invariant #3) ────────────────────
// Isolation is decided server-side from authoritative config, never from a raw WS
// `attach` payload. For members (the threat) the signed ticket carries the flag, so
// they can't disable their sandbox. For trusted full attach + the heartbeat executor
// we fetch project config from the API and cache briefly.
interface IsolationInfo { isolated: boolean; mode: IsolationMode; hostPath?: string; shareCreds?: boolean; workdir?: string | null; }
const isolationCache = new Map<string, { info: IsolationInfo; at: number }>();
const ISOLATION_TTL_MS = 60_000;

async function fetchProjectIsolation(slug: string): Promise<IsolationInfo> {
  const cached = isolationCache.get(slug);
  if (cached && Date.now() - cached.at < ISOLATION_TTL_MS) return cached.info;
  let info: IsolationInfo = { isolated: false, mode: 'userspace' };
  if (MARSHAL_URL && MARSHAL_TOKEN) {
    try {
      const res = await fetch(`${MARSHAL_URL}/api/projects/${encodeURIComponent(slug)}`, {
        headers: { Authorization: `Bearer ${MARSHAL_TOKEN}` },
      });
      if (res.ok) {
        const p: any = await res.json();
        info = {
          isolated: !!p.isolated,
          mode: (p.isolation_mode as IsolationMode) || 'userspace',
          hostPath: p.project_path || p.local_directory || undefined,
          workdir: p.isolation_workdir || undefined,
          // Trusted/authoritative path only — see resolveIsolation for why members never get this.
          shareCreds: !!p.share_cli_creds,
        };
      }
    } catch { /* best-effort — default to non-isolated */ }
  }
  isolationCache.set(slug, { info, at: Date.now() });
  return info;
}

// Resolve isolation for a request: a verified ticket is authoritative (members);
// otherwise fall back to authoritative API config (trusted full attach).
async function resolveIsolation(slug: string, ticket?: WebTerminalTicket | null): Promise<IsolationInfo> {
  if (ticket && ticket.slug === slug && ticket.isolated !== undefined) {
    // Member path: the ticket NEVER carries share_cli_creds, so a member's box is never
    // handed the host owner's CLI login. shareCreds stays false here by construction.
    return { isolated: !!ticket.isolated, mode: (ticket.isolation_mode as IsolationMode) || 'userspace', shareCreds: false, workdir: ticket.isolation_workdir };
  }
  return fetchProjectIsolation(slug);
}

// Deterministic per-project host loopback port for the box's code-server.
function idePortForSlug(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return 12000 + (h % 2000); // 12000–13999, host loopback only
}

// Build a BoxSpec and ensure the container is up (no-op when !isolated).
async function ensureBoxFor(slug: string, hostPath: string, mode: IsolationMode, idePort?: number, shareCreds?: boolean): Promise<void> {
  await ensureBox({
    slug, hostPath, isolated: true, mode, idePort, shareCreds,
    env: {
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    },
  });
}

// ─── Tmux session management ────────────────────────────────

const TMUX_PREFIX = 'lp-'; // All marshal sessions prefixed to avoid collisions
const TMUX_AGENT_PREFIX = 'lp-agent-'; // Agent sessions for autonomous execution

function tmuxSessionName(slug: string): string {
  return `${TMUX_PREFIX}${slug}`;
}

function tmuxAgentSessionName(slug: string): string {
  return `${TMUX_AGENT_PREFIX}${slug}`;
}

function listTmuxSessions(): { name: string; slug: string; type: 'interactive' | 'agent'; attached: number; activity: string; path: string }[] {
  try {
    const output = execSync(
      `tmux list-sessions -F "#{session_name}\t#{session_attached}\t#{session_activity}\t#{session_path}" 2>/dev/null`,
      { encoding: 'utf-8' }
    );
    return output.trim().split('\n').filter(Boolean).map(line => {
      const [name, attached, activity, sessionPath] = line.split('\t');
      // Agent sessions (check agent prefix first since it starts with lp- too)
      if (name.startsWith(TMUX_AGENT_PREFIX)) {
        return {
          name,
          slug: name.slice(TMUX_AGENT_PREFIX.length),
          type: 'agent' as const,
          attached: parseInt(attached) || 0,
          activity,
          path: sessionPath,
        };
      }
      // Interactive sessions
      if (name.startsWith(TMUX_PREFIX)) {
        return {
          name,
          slug: name.slice(TMUX_PREFIX.length),
          type: 'interactive' as const,
          attached: parseInt(attached) || 0,
          activity,
          path: sessionPath,
        };
      }
      return null;
    }).filter(Boolean) as any[];
  } catch {
    return []; // No tmux server running = no sessions
  }
}

// `isolated` defaults false → wrapTmuxShell returns the command unchanged (byte-for-byte
// with `main`). When true, the tmux verb runs inside the project's box (invariant #5),
// and the new session's start dir is /workspace (invariant #6).
function createTmuxSession(slug: string, cwd: string, isolated = false, workdir?: string | null): void {
  const sessionName = tmuxSessionName(slug);
  try {
    // Check if session already exists
    execSync(wrapTmuxShell(slug, `tmux has-session -t ${sessionName} 2>/dev/null`, isolated));
    // Session exists, nothing to do
  } catch {
    // Session doesn't exist, create it detached
    const sessionCwd = isolated ? boxWorkdir(workdir) : cwd;
    execSync(wrapTmuxShell(slug, `tmux new-session -d -s ${sessionName} -c ${JSON.stringify(sessionCwd)}`, isolated));
    console.log(`[tmux] Created session ${sessionName} in ${sessionCwd}${isolated ? ` (box ${slug})` : ''}`);
  }
}

function killTmuxSession(slug: string, isolated = false): boolean {
  const sessionName = tmuxSessionName(slug);
  try {
    execSync(wrapTmuxShell(slug, `tmux kill-session -t ${sessionName} 2>/dev/null`, isolated));
    console.log(`[tmux] Killed session ${sessionName}`);
    return true;
  } catch {
    return false;
  }
}

// ─── Agent session management ───────────────────────────────

// Returns the shell command that launches the chosen agent CLI. `skipPerms`
// only affects claude (the others have their own permission models).
//
// We use $HOME instead of `~` because tilde expansion only happens at the
// start of a word *and only when zsh is at its prompt*. If oh-my-zsh is still
// showing its "Would you like to update? [Y/n]" prompt, the leading `~` gets
// consumed as the answer and the rest of the line runs as `/.local/bin/claude`.
// `$HOME` doesn't have that gotcha.
//
// Unknown agent values fall back to claude — keeps the session usable even if
// the project's default_agent is a board-agent id the server doesn't recognize.
function agentLaunchCommand(agent: string | undefined | null, skipPerms: boolean = true): string {
  // Auto-approve flags are applied ONLY when the caller requests them AND the
  // security policy permits it (container sandbox or explicit operator opt-in
  // via MARSHAL_ALLOW_DANGEROUS=1). Out of the box this is off, even though the
  // legacy default was `true`. See scripts/lib/security.ts.
  const allowDanger = skipPerms && dangerousAllowed(securityPolicy);
  switch ((agent || 'claude').toLowerCase()) {
    case 'codex':
      // allowDanger → --full-auto (auto-approve edits/commands).
      return allowDanger ? 'codex --full-auto' : 'codex';
    case 'gemini':
      // 'gemini' provider launches Google Antigravity CLI (`agy`), the
      // successor to gemini-cli (installs to ~/.local/bin/agy, auth in ~/.gemini).
      // allowDanger → --dangerously-skip-permissions (auto-approve tool calls).
      // agy has NO --yolo/--skip-trust (verified agy v1.0.14); folder trust is
      // managed via ~/.gemini/trustedFolders.json, not a flag.
      return allowDanger
        ? 'agy --dangerously-skip-permissions'
        : 'agy';
    case 'ollama':
      // No bare REPL without a model; the board's provider map points here.
      // Callers that know the model pass an explicit cliCommand override.
      return 'ollama run';
    case 'apex':
    case 'worker':
      // Apex / fleet-worker pickers are claude-driven sessions with their own
      // tmux name. They fall through to the claude launch.
    case 'claude':
    default:
      return allowDanger
        ? '"$HOME/.local/bin/claude" --dangerously-skip-permissions'
        : '"$HOME/.local/bin/claude"';
  }
}

// Pane-ready heuristics vary per CLI. These prompt markers are the cheapest way
// to detect "CLI booted" without baking in version-specific behavior.
function agentReadyMarkers(agent: string | undefined | null): string[] {
  switch ((agent || 'claude').toLowerCase()) {
    case 'codex':
      return ['codex>', '▶', '❯'];
    case 'gemini':
      // 'gemini' provider runs Antigravity CLI (`agy`). Verified TUI (v1.0.14):
      // boot banner "Antigravity CLI", input prompt '>', footer "? for shortcuts".
      return ['Antigravity CLI', '? for shortcuts', 'Antigravity', '❯'];
    case 'claude':
    default:
      return ['❯', 'claude>', 'bypass permissions'];
  }
}

async function createAgentSession(slug: string, cwd: string, agent: string = 'claude', isolated = false, workdir?: string | null): Promise<boolean> {
  const sessionName = tmuxAgentSessionName(slug);
  try {
    execSync(wrapTmuxShell(slug, `tmux has-session -t ${sessionName} 2>/dev/null`, isolated));
    console.log(`[agent] Session ${sessionName} already exists`);
    return true;
  } catch {
    const sessionCwd = isolated ? boxWorkdir(workdir) : cwd;
    execSync(wrapTmuxShell(slug, `tmux new-session -d -s ${sessionName} -c ${JSON.stringify(sessionCwd)}`, isolated));
    console.log(`[agent] Created agent session ${sessionName} in ${sessionCwd}${isolated ? ` (box ${slug})` : ''}`);
    const launchCmd = agentLaunchCommand(agent);
    await new Promise(resolve => setTimeout(resolve, 500));
    try {
      execSync(wrapTmuxShell(slug, `tmux send-keys -t ${sessionName} ${JSON.stringify(launchCmd)} Enter`, isolated));
      console.log(`[agent] Launched ${agent || 'claude'} in ${sessionName} (${launchCmd})`);
    } catch (e: any) {
      console.error(`[agent] Failed to launch ${agent} in ${sessionName}:`, e.message);
      return false;
    }
    // Wait for the CLI to be ready (check for prompt indicator)
    const markers = agentReadyMarkers(agent);
    const maxWait = 15000; // 15 seconds max
    const pollMs = 1000;
    let waited = 0;
    while (waited < maxWait) {
      await new Promise(resolve => setTimeout(resolve, pollMs));
      waited += pollMs;
      const pane = captureAgentPane(slug, isolated);
      if (markers.some(m => pane.includes(m))) {
        console.log(`[agent] ${agent || 'claude'} ready in ${sessionName} after ${waited}ms`);
        return true;
      }
    }
    console.log(`[agent] ${agent || 'claude'} may not be ready in ${sessionName} after ${maxWait}ms, proceeding anyway`);
    return true;
  }
}

function sendToAgentSession(slug: string, text: string, isolated = false): boolean {
  const sessionName = tmuxAgentSessionName(slug);
  try {
    // Write prompt content to a temp file to avoid shell escaping issues. When isolated,
    // write into the per-box scratch dir (= the box's /tmp) so in-box tmux can load it.
    const hash = createHash('md5').update(text).digest('hex').substring(0, 10);
    const fileName = `lp-agent-prompt-${hash}.md`;
    const tempPath = path.join(payloadHostDir(slug, isolated), fileName);
    const bufPath = payloadContainerPath(slug, fileName, isolated);
    fs.writeFileSync(tempPath, text, 'utf-8');
    // Use tmux load-buffer + paste to send content safely
    execSync(wrapTmuxShell(slug, `tmux load-buffer ${bufPath}`, isolated));
    execSync(wrapTmuxShell(slug, `tmux paste-buffer -t ${sessionName}`, isolated));
    // Send Enter after a brief delay to submit
    setTimeout(() => {
      try {
        execSync(wrapTmuxShell(slug, `tmux send-keys -t ${sessionName} Enter`, isolated));
      } catch { /* ignore */ }
    }, 200);
    console.log(`[agent] Sent prompt to ${sessionName}`);
    return true;
  } catch (e: any) {
    console.error(`[agent] Failed to send to ${sessionName}:`, e.message);
    return false;
  }
}

function killAgentSession(slug: string, isolated = false): boolean {
  const sessionName = tmuxAgentSessionName(slug);
  try {
    execSync(wrapTmuxShell(slug, `tmux kill-session -t ${sessionName} 2>/dev/null`, isolated));
    console.log(`[agent] Killed agent session ${sessionName}`);
    return true;
  } catch {
    return false;
  }
}

function hasAgentSession(slug: string, isolated = false): boolean {
  const sessionName = tmuxAgentSessionName(slug);
  try {
    execSync(wrapTmuxShell(slug, `tmux has-session -t ${sessionName} 2>/dev/null`, isolated));
    return true;
  } catch {
    return false;
  }
}

function captureAgentPane(slug: string, isolated = false): string {
  const sessionName = tmuxAgentSessionName(slug);
  try {
    return execSync(wrapTmuxShell(slug, `tmux capture-pane -t ${sessionName} -p -S -500`, isolated), { encoding: 'utf-8' });
  } catch {
    return '';
  }
}

// ─── Agent Run Tracker ──────────────────────────────────────

interface AgentRun {
  runId: string;
  slug: string;
  projectId: string;
  promptId: string;
  promptTitle: string;
  startedAt: string;
  output: string;
  lastOutputLength: number;
  idlePollCount: number;  // Consecutive polls with no new output
  pollTimer: ReturnType<typeof setInterval> | null;
  isolated: boolean;      // capture the pane from the project's box when true
}

const POLL_INTERVAL = 30000;      // 30 seconds
const IDLE_POLLS_TO_COMPLETE = 2; // 2 consecutive idle polls = ~60s of no output
const DEFAULT_TIMEOUT = 1800000;  // 30 minutes
let runTimeoutMs = DEFAULT_TIMEOUT;
const activeRuns: Map<string, AgentRun> = new Map();

// Events that completed runs emit for the browser to drain
interface CompletedRunEvent {
  runId: string;
  slug: string;
  promptId: string;
  projectId: string;
  status: 'completed' | 'failed' | 'timed_out';
  output: string;
  durationSeconds: number;
  endedAt: string;
}
let completedRunEvents: CompletedRunEvent[] = [];

function startRunTracking(slug: string, projectId: string, promptId: string, promptTitle: string, runId: string, isolated = false) {
  const run: AgentRun = {
    runId,
    slug,
    projectId,
    promptId,
    promptTitle,
    startedAt: new Date().toISOString(),
    output: '',
    lastOutputLength: 0,
    idlePollCount: 0,
    pollTimer: null,
    isolated,
  };

  // Start polling output
  run.pollTimer = setInterval(() => pollRunOutput(slug), POLL_INTERVAL);
  activeRuns.set(slug, run);
  console.log(`[agent-run] Started tracking run ${runId} for ${slug}`);
}

function pollRunOutput(slug: string) {
  const run = activeRuns.get(slug);
  if (!run) return;

  const paneOutput = captureAgentPane(slug, run.isolated);
  run.output = paneOutput;

  const currentLength = paneOutput.length;
  const elapsed = Date.now() - new Date(run.startedAt).getTime();

  // Check timeout
  if (elapsed > runTimeoutMs) {
    console.log(`[agent-run] Run ${run.runId} timed out after ${Math.round(elapsed / 60000)}m`);
    completeRun(slug, 'timed_out');
    return;
  }

  // Check for idle (no new output)
  if (currentLength === run.lastOutputLength) {
    run.idlePollCount++;
    console.log(`[agent-run] ${slug} idle poll ${run.idlePollCount}/${IDLE_POLLS_TO_COMPLETE}`);
    if (run.idlePollCount >= IDLE_POLLS_TO_COMPLETE) {
      // Check if output shows Claude is at idle prompt
      const lastLines = paneOutput.trim().split('\n').slice(-5).join('\n');
      const isIdle = /(\$\s*$|>\s*$|claude\s*>|%\s*$)/.test(lastLines) || run.idlePollCount >= 4;
      if (isIdle) {
        console.log(`[agent-run] Run ${run.runId} completed (idle detected)`);
        completeRun(slug, 'completed');
        return;
      }
    }
  } else {
    run.idlePollCount = 0;
    run.lastOutputLength = currentLength;
    console.log(`[agent-run] ${slug} output updated (${currentLength} chars)`);
  }
}

function completeRun(slug: string, status: 'completed' | 'failed' | 'timed_out') {
  const run = activeRuns.get(slug);
  if (!run) return;

  // Stop polling
  if (run.pollTimer) clearInterval(run.pollTimer);

  // Capture final output
  const finalOutput = captureAgentPane(slug, run.isolated);
  const endedAt = new Date().toISOString();
  const durationSeconds = Math.round((Date.now() - new Date(run.startedAt).getTime()) / 1000);

  // Cap output to ~100KB
  const cappedOutput = finalOutput.length > 100000 ? finalOutput.slice(-100000) : finalOutput;

  completedRunEvents.push({
    runId: run.runId,
    slug,
    promptId: run.promptId,
    projectId: run.projectId,
    status,
    output: cappedOutput,
    durationSeconds,
    endedAt,
  });

  // Clean up heartbeat executing state
  delete heartbeat.executingProjects[slug];
  activeRuns.delete(slug);

  console.log(`[agent-run] Run ${run.runId} ${status} after ${durationSeconds}s`);
}

// ─── Heartbeat Scheduler ────────────────────────────────────

interface HeartbeatState {
  enabled: boolean;
  intervalMs: number;
  running: boolean;
  lastTickAt: string | null;
  executingProjects: Record<string, { promptId: string; startedAt: string; runId?: string }>;
  queueDepth: number;
  timer: ReturnType<typeof setInterval> | null;
}

const heartbeat: HeartbeatState = {
  enabled: false,
  intervalMs: 300000, // 5 minutes default
  running: false,
  lastTickAt: null,
  executingProjects: {},
  queueDepth: 0,
  timer: null,
};

// The browser pushes the auto-queue here (avoids auth issues)
let pendingQueue: any[] = [];

function startHeartbeat() {
  if (heartbeat.timer) clearInterval(heartbeat.timer);
  heartbeat.running = true;
  heartbeat.timer = setInterval(heartbeatTick, heartbeat.intervalMs);
  console.log(`[heartbeat] Started (interval: ${heartbeat.intervalMs}ms)`);
  // Run immediately on start
  heartbeatTick();
}

function stopHeartbeat() {
  if (heartbeat.timer) {
    clearInterval(heartbeat.timer);
    heartbeat.timer = null;
  }
  heartbeat.running = false;
  console.log(`[heartbeat] Stopped`);
}

async function heartbeatTick() {
  heartbeat.lastTickAt = new Date().toISOString();
  heartbeat.queueDepth = pendingQueue.length;
  console.log(`[heartbeat] Tick — ${pendingQueue.length} prompts in queue, ${Object.keys(heartbeat.executingProjects).length} executing`);

  if (pendingQueue.length === 0) return;

  // Process: pick oldest prompt per project, skip projects already executing
  const seenProjects = new Set<string>();
  for (const prompt of pendingQueue) {
    const slug = prompt.project_slug;
    if (!slug || !prompt.local_directory) continue;
    if (seenProjects.has(slug)) continue;
    seenProjects.add(slug);

    // Skip if this project already has an executing prompt
    if (heartbeat.executingProjects[slug]) {
      console.log(`[heartbeat] Skipping ${slug} — already executing prompt ${heartbeat.executingProjects[slug].promptId}`);
      continue;
    }

    // Resolve isolation from authoritative config (invariant #3) — not the pushed
    // payload — and start the project's box before any tmux/CLI step (invariant #4).
    const iso = await fetchProjectIsolation(slug);
    const isolated = iso.isolated;
    if (isolated) {
      try {
        await ensureBoxFor(slug, iso.hostPath || prompt.local_directory, iso.mode);
      } catch (e: any) {
        console.error(`[heartbeat] ${e.message} — skipping ${slug}`);
        continue;
      }
    }

    // Ensure agent session exists — create and wait if needed.
    // The browser includes the project's default_agent on the pushed queue payload,
    // so codex/gemini projects launch their CLI instead of defaulting to claude.
    if (!hasAgentSession(slug, isolated)) {
      const agent = prompt.default_agent || prompt.agent || 'claude';
      console.log(`[heartbeat] Creating agent session for ${slug} (${agent})`);
      const ready = await createAgentSession(slug, prompt.local_directory, agent, isolated, iso.workdir);
      if (!ready) {
        console.log(`[heartbeat] Failed to create agent session for ${slug}, skipping`);
        continue;
      }
    }

    // Send prompt to agent session
    console.log(`[heartbeat] Executing prompt "${prompt.title}" (${prompt.id}) in ${slug}`);
    const sent = sendToAgentSession(slug, prompt.prompt_md, isolated);
    if (sent) {
      // Generate a run ID for tracking
      const runId = createHash('md5').update(`${prompt.id}-${Date.now()}`).digest('hex').substring(0, 16);
      heartbeat.executingProjects[slug] = { promptId: prompt.id, startedAt: new Date().toISOString(), runId };
      // Remove from pending queue
      pendingQueue = pendingQueue.filter(p => p.id !== prompt.id);
      heartbeat.queueDepth = pendingQueue.length;
      // Notify browser to update status and create the agent_run record
      executedPromptIds.push({ promptId: prompt.id, runId, projectId: prompt.project_id } as any);
      // Start output tracking
      startRunTracking(slug, prompt.project_id, prompt.id, prompt.title, runId, isolated);
    }
  }
}

// Prompt IDs that the heartbeat has started executing — browser drains this
let executedPromptIds: any[] = [];

function getHeartbeatStatus() {
  return {
    enabled: heartbeat.enabled,
    intervalMs: heartbeat.intervalMs,
    running: heartbeat.running,
    lastTickAt: heartbeat.lastTickAt,
    executingProjects: heartbeat.executingProjects,
    queueDepth: heartbeat.queueDepth,
    activeRuns: Array.from(activeRuns.entries()).map(([slug, r]) => ({
      slug,
      runId: r.runId,
      promptTitle: r.promptTitle,
      startedAt: r.startedAt,
      outputLength: r.output.length,
      idlePollCount: r.idlePollCount,
    })),
    runTimeoutMs,
  };
}

// ─── PTY helper: attaches to a tmux session ─────────────────

function spawnTmuxAttach(sessionName: string, cwd: string, env: Record<string, string>, cols: number, rows: number, slug = '', isolated = false, workdir?: string | null): Promise<{ socket: net.Socket; pid: number }> {
  return new Promise((resolve, reject) => {
    const socketPath = `/tmp/launchpad-pty-${Date.now()}-${Math.random().toString(36).slice(2)}.sock`;

    // The program the PTY child execs. When NOT isolated this is exactly
    // ['tmux','new-session','-A','-s',<name>,'-c',<cwd>] (byte-for-byte with `main`).
    // When isolated it's ['docker','exec','-it',…,'tmux','new-session','-A',…,'-c','/workspace']
    // — a real interactive PTY into the box's tmux over the Docker API, NO in-container
    // terminal server needed (invariant #1). docker exec -it forwards SIGWINCH so resize works.
    const execArgv = wrapTmux(slug, ['new-session', '-A', '-s', sessionName, '-c', isolated ? boxWorkdir(workdir) : cwd], isolated, { tty: true });

    // The Python PTY helper:
    // 1. Forks a PTY
    // 2. In the child, execs the argv above (tmux directly, or docker exec → box tmux)
    // 3. Bridges the PTY fd over a Unix socket back to Node
    // 4. On disconnect, just closes the socket — tmux session persists
    const helperCode = `
import pty, os, sys, socket, select, struct, signal, fcntl, termios, json

sock_path = sys.argv[1]
session_name = sys.argv[2]
cwd = os.path.expanduser(sys.argv[3])
cols = int(sys.argv[4])
rows = int(sys.argv[5])
exec_argv = json.loads(sys.argv[6])

pid, fd = pty.fork()
if pid == 0:
    os.chdir(cwd)
    os.execvpe(exec_argv[0], exec_argv, dict(os.environ))
    sys.exit(1)

# Set initial window size
winsize = struct.pack('HHHH', rows, cols, 0, 0)
fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)

srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
srv.bind(sock_path)
srv.listen(1)

sys.stdout.write(json.dumps({"pid": pid, "socket": sock_path}) + "\\n")
sys.stdout.flush()

conn, _ = srv.accept()
srv.close()

try:
    while True:
        r, _, _ = select.select([fd, conn], [], [], 1.0)
        if fd in r:
            try:
                data = os.read(fd, 4096)
                if not data:
                    break
                conn.sendall(data)
            except OSError:
                break
        if conn in r:
            try:
                data = conn.recv(4096)
                if not data:
                    break
                if data[:6] == b'RESIZE':
                    parts = data.decode().strip().split()
                    if len(parts) == 3:
                        c, ro = int(parts[1]), int(parts[2])
                        winsize = struct.pack('HHHH', ro, c, 0, 0)
                        fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)
                        os.kill(pid, signal.SIGWINCH)
                else:
                    os.write(fd, data)
            except (OSError, ValueError):
                break
except KeyboardInterrupt:
    pass
finally:
    # Do NOT send SIGHUP — let tmux session persist
    # Just close the socket; the tmux client will detach gracefully
    conn.close()
    try:
        os.unlink(sock_path)
    except:
        pass
`;

    const helper = spawn('python3', ['-c', helperCode, socketPath, sessionName, cwd, String(cols), String(rows), JSON.stringify(execArgv)], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let output = '';
    helper.stdout?.on('data', (data: Buffer) => {
      output += data.toString();
      const lines = output.split('\n');
      for (const line of lines) {
        if (line.trim()) {
          try {
            const info = JSON.parse(line);
            const socket = net.createConnection(info.socket, () => {
              resolve({ socket, pid: info.pid });
            });
            socket.on('error', reject);
            return;
          } catch { /* not JSON yet */ }
        }
      }
    });

    helper.stderr?.on('data', (data: Buffer) => {
      console.error('[terminal] Python helper error:', data.toString().trim());
    });

    helper.on('exit', (code) => {
      reject(new Error(`Helper exited with code ${code}`));
      try { fs.unlinkSync(socketPath); } catch { }
    });

    setTimeout(() => reject(new Error('Timeout waiting for PTY helper')), 5000);
  });
}

// ─── Scanner: filesystem scanning ──────────────────────────

interface FoundFile {
  file_path: string;
  file_name: string;
  content: string;
  size_bytes: number;
  last_modified: string;
  checksum: string;
}

async function findMarkdownFiles(dir: string, rootDir: string): Promise<FoundFile[]> {
  const results: FoundFile[] = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Allow .claude directory for memory files, skip other hidden dirs
        const isAllowedHidden = entry.name === '.claude';
        if ((entry.name.startsWith('.') && !isAllowedHidden) || ['node_modules', 'dist', 'build', '__pycache__', '.next', '.venv', '.git'].includes(entry.name)) continue;
        const sub = await findMarkdownFiles(fullPath, rootDir);
        results.push(...sub);
      } else if (entry.isFile() && (path.extname(entry.name).toLowerCase() === '.md' || entry.name === '.launchpad')) {
        try {
          const content = await readFile(fullPath, 'utf-8');
          const fileStat = await stat(fullPath);
          const checksum = createHash('md5').update(content).digest('hex');
          results.push({
            file_path: path.relative(rootDir, fullPath),
            file_name: path.basename(fullPath),
            content,
            size_bytes: fileStat.size,
            last_modified: fileStat.mtime.toISOString(),
            checksum,
          });
        } catch { /* skip unreadable */ }
      }
    }
  } catch { /* directory not accessible */ }
  return results;
}

// ─── HTTP helpers ──────────────────────────────────────────

function jsonResponse(res: ServerResponse, data: any, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function readBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk: Buffer) => body += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
  });
}

// ─── Live dev-page preview proxy ───────────────────────────
// The web UI (served over https) can't iframe a project's http LAN dev server —
// browsers block it as mixed content. Since this terminal server is already
// reachable over the same https origin the browser trusts (that's how the
// terminal/VS Code tabs talk to it), it reverse-proxies the dev page instead:
//     iframe src = https://<this-host>/preview?target=<base64 http url>
// Subresource requests (absolute /assets/… paths) come back to this origin and
// are re-routed to the same dev server via the Referer's ?target= param, so SPAs
// render without any HTML rewriting. Restricted to loopback/LAN targets so this
// can't be abused as an open proxy.

function isLocalOrPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.localhost')) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  if (a === 127 || a === 10) return true;            // loopback, private
  if (a === 192 && b === 168) return true;           // private
  if (a === 172 && b >= 16 && b <= 31) return true;  // private
  if (a === 169 && b === 254) return true;           // link-local
  return false;
}

function decodeTargetParam(raw: string | null): URL | null {
  if (!raw) return null;
  const candidates: string[] = [];
  try { candidates.push(Buffer.from(raw, 'base64').toString('utf8')); } catch { /* not base64 */ }
  candidates.push(raw);
  for (const c of candidates) {
    try {
      const u = new URL(c);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && isLocalOrPrivateHost(u.hostname)) return u;
    } catch { /* try next */ }
  }
  return null;
}

// Which dev server does this request belong to? Explicit ?target= on /preview,
// else the ?target= carried by the Referer of a subresource/navigation request.
function resolveProxyTarget(req: IncomingMessage, url: URL): URL | null {
  const direct = decodeTargetParam(url.searchParams.get('target'));
  if (direct) return direct;
  const ref = req.headers['referer'] || req.headers['referrer'];
  const refStr = Array.isArray(ref) ? ref[0] : ref;
  if (!refStr) return null;
  try {
    const refUrl = new URL(refStr);
    if (refUrl.pathname === '/preview') return decodeTargetParam(refUrl.searchParams.get('target'));
  } catch { /* ignore */ }
  return null;
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

const PROXY_STRIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
  'content-encoding', 'content-length',
  // frame-blockers — strip so the page is embeddable
  'x-frame-options', 'content-security-policy', 'content-security-policy-report-only',
]);

async function proxyDevServer(req: IncomingMessage, res: ServerResponse, target: URL, fetchPath: string) {
  const targetUrl = target.origin + fetchPath;
  const fwdHeaders: Record<string, string> = {};
  for (const k of ['accept', 'accept-language', 'content-type', 'user-agent', 'range', 'cookie']) {
    const v = req.headers[k];
    if (v) fwdHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  const method = req.method || 'GET';
  const body = method !== 'GET' && method !== 'HEAD' ? await readRawBody(req) : undefined;

  let upstream: Awaited<ReturnType<typeof fetch>>;
  try {
    upstream = await fetch(targetUrl, { method, headers: fwdHeaders, body, redirect: 'follow' });
  } catch (e: any) {
    res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;background:#0a0a0f;color:#e5e7eb;padding:24px"><p>Preview proxy couldn't reach <code>${target.origin}</code>.</p><p style="color:#9ca3af">Is the dev server running there? (${e?.message || 'connection failed'})</p></body>`);
    return;
  }

  const outHeaders: Record<string, string> = {};
  upstream.headers.forEach((val, key) => {
    if (!PROXY_STRIP_HEADERS.has(key.toLowerCase())) outHeaders[key] = val;
  });

  const ct = upstream.headers.get('content-type') || '';
  let buf = Buffer.from(await upstream.arrayBuffer());
  if (ct.includes('text/html')) {
    // Force subresources to send a full Referer so they carry ?target= back here,
    // even if the dev page sets a stricter referrer policy.
    const meta = '<meta name="referrer" content="unsafe-url">';
    const html = buf.toString('utf8');
    buf = Buffer.from(/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + meta) : meta + html, 'utf8');
  }
  outHeaders['content-length'] = String(buf.length);
  res.writeHead(upstream.status, outHeaders);
  res.end(method === 'HEAD' ? undefined : buf);
}

// ─── code-server (browser VSCode) ──────────────────────────
const VSCODE_PORT = parseInt(process.env.VSCODE_PORT || '8443', 10);
const VSCODE_BIND = process.env.VSCODE_BIND || (USE_TLS ? '0.0.0.0' : '127.0.0.1');
const VSCODE_AUTH = process.env.VSCODE_AUTH || 'none';
let codeServerProcess: ReturnType<typeof spawn> | null = null;

function isTcpListening(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (v: boolean) => { if (done) return; done = true; sock.destroy(); resolve(v); };
    sock.setTimeout(500);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    sock.connect(port, host);
  });
}

function findCodeServer(): string | null {
  try {
    const out = execSync('command -v code-server 2>/dev/null', { encoding: 'utf-8' }).trim();
    return out || null;
  } catch { return null; }
}

function startCodeServer(): { ok: boolean; error?: string; pid?: number } {
  const bin = findCodeServer();
  if (!bin) return { ok: false, error: 'code-server is not installed on this machine.' };

  const args = [
    '--bind-addr', `${VSCODE_BIND}:${VSCODE_PORT}`,
    '--auth', VSCODE_AUTH,
    '--disable-telemetry',
    '--disable-update-check',
    '--disable-getting-started-override',
    '--disable-workspace-trust',
  ];
  if (USE_TLS) {
    args.push('--cert', TLS_CERT, '--cert-key', TLS_KEY);
  }

  const env: Record<string, string> = { ...(process.env as Record<string, string>) };
  if (VSCODE_AUTH === 'password' && process.env.VSCODE_PASSWORD) {
    env.PASSWORD = process.env.VSCODE_PASSWORD;
  }

  console.log(`[code-server] starting ${bin} on ${VSCODE_BIND}:${VSCODE_PORT} (auth=${VSCODE_AUTH}, tls=${USE_TLS})`);
  codeServerProcess = spawn(bin, args, { env, stdio: 'pipe', detached: false });
  codeServerProcess.stdout?.on('data', (d: Buffer) => console.log(`[code-server] ${d.toString().trim()}`));
  codeServerProcess.stderr?.on('data', (d: Buffer) => console.error(`[code-server] ${d.toString().trim()}`));
  codeServerProcess.on('exit', (code) => {
    console.log(`[code-server] exited with code ${code}`);
    codeServerProcess = null;
  });
  return { ok: true, pid: codeServerProcess.pid };
}

function vscodeExtensionsFile(): string {
  return path.join(os.homedir(), '.config', 'launchpad', 'vscode-extensions.txt');
}

function readVscodeExtensions(): string[] {
  try {
    const file = vscodeExtensionsFile();
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf-8')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'));
  } catch { return []; }
}

async function installVscodeExtension(extId: string): Promise<{ ok: boolean; output: string; error?: string }> {
  const bin = findCodeServer();
  if (!bin) return { ok: false, output: '', error: 'code-server not installed' };

  // Sanity-check the id so we don't shell-inject. code-server extension ids
  // are publisher.name with optional @version — alphanumerics, hyphen, dot, @.
  if (!/^[\w.@-]+$/.test(extId)) {
    return { ok: false, output: '', error: `invalid extension id: ${extId}` };
  }

  return new Promise((resolve) => {
    const child = spawn(bin, ['--install-extension', extId], { stdio: 'pipe' });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, output: stdout + stderr, error: 'install timed out after 90s' });
    }, 90000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      const output = (stdout + stderr).trim();
      if (code === 0) {
        resolve({ ok: true, output });
      } else {
        resolve({ ok: false, output, error: `exit ${code}` });
      }
    });
    child.on('error', (e: any) => {
      clearTimeout(timer);
      resolve({ ok: false, output: stdout + stderr, error: e.message });
    });
  });
}

// ─── HTTP server ───────────────────────────────────────────

const requestHandler = async (req: IncomingMessage, res: ServerResponse) => {
  // CORS: reflect only allowed origins instead of '*'. Unknown origins get no
  // CORS grant (the browser blocks the response) AND are rejected server-side by
  // the privileged-path gate below.
  const reqOrigin = req.headers['origin'] as string | undefined;
  if (reqOrigin && isOriginAllowed(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Vary', 'Origin');
    // Chrome Private Network Access: a public-origin page contacting a loopback
    // server needs an explicit opt-in here, otherwise both the fetch preflight
    // and the WebSocket upgrade are silently blocked. Only granted to allowed origins.
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-terminal-secret');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // Auth gate for privileged control endpoints. These spawn shells, write
  // files, queue autonomous execution, launch editors, or activate workspaces —
  // they must only be reachable from an allowed browser Origin or with the
  // shared secret. /health and the /preview dev-server proxy (which serves
  // arbitrary iframe subresources without an Origin header) are intentionally
  // excluded.
  const PRIVILEGED_PATHS = [
    '/sessions', '/heartbeat', '/scan-dir', '/discover-dirs', '/write-temp',
    '/workspace', '/export-notes', '/setup-project', '/vscode',
  ];
  const isPrivileged = PRIVILEGED_PATHS.some(p => pathname === p || pathname.startsWith(p + '/'));
  if (isPrivileged && !isTrustedRequest(req)) {
    console.warn(`[auth] rejected ${req.method} ${pathname} from origin=${reqOrigin || '(none)'} — untrusted`);
    return jsonResponse(res, { error: 'Forbidden: untrusted origin or missing terminal credentials' }, 403);
  }

  try {
    // Health check
    if (pathname === '/health') {
      return jsonResponse(res, {
        status: 'ok',
        service: 'marshal-terminal',
        sessions: wss.clients.size,
        heartbeat: getHeartbeatStatus(),
      });
    }

    // Self-identity: which fleet machine is this server running on? The web UI
    // probes https://localhost:<port>/identity to learn which machine the
    // BROWSER is physically on ("machine I'm on" vs "machine the project's code
    // is on") and route project terminals accordingly. Identity is data-driven:
    // the same env the fleet agent registers with, falling back to the OS
    // hostname — nothing deployment-specific is hardcoded. Unprivileged like
    // /health (identifies, controls nothing); CORS above only reflects allowed
    // origins, so foreign pages can't read it from a browser.
    if (pathname === '/identity') {
      return jsonResponse(res, {
        service: 'marshal-terminal',
        machine_hostname: process.env.MACHINE_HOSTNAME || null,
        machine_name: process.env.MACHINE_NAME || null,
        os_hostname: os.hostname(),
      });
    }

    // Live dev-page preview proxy — entry point. The iframe loads
    // /preview?target=<base64 http url>; we serve the proxied dev page so an
    // https marshal tab can embed an http LAN dev server without mixed-content.
    if (pathname === '/preview') {
      const target = resolveProxyTarget(req, url);
      if (!target) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;background:#0a0a0f;color:#e5e7eb;padding:24px">Missing or invalid <code>?target=</code> — expected a loopback/LAN http(s) URL.</body>');
        return;
      }
      return proxyDevServer(req, res, target, (target.pathname || '/') + target.search);
    }

    // ─── Tmux session endpoints ──────────────────────

    // List tmux sessions
    if (req.method === 'GET' && pathname === '/sessions') {
      return jsonResponse(res, listTmuxSessions());
    }

    // Create a tmux session (detached)
    if (req.method === 'POST' && pathname === '/sessions') {
      const body = await readBody(req);
      if (!body.slug || !body.cwd) {
        return jsonResponse(res, { error: 'slug and cwd required' }, 400);
      }
      const iso = await fetchProjectIsolation(body.slug);
      if (iso.isolated) await ensureBoxFor(body.slug, iso.hostPath || body.cwd, iso.mode);
      createTmuxSession(body.slug, body.cwd, iso.isolated, iso.workdir);
      return jsonResponse(res, { created: tmuxSessionName(body.slug) });
    }

    // Kill a tmux session (supports both interactive and agent)
    const sessionMatch = pathname.match(/^\/sessions\/(.+)$/);
    if (req.method === 'DELETE' && sessionMatch) {
      const slug = decodeURIComponent(sessionMatch[1]);
      // Kill must target the box's tmux for an isolated project (invariant #5).
      const { isolated } = await fetchProjectIsolation(slug);
      // Check query param for agent session type
      const sessionType = url.searchParams.get('type');
      if (sessionType === 'agent') {
        const killed = killAgentSession(slug, isolated);
        // Clean up executing state
        delete heartbeat.executingProjects[slug];
        return jsonResponse(res, { killed, session: tmuxAgentSessionName(slug) });
      }
      const killed = killTmuxSession(slug, isolated);
      return jsonResponse(res, { killed, session: tmuxSessionName(slug) });
    }

    // ─── Heartbeat scheduler endpoints ───────────────

    // Get heartbeat status
    if (req.method === 'GET' && pathname === '/heartbeat') {
      return jsonResponse(res, getHeartbeatStatus());
    }

    // Configure heartbeat
    if (req.method === 'POST' && pathname === '/heartbeat/config') {
      const body = await readBody(req);
      if (body.enabled !== undefined) heartbeat.enabled = !!body.enabled;
      if (body.intervalMs !== undefined) {
        heartbeat.intervalMs = Math.max(10000, Math.min(600000, Number(body.intervalMs) || 300000));
        // Restart timer if running
        if (heartbeat.running) {
          stopHeartbeat();
          startHeartbeat();
        }
      }
      // Auto-start/stop based on enabled
      if (heartbeat.enabled && !heartbeat.running) startHeartbeat();
      if (!heartbeat.enabled && heartbeat.running) stopHeartbeat();
      console.log(`[heartbeat] Config updated: enabled=${heartbeat.enabled}, interval=${heartbeat.intervalMs}ms`);
      return jsonResponse(res, getHeartbeatStatus());
    }

    // Push auto-queue from browser
    if (req.method === 'POST' && pathname === '/heartbeat/queue') {
      const body = await readBody(req);
      if (Array.isArray(body.prompts)) {
        pendingQueue = body.prompts;
        heartbeat.queueDepth = pendingQueue.length;
      }
      return jsonResponse(res, { queued: pendingQueue.length });
    }

    // Drain executed prompt IDs (browser calls this to know which to mark as executing)
    if (req.method === 'GET' && pathname === '/heartbeat/executed') {
      const ids = [...executedPromptIds];
      executedPromptIds = [];
      return jsonResponse(res, { promptIds: ids });
    }

    // Clear executing state for a project (when prompt completes/fails)
    if (req.method === 'POST' && pathname === '/heartbeat/clear-executing') {
      const body = await readBody(req);
      if (body.slug) {
        delete heartbeat.executingProjects[body.slug];
        // Also stop run tracking if active
        const run = activeRuns.get(body.slug);
        if (run && run.pollTimer) clearInterval(run.pollTimer);
        activeRuns.delete(body.slug);
        console.log(`[heartbeat] Cleared executing state for ${body.slug}`);
      }
      return jsonResponse(res, getHeartbeatStatus());
    }

    // Drain completed run events (browser polls this)
    if (req.method === 'GET' && pathname === '/heartbeat/completed-runs') {
      const events = [...completedRunEvents];
      completedRunEvents = [];
      return jsonResponse(res, { runs: events });
    }

    // Configure run timeout
    if (req.method === 'POST' && pathname === '/heartbeat/run-timeout') {
      const body = await readBody(req);
      if (body.timeoutMs) {
        runTimeoutMs = Math.max(60000, Math.min(7200000, Number(body.timeoutMs) || DEFAULT_TIMEOUT));
        console.log(`[heartbeat] Run timeout set to ${runTimeoutMs}ms`);
      }
      return jsonResponse(res, { runTimeoutMs });
    }

    // ─── Scanner endpoints (local filesystem only) ─────

    // Scan a directory and return the files (browser handles API calls)
    if (req.method === 'POST' && pathname === '/scan-dir') {
      const body = await readBody(req);
      if (!body.directory) {
        return jsonResponse(res, { error: 'directory required' }, 400);
      }
      // Gate on isolation only: an isolated project must not have its host tree scanned.
      if (body.slug && (await fetchProjectIsolation(body.slug)).isolated) {
        return jsonResponse(res, { error: 'Host-path scan is disabled for isolated projects' }, 403);
      }
      const dir = path.resolve(body.directory);
      if (!isPathAllowed(dir)) {
        return jsonResponse(res, { error: 'Directory access denied' }, 403);
      }
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        return jsonResponse(res, { error: 'Directory not found' }, 404);
      }
      console.log(`[scanner] Scanning directory ${dir}...`);
      const specs = await findMarkdownFiles(dir, dir);
      console.log(`[scanner] Found ${specs.length} markdown files`);
      return jsonResponse(res, { directory: dir, files_found: specs.length, specs });
    }

    // Write content to a temp file (for prompt execution)
    if (req.method === 'POST' && pathname === '/write-temp') {
      const body = await readBody(req);
      if (!body.content) {
        return jsonResponse(res, { error: 'content required' }, 400);
      }
      // Isolated projects write payloads into the box via the agent paths, not here.
      if (body.slug && (await fetchProjectIsolation(body.slug)).isolated) {
        return jsonResponse(res, { error: 'Host temp write is disabled for isolated projects' }, 403);
      }
      const hash = createHash('md5').update(body.content).digest('hex').substring(0, 10);
      const tempPath = `/tmp/lp-prompt-${hash}.md`;
      fs.writeFileSync(tempPath, body.content, 'utf-8');
      return jsonResponse(res, { path: tempPath });
    }

    // Discover project directories (just reads filesystem, no API calls)
    if (req.method === 'POST' && pathname === '/discover-dirs') {
      const body = await readBody(req);
      if (!body.root) {
        return jsonResponse(res, { error: 'root required' }, 400);
      }
      if (body.slug && (await fetchProjectIsolation(body.slug)).isolated) {
        return jsonResponse(res, { error: 'Host-path discovery is disabled for isolated projects' }, 403);
      }
      const rootDir = path.resolve(body.root);
      if (!isPathAllowed(rootDir)) {
        return jsonResponse(res, { error: 'Directory access denied' }, 403);
      }
      console.log(`[scanner] Discovering directories in ${rootDir}...`);
      const discovered = [];
      try {
        const entries = await readdir(rootDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
          const fullPath = path.join(rootDir, entry.name);
          const slug = entry.name.toLowerCase().replace(/[^\w-]/g, '-').replace(/-+/g, '-');
          const mdFiles = await findMarkdownFiles(fullPath, fullPath);
          if (mdFiles.length === 0) continue;
          const specFile = mdFiles.find((f: FoundFile) =>
            /^(readme|spec|specification|design|overview|project)/i.test(f.file_name)
          ) || mdFiles[0];
          discovered.push({
            name: entry.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()),
            slug,
            local_directory: fullPath,
            md_files: mdFiles.length,
            spec_preview: specFile ? specFile.content.substring(0, 200) : null,
            spec_file: specFile?.file_name,
          });
        }
      } catch (e: any) {
        return jsonResponse(res, { error: `Cannot read directory: ${e.message}` }, 500);
      }
      return jsonResponse(res, { root: rootDir, discovered });
    }

    // ─── Workspace activation ──────────────────────────────
    if (pathname === '/workspace/activate' && req.method === 'POST') {
      const body = await readBody(req);
      const config = body.config;
      if (!config) return jsonResponse(res, { error: 'config is required' }, 400);

      try {
        const configJson = JSON.stringify(config).replace(/'/g, "'\\''");
        const scriptPath = path.join(__dirname, 'workspace-manager.ts');
        const result = execSync(`npx tsx ${scriptPath} --activate '${configJson}'`, {
          encoding: 'utf-8',
          timeout: 60000,
          env: { ...process.env, PATH: process.env.PATH },
        });
        const parsed = JSON.parse(result.trim().split('\n').pop() || '{}');
        return jsonResponse(res, parsed);
      } catch (e: any) {
        return jsonResponse(res, { error: e.message }, 500);
      }
    }

    // ─── List apps ──────────────────────────────────────────
    if (pathname === '/workspace/apps' && req.method === 'GET') {
      try {
        const installed = execSync('ls /Applications/ | grep ".app" | sed "s/.app$//"', { encoding: 'utf-8' })
          .trim().split('\n').filter(Boolean);
        return jsonResponse(res, { installed });
      } catch {
        return jsonResponse(res, { installed: [] });
      }
    }

    // ─── Export notes to local directory ──────────────────
    if (pathname === '/export-notes' && req.method === 'POST') {
      const body = await readBody(req);
      const { directory, notes } = body;
      if (!directory || !notes) return jsonResponse(res, { error: 'directory and notes are required' }, 400);
      if (!isPathAllowed(directory)) return jsonResponse(res, { error: 'Directory not allowed' }, 403);

      const notesDir = path.join(directory, '.launchpad-notes');
      try {
        await fs.promises.mkdir(notesDir, { recursive: true });
        let written = 0;
        let skipped = 0;
        for (const note of notes) {
          const filePath = path.join(notesDir, note.fileName);
          // Skip if file exists and has same content
          try {
            const existing = await readFile(filePath, 'utf-8');
            if (existing === note.content) { skipped++; continue; }
          } catch { /* file doesn't exist */ }
          await fs.promises.writeFile(filePath, note.content, 'utf-8');
          written++;
        }
        return jsonResponse(res, { success: true, directory: notesDir, written, skipped, total: notes.length });
      } catch (e: any) {
        return jsonResponse(res, { error: `Failed to write notes: ${e.message}` }, 500);
      }
    }

    // ─── Create project with full git setup ───────────────
    if (pathname === '/setup-project' && req.method === 'POST') {
      const body = await readBody(req);
      const { slug, projectsRoot, studioHost, studioUser } = body;
      if (!slug) return jsonResponse(res, { error: 'slug is required' }, 400);

      const root = projectsRoot || path.join(os.homedir(), 'projects');
      const projectDir = path.join(root, slug);
      // Optional bare-repo host for a self-hosted git remote. When neither the
      // request nor MARSHAL_GIT_HOST configures one, we do local git init only.
      const studio = studioHost || process.env.MARSHAL_GIT_HOST || '';
      const user = studioUser || process.env.MARSHAL_GIT_USER || os.userInfo().username;
      const bareRepoPath = studio ? `${user}@${studio}:git-repos/${slug}.git` : '';
      const steps: string[] = [];
      const errors: string[] = [];

      try {
        // 1. Create local project directory
        if (!fs.existsSync(projectDir)) {
          fs.mkdirSync(projectDir, { recursive: true });
          steps.push(`Created directory: ${projectDir}`);
        } else {
          steps.push(`Directory exists: ${projectDir}`);
        }

        // 2. Init local git repo
        if (!fs.existsSync(path.join(projectDir, '.git'))) {
          execSync('git init', { cwd: projectDir });
          steps.push('Initialized local git repo');
        } else {
          steps.push('Git repo already initialized');
        }

        // 3. Create .gitattributes
        const gitattrs = path.join(projectDir, '.gitattributes');
        if (!fs.existsSync(gitattrs)) {
          fs.writeFileSync(gitattrs, '* text=auto eol=lf\n');
          execSync('git add .gitattributes', { cwd: projectDir });
          steps.push('Created .gitattributes');
        }

        // 4. Create CLAUDE.md placeholder
        const claudeMd = path.join(projectDir, 'CLAUDE.md');
        if (!fs.existsSync(claudeMd)) {
          fs.writeFileSync(claudeMd, `# ${slug}\n\nProject managed by marshal.\n`);
          execSync('git add CLAUDE.md', { cwd: projectDir });
          steps.push('Created CLAUDE.md');
        }

        // 5. Initial commit
        try {
          execSync('git commit -m "Initial project setup via marshal"', { cwd: projectDir });
          steps.push('Created initial commit');
        } catch {
          steps.push('No changes to commit (or already committed)');
        }

        // Remote steps only run when a bare-repo host is configured.
        if (!studio) {
          steps.push('No git remote configured — local repo only. Set MARSHAL_GIT_HOST (or pass studioHost) to auto-create a bare remote, or add your own origin (GitHub etc.).');
          return jsonResponse(res, { success: errors.length === 0, projectDir, remoteUrl: '', steps, errors });
        }

        // 6. Ensure the git host's key is in known_hosts (SSH key distribution)
        try {
          const knownHosts = path.join(os.homedir(), '.ssh', 'known_hosts');
          const existing = fs.existsSync(knownHosts) ? fs.readFileSync(knownHosts, 'utf-8') : '';
          if (!existing.includes(studio)) {
            execSync(`ssh-keyscan -H ${studio} >> ${knownHosts} 2>/dev/null`);
            steps.push(`Added ${studio} to known_hosts`);
          } else {
            steps.push(`${studio} already in known_hosts`);
          }
        } catch (e: any) {
          errors.push(`SSH key scan failed: ${e.message}`);
        }

        // 7. Create bare repo on Studio
        try {
          execSync(`ssh ${user}@${studio} "test -d ~/git-repos/${slug}.git || git init --bare ~/git-repos/${slug}.git"`, { timeout: 15000 });
          steps.push(`Bare repo ready on Studio: ${slug}.git`);
        } catch (e: any) {
          errors.push(`Failed to create bare repo on Studio: ${e.message}`);
        }

        // 8. Add remote origin
        try {
          const existingRemote = execSync('git remote get-url origin 2>/dev/null || echo ""', { cwd: projectDir, encoding: 'utf-8' }).trim();
          if (existingRemote) {
            steps.push(`Remote origin already set: ${existingRemote}`);
          } else {
            execSync(`git remote add origin ${bareRepoPath}`, { cwd: projectDir });
            steps.push(`Added remote: ${bareRepoPath}`);
          }
        } catch (e: any) {
          errors.push(`Failed to add remote: ${e.message}`);
        }

        // 9. Push to remote
        try {
          const branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: projectDir, encoding: 'utf-8' }).trim();
          execSync(`git push -u origin ${branch}`, { cwd: projectDir, timeout: 30000 });
          steps.push(`Pushed to origin/${branch}`);
        } catch (e: any) {
          errors.push(`Push failed: ${e.message}`);
        }

        // 10. Distribute SSH keys to other fleet machines
        // Get fleet machines from the API (if we have a token)
        try {
          const machines = body.machines || [];
          for (const machine of machines) {
            if (machine.ip_address && machine.ip_address !== studio) {
              try {
                // Add Studio's host key to the machine's known_hosts
                execSync(`ssh ${user}@${machine.ip_address} "ssh-keyscan -H ${studio} >> ~/.ssh/known_hosts 2>/dev/null"`, { timeout: 10000 });
                steps.push(`Distributed Studio key to ${machine.display_name || machine.ip_address}`);
              } catch {
                errors.push(`Could not distribute key to ${machine.display_name || machine.ip_address}`);
              }
            }
          }
        } catch { /* no machines to distribute to */ }

        return jsonResponse(res, {
          success: errors.length === 0,
          projectDir,
          remoteUrl: bareRepoPath,
          steps,
          errors,
        });
      } catch (e: any) {
        return jsonResponse(res, { error: e.message, steps, errors }, 500);
      }
    }

    // ─── code-server (browser VSCode) ──────────────────────
    if (req.method === 'GET' && pathname === '/vscode/status') {
      const bin = findCodeServer();
      const running = await isTcpListening(VSCODE_PORT);
      return jsonResponse(res, {
        installed: !!bin,
        binary: bin,
        running,
        port: VSCODE_PORT,
        scheme: USE_TLS ? 'https' : 'http',
        bind: VSCODE_BIND,
        auth: VSCODE_AUTH,
      });
    }

    // Resolve the host URL on which an isolated project's in-box dev server is reachable.
    // Each box forwards its dev ports (3000/5173/8000) to RANDOM free host loopback ports
    // (see runArgs); this returns those live mappings plus a best-guess preview URL — the
    // first app port that's actually listening, else the primary (3000) mapping. The "Show
    // page" preview proxy then targets it. No-op for non-isolated projects (their dev server
    // already runs on the host at the project's local_port — the frontend handles that case).
    if (req.method === 'POST' && pathname === '/isolated/app-url') {
      const body = await readBody(req);
      if (!body.slug) return jsonResponse(res, { error: 'slug required' }, 400);
      const iso = await fetchProjectIsolation(body.slug);
      if (!iso.isolated) return jsonResponse(res, { isolated: false });
      try {
        await ensureBoxFor(body.slug, iso.hostPath || body.folder || '', iso.mode);
      } catch (e: any) {
        return jsonResponse(res, { error: `Failed to start box: ${e.message}` }, 500);
      }
      const ports = boxAppPorts(body.slug); // [{ container, host }], ordered 3000,5173,8000
      let chosen = ports.find(p => p.container === 3000) || ports[0];
      // Prefer a port that's actually serving, so the preview lands on the live dev server.
      for (const p of ports) {
        if (await isTcpListening(p.host)) { chosen = p; break; }
      }
      return jsonResponse(res, {
        isolated: true,
        url: chosen ? `http://127.0.0.1:${chosen.host}` : null,
        ports, // full set so the UI can offer the others
      });
    }

    if (req.method === 'POST' && pathname === '/vscode/launch') {
      const body = await readBody(req);
      const folder = body.folder || '';
      if (!folder) return jsonResponse(res, { error: 'folder required' }, 400);

      // Isolated project: run code-server INSIDE the box (the only in-container web app,
      // invariant #1), published to host loopback on a per-project port. Its file tree is
      // /workspace only — never expose a host-$HOME code-server for an isolated project.
      if (body.slug) {
        const iso = await fetchProjectIsolation(body.slug);
        if (iso.isolated) {
          const idePort = idePortForSlug(body.slug);
          try {
            await ensureBoxFor(body.slug, iso.hostPath || folder, iso.mode, idePort);
            await startBoxVscode(body.slug, true, iso.workdir);
          } catch (e: any) {
            return jsonResponse(res, { error: `Failed to start isolated VS Code: ${e.message}` }, 500);
          }
          for (let i = 0; i < 30; i++) {
            if (await isTcpListening(idePort)) break;
            await new Promise(r => setTimeout(r, 500));
          }
          return jsonResponse(res, { port: idePort, scheme: 'http', auth: 'none', folder: boxWorkdir(iso.workdir), isolated: true });
        }
      }

      const bin = findCodeServer();
      if (!bin) {
        return jsonResponse(res, {
          error: 'code-server not installed',
          install_hint: 'macOS: brew install code-server  |  Linux/WSL: curl -fsSL https://code-server.dev/install.sh | sh',
        }, 503);
      }

      // Reuse an already-running instance — code-server is a singleton per
      // machine; the iframe just navigates to a new ?folder= URL to switch.
      let running = await isTcpListening(VSCODE_PORT);
      if (!running) {
        const result = startCodeServer();
        if (!result.ok) return jsonResponse(res, { error: result.error }, 500);
        for (let i = 0; i < 30; i++) {
          await new Promise(r => setTimeout(r, 500));
          if (await isTcpListening(VSCODE_PORT)) { running = true; break; }
        }
        if (!running) {
          return jsonResponse(res, { error: 'code-server failed to start within 15s (check terminal-server logs)' }, 500);
        }
      }

      return jsonResponse(res, {
        port: VSCODE_PORT,
        scheme: USE_TLS ? 'https' : 'http',
        auth: VSCODE_AUTH,
        folder,
      });
    }

    if (req.method === 'GET' && pathname === '/vscode/extensions-list') {
      const file = vscodeExtensionsFile();
      const exists = fs.existsSync(file);
      return jsonResponse(res, {
        file,
        exists,
        extensions: readVscodeExtensions(),
      });
    }

    if (req.method === 'POST' && pathname === '/vscode/install-extensions') {
      const body = await readBody(req);
      const bin = findCodeServer();
      if (!bin) {
        return jsonResponse(res, {
          error: 'code-server not installed',
          install_hint: 'macOS: brew install code-server  |  Linux/WSL: curl -fsSL https://code-server.dev/install.sh | sh',
        }, 503);
      }

      const fileExtensions = readVscodeExtensions();
      const requested = Array.isArray(body.extensions) && body.extensions.length > 0
        ? body.extensions.map((s: any) => String(s).trim()).filter(Boolean)
        : fileExtensions;

      if (requested.length === 0) {
        return jsonResponse(res, {
          error: 'no extensions to install',
          hint: `Create ${vscodeExtensionsFile()} with one extension id per line (e.g. dbaeumer.vscode-eslint), or POST {"extensions": ["..."]}.`,
          file: vscodeExtensionsFile(),
        }, 400);
      }

      console.log(`[code-server] installing ${requested.length} extension(s)`);
      const results: Array<{ extension: string; ok: boolean; output: string; error?: string }> = [];
      for (const ext of requested) {
        const result = await installVscodeExtension(ext);
        results.push({ extension: ext, ...result });
        console.log(`[code-server] ${ext} → ${result.ok ? 'ok' : `FAIL (${result.error})`}`);
        // Polite delay so we don't hammer open-vsx and trigger 429s.
        await new Promise(r => setTimeout(r, 800));
      }

      return jsonResponse(res, {
        file: vscodeExtensionsFile(),
        source: Array.isArray(body.extensions) && body.extensions.length > 0 ? 'body' : 'file',
        total: requested.length,
        ok: results.filter(r => r.ok).length,
        failed: results.filter(r => !r.ok).length,
        results,
      });
    }

    // Preview proxy fall-through: an unknown path requested by a /preview page
    // (its absolute /assets/… subresources, client-side route fetches, etc.) is
    // routed to the same dev server, identified via the Referer's ?target=.
    {
      const proxyTarget = resolveProxyTarget(req, url);
      if (proxyTarget) {
        return proxyDevServer(req, res, proxyTarget, pathname + url.search);
      }
    }

    jsonResponse(res, { error: 'Not found' }, 404);
  } catch (e: any) {
    console.error('[server] Error:', e.message);
    jsonResponse(res, { error: e.message }, 500);
  }
};

const server = USE_TLS
  ? createHttpsServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, requestHandler)
  : createHttpServer(requestHandler);

// ─── WebSocket server (two-phase: ready → attach) ──────────

const wss = new WebSocketServer({ server });

wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
  if (wss.clients.size > 10) {
    ws.send(JSON.stringify({ type: 'error', message: 'Too many connections' }));
    ws.close();
    return;
  }

  // Origin allowlist for the WS upgrade: a malicious web page the user visits
  // cannot forge its Origin, so reject any browser connection from a disallowed
  // origin outright. Connections that carry no Origin (native clients) proceed to
  // the message layer, where the restricted path still requires a valid ticket
  // and the trusted full-attach path requires `wsTrusted` (below).
  const wsOrigin = req.headers['origin'] as string | undefined;
  if (wsOrigin && !isOriginAllowed(wsOrigin)) {
    console.warn(`[auth] rejected WS connection from origin=${wsOrigin} — not allowed`);
    ws.send(JSON.stringify({ type: 'error', message: 'Origin not allowed' }));
    ws.close();
    return;
  }
  // Trusted for full (raw pty) attach: allowed Origin OR the shared secret. The
  // restricted member path does NOT need this — it authenticates via its ticket.
  const wsTrusted = isTrustedRequest(req);

  console.log(`[terminal] New WS connection (${wss.clients.size} total)`);

  const cleanEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v != null) cleanEnv[k] = v;
  }
  cleanEnv.TERM = 'xterm-256color';
  cleanEnv.COLORTERM = 'truecolor';

  let ptySocket: net.Socket | null = null;
  let currentSession: string | null = null;
  // Restricted (member) mode: command-only, guardrailed, no raw pty writes.
  let restricted = false;
  let restrictedSlug: string | null = null;

  async function attachToSession(slug: string, rawCwd: string, cols: number, rows: number, skipPermissions?: boolean, sessionType?: string, cliCommand?: string, agent?: string, suppressLaunch?: boolean, iso: IsolationInfo = { isolated: false, mode: 'userspace' }) {
    const cwd = rawCwd === '~' || rawCwd.startsWith('~/') ? rawCwd.replace('~', os.homedir()) : rawCwd;
    // Detach from current session if any
    if (ptySocket) {
      ptySocket.removeAllListeners();
      ptySocket.destroy();
      ptySocket = null;
    }

    const isAgent = sessionType === 'agent';
    const isBoard = sessionType === 'board';
    const sessionName = isBoard ? `lp-board-${slug}` : isAgent ? tmuxAgentSessionName(slug) : tmuxSessionName(slug);

    // Isolated projects: bring up the box before any tmux verb. The PTY then attaches
    // via `docker exec -it … tmux new-session -A` (invariant #1/#5). NO-OP otherwise.
    if (iso.isolated) {
      try {
        await ensureBoxFor(slug, iso.hostPath || cwd, iso.mode, undefined, iso.shareCreds);
      } catch (err: any) {
        ws.send(JSON.stringify({ type: 'error', message: `Failed to start isolated container: ${err.message}` }));
        return;
      }
    }

    // Check if session already exists (to decide whether to auto-launch CLI)
    let isNewSession = false;
    try {
      execSync(wrapTmuxShell(slug, `tmux has-session -t ${sessionName} 2>/dev/null`, iso.isolated));
    } catch {
      isNewSession = true;
    }

    const launchLabel = isBoard ? ` [board → ${cliCommand || 'shell'}]` : isAgent ? ` [agent → ${agent || 'claude'}]` : '';
    console.log(`[terminal] Attaching to tmux session: ${sessionName} (${cwd})${iso.isolated ? ` (box ${slug})` : ''}${isNewSession ? ` [new${launchLabel}]` : ''}`);

    try {
      const pty = await spawnTmuxAttach(sessionName, cwd, cleanEnv, cols || 120, rows || 30, slug, iso.isolated, iso.workdir);
      ptySocket = pty.socket;
      currentSession = isBoard ? `board:${slug}` : isAgent ? `agent:${slug}` : slug;

      // Auto-launch CLI in new sessions. We do this in two waves:
      //   1. ~800ms in: send a bare Enter to dismiss any shell-init prompts
      //      (notably oh-my-zsh's "Would you like to update? [Y/n]" which
      //      otherwise consumes the leading char of our launch command).
      //   2. ~1800ms in: write the actual launch command.
      // The longer total delay also gives slow shell rcs (zsh-ai, plugins,
      // direnv, etc.) time to finish before we paste a command.
      if (isNewSession && !suppressLaunch) {
        setTimeout(() => { if (ptySocket) ptySocket.write('\r'); }, 800);
        setTimeout(() => {
          if (!ptySocket) return;
          let cmd: string;
          if (isBoard && cliCommand) {
            cmd = cliCommand + '\n';
          } else if (isBoard) {
            cmd = '';
          } else if (isAgent) {
            // Autonomous agent sessions: always skip permission prompts.
            // An explicit cliCommand (e.g. a board agent's own launcher, or an
            // `ollama run <model>` from the multi-agent picker) wins over the
            // provider default so extra agents can launch exactly as configured.
            cmd = (cliCommand || agentLaunchCommand(agent, true)) + '\n';
          } else {
            // Shell mode also honors the project's default_agent — opening a
            // gemini-driven project should land you in agy (Antigravity CLI),
            // not claude. skipPermissions applies per-provider (claude & gemini/agy:
            // --dangerously-skip-permissions, codex: --full-auto).
            cmd = agentLaunchCommand(agent, !!skipPermissions) + '\n';
          }
          if (cmd) ptySocket.write(cmd);
        }, 1800);
      }

      // PTY output -> websocket
      ptySocket.on('data', (data: Buffer) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'output', data: data.toString() }));
        }
      });

      ptySocket.on('end', () => {
        console.log(`[terminal] PTY ended for session ${sessionName}`);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'session-detached', session: slug }));
        }
        ptySocket = null;
        currentSession = null;
      });

      ptySocket.on('error', (err) => {
        console.error(`[terminal] PTY error for ${sessionName}:`, err.message);
      });

      ws.send(JSON.stringify({ type: 'session-attached', session: isBoard ? `board:${slug}` : isAgent ? `agent:${slug}` : slug, cwd, sessionType: isBoard ? 'board' : isAgent ? 'agent' : 'interactive', isNew: isNewSession }));
    } catch (err: any) {
      console.error(`[terminal] Failed to attach to ${sessionName}:`, err.message);
      ws.send(JSON.stringify({ type: 'error', message: `Failed to attach: ${err.message}` }));
    }
  }

  // Handle messages
  ws.on('message', (raw: Buffer) => {
    try {
      const msg = JSON.parse(raw.toString());

      switch (msg.type) {
        case 'attach':
          // Restricted member attach: { type:'attach', mode:'restricted', ticket, slug, cwd, cols, rows }.
          // The ticket is verified server-side; only the interactive session is
          // reachable, the agent is NOT auto-launched (plain shell), and input
          // must come through the guardrailed 'command' message below.
          if (msg.mode === 'restricted') {
            const t = verifyWebTerminalTicket(msg.ticket);
            if (!t) {
              ws.send(JSON.stringify({ type: 'error', message: 'Invalid or expired web-terminal ticket' }));
              ws.close();
              break;
            }
            if (msg.slug && msg.slug !== t.slug) {
              ws.send(JSON.stringify({ type: 'error', message: 'Ticket does not match requested project' }));
              ws.close();
              break;
            }
            const rcwd = typeof msg.cwd === 'string' ? msg.cwd : os.homedir();
            const expandedCwd = rcwd === '~' || rcwd.startsWith('~/') ? rcwd.replace('~', os.homedir()) : rcwd;
            if (!isPathAllowed(expandedCwd)) {
              ws.send(JSON.stringify({ type: 'error', message: 'Working directory not allowed' }));
              ws.close();
              break;
            }
            restricted = true;
            restrictedSlug = t.slug;
            // Isolation is taken from the signed ticket (authoritative for members —
            // they cannot disable their own sandbox via the WS payload, invariant #3).
            resolveIsolation(t.slug, t).then(iso =>
              attachToSession(t.slug, expandedCwd, msg.cols, msg.rows, false, undefined, undefined, undefined, true, iso),
            );
            break;
          }
          // Attach to a tmux session: { type: 'attach', slug: 'my-project', cwd: '/path/to/dir', cols: 120, rows: 30, skipPermissions: true, sessionType: 'agent'|'board', cliCommand: 'gemini', agent: 'claude'|'codex'|'gemini' }
          // Full attach hands out a raw pty running as the host user — only for
          // trusted connections (allowed Origin or shared secret).
          if (!wsTrusted) {
            ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
            ws.close();
            break;
          }
          if (msg.slug && msg.cwd) {
            // Trusted (superuser) full attach: raw pty as the host user with all
            // provider keys in env — require a trusted connection (allowed Origin
            // or the shared secret). This is the fix for the zero-auth full-attach.
            if (!wsTrusted) {
              ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized: full terminal attach requires a trusted origin or terminal credentials' }));
              ws.close();
              break;
            }
            // Trusted (superuser) full attach: resolve isolation from authoritative API config.
            fetchProjectIsolation(msg.slug).then(iso =>
              attachToSession(msg.slug, msg.cwd, msg.cols, msg.rows, msg.skipPermissions, msg.sessionType, msg.cliCommand, msg.agent, false, iso),
            );
          } else {
            ws.send(JSON.stringify({ type: 'error', message: 'slug and cwd required for attach' }));
          }
          break;

        case 'switch-session':
          // Restricted clients are pinned to their ticketed session.
          if (restricted) { ws.send(JSON.stringify({ type: 'error', message: 'Not permitted in restricted mode' })); break; }
          if (!wsTrusted) { ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' })); ws.close(); break; }
          // Switch to a different tmux session
          if (!wsTrusted) { ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' })); ws.close(); break; }
          if (msg.slug && msg.cwd) {
            fetchProjectIsolation(msg.slug).then(iso =>
              attachToSession(msg.slug, msg.cwd, msg.cols, msg.rows, msg.skipPermissions, msg.sessionType, msg.cliCommand, msg.agent, false, iso),
            );
          }
          break;

        case 'input':
          // Raw keystrokes are never accepted from restricted clients — they
          // must use the guardrailed 'command' message instead.
          if (restricted) { ws.send(JSON.stringify({ type: 'blocked', message: 'Raw input is disabled. Type a command and press Enter.' })); break; }
          ptySocket?.write(msg.data);
          break;

        case 'command': {
          // Guardrailed single-line command from a restricted member session.
          if (!restricted) { ws.send(JSON.stringify({ type: 'error', message: "'command' is only valid in restricted mode" })); break; }
          if (!ptySocket) { ws.send(JSON.stringify({ type: 'error', message: 'Not attached to a session yet' })); break; }
          const verdict = sanitizeMemberCommand(msg.data);
          if (!verdict.ok) {
            ws.send(JSON.stringify({ type: 'blocked', message: verdict.reason }));
            break;
          }
          ptySocket.write(verdict.cmd + '\r');
          break;
        }

        case 'resize':
          if (msg.cols && msg.rows && ptySocket) {
            ptySocket.write(`RESIZE ${msg.cols} ${msg.rows}\n`);
          }
          break;

        case 'kill-session': {
          if (restricted) { ws.send(JSON.stringify({ type: 'error', message: 'Not permitted in restricted mode' })); break; }
          if (!wsTrusted) { ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' })); ws.close(); break; }
          const isBoard = msg.sessionType === 'board';
          const killName = isBoard ? `lp-board-${msg.slug}` : msg.sessionType === 'agent' ? tmuxAgentSessionName(msg.slug) : tmuxSessionName(msg.slug);
          // Kill must target the box's tmux for an isolated project (invariant #5).
          fetchProjectIsolation(msg.slug).then(({ isolated }) => {
            try {
              execSync(wrapTmuxShell(msg.slug, `tmux kill-session -t ${killName} 2>/dev/null`, isolated));
              console.log(`[terminal] Killed session ${killName}`);
            } catch { /* already gone */ }
            ws.send(JSON.stringify({ type: 'session-killed', slug: msg.slug }));
          });
          break;
        }

        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;

        case 'write-brief': {
          if (restricted) { ws.send(JSON.stringify({ type: 'error', message: 'Not permitted in restricted mode' })); break; }
          if (!wsTrusted) { ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' })); ws.close(); break; }
          // Browser has already fetched the compressed agent brief from the app
          // and is asking us to persist it into the project's working tree so
          // the agent CLI can read it instead of re-scanning the repo.
          // Payload: { type: 'write-brief', cwd, brief, hash, agent, slug? }
          const { cwd: rawBriefCwd, brief, hash, agent, slug } = msg;
          if (typeof rawBriefCwd !== 'string' || typeof brief !== 'string' || typeof hash !== 'string' || typeof agent !== 'string') {
            ws.send(JSON.stringify({ type: 'brief-error', message: 'cwd, brief, hash, agent required' }));
            break;
          }
          const briefCwd = rawBriefCwd === '~' || rawBriefCwd.startsWith('~/') ? rawBriefCwd.replace('~', os.homedir()) : rawBriefCwd;
          if (!isPathAllowed(briefCwd)) {
            ws.send(JSON.stringify({ type: 'brief-error', message: `path not allowed: ${briefCwd}` }));
            break;
          }
          // Resolve isolation so the brief carries the sandbox preamble for isolated projects.
          // The brief lands in the project tree (= /workspace inside the box), so the in-box
          // agent reads it directly.
          fetchProjectIsolation(slug || '').then(iso =>
          writeProjectBrief({ cwd: briefCwd, brief, hash, agent: agent.toLowerCase() as AgentKind, slug, isolated: iso.isolated, isolationMode: iso.mode })
            .then(result => {
              console.log(`[brief] ${slug || '?'} (${agent}) → ${result.briefPath} [${result.reason}]`);
              ws.send(JSON.stringify({
                type: 'brief-written',
                slug,
                agent,
                briefPath: result.briefPath,
                conventionPath: result.conventionPath,
                reason: result.reason,
                written: result.written,
              }));
            })
            .catch(err => {
              console.error(`[brief] failed for ${slug || '?'}:`, err.message);
              ws.send(JSON.stringify({ type: 'brief-error', message: err.message, slug }));
            }),
          );
          break;
        }
      }
    } catch {
      // Unparseable frame: treat as raw input for normal clients only. Restricted
      // members must never reach the pty except via a sanitized 'command'.
      if (!restricted) ptySocket?.write(raw.toString());
    }
  });

  ws.on('close', () => {
    console.log(`[terminal] WS closed (${wss.clients.size} remaining). Session ${currentSession || 'none'} persists in tmux.`);
    // Just destroy the PTY socket — tmux session keeps running
    if (ptySocket) {
      ptySocket.removeAllListeners();
      ptySocket.destroy();
      ptySocket = null;
    }
  });

  ws.on('error', (err) => {
    console.error('[terminal] WS error:', err.message);
    if (ptySocket) {
      ptySocket.removeAllListeners();
      ptySocket.destroy();
      ptySocket = null;
    }
  });

  // Send ready — client should respond with 'attach'
  ws.send(JSON.stringify({ type: 'ready', sessions: listTmuxSessions() }));
});

const BIND_HOST = process.env.TERMINAL_HOST || (USE_TLS ? '0.0.0.0' : '127.0.0.1');
const PROTO = USE_TLS ? 'https' : 'http';
const WS_PROTO = USE_TLS ? 'wss' : 'ws';

server.listen(PORT, BIND_HOST, () => {
  console.log(`\n  marshal Local Server running on ${PROTO}://${BIND_HOST}:${PORT}${USE_TLS ? ' (TLS)' : ''}`);
  console.log('  Services: Terminal (tmux sessions) + Project Scanner + Heartbeat Scheduler');
  console.log('  Endpoints:');
  console.log(`    WS   ${WS_PROTO}://${BIND_HOST}:${PORT}            — terminal (tmux attach)`);
  console.log(`    GET  /health                            — health check`);
  console.log(`    GET  /sessions                          — list tmux sessions`);
  console.log(`    POST /sessions                          — create tmux session`);
  console.log(`    DEL  /sessions/:slug                    — kill tmux session`);
  console.log(`    GET  /heartbeat                         — heartbeat status`);
  console.log(`    POST /heartbeat/config                  — configure heartbeat`);
  console.log(`    POST /heartbeat/queue                   — push auto-queue`);
  console.log(`    GET  /heartbeat/executed                — drain executed prompt IDs`);
  console.log(`    POST /heartbeat/clear-executing         — clear executing state`);
  console.log(`    POST /scan-dir                          — scan directory for .md files`);
  console.log(`    POST /discover-dirs                     — discover project directories`);
  console.log(`    POST /write-temp                        — write prompt to temp file`);
  console.log(`    GET  /vscode/status                     — code-server install + running status`);
  console.log(`    POST /vscode/launch                     — start code-server (singleton) and return URL parts`);
  console.log(`    GET  /vscode/extensions-list            — read ~/.config/launchpad/vscode-extensions.txt`);
  console.log(`    POST /vscode/install-extensions         — install every extension in the list (or body.extensions)\n`);
});
