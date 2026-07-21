#!/usr/bin/env npx tsx
/**
 * marshal System Index Generator
 *
 * Read-only scan of the codebase. Outputs .system-index.md with:
 * - Database tables grouped by domain
 * - API endpoints with HTTP methods
 * - Frontend routes
 * - Component directory structure
 *
 * Usage: npx tsx scripts/generate-system-index.ts
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, '.system-index.md');

// ─── Migrations & Tables ────────────────────────────────────

function scanMigrations(): { files: string[]; tables: Map<string, string[]> } {
  const dir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();

  const tables = new Map<string, string[]>();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf-8');
    const matches = sql.matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(\w+)/gi);
    for (const m of matches) {
      const tableName = m[1];
      const cols: string[] = [];
      // Extract column names from CREATE TABLE block
      const tableMatch = sql.match(new RegExp(`CREATE TABLE[^(]*${tableName}\\s*\\(([^;]+?)\\);`, 'is'));
      if (tableMatch) {
        const body = tableMatch[1];
        for (const line of body.split('\n')) {
          const colMatch = line.trim().match(/^(\w+)\s+(TEXT|INTEGER|REAL|BLOB)/i);
          if (colMatch && !['PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'CREATE', 'INSERT'].includes(colMatch[1].toUpperCase())) {
            cols.push(colMatch[1]);
          }
        }
      }
      tables.set(tableName, cols);
    }
  }
  return { files, tables };
}

// Domain grouping for tables
const TABLE_DOMAINS: Record<string, string[]> = {
  'Core': ['projects', 'tasks', 'notes', 'activity_log', 'settings', 'api_tokens'],
  'Files & Scanning': ['attachments', 'scan_sources', 'local_specs'],
  'Focus & Review': ['daily_focus', 'daily_focus_tasks', 'reflections', 'weekly_reviews', 'inbox', 'nudge_log'],
  'AI & Plans': ['action_plans', 'action_plan_phases', 'ai_usage'],
  'Coach': ['coach_threads', 'coach_messages'],
  'Command Centre': ['command_prompts', 'prompt_status_snapshots'],
  'Fleet': ['machines', 'execution_queue', 'execution_locks', 'execution_log', 'sync_state', 'path_overrides'],
  'Agent': ['agent_runs', 'agent_context'],
  'Board': ['board_agents', 'board_queries', 'board_responses', 'board_query_comments', 'board_query_attachments'],
  'Browser & Workspace': ['browser_sessions', 'browser_history', 'browser_snapshots', 'workspace_configs'],
  'Orchestrator': ['orchestrator_companies', 'orchestrator_issues', 'orchestrator_log', 'workflow_log'],
};

function groupTables(tables: Map<string, string[]>): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  const assigned = new Set<string>();

  for (const [domain, names] of Object.entries(TABLE_DOMAINS)) {
    const found = names.filter(n => tables.has(n));
    if (found.length > 0) {
      grouped.set(domain, found);
      found.forEach(n => assigned.add(n));
    }
  }

  // Ungrouped tables
  const ungrouped = [...tables.keys()].filter(n => !assigned.has(n));
  if (ungrouped.length > 0) {
    grouped.set('Other', ungrouped);
  }

  return grouped;
}

// ─── API Endpoints ──────────────────────────────────────────

interface Endpoint {
  method: string;
  path: string;
}

function scanEndpoints(): Endpoint[] {
  const routeFile = path.join(ROOT, 'apps/web/functions/api/[[route]].ts');
  const content = fs.readFileSync(routeFile, 'utf-8');
  const endpoints: Endpoint[] = [];

  const regex = /app\.(get|post|put|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    endpoints.push({ method: match[1].toUpperCase(), path: match[2] });
  }
  return endpoints;
}

function groupEndpoints(endpoints: Endpoint[]): Map<string, Endpoint[]> {
  const groups = new Map<string, Endpoint[]>();
  for (const ep of endpoints) {
    // Group by first path segment
    const parts = ep.path.split('/').filter(Boolean);
    let group = parts[0] || 'root';
    // Normalize
    if (group === 'projects') group = 'projects';
    if (group === 'tasks') group = 'tasks';
    if (group === 'notes') group = 'notes';
    if (group === 'command-prompts') group = 'command-centre';
    if (group === 'execution-queue' || group === 'execution-log' || group === 'execution-locks' || group === 'sync-state' || group === 'path-overrides') group = 'fleet';
    if (group === 'machines') group = 'fleet';
    if (group === 'agent-runs' || group === 'agent-context') group = 'agents';
    if (group === 'mobile') group = 'mobile';
    if (group === 'board') group = 'board';
    if (group === 'orchestrator') group = 'orchestrator';
    if (group === 'browser') group = 'browser';
    if (group === 'workspace') group = 'workspace';

    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(ep);
  }
  return groups;
}

// ─── Frontend Routes ────────────────────────────────────────

function scanRoutes(): { path: string; component: string }[] {
  const appFile = path.join(ROOT, 'apps/web/src/App.tsx');
  const content = fs.readFileSync(appFile, 'utf-8');
  const routes: { path: string; component: string }[] = [];

  const regex = /<Route\s+path="([^"]+)"\s+element=\{<(\w+)/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    routes.push({ path: match[1], component: match[2] });
  }
  return routes;
}

// ─── Component Structure ────────────────────────────────────

function scanComponents(): Map<string, number> {
  const dir = path.join(ROOT, 'apps/web/src/components');
  const counts = new Map<string, number>();

  for (const sub of fs.readdirSync(dir)) {
    const subPath = path.join(dir, sub);
    if (!fs.statSync(subPath).isDirectory()) continue;
    const files = fs.readdirSync(subPath).filter(f => f.endsWith('.tsx'));
    counts.set(sub, files.length);
  }
  return counts;
}

// ─── Scripts ────────────────────────────────────────────────

function scanScripts(): { name: string; description: string }[] {
  const dir = path.join(ROOT, 'scripts');
  const scripts: { name: string; description: string }[] = [];

  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.ts')).sort()) {
    const content = fs.readFileSync(path.join(dir, file), 'utf-8');
    // Extract first JSDoc line or comment
    const docMatch = content.match(/\/\*\*\s*\n\s*\*\s*(.+)/);
    const desc = docMatch ? docMatch[1].trim() : file;
    scripts.push({ name: file, description: desc });
  }
  return scripts;
}

// ─── Generate Output ────────────────────────────────────────

function generate(): string {
  const { files: migrationFiles, tables } = scanMigrations();
  const grouped = groupTables(tables);
  const endpoints = scanEndpoints();
  const endpointGroups = groupEndpoints(endpoints);
  const routes = scanRoutes();
  const components = scanComponents();
  const scripts = scanScripts();

  const lines: string[] = [];
  const now = new Date().toISOString();

  lines.push(`# marshal System Index`);
  lines.push(`<!-- Auto-generated ${now} by scripts/generate-system-index.ts -->`);
  lines.push(`<!-- Do not edit manually — regenerate with: npx tsx scripts/generate-system-index.ts -->`);
  lines.push('');
  lines.push(`**${migrationFiles.length}** migrations | **${tables.size}** tables | **${endpoints.length}** endpoints | **${routes.length}** routes | **${[...components.values()].reduce((a, b) => a + b, 0)}** components`);
  lines.push('');

  // Database Tables
  lines.push('## Database Tables');
  lines.push('');
  for (const [domain, tableNames] of grouped) {
    lines.push(`### ${domain}`);
    for (const name of tableNames) {
      const cols = tables.get(name) || [];
      lines.push(`- \`${name}\` — ${cols.join(', ')}`);
    }
    lines.push('');
  }

  // Migrations
  lines.push('## Migrations');
  lines.push('');
  for (const f of migrationFiles) {
    lines.push(`- ${f}`);
  }
  lines.push('');

  // API Endpoints
  lines.push('## API Endpoints');
  lines.push('');
  const methodCounts = { GET: 0, POST: 0, PUT: 0, DELETE: 0 };
  endpoints.forEach(e => { if (e.method in methodCounts) (methodCounts as any)[e.method]++; });
  lines.push(`GET ${methodCounts.GET} | POST ${methodCounts.POST} | PUT ${methodCounts.PUT} | DELETE ${methodCounts.DELETE}`);
  lines.push('');

  for (const [group, eps] of endpointGroups) {
    lines.push(`### ${group}`);
    for (const ep of eps) {
      lines.push(`- ${ep.method} \`${ep.path}\``);
    }
    lines.push('');
  }

  // Routes
  lines.push('## Frontend Routes');
  lines.push('');
  for (const r of routes) {
    lines.push(`- \`${r.path}\` → ${r.component}`);
  }
  lines.push('');

  // Components
  lines.push('## Components');
  lines.push('');
  let totalComp = 0;
  for (const [dir, count] of [...components.entries()].sort()) {
    lines.push(`- ${dir}/ (${count})`);
    totalComp += count;
  }
  lines.push(`- **Total: ${totalComp}**`);
  lines.push('');

  // Scripts
  lines.push('## Scripts');
  lines.push('');
  for (const s of scripts) {
    lines.push(`- \`${s.name}\` — ${s.description}`);
  }
  lines.push('');

  return lines.join('\n');
}

// ─── Main ───────────────────────────────────────────────────

const output = generate();
fs.writeFileSync(OUTPUT, output);
const lineCount = output.split('\n').length;
console.log(`Generated ${OUTPUT} (${lineCount} lines)`);
