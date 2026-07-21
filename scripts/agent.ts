#!/usr/bin/env npx tsx
/**
 * marshal Fleet Agent
 *
 * Runs on each machine in the fleet. Registers with the marshal API,
 * sends heartbeats, polls for queued prompts, executes them via tmux,
 * and handles git sync.
 *
 * Usage:
 *   MARSHAL_URL=http://localhost:8787 \
 *   MARSHAL_TOKEN=lp_xxxx \
 *   npx tsx scripts/agent.ts
 *
 * Environment:
 *   MARSHAL_URL      - marshal API base URL (required). LAUNCHPAD_* names are
 *                      accepted as deprecated aliases (see scripts/lib/env.ts).
 *   MARSHAL_TOKEN    - API token (preferred, from Settings > API Tokens)
 *   MARSHAL_PASSWORD - API auth password (fallback if no token)
 *   MACHINE_NAME       - Display name (defaults to hostname)
 *   TERMINAL_PORT      - Port for xterm.js terminal server (default 3000)
 *   TERMINAL_HOST      - Bind address (default 0.0.0.0)
 *   MACHINE_IP         - Override advertised IP (use when local IP differs from
 *                        reachable IP, e.g. WSL bridge vs Windows LAN address)
 *   TERMINAL_URL       - Full ws/wss URL override for terminal server
 *   MACHINE_TAGS       - Comma-separated capability tags
 *   PROJECTS_ROOT      - Base path for projects
 */

import { execSync, spawn, ChildProcess } from 'child_process';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as net from 'net';
import { loadPolicy, auditLog, resolveRunIsolation, dangerousAllowed, stripDangerousFlags } from './lib/security.ts';
import { env } from './lib/env.ts';
import {
  ensureBox, wrapTmuxShell, payloadHostDir, payloadContainerPath, boxWorkdir,
  type BoxSpec, type IsolationMode,
} from './lib/isolation.ts';
import { resolveAgentLaunchCommand, type Box } from './lib/launch-provider.ts';
import { embedText, upsertRecords, type RagRecord } from './lib/rag-store.ts';

// Fleet-wide execution security policy (MARSHAL_SANDBOX / MARSHAL_ALLOW_DANGEROUS / MARSHAL_*_BIN).
const securityPolicy = loadPolicy();

// ─── Config ─────────────────────────────────────────────────

const MARSHAL_URL = env('URL');
const MARSHAL_TOKEN = env('TOKEN');
const MARSHAL_PASSWORD = env('PASSWORD');
const MACHINE_NAME = process.env.MACHINE_NAME || os.hostname();
const TERMINAL_PORT = parseInt(process.env.TERMINAL_PORT || '3000', 10);
const TERMINAL_HOST = process.env.TERMINAL_HOST || '0.0.0.0';
const TERMINAL_URL_OVERRIDE = process.env.TERMINAL_URL || ''; // e.g. wss://192.168.1.42:3000
const MACHINE_IP_OVERRIDE = process.env.MACHINE_IP || ''; // e.g. 192.168.1.42 when running in WSL
const MACHINE_TAGS = (process.env.MACHINE_TAGS || '').split(',').filter(Boolean);
const PROJECTS_ROOT = process.env.PROJECTS_ROOT || '';
// Configured pastebin source for the knowledge-layer sync job. Only the
// master (studio) runs pastebin_sync, so these live in the studio agent env file.
const PASTEBIN_URL = (process.env.PASTEBIN_URL || '').replace(/\/$/, '');
const PASTEBIN_TOKEN = process.env.PASTEBIN_TOKEN || '';
// Local RAG store (studio) for Chairman semantic recall over imported memories.
// JSONL (one {memory_id, kind, title, summary, source_url, vector} record per line)
// keeps this dependency-free — brute-force cosine at personal scale is instant.
const RAG_STORE_PATH = process.env.RAG_STORE_PATH || path.join(os.homedir(), '.launchpad', 'rag.jsonl');
const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const OLLAMA_EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text';

function tlsAvailable(): boolean {
  const certPath = path.join(os.homedir(), '.launchpad-certs', 'cert.pem');
  const keyPath = path.join(os.homedir(), '.launchpad-certs', 'key.pem');
  return fs.existsSync(certPath) && fs.existsSync(keyPath);
}

const HEARTBEAT_INTERVAL = 30000; // 30 seconds
const POLL_INTERVAL = 5000; // 5 seconds

// Markers of an agent CLI's interactive question/select UI. A pane frozen on one
// of these is blocked waiting for input, not finished — and any text pasted into
// it is eaten as menu-navigation keystrokes (this silently killed the demo
// auto-deploy on 2026-07-09).
const DIALOG_MARKERS = ['Enter to select', 'Ready to submit', 'Esc to cancel', 'esc to cancel', '❯ 1.'];
function paneShowsDialog(pane: string): boolean {
  // Only the tail counts — a dismissed dialog stays in scrollback and must not
  // read as "still blocked" after the run has moved on.
  const tail = pane.split('\n').filter((l) => l.trim()).slice(-25).join('\n');
  return DIALOG_MARKERS.some((m) => tail.includes(m));
}
const SCHEDULER_TICK_MS = 30000; // master: dispatch due scheduled jobs
const RECONCILE_TICK_MS = 60000; // master: fleet drift reconciliation
const MASTER_REFRESH_MS = 300000; // re-read master_scheduler_hostname setting
const TMUX_PREFIX = 'lp-';
const TMUX_AGENT_PREFIX = 'lp-agent-';
const TMUX_SYNC_PREFIX = 'lp-sync-';

if (!MARSHAL_URL) {
  console.error('ERROR: MARSHAL_URL is required');
  process.exit(1);
}
if (!MARSHAL_TOKEN && !MARSHAL_PASSWORD) {
  console.error('ERROR: MARSHAL_TOKEN or MARSHAL_PASSWORD is required');
  process.exit(1);
}

// ─── State ──────────────────────────────────────────────────

let machineId: string | null = null;
let sessionCookie: string | null = null;
let terminalServerProcess: ChildProcess | null = null;

// ─── Auth ───────────────────────────────────────────────────

async function authenticate(): Promise<void> {
  if (MARSHAL_TOKEN) {
    // Bearer token auth — no login needed
    console.log('[auth] Using API token');
    return;
  }
  console.log(`[auth] Authenticating with ${MARSHAL_URL}...`);
  const res = await fetch(`${MARSHAL_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: MARSHAL_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Authentication failed: ${res.status} ${res.statusText}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const match = setCookie.match(/lp_session=([^;]+)/);
    if (match) {
      sessionCookie = `lp_session=${match[1]}`;
      console.log('[auth] Authenticated successfully');
      return;
    }
  }
  const data = await res.json().catch(() => ({}));
  if (data.token) {
    sessionCookie = `lp_session=${data.token}`;
    console.log('[auth] Authenticated via token');
    return;
  }
  throw new Error('Authentication succeeded but no session cookie received');
}

async function apiRequest(path: string, options?: RequestInit): Promise<any> {
  if (!MARSHAL_TOKEN && !sessionCookie) await authenticate();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (MARSHAL_TOKEN) {
    headers['Authorization'] = `Bearer ${MARSHAL_TOKEN}`;
  } else if (sessionCookie) {
    headers['Cookie'] = sessionCookie;
  }

  const res = await fetch(`${MARSHAL_URL}/api${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && !MARSHAL_TOKEN) {
    console.log('[auth] Session expired, re-authenticating...');
    await authenticate();
    headers['Cookie'] = sessionCookie!;
    const retry = await fetch(`${MARSHAL_URL}/api${path}`, { ...options, headers });
    if (!retry.ok) throw new Error(`API error: ${retry.status}`);
    return retry.json();
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error.error || `API error: ${res.status}`);
  }
  return res.json();
}

// ─── Knowledge-layer sync (pastebin → marshal, summarize + embed on studio) ──
// Only the master (studio) runs the pastebin_sync job. Import upserts are deduped
// server-side; summaries + embeddings are generated free with the local claude CLI
// and Ollama, then stored in the studio-local RAG store for Chairman recall.

/** Fetch a URL and reduce it to plain-ish text for summarization input. */
async function fetchReadableText(url: string, maxChars = 12000): Promise<string> {
  // Hard timeout: some pages (e.g. auth-walled SPAs) never finish, which would
  // otherwise block the whole enrichment pass and the embed step behind it.
  const res = await fetch(url, {
    headers: { 'User-Agent': 'marshal-ReadingList/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`fetch ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  let text = await res.text();
  if (ct.includes('html') || /<html/i.test(text)) {
    text = text
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ');
  }
  return text.trim().slice(0, maxChars);
}

/** Summarize text with the local claude CLI ($0). Machine-facing, terse. */
function summarizeLocally(kind: string, title: string, text: string): string {
  const claudeBin = (process.env.MARSHAL_CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude')).replace(/^~(?=\/)/, os.homedir());
  const prompt =
    `Write a terse, machine-facing summary of the following ${kind} for an AI board's memory index. ` +
    `3-5 lines: what it is, the key claims/takeaways, and why it might matter to a solo founder running an AI-agent fleet. ` +
    `No preamble, no markdown headers.\n\nTITLE: ${title || '(untitled)'}\n\n${text.slice(0, 12000)}`;
  const out = execSync(
    `${JSON.stringify(claudeBin)} --dangerously-skip-permissions -p --output-format text`,
    { input: prompt, encoding: 'utf-8', timeout: 3 * 60 * 1000, maxBuffer: 2 * 1024 * 1024 }
  ).trim();
  return out.slice(0, 2000);
}

/** Embed summarized-but-unembedded rows into the studio RAG store; mark embedded_at. */
async function embedPending(): Promise<number> {
  let embedded = 0;
  const batches: Array<{ endpoint: string; kind: string }> = [
    { endpoint: '/fleet/ai-memories?needs_embed=1&limit=100', kind: 'ai_memory' },
    { endpoint: '/fleet/saved-pages?needs_embed=1&limit=100', kind: 'saved_page' },
  ];
  for (const { endpoint, kind } of batches) {
    let rows: any[] = [];
    try { rows = await apiRequest(endpoint) as any[]; } catch { continue; }
    for (const r of (Array.isArray(rows) ? rows : [])) {
      try {
        const title = (r.title || '').toString();
        const summary = (r.summary || '').toString();
        const vector = await embedText(`${title}\n\n${summary}`, OLLAMA_URL, OLLAMA_EMBED_MODEL);
        const rec: RagRecord = { memory_id: r.id, kind, title, summary, source_url: r.source_url || r.url || '', vector };
        upsertRecords([rec], RAG_STORE_PATH);
        const patchPath = kind === 'ai_memory' ? `/fleet/ai-memories/${r.id}` : `/fleet/saved-pages/${r.id}`;
        await apiRequest(patchPath, { method: 'PATCH', body: JSON.stringify({ embedded_at: new Date().toISOString() }) });
        embedded++;
      } catch (err) {
        // Ollama down / model missing → stop this batch; retried next run via needs_embed.
        console.error(`[knowledge] embed failed (${kind} ${r.id}):`, (err as any)?.message || err);
        break;
      }
    }
  }
  return embedded;
}

/** Summarize (then embed) newly-imported items lacking a summary. Best-effort. */
async function enrichKnowledge(): Promise<{ summarized: number; embedded: number }> {
  let summarized = 0;
  // AI memories + pastebin notes needing a summary (full=1 gives us the content).
  try {
    const mems = await apiRequest('/fleet/ai-memories?needs_summary=1&full=1&limit=40') as any[];
    for (const m of (Array.isArray(mems) ? mems : [])) {
      try {
        const summary = summarizeLocally('conversation or note', m.title || '', (m.content || m.preview || '').toString());
        if (summary) { await apiRequest(`/fleet/ai-memories/${m.id}`, { method: 'PATCH', body: JSON.stringify({ summary }) }); summarized++; }
      } catch (err) { console.error('[knowledge] summarize memory failed:', (err as any)?.message || err); }
    }
  } catch (err) { console.error('[knowledge] list memories failed:', (err as any)?.message || err); }
  // Saved pages needing a summary — fetch the page text first.
  try {
    const pages = await apiRequest('/fleet/saved-pages?needs_summary=1&limit=40') as any[];
    for (const p of (Array.isArray(pages) ? pages : [])) {
      try {
        const pageText = await fetchReadableText(p.url).catch(() => `${p.title || ''}\n${p.note || ''}`);
        const summary = summarizeLocally('web page', p.title || p.url, pageText);
        if (summary) { await apiRequest(`/fleet/saved-pages/${p.id}`, { method: 'PATCH', body: JSON.stringify({ summary }) }); summarized++; }
      } catch (err) { console.error('[knowledge] summarize page failed:', (err as any)?.message || err); }
    }
  } catch (err) { console.error('[knowledge] list pages failed:', (err as any)?.message || err); }
  const embedded = await embedPending();
  return { summarized, embedded };
}

// ─── Network ────────────────────────────────────────────────

function getLocalIp(): string | null {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return null;
}

// ─── Tmux Helpers ───────────────────────────────────────────

function tmuxSessionName(slug: string): string {
  return `${TMUX_AGENT_PREFIX}${slug}`;
}

function tmuxSyncSessionName(slug: string): string {
  return `${TMUX_SYNC_PREFIX}${slug}`;
}

// All tmux verbs accept an optional `box`. When the project is NOT isolated (box
// undefined or box.isolated=false) wrapTmuxShell returns the command string UNCHANGED,
// so the emitted command is byte-for-byte identical to `main`. When isolated, the verb
// is routed to the project's container's tmux via `docker exec` (invariant #5).
function hasSession(sessionName: string, box?: Box): boolean {
  try {
    execSync(wrapTmuxShell(box?.slug ?? '', `tmux has-session -t ${sessionName} 2>/dev/null`, !!box?.isolated));
    return true;
  } catch {
    return false;
  }
}

function createSession(sessionName: string, cwd: string, box?: Box): void {
  if (hasSession(sessionName, box)) return;
  // Inside the box the project is mounted at /workspace; an isolation_workdir
  // override narrows the start dir to a subfolder (invariant #6).
  const sessionCwd = box?.isolated ? boxWorkdir(box.workdir) : cwd;
  execSync(wrapTmuxShell(box?.slug ?? '', `tmux new-session -d -s ${sessionName} -c ${JSON.stringify(sessionCwd)}`, !!box?.isolated));
  console.log(`[tmux] Created session ${sessionName} in ${sessionCwd}${box?.isolated ? ` (box ${box.slug})` : ''}`);
}

function killSession(sessionName: string, box?: Box): void {
  try {
    execSync(wrapTmuxShell(box?.slug ?? '', `tmux kill-session -t ${sessionName} 2>/dev/null`, !!box?.isolated));
  } catch { /* ignore */ }
}

function capturePane(sessionName: string, lines = 500, box?: Box): string {
  try {
    return execSync(wrapTmuxShell(box?.slug ?? '', `tmux capture-pane -t ${sessionName} -p -S -${lines}`, !!box?.isolated), { encoding: 'utf-8' });
  } catch {
    return '';
  }
}

function paneCurrentCommand(sessionName: string, box?: Box): string {
  try {
    return execSync(wrapTmuxShell(box?.slug ?? '', `tmux display-message -p -t ${sessionName} '#{pane_current_command}'`, !!box?.isolated), { encoding: 'utf-8' }).trim();
  } catch {
    return '';
  }
}

// True when the pane's foreground process is just a shell — i.e. no agent CLI is
// alive in the session. Pasting a prompt into such a pane silently executes
// nothing (the shell or a stray stdin-reader swallows it), and the idle monitor
// would then mark the run "done" after 30s without any work having happened.
function paneIsBareShell(sessionName: string, box?: Box): boolean {
  const cmd = paneCurrentCommand(sessionName, box).replace(/^-/, '');
  return ['zsh', 'bash', 'sh', 'fish', 'dash', 'ksh', 'tcsh'].includes(cmd);
}

// ─── Terminal snapshot relay (demand-driven) ────────────────
// Push the live agent pane to the cloud so members can watch the terminal from
// anywhere — phone, off-LAN — without a direct WebSocket to this machine. The
// browser polls GET /projects/:id/terminal-snapshot.
//
// To avoid constant D1 writes when nobody is looking, this is demand-driven: each
// tick we do ONE cheap read (/machines/terminal-watch) for projects a browser is
// actively viewing, and capture+push ONLY those panes. No viewer → no captures,
// no writes. We also skip pushing when the pane is byte-for-byte unchanged.
const lastSnapshotHash = new Map<string, string>();

// Resolve which live tmux session to mirror for a project. Prefer the fleet
// execution session (`lp-agent-<slug>`) when a prompt is actively running; else
// fall back to the interactive session (`lp-<slug>`) — the one the full xterm
// terminal tab uses, where the user launches Claude Code. Returns null if neither
// exists on this machine.
function sessionForSlug(slug: string, isolated = false): string | null {
  const box: Box | undefined = isolated ? { slug, isolated: true } : undefined;
  const agent = `${TMUX_AGENT_PREFIX}${slug}`;
  if (hasSession(agent, box)) return agent;
  const interactive = `${TMUX_PREFIX}${slug}`;
  if (hasSession(interactive, box)) return interactive;
  return null;
}

// ─── Live terminal approvals (Claude Code permission prompts) ───────────────
// Scan interactive tmux sessions for a "Do you want to proceed?" prompt and
// report it so the operator can approve from the Revenue tab; then send the keystroke they
// pick back into the session. Only interactive `lp-<slug>` sessions are scanned
// — `lp-agent-<slug>` runs with --dangerously-skip-permissions and never prompts.

function listInteractiveSessions(): { session: string; slug: string }[] {
  try {
    const out = execSync('tmux list-sessions -F "#{session_name}" 2>/dev/null', { encoding: 'utf-8' });
    return out.trim().split('\n').filter(Boolean)
      .filter(n => n.startsWith(TMUX_PREFIX) && !n.startsWith(TMUX_AGENT_PREFIX))
      .map(n => ({ session: n, slug: n.slice(TMUX_PREFIX.length) }));
  } catch {
    return [];
  }
}

// Visible screen only (no scrollback) so a stale prompt in history can't be
// mistaken for a live one.
function captureVisible(session: string): string {
  try {
    return execSync(`tmux capture-pane -t ${session} -p 2>/dev/null`, { encoding: 'utf-8' });
  } catch {
    return '';
  }
}

const stripBox = (s: string) => s.replace(/[│╭╮╰╯─]/g, '').trim();

// Detect a Claude Code permission prompt in a visible pane. Returns the question
// and its numbered options, or null. Matches "Do you want to …?" followed by a
// numbered option list (1. Yes / 2. … / 3. No …).
function detectApprovalPrompt(pane: string): { question: string; options: { n: string; label: string }[] } | null {
  const lines = pane.split('\n').map(stripBox).filter(Boolean);
  let qIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/do you want to /i.test(lines[i])) { qIdx = i; break; }
  }
  if (qIdx === -1) return null;
  const question = lines[qIdx].replace(/^[^A-Za-z]*/, '').trim();
  const options: { n: string; label: string }[] = [];
  for (let i = qIdx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^[❯>›]?\s*(\d+)\.\s+(.+)$/);
    if (m) options.push({ n: m[1], label: m[2].trim().slice(0, 160) });
  }
  if (!options.some(o => o.n === '1')) return null; // no live choice list
  return { question: question.slice(0, 300), options };
}

function approvalFingerprint(session: string, question: string, options: { n: string; label: string }[]): string {
  const basis = session + '|' + question + '|' + options.map(o => o.n + o.label).join('|');
  return crypto.createHash('sha1').update(basis).digest('hex').slice(0, 16);
}

async function scanTerminalApprovals(): Promise<void> {
  if (!machineId) return;
  const prompts: any[] = [];
  for (const { session, slug } of listInteractiveSessions()) {
    const pane = captureVisible(session);
    if (!pane || !/do you want to /i.test(pane)) continue;
    const det = detectApprovalPrompt(pane);
    if (!det) continue;
    prompts.push({
      session_name: session,
      slug,
      question: det.question,
      options: det.options,
      fingerprint: approvalFingerprint(session, det.question, det.options),
    });
  }
  try {
    await apiRequest('/machines/terminal-approvals/report', {
      method: 'POST',
      body: JSON.stringify({ machine_id: machineId, prompts }),
    });
  } catch { /* transient — next tick retries */ }
}

async function dispatchTerminalApprovals(): Promise<void> {
  if (!machineId) return;
  let approvals: any[] = [];
  try {
    const res = await apiRequest(`/machines/terminal-approvals/dispatch?machine_id=${machineId}`);
    approvals = res.approvals || [];
  } catch { return; }
  for (const a of approvals) {
    if (!a.session_name || !a.answer) continue;
    try {
      execSync(`tmux has-session -t ${a.session_name} 2>/dev/null`);
    } catch { continue; } // session gone — leave the row; report will resolve it
    try {
      execSync(`tmux send-keys -t ${a.session_name} ${JSON.stringify(String(a.answer))} Enter`);
      await apiRequest(`/machines/terminal-approvals/${a.id}/sent`, { method: 'POST' });
      console.log(`[approvals] Sent "${a.answer}" to ${a.session_name}`);
    } catch (e: any) {
      console.error(`[approvals] Failed to send to ${a.session_name}: ${e.message}`);
    }
  }
}

// Drain queued "send prompt" input from the browser and type it into the live
// session for each project on this machine. Input for a project whose session
// lives on another machine is left unconsumed for that machine to pick up.
async function drainTerminalInput(): Promise<void> {
  let pending: Array<{ id: string; project_id: string; slug: string; text: string; submit_enter: number; control: string | null; isolated?: number }>;
  try {
    const res = await apiRequest('/machines/terminal-input') as { inputs: typeof pending };
    pending = res.inputs || [];
  } catch {
    return;
  }
  if (pending.length === 0) return;
  const consumed: string[] = [];
  for (const inp of pending) {
    // 'snapshot' is a project-level VCS action, not terminal input — it needs no
    // live session and runs on whichever machine has the checkout on disk.
    if (inp.control === 'snapshot') {
      if (await handleSnapshotInput(inp)) consumed.push(inp.id);
      continue;
    }
    const box: Box | undefined = inp.isolated ? { slug: inp.slug, isolated: true } : undefined;
    const session = sessionForSlug(inp.slug, !!inp.isolated);
    if (!session) {
      // No live pane on this machine. A 'terminate' for an already-dead session
      // has nothing to kill, so consume it rather than re-fetching it forever.
      if (inp.control === 'terminate') consumed.push(inp.id);
      continue; // otherwise leave for the owning machine
    }
    const ok = inp.control
      ? sendControlToSession(session, inp.control, box)
      : sendToSession(session, inp.text, inp.submit_enter !== 0, box);
    if (ok) consumed.push(inp.id);
  }
  if (consumed.length) {
    try {
      await apiRequest('/machines/terminal-input/consume', {
        method: 'POST',
        body: JSON.stringify({ ids: consumed }),
      });
    } catch { /* will re-fetch next tick; sendToSession is idempotent enough for prompts */ }
  }
}

// Run a "Create snapshot" request (jj commit-all + push) for a project. Returns
// true once handled (so the relay row is consumed). Returns false when this
// machine doesn't have the checkout, leaving the request for the machine that
// does (the relay's 5-minute window expires it if no machine has it). Progress
// is reported via sync_state so the existing sync indicator reflects it.
async function handleSnapshotInput(inp: { project_id: string; slug: string; text?: string }): Promise<boolean> {
  // The request carries its target machine in `text` (resolved server-side from
  // the project's Execution Target). Only that machine runs the snapshot, so we
  // capture the working copy where the latest code actually is — not some other
  // machine that merely has a (possibly stale) checkout.
  const target = (inp.text || '').trim();
  if (target && target !== machineId) return false; // not ours — leave it for the target machine
  const projectPath = await getProjectPath(inp.project_id, inp.slug);
  if (!projectPath || !fs.existsSync(path.join(projectPath, '.git'))) {
    if (target === machineId) {
      // We're the designated machine but the project isn't checked out here — surface it.
      await reportSyncState(inp.project_id, 'error', 'push', 'project is not checked out on the selected machine');
      return true;
    }
    return false; // untargeted and not here — leave for a machine that has the checkout
  }
  await reportSyncState(inp.project_id, 'pushing', 'push', null);
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const res = jjSnapshotAndPush(projectPath, `[marshal] snapshot ${inp.slug} (${MACHINE_NAME}) ${stamp}`);
  await reportSyncState(inp.project_id, res.success ? 'idle' : 'error', 'push', res.success ? null : (res.error || 'snapshot failed'));
  if (res.success) console.log(`[snapshot] ${inp.slug} saved ${res.hash || ''}${res.note ? ` (${res.note})` : ''}`);
  else console.error(`[snapshot] ${inp.slug} failed: ${res.error}`);
  return true;
}

async function pushTerminalSnapshots(): Promise<void> {
  let watched: Array<{ project_id: string; slug: string; isolated?: number }>;
  try {
    const res = await apiRequest('/machines/terminal-watch') as { projects: typeof watched };
    watched = res.projects || [];
  } catch {
    return; // transient — nothing to do this tick
  }
  if (watched.length === 0) return; // nobody watching → no captures, no writes

  for (const { project_id, slug, isolated } of watched) {
    const box: Box | undefined = isolated ? { slug, isolated: true } : undefined;
    const session = sessionForSlug(slug, !!isolated);
    if (!session) continue; // no live pane for this project on this machine
    const content = capturePane(session, 200, box);
    if (!content.trim()) continue;
    const hash = crypto.createHash('md5').update(content).digest('hex');
    if (lastSnapshotHash.get(session) === hash) continue; // unchanged → skip push
    try {
      await apiRequest('/machines/terminal-snapshot', {
        method: 'POST',
        body: JSON.stringify({ project_id, machine_id: machineId, session, content }),
      });
      lastSnapshotHash.set(session, hash);
    } catch { /* transient — retry next tick */ }
  }
}

function sendToSession(sessionName: string, text: string, submitEnter = true, box?: Box): boolean {
  try {
    const isolated = !!box?.isolated;
    const slug = box?.slug ?? '';
    const hash = crypto.createHash('md5').update(text).digest('hex').substring(0, 10);
    const fileName = `lp-agent-prompt-${hash}.md`;
    // When isolated, write the payload into the per-box scratch dir (which IS the box's
    // /tmp); the in-box tmux loads it from /tmp/<file>. When not isolated, both are /tmp.
    const tempPath = path.join(payloadHostDir(slug, isolated), fileName);
    const bufPath = payloadContainerPath(slug, fileName, isolated);
    fs.writeFileSync(tempPath, text, 'utf-8');
    execSync(wrapTmuxShell(slug, `tmux load-buffer ${bufPath}`, isolated));
    execSync(wrapTmuxShell(slug, `tmux paste-buffer -t ${sessionName}`, isolated));
    if (submitEnter) {
      setTimeout(() => {
        try { execSync(wrapTmuxShell(slug, `tmux send-keys -t ${sessionName} Enter`, isolated)); } catch { /* ignore */ }
      }, 200);
    }
    console.log(`[tmux] Sent prompt to ${sessionName}`);
    return true;
  } catch (e: any) {
    console.error(`[tmux] Failed to send to ${sessionName}:`, e.message);
    return false;
  }
}

// Apply a relayed control signal to a live session. 'ctrl-c' interrupts the
// running foreground task (like pressing Ctrl+C); 'terminate' interrupts then
// kills the whole tmux session.
function sendControlToSession(sessionName: string, control: string, box?: Box): boolean {
  const isolated = !!box?.isolated;
  const slug = box?.slug ?? '';
  try {
    if (control === 'ctrl-c') {
      execSync(wrapTmuxShell(slug, `tmux send-keys -t ${sessionName} C-c`, isolated));
    } else if (control === 'terminate') {
      try { execSync(wrapTmuxShell(slug, `tmux send-keys -t ${sessionName} C-c`, isolated)); } catch { /* best effort */ }
      execSync(wrapTmuxShell(slug, `tmux kill-session -t ${sessionName}`, isolated));
    } else {
      console.error(`[tmux] Unknown control '${control}' for ${sessionName}`);
      return false;
    }
    console.log(`[tmux] Sent control '${control}' to ${sessionName}`);
    return true;
  } catch (e: any) {
    console.error(`[tmux] Failed to send control '${control}' to ${sessionName}:`, e.message);
    return false;
  }
}

// ─── Git Helpers ────────────────────────────────────────────

function gitStatus(cwd: string): string {
  try {
    return execSync('git status --porcelain', { cwd, encoding: 'utf-8' }).trim();
  } catch {
    return '';
  }
}

function gitCommitAndPush(cwd: string, message: string): { success: boolean; hash?: string; error?: string } {
  try {
    execSync('git add -A', { cwd });
    execSync(`git commit -m ${JSON.stringify(message)}`, { cwd });
    const hash = execSync('git rev-parse --short HEAD', { cwd, encoding: 'utf-8' }).trim();
    execSync('git push', { cwd, timeout: 60000 });
    return { success: true, hash };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

function gitPull(cwd: string): { success: boolean; error?: string } {
  try {
    execSync('git pull --rebase', { cwd, timeout: 60000 });
    return { success: true };
  } catch (e: any) {
    if (e.message?.includes('CONFLICT')) {
      return { success: false, error: 'conflict' };
    }
    return { success: false, error: e.message };
  }
}

// Read the origin remote URL of an existing checkout (empty string if none).
function getRemoteUrl(cwd: string): string {
  try {
    return execSync('git config --get remote.origin.url', { cwd, encoding: 'utf-8' }).trim();
  } catch {
    return '';
  }
}

// Clone `url` into `dest`, creating the parent directory first. Used when a
// machine is asked to sync a project it doesn't yet have checked out.
function gitClone(url: string, dest: string): { success: boolean; error?: string } {
  try {
    const parent = path.dirname(dest);
    fs.mkdirSync(parent, { recursive: true });
    execSync(`git clone ${JSON.stringify(url)} ${JSON.stringify(dest)}`, { timeout: 300000, stdio: 'pipe' });
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.stderr?.toString?.() || e.message };
  }
}

// One-click "snapshot": save the current working state of a project and push it
// to the remote, using Jujutsu (jj). jj auto-snapshots the whole working copy
// (no `git add` needed), which is friendlier for non-git users than the staged
// commit dance. The repo is colocated with the existing git checkout on first
// use, so plain `git` keeps working too. A no-op (clean tree, nothing unpushed)
// is reported as success. Powers the "Create snapshot" button.
function jjSnapshotAndPush(cwd: string, message: string): { success: boolean; hash?: string; error?: string; note?: string } {
  try {
    execSync('jj --version', { cwd, stdio: 'pipe' });
  } catch {
    // jj not installed — fall back to plain git: commit everything and push.
    const dirty = !!gitStatus(cwd);
    if (!dirty) {
      try {
        execSync('git push', { cwd, timeout: 60000, stdio: 'pipe' });
        return { success: true, note: 'jj not installed — pushed pending commits via git' };
      } catch (e: any) {
        return { success: false, error: (e.stderr?.toString?.() || e.message || 'git push failed').toString().slice(0, 600) };
      }
    }
    const res = gitCommitAndPush(cwd, message);
    return res.success ? { ...res, note: 'jj not installed — snapshotted via git' } : res;
  }
  try {
    const remote = (() => {
      try { return execSync('git remote', { cwd, encoding: 'utf-8' }).split('\n')[0].trim(); } catch { return ''; }
    })() || 'origin';
    let branch = '';
    try { branch = execSync('git symbolic-ref --short HEAD', { cwd, encoding: 'utf-8' }).trim(); } catch { /* detached */ }
    if (!branch) return { success: false, error: 'detached HEAD — check out a branch before snapshotting' };
    // Colocate jj with the existing git repo on first use (idempotent).
    if (!fs.existsSync(path.join(cwd, '.jj'))) {
      execSync('jj git init --colocate', { cwd, stdio: 'pipe' });
    }
    const dirty = !!gitStatus(cwd);
    if (dirty) {
      // jj snapshots all working-copy changes into @ automatically; describe + new
      // finalizes that snapshot as an immutable commit and starts a fresh wc on top.
      execSync(`jj describe -m ${JSON.stringify(message)}`, { cwd, stdio: 'pipe' });
      execSync('jj new', { cwd, stdio: 'pipe' });
    }
    // Track the remote bookmark if it already exists (required after colocate so
    // the push isn't blocked by a non-tracking remote bookmark), then advance our
    // branch bookmark to the finalized snapshot (@-) and push it.
    try { execSync(`jj bookmark track ${JSON.stringify(branch + '@' + remote)}`, { cwd, stdio: 'pipe' }); } catch { /* nothing to track yet */ }
    execSync(`jj bookmark set ${JSON.stringify(branch)} -r @-`, { cwd, stdio: 'pipe' });
    execSync(`jj git push --bookmark ${JSON.stringify(branch)} --remote ${JSON.stringify(remote)}`, { cwd, timeout: 120000, stdio: 'pipe' });
    let hash = '';
    try { hash = execSync(`git rev-parse --short ${JSON.stringify(branch)}`, { cwd, encoding: 'utf-8' }).trim(); } catch { /* informational */ }
    return { success: true, hash, note: dirty ? undefined : 'no working changes; pushed any pending commits' };
  } catch (e: any) {
    const msg = (e.stderr?.toString?.() || e.stdout?.toString?.() || e.message || 'snapshot failed').toString().trim();
    return { success: false, error: msg.slice(0, 600) };
  }
}

// Render a read-only view of a project's commit graph: the jj log (which shows
// the change graph with bookmarks — great for understanding jj branching) plus a
// git --graph view. Both are read-only; --ignore-working-copy keeps jj from
// snapshotting/mutating state on a mere view. Powers the "Git Tree" tab.
function computeVcsGraph(cwd: string): string {
  const sections: string[] = [];
  if (fs.existsSync(path.join(cwd, '.jj'))) {
    try {
      const j = execSync('jj log --ignore-working-copy --color never --no-pager -n 60', { cwd, encoding: 'utf-8', timeout: 15000 });
      sections.push('# jj log\n\n' + j.replace(/\s+$/, ''));
    } catch (e: any) {
      sections.push('# jj log\n\n(error: ' + ((e.stderr?.toString?.() || e.message || '').slice(0, 300)) + ')');
    }
  } else {
    sections.push('# jj log\n\n(not a jj repo yet — it colocates automatically the first time you Create a snapshot)');
  }
  try {
    const g = execSync('git -c color.ui=never log --graph --oneline --decorate --all -n 60', { cwd, encoding: 'utf-8', timeout: 15000 });
    sections.push('# git log --graph\n\n' + g.replace(/\s+$/, ''));
  } catch (e: any) {
    sections.push('# git log --graph\n\n(error: ' + ((e.stderr?.toString?.() || e.message || '').slice(0, 300)) + ')');
  }
  const out = sections.join('\n\n');
  return out.length > 60_000 ? out.slice(0, 60_000) : out;
}

// Structured recent commits (hash, parents, ref decorations, subject, author,
// date) across all branches, in topo order — drives the graphical SVG commit
// graph in the Git Tree tab. Fields are separated by 0x1f (git's %x1f).
function computeVcsCommits(cwd: string): Array<{ h: string; p: string[]; refs: string; s: string; a: string; d: string }> {
  try {
    const fmt = ['%h', '%p', '%D', '%s', '%an', '%ad'].join('%x1f');
    const out = execSync(
      `git -c color.ui=never log --all --topo-order -n 120 --date=short --pretty=format:"${fmt}"`,
      { cwd, encoding: 'utf-8', timeout: 15000 }
    );
    const SEP = String.fromCharCode(31);
    return out.split('\n').filter(Boolean).map(line => {
      const [h, p, refs, s, a, d] = line.split(SEP);
      return { h: h || '', p: p ? p.split(' ').filter(Boolean) : [], refs: refs || '', s: s || '', a: a || '', d: d || '' };
    });
  } catch {
    return [];
  }
}

// Drain pending "Git Tree" refresh requests. A viewer's GET marks vcs_graph with
// requested_at + the project's Execution Target machine; only that machine (or,
// if none was resolved, whichever machine has the checkout) produces the graph,
// so the view reflects the machine the project actually runs on.
async function drainVcsRequests(): Promise<void> {
  let pending: Array<{ project_id: string; slug: string; target_machine_id: string | null }>;
  try {
    const res = await apiRequest('/machines/vcs-requests') as { requests: typeof pending };
    pending = res.requests || [];
  } catch {
    return;
  }
  if (pending.length === 0) return;
  for (const req of pending) {
    if (req.target_machine_id && req.target_machine_id !== machineId) continue; // not our machine
    const projectPath = await getProjectPath(req.project_id, req.slug);
    if (!projectPath || !fs.existsSync(path.join(projectPath, '.git'))) {
      if (req.target_machine_id === machineId) {
        try {
          await apiRequest('/machines/vcs-graph', {
            method: 'POST',
            body: JSON.stringify({ project_id: req.project_id, machine_id: machineId, error: 'project is not checked out on the selected machine' }),
          });
        } catch { /* transient */ }
      }
      continue; // untargeted + not here → leave for the machine that has the checkout
    }
    const content = computeVcsGraph(projectPath);
    const commits = computeVcsCommits(projectPath);
    try {
      await apiRequest('/machines/vcs-graph', {
        method: 'POST',
        body: JSON.stringify({ project_id: req.project_id, machine_id: machineId, content, commits }),
      });
    } catch { /* transient — retry next tick */ }
  }
}

// ─── Terminal Server ────────────────────────────────────────

function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(true));
    server.once('listening', () => { server.close(); resolve(false); });
    server.listen(port, '127.0.0.1');
  });
}

async function ensureTerminalServer(): Promise<void> {
  const inUse = await isPortInUse(TERMINAL_PORT);
  if (inUse) {
    console.log(`[terminal] Terminal server already running on port ${TERMINAL_PORT}`);
    return;
  }

  console.log(`[terminal] Starting terminal server on ${TERMINAL_HOST}:${TERMINAL_PORT}...`);
  const agentDir = path.dirname(new URL(import.meta.url).pathname);
  const serverScript = path.join(agentDir, 'terminal-server.ts');

  terminalServerProcess = spawn('npx', ['tsx', serverScript], {
    env: {
      ...process.env,
      TERMINAL_PORT: String(TERMINAL_PORT),
      TERMINAL_HOST: TERMINAL_HOST,
    },
    stdio: 'inherit',
    detached: false,
  });

  terminalServerProcess.on('exit', (code) => {
    console.log(`[terminal] Terminal server exited with code ${code}`);
    terminalServerProcess = null;
  });

  // Wait for it to start
  await new Promise(resolve => setTimeout(resolve, 2000));
}

// ─── Heartbeat ──────────────────────────────────────────────

async function sendHeartbeat(): Promise<{ queue: any[]; needs_pull: any[] }> {
  const advertisedIp = MACHINE_IP_OVERRIDE || getLocalIp();
  const data = await apiRequest('/machines/heartbeat', {
    method: 'POST',
    body: JSON.stringify({
      hostname: process.env.MACHINE_HOSTNAME || os.hostname(),
      display_name: MACHINE_NAME,
      ip_address: advertisedIp,
      terminal_url: TERMINAL_URL_OVERRIDE || `${tlsAvailable() ? 'wss' : 'ws'}://${advertisedIp || 'localhost'}:${TERMINAL_PORT}`,
      tags: MACHINE_TAGS,
    }),
  });

  if (!machineId && data.machine_id) {
    machineId = data.machine_id;
    console.log(`[heartbeat] Registered as machine ${machineId}`);
  }

  return data;
}

// ─── Execution ──────────────────────────────────────────────

async function getProjectPath(projectId: string, slug: string): Promise<string | null> {
  // Check for path override for this machine
  try {
    const overrides = await apiRequest(`/projects/${projectId}/path-overrides`);
    const override = overrides.find((o: any) => o.machine_id === machineId);
    if (override) return override.path;
  } catch { /* ignore */ }

  // Get project's default path
  try {
    const project = await apiRequest(`/projects/${projectId}`);
    if (project.project_path) return project.project_path;
    if (project.local_directory) return project.local_directory;
    if (PROJECTS_ROOT) return path.join(PROJECTS_ROOT, slug);
  } catch { /* ignore */ }

  return null;
}

// Generation meta-runs: they write only to /tmp or docs, change no product
// behavior, and must stay paid-API-free. Used to skip the living-spec preamble,
// the post-run SPEC.md upload (except the SPEC bootstrap itself), the status
// snapshot and the auto-deploy trigger.
const GEN_META_TITLES = new Set([
  'Generate README',
  'Generate Action Plan',
  'Generate Prompt',
  'Generate Prompt (Workflow)',
  'Generate Plan',
  'Sync to Ideation (comprehensive)',
  'Generate SPEC',
]);

async function executeQueueEntry(entry: any): Promise<void> {
  console.log(`[execute] Picking up queue entry ${entry.id}: ${entry.prompt_title || 'untitled'}`);

  // Mark as picked up
  await apiRequest(`/execution-queue/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'picked_up', picked_up_at: new Date().toISOString() }),
  });

  // Get project info
  let project: any;
  try {
    project = await apiRequest(`/projects/${entry.project_id}`);
  } catch (e: any) {
    console.error(`[execute] Failed to get project: ${e.message}`);
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: `Failed to get project: ${e.message}` }),
    });
    return;
  }

  const projectPath = await getProjectPath(entry.project_id, project.slug);
  if (!projectPath || !fs.existsSync(projectPath)) {
    const msg = projectPath ? `Project path does not exist: ${projectPath}` : 'No project path configured';
    console.error(`[execute] ${msg}`);
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: msg }),
    });
    return;
  }

  // ─── Isolation (migration 0054) ───────────────────────────
  // Resolved from authoritative project config (SELECT * via /projects/:id).
  // When isolated=0 (default), `box` stays undefined and every tmux/CLI step below
  // is byte-for-byte identical to `main`; ensureBox is a no-op.
  const { isolated, mode: isolationMode } = resolveRunIsolation(project, securityPolicy);
  const box: Box | undefined = isolated ? { slug: project.slug, isolated: true, workdir: project.isolation_workdir } : undefined;
  if (isolated) {
    const spec: BoxSpec = {
      slug: project.slug,
      hostPath: projectPath,
      isolated: true,
      mode: isolationMode,
      // Fleet agent runs on the owner's machine → safe to inject the owner's CLI logins
      // when the project opts in, so automated agents are pre-authenticated in the box.
      shareCreds: !!(project as any).share_cli_creds,
      env: {
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      },
    };
    try {
      await ensureBox(spec);
    } catch (e: any) {
      console.error(`[execute] ${e.message}`);
      await apiRequest(`/execution-queue/${entry.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'error', error_message: e.message }),
      });
      return;
    }
  }

  // Check for existing merge conflicts (unresolved from prior operations)
  try {
    const mergeState = execSync('git status --porcelain', { cwd: projectPath, encoding: 'utf-8' });
    const hasConflictMarkers = mergeState.split('\n').some((line: string) => line.startsWith('U') || line.startsWith('AA') || line.startsWith('DD'));
    if (hasConflictMarkers) {
      console.error(`[execute] Existing merge conflict detected — blocking execution`);
      await apiRequest(`/execution-queue/${entry.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'error', error_message: 'Blocked: unresolved merge conflicts exist in the project. Resolve conflicts manually before executing prompts.' }),
      });
      await apiRequest('/execution-log', {
        method: 'POST',
        body: JSON.stringify({
          project_id: entry.project_id,
          prompt_id: entry.prompt_id,
          queue_entry_id: entry.id,
          machine_id: machineId,
          action: 'blocked_existing_conflict',
          method: 'queue',
          detail: 'Unresolved merge conflicts in working directory',
        }),
      });
      return;
    }
  } catch { /* if git status fails, proceed anyway */ }

  // Git pull before executing to ensure latest code
  console.log(`[execute] Running git pull in ${projectPath}...`);
  const pullResult = gitPull(projectPath);
  if (!pullResult.success) {
    if (pullResult.error === 'conflict') {
      console.error(`[execute] Merge conflict detected — blocking execution`);
      await apiRequest(`/execution-queue/${entry.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'error', error_message: 'Blocked: merge conflict detected during pre-execution git pull. Resolve conflicts manually.' }),
      });
      await apiRequest('/execution-log', {
        method: 'POST',
        body: JSON.stringify({
          project_id: entry.project_id,
          prompt_id: entry.prompt_id,
          queue_entry_id: entry.id,
          machine_id: machineId,
          action: 'blocked_merge_conflict',
          method: 'queue',
          detail: 'Merge conflict during pre-execution git pull',
        }),
      });
      return;
    }
    console.warn(`[execute] Git pull failed (non-conflict): ${pullResult.error}. Proceeding anyway.`);
  } else {
    console.log(`[execute] Git pull successful`);
  }

  // Check for dirty directory
  const dirty = gitStatus(projectPath);
  if (dirty) {
    console.log(`[execute] Dirty directory detected for ${project.slug}`);
    // Report dirty state and wait for user response (or auto-proceed after timeout)
    await apiRequest('/execution-log', {
      method: 'POST',
      body: JSON.stringify({
        project_id: entry.project_id,
        prompt_id: entry.prompt_id,
        queue_entry_id: entry.id,
        machine_id: machineId,
        action: 'dirty_directory_detected',
        method: 'queue',
        detail: `Uncommitted changes: ${dirty.split('\n').length} files`,
      }),
    });
    // Auto-commit dirty changes before proceeding
    console.log(`[execute] Auto-committing dirty changes...`);
    const commitResult = gitCommitAndPush(projectPath, `[marshal] Auto-commit before executing: ${entry.prompt_title || 'prompt'}`);
    if (!commitResult.success) {
      console.warn(`[execute] Auto-commit failed, proceeding anyway: ${commitResult.error}`);
    }
  }

  // Prompt-agent generation runs (README / Action Plan / Prompt / Plan): the API
  // already stamped the meta-prompt's agent_provider with the project's
  // prompt_agent_provider (or a per-prompt override), so these resolve purely from
  // the prompt — they must NOT fall back to default_agent (that's for regular
  // prompt execution and would override an explicit "claude" prompt-agent choice).
  const GENERATION_TITLES = new Set([
    'Generate README', 'Generate Action Plan', 'Generate Prompt',
    'Generate Prompt (Workflow)', 'Generate Plan',
  ]);
  const isGenerationRun = GENERATION_TITLES.has(entry.prompt_title);

  // Resolve agent: prompt override → project default → claude
  let provider = 'claude';
  let agentModel: string | null = null;
  if (entry.prompt_id) {
    try {
      const promptData = await apiRequest(`/command-prompts/${entry.prompt_id}`);
      if (promptData?.agent_provider && promptData.agent_provider !== 'claude') {
        provider = promptData.agent_provider;
      } else if (!isGenerationRun && project.default_agent && project.default_agent !== 'claude') {
        provider = project.default_agent;
      }
      agentModel = promptData?.agent_model || null;
    } catch { /* default to claude */ }
  } else if (project.default_agent && project.default_agent !== 'claude') {
    provider = project.default_agent;
  }

  // If provider is a board agent ID (not a known generic provider), look up its CLI config
  let boardAgentConfig: any = null;
  if (!['claude', 'codex', 'gemini'].includes(provider)) {
    try {
      const agents = await apiRequest('/board/agents');
      boardAgentConfig = agents.find((a: any) => a.id === provider || a.name === provider);
      if (boardAgentConfig) {
        console.log(`[execute] Using board agent: ${boardAgentConfig.name} (${boardAgentConfig.provider})`);
      }
    } catch { /* fall back to claude */ }
  }
  // The project's "Skip Permissions" toggle drives auto/unattended mode for every
  // provider — claude: --dangerously-skip-permissions; gemini (now Antigravity
  // CLI / agy): --dangerously-skip-permissions (agy has no --yolo/--skip-trust;
  // trust is via ~/.gemini/trustedFolders.json); codex: --full-auto. When off,
  // each CLI launches with its normal approval prompts.
  // Prompt-agent generation runs always skip permissions (they write to /tmp and
  // never touch the repo) so they never block on an interactive prompt.
  const skipPermsRequested = isGenerationRun || !!project.skip_permissions;
  // Security gate (marshal): auto-approve flags only when the run is sandboxed
  // (per-project box), MARSHAL_SANDBOX=container, or MARSHAL_ALLOW_DANGEROUS=1.
  const skipPerms = skipPermsRequested && dangerousAllowed(securityPolicy, isolated);
  if (skipPermsRequested && !skipPerms) {
    console.warn(`[security] auto-approve withheld (sandbox=${securityPolicy.isolation}, isolatedRun=${isolated}, allowDangerous=${securityPolicy.allowDangerous}) — isolate the project, use MARSHAL_SANDBOX=container, or set MARSHAL_ALLOW_DANGEROUS=1`);
  }
  const resolvedProvider = boardAgentConfig?.provider || provider;
  // Provider command + skip-perms flags are unchanged; when isolated they're just
  // prefixed by `docker exec` via the box-aware tmux helpers below (invariant #4).
  let launchCmd = resolveAgentLaunchCommand({
    resolvedProvider,
    skipPerms,
    agentModel,
    boardCliCommand: boardAgentConfig?.cli_command,
    boardModel: boardAgentConfig?.model,
  });
  if (!dangerousAllowed(securityPolicy, isolated)) {
    // Board-agent cli_command overrides can carry their own auto-approve flags — strip
    // them unless this run is sandboxed or the operator explicitly opted in.
    const { sanitized, stripped } = stripDangerousFlags(launchCmd);
    if (stripped.length) {
      console.warn(`[security] stripped ${stripped.join(', ')} from launch command (sandbox=${securityPolicy.isolation}, isolatedRun=${isolated})`);
      launchCmd = sanitized;
    }
  }
  console.log(`[execute] Resolved agent: ${provider} → ${resolvedProvider}, cmd: ${launchCmd}${isolated ? ` (box ${project.slug})` : ''}`);

  // Create or reuse agent tmux session — kill existing if non-default agent requested
  const isOneShot = resolvedProvider === 'codex'; // codex runs as single command, not interactive
  // Print mode (per-project opt-in, projects.print_mode): unattended claude
  // runs execute as `claude -p` single commands with a REAL exit code instead
  // of TUI paste + pane-stillness heuristics. The pane stays watchable (tee),
  // but completion is process exit — no dialogs, no dead-session ambiguity.
  const printMode = skipPerms && !isOneShot && resolvedProvider === 'claude' && !!(project as any).print_mode;
  // Runs that execute as a single shell command (codex one-shot, claude print):
  // no interactive CLI is launched and the pane legitimately returns to a shell.
  const runAsCommand = isOneShot || printMode;
  if (printMode) console.log(`[execute] Print mode active for ${project.slug} (exit-code completion)`);
  const sessionName = tmuxSessionName(project.slug);
  if (hasSession(sessionName, box) && resolvedProvider !== 'claude') {
    // Non-claude agent requested — always kill existing session to ensure correct CLI launches
    console.log(`[execute] Killing existing session for ${resolvedProvider} agent`);
    killSession(sessionName, box);
    await new Promise(resolve => setTimeout(resolve, 500));
  } else if (hasSession(sessionName, box) && !runAsCommand && paneIsBareShell(sessionName, box)) {
    // Reused claude session whose CLI is gone (stale session from a previous run,
    // possibly weeks old). Sending the prompt there would be swallowed unexecuted
    // and the run falsely marked done — kill and recreate with a fresh CLI.
    console.warn(`[execute] Session ${sessionName} has no live agent CLI (bare shell pane) — recreating`);
    killSession(sessionName, box);
    await new Promise(resolve => setTimeout(resolve, 500));
  } else if (hasSession(sessionName, box) && runAsCommand && !paneIsBareShell(sessionName, box)) {
    // The inverse for command-style runs (codex one-shot, claude print): the
    // command needs a bare SHELL — a live TUI in the pane would swallow it as
    // chat input. Kill and recreate with a fresh shell.
    console.warn(`[execute] Session ${sessionName} has a live TUI but this is a command run — recreating with a bare shell`);
    killSession(sessionName, box);
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  if (!hasSession(sessionName, box)) {
    createSession(sessionName, projectPath, box);
    // Wait for shell to be ready
    await new Promise(resolve => setTimeout(resolve, 1000));
    if (!runAsCommand) {
      // Interactive agents (claude, gemini): launch CLI first, then paste prompt later
      try {
        execSync(wrapTmuxShell(box?.slug ?? '', `tmux send-keys -t ${sessionName} ${JSON.stringify(launchCmd)} Enter`, !!box?.isolated));
        console.log(`[execute] Launched ${resolvedProvider} in ${sessionName}: ${launchCmd}${box?.isolated ? ` (box ${box.slug})` : ''}`);
      } catch (e: any) {
        console.error(`[execute] Failed to launch ${resolvedProvider}: ${e.message}`);
      }
      // Wait for agent to be ready
      const maxWait = 15000;
      const pollMs = 1000;
      let waited = 0;
      while (waited < maxWait) {
        await new Promise(resolve => setTimeout(resolve, pollMs));
        waited += pollMs;
        const pane = capturePane(sessionName, 500, box);
        if (pane.includes('❯') || pane.includes('claude>') || pane.includes('bypass permissions') || pane.includes('Gemini') || pane.includes('Antigravity')) {
          console.log(`[execute] Agent ready after ${waited}ms`);
          break;
        }
      }
    }
  }

  // Mark as executing
  await apiRequest(`/execution-queue/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'executing', started_at: new Date().toISOString() }),
  });

  // Create agent run record
  let agentRunId: string | null = null;
  try {
    const runResult = await apiRequest('/agent-runs', {
      method: 'POST',
      body: JSON.stringify({ project_id: entry.project_id, prompt_id: entry.prompt_id }),
    });
    agentRunId = runResult?.id || null;
    console.log(`[execute] Created agent run: ${agentRunId}`);
  } catch (e: any) {
    console.warn(`[execute] Failed to create agent run: ${e.message}`);
  }

  // Log execution start
  await apiRequest('/execution-log', {
    method: 'POST',
    body: JSON.stringify({
      project_id: entry.project_id,
      prompt_id: entry.prompt_id,
      queue_entry_id: entry.id,
      machine_id: machineId,
      action: 'execution_started',
      method: 'queue',
      detail: entry.prompt_title,
    }),
  });

  // Append-only local audit trail (always on, independent of the cloud API).
  auditLog({
    event: 'dispatch',
    project_id: entry.project_id,
    prompt_id: entry.prompt_id ?? null,
    machine_id: machineId,
    provider: resolvedProvider,
    command: launchCmd,
    isolation: isolated ? 'box' : securityPolicy.isolation,
    isolation_mode: isolated ? isolationMode : undefined,
    box: box?.slug,
    dangerous_applied: skipPerms,
    exec_dir: isolated ? '/workspace' : projectPath,
  });

  // Send prompt to tmux session
  let promptText = entry.full_prompt_md || entry.prompt_md || '';
  // Auto-mode runs have no human watching the terminal, so the agent must never
  // block on an interactive question — specs sometimes carry "Open Questions"
  // sections that tempt it to.
  if (skipPerms) {
    promptText = `## Unattended run\nNo human is watching this session. NEVER open an interactive question prompt or wait for user input. If anything is ambiguous (including any "Open Questions" section below), pick the most reasonable option, list your choices under "Assumptions" in your final message, and complete the work end-to-end.\n\n---\n\n${promptText}`;
  }
  // Living spec: real work runs keep SPEC.md current. Generation meta-runs and
  // deploys are skipped — they change no product behavior. The pre-run mtime
  // lets the post-run upload skip runs that never touched the file.
  const isMetaOrDeployTitle = GEN_META_TITLES.has(entry.prompt_title || '') || /^Deploy /.test(entry.prompt_title || '');
  let specMtimeBefore = 0;
  try { if (projectPath) specMtimeBefore = fs.statSync(path.join(projectPath, 'SPEC.md')).mtimeMs; } catch { /* no SPEC.md yet */ }
  if (!isMetaOrDeployTitle && specMtimeBefore > 0) {
    promptText = `## Living spec (SPEC.md)\nThis repo has a living SPEC.md at the root. If your work changes the project's goals, user-visible behavior, capabilities, or architecture, update the relevant SPEC.md sections before finishing — edit only the sections that changed (never rewrite unchanged sections) and append a dated bullet to "## Recent decisions". If nothing changed conceptually, leave SPEC.md untouched.\n\n---\n\n${promptText}`;
  }
  // Completion sentinel (2026-07-15 postmortem): unattended interactive runs must
  // PROVE completion by touching a marker file as their final action — pane
  // stillness alone once declared a never-executed run "done". One-shot codex
  // runs signal completion by process exit instead.
  const useSentinel = skipPerms && !runAsCommand;
  const doneFileName = `lp-run-done-${entry.id}`;
  const doneHostPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), doneFileName);
  const doneContainerPath = payloadContainerPath(box?.slug ?? '', doneFileName, !!box?.isolated);
  try { fs.unlinkSync(doneHostPath); } catch { /* no stale marker */ }
  if (useSentinel) {
    promptText = `${promptText}\n\n---\n\n## Completion signal (MANDATORY)\nWhen ALL the work above is fully finished (including any final commit), run this exact shell command as your very last action:\n\n    touch ${doneContainerPath}\n\nNever run it early and never skip it — the platform uses this file to know the run actually completed.`;
  }
  // Structured run report: unattended runs end their final message with a
  // machine-readable summary of what actually happened — parsed below and
  // stored on the agent run as evidence.
  if (skipPerms) {
    promptText = `${promptText}\n\n---\n\n## Final report (MANDATORY)\nEnd your final message with exactly one fenced JSON block in this shape:\n\n\`\`\`json\n{"run_report": {"summary": "<1-3 sentences: what you actually did>", "files_changed": ["<path>", "..."], "commit": "<hash of the commit you made, or null if none>", "assumptions": ["<any assumptions you made>"]}}\n\`\`\`\n\nReport truthfully — if you changed nothing or something failed, say so in the summary.`;
  }
  // Evidence baseline: repo state before the run, so a run that goes quiet
  // without the sentinel can be checked for actual work (new commit / dirty tree).
  let headBefore = '';
  try { headBefore = execSync('git rev-parse HEAD', { cwd: projectPath, encoding: 'utf-8' }).trim(); } catch { /* not a git repo */ }
  let sent = false;
  const printOutFile = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), `lp-print-out-${entry.id}.txt`);
  const printExitFile = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), `lp-print-exit-${entry.id}`);
  if (printMode) {
    // Claude print run: prompt piped from a file, output teed to the pane (so
    // the terminal stays watchable) AND to a file, exit code written last —
    // the monitor treats the exit file as the completion signal.
    try {
      try { fs.unlinkSync(printOutFile); } catch { /* none */ }
      try { fs.unlinkSync(printExitFile); } catch { /* none */ }
      const fileName = `lp-print-prompt-${entry.id}.md`;
      const tempPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), fileName);
      fs.writeFileSync(tempPath, promptText, 'utf-8');
      const catPath = payloadContainerPath(box?.slug ?? '', fileName, !!box?.isolated);
      const outPath = payloadContainerPath(box?.slug ?? '', `lp-print-out-${entry.id}.txt`, !!box?.isolated);
      const exitPath = payloadContainerPath(box?.slug ?? '', `lp-print-exit-${entry.id}`, !!box?.isolated);
      // The command goes via a script file: sending it inline through
      // execSync+send-keys lets the OUTER shell expand $? (and any $(...))
      // before tmux ever sees it. `bash <file>` is short and expansion-proof.
      // pipefail so the recorded exit code is claude's, not tee's.
      const fullCmd = `set -o pipefail\ncat ${catPath} | ${launchCmd} -p --output-format text 2>&1 | tee ${outPath}\necho $? > ${exitPath}\n`;
      const cmdFileName = `lp-print-cmd-${entry.id}.sh`;
      fs.writeFileSync(path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), cmdFileName), fullCmd, { mode: 0o700 });
      const cmdPath = payloadContainerPath(box?.slug ?? '', cmdFileName, !!box?.isolated);
      execSync(wrapTmuxShell(box?.slug ?? '', `tmux send-keys -t ${sessionName} ${JSON.stringify(`bash ${cmdPath}`)} Enter`, !!box?.isolated));
      console.log(`[execute] Launched print run: ${launchCmd} -p (exit → ${printExitFile})`);
      sent = true;
    } catch (e: any) {
      console.error(`[execute] Failed to launch print run:`, e.message);
    }
  } else if (isOneShot) {
    // Codex: pass prompt as command-line argument (codex doesn't accept piped stdin)
    try {
      const hash = crypto.createHash('md5').update(promptText).digest('hex').substring(0, 10);
      const fileName = `lp-agent-prompt-${hash}.md`;
      const tempPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), fileName);
      fs.writeFileSync(tempPath, promptText, 'utf-8');
      // Use codex exec with prompt read from file via $() substitution. Inside the box the
      // file is at /tmp/<file> (the box's /tmp IS the scratch dir); on the host it's /tmp/<file>.
      const catPath = payloadContainerPath(box?.slug ?? '', fileName, !!box?.isolated);
      const fullCmd = `${launchCmd} "$(cat ${catPath})"`;
      execSync(wrapTmuxShell(box?.slug ?? '', `tmux send-keys -t ${sessionName} ${JSON.stringify(fullCmd)} Enter`, !!box?.isolated));
      console.log(`[execute] Launched one-shot ${resolvedProvider}: ${fullCmd}`);
      sent = true;
    } catch (e: any) {
      console.error(`[execute] Failed to launch one-shot ${resolvedProvider}:`, e.message);
    }
  } else {
    // If a previous run left the pane stuck on an interactive dialog, dismiss it
    // first — pasted text would be consumed as menu navigation, not as a prompt.
    const paneBefore = capturePane(sessionName, 200, box);
    if (paneShowsDialog(paneBefore)) {
      console.warn(`[execute] Pane ${sessionName} is stuck on an interactive dialog — dismissing before sending prompt`);
      try { execSync(wrapTmuxShell(box?.slug ?? '', `tmux send-keys -t ${sessionName} Escape`, !!box?.isolated)); } catch { /* best effort */ }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    sent = sendToSession(sessionName, promptText, true, box);
  }
  if (!sent) {
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: 'Failed to send prompt to tmux session' }),
    });
    return;
  }

  // Monitor execution — poll for completion. Sentinel runs are ended by the
  // marker file; stillness is only a fallback that must then pass the evidence
  // check below. Legacy (attended / one-shot) runs keep the stillness heuristic.
  let lastOutput = '';
  let idleCount = 0;
  let dialogNudges = 0;
  let sentinelSeen = false;
  let cliDied = false;
  let printExitCode: number | null = null;
  const checkInterval = 10000; // 10 seconds
  // Print runs stream nothing until the final answer, so a still pane is their
  // NORMAL state — give them a longer stillness budget; the exit file is the
  // real signal.
  const maxIdleChecks = printMode ? 360 : 180; // 60 / 30 minutes of stillness
  const idleDoneChecks = useSentinel ? 12 : 3; // sentinel runs: 2 min of stillness before the evidence fallback

  while (idleCount < maxIdleChecks) {
    await new Promise(resolve => setTimeout(resolve, checkInterval));
    if (printMode && fs.existsSync(printExitFile)) {
      try { printExitCode = parseInt(fs.readFileSync(printExitFile, 'utf-8').trim(), 10); } catch { printExitCode = -1; }
      console.log(`[execute] Print run finished with exit code ${printExitCode}`);
      break;
    }
    if (useSentinel && fs.existsSync(doneHostPath)) {
      sentinelSeen = true;
      console.log(`[execute] Completion sentinel found (${doneFileName})`);
      break;
    }
    const currentOutput = capturePane(sessionName, 500, box);

    if (currentOutput === lastOutput) {
      idleCount++;
      // A still pane with no live CLI means the agent crashed or never launched —
      // fail immediately instead of waiting out the idle window. (Command-style
      // runs — codex, print — legitimately sit at a shell while working.)
      if (!runAsCommand && paneIsBareShell(sessionName, box)) {
        cliDied = true;
        break;
      }
      // Print runs complete via the exit file only — keep waiting.
      if (printMode) continue;
      // A still pane showing a question dialog is blocked on input, not done.
      // Checked from 30s of stillness in both modes so nudges stay fast.
      if (idleCount >= 3 && paneShowsDialog(currentOutput)) {
        if (skipPerms && dialogNudges < 2) {
          dialogNudges++;
          console.warn(`[execute] Unattended run blocked on interactive dialog — dismissing and nudging (attempt ${dialogNudges})`);
          try { execSync(wrapTmuxShell(box?.slug ?? '', `tmux send-keys -t ${sessionName} Escape`, !!box?.isolated)); } catch { /* best effort */ }
          await new Promise(resolve => setTimeout(resolve, 1000));
          sendToSession(sessionName, 'This is an unattended automated run — no one can answer questions. Do not ask again: proceed with the most reasonable assumptions, note them in your final message, and complete the task.', true, box);
          idleCount = 0;
          lastOutput = '';
        }
        // Attended runs (or nudges exhausted): keep waiting so a human can
        // answer; the 30-minute timeout marks the run as error, never as done.
        continue;
      }
      if (idleCount < idleDoneChecks) continue;
      console.log(`[execute] Execution appears complete (idle for ${idleCount * checkInterval / 1000}s)`);
      break;
    } else {
      idleCount = 0;
      lastOutput = currentOutput;
    }
  }

  if (idleCount >= maxIdleChecks) {
    const mins = Math.round(maxIdleChecks * checkInterval / 60000);
    console.warn(`[execute] Execution timed out after ${mins} minutes of stillness`);
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: `Execution timed out after ${mins} minutes` }),
    });
    // Mark agent run as timed out
    if (agentRunId) {
      try {
        const output = capturePane(sessionName, 2000, box);
        await apiRequest(`/agent-runs/${agentRunId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'timed_out', ended_at: new Date().toISOString(), output: output?.substring(0, 500000) }),
        });
      } catch {}
    }
    return;
  }

  // Interactive CLIs (claude, gemini) stay alive at their prompt after finishing.
  // If the pane is back to a bare shell, the CLI exited or crashed mid-run (quota
  // exhausted, fatal error, killed) — that is a failure, never a completion.
  if (cliDied || (!runAsCommand && paneIsBareShell(sessionName, box))) {
    console.error(`[execute] Agent CLI is no longer running in ${sessionName} — marking run as error`);
    const crashOutput = capturePane(sessionName, 2000, box);
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: 'Agent CLI exited during the run (crash, quota, or never launched) — work not completed' }),
    });
    if (agentRunId) {
      try {
        await apiRequest(`/agent-runs/${agentRunId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'failed', ended_at: new Date().toISOString(), output: (crashOutput || '').substring(0, 500000) }),
        });
      } catch {}
    }
    return;
  }

  // Print run: a non-zero exit code is a hard failure — report it with the
  // run's own output instead of guessing from the pane.
  if (printMode && printExitCode !== null && printExitCode !== 0) {
    let printOut = '';
    try { printOut = fs.readFileSync(printOutFile, 'utf-8'); } catch { /* no output written */ }
    console.error(`[execute] Print run failed (exit ${printExitCode})`);
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'error', error_message: `Print run exited with code ${printExitCode}: ${printOut.slice(-500)}` }),
    });
    if (agentRunId) {
      try {
        await apiRequest(`/agent-runs/${agentRunId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'failed', ended_at: new Date().toISOString(), output: printOut.substring(0, 500000) }),
        });
      } catch {}
    }
    return;
  }

  // Evidence check: an unattended run that ended WITHOUT its completion sentinel
  // (pane just went still) must show actual work — a new commit or a dirty tree.
  // Meta/deploy runs are exempt: they legitimately leave the repo untouched.
  // Print-mode Implement runs are held to the same bar even on exit 0: an
  // implement run that changed nothing did not implement anything.
  const isImplementTitle = /^Implement: /.test(entry.prompt_title || '');
  if (((useSentinel && !sentinelSeen) || (printMode && isImplementTitle)) && !isMetaOrDeployTitle) {
    let headAfter = '';
    try { headAfter = execSync('git rev-parse HEAD', { cwd: projectPath, encoding: 'utf-8' }).trim(); } catch { /* not a git repo */ }
    const treeDirty = !!gitStatus(projectPath);
    const evidence = (headBefore && headAfter && headAfter !== headBefore) || treeDirty;
    if (!evidence) {
      console.error(`[execute] Run went idle without completion sentinel and produced no repo changes — marking as error`);
      const idleOutput = capturePane(sessionName, 2000, box);
      await apiRequest(`/execution-queue/${entry.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'error', error_message: 'Run ended without its completion signal and produced no repo changes — treating as not executed' }),
      });
      if (agentRunId) {
        try {
          await apiRequest(`/agent-runs/${agentRunId}`, {
            method: 'PUT',
            body: JSON.stringify({ status: 'failed', ended_at: new Date().toISOString(), output: (idleOutput || '').substring(0, 500000) }),
          });
        } catch {}
      }
      return;
    }
    console.warn(`[execute] Run went idle without completion sentinel but the repo changed — accepting as complete`);
  }
  try { fs.unlinkSync(doneHostPath); } catch { /* marker may not exist */ }
  try { fs.unlinkSync(printExitFile); } catch { /* print runs only */ }

  // Capture execution output — print runs have their real output on disk
  // (complete and unwrapped); TUI runs fall back to the pane scrollback.
  let printOutput = '';
  if (printMode) {
    try { printOutput = fs.readFileSync(printOutFile, 'utf-8'); } catch { /* fall back to pane */ }
    try { fs.unlinkSync(printOutFile); } catch { /* already gone */ }
  }
  const finalOutput = printOutput || capturePane(sessionName, 2000, box);
  const outputText = finalOutput || '';
  const lines = outputText.split('\n');
  const summaryLines = lines.slice(-100).filter((l: string) => l.trim()).join('\n');

  // Parse the structured run report (last ```json block carrying run_report).
  // Missing/unparseable is logged but never fails the run — the report is
  // evidence, not a gate (the sentinel + evidence checks above are the gates).
  let runReport: any = null;
  if (skipPerms) {
    const blocks = [...outputText.matchAll(/```json\s*([\s\S]*?)```/g)];
    for (const block of blocks.reverse()) {
      try {
        const parsed = JSON.parse(block[1].trim());
        if (parsed && typeof parsed.run_report === 'object') { runReport = parsed.run_report; break; }
      } catch { /* try the next block */ }
    }
    if (runReport) console.log(`[execute] Run report: ${String(runReport.summary || '').substring(0, 120)}`);
    else console.warn(`[execute] No structured run report found in output`);
  }

  // Store execution summary on the prompt — prefer the run report's own
  // truthful summary over the last-100-lines pane heuristic.
  const executionSummary = (runReport?.summary && String(runReport.summary).trim())
    ? `${String(runReport.summary).trim()}${runReport.commit ? `\n\nCommit: ${runReport.commit}` : ''}${Array.isArray(runReport.files_changed) && runReport.files_changed.length ? `\nFiles: ${runReport.files_changed.slice(0, 30).join(', ')}` : ''}${Array.isArray(runReport.assumptions) && runReport.assumptions.length ? `\nAssumptions: ${runReport.assumptions.join('; ')}` : ''}`
    : summaryLines;
  if (executionSummary && entry.prompt_id) {
    try {
      await apiRequest(`/command-prompts/${entry.prompt_id}`, {
        method: 'PUT',
        body: JSON.stringify({ execution_summary: executionSummary.substring(0, 10000) }),
      });
      console.log(`[execute] Stored execution summary for prompt ${entry.prompt_id}`);
    } catch (err) {
      console.warn(`[execute] Failed to store execution summary:`, err);
    }
  }

  // If this run deployed to Cloudflare Pages, capture the production URL from
  // wrangler's output and store it on the project so the UI can surface an
  // "Open Production" button. Guard on a wrangler/deploy marker so we never pick
  // up a stray pages.dev mention (e.g. in a README the agent printed). Prefer the
  // canonical <project>.pages.dev over the per-deploy <hash>.<project>.pages.dev
  // alias (fewest dot-separated labels).
  if (entry.project_id && /pages deploy|wrangler|Deployment complete|Uploaded/i.test(outputText)) {
    const matches = outputText.match(/https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pages\.dev/gi) || [];
    if (matches.length) {
      const prodUrl = [...new Set(matches)].sort((a, b) => a.split('.').length - b.split('.').length)[0];
      try {
        await apiRequest(`/projects/${entry.project_id}`, {
          method: 'PUT',
          body: JSON.stringify({ prod_url: prodUrl }),
        });
        console.log(`[execute] Captured Cloudflare Pages URL ${prodUrl} for project ${entry.project_id}`);
      } catch (err) {
        console.warn(`[execute] Failed to store prod_url:`, err);
      }
    }
  }

  // Complete the agent run with output
  if (agentRunId) {
    try {
      const duration = Math.floor((Date.now() - new Date(entry.started_at || Date.now()).getTime()) / 1000);
      await apiRequest(`/agent-runs/${agentRunId}`, {
        method: 'PUT',
        body: JSON.stringify({
          status: 'completed',
          ended_at: new Date().toISOString(),
          duration_seconds: duration > 0 ? duration : null,
          output: outputText.substring(0, 500000),
          run_report: runReport || undefined,
        }),
      });
      console.log(`[execute] Completed agent run ${agentRunId} (${duration}s)`);
    } catch (e: any) {
      console.warn(`[execute] Failed to complete agent run: ${e.message}`);
    }
  }

  // Action plan: the agent wrote the generated plan JSON to a temp file; read it
  // back and import it into marshal (action_plans/phases/tasks) BEFORE the queue
  // entry goes terminal, so the UI never sees "done" before the plan exists. The
  // committed repo is untouched — this is a pure transport file.
  const isActionPlanRun = entry.prompt_title === 'Generate Action Plan';
  if (isActionPlanRun) {
    const planPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), `lp-action-plan-${entry.project_id}.json`);
    try {
      if (fs.existsSync(planPath)) {
        const raw = fs.readFileSync(planPath, 'utf-8');
        const plan = JSON.parse(raw);
        const res = await apiRequest(`/projects/${entry.project_id}/action-plan/import`, {
          method: 'POST',
          body: JSON.stringify({ plan }),
        });
        console.log(`[action-plan] imported plan (${res?.task_count ?? '?'} tasks) from ${planPath}`);
        try { fs.unlinkSync(planPath); } catch {}
      } else {
        console.log(`[action-plan] ${planPath} not found on disk — skipping import`);
      }
    } catch (e: any) {
      console.log(`[action-plan] import failed: ${e.message}`);
    }
  }

  // Command prompt: the agent wrote the generated feature spec JSON to a temp
  // file; read it back and import it as a new command_prompt BEFORE the queue
  // entry goes terminal. Two variants: the manual "Generate Prompt" button and
  // the automatic "Generate Prompt (Workflow)" pipeline (which imports as an auto
  // prompt honouring wf_auto_approve_prompts). Pure transport file — repo untouched.
  const isWorkflowGen = entry.prompt_title === 'Generate Prompt (Workflow)';
  const isCmdPromptRun = entry.prompt_title === 'Generate Prompt' || isWorkflowGen;
  if (isCmdPromptRun) {
    const specDir = payloadHostDir(box?.slug ?? '', !!box?.isolated);
    const specPath = isWorkflowGen
      ? path.join(specDir, `lp-command-prompt-wf-${entry.project_id}.json`)
      : path.join(specDir, `lp-command-prompt-${entry.project_id}.json`);
    try {
      if (fs.existsSync(specPath)) {
        const spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
        const res = await apiRequest(`/projects/${entry.project_id}/command-prompt/import`, {
          method: 'POST',
          body: JSON.stringify({ spec, workflow: isWorkflowGen }),
        });
        console.log(`[command-prompt] imported spec "${res?.title ?? '?'}" (${res?.status ?? '?'}) from ${specPath}`);
        try { fs.unlinkSync(specPath); } catch {}
      } else {
        console.log(`[command-prompt] ${specPath} not found on disk — skipping import`);
      }
    } catch (e: any) {
      console.log(`[command-prompt] import failed: ${e.message}`);
    }
  }

  // Action plan (prompt chain): the agent wrote the ordered plan JSON to a temp
  // file; import it as one action_plans row + a chain of command_prompts BEFORE
  // the queue entry goes terminal. Pure transport file — repo untouched.
  const isPlanRun = entry.prompt_title === 'Generate Plan';
  if (isPlanRun) {
    const planPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), `lp-plan-${entry.project_id}.json`);
    try {
      if (fs.existsSync(planPath)) {
        const plan = JSON.parse(fs.readFileSync(planPath, 'utf-8'));
        const res = await apiRequest(`/projects/${entry.project_id}/plan/import`, {
          method: 'POST',
          body: JSON.stringify({ plan }),
        });
        console.log(`[plan] imported plan (${res?.step_count ?? '?'} steps) from ${planPath}`);
        try { fs.unlinkSync(planPath); } catch {}
      } else {
        console.log(`[plan] ${planPath} not found on disk — skipping import`);
      }
    } catch (e: any) {
      console.log(`[plan] import failed: ${e.message}`);
    }
  }

  // Ideation (comprehensive): the agent wrote a transport JSON file with the
  // generated highlight + architecture markdown; read it back and POST to the
  // enrich endpoint, which forwards the enriched node to Ideation. Pure transport
  // file — repo untouched, no paid API call.
  const isIdeationRun = entry.prompt_title === 'Sync to Ideation (comprehensive)';
  if (isIdeationRun) {
    const ideationPath = path.join(payloadHostDir(box?.slug ?? '', !!box?.isolated), `lp-ideation-${entry.project_id}.json`);
    try {
      if (fs.existsSync(ideationPath)) {
        const data = JSON.parse(fs.readFileSync(ideationPath, 'utf-8'));
        const res = await apiRequest(`/projects/${entry.project_id}/ideation/enrich`, {
          method: 'POST',
          body: JSON.stringify({ highlight: data.highlight ?? null, architecture: data.architecture ?? null }),
        });
        console.log(`[ideation] enriched & synced (${res?.action ?? '?'}) from ${ideationPath}`);
        try { fs.unlinkSync(ideationPath); } catch {}
      } else {
        console.log(`[ideation] ${ideationPath} not found on disk — skipping sync`);
      }
    } catch (e: any) {
      console.log(`[ideation] enrich failed: ${e.message}`);
    }
  }

  // Mark as committed — start git sync
  await apiRequest(`/execution-queue/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'committed', committed_at: new Date().toISOString() }),
  });

  // Git sync in hidden sync session
  const changes = gitStatus(projectPath);
  if (changes) {
    // Update sync state
    await apiRequest('/sync-state', {
      method: 'PUT',
      body: JSON.stringify({
        project_id: entry.project_id,
        machine_id: machineId,
        status: 'pushing',
        direction: 'push',
      }),
    });

    const commitMsg = `[marshal] ${entry.prompt_title || 'Prompt execution'} (${MACHINE_NAME})`;
    const result = gitCommitAndPush(projectPath, commitMsg);

    if (result.success) {
      console.log(`[execute] Committed and pushed: ${result.hash}`);

      // Post-commit: regenerate system index if this is the marshal repo
      try {
        const indexScript = path.join(projectPath, 'scripts', 'generate-system-index.ts');
        if (fs.existsSync(indexScript)) {
          console.log(`[execute] Regenerating system index...`);
          execSync('npx tsx scripts/generate-system-index.ts', { cwd: projectPath, timeout: 15000 });
          const indexFile = path.join(projectPath, '.system-index.md');
          if (fs.existsSync(indexFile)) {
            const indexStatus = execSync('git status --porcelain .system-index.md', { cwd: projectPath, encoding: 'utf-8' }).trim();
            if (indexStatus) {
              execSync('git add .system-index.md', { cwd: projectPath });
              execSync('git commit --amend --no-edit', { cwd: projectPath });
              execSync('git push --force-with-lease', { cwd: projectPath });
              console.log(`[execute] System index updated and amended to commit`);
            }
          }
        }
      } catch (err) {
        console.warn(`[execute] System index regeneration failed (non-fatal):`, err);
      }

      await apiRequest('/sync-state', {
        method: 'PUT',
        body: JSON.stringify({
          project_id: entry.project_id,
          machine_id: machineId,
          status: 'idle',
          direction: 'push',
          last_commit_hash: result.hash,
          last_commit_message: commitMsg,
        }),
      });

      // Log sync
      await apiRequest('/execution-log', {
        method: 'POST',
        body: JSON.stringify({
          project_id: entry.project_id,
          prompt_id: entry.prompt_id,
          queue_entry_id: entry.id,
          machine_id: machineId,
          action: 'git_push_completed',
          method: 'queue',
          commit_hash: result.hash,
          sync_outcome: 'success',
        }),
      });
    } else {
      console.error(`[execute] Git sync failed: ${result.error}`);
      await apiRequest('/sync-state', {
        method: 'PUT',
        body: JSON.stringify({
          project_id: entry.project_id,
          machine_id: machineId,
          status: 'error',
          direction: 'push',
          error_message: result.error,
        }),
      });
    }

    // Mark as synced
    await apiRequest(`/execution-queue/${entry.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'synced', synced_at: new Date().toISOString() }),
    });
  }

  // Mark as done
  await apiRequest(`/execution-queue/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify({ status: 'done', completed_at: new Date().toISOString() }),
  });

  // README generation: upload the freshly written HTML (+ markdown) back to
  // marshal so it can be viewed in-browser from anywhere, regardless of which
  // fleet machine produced it. The committed files remain the source of truth.
  const isReadmeRun = entry.prompt_title === 'Generate README';
  const isSpecRun = entry.prompt_title === 'Generate SPEC';
  if (isReadmeRun) {
    try {
      const htmlPath = path.join(projectPath, 'README.html');
      const mdPath = path.join(projectPath, 'README.md');
      const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf-8') : null;
      const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf-8') : '';
      if (html) {
        await apiRequest(`/projects/${entry.project_id}/readme/store`, {
          method: 'POST',
          body: JSON.stringify({ readme_html: html, readme_md: md }),
        });
        console.log(`[readme] uploaded README.html (${html.length} bytes) for in-browser viewing`);
      } else {
        console.log('[readme] README.html not found on disk — skipping upload');
      }
    } catch (e: any) {
      console.log(`[readme] HTML upload failed: ${e.message}`);
    }
  }

  // Living spec: upload SPEC.md back to marshal after the bootstrap run and
  // after any normal run (the preamble may have had the agent update it). Runs
  // after git sync on purpose: the edit is already committed, and the store
  // lands before the next doc-refresh renders — so the refresh reproduces the
  // agent's edits instead of reverting them. The committed file stays the
  // source of truth; the API guards against clobbered/truncated uploads.
  if ((isSpecRun || !GEN_META_TITLES.has(entry.prompt_title || '')) && projectPath) {
    try {
      const specPath = path.join(projectPath, 'SPEC.md');
      if (fs.existsSync(specPath) && (isSpecRun || fs.statSync(specPath).mtimeMs !== specMtimeBefore)) {
        const specMd = fs.readFileSync(specPath, 'utf-8');
        await apiRequest(`/projects/${entry.project_id}/spec/store`, {
          method: 'POST',
          body: JSON.stringify({ spec_md: specMd, agent_run_id: agentRunId }),
        });
        console.log(`[spec] uploaded SPEC.md (${specMd.length} bytes)`);
      }
    } catch (e: any) {
      console.log(`[spec] upload failed: ${e.message}`);
    }
  }

  // Log completion
  await apiRequest('/execution-log', {
    method: 'POST',
    body: JSON.stringify({
      project_id: entry.project_id,
      prompt_id: entry.prompt_id,
      queue_entry_id: entry.id,
      machine_id: machineId,
      action: 'execution_completed',
      method: 'queue',
      detail: `Completed: ${entry.prompt_title}`,
    }),
  });

  // Gen-meta runs (README / action plan / command prompt / plan) change no code,
  // import their own results above, and must stay paid-API-free. They skip the
  // chained status snapshot (which would hit the metered API) — just mark the meta
  // prompt completed. Real prompt executions still get the full snapshot + unlock.
  const isGenMetaRun = isReadmeRun || isActionPlanRun || isCmdPromptRun || isPlanRun || isIdeationRun || isSpecRun;

  // Post-completion: completeWithSnapshot, AI summary, agent context update
  if (entry.prompt_id) {
    if (isGenMetaRun) {
      try {
        await apiRequest(`/command-prompts/${entry.prompt_id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'completed' }),
        });
      } catch {}
    } else {
      try {
        await apiRequest(`/command-prompts/${entry.prompt_id}/complete-with-snapshot`, { method: 'POST' });
        console.log(`[execute] Saved status snapshot for prompt ${entry.prompt_id}`);
      } catch {
        // Fallback to simple status update
        try {
          await apiRequest(`/command-prompts/${entry.prompt_id}`, {
            method: 'PUT',
            body: JSON.stringify({ status: 'completed' }),
          });
        } catch {}
      }
    }
  }

  if (agentRunId) {
    let runSummary = '';
    if (isGenMetaRun) {
      // Keep the README / action-plan / prompt-gen / plan buttons 100% paid-API-free:
      // skip the AI summarize call (metered Anthropic API) and store a static summary.
      runSummary = isReadmeRun
        ? 'README.md and README.html generated by the prompt agent and written to the repo.'
        : isSpecRun
        ? 'SPEC.md (living spec) generated by the prompt agent, written to the repo, and imported into marshal.'
        : isActionPlanRun
        ? 'Action plan generated from the project code by the prompt agent and imported into marshal.'
        : isPlanRun
        ? 'Action plan (prompt chain) generated from the project code by the prompt agent and imported into marshal.'
        : isIdeationRun
        ? 'Highlight + architecture generated from the project code and synced to Ideation.'
        : 'Feature spec generated from the project code by the prompt agent and imported as an under-review prompt.';
      try {
        await apiRequest(`/agent-runs/${agentRunId}`, { method: 'PUT', body: JSON.stringify({ summary: runSummary }) });
      } catch { /* optional */ }
    } else {
      try {
        const summaryResult = await apiRequest(`/agent-runs/${agentRunId}/summarize`, { method: 'POST' });
        runSummary = summaryResult?.summary || '';
        console.log(`[execute] AI summary generated for run ${agentRunId}`);
      } catch { /* summary is optional */ }
    }

    try {
      await apiRequest(`/projects/${entry.project_id}/agent-context`, {
        method: 'PUT',
        body: JSON.stringify({
          run_id: agentRunId,
          prompt_id: entry.prompt_id,
          run_summary: runSummary,
          run_output: outputText?.slice(-8000) || '',
        }),
      });
      console.log(`[execute] Updated agent context for project ${entry.project_id}`);
    } catch { /* context update is optional */ }
  }

  // Post-completion: auto-deploy if project has wf_auto_deploy enabled
  // Skip if the just-completed prompt was itself a deploy prompt — otherwise
  // each deploy completion would spawn another deploy (infinite cascade).
  // Also skip if the prompt had no task_ids (manual one-off prompts) so
  // wf_auto_deploy only follows workflow-generated code changes.
  try {
    // Match any "Deploy ..." title — the /deploy endpoint queues entries with the short form
    // ("Deploy demo") while auto-queue uses the long form ("Deploy demo to production"),
    // so the regex must catch both.
    const isDeployPrompt = typeof entry.prompt_title === 'string' && /^Deploy /.test(entry.prompt_title);
    // Skip our agent-meta generation runs (README / action plan / prompt / plan).
    // They write only to /tmp and change no code, so they must never trigger a
    // deploy — and some carry task_ids, which would otherwise pass the check.
    if (!isDeployPrompt && !isGenMetaRun && entry.prompt_id) {
      const promptRow = await apiRequest(`/command-prompts/${entry.prompt_id}`).catch(() => null);
      const taskIdsRaw = promptRow?.task_ids;
      let hasTaskIds = false;
      try { hasTaskIds = Array.isArray(JSON.parse(taskIdsRaw || '[]')) && JSON.parse(taskIdsRaw).length > 0; } catch {}
      if (hasTaskIds) {
        const project = await apiRequest(`/projects/${entry.project_id}`);
        if (project?.wf_auto_deploy) {
          console.log(`[execute] Auto-deploy enabled for ${project.name}, triggering deployment...`);
          const deployResult = await apiRequest(`/projects/${entry.project_id}/deploy`, {
            method: 'POST',
            body: JSON.stringify({ confirmed: true }),
          });
          console.log(`[execute] Deployment queued: ${deployResult?.message || 'ok'}`);
        }
      }
    }
  } catch (err) {
    console.warn(`[execute] Auto-deploy check/trigger failed (non-fatal):`, err);
  }

  console.log(`[execute] Queue entry ${entry.id} completed`);
}

// ─── Context Preamble Builders ──────────────────────────────

function buildContextPreamble(ctx: any, projectName?: string): string {
  const parts: string[] = [];
  parts.push(`## Agent Context${projectName ? ` — ${projectName}` : ''}`);
  parts.push('');
  if (ctx.summary) {
    parts.push(`**Current state:** ${ctx.summary}`);
    parts.push('');
  }
  let files: string[] = [];
  try { files = JSON.parse(ctx.files_modified || '[]'); } catch {}
  if (files.length > 0) {
    parts.push(`**Recently modified files:** ${files.slice(0, 15).join(', ')}`);
    parts.push('');
  }
  if (ctx.pending_work && ctx.pending_work !== 'none') {
    parts.push(`**Pending/incomplete work:** ${ctx.pending_work}`);
    parts.push('');
  }
  parts.push('*Use this context to understand what has already been done. The task below is your next assignment.*');
  return parts.join('\n');
}

function buildSnapshotPreamble(snapshot: any): string {
  const parts: string[] = [];
  parts.push('## Previous Phase Status');
  parts.push('');
  parts.push(`**Summary:** ${snapshot.summary}`);
  parts.push('');
  let files: string[] = [];
  try { files = JSON.parse(snapshot.files_modified || '[]'); } catch {}
  if (files.length > 0) {
    parts.push(`**Files modified:** ${files.join(', ')}`);
    parts.push('');
  }
  let decisions: string[] = [];
  try { decisions = JSON.parse(snapshot.decisions_made || '[]'); } catch {}
  if (decisions.length > 0) {
    parts.push('**Key decisions made:**');
    for (const d of decisions) parts.push(`- ${d}`);
    parts.push('');
  }
  if (snapshot.system_state) {
    parts.push(`**Current system state:** ${snapshot.system_state}`);
    parts.push('');
  }
  parts.push('*This status was captured from the previous prompt execution. Use it to understand what already exists before starting your work.*');
  return parts.join('\n');
}

// ─── Sync Handler ───────────────────────────────────────────

async function reportSyncState(projectId: string, status: string, direction: 'pull' | 'push', error?: string | null): Promise<void> {
  await apiRequest('/sync-state', {
    method: 'PUT',
    body: JSON.stringify({
      project_id: projectId,
      machine_id: machineId,
      status,
      direction,
      error_message: error || null,
    }),
  });
}

// Handle a sync request for a project on THIS machine.
//   • Folder present  → commit any local changes, push, then pull (so the
//     machine where the project actually lives is committed first).
//   • Folder missing  → clone it from the project's remote (so "make sure the
//     folder exists on remote machines" is satisfied), then it's in sync.
async function handleSync(pullInfo: any): Promise<void> {
  const slug = pullInfo.slug;
  const projectPath = await getProjectPath(pullInfo.project_id, slug);

  if (!projectPath) {
    console.warn(`[sync] Cannot resolve a path for ${slug} on this machine — set a path override or PROJECTS_ROOT.`);
    await reportSyncState(pullInfo.project_id, 'error', 'pull', 'no path resolved on this machine');
    return;
  }

  const isRepo = fs.existsSync(path.join(projectPath, '.git'));

  // ── Missing checkout: clone it ────────────────────────────
  if (!isRepo) {
    if (fs.existsSync(projectPath) && fs.readdirSync(projectPath).length > 0) {
      console.error(`[sync] ${projectPath} exists but is not a git repo and is not empty — refusing to clone over it.`);
      await reportSyncState(pullInfo.project_id, 'error', 'pull', 'target path exists but is not a git repo');
      return;
    }
    const url = pullInfo.git_remote_url;
    if (!url) {
      console.warn(`[sync] No remote URL known for ${slug} yet — sync from the machine that has it first.`);
      await reportSyncState(pullInfo.project_id, 'error', 'pull', 'no git remote URL known yet');
      return;
    }
    console.log(`[sync] Cloning ${slug} from ${url} into ${projectPath}...`);
    const cloned = gitClone(url, projectPath);
    await reportSyncState(pullInfo.project_id, cloned.success ? 'idle' : 'error', 'pull', cloned.error || null);
    console.log(cloned.success ? `[sync] Cloned ${slug}` : `[sync] Clone failed for ${slug}: ${cloned.error}`);
    return;
  }

  // ── Existing checkout: commit local changes, push, then pull ──
  console.log(`[sync] Syncing ${slug} in ${projectPath}...`);

  // Record the remote URL so machines that don't have the project can clone it.
  const url = getRemoteUrl(projectPath);
  if (url) {
    try {
      await apiRequest(`/projects/${pullInfo.project_id}`, {
        method: 'PUT',
        body: JSON.stringify({ git_remote_url: url }),
      });
    } catch { /* best-effort */ }
  }

  let didPush = false;
  if (gitStatus(projectPath)) {
    console.log(`[sync] Local changes in ${slug} — committing & pushing first...`);
    const pushed = gitCommitAndPush(projectPath, `[marshal] sync ${slug} (${MACHINE_NAME})`);
    if (!pushed.success) {
      console.error(`[sync] Commit/push failed for ${slug}: ${pushed.error}`);
      await reportSyncState(pullInfo.project_id, 'error', 'push', pushed.error || 'commit/push failed');
      return;
    }
    didPush = true;
  }

  const result = gitPull(projectPath);
  const status = result.success ? 'idle' : (result.error === 'conflict' ? 'conflict' : 'error');
  // When we pushed local changes, report direction 'push' so the server cascades
  // a fresh pull to every other machine after our changes have landed upstream.
  await reportSyncState(pullInfo.project_id, status, didPush ? 'push' : 'pull', result.error || null);

  if (!result.success) {
    console.error(`[sync] Pull failed for ${slug}: ${result.error}`);
  } else {
    console.log(`[sync] Sync completed for ${slug}`);
  }
}

// ─── Main Loop ──────────────────────────────────────────────

async function main(): Promise<void> {
  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║     marshal Fleet Agent             ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');
  console.log(`  Machine:  ${MACHINE_NAME} (${os.hostname()})`);
  console.log(`  API:      ${MARSHAL_URL}`);
  console.log(`  Tags:     ${MACHINE_TAGS.join(', ') || '(none)'}`);
  console.log(`  Terminal: ${TERMINAL_HOST}:${TERMINAL_PORT}`);
  console.log('');

  // Check tmux
  try {
    const ver = execSync('tmux -V', { encoding: 'utf-8' }).trim();
    console.log(`[startup] Found ${ver}`);
  } catch {
    console.error('[startup] ERROR: tmux is not installed');
    process.exit(1);
  }

  // Authenticate
  await authenticate();

  // Start terminal server
  await ensureTerminalServer();

  // Initial heartbeat
  const initial = await sendHeartbeat();
  console.log(`[startup] Machine ID: ${machineId}`);
  console.log(`[startup] Queue depth: ${initial.queue.length}`);
  console.log(`[startup] Needs pull: ${initial.needs_pull.length}`);
  console.log('');
  console.log('[agent] Running. Press Ctrl+C to stop.');
  console.log('');

  // Heartbeat loop
  setInterval(async () => {
    try {
      await sendHeartbeat();
    } catch (e: any) {
      console.error(`[heartbeat] Error: ${e.message}`);
    }
  }, HEARTBEAT_INTERVAL);

  // Auto-queue: poll for approved auto prompts, check budget, inject context, and self-queue
  async function checkAutoQueue() {
    try {
      const eligible = await apiRequest('/command-prompts/auto-queue') as any[];
      for (const prompt of eligible) {
        if (!machineId) continue;

        // Budget check — skip if project is budget-blocked
        try {
          const budgetCheck = await apiRequest(`/projects/${prompt.project_id}/budget-check`);
          if (budgetCheck.blocked) {
            console.log(`[auto-queue] Skipping "${prompt.title}" — budget blocked`);
            continue;
          }
        } catch { /* allow if check fails */ }

        // Inject agent context preamble
        try {
          const ctx = await apiRequest(`/projects/${prompt.project_id}/agent-context`);
          if (ctx && ctx.summary) {
            const preamble = buildContextPreamble(ctx, prompt.project_name);
            prompt.prompt_md = preamble + '\n\n---\n\n' + prompt.prompt_md;
          }
        } catch { /* proceed without context */ }

        // Inject latest status snapshot from previous prompt
        try {
          const snapshot = await apiRequest(`/projects/${prompt.project_id}/status-snapshot`);
          if (snapshot && snapshot.summary) {
            const snapshotBlock = buildSnapshotPreamble(snapshot);
            prompt.prompt_md = snapshotBlock + '\n\n---\n\n' + prompt.prompt_md;
          }
        } catch { /* proceed without snapshot */ }

        // Skip if project has a default machine set and it's not this machine
        if (prompt.default_machine_id && prompt.default_machine_id !== machineId) {
          console.log(`[auto-queue] Skipping "${prompt.title}" — assigned to different machine (${prompt.default_machine_id})`);
          continue;
        }

        console.log(`[auto-queue] Self-queuing prompt "${prompt.title}" (${prompt.id}) for project ${prompt.project_slug}`);
        try {
          await apiRequest('/execution-queue', {
            method: 'POST',
            body: JSON.stringify({
              project_id: prompt.project_id,
              prompt_id: prompt.id,
              target_machine_id: machineId,
            }),
          });
          console.log(`[auto-queue] Queued "${prompt.title}" successfully`);
        } catch (e: any) {
          // Sync in progress / lock / already queued — skip silently
          if (!e.message?.includes('Sync in progress') && !e.message?.includes('active execution lock')) {
            console.error(`[auto-queue] Failed to queue "${prompt.title}": ${e.message}`);
          }
        }
      }
    } catch (e: any) {
      console.error(`[auto-queue] Error: ${e.message}`);
    }
  }

  // Check auto-queue every 30 seconds
  setInterval(checkAutoQueue, 10000);
  // Initial check after 5 seconds
  setTimeout(checkAutoQueue, 5000);

  // Relay the terminal to/from the cloud (~3s) so members can watch AND send
  // prompts off-LAN. Drain queued input first (type it into the session), then
  // capture watched panes. Demand-driven: idle machine = one cheap read, no writes.
  setInterval(() => {
    drainTerminalInput()
      .catch(() => {})
      .finally(() => { pushTerminalSnapshots().catch(() => {}); });
    drainVcsRequests().catch(() => {});
  }, 3000);

  // Process workflow automation for projects with pending tasks
  async function checkWorkflowAutomation() {
    try {
      // Get projects with workflow automation enabled that this machine handles
      const projects = await apiRequest('/projects') as any[];
      for (const project of projects) {
        if (!project.wf_auto_task_to_prompt) continue;
        // Strict affinity: only the project's assigned machine processes its
        // workflow. A project with NO assigned machine used to be skipped by
        // EVERY agent (silent dead automation — 2026-07-09 known bug); now the
        // scheduler master picks it up, so exactly one machine still processes.
        if (project.default_machine_id) {
          if (project.default_machine_id !== machineId) continue;
        } else if (!isMaster) {
          // No assigned machine: the scheduler master (exactly one agent)
          // processes it, instead of everyone skipping it.
          continue;
        }

        try {
          const result = await apiRequest(`/projects/${project.id}/workflow/process`, { method: 'POST' });
          if (result.queued > 0 || result.prompts_created > 0 || result.merged > 0) {
            console.log(`[workflow] Processed ${project.name}: ${result.merged} merged, ${result.queued ? 'queued code-aware prompt generation' : `${result.prompts_created} prompts created`}`);
          }
        } catch { /* ignore errors for individual projects */ }
      }
    } catch (e: any) {
      console.error(`[workflow] Error: ${e.message}`);
    }
  }

  // Check workflow every 15 seconds (was 60 — task pickup felt sluggish in demos)
  setInterval(checkWorkflowAutomation, 15000);
  // Initial check after 5 seconds
  setTimeout(checkWorkflowAutomation, 5000);

  // Live terminal approvals: scan interactive panes for permission prompts and
  // relay them, then send back any answers the operator chose on the Revenue tab. ~5s.
  setInterval(() => {
    scanTerminalApprovals().catch(() => {});
    dispatchTerminalApprovals().catch(() => {});
  }, 5000);

  // Weekly backup scheduler (Sundays at 3 AM)
  let lastBackupDate = '';
  async function checkWeeklyBackup() {
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    // Sunday = 0, 3 AM
    if (now.getDay() === 0 && now.getHours() >= 3 && lastBackupDate !== today) {
      console.log('[backup] Starting weekly backup...');
      try {
        execSync('npx tsx scripts/backup.ts', {
          cwd: path.resolve(__dirname, '..'),
          stdio: 'pipe',
          timeout: 300000, // 5 min max
          env: { ...process.env },
        });
        lastBackupDate = today;
        console.log('[backup] Weekly backup completed');
        try {
          await apiRequest('/execution-log', {
            method: 'POST',
            body: JSON.stringify({
              machine_id: machineId,
              action: 'weekly_backup',
              detail: `Weekly backup completed: ${today}.tar.gz`,
            }),
          });
        } catch { /* logging is optional */ }
      } catch (err: any) {
        console.error(`[backup] Weekly backup failed: ${err.message}`);
      }
    }
  }
  // Check every hour
  setInterval(checkWeeklyBackup, 60 * 60 * 1000);
  // Initial check after 30 seconds
  setTimeout(checkWeeklyBackup, 30000);

  // ─── Master scheduler + fleet reconciler ───────────────────────────
  // Exactly one fleet agent (settings.master_scheduler_hostname — normally the
  // always-on studio) dispatches due scheduled_jobs and reconciles fleet drift.
  // Claims are atomic server-side, so even a misconfigured double-master can't
  // double-fire a job. Failover = change the one setting; no restart needed
  // (role re-read every MASTER_REFRESH_MS).
  let isMaster = false;

  async function refreshMasterRole() {
    try {
      const settings = await apiRequest('/settings') as any[];
      const row = Array.isArray(settings) ? settings.find((s: any) => s.key === 'master_scheduler_hostname') : null;
      const configured = (row?.value || '').trim();
      const wasMaster = isMaster;
      isMaster = !!configured && (configured === MACHINE_NAME || configured === os.hostname());
      if (isMaster !== wasMaster) {
        console.log(`[scheduler] master role: ${isMaster ? 'ACTIVE' : 'inactive'} (setting='${configured}', me='${MACHINE_NAME}'/'${os.hostname()}')`);
      }
    } catch { /* keep current role on transient API errors */ }
  }

  async function dispatchScheduledJob(job: any, runId: string): Promise<{ status: string; detail?: string; result_ref?: string }> {
    const payload = (() => { try { return JSON.parse(job.payload || '{}'); } catch { return {}; } })();

    if (job.job_type === 'prompt') {
      let promptId = payload.prompt_id;
      if (!promptId && payload.prompt_md && payload.project_id) {
        const created = await apiRequest('/command-prompts', {
          method: 'POST',
          body: JSON.stringify({
            project_id: payload.project_id,
            title: payload.prompt_title || `${job.name} (scheduled)`,
            prompt_md: payload.prompt_md,
            status: 'approved',
          }),
        });
        promptId = created?.id;
      }
      if (!promptId || !payload.project_id) return { status: 'error', detail: 'payload needs prompt_id or (prompt_md + project_id)' };
      try {
        const entry = await apiRequest('/execution-queue', {
          method: 'POST',
          body: JSON.stringify({
            project_id: payload.project_id,
            prompt_id: promptId,
            target_machine_id: job.target_machine_id || undefined,
          }),
        });
        return { status: 'success', detail: 'enqueued', result_ref: entry?.id };
      } catch (err: any) {
        // Lock/sync/no-machine conflicts are a skip (retry next occurrence), not a failure.
        const message = String(err?.message || err);
        if (/409|locked|sync|No online machine/i.test(message)) return { status: 'skipped', detail: message.substring(0, 500) };
        throw err;
      }
    }

    if (job.job_type === 'board_query') {
      if (!payload.query_text) return { status: 'error', detail: 'payload.query_text is required' };
      const query = await apiRequest('/board/queries', {
        method: 'POST',
        body: JSON.stringify({ query_text: payload.query_text }),
      });
      return { status: 'success', detail: 'board query dispatched', result_ref: query?.id };
    }

    if (job.job_type === 'board_meeting') {
      // Convene only — the board daemon (board.ts on studio) runs the whole
      // meeting pipeline off the 'preparing' row.
      const meeting = await apiRequest('/board/meetings', {
        method: 'POST',
        body: JSON.stringify({ job_run_id: runId, title: payload.title || undefined }),
      });
      return { status: 'success', detail: 'meeting convened — board daemon runs the pipeline', result_ref: meeting?.id };
    }

    if (job.job_type === 'doctor_check') {
      // Convene only — the doctor pipeline in board.ts (studio) runs health checks,
      // scans unseen logs/LLM output, and writes the Platform Improvement Book.
      const run = await apiRequest('/doctor/runs', {
        method: 'POST',
        body: JSON.stringify({ job_run_id: runId, trigger: 'scheduled' }),
      });
      if (run?.already_running) {
        return { status: 'skipped', detail: 'a doctor run is already in flight', result_ref: run?.id };
      }
      return { status: 'success', detail: 'doctor run convened — board daemon runs the pipeline', result_ref: run?.id };
    }

    if (job.job_type === 'coach_coaching' || job.job_type === 'wendy_coaching' /* legacy */) {
      // Convene only — the coaching pipeline in board.ts (master machine) holds the
      // 1:1s, assesses personalities and applies versioned changes.
      const run = await apiRequest('/coaching/runs', {
        method: 'POST',
        body: JSON.stringify({ job_run_id: runId, trigger: 'scheduled' }),
      });
      if (run?.already_running) {
        return { status: 'skipped', detail: 'a coaching run is already in flight', result_ref: run?.id };
      }
      return { status: 'success', detail: 'coaching run convened — board daemon runs the 1:1s', result_ref: run?.id };
    }

    if (job.job_type === 'chairman_checkin') {
      // Insert the trigger into the chat pipeline; the board.ts bridge answers
      // it like any turn (all Chairman-persona execution stays in one place).
      let instruction = payload.instruction ||
        'Review the current portfolio state via the marshal API and post a brief status summary plus ONE sharp question for the CEO.';
      try {
        const nudges = await apiRequest('/dashboard/nudges');
        const gaps = (Array.isArray(nudges) ? nudges : []).filter((n: any) => n.type === 'launch_gap');
        if (gaps.length > 0) {
          instruction += `\n\nLaunch gaps (built/launched projects with no go-to-market plan): ` +
            `${gaps.map((g: any) => g.project_name).join(', ')}. ` +
            `If relevant, nudge the CEO to generate a launch plan for one of them (Plan → Launch tab).`;
        }
      } catch { /* nudges are best-effort context; check-in proceeds without them */ }
      const msg = await apiRequest('/chairman/messages', {
        method: 'POST',
        body: JSON.stringify({ content: instruction, role: 'system', source: 'checkin', job_run_id: runId }),
      });
      return { status: 'success', detail: 'check-in queued for the chat bridge', result_ref: msg?.id };
    }

    if (job.job_type === 'ai_news') {
      const topic = payload.topic || 'AI industry news relevant to a solo founder running an AI-agent fleet';
      const today = new Date().toISOString().split('T')[0];
      const prompt = `Produce today's (${today}) AI news digest for the CEO. Topic focus: ${topic}. ` +
        `Use web search if available. Format: a short headline line, then 5-8 bullet items ` +
        `(each: what happened + why it matters to the portfolio in one sentence), then one 'Watch' line. ` +
        `Be terse and concrete. Output the digest only — no preamble.`;
      const claudeBin = (process.env.MARSHAL_CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude')).replace(/^~(?=\/)/, os.homedir());
      const output = execSync(
        `${JSON.stringify(claudeBin)} --dangerously-skip-permissions -p --output-format text`,
        { input: prompt, encoding: 'utf-8', timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }
      ).trim();
      if (!output || output.length < 50) return { status: 'error', detail: `digest too short: ${output.substring(0, 200)}` };
      const msg = await apiRequest('/chairman/reply', {
        method: 'POST',
        body: JSON.stringify({ content: output.substring(0, 50000), source: 'ai_news', job_run_id: runId }),
      });
      // Optional push ping via ntfy.sh, gated on the ntfy_topic setting.
      try {
        const settings = await apiRequest('/settings') as any[];
        const topicRow = Array.isArray(settings) ? settings.find((s: any) => s.key === 'ntfy_topic') : null;
        if (topicRow?.value) {
          const headline = output.split('\n').find((l: string) => l.trim()) || 'AI news digest ready';
          execSync(`curl -s -m 10 -d ${JSON.stringify(headline.substring(0, 200))} ${JSON.stringify(`https://ntfy.sh/${topicRow.value}`)}`, { stdio: 'pipe' });
        }
      } catch { /* push is best-effort */ }
      return { status: 'success', detail: 'digest posted to chairman chat', result_ref: msg?.id };
    }

    if (job.job_type === 'pastebin_sync') {
      if (!PASTEBIN_URL || !PASTEBIN_TOKEN) return { status: 'skipped', detail: 'PASTEBIN_URL / PASTEBIN_TOKEN not set on this machine' };
      const pbGet = (p: string) => fetch(`${PASTEBIN_URL}${p}`, { headers: { Authorization: `Bearer ${PASTEBIN_TOKEN}` } });
      let notes = 0, pages = 0, pastes = 0;

      // 1) Notes (pastebin _memories) → ai_memories(source_type='pastebin_memory').
      try {
        const listRes = await pbGet('/_memories');
        if (listRes.ok) {
          const list = await listRes.json() as any[];
          const memItems: any[] = [];
          for (const meta of (Array.isArray(list) ? list : [])) {
            try {
              const envRes = await pbGet(`/_memories/${meta.id}?json=1`);
              if (!envRes.ok) continue;
              const env = await envRes.json() as any;
              const body = (env.body || '').toString();
              if (!body.trim()) continue;
              memItems.push({
                provider: 'pastebin', sessionId: meta.id, source_type: 'pastebin_memory', external_id: meta.id,
                url: (env.meta?.source || `${PASTEBIN_URL}/_m/${meta.id}`), source_url: env.meta?.source || null,
                title: env.meta?.title || meta.title || '(untitled note)', content: body,
              });
            } catch { /* skip one bad note */ }
          }
          if (memItems.length) {
            const r = await apiRequest('/fleet/ai-memories', { method: 'POST', body: JSON.stringify({ memories: memItems }) });
            notes = r?.saved || 0;
          }
        }
      } catch (err) { console.error('[pastebin_sync] notes:', (err as any)?.message || err); }

      // 2) Read-later (pastebin _later) → saved_pages.
      try {
        const laterRes = await pbGet('/_later');
        if (laterRes.ok) {
          const later = await laterRes.json() as any[];
          const pageItems = (Array.isArray(later) ? later : [])
            .map((p: any) => ({ external_id: p.id, url: p.url, title: p.title || null, read: p.read ? 1 : 0, saved_at: p.savedAt != null ? String(p.savedAt) : null }))
            .filter((p: any) => p.url && p.external_id);
          if (pageItems.length) {
            const r = await apiRequest('/fleet/saved-pages', { method: 'POST', body: JSON.stringify({ pages: pageItems }) });
            pages = r?.saved || 0;
          }
        }
      } catch (err) { console.error('[pastebin_sync] later:', (err as any)?.message || err); }

      // 3) Pastes (pastebin _ls + per-key) → pastes.
      try {
        const lsRes = await pbGet('/_ls');
        if (lsRes.ok) {
          const keys = (await lsRes.text()).split('\n').map(s => s.trim()).filter(Boolean);
          const pasteItems: any[] = [];
          for (const key of keys.slice(0, 200)) {
            try {
              const vRes = await pbGet(`/${encodeURIComponent(key)}`);
              if (!vRes.ok) continue;
              pasteItems.push({ key, content: (await vRes.text()).slice(0, 500_000) });
            } catch { /* skip one bad key */ }
          }
          if (pasteItems.length) {
            const r = await apiRequest('/fleet/pastes', { method: 'POST', body: JSON.stringify({ pastes: pasteItems }) });
            pastes = r?.saved || 0;
          }
        }
      } catch (err) { console.error('[pastebin_sync] pastes:', (err as any)?.message || err); }

      // 4) Enrich (summarize + embed) newly-imported items. Best-effort; retried next run.
      let summarized = 0, embedded = 0;
      try { const e = await enrichKnowledge(); summarized = e.summarized; embedded = e.embedded; }
      catch (err) { console.error('[pastebin_sync] enrich:', (err as any)?.message || err); }

      return { status: 'success', detail: `imported notes=${notes} pages=${pages} pastes=${pastes}; summarized=${summarized} embedded=${embedded}` };
    }

    if (job.job_type === 'reading_list_exec') {
      // Triage the unread reading list: summarize each page (uses cached summaries
      // where present) and let the local Chairman rank what to read first.
      const unread = await apiRequest('/fleet/saved-pages?read=0&limit=50') as any[];
      const list = Array.isArray(unread) ? unread : [];
      if (!list.length) {
        const msg = await apiRequest('/chairman/reply', {
          method: 'POST',
          body: JSON.stringify({ content: 'Reading list is empty — no unread saved pages to triage.', source: 'reading_list', job_run_id: runId }),
        });
        return { status: 'success', detail: 'no unread pages', result_ref: msg?.id };
      }
      const lines = list.map((p: any, i: number) =>
        `${i + 1}. ${p.title || p.url}\n   ${p.url}\n   ${(p.summary || p.note || '(no summary yet)').toString().slice(0, 400)}`
      ).join('\n\n');
      const instruction = (() => { try { return JSON.parse(job.payload || '{}').instruction; } catch { return null; } })()
        || 'Triage the CEO unread reading list. Rank by relevance to active projects and goals; say which 1-3 to read first and why, and which to skip.';
      const prompt =
        `${instruction}\n\nUnread saved pages:\n\n${lines}\n\n` +
        `Output an exec report: a one-line verdict, then a ranked shortlist (each: title — why, 1 line), then a 'Skip' line. Be terse.`;
      const claudeBin = (process.env.MARSHAL_CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude')).replace(/^~(?=\/)/, os.homedir());
      const output = execSync(
        `${JSON.stringify(claudeBin)} --dangerously-skip-permissions -p --output-format text`,
        { input: prompt, encoding: 'utf-8', timeout: 8 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }
      ).trim();
      if (!output || output.length < 30) return { status: 'error', detail: `report too short: ${output.substring(0, 200)}` };
      const msg = await apiRequest('/chairman/reply', {
        method: 'POST',
        body: JSON.stringify({ content: output.substring(0, 50000), source: 'reading_list', job_run_id: runId }),
      });
      return { status: 'success', detail: `triaged ${list.length} unread pages`, result_ref: msg?.id };
    }

    if (job.job_type === 'open_tabs_exec') {
      // Summarize the CEO's open browser tabs (latest synced snapshot) and flag
      // what's worth reading. Tabs are title+url only, so this is one cheap call.
      let snap: any;
      try { snap = await apiRequest('/fleet/browser-session'); }
      catch { return { status: 'skipped', detail: 'no browser session snapshot yet (open the extension popup to sync tabs)' }; }
      const tabs = Array.isArray(snap?.tabs) ? snap.tabs : [];
      if (!tabs.length) return { status: 'skipped', detail: 'latest snapshot has no tabs' };
      const lines = tabs.slice(0, 120).map((t: any, i: number) => `${i + 1}. [${t.category}] ${t.title || t.url}\n   ${t.url}`).join('\n');
      const instruction = (() => { try { return JSON.parse(job.payload || '{}').instruction; } catch { return null; } })()
        || 'Summarize the open browser tabs. Give a 1-line exec summary of what the CEO is juggling, then flag the 3-5 most worth reading (title — why), and note anything stale/closeable.';
      const prompt =
        `${instruction}\n\nOpen tabs (${snap.total_tabs} tabs, ${snap.windows} windows; last synced ${snap.captured_at} UTC):\n\n${lines}\n\n` +
        `Output an exec summary: a one-line verdict, then themed groups, then a 'Read these' shortlist and a 'Close these' line. Be terse.`;
      const claudeBin = (process.env.MARSHAL_CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude')).replace(/^~(?=\/)/, os.homedir());
      const output = execSync(
        `${JSON.stringify(claudeBin)} --dangerously-skip-permissions -p --output-format text`,
        { input: prompt, encoding: 'utf-8', timeout: 8 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }
      ).trim();
      if (!output || output.length < 30) return { status: 'error', detail: `summary too short: ${output.substring(0, 200)}` };
      const stale = snap.captured_at ? ` (tabs last synced ${snap.captured_at} UTC — open the extension popup to refresh)` : '';
      const msg = await apiRequest('/chairman/reply', {
        method: 'POST',
        body: JSON.stringify({ content: (output + '\n\n_' + `${tabs.length} open tabs${stale}` + '_').substring(0, 50000), source: 'open_tabs', job_run_id: runId }),
      });
      return { status: 'success', detail: `summarized ${tabs.length} open tabs`, result_ref: msg?.id };
    }

    return { status: 'error', detail: `unknown job_type: ${job.job_type}` };
  }

  let schedulerTickRunning = false;
  async function schedulerTick() {
    if (!isMaster || !machineId || schedulerTickRunning) return;
    schedulerTickRunning = true;
    try {
      const due = await apiRequest('/scheduler/due') as any[];
      for (const job of (Array.isArray(due) ? due : [])) {
        const claim = await apiRequest(`/scheduler/jobs/${job.id}/claim`, {
          method: 'POST',
          body: JSON.stringify({ machine_id: machineId }),
        });
        if (!claim?.claimed) continue;
        console.log(`[scheduler] Dispatching job '${job.name}' (${job.job_type}), run ${claim.run_id}`);
        let outcome: { status: string; detail?: string; result_ref?: string };
        try {
          outcome = await dispatchScheduledJob(claim.job || job, claim.run_id);
        } catch (err: any) {
          outcome = { status: 'error', detail: String(err?.message || err).substring(0, 1500) };
        }
        try {
          await apiRequest(`/scheduler/runs/${claim.run_id}/complete`, {
            method: 'POST',
            body: JSON.stringify(outcome),
          });
        } catch (err) {
          console.error(`[scheduler] Failed to record run completion:`, err);
        }
        console.log(`[scheduler] Job '${job.name}' → ${outcome.status}${outcome.detail ? ` (${outcome.detail.substring(0, 120)})` : ''}`);
      }
    } catch (err: any) {
      console.error(`[scheduler] Tick error: ${err?.message || err}`);
    } finally {
      schedulerTickRunning = false;
    }
  }

  async function reconcileTick() {
    if (!isMaster) return;
    try {
      const counts = await apiRequest('/scheduler/reconcile', { method: 'POST', body: '{}' }) as Record<string, number>;
      const nonzero = Object.entries(counts || {}).filter(([, v]) => v > 0);
      if (nonzero.length > 0) {
        const summary = nonzero.map(([k, v]) => `${k}=${v}`).join(', ');
        console.log(`[reconcile] ${summary}`);
        try {
          await apiRequest('/execution-log', {
            method: 'POST',
            body: JSON.stringify({ machine_id: machineId, action: 'reconcile', detail: summary }),
          });
        } catch { /* logging is optional */ }
      }
    } catch (err: any) {
      console.error(`[reconcile] Error: ${err?.message || err}`);
    }
  }

  setInterval(refreshMasterRole, MASTER_REFRESH_MS);
  setTimeout(refreshMasterRole, 3000);
  setInterval(schedulerTick, SCHEDULER_TICK_MS);
  setTimeout(schedulerTick, 15000);
  setInterval(reconcileTick, RECONCILE_TICK_MS);
  setTimeout(reconcileTick, 20000);

  // ─── Doc freshness: report git state for each managed project ──────
  // Projects without an explicit default_machine_id are covered by the machine
  // designated via MARSHAL_FALLBACK_MACHINE_ID (if any), so every project can
  // get freshness tracking without requiring manual machine assignment.
  const FALLBACK_MACHINE_ID = process.env.MARSHAL_FALLBACK_MACHINE_ID || '';
  async function reportDocFreshness() {
    if (!machineId) return;
    try {
      const projects = await apiRequest('/projects') as any[];
      for (const p of projects) {
        if (p.archived_at) continue;
        const effectiveMachine = p.default_machine_id || FALLBACK_MACHINE_ID;
        if (!effectiveMachine || effectiveMachine !== machineId) continue;
        const projectPath = p.project_path || p.local_directory;
        if (!projectPath || !fs.existsSync(projectPath)) continue;
        try {
          // Separator character is ASCII Unit Separator (0x1F) to avoid shell-pipe
          // reinterpretation that bit us with the `|` separator previously.
          const out = execSync("git log -1 --format=%aI%x1f%H", { cwd: projectPath, encoding: 'utf-8' }).trim();
          const [latest_commit_at, latest_commit_sha] = out.split('\x1f');
          if (!latest_commit_at) continue;
          await apiRequest(`/projects/${p.id}/doc-freshness/report`, {
            method: 'POST',
            body: JSON.stringify({ latest_commit_at, latest_commit_sha }),
          });
        } catch (e: any) {
          // Not a git repo, or git not installed — skip silently
          if (!e.message?.includes('not a git repository')) {
            console.log(`[doc-freshness] ${p.slug}: report failed — ${e.message}`);
          }
        }
      }
    } catch (e: any) {
      console.error(`[doc-freshness] report loop error: ${e.message}`);
    }
  }

  // ─── Doc freshness: process the refresh queue ──────────────────────
  async function processDocRefreshQueue() {
    if (!machineId) return;
    try {
      const { projects } = await apiRequest(`/fleet/doc-refresh-queue?machine_id=${encodeURIComponent(machineId)}`) as { projects: any[] };
      if (!projects || !projects.length) return;
      for (const p of projects) {
        if (!p.project_path || !fs.existsSync(p.project_path)) {
          console.log(`[doc-refresh] ${p.slug}: skipping — path missing (${p.project_path})`);
          continue;
        }
        console.log(`[doc-refresh] ${p.slug}: refreshing (${p.reason})`);
        try {
          const blueprint = await apiRequest(`/projects/${p.id}/memory-blueprint`) as { files: { path: string; content: string }[] };
          if (!blueprint?.files?.length) {
            console.log(`[doc-refresh] ${p.slug}: empty blueprint, skipping`);
            continue;
          }
          let wroteAny = false;
          for (const f of blueprint.files) {
            const absPath = path.join(p.project_path, f.path);
            const dir = path.dirname(absPath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            const existing = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf-8') : null;
            if (existing === f.content) continue;
            fs.writeFileSync(absPath, f.content, 'utf-8');
            wroteAny = true;
          }
          await apiRequest(`/projects/${p.id}/doc-freshness/mark-refreshed`, { method: 'POST' });
          console.log(`[doc-refresh] ${p.slug}: refreshed (${wroteAny ? 'files updated' : 'no file changes needed'})`);
        } catch (e: any) {
          console.log(`[doc-refresh] ${p.slug}: failed — ${e.message}`);
        }
      }
    } catch (e: any) {
      console.error(`[doc-refresh] queue poll error: ${e.message}`);
    }
  }

  // ─── README: write generated docs into the project directory ────────
  async function processReadmeWriteQueue() {
    if (!machineId) return;
    try {
      const { projects } = await apiRequest(`/fleet/readme-write-queue?machine_id=${encodeURIComponent(machineId)}`) as { projects: any[] };
      if (!projects || !projects.length) return;
      for (const p of projects) {
        if (!p.project_path || !fs.existsSync(p.project_path)) {
          console.log(`[readme] ${p.slug}: skipping — path missing (${p.project_path})`);
          continue;
        }
        try {
          let wroteAny = false;
          const targets: [string, string][] = [];
          if (typeof p.readme_md === 'string' && p.readme_md.trim()) targets.push(['README.md', p.readme_md]);
          if (typeof p.readme_html === 'string' && p.readme_html.trim()) targets.push(['README.html', p.readme_html]);
          for (const [name, content] of targets) {
            const absPath = path.join(p.project_path, name);
            const existing = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf-8') : null;
            if (existing === content) continue;
            fs.writeFileSync(absPath, content, 'utf-8');
            wroteAny = true;
          }
          await apiRequest(`/projects/${p.id}/readme/mark-written`, { method: 'POST' });
          console.log(`[readme] ${p.slug}: ${wroteAny ? 'wrote README.md + README.html' : 'no file changes needed'}`);
        } catch (e: any) {
          console.log(`[readme] ${p.slug}: failed — ${e.message}`);
        }
      }
    } catch (e: any) {
      console.error(`[readme] queue poll error: ${e.message}`);
    }
  }

  // ─── Web AI: write scraped LLM responses into the project directory ──
  async function processBrowserJobWriteQueue() {
    if (!machineId) return;
    try {
      const { jobs } = await apiRequest(`/fleet/browser-jobs-write-queue?machine_id=${encodeURIComponent(machineId)}`) as { jobs: any[] };
      if (!jobs || !jobs.length) return;
      for (const j of jobs) {
        if (!j.project_path || !fs.existsSync(j.project_path)) {
          console.log(`[web-ai] ${j.slug}: skipping — path missing (${j.project_path})`);
          continue;
        }
        try {
          const absPath = path.join(j.project_path, j.file_name);
          fs.writeFileSync(absPath, j.content, 'utf-8');
          await apiRequest(`/fleet/browser-jobs/${j.id}/mark-written`, {
            method: 'POST',
            body: JSON.stringify({ file_path: j.file_name }),
          });
          console.log(`[web-ai] ${j.slug}: wrote ${j.file_name}`);
        } catch (e: any) {
          console.log(`[web-ai] ${j.slug}: failed — ${e.message}`);
        }
      }
    } catch (e: any) {
      console.error(`[web-ai] write queue poll error: ${e.message}`);
    }
  }

  // Report git state every 10 minutes (first run 45s after startup)
  setInterval(reportDocFreshness, 10 * 60 * 1000);
  setTimeout(reportDocFreshness, 45000);
  // Process refresh queue every 5 minutes (first run 60s after startup — after first freshness report)
  setInterval(processDocRefreshQueue, 5 * 60 * 1000);
  setTimeout(processDocRefreshQueue, 60000);
  // Process README write-to-disk queue every 2 minutes (first run 75s after startup)
  setInterval(processReadmeWriteQueue, 2 * 60 * 1000);
  setTimeout(processReadmeWriteQueue, 75000);
  // Process Web AI research file-write queue every 60s (first run 90s after startup)
  setInterval(processBrowserJobWriteQueue, 60 * 1000);
  setTimeout(processBrowserJobWriteQueue, 90000);

  // Poll loop
  let executing = false;
  setInterval(async () => {
    if (executing) return;

    try {
      const data = await sendHeartbeat();

      // Handle syncs first (commit+push if present, clone if missing, then pull)
      for (const pullInfo of data.needs_pull || []) {
        await handleSync(pullInfo);
      }

      // Process queue
      for (const entry of data.queue || []) {
        executing = true;
        try {
          await executeQueueEntry(entry);
        } catch (e: any) {
          console.error(`[execute] Error processing queue entry ${entry.id}: ${e.message}`);
          try {
            await apiRequest(`/execution-queue/${entry.id}`, {
              method: 'PUT',
              body: JSON.stringify({ status: 'error', error_message: e.message }),
            });
          } catch { /* ignore */ }
        }
        executing = false;
      }
    } catch (e: any) {
      console.error(`[poll] Error: ${e.message}`);
    }
  }, POLL_INTERVAL);
}

// ─── Shutdown ───────────────────────────────────────────────

process.on('SIGINT', () => {
  console.log('\n[agent] Shutting down...');
  if (terminalServerProcess) {
    terminalServerProcess.kill();
  }
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n[agent] Terminated');
  if (terminalServerProcess) {
    terminalServerProcess.kill();
  }
  process.exit(0);
});

// ─── Start ──────────────────────────────────────────────────

main().catch((e) => {
  console.error(`[agent] Fatal error: ${e.message}`);
  process.exit(1);
});
