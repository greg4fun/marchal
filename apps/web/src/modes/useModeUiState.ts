// Per-mode UI state persistence (spec §4.2: preserve per-mode UI state across
// switches). Namespaced into launchpad:modeState:<modeId>.ui[key]. Lives in
// src/modes/ so feature components can persist state without learning which
// mode they are in (the key is namespaced for them).

import { useCallback, useState } from 'react';
import { useMode, readModeUiState, writeModeUiState } from './ModeContext';

export function useModeUiState<T>(key: string, initial: T): [T, (v: T) => void] {
  const { modeId } = useMode();
  const [value, setValue] = useState<T>(() => {
    if (!modeId) return initial;
    const ui = readModeUiState(modeId).ui;
    return ui && key in ui ? (ui[key] as T) : initial;
  });

  const set = useCallback((v: T) => {
    setValue(v);
    if (modeId) {
      const ui = { ...(readModeUiState(modeId).ui ?? {}), [key]: v };
      writeModeUiState(modeId, { ui });
    }
  }, [modeId, key]);

  return [value, set];
}
