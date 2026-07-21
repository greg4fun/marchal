#!/usr/bin/env npx tsx
/**
 * marshal Weekly Database Backup
 *
 * Exports D1 database via wrangler + key API tables as JSON.
 * Compresses to tar.gz, rotates old backups.
 *
 * Usage:
 *   MARSHAL_URL=http://localhost:8787 \
 *   MARSHAL_TOKEN=lp_xxxx \
 *   npx tsx scripts/backup.ts
 *
 *   # Custom output directory
 *   npx tsx scripts/backup.ts --output /Volumes/Backup/marshal
 */

import { execSync } from 'child_process';
import { mkdirSync, writeFileSync, readdirSync, rmSync, existsSync, appendFileSync, statSync } from 'fs';
import * as path from 'path';
import { env } from './lib/env';

const MARSHAL_URL = env('URL') || 'http://localhost:8787';
const TOKEN = env('TOKEN');
const OUTPUT_ROOT = process.argv.includes('--output')
  ? process.argv[process.argv.indexOf('--output') + 1]
  : path.join(process.cwd(), 'backups');
const MAX_BACKUPS = 8;

const API_EXPORTS = [
  'projects',
  'dashboard/summary',
  'machines',
  'settings',
  'command-prompts',
  'execution-queue',
  'execution-log',
  'agent-runs',
  'inbox',
];

function log(msg: string) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${msg}`;
  console.log(line);
  try {
    appendFileSync(path.join(OUTPUT_ROOT, 'backup.log'), line + '\n');
  } catch { /* log dir may not exist yet */ }
}

async function backup() {
  const date = new Date().toISOString().split('T')[0];
  const dir = path.join(OUTPUT_ROOT, date);
  const tarFile = path.join(OUTPUT_ROOT, `${date}.tar.gz`);

  mkdirSync(dir, { recursive: true });
  // Ensure log works after dir creation
  mkdirSync(OUTPUT_ROOT, { recursive: true });

  log(`Starting backup for ${date}`);

  // 1. D1 database export via wrangler
  const sqlFile = path.join(dir, 'marshal-db.sql');
  try {
    log('Exporting D1 database...');
    execSync(`npx wrangler d1 export marshal-db --remote --output=${sqlFile}`, {
      stdio: 'pipe',
      timeout: 120000,
    });
    const sqlSize = existsSync(sqlFile) ? statSync(sqlFile).size : 0;
    log(`D1 export complete (${(sqlSize / 1024 / 1024).toFixed(1)} MB)`);
  } catch (err: any) {
    log(`WARNING: D1 export failed: ${err.message}`);
    // Continue with API exports even if D1 fails
  }

  // 2. API table exports as JSON
  if (!TOKEN) {
    log('WARNING: No MARSHAL_TOKEN — skipping API exports');
  } else {
    for (const endpoint of API_EXPORTS) {
      const filename = endpoint.replace(/\//g, '_') + '.json';
      try {
        const res = await fetch(`${MARSHAL_URL}/api/${endpoint}`, {
          headers: { 'Authorization': `Bearer ${TOKEN}` },
        });
        if (!res.ok) {
          log(`WARNING: API export ${endpoint} returned ${res.status}`);
          continue;
        }
        const data = await res.json();
        writeFileSync(path.join(dir, filename), JSON.stringify(data, null, 2));
        log(`Exported ${filename}`);
      } catch (err: any) {
        log(`WARNING: Failed to export ${endpoint}: ${err.message}`);
      }
    }
  }

  // 3. Compress
  try {
    execSync(`tar -czf ${tarFile} -C ${OUTPUT_ROOT} ${date}`, { stdio: 'pipe' });
    rmSync(dir, { recursive: true });
    const tarSize = existsSync(tarFile) ? statSync(tarFile).size : 0;
    log(`Compressed to ${date}.tar.gz (${(tarSize / 1024 / 1024).toFixed(1)} MB)`);
  } catch (err: any) {
    log(`WARNING: Compression failed: ${err.message} — uncompressed backup remains at ${dir}`);
  }

  // 4. Rotate — keep last MAX_BACKUPS
  try {
    const backups = readdirSync(OUTPUT_ROOT)
      .filter(f => /^\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(f))
      .sort()
      .reverse();

    const removed: string[] = [];
    for (const old of backups.slice(MAX_BACKUPS)) {
      rmSync(path.join(OUTPUT_ROOT, old));
      removed.push(old);
    }

    if (removed.length > 0) {
      log(`Rotated out ${removed.length} old backup(s): ${removed.join(', ')}`);
    }

    log(`Backup complete: ${date}.tar.gz (${backups.length - removed.length} backups retained)`);
  } catch (err: any) {
    log(`WARNING: Rotation failed: ${err.message}`);
  }
}

backup().catch(e => {
  log(`FATAL: Backup failed: ${e.message}`);
  process.exit(1);
});
