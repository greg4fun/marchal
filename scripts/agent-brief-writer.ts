/**
 * Agent Brief Writer
 *
 * Pure file-writing helpers for the per-project "compressed context" brief
 * consumed by agent sessions (claude / codex / gemini / ollama).
 *
 * Flow:
 *   1. Caller fetches the brief + hash from `GET /projects/:id/agent-brief`.
 *   2. Caller invokes `writeProjectBrief(...)` with the project cwd.
 *   3. We write `.launchpad/project-brief.md` (the single source of truth) plus
 *      `.launchpad/.brief-hash` for change detection. If the on-disk hash
 *      matches, we no-op — keeps git diffs clean and avoids churn.
 *   4. For agents with a convention file (codex → AGENTS.md, gemini → GEMINI.md)
 *      we ensure a one-line pointer to the brief exists (created if missing,
 *      appended if the convention file exists without it).
 *   5. Claude uses CLAUDE.md which marshal already manages separately; the
 *      pointer lives there via the memory-blueprint generator.
 *   6. Ollama has no convention file, so only the brief itself is written.
 *
 * Not pure (writes to disk), but side-effect free beyond the project directory.
 */
import { promises as fs } from 'fs';
import * as path from 'path';

export type AgentKind = 'claude' | 'codex' | 'gemini' | 'ollama';

export interface WriteBriefInput {
  cwd: string;           // absolute path to the project working directory
  agent: AgentKind;
  brief: string;         // full markdown body (from API)
  hash: string;          // SHA-256 of brief (from API)
  slug?: string;         // for logging
  isolated?: boolean;    // when true, prepend the sandbox preamble (gated on isolated=1)
  isolationMode?: string; // 'frozen' | 'userspace' | 'apt'
}

// Sandbox preamble — makes the in-box agent aware it's containerised and how to
// install things. Prepended to the brief body only when the project is isolated, so
// every provider (which all read the brief) sees it. No new injection mechanism.
function sandboxPreamble(mode?: string): string {
  const apt = (mode || 'userspace') === 'apt';
  const installLine = apt
    ? 'To install **system** tools use `apt-get install <pkg>` (this project runs in apt mode with root-in-container) or `brew install <pkg>`.'
    : 'To install **system** tools use `brew install <pkg>` (Homebrew/Linuxbrew is available; `apt`/`sudo` are not).';
  return [
    '> **You are running inside an isolated container.** Only this project\'s files exist,',
    `> mounted at \`/workspace\`; network access is restricted. ${installLine}`,
    '> Python deps: `pip install` into the project venv under `/workspace`. Node deps:',
    '> `npm install` (project-local). Installed packages persist for this project across sessions.',
    '',
  ].join('\n');
}

export interface WriteBriefResult {
  written: boolean;                    // did anything actually land on disk this time?
  briefPath: string;                   // absolute path to the brief file
  hashPath: string;                    // absolute path to the hash guard file
  conventionPath: string | null;       // AGENTS.md / GEMINI.md path if touched
  reason: 'new' | 'updated' | 'unchanged' | 'init';
}

const BRIEF_REL = '.launchpad/project-brief.md';
const HASH_REL = '.launchpad/.brief-hash';

/**
 * Text appended (or inserted) into AGENTS.md / GEMINI.md so agents that auto-
 * read their convention file find the brief. Stable marker so we can detect
 * an existing pointer on reruns.
 */
const POINTER_MARKER = '<!-- launchpad:brief-pointer -->';
function pointerBlock(): string {
  return [
    POINTER_MARKER,
    '## marshal project brief',
    '',
    'Your compressed project context is at `.launchpad/project-brief.md`.',
    'Read it before scanning the repo — it already has the objective, pending',
    'work, open tasks, and pointers to deeper docs.',
    '',
  ].join('\n');
}

function conventionFileFor(agent: AgentKind): string | null {
  switch (agent) {
    case 'codex':  return 'AGENTS.md';
    // 'gemini' provider now runs Antigravity CLI (`agy`). UNVERIFIED: confirm
    // which convention file agy auto-loads (gemini-cli used GEMINI.md; agy may
    // use AGENTS.md or its own). Update this if briefs aren't being picked up.
    case 'gemini': return 'GEMINI.md';
    case 'claude': return null; // managed via memory-blueprint / CLAUDE.md
    case 'ollama': return null;
    default:       return null;
  }
}

async function pathExists(p: string): Promise<boolean> {
  try { await fs.access(p); return true; } catch { return false; }
}

async function readOrNull(p: string): Promise<string | null> {
  try { return await fs.readFile(p, 'utf-8'); } catch { return null; }
}

/**
 * Write the brief + hash guard, creating `.launchpad/` if needed. Skips the
 * rewrite when the on-disk hash matches — but ALWAYS writes on first run
 * (when the brief file is missing), per the "init should happen on first
 * start if file doesn't exist" rule.
 */
export async function writeProjectBrief(input: WriteBriefInput): Promise<WriteBriefResult> {
  const { cwd, hash, agent } = input;
  // Gated on isolated=1: prepend the sandbox preamble to the brief body the agent reads.
  const brief = input.isolated ? sandboxPreamble(input.isolationMode) + '\n' + input.brief : input.brief;
  const briefPath = path.join(cwd, BRIEF_REL);
  const hashPath = path.join(cwd, HASH_REL);
  const dir = path.dirname(briefPath);

  await fs.mkdir(dir, { recursive: true });

  const briefExists = await pathExists(briefPath);
  const existingHash = await readOrNull(hashPath);

  let reason: WriteBriefResult['reason'];
  let wroteBrief = false;

  if (!briefExists) {
    await fs.writeFile(briefPath, brief, 'utf-8');
    await fs.writeFile(hashPath, hash, 'utf-8');
    reason = 'init';
    wroteBrief = true;
  } else if (existingHash?.trim() !== hash) {
    await fs.writeFile(briefPath, brief, 'utf-8');
    await fs.writeFile(hashPath, hash, 'utf-8');
    reason = existingHash ? 'updated' : 'new';
    wroteBrief = true;
  } else {
    reason = 'unchanged';
  }

  // Ensure the convention file has a pointer (only for codex/gemini).
  const conventionRel = conventionFileFor(agent);
  let conventionPath: string | null = null;
  if (conventionRel) {
    const absConv = path.join(cwd, conventionRel);
    conventionPath = absConv;
    const existing = await readOrNull(absConv);
    if (existing == null) {
      // Fresh file — start with a small heading so the pointer isn't alone.
      const header = `# ${conventionRel.replace('.md', '')} — agent notes\n\n`;
      await fs.writeFile(absConv, header + pointerBlock(), 'utf-8');
    } else if (!existing.includes(POINTER_MARKER)) {
      // Existing file, no pointer yet — append (don't mutate hand-written
      // content above; users can move the block later if they want).
      const sep = existing.endsWith('\n') ? '\n' : '\n\n';
      await fs.writeFile(absConv, existing + sep + pointerBlock(), 'utf-8');
    }
  }

  return {
    written: wroteBrief,
    briefPath,
    hashPath,
    conventionPath,
    reason,
  };
}
