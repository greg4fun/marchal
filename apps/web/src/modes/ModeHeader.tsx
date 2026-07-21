// Mode annunciation strip (spec §4.8 — the aviation rule). Persistently shows
// the current mode's label, accent, and focus question directly under the top
// nav, plus the Now/Next strip. Every switch plays a visible accent sweep
// keyed by switchCount — deliberate transitions, never ambiguous.

import { AnimatePresence, motion } from 'framer-motion';
import { useMode } from './ModeContext';
import { NowNextStrip } from './NowNextStrip';

export function ModeHeader() {
  const { mode, switchCount } = useMode();
  if (!mode) return null;

  return (
    <div className="sticky top-14 sm:top-16 z-30 border-b border-gray-800/70 bg-gray-950/90 backdrop-blur-sm">
      {/* Accent bar */}
      <div className="h-0.5 w-full transition-colors duration-300" style={{ background: 'var(--mode-accent)' }} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-4 overflow-hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={mode.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="text-[11px] font-bold uppercase tracking-widest shrink-0"
              style={{ color: 'var(--mode-accent-text)' }}
            >
              {mode.label}
            </motion.span>
          </AnimatePresence>
          <span className="text-gray-700 shrink-0">·</span>
          <span className="text-xs text-gray-500 truncate">{mode.focusQuestion}</span>
        </div>
        <NowNextStrip />
      </div>

      {/* Deliberate transition: full-viewport accent sweep on every switch.
          Decorative overlay — the mode/nav/route swap is synchronous, so the
          perceived switch stays <200ms while the sweep announces it. */}
      <AnimatePresence>
        {switchCount > 0 && (
          <motion.div
            key={switchCount}
            initial={{ x: '-100%', opacity: 0.9 }}
            animate={{ x: '100%', opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="pointer-events-none fixed inset-0 z-[55]"
            style={{ background: 'linear-gradient(90deg, transparent, var(--mode-accent-soft), transparent)' }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
