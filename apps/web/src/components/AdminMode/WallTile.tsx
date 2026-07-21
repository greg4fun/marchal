// One tile on the Admin component wall. Default state: metadata card (label,
// owning-mode dot, flag chips, hint). Click expands IN PLACE to a full
// inspection mount — any component, including presentation-unsafe ones, can
// fully render here (Admin is the only such surface). Full components are
// mounted ON CLICK ONLY — grid-mounting 30 live pages (xterm, pollers) would
// melt the tab.

import { Suspense, lazy, useMemo, useState, type LazyExoticComponent, type ComponentType } from 'react';
import { motion } from 'framer-motion';
import type { CatalogEntry } from '../../modes/componentCatalog';
import { modeById } from '../../modes/registry';
import { ErrorBoundary } from '../Shared/ErrorBoundary';
import { OpenInModeButton } from '../../modes/ModeSwitcher';

const FLAG_STYLES: Record<string, string> = {
  presentationSafe: 'text-rose-300 border-rose-500/40 bg-rose-500/10',
  aggregate: 'text-sky-300 border-sky-500/40 bg-sky-500/10',
};

// Route-param components (project detail, spec editor) can't mount without a
// subject — offer the last-opened project as the inspection target.
function paramPathFor(entry: CatalogEntry): string | null {
  if (!entry.route?.includes(':')) return entry.route ?? null;
  try {
    const last = JSON.parse(localStorage.getItem('launchpad-last-project') || 'null');
    if (last?.slug) return entry.route.replace(':slug', last.slug);
  } catch {}
  return null;
}

export function WallTile({ entry }: { entry: CatalogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const owning = modeById.get(entry.owningMode);
  const needsParams = !!entry.route?.includes(':');

  const LazyFull = useMemo<LazyExoticComponent<ComponentType<any>> | null>(
    () => (expanded && !needsParams ? lazy(entry.load) : null),
    [expanded, needsParams, entry],
  );

  const openTarget = paramPathFor(entry);

  return (
    <motion.div
      layout
      transition={{ duration: 0.2 }}
      className={`rounded-xl border bg-gray-900/70 overflow-hidden ${
        expanded ? 'col-span-full border-gray-600' : 'border-gray-800 hover:border-gray-600 cursor-pointer'
      }`}
      onClick={() => { if (!expanded) setExpanded(true); }}
    >
      {/* Tile header — always visible */}
      <div className="px-3.5 py-3 flex items-start gap-2.5">
        <span className="mt-1 w-2 h-2 rounded-full flex-shrink-0" style={{ background: owning?.accent.accent ?? '#6b7280' }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-medium text-gray-200">{entry.label}</span>
            <span className="text-[10px] text-gray-600 font-mono">{entry.route ?? entry.id}</span>
            {entry.flags.map((f) => (
              <span key={f} className={`text-[9px] font-medium rounded px-1 py-px border ${FLAG_STYLES[f]}`}>{f}</span>
            ))}
          </div>
          <p className="text-[11px] text-gray-500 mt-0.5 truncate">{entry.tileHint}</p>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          {openTarget && owning && (
            <OpenInModeButton modeId={entry.owningMode} to={openTarget}>
              Open in {owning.label}
            </OpenInModeButton>
          )}
          {expanded && (
            <button
              onClick={() => setExpanded(false)}
              className="text-[11px] text-gray-500 hover:text-white px-1.5 py-0.5 rounded border border-gray-700 hover:border-gray-500 transition-colors"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Full inspection mount — on demand only */}
      {expanded && (
        <div className="border-t border-gray-800 p-4 bg-gray-950/60 max-h-[70vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
          {needsParams ? (
            <p className="text-[12px] text-gray-500 py-4 text-center">
              Needs a subject — use “Open in {owning?.label}” to inspect it against the last opened project.
            </p>
          ) : LazyFull ? (
            <ErrorBoundary resetKey={entry.id}>
              <Suspense fallback={<div className="h-1 w-1/3 rounded animate-pulse bg-gray-700" />}>
                <LazyFull />
              </Suspense>
            </ErrorBoundary>
          ) : null}
        </div>
      )}
    </motion.div>
  );
}
