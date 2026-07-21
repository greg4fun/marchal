import { useState, useRef, useEffect } from 'react';
import { useSyncToIdeation } from '../../hooks/useProjects';

// "Sync with Ideation" control. Primary click does the cheap sync (README
// overview + live status, no paid API). The caret menu offers a comprehensive
// sync that runs the prompt agent to also generate a highlight + architecture
// diagram. Pushes the project to the configured Ideation app as a node keyed by id, so
// re-syncs update the same node instead of duplicating it.
export function IdeationButton({ projectId }: { projectId: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const sync = useSyncToIdeation();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  function run(comprehensive: boolean) {
    setMenuOpen(false);
    setResult(null);
    sync.mutate(
      { projectId, comprehensive },
      {
        onSuccess: (data: any) => {
          setResult(
            comprehensive
              ? 'Scheduled — the agent will generate & sync shortly.'
              : data?.action === 'updated'
              ? 'Updated in Ideation ✓'
              : 'Sent to Ideation ✓',
          );
          setTimeout(() => setResult(null), 4000);
        },
      },
    );
  }

  const busy = sync.isPending;

  return (
    <div className="relative inline-flex items-center" ref={ref}>
      <div className="flex items-stretch rounded-lg overflow-hidden">
        <button
          onClick={() => run(false)}
          disabled={busy}
          className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-300 text-sm transition-colors flex items-center gap-1.5"
          title="Send/update this project in Ideation using its README overview"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          {busy ? 'Syncing…' : 'Sync with Ideation'}
        </button>
        <button
          onClick={() => setMenuOpen((o) => !o)}
          disabled={busy}
          className="px-1.5 bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-gray-400 border-l border-gray-700 transition-colors"
          title="More sync options"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      {menuOpen && (
        <div className="absolute top-full right-0 mt-1 w-64 z-50 bg-gray-900 border border-gray-800 rounded-lg shadow-2xl py-1">
          <button
            onClick={() => run(false)}
            className="w-full text-left px-3 py-2 hover:bg-gray-800 text-sm text-gray-200"
          >
            Quick sync
            <span className="block text-xs text-gray-500">README overview + live status (instant)</span>
          </button>
          <button
            onClick={() => run(true)}
            className="w-full text-left px-3 py-2 hover:bg-gray-800 text-sm text-gray-200"
          >
            Comprehensive sync
            <span className="block text-xs text-gray-500">+ highlight & architecture via the prompt agent (slower)</span>
          </button>
        </div>
      )}

      {result && <span className="ml-2 text-xs text-green-400">{result}</span>}
      {sync.isError && (
        <span className="ml-2 text-xs text-red-400">{(sync.error as Error)?.message || 'Sync failed'}</span>
      )}
    </div>
  );
}
