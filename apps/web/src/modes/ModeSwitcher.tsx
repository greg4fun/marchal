// The ONLY mode-switching surface (docs/MODES.md D2, spec §4.2/§4.8). Every
// affordance that changes the active mode lives in or is exported from this
// file: the switcher dropdown, the Cmd/Ctrl+digit keyboard handler,
// OpenInModeButton (used by CEO cards + the Admin wall), and the palette
// actions. scripts/check-modes.ts guards the setter import.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useModeSetterInternal } from './modeSwitchInternal';
import { useMode } from './ModeContext';
import type { ModeId } from './types';

// ── Switch affordances ───────────────────────────────────────────────────────

// Deliberate, annunciated jump into another mode (optionally deep-linking).
// The sanctioned path for "Open in [owning mode]" affordances.
export function OpenInModeButton({
  modeId, to, children, className,
}: {
  modeId: ModeId;
  to?: string;
  children: ReactNode;
  className?: string;
}) {
  const setMode = useModeSetterInternal();
  return (
    <button
      onClick={() => setMode(modeId, to ? { navigateTo: to } : undefined)}
      className={className ?? 'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 transition-colors'}
    >
      {children}
    </button>
  );
}

// Mode-switch entries for the CommandPalette Actions section.
// Empty when modes are disabled (member users).
export function useModeSwitchActions(): { id: string; label: string; hint?: string; run: () => void }[] {
  const setMode = useModeSetterInternal();
  const { modeId, visibleModes } = useMode();
  return useMemo(() => {
    if (!modeId) return [];
    return visibleModes.filter((m) => m.id !== modeId).map((m) => ({
      id: `mode:${m.id}`,
      label: `Switch to ${m.label}`,
      hint: `⌘${m.shortcut}`,
      run: () => setMode(m.id),
    }));
  }, [setMode, modeId, visibleModes]);
}

// ── The switcher control ─────────────────────────────────────────────────────

export function ModeSwitcher({
  countForMode,
  quietOtherModes,
  setQuietOtherModes,
}: {
  countForMode: (id: ModeId) => number;
  quietOtherModes: boolean;
  setQuietOtherModes: (v: boolean) => void;
}) {
  const { mode, visibleModes } = useMode();
  const setMode = useModeSetterInternal();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Cmd/Ctrl + digit → switch. Registered here (not Layout) so the capability
  // stays inside the guarded module. macOS browsers reserve Cmd+1..8 for tab
  // switching, so Ctrl+digit is the always-works fallback (both are handled).
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable], .xterm')) return;
      const m = visibleModes.find((mm) => mm.shortcut === e.key);
      if (m) {
        e.preventDefault();
        setMode(m.id);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setMode, visibleModes]);

  // Outside-click close (UserMenu pattern).
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Prefetch the hovered/target mode's landing chunk so switches feel instant.
  function prefetchLandings() {
    import('./routeTable').then(({ prefetchModeLanding }) => {
      visibleModes.forEach((m) => prefetchModeLanding(m));
    }).catch(() => {});
  }

  if (!mode) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => { setOpen((o) => !o); if (!open) prefetchLandings(); }}
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-colors"
        style={{
          borderColor: 'var(--mode-accent-border)',
          background: 'var(--mode-accent-soft)',
        }}
        title={`${mode.label} — ${mode.focusQuestion}`}
      >
        <span className="w-2 h-2 rounded-full" style={{ background: 'var(--mode-accent)' }} />
        <span className="text-sm font-semibold" style={{ color: 'var(--mode-accent-text)' }}>
          {mode.label}
        </span>
        <kbd className="hidden sm:inline px-1 py-0.5 rounded bg-gray-800/80 text-[9px] font-mono text-gray-500">
          ⌘{mode.shortcut}
        </kbd>
        <svg className={`w-3 h-3 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 w-72 bg-gray-900 border border-gray-800 rounded-xl shadow-2xl py-1.5 z-[60]">
          {visibleModes.map((m) => {
            const isCurrent = m.id === mode.id;
            const count = countForMode(m.id);
            return (
              <button
                key={m.id}
                onClick={() => { setOpen(false); if (!isCurrent) setMode(m.id); }}
                className={`w-full flex items-start gap-2.5 px-3.5 py-2 text-left transition-colors ${
                  isCurrent ? 'bg-gray-800/70' : 'hover:bg-gray-800/50'
                }`}
              >
                <span className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0" style={{ background: m.accent.accent }} />
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    <span className={`text-sm font-medium ${isCurrent ? 'text-white' : 'text-gray-300'}`}>{m.label}</span>
                    {count > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-px rounded-full text-white" style={{ background: m.accent.accent }}>
                        {count}
                      </span>
                    )}
                  </span>
                  <span className="block text-[11px] text-gray-500 truncate">{m.focusQuestion}</span>
                </span>
                <kbd className="mt-1 px-1 py-0.5 rounded bg-gray-800 text-[9px] font-mono text-gray-500 shrink-0">⌘{m.shortcut}</kbd>
              </button>
            );
          })}
          <div className="mt-1 pt-1.5 px-3.5 pb-1 border-t border-gray-800 flex items-center justify-between">
            <span className="text-[11px] text-gray-500">Quiet other modes</span>
            <button
              onClick={() => setQuietOtherModes(!quietOtherModes)}
              className={`relative w-8 h-4 rounded-full transition-colors ${quietOtherModes ? 'bg-gray-500' : 'bg-gray-700'}`}
              title="When on, only the current mode's notifications render inline"
            >
              <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${quietOtherModes ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
