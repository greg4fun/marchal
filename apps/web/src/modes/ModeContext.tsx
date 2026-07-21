// Mode provider — holds the active operator mode, persists it, sets the
// data-mode attribute for accent theming, and implements the switch protocol.
//
// The SETTER is deliberately not exported from here for general use: it is
// re-exported only via modeSwitchInternal.ts, which scripts/check-modes.ts
// restricts to ModeSwitcher.tsx. Every mode switch is a user gesture by
// construction — no automatic switching exists (docs/MODES.md D2, spec §4.8).

import {
  createContext, useCallback, useContext, useLayoutEffect, useMemo, useState,
  type ReactNode,
} from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import type { ModeDefinition, ModeId } from './types';
import { DEFAULT_MODE, MODES, modeById, resolveRoutes } from './registry';
import { catalogById } from './componentCatalog';

const MODE_KEY = 'launchpad:mode';
const STATE_KEY = (id: ModeId) => `launchpad:modeState:${id}`;

interface ModeUiState {
  lastPath?: string;
  updatedAt?: number;
  ui?: Record<string, unknown>;
}

export function readModeUiState(id: ModeId): ModeUiState {
  try {
    const raw = localStorage.getItem(STATE_KEY(id));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeModeUiState(id: ModeId, patch: Partial<ModeUiState>) {
  try {
    const next = { ...readModeUiState(id), ...patch, updatedAt: Date.now() };
    localStorage.setItem(STATE_KEY(id), JSON.stringify(next));
  } catch {}
}

function readStoredMode(): ModeId {
  try {
    const raw = localStorage.getItem(MODE_KEY) as ModeId | null;
    if (raw && modeById.has(raw)) return raw;
  } catch {}
  return DEFAULT_MODE;
}

// Does `path` match any route of `mode`? Used to restore a mode's lastPath
// only when it is still mountable there.
function pathValidForMode(path: string, mode: ModeDefinition): boolean {
  const pathname = path.split('?')[0];
  return resolveRoutes(mode).some((id) => {
    const route = catalogById.get(id)?.route;
    return route ? matchPath({ path: route, end: true }, pathname) !== null : false;
  });
}

interface ModeState {
  mode: ModeDefinition | null; // null = modes disabled (user with no personas)
  modeId: ModeId | null;
  switchCount: number;
  // Personas this user may enter (assignment for members, all for superuser).
  visibleModes: ModeDefinition[];
  // Granular per-user override (D21): catalog ids hidden EVERYWHERE for this
  // user — subtracts from whatever their modes would show.
  hiddenComponents: Set<string>;
}

type ModeSetter = (id: ModeId, opts?: { navigateTo?: string }) => void;

const ModeStateContext = createContext<ModeState>({
  mode: null, modeId: null, switchCount: 0, visibleModes: [], hiddenComponents: new Set(),
});
const ModeSetterContext = createContext<ModeSetter>(() => {
  throw new Error('Mode switching is not available (modes disabled or outside ModeProvider)');
});

// Read-only hook — safe anywhere in the shell. The check script keeps it out
// of src/components/** so feature components stay mode-blind.
export function useMode(): ModeState {
  return useContext(ModeStateContext);
}

// INTERNAL consumer for the setter — import only via modeSwitchInternal.ts.
export function useModeSetterInternal(): ModeSetter {
  return useContext(ModeSetterContext);
}

export function ModeProvider({ enabled, allowedModeIds = 'all', hiddenComponentIds = [], children }: {
  enabled: boolean;
  // 'all' (superuser) or the member's assigned persona ids (D21).
  allowedModeIds?: 'all' | string[];
  // Catalog ids denied to this user everywhere.
  hiddenComponentIds?: string[];
  children: ReactNode;
}) {
  const isAllowed = useCallback((id: string) => {
    if (allowedModeIds === 'all') return true;
    // Superuser-only personas (D22) never activate for members, even if a
    // stray assignment row exists.
    if (modeById.get(id as ModeId)?.superuserOnly) return false;
    return allowedModeIds.includes(id);
  }, [allowedModeIds]);

  const [modeId, setModeId] = useState<ModeId>(() => readStoredMode());
  const [switchCount, setSwitchCount] = useState(0);
  // Bumped when UI-defined overrides are applied so consumers re-read the
  // (in-place mutated) registry. See overrides.ts.
  const [registryVersion, setRegistryVersion] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();

  // Load UI mode-overrides at boot (server settings key or localStorage —
  // vendor-neutral, docs/MODES.md D20). Invalid overrides are ignored and the
  // code registry stays active.
  useLayoutEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    import('./overrides').then(async ({ loadOverrides, applyOverrides }) => {
      const overrides = await loadOverrides();
      if (cancelled || !overrides) return;
      const violations = applyOverrides(overrides);
      if (violations.length > 0) {
        console.warn('[modes] stored overrides are invalid — using the code registry:', violations);
        return;
      }
      setRegistryVersion((v) => v + 1);
      // The persisted mode may be a custom one that only exists post-merge.
      const stored = readStoredMode();
      setModeId((cur) => (cur !== stored && modeById.has(stored) ? stored : cur));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [enabled]);

  // Accent theming: swap CSS vars atomically via the data-mode attribute,
  // plus inline vars from the mode definition so UI-defined accents (custom
  // personas, edited built-ins) work without a CSS block.
  // documentElement (not a div) so portalled modals/toasts inherit the vars.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const mode = enabled ? modeById.get(modeId) : undefined;
    if (enabled && mode) {
      root.dataset.mode = modeId;
      root.style.setProperty('--mode-accent', mode.accent.accent);
      root.style.setProperty('--mode-accent-soft', mode.accent.accentSoft);
      root.style.setProperty('--mode-accent-text', mode.accent.accentText);
      root.style.setProperty('--mode-accent-border', mode.accent.accentBorder);
    } else {
      delete root.dataset.mode;
    }
    return () => {
      delete root.dataset.mode;
      for (const v of ['--mode-accent', '--mode-accent-soft', '--mode-accent-text', '--mode-accent-border']) {
        root.style.removeProperty(v);
      }
    };
  }, [enabled, modeId, registryVersion]);

  // Clamp to the allowed personas: if the current mode isn't assigned to this
  // user (or vanished from the registry), enter the first allowed one.
  useLayoutEffect(() => {
    if (!enabled) return;
    if (!modeById.has(modeId) || !isAllowed(modeId)) {
      const first = MODES.find((m) => isAllowed(m.id));
      if (first) setModeId(first.id);
    }
  }, [enabled, modeId, isAllowed, registryVersion]);

  // Cross-tab sync: follow mode changes made in another tab (useActiveTask pattern).
  useLayoutEffect(() => {
    if (!enabled) return;
    function onStorage(e: StorageEvent) {
      if (e.key === MODE_KEY && e.newValue && modeById.has(e.newValue as ModeId)) {
        setModeId(e.newValue as ModeId);
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enabled]);

  // The switch protocol. Runs directly in the user-gesture handler — side
  // effects stay OUT of state updaters (StrictMode double-invokes those).
  const setMode = useCallback<ModeSetter>((id, opts) => {
    if (!modeById.has(id) || !isAllowed(id)) return;
    if (modeId === id && !opts?.navigateTo) return;
    const target = modeById.get(id)!;
    // 1. Remember where the old mode was.
    writeModeUiState(modeId, { lastPath: location.pathname + location.search });
    // 2. Persist the new mode.
    try { localStorage.setItem(MODE_KEY, id); } catch {}
    // 3. Navigate: explicit target > restored lastPath (if still valid) > landing.
    const stored = readModeUiState(id).lastPath;
    const dest = opts?.navigateTo
      ?? (stored && pathValidForMode(stored, target) ? stored : target.landing);
    setModeId(id);
    navigate(dest);
    // 4. Announce (keys the sweep animation).
    setSwitchCount((c) => c + 1);
  }, [modeId, location.pathname, location.search, navigate, isAllowed]);

  const hiddenComponents = useMemo(() => new Set(hiddenComponentIds), [hiddenComponentIds]);

  const state = useMemo<ModeState>(() => ({
    mode: enabled ? modeById.get(modeId) ?? null : null,
    modeId: enabled ? modeId : null,
    switchCount,
    visibleModes: enabled ? MODES.filter((m) => isAllowed(m.id)) : [],
    hiddenComponents,
    // registryVersion is a dependency so consumers re-read the mutated
    // registry after overrides apply.
  }), [enabled, modeId, switchCount, registryVersion, isAllowed, hiddenComponents]);

  return (
    <ModeStateContext.Provider value={state}>
      <ModeSetterContext.Provider value={setMode}>
        {children}
      </ModeSetterContext.Provider>
    </ModeStateContext.Provider>
  );
}
