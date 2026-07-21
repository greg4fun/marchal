#!/usr/bin/env node
/**
 * agent-brief — CLI wrapper around the agent-brief-writer module.
 *
 * Resolves a project by slug, fetches its compressed brief from marshal,
 * and writes `.launchpad/project-brief.md` into the project's local directory.
 * The project's `default_agent` decides which convention file (if any) gets a
 * pointer to the brief.
 *
 * Usage:
 *   MARSHAL_URL=http://localhost:8787 \
 *   MARSHAL_TOKEN=lp_xxxx \
 *   node scripts/agent-brief.ts --slug marshal
 *
 *   # Force a specific agent (ignores project.default_agent):
 *   node scripts/agent-brief.ts --slug marshal --agent gemini
 *
 *   # Override the cwd (otherwise uses project.project_path ?? local_directory):
 *   node scripts/agent-brief.ts --slug marshal --cwd /tmp/my-copy
 *
 *   # Always rewrite, even if the hash matches:
 *   node scripts/agent-brief.ts --slug marshal --force
 *
 * Exit codes: 0 on success (even if unchanged), non-zero on error.
 */
import { writeProjectBrief, AgentKind } from './agent-brief-writer';
import { env } from './lib/env';

const MARSHAL_URL = env('URL');
const MARSHAL_TOKEN = env('TOKEN');

if (!MARSHAL_URL) {
  console.error('ERROR: MARSHAL_URL is required (e.g. http://localhost:8787)');
  process.exit(1);
}
if (!MARSHAL_TOKEN) {
  console.error('ERROR: MARSHAL_TOKEN is required (create one in Settings > API Tokens)');
  process.exit(1);
}

interface Args {
  slug?: string;
  agent?: AgentKind;
  cwd?: string;
  force: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = { force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--slug' || a === '--project') && argv[i + 1]) { out.slug = argv[++i]; continue; }
    if (a === '--agent' && argv[i + 1]) { out.agent = argv[++i] as AgentKind; continue; }
    if (a === '--cwd' && argv[i + 1]) { out.cwd = argv[++i]; continue; }
    if (a === '--force') { out.force = true; continue; }
    if (a === '--help' || a === '-h') {
      console.log('Usage: agent-brief --slug <slug> [--agent <claude|codex|gemini|ollama>] [--cwd <path>] [--force]');
      process.exit(0);
    }
  }
  return out;
}

async function apiFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${MARSHAL_URL}/api${path}`, {
    headers: { 'Authorization': `Bearer ${MARSHAL_TOKEN}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`GET ${path} → ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.slug) {
    console.error('ERROR: --slug is required');
    process.exit(1);
  }

  // Resolve project by slug first (need id + local path + default_agent).
  const project = await apiFetch<any>(`/projects/${args.slug}`);
  if (!project?.id) {
    console.error(`ERROR: project "${args.slug}" not found`);
    process.exit(1);
  }

  const cwd: string = args.cwd || project.project_path || project.local_directory || '';
  if (!cwd) {
    console.error(`ERROR: project "${args.slug}" has no project_path or local_directory set. Pass --cwd.`);
    process.exit(1);
  }

  const agent: AgentKind = (args.agent || project.default_agent || 'claude') as AgentKind;
  const query = `?agent=${encodeURIComponent(agent)}`;
  const payload = await apiFetch<{
    brief: string; hash: string; agent: AgentKind; slug: string;
  }>(`/projects/${project.id}/agent-brief${query}`);

  // Bypass hash guard when --force by pretending the hash is new.
  const effectiveHash = args.force ? `${payload.hash}:forced-${Date.now()}` : payload.hash;

  const result = await writeProjectBrief({
    cwd,
    agent: payload.agent,
    brief: payload.brief,
    hash: effectiveHash,
    slug: project.slug,
    isolated: !!project.isolated,
    isolationMode: project.isolation_mode || 'userspace',
  });

  const tag = `[agent-brief:${project.slug}]`;
  console.log(`${tag} agent=${payload.agent} cwd=${cwd}`);
  console.log(`${tag} brief → ${result.briefPath} (${result.reason})`);
  if (result.conventionPath) {
    console.log(`${tag} pointer → ${result.conventionPath}`);
  }
  if (!result.written && !args.force) {
    console.log(`${tag} no-op: on-disk hash matches API`);
  }
}

main().catch((err) => {
  console.error(`agent-brief failed: ${err.message || err}`);
  process.exit(1);
});
