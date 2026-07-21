#!/usr/bin/env node
// `npx agent-marshal` — boot the local control plane and open the UI.
//
// Runs the self-host server (Node + SQLite, no Cloudflare), then opens the
// browser. The same server serves the API and, if built, the SPA.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Node 24+ is required: the storage layer uses the built-in node:sqlite driver.
// Check before importing anything that would crash with a cryptic error.
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 24) {
  console.error(`marshal needs Node 24 or newer (for the built-in SQLite driver).`);
  console.error(`You are running Node ${process.versions.node}.`);
  console.error(`Upgrade at https://nodejs.org or via your version manager (e.g. \`nvm install 24\`).`);
  process.exit(1);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PORT = process.env.PORT || '8787';
const APP_URL = `http://localhost:${PORT}`;
const SERVER = join(ROOT, 'packages', 'selfhost', 'src', 'server.ts');
const WEB_DIST = join(ROOT, 'apps', 'web', 'dist');
const WEB_SRC = join(ROOT, 'apps', 'web', 'src');

const sub = process.argv[2];

// `marshal council "..."` → run the Board of Directors instead of the server.
if (sub === 'council') {
  const cli = join(ROOT, 'packages', 'council', 'src', 'cli.ts');
  spawnInherit('npx', ['tsx', cli, ...process.argv.slice(3)]);
} else {
  if (!existsSync(WEB_DIST)) {
    if (existsSync(WEB_SRC)) {
      // Running from a git clone: build the SPA once so first run has a UI.
      console.log('[marshal] first run: building the web UI (~1 min)…');
      const build = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
      if (build.status !== 0) {
        console.error('[marshal] UI build failed — the API will still run, but without the web UI.');
        console.error('[marshal] Fix the error above, or run `npm run build` manually and retry.');
      }
    } else {
      // Running from the npm tarball: dist is bundled by prepack, so a missing
      // dist means a broken package — say so instead of a silent API-only boot.
      console.error('[marshal] packaging error: the bundled web UI (apps/web/dist) is missing.');
      console.error('[marshal] Please report this at https://github.com/gregstencel/marshal/issues');
    }
  }
  console.log(`[marshal] starting local control plane → ${APP_URL}`);
  console.log('[marshal] first boot: the browser will ask you to create your admin account.');
  const child = spawnInherit('npx', ['tsx', SERVER]);
  // Open the browser once the server has had a moment to bind.
  setTimeout(openBrowser, 2500);
  child.on('exit', (code) => process.exit(code ?? 0));
}

function spawnInherit(cmd, args) {
  return spawn(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, NODE_NO_WARNINGS: '1', PORT },
  });
}

function openBrowser() {
  const opener =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try {
    spawn(opener, [APP_URL], { stdio: 'ignore', detached: true }).on('error', () => {});
  } catch {
    /* opening the browser is best-effort */
  }
}
