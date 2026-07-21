#!/usr/bin/env npx tsx
/**
 * marshal Remote Scanner
 *
 * Scans a local directory for projects, finds markdown spec files,
 * and syncs them to the marshal Cloudflare instance.
 *
 * Usage:
 *   npx tsx scripts/sync-projects.ts /path/to/projects
 *   npx tsx scripts/sync-projects.ts ~/projects --dry-run
 *   MARSHAL_URL=http://localhost:8787 MARSHAL_PASSWORD=xxx npx tsx scripts/sync-projects.ts ~/projects
 *
 * Environment variables:
 *   MARSHAL_URL       - marshal instance URL (default: http://localhost:8787)
 *   MARSHAL_PASSWORD  - Login password
 */

import { readdir, readFile, stat, writeFile, access } from 'node:fs/promises';
import { join, relative, basename, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { hostname as getHostname } from 'node:os';
import { resolve } from 'node:path';
import { env } from './lib/env';

// ─── Config ──────────────────────────────────────────────

const MARSHAL_URL = env('URL') || 'http://localhost:8787';
const MARSHAL_PASSWORD = env('PASSWORD') || '';
const HOSTNAME = env('HOSTNAME') || getHostname();
const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');
const VERBOSE = process.argv.includes('--verbose') || process.argv.includes('-v');
const ROOT_DIR = process.argv.find(a => !a.startsWith('-') && a !== process.argv[0] && a !== process.argv[1]);

const MARKER_FILE = '.launchpad';

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '__pycache__', '.next',
  '.venv', 'venv', '.tox', 'coverage', '.nyc_output', 'vendor',
  '.terraform', '.gradle', 'target', 'bin', 'obj',
]);

const SPEC_FILE_PATTERNS = [
  /^(project)?[-_]?spec(ification)?s?\.md$/i,
  /^(project)?[-_]?design\.md$/i,
  /^readme\.md$/i,
  /^overview\.md$/i,
  /^architecture\.md$/i,
  /^spec[-_]prompt\.md$/i,
];

// ─── Types ───────────────────────────────────────────────

interface MdFile {
  file_path: string;
  file_name: string;
  content: string;
  size_bytes: number;
  last_modified: string;
  checksum: string;
}

interface ScannedProject {
  name: string;
  slug: string;
  local_path: string;
  tagline: string | null;
  spec_content: string | null;
  md_files: MdFile[];
  newest_file_modified: string;
  total_size: number;
  content_checksum: string;
}

// ─── Filesystem scanning ────────────────────────────────

async function findMarkdownFiles(dir: string, rootDir: string): Promise<MdFile[]> {
  const results: MdFile[] = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
        const sub = await findMarkdownFiles(fullPath, rootDir);
        results.push(...sub);
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') {
        try {
          const content = await readFile(fullPath, 'utf-8');
          const fileStat = await stat(fullPath);
          const checksum = createHash('md5').update(content).digest('hex');
          results.push({
            file_path: relative(rootDir, fullPath),
            file_name: basename(fullPath),
            content,
            size_bytes: fileStat.size,
            last_modified: fileStat.mtime.toISOString(),
            checksum,
          });
        } catch { /* skip unreadable */ }
      }
    }
  } catch { /* dir not accessible */ }
  return results;
}

function findSpecFile(files: MdFile[]): MdFile | null {
  // Try matching known spec file patterns in priority order
  for (const pattern of SPEC_FILE_PATTERNS) {
    const match = files.find(f => pattern.test(f.file_name));
    if (match) return match;
  }
  // Fallback: largest .md file (likely the most detailed spec)
  if (files.length > 0) {
    return files.sort((a, b) => b.size_bytes - a.size_bytes)[0];
  }
  return null;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 60);
}

function extractTagline(specContent: string): string | null {
  const lines = specContent.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('---') || trimmed.startsWith('```')) continue;
    // Clean markdown formatting
    const clean = trimmed.replace(/\*\*/g, '').replace(/\*/g, '').replace(/^>\s*/, '');
    if (clean.length > 10 && clean.length < 200) return clean.substring(0, 100);
  }
  return null;
}

// ─── API helpers ─────────────────────────────────────────

let sessionCookie = '';

async function authenticate() {
  if (!MARSHAL_PASSWORD) {
    console.error('  Error: MARSHAL_PASSWORD environment variable required');
    console.error('  Set it: export MARSHAL_PASSWORD="your-password"');
    process.exit(1);
  }

  const res = await fetch(`${MARSHAL_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: MARSHAL_PASSWORD }),
  });

  if (!res.ok) {
    console.error('  Authentication failed. Check your password.');
    process.exit(1);
  }

  // Extract Set-Cookie header
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/lp_session=([^;]+)/);
  if (match) {
    sessionCookie = `lp_session=${match[1]}`;
  }

  log('  Authenticated successfully');
}

async function apiPost(path: string, body: any) {
  const res = await fetch(`${MARSHAL_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': sessionCookie,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`API error ${res.status}: ${err}`);
  }
  return res.json();
}

// ─── Logging ─────────────────────────────────────────────

function log(msg: string) { console.log(msg); }
function verbose(msg: string) { if (VERBOSE) console.log(`    ${msg}`); }

// ─── Main ────────────────────────────────────────────────

async function main() {
  console.log('\n  marshal Project Scanner');
  console.log('  ========================\n');

  if (!ROOT_DIR) {
    console.error('  Usage: npx tsx scripts/sync-projects.ts /path/to/projects [--dry-run] [--force] [--verbose]\n');
    console.error('  Environment variables:');
    console.error('    MARSHAL_URL        marshal instance (default: http://localhost:8787)');
    console.error('    MARSHAL_PASSWORD   Login password (required)');
    console.error('    MARSHAL_HOSTNAME   Override hostname (default: system hostname)\n');
    process.exit(1);
  }

  const rootDir = resolve(ROOT_DIR);
  log(`  Host:      ${HOSTNAME}`);
  log(`  Target:    ${MARSHAL_URL}`);
  log(`  Scanning:  ${rootDir}`);
  log(`  Mode:      ${DRY_RUN ? 'DRY RUN (no changes)' : 'LIVE'}\n`);

  // Authenticate
  if (!DRY_RUN) {
    await authenticate();
  }

  // Scan root directory for project subdirectories
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch (e: any) {
    console.error(`  Cannot read directory: ${e.message}`);
    process.exit(1);
  }

  const scannedProjects: ScannedProject[] = [];

  log('  Scanning directories...\n');

  let skippedCount = 0;

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;

    const fullPath = join(rootDir, entry.name);

    // Check for .launchpad marker file — skip if already tracked (unless --force)
    if (!FORCE) {
      try {
        await access(join(fullPath, MARKER_FILE));
        verbose(`${entry.name}: already in marshal (.launchpad marker exists), skipping`);
        skippedCount++;
        continue;
      } catch { /* no marker, proceed */ }
    }

    const mdFiles = await findMarkdownFiles(fullPath, fullPath);

    if (mdFiles.length === 0) {
      verbose(`${entry.name}: no .md files, skipping`);
      continue;
    }

    const specFile = findSpecFile(mdFiles);
    const newestMod = mdFiles
      .map(f => new Date(f.last_modified).getTime())
      .reduce((a, b) => Math.max(a, b), 0);
    const totalSize = mdFiles.reduce((sum, f) => sum + f.size_bytes, 0);
    const combinedChecksum = createHash('md5')
      .update(mdFiles.map(f => f.checksum).sort().join(''))
      .digest('hex');

    const name = entry.name
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
    const slug = slugify(entry.name);

    scannedProjects.push({
      name,
      slug,
      local_path: fullPath,
      tagline: specFile ? extractTagline(specFile.content) : null,
      spec_content: specFile?.content || null,
      md_files: mdFiles,
      newest_file_modified: new Date(newestMod).toISOString(),
      total_size: totalSize,
      content_checksum: combinedChecksum,
    });

    const specLabel = specFile ? `spec: ${specFile.file_name}` : 'no spec file';
    log(`  Found: ${name} (${mdFiles.length} md files, ${specLabel})`);
  }

  log(`\n  Total: ${scannedProjects.length} new projects discovered`);
  if (skippedCount > 0) log(`  Skipped: ${skippedCount} already tracked (use --force to rescan)`);
  log('');

  if (scannedProjects.length === 0) {
    log('  Nothing to sync.');
    return;
  }

  if (DRY_RUN) {
    log('  DRY RUN — would sync the following:\n');
    for (const p of scannedProjects) {
      log(`    ${p.name}`);
      log(`      slug: ${p.slug}`);
      log(`      path: ${p.local_path}`);
      log(`      files: ${p.md_files.length} md, ${formatBytes(p.total_size)}`);
      log(`      newest: ${p.newest_file_modified}`);
      if (p.tagline) log(`      tagline: ${p.tagline}`);
      log('');
    }
    return;
  }

  // Sync to Cloudflare
  log('  Syncing to marshal...\n');

  try {
    const result = await apiPost('/api/scanner/sync', {
      hostname: HOSTNAME,
      projects: scannedProjects,
    });

    log(`  Sync complete!`);
    log(`    Created:   ${result.created}`);
    log(`    Updated:   ${result.updated}`);
    log(`    Unchanged: ${result.unchanged}`);
    log(`    New hosts:  ${result.new_sources}`);
    log('');

    // Show details
    for (const r of result.results) {
      const icon = r.action === 'created' ? '+' :
                   r.action === 'updated' ? '~' :
                   r.action === 'new_source' ? '*' : '=';
      const label = r.action === 'created' ? 'NEW' :
                    r.action === 'updated' ? 'UPDATED' :
                    r.action === 'new_source' ? 'NEW SOURCE' : 'unchanged';
      log(`    [${icon}] ${r.name} — ${label}`);
    }

    // Write .launchpad marker file in each synced project directory
    log('\n  Writing .launchpad markers...');
    for (const p of scannedProjects) {
      try {
        const markerPath = join(p.local_path, MARKER_FILE);
        const markerContent = JSON.stringify({
          synced_at: new Date().toISOString(),
          hostname: HOSTNAME,
          launchpad_url: MARSHAL_URL,
          slug: p.slug,
        }, null, 2) + '\n';
        await writeFile(markerPath, markerContent, 'utf-8');
        verbose(`Wrote ${markerPath}`);
      } catch (e: any) {
        verbose(`Could not write marker in ${p.name}: ${e.message}`);
      }
    }
  } catch (e: any) {
    console.error(`  Sync failed: ${e.message}`);
    process.exit(1);
  }

  log('\n  Done.\n');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

main().catch(e => {
  console.error(`\n  Fatal error: ${e.message}\n`);
  process.exit(1);
});
