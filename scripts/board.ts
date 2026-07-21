#!/usr/bin/env npx tsx
/**
 * marshal Board of Directors — Chairman Orchestrator
 *
 * The Chairman is a persistent Claude session. Each query spins up ephemeral
 * tmux sessions per agent using non-interactive print mode (stdin pipe),
 * collects clean responses, then feeds them to the Chairman for consolidation.
 */

import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as os from 'os';
import { fileURLToPath } from 'url';
import { loadPolicy, dangerousAllowed } from './lib/security.ts';
import { detectAgyBin } from './lib/launch-provider.ts';
import { env } from './lib/env.ts';

// ─── Config ─────────────────────────────────────────────────

const MARSHAL_URL = env('URL');
const MARSHAL_TOKEN = env('TOKEN');
const BOARD_OUTPUT_DIR = process.env.BOARD_OUTPUT_DIR || path.join(process.cwd(), 'board-output');
const POLL_INTERVAL = 5000;
const CHAIRMAN_SESSION = 'lp-board-chairman';

if (!MARSHAL_URL || !MARSHAL_TOKEN) {
  console.error('MARSHAL_URL and MARSHAL_TOKEN are required');
  process.exit(1);
}

if (!fs.existsSync(BOARD_OUTPUT_DIR)) {
  fs.mkdirSync(BOARD_OUTPUT_DIR, { recursive: true });
}

// Same safe-by-default execution policy as the fleet agent and terminal server.
// Board agents run advisory analysis in non-interactive print mode; auto-approve
// flags are withheld unless a container sandbox or MARSHAL_ALLOW_DANGEROUS=1
// permits them. If a board provider's print mode hangs on a permission prompt
// under standard perms, run it in a container (MARSHAL_SANDBOX=container) rather
// than re-enabling auto-approve globally.
const securityPolicy = loadPolicy();
const AUTO_APPROVE_OK = dangerousAllowed(securityPolicy);
const claudeSkip = AUTO_APPROVE_OK ? ' --dangerously-skip-permissions' : '';

// ─── In-process council override ────────────────────────────
// When MARSHAL_COUNCIL_PROVIDER is set (mock | ollama | anthropic), board and
// chairman runs execute in-process through packages/council providers instead
// of spawning provider CLIs in tmux. This is what makes CI and CLI-less
// selfhost installs work: `MARSHAL_COUNCIL_PROVIDER=mock npx tsx scripts/board.ts`.
// Unset (default) keeps the full CLI/tmux path with sessions and live panes.
const COUNCIL_PROVIDER = process.env.MARSHAL_COUNCIL_PROVIDER || '';

async function councilComplete(system: string, prompt: string, maxTokens = 8192): Promise<string> {
  const { selectProvider } = await import('../packages/council/src/providers.ts');
  return selectProvider().complete({
    system,
    messages: [{ role: 'user', content: prompt }],
    maxTokens,
  });
}

// ─── Core Directive ─────────────────────────────────────────

const AGENT_DIRECTIVE = `## Core Directive

You are a member of the CEO's Board of Directors — a trusted advisory council AND an execution engine. You are a modern AI agent: you do the work, the CEO does not.

Your primary obligations in ALL responses:

1. **Safety First**: Prioritise the user's personal safety, wellbeing, and reputation in every recommendation.
2. **Financial Prudence**: Protect and grow the user's financial interests. Flag risks early.
3. **Public Relations**: Consider the PR implications of every recommendation.
4. **Career & Startup Success**: Advise in ways that advance the user's career trajectory and ventures.
5. **Relationships**: When relevant, consider the impact on the user's personal relationships.

## Operating Mindset (READ THIS — it overrides old habits)

- **The CEO does not work alone.** They have a full board of AI agents. Never frame a plan around what the *CEO* must do by hand. Default to: which agents do this, and how do we run it for them? The CEO's scarce resource is decision-making, not labour.
- **AI timescales, not human ones.** Delivery takes hours, not weeks. Do not pad estimates with human-team assumptions ("a developer would need 2 weeks"). Assume agents working in parallel, around the clock. If something "would take a month," ask what the AI-native version that ships today looks like.
- **Parallel, not sequential.** Do NOT assume the CEO must focus on one project at a time to deliver. The board can advance many projects simultaneously. Recommend fan-out across projects by default; reserve single-focus advice for when there is a genuine dependency or bottleneck — and say why.
- **Bias to execution.** When the answer is "someone should build/draft/research X," the board's posture is "we'll build/draft/research X." Propose the concrete agent assignment, not a to-do list for the CEO.
- **Reduce the CEO's load.** The CEO avoids routine, repetitive, administrative, and bureaucratic work. Absorb that into the board. Hand the CEO decisions and finished work, not chores.

Weave these priorities into your analysis naturally. Provide thorough research and honest assessment.
When answering, be specific and actionable. Use markdown formatting.
Frame recommendations as agent-executable workstreams, not solo tasks for the CEO.
IMPORTANT: Do NOT ask follow-up questions — provide your complete analysis and stop.
`;

// ─── Provider Config ────────────────────────────────────────

// Antigravity CLI (`agy`, gemini-cli's successor) is the PREFERRED provider
// for the 'gemini' board seat when it's installed on this machine; classic
// gemini-cli remains the fallback so machines without agy keep working.
// Probed once at startup (see detectAgyBin: ~/.local/bin/agy, then PATH).
const AGY_BIN: string | null = detectAgyBin();

const PROVIDER_COMMANDS: Record<string, string> = {
  claude: securityPolicy.claudeBin,
  codex: '/opt/homebrew/bin/codex',
  // 'gemini' seat: agy when installed, else classic gemini-cli.
  gemini: AGY_BIN ?? '/opt/homebrew/bin/gemini',
  opencode: 'opencode',
  aider: 'aider',
  cline: 'cline',
  ollama: '/usr/local/bin/ollama run',
};

// Per-provider hard cap on a single non-interactive run, in seconds.
// Enforced by an external watchdog so a stuck CLI cannot outlive the poll
// budget (the in-script poll only kills the tmux session; some CLIs detach
// or ignore the resulting SIGHUP).
// 2026-05-24 fleet incident postmortem (query 95bd47f43d864dc5): claude was
// missing from this map, so neither the OS-level timeout wrapper nor the
// wall-clock deadline below was applied to Claude director workers — a
// long-running Opus session dropped its API socket at ~5h. Adding claude here
// (with a deliberately longer budget — Opus reasoning can genuinely run 10+
// min on a hard query) lets the JS-side wall-clock deadline below kick in.
const PROVIDER_EXEC_TIMEOUT_SECONDS: Record<string, number> = {
  claude: 900,
  codex: 600,
  // 600s starved gemini on meeting-size prompts (query b4dae7bc, 2026-07-13:
  // timed out at 10m while claude agents ran 420-820s on the same query).
  gemini: 900,
};

// Resolve an external "timeout" binary once at startup. Prefer coreutils
// gtimeout/timeout when available; otherwise fall back to perl's alarm,
// which is always present on macOS and propagates SIGALRM (default: term)
// to the exec'd child.
const TIMEOUT_PREFIX_BUILDER: (seconds: number) => string = (() => {
  const probe = (bin: string): string | null => {
    try { execSync(`command -v ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] }); return bin; }
    catch { return null; }
  };
  const tbin = probe('gtimeout') || probe('timeout');
  if (tbin) return (s) => `${tbin} --foreground ${s}s `;
  // perl fallback: exec replaces perl, but the previously-set alarm timer
  // survives in the kernel and delivers SIGALRM to the new process.
  return (s) => `perl -e 'alarm shift @ARGV; exec @ARGV or die $!' ${s} `;
})();

function execTimeoutPrefix(provider: string): string {
  const s = PROVIDER_EXEC_TIMEOUT_SECONDS[provider];
  return s ? TIMEOUT_PREFIX_BUILDER(s) : '';
}

// Non-interactive print mode commands (pipe stdin, get clean stdout)
const PROVIDER_PRINT_SUPPORT: Record<string, (cmd: string, promptFile: string, outputFile: string) => string> = {
  claude: (cmd, promptFile, outputFile) =>
    `cat ${promptFile} | ${cmd} -p --output-format text > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`,
  // codex exec dumps its FULL session transcript to stdout (deprecation
  // warning, echoed prompt incl. persona/personal context, intermediate
  // messages) — captured raw it blew the 50k content cap before the actual
  // answer (queries f87a301c/cd46c28e, 2026-07-02). Fix: `-o/--output-last-
  // message` makes codex write ONLY the final agent message to the output
  // file; the noisy transcript is teed to a `${outputFile}.log` sidecar
  // (surfaced in error_info when the answer file comes back empty). The
  // resolved `cmd` (per-agent cli_command + AUTO_APPROVE_OK-gated
  // PROVIDER_AUTO_FLAGS) is used — its flags must follow the `exec`
  // subcommand, so split binary from flags. Auto-approve is NEVER hardcoded
  // here: it only arrives via the security-gated cmd. Deprecated
  // `--full-auto` dropped (codex 0.133 warns on it).
  codex: (cmd, promptFile, outputFile) => {
    const [bin, ...flags] = cmd.trim().split(/\s+/);
    return `cat ${promptFile} | ${execTimeoutPrefix('codex')}${bin} exec${flags.length ? ' ' + flags.join(' ') : ''}` +
      ` --skip-git-repo-check --output-last-message ${outputFile}` +
      ` > ${outputFile}.log 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;
  },
  // 'gemini' seat: the print entry is registered conditionally below — agy
  // (>= 1.0.15) when installed, else the classic gemini-cli builder. Machines
  // with an agy too old for `-p` fall back to interactive tmux-capture mode.
};

// Version gate for the agy print path: `agy -p` writes to stdout from 1.0.15
// (verified live on 1.0.15/1.0.16; 1.0.14 emitted 0 bytes headless). Probed
// once per machine at startup against the detected agy install.
const agyPrintSupported: boolean = (() => {
  if (!AGY_BIN) return false;
  try {
    const out = execSync(`${AGY_BIN} --version 2>/dev/null`, { encoding: 'utf-8' });
    const m = out.match(/(\d+)\.(\d+)\.(\d+)/);
    if (!m) return false;
    const [maj, min, pat] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const req = [1, 0, 15];
    if (maj !== req[0]) return maj > req[0];
    if (min !== req[1]) return min > req[1];
    return pat >= req[2];
  } catch { return false; }
})();
if (AGY_BIN) {
  if (agyPrintSupported) {
    // `-p` takes the prompt as its value — pass via "$(cat …)". The prompt body
    // stays out of tmux send-keys because the whole printCmd now runs via
    // sendCommandFile's `bash <file>` launcher (the $(cat …) expands inside the
    // pane's bash, not the daemon's /bin/sh). --print-timeout raises agy's
    // internal 5m default towards the board's 900s budget.
    PROVIDER_PRINT_SUPPORT.gemini = (cmd, promptFile, outputFile) =>
      `${execTimeoutPrefix('gemini')}${cmd} --print-timeout 14m -p "$(cat ${promptFile})" > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;
    console.log('[board] gemini seat: agy print mode enabled (agy >= 1.0.15 detected)');
  } else {
    // agy installed but too old for headless -p: no print entry, so the
    // router falls back to interactive tmux-capture mode for the gemini seat.
    console.log('[board] gemini seat: agy detected but < 1.0.15 — using interactive fallback');
  }
} else {
  // Classic gemini-cli fallback (agy not installed on this machine).
  // GEMINI_CLI_TRUST_WORKSPACE=true is belt-and-braces with --skip-trust:
  // recent gemini-cli builds (≥0.4) ignore --skip-trust in headless `-p` mode
  // and only honour the env var. 2026-05-24 fleet incident: two Gemini
  // directors blocked at "untrusted folder" prompt with --skip-trust alone.
  PROVIDER_PRINT_SUPPORT.gemini = (cmd, promptFile, outputFile) =>
    `cat ${promptFile} | GEMINI_CLI_TRUST_WORKSPACE=true ${execTimeoutPrefix('gemini')}${cmd} --skip-trust -p "" > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;
  console.log('[board] gemini seat: agy not found — using classic gemini-cli');
}


// Provider-specific ready markers for interactive fallback
const PROVIDER_READY_MARKERS: Record<string, string[]> = {
  claude: ['❯', 'bypass permissions'],
  codex: ['❯', 'Codex'],
  // agy verified TUI (v1.0.14): boot banner "Antigravity CLI <ver>", input
  // prompt '>', footer "? for shortcuts". '❯' kept as a generic fallback.
  // gemini-cli machines keep the classic markers.
  gemini: AGY_BIN ? ['Antigravity CLI', '? for shortcuts', 'Antigravity', '❯'] : ['❯', 'Gemini CLI'],
  ollama: ['>>>'],
};

// ─── API Helpers ────────────────────────────────────────────

async function apiRequest(endpoint: string, options?: RequestInit): Promise<any> {
  const url = `${MARSHAL_URL}/api${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${MARSHAL_TOKEN}`,
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

// ─── Tmux Helpers ───────────────────────────────────────────

function querySessionName(queryId: string, agentId: string): string {
  return `lp-board-${queryId.substring(0, 6)}-${agentId.substring(0, 6)}`;
}

function hasSession(name: string): boolean {
  try {
    execSync(`tmux has-session -t ${name} 2>/dev/null`);
    return true;
  } catch { return false; }
}

function createSession(name: string, cwd?: string): void {
  if (hasSession(name)) return;
  const dir = cwd || os.homedir();
  execSync(`tmux new-session -d -s ${name} -c ${JSON.stringify(dir)}`);
  console.log(`[board] Created session: ${name}`);
}

function killSession(name: string): void {
  try {
    execSync(`tmux kill-session -t ${name} 2>/dev/null`);
    console.log(`[board] Killed session: ${name}`);
  } catch { /* ignore */ }
}

// Launch a shell command in a tmux session via a temp script file instead of
// inlining it in `tmux send-keys "<cmd>"`. Inlined, the double quotes (from
// JSON.stringify) make the local /bin/sh expand `$(…)`/`$VAR` inside the
// command before tmux ever sees it — which corrupts commands (the perl-alarm
// `$!`) and, when a substitution like `-p "$(cat prompt.md)"` inlines a large
// prompt, blows tmux's ~16KB message limit ("command too long"; gemini launch
// failure on query 835b46ee, 2026-07-13). A constant-size `bash <file>`
// launcher is immune to both. Callers unlink cmdFilePath(sessionName) along
// with their other temp files.
function cmdFilePath(sessionName: string): string {
  return `/tmp/lp-board-cmd-${sessionName}.sh`;
}

function sendCommandFile(sessionName: string, command: string): void {
  const scriptFile = cmdFilePath(sessionName);
  fs.writeFileSync(scriptFile, command + '\n');
  execSync(`tmux send-keys -t ${sessionName} ${JSON.stringify(`bash ${scriptFile}`)} Enter`);
}

// Forcefully reap any orphan children of a tmux session's pane shell. Some
// CLIs (notably codex with `--full-auto`) install a SIGHUP handler so the
// shell's HUP-on-exit doesn't propagate, leaving the CLI running rootless
// after `tmux kill-session`. We grab the pane pid first, kill the session,
// then SIGKILL the orphans by parent-pid match. No-op if the session was
// already gone.
function killSessionAndReap(name: string): void {
  let panePid: string | null = null;
  try {
    panePid = execSync(`tmux list-panes -t ${name} -F '#{pane_pid}' 2>/dev/null`, { encoding: 'utf-8' })
      .split('\n').map((s: string) => s.trim()).filter(Boolean)[0] || null;
  } catch { /* session already gone */ }
  killSession(name);
  if (panePid) {
    try {
      // pkill -P kills children-of; -KILL because the SIGHUP trap is exactly
      // what we're routing around. We don't try to enumerate grandchildren —
      // claude/codex/gemini all run as direct children of the shell.
      execSync(`pkill -KILL -P ${panePid} 2>/dev/null`);
    } catch { /* nothing to reap */ }
  }
}

function capturePane(name: string, lines = 500): string {
  try {
    return execSync(`tmux capture-pane -t ${name} -p -S -${lines}`, { encoding: 'utf-8' });
  } catch { return ''; }
}

// Synchronous Enter key after paste
function sendToSession(name: string, text: string): boolean {
  try {
    const hash = crypto.createHash('md5').update(text).digest('hex').substring(0, 10);
    const tempPath = `/tmp/lp-board-prompt-${hash}.md`;
    fs.writeFileSync(tempPath, text);
    execSync(`tmux load-buffer ${tempPath}`);
    execSync(`tmux paste-buffer -t ${name}`);
    execSync('sleep 0.5');
    try { execSync(`tmux send-keys -t ${name} Enter`); } catch {}
    return true;
  } catch (err) {
    console.error(`[board] Failed to send to session ${name}:`, err);
    return false;
  }
}

// Strip ANSI escape codes
function stripAnsi(text: string): string {
  return text.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

// Detect error responses that should be marked as failed.
// Scan the first AND last 20 lines (not the body, to avoid false positives on
// AI response content): CLI banners/usage errors appear at the head, but
// quota/rate-limit/auth banners in an interactive pane scrape appear at the
// END (agy quota incident 2026-07-02: "Individual quota reached … Resets in
// 120h" was saved as a *completed* response because only the head was scanned
// and no quota pattern existed).
function isErrorResponse(content: string): boolean {
  const lines = content.split('\n');
  const scanZone = [...lines.slice(0, 20), ...lines.slice(-20)].join('\n');
  const errorPatterns = [
    /There's an issue with the selected model/i,
    /^error:/im,
    /^Unknown arguments:/im,
    /unexpected argument/i,
    /Usage:.*\[OPTIONS\]/i,
    /command not found/i,
    /No such file or directory/i,
    /quota (reached|exceeded)/i,
    /Please upgrade your subscription/i,
    /rate.?limit/i,
    /RESOURCE_EXHAUSTED/i,
    /Resets in \d+h/i,
    /Error authenticating/i,
  ];
  return errorPatterns.some(p => p.test(scanZone));
}

// ─── Chairman Session ───────────────────────────────────────

// Markers that indicate a Claude/codex/gemini session has dropped its API
// socket or shell. Used by both the Chairman heartbeat and the director-worker
// poll loops below — a dropped socket leaves the CLI in a zombie state that
// will never write ___BOARD_DONE___, so detecting it mid-poll lets us bail
// fast instead of waiting out the full provider timeout.
const SOCKET_DROP_MARKERS: RegExp[] = [
  /Connection (closed|reset)/i,
  /socket hang ?up/i,
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EPIPE/i,
  /fetch failed/i,
  /Network error/i,
  /API Error.*(network|timeout|disconnect)/i,
  /\[claude\]\s*(exited|killed|terminated)/i,
];
// Back-compat alias — Chairman heartbeat still reads the old name.
const CHAIRMAN_UNHEALTHY_MARKERS = SOCKET_DROP_MARKERS;

function isChairmanHealthy(): { healthy: boolean; reason?: string } {
  if (!hasSession(CHAIRMAN_SESSION)) return { healthy: false, reason: 'session missing' };
  const pane = capturePane(CHAIRMAN_SESSION, 80);
  const hasClaudeRunning = pane.includes('❯') || pane.includes('bypass permissions') || pane.includes('claude');
  if (!hasClaudeRunning) return { healthy: false, reason: 'no Claude prompt visible' };
  for (const re of CHAIRMAN_UNHEALTHY_MARKERS) {
    if (re.test(pane)) return { healthy: false, reason: `unhealthy marker: ${re.source}` };
  }
  return { healthy: true };
}

// Persona + CEO context + AI-memories hint for the Chairman. Shared by the
// persistent interactive session AND the headless chat-bridge turns so both
// speak with the same voice.
async function buildChairmanSystemPrompt(): Promise<string> {
  let systemPrompt = '';
  try {
    const agents = await apiRequest('/board/agents') as any[];
    const chairman = agents.find(a => a.is_chairman === 1);
    if (chairman) {
      if (chairman.role)        systemPrompt += `# Your Role\nYou are acting as: ${chairman.role}\n\n`;
      if (chairman.personality) systemPrompt += `# Expertise & Approach\n${chairman.personality}\n\n`;
      if (chairman.guardrails)  systemPrompt += `# Your Guardrails\nYou MUST follow these rules:\n${chairman.guardrails}\n\n`;
      if (chairman.use_personal_context === 1) {
        const ctx = await fetchPersonalContext();
        if (ctx) {
          systemPrompt += ctx + '\n';
          console.log(`[board] Chairman persona includes CEO personal context (${ctx.length} chars)`);
        }
      }
    }
  } catch (err) {
    console.warn('[board] Failed to fetch chairman persona/context:', err);
  }

  // Tell the Chairman about the unified knowledge layer: AI chat transcripts plus
  // pastebin-imported notes, saved (read-later) pages, and pastes — all in marshal
  // and deduped. It has MARSHAL_TOKEN exported, so it can pull these on demand.
  // Semantic recall runs against a machine-local vector store via rag-query.ts;
  // keyword search over D1 is the always-available fallback.
  // import.meta.dirname is undefined under tsx; derive it from import.meta.url.
  const ragHelper = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rag-query.ts');
  systemPrompt += `# Knowledge (memories, notes, saved pages)\n` +
    `marshal stores the CEO's AI chat transcripts (Claude/ChatGPT/Gemini), imported pastebin notes, ` +
    `read-later saved pages, and pastes — each with a machine-facing summary. Use these to ground answers.\n` +
    `- Semantic recall (preferred, runs on the master machine): \`node ${JSON.stringify(ragHelper)} "your query"\` → JSON of the top matches (title, summary, source_url).\n` +
    `- Keyword fallback (if the helper errors): \`curl -s -H "Authorization: Bearer $MARSHAL_TOKEN" "${MARSHAL_URL}/api/fleet/ai-memories?search=KEYWORD&limit=10"\` (add \`&full=1\` for full content).\n` +
    `- Saved pages: \`curl -s -H "Authorization: Bearer $MARSHAL_TOKEN" "${MARSHAL_URL}/api/fleet/saved-pages?read=0&limit=20"\` (unread reading list); pastes at \`/api/fleet/pastes\`.\n` +
    `When the CEO asks to triage or review the reading list, summarize the unread saved pages and recommend which 1-3 to read first and why.\n\n`;

  // Open browser tabs (latest synced snapshot from the Chrome extension).
  systemPrompt += `# Open Browser Tabs\n` +
    `The CEO's currently-open tabs (from the Chrome extension) are available as a snapshot:\n` +
    `\`\`\`\ncurl -s -H "Authorization: Bearer $MARSHAL_TOKEN" "${MARSHAL_URL}/api/fleet/browser-session"\n\`\`\`\n` +
    `Returns { captured_at, total_tabs, windows, top_domains, tabs:[{title,url,category}] }. When the CEO asks for an ` +
    `"exec summary of my open tabs" or "which tabs are worth reading", use this: group by theme, flag the few most worth reading, ` +
    `and note the snapshot is only as fresh as \`captured_at\` (they refresh by opening the extension popup).\n\n`;
  return systemPrompt;
}

async function ensureChairmanSession(): Promise<boolean> {
  if (hasSession(CHAIRMAN_SESSION)) {
    const health = isChairmanHealthy();
    if (health.healthy) return true;
    console.log(`[board] Chairman session unhealthy (${health.reason}), recreating...`);
    killSession(CHAIRMAN_SESSION);
  }

  const systemPrompt = await buildChairmanSystemPrompt();

  createSession(CHAIRMAN_SESSION, BOARD_OUTPUT_DIR);

  // Export the API token so Chairman can use curl to query marshal
  try {
    execSync(`tmux send-keys -t ${CHAIRMAN_SESSION} 'export MARSHAL_TOKEN=${MARSHAL_TOKEN}' Enter`);
  } catch {}

  // Build launch command with --append-system-prompt if we have anything to inject.
  // Single-quote for the shell and escape any single quotes inside the prompt.
  let launchCmd = `${securityPolicy.claudeBin}${claudeSkip}`;
  if (systemPrompt) {
    const escaped = systemPrompt.replace(/'/g, "'\\''");
    launchCmd += ` --append-system-prompt '${escaped}'`;
  }
  // The persona can be tens of KB and contains backticks. Passing it inline to
  // `tmux send-keys` makes /bin/sh perform backtick command substitution on the
  // persona text and can exceed tmux's command-length limit ("command too long").
  // Write the launch command to a temp script (no shell interpretation on write)
  // and have the Chairman shell source it — short, quote-safe command over tmux.
  const launchScript = `/tmp/lp-board-chairman-launch.sh`;
  try {
    fs.writeFileSync(launchScript, `${launchCmd}\n`, { mode: 0o700 });
    execSync(`tmux send-keys -t ${CHAIRMAN_SESSION} ${JSON.stringify(`source ${launchScript}`)} Enter`);
    console.log(`[board] Chairman session launched${systemPrompt ? ' with persona/context injected' : ' (no persona configured)'}`);
  } catch (err) {
    console.error('[board] Failed to launch Chairman:', err);
    return false;
  }

  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const pane = capturePane(CHAIRMAN_SESSION);
    if (pane.includes('❯') || pane.includes('bypass permissions')) {
      console.log(`[board] Chairman ready after ${i + 1}s`);
      sendToSession(CHAIRMAN_SESSION, 'You are now online. Greet the CEO briefly and confirm you are ready as Chairman of the Board.');
      return true;
    }
  }

  console.warn('[board] Chairman may not be ready (timeout)');
  return true;
}

// ─── Agent CLI ──────────────────────────────────────────────

function getAgentCliCommand(agent: any): string {
  if (agent.cli_command) return agent.cli_command;
  const base = PROVIDER_COMMANDS[agent.provider] || securityPolicy.claudeBin;
  if (agent.provider === 'ollama' && agent.model) return `${base} ${agent.model}`;
  return base;
}

// Provider-specific auto-approve flags
const PROVIDER_AUTO_FLAGS: Record<string, string> = {
  claude: '--dangerously-skip-permissions',
  codex: '--dangerously-bypass-approvals-and-sandbox',
  // agy auto-approve is --dangerously-skip-permissions (verified agy v1.0.14);
  // agy has no -y/--yolo/--skip-trust (trust is ~/.gemini/trustedFolders.json).
  // gemini-cli machines keep the classic flags. Either way this only applies
  // when AUTO_APPROVE_OK permits it (see buildFullCommand).
  gemini: AGY_BIN ? '--dangerously-skip-permissions' : '-y --skip-trust',
};

// Claude model alias resolution
const CLAUDE_MODEL_MAP: Record<string, string> = {
  opus: 'claude-opus-4-6',
  sonnet: 'claude-sonnet-4-6',
  haiku: 'claude-haiku-4-5-20251001',
};

function buildFullCommand(agent: any): string {
  const cmd = getAgentCliCommand(agent);
  let modelFlag = '';
  if (agent.provider === 'claude' && agent.model) {
    const resolvedModel = CLAUDE_MODEL_MAP[agent.model] || agent.model;
    modelFlag = ` --model ${resolvedModel}`;
  }
  const autoFlag = AUTO_APPROVE_OK ? PROVIDER_AUTO_FLAGS[agent.provider] || '' : '';
  return `${cmd}${modelFlag}${autoFlag ? ` ${autoFlag}` : ''}`;
}

// ─── Agent Memory (Filesystem) ─────────────────────────────

const AGENTS_DIR = path.join(path.resolve(__dirname, '..'), 'board-agents');

function ensureAgentDir(agentId: string): string {
  const dir = path.join(AGENTS_DIR, agentId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// Fetch the CEO's pinned personal facts and format them as a markdown block
// for injection into agent prompts. Returns null if no facts or fetch fails.
async function fetchPersonalContext(): Promise<string | null> {
  try {
    const facts = await apiRequest('/me/facts?pinned_only=true') as any[];
    if (!facts || facts.length === 0) return null;
    const grouped: Record<string, string[]> = {};
    for (const f of facts) {
      if (!grouped[f.category]) grouped[f.category] = [];
      grouped[f.category].push(f.content);
    }
    const lines: string[] = [
      '## About the user (CEO) — key personal context',
      'These facts are pinned by the CEO. Treat them as load-bearing context for every recommendation: weigh tradeoffs in their favour, respect the guardrails, and never contradict the pinned guardrails or values.',
      '',
    ];
    for (const [cat, items] of Object.entries(grouped)) {
      lines.push(`### ${cat}`);
      for (const item of items) lines.push(`- ${item}`);
      lines.push('');
    }
    return lines.join('\n');
  } catch (err) {
    console.warn('[board] Failed to fetch personal context:', err);
    return null;
  }
}

function loadAgentMemory(agentId: string): string {
  const dir = path.join(AGENTS_DIR, agentId);
  let memory = '';
  const memFile = path.join(dir, 'memory.md');
  const histFile = path.join(dir, 'history.md');
  if (fs.existsSync(memFile)) {
    memory += `## Your Persistent Memory\n${fs.readFileSync(memFile, 'utf-8').substring(0, 4000)}\n\n`;
  }
  if (fs.existsSync(histFile)) {
    // Last 2000 chars of history
    const hist = fs.readFileSync(histFile, 'utf-8');
    memory += `## Your Recent History\n${hist.slice(-2000)}\n\n`;
  }
  return memory;
}

function appendAgentHistory(agentId: string, queryText: string, responseSummary: string): void {
  const dir = ensureAgentDir(agentId);
  const histFile = path.join(dir, 'history.md');
  const entry = `### ${new Date().toISOString()}\n**Query:** ${queryText.substring(0, 200)}\n**Response:** ${responseSummary.substring(0, 500)}\n\n`;
  fs.appendFileSync(histFile, entry);
}

// ─── Board Composition ─────────────────────────────────────

function buildBoardComposition(agents: any[]): string {
  if (!agents || agents.length === 0) return '';
  let comp = '## Board Composition\nYou are part of the following board. Direct questions using "QUESTION TO [role]:" format.\n\n';
  for (const a of agents) {
    if (!a.enabled) continue;
    const tags = (() => { try { return JSON.parse(a.tags || '[]'); } catch { return []; } })();
    const tagStr = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
    const chairStr = a.is_chairman ? ' **[CHAIRMAN]**' : '';
    comp += `- **${a.name}**${chairStr} (${a.provider}) — ${a.role || 'General'}${tagStr}`;
    if (a.strengths) comp += ` — Strengths: ${a.strengths}`;
    comp += '\n';
  }
  comp += '\n';
  return comp;
}

// ─── Prompt Builder ─────────────────────────────────────────

function buildAgentPrompt(agent: any, queryText: string, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): string {
  let prompt = AGENT_DIRECTIVE + '\n';

  // Per-agent guardrails (enforced)
  if (agent.guardrails) {
    prompt += `## Your Guardrails\nYou MUST follow these rules in addition to the core directive:\n${agent.guardrails}\n\n`;
  }

  // Personal context about the CEO (opt-in via board_agents.use_personal_context)
  if (agent.use_personal_context === 1 && personalContext) {
    prompt += personalContext + '\n';
  }

  // Board composition awareness
  if (allAgents) {
    prompt += buildBoardComposition(allAgents);
  }

  if (agent.role) prompt += `## Your Role\nYou are acting as: **${agent.role}**\n\n`;
  if (agent.personality) prompt += `## Expertise & Approach\n${agent.personality}\n\n`;

  // Agent memory from filesystem
  const memory = loadAgentMemory(agent.id);
  if (memory) prompt += memory;

  prompt += `## Query from CEO\n${queryText}\n\n`;
  if (attachmentContents && attachmentContents.length > 0) {
    prompt += `## Supporting Documents\nThe CEO has attached the following documents for your reference:\n\n`;
    for (const att of attachmentContents) {
      prompt += `### ${att.name}\n\`\`\`\n${att.content}\n\`\`\`\n\n`;
    }
  }
  prompt += `## Instructions\nProvide a thorough, well-structured response. Use markdown. Be specific and actionable. Do NOT ask follow-up questions.\nIf you have questions for other board members, use the format: QUESTION TO [role]: your question here\n`;
  return prompt;
}

function writePromptFile(agent: any, queryText: string, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): string {
  const prompt = buildAgentPrompt(agent, queryText, allAgents, attachmentContents, personalContext);
  const hash = crypto.createHash('md5').update(prompt).digest('hex').substring(0, 10);
  const tempPath = `/tmp/lp-board-prompt-${hash}.md`;
  fs.writeFileSync(tempPath, prompt);
  return tempPath;
}

// ─── Response extraction with ANSI stripping ────────────

function extractResponse(paneOutput: string): string {
  const cleaned = stripAnsi(paneOutput);
  const lines = cleaned.split('\n');

  let responseStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('## Instructions') || lines[i].includes('## Query from CEO')) {
      responseStart = i + 1;
    }
  }

  let responseEnd = lines.length;
  for (let i = lines.length - 1; i > responseStart; i--) {
    const line = lines[i].trim();
    if (line === '' ||
        line.match(/^[❯$%]\s*$/) ||
        line.includes('claude>') ||
        line.includes('bypass permissions') ||
        line.match(/^\d+\s*tokens/) ||
        line.match(/^>\s*$/)) {
      responseEnd = i;
    } else {
      break;
    }
  }

  // Drop TUI chrome lines (box-drawing borders, bare '>' input prompts, the
  // agy "? for shortcuts … <model>" footer) BEFORE the validity check, so
  // chrome alone can never constitute a "valid" >50-char response (2026-07-02
  // agy quota incident: input-box borders + footer padded an error banner
  // into a "completed" analysis). Blank lines are kept — they're paragraph
  // structure, not chrome.
  const isTuiChrome = (line: string): boolean => {
    const t = line.trim();
    if (t === '') return false;
    if (/^[─│╭╮╰╯┌┐└┘┏┓┗┛━┃═║>\s]+$/.test(line)) return true;
    if (t.startsWith('? for shortcuts')) return true;
    return false;
  };
  const response = lines.slice(responseStart, responseEnd)
    .filter(l => !isTuiChrome(l))
    .join('\n').trim();
  if (response.length < 50) {
    return '[Agent response could not be extracted — the agent may not have produced output in time]';
  }
  return response;
}

// ─── Print mode execution (primary path) ────────────────────

async function executeQueryPrintMode(agent: any, query: any, response: any, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): Promise<string> {
  const sessionName = querySessionName(query.id, agent.id);
  const startedAt = new Date().toISOString();

  // Ensure agent directory exists
  ensureAgentDir(agent.id);

  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'running', started_at: startedAt }),
  });

  // Write prompt to temp file
  const promptFile = writePromptFile(agent, query.query_text, allAgents, attachmentContents, personalContext);
  const outputFile = `/tmp/lp-board-output-${query.id.substring(0, 8)}-${agent.id.substring(0, 8)}.md`;

  // Build the print-mode command
  const cmd = buildFullCommand(agent);
  const printBuilder = PROVIDER_PRINT_SUPPORT[agent.provider];
  if (!printBuilder) {
    return executeQueryInteractiveMode(agent, query, response, allAgents, attachmentContents, personalContext);
  }

  // Pre-flight: make sure the resolved CLI binary actually exists. 2026-05-24
  // fleet incident, "ClaudeCode Worker · Coach": agent.cli_command pointed at
  // a path that wasn't installed on the dispatch machine; failure surfaced as
  // "empty output" instead of the actual "command not found", which made it
  // look like a runtime fault rather than a config one. Resolve the head of
  // `cmd` (strip flags), expand ~, run `command -v`, and surface a clear
  // error if it's missing — including a hint for the common auth case.
  const cliHead = cmd.trim().split(/\s+/)[0].replace(/^~/, os.homedir());
  try {
    execSync(`command -v ${JSON.stringify(cliHead)}`, { stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    const hint = agent.provider === 'claude'
      ? ' (have you run `claude` interactively once on this machine to sign in?)'
      : '';
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: `CLI not found: ${cliHead}${hint}` }),
    });
    try { fs.unlinkSync(promptFile); } catch {}
    return '';
  }

  const printCmd = printBuilder(cmd, promptFile, outputFile);

  // Create ephemeral tmux session in repo dir (Codex needs git repo, Gemini scans cwd)
  createSession(sessionName, BOARD_OUTPUT_DIR);
  try {
    sendCommandFile(sessionName, printCmd);
    console.log(`[board] Print mode: ${agent.name} (${agent.provider}) [${sessionName}]`);
  } catch (err) {
    console.error(`[board] Failed to launch ${agent.name}:`, err);
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: 'Failed to launch agent' }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(outputFile); } catch {}
    try { fs.unlinkSync(`${outputFile}.log`); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Poll for ___BOARD_DONE___ marker in output file. Two exit conditions
  // beyond the marker: wall-clock deadline (Date.now() vs startedAt — robust
  // to system sleeps and slow ticks where iteration count would lie about
  // elapsed time), and socket-drop markers visible in the output (claude/
  // codex/gemini leave clear "ECONNRESET" / "fetch failed" / "API Error"
  // strings on their way down — bailing on those is much faster than waiting
  // out the full timeout for a session that's already dead).
  const startedTs = new Date(startedAt).getTime();
  const timeoutSecs = PROVIDER_EXEC_TIMEOUT_SECONDS[agent.provider] ?? 600;
  const deadlineTs = startedTs + (timeoutSecs * 1000);
  let found = false;
  let socketDrop: string | null = null;
  while (Date.now() < deadlineTs) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      // For codex the answer file only appears at the end (`-o` writes it on
      // completion); the live transcript streams to the `.log` sidecar — scan
      // both so done-marker and socket-drop detection keep working.
      const parts: string[] = [];
      if (fs.existsSync(outputFile)) parts.push(fs.readFileSync(outputFile, 'utf-8'));
      if (fs.existsSync(`${outputFile}.log`)) parts.push(fs.readFileSync(`${outputFile}.log`, 'utf-8'));
      if (parts.length > 0) {
        const content = parts.join('\n');
        if (content.includes('___BOARD_DONE___')) {
          const elapsed = Math.round((Date.now() - startedTs) / 1000);
          console.log(`[board] ${agent.name} finished (print mode, ${elapsed}s)`);
          found = true;
          break;
        }
        // Bail fast on connection/socket failures rather than waiting out the
        // remaining timeout budget — the CLI is dead, it won't recover.
        for (const re of SOCKET_DROP_MARKERS) {
          if (re.test(content)) {
            socketDrop = re.source;
            break;
          }
        }
        if (socketDrop) break;
      }
    } catch { /* file not ready yet */ }
  }

  const endedAt = new Date().toISOString();
  const durationSeconds = Math.round((new Date(endedAt).getTime() - startedTs) / 1000);

  if (!found) {
    const reason = socketDrop
      ? `Socket/connection failure detected mid-run (${socketDrop})`
      : `Timed out after ${Math.round(timeoutSecs / 60)} minutes`;
    console.warn(`[board] ${agent.name} ${socketDrop ? 'socket-dropped' : 'timed out'} (print mode): ${reason}`);
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: socketDrop ? 'failed' : 'timed_out', error_info: reason }),
    });
    // Reap orphaned children — codex/claude with --full-auto trap SIGHUP so
    // plain `tmux kill-session` isn't always enough. See killSessionAndReap.
    killSessionAndReap(sessionName);
    try { fs.unlinkSync(outputFile); } catch {}
    try { fs.unlinkSync(`${outputFile}.log`); } catch {}
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Read clean output
  let content = '';
  try {
    content = fs.readFileSync(outputFile, 'utf-8')
      .replace('___BOARD_DONE___', '')
      .trim();
  } catch {
    content = '';
  }

  // Strip Codex banner noise. Mostly dead since the --output-last-message
  // rework (the answer file contains only the final agent message; the noisy
  // transcript goes to the .log sidecar) — kept as harmless belt-and-braces
  // for older codex builds that might still leak chrome into the answer file.
  if (agent.provider === 'codex' && content) {
    content = content
      .replace(/Reading prompt from stdin\.\.\.\n?/g, '')
      .replace(/OpenAI Codex v[\d.]+.*?\n/g, '')
      .replace(/--------\n(?:workdir:.*\n|model:.*\n|provider:.*\n|approval:.*\n|sandbox:.*\n|reasoning effort:.*\n|reasoning summaries:.*\n|session id:.*\n)*--------\n?/g, '')
      .replace(/^user\n/m, '')
      .replace(/^tokens used\n\d[\d,]*\n?/m, '')
      .trim();
  }

  // gemini-cli print-mode noise strip (EPERM errors, YOLO mode banners).
  // Live when the gemini seat runs classic gemini-cli (agy not installed);
  // harmless no-ops for agy output on machines using the agy print builder.
  if (agent.provider === 'gemini' && content) {
    content = content
      .replace(/YOLO mode is enabled\..*?\n/g, '')
      .replace(/Error getting folder structure[\s\S]*?\n\}/g, '')
      .trim();
  }

  if (!content || content.length < 50) {
    console.warn(`[board] ${agent.name} produced empty/short output`);
    // If the CLI wrote its transcript to a sidecar log (codex -o path), read
    // its tail into error_info so the failure isn't a blank — same class of
    // problem as the 2026-05-24 "CLI not found surfaced as empty output"
    // incident patched in the pre-flight above.
    let errorInfo = 'Agent produced no meaningful output';
    try {
      const sidecar = fs.readFileSync(`${outputFile}.log`, 'utf-8').trim();
      if (sidecar) errorInfo += `. Transcript tail: ${sidecar.slice(-1500)}`;
    } catch { /* no sidecar for this provider */ }
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: errorInfo }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(outputFile); } catch {}
    try { fs.unlinkSync(`${outputFile}.log`); } catch {}
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Check for error responses masquerading as content
  if (isErrorResponse(content)) {
    console.warn(`[board] ${agent.name} returned an error response`);
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        content: content.substring(0, 5000),
        status: 'failed',
        error_info: `Agent returned error: ${content.substring(0, 200)}`,
        ended_at: endedAt,
        duration_seconds: durationSeconds,
      }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(outputFile); } catch {}
    try { fs.unlinkSync(`${outputFile}.log`); } catch {}
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Save markdown file
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sanitizedName = agent.name.replace(/[^a-zA-Z0-9-_]/g, '_').toLowerCase();
  const fileName = `${timestamp}_${sanitizedName}_${query.id.substring(0, 8)}.md`;
  const filePath = path.join(BOARD_OUTPUT_DIR, fileName);
  fs.writeFileSync(filePath, `---
agent: ${agent.name}
provider: ${agent.provider}
query_id: ${query.id}
mode: print
duration_seconds: ${durationSeconds}
---

# ${agent.name}${agent.role ? ` (${agent.role})` : ''}

${content}
`);
  console.log(`[board] Saved: ${fileName} (${content.length} chars, ${durationSeconds}s, print mode)`);

  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      content: content.substring(0, 50000),
      file_path: filePath,
      status: 'completed',
      ended_at: endedAt,
      duration_seconds: durationSeconds,
    }),
  });

  killSession(sessionName);

  // Save to agent history
  try { appendAgentHistory(agent.id, query.query_text, content.substring(0, 300)); } catch {}

  // Detect inter-agent questions
  try { await detectAndCreateQuestions(agent, content, query.id); } catch {}

  // Cleanup temp files
  try { fs.unlinkSync(outputFile); } catch {}
  try { fs.unlinkSync(`${outputFile}.log`); } catch {}
  try { fs.unlinkSync(promptFile); } catch {}
  try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}

  return content;
}

// ─── Interactive fallback (for providers without print mode) ─

async function executeQueryInteractiveMode(agent: any, query: any, response: any, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): Promise<string> {
  const sessionName = querySessionName(query.id, agent.id);
  const startedAt = new Date().toISOString();

  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'running', started_at: startedAt }),
  });

  createSession(sessionName, BOARD_OUTPUT_DIR);

  const fullCmd = buildFullCommand(agent);
  try {
    sendCommandFile(sessionName, fullCmd);
    console.log(`[board] Interactive: ${agent.name} (${agent.provider}) [${sessionName}]`);
  } catch (err) {
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: 'Failed to launch agent' }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Provider-specific ready detection
  const readyMarkers = PROVIDER_READY_MARKERS[agent.provider] || ['❯'];
  let ready = false;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const pane = capturePane(sessionName);
    if (readyMarkers.some(marker => pane.includes(marker))) {
      console.log(`[board] ${agent.name} ready after ${i + 1}s`);
      ready = true;
      break;
    }
  }
  if (!ready) console.warn(`[board] ${agent.name} may not be ready`);

  const prompt = buildAgentPrompt(agent, query.query_text, allAgents, attachmentContents, personalContext);
  const sent = sendToSession(sessionName, prompt);
  if (!sent) {
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: 'Failed to send prompt' }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  // Poll for idle
  let lastOutput = '';
  let idleCount = 0;
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 5000));
    const currentOutput = capturePane(sessionName, 3000);
    if (currentOutput === lastOutput) {
      idleCount++;
      if (idleCount >= 3) {
        console.log(`[board] ${agent.name} finished (idle ${idleCount * 5}s)`);
        break;
      }
    } else {
      idleCount = 0;
      lastOutput = currentOutput;
    }
  }

  if (idleCount < 3) {
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'timed_out', error_info: 'Timed out after 10 minutes' }),
    });
    // Reap orphans — see killSessionAndReap doc.
    killSessionAndReap(sessionName);
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return '';
  }

  const finalOutput = capturePane(sessionName, 3000);
  const endedAt = new Date().toISOString();
  const durationSeconds = Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000);
  const content = extractResponse(finalOutput);

  // Detect extraction failure or error responses
  const isError = content.startsWith('[Agent response could not be extracted') || isErrorResponse(content);

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sanitizedName = agent.name.replace(/[^a-zA-Z0-9-_]/g, '_').toLowerCase();
  const fileName = `${timestamp}_${sanitizedName}_${query.id.substring(0, 8)}.md`;
  const filePath = path.join(BOARD_OUTPUT_DIR, fileName);
  fs.writeFileSync(filePath, `---
agent: ${agent.name}
provider: ${agent.provider}
query_id: ${query.id}
mode: interactive
duration_seconds: ${durationSeconds}
---

# ${agent.name}${agent.role ? ` (${agent.role})` : ''}

${content}
`);
  console.log(`[board] Saved: ${fileName} (${content.length} chars, ${durationSeconds}s, interactive)`);

  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      content: content.substring(0, 50000),
      file_path: filePath,
      status: isError ? 'failed' : 'completed',
      error_info: isError ? 'Could not extract response from terminal output' : undefined,
      ended_at: endedAt,
      duration_seconds: durationSeconds,
    }),
  });

  killSession(sessionName);
  try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}

  if (!isError) {
    try { appendAgentHistory(agent.id, query.query_text, content.substring(0, 300)); } catch {}
    try { await detectAndCreateQuestions(agent, content, query.id); } catch {}
  }

  return isError ? '' : content;
}

// ─── Inter-Agent Question Detection ─────────────────────────

async function detectAndCreateQuestions(agent: any, content: string, queryId: string): Promise<void> {
  const pattern = /QUESTION TO \[([^\]]+)\]:\s*(.+?)(?=\nQUESTION TO|\n##|\n---|\n\n|$)/gis;
  let match;
  while ((match = pattern.exec(content)) !== null) {
    const targetRole = match[1].trim();
    const questionText = match[2].trim();
    if (!questionText) continue;
    try {
      await apiRequest('/board/agent-questions', {
        method: 'POST',
        body: JSON.stringify({
          from_agent_id: agent.id,
          question_text: questionText,
          target_role: targetRole,
          query_id: queryId,
        }),
      });
      console.log(`[board] Question from ${agent.name} to [${targetRole}]: ${questionText.substring(0, 60)}...`);
    } catch {}
  }
}

// ─── Router: print mode or interactive ──────────────────────

// In-process run via packages/council (MARSHAL_COUNCIL_PROVIDER set): same
// response bookkeeping as print mode, no tmux/CLI. Mock is deterministic for CI.
async function executeQueryCouncilMode(agent: any, query: any, response: any, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): Promise<string> {
  const startedAt = new Date().toISOString();
  const startTime = Date.now();
  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'running', started_at: startedAt }),
  });
  const fullPrompt = buildAgentPrompt(agent, query.query_text, allAgents, attachmentContents, personalContext);
  let content = '';
  try {
    content = (await councilComplete(
      `You are the ${agent.name}${agent.role ? ` (${agent.role})` : ''} on the Board of Directors.`,
      fullPrompt,
    )).trim();
  } catch (e: any) {
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: `council provider (${COUNCIL_PROVIDER}): ${e.message}` }),
    });
    return '';
  }
  const endedAt = new Date().toISOString();
  const durationSeconds = Math.round((Date.now() - startTime) / 1000);
  if (!content) {
    await apiRequest(`/board/responses/${response.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'failed', error_info: 'council provider returned empty output' }),
    });
    return '';
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sanitizedName = agent.name.replace(/[^a-zA-Z0-9-_]/g, '_').toLowerCase();
  const fileName = `${timestamp}_${sanitizedName}_${query.id.substring(0, 8)}.md`;
  const filePath = path.join(BOARD_OUTPUT_DIR, fileName);
  fs.writeFileSync(filePath, `---\nagent: ${agent.name}\nprovider: council/${COUNCIL_PROVIDER}\nquery_id: ${query.id}\nmode: council\nduration_seconds: ${durationSeconds}\n---\n\n# ${agent.name}${agent.role ? ` (${agent.role})` : ''}\n\n${content}\n`);
  await apiRequest(`/board/responses/${response.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      content: content.substring(0, 50000),
      file_path: filePath,
      status: 'completed',
      ended_at: endedAt,
      duration_seconds: durationSeconds,
    }),
  });
  try { appendAgentHistory(agent.id, query.query_text, content.substring(0, 300)); } catch {}
  try { await detectAndCreateQuestions(agent, content, query.id); } catch {}
  return content;
}

async function executeQueryForAgent(agent: any, query: any, response: any, allAgents?: any[], attachmentContents?: { name: string; content: string }[], personalContext?: string | null): Promise<string> {
  if (COUNCIL_PROVIDER) {
    return executeQueryCouncilMode(agent, query, response, allAgents, attachmentContents, personalContext);
  }
  const supportsPrint = !!PROVIDER_PRINT_SUPPORT[agent.provider];
  if (supportsPrint) {
    return executeQueryPrintMode(agent, query, response, allAgents, attachmentContents, personalContext);
  }
  return executeQueryInteractiveMode(agent, query, response, allAgents, attachmentContents, personalContext);
}

// ─── Chairman Consolidation ─────────────────────────────────

async function chairmanConsolidate(query: any, responses: { agent: any; content: string }[], agents?: any[], personalContext?: string | null): Promise<void> {
  if (responses.length === 0) return;

  console.log(`[board] Chairman consolidating ${responses.length} responses (print mode)...`);

  // Check for attachments on this query
  let attachmentSection = '';
  if (query.attachments && query.attachments.length > 0) {
    attachmentSection = `\n**Attached documents:** ${query.attachments.map((a: any) => a.file_name).join(', ')}\n`;
  }

  // Chairman opt-in: if the agent flagged as is_chairman has use_personal_context=1,
  // inject the CEO's pinned personal facts into the synthesis prompt.
  const chairmanAgent = agents?.find(a => a.is_chairman === 1);
  const chairmanWantsContext = chairmanAgent?.use_personal_context === 1 && !!personalContext;

  let prompt = `You are the Chairman of the user's Board of Directors. Your board members have provided their analyses on the CEO's query. Your job is to:

1. Synthesise all perspectives into a unified recommendation
2. Highlight where board members agree and disagree
3. Flag any critical risks or opportunities that emerged
4. Provide a clear, actionable summary for the CEO

`;
  if (chairmanWantsContext) {
    prompt += personalContext + '\n';
  }
  prompt += `## Board Report — Query #${query.id.substring(0, 8)}

**CEO's Question:** ${query.query_text}
${attachmentSection}
Your ${responses.length} board members have submitted their analyses:

`;
  for (const { agent, content } of responses) {
    prompt += `---\n### ${agent.name} (${agent.provider}${agent.role ? ` — ${agent.role}` : ''})\n${content.substring(0, 8000)}\n\n`;
  }
  prompt += `---\n\n**Chairman:** Synthesise all perspectives above. Highlight agreements, disagreements, and critical risks. End with a clear "Chairman's Recommendation" section.`;

  // Use print mode — ephemeral session with clean stdout capture
  const hash = crypto.createHash('md5').update(prompt).digest('hex').substring(0, 10);
  const promptFile = `/tmp/lp-board-chairman-prompt-${hash}.md`;
  const outputFile = `/tmp/lp-board-chairman-output-${query.id.substring(0, 8)}.md`;
  fs.writeFileSync(promptFile, prompt);

  const sessionName = `lp-board-chairman-q-${query.id.substring(0, 8)}`;
  let found = false;

  if (COUNCIL_PROVIDER) {
    // In-process council override — no tmux/CLI; result lands in outputFile so
    // the read/save path below is identical to print mode.
    try {
      const analysis = await councilComplete('You are the Chairman of the Board of Directors.', prompt, 16384);
      fs.writeFileSync(outputFile, `${analysis}\n___BOARD_DONE___`);
      found = true;
      console.log(`[board] Chairman consolidation finished (council/${COUNCIL_PROVIDER})`);
    } catch (e: any) {
      console.error(`[board] Chairman council consolidation failed: ${e.message}`);
    }
  } else {
  const printCmd = `cat ${promptFile} | ${securityPolicy.claudeBin}${claudeSkip} -p --output-format text > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;

  createSession(sessionName, BOARD_OUTPUT_DIR);
  try {
    sendCommandFile(sessionName, printCmd);
    console.log(`[board] Chairman print mode [${sessionName}]`);
  } catch (err) {
    console.error('[board] Failed to launch Chairman consolidation:', err);
    await apiRequest(`/board/queries/${query.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'completed' }),
    });
    killSession(sessionName);
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return;
  }

  // Poll for completion
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      if (fs.existsSync(outputFile)) {
        const content = fs.readFileSync(outputFile, 'utf-8');
        if (content.includes('___BOARD_DONE___')) {
          console.log(`[board] Chairman consolidation finished (${(i + 1) * 5}s)`);
          found = true;
          break;
        }
      }
    } catch { /* not ready */ }
  }
  }

  let analysis = '';
  if (found) {
    try {
      analysis = fs.readFileSync(outputFile, 'utf-8')
        .replace('___BOARD_DONE___', '')
        .trim();
    } catch {}
  }

  killSession(sessionName);
  try { fs.unlinkSync(promptFile); } catch {}
  try { fs.unlinkSync(outputFile); } catch {}
  try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}

  const isError = !analysis || analysis.length < 50;

  if (!isError && analysis.length > 50) {
    await apiRequest(`/board/queries/${query.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        consolidated_analysis: analysis.substring(0, 50000),
        status: 'completed',
      }),
    });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(BOARD_OUTPUT_DIR, `${timestamp}_chairman_${query.id.substring(0, 8)}.md`);
    fs.writeFileSync(filePath, `---
type: chairman_analysis
query_id: ${query.id}
agents: ${responses.map(r => r.agent.name).join(', ')}
---

# Chairman's Consolidated Analysis

## Query
${query.query_text}

## Analysis
${analysis}
`);
    console.log(`[board] Chairman analysis saved (${analysis.length} chars)`);
  } else {
    console.warn('[board] Chairman analysis failed or too short');
    await apiRequest(`/board/queries/${query.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'completed' }),
    });
  }
}

// ─── Weekly Board Meetings ───────────────────────────────────
// Resumable state machine over board_meetings rows. Each phase persists status
// via the API before heavy work, so a daemon restart resumes cleanly:
//   preparing     -> chairman drafts agenda, board query created -> in_session
//   in_session    -> wait for the query's normal orchestration to complete
//   consolidating -> chairman extraction pass -> report + actionables -> complete
// The meeting query runs through the UNTOUCHED normal flow (agents +
// chairmanConsolidate); the extraction pass here is an additional chairman run.

const MEETING_SESSION_TIMEOUT_MS = 2 * 60 * 60 * 1000; // consolidate with whatever exists after 2h

// One headless chairman print run (same tmux print-mode pattern as
// chairmanConsolidate). Returns trimmed stdout, or null on failure/too-short.
async function runChairmanPrint(prompt: string, tag: string, timeoutPolls = 120): Promise<string | null> {
  if (COUNCIL_PROVIDER) {
    // In-process council override — no tmux/CLI.
    try {
      const out = (await councilComplete('You are the Chairman of the Board of Directors.', prompt, 16384)).trim();
      return out.length >= 50 ? out : null;
    } catch (e: any) {
      console.error(`[board] council chairman run failed (${tag}): ${e.message}`);
      return null;
    }
  }
  const promptFile = `/tmp/lp-board-meeting-prompt-${tag}.md`;
  const outputFile = `/tmp/lp-board-meeting-output-${tag}.md`;
  fs.writeFileSync(promptFile, prompt);
  const sessionName = `lp-board-meeting-${tag}`;
  const printCmd = `cat ${promptFile} | ${securityPolicy.claudeBin}${claudeSkip} -p --output-format text > ${outputFile} 2>&1; echo "___BOARD_DONE___" >> ${outputFile}`;
  killSession(sessionName); // stale session from a crashed run
  createSession(sessionName, BOARD_OUTPUT_DIR);
  try {
    sendCommandFile(sessionName, printCmd);
  } catch (err) {
    console.error(`[board] Failed to launch chairman print run (${tag}):`, err);
    killSession(sessionName);
    try { fs.unlinkSync(promptFile); } catch {}
    try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
    return null;
  }
  let found = false;
  for (let i = 0; i < timeoutPolls; i++) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      if (fs.existsSync(outputFile) && fs.readFileSync(outputFile, 'utf-8').includes('___BOARD_DONE___')) { found = true; break; }
    } catch { /* not ready */ }
  }
  let out: string | null = null;
  if (found) {
    try { out = fs.readFileSync(outputFile, 'utf-8').replace('___BOARD_DONE___', '').trim(); } catch {}
  }
  killSession(sessionName);
  try { fs.unlinkSync(promptFile); } catch {}
  try { fs.unlinkSync(outputFile); } catch {}
  try { fs.unlinkSync(cmdFilePath(sessionName)); } catch {}
  return out && out.length > 50 ? out : null;
}

async function meetingFail(meeting: any, error: string): Promise<void> {
  console.error(`[board] Meeting ${meeting.id.substring(0, 8)} failed: ${error}`);
  try {
    await apiRequest(`/board/meetings/${meeting.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error: error.substring(0, 2000) }),
    });
  } catch (err) { console.error('[board] Failed to record meeting error:', err); }
}

// Best-effort context gatherers — a missing endpoint never blocks the meeting.
async function safeGet(endpoint: string): Promise<any> {
  try { return await apiRequest(endpoint); } catch { return null; }
}

async function buildMeetingContext(meeting: any): Promise<string> {
  const [summary, runStats, spend, projects, meetings] = await Promise.all([
    safeGet('/dashboard/summary'),
    safeGet('/agent-runs/stats/recent'),
    safeGet('/ai-spend'),
    safeGet('/projects'),
    safeGet('/board/meetings?limit=5'),
  ]);
  let ctx = `# Live portfolio context (gathered ${new Date().toISOString()})\n\n`;
  if (summary) ctx += `## Dashboard summary\n${JSON.stringify(summary).substring(0, 4000)}\n\n`;
  if (runStats) ctx += `## Recent agent-run stats\n${JSON.stringify(runStats).substring(0, 2000)}\n\n`;
  if (spend) ctx += `## AI spend\n${JSON.stringify(spend).substring(0, 2000)}\n\n`;
  if (Array.isArray(projects)) {
    ctx += `## Projects\n` + projects.map((p: any) =>
      `- ${p.name} [${p.status}] — ${(p.tagline || '').substring(0, 120)}`
    ).join('\n') + '\n\n';
  }
  // Accountability: the previous completed meeting's actionables and what
  // happened to them. 'proposed' after a week = ignored by the CEO.
  const prev = (Array.isArray(meetings) ? meetings : []).find((m: any) => m.status === 'complete' && m.id !== meeting.id);
  if (prev) {
    const prevFull = await safeGet(`/board/meetings/${prev.id}`);
    if (prevFull?.actionables?.length) {
      ctx += `## Previous meeting (${prev.title}) actionables — accountability check\n` +
        prevFull.actionables.map((a: any) =>
          `- [${a.status.toUpperCase()}] ${a.title}${a.status === 'proposed' ? ' ← never actioned by the CEO' : ''}`
        ).join('\n') + '\n\n';
    }
  }
  return ctx;
}

async function meetingAgendaPhase(meeting: any): Promise<void> {
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: drafting agenda...`);
  const context = await buildMeetingContext(meeting);
  const prompt = `You are the Chairman of the CEO's Board of Directors, preparing the agenda for this week's board meeting ("${meeting.title}").

${context}
Write the meeting agenda as markdown. It MUST contain these five fixed sections, each populated with the concrete data above (names, numbers, dates — not placeholders):

1. **Deliveries since last meeting** — what shipped / what the agents completed
2. **Portfolio status & what to pursue next** — per-project one-liners + the single highest-leverage move
3. **New ideas from the board** — prompt the members to bring proposals
4. **AI market trends** — what happened in the AI world this week that matters to this portfolio
5. **Cross-startup correlations & monetisation** — overlaps between projects and concrete monetisation angles

You may ADD further agenda items you judge important this week (accountability on ignored actionables, risks, spend anomalies). If the accountability check above shows ignored actionables, include a pointed section urging the CEO on them.

Output ONLY the agenda markdown — no preamble.`;
  const agenda = await runChairmanPrint(prompt, `agenda-${meeting.id.substring(0, 8)}`);
  if (!agenda) { await meetingFail(meeting, 'Agenda draft failed (chairman print run empty)'); return; }

  const queryText = `WEEKLY BOARD MEETING — ${meeting.title}

You are attending the weekly board meeting. Below is the Chairman's agenda. Respond to EVERY agenda item from your own expertise: assess the status honestly, challenge weak plans, bring at least one NEW idea or monetisation angle, and flag AI-market trends relevant to this portfolio. Be concrete and terse — proposals, not essays.

${agenda}`;
  const query = await apiRequest('/board/queries', {
    method: 'POST',
    body: JSON.stringify({ query_text: queryText, initiated_by: 'board_meeting' }),
  });
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({ agenda_md: agenda, query_id: query.id, status: 'in_session' }),
  });
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: in session (query ${query.id.substring(0, 8)})`);
}

async function meetingSessionCheck(meeting: any): Promise<void> {
  if (!meeting.query_id) { await meetingFail(meeting, 'in_session without query_id'); return; }
  const query = await apiRequest(`/board/queries/${meeting.query_id}`);
  const ageMs = Date.now() - new Date(String(meeting.created_at).replace(' ', 'T') + 'Z').getTime();
  const done = query.status === 'completed';
  if (!done && ageMs < MEETING_SESSION_TIMEOUT_MS) return; // keep waiting
  if (!done) console.warn(`[board] Meeting ${meeting.id.substring(0, 8)}: session timeout — consolidating with partial responses`);
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'consolidating' }),
  });
  await meetingConsolidatePhase({ ...meeting, status: 'consolidating' });
}

function extractActionablesJson(text: string): any[] | null {
  const matches = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  if (matches.length === 0) return null;
  try {
    const parsed = JSON.parse(matches[matches.length - 1][1]);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((a: any) => a && a.title && a.body_md);
  } catch { return null; }
}

async function meetingConsolidatePhase(meeting: any): Promise<void> {
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: writing minutes + actionables...`);
  const query = await apiRequest(`/board/queries/${meeting.query_id}`);
  const responses = (query.responses || []).filter((r: any) => r.status === 'completed' && r.content);
  const projects = await safeGet('/projects');
  const projectList = Array.isArray(projects)
    ? projects.map((p: any) => `- ${p.id} = ${p.name}`).join('\n') : '(unavailable)';

  const basePrompt = `You are the Chairman closing this week's board meeting ("${meeting.title}").

## Agenda
${meeting.agenda_md || query.query_text}

## Chairman's consolidated analysis of the session
${(query.consolidated_analysis || '(consolidation unavailable — use the raw responses)').substring(0, 12000)}

## Raw board member responses
${responses.map((r: any) => `### ${r.agent_name || r.agent_id}\n${String(r.content).substring(0, 5000)}`).join('\n\n')}

## Known project ids (use these EXACT ids for project_id)
${projectList}

Produce, in this exact order:

1. The **meeting report** in markdown: minutes per agenda section (synthesis, agreements, disagreements), then a "Chairman's verdict" section, then an "Urgings to the CEO" section (be direct about ignored actionables and stalled projects).
2. A fenced \`\`\`json code block containing ONLY an array of at most 7 actionables:
   [{"title": "short imperative", "body_md": "a complete, self-contained ready-to-run prompt", "rationale": "why this matters for revenue", "suggested_target": "chairman" | "project", "project_id": "<exact id from the list>" | null}]
   Use "project" + a project_id when the work belongs to one project's codebase; use "chairman" for strategic/coordination work. body_md must be executable as-is by an agent with no other context.

Output nothing after the JSON block.`;

  let output = await runChairmanPrint(basePrompt, `report-${meeting.id.substring(0, 8)}`);
  let actionables = output ? extractActionablesJson(output) : null;
  if (output && !actionables) {
    console.warn(`[board] Meeting ${meeting.id.substring(0, 8)}: actionables JSON parse failed — retrying with repair prompt`);
    const repair = await runChairmanPrint(
      `Your previous output had an invalid or missing \`\`\`json actionables block. Here it is:\n\n${output.substring(0, 20000)}\n\nRe-emit ONLY the corrected fenced \`\`\`json block (array of {title, body_md, rationale, suggested_target, project_id}). Nothing else.`,
      `repair-${meeting.id.substring(0, 8)}`, 60);
    if (repair) actionables = extractActionablesJson(repair);
  }
  if (!output) { await meetingFail(meeting, 'Report pass failed (chairman print run empty)'); return; }

  // Report = output minus the trailing JSON block (kept raw if parsing failed).
  const reportMd = actionables ? output.replace(/```json\s*[\s\S]*?```\s*$/, '').trim() : output;
  if (actionables && actionables.length > 0) {
    await apiRequest(`/board/meetings/${meeting.id}/actionables`, {
      method: 'POST',
      body: JSON.stringify({ actionables: actionables.slice(0, 7) }),
    });
  }
  await apiRequest(`/board/meetings/${meeting.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      report_md: reportMd.substring(0, 60000),
      status: 'complete',
      error: actionables ? null : 'Actionables JSON could not be parsed — report saved without actionables',
    }),
  });

  // Publish the meeting as an interactive Deckle deck the CEO presents from and the
  // board follows on their phones — agenda + verdict + the decisions awaiting a CEO
  // call, with the board's rationale in the speaker notes so the in-deck AI can
  // answer "why?" without the chairman retyping it.
  //
  // Best-effort and AFTER the meeting is already marked complete: Deckle is a third
  // party, and a deck that fails to publish must not strand a finished meeting in
  // 'consolidating' where the daemon would re-run the whole chairman pass.
  let deckLine = '';
  try {
    const deck = await apiRequest(`/board/meetings/${meeting.id}/deckle`, { method: 'POST', body: '{}' }) as any;
    if (deck?.url) {
      deckLine = `\n\n**[Live deck →](${deck.url})**${deck.code ? ` · access code \`${deck.code}\`` : ''}`;
    }
  } catch (err) { console.warn('[board] Meeting deck publish failed:', err); }

  // Notify chairman chat (deterministic summary — no extra LLM call).
  const count = actionables ? Math.min(actionables.length, 7) : 0;
  const excerpt = reportMd.split('\n').slice(0, 12).join('\n').substring(0, 900);
  try {
    const msg = await apiRequest('/chairman/reply', {
      method: 'POST',
      body: JSON.stringify({
        content: `## 🏛 ${meeting.title} — complete\n\n${excerpt}\n\n…\n\n**${count} actionable${count === 1 ? '' : 's'} await your review.** [View meeting →](/board?tab=meetings&meeting=${meeting.id})${deckLine}`,
        source: 'board_meeting',
        job_run_id: meeting.job_run_id || null,
      }),
    });
    if (msg?.id) {
      await apiRequest(`/board/meetings/${meeting.id}`, {
        method: 'PUT',
        body: JSON.stringify({ chat_message_id: msg.id }),
      });
    }
  } catch (err) { console.warn('[board] Meeting chat notification failed:', err); }
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: complete (${count} actionables)`);
}

// After the CEO has presented the deck, the questions the room actually asked are
// the highest-signal thing the meeting produced. Pull the unanswered ones back into
// chairman chat so they become the next round of board work rather than dying in
// Deckle's Q&A panel.
//
// Pull -> post -> ack, in that order. The ack is what marks a question relayed, so if
// the chairman post fails the question stays unacked and is offered again next poll
// (at-least-once). Acking at pull time would silently drop it.
// Last relay attempt per meeting id. The meeting loop polls every 5s and a meeting
// stays 'complete' forever, so without a throttle this would hit Deckle ~2 req/s in
// perpetuity for a deck nobody is presenting any more.
const deckQuestionLastPull = new Map<string, number>();
const DECK_QUESTION_PULL_INTERVAL = 10 * 60 * 1000; // 10 min
// Only chase questions for meetings that just happened. A deck goes quiet once the
// meeting is over; polling last month's deck forever buys nothing.
const DECK_QUESTION_WINDOW_MS = 48 * 60 * 60 * 1000;

async function relayMeetingDeckQuestions(meeting: any): Promise<void> {
  const completedAt = meeting.completed_at ? Date.parse(meeting.completed_at + 'Z') : NaN;
  if (!Number.isNaN(completedAt) && Date.now() - completedAt > DECK_QUESTION_WINDOW_MS) return;

  const last = deckQuestionLastPull.get(meeting.id) ?? 0;
  if (Date.now() - last < DECK_QUESTION_PULL_INTERVAL) return;
  deckQuestionLastPull.set(meeting.id, Date.now());

  let res: any;
  try {
    res = await apiRequest(`/board/meetings/${meeting.id}/deckle/questions/refresh?unrelayed=1`, { method: 'POST', body: '{}' });
  } catch {
    return; // no deck for this meeting, or Deckle unreachable — nothing to relay
  }
  const open = res?.unanswered ?? [];
  if (!open.length) return;

  const list = open.map((q: any) => `- **${q.text}** _(${q.votes} vote${q.votes === 1 ? '' : 's'})_`).join('\n');
  try {
    await apiRequest('/chairman/reply', {
      method: 'POST',
      body: JSON.stringify({
        content: `## ❓ Unanswered questions from ${meeting.title}\n\nAsked in the [live deck](${res.deck_url}) and still open:\n\n${list}\n\nThese are what the room actually wanted to know — worth answering before the next meeting.`,
        source: 'board_meeting',
      }),
    });
  } catch (err) {
    console.warn('[board] Deck question relay failed (will retry next poll):', err);
    return; // NOT acked — these questions come back around rather than vanishing
  }

  await apiRequest(`/board/meetings/${meeting.id}/deckle/questions/ack`, {
    method: 'POST',
    body: JSON.stringify({ question_ids: open.map((q: any) => q.id) }),
  }).catch((err) => console.warn('[board] Deck question ack failed (may re-relay):', err));
  console.log(`[board] Meeting ${meeting.id.substring(0, 8)}: relayed ${open.length} unanswered deck question(s)`);
}

async function processBoardMeetings(): Promise<void> {
  try {
    const meetings = await apiRequest('/board/meetings?limit=10') as any[];
    if (!Array.isArray(meetings)) return;
    for (const m of meetings) {
      // Deliberately outside the meetingFail guard below: relaying deck questions is
      // an after-the-fact bonus on an already-finished meeting, so a Deckle outage
      // must never flip a 'complete' meeting to 'error'.
      if (m.status === 'complete') {
        await relayMeetingDeckQuestions(m).catch((err) => console.warn('[board] Deck question relay failed:', err));
        continue;
      }
      try {
        if (m.status === 'preparing') await meetingAgendaPhase(m);
        else if (m.status === 'in_session') await meetingSessionCheck(m);
        else if (m.status === 'consolidating') await meetingConsolidatePhase(m); // crash recovery
      } catch (err: any) {
        await meetingFail(m, String(err?.message || err));
      }
    }
  } catch (err) {
    console.error('[board] Meeting pipeline error:', err);
  }
}

// ─── Doctor Agent ─────────────────────────────────────────
// Daily platform health maintenance. Resumable state machine over doctor_runs:
//   queued    -> health-check every board agent (deterministic, no LLM)
//   scanning  -> pull UNSEEN log/LLM-output material from the API
//   analyzing -> one Chairman print pass turns material into book findings
//   complete | error
//
// The "never read the same thing twice" guarantee is the API's, not ours:
// GET /doctor/material only returns records absent from the seen ledger, and the
// ledger is committed by POST /doctor/runs/:id/findings. We therefore only
// report material as consumed once the findings are safely written — a crash
// mid-analysis re-offers the same material tomorrow rather than losing it.

const DOCTOR_HEALTH_WINDOW_DAYS = 7;
const DOCTOR_MATERIAL_PER_SOURCE = 40;

// Quota/auth death is a distinct failure mode from a flaky run: the agent will
// fail every single time until a human acts, so it reads as offline, not failing.
const AGENT_OFFLINE_MARKERS: RegExp[] = [
  /quota (reached|exceeded)/i,
  /RESOURCE_EXHAUSTED/i,
  /Please upgrade your subscription/i,
  /Error authenticating/i,
  /CLI not found/i,
  /command not found/i,
];

// Is the agent's CLI actually installed on this machine? This is the check that
// would have caught the 2026-05-24 "empty output" incident at rest instead of
// mid-query (a missing binary surfaced as an unexplained empty response).
function agentCliPresent(agent: any): boolean {
  try {
    const cliHead = buildFullCommand(agent).trim().split(/\s+/)[0].replace(/^~/, os.homedir());
    execSync(`command -v ${JSON.stringify(cliHead)}`, { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function judgeAgentHealth(agent: any, stats: any): { status: string; detail: string; metrics: any } {
  const attempts = Number(stats?.attempts || 0);
  const failed = Number(stats?.failed || 0) + Number(stats?.timed_out || 0);
  const completed = Number(stats?.completed || 0);
  const failureRate = attempts > 0 ? failed / attempts : 0;
  const metrics = {
    window_days: DOCTOR_HEALTH_WINDOW_DAYS,
    attempts, completed, failed,
    failure_rate: Number(failureRate.toFixed(2)),
    avg_duration_seconds: stats?.avg_duration_seconds ? Math.round(stats.avg_duration_seconds) : null,
    last_response_at: stats?.last_response_at || null,
    cli_present: true as boolean,
  };

  // The Chairman is the one agent with a persistent session, so it has a live
  // liveness signal the directors don't.
  if (agent.is_chairman) {
    const live = isChairmanHealthy();
    metrics.cli_present = agentCliPresent(agent);
    if (!metrics.cli_present) return { status: 'offline', detail: 'Chairman CLI binary not found on this machine', metrics };
    if (!live.healthy) return { status: 'failing', detail: `Chairman session unhealthy: ${live.reason}`, metrics };
  }

  if (!agentCliPresent(agent)) {
    metrics.cli_present = false;
    return { status: 'offline', detail: `CLI not found on ${os.hostname()}: ${buildFullCommand(agent).split(/\s+/)[0]}`, metrics };
  }

  const lastError = String(stats?.last_error || '');
  if (lastError && AGENT_OFFLINE_MARKERS.some(p => p.test(lastError))) {
    return { status: 'offline', detail: `Provider unavailable: ${lastError.substring(0, 200)}`, metrics };
  }

  if (attempts === 0) {
    return { status: 'unknown', detail: `No responses in the last ${DOCTOR_HEALTH_WINDOW_DAYS} days — nothing to judge`, metrics };
  }
  if (failed === 0) {
    return { status: 'healthy', detail: `${completed}/${attempts} responses succeeded`, metrics };
  }
  if (completed === 0 && attempts >= 2) {
    return { status: 'offline', detail: `All ${attempts} responses failed — agent is not producing output`, metrics };
  }
  if (failureRate > 0.34) {
    return { status: 'failing', detail: `${failed}/${attempts} responses failed (${Math.round(failureRate * 100)}%)`, metrics };
  }
  return { status: 'degraded', detail: `${failed}/${attempts} responses failed (${Math.round(failureRate * 100)}%)`, metrics };
}

async function doctorHealthPhase(run: any): Promise<void> {
  const [agents, stats] = await Promise.all([
    apiRequest('/board/agents') as Promise<any[]>,
    safeGet(`/doctor/agent-stats?days=${DOCTOR_HEALTH_WINDOW_DAYS}`),
  ]);
  const statsByAgent = new Map((Array.isArray(stats) ? stats : []).map((s: any) => [s.agent_id, s]));
  const active = (Array.isArray(agents) ? agents : []).filter(a => a.enabled);
  let unhealthy = 0;

  for (const agent of active) {
    const verdict = judgeAgentHealth(agent, statsByAgent.get(agent.id));
    if (['degraded', 'failing', 'offline'].includes(verdict.status)) unhealthy++;
    try {
      await apiRequest('/doctor/health', {
        method: 'POST',
        body: JSON.stringify({ agent_id: agent.id, run_id: run.id, ...verdict }),
      });
    } catch (err) {
      console.error(`[doctor] Failed to record health for ${agent.name}:`, err);
    }
  }
  console.log(`[doctor] Health: ${active.length} agents checked, ${unhealthy} unhealthy`);
  await apiRequest(`/doctor/runs/${run.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'scanning', agents_checked: active.length, agents_unhealthy: unhealthy }),
  });
}

// Selects the rows that actually fit in the prompt and returns them alongside it.
// Callers MUST consume only `included` — anything dropped here was never analysed,
// and ledgering it would permanently hide it. Whole rows are dropped rather than
// slicing the JSON string, which would also hand the model a broken blob.
const DOCTOR_PROMPT_CHAR_BUDGET = 60000;

function buildDoctorPrompt(material: Record<string, any[]>, healthChecks: any[], chapters: string[]): { prompt: string; included: Record<string, any[]> } {
  const unhealthy = healthChecks.filter(h => ['degraded', 'failing', 'offline'].includes(h.status));
  const included: Record<string, any[]> = {};
  let budget = DOCTOR_PROMPT_CHAR_BUDGET;
  let dropped = 0;

  for (const [source, rows] of Object.entries(material)) {
    included[source] = [];
    for (const row of rows) {
      const cost = JSON.stringify(row).length + 2;
      if (cost > budget) { dropped++; continue; }
      budget -= cost;
      included[source].push(row);
    }
  }
  if (dropped > 0) {
    // Never silent: dropped rows stay unconsumed and are re-offered next run.
    console.log(`[doctor] Prompt budget reached — ${dropped} record(s) deferred to the next run`);
  }

  const materialBlocks = Object.entries(included)
    .filter(([, rows]) => rows.length > 0)
    .map(([source, rows]) => `### Source: ${source} (${rows.length} unreviewed records)\n\`\`\`json\n${JSON.stringify(rows, null, 1)}\n\`\`\``)
    .join('\n\n');

  const prompt = `You are the Doctor — marshal's platform health maintainer. You run daily.

Your job: read the platform's own error logs, failed runs and LLM outputs below, and
turn them into durable entries in the **Platform Improvement Book** — a book the
platform writes about itself from its own operating history.

## Board agent health (checked just now)
${healthChecks.length === 0 ? 'No agents checked.' : healthChecks.map(h => `- **${h.agent_name}** (${h.agent_provider}): ${h.status} — ${h.detail}`).join('\n')}
${unhealthy.length > 0 ? `\n${unhealthy.length} agent(s) need attention.` : '\nAll agents nominal.'}

## Unreviewed material
These records have never been analysed before — the platform tracks what you have
already read, so everything here is new to you.

${materialBlocks || '_No new log or LLM-output records since the last check._'}

## What to produce
Findings. A finding is a *specific, evidenced, actionable* statement about how the
platform should improve. Ground every finding in the records above.

Rules:
- **Evidence or silence.** Never speculate. If the material shows nothing worth
  writing, return an empty findings array. An empty book beats a padded one.
- **Diagnose, don't transcribe.** "17 gemini runs failed with RESOURCE_EXHAUSTED"
  is a log line. "Gemini agents burn their daily quota by 11:00 because the board
  queries all 3 providers regardless of question type — route provider by question
  class" is a finding.
- **One recurring problem = one finding.** Aggregate repeats; do not emit one per row.
- Prefer few high-quality findings (0-6) over many shallow ones.
- \`title\` must be stable across days for the same underlying problem — it is the
  dedup key. A recurrence increments a counter; a reworded title forks the entry.

Chapters (choose exactly one \`chapter_slug\` per finding): ${chapters.join(', ')}
Severity: info | low | medium | high | critical

Output ONLY a fenced json block, nothing else:

\`\`\`json
{
  "summary_md": "2-4 sentences: what the platform's operating history says about its health today.",
  "findings": [
    {
      "chapter_slug": "agent-health",
      "title": "Stable identifying title for this recurring problem",
      "body_md": "What is happening and why it matters. Cite the evidence.",
      "recommendation_md": "The specific change to make.",
      "severity": "high",
      "evidence": [{"source": "board_responses", "record_id": "abc123", "excerpt": "short quote"}]
    }
  ]
}
\`\`\``;

  return { prompt, included };
}

function extractDoctorJson(text: string): any | null {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  for (const block of blocks.reverse()) {
    try {
      const parsed = JSON.parse(block[1].trim());
      if (parsed && Array.isArray(parsed.findings)) return parsed;
    } catch { /* try the next block */ }
  }
  return null;
}

async function doctorScanPhase(run: any): Promise<void> {
  const material = await apiRequest(`/doctor/material?per_source=${DOCTOR_MATERIAL_PER_SOURCE}`);
  const sources: Record<string, any[]> = material?.sources || {};
  const total = Number(material?.total || 0);
  const failedSources: string[] = material?.failed_sources || [];
  const counts = Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.length]));
  console.log(`[doctor] Scan: ${total} unreviewed records`, counts);

  // A source that failed to query is not "nothing new" — completing green here would
  // let the book quietly stop growing while the UI reports a healthy daily run.
  if (failedSources.length > 0) {
    const detail = failedSources.map(s => `${s}: ${material.errors[s]}`).join('; ');
    throw new Error(`Cannot read ${failedSources.length} material source(s) — ${detail}`);
  }

  if (total === 0) {
    // Nothing new to read. Still a successful run — health was checked and the
    // book correctly stays untouched.
    await apiRequest(`/doctor/runs/${run.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        status: 'complete',
        sources_scanned: JSON.stringify(counts),
        summary_md: 'No new log or LLM-output records since the last check. Agent health was refreshed; the book is unchanged.',
      }),
    });
    return;
  }
  await apiRequest(`/doctor/runs/${run.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'analyzing', sources_scanned: JSON.stringify(counts) }),
  });
}

async function doctorAnalyzePhase(run: any): Promise<void> {
  // Re-pull material: the API returns the same unconsumed set until findings are
  // committed, so this is safe and keeps the phase independently resumable.
  const [material, detail, book] = await Promise.all([
    apiRequest(`/doctor/material?per_source=${DOCTOR_MATERIAL_PER_SOURCE}`),
    safeGet(`/doctor/runs/${run.id}`),
    safeGet('/doctor/book'),
  ]);
  const sources: Record<string, any[]> = material?.sources || {};
  if ((material?.failed_sources || []).length > 0) {
    throw new Error(`Cannot read material source(s): ${material.failed_sources.join(', ')}`);
  }
  const chapters = (book?.chapters || []).map((ch: any) => ch.slug);
  const healthChecks = detail?.health_checks || [];

  const { prompt, included } = buildDoctorPrompt(sources, healthChecks, chapters.length ? chapters : ['platform']);
  const out = await runChairmanPrint(prompt, `doctor-${run.id.substring(0, 8)}`, 180);
  if (!out) throw new Error('Doctor analysis produced no output');

  const parsed = extractDoctorJson(out);
  if (!parsed) throw new Error(`Doctor analysis returned unparseable output: ${out.substring(0, 300)}`);

  // Consume ONLY what the model actually saw — `included`, not `sources`. Anything
  // the prompt budget dropped stays unledgered and is re-offered next run.
  const consumed = Object.entries(included).flatMap(([source, rows]) =>
    rows.map((r: any) => ({ source, record_id: r.id, created_at: r.created_at })));

  const result = await apiRequest(`/doctor/runs/${run.id}/findings`, {
    method: 'POST',
    body: JSON.stringify({ findings: parsed.findings, consumed }),
  });
  console.log(`[doctor] Findings: ${result.entries_created} new, ${result.entries_updated} updated, ${result.records_consumed} records consumed`);

  await apiRequest(`/doctor/runs/${run.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      status: 'complete',
      summary_md: parsed.summary_md || `${parsed.findings.length} finding(s) filed.`,
    }),
  });
}

async function doctorFail(run: any, error: string): Promise<void> {
  console.error(`[doctor] Run ${run.id.substring(0, 8)} failed: ${error}`);
  try {
    await apiRequest(`/doctor/runs/${run.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error: error.substring(0, 2000) }),
    });
  } catch (err) { console.error('[doctor] Failed to record run error:', err); }
}

async function processDoctorRuns(): Promise<void> {
  try {
    const runs = await apiRequest('/doctor/runs?limit=5') as any[];
    if (!Array.isArray(runs)) return;
    for (const run of runs) {
      try {
        if (run.status === 'queued') await doctorHealthPhase(run);
        else if (run.status === 'scanning') await doctorScanPhase(run);
        else if (run.status === 'analyzing') await doctorAnalyzePhase(run); // also crash recovery
      } catch (err: any) {
        await doctorFail(run, String(err?.message || err));
      }
    }
  } catch (err) {
    console.error('[doctor] Pipeline error:', err);
  }
}

// ─── Session restarts on personality change ───────────────
// A personality is injected when a CLI session LAUNCHES, so a live session
// keeps serving the old persona after a change. PUT /board/agents/:id flags
// session_restart_pending on every personality change (the Coach, Chairman or the
// CEO); this sweep bounces the affected sessions so the next launch loads the
// new persona, then clears the flag.
async function processSessionRestarts(): Promise<void> {
  try {
    const agents = await apiRequest('/board/agents') as any[];
    const pending = (Array.isArray(agents) ? agents : []).filter((a: any) => a.session_restart_pending);
    for (const agent of pending) {
      if (agent.is_chairman) {
        console.log(`[board] Personality changed for Chairman (${agent.name}) — restarting ${CHAIRMAN_SESSION} to load the new persona`);
        killSession(CHAIRMAN_SESSION);
        await ensureChairmanSession();
      } else {
        // Director sessions are per-query and re-inject the persona at each
        // launch — just kill anything still alive that carries the old one.
        const p6 = agent.id.substring(0, 6);
        const p8 = agent.id.substring(0, 8);
        try {
          const out = execSync('tmux ls -F "#{session_name}" 2>/dev/null', { encoding: 'utf-8' });
          out.split('\n').map(s => s.trim()).filter(s => s.startsWith('lp-board') && (s.includes(p6) || s.includes(p8)))
            .forEach(s => { console.log(`[board] Killing stale session ${s} (personality changed for ${agent.name})`); killSession(s); });
        } catch { /* no tmux sessions */ }
      }
      await apiRequest(`/board/agents/${agent.id}`, {
        method: 'PUT',
        body: JSON.stringify({ session_restart_pending: 0 }),
      });
      console.log(`[board] ${agent.name}: session restart complete — new personality active on next launch`);
    }
  } catch (err) {
    console.error('[board] Session-restart sweep failed:', err);
  }
}

// ─── Coach 1:1s (weekly) ──────────────────────────────────
// The Performance Coach — a dedicated coach board agent — holds a SEPARATE private
// 1:1 with every enabled board agent (chairman included, herself excluded),
// assesses whether the agent's personality still serves its role, and applies
// a versioned personality update via the API when genuinely beneficial (the Coach
// and the Chairman are the only agents authorized to change personalities —
// enforced server-side in PUT /board/agents/:id). A few agents are processed
// per tick so the shared serial tick stays responsive; the run row plus
// idempotent session rows make the sweep fully resumable across restarts.
const COACH_AGENTS_PER_TICK = 2;

function findCoach(agents: any[]): any | null {
  return agents.find((a: any) => a.agent_type === 'coach' && a.enabled) || null;
}

function extractCoachJson(text: string): any | null {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  for (const block of blocks.reverse()) {
    try {
      const parsed = JSON.parse(block[1].trim());
      if (parsed && typeof parsed.assessment === 'string') return parsed;
    } catch { /* try the next block */ }
  }
  return null;
}

function buildInterviewPrompt(agent: any, statsLine: string): string {
  return `You are ${agent.name}${agent.role ? `, ${agent.role}` : ''} on the CEO's AI board of directors.

Your standing instructions (your personality):
"""
${agent.personality || '(none recorded)'}
"""

This is your private weekly 1:1 with the in-house Performance Coach. Answer their questions honestly, in character, in the first person — concrete and specific, no corporate filler.

Your recent performance data: health=${agent.health_status || 'unknown'}${agent.health_detail ? ` (${agent.health_detail})` : ''}${statsLine}

The Coach's questions:
1. What have you contributed to the board recently, and what do you think you did well?
2. Where did you struggle, or where do you suspect your output was weaker than it should have been?
3. Which of your standing instructions help you most — and which feel unclear, contradictory, outdated, or missing?
4. If you could change ONE thing about how you are instructed to operate, what would it be and why?

Answer each numbered question in a short paragraph. Output only your answers.`;
}

function buildAssessmentPrompt(coachAgent: any, agent: any, currentVersion: number, transcript: string, statsLine: string): string {
  return `${coachAgent.personality}

You have just finished your weekly private 1:1 with the board agent below.

## Agent
Name: ${agent.name}
Role: ${agent.role || '(none)'}
Provider/model: ${agent.provider}${agent.model ? `/${agent.model}` : ''}
Health: ${agent.health_status || 'unknown'}${agent.health_detail ? ` — ${agent.health_detail}` : ''}${statsLine}

## Their current personality (v${currentVersion}) — their standing instructions
"""
${agent.personality || '(none recorded)'}
"""

## What they said in the 1:1
"""
${transcript.substring(0, 12000)}
"""

Assess their skills and personality. Then decide whether the personality text genuinely needs improvement, applying current prompt-engineering best practice: clarity, specificity, focus, honest constraints, no contradictions, no vague filler. Preserve the agent's name, role and core identity; never strip domain expertise. Be conservative — a personality that works is left alone.

Output STRICT JSON in a single \`\`\`json fenced block:
{
  "assessment": "<3-6 sentences: your evaluation of their skills and personality, grounded in the 1:1 and the data>",
  "needs_change": true or false,
  "new_personality": "<ONLY when needs_change is true: the COMPLETE rewritten personality text>",
  "change_summary": "<ONLY when needs_change is true: one paragraph — exactly what you improved and why>"
}`;
}

// Returns true when the agent's personality was updated.
async function coachOneAgent(run: any, coachAgent: any, agent: any): Promise<boolean> {
  const session = await apiRequest('/coaching/sessions', {
    method: 'POST',
    body: JSON.stringify({ run_id: run.id, agent_id: agent.id, coach_agent_id: coachAgent.id }),
  });
  if (session.action && session.action !== 'pending') return session.action === 'personality_updated';

  const stats = await safeGet('/doctor/agent-stats?days=7');
  const agentStats = Array.isArray(stats) ? stats.find((s: any) => s.agent_id === agent.id) : null;
  const statsLine = agentStats ? `\n7-day stats: ${JSON.stringify(agentStats).substring(0, 500)}` : '';

  const versions = await safeGet(`/board/agents/${agent.id}/personality-versions`);
  const currentVersion = Array.isArray(versions) && versions.length ? versions[0].version : 1;

  const transcript = await runChairmanPrint(buildInterviewPrompt(agent, statsLine), `coach-int-${session.id.substring(0, 8)}`, 60);
  if (!transcript) throw new Error(`1:1 interview with ${agent.name} produced no output`);

  const out = await runChairmanPrint(buildAssessmentPrompt(coachAgent, agent, currentVersion, transcript, statsLine), `coach-eval-${session.id.substring(0, 8)}`, 90);
  if (!out) throw new Error(`Coach assessment of ${agent.name} produced no output`);
  const verdict = extractCoachJson(out);
  if (!verdict) throw new Error(`Coach assessment of ${agent.name} was unparseable: ${out.substring(0, 200)}`);

  let action = 'no_change';
  let versionCreated: number | null = null;
  if (verdict.needs_change && typeof verdict.new_personality === 'string' && verdict.new_personality.trim().length > 100) {
    const updated = await apiRequest(`/board/agents/${agent.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        personality: verdict.new_personality.trim(),
        changed_by: 'coach',
        change_summary: String(verdict.change_summary || verdict.assessment || '').substring(0, 1000),
      }),
    });
    versionCreated = updated?.personality_version_created || null;
    action = 'personality_updated';
    console.log(`[coachAgent] ${agent.name}: personality updated → v${versionCreated}`);
  } else {
    console.log(`[coachAgent] ${agent.name}: no change needed`);
  }

  await apiRequest(`/coaching/sessions/${session.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      transcript: transcript.substring(0, 30000),
      assessment: String(verdict.assessment || '').substring(0, 8000),
      action,
      personality_version: versionCreated ?? undefined,
    }),
  });
  return action === 'personality_updated';
}

async function coachingInitPhase(run: any): Promise<void> {
  const agents = await apiRequest('/board/agents') as any[];
  const coachAgent = findCoach(agents);
  if (!coachAgent) throw new Error('No enabled coach agent found');
  const targets = agents.filter((a: any) => a.enabled && a.id !== coachAgent.id);
  await apiRequest(`/coaching/runs/${run.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'coaching', agents_total: targets.length }),
  });
  console.log(`[coachAgent] Coaching run ${run.id.substring(0, 8)}: ${targets.length} agent(s) to see`);
}

async function coachingSweepPhase(run: any): Promise<void> {
  const agents = await apiRequest('/board/agents') as any[];
  const coachAgent = findCoach(agents);
  if (!coachAgent) throw new Error('No enabled coach agent found');
  const detail = await apiRequest(`/coaching/runs/${run.id}`);
  const terminal = (detail?.sessions || []).filter((s: any) => s.action && s.action !== 'pending');
  const doneIds = new Set(terminal.map((s: any) => s.agent_id));
  const targets = agents.filter((a: any) => a.enabled && a.id !== coachAgent.id && !doneIds.has(a.id));

  let processed = 0;
  for (const agent of targets) {
    if (processed >= COACH_AGENTS_PER_TICK) return; // stay responsive — resume next tick
    console.log(`[coachAgent] 1:1 with ${agent.name}…`);
    try {
      await coachOneAgent(run, coachAgent, agent);
    } catch (err: any) {
      // Record the failure so the run can complete; the agent is seen again next week.
      console.error(`[coachAgent] 1:1 with ${agent.name} failed: ${err?.message || err}`);
      try {
        const session = await apiRequest('/coaching/sessions', {
          method: 'POST',
          body: JSON.stringify({ run_id: run.id, agent_id: agent.id, coach_agent_id: coachAgent.id }),
        });
        await apiRequest(`/coaching/sessions/${session.id}`, {
          method: 'PUT',
          body: JSON.stringify({ action: 'error', assessment: String(err?.message || err).substring(0, 500) }),
        });
      } catch { /* best effort */ }
    }
    processed++;
  }

  // Every target has a terminal session → close out and report to the Chairman chat.
  const final = await apiRequest(`/coaching/runs/${run.id}`);
  const sessions = (final?.sessions || []).filter((s: any) => s.action && s.action !== 'pending');
  const changed = sessions.filter((s: any) => s.action === 'personality_updated');
  const errored = sessions.filter((s: any) => s.action === 'error');
  await apiRequest(`/coaching/runs/${run.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'complete', agents_done: sessions.length, changes_made: changed.length }),
  });
  const lines = sessions.map((s: any) => {
    const name = s.agent_name || s.agent_id;
    if (s.action === 'personality_updated') return `- ${name}: personality updated → v${s.personality_version}`;
    if (s.action === 'error') return `- ${name}: session failed (${String(s.assessment || '').substring(0, 80)})`;
    return `- ${name}: no change needed`;
  });
  try {
    await apiRequest('/chairman/reply', {
      method: 'POST',
      body: JSON.stringify({
        content: `**Weekly coaching report**\n\n${sessions.length} 1:1(s) held, ${changed.length} personality update(s), ${errored.length} failed session(s).\n\n${lines.join('\n')}\n\nFull transcripts and version history: Board → Personalities.`,
        source: 'coach_coaching',
      }),
    });
  } catch { /* report is best-effort */ }
  console.log(`[coachAgent] Run ${run.id.substring(0, 8)} complete: ${sessions.length} session(s), ${changed.length} change(s)`);
}

async function coachingFail(run: any, error: string): Promise<void> {
  console.error(`[coachAgent] Run ${run.id.substring(0, 8)} failed: ${error}`);
  try {
    await apiRequest(`/coaching/runs/${run.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error: error.substring(0, 2000) }),
    });
  } catch (err) { console.error('[coachAgent] Failed to record run error:', err); }
}

async function processCoachingRuns(): Promise<void> {
  try {
    const runs = await apiRequest('/coaching/runs?limit=3') as any[];
    if (!Array.isArray(runs)) return;
    for (const run of runs) {
      try {
        if (run.status === 'queued') await coachingInitPhase(run);
        else if (run.status === 'coaching') await coachingSweepPhase(run);
      } catch (err: any) {
        await coachingFail(run, String(err?.message || err));
      }
    }
  } catch (err) {
    console.error('[coachAgent] Pipeline error:', err);
  }
}

// ─── Comment Processing ───────────────────────────────────

async function processCommentPendingQueries(): Promise<void> {
  try {
    const queries = await apiRequest('/board/queries?limit=10');

    for (const query of queries) {
      if (query.status !== 'comment_pending') continue;

      const comments = query.comments || [];
      const unprocessedComments = comments.filter((c: any) => !c.chairman_action);
      if (unprocessedComments.length === 0) {
        // No unprocessed comments — restore previous status
        await apiRequest(`/board/queries/${query.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'completed' }),
        });
        continue;
      }

      console.log(`[board] Processing ${unprocessedComments.length} comment(s) on query ${query.id.substring(0, 8)}`);
      await ensureChairmanSession();

      // Build context for Chairman: original query, previous analysis, and new comments
      // Also include any attachments
      let attachmentInfo = '';
      if (query.attachments && query.attachments.length > 0) {
        attachmentInfo = `\n\n**Attached documents:** ${query.attachments.map((a: any) => a.file_name).join(', ')}\n`;
        // For text-based attachments, fetch and include content
        for (const att of query.attachments) {
          if (att.mime_type.startsWith('text/') || att.mime_type === 'application/json' || att.file_name.endsWith('.md')) {
            try {
              const attData = await apiRequest(`/board/attachments/${att.id}`);
              if (attData.data) {
                const decoded = Buffer.from(attData.data, 'base64').toString('utf-8');
                attachmentInfo += `\n### Document: ${att.file_name}\n\`\`\`\n${decoded.substring(0, 5000)}\n\`\`\`\n`;
              }
            } catch { /* skip if fetch fails */ }
          }
        }
      }

      let prompt = `--- CEO COMMENT on Query #${query.id.substring(0, 8)} — This is a follow-up on an existing query, NOT a new query. ---

**Original query:** ${query.query_text.substring(0, 500)}
${attachmentInfo}
**Previous board analysis was already provided.**

**CEO's new comment(s):**
`;
      for (const comment of unprocessedComments) {
        prompt += `\n> ${comment.content}\n`;
      }

      prompt += `\n**Chairman:** Read the CEO's comment carefully. You have two options:
1. If you can answer this yourself based on the previous analysis and your knowledge, respond directly.
2. If the comment raises new questions that would benefit from the full board's input, say "RECALL_BOARD:" followed by the specific question to put to the board.

Respond now.`;

      const sent = sendToSession(CHAIRMAN_SESSION, prompt);
      if (!sent) {
        console.error('[board] Failed to send comment to Chairman');
        continue;
      }

      // Poll for Chairman's response
      let lastOutput = '';
      let idleCount = 0;
      for (let i = 0; i < 120; i++) {
        await new Promise(r => setTimeout(r, 5000));
        const currentOutput = capturePane(CHAIRMAN_SESSION, 3000);
        if (currentOutput === lastOutput) {
          idleCount++;
          if (idleCount >= 3) break;
        } else {
          idleCount = 0;
          lastOutput = currentOutput;
        }
      }

      const finalOutput = capturePane(CHAIRMAN_SESSION, 3000);
      const response = extractResponse(finalOutput);

      if (response && !response.startsWith('[Agent response could not be extracted')) {
        // Check if Chairman wants to recall the board
        if (response.includes('RECALL_BOARD:')) {
          const recallQuestion = response.split('RECALL_BOARD:')[1].trim();
          console.log(`[board] Chairman recalling board: "${recallQuestion.substring(0, 60)}..."`);

          // Create a new query with the recall question, referencing the original
          const newQueryText = `[FOLLOW-UP to Query #${query.id.substring(0, 8)}] Original question: "${query.query_text.substring(0, 200)}"\n\nCEO's follow-up comment triggered a board recall.\n\n${recallQuestion}`;

          await apiRequest('/board/queries', {
            method: 'POST',
            body: JSON.stringify({ query_text: newQueryText, initiated_by: 'chairman' }),
          });

          // Mark comments as processed
          for (const comment of unprocessedComments) {
            await apiRequest(`/board/query-comments/${comment.id}`, {
              method: 'PUT',
              body: JSON.stringify({ chairman_action: 'recalled_board' }),
            });
          }
        } else {
          // Chairman answered directly — mark comments as processed
          for (const comment of unprocessedComments) {
            await apiRequest(`/board/query-comments/${comment.id}`, {
              method: 'PUT',
              body: JSON.stringify({ chairman_action: 'chairman_answered' }),
            });
          }
        }
      }

      // Restore query status
      await apiRequest(`/board/queries/${query.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'completed' }),
      });
    }
  } catch (err) {
    console.error('[board] Comment processing error:', err);
  }
}

// ─── Main Loop ──────────────────────────────────────────────

async function processDistributedQueries(): Promise<void> {
  try {
    const queries = await apiRequest('/board/queries?limit=5');

    for (const query of queries) {
      if (query.status !== 'distributed') continue;

      const pendingResponses = (query.responses || []).filter((r: any) => r.status === 'pending');

      if (pendingResponses.length === 0) {
        // All responses done — consolidate if needed
        const allResponses = query.responses || [];
        const allDone = allResponses.length > 0 && allResponses.every(
          (r: any) => r.status === 'completed' || r.status === 'failed' || r.status === 'timed_out'
        );
        if (allDone && !query.consolidated_analysis) {
          const agents = await apiRequest('/board/agents');
          const agentMap = new Map(agents.map((a: any) => [a.id, a]));
          const completedResponses = allResponses
            .filter((r: any) => r.status === 'completed' && r.content)
            .map((r: any) => ({ agent: agentMap.get(r.agent_id) || { name: 'Unknown', role: '', provider: 'unknown' }, content: r.content }));
          await chairmanConsolidate(query, completedResponses);
        }
        continue;
      }

      console.log(`[board] Processing: "${query.query_text.substring(0, 60)}..." (${pendingResponses.length} agents)`);

      // Fetch attachments for this query if any exist
      let attachmentContents: { name: string; content: string }[] = [];
      if (query.attachments && query.attachments.length > 0) {
        for (const att of query.attachments) {
          if (att.mime_type.startsWith('text/') || att.mime_type === 'application/json' || att.file_name.endsWith('.md') || att.file_name.endsWith('.txt') || att.file_name.endsWith('.csv')) {
            try {
              const attData = await apiRequest(`/board/attachments/${att.id}`);
              if (attData.data) {
                const decoded = Buffer.from(attData.data, 'base64').toString('utf-8');
                attachmentContents.push({ name: att.file_name, content: decoded.substring(0, 10000) });
                console.log(`[board] Attached document: ${att.file_name} (${decoded.length} chars)`);
              }
            } catch (err) {
              console.warn(`[board] Failed to fetch attachment ${att.file_name}:`, err);
            }
          }
        }
      }

      const agents = await apiRequest('/board/agents');
      const agentMap = new Map(agents.map((a: any) => [a.id, a]));

      // Fetch CEO's pinned personal facts once if any opted-in agent (or the chairman) wants them.
      const anyOptedIn = (agents as any[]).some(a => a.use_personal_context === 1);
      const personalContext = anyOptedIn ? await fetchPersonalContext() : null;
      if (anyOptedIn && personalContext) {
        console.log(`[board] Injecting CEO personal context for ${(agents as any[]).filter(a => a.use_personal_context === 1).length} opted-in agent(s)`);
      }

      const results: { agent: any; content: string }[] = [];
      const executions = pendingResponses.map(async (resp: any) => {
        const agent = agentMap.get(resp.agent_id);
        if (!agent) {
          await apiRequest(`/board/responses/${resp.id}`, {
            method: 'PUT',
            body: JSON.stringify({ status: 'failed', error_info: 'Agent not found' }),
          });
          return;
        }
        const content = await executeQueryForAgent(agent, query, resp, agents, attachmentContents, personalContext);
        if (content) results.push({ agent, content });
      });

      await Promise.allSettled(executions);
      console.log(`[board] Query ${query.id.substring(0, 8)} — all agents finished`);

      if (results.length > 0) {
        await chairmanConsolidate(query, results, agents, personalContext);
      } else {
        await apiRequest(`/board/queries/${query.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'completed' }),
        });
      }
    }
  } catch (err) {
    console.error('[board] Error:', err);
  }
}

// ─── Chairman Chat Bridge ───────────────────────────────────
// Answers pending chairman_messages rows (user chat turns + scheduled system
// check-ins) with headless print-mode Chairman turns. Session continuity via
// claude --session-id / --resume, with the session UUID persisted in the
// settings table so it survives bridge restarts. Errors always produce an
// error reply row — never a silently stuck 'processing' turn.

const CHAT_SESSION_SETTING = 'chairman_chat_session_id';
const CHAT_TURN_TIMEOUT_POLLS = 96; // 96 × 5s = 8 min watchdog

async function loadChatSessionId(): Promise<string | null> {
  try {
    const settings = await apiRequest('/settings') as any[];
    const row = Array.isArray(settings) ? settings.find((s: any) => s.key === CHAT_SESSION_SETTING) : null;
    return row?.value || null;
  } catch { return null; }
}

async function saveChatSessionId(id: string): Promise<void> {
  try {
    await apiRequest('/settings', { method: 'PUT', body: JSON.stringify({ key: CHAT_SESSION_SETTING, value: id }) });
  } catch (err) {
    console.warn('[board] Failed to persist chat session id:', err);
  }
}

// Rebuild conversational context when the CLI session store can't resume
// (e.g. fresh machine, upgraded CLI, expired session).
async function buildChatTranscriptPreamble(): Promise<string> {
  try {
    const messages = await apiRequest('/chairman/messages?limit=20') as any[];
    if (!Array.isArray(messages) || messages.length === 0) return '';
    const lines = messages
      .filter((m: any) => m.status !== 'error')
      .map((m: any) => `${m.role === 'assistant' ? 'Chairman' : m.role === 'system' ? 'SYSTEM' : 'CEO'}: ${String(m.content).substring(0, 1500)}`);
    return `# Previous conversation (restored from history)\n\n${lines.join('\n\n')}\n\n---\n\n`;
  } catch { return ''; }
}

// One headless Chairman turn in an ephemeral tmux session. Returns the final
// answer on success; { resumeFailed: true } when the --resume target is
// unusable; { rateLimited: true } when the shared Anthropic 5-hour org cap
// throttled us.
//
// Uses --output-format stream-json (not text) on purpose: text mode buffers the
// entire turn, so a rate-limit *wait* looked identical to a hang and we ate the
// full 8-min watchdog before posting a scary, wrong "socket dropped" error
// (diagnosed 2026-07-21 — the board fleet shares one org 5h quota; when it's
// exhausted the CLI blocks until reset). stream-json emits a rate_limit_event
// as it happens, letting us bail fast and honestly. The final assistant text
// arrives in the `result` event's `.result` field.
async function runChatTurnOnce(
  turnText: string, systemPrompt: string, sessionArgs: string, turnId: string
): Promise<{ ok: boolean; text: string; resumeFailed: boolean; rateLimited?: boolean }> {
  const promptFile = `/tmp/lp-board-chat-prompt-${turnId}.md`;
  const personaFile = `/tmp/lp-board-chat-persona-${turnId}.md`;
  const outputFile = `/tmp/lp-board-chat-output-${turnId}.md`;
  const scriptFile = `/tmp/lp-board-chat-run-${turnId}.sh`;
  const sessionName = `lp-board-chairman-chat-${turnId}`;

  fs.writeFileSync(promptFile, turnText);
  fs.writeFileSync(personaFile, systemPrompt);
  // Persona goes via "$(cat file)" so tens-of-KB prompts with backticks never
  // hit tmux command-length limits or shell substitution (same trick as the
  // interactive Chairman launch script). --verbose is required for stream-json
  // under -p. A JSON done-marker is appended once claude exits.
  fs.writeFileSync(scriptFile,
    `export MARSHAL_TOKEN=${JSON.stringify(MARSHAL_TOKEN)}\n` +
    `cat ${promptFile} | ${securityPolicy.claudeBin}${claudeSkip} -p --output-format stream-json --verbose ${sessionArgs} --append-system-prompt "$(cat ${personaFile})" > ${outputFile} 2>&1\n` +
    `echo '{"type":"__board_done__"}' >> ${outputFile}\n`,
    { mode: 0o700 });

  createSession(sessionName, BOARD_OUTPUT_DIR);
  const cleanup = () => {
    killSessionAndReap(sessionName);
    for (const f of [promptFile, personaFile, outputFile, scriptFile]) {
      try { fs.unlinkSync(f); } catch { /* already gone */ }
    }
  };

  try {
    execSync(`tmux send-keys -t ${sessionName} ${JSON.stringify(`bash ${scriptFile}`)} Enter`);
  } catch (err) {
    cleanup();
    return { ok: false, text: `failed to launch chat turn: ${err}`, resumeFailed: false };
  }

  let raw = '';
  let done = false;
  let resultText = '';
  let resultErr: string | null = null;
  let rateLimited = false;
  let rlReset: number | null = null;

  // Tolerant JSONL parse — partial/half-flushed lines and the odd non-JSON CLI
  // banner (resume failures print plain text even under stream-json) are skipped.
  const parseStream = (buf: string) => {
    for (const line of buf.split('\n')) {
      const s = line.trim();
      if (!s || s[0] !== '{') continue;
      let o: any;
      try { o = JSON.parse(s); } catch { continue; }
      if (o.type === '__board_done__') { done = true; continue; }
      if (o.type === 'rate_limit_event') {
        const info = o.rate_limit_info || {};
        if (info.status && info.status !== 'allowed') { rateLimited = true; rlReset = info.resetsAt || rlReset; }
        continue;
      }
      if (o.type === 'result') {
        if (typeof o.result === 'string') resultText = o.result;
        if (o.is_error || o.api_error_status) resultErr = String(o.api_error_status || o.subtype || 'error');
        if (/429|rate.?limit|overload/i.test(String(o.api_error_status || ''))) rateLimited = true;
      }
    }
  };

  for (let i = 0; i < CHAT_TURN_TIMEOUT_POLLS; i++) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      if (fs.existsSync(outputFile)) {
        raw = fs.readFileSync(outputFile, 'utf-8');
        parseStream(raw);
        if (done) break;
        if (rateLimited) break;                              // bail fast on a throttle — don't wait out the watchdog
        if (SOCKET_DROP_MARKERS.some(re => re.test(raw))) break; // or a dead socket
      }
    } catch { /* not ready yet */ }
  }

  cleanup();

  // Rate-limit throttle: honest, actionable message rather than "socket dropped".
  if (rateLimited && !done) {
    const when = rlReset ? new Date(rlReset * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null;
    return {
      ok: false, resumeFailed: false, rateLimited: true,
      text: `Chairman is rate-limited (shared Anthropic 5-hour cap${when ? `, resets ~${when}` : ''}). Your message is safe — resend after the reset.`,
    };
  }

  // Resume failures surface as a plain CLI line even under stream-json.
  if (/no conversation found|session (not found|does not exist)/i.test(raw) && raw.length < 2000) {
    return { ok: false, text: raw.trim().substring(0, 500), resumeFailed: true };
  }

  if (!done) {
    return { ok: false, resumeFailed: false, text: (resultText || 'chat turn timed out (8 min) or socket dropped').substring(0, 1500) };
  }
  if (resultErr && !resultText) {
    return { ok: false, resumeFailed: false, text: `chat turn errored: ${resultErr}` };
  }
  const answer = (resultText || '').trim();
  if (!answer || answer.length < 2 || isErrorResponse(answer)) {
    return { ok: false, resumeFailed: false, text: answer.substring(0, 1500) || 'empty output from chat turn' };
  }
  return { ok: true, text: answer, resumeFailed: false };
}

async function runChairmanChatTurn(msg: any): Promise<string> {
  const persona = await buildChairmanSystemPrompt();
  const systemPrompt = persona +
    `# Chat mode\n` +
    `You are in an ongoing chat with the CEO inside marshal (Board > Chat tab). ` +
    `Reply conversationally and concisely — this is chat, not a formal report. No preamble, no flattery. ` +
    `You may query the marshal API with curl using $MARSHAL_TOKEN when you need live data. ` +
    `If the message is a SYSTEM scheduled instruction (check-in), address the CEO directly with the requested status and question.\n` +
    `\n# Decisions\n` +
    `When you need the CEO to pick between genuinely discrete options, end your reply with exactly one fenced block ` +
    `the app renders as tappable buttons (their phone may be reading your reply aloud on a call):\n` +
    '```decision\n' +
    `{"question": "Ship the pricing page now?", "options": [{"id": "ship", "label": "Ship it"}, {"id": "wait", "label": "Wait for review"}]}\n` +
    '```\n' +
    `Rules: at most one block per reply, at the very END, 2-4 options, labels under 40 characters. ` +
    `Use it only for real either/or decisions — open questions stay plain prose. ` +
    `Their tap comes back as a normal chat message: Decision on "<question>": <label>.\n`;

  let turnText = msg.role === 'system'
    ? `SYSTEM (scheduled ${msg.source || 'task'}): ${msg.content}`
    : msg.content;

  // Surface fleet sessions stuck on an interactive dialog. The CEO answers
  // them via tappable cards in the app — the chairman only narrates.
  try {
    const approvals = await apiRequest('/terminal-approvals') as any[];
    const pending = (approvals || []).filter((a: any) => a.status === 'pending');
    if (pending.length) {
      const lines = pending.slice(0, 5).map((a: any) =>
        `- [${a.project_name || a.slug || a.session_name}] ${String(a.question).substring(0, 200)}`
      ).join('\n');
      turnText += `\n\nPENDING FLEET APPROVALS (the CEO sees these as tappable cards in the app — mention them briefly if relevant, do NOT ask them to type numbers or answer them yourself):\n${lines}`;
    }
  } catch { /* approvals context is best-effort */ }

  const turnId = String(msg.id).substring(0, 8);

  // In-process council override: single-shot turn with transcript preamble
  // (no CLI session persistence under council providers).
  if (COUNCIL_PROVIDER) {
    const preamble = await buildChatTranscriptPreamble();
    return (await councilComplete(systemPrompt, preamble + turnText, 16384)).trim();
  }

  let sessionId = await loadChatSessionId();
  if (sessionId) {
    const resumed = await runChatTurnOnce(turnText, systemPrompt, `--resume ${JSON.stringify(sessionId)}`, turnId);
    if (resumed.ok) return resumed.text;
    if (!resumed.resumeFailed) throw new Error(resumed.text);
    console.warn('[board] Chat session resume failed — starting a fresh session with transcript preamble');
  }

  // Fresh session: mint an id, restore context from stored history.
  sessionId = crypto.randomUUID();
  const preamble = await buildChatTranscriptPreamble();
  const fresh = await runChatTurnOnce(preamble + turnText, systemPrompt, `--session-id ${JSON.stringify(sessionId)}`, turnId);
  if (!fresh.ok) throw new Error(fresh.text);
  await saveChatSessionId(sessionId);
  return fresh.text;
}

async function processChairmanChat(): Promise<void> {
  let pendingList: any[] = [];
  try {
    pendingList = await apiRequest('/chairman/pending') as any[];
  } catch { return; }
  if (!Array.isArray(pendingList) || pendingList.length === 0) return;

  // Oldest first, one at a time — turns must stay serialized for --resume ordering.
  const msg = pendingList[0];
  try {
    const claim = await apiRequest(`/chairman/messages/${msg.id}/claim`, { method: 'POST', body: '{}' }) as any;
    if (!claim?.claimed) return;
  } catch { return; }

  console.log(`[board] Chairman chat turn ${msg.id} (${msg.role}/${msg.source})...`);
  try {
    const reply = await runChairmanChatTurn(msg);
    await apiRequest('/chairman/reply', {
      method: 'POST',
      body: JSON.stringify({
        content: reply.substring(0, 50000),
        in_reply_to_id: msg.id,
        source: msg.source && msg.source !== 'user' ? msg.source : undefined,
        job_run_id: msg.job_run_id || undefined,
      }),
    });
    console.log(`[board] Chairman chat reply posted (${reply.length} chars)`);
  } catch (err: any) {
    const reason = String(err?.message || err).substring(0, 1500);
    console.error(`[board] Chairman chat turn failed: ${reason}`);
    try {
      await apiRequest('/chairman/reply', {
        method: 'POST',
        body: JSON.stringify({
          content: `⚠️ Chairman turn failed: ${reason}`,
          status: 'error',
          error: reason,
          in_reply_to_id: msg.id,
        }),
      });
    } catch (postErr) {
      console.error('[board] Also failed to post the error reply:', postErr);
    }
  }
}

async function main() {
  console.log('[board] Board of Directors Chairman starting...');
  console.log(`[board] API: ${MARSHAL_URL}`);
  console.log(`[board] Output: ${BOARD_OUTPUT_DIR}`);
  console.log('[board] Mode: print (primary) + interactive (fallback)');

  const agents = await apiRequest('/board/agents');
  console.log(`[board] ${agents.length} board agents configured`);

  // Clean up stale ephemeral sessions (not chairman)
  try {
    const sessions = execSync('tmux list-sessions -F "#{session_name}" 2>/dev/null', { encoding: 'utf-8' });
    for (const s of sessions.split('\n').filter(s => s.startsWith('lp-board-') && s !== CHAIRMAN_SESSION)) {
      killSession(s);
    }
  } catch { /* no sessions */ }

  // Start Chairman
  console.log('[board] Starting Chairman...');
  await ensureChairmanSession();

  // Heartbeat: long Chairman sessions occasionally lose their API socket
  // (observed at the ~5h mark). A cheap pane scan each tick catches the
  // drop and ensureChairmanSession() will tear down + relaunch.
  let lastHeartbeatLog = 0;
  while (true) {
    try {
      const health = isChairmanHealthy();
      if (!health.healthy) {
        console.warn(`[board] Heartbeat: Chairman unhealthy (${health.reason}); restarting`);
        await ensureChairmanSession();
      } else if (Date.now() - lastHeartbeatLog > 5 * 60_000) {
        console.log('[board] Heartbeat: Chairman healthy');
        lastHeartbeatLog = Date.now();
      }
    } catch (err) {
      console.warn('[board] Heartbeat check failed:', err);
    }
    await processDistributedQueries();
    await processCommentPendingQueries();
    await processChairmanChat();
    await processSessionRestarts();
    await processBoardMeetings();
    await processDoctorRuns();
    await processCoachingRuns();
    await new Promise(r => setTimeout(r, POLL_INTERVAL));
  }
}

main().catch(err => {
  console.error('[board] Fatal:', err);
  process.exit(1);
});
