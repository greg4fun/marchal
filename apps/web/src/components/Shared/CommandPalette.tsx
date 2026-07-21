import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDashboard } from '../../hooks/useProjects';
import { getProjectUsage } from '../../lib/projectUsage';

// Global command palette (Cmd+K). Three sections:
//   Projects  — jump to any project (recency/usage ranked)
//   Navigate  — every nav destination (incl. the "More" dropdown items),
//               already filtered by the caller for member permissions
//   Actions   — quick actions (superuser only; caller omits onQuickAdd otherwise)
// Simple case-insensitive substring match with a subsequence fallback — no deps.

export interface PaletteNavTarget {
  to: string;
  label: string;
}

interface PaletteItem {
  id: string;
  section: 'Projects' | 'Navigate' | 'Actions';
  label: string;
  hint?: string;
  icon?: string;
  run: () => void;
}

// 2 = substring match, 1 = subsequence match, 0 = no match.
// Exported for reuse (Admin component wall search).
export function matchScore(query: string, text: string): number {
  if (!query) return 2;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t.includes(q)) return 2;
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i++;
    if (i === q.length) return 1;
  }
  return 0;
}

export interface PaletteExtraAction {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  navTargets,
  onQuickAdd,
  extraActions,
}: {
  open: boolean;
  onClose: () => void;
  navTargets: PaletteNavTarget[];
  onQuickAdd?: () => void;
  // Caller-supplied actions (e.g. mode switches) appended to the Actions section.
  extraActions?: PaletteExtraAction[];
}) {
  const navigate = useNavigate();
  const { data: dashboardData } = useDashboard();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);

  // Reset state each time the palette opens.
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelected(0);
      // Focus after the modal mounts.
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];

    // Projects — most recently worked on first, usage count as tiebreak.
    const usage = getProjectUsage();
    const recencyMs = (p: any) => {
      const t = p.last_activity_at || p.updated_at;
      return t ? new Date(t).getTime() : 0;
    };
    const projects: any[] = (dashboardData?.projects || [])
      .filter((p: any) => !p.archived_at)
      .sort((a: any, b: any) => {
        const r = recencyMs(b) - recencyMs(a);
        if (r !== 0) return r;
        return (usage[b.slug] || 0) - (usage[a.slug] || 0);
      });
    for (const p of projects) {
      out.push({
        id: `project:${p.id}`,
        section: 'Projects',
        label: p.name,
        icon: p.icon,
        run: () => navigate(`/project/${p.slug}`),
      });
    }

    // Navigate — everything in the nav (primary + More), pre-filtered for role.
    for (const t of navTargets) {
      out.push({
        id: `nav:${t.to}`,
        section: 'Navigate',
        label: t.label,
        hint: t.to,
        run: () => navigate(t.to),
      });
    }

    // Actions
    if (onQuickAdd) {
      out.push({
        id: 'action:quick-add',
        section: 'Actions',
        label: 'New task / capture…',
        hint: '⌘N',
        run: onQuickAdd,
      });
    }
    for (const a of extraActions ?? []) {
      out.push({ id: a.id, section: 'Actions', label: a.label, hint: a.hint, run: a.run });
    }

    return out;
  }, [dashboardData, navTargets, onQuickAdd, extraActions, navigate]);

  // Filter + rank (substring beats subsequence, stable within a score).
  const filtered = useMemo(() => {
    const scored = items
      .map((item) => ({ item, score: matchScore(query, item.label) }))
      .filter((s) => s.score > 0);
    scored.sort((a, b) => b.score - a.score);
    let list = scored.map((s) => s.item);
    // With no query, keep the list scannable: cap projects at the 8 most recent.
    if (!query) {
      let projectCount = 0;
      list = list.filter((i) => i.section !== 'Projects' || ++projectCount <= 8);
    }
    return list;
  }, [items, query]);

  // Group into ordered sections while keeping a flat index for keyboard nav.
  const grouped = useMemo(() => {
    const order: PaletteItem['section'][] = ['Projects', 'Navigate', 'Actions'];
    const flat: PaletteItem[] = [];
    const sections = order
      .map((section) => {
        const sectionItems = filtered.filter((i) => i.section === section);
        const startIndex = flat.length;
        flat.push(...sectionItems);
        return { section, items: sectionItems, startIndex };
      })
      .filter((s) => s.items.length > 0);
    return { sections, flat };
  }, [filtered]);

  // Clamp selection when the list changes.
  useEffect(() => {
    setSelected((s) => Math.min(s, Math.max(0, grouped.flat.length - 1)));
  }, [grouped.flat.length]);

  // Keep the selected row visible.
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!open) return null;

  function runItem(item: PaletteItem | undefined) {
    if (!item) return;
    onClose();
    item.run();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, grouped.flat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(grouped.flat[selected]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-gray-950/80 backdrop-blur-sm flex items-start justify-center pt-[15vh] px-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-lg bg-gray-900 border border-gray-700 rounded-xl shadow-2xl overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 px-4 border-b border-gray-800">
          <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
            placeholder="Search projects, pages, actions…"
            className="flex-1 bg-transparent py-3.5 text-sm text-white placeholder-gray-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-[10px] font-mono text-gray-500 shrink-0">esc</kbd>
        </div>

        <div className="max-h-[50vh] overflow-y-auto py-2">
          {grouped.flat.length === 0 ? (
            <div className="px-4 py-8 text-sm text-gray-500 text-center">No matches</div>
          ) : (
            grouped.sections.map(({ section, items: sectionItems, startIndex }) => (
              <div key={section}>
                <div className="px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-600">
                  {section}
                </div>
                {sectionItems.map((item, i) => {
                  const flatIndex = startIndex + i;
                  const isSelected = flatIndex === selected;
                  return (
                    <button
                      key={item.id}
                      ref={isSelected ? selectedRef : undefined}
                      onClick={() => runItem(item)}
                      onMouseMove={() => setSelected(flatIndex)}
                      className={`w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left transition-colors ${
                        isSelected ? 'bg-gray-800 text-white' : 'text-gray-300'
                      }`}
                    >
                      {item.icon && <span className="shrink-0">{item.icon}</span>}
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.hint && (
                        <span className="text-xs text-gray-600 font-mono shrink-0">{item.hint}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-gray-800 flex items-center gap-3 text-[10px] text-gray-600">
          <span><kbd className="font-mono">↑↓</kbd> navigate</span>
          <span><kbd className="font-mono">↵</kbd> open</span>
          <span><kbd className="font-mono">esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
