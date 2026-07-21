// Mode overrides — the UI-editable layer over the code registry (docs/MODES.md
// D20). Lets the operator patch built-in modes, create entirely new personas,
// and choose which components each one sees — WITHOUT vendor lock:
//
//   Storage adapters:
//     server — the platform's generic key/value settings store (any backend
//              implementing GET/PUT /settings works: D1 today, SQLite/Postgres
//              on a self-hosted box tomorrow. Nothing Cloudflare-specific.)
//     local  — pure browser localStorage (fully local hosting, zero backend)
//   Plus JSON export/import so the config is portable anywhere by hand.
//
// Safety: overrides are validated with the SAME validateModes() the build
// check runs. Invalid overrides are rejected at save time and ignored at boot
// (fall back to the code registry). Capability FLAGS stay code-defined — a
// persona can choose its constraints, but cannot re-classify a component as
// presentationSafe/aggregate from the UI. Admin is not editable: the corridor
// is code, so nothing can ever become unreachable.

import { api } from '../lib/api';
import type { CapabilityFlag, ModeAccent, ModeDefinition, ModeId, ModeNavItem, NotificationCategory } from './types';
import { MODES, modeById, resolveRoutes } from './registry';
import { COMPONENT_CATALOG } from './componentCatalog';
import { validateModes, type ModeViolation } from './validate';

export const OVERRIDES_SETTINGS_KEY = 'mode_overrides';
const LOCAL_KEY = 'launchpad:modeOverrides';
const STORE_PREF_KEY = 'launchpad:modeOverridesStore';

// ── Model ────────────────────────────────────────────────────────────────────

export interface ModePatch {
  label?: string;
  focusQuestion?: string;
  accent?: ModeAccent;
  shortcut?: string;
  landing?: string;
  nav?: ModeNavItem[];
  routes?: string[];
  projectTabs?: string[] | 'all';
  notificationCategories?: NotificationCategory[];
  mountConstraints?: CapabilityFlag[];
  // Present on modes created in the editor (deletable; built-ins are not).
  isCustom?: boolean;
}

export interface ModeOverrides {
  version: 1;
  modes: Record<string, ModePatch>;
  // Built-in modes hidden from the switcher ('admin' is never hideable).
  hidden?: string[];
}

export function emptyOverrides(): ModeOverrides {
  return { version: 1, modes: {} };
}

// ── Storage adapters ─────────────────────────────────────────────────────────

export type StoreKind = 'server' | 'local';

export interface OverridesStore {
  kind: StoreKind;
  load(): Promise<ModeOverrides | null>;
  save(o: ModeOverrides): Promise<void>;
  clear(): Promise<void>;
}

const serverStore: OverridesStore = {
  kind: 'server',
  async load() {
    // GET /settings returns all rows; find our key. Generic key/value — any
    // backend (D1, SQLite, Postgres) implementing this endpoint works.
    const rows: any[] = await api.getSettings();
    const row = rows.find((r) => r.key === OVERRIDES_SETTINGS_KEY);
    if (!row?.value) return null;
    try { return JSON.parse(row.value) as ModeOverrides; } catch { return null; }
  },
  async save(o) {
    await api.updateSetting(OVERRIDES_SETTINGS_KEY, JSON.stringify(o));
  },
  async clear() {
    await api.updateSetting(OVERRIDES_SETTINGS_KEY, '');
  },
};

const localStore: OverridesStore = {
  kind: 'local',
  async load() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      return raw ? (JSON.parse(raw) as ModeOverrides) : null;
    } catch { return null; }
  },
  async save(o) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(o));
  },
  async clear() {
    localStorage.removeItem(LOCAL_KEY);
  },
};

export function getStorePreference(): StoreKind {
  try { return (localStorage.getItem(STORE_PREF_KEY) as StoreKind) || 'server'; } catch { return 'server'; }
}

export function setStorePreference(kind: StoreKind) {
  try { localStorage.setItem(STORE_PREF_KEY, kind); } catch {}
}

export function getStore(kind?: StoreKind): OverridesStore {
  return (kind ?? getStorePreference()) === 'local' ? localStore : serverStore;
}

// Boot load: preferred store first, falling back to the other (e.g. fully
// local hosting where the server store is unreachable).
export async function loadOverrides(): Promise<ModeOverrides | null> {
  const pref = getStore();
  try {
    const fromPref = await pref.load();
    if (fromPref) return fromPref;
  } catch { /* fall through */ }
  const other = pref.kind === 'server' ? localStore : serverStore;
  try { return await other.load(); } catch { return null; }
}

// ── Merge + validate ─────────────────────────────────────────────────────────

// The pristine code registry, captured before any in-place mutation.
export const BASE_MODES: ModeDefinition[] = JSON.parse(JSON.stringify(MODES));

function defaultAccent(): ModeAccent {
  return {
    accent: '#6366f1',
    accentSoft: 'rgba(99,102,241,0.12)',
    accentText: '#818cf8',
    accentBorder: 'rgba(99,102,241,0.4)',
  };
}

// Build the merged mode list from the code baseline + overrides. Pure.
export function mergeOverrides(overrides: ModeOverrides | null): ModeDefinition[] {
  const base: ModeDefinition[] = JSON.parse(JSON.stringify(BASE_MODES));
  if (!overrides) return base;

  const hidden = new Set((overrides.hidden ?? []).filter((id) => id !== 'admin'));
  const out: ModeDefinition[] = [];

  for (const m of base) {
    if (hidden.has(m.id)) continue;
    const patch = overrides.modes[m.id];
    // Admin is not editable — the corridor is code.
    if (!patch || m.id === 'admin') { out.push(m); continue; }
    out.push({
      ...m,
      ...patch,
      id: m.id, // ids are immutable
      routes: patch.routes ?? m.routes,
      nav: patch.nav ?? m.nav,
    });
  }

  // Custom modes append after built-ins.
  for (const [id, patch] of Object.entries(overrides.modes)) {
    if (base.some((m) => m.id === id)) continue;
    if (!patch.isCustom) continue;
    out.push({
      id: id as ModeId,
      label: patch.label ?? id,
      focusQuestion: patch.focusQuestion ?? '',
      accent: patch.accent ?? defaultAccent(),
      shortcut: patch.shortcut ?? '',
      landing: patch.landing ?? '/',
      nav: patch.nav ?? [],
      routes: patch.routes ?? [],
      widgets: [],
      actions: ['quick-add'],
      notificationCategories: patch.notificationCategories ?? [],
      mountConstraints: patch.mountConstraints ?? [],
      projectTabs: patch.projectTabs ?? 'all',
    });
  }

  return out;
}

// Validate a merged result with the SAME rules the build enforces.
export function validateMerged(merged: ModeDefinition[]): ModeViolation[] {
  const resolve = (m: ModeDefinition) =>
    m.routes.includes('*ALL*')
      ? COMPONENT_CATALOG.filter((e) => e.kind === 'route').map((e) => e.id)
      : m.routes;
  return validateModes(merged, COMPONENT_CATALOG, resolve).violations;
}

// ── Activation ───────────────────────────────────────────────────────────────

// Apply a merged list to the live registry IN PLACE (the exported MODES array
// and modeById map are module-level singletons every shell consumer reads at
// render time). Returns violations; on any violation nothing is applied and
// the code registry stays active.
export function applyOverrides(overrides: ModeOverrides | null): ModeViolation[] {
  const merged = mergeOverrides(overrides);
  const violations = validateMerged(merged);
  if (violations.length > 0) return violations;
  MODES.splice(0, MODES.length, ...merged);
  modeById.clear();
  for (const m of merged) modeById.set(m.id, m);
  return [];
}

// resolveRoutes re-export for editor convenience.
export { resolveRoutes };
