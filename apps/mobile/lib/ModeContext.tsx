// Operator-mode state for mobile — the counterpart of the web ModeContext.
// Persists the chosen mode in AsyncStorage, loads the user's access profile
// (/me/access: role + assigned personas + catalog denies, D21) and the Mode
// Editor overrides (settings key `mode_overrides`, D20), and exposes the
// resolved active mode + visible tabs to the shell.
//
// Offline-first: the access profile and overrides are cached locally so the
// mode system keeps working without a connection; on failure with no cache we
// fall back to superuser behaviour (this has historically been a single-user
// app and the token owner is the superuser).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '@/lib/api';
import {
  type MobileMode, type MobileTab, type ProjectTab,
  DEFAULT_MODE_ID, applyCatalogDeny, mergeOverrides, type ModeOverrides,
} from '@/lib/modes';

const MODE_KEY = 'launchpad_mode';
const ACCESS_CACHE_KEY = 'launchpad_access_cache';
const OVERRIDES_CACHE_KEY = 'launchpad_mode_overrides_cache';

interface AccessProfile {
  role: 'superuser' | 'member' | null;
  modes: string[];          // assigned persona ids (members)
  catalog_hidden: string[]; // component ids denied for this user
}

const SUPERUSER_ACCESS: AccessProfile = { role: 'superuser', modes: [], catalog_hidden: [] };

export interface ModeState {
  mode: MobileMode;
  // All personas this user may switch to (webOnly ones included for display).
  availableModes: MobileMode[];
  // False for members with no assigned personas — legacy nav, no switcher.
  modeSystemActive: boolean;
  visibleTabs: MobileTab[];
  setMode: (id: string) => void;
  isProjectTabVisible: (tab: ProjectTab) => boolean;
  switcherOpen: boolean;
  setSwitcherOpen: (open: boolean) => void;
}

const FALLBACK_MODE: MobileMode = mergeOverrides(null).find((m) => m.id === DEFAULT_MODE_ID)!;

const ModeContext = createContext<ModeState | null>(null);

export function ModeProvider({ children }: { children: ReactNode }) {
  const [modeId, setModeId] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessProfile | null>(null);
  const [overrides, setOverrides] = useState<ModeOverrides | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  useEffect(() => {
    // 1. Cached state first — instant, works offline.
    (async () => {
      const [storedMode, cachedAccess, cachedOverrides] = await Promise.all([
        AsyncStorage.getItem(MODE_KEY),
        AsyncStorage.getItem(ACCESS_CACHE_KEY),
        AsyncStorage.getItem(OVERRIDES_CACHE_KEY),
      ]);
      if (storedMode) setModeId(storedMode);
      if (cachedAccess) { try { setAccess(JSON.parse(cachedAccess)); } catch {} }
      if (cachedOverrides) { try { setOverrides(JSON.parse(cachedOverrides)); } catch {} }

      // 2. Refresh from the server in the background.
      try {
        const a: any = await api.getMyAccess();
        const profile: AccessProfile = {
          role: a?.role ?? null,
          modes: Array.isArray(a?.modes) ? a.modes : [],
          catalog_hidden: Array.isArray(a?.catalog_hidden) ? a.catalog_hidden : [],
        };
        setAccess(profile);
        AsyncStorage.setItem(ACCESS_CACHE_KEY, JSON.stringify(profile));
      } catch {
        if (!cachedAccess) setAccess(SUPERUSER_ACCESS);
      }
      try {
        const row: any = await api.getSetting('mode_overrides');
        const raw = typeof row === 'string' ? row : row?.value ?? (Array.isArray(row) ? row.find((r: any) => r.key === 'mode_overrides')?.value : null);
        const parsed = raw ? (JSON.parse(raw) as ModeOverrides) : null;
        setOverrides(parsed);
        AsyncStorage.setItem(OVERRIDES_CACHE_KEY, JSON.stringify(parsed));
      } catch {}
    })();
  }, []);

  const allModes = useMemo(() => mergeOverrides(overrides), [overrides]);

  const { availableModes, modeSystemActive } = useMemo(() => {
    const profile = access ?? SUPERUSER_ACCESS;
    if (profile.role === 'member') {
      if (!profile.modes.length) return { availableModes: [] as MobileMode[], modeSystemActive: false };
      const assigned = allModes.filter((m) => !m.superuserOnly && profile.modes.includes(m.id));
      return { availableModes: assigned, modeSystemActive: assigned.length > 0 };
    }
    return { availableModes: allModes, modeSystemActive: true };
  }, [access, allModes]);

  const mode = useMemo(() => {
    const selectable = availableModes.filter((m) => !m.webOnly);
    return (
      selectable.find((m) => m.id === modeId) ??
      selectable.find((m) => m.id === DEFAULT_MODE_ID) ??
      selectable[0] ??
      FALLBACK_MODE
    );
  }, [availableModes, modeId]);

  const setMode = useCallback((id: string) => {
    setModeId(id);
    AsyncStorage.setItem(MODE_KEY, id);
  }, []);

  const visibleTabs = useMemo(() => {
    const profile = access ?? SUPERUSER_ACCESS;
    const tabs = modeSystemActive ? mode.tabs : [...FALLBACK_MODE.tabs];
    return applyCatalogDeny(tabs, profile.catalog_hidden);
  }, [access, mode, modeSystemActive]);

  const isProjectTabVisible = useCallback((tab: ProjectTab) => {
    if (!modeSystemActive || mode.projectTabs === 'all') return true;
    return mode.projectTabs.includes(tab);
  }, [mode, modeSystemActive]);

  const value = useMemo<ModeState>(() => ({
    mode, availableModes, modeSystemActive, visibleTabs, setMode, isProjectTabVisible,
    switcherOpen, setSwitcherOpen,
  }), [mode, availableModes, modeSystemActive, visibleTabs, setMode, isProjectTabVisible, switcherOpen]);

  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}

export function useMode(): ModeState {
  const ctx = useContext(ModeContext);
  if (!ctx) throw new Error('useMode must be used inside ModeProvider');
  return ctx;
}
