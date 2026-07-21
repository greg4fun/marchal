// Build-failing operator-mode checks (docs/MODES.md §8) — wired as `prebuild`.
// 1. Registry/catalog validation (unique shortcuts, landing reachable,
//    mountConstraints satisfied — Investor⊆presentationSafe, CEO⊆aggregate —
//    Admin covers 100% of the catalog).
// 2. Setter-import guard: the mode setter (modeSwitchInternal) may only be
//    imported by ModeSwitcher/ModeContext — no auto-switching is possible.
// 3. Mode-sniffing guard: components never ask "which mode am I in" —
//    useMode() is shell-only (src/modes/**, Layout.tsx, App.tsx).
// Run: npm run check:modes   (tsx scripts/check-modes.ts)

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODES, resolveRoutes } from '../src/modes/registry';
import { COMPONENT_CATALOG } from '../src/modes/componentCatalog';
import { validateModes } from '../src/modes/validate';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

let failed = false;

// ── 1. Registry/catalog validation ──────────────────────────────────────────
const { violations, warnings } = validateModes(MODES, COMPONENT_CATALOG, resolveRoutes);
for (const v of violations) {
  console.error(`✗ [${v.modeId}] ${v.kind}: ${v.detail}`);
  failed = true;
}
for (const w of warnings) {
  console.warn(`⚠ ${w.kind}: ${w.detail}`);
}

// ── Source scans ─────────────────────────────────────────────────────────────
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(name)) yield p;
  }
}

const SETTER_ALLOWLIST = new Set([
  'src/modes/ModeSwitcher.tsx',
  'src/modes/ModeContext.tsx',
  'src/modes/modeSwitchInternal.ts',
]);
// Shell files allowed to read the current mode; everything under src/modes/ is shell.
const USE_MODE_ALLOWLIST = new Set([
  'src/components/Shared/Layout.tsx',
  'src/App.tsx',
]);

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const text = readFileSync(file, 'utf8');

  // 2. Setter-import guard
  if (/from\s+['"].*modeSwitchInternal['"]/.test(text) && !SETTER_ALLOWLIST.has(rel)) {
    console.error(`✗ [no-auto-switch] ${rel} imports modeSwitchInternal — mode switches may only originate from ModeSwitcher`);
    failed = true;
  }

  // 3. Mode-sniffing guard (components stay mode-blind; shell passes props)
  const inModesDir = rel.startsWith('src/modes/');
  if (!inModesDir && !USE_MODE_ALLOWLIST.has(rel) && /\buseMode\s*\(/.test(text)) {
    console.error(`✗ [mode-blind] ${rel} calls useMode() — components must receive mode-derived data as props from the shell`);
    failed = true;
  }
}

if (failed) {
  console.error('\ncheck-modes: FAILED — fix the violations above (docs/MODES.md).');
  process.exit(1);
}
console.log(`check-modes: OK — ${MODES.length} modes, ${COMPONENT_CATALOG.length} catalog entries, ${warnings.length} warning(s).`);
