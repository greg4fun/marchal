// The Admin component wall (/admin/wall) — every platform component rendered
// as inspectable tiles, grouped by owning mode, instantly searchable. The one
// "see everything at once" surface (docs/MODES.md §1). Deliberately
// utilitarian: a corridor, not a workspace — every tile carries "Open in
// [owning mode]" and no workflow lives only here.

import { useMemo, useState } from 'react';
import { COMPONENT_CATALOG } from '../../modes/componentCatalog';
import { MODES } from '../../modes/registry';
import { matchScore } from '../Shared/CommandPalette';
import { WallTile } from './WallTile';
import { PlatformHealthStrip } from './PlatformHealthStrip';

export function ComponentWall() {
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const filtered = COMPONENT_CATALOG
      .map((e) => ({ e, score: Math.max(matchScore(query, e.label), matchScore(query, e.id), matchScore(query, e.tileHint)) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((s) => s.e);
    return MODES
      .map((m) => ({ mode: m, entries: filtered.filter((e) => e.owningMode === m.id) }))
      .filter((g) => g.entries.length > 0);
  }, [query]);

  return (
    <div className="space-y-5">
      <PlatformHealthStrip />

      <div className="relative">
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-600">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
          </svg>
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Find any of ${COMPONENT_CATALOG.length} components…`}
          className="w-full bg-gray-900 border border-gray-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-600"
        />
      </div>

      {groups.map(({ mode, entries }) => (
        <section key={mode.id}>
          <div className="flex items-center gap-2 mb-2.5">
            <span className="w-2 h-2 rounded-full" style={{ background: mode.accent.accent }} />
            <h2 className="text-[13px] font-semibold text-gray-300">{mode.label}</h2>
            <span className="text-[11px] text-gray-600">{entries.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {entries.map((e) => <WallTile key={e.id} entry={e} />)}
          </div>
        </section>
      ))}

      {groups.length === 0 && (
        <p className="text-center text-sm text-gray-500 py-10">No component matches “{query}”.</p>
      )}
    </div>
  );
}
