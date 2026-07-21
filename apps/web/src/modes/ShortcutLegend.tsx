// Keyboard-shortcut legend — the "?" button in the top-right of the nav and
// the ? key open a modal listing every platform shortcut, including the
// current user's personas (members see only their assigned ones). Lives in
// src/modes/ (shell) since it reads the mode registry via useMode.

import { useEffect, useState } from 'react';
import { useMode } from './ModeContext';

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';

function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="px-1.5 py-0.5 rounded bg-gray-800 border border-gray-700 text-[11px] font-mono text-gray-300 whitespace-nowrap">
      {children}
    </kbd>
  );
}

function Row({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="flex items-center gap-1 w-32 flex-shrink-0">
        {keys.map((k, i) => <Key key={i}>{k}</Key>)}
      </span>
      <span className="text-[13px] text-gray-300">{label}</span>
    </div>
  );
}

export function ShortcutLegend() {
  const { mode, visibleModes } = useMode();
  const [open, setOpen] = useState(false);

  // '?' opens the legend (skips inputs); Esc closes.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable], .xterm')) return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="Keyboard shortcuts (?)"
        className="w-8 h-8 rounded-full border border-gray-700 text-gray-500 hover:text-white hover:border-gray-500 text-sm font-semibold transition-colors flex items-center justify-center"
      >
        ?
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[75] bg-gray-950/80 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <div className="w-full max-w-md bg-gray-900 border border-gray-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
              <h2 className="text-sm font-semibold text-white">Keyboard shortcuts</h2>
              <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-white text-lg leading-none">×</button>
            </div>

            <div className="p-4 max-h-[65vh] overflow-y-auto space-y-4">
              {/* Modes — dynamic: exactly this user's personas */}
              {visibleModes.length > 0 && (
                <section>
                  <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">
                    Operator modes {isMac && <span className="normal-case">(macOS reserves ⌘+digits for tabs — Ctrl always works)</span>}
                  </p>
                  {visibleModes.map((m) => (
                    <div key={m.id} className="flex items-center gap-3 py-1.5">
                      <span className="flex items-center gap-1 w-32 flex-shrink-0">
                        <Key>{`${MOD}/Ctrl ${m.shortcut || '—'}`}</Key>
                      </span>
                      <span className="flex items-center gap-2 text-[13px] text-gray-300">
                        <span className="w-2 h-2 rounded-full" style={{ background: m.accent.accent }} />
                        {m.label}
                        {mode?.id === m.id && <span className="text-[10px] text-gray-600">(current)</span>}
                      </span>
                    </div>
                  ))}
                </section>
              )}

              <section>
                <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">Global</p>
                <Row keys={[`${MOD} K`]} label="Command palette — search projects, pages, actions, mode switches" />
                <Row keys={[`${MOD} N`]} label="Quick capture — task / note / capture / project, from any mode" />
                <Row keys={['?']} label="This legend" />
                <Row keys={['Esc']} label="Close any modal / palette / capture" />
              </section>

              <section>
                <p className="text-[10px] uppercase tracking-wider text-gray-600 mb-1">Inside surfaces</p>
                <Row keys={['↑', '↓', '↵']} label="Command palette — navigate and open" />
                <Row keys={['←', '→', 'Space']} label="Investor Demo Mode — previous / next slide" />
                <Row keys={['Esc']} label="Demo Mode — back to the pack editor" />
                <Row keys={['↵']} label="Quick-add inputs — save (Today, Publisher drafts, evals…)" />
              </section>

              <p className="text-[10px] text-gray-600 pt-1 border-t border-gray-800">
                Modes filter everything: pages not in the current persona are unmounted, and URLs
                outside it bounce to the persona's landing. Ctrl+0 (Admin) always reaches every component.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
